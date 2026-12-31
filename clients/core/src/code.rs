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

//! ``` blocks as data for a screen, by the rules of `public/js/text/code.js`:
//! colours, line numbers, terminal sessions, terminal colours, and long JSON
//! as a tree. The colours themselves are Prism's (`prism.rs`).

use std::fmt;
use std::sync::LazyLock;

use regress::Regex;
use serde::de::{Deserialize, Deserializer, MapAccess, SeqAccess, Visitor};
use serde_json::{json, Value};

use crate::prism::{quick_lines, Part};

const MAX_COLOURED: usize = 20_000;
const NUMBERED_FROM: usize = 5;
const TREE_FROM: usize = 20;
const PROMPT: &str = "$";
const TERMINAL: [&str; 3] = ["console", "shell-session", "terminal"];

fn length(text: &str) -> usize {
    text.encode_utf16().count()
}

/// "js" for "JS"; `None` for anything that isn't one plain word.
fn language_of(info: &str) -> Option<String> {
    let plain = |byte: u8| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-');
    ((1..=32).contains(&info.len()) && info.bytes().all(plain)).then(|| info.to_lowercase())
}

/// A script for a Polytoria world.
fn is_polytoria(info: &str) -> bool {
    info.trim().eq_ignore_ascii_case("polytoria")
}

fn command(line: &str) -> Option<&str> {
    match line.strip_prefix(PROMPT)? {
        "" => Some(""),
        rest => rest.strip_prefix(' '),
    }
}

fn draw_line(number: &str, parts: &[Part]) -> Value {
    let parts: Vec<Value> = parts
        .iter()
        .map(|(look, text)| json!({ "look": look, "text": text }))
        .collect();
    json!({ "number": number, "parts": parts })
}

fn plain(line: &str) -> Vec<Part> {
    vec![("", line.to_owned())]
}

/// `{ kind, info, text, lines, tree }`. `text` is what you copy. `lines` is
/// null for a block that's shown as it was typed. `name` is this block's own,
/// and `is_open` says whether the reader pressed something in it.
pub fn code_block(
    info: &str,
    lines: &[&str],
    name: &str,
    is_pressed: &dyn Fn(&str) -> bool,
) -> Value {
    let text = lines.join("\n");
    let kind = info.to_lowercase();
    let short = length(&text) <= MAX_COLOURED;
    let is_ansi = ["ansi", "console"].contains(&kind.as_str()) && text.contains('\u{1b}');
    let is_session = !is_ansi
        && short
        && TERMINAL.contains(&kind.as_str())
        && lines.iter().any(|line| command(line).is_some());
    let mut copied = text.clone();
    let drawn: Option<Vec<Value>> = if is_ansi {
        let (words, all) = terminal(&text);
        copied = words;
        Some(all.iter().map(|parts| draw_line("", parts)).collect())
    } else if is_session {
        let code: Vec<&str> = lines
            .iter()
            .map(|line| command(line).unwrap_or(line))
            .collect();
        copied = code.join("\n");
        let coloured = quick_lines("bash", &copied);
        let row = |(at, line): (usize, &&str)| match command(line) {
            Some(typed) => {
                let found = coloured.as_ref().and_then(|all| all.get(at));
                draw_line(PROMPT, &found.cloned().unwrap_or_else(|| plain(typed)))
            }
            None => draw_line(" ", &plain(line)),
        };
        Some(lines.iter().enumerate().map(row).collect())
    } else {
        let language = if is_polytoria(info) {
            Some("lua".to_owned())
        } else {
            language_of(info).filter(|name| name != "none")
        };
        let found = language
            .filter(|_| short)
            .map(|language| quick_lines(&language, &text));
        found.map(|coloured| {
            let numbered = lines.len() >= NUMBERED_FROM;
            let row = |(at, line): (usize, &&str)| {
                let number = if numbered {
                    (at + 1).to_string()
                } else {
                    String::new()
                };
                let found = coloured.as_ref().and_then(|all| all.get(at));
                draw_line(&number, &found.cloned().unwrap_or_else(|| plain(line)))
            };
            lines.iter().enumerate().map(row).collect()
        })
    };
    let tree = (kind == "json" && lines.len() >= TREE_FROM)
        .then(|| serde_json::from_str::<Json>(&text).ok())
        .flatten()
        .filter(|found| matches!(found, Json::Object(_) | Json::Array(_)))
        .map(|found| {
            let open = is_pressed(name);
            let mut rows = Vec::new();
            if open {
                found.rows("", 0, name, is_pressed, &mut rows);
            }
            json!({ "name": name, "open": open, "rows": rows })
        });
    json!({ "kind": "code", "info": info, "text": copied, "lines": drawn, "tree": tree })
}

// --- the JSON tree

/// JSON with its keys in the order they were typed in.
enum Json {
    Null,
    Bool(bool),
    Number(String),
    Text(String),
    Array(Vec<Json>),
    Object(Vec<(String, Json)>),
}

impl<'de> Deserialize<'de> for Json {
    fn deserialize<D: Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
        struct Any;
        impl<'de> Visitor<'de> for Any {
            type Value = Json;
            fn expecting(&self, to: &mut fmt::Formatter) -> fmt::Result {
                to.write_str("JSON")
            }
            fn visit_unit<E>(self) -> Result<Json, E> {
                Ok(Json::Null)
            }
            fn visit_bool<E>(self, value: bool) -> Result<Json, E> {
                Ok(Json::Bool(value))
            }
            fn visit_i64<E>(self, value: i64) -> Result<Json, E> {
                Ok(Json::Number(value.to_string()))
            }
            fn visit_u64<E>(self, value: u64) -> Result<Json, E> {
                Ok(Json::Number(value.to_string()))
            }
            fn visit_f64<E>(self, value: f64) -> Result<Json, E> {
                Ok(Json::Number(value.to_string()))
            }
            fn visit_str<E>(self, value: &str) -> Result<Json, E> {
                Ok(Json::Text(value.to_owned()))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut from: A) -> Result<Json, A::Error> {
                let mut all = Vec::new();
                while let Some(one) = from.next_element()? {
                    all.push(one);
                }
                Ok(Json::Array(all))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut from: A) -> Result<Json, A::Error> {
                let mut all = Vec::new();
                while let Some(entry) = from.next_entry()? {
                    all.push(entry);
                }
                Ok(Json::Object(all))
            }
        }
        from.deserialize_any(Any)
    }
}

impl Json {
    /// The rows you see: an open list or object has its insides under it. The
    /// first one is open until you close it, the others the other way round.
    fn rows(
        &self,
        key: &str,
        depth: usize,
        name: &str,
        is_pressed: &dyn Fn(&str) -> bool,
        rows: &mut Vec<Value>,
    ) {
        let (look, text) = match self {
            Json::Null => ("number", "null".to_owned()),
            Json::Bool(value) => ("number", value.to_string()),
            Json::Number(value) => ("number", value.clone()),
            Json::Text(value) => ("string", format!("\"{value}\"")),
            Json::Array(all) => ("punctuation", format!("Array[{}]", all.len())),
            Json::Object(_) => ("punctuation", "Object".to_owned()),
        };
        let opens = matches!(self, Json::Array(_) | Json::Object(_));
        let own = format!("{name}/{}", key.replace('~', "~0").replace('/', "~1"));
        let open = opens && is_pressed(&own) != (depth == 0);
        rows.push(json!({
            "key": key, "look": look, "text": text, "space": format!("{}rem", depth),
            "name": opens.then_some(&own), "open": open,
        }));
        if !open {
            return;
        }
        match self {
            Json::Array(all) => {
                for (index, one) in all.iter().enumerate() {
                    one.rows(&index.to_string(), depth + 1, &own, is_pressed, rows);
                }
            }
            Json::Object(all) => {
                for (key, one) in all {
                    one.rows(key, depth + 1, &own, is_pressed, rows);
                }
            }
            _ => {}
        }
    }
}

// --- terminal colours

/// The website's colours for the eight of a terminal, bright or not.
const ANSI: [&str; 8] = [
    "comment", "number", "string", "class", "function", "keyword", "function", "",
];

/// What a terminal would show, without the codes, and the same in colour.
fn terminal(text: &str) -> (String, Vec<Vec<Part>>) {
    static CODES: LazyLock<Regex> = LazyLock::new(|| {
        // Colours, everything else a terminal does by itself, and links or titles.
        let source = r"\x1b\[([0-9;:]*)m|\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]?";
        Regex::new(source).expect("our own pattern")
    });
    let mut lines: Vec<Vec<Part>> = vec![Vec::new()];
    let (mut words, mut look, mut from) = (String::new(), "", 0);
    let mut add = |piece: &str, look: &'static str| {
        words.push_str(piece);
        for (index, piece) in piece.split('\n').enumerate() {
            if index > 0 {
                lines.push(Vec::new());
            }
            if let Some(line) = lines.last_mut().filter(|_| !piece.is_empty()) {
                line.push((look, piece.to_owned()));
            }
        }
    };
    for found in CODES.find_iter(text) {
        add(&text[from..found.start()], look);
        from = found.end();
        let Some(codes) = found.group(1).map(|part| &text[part]) else {
            continue;
        };
        let mut codes = codes.split([';', ':']);
        while let Some(code) = codes.next() {
            match code.parse::<usize>().unwrap_or(0) {
                0 | 39 => look = "",
                code @ 30..=37 => look = ANSI[code - 30],
                code @ 90..=97 => look = ANSI[code - 90],
                // One of 256, or its own: the numbers after it aren't codes.
                38 | 48 => {
                    let more = if codes.next() == Some("5") { 1 } else { 3 };
                    codes.by_ref().take(more).for_each(drop);
                }
                _ => {}
            }
        }
    }
    add(&text[from..], look);
    (words, lines)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn block(info: &str, text: &str, pressed: &[&str]) -> Value {
        let lines: Vec<&str> = text.split('\n').collect();
        code_block(info, &lines, "code-0", &|name| pressed.contains(&name))
    }

    #[test]
    fn long_code_has_numbers_and_unknown_code_stays_plain() {
        let short = block("js", "let a", &[]);
        assert_eq!(short["lines"][0]["number"], "");
        assert_eq!(short["text"], "let a");
        let long = block("js", "1\n2\n3\n4\n5", &[]);
        assert_eq!(long["lines"][4]["number"], "5");
        assert!(block("", "let a", &[])["lines"].is_null());
        assert!(block("two words", "let a", &[])["lines"].is_null());
        assert!(block("js", &"a".repeat(MAX_COLOURED + 1), &[])["lines"].is_null());
        let unknown = block("made-up", "let a", &[]);
        assert_eq!(unknown["lines"][0]["parts"][0]["text"], "let a");
    }

    #[test]
    fn a_terminal_session_is_copied_without_its_prompts() {
        let made = block("console", "$ ls -a\nfile\n$", &[]);
        assert_eq!(made["text"], "ls -a\nfile\n");
        let numbers = [0, 1, 2].map(|at| made["lines"][at]["number"].clone());
        assert_eq!(numbers, ["$", " ", "$"]);
        assert!(!made.to_string().contains("$ ls"));
        assert_eq!(
            block("console", "just words", &[])["lines"][0]["number"],
            ""
        );
    }

    #[test]
    fn terminal_colours_become_the_websites() {
        let made = block(
            "ansi",
            "\u{1b}[31mred\u{1b}[0m \u{1b}[38;5;200mx\u{1b}[1;92mgo\nstill\u{1b}[K\u{1b}]0;t\u{7}!",
            &[],
        );
        assert_eq!(made["text"], "red xgo\nstill!");
        let parts = &made["lines"][0]["parts"];
        assert_eq!(parts[0], json!({ "look": "number", "text": "red" }));
        assert_eq!(parts[2], json!({ "look": "", "text": "x" }));
        assert_eq!(parts[3], json!({ "look": "string", "text": "go" }));
        assert_eq!(made["lines"][1]["parts"][0]["look"], "string");
    }

    #[test]
    fn long_json_is_a_tree_that_opens_step_by_step() {
        let text = format!(
            "{{\"z\": {{\"y\": [1, null]}},\n\"a\": \"hi\"{}}}",
            "\n".repeat(20)
        );
        assert!(block("json", "{}", &[])["tree"].is_null());
        assert_eq!(block("json", &text, &[])["tree"]["rows"], json!([]));
        let rows = |pressed: &[&str]| -> Vec<String> {
            let made = block("json", &text, pressed);
            let rows = made["tree"]["rows"].as_array().cloned().unwrap_or_default();
            let said = rows.iter().map(|row| {
                format!(
                    "{}:{}",
                    row["key"].as_str().unwrap(),
                    row["text"].as_str().unwrap()
                )
            });
            said.collect()
        };
        assert_eq!(rows(&["code-0"]), [":Object", "z:Object", "a:\"hi\""]);
        assert_eq!(
            rows(&["code-0", "code-0//z", "code-0//z/y"]),
            [
                ":Object",
                "z:Object",
                "y:Array[2]",
                "0:1",
                "1:null",
                "a:\"hi\""
            ]
        );
        assert_eq!(rows(&["code-0", "code-0/"]), [":Object"]);
    }
}
