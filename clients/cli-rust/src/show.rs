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

//! Turns an answer of the forum into lines of text. The same as
//! clients/cli/src/show.js, and tested on the same examples.

use serde_json::{json, Map, Value};

use crate::markdown::mask_spoilers;
use crate::values::seconds_of;
use crate::words::Words;

const HIDDEN_KEYS: [&str; 10] = [
    "csrfToken",
    "ok",
    "avatarUrl",
    "bannerUrl",
    "customCssRaw",
    "profileAccent",
    "publicKey",
    "labelKey",
    "descriptionKey",
    "envVar",
];
const PAGING: [&str; 5] = ["nextBefore", "nextCursor", "hasMore", "more", "page"];
const STEPS: [(i64, &str); 6] = [
    (31_536_000, "y"),
    (2_592_000, "mo"),
    (604_800, "w"),
    (86_400, "d"),
    (3600, "h"),
    (60, "m"),
];
const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const DAY: i64 = 86_400;
const WEEK: i64 = 7 * DAY;
/// The last second a date can be, like in Node.
const LAST_DATE: i64 = 8_640_000_000_000;
const MAX_DEEP: usize = 6;
/// From here on a post is folded in a list.
const LONG_CHARS: usize = 900;
const LONG_LINES: usize = 14;

/// Without what a terminal could take as an order, or marks that turn text around.
pub fn clean_text(text: &str) -> String {
    text.chars()
        .filter(|letter| match *letter {
            '\n' | '\t' => true,
            '\u{61c}'
            | '\u{200e}'
            | '\u{200f}'
            | '\u{202a}'..='\u{202e}'
            | '\u{2066}'..='\u{2069}' => false,
            other => !other.is_control(),
        })
        .collect()
}

/// JSON with those written as \u..., so it stays the same JSON but does nothing to a terminal.
pub fn safe_json(value: &Value) -> String {
    let text = serde_json::to_string_pretty(value).expect("JSON");
    text.chars().fold(String::new(), |mut safe, letter| {
        if clean_text(letter.encode_utf8(&mut [0; 4])).is_empty() {
            safe.push_str(&format!("\\u{:04x}", letter as u32));
        } else {
            safe.push(letter);
        }
        safe
    })
}

/// "Jan 8, 2027", or 2027-01-08 in another language. In UTC, and with `is_exact` the time too.
fn date_of(at: i64, words: &Words, is_exact: bool) -> String {
    // Howard Hinnant's civil_from_days, the other way around from `seconds_of`.
    let days = at.div_euclid(DAY) + 719_468;
    let era = days.div_euclid(146_097);
    let day_of_era = days.rem_euclid(146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * shifted + 2) / 5 + 1;
    let month = if shifted < 10 {
        shifted + 3
    } else {
        shifted - 9
    };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    let date = if words.is_english() {
        format!("{} {day}, {year}", MONTHS[month as usize - 1])
    } else {
        format!("{year}-{month:02}-{day:02}")
    };
    if !is_exact {
        return date;
    }
    let minutes = at.rem_euclid(DAY) / 60;
    format!("{date} {:02}:{:02} UTC", minutes / 60, minutes % 60)
}

/// "3h ago" or "in 2d", and the date after a week or with `is_exact`. `value` is a date or seconds since 1970.
pub fn relative_time(value: &Value, now: i64, words: &Words, is_exact: bool) -> String {
    let Some(at) = value
        .as_i64()
        .or_else(|| value.as_str().and_then(seconds_of))
        .filter(|at| (-LAST_DATE..=LAST_DATE).contains(at))
    else {
        return clean_text(&plain(value));
    };
    if is_exact || now - at >= WEEK {
        return date_of(at, words, is_exact);
    }
    let away = (now - at).abs();
    let step = STEPS.iter().find(|(seconds, _)| away >= *seconds);
    if !words.is_english() {
        let (seconds, unit) = step.unwrap_or(&(i64::MAX, "s"));
        let ahead = if at > now { 1 } else { -1 };
        if let Some(said) = words.time(ahead * (away / seconds), unit) {
            return said;
        }
    }
    let Some((seconds, unit)) = step else {
        return "just now".into();
    };
    let count = format!("{}{unit}", away / seconds);
    if at > now {
        format!("in {count}")
    } else {
        format!("{count} ago")
    }
}

fn plain(value: &Value) -> String {
    value
        .as_str()
        .map_or_else(|| value.to_string(), String::from)
}
fn is_empty(value: &Value) -> bool {
    value.is_null() || value.as_str() == Some("")
}
fn many(count: i64, one: &str, more: &str) -> String {
    format!("{count} {}", if count == 1 { one } else { more })
}
fn is_time_key(key: &str) -> bool {
    key.ends_with("At") || ["at", "until", "deadline", "now"].contains(&key)
}
fn indented(lines: Vec<String>) -> Vec<String> {
    lines
        .into_iter()
        .map(|line| {
            if line.is_empty() {
                line
            } else {
                format!("  {line}")
            }
        })
        .collect()
}
fn spaced(key: &str) -> String {
    let mut words = String::new();
    let mut was_small = false;
    for letter in key.chars() {
        if letter.is_ascii_uppercase() && was_small {
            words.push(' ');
        }
        was_small = letter.is_ascii_lowercase() || letter.is_ascii_digit();
        words.extend(letter.to_lowercase());
    }
    clean_text(&words)
}

/// The start of a long post's lines, for a list.
fn folded(lines: Vec<String>, id: &str) -> Vec<String> {
    let mut left = LONG_CHARS;
    let mut kept = vec![];
    for line in lines.into_iter().take(LONG_LINES) {
        let size = line.chars().count();
        if size > left {
            if left > 0 {
                let start: String = line.chars().take(left).collect();
                let end = start.rfind(' ').unwrap_or(start.len());
                kept.push(start[..end].trim_end().into());
            }
            break;
        }
        left -= size;
        kept.push(line);
    }
    kept.push(format!("... there's more: post {id}"));
    kept
}

pub struct Show<'a> {
    pub now: i64,
    pub spoilers: bool,
    pub looks: bool,
    /// The id of who's looking.
    pub me: Option<i64>,
    pub words: &'a Words,
    /// Whole dates.
    pub is_exact: bool,
}

impl Show<'_> {
    fn text(&self, value: &Value) -> String {
        let text = plain(value);
        clean_text(&if self.spoilers {
            text
        } else {
            mask_spoilers(&text)
        })
    }
    fn look(&self, code: u8, text: String) -> String {
        if self.looks {
            format!("\u{1b}[{code}m{text}\u{1b}[0m")
        } else {
            text
        }
    }
    fn ago(&self, value: &Value) -> String {
        relative_time(value, self.now, self.words, self.is_exact)
    }
    fn say(&self, key: &str, english: &str) -> String {
        self.text(&json!(self.words.say(
            &format!("render.{key}"),
            english,
            &[]
        )))
    }
    /// "3 likes", or in another language what the website says: a whole text, or its button's word.
    fn count(&self, key: &str, number: i64, one: &str, more: &str) -> String {
        let english = many(number, one, more);
        if self.words.is_english() {
            return english;
        }
        self.text(&json!(self.words.many(key, number, &english)))
    }
    /// Ours, which reads better in English than the website's.
    fn english_or(&self, key: &str, ours: &str) -> String {
        if self.words.is_english() {
            ours.into()
        } else {
            self.say(key, ours)
        }
    }
    fn label(&self, key: &str, number: i64, one: &str, more: &str) -> String {
        if self.words.is_english() {
            return many(number, one, more);
        }
        format!("{}: {number}", self.say(key, more))
    }
    fn heading(&self, key: &str) -> String {
        self.look(1, format!("{}:", spaced(key)))
    }
    fn scalar(&self, key: &str, value: &Value) -> String {
        if let Some(yes) = value.as_bool() {
            return if yes { "yes" } else { "no" }.into();
        }
        if is_time_key(key)
            && (value.is_string() || value.as_f64().is_some_and(|number| number > 1e9))
        {
            return self.ago(value);
        }
        self.text(value)
    }
    fn name_of(&self, value: &Value) -> String {
        ["username", "name", "label"]
            .iter()
            .find_map(|key| value.get(key).filter(|one| !one.is_null()))
            .map(|one| self.text(one))
            .or_else(|| value.get("id").map(|id| format!("#{}", self.text(id))))
            .unwrap_or_default()
    }

    fn poll(&self, poll: &Value) -> Vec<String> {
        let mut lines = vec![self.text(&poll["question"])];
        for option in poll["options"].as_array().into_iter().flatten() {
            let you = if poll["viewerOption"] == option["id"] {
                " <- you"
            } else {
                ""
            };
            lines.push(format!(
                "[{}] {} ({}){you}",
                self.text(&option["id"]),
                self.text(&option["label"]),
                self.count(
                    "polls.total",
                    option["count"].as_i64().unwrap_or(0),
                    "vote",
                    "votes"
                )
            ));
        }
        if poll["closed"] == true {
            lines.push("closed".into());
        } else if !is_empty(&poll["closesAt"]) {
            lines.push(format!("closes {}", self.ago(&poll["closesAt"])));
        }
        lines
    }

    /// So nobody can make up more of the forum's lines.
    fn on_one_line(&self, value: &Value) -> String {
        let text = self.text(value);
        text.split_whitespace().collect::<Vec<_>>().join(" ")
    }

    /// A post from another fediverse server. Always plain text, like on the website.
    fn outside(&self, post: &Value) -> Vec<String> {
        let id = self.text(&post["id"]);
        let by = &post["actor"];
        let mut facts = String::new();
        let mut add = |fact: String| facts += &format!(" · {fact}");
        if !is_empty(&post["board"]) {
            add(self.text(&post["board"]));
        }
        if !is_empty(&post["createdAt"]) {
            add(self.ago(&post["createdAt"]));
        }
        if !is_empty(&post["status"]) && post["status"] != "visible" {
            add(self.text(&post["status"]));
        }
        if let Some(count) = post["replies"].as_i64().filter(|count| *count > 0) {
            let answers = many(count, "answer", "answers");
            add(format!("{answers}: outside answers {id}"));
        }
        let title = format!(
            "outside #{id} {} (@{})",
            self.on_one_line(&by["name"]),
            self.on_one_line(&by["handle"])
        );
        let mut lines = vec![self.look(1, title) + &self.look(2, facts)];
        if !is_empty(&post["title"]) {
            lines.push(format!("  {}", self.on_one_line(&post["title"])));
        }
        let written = self.text(&post["text"]);
        lines.extend(indented(written.split('\n').map(String::from).collect()));
        lines.push(format!("  link: {}", self.on_one_line(&post["apId"])));
        lines
    }

    fn post(
        &self,
        post: &Value,
        deep: usize,
        starter: Option<i64>,
        is_listed: bool,
    ) -> Vec<String> {
        if is_outside(post) {
            return self.outside(post);
        }
        let author = if post["author"].is_object() {
            self.name_of(&post["author"])
        } else if is_empty(&post["author"]) {
            String::new()
        } else {
            self.text(&post["author"])
        };
        let by = &post["author"];
        let crown = if by["role"] == "owner" { "👑 " } else { "" };
        let flair = if is_empty(&by["flair"]) {
            String::new()
        } else {
            format!(" ({})", self.text(&by["flair"]))
        };
        let author = format!("{crown}{author}{flair}");
        let count = |keys: &[&str]| {
            keys.iter()
                .find_map(|key| post[*key].as_i64())
                .filter(|count| *count > 0)
        };
        let mut facts: Vec<String> = vec![];
        let by_id = by["id"].as_i64();
        if by_id.is_some() && by_id == starter {
            facts.push(self.say("threadAuthor", "author"));
        }
        if by_id.is_some() && by_id == self.me {
            facts.push(self.say("you", "you"));
        }
        if !is_empty(&by["role"]) && by["role"] != "member" {
            facts.push(self.text(&by["role"]));
        }
        if by["isNew"] == true {
            facts.push(self.english_or("newMember", "new here"));
        }
        for (key, words) in [("cakeday", "cake day 🍰"), ("earlyV2", "early v2")] {
            if by[key] == true {
                facts.push(words.into());
            }
        }
        if post["parent"].is_object() {
            facts.push(format!("reply to #{}", self.text(&post["parent"]["id"])));
        }
        if !is_empty(&post["board"]) {
            facts.push(self.text(&post["board"]));
        }
        if !is_empty(&post["createdAt"]) {
            facts.push(self.ago(&post["createdAt"]));
        }
        if !is_empty(&post["editedAt"]) {
            facts.push(self.english_or("edited", "edited"));
        }
        facts.extend(
            count(&["likeCount", "likes"]).map(|count| self.label("like", count, "like", "likes")),
        );
        facts.extend(
            count(&["dislikeCount"])
                .map(|count| self.label("dislike", count, "dislike", "dislikes")),
        );
        facts.extend(
            count(&["replyCount", "subReplyCount", "replies"])
                .map(|count| self.count("counts.replies", count, "reply", "replies")),
        );
        facts
            .extend(count(&["viewCount"]).map(|count| self.label("views", count, "view", "views")));
        match post["viewerReaction"].as_str() {
            Some("like") => facts.push("you liked it".into()),
            Some("dislike") => facts.push("you disliked it".into()),
            _ => {}
        }
        if !is_empty(&post["suggestionStatus"]) {
            let status = plain(&post["suggestionStatus"]);
            facts.push(self.say(&status, &status));
        }
        for key in ["pinned", "locked", "unlisted", "hidden", "solved"] {
            if post[key] == true || !is_empty(&post[format!("{key}At")]) {
                facts.push(if key == "pinned" {
                    self.say(key, key)
                } else {
                    key.into()
                });
            }
        }
        if !is_empty(&post["slowModeSeconds"]) {
            facts.push(format!(
                "slow mode {}s",
                self.text(&post["slowModeSeconds"])
            ));
        }
        if !is_empty(&post["visibility"]) && post["visibility"] != "public" {
            facts.push(self.text(&post["visibility"]));
        }

        let id = self.text(&post["id"]);
        let title = self.look(
            1,
            if author.is_empty() {
                format!("#{id}")
            } else {
                format!("#{id} {author}")
            },
        );
        let mut lines = vec![if facts.is_empty() {
            title
        } else {
            title + &self.look(2, format!(" · {}", facts.join(" · ")))
        }];
        if post["notice"].is_object() {
            let notice = if is_empty(&post["notice"]["text"]) {
                self.text(&post["notice"]["type"]).replace('_', " ")
            } else {
                self.text(&post["notice"]["text"])
            };
            lines.push(format!("  notice: {notice}"));
        }
        let body = if post["body"].is_string() {
            &post["body"]
        } else {
            &post["excerpt"]
        };
        let written: Vec<String> = self.text(body).split('\n').map(String::from).collect();
        let is_long = is_listed
            && (written.len() > LONG_LINES || plain(body).encode_utf16().count() > LONG_CHARS);
        lines.extend(indented(if is_long {
            folded(written, &id)
        } else {
            written
        }));
        if !is_empty(&post["featuredLink"]) {
            lines.push(format!("  link: {}", self.text(&post["featuredLink"])));
        }
        for reply in post["latestReplies"]
            .as_array()
            .into_iter()
            .flatten()
            .take(3)
        {
            lines.push(self.look(
                2,
                format!(
                    "  > {}: {}",
                    self.text(&reply["authorUsername"]),
                    self.on_one_line(&reply["snippet"])
                ),
            ));
        }
        lines.extend(
            post["attachments"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|one| {
                    let waits = if one["awaiting"] == true {
                        format!(
                            " {}",
                            self.say("imageAwaitingReview", "image awaiting review")
                        )
                    } else {
                        String::new()
                    };
                    let kind = if one["mime"] == "application/x-poly-world" {
                        "Polytoria world"
                    } else {
                        "picture"
                    };
                    format!("  [{kind} {}]{waits}", self.text(&one["id"]))
                }),
        );
        if post["poll"].is_object() {
            lines.extend(indented(self.poll(&post["poll"])));
        }
        if let Some(replies) = post["replies"]
            .as_array()
            .filter(|replies| !replies.is_empty())
        {
            lines.push(String::new());
            lines.extend(self.list(replies, deep + 1, by_id));
        }
        if !is_empty(&post["repliesNextBefore"]) {
            lines.extend([
                String::new(),
                self.look(
                    2,
                    format!(
                        "there are older replies: replies {id} --before {}",
                        self.text(&post["repliesNextBefore"])
                    ),
                ),
            ]);
        }
        lines
    }

    /// A small thing on one line: "- #3 · name: x · at: 2h ago".
    fn one_line(&self, value: &Map<String, Value>) -> String {
        value
            .iter()
            .filter(|(key, one)| {
                !HIDDEN_KEYS.contains(&key.as_str())
                    && !is_empty(one)
                    && one.as_array().is_none_or(|list| !list.is_empty())
            })
            .map(|(key, one)| {
                let shown = match one {
                    _ if key == "id" => return format!("#{}", self.text(one)),
                    Value::Object(inner) => Some(self.name_of(one))
                        .filter(|name| !name.is_empty())
                        .unwrap_or_else(|| self.one_line(inner)),
                    Value::Array(list) => list
                        .iter()
                        .map(|part| {
                            part.as_object().map_or_else(
                                || self.scalar(key, part),
                                |inner| format!("({})", self.one_line(inner)),
                            )
                        })
                        .collect::<Vec<_>>()
                        .join(", "),
                    _ => self.scalar(key, one).replace('\n', " "),
                };
                format!("{}: {shown}", spaced(key))
            })
            .collect::<Vec<_>>()
            .join(" · ")
    }

    fn list(&self, values: &[Value], deep: usize, starter: Option<i64>) -> Vec<String> {
        let mut lines = vec![];
        for (index, value) in values.iter().enumerate() {
            if is_post(value) {
                if index > 0 {
                    lines.push(String::new());
                }
                lines.extend(self.post(value, deep, starter, deep == 0));
            } else {
                lines.push(format!(
                    "- {}",
                    value
                        .as_object()
                        .map_or_else(|| self.text(value), |inner| self.one_line(inner))
                ));
            }
        }
        lines
    }

    fn object(&self, value: &Map<String, Value>, deep: usize) -> Vec<String> {
        let mut lines = vec![];
        for (key, one) in value {
            if HIDDEN_KEYS.contains(&key.as_str())
                || is_empty(one)
                || key == "nextBefore"
                || key == "nextCursor"
            {
                continue;
            }
            match one {
                Value::Array(list) if list.is_empty() => {
                    lines.push(format!("{}: none", spaced(key)))
                }
                Value::Array(list) if !list.iter().any(Value::is_object) => lines.push(format!(
                    "{}: {}",
                    spaced(key),
                    list.iter()
                        .map(|part| self.text(part))
                        .collect::<Vec<_>>()
                        .join(", ")
                )),
                Value::Array(list) => {
                    lines.push(self.heading(key));
                    lines.extend(indented(self.list(list, deep + 1, None)));
                }
                Value::Object(inner) if inner.is_empty() => {
                    lines.push(format!("{}: none", spaced(key)))
                }
                Value::Object(inner) if deep >= MAX_DEEP => {
                    lines.push(format!("{}: {}", spaced(key), self.one_line(inner)))
                }
                Value::Object(inner) => {
                    lines.push(self.heading(key));
                    lines.extend(indented(if is_post(one) {
                        self.post(one, deep + 1, None, false)
                    } else {
                        self.object(inner, deep + 1)
                    }));
                }
                _ => {
                    let shown = self.scalar(key, one);
                    if shown.contains('\n') {
                        lines.push(format!("{}:", spaced(key)));
                        lines.extend(indented(shown.split('\n').map(String::from).collect()));
                    } else {
                        lines.push(format!("{}: {shown}", spaced(key)));
                    }
                }
            }
        }
        lines
    }

    fn more(&self, value: &Map<String, Value>) -> Vec<String> {
        let get = |key: &str| value.get(key).filter(|one| !is_empty(one));
        let next = if let Some(before) = get("nextBefore") {
            format!("--before {}", self.text(before))
        } else if let Some(cursor) = get("nextCursor") {
            format!("--cursor {}", self.text(cursor))
        } else if get("hasMore")
            .or(get("more"))
            .is_some_and(|more| *more == true)
            && get("page").is_some_and(Value::is_i64)
        {
            format!(
                "--page {}",
                get("page").and_then(Value::as_i64).unwrap_or(0) + 1
            )
        } else {
            return vec![];
        };
        vec![String::new(), self.look(2, format!("there's more: {next}"))]
    }

    pub fn lines(&self, value: &Value) -> Vec<String> {
        let or = |lines: Vec<String>, otherwise: &str| {
            if lines.is_empty() {
                vec![otherwise.into()]
            } else {
                lines
            }
        };
        match value {
            Value::Array(list) => or(self.list(list, 0, None), "nothing here."),
            _ if is_post(value) => self.post(value, 0, None, false),
            // The report on a removal request: the text has everything in `fields`.
            Value::Object(object)
                if value["text"].is_string()
                    && object.get("fields").is_some_and(Value::is_object) =>
            {
                self.text(&value["text"])
                    .split('\n')
                    .map(String::from)
                    .collect()
            }
            Value::Object(object) => {
                let mut keys = object
                    .iter()
                    .filter(|(key, _)| !PAGING.contains(&key.as_str()));
                // An answer that's one list needs no heading.
                let mut lines = match (keys.next(), keys.next()) {
                    (Some((_, Value::Array(list))), None) => {
                        or(self.list(list, 0, None), "nothing here.")
                    }
                    _ => or(self.object(object, 0), "done."),
                };
                lines.extend(self.more(object));
                lines
            }
            _ if is_empty(value) => vec!["done.".into()],
            _ => vec![self.text(value)],
        }
    }
}

/// A post from another fediverse server.
fn is_outside(value: &Value) -> bool {
    value["actor"].is_object() && value["apId"].is_string() && value["text"].is_string()
}

fn is_post(value: &Value) -> bool {
    is_outside(value)
        || value.get("id").is_some() && (value["body"].is_string() || value["excerpt"].is_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shows_what_the_node_version_shows() {
        let examples: Vec<Value> =
            serde_json::from_str(include_str!("../../cli/tests/answers.json")).expect("examples");
        for example in examples {
            let show = Show {
                now: 1_800_000_000,
                spoilers: example["spoilers"] == true,
                looks: false,
                me: example["me"].as_i64(),
                words: &Words::default(),
                is_exact: false,
            };
            assert_eq!(
                Value::from(show.lines(&example["answer"])),
                example["lines"],
                "{}",
                example["name"]
            );
        }
    }
}
