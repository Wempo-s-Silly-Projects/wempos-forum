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

//! The smaller helpers around a text box, the same as the website's
//! public/js/write/caps.js, emoji-picker.js and canned-replies.js.

use std::sync::LazyLock;

use serde::Deserialize;
use serde_json::{json, Value};

use crate::text::{mask_spoilers, masked_excerpt, one_line};

const LETTERS: usize = 12;
const SHOUTING: f64 = 0.7;
const MOST_FOUND: usize = 120;
/// So many emoji at a time. Every one is a button, and a phone draws them all.
const SHOWN: usize = 120;
pub const MOST_RECENT: usize = 24;
/// None, then light to dark.
const TONES: [&str; 6] = [
    "",
    "\u{1f3fb}",
    "\u{1f3fc}",
    "\u{1f3fd}",
    "\u{1f3fe}",
    "\u{1f3ff}",
];
pub const TONE_COUNT: usize = TONES.len();
const IN_COLOUR: char = '\u{fe0f}';
const PREVIEW: usize = 139;

// ---- Mostly capitals

/// A link, `code` or @name at the start of this: how long it is. Those stay
/// the way they were typed.
fn kept(text: &str) -> Option<usize> {
    let first = text.chars().next()?;
    if first == '`' {
        let line = &text[1..text.find('\n').unwrap_or(text.len())];
        return line.find('`').map(|end| end + 2);
    }
    if first == '@' {
        let is_name = |letter: char| letter.is_ascii_alphanumeric() || "_-".contains(letter);
        let name = &text[1..];
        let end = name.find(|letter| !is_name(letter)).unwrap_or(name.len());
        return (end > 0).then_some(end + 1);
    }
    let mark = ["https://", "http://"].into_iter().find(|mark| {
        text.get(..mark.len())
            .is_some_and(|start| start.eq_ignore_ascii_case(mark))
    })?;
    let address = &text[mark.len()..];
    let end = address.find(crate::text::is_space).unwrap_or(address.len());
    (end > 0).then_some(mark.len() + end)
}

/// The text in pieces, and whether each one stays as it is.
fn pieces(text: &str) -> Vec<(&str, bool)> {
    let (mut all, mut from, mut at) = (vec![], 0, 0);
    while let Some(letter) = text[at..].chars().next() {
        let Some(length) = kept(&text[at..]) else {
            at += letter.len_utf8();
            continue;
        };
        all.push((&text[from..at], false));
        all.push((&text[at..at + length], true));
        at += length;
        from = at;
    }
    all.push((&text[from..], false));
    all
}

/// Chinese, Arabic and many more have no capitals at all.
fn has_case(letter: char) -> bool {
    !letter.to_lowercase().eq(letter.to_uppercase())
}

pub fn is_shouting(text: &str) -> bool {
    let pieces = pieces(text);
    let loose = pieces.iter().filter(|(_, stays)| !stays);
    let letters: Vec<char> = loose
        .flat_map(|(piece, _)| piece.chars())
        .filter(|letter| has_case(*letter))
        .collect();
    let is_capital = |letter: &&char| letter.to_uppercase().eq([**letter]);
    let capitals = letters.iter().filter(is_capital).count();
    letters.len() >= LETTERS && capitals as f64 / letters.len() as f64 >= SHOUTING
}

/// "HI THERE. I AM HERE" -> "Hi there. I am here"
pub fn sentence_case(text: &str) -> String {
    let mut starting = true;
    let mut out = String::with_capacity(text.len());
    for (piece, stays) in pieces(text) {
        if stays {
            starting = false;
            out.push_str(piece);
            continue;
        }
        let mut lower = String::with_capacity(piece.len());
        for letter in piece.to_lowercase().chars() {
            let first = starting && has_case(letter);
            if ".!?\n".contains(letter) {
                starting = true;
            } else if !crate::text::is_space(letter) {
                starting = false;
            }
            if first {
                lower.extend(letter.to_uppercase());
            } else {
                lower.push(letter);
            }
        }
        out.push_str(&with_big_i(&lower));
    }
    out
}

/// An "i" on its own is "I".
fn with_big_i(text: &str) -> String {
    let is_word = |letter: Option<char>| {
        letter.is_some_and(|letter| letter.is_alphanumeric() || letter == '_')
    };
    let mut before = None;
    let mut letters = text.chars().peekable();
    let mut out = String::with_capacity(text.len());
    while let Some(letter) = letters.next() {
        let alone = letter == 'i' && !is_word(before) && !is_word(letters.peek().copied());
        out.push(if alone { 'I' } else { letter });
        before = Some(letter);
    }
    out
}

// ---- Emoji

pub struct Emoji {
    pub slug: &'static str,
    sign: &'static str,
    has_tones: bool,
}

impl Emoji {
    /// The tone goes right behind the first character, in place of its "draw me
    /// in colour" mark.
    pub fn text(&self, tone: usize) -> String {
        let mark = TONES.get(tone).copied().unwrap_or_default();
        let mut rest = self.sign.chars();
        match rest.next() {
            Some(first) if self.has_tones && !mark.is_empty() => {
                let rest = rest.as_str();
                let rest = rest.strip_prefix(IN_COLOUR).unwrap_or(rest);
                format!("{first}{mark}{rest}")
            }
            _ => self.sign.to_owned(),
        }
    }
}

#[derive(Deserialize)]
struct Packed {
    name: String,
    emoji: String,
}

/// By group, out of what `node clients/core/emoji.js` made of the website's list.
pub static EMOJI: LazyLock<Vec<(&'static str, Vec<Emoji>)>> = LazyLock::new(|| {
    let packed: Vec<Packed> =
        serde_json::from_str(include_str!("emoji.json")).expect("our own file");
    // They stay as long as the app runs.
    let unpack = |Packed { name, emoji }| {
        let entries = String::leak(emoji).split('|').filter_map(|entry| {
            let mut parts = entry.split('~');
            Some(Emoji {
                sign: parts.next()?,
                slug: parts.next()?,
                has_tones: parts.next() == Some("t"),
            })
        });
        (&*String::leak(name), entries.collect())
    };
    packed.into_iter().map(unpack).collect()
});

fn every_emoji() -> impl Iterator<Item = &'static Emoji> {
    EMOJI.iter().flat_map(|(_, all)| all)
}

pub fn emoji(slug: &str) -> Option<&'static Emoji> {
    every_emoji().find(|emoji| emoji.slug == slug)
}

/// Every word has to be in the name: "red heart" finds red_heart.
pub fn find_emoji(wanted: &str) -> Vec<&'static Emoji> {
    let wanted = wanted.to_lowercase();
    let is_gap = |letter: char| crate::text::is_space(letter) || "_:".contains(letter);
    let words: Vec<&str> = wanted
        .split(is_gap)
        .filter(|word| !word.is_empty())
        .collect();
    if words.is_empty() {
        return vec![];
    }
    every_emoji()
        .filter(|emoji| words.iter().all(|word| emoji.slug.contains(word)))
        .take(MOST_FOUND)
        .collect()
}

/// The emoji window while it's open.
pub struct EmojiPicker {
    /// The text box they're for.
    pub name: String,
    group: &'static str,
    shown: usize,
    wanted: String,
}

const RECENT: &str = "recent";

/// What stands for a group, as on the website.
fn sign(group: &str) -> &'static str {
    match group {
        "smileys" => "\u{1f600}",
        "people" => "\u{1f44b}",
        "animals" => "\u{1f43b}",
        "food" => "\u{1f354}",
        "travel" => "\u{1f697}",
        "activities" => "\u{26bd}",
        "objects" => "\u{1f4a1}",
        "symbols" => "\u{1f49c}",
        _ => "\u{1f3c1}",
    }
}

impl EmojiPicker {
    pub fn new(name: String, any_recent: bool) -> Self {
        Self {
            name,
            group: if any_recent { RECENT } else { EMOJI[0].0 },
            shown: SHOWN,
            wanted: String::new(),
        }
    }

    pub fn open(&mut self, group: &str) {
        let mut groups = std::iter::once(RECENT).chain(EMOJI.iter().map(|(name, _)| *name));
        if let Some(group) = groups.find(|name| *name == group) {
            self.group = group;
            self.shown = SHOWN;
            self.wanted.clear();
        }
    }

    pub fn more(&mut self) {
        self.shown += SHOWN;
    }

    pub fn look_for(&mut self, wanted: String) {
        self.wanted = wanted;
        self.shown = SHOWN;
    }

    pub fn view(&self, lately: &[String], tone: usize) -> Value {
        let searching = !self.wanted.trim().is_empty();
        let group = EMOJI.iter().find(|(name, _)| *name == self.group);
        let entries: Vec<&Emoji> = if searching {
            find_emoji(&self.wanted)
        } else if let Some((_, all)) = group {
            all.iter().collect()
        } else {
            lately.iter().filter_map(|slug| emoji(slug)).collect()
        };
        let draw = |emoji: &&Emoji| json!({ "id": emoji.slug, "text": emoji.text(tone), "name": emoji.slug.replace('_', " ") });
        let mut groups: Vec<Value> = EMOJI
            .iter()
            .map(|(name, _)| json!({ "id": name, "sign": sign(name), "picked": !searching && *name == self.group }))
            .collect();
        if !lately.is_empty() {
            groups.insert(
                0,
                json!({ "id": RECENT, "sign": null, "picked": !searching && self.group == RECENT }),
            );
        }
        let hand = Emoji {
            slug: "",
            sign: "\u{270b}",
            has_tones: true,
        };
        let tones: Vec<Value> = (0..TONE_COUNT)
            .map(|at| json!({ "id": at, "text": hand.text(at), "picked": at == tone }))
            .collect();
        json!({
            "wanted": self.wanted,
            "searching": searching,
            "groups": groups,
            "group": if searching { "results" } else { self.group },
            "tones": tones,
            "emoji": entries.iter().take(self.shown).map(draw).collect::<Vec<_>>(),
            "count": entries.len(),
            "more": entries.len() > self.shown,
        })
    }
}

// ---- Saved replies

/// The replies with every word somebody looks for in their title or text.
pub fn find_replies<'a>(replies: &'a [Value], wanted: &str) -> Vec<&'a Value> {
    let wanted = wanted.to_lowercase();
    let words: Vec<&str> = wanted.split_whitespace().collect();
    let has = |reply: &&Value| {
        let part = |name: &str| reply[name].as_str().unwrap_or_default().to_lowercase();
        let text = format!("{}\n{}", part("title"), part("body"));
        words.iter().all(|word| text.contains(word))
    };
    replies.iter().filter(has).collect()
}

/// One line of it. What a spoiler hides stays hidden.
pub fn preview(body: &str) -> String {
    let line = one_line(&mask_spoilers(body));
    if line.encode_utf16().count() <= PREVIEW + 1 {
        return line;
    }
    masked_excerpt(&line, PREVIEW)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mostly_capitals_is_shouting() {
        assert!(is_shouting("WHY IS THE POND SO LOUD"));
        assert!(!is_shouting("OK THEN"), "too short to say");
        assert!(!is_shouting("why is the pond so loud, BOB?"));
        assert!(!is_shouting(
            "see HTTPS://EXAMPLE.COM/LOUDPLACE and `SOME_LOUD_CODE`"
        ));
        assert!(!is_shouting("水の音がとてもうるさいです、本当に"));
    }

    #[test]
    fn lowering_keeps_names_links_and_code() {
        assert_eq!(
            sentence_case("HI @MossGoblin, I AM HERE. LOOK AT `MY CODE`! AND HTTPS://A.EXAMPLE/B"),
            "Hi @MossGoblin, I am here. Look at `MY CODE`! And HTTPS://A.EXAMPLE/B"
        );
        assert_eq!(sentence_case("ÉCOUTE\nIN IT, I'M"), "Écoute\nIn it, I'm");
    }

    #[test]
    fn a_tone_goes_behind_the_first_sign() {
        let wave = emoji("waving_hand").expect("there");
        assert_eq!(wave.text(0), "\u{1f44b}");
        assert_eq!(wave.text(5), "\u{1f44b}\u{1f3ff}");
        let hand = emoji("hand_with_fingers_splayed").expect("there");
        assert_eq!(hand.text(1), "\u{1f590}\u{1f3fb}", "no colour mark left");
        let grin = emoji("grinning_face").expect("there");
        assert_eq!(grin.text(5), "\u{1f600}", "it has none");
        assert_eq!(wave.text(99), "\u{1f44b}");
    }

    #[test]
    fn the_picker_shows_one_group_or_what_was_looked_for() {
        let mut picker = EmojiPicker::new("new".into(), false);
        let view = picker.view(&[], 0);
        assert_eq!(view["group"], "smileys");
        assert_eq!(view["emoji"][0]["text"], "\u{1f600}");
        assert_eq!(view["groups"][0]["id"], "smileys", "nothing used yet");
        picker.open("people");
        assert_eq!(picker.view(&[], 0)["more"], true);
        assert_eq!(
            picker.view(&[], 0)["emoji"].as_array().map(Vec::len),
            Some(120)
        );
        picker.look_for("Red :HEART".into());
        let found = picker.view(&[], 0);
        assert_eq!(
            (&found["group"], &found["emoji"][0]["id"]),
            (&json!("results"), &json!("red_heart"))
        );
        picker.open("nonsense");
        assert_eq!(picker.view(&[], 0)["searching"], true);
        picker.open("recent");
        let lately = ["frog".to_owned(), "gone".to_owned()];
        assert_eq!(picker.view(&lately, 0)["count"], 1);
    }

    #[test]
    fn a_saved_reply_is_found_by_all_its_words() {
        let all = [json!({ "title": "Welcome", "body": "read the RULES, ||or else||" })];
        assert_eq!(find_replies(&all, " rules  welc ").len(), 1);
        assert_eq!(find_replies(&all, "rules frog").len(), 0);
        assert_eq!(find_replies(&all, "").len(), 1);
        assert!(!preview(all[0]["body"].as_str().unwrap()).contains("else"));
        assert_eq!(preview(&"a".repeat(140)).chars().count(), 140);
        assert_eq!(preview(&"a".repeat(141)), format!("{}…", "a".repeat(139)));
    }
}
