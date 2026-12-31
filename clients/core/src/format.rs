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

//! What the formatting buttons do to the text, the same as the website's
//! public/js/write/format.js. Places are counted in bytes.

use std::ops::Range;

use crate::compose::name_at_end;

/// Put `text` over `place`, then select `select`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Change {
    pub place: Range<usize>,
    pub text: String,
    pub select: Range<usize>,
}

/// What the button `kind` does to `value`, with `picked` selected in it.
pub fn change(kind: &str, value: &str, picked: Range<usize>) -> Option<Change> {
    // Nothing to do where no letter starts or ends.
    value.get(picked.clone())?;
    Some(match kind {
        "bold" => around("**", value, picked),
        "italic" => around("*", value, picked),
        "strike" => around("~~", value, picked),
        "code" => around("`", value, picked),
        "spoiler" => around("||", value, picked),
        "link" => link(value, picked),
        "quote" => in_front("> ", value, picked),
        "list" => in_front("- ", value, picked),
        "heading" => in_front("# ", value, picked),
        "codeBlock" => code_block(value, picked),
        // "@name" finishes a name, "+text" goes over what's selected and
        // ">text" behind it.
        _ => match kind.split_at_checked(1)? {
            ("@", name) => return mention(name, value, picked),
            ("+", text) => put(text, picked),
            (">", text) => put(text, picked.end..picked.end),
            _ => return None,
        },
    })
}

/// Writes the whole name over what's typed of it ("@mos").
fn mention(name: &str, value: &str, picked: Range<usize>) -> Option<Change> {
    let typed = name_at_end(&value[..picked.end])?;
    let from = picked.end - typed.len() - 1;
    let text = format!("@{name} ");
    let to = from + text.len();
    Some(Change {
        place: from..picked.end,
        text,
        select: to..to,
    })
}

fn put(text: &str, place: Range<usize>) -> Change {
    let end = place.start + text.len();
    Change {
        place,
        text: text.to_owned(),
        select: end..end,
    }
}

/// The button that Ctrl or Command and this key stand for.
pub fn for_key(key: &str) -> Option<&'static str> {
    Some(match key {
        "b" => "bold",
        "i" => "italic",
        "k" => "link",
        _ => return None,
    })
}

fn around(mark: &str, value: &str, picked: Range<usize>) -> Change {
    let words = &value[picked.clone()];
    if is_inside(mark, value, &picked) {
        let from = picked.start - mark.len();
        return Change {
            place: from..picked.end + mark.len(),
            text: words.to_owned(),
            select: from..from + words.len(),
        };
    }
    let from = picked.start + mark.len();
    Change {
        text: format!("{mark}{words}{mark}"),
        select: from..from + words.len(),
        place: picked,
    }
}

/// Pressing the button again takes the marks away. The one star of *this*
/// isn't half of the two around **this**.
fn is_inside(mark: &str, value: &str, picked: &Range<usize>) -> bool {
    let before = &value[..picked.start];
    if !before.ends_with(mark) || !value[picked.end..].starts_with(mark) {
        return false;
    }
    let stars = before.len() - before.trim_end_matches('*').len();
    mark != "*" || stars != 2
}

fn in_front(mark: &str, value: &str, picked: Range<usize>) -> Change {
    let from = value[..picked.start].rfind('\n').map_or(0, |line| line + 1);
    let to = value[picked.end..]
        .find('\n')
        .map_or(value.len(), |line| picked.end + line);
    let lines: Vec<String> = value[from..to]
        .split('\n')
        .map(|line| format!("{mark}{line}"))
        .collect();
    let text = lines.join("\n");
    Change {
        place: from..to,
        select: from..from + text.len(),
        text,
    }
}

const ADDRESS: &str = "https://";

fn link(value: &str, picked: Range<usize>) -> Change {
    let label = &value[picked.clone()];
    // With words picked the address comes next, without any the words do.
    let select = if label.is_empty() {
        picked.start + 1..picked.start + 1
    } else {
        let from = picked.end + 3;
        from..from + ADDRESS.len()
    };
    Change {
        text: format!("[{label}]({ADDRESS})"),
        select,
        place: picked,
    }
}

const FENCE: &str = "```";

fn code_block(value: &str, picked: Range<usize>) -> Change {
    let words = &value[picked.clone()];
    let (before, after) = (&value[..picked.start], &value[picked.end..]);
    let new_line = |needed: bool| if needed { "\n" } else { "" };
    let above = new_line(!before.is_empty() && !before.ends_with('\n'));
    let below = new_line(!after.is_empty() && !after.starts_with('\n'));
    let opening = format!("{above}{FENCE}\n");
    let from = picked.start + opening.len();
    Change {
        text: format!("{opening}{words}\n{FENCE}{below}"),
        select: from..from + words.len(),
        place: picked,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `<` and `>` stand around what's selected, before and after.
    fn press(kind: &str, shown: &str) -> String {
        let start = shown.find('<').unwrap();
        let end = shown.find('>').unwrap() - 1;
        let value = shown.replacen('<', "", 1).replacen('>', "", 1);
        let Change {
            place,
            text,
            select,
        } = change(kind, &value, start..end).unwrap();
        let mut after = value;
        after.replace_range(place, &text);
        after.insert(select.end, '>');
        after.insert(select.start, '<');
        after
    }

    #[test]
    fn marks_go_around_the_words_and_away_again() {
        assert_eq!(press("bold", "a <frög> b"), "a **<frög>** b");
        assert_eq!(press("bold", "a **<frög>** b"), "a <frög> b");
        assert_eq!(press("spoiler", "<>"), "||<>||");
        assert_eq!(press("strike", "<x>"), "~~<x>~~");
        assert_eq!(press("code", "<x>"), "`<x>`");
        assert_eq!(press("italic", "**<x>**"), "***<x>***", "not half of bold");
        assert_eq!(press("italic", "***<x>***"), "**<x>**");
        assert_eq!(press("italic", "*<x>*"), "<x>");
    }

    #[test]
    fn whole_lines_get_their_mark_in_front() {
        let lines = "one\ntw<o\nthr>ee\nfour";
        assert_eq!(press("list", lines), "one\n<- two\n- three>\nfour");
        assert_eq!(press("heading", "<>"), "<# >");
    }

    #[test]
    fn a_link_asks_for_what_is_missing() {
        assert_eq!(press("link", "a <cat>"), "a [cat](<https://>)");
        assert_eq!(press("link", "a <>"), "a [<>](https://)");
    }

    #[test]
    fn a_code_block_stands_on_its_own_lines() {
        assert_eq!(press("codeBlock", "a <x> b"), "a \n```\n<x>\n```\n b");
        assert_eq!(press("codeBlock", "<x>"), "```\n<x>\n```");
        assert_eq!(press("codeBlock", "a\n<x>\nb"), "a\n```\n<x>\n```\nb");
    }

    #[test]
    fn an_emoji_goes_over_the_selection_and_a_saved_reply_behind_it() {
        assert_eq!(press("+\u{1f438}", "a <x> b"), "a \u{1f438}<> b");
        assert_eq!(press(">hi ", "a <x> b"), "a xhi <> b");
    }

    #[test]
    fn nothing_happens_to_half_a_letter_or_for_an_unknown_button() {
        assert_eq!(change("bold", "ö", 1..2), None);
        assert_eq!(change("bold", "a", 0..9), None);
        assert_eq!(change("sparkle", "a", 0..1), None);
        assert_eq!(change("é", "a", 0..1), None);
        assert_eq!(change("", "a", 0..1), None);
        assert_eq!(for_key("b"), Some("bold"));
        assert_eq!(for_key("n"), None);
    }
}
