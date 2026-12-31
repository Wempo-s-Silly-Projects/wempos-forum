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

//! Talks to one forum, like clients/cli/src/forum.js, and keeps the session in
//! the same file, so both versions share one sign-in. Never a password.

use std::cell::RefCell;
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::time::Duration;

use reqwest::blocking::{multipart, Client, Response};
use reqwest::header::HeaderMap;
use reqwest::{redirect, Method, Url};
use serde_json::{json, Map, Value};
use wempos_forum_core::altcha::Challenge;

use crate::commands::{oops, Fine, Oops};
use crate::values::{Body, Request};

const COOKIE: &str = "__Host-wempo_session";
const CLIENT: &str = concat!("cli-rust/", env!("CARGO_PKG_VERSION"));
const MOST_TRIES: u64 = 20_000_000;
const NEEDS_BROWSER: &str = "the forum has its browser captcha on, and this app can't do that one. until the forum lets apps in, you can read without signing in: feed, board and post work.";

/// "wempos-forum.com" or a whole address, as an origin. Plain http only on this computer.
pub fn site_origin(text: &str) -> Fine<String> {
    let address = if text.contains("://") {
        text.to_string()
    } else {
        format!("https://{text}")
    };
    let url = Url::parse(&address)
        .ok()
        .filter(|url| ["https", "http"].contains(&url.scheme()))
        .ok_or_else(|| Oops::new(format!("\"{text}\" isn't a website.")))?;
    if url.scheme() == "http"
        && !["localhost", "127.0.0.1", "[::1]"].contains(&url.host_str().unwrap_or_default())
    {
        return oops(
            "that address has no https, so your password would travel in the open. use https.",
        );
    }
    Ok(url.origin().ascii_serialization())
}

fn kept_file() -> PathBuf {
    let set = |name: &str| {
        std::env::var_os(name)
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
    };
    let base = set("XDG_CONFIG_HOME")
        .or_else(|| if cfg!(windows) { set("APPDATA") } else { None })
        .or_else(|| set("HOME").map(|home| home.join(".config")))
        .unwrap_or_default();
    base.join("wempos-forum").join("sessions.json")
}

fn read_kept() -> Fine<Map<String, Value>> {
    let file = kept_file();
    let trouble = |why: String| {
        Oops::new(format!(
            "couldn't read {} ({why}). delete it and sign in again.",
            file.display()
        ))
    };
    match fs::read_to_string(&file) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Map::new()),
        Err(error) => Err(trouble(error.to_string())),
        Ok(text) => serde_json::from_str(&text).map_err(|_| trouble("it isn't valid JSON".into())),
    }
}

/// Saves what changed. `cookie` is the one this program knew: when another one
/// signed in or out since then, that newer sign-in stays as it is.
fn keep(site: &str, cookie: Option<&str>, changes: &[(&str, Option<&str>)]) -> Fine<()> {
    let file = kept_file();
    let mut all = read_kept()?;
    let before = all
        .get(site)
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    let had = |key: &str| before.get(key).and_then(Value::as_str);
    if had("cookie") != cookie || changes.iter().all(|(key, value)| had(key) == *value) {
        return Ok(());
    }
    all.insert(site.into(), Value::Object(changed(before.clone(), changes)));
    let write = || -> std::io::Result<()> {
        let mut making = fs::DirBuilder::new();
        making.recursive(true);
        #[cfg(unix)]
        std::os::unix::fs::DirBuilderExt::mode(&mut making, 0o700);
        making.create(file.parent().expect("a folder"))?;
        let fresh = file.with_extension(format!("json.{}", std::process::id()));
        // Leftovers would keep their own permissions.
        let _ = fs::remove_file(&fresh);
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        options
            .open(&fresh)?
            .write_all(format!("{}\n", serde_json::to_string_pretty(&all)?).as_bytes())?;
        fs::rename(&fresh, &file)
    };
    write().map_err(|error| {
        Oops::new(format!(
            "couldn't keep your sign-in in {}: {error}.",
            file.display()
        ))
    })
}

fn changed(
    mut session: Map<String, Value>,
    changes: &[(&str, Option<&str>)],
) -> Map<String, Value> {
    for (key, value) in changes {
        match value {
            Some(value) => session.insert((*key).into(), json!(value)),
            None => session.shift_remove(*key),
        };
    }
    session
}

pub struct Reply {
    pub status: u16,
    pub headers: HeaderMap,
    pub bytes: Vec<u8>,
    pub body: Value,
}

impl Reply {
    pub fn header(&self, name: &str) -> &str {
        self.headers
            .get(name)
            .and_then(|value| value.to_str().ok())
            .unwrap_or_default()
    }

    /// What it says went wrong, in words.
    fn trouble(&self) -> String {
        let said = |key: &str| self.body[key].as_str().unwrap_or_default().to_string();
        if self.status == 401 && said("error") == "captcha required" {
            return NEEDS_BROWSER.into();
        }
        let mut lines = vec![if said("error").is_empty() {
            format!("the forum answered {} and didn't say why.", self.status)
        } else {
            said("error")
        }];
        for (key, name) in [
            ("reason", "reason"),
            ("expiresAt", "until"),
            ("caseId", "case"),
        ] {
            if !said(key).is_empty() {
                lines.push(format!("{name}: {}", said(key)));
            }
        }
        if self.status == 429 && !self.header("Retry-After").is_empty() {
            lines.push(format!(
                "try again in {} seconds",
                self.header("Retry-After")
            ));
        }
        lines.join("\n")
    }
}

pub struct Forum {
    pub site: String,
    kept: RefCell<Map<String, Value>>,
    http: Client,
}

impl Forum {
    pub fn new(site: String) -> Fine<Self> {
        let kept = read_kept()?
            .get(&site)
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        let mut building = Client::builder();
        if site.starts_with("http://") {
            // A forum on this computer: a proxy would get to read the password.
            building = building.no_proxy();
        }
        let http = building
            .redirect(redirect::Policy::none())
            .timeout(Duration::from_secs(30))
            .user_agent(format!("wempos-forum-cli ({CLIENT})"))
            .build()
            .map_err(|error| Oops::new(error.to_string()))?;
        Ok(Self {
            site,
            kept: RefCell::new(kept),
            http,
        })
    }

    pub fn kept(&self, key: &str) -> Option<String> {
        self.kept
            .borrow()
            .get(key)
            .and_then(Value::as_str)
            .map(String::from)
    }

    fn remember(&self, changes: &[(&str, Option<&str>)]) -> Fine<()> {
        let cookie = self.kept("cookie");
        let next = changed(self.kept.borrow().clone(), changes);
        self.kept.replace(next);
        keep(&self.site, cookie.as_deref(), changes)
    }

    fn take_cookie(&self, reply: &Response) -> Fine<()> {
        let start = format!("{COOKIE}=");
        for line in reply
            .headers()
            .get_all("Set-Cookie")
            .iter()
            .filter_map(|line| line.to_str().ok())
        {
            let Some(rest) = line.strip_prefix(&start) else {
                continue;
            };
            let value = rest.split(';').next().unwrap_or_default();
            let is_gone = value.is_empty()
                || line
                    .split(';')
                    .any(|part| part.trim().eq_ignore_ascii_case("max-age=0"));
            return if is_gone {
                self.remember(&[("cookie", None), ("csrf", None), ("me", None)])
            } else {
                self.remember(&[("cookie", Some(value))])
            };
        }
        Ok(())
    }

    fn once(&self, request: &Request, accept: &str, key: &str) -> Fine<Reply> {
        let url = Url::parse(&format!("{}{}", self.site, request.path))
            .ok()
            .filter(|url| url.origin().ascii_serialization() == self.site)
            .ok_or_else(|| Oops::new("that address isn't on this forum."))?;
        let is_write = request.method != "GET";
        let method = Method::from_bytes(request.method.as_bytes()).expect("a method");
        let mut asking = self
            .http
            .request(method, url)
            .header("Accept", accept)
            .header("X-Wempo-Client", CLIENT);
        if let Some(cookie) = self.kept("cookie") {
            asking = asking.header("Cookie", format!("{COOKIE}={cookie}"));
        }
        if let Some(altcha) = self.kept("altcha") {
            asking = asking.header("X-Altcha-Solution", altcha);
        }
        if is_write {
            asking = asking
                .header("Origin", &self.site)
                .header("X-CSRF-Token", self.kept("csrf").unwrap_or_default())
                .header("Idempotency-Key", key);
        }
        asking = match &request.body {
            Body::None => asking,
            Body::Json(value) => asking
                .header("Content-Type", "application/json")
                .body(value.to_string()),
            Body::Bytes(bytes) => asking.body(bytes.clone()),
            Body::Form { files, fields } => {
                let mut form = multipart::Form::new();
                for (name, value) in fields.as_object().into_iter().flatten() {
                    let values = value
                        .as_array()
                        .cloned()
                        .unwrap_or_else(|| vec![value.clone()]);
                    for one in values {
                        form = form.text(
                            name.clone(),
                            one.as_str().map_or_else(|| one.to_string(), String::from),
                        );
                    }
                }
                for (name, file) in files {
                    let bytes = fs::read(file).map_err(|error| {
                        Oops::new(format!("couldn't read {}: {error}.", file.display()))
                    })?;
                    let file_name = file
                        .file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .into_owned();
                    form = form.part(
                        name.clone(),
                        multipart::Part::bytes(bytes).file_name(file_name),
                    );
                }
                asking.multipart(form)
            }
        };
        let unreachable = |error: reqwest::Error| {
            let why = if error.is_timeout() {
                "it took too long".into()
            } else {
                error.without_url().to_string()
            };
            Oops::new(format!(
                "couldn't reach {} ({why}).{}",
                self.site,
                if is_write {
                    " check if it went through before you try again."
                } else {
                    ""
                }
            ))
        };
        let reply = asking.send().map_err(unreachable)?;
        self.take_cookie(&reply)?;
        let (status, headers) = (reply.status().as_u16(), reply.headers().clone());
        let bytes = reply.bytes().map_err(unreachable)?.to_vec();
        let is_json = headers
            .get("Content-Type")
            .and_then(|value| value.to_str().ok())
            .is_some_and(|kind| kind.contains("json"));
        let body = if is_json {
            serde_json::from_slice(&bytes).map_err(|_| {
                Oops::new(if is_write {
                    "the forum's answer got cut off. check if it went through before you try again."
                } else {
                    "the forum's answer got cut off. try again."
                })
            })?
        } else {
            Value::Null
        };
        Ok(Reply {
            status,
            headers,
            bytes,
            body,
        })
    }

    /// Asks, does the app captcha when the forum wants it, and gets a fresh token when the old one ran out.
    fn answered(&self, request: &Request, accept: &str) -> Fine<Reply> {
        let key = uuid::Uuid::new_v4().to_string();
        let mut reply = self.once(request, accept, &key)?;
        if reply.status == 403
            && reply.body["code"] == "captcha_required"
            && reply.body["challenge"].is_string()
        {
            let trouble = |_| {
                Oops::new(
                    "the forum sent a captcha this version can't solve. update it and try again.",
                )
            };
            let mut challenge = Challenge::parse(&reply.body).map_err(trouble)?;
            challenge.max_number = challenge.max_number.min(MOST_TRIES);
            let number = challenge.solve().map_err(trouble)?;
            self.remember(&[("altcha", Some(&challenge.solution(number)))])?;
            reply = self.once(request, accept, &key)?;
        }
        if reply.status == 403 && reply.body["code"] == "csrf_stale" {
            self.session()?;
            reply = self.once(request, accept, &key)?;
        }
        match reply.status {
            200..=299 => Ok(reply),
            300..=399 => oops("the forum sent this somewhere else, so it stopped here."),
            status => Err(Oops {
                message: reply.trouble(),
                status,
                code: reply.body["code"].as_str().unwrap_or_default().into(),
            }),
        }
    }

    /// Who's signed in here. Also gets the token that writes need.
    pub fn session(&self) -> Fine<Value> {
        let request = Request {
            method: "GET".into(),
            path: "/api/session".into(),
            body: Body::None,
        };
        let mut session = self.answered(&request, "application/json")?.body;
        if let Some(token) = session
            .as_object_mut()
            .and_then(|all| all.shift_remove("csrfToken"))
        {
            let me = session["user"]["id"].as_i64().map(|id| id.to_string());
            self.remember(&[("csrf", token.as_str()), ("me", me.as_deref())])?;
        }
        Ok(session)
    }

    pub fn ask(&self, request: &Request, accept: &str) -> Fine<Reply> {
        if request.method != "GET" && self.kept("csrf").is_none() {
            self.session()?;
        }
        self.answered(request, accept)
    }

    pub fn get(&self, path: &str) -> Fine<Value> {
        let request = Request {
            method: "GET".into(),
            path: path.into(),
            body: Body::None,
        };
        Ok(self.ask(&request, "application/json")?.body)
    }

    pub fn post(&self, path: &str, body: Value) -> Fine<Value> {
        let request = Request {
            method: "POST".into(),
            path: path.into(),
            body: Body::Json(body),
        };
        Ok(self.ask(&request, "application/json")?.body)
    }

    pub fn forget(&self) -> Fine<()> {
        self.remember(&[("cookie", None), ("csrf", None), ("me", None)])
    }
}

#[cfg(test)]
mod tests {
    use super::site_origin;

    #[test]
    fn only_this_computer_may_go_without_https() {
        assert_eq!(
            site_origin("wempos-forum.com/c/help").expect("fine"),
            "https://wempos-forum.com"
        );
        assert_eq!(
            site_origin("http://localhost:8787").expect("fine"),
            "http://localhost:8787"
        );
        assert!(site_origin("http://wempos-forum.com").is_err());
        assert!(site_origin("file:///etc/passwd").is_err());
    }
}
