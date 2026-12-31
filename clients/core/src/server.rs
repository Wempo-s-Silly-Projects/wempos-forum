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

//! Which forum this is and what it can do. The apps work with every Wempo's
//! Forum since 1.0 and with Forum Classic, so they ask first and hide what an
//! older one doesn't have. The list is clients/cli/versions.txt, which explains
//! itself; the Node terminal app reads the same file.
//!
//! Every forum gets a `ForumClient` of its own, so a password or a cookie of
//! one never goes to another.

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::ForumError;
use crate::session::ForumClient;

/// The forum somebody starts with.
pub const HOME: &str = "https://wempos-forum.com";
/// What forums call the session cookie: 4.5.0 and up, everything before that, and Classic.
pub const COOKIES: [&str; 3] = [
    "__Host-wempo_session",
    "wempo_session",
    "wempos_forum_classic_session",
];
/// What a forum up to 5.97 says about an address it doesn't have.
pub const NO_ADDRESS: &str = "That API endpoint does not exist.";
const LIST: &str = include_str!("../../cli/versions.txt");

/// "wempos-forum.com" or a whole address, as an origin. Plain http only on this computer.
pub fn clean_origin(text: &str) -> Result<String, ForumError> {
    let text = text.trim();
    let address = if text.contains("://") {
        text.to_string()
    } else {
        format!("https://{text}")
    };
    let url = Url::parse(&address)
        .ok()
        .filter(|url| ["https", "http"].contains(&url.scheme()))
        .ok_or_else(|| ForumError::Server(format!("\"{text}\" isn't a website.")))?;
    if url.scheme() == "http"
        && !["localhost", "127.0.0.1", "[::1]"].contains(&url.host_str().unwrap_or_default())
    {
        return Err(ForumError::Server(
            "that address has no https, so your password would travel in the open. use https."
                .into(),
        ));
    }
    Ok(url.origin().ascii_serialization())
}

/// A forum that isn't on the main line: what `like` has, without some addresses.
struct Other {
    like: &'static str,
    without: HashSet<String>,
}

struct Versions {
    names: Vec<&'static str>,
    since: HashMap<String, usize>,
    others: HashMap<&'static str, Other>,
}

/// An address without the names in it: "GET /api/posts/{}".
fn plain(address: &str) -> String {
    let mut out = String::new();
    let mut is_name = false;
    for letter in address.split('?').next().unwrap_or_default().chars() {
        is_name = is_name && letter != '}';
        if !is_name {
            out.push(letter);
        }
        is_name = is_name || letter == '{';
    }
    out
}

fn versions() -> &'static Versions {
    static READ: OnceLock<Versions> = OnceLock::new();
    READ.get_or_init(|| {
        let mut all = Versions {
            names: Vec::new(),
            since: HashMap::new(),
            others: HashMap::new(),
        };
        let mut other = None;
        for line in LIST.lines() {
            if let Some(heading) = line.strip_prefix("## ") {
                let (name, like) = heading.split_once(" like ").unwrap_or((heading, ""));
                other = (!like.is_empty()).then_some(name);
                if other.is_some() {
                    let without = HashSet::new();
                    all.others.insert(name, Other { like, without });
                } else {
                    all.names.push(name);
                }
            } else if !line.is_empty() && !line.starts_with('#') {
                let mut words = line.trim_start_matches("- ").split(' ');
                let address = plain(&format!(
                    "{} {}",
                    words.next().unwrap_or_default(),
                    words.next().unwrap_or_default()
                ));
                if let Some(other) = other.and_then(|name| all.others.get_mut(name)) {
                    other.without.insert(address);
                    continue;
                }
                let at = all.names.len() - 1;
                let inputs: Vec<_> = words.map(|input| format!("{address} {input}")).collect();
                if inputs.is_empty() {
                    all.since.insert(address, at);
                }
                all.since
                    .extend(inputs.into_iter().map(|input| (input, at)));
            }
        }
        all
    })
}

fn numbers(name: &str) -> Option<Vec<u32>> {
    let parts: Option<Vec<u32>> = name.split('.').map(|part| part.parse().ok()).collect();
    parts.filter(|parts| parts.len() == 3)
}

/// The place of a version in the list. One nobody knows counts as the newest.
fn place_of(names: &[&str], version: &str) -> usize {
    if let Some(at) = names.iter().position(|name| *name == version) {
        return at;
    }
    numbers(version).map_or(names.len(), |wanted| {
        names
            .iter()
            .rposition(|name| numbers(name).is_some_and(|numbers| numbers <= wanted))
            .unwrap_or_default()
    })
}

/// Nothing when a forum with that version has the address ("GET /api/posts/{post}")
/// and takes that input, or else the version it came with. Something the list
/// doesn't know is there.
pub fn missing_since(version: &str, address: &str, input: Option<&str>) -> Option<&'static str> {
    let all = versions();
    // A copy of the forum may put its own mark behind the version: 5.97.0+my.fork
    let clean = version.split('+').next().unwrap_or_default();
    let other = all.others.get(clean);
    let address = plain(address);
    let since = |what: &str| all.since.get(what).copied();
    let came = since(&address).max(input.and_then(|input| since(&format!("{address} {input}"))));
    let is_gone = other.is_some_and(|other| other.without.contains(&address));
    let place = place_of(&all.names, other.map_or(clean, |other| other.like));
    (is_gone || came.is_some_and(|came| came > place)).then(|| all.names[came.unwrap_or_default()])
}

/// "that came with 5.39.0", or "that came after 5.1XTENDED".
pub fn came_with(name: &str) -> String {
    if name.starts_with("after ") {
        format!("came {name}")
    } else {
        format!("came with {name}")
    }
}

/// An older forum's captcha, that goes along with a sign-in or a post: 2.0 to
/// 5.97.1, and Classic. Some answer `GET /api/altcha/challenge`, and the answer
/// to that goes in the body as `altcha`. The others need a browser.
pub fn wants_human(status: u16, body: &Value) -> bool {
    let said = body["error"]
        .as_str()
        .unwrap_or_default()
        .to_ascii_lowercase();
    status == 403
        && (body["code"] == "human_check_required" || said.starts_with("human verification"))
}

/// The token ran out: ask for the session again. Older forums only have words for it.
pub fn is_stale(status: u16, body: &Value) -> bool {
    let said = body["error"]
        .as_str()
        .unwrap_or_default()
        .to_ascii_lowercase();
    status == 403
        && (body["code"] == "csrf_stale" || said.starts_with("your security token is out of date"))
}

/// The version in the answer to `GET /api/version`. An error when it takes one
/// more question: see `version_without_a_name`.
pub fn version_said(status: u16, body: &Value) -> Option<String> {
    match body["version"].as_str() {
        Some(version) if status == 200 => Some(one_line(version, 40)),
        _ if status == 404 && body["error"] == NO_ADDRESS => None,
        _ => Some(String::new()),
    }
}

/// Before 2.2.0 it didn't say. Notifications came with 2.0.0, so the status
/// `GET /api/me/notifications` gives a guest tells which one it is.
pub fn version_without_a_name(status: u16) -> String {
    if status == 404 { "1.0.0" } else { "2.0.0" }.into()
}

/// Whether an answer to `GET /api/session` comes from a Wempo's Forum, also one that's closed right now.
pub fn is_forum(status: u16, body: &Value) -> bool {
    match status {
        200 => body["csrfToken"].is_string(),
        401 => body["error"] == "captcha required",
        503 => body["error"].is_string(),
        _ => false,
    }
}

/// A name from a forum, short and on one line. Whoever runs it chose the letters.
pub fn one_line(text: &str, most: usize) -> String {
    let is_hidden = |letter: &char| {
        letter.is_control()
            || matches!(letter, '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{2069}' | '\u{feff}')
    };
    let line = text.lines().next().unwrap_or_default();
    line.chars()
        .filter(|letter| !is_hidden(letter))
        .take(most)
        .collect()
}

/// The version in a forum's front page, where newer ones write "5.3XTENDED@1a2b3c4".
pub fn version_in_page(build: &str) -> Option<String> {
    let version = build.split('@').next().unwrap_or_default().trim();
    // Only the version has a dot; a build of its own is letters and numbers.
    let is_version =
        version.starts_with(|first: char| first.is_ascii_digit()) && version.contains('.');
    is_version.then(|| one_line(version, 40))
}

/// One forum somebody can use.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Server {
    /// Like "https://wempos-forum.com". The name to keep its sign-in under.
    pub origin: String,
    /// What the people there call it. Empty when it didn't say.
    pub name: String,
    /// Like "5.97.14" or "3.1.0classic". Empty when it didn't say, and then it counts as the newest.
    pub version: String,
}

impl Server {
    /// Goes to look: is there a forum at this address, and which one?
    pub async fn check(address: &str) -> Result<Self, ForumError> {
        let origin = clean_origin(address)?;
        let client = ForumClient::new(&origin)?;
        let (status, body) = client.look("/api/session").await?;
        if !is_forum(status, &body) {
            return Err(ForumError::Server(format!(
                "{origin} doesn't look like a Wempo's Forum."
            )));
        }
        let (status, body) = client.look("/api/version").await?;
        let version = match version_said(status, &body) {
            Some(version) => version,
            None => version_without_a_name(client.look("/api/me/notifications").await?.0),
        };
        let mut server = Self {
            origin,
            name: String::new(),
            version,
        };
        if server.has("GET /api/branding") {
            let (_, body) = client.look("/api/branding").await?;
            server.name = one_line(body["name"].as_str().unwrap_or_default(), 60);
        }
        Ok(server)
    }

    /// Whether it has an address, written like in clients/cli/versions.txt:
    /// `server.has("PUT /api/posts/{post}/bookmark")`.
    pub fn has(&self, address: &str) -> bool {
        missing_since(&self.version, address, None).is_none()
    }

    /// Whether it also takes something there: `server.takes("GET /api/posts", "board=polls")`.
    pub fn takes(&self, address: &str, input: &str) -> bool {
        missing_since(&self.version, address, Some(input)).is_none()
    }

    pub fn is_classic(&self) -> bool {
        self.version.ends_with("classic")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_this_computer_may_go_without_https() {
        let clean = |text| clean_origin(text).expect("fine");
        assert_eq!(clean("wempos-forum.com/c/help"), "https://wempos-forum.com");
        assert_eq!(
            clean(" https://me:secret@Forum.example:443/x "),
            "https://forum.example"
        );
        assert_eq!(clean("http://localhost:8787"), "http://localhost:8787");
        assert!(clean_origin("http://wempos-forum.com").is_err());
        assert!(clean_origin("file:///etc/passwd").is_err());
        assert!(clean_origin("").is_err());
    }

    // The Node version runs these too.
    #[test]
    fn an_older_forum_lacks_what_came_later() {
        let examples: Vec<Value> =
            serde_json::from_str(include_str!("../../cli/tests/versions.json")).expect("fine");
        for one in examples {
            let version = one["version"].as_str().expect("a version");
            let address = one["address"].as_str().expect("an address");
            let found = missing_since(version, address, one["input"].as_str());
            assert_eq!(
                found.map(came_with).as_deref(),
                one["came"].as_str(),
                "{one}"
            );
        }
    }

    #[test]
    fn the_front_page_says_the_version() {
        assert_eq!(
            version_in_page("5.3XTENDED@1a2b").as_deref(),
            Some("5.3XTENDED")
        );
        assert_eq!(
            version_in_page("6.0 Alpha 3").as_deref(),
            Some("6.0 Alpha 3")
        );
        assert_eq!(version_in_page("1a2b3c4"), None);
        assert_eq!(version_in_page(""), None);
    }

    #[test]
    fn a_name_stays_on_its_line() {
        assert_eq!(one_line("a \u{1b}[31mb\u{202e}c\nd", 60), "a [31mbc");
    }
}
