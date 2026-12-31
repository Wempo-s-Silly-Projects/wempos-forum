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

//! What the apps say, in the reader's language: texts, "5 minutes ago", dates
//! and plural forms. The tables come from `words.js`, made out of the
//! website's own files, and `words.native.js` checks the times against the
//! website's code.

use std::collections::HashMap;
use std::sync::OnceLock;

use jiff::tz::TimeZone;
use jiff::Timestamp;
use serde::Deserialize;
use serde_json::{json, Map, Value};

const FORMS: [&str; 6] = ["zero", "one", "two", "few", "many", "other"];
/// Codes some computers use for a language we list under another one.
const OTHER_CODES: [(&str, &str); 5] = [
    ("iw", "he"),
    ("in", "id"),
    ("no", "nb"),
    ("nn", "nb"),
    ("tl", "fil"),
];

#[derive(Deserialize)]
struct Language {
    code: String,
    name: String,
    dir: String,
    plurals: String,
    times: Times,
    texts: HashMap<String, String>,
}

/// Which sentence each number uses, as one letter per number from 1 on.
#[derive(Deserialize)]
struct Sentences {
    minute: String,
    hour: String,
    day: String,
}

/// Days, hours and minutes, each in every plural form, and how two or three go together.
#[derive(Deserialize)]
struct Durations {
    units: [[String; 6]; 3],
    pair: String,
    three: String,
}

#[derive(Deserialize)]
struct Times {
    calendar: String,
    digits: String,
    now: String,
    forms: Vec<String>,
    ago: Sentences,
    until: Sentences,
    left: Durations,
    /// "30 seconds", for every pause slow mode can have.
    pauses: HashMap<u64, String>,
    date: Vec<String>,
    full: Vec<String>,
    hours: Vec<String>,
    /// The names of the months, by themselves.
    months: Vec<String>,
}

fn languages() -> &'static [Language] {
    static ALL: OnceLock<Vec<Language>> = OnceLock::new();
    ALL.get_or_init(|| {
        serde_json::from_str(include_str!("words.json")).expect("words.js wrote this file")
    })
}

fn find(code: &str) -> Option<&'static Language> {
    languages()
        .iter()
        .find(|language| language.code.eq_ignore_ascii_case(code))
}

/// Our language for a computer's tag ("pt-BR" is "pt"), if we have it.
fn matching(tag: &str) -> Option<&'static Language> {
    let tag = tag.trim().replace('_', "-").to_lowercase();
    let tag = tag.split(['.', '@']).next()?;
    if let Some(exact) = find(tag) {
        return Some(exact);
    }
    let mut parts = tag.split('-');
    let language = parts.next()?;
    let has = |names: &[&str]| parts.clone().any(|part| names.contains(&part));
    match language {
        "zh" if has(&["hant", "tw", "hk", "mo"]) => find("zh-Hant"),
        "zh" => find("zh-Hans"),
        "sr" if has(&["latn"]) => find("sr-Latn"),
        _ => {
            let known = OTHER_CODES.iter().find(|(other, _)| *other == language);
            find(known.map_or(language, |(_, ours)| ours))
        }
    }
}

#[derive(Clone)]
pub struct Words {
    language: &'static Language,
    english: &'static Language,
    zone: TimeZone,
    site_name: String,
    /// "Name: tagline", when the owner wrote a line of their own.
    heading: Option<String>,
    footer: Option<String>,
}

impl Words {
    /// The first of these languages that we have, else English.
    pub fn new<'a>(wanted: impl IntoIterator<Item = &'a str>) -> Self {
        let english = find("en").expect("words.js always writes English");
        Self {
            language: wanted.into_iter().find_map(matching).unwrap_or(english),
            english,
            zone: TimeZone::system(),
            site_name: "Wempo's Forum".to_owned(),
            heading: None,
            footer: None,
        }
    }

    pub fn code(&self) -> &'static str {
        &self.language.code
    }

    pub fn right_to_left(&self) -> bool {
        self.language.dir == "rtl"
    }

    /// The owner's name for the forum and their own wording.
    pub fn set_site(&mut self, name: &str, tagline: &str, footer: &str) {
        let some = |text: &str| (!text.is_empty()).then(|| text.to_owned());
        self.site_name = some(name).unwrap_or_else(|| self.site_name.clone());
        self.heading = some(tagline).map(|line| format!("{}: {line}", self.site_name));
        self.footer = some(footer);
    }

    fn raw(&self, key: &str) -> Option<&str> {
        let own = match key {
            "feed.introTitle" => self.heading.as_ref(),
            "shell.footer" => self.footer.as_ref(),
            _ => None,
        };
        own.or_else(|| self.language.texts.get(key))
            .or_else(|| self.english.texts.get(key))
            .map(String::as_str)
    }

    /// A name or number between two invisible marks can't shuffle the words
    /// around it in a language that is written from right to left.
    fn isolated(&self, value: &str) -> String {
        if self.right_to_left() {
            format!("\u{2068}{value}\u{2069}")
        } else {
            value.to_owned()
        }
    }

    pub fn fill(&self, key: &str, values: &[(&str, &str)]) -> String {
        let text = self.raw(key).unwrap_or(key).to_owned();
        let site = [("siteName", self.site_name.as_str())];
        site.iter().chain(values).fold(text, |text, (name, value)| {
            text.replace(&format!("{{{name}}}"), &self.isolated(value))
        })
    }

    /// Which plural form a number takes, by its place in `FORMS`.
    fn form(&self, number: u64) -> usize {
        let place = if number < 200 {
            number
        } else {
            100 + number % 100
        };
        usize::from(self.language.plurals.as_bytes()[place as usize] - b'0')
    }

    /// The text for a count: "1 vote", "3 votes".
    pub fn count(&self, key: &str, number: u64) -> String {
        let named = format!("{key}.{}", FORMS[self.form(number)]);
        let key = if self.raw(&named).is_some() {
            named
        } else {
            format!("{key}.other")
        };
        self.fill(&key, &[("count", &number.to_string())])
    }

    /// Every text for a screen. `{names}` in them are still open.
    pub fn table(&self) -> Value {
        let texts: Map<String, Value> = self
            .english
            .texts
            .keys()
            .filter_map(|key| {
                let text = self.raw(key)?;
                let text = text.replace("{siteName}", &self.isolated(&self.site_name));
                let text = if self.right_to_left() {
                    text.replace('{', "\u{2068}{").replace('}', "}\u{2069}")
                } else {
                    text
                };
                Some((key.clone(), text.into()))
            })
            .collect();
        texts.into()
    }

    /// Every language by its own name, for the picker.
    pub fn languages() -> Value {
        languages()
            .iter()
            .map(|language| json!({ "code": language.code, "name": language.name }))
            .collect()
    }

    pub fn number(&self, number: i64, digits: usize) -> String {
        let own: Vec<char> = self.language.times.digits.chars().collect();
        format!("{number:0digits$}")
            .chars()
            .map(|char| char.to_digit(10).map_or(char, |digit| own[digit as usize]))
            .collect()
    }

    fn sentence(&self, which: &str, number: i64) -> String {
        let last = which.len().max(1);
        let at = (number.max(1) as usize).min(last) - 1;
        let form = char::from(which.as_bytes()[at]).to_digit(36).unwrap_or(0);
        self.language.times.forms[form as usize].replace("{n}", &self.number(number, 1))
    }

    fn date(&self, months: &[String], when: Timestamp) -> String {
        self.date_in(months, when, &self.zone)
    }

    fn date_in(&self, months: &[String], when: Timestamp, zone: &TimeZone) -> String {
        let local = when.to_zoned(zone.clone());
        let (year, month, day) = (
            i64::from(local.year()),
            i64::from(local.month()),
            i64::from(local.day()),
        );
        let (year, month, day) = match self.language.times.calendar.as_str() {
            "persian" => persian(year, month, day),
            "buddhist" => (year + 543, month, day),
            _ => (year, month, day),
        };
        let time = self.language.times.hours[local.hour() as usize]
            .replace("{m}", &self.number(local.minute().into(), 2));
        months[(month - 1) as usize]
            .replace("{y}", &self.number(year, 1))
            .replace("{dd}", &self.number(day, 2))
            .replace("{d}", &self.number(day, 1))
            .replace("{t}", &time)
    }

    /// "2 hours ago" for a week, then the date. A clock that runs behind says
    /// "now", never "in 3 minutes".
    pub fn ago(&self, then: Timestamp, now: Timestamp) -> String {
        let minutes = (now.as_millisecond() - then.as_millisecond()).max(0) / 60_000;
        let times = &self.language.times;
        match minutes {
            0 => times.now.clone(),
            1..=59 => self.sentence(&times.ago.minute, minutes),
            60..=1439 => self.sentence(&times.ago.hour, minutes / 60),
            1440..=10_079 => self.sentence(&times.ago.day, minutes / 1440),
            _ => self.date(&times.date, then),
        }
    }

    /// Which heading a time goes under, by the reader's own midnight.
    pub fn day(&self, then: Timestamp, now: Timestamp) -> &'static str {
        let date = |time: Timestamp| time.to_zoned(self.zone.clone()).date();
        let (then, today) = (date(then), date(now));
        match today.yesterday() {
            _ if then >= today => "bell.dayToday",
            Ok(yesterday) if then == yesterday => "bell.dayYesterday",
            _ => "bell.dayEarlier",
        }
    }

    /// "January", for 1.
    pub fn month(&self, number: u64) -> Option<&str> {
        let at = usize::try_from(number).ok()?.checked_sub(1)?;
        self.language.times.months.get(at).map(String::as_str)
    }

    /// "5 minutes", or nothing for a pause slow mode doesn't have.
    pub fn pause(&self, seconds: u64) -> Option<&str> {
        let pauses = &self.language.times.pauses;
        pauses.get(&seconds).map(String::as_str)
    }

    /// The date on its own.
    pub fn on(&self, then: Timestamp) -> String {
        self.date(&self.language.times.date, then)
    }

    /// The date on its own, for a day that's the same everywhere.
    pub fn on_day(&self, then: Timestamp) -> String {
        self.date_in(&self.language.times.date, then, &TimeZone::UTC)
    }

    /// "3d 2h 14m" until then. Zeroes in front are left out, the minutes never are.
    pub fn left(&self, end: Timestamp, now: Timestamp) -> String {
        let all = (end.as_millisecond() - now.as_millisecond()).max(0) / 60_000;
        let parts = [all / 1440, all / 60 % 24, all % 60];
        let from = parts.iter().position(|part| *part > 0).unwrap_or(2);
        let Durations { units, pair, three } = &self.language.times.left;
        let said = parts.iter().zip(units).skip(from).map(|(part, forms)| {
            let form = &forms[self.form(part.unsigned_abs())];
            form.replace("{n}", &self.number(*part, 1))
        });
        let whole = ["{0}", pair, three][2 - from];
        said.enumerate().fold(whole.to_owned(), |text, (at, part)| {
            text.replace(&format!("{{{at}}}"), &part)
        })
    }

    pub fn zone(&self) -> &TimeZone {
        &self.zone
    }

    /// The whole date and time.
    pub fn full(&self, then: Timestamp) -> String {
        self.date(&self.language.times.full, then)
    }

    /// "in 3 hours", or nothing when it's over.
    pub fn until(&self, end: Timestamp, now: Timestamp) -> Option<String> {
        let left = (end.as_millisecond() - now.as_millisecond()) as f64 / 1000.;
        if left <= 0. {
            return None;
        }
        let rounded = |size: f64| ((left / size + 0.5).floor() as i64).max(1);
        let until = &self.language.times.until;
        Some(match left {
            left if left >= 86_400. => self.sentence(&until.day, rounded(86_400.)),
            left if left >= 3600. => self.sentence(&until.hour, rounded(3600.)),
            _ => self.sentence(&until.minute, rounded(60.)),
        })
    }
}

/// The Persian date of a Gregorian one, in the 33-year cycle computers use.
fn persian(year: i64, month: i64, day: i64) -> (i64, i64, i64) {
    const BEFORE: [i64; 12] = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    let leap = if month > 2 { year + 1 } else { year };
    let mut days = 355_666 + 365 * year + (leap + 3) / 4 - (leap + 99) / 100
        + (leap + 399) / 400
        + day
        + BEFORE[(month - 1) as usize];
    let mut year = -1595 + 33 * (days / 12_053);
    days %= 12_053;
    year += 4 * (days / 1461);
    days %= 1461;
    if days > 365 {
        year += (days - 1) / 365;
        days = (days - 1) % 365;
    }
    if days < 186 {
        (year, 1 + days / 31, 1 + days % 31)
    } else {
        (year, 7 + (days - 186) / 30, 1 + (days - 186) % 30)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_a_language_the_way_the_website_does() {
        for (tag, code) in [
            ("pt-BR", "pt"),
            ("de_AT.UTF-8", "de"),
            ("zh-TW", "zh-Hant"),
            ("zh-CN", "zh-Hans"),
            ("sr-Latn-RS", "sr-Latn"),
            ("iw", "he"),
            ("xx", "en"),
        ] {
            assert_eq!(Words::new([tag]).code(), code, "{tag}");
        }
        assert_eq!(Words::new(["xx", "fr-CA", "de"]).code(), "fr");
    }

    #[test]
    fn counts_and_names_fit_the_language() {
        let mut words = Words::new(["en"]);
        words.set_site("Frog Forum", "", "");
        assert_eq!(words.count("polls.total", 1), "1 vote");
        assert_eq!(words.count("polls.total", 1201), "1201 votes");
        assert!(words
            .fill("feed.introTitle", &[])
            .starts_with("Frog Forum: "));
        assert_eq!(words.pause(300), Some("5 minutes"));
        words.set_site("Frog Forum", "ribbit", "");
        assert_eq!(words.fill("feed.introTitle", &[]), "Frog Forum: ribbit");
        let hebrew = Words::new(["he"]);
        assert!(hebrew.right_to_left());
        assert!(hebrew
            .fill("render.avatarOf", &[("name", "Moss")])
            .contains("\u{2068}Moss\u{2069}"));
    }
}
