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

//! The extra markup an owner can switch on: [details], footnotes, dates in the
//! reader's own time, checklists, and nicer quotes and dashes. The same rules
//! as `public/js/text/markup.js`, patterns included; the two are held against
//! each other in `clients/core/text.native.js`. This part only reads text,
//! `text.rs` makes it into data for a screen.

use std::collections::HashMap;
use std::sync::{LazyLock, OnceLock};

use jiff::civil::{Date, Time};
use jiff::tz::TimeZone;
use jiff::Timestamp;
use regress::{Match, Regex};

use crate::site::Site;
use crate::text::trim;

const MAX_DEPTH: usize = 4;

/// What the forum has switched on.
#[derive(Default, Clone, Copy, PartialEq, Eq, Debug)]
pub struct Markup {
    pub details: bool,
    pub footnotes: bool,
    pub dates: bool,
    pub checklist: bool,
    pub typographer: bool,
}

impl Markup {
    pub fn of(site: &Site) -> Self {
        Self {
            details: site.opted_in("discourse-details"),
            footnotes: site.opted_in("footnote"),
            dates: site.opted_in("discourse-local-dates"),
            checklist: site.opted_in("checklist"),
            typographer: site.switched_on("enable_markdown_typographer"),
        }
    }
}

fn pattern(source: &str, flags: &str) -> Regex {
    Regex::with_flags(source, flags).expect("our own pattern")
}

static DETAILS: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r#"^\s*\[details(?:=(?:"([^"\n]{0,200})"|([^\]"\s][^\]\n]{0,199}?)))?(\s+open)?\]\s*$"#,
        "i",
    )
});
static DETAILS_END: LazyLock<Regex> = LazyLock::new(|| pattern(r"^\s*\[\/details\]\s*$", "i"));
static FOOTNOTE: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"^\[\^([A-Za-z0-9_-]{1,32})\]:[ \t]+(\S.{0,499})$", ""));

fn group<'a>(found: &Match, number: usize, text: &'a str) -> Option<&'a str> {
    found.group(number).map(|part| &text[part])
}

struct Line<'a> {
    text: &'a str,
    start: usize,
    /// It belongs to a ``` block.
    code: bool,
}

fn read_lines(body: &str) -> Vec<Line<'_>> {
    let (mut at, mut in_code) = (0, false);
    body.split('\n')
        .map(|text| {
            let start = at;
            at += text.len() + 1;
            let fence = trim(text).starts_with("```");
            in_code ^= fence;
            let code = fence || in_code;
            Line { text, start, code }
        })
        .collect()
}

#[derive(Debug, PartialEq, Eq)]
pub enum Part {
    Text(String),
    Details {
        summary: String,
        open: bool,
        parts: Vec<Part>,
    },
}

/// A text and its [details] boxes. A tag without its other half, or in a box
/// four boxes deep, stays text.
pub fn split_details(body: &str) -> Vec<Part> {
    let lines = read_lines(body);
    let mut ends = HashMap::new();
    let mut waiting = Vec::new();
    for (index, line) in lines.iter().enumerate().filter(|(_, line)| !line.code) {
        if DETAILS.find(line.text).is_some() {
            waiting.push(index);
        } else if DETAILS_END.find(line.text).is_some() {
            ends.extend(waiting.pop().map(|start| (start, index)));
        }
    }
    read_parts(&lines, &ends, 0, lines.len(), 0)
}

fn read_parts(
    lines: &[Line],
    ends: &HashMap<usize, usize>,
    from: usize,
    to: usize,
    depth: usize,
) -> Vec<Part> {
    let mut parts = Vec::new();
    let mut text: Vec<&str> = Vec::new();
    let mut index = from;
    while index < to {
        let line = lines[index].text;
        index += 1;
        let end = ends.get(&(index - 1)).filter(|_| depth < MAX_DEPTH);
        let (Some(end), Some(found)) = (end, DETAILS.find(line)) else {
            text.push(line);
            continue;
        };
        if !text.is_empty() {
            parts.push(Part::Text(std::mem::take(&mut text).join("\n")));
        }
        let summary = group(&found, 1, line).or(group(&found, 2, line));
        parts.push(Part::Details {
            summary: trim(summary.unwrap_or_default()).to_owned(),
            open: found.group(3).is_some(),
            parts: read_parts(lines, ends, index, *end, depth + 1),
        });
        index = end + 1;
    }
    if !text.is_empty() {
        parts.push(Part::Text(text.join("\n")));
    }
    parts
}

/// Takes the "[^id]: text" lines out. The first one with an id counts; another
/// one stays text.
pub fn take_footnotes(body: &str) -> (String, HashMap<String, String>) {
    let mut footnotes = HashMap::new();
    let lines = read_lines(body).into_iter().filter(|line| {
        let text = trim(line.text);
        let found = FOOTNOTE.find(text).filter(|_| !line.code);
        let parts =
            found.and_then(|found| Some((group(&found, 1, text)?, group(&found, 2, text)?)));
        match parts {
            Some((id, note)) if !footnotes.contains_key(id) => {
                footnotes.insert(id.to_owned(), trim(note).to_owned());
                false
            }
            _ => true,
        }
    });
    let kept: Vec<&str> = lines.map(|line| line.text).collect();
    (kept.join("\n"), footnotes)
}

const FOOTNOTES: &str = r"\^\[(?<note>[^\]\n]{1,500})\]|\[\^(?<ref>[A-Za-z0-9_-]{1,32})\]";
const DATES: &str = r#"\[date=(?<date>\d{4}-\d{2}-\d{2})(?<attributes>(?:\s+[a-z]+=(?:"[^"\n]{0,80}"|[^\s"\]]{1,80}))*)\]"#;
const CHECKLIST: &str = r"\[(?<check>[ xX]?)\](?!\()";

/// Something between ordinary words.
#[derive(Debug, PartialEq, Eq)]
pub enum Extra<'a> {
    Note(&'a str),
    /// A footnote that stands somewhere else, by its id.
    Ref(&'a str),
    Date(&'a str, &'a str),
    /// " ", "x" or "X", or nothing between the two brackets.
    Check(&'a str),
}

/// What's in these words, each with where it starts and ends.
pub fn extras(text: &str, on: Markup) -> Vec<(usize, usize, Extra<'_>)> {
    static PATTERNS: [OnceLock<Regex>; 8] = [const { OnceLock::new() }; 8];
    let wanted = [
        (on.footnotes, FOOTNOTES),
        (on.dates, DATES),
        (on.checklist, CHECKLIST),
    ];
    let number = wanted
        .iter()
        .fold(0, |sum, (on, _)| sum * 2 + usize::from(*on));
    if number == 0 || !text.contains('[') {
        return Vec::new();
    }
    let parts = || -> Vec<&str> {
        let on = wanted.iter().filter(|(on, _)| *on);
        on.map(|(_, source)| *source).collect()
    };
    PATTERNS[number]
        .get_or_init(|| pattern(&parts().join("|"), ""))
        .find_iter(text)
        .filter_map(|found| {
            let named = |name: &str| found.named_group(name).map(|part| &text[part]);
            let extra = named("note")
                .map(Extra::Note)
                .or_else(|| named("ref").map(Extra::Ref))
                .or_else(|| {
                    let attributes = named("attributes").unwrap_or_default();
                    named("date").map(|date| Extra::Date(date, attributes))
                })
                .or_else(|| named("check").map(Extra::Check))?;
            Some((found.start(), found.end(), extra))
        })
        .collect()
}

// --- dates

#[derive(Debug, PartialEq, Eq)]
pub struct Typed {
    pub at: Timestamp,
    pub has_time: bool,
    pub zone: String,
    /// What was typed.
    pub raw: String,
}

/// "2026-12-24" with ` time=18:00 timezone="Europe/Paris"`, or `None` when it isn't a real one.
pub fn read_date(date: &str, attributes: &str) -> Option<Typed> {
    static NAMED: LazyLock<Regex> =
        LazyLock::new(|| pattern(r#"([a-z]+)=(?:"([^"\n]{0,80})"|([^\s"\]]{1,80}))"#, ""));
    static TIME: LazyLock<Regex> = LazyLock::new(|| pattern(r"^(\d{2}):(\d{2})(?::(\d{2}))?$", ""));
    static ZONE: LazyLock<Regex> = LazyLock::new(|| pattern(r"^[A-Za-z0-9_+\-/]{1,64}$", ""));
    let value = |name: &str| {
        let mut all: Vec<Match> = NAMED.find_iter(attributes).collect();
        all.retain(|found| group(found, 1, attributes) == Some(name));
        let last = all.pop()?;
        let value = group(&last, 2, attributes).or(group(&last, 3, attributes));
        value.filter(|value| !value.is_empty())
    };
    let day: Date = date.parse().ok()?;
    let time = value("time");
    let clock = match time {
        None => Time::midnight(),
        Some(time) => {
            let found = TIME.find(time)?;
            let number = |at| group(&found, at, time).unwrap_or("0").parse::<i8>().ok();
            // 23:59:60 isn't there, and jiff would take it as 23:59:59.
            Time::new(number(1)?, number(2)?, number(3)?, 0).ok()?
        }
    };
    let zone = value("timezone").unwrap_or("UTC");
    ZONE.find(zone)?;
    let clocks = TimeZone::get(zone).ok()?;
    let typed = TimeZone::UTC.to_timestamp(day.to_datetime(clock)).ok()?;
    let ahead = |at: Timestamp| i64::from(clocks.to_offset(at).seconds());
    let less = |seconds: i64| Timestamp::from_second(typed.as_second() - seconds).ok();
    // Twice, for the hours around a clock change.
    let at = match time {
        Some(_) => less(ahead(less(ahead(typed))?))?,
        None => typed,
    };
    Some(Typed {
        at,
        has_time: time.is_some(),
        zone: zone.to_owned(),
        raw: time.map_or_else(|| date.to_owned(), |time| format!("{date} {time}")),
    })
}

// --- checklists

/// A box in the text: where it starts and ends, and "", "x" or "X".
type Mark<'a> = (usize, usize, &'a str);

/// Where the boxes stand in the text, in reading order. It skips what never
/// becomes a box: code, links, [details] lines and footnotes. When it doesn't
/// count as many as were drawn, nobody can tick.
pub fn checklist_marks(body: &str) -> Vec<Mark<'_>> {
    static CODE: LazyLock<Regex> = LazyLock::new(|| pattern("`[^`]*`", ""));
    static BOX: LazyLock<Regex> = LazyLock::new(|| pattern(r"(?<!\^)\[([ xX]?)\](?!\()", ""));
    let marks = read_lines(body).into_iter().flat_map(|line| {
        let is_other = [&DETAILS, &DETAILS_END]
            .iter()
            .any(|other| other.find(line.text).is_some())
            || FOOTNOTE.find(trim(line.text)).is_some();
        if line.code || is_other {
            return Vec::new();
        }
        let text = CODE.replace_all_with(line.text, |found| " ".repeat(found.range().len()));
        let boxes = BOX.find_iter(&text).map(|found| {
            let (from, to) = (line.start + found.start(), line.start + found.end());
            (from, to, trim(&body[from + 1..to - 1]))
        });
        boxes.collect()
    });
    marks.collect()
}

/// The text with box number `index` ticked or not, or `None` when that box
/// isn't what the reader saw. [X] stays.
pub fn tick(body: &str, index: usize, done: bool) -> Option<String> {
    let (from, to, mark) = *checklist_marks(body).get(index)?;
    if mark == "X" || (mark == "x") == done {
        return None;
    }
    let made = if done { "[x]" } else { "[ ]" };
    Some(format!("{}{made}{}", &body[..from], &body[to..]))
}

// --- quotes and dashes

pub fn nicer(text: &str) -> String {
    static NICER: LazyLock<Vec<(Regex, &str)>> = LazyLock::new(|| {
        [
            ("---", "", "\u{2014}"),
            ("--", "", "\u{2013}"),
            (r"\.\.\.", "", "\u{2026}"),
            (r"\(c\)", "i", "\u{a9}"),
            (r"\(r\)", "i", "\u{ae}"),
            (r"\(tm\)", "i", "\u{2122}"),
            (r#"(^|[\s([{\u2013\u2014])""#, "", "$1\u{201c}"),
            ("\"", "", "\u{201d}"),
            (r"(^|[\s([{\u2013\u2014])'", "", "$1\u{2018}"),
            ("'", "", "\u{2019}"),
        ]
        .map(|(typed, flags, better)| (pattern(typed, flags), better))
        .into()
    });
    NICER.iter().fold(text.to_owned(), |so, (typed, better)| {
        typed.replace_all(&so, better)
    })
}
