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

//! The live connection: one websocket to `/api/live`, as `public/js/core/live.js`
//! has it. The forum says "something changed", and whoever cares asks the normal
//! way for the rest. While it's up the app doesn't ask every few minutes.

use std::hash::{BuildHasher, RandomState};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use reqwest::header::{HeaderValue, COOKIE, ORIGIN};
use reqwest::Url;
use serde_json::{json, Value};
use tokio::net::TcpStream;
use tokio::sync::watch;
use tokio::time::{sleep, sleep_until, timeout, Instant};
use tokio_tungstenite::{connect_async_with_config, MaybeTlsStream, WebSocketStream};
use tungstenite::client::IntoClientRequest;
use tungstenite::protocol::WebSocketConfig;
use tungstenite::Message;

use crate::error::ForumError;

/// The hub says something at least every 50 seconds.
const SILENCE: Duration = Duration::from_secs(130);
const OPENING: Duration = Duration::from_secs(20);
const FIRST_RETRY: Duration = Duration::from_secs(5);
const LAST_RETRY: Duration = Duration::from_secs(15 * 60);
/// A connection that held this long was fine: the next try is a quick one.
const STEADY: Duration = Duration::from_secs(60);
/// Nobody asks for a new reply in the same second as all the others.
const SPREAD_FOR_ONE: u64 = 20;
const SPREAD_MOST: u64 = 5_000;
const BIGGEST: usize = 1 << 20;

/// What the app wants to hear about.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Tune {
    pub on: bool,
    /// The post that's open; its new replies are worth a word.
    pub post: Option<i64>,
    /// Who listens. Somebody else needs a connection of their own.
    pub who: Option<i64>,
}

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// The connection itself, and how it went so far.
#[derive(Default)]
pub(crate) struct Line {
    socket: Option<Socket>,
    who: Option<i64>,
    watched: Option<i64>,
    opened: Option<Instant>,
    failures: u32,
    /// Not again before this.
    until: Option<Instant>,
}

/// Something between 0 and 1.
fn chance() -> f64 {
    let (rolled, most) = (RandomState::new().hash_one(0) >> 11, 1u64 << 53);
    rolled as f64 / most as f64
}

/// Spread out, so a release doesn't bring everybody back in one second.
fn pause(failures: u32, chance: f64) -> Duration {
    let longest = FIRST_RETRY.saturating_mul(2u32.saturating_pow(failures));
    longest.min(LAST_RETRY).mul_f64(0.1 + 0.9 * chance)
}

fn address(origin: &Url) -> Result<Url, ForumError> {
    let mut url = origin.clone();
    let scheme = match url.scheme() {
        "http" => "ws",
        "https" => "wss",
        other => {
            return Err(ForumError::Live(format!(
                "{other} isn't an http(s) origin, so there's no websocket for it"
            )))
        }
    };
    url.set_scheme(scheme)
        .map_err(|()| ForumError::Live("that origin can't have a websocket".into()))?;
    url.set_path("/api/live");
    Ok(url)
}

/// `cookies` says who it is; the forum only answers its own pages, so the
/// address of the forum goes along as well.
async fn connect(origin: &Url, cookies: Option<HeaderValue>) -> Result<Socket, ForumError> {
    let trouble = |error: tungstenite::Error| ForumError::Live(error.to_string());
    let mut request = address(origin)?
        .as_str()
        .into_client_request()
        .map_err(trouble)?;
    let own = HeaderValue::from_str(&origin.origin().ascii_serialization())
        .map_err(|error| ForumError::Live(error.to_string()))?;
    request.headers_mut().insert(ORIGIN, own);
    if let Some(cookies) = cookies {
        request.headers_mut().insert(COOKIE, cookies);
    }
    let limits = WebSocketConfig::default()
        .max_message_size(Some(BIGGEST))
        .max_frame_size(Some(BIGGEST));
    let (socket, _) = connect_async_with_config(request, Some(limits), false)
        .await
        .map_err(trouble)?;
    Ok(socket)
}

/// The next thing the forum says. The socket answers pings by itself.
async fn next_event(socket: &mut Socket) -> Result<Value, ForumError> {
    loop {
        let frame = socket.next().await;
        let frame = frame.ok_or_else(|| ForumError::Live("it was closed".into()))?;
        match frame.map_err(|error| ForumError::Live(error.to_string()))? {
            // What makes no sense is nothing to hang up for.
            Message::Text(text) => {
                let event = serde_json::from_str(&text).ok();
                return Ok(event.filter(Value::is_object).unwrap_or_else(|| json!({})));
            }
            Message::Close(_) => return Err(ForumError::Live("it was closed".into())),
            _ => {}
        }
    }
}

impl Line {
    fn hang_up(&mut self) {
        (self.socket, self.watched, self.opened) = (None, None, None);
    }

    fn lost(&mut self) {
        let held = self.opened.is_some_and(|since| since.elapsed() >= STEADY);
        if held {
            self.failures = 0;
        }
        self.hang_up();
        self.until = Some(Instant::now() + pause(self.failures, chance()));
        self.failures = self.failures.saturating_add(1);
    }

    /// Waits for the next thing the forum says. Null: nobody wants to know any
    /// more. After an error the next call waits a while before it tries again.
    pub(crate) async fn listen(
        &mut self,
        origin: &Url,
        cookies: impl Fn() -> Option<HeaderValue>,
        mut tune: watch::Receiver<Tune>,
    ) -> Result<Value, ForumError> {
        loop {
            let wanted = *tune.borrow_and_update();
            if !wanted.on {
                self.hang_up();
                return Ok(Value::Null);
            }
            if self.who != wanted.who {
                *self = Self {
                    who: wanted.who,
                    ..Self::default()
                };
            }
            let Some(socket) = &mut self.socket else {
                if let Some(until) = self.until {
                    tokio::select! {
                        () = sleep_until(until) => self.until = None,
                        _ = tune.changed() => {}
                    }
                    continue;
                }
                let opened = timeout(OPENING, connect(origin, cookies())).await;
                let opened = opened
                    .map_err(|_| ForumError::Live("it took too long".into()))
                    .flatten();
                match opened {
                    Ok(socket) => {
                        (self.socket, self.opened) = (Some(socket), Some(Instant::now()));
                        continue;
                    }
                    Err(error) => {
                        self.lost();
                        return Err(error);
                    }
                }
            };
            if self.watched != wanted.post {
                let watch = json!({ "watch": wanted.post.unwrap_or_default() });
                if let Err(error) = socket.send(Message::text(watch.to_string())).await {
                    self.lost();
                    return Err(ForumError::Live(error.to_string()));
                }
                self.watched = wanted.post;
            }
            let heard = tokio::select! {
                heard = timeout(SILENCE, next_event(socket)) => heard,
                _ = tune.changed() => continue,
            };
            let heard = heard
                .map_err(|_| ForumError::Live("it went quiet".into()))
                .flatten();
            match &heard {
                Ok(event) if event["t"] == "reply" => {
                    let readers = event["n"].as_u64().unwrap_or(1);
                    let most = readers.saturating_mul(SPREAD_FOR_ONE).min(SPREAD_MOST);
                    sleep(Duration::from_millis(most).mul_f64(chance())).await;
                }
                Ok(_) => {}
                Err(_) => self.lost(),
            }
            return heard;
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use tokio::net::TcpListener;
    use tokio::sync::Mutex;
    use tungstenite::handshake::server::{Request, Response};

    use super::*;

    const ON: Tune = Tune {
        on: true,
        post: None,
        who: Some(7),
    };

    #[test]
    fn only_a_forum_on_the_web_has_one() {
        let url = |origin: &str| address(&origin.parse().unwrap());
        assert_eq!(
            url("https://wempos-forum.com").unwrap().as_str(),
            "wss://wempos-forum.com/api/live"
        );
        assert!(url("wempos-forum:/not-http").is_err());
    }

    #[test]
    fn every_try_waits_longer_up_to_a_quarter_of_an_hour() {
        assert_eq!(pause(0, 1.0), FIRST_RETRY);
        assert_eq!(pause(2, 1.0), FIRST_RETRY * 4);
        assert_eq!(pause(u32::MAX, 1.0), LAST_RETRY);
        assert!(pause(0, 0.0) >= Duration::from_millis(500));
        assert!((0.0..1.0).contains(&chance()));
    }

    #[tokio::test]
    async fn it_says_who_it_is_and_what_is_open_and_hangs_up_when_told() {
        let server = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin: Url = format!("http://{}", server.local_addr().unwrap())
            .parse()
            .unwrap();
        let heard = Arc::new(Mutex::new(vec![]));
        let (notes, own) = (heard.clone(), origin.clone());
        tokio::spawn(async move {
            let (stream, _) = server.accept().await.unwrap();
            #[allow(clippy::result_large_err)]
            let check = |request: &Request, answer: Response| {
                let said = |name| request.headers()[name].to_str().unwrap().to_owned();
                assert_eq!(said(ORIGIN) + "/", own.as_str());
                assert_eq!(said(COOKIE), "a=b");
                assert_eq!(request.uri().path(), "/api/live");
                Ok(answer)
            };
            let mut socket = tokio_tungstenite::accept_hdr_async(stream, check)
                .await
                .unwrap();
            for said in [r#"{"t":"hello","unread":2}"#, "soup"] {
                socket.send(Message::text(said)).await.unwrap();
            }
            while let Some(Ok(Message::Text(text))) = socket.next().await {
                notes.lock().await.push(text.to_string());
                socket
                    .send(Message::text(r#"{"t":"reply","id":9}"#))
                    .await
                    .unwrap();
            }
            notes.lock().await.push("closed".into());
        });
        let (tuner, tune) = watch::channel(ON);
        let mut line = Line::default();
        let cookies = || Some(HeaderValue::from_static("a=b"));
        let hello = line.listen(&origin, cookies, tune.clone()).await.unwrap();
        assert_eq!(hello["unread"], 2);
        let odd = line.listen(&origin, cookies, tune.clone()).await.unwrap();
        assert_eq!(odd, json!({}), "that's no reason to hang up");
        tuner.send_replace(Tune {
            post: Some(5),
            ..ON
        });
        let reply = line.listen(&origin, cookies, tune.clone()).await.unwrap();
        assert_eq!(reply["id"], 9);
        tuner.send_replace(Tune::default());
        let end = line.listen(&origin, cookies, tune).await.unwrap();
        assert!(end.is_null() && line.socket.is_none());
        sleep(Duration::from_millis(50)).await;
        assert_eq!(*heard.lock().await, [r#"{"watch":5}"#, "closed"]);
    }

    #[tokio::test]
    async fn a_forum_that_is_not_there_gets_a_rest() {
        // Something listens there, but it isn't a forum. With https the
        // encryption is set up as well.
        let server = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin: Url = format!("https://{}", server.local_addr().unwrap())
            .parse()
            .unwrap();
        tokio::spawn(async move { while server.accept().await.is_ok() {} });
        let (_tuner, tune) = watch::channel(ON);
        let mut line = Line::default();
        let answer = line.listen(&origin, || None, tune).await;
        assert!(matches!(answer, Err(ForumError::Live(_))));
        assert!(line.until.is_some() && line.failures == 1);
    }
}
