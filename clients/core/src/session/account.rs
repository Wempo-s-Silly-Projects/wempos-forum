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

//! Being signed in: the password and code steps, staying signed in between two
//! starts, and asking or changing something as that member. Every write takes
//! the CSRF token along and tries once more when the forum says it's too old.

use reqwest::cookie::CookieStore;
use reqwest::multipart::{Form, Part};
use reqwest::{Method, Url};
use serde_json::{json, Value};

use super::{session_message, ForumClient, Load};
use crate::app::{Draft, DraftCopy, KeptPost};
use crate::error::ForumError;
use crate::member::{Change, Files};
use crate::picture;
use crate::server::{is_stale, wants_human};

/// How far a sign-in got.
#[derive(Clone, PartialEq)]
pub enum SignIn {
    /// Signed in; the member as the forum describes them.
    Done(Value),
    /// The password was right. `send_code` finishes it with this challenge.
    Code(String),
}

/// What a write says.
#[derive(Clone, Copy, Default)]
struct Said<'a> {
    body: Option<&'a Value>,
    files: Option<Files<'a>>,
    /// Makes the forum count the same thing sent twice once.
    key: Option<&'a str>,
}

impl<'a> Said<'a> {
    fn of(change: &'a Change, body: Option<&'a Value>) -> Self {
        Self {
            body,
            files: change.files(),
            key: change.key(),
        }
    }

    /// JSON, a text on its own, or a form as soon as there's a picture or a GIF.
    fn load(&self) -> Result<Load, ForumError> {
        let Some(files) = self.files else {
            return Ok(match self.body.cloned() {
                None => Load::Nothing,
                Some(Value::String(text)) => Load::Text(text),
                Some(body) => Load::Json(body),
            });
        };
        let mut form = Form::new();
        for (name, value) in self.body.and_then(Value::as_object).into_iter().flatten() {
            let text = value.as_str().unwrap_or_default().to_owned();
            form = form.text(name.clone(), text);
        }
        for picture in files.pictures {
            let kind = picture::kind(&picture.bytes).unwrap_or("application/octet-stream");
            let part = Part::bytes(picture.bytes.to_vec()).file_name(picture.name.clone());
            let part = part.mime_str(kind);
            let part = part.map_err(|error| ForumError::Network(error.to_string()))?;
            form = form.part(files.field, part);
        }
        for id in files.gifs {
            form = form.text("gifIds", id.clone());
        }
        Ok(Load::Form(form))
    }
}

impl ForumClient {
    /// Asks or changes something as whoever is signed in: the status and the
    /// answer, whatever they are. `path` is on this forum, always.
    pub async fn call(
        &self,
        method: &Method,
        path: &str,
        body: Option<&Value>,
    ) -> Result<(u16, Value), ForumError> {
        let said = Said {
            body,
            ..Said::default()
        };
        self.call_once(method, path, said).await
    }

    async fn call_once(
        &self,
        method: &Method,
        path: &str,
        said: Said<'_>,
    ) -> Result<(u16, Value), ForumError> {
        let url = self.url(path)?;
        if url.origin() != self.origin.origin() {
            return Err(ForumError::Network(format!("{url} isn't on the forum")));
        }
        if method == Method::GET {
            let (status, answer) = self
                .send_to(Method::GET, url, None, Load::Nothing, None, None)
                .await?;
            return Ok((status.as_u16(), answer));
        }
        let (status, answer) = self.write(method, &url, said).await?;
        if status == 401 {
            // The session ended, and its token with it.
            self.forget_token();
        }
        if !is_stale(status, &answer) {
            return Ok((status, answer));
        }
        self.forget_token();
        self.write(method, &url, said).await
    }

    async fn write(
        &self,
        method: &Method,
        url: &Url,
        said: Said<'_>,
    ) -> Result<(u16, Value), ForumError> {
        let token = self.token().await?;
        let (status, answer) = self
            .send_to(
                method.clone(),
                url.clone(),
                Some(&token),
                said.load()?,
                None,
                said.key,
            )
            .await?;
        Ok((status.as_u16(), answer))
    }

    /// A like, a vote, a post or a reply. The forum's answer, or its words for why not.
    pub async fn change(&self, change: &Change) -> Result<Value, ForumError> {
        let (method, path, mut body) = change.request();
        let said = Said::of(change, body.as_ref());
        let (mut status, mut answer) = self.call_once(&method, &path, said).await?;
        let can_prove = body.as_mut().filter(|body| body.is_object());
        if let (true, Some(body)) = (wants_human(status, &answer), can_prove) {
            body["altcha"] = self.human_answer().await?.into();
            (status, answer) = self
                .call_once(&method, &path, Said::of(change, Some(body)))
                .await?;
        }
        good(status, answer)
    }

    /// The forum's copy of a text nobody sent yet: null when there's none (any more).
    pub(super) async fn draft(&self, draft: &Draft) -> Result<Value, ForumError> {
        let path = draft.path();
        let (method, body) = match &draft.copy {
            DraftCopy::Read(_) => (Method::GET, None),
            DraftCopy::Save(text) => (Method::PUT, Some(json!({ "body": text }))),
            DraftCopy::Forget => (Method::DELETE, None),
        };
        let (status, answer) = self.call(&method, &path, body.as_ref()).await?;
        let mut answer = good(status, answer)?;
        Ok(match draft.copy {
            DraftCopy::Read(_) => answer["draft"].take(),
            _ => answer,
        })
    }

    /// Which of these copies this member may still read.
    pub(super) async fn still_visible(&self, kept: &[KeptPost]) -> Result<Value, ForumError> {
        let threads: Vec<Value> = kept
            .iter()
            .map(|(id, replies)| json!({ "id": id, "replies": replies }))
            .collect();
        let body = json!({ "threads": threads });
        let path = "/api/posts/still-visible";
        let (status, answer) = self.call(&Method::POST, path, Some(&body)).await?;
        good(status, answer)
    }

    /// Who is signed in, and how much they didn't read yet; or null. With "app"
    /// when this session came from the browser (browser.rs).
    pub async fn who(&self) -> Result<Value, ForumError> {
        let (status, answer) = self.look("/api/session").await?;
        let mut answer = good(status, answer)?;
        self.remember_token(&answer);
        let unread = answer["unreadNotifications"].take();
        let app = answer["app"].take();
        let mut user = answer["user"].take();
        if user.is_object() {
            user["unreadNotifications"] = unread;
            if app.is_object() {
                user["app"] = app;
            }
        }
        Ok(user)
    }

    /// The password step.
    pub async fn sign_in_as(&self, username: &str, password: &str) -> Result<SignIn, ForumError> {
        const PATH: &str = "/api/auth/login";
        // A session that ended needs a new one to sign in with. And the last try
        // may have worked while its answer got lost: the forum wants that one out first.
        if self.who().await?.is_object() {
            self.sign_out().await?;
        }
        let mut body = json!({ "username": username, "password": password });
        let (mut status, mut answer) = self.call(&Method::POST, PATH, Some(&body)).await?;
        if wants_human(status, &answer) {
            body["altcha"] = self.human_answer().await?.into();
            (status, answer) = self.call(&Method::POST, PATH, Some(&body)).await?;
        }
        if status == 403 && answer["banned"] == true {
            return Err(ForumError::Banned(Box::new(answer)));
        }
        let answer = good(status, answer)?;
        match answer["challenge"].as_str() {
            Some(challenge) if answer["totpRequired"] == true => {
                Ok(SignIn::Code(challenge.to_owned()))
            }
            _ => self.signed_in(&answer).await.map(SignIn::Done),
        }
    }

    /// The code step: six digits from the authenticator, or a backup code.
    pub async fn send_code(&self, challenge: &str, code: &str) -> Result<Value, ForumError> {
        let body = json!({ "challenge": challenge, "code": code });
        let (status, answer) = self
            .call(&Method::POST, "/api/auth/totp", Some(&body))
            .await?;
        self.signed_in(&good(status, answer)?).await
    }

    /// A banned member asks to come back. They have no session, so the name and
    /// the password go along. Some(why): it wants the code of the second step too.
    pub async fn appeal(&self, body: &Value) -> Result<Option<String>, ForumError> {
        let (status, answer) = self.call(&Method::POST, "/api/appeals", Some(body)).await?;
        if status == 401 && answer["totpRequired"] == true && body.get("code").is_none() {
            return Ok(Some(super::session_message(&answer)));
        }
        good(status, answer).map(|_| None)
    }

    /// Ends the session on the forum too, not only here.
    pub async fn sign_out(&self) -> Result<(), ForumError> {
        let (status, answer) = self.call(&Method::POST, "/api/auth/logout", None).await?;
        self.forget_token();
        // 401: it had already ended.
        if status == 401 {
            return Ok(());
        }
        good(status, answer).map(drop)
    }

    /// The session, to put away for the next start. Whoever has it is signed
    /// in, so it belongs where the phone or computer keeps passwords.
    pub fn kept_session(&self) -> Option<String> {
        let cookies = self.jar.cookies(&self.origin)?;
        cookies.to_str().ok().map(str::to_owned)
    }

    /// Goes on with what `kept_session` gave back.
    pub fn keep_session(&self, kept: &str) {
        for cookie in kept.split("; ").filter(|cookie| cookie.contains('=')) {
            self.jar
                .add_cookie_str(&format!("{cookie}; Path=/; Secure; HttpOnly"), &self.origin);
        }
        self.forget_token();
    }

    /// The sign-in's own answer leaves out a lot, like whether there's a second
    /// step, so the session says who it is.
    pub(super) async fn signed_in(&self, answer: &Value) -> Result<Value, ForumError> {
        self.remember_token(answer);
        if !answer["user"].is_object() {
            return Err(ForumError::Json("a sign-in without a member".into()));
        }
        // It worked, whatever happens to this question.
        let user = self.who().await.unwrap_or_default();
        Ok(if user.is_object() {
            user
        } else {
            let mut user = answer["user"].clone();
            if answer["app"].is_object() {
                user["app"] = answer["app"].clone();
            }
            user
        })
    }

    async fn token(&self) -> Result<String, ForumError> {
        let known = self.token.lock().expect("nothing panics with it").clone();
        if let Some(token) = known {
            return Ok(token);
        }
        self.who().await?;
        let token = self.token.lock().expect("nothing panics with it").clone();
        token.ok_or_else(|| ForumError::Json("a session without a token".into()))
    }

    fn remember_token(&self, answer: &Value) {
        let token = answer["csrfToken"].as_str().map(str::to_owned);
        *self.token.lock().expect("nothing panics with it") = token;
    }

    fn forget_token(&self) {
        *self.token.lock().expect("nothing panics with it") = None;
    }
}

/// Every answer has names for what's in it, or is empty. A list or a text would
/// be another kind of server, and taking a name out of one of those panics.
pub(super) fn with_names(answer: Value) -> Result<Value, ForumError> {
    if answer.is_object() || answer.is_null() {
        return Ok(answer);
    }
    Err(ForumError::Json("no names in it".into()))
}

/// The answer, or the forum's own words for why not.
fn good(status: u16, answer: Value) -> Result<Value, ForumError> {
    if (200..300).contains(&status) {
        return with_names(answer);
    }
    Err(ForumError::Http(status, session_message(&answer)))
}

#[cfg(test)]
pub(super) mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    use super::*;

    /// A forum that gives these answers, one after the other, and writes down
    /// what it was asked.
    pub(in super::super) fn forum(
        answers: &[(u16, &str, &str)],
    ) -> (ForumClient, Arc<Mutex<Vec<String>>>) {
        let listener = TcpListener::bind("localhost:0").expect("a free port");
        let origin = format!(
            "http://localhost:{}",
            listener.local_addr().expect("bound").port()
        );
        let asked = Arc::new(Mutex::new(Vec::new()));
        let answers: Vec<String> = answers
            .iter()
            .map(|(status, headers, body)| {
                format!(
                    "HTTP/1.1 {status} x\r\nConnection: close\r\n{headers}Content-Length: {}\r\n\r\n{body}",
                    body.len()
                )
            })
            .collect();
        let log = asked.clone();
        std::thread::spawn(move || {
            for answer in answers {
                let (mut stream, _) = listener.accept().expect("somebody asks");
                let mut text = Vec::new();
                let mut part = [0; 4096];
                loop {
                    let read = stream.read(&mut part).expect("a request");
                    text.extend_from_slice(&part[..read]);
                    let said = String::from_utf8_lossy(&text).to_string();
                    let Some((head, body)) = said.split_once("\r\n\r\n") else {
                        continue;
                    };
                    let length = head
                        .lines()
                        .find_map(|line| {
                            line.to_lowercase()
                                .strip_prefix("content-length: ")?
                                .parse()
                                .ok()
                        })
                        .unwrap_or(0);
                    if body.len() >= length {
                        log.lock().expect("one writer").push(said);
                        break;
                    }
                }
                stream.write_all(answer.as_bytes()).expect("an answer");
            }
        });
        (ForumClient::new(&origin).expect("an origin"), asked)
    }

    const COOKIE: &str = "Set-Cookie: __Host-s=abc; Path=/; Secure; HttpOnly\r\n";

    #[tokio::test]
    async fn two_steps_lead_to_a_session_that_can_be_kept() {
        let (client, asked) = forum(&[
            (200, "", r#"{"user":null,"csrfToken":"guest"}"#),
            (200, "", r#"{"totpRequired":true,"challenge":"c1"}"#),
            (
                200,
                COOKIE,
                r#"{"user":{"username":"moss"},"csrfToken":"own"}"#,
            ),
            (
                200,
                "",
                r#"{"user":{"username":"moss","totpEnabled":true},"csrfToken":"own"}"#,
            ),
            (200, "", r#"{"ok":true}"#),
        ]);
        let step = client.sign_in_as("moss", "pw").await.expect("answers");
        assert!(step == SignIn::Code("c1".into()));
        let user = client.send_code("c1", "123456").await.expect("answers");
        assert_eq!(
            user["totpEnabled"], true,
            "the whole member, not the short one"
        );
        let kept = client.kept_session().expect("a cookie");
        assert_eq!(kept, "__Host-s=abc");
        client
            .call(&Method::POST, "/api/x", None)
            .await
            .expect("answers");
        let asked = asked.lock().expect("done").clone();
        assert!(asked[1].contains("x-csrf-token: guest"));
        assert!(
            asked[2].contains(r#""challenge":"c1""#) && asked[2].contains(r#""code":"123456""#)
        );
        assert!(
            asked[4].contains("x-csrf-token: own") && asked[4].contains("cookie: __Host-s=abc")
        );
        assert!(asked[4].contains("origin: http://localhost:"));
    }

    #[tokio::test]
    async fn a_banned_member_hears_why_and_can_appeal() {
        let (client, asked) = forum(&[
            (200, "", r#"{"user":null,"csrfToken":"guest"}"#),
            (
                403,
                "",
                r#"{"error":"banned right now","banned":true,"reason":"too loud","expiresAt":null}"#,
            ),
            (401, "", r#"{"error":"the code too","totpRequired":true}"#),
            (200, "", r#"{"user":null,"csrfToken":"guest"}"#),
            (401, "", r#"{"error":"wrong code","totpRequired":true}"#),
            (200, "", r#"{"user":null,"csrfToken":"guest"}"#),
            (201, "", r#"{"appeal":{"id":1}}"#),
        ]);
        let Err(error @ ForumError::Banned(_)) = client.sign_in_as("moss", "pw").await else {
            panic!("they can't come in");
        };
        assert_eq!(error.message(), "banned right now");
        let mut body = json!({ "username": "moss", "password": "pw", "body": "sorry" });
        let wants = client.appeal(&body).await.expect("answers");
        assert_eq!(wants.as_deref(), Some("the code too"));
        body["code"] = "123456".into();
        assert!(client.appeal(&body).await.is_err(), "that one was wrong");
        assert_eq!(client.appeal(&body).await.expect("answers"), None);
        let asked = asked.lock().expect("done").clone();
        assert!(asked[2].starts_with("POST /api/appeals") && asked[2].contains("origin: "));
    }

    #[tokio::test]
    async fn a_kept_session_goes_along_after_a_new_start() {
        let (client, asked) = forum(&[(200, "", r#"{"user":{"id":1},"csrfToken":"t"}"#)]);
        client.keep_session("__Host-s=abc");
        assert_eq!(client.who().await.expect("answers")["id"], 1);
        assert!(asked.lock().expect("done")[0].contains("cookie: __Host-s=abc"));
    }

    #[tokio::test]
    async fn an_old_token_is_replaced_once() {
        let stale = (403, "", r#"{"code":"csrf_stale","error":"old"}"#);
        let (client, asked) = forum(&[
            (200, "", r#"{"csrfToken":"a"}"#),
            stale,
            (200, "", r#"{"csrfToken":"b"}"#),
            stale,
        ]);
        let (status, _) = client
            .call(&Method::DELETE, "/api/x", None)
            .await
            .expect("answers");
        assert_eq!(status, 403);
        assert!(asked.lock().expect("done")[3].contains("x-csrf-token: b"));
    }

    #[tokio::test]
    async fn a_wrong_password_says_what_the_forum_said() {
        let (client, _) = forum(&[
            (200, "", r#"{"csrfToken":"a"}"#),
            (401, "", r#"{"error":"nope"}"#),
        ]);
        let error = client.sign_in_as("moss", "pw").await.err().expect("no");
        assert_eq!(error.to_string(), "401: nope");
    }

    #[tokio::test]
    async fn signing_in_works_after_a_session_that_ended() {
        let (client, asked) = forum(&[
            (200, "", r#"{"user":{"id":1},"csrfToken":"old"}"#),
            (401, "", r#"{"error":"ran out"}"#),
            (200, "", r#"{"user":null,"csrfToken":"guest"}"#),
            (200, "", r#"{"user":{"id":1},"csrfToken":"own"}"#),
            (500, "", "{}"),
        ]);
        let (status, _) = client
            .call(&Method::POST, "/api/x", None)
            .await
            .expect("answers");
        assert_eq!(status, 401);
        let step = client.sign_in_as("moss", "pw").await.expect("answers");
        let known = step == SignIn::Done(json!({ "id": 1 }));
        assert!(known, "the sign-in's own answer is enough");
        assert!(asked.lock().expect("done")[3].contains("x-csrf-token: guest"));
    }

    #[tokio::test]
    async fn a_sign_in_whose_answer_got_lost_is_ended_first() {
        let (client, asked) = forum(&[
            (200, "", r#"{"user":{"id":1},"csrfToken":"own"}"#),
            (200, "", r#"{"ok":true}"#),
            (200, "", r#"{"user":null,"csrfToken":"guest"}"#),
            (401, "", r#"{"error":"nope"}"#),
        ]);
        assert!(client.sign_in_as("fern", "pw").await.is_err());
        let asked = asked.lock().expect("done").clone();
        assert!(asked[1].starts_with("POST /api/auth/logout"));
        assert!(asked[3].contains("x-csrf-token: guest"));
    }

    #[tokio::test]
    async fn it_never_asks_another_place() {
        let client = ForumClient::new("https://forum.example").expect("an origin");
        for path in ["https://evil.example/api/x", "//evil.example/api/x"] {
            assert!(client.call(&Method::GET, path, None).await.is_err());
        }
    }
}
