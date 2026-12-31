// Copyright 2026 ItsWempo
//
// This file is part of Wempo's Forum.
//
// Wempo's Forum is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful, but
// WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the
// GNU Affero General Public License along with this program.  If not,
// see <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

//! The API session: one reqwest client with a cookie jar, exactly like a
//! browser tab. Sign-in keeps the forum's `__Host-` session cookie; SameSite
//! is a browser concept the server never sees. The CSRF token arrives inside
//! the session response and every non-GET request echoes it back as a header,
//! the same contract the web client follows.

use reqwest::header::{HeaderValue, ACCEPT};
use reqwest::{Client, StatusCode, Url};
use serde_json::{json, Value};

use crate::altcha::Challenge;
use crate::error::ForumError;
use crate::models::{Notification, Session};
use crate::server::wants_human;
use crate::CLIENT_HEADER;

pub struct ForumClient {
    origin: Url,
    http: Client,
}

impl ForumClient {
    /// A client for one forum origin, carrying its own cookie jar from now on.
    pub fn new(origin: &str) -> Result<Self, ForumError> {
        let origin: Url = origin.parse().map_err(|error| {
            ForumError::Network(format!("{origin} isn't a forum origin: {error}"))
        })?;
        let http = Client::builder()
            .user_agent(concat!(
                env!("CARGO_PKG_NAME"),
                "/",
                env!("CARGO_PKG_VERSION"),
                " (",
                env!("CARGO_CRATE_NAME"),
                ")"
            ))
            .cookie_store(true)
            // A forum may only answer for itself: following it elsewhere could
            // take a password along.
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|error| ForumError::Network(error.to_string()))?;
        Ok(Self { origin, http })
    }

    pub fn origin(&self) -> &Url {
        &self.origin
    }

    fn url(&self, path: &str) -> Result<Url, ForumError> {
        self.origin
            .join(path)
            .map_err(|error| ForumError::Network(format!("bad API path {path:?}: {error}")))
    }

    /// Ask the forum something. The `X-Wempo-Client` header is an honest
    /// self-declaration; the server treats it as a challenge-format choice,
    /// never as trust.
    async fn send(
        &self,
        method: reqwest::Method,
        path: &str,
        csrf: Option<&str>,
        body: Option<Value>,
        altcha: Option<&str>,
    ) -> Result<(StatusCode, Value), ForumError> {
        let mut request = self
            .http
            .request(method, self.url(path)?)
            .header(ACCEPT, "application/json")
            .header("X-Wempo-Client", CLIENT_HEADER)
            .timeout(std::time::Duration::from_secs(15));
        if let Some(token) = csrf {
            request = request.header(
                "X-CSRF-Token",
                HeaderValue::from_str(token).map_err(|error| {
                    ForumError::Network(format!("CSRF token isn't header-safe: {error}"))
                })?,
            );
            // Older forums and Classic refuse a write without it.
            request = request.header("Origin", self.origin.origin().ascii_serialization());
        }
        // A solved altcha payload rides on every gated request, and the
        // sign-in body carries the same one (docs/native-clients.md).
        if let Some(solution) = altcha {
            request = request.header(
                "X-Altcha-Solution",
                HeaderValue::from_str(solution).map_err(|error| {
                    ForumError::Network(format!("altcha payload isn't header-safe: {error}"))
                })?,
            );
        }
        if let Some(payload) = body {
            request = request.json(&payload);
        }
        let response = request.send().await.map_err(ForumError::from)?;
        let status = response.status();
        let text = response
            .text()
            .await
            .map_err(|error| ForumError::Network(error.to_string()))?;
        let parsed: Value = if text.is_empty() {
            Value::Null
        } else {
            serde_json::from_str(&text)
                .map_err(|error| ForumError::Json(format!("at {path}: {error}")))?
        };
        Ok((status, parsed))
    }

    /// `GET /api/session` — who am I, and what CSRF token do writes use.
    /// Idempotent: call it after sign-in too, to refresh the token.
    pub async fn session(&self) -> Result<Session, ForumError> {
        let (status, body) = self
            .send(reqwest::Method::GET, "/api/session", None, None, None)
            .await?;
        if !status.is_success() {
            return Err(ForumError::Http(status.as_u16(), session_message(&body)));
        }
        serde_json::from_value(body).map_err(|error| ForumError::Json(error.to_string()))
    }

    /// Only looks: the status and the answer, whatever it is.
    pub(crate) async fn look(&self, path: &str) -> Result<(u16, Value), ForumError> {
        let (status, body) = self
            .send(reqwest::Method::GET, path, None, None, None)
            .await?;
        Ok((status.as_u16(), body))
    }

    /// An older forum's captcha, solved: goes in the body of a sign-in, post or
    /// reply as `altcha`, after `server::wants_human` said so. Good for one.
    pub async fn human_answer(&self) -> Result<String, ForumError> {
        let (status, body) = self.look("/api/altcha/challenge").await?;
        if status != 200 {
            return Err(ForumError::Server(
                "this forum has a captcha there that needs a browser.".into(),
            ));
        }
        let challenge = Challenge::parse(&body)?;
        Ok(challenge.solution(challenge.solve()?))
    }

    /// `POST /api/auth/login` — `{username, password}`, CSRF header echoed,
    /// optional Altcha payload when the server runs the challenge. The
    /// response is a session (or a second-factor challenge the caller shows
    /// before retrying with the TOTP code).
    pub async fn sign_in(
        &self,
        username: &str,
        password: &str,
        altcha: Option<&str>,
    ) -> Result<Session, ForumError> {
        let current = self.session().await?;
        let mut body = json!({
            "username": username,
            "password": password,
        });
        if let Some(solution) = altcha {
            body["altcha"] = Value::String(solution.to_owned());
        }
        let send = |body| {
            self.send(
                reqwest::Method::POST,
                "/api/auth/login",
                current.csrf(),
                Some(body),
                altcha,
            )
        };
        let (mut status, mut answer) = send(body.clone()).await?;
        if wants_human(status.as_u16(), &answer) {
            body["altcha"] = Value::String(self.human_answer().await?);
            (status, answer) = send(body).await?;
        }
        let body = answer;
        if !status.is_success() {
            return Err(ForumError::Http(status.as_u16(), session_message(&body)));
        }
        serde_json::from_value(body).map_err(|error| ForumError::Json(error.to_string()))
    }

    /// `GET /api/me/notifications` — unread and recent rows, the shape the
    /// desktop notifier buzzes about.
    pub async fn notifications(&self) -> Result<Vec<Notification>, ForumError> {
        let (status, body) = self
            .send(
                reqwest::Method::GET,
                "/api/me/notifications",
                None,
                None,
                None,
            )
            .await?;
        if !status.is_success() {
            return Err(ForumError::Http(status.as_u16(), session_message(&body)));
        }
        let rows = body
            .get("notifications")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        serde_json::from_value(Value::Array(rows))
            .map_err(|error| ForumError::Json(error.to_string()))
    }

    /// `POST /api/me/notifications/read-all`.
    pub async fn read_all(&self) -> Result<(), ForumError> {
        let session = self.session().await?;
        let (status, body) = self
            .send(
                reqwest::Method::POST,
                "/api/me/notifications/read-all",
                session.csrf(),
                None,
                None,
            )
            .await?;
        if !status.is_success() {
            return Err(ForumError::Http(status.as_u16(), session_message(&body)));
        }
        Ok(())
    }
}

/// The forum's own error copy rides in the body; show it, don't rewrite it.
fn session_message(body: &Value) -> String {
    body.get("error")
        .or(body.get("message"))
        .and_then(Value::as_str)
        .unwrap_or("the forum said no, without saying why")
        .to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_a_client_and_joins_paths() {
        let client = ForumClient::new("https://wempos-forum.com").expect("builds");
        let url = client.url("/api/session").expect("joins");
        assert_eq!(url.as_str(), "https://wempos-forum.com/api/session");
    }

    #[test]
    fn rejects_bad_origins() {
        assert!(ForumClient::new("not a url").is_err());
    }
}
