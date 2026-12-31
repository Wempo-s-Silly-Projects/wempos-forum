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

//! Covers ||spoilers||, and only what the website shows as one: the same rules
//! as public/js/shared/markdown-core.js, minus what can't change a spoiler.

const MASK: &str = "▒▒▒";
const PAIRED: [&str; 4] = ["`", "**", "~~", "||"];

struct Line<'a> {
    text: &'a str,
    /// Where it starts in the body.
    at: usize,
}

/// The runs of lines that belong together. Code has none.
fn runs(body: &str) -> Vec<Vec<Line<'_>>> {
    let mut runs: Vec<Vec<Line>> = vec![];
    let mut is_code = false;
    let mut was_paragraph = false;
    let mut next = 0;
    for line in body.split('\n') {
        let at = next;
        next += line.len() + 1;
        let trimmed = line.trim();
        let lead = at + line.len() - line.trim_start().len();
        if trimmed.starts_with("```") {
            is_code = !is_code;
            was_paragraph = false;
            continue;
        }
        if is_code {
            continue;
        }
        let hashes = trimmed.bytes().take_while(|byte| *byte == b'#').count();
        let mark = if (1..=6).contains(&hashes) && trimmed[hashes..].starts_with(' ') {
            hashes + 1
        } else if trimmed.starts_with("- ") || trimmed.starts_with("> ") {
            2
        } else {
            if !was_paragraph {
                runs.push(vec![]);
            }
            was_paragraph = true;
            let run = runs.last_mut().expect("a run");
            run.push(Line { text: line, at });
            continue;
        };
        was_paragraph = false;
        runs.push(vec![Line {
            text: &trimmed[mark..],
            at: lead + mark,
        }]);
    }
    runs
}

fn is_safe_link(raw: &str) -> bool {
    let value = raw.trim();
    let lower = value.to_ascii_lowercase();
    !value.contains(['\t', '\n', '\r', '\\'])
        && !value.starts_with("//")
        && ["http://", "https://", "/"]
            .iter()
            .any(|start| lower.starts_with(start))
}

/// The next place of a mark. The scan only goes forward, so what was found stays right until it's passed.
struct Finder<'a> {
    text: &'a str,
    mark: &'static str,
    from: usize,
    found: Option<usize>,
    is_new: bool,
}

impl<'a> Finder<'a> {
    fn new(text: &'a str, mark: &'static str) -> Self {
        Finder {
            text,
            mark,
            from: 0,
            found: None,
            is_new: true,
        }
    }
    fn at(&mut self, from: usize) -> Option<usize> {
        let is_known =
            !self.is_new && from >= self.from && self.found.is_none_or(|found| found >= from);
        if !is_known {
            self.is_new = false;
            self.from = from;
            self.found = self
                .text
                .get(from..)
                .and_then(|rest| rest.find(self.mark))
                .map(|found| found + from);
        }
        self.found
    }
}

/// A "*" that isn't doubled and has something other than a space after it.
fn next_italic(text: &str, from: usize) -> Option<usize> {
    let bytes = text.as_bytes();
    (from..bytes.len()).find(|at| {
        bytes[*at] == b'*' && bytes.get(at + 1).is_some_and(|next| !b" *".contains(next))
    })
}

/// Where the spoilers in one run are, with their marks.
fn spoilers(text: &str) -> Vec<(usize, usize)> {
    let mut found = vec![];
    let mut paired = PAIRED.map(|mark| Finder::new(text, mark));
    let mut stars = Finder::new(text, "*");
    let mut opens = Finder::new(text, "[");
    let mut brackets = Finder::new(text, "]");
    let mut parens = Finder::new(text, ")");
    let mut italic = next_italic(text, 0);
    let mut index = 0;
    while index < text.len() {
        if italic.is_some_and(|at| at < index) {
            italic = next_italic(text, index);
        }
        let open = opens.at(index);
        let marks = paired.each_mut().map(|finder| finder.at(index));
        let Some(next) = marks.into_iter().chain([italic, open]).flatten().min() else {
            break;
        };
        if let Some(which) = marks.iter().position(|at| *at == Some(next)) {
            let inside = next + PAIRED[which].len();
            index = match paired[which].at(inside) {
                Some(close) if close > inside => {
                    let end = close + PAIRED[which].len();
                    if PAIRED[which] == "||" {
                        found.push((next, end));
                    }
                    end
                }
                _ => inside,
            };
        } else if italic == Some(next) {
            index = match stars.at(next + 1) {
                Some(close) if close > next + 1 => close + 1,
                _ => next + 1,
            };
        } else {
            let is_picture = next > 0 && text.as_bytes()[next - 1] == b'!';
            let link = || {
                let bracket = brackets.at(next + 1)?;
                let paren = parens.at(bracket + 1)?;
                let is_link = bracket > next + 1
                    && text.as_bytes().get(bracket + 1) == Some(&b'(')
                    && is_safe_link(&text[bracket + 2..paren]);
                is_link.then_some(paren + 1)
            };
            index = (!is_picture).then(link).flatten().unwrap_or(next + 1);
        }
    }
    found
}

pub fn mask_spoilers(body: &str) -> String {
    if !body.contains("||") {
        return body.into();
    }
    let mut shown = String::new();
    let mut done = 0;
    for run in runs(body) {
        // A run of several lines is a paragraph: its lines follow each other in the body too.
        let (first, last) = (&run[0], &run[run.len() - 1]);
        let text = &body[first.at..last.at + last.text.len()];
        for (start, end) in spoilers(text) {
            shown.push_str(&body[done..first.at + start]);
            shown.push_str(MASK);
            done = first.at + end;
        }
    }
    shown + &body[done..]
}
