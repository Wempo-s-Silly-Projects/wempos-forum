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

use std::sync::{Arc, Mutex};
use std::time::Duration;

use reqwest::cookie::{CookieStore, Jar};
use reqwest::header::{HeaderValue, ACCEPT};
use reqwest::multipart::Form;
use reqwest::{Client, StatusCode, Url};
use serde_json::{json, Value};
use tokio::sync::watch;

use crate::altcha::Challenge;
use crate::app::{Answer, Ask};
use crate::error::ForumError;
use crate::export::{self, Export, Writer};
use crate::feed::{FeedPage, FeedRequest};
use crate::live::{Line, Tune};
use crate::member::{Change, Secret, BOARD_WATCH, FOLDERS};
use crate::models::{Notification, Session};
use crate::picture::Picture;
use crate::quote::{self, Quote};
use crate::server::{wants_human, Server};
use crate::settings::{Setting, FACE, PRESENCE};
use crate::site::Site;
use crate::CLIENT_HEADER;

mod account;
mod browser;

pub use account::SignIn;
pub use browser::{Asker, BrowserTry, Returned};

const TIMEOUT: Duration = Duration::from_secs(15);
const PAGE_MAX: usize = 4 << 20;
/// Three pictures over a slow line take a while.
const UPLOAD_TIMEOUT: Duration = Duration::from_secs(180);
/// Whoever stops typing for this long wants to see names.
const PAUSE: Duration = Duration::from_millis(200);
const SETTLED: Duration = Duration::from_millis(1500);
/// Uploads stop at 10 MiB.
const PICTURE_MAX: usize = 16 << 20;
/// The member's own files go into a file on the device, so they may be bigger.
const EXPORT_MAX: usize = 128 << 20;

/// What goes along with a request.
pub(crate) enum Load {
    Nothing,
    Json(Value),
    /// Only this, without saying that it's JSON.
    Text(String),
    Form(Form),
}

pub struct ForumClient {
    origin: Url,
    http: Client,
    jar: Arc<Jar>,
    /// The token of the session in the jar, once somebody asked for it.
    token: Mutex<Option<String>>,
    /// The live connection. Only one call at a time listens to it.
    line: tokio::sync::Mutex<Line>,
    tune: watch::Sender<Tune>,
}

impl ForumClient {
    /// A client for one forum origin, carrying its own cookie jar from now on.
    pub fn new(origin: &str) -> Result<Self, ForumError> {
        let origin: Url = origin.parse().map_err(|error| {
            ForumError::Network(format!("{origin} isn't a forum origin: {error}"))
        })?;
        let jar = Arc::new(Jar::default());
        let http = Client::builder()
            .user_agent(concat!(
                env!("CARGO_PKG_NAME"),
                "/",
                env!("CARGO_PKG_VERSION"),
                " (",
                env!("CARGO_CRATE_NAME"),
                ")"
            ))
            .cookie_provider(jar.clone())
            // A forum may only answer for itself: following it elsewhere could
            // take a password along.
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|error| ForumError::Network(error.to_string()))?;
        Ok(Self {
            origin,
            http,
            jar,
            token: Mutex::new(None),
            line: tokio::sync::Mutex::default(),
            tune: watch::channel(Tune::default()).0,
        })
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
        let load = body.map_or(Load::Nothing, Load::Json);
        self.send_to(method, self.url(path)?, csrf, load, altcha, None)
            .await
    }

    async fn send_to(
        &self,
        method: reqwest::Method,
        url: Url,
        csrf: Option<&str>,
        load: Load,
        altcha: Option<&str>,
        key: Option<&str>,
    ) -> Result<(StatusCode, Value), ForumError> {
        let path = url.path().to_owned();
        let mut request = self
            .http
            .request(method, url)
            .header(ACCEPT, "application/json")
            .header("X-Wempo-Client", CLIENT_HEADER)
            .timeout(TIMEOUT);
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
        if let Some(key) = key {
            request = request.header("Idempotency-Key", key);
        }
        request = match load {
            Load::Nothing => request,
            Load::Json(payload) => request.json(&payload),
            Load::Text(text) => request.body(text),
            Load::Form(form) => request.multipart(form).timeout(UPLOAD_TIMEOUT),
        };
        let response = request.send().await.map_err(ForumError::from)?;
        let status = response.status();
        let text = response.text().await.map_err(ForumError::from)?;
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

    /// Whatever the app wants to know.
    pub async fn ask(&self, ask: &Ask) -> Result<Answer, ForumError> {
        Ok(match ask {
            Ask::Site => Answer::Site(Site::read(&String::from_utf8_lossy(
                &self.fetch(self.url("/")?, PAGE_MAX, TIMEOUT).await?,
            ))),
            Ask::Posts(request) => Answer::Posts(self.feed(request).await?),
            Ask::Online => {
                let body = self.get(self.url("/api/presence")?).await?;
                Answer::Online(body["online"].as_array().cloned().unwrap_or_default())
            }
            Ask::Edits(id) => {
                let mut body = self
                    .get(self.url(&format!("/api/posts/{id}/edits"))?)
                    .await?;
                Answer::Edits(body["edits"].take())
            }
            Ask::Thread(id) => {
                Answer::Thread(self.get(self.url(&format!("/api/posts/{id}"))?).await?)
            }
            Ask::Replies { to, before } => {
                let mut url = self.url(&format!("/api/posts/{to}/replies"))?;
                if let Some(before) = before {
                    url.query_pairs_mut()
                        .append_pair("before", &before.to_string());
                }
                Answer::Replies(self.get(url).await?)
            }
            Ask::Tags(id) => {
                let mut body = self
                    .get(self.url(&format!("/api/posts/{id}/tags"))?)
                    .await?;
                Answer::Tags(body["tags"].take())
            }
            Ask::Extra(asked) => Answer::Extra(self.get(self.url(&asked.address())?).await?),
            Ask::TagChoices(_) => {
                let mut answer: Value = self.get(self.url("/api/tags")?).await?;
                Answer::Tags(answer["tags"].take())
            }
            Ask::Search(asked) => Answer::Search(self.get(self.url(asked.address())?).await?),
            Ask::List(asked) => Answer::List(self.get(self.url(asked.address())?).await?),
            Ask::Watching => Answer::Board(self.get(self.url(BOARD_WATCH)?).await?),
            Ask::Showcase => Answer::Board(self.get(self.url("/api/traditions/showcase")?).await?),
            Ask::Folders => {
                let mut body = self.get(self.url(FOLDERS)?).await?;
                Answer::Folders(list(body["folders"].take()))
            }
            Ask::Check(address) => Answer::Server(Server::check(address).await?),
            Ask::Who => {
                let user = self.who().await?;
                Answer::Member(user.is_object().then_some(user))
            }
            Ask::Door => Answer::Door(self.has_browser_sign_in().await?),
            Ask::Redeem { tried, code } => Answer::Member(Some(self.redeem(tried, &code.0).await?)),
            Ask::SignIn { username, password } => {
                match self.sign_in_as(username, &password.0).await? {
                    SignIn::Done(user) => Answer::Member(Some(user)),
                    SignIn::Code(challenge) => Answer::Code(Secret(challenge)),
                }
            }
            Ask::Code { challenge, code } => {
                Answer::Member(Some(self.send_code(&challenge.0, &code.0).await?))
            }
            Ask::Appeal(appeal) => Answer::Appeal(self.appeal(&appeal.body()).await?),
            Ask::SignOut => {
                self.sign_out().await?;
                Answer::Member(None)
            }
            Ask::Bell => {
                let mut body = self.get(self.url("/api/me/notifications")?).await?;
                Answer::Bell(list(body["notifications"].take()))
            }
            Ask::Prepare { name, file } => {
                let (name, file) = (name.clone(), file.clone());
                // It keeps a processor busy, and others wait for this thread.
                let ready = tokio::task::spawn_blocking(move || {
                    if name == FACE {
                        file.face()
                    } else {
                        file.cleaned()
                    }
                })
                .await;
                let ready = ready.ok().flatten();
                Answer::Prepared(ready.ok_or_else(|| ForumError::Json("not a picture".into()))?)
            }
            Ask::Gallery => {
                let mut body = self.get(self.url("/api/gifs")?).await?;
                Answer::Gallery(list(body["gifs"].take()))
            }
            Ask::Tune(tune) => {
                self.tune.send_replace(*tune);
                Answer::Paused
            }
            Ask::Live => {
                let mut line = self.line.lock().await;
                let cookies = || self.jar.cookies(&self.origin);
                Answer::Live(
                    line.listen(&self.origin, cookies, self.tune.subscribe())
                        .await?,
                )
            }
            Ask::Pause(_) => {
                tokio::time::sleep(PAUSE).await;
                Answer::Paused
            }
            Ask::Names { wanted, .. } => {
                let mut url = self.url("/api/search")?;
                url.query_pairs_mut().append_pair("q", wanted);
                Answer::Names(list(self.get(url).await?["users"].take()))
            }
            Ask::SavedReplies => {
                Answer::SavedReplies(self.get(self.url("/api/canned-replies")?).await?)
            }
            Ask::Templates => {
                let mut body = self.get(self.url("/api/board-templates")?).await?;
                Answer::Templates(body["templates"].take())
            }
            Ask::Hint(post) => {
                let url = self.url(&format!("/api/composer-messages?postId={post}"))?;
                Answer::Hint(self.get(url).await?)
            }
            Ask::Translation(wanted) => {
                Answer::Translation(self.get(self.url(&wanted.address())?).await?)
            }
            Ask::Draft(draft) => Answer::Draft(self.draft(draft).await?),
            Ask::StillVisible(kept) => Answer::StillVisible(self.still_visible(kept).await?),
            Ask::Export => Answer::Export(self.export().await?),
            Ask::Quote(quote) => Answer::Quote(self.quote_card(quote).await?),
            Ask::Settle { .. } => {
                tokio::time::sleep(SETTLED).await;
                Answer::Paused
            }
            Ask::Preview(address) => {
                let mut url = self.url("/api/link-preview")?;
                url.query_pairs_mut().append_pair("url", address);
                Answer::Preview(self.get(url).await?)
            }
            Ask::About { name, what } => {
                Answer::About(self.get(self.url(&what.address(name))?).await?)
            }
            Ask::Change(change) => Answer::Changed(self.change(change).await?),
            Ask::Setting { path, .. } if path == PRESENCE => {
                // Saying nothing asks what the forum knows.
                let said = Setting::question(path);
                Answer::Setting(self.change(&Change::Setting(Box::new(said))).await?)
            }
            Ask::Setting { path, .. } => Answer::Setting(self.get(self.url(path)?).await?),
            Ask::Suggested(id) => {
                let mut body = self
                    .get(self.url(&format!("/api/posts/{id}/suggested"))?)
                    .await?;
                Answer::Suggested(body["posts"].take())
            }
        })
    }

    /// `GET /api/posts`: one page of the post list.
    async fn feed(&self, request: &FeedRequest) -> Result<FeedPage, ForumError> {
        let body = self.get(request.url(&self.origin)?).await?;
        serde_json::from_value(body).map_err(|error| ForumError::Json(error.to_string()))
    }

    /// The bytes of a picture on the forum. Never from anywhere else: whoever
    /// runs that place would see who is reading.
    pub async fn picture(&self, address: &str) -> Result<Vec<u8>, ForumError> {
        let url = self.url(address)?;
        if url.origin() != self.origin.origin() {
            return Err(ForumError::Network(format!("{url} isn't on the forum")));
        }
        self.fetch(url, PICTURE_MAX, TIMEOUT).await
    }

    /// Without a line, or a face, there's a letter in its place.
    async fn quote_card(&self, quote: &Quote) -> Result<Picture, ForumError> {
        let face = match &quote.face {
            Some(address) => self.picture(address).await.ok(),
            None => None,
        };
        let quote = quote.clone();
        // It takes too long for the thread the answers come in on.
        let drawn = tokio::task::spawn_blocking(move || quote::draw(&quote, face.as_deref()));
        let drawn = drawn.await.ok().flatten();
        drawn.ok_or_else(|| ForumError::Server("couldn't draw the picture".into()))
    }

    /// Everything the member has here. A picture that's gone by now is left out;
    /// without a line there's no file at all.
    async fn export(&self) -> Result<Export, ForumError> {
        let data = self.get(self.url("/api/me/export")?).await?;
        let mut file = Writer::new(&data)?;
        let mut missing = 0;
        for (address, name) in export::pictures(&data) {
            let own = self.fetch(self.url(&address)?, EXPORT_MAX, UPLOAD_TIMEOUT);
            match own.await {
                Ok(bytes) => file.add_picture(&name, &bytes)?,
                Err(ForumError::Http(..)) => missing += 1,
                Err(error) => return Err(error),
            }
        }
        file.finish(missing)
    }

    async fn get(&self, url: Url) -> Result<Value, ForumError> {
        let (status, body) = self
            .send_to(reqwest::Method::GET, url, None, Load::Nothing, None, None)
            .await?;
        if !status.is_success() {
            return Err(ForumError::Http(status.as_u16(), session_message(&body)));
        }
        account::with_names(body)
    }

    async fn fetch(&self, url: Url, most: usize, timeout: Duration) -> Result<Vec<u8>, ForumError> {
        let request = self.http.get(url).header("X-Wempo-Client", CLIENT_HEADER);
        let mut response = request
            .timeout(timeout)
            .send()
            .await
            .map_err(ForumError::from)?;
        let status = response.status();
        if !status.is_success() {
            return Err(ForumError::Http(status.as_u16(), "it isn't there".into()));
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(ForumError::from)? {
            bytes.extend_from_slice(&chunk);
            if bytes.len() > most {
                return Err(ForumError::Network(format!("more than {most} bytes")));
            }
        }
        Ok(bytes)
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

fn list(value: Value) -> Vec<Value> {
    match value {
        Value::Array(items) => items,
        _ => vec![],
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
