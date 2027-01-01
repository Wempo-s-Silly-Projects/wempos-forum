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

//! Signing in on the website, in the browser: this program never sees the
//! password. The same as ../../cli/src/app-signin.js.

use std::env::var_os;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::mpsc::{channel, Sender};
use std::thread;
use std::time::Duration;

use base64::prelude::{Engine, BASE64_URL_SAFE_NO_PAD};
use reqwest::Url;
use sha2::{Digest, Sha256};

use crate::commands::{oops, Fine, Oops};

const WAIT: Duration = Duration::from_secs(5 * 60);
/// A browser may open a connection and say nothing.
const SILENCE: Duration = Duration::from_secs(10);
/// Every program on 127.0.0.1 gets the cookies of all of them, so there can be a lot.
const MOST_BYTES: u64 = 65_536;
const SYSTEM: &str = if cfg!(target_os = "macos") {
    "Mac"
} else if cfg!(windows) {
    "Windows"
} else if cfg!(target_os = "linux") {
    "Linux"
} else {
    "computer"
};

/// Is there a browser on this computer that can come back to this program?
pub fn has_browser_here() -> bool {
    let has = |name| var_os(name).is_some_and(|value| !value.is_empty());
    !has("SSH_CONNECTION")
        && (cfg!(any(target_os = "macos", windows)) || has("DISPLAY") || has("WAYLAND_DISPLAY"))
}

/// New for every try. The verifier never leaves this program, except to trade the code.
pub struct Try {
    pub verifier: String,
    pub state: String,
}

impl Try {
    pub fn new() -> Fine<Self> {
        let secret = || {
            let mut bytes = [0u8; 32];
            getrandom::fill(&mut bytes)
                .map_err(|_| Oops::new("this computer couldn't make a secret. try again."))?;
            Fine::Ok(BASE64_URL_SAFE_NO_PAD.encode(bytes))
        };
        Ok(Self {
            verifier: secret()?,
            state: secret()?,
        })
    }

    /// The page to open. The website shows `device`, so it's only the kind of computer, not its name.
    pub fn page(&self, site: &str, port: Option<u16>, desk: bool) -> String {
        let challenge = BASE64_URL_SAFE_NO_PAD.encode(Sha256::digest(&self.verifier));
        let port = port.map_or_else(String::new, |port| format!("&port={port}"));
        let desk = if desk { "&desk=1" } else { "" };
        format!(
            "{site}/app-signin?app=cli&challenge={challenge}&state={}{port}&device={SYSTEM}+terminal{desk}",
            self.state
        )
    }
}

#[derive(Debug, PartialEq)]
enum Answer {
    Code(String),
    Denied,
}

/// What the browser came back with, or None when it's nothing of ours.
fn read_answer(first_line: &str, state: &str) -> Option<Answer> {
    let path = first_line.strip_prefix("GET ")?.split(' ').next()?;
    let url = Url::parse("http://127.0.0.1").ok()?.join(path).ok()?;
    let said = |name: &str| {
        url.query_pairs()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.into_owned())
    };
    if url.path() != "/" || said("state")? != state {
        return None;
    }
    if said("error").is_some_and(|error| !error.is_empty()) {
        return Some(Answer::Denied);
    }
    said("code")
        .filter(|code| (1..=200).contains(&code.len()))
        .map(Answer::Code)
}

fn talk(stream: TcpStream, state: &str, found: &Sender<Answer>) -> std::io::Result<()> {
    stream.set_read_timeout(Some(SILENCE))?;
    stream.set_write_timeout(Some(SILENCE))?;
    // Bytes, because a header from another program's cookie can be anything.
    let mut reader = BufReader::new(stream.try_clone()?.take(MOST_BYTES));
    let mut first = vec![];
    reader.read_until(b'\n', &mut first)?;
    let first = String::from_utf8_lossy(&first).into_owned();
    // The rest is read too, or the browser may not get the answer.
    let mut line = vec![];
    while reader.read_until(b'\n', &mut line)? > 2 {
        line.clear();
    }
    let answer = read_answer(&first, state);
    let (status, text) = match answer {
        None => ("404 Not Found", "nothing here.\n"),
        Some(Answer::Denied) => (
            "200 OK",
            "okay, nobody got signed in. you can close this tab.\n",
        ),
        Some(Answer::Code(_)) => (
            "200 OK",
            "that's it! you can close this tab and go back to your terminal.\n",
        ),
    };
    let said = write!(
        &stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{text}",
        text.len()
    );
    // It counts, even when the browser didn't wait for the page.
    if let Some(answer) = answer {
        let _ = found.send(answer);
    }
    said
}

/// Waits on 127.0.0.1 for the browser: `show(port)` opens the page. Gives the code.
pub fn code_from_browser(state: &str, show: impl FnOnce(u16)) -> Fine<String> {
    let trouble =
        |error: std::io::Error| Oops::new(format!("couldn't wait for the browser: {error}."));
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(trouble)?;
    let port = listener.local_addr().map_err(trouble)?.port();
    let (found, answers) = channel();
    let mine = state.to_string();
    // It ends with the program, right after the sign-in.
    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let (found, mine) = (found.clone(), mine.clone());
            thread::spawn(move || talk(stream, &mine, &found));
        }
    });
    show(port);
    match answers.recv_timeout(WAIT) {
        Ok(Answer::Code(code)) => Ok(code),
        Ok(Answer::Denied) => oops("okay, you said no on the website, so nobody got signed in."),
        Err(_) => oops("nobody came back from the browser in 5 minutes. try again: signin"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_our_own_answer_counts() {
        let answer = |path: &str| read_answer(&format!("GET {path} HTTP/1.1"), "mine");
        assert_eq!(
            answer("/?code=a&state=mine"),
            Some(Answer::Code("a".into()))
        );
        assert_eq!(answer("/?error=denied&state=mine"), Some(Answer::Denied));
        for path in [
            "/",
            "/?code=a",
            "/?code=a&state=other",
            "/x?code=a&state=mine",
            "/?code=&state=mine",
            "//?code=a&state=mine",
        ] {
            assert_eq!(answer(path), None, "{path}");
        }
        assert_eq!(
            read_answer("POST /?code=a&state=mine HTTP/1.1", "mine"),
            None
        );
    }
}
