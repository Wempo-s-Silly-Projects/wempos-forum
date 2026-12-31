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

//! How a computer hears back from the browser after a sign-in: the forum sends
//! it to a port here that only this computer can reach. Whatever isn't the
//! answer to this try gets an empty page, and the waiting goes on.

use std::net::Ipv4Addr;
use std::time::Duration;

use reqwest::Url;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::task::JoinSet;
use tokio::time::timeout;

use crate::error::ForumError;
use crate::session::{BrowserTry, Returned};

/// The forum's page works this long too.
const PATIENCE: Duration = Duration::from_secs(5 * 60);
/// Browsers like to open a line and say nothing.
const ONE_LINE: Duration = Duration::from_secs(10);
/// Cookies of anything else that runs on this computer come along.
const REQUEST_MAX: usize = 64 << 10;
const AT_ONCE: usize = 8;

pub struct Listener {
    listener: TcpListener,
    port: u16,
}

/// What the page in the browser says when it's done.
#[derive(Debug, Clone)]
pub struct Farewell {
    pub yes: String,
    pub no: String,
}

impl Listener {
    /// On a port the system picks.
    pub async fn open() -> Result<Self, ForumError> {
        let failed = |error: std::io::Error| ForumError::Network(error.to_string());
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await;
        let listener = listener.map_err(failed)?;
        let port = listener.local_addr().map_err(failed)?.port();
        Ok(Self { listener, port })
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    /// The answer to this try, or nothing after five minutes.
    pub async fn answer(self, tried: &BrowserTry, farewell: &Farewell) -> Option<Returned> {
        let waiting = async {
            let mut open = JoinSet::new();
            loop {
                tokio::select! {
                    line = self.listener.accept(), if open.len() < AT_ONCE => {
                        // One that broke off right away is no reason to stop.
                        let Ok((line, _)) = line else { continue };
                        let (tried, farewell) = (tried.clone(), farewell.clone());
                        open.spawn(async move {
                            timeout(ONE_LINE, serve(line, self.port, &tried, &farewell)).await
                        });
                    }
                    Some(done) = open.join_next() => {
                        if let Ok(Ok(Some(answer))) = done {
                            return answer;
                        }
                    }
                }
            }
        };
        timeout(PATIENCE, waiting).await.ok()
    }
}

async fn serve(
    mut line: TcpStream,
    port: u16,
    tried: &BrowserTry,
    farewell: &Farewell,
) -> Option<Returned> {
    let mut asked = Vec::new();
    let mut part = [0; 1024];
    while !asked.windows(4).any(|end| end == b"\r\n\r\n") {
        let read = line.read(&mut part).await.ok()?;
        if read == 0 || asked.len() + read > REQUEST_MAX {
            return None;
        }
        asked.extend_from_slice(&part[..read]);
    }
    let answer = read_answer(&String::from_utf8_lossy(&asked), port, tried);
    let (status, text) = match &answer {
        Returned::Code(_) => ("200 OK", farewell.yes.as_str()),
        Returned::Denied => ("200 OK", farewell.no.as_str()),
        Returned::NotOurs => ("404 Not Found", ""),
    };
    // The answer counts, also when the browser is gone before its page came.
    let _ = line.write_all(page(status, text).as_bytes()).await;
    let _ = line.shutdown().await;
    (answer != Returned::NotOurs).then_some(answer)
}

fn read_answer(asked: &str, port: u16, tried: &BrowserTry) -> Returned {
    let mut first = asked.lines().next().unwrap_or_default().split(' ');
    let (Some("GET"), Some(path)) = (first.next(), first.next()) else {
        return Returned::NotOurs;
    };
    if path != "/" && !path.starts_with("/?") {
        return Returned::NotOurs;
    }
    match Url::parse(&format!("http://127.0.0.1:{port}{path}")) {
        Ok(address) => tried.read(&address),
        Err(_) => Returned::NotOurs,
    }
}

/// A page with one line on it, and nothing of the address it was opened with.
fn page(status: &str, text: &str) -> String {
    let text = text
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    let body = format!(
        "<!doctype html><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>Wempo\u{2019}s Forum</title><style>:root{{color-scheme:light dark}}body{{font:1.25rem \"Comic Sans MS\",\"Comic Neue\",sans-serif;max-width:30rem;margin:20vh auto;padding:0 1rem;text-align:center}}</style><p dir=\"auto\">{text}</p>"
    );
    format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::session::Asker;

    fn state(tried: &BrowserTry) -> String {
        let forum = "https://forum.example".parse().expect("an address");
        let page = tried.address(&forum, &Asker::default()).expect("a page");
        let mut all = page.query_pairs();
        let state = all.find(|(name, _)| name == "state");
        state.expect("in every address").1.into_owned()
    }

    async fn say(port: u16, asked: &str) -> String {
        let mut line = TcpStream::connect((Ipv4Addr::LOCALHOST, port))
            .await
            .expect("somebody listens");
        let asked = format!("{asked} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n");
        line.write_all(asked.as_bytes()).await.expect("a line");
        let mut answer = String::new();
        line.read_to_string(&mut answer).await.expect("an answer");
        answer
    }

    #[tokio::test]
    async fn only_this_trys_answer_ends_the_waiting() {
        let tried = BrowserTry::new().expect("random numbers");
        let state = state(&tried);
        let farewell = Farewell {
            yes: "done <3 & bye".into(),
            no: "okay".into(),
        };
        let listener = Listener::open().await.expect("a free port");
        let port = listener.port();
        let waiting = tokio::spawn(async move { listener.answer(&tried, &farewell).await });
        // Says nothing, and doesn't keep the others waiting.
        let _silent = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).await;
        for other in [
            "GET /favicon.ico".to_owned(),
            "GET /?code=abc&state=other".into(),
            format!("POST /?code=abc&state={state}"),
            format!("GET /else?code=abc&state={state}"),
            "nonsense".into(),
        ] {
            let answer = say(port, &other).await;
            assert!(answer.starts_with("HTTP/1.1 404 "), "{other}: {answer}");
        }
        let answer = say(port, &format!("GET /?code=abc-1&state={state}")).await;
        assert!(answer.starts_with("HTTP/1.1 200 ") && answer.contains("done &lt;3 &amp; bye"));
        assert!(!answer.contains("abc-1") && !answer.contains(&state));
        assert!(waiting.await.expect("it ends") == Some(Returned::Code("abc-1".into())));
        assert!(TcpStream::connect((Ipv4Addr::LOCALHOST, port))
            .await
            .is_err());
    }

    #[tokio::test]
    async fn a_no_is_an_answer_too() {
        let tried = BrowserTry::new().expect("random numbers");
        let asked = format!("GET /?error=denied&state={}", state(&tried));
        let farewell = Farewell {
            yes: "done".into(),
            no: "okay".into(),
        };
        let listener = Listener::open().await.expect("a free port");
        let port = listener.port();
        let (answer, said) = tokio::join!(listener.answer(&tried, &farewell), say(port, &asked));
        assert!(answer == Some(Returned::Denied) && said.contains("okay"));
    }
}
