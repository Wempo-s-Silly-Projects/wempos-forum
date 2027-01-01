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

//! Wempo's Forum in a terminal: the experimental Rust version of clients/cli.
//! Both read the same commands.txt. Only in Node: browse, completion and update.

mod app_signin;
mod commands;
mod extras;
mod forum;
mod markdown;
mod newcomer;
mod offline;
mod pass_on;
mod show;
mod values;
mod words;
mod writing;

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::io::{stderr, stdin, stdout, BufRead, IsTerminal, Read, Write};
use std::path::PathBuf;
use std::process::{Command as Program, ExitCode, Stdio};
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::{json, Map, Value};
use wempos_forum_core::server::{came_with, clean_origin, is_forum, missing_since, one_line, HOME};

use commands::{
    find_command, oops, plain_usage, read_catalogue, sort_inputs, Command, Fine, Fixed, Kind, Oops,
    Raw,
};
use forum::{change_kept, drop_session, is_signed_in, read_kept, remember, Forum, FORUMS};
use offline::forget_offline;
use pass_on::{quote_line, share_page};
use show::{clean_text, safe_json, Show};
use values::{build_request, fill, read_all, read_post, Body, Help, Request, Typed};

/// Two minutes: everyone shares the forum's requests for the day.
const WATCH: Duration = Duration::from_secs(120);
/// How long a forum's version is remembered, in milliseconds like the Node version writes it.
const DAY_MS: i64 = 86_400_000;

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_secs() as i64)
}
fn at_keyboard() -> bool {
    stdin().is_terminal() && stderr().is_terminal()
}

fn has_looks() -> bool {
    stdout().is_terminal() && std::env::var_os("NO_COLOR").is_none_or(|value| value.is_empty())
}

/// Prints a line. A reader that left early, like `head`, is fine.
fn say(text: &str) {
    if writeln!(stdout(), "{text}").is_err() {
        std::process::exit(0);
    }
}

fn ask_line(question: &str) -> Fine<String> {
    if at_keyboard() {
        eprint!("{question} ");
        let _ = stderr().flush();
    }
    let mut line = String::new();
    match stdin().lock().read_line(&mut line) {
        Ok(0) | Err(_) => oops(format!("{question} (nobody's here to answer that)")),
        Ok(_) => Ok(line.trim_end_matches(['\n', '\r']).into()),
    }
}

fn ask_secret(question: &str, is_twice: bool) -> Fine<String> {
    if stdin().is_terminal() && !stderr().is_terminal() {
        return oops(
            "i can't ask for that without it showing on your screen. run it again without the 2>.",
        );
    }
    if !at_keyboard() {
        return ask_line(question);
    }
    let hidden = |question: &str| {
        rpassword::prompt_password(format!("{question} ")).map_err(|_| Oops::new("okay, stopped."))
    };
    let secret = hidden(question)?;
    if is_twice && hidden("once more:")? != secret {
        return oops("those two aren't the same, so nothing was changed.");
    }
    Ok(secret)
}

thread_local! {
    /// What was written in the editor, until it's sent.
    static DRAFT: RefCell<Option<PathBuf>> = const { RefCell::new(None) };
}

/// Throws away what was written in the editor. After trouble it stays, and this says where.
fn end_draft(is_lost: bool) -> Option<PathBuf> {
    let file = DRAFT.take()?;
    let has_words = std::fs::read_to_string(&file).is_ok_and(|text| !text.trim().is_empty());
    if is_lost && has_words {
        return Some(file);
    }
    let _ = std::fs::remove_dir_all(file.parent()?);
    None
}

/// A long text: from what was piped in, or from an editor that opens with `start` in it.
fn ask_long_text(name: &str, from_pipe: bool, start: &str) -> Fine<String> {
    let mut text = String::new();
    if from_pipe || !at_keyboard() {
        stdin()
            .read_to_string(&mut text)
            .map_err(|error| Oops::new(format!("couldn't read that: {error}.")))?;
        return Ok(start.to_string() + text.strip_suffix('\n').unwrap_or(&text));
    }
    let editor = ["VISUAL", "EDITOR"]
        .iter()
        .find_map(|key| {
            std::env::var(key)
                .ok()
                .filter(|value| !value.trim().is_empty())
        })
        .unwrap_or_else(|| if cfg!(windows) { "notepad" } else { "vi" }.into());
    let trouble = || {
        Oops::new(format!(
            "{editor} didn't work. set EDITOR, or type the text after the command."
        ))
    };
    let folder = std::env::temp_dir().join(format!("wempos-forum-{}", uuid::Uuid::new_v4()));
    let mut making = std::fs::DirBuilder::new();
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut making, 0o700);
    making.create(&folder).map_err(|_| trouble())?;
    let file = folder.join(format!("{name}.md"));
    std::fs::write(&file, start).map_err(|_| trouble())?;
    DRAFT.set(Some(file.clone()));
    let mut words = editor.split_whitespace();
    let status = Program::new(words.next().unwrap_or("vi"))
        .args(words)
        .arg(&file)
        .status();
    let text = std::fs::read_to_string(&file).unwrap_or_default();
    if !status.is_ok_and(|status| status.success()) {
        return Err(trouble());
    }
    Ok(text.strip_suffix('\n').unwrap_or(&text).into())
}

#[derive(Default)]
struct Options {
    json: bool,
    yes: bool,
    spoilers: bool,
    exact: bool,
    help: bool,
    version: bool,
    site: Option<String>,
}

/// Takes the options every command has out of what was typed.
fn global_options(typed: Vec<String>) -> (Options, Vec<String>) {
    let mut found = Options::default();
    let mut rest = vec![];
    let mut words = typed.into_iter();
    while let Some(word) = words.next() {
        match word.as_str() {
            "--" => {
                rest.push(word);
                rest.extend(words);
                break;
            }
            "--json" => found.json = true,
            "--yes" | "-y" => found.yes = true,
            "--spoilers" => found.spoilers = true,
            "--exact" => found.exact = true,
            "--help" | "-h" => found.help = true,
            "--version" => found.version = true,
            "--site" => found.site = words.next(),
            _ => match word.strip_prefix("--site=") {
                Some(site) => found.site = Some(site.into()),
                None => rest.push(word),
            },
        }
    }
    (found, rest)
}

struct Cli {
    commands: Vec<Command>,
    forum: Forum,
    options: Options,
    user: RefCell<Option<Value>>,
    version: RefCell<String>,
    is_version_fresh: Cell<bool>,
}

impl Help for Cli {
    fn site(&self) -> String {
        self.forum.site.clone()
    }
    fn now(&self) -> i64 {
        now()
    }
    fn member_id(&self, name: &str) -> Fine<i64> {
        self.forum.get(&format!(
            "/api/users/{}",
            values::encode(name.trim_start_matches('@'))
        ))?["id"]
            .as_i64()
            .ok_or_else(|| Oops::new("couldn't find that member."))
    }
    fn tag_ids(&self, slugs: &[String]) -> Fine<Vec<i64>> {
        if slugs.is_empty() {
            return Ok(vec![]);
        }
        let all = self.forum.get("/api/tags")?;
        slugs
            .iter()
            .map(|slug| {
                all["tags"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .find(|tag| tag["slug"] == slug.as_str())
                    .and_then(|tag| tag["id"].as_i64())
                    .ok_or_else(|| {
                        Oops::new(format!(
                            "there's no tag \"{slug}\". see them all with: tags"
                        ))
                    })
            })
            .collect()
    }
    fn long_text(&self, raw: &str) -> Fine<String> {
        if raw == "-" {
            ask_long_text("text", true, "")
        } else {
            Ok(raw.into())
        }
    }
}

/// Opens a page in the browser, and says where it is.
fn open_link(href: &str) {
    say(href);
    if stdout().is_terminal() {
        let (program, first): (&str, &[&str]) = if cfg!(target_os = "macos") {
            ("open", &[])
        } else if cfg!(windows) {
            ("rundll32", &["url.dll,FileProtocolHandler"])
        } else {
            ("xdg-open", &[])
        };
        // No browser here is fine: the address is on the screen.
        let _ = Program::new(program)
            .args(first)
            .arg(href)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
    }
}

/// The forums this computer knows: { at, forums: { address: { version, name, seen } } }.
fn known_forums() -> Fine<(String, Map<String, Value>)> {
    Ok(forums_in(read_kept(FORUMS)?))
}

fn forums_in(mut all: Map<String, Value>) -> (String, Map<String, Value>) {
    let at = all
        .get("at")
        .and_then(Value::as_str)
        .unwrap_or(HOME)
        .to_string();
    let forums = all.get_mut("forums").map(Value::take);
    (
        at,
        forums
            .and_then(|all| all.as_object().cloned())
            .unwrap_or_default(),
    )
}

/// `change` gets the one you're on and the forums, as they are now.
fn keep_forums(change: impl FnOnce(&mut String, &mut Map<String, Value>)) -> Fine<()> {
    change_kept(FORUMS, |all| {
        let (mut at, mut forums) = forums_in(std::mem::take(all));
        change(&mut at, &mut forums);
        all.insert("at".into(), at.into());
        all.insert("forums".into(), forums.into());
    })
}

impl Cli {
    fn new(site: String, options: Options) -> Fine<Self> {
        let about = known_forums()?.1.get(&site).cloned().unwrap_or_default();
        Ok(Self {
            commands: read_catalogue(),
            version: RefCell::new(about["version"].as_str().unwrap_or_default().into()),
            is_version_fresh: Cell::new(
                about["seen"]
                    .as_i64()
                    .is_some_and(|seen| now() * 1000 - seen < DAY_MS),
            ),
            forum: Forum::new(site)?,
            options,
            user: RefCell::new(None),
        })
    }

    /// Asks which version this forum runs. Once a day is enough.
    fn ask_version(&self) -> Fine<()> {
        let version = match self.forum.version() {
            Ok(said) => one_line(&said, 40),
            // Without a line, what it said last time will do.
            Err(error) if error.is_offline => return Ok(()),
            Err(error) => return Err(error),
        };
        self.version.replace(version.clone());
        self.is_version_fresh.set(true);
        keep_forums(|_, forums| {
            let about = forums
                .entry(self.forum.site.clone())
                .or_insert_with(|| json!({}));
            about["version"] = json!(version);
            about["seen"] = json!(now() * 1000);
        })
    }

    /// Which version something came with, when this forum is too old for it.
    fn lacks(&self, command: &Command, input: Option<&str>) -> Option<&'static str> {
        if !command.path.starts_with("/api/") {
            return None;
        }
        let method = if command.method == "SAVE" {
            "GET"
        } else {
            &command.method
        };
        let address = format!("{method} {}", command.path);
        missing_since(&self.version.borrow(), &address, input)
    }

    /// Stops with plain words when this forum is too old for something.
    fn check(&self, command: &Command, input: Option<&str>, what: &str) -> Fine<()> {
        if !self.is_version_fresh.get() {
            self.ask_version()?;
        } else if self.lacks(command, input).is_some() {
            // It may have moved on since it last said so.
            self.ask_version()?;
        }
        let Some(came) = self.lacks(command, input) else {
            return Ok(());
        };
        let version = self.version.borrow();
        oops(if version.ends_with("classic") {
            format!("this forum is Forum Classic, and that one doesn't have {what}.")
        } else {
            format!("this forum runs {version}. {what} {}.", came_with(came))
        })
    }

    /// A command without the inputs this forum is too old for.
    fn fitting(&self, command: &Command) -> Command {
        let mut fits = command.clone();
        fits.args.retain(|arg| {
            command.path.contains(&format!("{{{}}}", arg.name))
                || self.lacks(command, arg.field.split('.').next()).is_none()
        });
        fits
    }

    fn forums(&self, what: Option<&str>, typed: &str) -> Fine<()> {
        let (at, mut forums) = known_forums()?;
        let Some(what) = what else {
            let mut all = vec![HOME.to_string()];
            all.extend(forums.keys().filter(|address| *address != HOME).cloned());
            if !all.contains(&at) {
                all.push(at.clone());
            }
            for address in all {
                let about = forums.get(&address).cloned().unwrap_or_default();
                let said = |key: &str| clean_text(about[key].as_str().unwrap_or_default());
                let mut parts = vec![said("name")];
                if !said("version").is_empty() {
                    parts.push(format!("version {}", said("version")));
                }
                if is_signed_in(&address)? {
                    parts.push("signed in".into());
                }
                parts.retain(|part| !part.is_empty());
                let mark = if address == at { "*" } else { " " };
                say(format!("{mark} {address}  {}", parts.join(" · ")).trim_end());
            }
            return Ok(());
        };
        let site = clean_origin(typed)?;
        if what != "add" && site != HOME && !forums.contains_key(&site) {
            return oops(format!(
                "you don't know {site} yet. add it with: forums add {typed}"
            ));
        }
        let there = Forum::new(site.clone())?;
        if what == "remove" {
            if there.kept("cookie").is_some() {
                // Signed out there too, when it answers.
                let _ = there.post("/api/auth/logout", json!({}));
            }
            keep_forums(|at, forums| {
                forums.shift_remove(&site);
                if *at == site {
                    *at = HOME.into();
                }
            })?;
            drop_session(&site)?;
            forget_offline(&site)?;
            say(&format!("forgot {site}."));
            return Ok(());
        }
        if what == "add" {
            let (status, body) = there.look("/api/session")?;
            if !is_forum(status, &body) {
                return oops(format!("{site} doesn't look like a Wempo's Forum."));
            }
            let version = one_line(&there.version()?, 40);
            let mut name = String::new();
            if status == 200 && missing_since(&version, "GET /api/branding", None).is_none() {
                let (_, branding) = there.look("/api/branding")?;
                name = one_line(branding["name"].as_str().unwrap_or_default(), 60);
            }
            let about = json!({ "version": version, "name": name, "seen": now() * 1000 });
            forums.insert(site.clone(), about);
        }
        let version = forums
            .get(&site)
            .and_then(|about| about["version"].as_str());
        let runs = version
            .filter(|version| !version.is_empty())
            .map(|version| format!(" (version {})", clean_text(version)))
            .unwrap_or_default();
        let next = if is_signed_in(&site)? {
            ""
        } else {
            " sign in with: signin"
        };
        say(&format!("you're on {site} now{runs}.{next}"));
        keep_forums(|at, all| {
            if let Some(about) = forums.shift_remove(&site) {
                all.insert(site.clone(), about);
            }
            *at = site;
        })
    }

    fn show(&self, value: &Value) {
        if self.options.json {
            return say(&safe_json(value));
        }
        say(&self.lines(value).join("\n"));
    }

    fn lines(&self, value: &Value) -> Vec<String> {
        Show {
            now: now(),
            spoilers: self.options.spoilers,
            looks: has_looks(),
            me: self.forum.me(),
            words: &self.forum.words.borrow(),
            is_exact: self.options.exact,
        }
        .lines(value)
    }

    fn bold(&self, text: &str) -> String {
        if has_looks() {
            format!("\u{1b}[1m{text}\u{1b}[22m")
        } else {
            text.into()
        }
    }

    fn open_page(&self, path: &str) -> Fine<()> {
        let url = reqwest::Url::parse(&self.forum.site)
            .and_then(|site| site.join(path))
            .ok()
            .filter(|url| url.origin().ascii_serialization() == self.forum.site)
            .ok_or_else(|| Oops::new("that page isn't on this forum."))?;
        open_link(url.as_str());
        Ok(())
    }

    /// Passwords and codes are asked for here, never taken from the command, where other programs could read them.
    fn fixed(&self, command: &Command) -> Fine<Vec<(String, Value)>> {
        let mut fixed = vec![];
        for one in &command.fixed {
            match one {
                Fixed::Value(field, value) => fixed.push((field.clone(), value.clone())),
                Fixed::Secret(field) => {
                    let question = match field.as_str() {
                        "currentPassword" => "your password:",
                        "newPassword" => "the new password:",
                        "token" => "the bot's token:",
                        _ => "password:",
                    };
                    fixed.push((
                        field.clone(),
                        json!(ask_secret(question, field == "newPassword")?),
                    ));
                }
                Fixed::Code { field, is_always } => {
                    if self.user.borrow().is_none() {
                        *self.user.borrow_mut() = Some(self.forum.session()?["user"].take());
                    }
                    let user = self.user.borrow().clone().unwrap_or_default();
                    if user.is_object() && user["totpEnabled"] != true && !is_always {
                        continue;
                    }
                    let code = ask_line(if user.is_object() {
                        "the code from your authenticator app:"
                    } else {
                        "the code from your authenticator app (just enter if you don't have one):"
                    })?;
                    if !code.trim().is_empty() {
                        fixed.push((field.clone(), json!(code.trim())));
                    }
                }
            }
        }
        Ok(fixed)
    }

    fn save(&self, command: &Command, raw: &Raw, values: &HashMap<String, Typed>) -> Fine<()> {
        let reply = self
            .forum
            .ask(&build_request(command, values, &[]), "*/*")?;
        let out = raw.get("out").and_then(|out| out.first());
        if out.is_some_and(|out| out == "-") {
            if !stdout().is_terminal() {
                let _ = stdout().write_all(&reply.bytes);
                return Ok(());
            }
            let kind = reply.header("Content-Type").split(';').next().unwrap_or("");
            if !kind.starts_with("text/") && !kind.ends_with("json") {
                return oops("that isn't text, so it doesn't go to your terminal. save it with: --out <file>");
            }
            say(clean_text(&String::from_utf8_lossy(&reply.bytes)).trim_end());
            return Ok(());
        }
        let named = reply
            .header("Content-Disposition")
            .split_once("filename=")
            .map(|(_, name)| {
                name.split(';')
                    .next()
                    .unwrap_or_default()
                    .trim_matches('"')
                    .to_string()
            });
        let plain = || {
            command
                .words
                .iter()
                .cloned()
                .chain(
                    command
                        .args
                        .iter()
                        .filter(|arg| arg.name != "out")
                        .filter_map(|arg| raw.get(&arg.name)?.first().cloned()),
                )
                .collect::<Vec<_>>()
                .join("-")
        };
        // The forum's name for it is only a name, never a folder to go to.
        let name = named
            .unwrap_or_else(plain)
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or_default()
            .chars()
            .map(|letter| {
                if letter.is_ascii_alphanumeric() || "._-".contains(letter) {
                    letter
                } else {
                    '_'
                }
            })
            .collect::<String>();
        let name = Some(name.trim_start_matches('.'))
            .filter(|name| !name.is_empty())
            .unwrap_or("file")
            .to_string();
        let ending = match reply
            .header("Content-Type")
            .split(';')
            .next()
            .unwrap_or_default()
        {
            "image/png" => ".png",
            "image/jpeg" => ".jpg",
            "image/webp" => ".webp",
            "image/gif" => ".gif",
            "text/css" => ".css",
            "text/csv" => ".csv",
            "application/json" => ".json",
            _ => "",
        };
        let file = out.cloned().unwrap_or_else(|| {
            if name.contains('.') {
                name
            } else {
                name + ending
            }
        });
        // Only for you: a download of your data has more in it than others here should read.
        let mut options = std::fs::OpenOptions::new();
        options.write(true);
        // And --yes only writes over a file you named: the forum doesn't get to pick one.
        if self.options.yes && out.is_some() {
            options.create(true).truncate(true);
        } else {
            options.create_new(true);
        }
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        options
            .open(&file)
            .and_then(|mut opened| opened.write_all(&reply.bytes))
            .map_err(|error| {
                Oops::new(if error.kind() == std::io::ErrorKind::AlreadyExists {
                    let next = if out.is_some() {
                        "use --out for another name, or --yes to write over it."
                    } else {
                        "give it a name with: --out <file>"
                    };
                    format!("{file} is already there. {next}")
                } else {
                    format!("couldn't write {file}: {error}.")
                })
            })?;
        eprintln!("saved {file}");
        Ok(())
    }

    /// The page guests get without the captcha, when the API won't answer.
    fn guest_page(
        &self,
        command: &Command,
        values: &HashMap<String, Typed>,
        error: Oops,
    ) -> Fine<()> {
        let Some(page) = command.guest_page.as_ref().filter(|_| error.status == 401) else {
            return Err(error);
        };
        let (path, names) = fill(page, values);
        if values.keys().any(|name| !names.contains(name)) {
            return Err(error);
        }
        let reply = self.forum.ask(
            &Request {
                method: "GET".into(),
                path,
                body: Body::None,
            },
            "text/markdown",
        )?;
        if !reply.header("Content-Type").contains("markdown") {
            return Err(error);
        }
        say(clean_text(&String::from_utf8_lossy(&reply.bytes)).trim_end());
        Ok(())
    }

    fn run(&self, typed: &[String]) -> Fine<()> {
        let done = self.run_it(typed);
        let kept = end_draft(done.is_err());
        done.map_err(|mut error| {
            if let Some(file) = kept {
                error.message += &format!("\nwhat you wrote is still in {}", file.display());
            }
            error
        })
    }

    fn run_it(&self, typed: &[String]) -> Fine<()> {
        let Some(command) = find_command(&self.commands, typed) else {
            return oops(format!(
                "there's no \"{}\". see what there is with: help",
                typed.join(" ")
            ));
        };
        let inputs = &typed[command.words.len()..];
        match command.method.as_str() {
            "SELF" => return self.itself(command, &sort_inputs(command, inputs)?),
            "WEB" => return self.open_page(&command.path),
            _ => {}
        }
        if !self.options.json {
            self.load_words()?;
        }
        self.check(command, None, "that")?;
        for arg in command.args.iter().filter(|arg| arg.is_option) {
            let option = format!("--{}", arg.name);
            if inputs
                .iter()
                .any(|word| word.split('=').next() == Some(&option))
            {
                self.check(command, arg.field.split('.').next(), &option)?;
            }
        }
        let command = &self.fitting(command);
        let raw = sort_inputs(command, inputs)?;
        let mut values = read_all(command, &raw, self)?;
        let has_picture = command
            .args
            .iter()
            .any(|arg| arg.kind == Kind::File && raw.contains_key(&arg.name));
        for arg in command
            .args
            .iter()
            .filter(|arg| arg.kind == Kind::Text && !raw.contains_key(&arg.name) && !has_picture)
        {
            let text = ask_long_text(&arg.name, false, "")?;
            if text.trim().is_empty() {
                return oops("nothing was written, so nothing was sent.");
            }
            values.insert(arg.name.clone(), Typed::Json(json!(text)));
        }
        self.proofread_body(command, &mut values)?;
        // The owner may have picked another view for the front page.
        if command.words[0] == "feed" && values.is_empty() && self.is_home_new()? {
            values.insert("new".into(), Typed::Json(json!("new")));
        }
        if command.asks_first && !self.options.yes {
            if !at_keyboard() {
                return oops(format!("{}. sure? add --yes if you're sure.", command.help));
            }
            let answer = ask_line(&format!("{}. sure? [y/N]", command.help))?;
            if !["y", "yes"].contains(&answer.trim().to_lowercase().as_str()) {
                eprintln!("okay, nothing happened.");
                return Ok(());
            }
        }
        if command.method == "SAVE" {
            return self.save(command, &raw, &values);
        }
        // A key gets its answer about you somewhere else.
        if self.forum.has_key() && command.path == "/api/session" {
            self.show(&self.forum.session()?);
            return Ok(());
        }
        let request = build_request(command, &values, &self.fixed(command)?);
        let me = self.forum.me();
        let key = uuid::Uuid::new_v4().to_string();
        match self
            .forum
            .ask_once(&request, "application/json", Some(&key))
        {
            Ok(reply) => {
                let body = without_token(reply.body);
                self.show(&body);
                self.keep(command, &values, &body)?;
            }
            Err(error)
                if error.is_offline && self.without_line(command, &values, &request, &key)? =>
            {
                return Ok(())
            }
            Err(error) if error.is_no_address => return oops("this forum doesn't have that."),
            Err(error) if error.code == "not_found" && !command.path.contains('{') => {
                return oops("this forum has that switched off.")
            }
            Err(error) => return self.guest_page(command, &values, error),
        }
        // The sign-in ran out: nobody else gets to read what was kept.
        if me.is_some() && self.forum.me().is_none() {
            forget_offline(&self.forum.site)?;
        }
        self.catch_up()
    }

    fn itself(&self, command: &Command, raw: &Raw) -> Fine<()> {
        let typed = |name: &str| raw.get(name).and_then(|values| values.first()).cloned();
        let (name, what) = (
            command.words[0].as_str(),
            command.words.get(1).map(String::as_str),
        );
        if !self.options.json && !["signout", "forums"].contains(&name) {
            self.load_words()?;
        }
        match name {
            "home" => self.home(),
            "tips" => self.tips(what),
            "tour" => {
                self.tour();
                Ok(())
            }
            "searches" => self.show_searches(what),
            "mention" => self.mention(&typed("name").unwrap_or_default()),
            "emoji" => {
                let input = typed("words").or(typed("group")).or(typed("tone"));
                self.emoji(what, input.as_deref())
            }
            "language" => self.language(typed("code").as_deref()),
            "offline" => self.offline(what, typed("number").as_deref()),
            "forums" => self.forums(what, &typed("address").unwrap_or_default()),
            "signin" if raw.contains_key("key") => self.use_key(command),
            "signin" => self.sign_in(
                typed("username").filter(|name| !name.is_empty()),
                raw.contains_key("desk"),
            ),
            "signout" => {
                // A key has no session to end. It's deleted on the website.
                let has_key = self.forum.has_key();
                let me = self.forum.kept("me");
                let told = if has_key {
                    Ok(Value::Null)
                } else {
                    self.forum.post("/api/auth/logout", json!({}))
                };
                // First, so trouble with another file can't keep you signed in.
                self.forum.forget()?;
                if let Some(me) = me {
                    remember(Some((&self.forum.site, &me)), json!({ "searches": null }))?;
                }
                forget_offline(&self.forum.site)?;
                told?;
                say(if has_key {
                    "signed out. the key still works elsewhere until you delete it on the website."
                } else {
                    "signed out. bye!"
                });
                Ok(())
            }
            "help" => self.help(&typed("words").unwrap_or_default()),
            "watch" => self.watch(typed("post")),
            "quote" => self.quote(
                &typed("post").unwrap_or_default(),
                typed("body"),
                typed("part"),
            ),
            "share" => self.share(command, raw),
            "open" => {
                let page = typed("page").unwrap_or("/".into());
                let is_number = page.trim_start_matches('#').parse::<u64>().is_ok();
                self.open_page(&if is_number {
                    format!("/posts/{}", read_post(&page, &self.forum.site)?)
                } else {
                    page
                })
            }
            "api" => {
                let (method, path) = (
                    typed("method").unwrap_or_default().to_uppercase(),
                    typed("path").unwrap_or_default(),
                );
                if !path.starts_with("/api/") {
                    return oops("the path starts with /api/.");
                }
                if !["GET", "POST", "PUT", "PATCH", "DELETE"].contains(&method.as_str()) {
                    return oops("the method is GET, POST, PUT, PATCH or DELETE.");
                }
                let body = match typed("body").filter(|_| method != "GET") {
                    Some(text) => Body::Json(
                        serde_json::from_str(&text)
                            .map_err(|_| Oops::new("body isn't valid JSON."))?,
                    ),
                    None => Body::None,
                };
                let reply = self
                    .forum
                    .ask(&Request { method, path, body }, "application/json")?;
                if reply.body.is_null() {
                    let _ = if stdout().is_terminal() {
                        let text = clean_text(&String::from_utf8_lossy(&reply.bytes));
                        stdout().write_all(text.as_bytes())
                    } else {
                        stdout().write_all(&reply.bytes)
                    };
                } else {
                    self.show(&without_token(reply.body));
                }
                Ok(())
            }
            "terms" | "privacy" | "copyright" => self.open_page(&format!("/{}", command.words[0])),
            "desk" if matches!(what, Some("settings" | "modules")) => {
                self.show(
                    &self
                        .forum
                        .get(&format!("/api/admin/{}", what.unwrap_or_default()))?,
                );
                Ok(())
            }
            "me" => match self.forum.session()?["user"]["username"].as_str() {
                Some(name) => {
                    say(&format!(
                        "{}/join?ref={}",
                        self.forum.site,
                        values::encode(name)
                    ));
                    Ok(())
                }
                None => oops("sign in first: signin"),
            },
            other => oops(format!(
                "{other} is only in the Node version: pnpm add -g wempos-forum-cli"
            )),
        }
    }

    fn sign_in(&self, typed_name: Option<String>, wants_desk: bool) -> Fine<()> {
        // A name means: with my password, here.
        let is_on_website = typed_name.is_none() && self.forum.has_app_sign_in()?;
        if wants_desk && !is_on_website {
            return oops(if typed_name.is_some() {
                "--desk goes through the website, so leave your name out: signin --desk"
            } else {
                "this forum doesn't have signing in through the website, so --desk does nothing here. try: signin"
            });
        }
        let session = match self.forum.session() {
            // The browser captcha also stops a session that ended.
            Err(error) if is_on_website && error.status == 401 => Value::Null,
            session => session?,
        };
        if let Some(name) = session["user"]["username"].as_str() {
            return oops(format!(
                "you're already signed in as {name}. sign out first: signout"
            ));
        }
        if is_on_website {
            return self.sign_in_on_website(wants_desk);
        }
        let username = match typed_name {
            Some(name) => name,
            None => ask_line("username:")?.trim().to_string(),
        };
        let password = ask_secret("password:", false)?;
        let mut sent = json!({ "username": username, "password": password });
        if let Some(altcha) = self.forum.kept("altcha") {
            sent["altcha"] = json!(altcha);
        }
        let answer = self.forum.post("/api/auth/login", sent)?;
        if answer["totpRequired"] == true {
            let code = ask_line("the code from your authenticator app, or a backup code:")?;
            self.forum.post(
                "/api/auth/totp",
                json!({ "challenge": answer["challenge"], "code": code.trim() }),
            )?;
        }
        match self.forum.session()?["user"]["username"].as_str() {
            Some(name) => say(&format!("hi {} :3", clean_text(name))),
            None => return oops("that didn't sign you in. try again."),
        }
        Ok(())
    }

    fn sign_in_on_website(&self, desk: bool) -> Fine<()> {
        let mine = app_signin::Try::new()?;
        let site = &self.forum.site;
        let hello = |user: Value| {
            let kept = read_kept(forum::SESSIONS)?;
            let me = kept.get(site).and_then(|mine| mine["me"].as_str());
            if me != Some(user["id"].to_string().as_str()) {
                return oops("somebody else signed in on this computer at the same time, so it stays with them. to switch: signout, then signin");
            }
            let name = user["username"].as_str().unwrap_or_default();
            say(&format!("hi {} :3", clean_text(name)));
            Ok(())
        };
        if app_signin::has_browser_here() {
            let code = app_signin::code_from_browser(&mine.state, |port| {
                say("sign in on this page in your browser, and i'll wait here:");
                open_link(&mine.page(site, Some(port), desk));
            })?;
            return hello(self.forum.redeem(&mine.verifier, &code)?);
        }
        if desk {
            return oops("the desk needs a browser on this same computer, and there's none here. without --desk you can sign in.");
        }
        say(&format!(
            "open this on any device with a browser, and sign in there:\n{}",
            mine.page(site, None, false)
        ));
        loop {
            let code = ask_line("the code it shows you:")?;
            match self.forum.redeem(&mine.verifier, code.trim()) {
                // The forum counts the tries and ends it itself.
                Err(error) if error.code == "app_code_wrong" => {
                    eprintln!("{}", clean_text(&error.message));
                }
                user => return hello(user?),
            }
        }
    }

    /// Asked for like a password: it opens the same door.
    fn use_key(&self, command: &Command) -> Fine<()> {
        let whoami = Command {
            method: "GET".into(),
            path: "/api/key/whoami".into(),
            ..command.clone()
        };
        self.check(&whoami, None, "API keys")?;
        if self.forum.me().is_some() {
            return oops("you're already signed in here. sign out first: signout");
        }
        let user = self
            .forum
            .use_key(ask_secret("your API key:", false)?.trim())?;
        let scopes: Vec<&str> = user["scopes"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect();
        say(&clean_text(&format!(
            "hi {} :3 this key can: {}.",
            user["username"].as_str().unwrap_or_default(),
            scopes.join(", ")
        )));
        Ok(())
    }

    fn help(&self, words: &str) -> Fine<()> {
        let wanted: Vec<String> = words
            .to_lowercase()
            .split_whitespace()
            .map(String::from)
            .collect();
        let here: Vec<Command> = self
            .commands
            .iter()
            .filter(|one| self.lacks(one, None).is_none())
            .map(|one| self.fitting(one))
            .collect();
        let found: Vec<&Command> = here
            .iter()
            .filter(|one| {
                let all = format!("{} {} {}", one.usage, one.help, one.section).to_lowercase();
                wanted.iter().all(|word| all.contains(word))
            })
            .collect();
        let version = self.version.borrow();
        let is_command = |one: &Command| Some(&one.words[0]) == wanted.first();
        if found.is_empty() && self.commands.iter().any(is_command) {
            return oops(format!(
                "this forum runs {version}, and that one doesn't have it."
            ));
        }
        if found.is_empty() {
            return oops(format!(
                "nothing about \"{words}\". try one word, or just: help"
            ));
        }
        let mut section = "";
        for command in found {
            if command.section != section {
                section = &command.section;
                say(&format!("\n{section}"));
            }
            say(&format!(
                "  {}\n      {}",
                plain_usage(command),
                command.help
            ));
        }
        let hidden = self.commands.len() - here.len();
        if hidden > 0 {
            say(&format!(
                "\nthis forum runs {version}, so {hidden} newer commands aren't here."
            ));
        }
        say("\nwith every command: --json (the raw answer), --yes (don't ask if I'm sure), --spoilers (show them), --exact (whole dates), --site <address>");
        Ok(())
    }

    fn quote(&self, typed: &str, body: Option<String>, part: Option<String>) -> Fine<()> {
        let post = self.forum.get(&format!(
            "/api/posts/{}",
            read_post(typed, &self.forum.site)?
        ))?;
        let start = quote_line(&post, part.as_deref())?;
        let text = match body {
            Some(body) if body != "-" => start.clone() + &body,
            other => ask_long_text("body", other.is_some(), &start)?,
        };
        if text.trim() == start.trim() || text.trim().is_empty() {
            return oops("nothing was written, so nothing was sent.");
        }
        let under = post["parent"]["id"]
            .as_i64()
            .or(post["id"].as_i64())
            .unwrap_or_default();
        let reply = self.forum.post(
            &format!("/api/posts/{under}/replies"),
            json!({ "body": self.proofread(text)? }),
        )?;
        self.show(&reply);
        Ok(())
    }

    fn share(&self, command: &Command, raw: &Raw) -> Fine<()> {
        let typed = |name: &str| raw.get(name).and_then(|values| values.first());
        let id = read_post(typed("post").map_or("", String::as_str), &self.forum.site)?;
        let url = format!("{}/posts/{id}", self.forum.site);
        let Some(to) = typed("to") else {
            say(&url);
            return Ok(());
        };
        let place = command.args.iter().find(|arg| arg.name == "to");
        if let Some(Kind::Choice(all)) = place.map(|arg| &arg.kind) {
            if !all.contains(to) {
                return oops(format!("to is one of: {}.", all.join(", ")));
            }
        }
        let post = self.forum.get(&format!("/api/posts/{id}"))?;
        let host = typed("host").map(String::as_str);
        open_link(&share_page(to, &post, &url, host)?);
        Ok(())
    }

    /// This version has no live connection, so it looks every two minutes.
    fn watch(&self, typed: Option<String>) -> Fine<()> {
        let post = typed
            .map(|post| read_post(&post, &self.forum.site))
            .transpose()?;
        let mut before = None;
        eprintln!("watching. i'll look every two minutes. stop with ctrl+c.");
        loop {
            let found = match post {
                Some(id) => self.look_at(id, before),
                None => self.look(before.unwrap_or(0)),
            };
            match found {
                Ok(now) => before = Some(now),
                Err(error) if (400..429).contains(&error.status) => return Err(error),
                Err(error) => eprintln!("{}", clean_text(&error.message)),
            }
            std::thread::sleep(WATCH);
        }
    }

    /// Shows the replies after number `before`, and gives the newest one's number.
    fn look_at(&self, id: i64, before: Option<i64>) -> Fine<i64> {
        let post = self.forum.get(&format!("/api/posts/{id}"))?;
        let number = |reply: &Value| reply["id"].as_i64().unwrap_or(0);
        let replies = post["replies"].as_array().cloned().unwrap_or_default();
        let newest = replies
            .iter()
            .map(number)
            .max()
            .unwrap_or(0)
            .max(before.unwrap_or(0));
        let fresh: Vec<Value> = replies
            .into_iter()
            .filter(|reply| before.is_some_and(|before| number(reply) > before))
            .collect();
        if !fresh.is_empty() {
            self.show(&Value::from(fresh));
        }
        Ok(newest)
    }

    /// Shows what's new since there were `before` unread, and gives how many there are now.
    fn look(&self, before: i64) -> Fine<i64> {
        let session = self.forum.session()?;
        if !session["user"].is_object() {
            return Err(Oops {
                status: 401,
                ..Oops::new("sign in first: signin")
            });
        }
        let unread = session["unreadNotifications"].as_i64().unwrap_or(0);
        if unread > before {
            let answer = self.forum.get("/api/me/notifications")?;
            let fresh: Vec<Value> = answer["notifications"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|one| one["read"] != true)
                .take((unread - before) as usize)
                .cloned()
                .collect();
            self.show(&Value::from(fresh));
        }
        Ok(unread)
    }
}

fn without_token(mut body: Value) -> Value {
    if let Some(object) = body.as_object_mut() {
        object.shift_remove("csrfToken");
    }
    body
}

fn start() -> Fine<()> {
    let (options, mut rest) = global_options(std::env::args().skip(1).collect());
    if options.version {
        say(env!("CARGO_PKG_VERSION"));
        return Ok(());
    }
    let set = std::env::var("WEMPOS_FORUM_SITE")
        .ok()
        .filter(|site| !site.is_empty());
    let site = match options.site.clone().or(set) {
        Some(site) => clean_origin(&site)?,
        None => clean_origin(&known_forums()?.0)?,
    };
    if options.help || rest.is_empty() {
        rest.insert(0, "help".into());
    }
    let cli = Cli::new(site, options)?;
    if cli.has("POST /api/client-errors") {
        let _ = CRASHES_GO_TO.set(cli.forum.site.clone());
    }
    cli.run(&rest)
}

/// A forum that counts crashes, once we know which one it is.
static CRASHES_GO_TO: OnceLock<String> = OnceLock::new();
/// The line of this program that broke.
static BROKE_AT: OnceLock<String> = OnceLock::new();

/// Like clients/cli/src/crash.js: only which line broke. Not even what it
/// said, because that can hold what you typed.
fn crash_report(place: &str) -> Value {
    json!({ "build": forum::CLIENT, "kind": "window-error", "route": "home", "message": "panic", "stack": format!("at ? ({place})") })
}

/// Sent without anything that says who you are. DO_NOT_TRACK=1 turns it off.
fn send_crash() {
    let is_off =
        std::env::var("DO_NOT_TRACK").is_ok_and(|value| !["", "0"].contains(&value.as_str()));
    if let (false, Some(site), Some(place)) = (is_off, CRASHES_GO_TO.get(), BROKE_AT.get()) {
        forum::send_crash(site, &crash_report(place));
    }
}

fn main() -> ExitCode {
    std::panic::set_hook(Box::new(|broke| {
        let place = broke.location().map_or_else(String::new, |at| {
            let file = at.file().rsplit(['/', '\\']).next().unwrap_or_default();
            format!("{file}:{}:{}", at.line(), at.column())
        });
        eprintln!("something in this program broke at {place}. that's our bug, not you. tell us at https://github.com/Wempo-s-Silly-Projects/wempos-forum/issues");
        let _ = BROKE_AT.set(place);
    }));
    match std::panic::catch_unwind(start) {
        Ok(Ok(())) => ExitCode::SUCCESS,
        Ok(Err(error)) => {
            eprintln!("{}", clean_text(&error.message));
            ExitCode::FAILURE
        }
        Err(_) => {
            send_crash();
            ExitCode::FAILURE
        }
    }
}
