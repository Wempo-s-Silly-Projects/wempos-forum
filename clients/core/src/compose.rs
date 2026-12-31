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

//! What goes along with a text: pictures, GIFs and a poll, the gallery to pick
//! GIFs from, and the names that come up after an "@". The same rules as
//! public/js/write/pictures.js, gallery.js, poll.js and mentions.js.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::feed::Status;
use crate::picture::Picture;

/// Pictures and GIFs together.
pub const MOST_PICTURES: usize = 3;
pub const OPTIONS: usize = 4;
const FEWEST_OPTIONS: usize = 2;
/// So many of the gallery at a time: a GIF can be 10 MiB.
const SHOWN: usize = 24;
const MOST_RECENT: usize = 8;
const MOST_NAMES: usize = 6;
const LONGEST_NAME: usize = 100;

#[derive(Default)]
pub struct Attached {
    pub pictures: Vec<Picture>,
    /// Their ids in the gallery.
    pub gifs: Vec<String>,
    pub poll: Option<Poll>,
    /// So many are still being made ready.
    pub preparing: usize,
    /// What was left out, and why.
    pub trouble: Option<String>,
    pub said: Option<String>,
}

impl Attached {
    pub fn free(&self) -> usize {
        MOST_PICTURES.saturating_sub(self.pictures.len() + self.gifs.len() + self.preparing)
    }

    /// Tells two posts with the same text and other pictures apart.
    pub fn mark(&self) -> String {
        let pictures = self.pictures.iter().map(|picture| picture.address.clone());
        let all: Vec<String> = pictures.chain(self.gifs.iter().cloned()).collect();
        all.join(" ")
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Poll {
    pub question: String,
    pub options: Vec<String>,
    /// In so many seconds.
    #[serde(rename = "closesIn", skip_serializing_if = "Option::is_none")]
    pub closes: Option<u32>,
}

/// What's in the window for a poll. It stays there when you close it.
#[derive(Default)]
pub struct PollForm {
    pub question: String,
    pub options: [String; OPTIONS],
    pub closes: Option<u32>,
    pub trouble: Option<&'static str>,
}

impl PollForm {
    fn filled(&self) -> Vec<String> {
        let options = self.options.iter().map(|option| option.trim());
        options
            .filter(|option| !option.is_empty())
            .map(str::to_owned)
            .collect()
    }

    /// Capitals don't count.
    fn twice(&self, option: &str) -> bool {
        let clean = |text: &str| text.trim().to_lowercase();
        let wanted = clean(option);
        !wanted.is_empty()
            && self
                .options
                .iter()
                .filter(|one| clean(one) == wanted)
                .count()
                > 1
    }

    /// The poll, or the key of what's wrong with it.
    pub fn poll(&self) -> Result<Poll, &'static str> {
        let (question, options) = (self.question.trim().to_owned(), self.filled());
        if question.is_empty() || options.len() < FEWEST_OPTIONS {
            return Err("composer.pollInvalid");
        }
        if options.iter().any(|option| self.twice(option)) {
            return Err("composer.pollDuplicate");
        }
        Ok(Poll {
            question,
            options,
            closes: self.closes,
        })
    }

    pub fn view(&self) -> Value {
        let options: Vec<Value> = self
            .options
            .iter()
            .enumerate()
            .map(|(at, option)| {
                let number = at + 1;
                json!({ "name": format!("poll-option-{number}"), "text": option, "twice": self.twice(option) })
            })
            .collect();
        json!({
            "question": self.question,
            "options": options,
            "closes": self.closes.unwrap_or_default(),
            "twice": self.options.iter().any(|option| self.twice(option)),
            "trouble": self.trouble,
            "preview": { "question": self.question.trim(), "options": self.filled() },
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Gif {
    pub id: String,
    pub url: String,
    #[serde(default, rename = "useCount")]
    pub uses: u64,
}

/// The gallery while it's open.
pub struct Gallery {
    /// The place of a picture somebody adds to it. Every one that opens has
    /// its own, so an answer for a closed one doesn't end up in the next.
    pub place: String,
    /// The text box the GIFs are for.
    pub name: String,
    pub status: Status,
    pub all: Vec<Gif>,
    pub picked: Vec<String>,
    pub popular: bool,
    shown: usize,
    /// A picture of your own is on its way into it.
    pub sending: bool,
    pub trouble: Option<String>,
    pub said: Option<String>,
}

impl Gallery {
    pub fn new(place: String, name: String) -> Self {
        Self {
            place,
            name,
            status: Status::Loading,
            all: vec![],
            picked: vec![],
            popular: false,
            shown: SHOWN,
            sending: false,
            trouble: None,
            said: None,
        }
    }

    pub fn more(&mut self) {
        self.shown += SHOWN;
    }

    /// Yours come first, and only ones the gallery still has.
    pub fn view(&self, lately: &[String]) -> Value {
        let draw = |gif: &&Gif| json!({ "id": gif.id, "src": gif.url, "picked": self.picked.contains(&gif.id) });
        let recent = lately
            .iter()
            .filter_map(|id| self.all.iter().find(|gif| gif.id == *id));
        let recent: Vec<Value> = recent.map(|gif| draw(&gif)).collect();
        let mut rest: Vec<&Gif> = self
            .all
            .iter()
            .filter(|gif| !lately.contains(&gif.id))
            .collect();
        if self.popular {
            rest.sort_by_key(|gif| std::cmp::Reverse(gif.uses));
        }
        let (status, message) = self.status.said();
        json!({
            "status": status,
            "message": message,
            "recent": recent,
            "rest": rest.iter().take(self.shown).map(draw).collect::<Vec<_>>(),
            "more": rest.len() > self.shown,
            "popular": self.popular,
            "any": !self.picked.is_empty(),
            "sending": self.sending,
            "trouble": self.trouble,
        })
    }
}

/// The ones used last, the newest first.
pub fn remember(lately: &mut Vec<String>, used: &[String]) {
    lately.retain(|id| !used.contains(id));
    lately.splice(..0, used.iter().cloned());
    lately.truncate(MOST_RECENT);
}

/// The names that fit what somebody is typing after an "@".
pub struct Mention {
    /// The text box.
    pub name: String,
    pub wanted: String,
    pub names: Vec<String>,
    /// The one the keyboard is at.
    pub at: usize,
}

/// The part of a name right before the cursor: "hi @mos" is "mos".
pub fn name_at_end(before: &str) -> Option<&str> {
    let is_name = |letter: char| letter.is_ascii_alphanumeric() || letter == '_';
    let start = before.trim_end_matches(is_name).len();
    let (front, name) = before.split_at(start);
    let front = front.strip_suffix('@')?;
    let fits = !name.is_empty() && name.len() <= LONGEST_NAME && !front.ends_with(is_name);
    fits.then_some(name)
}

/// The best few: the name itself, then names that start with it, then ones
/// that have it in them.
pub fn best_names(users: &[Value], wanted: &str) -> Vec<String> {
    let wanted = wanted.to_lowercase();
    let mut names: Vec<(u8, String, &str)> = users
        .iter()
        .filter_map(|user| user["username"].as_str())
        .filter_map(|name| {
            let low = name.to_lowercase();
            let far = match () {
                () if low == wanted => 0,
                () if low.starts_with(&wanted) => 1,
                () if low.contains(&wanted) => 2,
                () => return None,
            };
            Some((far, low, name))
        })
        .collect();
    names.sort();
    names
        .into_iter()
        .take(MOST_NAMES)
        .map(|(.., name)| name.to_owned())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_poll_needs_a_question_and_two_different_options() {
        let mut form = PollForm::default();
        assert_eq!(form.poll(), Err("composer.pollInvalid"));
        form.question = " soup? ".into();
        form.options = ["Yes".into(), String::new(), " yes ".into(), String::new()];
        assert_eq!(form.poll(), Err("composer.pollDuplicate"));
        let twice = &form.view()["options"];
        assert_eq!(
            (&twice[0]["twice"], &twice[1]["twice"]),
            (&json!(true), &json!(false))
        );
        form.options[2] = "no".into();
        form.closes = Some(3600);
        assert_eq!(
            serde_json::to_value(form.poll().expect("fine")).expect("json"),
            json!({ "question": "soup?", "options": ["Yes", "no"], "closesIn": 3600 })
        );
    }

    #[test]
    fn the_gallery_puts_yours_first() {
        let mut gallery = Gallery::new("gallery-1".into(), "new".into());
        let gif = |id: &str, uses| Gif {
            id: id.into(),
            url: format!("/api/gifs/{id}"),
            uses,
        };
        gallery.all = vec![gif("a", 1), gif("b", 9), gif("c", 5)];
        let ids = |view: &Value| -> Vec<String> {
            let all = view.as_array().into_iter().flatten();
            all.map(|gif| gif["id"].as_str().unwrap_or_default().to_owned())
                .collect()
        };
        let mut lately = vec!["gone".to_owned(), "a".to_owned()];
        let view = gallery.view(&lately);
        assert_eq!(
            (ids(&view["recent"]), ids(&view["rest"])),
            (vec!["a".into()], vec!["b".into(), "c".into()])
        );
        remember(&mut lately, &["c".to_owned()]);
        assert_eq!(lately, ["c", "gone", "a"]);
        gallery.popular = true;
        assert_eq!(ids(&gallery.view(&[])["rest"]), ["b", "c", "a"]);
    }

    #[test]
    fn a_name_starts_after_an_at_that_stands_alone() {
        assert_eq!(name_at_end("hi @mos"), Some("mos"));
        assert_eq!(name_at_end("@a_1"), Some("a_1"));
        assert_eq!(name_at_end("(@mos"), Some("mos"));
        for none in ["me@mos", "hi @", "hi @mos ", "mos", "", "@@"] {
            assert_eq!(name_at_end(none), None, "{none}");
        }
        assert_eq!(name_at_end("ü@mos"), Some("mos"), "as on the website");
        assert_eq!(name_at_end(&format!("@{}", "a".repeat(101))), None);
    }

    #[test]
    fn the_closest_names_come_first() {
        let users =
            ["big_moss", "mossgoblin", "Moss", "cactus"].map(|name| json!({ "username": name }));
        assert_eq!(
            best_names(&users, "MOSS"),
            ["Moss", "mossgoblin", "big_moss"]
        );
    }
}
