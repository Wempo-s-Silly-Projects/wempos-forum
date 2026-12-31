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

//! The commands around the forum itself, like clients/cli/src/extras.js: the
//! front page, today's card, names and emoji, your last searches, your
//! language, and reading without a line.

use std::collections::HashMap;

use serde_json::{json, Map, Value};
use wempos_forum_core::server::missing_since;

use crate::commands::{oops, Command, Fine, Oops};
use crate::forum::{recall, remember};
use crate::newcomer::{
    card_lines, cards_on, hello_lines, next_card, turn_cards, OFF_COMMAND, TIPS, TOUR,
};
use crate::offline::{
    ask_visible, change_offline, forget_offline, read_offline, still_visible, with_post,
    without_author, RECHECK_MS,
};
use crate::show::{clean_text, relative_time};
use crate::values::{encode, Body, Request, Typed};
use crate::words::{locales, match_locale, pick_locale, used_texts, Words};
use crate::writing::{
    best_names, emoji_groups, find_emoji, is_shouting, longest_text, sentence_case, Emoji, DARKEST,
};
use crate::{ask_line, at_keyboard, now, say, Cli, DAY_MS};

const SITE_NAME: &str = "Wempo's Forum";
const MOST_SEARCHES: usize = 8;
const MOST_SEARCH_CHARS: usize = 100;
const MOST_RECENT: usize = 24;
const POST: &str = "/api/posts/{post}";
const REPLIES: &str = "/api/posts/{post}/replies";
const STILL_VISIBLE: &str = "/api/posts/still-visible";
/// Where a text goes that the website's composer looks over first.
const COMPOSED: [(&str, &str); 3] = [("POST", "/api/posts"), ("POST", REPLIES), ("PATCH", POST)];

fn now_ms() -> i64 {
    now() * 1000
}

fn strings(value: &Value) -> Vec<String> {
    value
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|one| one.as_str().map(String::from))
        .collect()
}

/// `text` on one line, and not too long.
fn short(text: &str) -> String {
    let line = clean_text(text)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    line.chars().take(80).collect()
}

/// The number of the post in "/api/posts/12/replies".
fn post_in(path: &str) -> &str {
    path.split('/').nth(3).unwrap_or_default()
}

/// Yes or no, and no when it's neither.
fn read_yes(question: &str) -> Fine<bool> {
    let answer = ask_line(&format!("{question} [y/N]"))?;
    Ok(["y", "yes"].contains(&answer.trim().to_lowercase().as_str()))
}

impl Cli {
    pub fn has(&self, address: &str) -> bool {
        missing_since(&self.version.borrow(), address, None).is_none()
    }

    /// Nothing instead of trouble: for what's nice to have.
    fn get_or_null(&self, path: &str) -> Value {
        if self.has(&format!("GET {path}")) {
            self.forum.get(path).unwrap_or_default()
        } else {
            Value::Null
        }
    }

    /// Where this computer remembers things of who's signed in.
    fn my_place<T>(&self, work: impl FnOnce((&str, &str)) -> Fine<T>) -> Option<Fine<T>> {
        let me = self.forum.kept("me")?;
        Some(work((&self.forum.site, &me)))
    }

    /// The website's words in your language. They're kept for a week.
    pub fn load_words(&self) -> Fine<()> {
        let code = pick_locale(recall(None)?["language"].as_str());
        if code == self.forum.words.borrow().code {
            return Ok(());
        }
        let place = Some((self.forum.site.as_str(), "words"));
        let kept = recall(place)?;
        let days = if kept["texts"].is_object() { 7 } else { 1 };
        let is_fresh = kept["code"] == code.as_str()
            && now_ms() - kept["seen"].as_i64().unwrap_or(0) < days * DAY_MS;
        let mut texts = kept["texts"].as_object().cloned().unwrap_or_default();
        if !is_fresh && code != "en" {
            // No line: English for now, and it asks again next time.
            let Ok(all) = self.forum.texts(&code) else {
                return Ok(());
            };
            texts = used_texts(&all);
            let kept = all.is_object().then(|| texts.clone());
            remember(
                place,
                json!({ "code": code, "seen": now_ms(), "texts": kept }),
            )?;
        }
        self.forum.words.replace(Words::new(&code, texts));
        Ok(())
    }

    /// What the owner switched on and set: { modules, settings }. Asked once a day.
    fn site_facts(&self) -> Fine<Value> {
        let place = Some((self.forum.site.as_str(), "facts"));
        let kept = recall(place)?;
        if kept["seen"]
            .as_i64()
            .is_some_and(|seen| now_ms() - seen < DAY_MS)
        {
            return Ok(kept);
        }
        let said = self.get_or_null("/api/site");
        if said.is_object() {
            let modules = Some(&said["modules"]).filter(|all| all.is_array());
            remember(
                place,
                json!({ "modules": modules, "settings": said["settings"], "seen": now_ms() }),
            )?;
        }
        Ok(said)
    }

    /// Does the front page open on the newest posts? That's the owner's pick.
    pub fn is_home_new(&self) -> Fine<bool> {
        let facts = self.site_facts()?;
        if !strings(&facts["modules"]).contains(&"top-menu".into()) {
            return Ok(false);
        }
        let is_view = |view: &&str| ["latest", "new"].contains(view);
        let settings = &facts["settings"];
        let menu = settings["top_menu"]
            .as_str()
            .unwrap_or_default()
            .to_lowercase();
        let home = settings["default_homepage"]
            .as_str()
            .filter(is_view)
            .or_else(|| menu.split('|').map(str::trim).find(is_view));
        Ok(home == Some("new"))
    }

    /// Looks over what you wrote, like the website does: not too long, and not all in capitals.
    pub fn proofread(&self, text: String) -> Fine<String> {
        let length = text.encode_utf16().count();
        if length > longest_text("") && self.has("GET /api/site") {
            let session = self.forum.session()?;
            let most = longest_text(session["user"]["role"].as_str().unwrap_or_default());
            if length > most {
                return oops(format!("that's {length} letters, and {most} is the most."));
            }
        }
        if !is_shouting(&text) {
            return Ok(text);
        }
        let words = self.forum.words.borrow();
        let notice = clean_text(&words.say(
            "capsGuard.notice",
            "that's mostly capital letters, which can read like shouting.",
            &[],
        ));
        if !at_keyboard() || self.options.yes {
            eprintln!("{notice}");
            return Ok(text);
        }
        let fix = clean_text(&words.say("capsGuard.fix", "lower the caps", &[]));
        Ok(if read_yes(&format!("{notice} {fix}?"))? {
            sentence_case(&text)
        } else {
            text
        })
    }

    /// The same for the text of a command, when it has one.
    pub fn proofread_body(
        &self,
        command: &Command,
        values: &mut HashMap<String, Typed>,
    ) -> Fine<()> {
        if !COMPOSED.contains(&(command.method.as_str(), command.path.as_str())) {
            return Ok(());
        }
        let Some(Typed::Json(Value::String(text))) = values.get("body") else {
            return Ok(());
        };
        let text = self.proofread(text.clone())?;
        values.insert("body".into(), Typed::Json(json!(text)));
        Ok(())
    }

    /// What this computer keeps after an answer.
    pub fn keep(
        &self,
        command: &Command,
        values: &HashMap<String, Typed>,
        body: &Value,
    ) -> Fine<()> {
        let me = self.forum.me();
        let site = &self.forum.site;
        match (command.method.as_str(), command.path.as_str()) {
            ("GET", POST) if body["id"].is_i64() => change_offline(site, me, now_ms(), |all| {
                with_post(&mut all.posts, body, now_ms());
                if all.checked_at == 0 {
                    all.checked_at = now_ms();
                }
            }),
            ("POST", "/api/users/{member}/block") => {
                let Some(Typed::Json(id)) = values.get("member") else {
                    return Ok(());
                };
                let id = id.as_i64().unwrap_or(0);
                change_offline(site, me, now_ms(), |all| without_author(&mut all.posts, id))
            }
            (_, "/api/search" | "/api/search/full") => match values.get("q") {
                Some(Typed::Json(Value::String(query))) => self.remember_search(query),
                _ => Ok(()),
            },
            _ => Ok(()),
        }
    }

    /// What to do when no answer came: show a kept copy, or let the reply wait. True when that helped.
    pub fn without_line(
        &self,
        command: &Command,
        values: &HashMap<String, Typed>,
        request: &Request,
        key: &str,
    ) -> Fine<bool> {
        let me = self.forum.me();
        let site = &self.forum.site;
        if me.is_none() {
            return Ok(false);
        }
        if command.method == "GET" && command.path == POST {
            let wanted = match values.get("post") {
                Some(Typed::Json(id)) => id.clone(),
                _ => Value::Null,
            };
            let posts = read_offline(site, me, now_ms())?.posts;
            let Some(found) = posts.iter().find(|one| one["post"]["id"] == wanted) else {
                return Ok(false);
            };
            eprintln!(
                "no line right now. this is how it was {}.",
                self.kept_when(found)
            );
            self.show(&found["post"]);
            return Ok(true);
        }
        // Only where the forum does two with the same key once.
        let Body::Json(body) = &request.body else {
            return Ok(false);
        };
        if command.method != "POST"
            || command.path != REPLIES
            || !self.has(&format!("POST {STILL_VISIBLE}"))
        {
            return Ok(false);
        }
        let waits = json!({ "key": key, "path": request.path, "json": body, "at": now_ms() });
        change_offline(site, me, now_ms(), |all| all.waiting.push(waits))?;
        eprintln!("no line right now, so your reply waits here. it goes up by itself the next time you use this with a line. see it with: offline");
        Ok(true)
    }

    fn kept_when(&self, one: &Value) -> String {
        let saved = one["savedAt"].as_i64().unwrap_or(0) / 1000;
        relative_time(&json!(saved), now(), &Words::default(), false)
    }

    /// With a line again: sends the replies that waited, and drops kept posts you may not see any more.
    pub fn catch_up(&self) -> Fine<()> {
        let me = self.forum.me();
        if me.is_none() {
            return Ok(());
        }
        let site = &self.forum.site;
        let mine = read_offline(site, me, now_ms())?;
        for one in mine.waiting.iter().filter(|one| one["trouble"].is_null()) {
            let path = one["path"].as_str().unwrap_or_default().to_string();
            let request = Request {
                method: "POST".into(),
                path: path.clone(),
                body: Body::Json(one["json"].clone()),
            };
            let sent = self
                .forum
                .ask_once(&request, "application/json", one["key"].as_str());
            // 410 is gone: it went up before and was deleted since.
            let trouble = match &sent {
                Ok(_) => None,
                Err(error) if error.status == 410 => None,
                Err(error) if error.status >= 500 || [0, 408, 429].contains(&error.status) => {
                    return Ok(())
                }
                Err(error) => Some(error.message.chars().take(300).collect::<String>()),
            };
            let is_it = |other: &Value| other["key"] == one["key"];
            change_offline(site, me, now_ms(), |all| match &trouble {
                None => all.waiting.retain(|other| !is_it(other)),
                Some(why) => {
                    for other in all.waiting.iter_mut().filter(|other| is_it(other)) {
                        other["trouble"] = json!(why);
                    }
                }
            })?;
            if trouble.is_some() {
                eprintln!("a reply that waited didn't go up. see why with: offline");
            } else if sent.is_ok() {
                eprintln!("your reply to #{} that waited is up now.", post_in(&path));
            }
        }
        if mine.posts.is_empty()
            || now_ms() - mine.checked_at < RECHECK_MS
            || !self.has(&format!("POST {STILL_VISIBLE}"))
        {
            return Ok(());
        }
        if let Ok(answer) = self.forum.post(STILL_VISIBLE, ask_visible(&mine.posts)) {
            change_offline(site, me, now_ms(), |all| {
                still_visible(&mut all.posts, &answer);
                all.checked_at = now_ms();
            })?;
        }
        Ok(())
    }

    // --- searches

    fn searches(&self) -> Fine<Vec<String>> {
        let kept = self.my_place(|place| recall(Some(place))).transpose()?;
        Ok(strings(&kept.unwrap_or_default()["searches"]))
    }

    fn remember_search(&self, typed: &str) -> Fine<()> {
        let query = typed.trim();
        if query.is_empty() || query.encode_utf16().count() > MOST_SEARCH_CHARS {
            return Ok(());
        }
        let mut last = self.searches()?;
        last.retain(|one| one.to_lowercase() != query.to_lowercase());
        last.insert(0, query.into());
        last.truncate(MOST_SEARCHES);
        self.my_place(|place| remember(Some(place), json!({ "searches": last })))
            .unwrap_or(Ok(()))
    }

    pub fn forget_searches(&self) -> Fine<()> {
        self.my_place(|place| remember(Some(place), json!({ "searches": null })))
            .unwrap_or(Ok(()))
    }

    pub fn show_searches(&self, what: Option<&str>) -> Fine<()> {
        if what == Some("clear") {
            self.forget_searches()?;
            say("forgot them.");
            return Ok(());
        }
        let last = self.searches()?;
        if last.is_empty() {
            say("you haven't searched for anything here yet.");
        } else {
            say(&clean_text(&last.join("\n")));
        }
        Ok(())
    }

    // --- the front page

    fn away(&self, user: &Value) -> Fine<Map<String, Value>> {
        let kept = recall(Some((&self.forum.site, &user["id"].to_string())))?;
        Ok(kept["cards"].as_object().cloned().unwrap_or_default())
    }

    /// Today's card of who's signed in: its name and its lines.
    fn todays_card(&self, user: &Value) -> Fine<Option<(&'static str, Vec<String>)>> {
        if !user.is_object() {
            return Ok(None);
        }
        let modules = self.site_facts()?["modules"].take();
        let has_polls = !modules.is_array() || strings(&modules).contains(&"polls".into());
        let id = next_card(user, &self.away(user)?, now_ms(), has_polls);
        let words = self.forum.words.borrow();
        Ok(id.map(|id| {
            let lines = card_lines(id, user, &words);
            (id, lines.iter().map(|line| clean_text(line)).collect())
        }))
    }

    pub fn home(&self) -> Fine<()> {
        let user = self
            .forum
            .session()
            .map(|mut session| session["user"].take())
            .unwrap_or_default();
        let branding = self.get_or_null("/api/branding");
        let banner = self.get_or_null("/api/banner")["banner"].take();
        let welcome = self.get_or_null("/api/welcome");
        let showcase = self.get_or_null("/api/traditions/showcase");
        let put = |lines: &[String]| {
            let rest = lines[1..].iter().map(|line| format!("  {line}\n"));
            let title = self.bold(&clean_text(&lines[0]));
            say(&format!(
                "{title}\n{}",
                clean_text(&rest.collect::<String>())
            ));
        };
        let said = |value: &Value| {
            value
                .as_str()
                .filter(|text| !text.is_empty())
                .map(String::from)
        };
        let name = said(&branding["name"]).unwrap_or_else(|| SITE_NAME.into());
        let mut hello = hello_lines(&self.forum.words.borrow(), &name);
        if let Some(tagline) = said(&branding["tagline"]) {
            hello[0] = format!("{name}: {tagline}");
        }
        put(&hello);
        if let Some(text) = said(&welcome["banner"]["text"]) {
            put(&[text]);
        }
        if banner.is_object() {
            let author = said(&banner["author"]).unwrap_or_default();
            put(&[
                format!("on top, by {author} (post {})", banner["postId"]),
                said(&banner["excerpt"]).unwrap_or_default(),
            ]);
        }
        if !user.is_object() {
            put(&[
                "come join the conversation!".into(),
                "have an account? signin".into(),
                "make one: signup".into(),
            ]);
        }
        if let Some((_, mut lines)) = self.todays_card(&user)? {
            lines.push("(put it away: tips hide)".into());
            put(&lines);
        }
        if let Some(items) = showcase["items"].as_array().filter(|all| !all.is_empty()) {
            put(&[format!("{} from show & tell: showcase", items.len())]);
        }
        self.run_it(&["feed".into()])
    }

    pub fn tips(&self, what: Option<&str>) -> Fine<()> {
        let user = self.forum.session()?["user"].take();
        if !user.is_object() {
            return oops("sign in first: signin");
        }
        let id = user["id"].to_string();
        let away = self.away(&user)?;
        let keep = |cards: Map<String, Value>| {
            remember(Some((&self.forum.site, &id)), json!({ "cards": cards }))
        };
        if let Some(is_on) = what.filter(|what| *what != "hide").map(|what| what == "on") {
            keep(turn_cards(&away, is_on, now_ms()))?;
            say(if is_on {
                "welcome tips are on."
            } else {
                "welcome tips are off."
            });
            return Ok(());
        }
        let card = self.todays_card(&user)?;
        if what == Some("hide") {
            if let Some((id, _)) = card {
                let mut next = away;
                next.insert(id.into(), now_ms().into());
                keep(next)?;
            }
            let words = self.forum.words.borrow();
            say(&clean_text(&words.say(
                "newcomer.allSet",
                "all set. have fun out there!",
                &[],
            )));
            return Ok(());
        }
        let Some((id, mut lines)) = card else {
            say(if cards_on(&away) {
                "no card today."
            } else {
                "welcome tips are off. back on: tips on"
            });
            return Ok(());
        };
        lines[0] = self.bold(&lines[0]);
        lines.push(String::new());
        lines.push(if id == TIPS {
            "put it away: tips hide".into()
        } else {
            format!("put it away: tips hide. none of these any more: {OFF_COMMAND}")
        });
        say(&lines.join("\n"));
        Ok(())
    }

    pub fn tour(&self) {
        let stops: Vec<String> = TOUR
            .iter()
            .enumerate()
            .map(|(index, stop)| format!("{}/{} {stop}", index + 1, TOUR.len()))
            .collect();
        say(&stops.join("\n"));
    }

    // --- names and emoji

    pub fn mention(&self, typed: &str) -> Fine<()> {
        let wanted = typed.trim_start_matches('@');
        let found = self
            .forum
            .get(&format!("/api/search?q={}", encode(wanted)))?;
        let users = found["users"].as_array().cloned().unwrap_or_default();
        let names = best_names(&users, wanted);
        if names.is_empty() {
            return oops(format!("nobody here is called anything like \"{wanted}\"."));
        }
        say(&clean_text(
            &names
                .iter()
                .map(|name| format!("@{name}"))
                .collect::<Vec<_>>()
                .join("\n"),
        ));
        Ok(())
    }

    pub fn emoji(&self, what: Option<&str>, typed: Option<&str>) -> Fine<()> {
        let mine = recall(None)?;
        let tone = mine["tone"].as_u64().unwrap_or(0) as usize;
        let recent = strings(&mine["recent"]);
        let lines = |all: &[Emoji]| {
            all.iter()
                .map(|one| one.line(tone))
                .collect::<Vec<_>>()
                .join("\n")
        };
        if what == Some("tone") {
            let picked = typed.and_then(|typed| typed.parse::<usize>().ok());
            let Some(picked) = picked.filter(|tone| *tone <= DARKEST) else {
                return oops(format!("the skin tone is 0 (none) to {DARKEST} (darkest)."));
            };
            remember(None, json!({ "tone": picked }))?;
            let hand = Emoji {
                slug: "that's yours now".into(),
                char: "✋".into(),
                tones: true,
            };
            say(&hand.line(picked));
            return Ok(());
        }
        let groups = emoji_groups(&self.get_or_null("/api/emoji"));
        if what == Some("groups") {
            let Some(typed) = typed else {
                let all: Vec<String> = groups
                    .iter()
                    .map(|(name, all)| format!("{name} ({})", all.len()))
                    .collect();
                say(&all.join("\n"));
                return Ok(());
            };
            let Some((_, all)) = groups.iter().find(|(name, _)| name == typed) else {
                let names: Vec<&str> = groups.iter().map(|(name, _)| name.as_str()).collect();
                return oops(format!("the groups are: {}.", names.join(", ")));
            };
            say(&lines(all));
            return Ok(());
        }
        let all: Vec<Emoji> = groups.into_iter().flat_map(|(_, all)| all).collect();
        let Some(typed) = typed else {
            let last: Vec<Emoji> = recent
                .iter()
                .filter_map(|slug| all.iter().find(|one| one.slug == *slug).cloned())
                .collect();
            say(&if last.is_empty() {
                "which one? like: emoji find red heart".into()
            } else {
                lines(&last)
            });
            return Ok(());
        };
        let found = find_emoji(&all, typed);
        // Only a clear pick is one you'll want again.
        let slug = typed.trim().to_lowercase().replace(' ', "_");
        let pick = match found.as_slice() {
            [] => return oops(format!("no emoji is called \"{typed}\".")),
            [one] => Some(one),
            _ => found.iter().find(|one| one.slug == slug),
        };
        if let Some(pick) = pick {
            let mut next = recent;
            next.retain(|slug| *slug != pick.slug);
            next.insert(0, pick.slug.clone());
            next.truncate(MOST_RECENT);
            remember(None, json!({ "recent": next }))?;
        }
        say(&lines(&found));
        Ok(())
    }

    // --- your language

    pub fn language(&self, typed: Option<&str>) -> Fine<()> {
        let Some(typed) = typed else {
            let mine = self.forum.words.borrow().code.clone();
            let all: Vec<String> = locales()
                .iter()
                .map(|(code, name)| {
                    format!("{} {code}  {name}", if *code == mine { "*" } else { " " })
                })
                .collect();
            say(&format!(
                "{}\n\npick one with: language es (or \"auto\" for your computer's)",
                all.join("\n")
            ));
            return Ok(());
        };
        let code = match_locale(typed);
        if code.is_none() && typed != "auto" {
            return oops(format!(
                "the forum isn't in \"{typed}\". see them all with: language"
            ));
        }
        remember(
            None,
            json!({ "language": code.filter(|_| typed != "auto") }),
        )?;
        self.load_words()?;
        let mine = self.forum.words.borrow().code.clone();
        let name = locales()
            .into_iter()
            .find(|(code, _)| *code == mine)
            .map_or("", |(_, name)| name);
        say(&format!(
            "{name}. posts, times and what goes wrong are in it; the commands stay in English."
        ));
        Ok(())
    }

    // --- without a line

    pub fn offline(&self, what: Option<&str>, typed: Option<&str>) -> Fine<()> {
        let me = self.forum.me();
        let site = &self.forum.site;
        if me.is_none() {
            return oops("sign in first: only a member's posts are kept.");
        }
        let mine = read_offline(site, me, now_ms())?;
        match what {
            Some("clear") => {
                forget_offline(site)?;
                say("gone.");
                return Ok(());
            }
            Some("drop") => {
                let typed = typed.unwrap_or_default();
                let number: usize = typed.parse().map_err(|_| {
                    Oops::new(format!("number has to be a whole number, not \"{typed}\"."))
                })?;
                if !(1..=mine.waiting.len()).contains(&number) {
                    return oops(
                        "there's no waiting reply with that number. see them with: offline",
                    );
                }
                change_offline(site, me, now_ms(), |all| {
                    all.waiting.remove(number - 1);
                })?;
                say("thrown away.");
                return Ok(());
            }
            Some("send") => {
                if mine.waiting.is_empty() {
                    say("nothing waits.");
                    return Ok(());
                }
                change_offline(site, me, now_ms(), |all| {
                    for one in all.waiting.iter_mut().filter_map(Value::as_object_mut) {
                        one.shift_remove("trouble");
                    }
                })?;
                return self.catch_up();
            }
            _ => {}
        }
        if !mine.waiting.is_empty() {
            let mut lines = vec!["replies that wait:".to_string()];
            for (index, one) in mine.waiting.iter().enumerate() {
                let to = post_in(one["path"].as_str().unwrap_or_default());
                let body = short(one["json"]["body"].as_str().unwrap_or_default());
                lines.push(format!("  {}. to #{to}: {body}", index + 1));
                if let Some(why) = one["trouble"].as_str() {
                    lines.push(format!("     it didn't go up: {}", clean_text(why)));
                }
            }
            say(&format!("{}\n", lines.join("\n")));
        }
        if mine.posts.is_empty() {
            say("no posts are kept here yet. the ones you open are, for two weeks.");
            return Ok(());
        }
        let mut lines = vec!["you can read these without a line, with: post <number>".to_string()];
        for one in &mine.posts {
            let post = &one["post"];
            let author = clean_text(post["author"]["username"].as_str().unwrap_or_default());
            let body = post["body"].as_str().unwrap_or_default();
            let start = self.lines(&json!({ "id": 0, "body": body }))[1..].join(" ");
            lines.push(format!(
                "  #{} {author} · kept {}: {}",
                post["id"],
                self.kept_when(one),
                short(&start)
            ));
        }
        say(&lines.join("\n"));
        Ok(())
    }
}
