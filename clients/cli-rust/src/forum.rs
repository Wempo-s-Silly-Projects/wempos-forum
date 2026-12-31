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
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use reqwest::blocking::{multipart, Client, Response};
use reqwest::header::HeaderMap;
use reqwest::{redirect, Method, Url};
use serde_json::{json, Map, Value};
use wempos_forum_core::altcha::Challenge;
use wempos_forum_core::server::{
    is_stale, version_said, version_without_a_name, wants_human, COOKIES, NO_ADDRESS,
};
use wempos_forum_core::ForumError;

use crate::commands::{oops, Fine, Oops};
use crate::now;
use crate::show::relative_time;
use crate::values::{Body, Request};
use crate::words::Words;

pub const CLIENT: &str = concat!("cli-rust/", env!("CARGO_PKG_VERSION"));
const NEEDS_BROWSER: &str = "the forum has its browser captcha on, and this app can't do that one. you can read without signing in: feed, board and post work. to sign in, try just: signin (that goes through the website, where the forum has that). if it has API keys, make one there (settings, security) and come in with: signin --key";
const OLD_CAPTCHA: &str = "this forum has a captcha there that needs a browser, and this app can't do that one. reading works without it: feed, board and post.";
const WHOAMI: &str = "/api/key/whoami";
/// The files things are kept in.
pub const SESSIONS: &str = "sessions.json";
pub const FORUMS: &str = "forums.json";
const MEMORY: &str = "memory.json";
pub const OFFLINE: &str = "offline.json";
const MOST_WAIT: Duration = Duration::from_secs(10);
const OLD_LOCK: Duration = Duration::from_secs(3);

impl From<ForumError> for Oops {
    fn from(error: ForumError) -> Self {
        Self::new(error.to_string())
    }
}

fn kept_file(name: &str) -> PathBuf {
    let set = |name: &str| {
        std::env::var_os(name)
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
    };
    let base = set("XDG_CONFIG_HOME")
        .or_else(|| if cfg!(windows) { set("APPDATA") } else { None })
        .or_else(|| set("HOME").map(|home| home.join(".config")))
        .unwrap_or_default();
    base.join("wempos-forum").join(name)
}

pub fn read_kept(name: &str) -> Fine<Map<String, Value>> {
    let file = kept_file(name);
    let trouble = |why: String| {
        Oops::new(format!(
            "couldn't read {} ({why}). {}",
            file.display(),
            if name == SESSIONS {
                "delete it and sign in again."
            } else {
                "fix it, or delete it to start over."
            }
        ))
    };
    match fs::read_to_string(&file) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Map::new()),
        Err(error) => Err(trouble(error.to_string())),
        Ok(text) => match serde_json::from_str(&text) {
            Ok(all) => Ok(all),
            // Only handy, so a broken one doesn't stop the program. What's in it isn't lost.
            Err(_) if [MEMORY, OFFLINE].contains(&name) => {
                let bad = file.with_extension("json.bad");
                fs::rename(&file, &bad).map_err(|error| trouble(error.to_string()))?;
                eprintln!(
                    "{} isn't valid JSON. it's {} now, and a new one starts empty.",
                    file.display(),
                    bad.display()
                );
                Ok(Map::new())
            }
            Err(_) => Err(trouble("it isn't valid JSON".into())),
        },
    }
}

/// Lets go of the files when it's dropped.
struct Lock(PathBuf);

impl Drop for Lock {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

/// While this is held no other one of this program, Node or Rust, changes the
/// files here. Two that read, change and save at once would lose one's change.
fn lock() -> Fine<Lock> {
    let file = kept_file("lock");
    let trouble = |error: std::io::Error| {
        Oops::new(format!(
            "couldn't save in {}: {error}.",
            file.parent().unwrap_or(&file).display()
        ))
    };
    make_folder(&file).map_err(trouble)?;
    let start = Instant::now();
    loop {
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        match options.open(&file) {
            Ok(_) => return Ok(Lock(file)),
            Err(error) => {
                use std::io::ErrorKind::{AlreadyExists, PermissionDenied};
                // Windows refuses while another one is taking its lock away.
                if ![AlreadyExists, PermissionDenied].contains(&error.kind())
                    || start.elapsed() > MOST_WAIT
                {
                    return Err(trouble(error));
                }
            }
        }
        // Saving takes milliseconds, so an old lock is from one that crashed.
        let age = fs::metadata(&file)
            .and_then(|about| about.modified())
            .ok()
            .and_then(|made| made.elapsed().ok());
        if age.is_some_and(|age| age > OLD_LOCK) {
            let _ = fs::remove_file(&file);
        }
        std::thread::sleep(Duration::from_millis(5));
    }
}

fn make_folder(file: &Path) -> std::io::Result<()> {
    let mut making = fs::DirBuilder::new();
    making.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut making, 0o700);
    making.create(file.parent().expect("a folder"))
}

/// Changes one of those files. `change` gets what's there now.
pub fn change_kept(name: &str, change: impl FnOnce(&mut Map<String, Value>)) -> Fine<()> {
    let _lock = lock()?;
    let mut all = read_kept(name)?;
    change(&mut all);
    save(name, &all)
}

/// Saves what changed. `cookie` is the one this program knew: when another one
/// signed in or out since then, that newer sign-in stays as it is.
fn keep(site: &str, cookie: Option<&str>, changes: &[(&str, Option<&str>)]) -> Fine<()> {
    let next = |all: &Map<String, Value>| {
        let before = all
            .get(site)
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        let had = |key: &str| before.get(key).and_then(Value::as_str);
        let is_news =
            had("cookie") == cookie && changes.iter().any(|(key, value)| had(key) != *value);
        is_news.then(|| Value::Object(changed(before.clone(), changes)))
    };
    if next(&read_kept(SESSIONS)?).is_none() {
        return Ok(());
    }
    change_kept(SESSIONS, |all| {
        if let Some(session) = next(all) {
            all.insert(site.into(), session);
        }
    })
}

/// Small things this computer remembers for somebody, like their last searches.
/// `who` is a member's id on `site`. Without both it's for everybody here.
fn place_of(place: Option<(&str, &str)>) -> String {
    place.map_or("everybody".into(), |(site, who)| format!("{site} {who}"))
}

pub fn recall(place: Option<(&str, &str)>) -> Fine<Value> {
    Ok(read_kept(MEMORY)?
        .remove(&place_of(place))
        .unwrap_or_else(|| json!({})))
}

/// Saves what changed. Null takes something away.
pub fn remember(place: Option<(&str, &str)>, changes: Value) -> Fine<()> {
    change_kept(MEMORY, |all| {
        let mine = all.entry(place_of(place)).or_insert_with(|| json!({}));
        if let (Some(mine), Value::Object(changes)) = (mine.as_object_mut(), changes) {
            mine.extend(changes);
            mine.retain(|_, value| !value.is_null());
        }
    })
}

/// Forgets the sign-in there, and what was remembered.
pub fn drop_session(site: &str) -> Fine<()> {
    change_kept(SESSIONS, |all| {
        all.shift_remove(site);
    })?;
    change_kept(MEMORY, |all| {
        all.retain(|place, _| !place.starts_with(&format!("{site} ")));
    })
}

pub fn is_signed_in(site: &str) -> Fine<bool> {
    Ok(read_kept(SESSIONS)?
        .get(site)
        .is_some_and(|kept| kept["me"].is_string()))
}

fn save(name: &str, all: &Map<String, Value>) -> Fine<()> {
    let file = kept_file(name);
    let write = || -> std::io::Result<()> {
        let fresh = file.with_extension(format!("json.{}", std::process::id()));
        // Leftovers would keep their own permissions.
        let _ = fs::remove_file(&fresh);
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        options
            .open(&fresh)?
            .write_all(format!("{}\n", serde_json::to_string_pretty(all)?).as_bytes())?;
        fs::rename(&fresh, &file)
    };
    write().map_err(|error| Oops::new(format!("couldn't write {}: {error}.", file.display())))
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
    fn trouble(&self, words: &Words) -> String {
        let said = |key: &str| self.body[key].as_str().unwrap_or_default().to_string();
        if wants_human(self.status, &self.body) {
            return OLD_CAPTCHA.into();
        }
        if self.status == 401 && said("error") == "captcha required" {
            return NEEDS_BROWSER.into();
        }
        let plain = if said("error").is_empty() {
            format!("the forum answered {} and didn't say why.", self.status)
        } else {
            said("error")
        };
        // The reader's own words for it, by its code.
        let mut lines = vec![words.say(&error_key(&said("code")), &plain, &[])];
        for (key, name) in [("reason", "reason"), ("caseId", "case")] {
            if !said(key).is_empty() {
                lines.push(format!("{name}: {}", said(key)));
            }
        }
        if self.body["banned"] == true {
            let until = &self.body["expiresAt"];
            lines.push(if until.is_i64() {
                format!("you're back {}", relative_time(until, now(), words, false))
            } else {
                "no end date is set".into()
            });
            lines.push("ask them to lift it: appeal <your name>".into());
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

/// "post_not_found" is "errors.postNotFound" in the website's texts.
fn error_key(code: &str) -> String {
    let mut parts = code.split('_');
    let first = parts.next().unwrap_or_default().to_string();
    let rest = parts.map(|part| {
        let mut letters = part.chars();
        let first = letters.next().map(|letter| letter.to_ascii_uppercase());
        first.into_iter().chain(letters).collect::<String>()
    });
    format!("errors.{}", first + &rest.collect::<String>())
}

pub struct Forum {
    pub site: String,
    pub words: RefCell<Words>,
    kept: RefCell<Map<String, Value>>,
    http: Client,
}

impl Forum {
    pub fn new(site: String) -> Fine<Self> {
        let kept = read_kept(SESSIONS)?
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
            words: RefCell::default(),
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

    /// Signed in with an API key instead of a password. It never travels together with a cookie.
    pub fn has_key(&self) -> bool {
        self.kept.borrow().contains_key("key")
    }

    /// The id of who's signed in, from the last time the forum said so.
    pub fn me(&self) -> Option<i64> {
        self.kept("me")?.parse().ok()
    }

    /// Signs in with a key made on the website. Gives { id, username, role, scopes }.
    pub fn use_key(&self, key: &str) -> Fine<Value> {
        let is_key = key.strip_prefix("wk_").is_some_and(|rest| {
            (16..=200).contains(&rest.len())
                && rest
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b"_-".contains(&byte))
        });
        if !is_key {
            return oops("that doesn't look like an API key. they start with wk_.");
        }
        let only_key = Map::from_iter([("key".to_string(), json!(key))]);
        let before = self.kept.replace(only_key);
        let answer = self.answered(&Request::get(WHOAMI), "application/json", None);
        self.kept.replace(before);
        let user = answer?.body;
        let Some(id) = user["id"].as_i64() else {
            return oops("the forum didn't say whose key that is.");
        };
        self.remember(&[
            ("cookie", None),
            ("name", None),
            ("csrf", None),
            ("key", Some(key)),
            ("me", Some(&id.to_string())),
        ])?;
        Ok(user)
    }

    /// Can people sign in to apps on this forum's website?
    pub fn has_app_sign_in(&self) -> Fine<bool> {
        // Asked without the API key: a key may not ask this, and it may be gone.
        let before = self.kept.borrow().clone();
        if self.has_key() {
            self.kept.replace(Map::new());
        }
        let answer = self.look("/api/app-signin");
        self.kept.replace(before);
        let (status, body) = answer?;
        Ok(status == 200 && body["version"] == 1)
    }

    /// Trades the website's code for a session of this program's own. Gives who that is.
    pub fn redeem(&self, verifier: &str, code: &str) -> Fine<Value> {
        // A key never travels together with a cookie. An old cookie just gets replaced.
        if self.has_key() {
            self.forget()?;
        }
        let request = Request {
            method: "POST".into(),
            path: "/api/app-signin/redeem".into(),
            body: Body::Json(json!({ "verifier": verifier, "code": code })),
        };
        let mut body = self.answered(&request, "application/json", None)?.body;
        let (Some(_), Some(id), Some(csrf)) = (
            self.kept("cookie"),
            body["user"]["id"].as_i64(),
            body["csrfToken"].as_str(),
        ) else {
            return oops("that didn't sign you in. try again.");
        };
        self.remember(&[("csrf", Some(csrf)), ("me", Some(&id.to_string()))])?;
        Ok(body["user"].take())
    }

    fn key_session(&self) -> Fine<Value> {
        let user = self.get(WHOAMI)?;
        let may_count = user["scopes"]
            .as_array()
            .is_some_and(|all| all.contains(&json!("unread")));
        let unread = if may_count {
            self.get("/api/key/unread")?["unread"].take()
        } else {
            json!(0)
        };
        Ok(json!({ "user": user, "unreadNotifications": unread }))
    }

    /// The website's texts in one language, or null.
    pub fn texts(&self, code: &str) -> Fine<Value> {
        let (status, body) = self.look(&format!("/locales/{code}.json"))?;
        Ok(if status == 200 { body } else { Value::Null })
    }

    fn take_cookie(&self, reply: &Response) -> Fine<()> {
        if self.has_key() {
            return Ok(());
        }
        for line in reply
            .headers()
            .get_all("Set-Cookie")
            .iter()
            .filter_map(|line| line.to_str().ok())
        {
            let Some((name, rest)) = line
                .split_once('=')
                .filter(|(name, _)| COOKIES.contains(name))
            else {
                continue;
            };
            let value = rest.split(';').next().unwrap_or_default();
            let is_gone = value.is_empty()
                || line
                    .split(';')
                    .any(|part| part.trim().eq_ignore_ascii_case("max-age=0"));
            return if is_gone {
                self.forget()
            } else {
                let name = Some(name).filter(|name| *name != COOKIES[0]);
                self.remember(&[("cookie", Some(value)), ("name", name)])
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
        if let Some(key) = self.kept("key") {
            asking = asking.bearer_auth(key);
        } else {
            if let Some(cookie) = self.kept("cookie") {
                let name = self.kept("name").unwrap_or_else(|| COOKIES[0].into());
                asking = asking.header("Cookie", format!("{name}={cookie}"));
            }
            if let Some(altcha) = self.kept("altcha") {
                asking = asking.header("X-Altcha-Solution", altcha);
            }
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
            let next = if is_write {
                " check if it went through before you try again."
            } else {
                ""
            };
            Oops {
                is_offline: true,
                ..Oops::new(format!("couldn't reach {} ({why}).{next}", self.site))
            }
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
    /// The forum does two with the same `key` once.
    fn answered(&self, request: &Request, accept: &str, key: Option<&str>) -> Fine<Reply> {
        let key = key.map_or_else(|| uuid::Uuid::new_v4().to_string(), String::from);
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
            let challenge = Challenge::parse(&reply.body).map_err(trouble)?;
            let number = challenge.solve().map_err(trouble)?;
            self.remember(&[("altcha", Some(&challenge.solution(number)))])?;
            reply = self.once(request, accept, &key)?;
        }
        if wants_human(reply.status, &reply.body) {
            // Some older ones have a captcha an app can do. The answer goes in with the rest.
            let asked = self.once(
                &Request::get("/api/altcha/challenge"),
                "application/json",
                &key,
            )?;
            if asked.status == 200 {
                let challenge = Challenge::parse(&asked.body)?;
                let altcha = challenge.solution(challenge.solve()?);
                reply = self.once(&request.with("altcha", &altcha), accept, &key)?;
            }
        }
        if is_stale(reply.status, &reply.body) {
            self.session()?;
            reply = self.once(request, accept, &key)?;
        }
        match reply.status {
            200..=299 => Ok(reply),
            300..=399 => oops("the forum sent this somewhere else, so it stopped here."),
            status => Err(Oops {
                message: reply.trouble(&self.words.borrow()),
                status,
                code: reply.body["code"].as_str().unwrap_or_default().into(),
                is_no_address: reply.body["error"] == NO_ADDRESS
                    || reply.body["code"] == "api_not_found",
                is_offline: false,
            }),
        }
    }

    /// Who's signed in here. Also gets the token that writes need.
    pub fn session(&self) -> Fine<Value> {
        if self.has_key() {
            return self.key_session();
        }
        let request = Request::get("/api/session");
        let mut session = self.answered(&request, "application/json", None)?.body;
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
        self.ask_once(request, accept, None)
    }

    pub fn ask_once(&self, request: &Request, accept: &str, key: Option<&str>) -> Fine<Reply> {
        if request.method != "GET" && self.kept("csrf").is_none() && !self.has_key() {
            self.session()?;
        }
        self.answered(request, accept, key)
    }

    pub fn get(&self, path: &str) -> Fine<Value> {
        Ok(self.ask(&Request::get(path), "application/json")?.body)
    }

    pub fn post(&self, path: &str, body: Value) -> Fine<Value> {
        let request = Request {
            method: "POST".into(),
            path: path.into(),
            body: Body::Json(body),
        };
        Ok(self.ask(&request, "application/json")?.body)
    }

    /// Only looks: the status and the answer, whatever it is.
    pub fn look(&self, path: &str) -> Fine<(u16, Value)> {
        let reply = self.once(&Request::get(path), "application/json", "")?;
        Ok((reply.status, reply.body))
    }

    /// Its version, like "5.97.14" or "3.1.0classic". Empty when it won't say.
    pub fn version(&self) -> Fine<String> {
        let (status, body) = self.look("/api/version")?;
        match version_said(status, &body) {
            Some(version) => Ok(version),
            None => Ok(version_without_a_name(
                self.look("/api/me/notifications")?.0,
            )),
        }
    }

    pub fn forget(&self) -> Fine<()> {
        self.remember(&[
            ("key", None),
            ("cookie", None),
            ("name", None),
            ("csrf", None),
            ("me", None),
        ])
    }
}

/// Trouble with it is nobody's problem.
pub fn send_crash(site: &str, report: &Value) {
    let mut building = Client::builder()
        .redirect(redirect::Policy::none())
        .timeout(Duration::from_secs(3))
        .user_agent("wempos-forum-cli");
    if site.starts_with("http://") {
        building = building.no_proxy();
    }
    if let Ok(http) = building.build() {
        let _ = http
            .post(format!("{site}/api/client-errors"))
            .header("Origin", site)
            .header("Content-Type", "application/json")
            .body(report.to_string())
            .send();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saving_at_the_same_time_loses_nothing() {
        let home = std::env::temp_dir().join(format!("wf-rs-{}", std::process::id()));
        std::env::set_var("XDG_CONFIG_HOME", &home);
        std::thread::scope(|scope| {
            for who in 0..4 {
                scope.spawn(move || {
                    for turn in 0..40 {
                        remember(None, json!({ (format!("{who}-{turn}")): turn })).unwrap();
                    }
                    let site = format!("https://{who}.example");
                    keep(&site, None, &[("cookie", Some("a"))]).unwrap();
                });
            }
        });
        assert_eq!(recall(None).unwrap().as_object().unwrap().len(), 160);
        assert_eq!(read_kept(SESSIONS).unwrap().len(), 4);
        // One that crashed while it was saving doesn't stop the rest for good.
        fs::File::create(kept_file("lock"))
            .unwrap()
            .set_modified(std::time::UNIX_EPOCH)
            .unwrap();
        remember(None, json!({ "after": 1 })).unwrap();
        assert!(!kept_file("lock").exists());
        fs::remove_dir_all(home).unwrap();
    }
}
