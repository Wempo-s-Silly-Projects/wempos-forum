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

//! Help while you write, like clients/cli/src/writing.js and emoji.js: the
//! website's own rules about length and capitals, names, and finding an emoji.

use serde_json::Value;

const MEMBER: usize = 4750;
const STAFF: usize = 50_000;
const LETTERS: usize = 12;
const MOST_NAMES: usize = 6;
const MOST_FOUND: usize = 120;
const EMOJI: &str = include_str!("../../cli/src/emoji-data.js");
const OURS: &str = include_str!("../../cli/src/shortcodes.js");
/// None, then light to dark.
const TONES: [&str; 6] = [
    "",
    "\u{1F3FB}",
    "\u{1F3FC}",
    "\u{1F3FD}",
    "\u{1F3FE}",
    "\u{1F3FF}",
];
pub const DARKEST: usize = TONES.len() - 1;

pub fn longest_text(role: &str) -> usize {
    if ["owner", "admin"].contains(&role) {
        STAFF
    } else {
        MEMBER
    }
}

/// Where a link, `code` or an @name that starts here ends.
fn kept_until(text: &str) -> Option<usize> {
    let lower: String = text
        .chars()
        .take(8)
        .collect::<String>()
        .to_ascii_lowercase();
    let while_is = |from: usize, is_in: fn(char) -> bool| {
        text[from..]
            .find(|letter| !is_in(letter))
            .map_or(text.len(), |end| from + end)
    };
    for start in ["http://", "https://"] {
        if lower.starts_with(start) {
            let end = while_is(start.len(), |letter| !letter.is_whitespace());
            return (end > start.len()).then_some(end);
        }
    }
    if let Some(code) = text.strip_prefix('`') {
        let end = code.find(['`', '\n'])?;
        return code[end..].starts_with('`').then_some(end + 2);
    }
    if text.starts_with('@') {
        let end = while_is(1, |letter| {
            letter.is_ascii_alphanumeric() || "_-".contains(letter)
        });
        return (end > 1).then_some(end);
    }
    None
}

/// The text in pieces; true for the ones that stay the way they were typed.
fn pieces(text: &str) -> Vec<(bool, &str)> {
    let mut found = vec![];
    let (mut from, mut at) = (0, 0);
    while let Some(letter) = text[at..].chars().next() {
        if let Some(length) = kept_until(&text[at..]) {
            found.push((false, &text[from..at]));
            found.push((true, &text[at..at + length]));
            at += length;
            from = at;
        } else {
            at += letter.len_utf8();
        }
    }
    found.push((false, &text[from..]));
    found
}

/// Chinese, Arabic and many more have no capitals at all.
fn has_case(letter: char) -> bool {
    !letter.to_lowercase().eq(letter.to_uppercase())
}

pub fn is_shouting(text: &str) -> bool {
    let letters: Vec<char> = pieces(text)
        .into_iter()
        .filter(|(is_kept, _)| !is_kept)
        .flat_map(|(_, part)| part.chars())
        .filter(|letter| has_case(*letter))
        .collect();
    let loud = letters
        .iter()
        .filter(|letter| letter.to_uppercase().eq([**letter]))
        .count();
    letters.len() >= LETTERS && loud * 10 >= letters.len() * 7
}

/// "HI THERE. I AM HERE" becomes "Hi there. I am here".
pub fn sentence_case(text: &str) -> String {
    let mut is_start = true;
    let mut calm = String::new();
    for (is_kept, part) in pieces(text) {
        if is_kept {
            is_start = false;
            calm.push_str(part);
            continue;
        }
        let mut lower = String::new();
        for letter in part.to_lowercase().chars() {
            let is_first = is_start && has_case(letter);
            if ".!?\n".contains(letter) {
                is_start = true;
            } else if !letter.is_whitespace() {
                is_start = false;
            }
            if is_first {
                lower.extend(letter.to_uppercase());
            } else {
                lower.push(letter);
            }
        }
        let is_word = |letter: Option<char>| {
            letter.is_some_and(|letter| letter.is_alphanumeric() || letter == '_')
        };
        let letters: Vec<char> = lower.chars().collect();
        for (index, letter) in letters.iter().enumerate() {
            let before = index.checked_sub(1).map(|index| letters[index]);
            let is_alone = !is_word(before) && !is_word(letters.get(index + 1).copied());
            calm.push(if *letter == 'i' && is_alone {
                'I'
            } else {
                *letter
            });
        }
    }
    calm
}

/// The members somebody most likely means by the start of a name: the name
/// itself, then names that start with it, then names that have it in them.
pub fn best_names(users: &[Value], typed: &str) -> Vec<String> {
    let wanted = typed.trim_start_matches('@').to_lowercase();
    let mut close: Vec<(u8, String, &str)> = users
        .iter()
        .filter_map(|user| {
            let name = user["username"].as_str()?;
            let lower = name.to_lowercase();
            let tier = if lower == wanted {
                0
            } else if lower.starts_with(&wanted) {
                1
            } else if lower.contains(&wanted) {
                2
            } else {
                return None;
            };
            Some((tier, lower, name))
        })
        .collect();
    close.sort();
    close
        .into_iter()
        .take(MOST_NAMES)
        .map(|(_, _, name)| name.into())
        .collect()
}

#[derive(Clone, Debug, PartialEq)]
pub struct Emoji {
    pub slug: String,
    pub char: String,
    pub tones: bool,
}

impl Emoji {
    /// The ones that only exist here are written as :name:.
    fn named(slug: &str) -> Self {
        Self {
            slug: slug.into(),
            char: format!(":{slug}:"),
            tones: false,
        }
    }

    /// The tone goes right behind the first character, in place of its "draw me in colour" mark.
    pub fn line(&self, tone: usize) -> String {
        let mut char = self.char.clone();
        if let Some(tone) = TONES
            .get(tone)
            .filter(|tone| self.tones && !tone.is_empty())
        {
            let mut letters = self.char.chars();
            char = letters.next().map(String::from).unwrap_or_default() + tone;
            char.push_str(letters.as_str().trim_start_matches('\u{FE0F}'));
        }
        format!("{char}  {}", self.slug)
    }
}

/// The names in `export const NAME = names(...)`.
fn ours(name: &str) -> Vec<&'static str> {
    let start = format!("export const {name} = names(");
    OURS.split_once(&start)
        .and_then(|(_, rest)| rest.split_once(");"))
        .map(|(all, _)| all.trim_matches(['`', '"']).split_whitespace().collect())
        .unwrap_or_default()
}

/// Every group and its emoji. `community`: what GET /api/emoji gives.
pub fn emoji_groups(community: &Value) -> Vec<(String, Vec<Emoji>)> {
    let mut groups: Vec<(String, Vec<Emoji>)> = EMOJI
        .lines()
        .filter_map(|line| {
            let (name, packed) = line.strip_prefix("  ")?.split_once(": \"")?;
            let all = packed.strip_suffix("\",")?.split('|').filter_map(|one| {
                let mut parts = one.split('~');
                Some(Emoji {
                    char: parts.next()?.into(),
                    slug: parts.next()?.into(),
                    tones: parts.next() == Some("t"),
                })
            });
            Some((name.into(), all.collect()))
        })
        .collect();
    let sorted = |mut all: Vec<&str>| -> Vec<Emoji> {
        all.sort_unstable();
        all.into_iter().map(Emoji::named).collect()
    };
    let [pride, more, faces, forum] =
        ["PRIDE_FLAGS", "MORE_FLAGS", "FACES", "FORUM_EMOJI"].map(ours);
    let theirs: Vec<&str> = community["emoji"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|one| one["name"].as_str())
        .filter(|name| {
            let is_ours = [&pride, &more, &faces, &forum]
                .iter()
                .any(|all| all.contains(name))
                || *name == "colon_three";
            !is_ours
                && (1..=80).contains(&name.len())
                && name
                    .bytes()
                    .all(|byte| matches!(byte, b'a'..=b'z' | b'0'..=b'9' | b'_'))
        })
        .collect();
    groups.push(("pride".into(), sorted([pride, more].concat())));
    groups.push(("custom".into(), [sorted(forum), sorted(faces)].concat()));
    if !theirs.is_empty() {
        groups.push(("community".into(), sorted(theirs)));
    }
    groups
}

/// Every word has to be in the name: "red heart" finds red_heart.
pub fn find_emoji(all: &[Emoji], typed: &str) -> Vec<Emoji> {
    let lower = typed.to_lowercase();
    let words: Vec<&str> = lower
        .split(|letter: char| letter.is_whitespace() || "_:".contains(letter))
        .filter(|word| !word.is_empty())
        .collect();
    if words.is_empty() {
        return vec![];
    }
    all.iter()
        .filter(|one| words.iter().all(|word| one.slug.contains(word)))
        .take(MOST_FOUND)
        .cloned()
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn capitals_like_the_website() {
        assert!(is_shouting("HI THERE. I AM HERE"));
        assert!(!is_shouting("HI"));
        assert!(!is_shouting("see https://X.COM/ABCDEFGHIJKLMNOP"));
        assert!(!is_shouting("你好你好你好你好你好你好"));
        assert_eq!(
            sentence_case("HELLO @ANN SEE https://X.COM/ABC `CODE` OK. AM I"),
            "Hello @ANN see https://X.COM/ABC `CODE` ok. Am I"
        );
    }

    #[test]
    fn finds_names_and_emoji() {
        let users = ["Annabel", "Joanna", "ann", "Bob"].map(|name| json!({ "username": name }));
        assert_eq!(best_names(&users, "@Ann"), ["ann", "Annabel", "Joanna"]);
        let community =
            json!({ "emoji": [{ "name": "my_cat" }, { "name": "owo" }, { "name": "NO" }] });
        let groups = emoji_groups(&community);
        assert_eq!(
            groups.last().map(|(name, all)| (name.as_str(), all.len())),
            Some(("community", 1))
        );
        let all: Vec<Emoji> = groups.into_iter().flat_map(|(_, all)| all).collect();
        assert_eq!(
            find_emoji(&all, "waving hand")[0].line(5),
            "👋🏿  waving_hand"
        );
        assert_eq!(
            find_emoji(&all, "trans_flag")
                .iter()
                .find(|one| one.slug == "trans_flag")
                .map(|one| one.line(5)),
            Some(":trans_flag:  trans_flag".into())
        );
    }
}
