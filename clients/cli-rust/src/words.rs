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

//! The forum in your own language, like clients/cli/src/words.js. The texts
//! are the website's (/locales/<code>.json), so only what the website says too
//! is translated. Everything else, like the commands, is in English.

use icu_experimental::relativetime::options::Numeric;
use icu_experimental::relativetime::{RelativeTimeFormatter, RelativeTimeFormatterOptions};
use icu_locale_core::{locale, Locale};
use icu_plurals::{PluralCategory, PluralRules};
use serde_json::{Map, Value};

const LOCALES: &str = include_str!("../../cli/src/locales.js");
/// The texts this program uses; the rest of the file isn't kept.
const USED: [&str; 18] = [
    "errors.",
    "counts.",
    "glance.",
    "render.",
    "boards.",
    "intro.",
    "newcomer.",
    "capsGuard.",
    "api.",
    "feed.view",
    "autoTranslate.",
    "profile.",
    "tutorial.",
    "solved.",
    "catchUp.",
    "boardHint.",
    "welcome.",
    "account.sessions",
];
const USED_ONES: [&str; 5] = [
    "app.betaBanner",
    "feed.introTitle",
    "feed.myPosts",
    "feed.suggestionRank",
    "nav.savedPosts",
];

/// Every language of the forum: its code and its own name for itself.
pub fn locales() -> Vec<(&'static str, &'static str)> {
    LOCALES
        .split_once("const NAMES")
        .and_then(|(_, rest)| rest.split_once("});"))
        .map(|(names, _)| names)
        .unwrap_or_default()
        .lines()
        .filter_map(|line| {
            let (code, name) = line.trim().split_once(": \"")?;
            Some((code.trim_matches('"'), name.strip_suffix("\",")?))
        })
        .collect()
}

/// Our language for a tag like "pt-BR" or "pt_BR.UTF-8".
pub fn match_locale(tag: &str) -> Option<&'static str> {
    let lower = tag.trim().to_lowercase();
    let lower = lower
        .split(['.', '@'])
        .next()
        .unwrap_or_default()
        .replace('_', "-");
    let known = |code: &str| {
        locales()
            .into_iter()
            .map(|(ours, _)| ours)
            .find(|ours| ours.eq_ignore_ascii_case(code))
    };
    if let Some(exact) = known(&lower) {
        return Some(exact);
    }
    let mut parts = lower.split('-');
    let language = parts.next().unwrap_or_default();
    let rest: Vec<&str> = parts.collect();
    let is_one_of = |all: &[&str]| rest.iter().any(|part| all.contains(part));
    known(match language {
        "zh" if is_one_of(&["hant", "tw", "hk", "mo"]) => "zh-Hant",
        "zh" => "zh-Hans",
        "sr" if is_one_of(&["latn"]) => "sr-Latn",
        // Computers that know a language by another code.
        "iw" => "he",
        "in" => "id",
        "no" | "nn" => "nb",
        "tl" => "fil",
        other => other,
    })
}

/// The language you picked, or else your computer's.
pub fn pick_locale(picked: Option<&str>) -> String {
    let set = || {
        ["LC_ALL", "LC_MESSAGES", "LANG"]
            .iter()
            .find_map(|name| std::env::var(name).ok().filter(|value| !value.is_empty()))
    };
    picked
        .map(String::from)
        .or_else(|| match_locale(&set()?).map(String::from))
        .unwrap_or_else(|| "en".into())
}

pub fn used_texts(all: &Value) -> Map<String, Value> {
    all.as_object()
        .into_iter()
        .flatten()
        .filter(|(key, text)| {
            let is_used = USED.iter().any(|start| key.starts_with(start))
                || USED_ONES.contains(&key.as_str())
                || key.starts_with("polls.total");
            is_used && text.is_string()
        })
        .map(|(key, text)| (key.clone(), text.clone()))
        .collect()
}

/// Puts every value where its {name} is. What a value says is never looked at again.
fn fill(text: &str, vars: &[(&str, &str)]) -> String {
    let mut filled = String::new();
    let mut rest = text;
    while let Some((before, after)) = rest.split_once('{') {
        filled.push_str(before);
        let found = vars.iter().find_map(|(name, value)| {
            let next = after.strip_prefix(name)?.strip_prefix('}')?;
            Some((*value, next))
        });
        let (value, next) = found.unwrap_or(("{", after));
        filled.push_str(value);
        rest = next;
    }
    filled + rest
}

pub struct Words {
    pub code: String,
    texts: Map<String, Value>,
}

impl Default for Words {
    fn default() -> Self {
        Self::new("en", Map::new())
    }
}

impl Words {
    pub fn new(code: &str, texts: Map<String, Value>) -> Self {
        Self {
            code: code.into(),
            texts,
        }
    }

    pub fn is_english(&self) -> bool {
        self.code == "en"
    }

    fn get(&self, key: &str) -> Option<&str> {
        self.texts.get(key).and_then(Value::as_str)
    }

    fn locale(&self) -> Locale {
        self.code.parse().unwrap_or(Locale::UNKNOWN)
    }

    /// The text in this language, or the English one given.
    pub fn say(&self, key: &str, english: &str, vars: &[(&str, &str)]) -> String {
        fill(self.get(key).unwrap_or(english), vars)
    }

    /// The text for this many, like "3 replies".
    pub fn many(&self, key: &str, count: i64, english: &str) -> String {
        let rules = |locale: Locale| PluralRules::try_new_cardinal(locale.into()).ok();
        // By the language alone: how it's written doesn't change its plurals.
        let language = Locale::from(self.locale().id.language);
        // One form is also what a language gets that nobody knows the rules of: English ones then.
        let known = rules(language).filter(|rules| rules.categories().count() > 1);
        let known = known.or_else(|| rules(locale!("en")));
        let form = match known.map(|rules| rules.category_for(count.unsigned_abs())) {
            Some(PluralCategory::Zero) => "zero",
            Some(PluralCategory::One) => "one",
            Some(PluralCategory::Two) => "two",
            Some(PluralCategory::Few) => "few",
            Some(PluralCategory::Many) => "many",
            _ => "other",
        };
        let text = self
            .get(&format!("{key}.{form}"))
            .or_else(|| self.get(&format!("{key}.other")))
            .unwrap_or(english);
        fill(text, &[("count", &count.to_string())])
    }

    /// `amount` is below zero for the past, `unit` like "h". In English when nobody knows how this language says it.
    pub fn time(&self, amount: i64, unit: &str) -> Option<String> {
        time_in(self.locale(), amount, unit)
            .filter(|said| !said.starts_with(['+', '-']))
            .or_else(|| time_in(locale!("en"), amount, unit))
    }
}

fn time_in(locale: Locale, amount: i64, unit: &str) -> Option<String> {
    let options = RelativeTimeFormatterOptions::default().with_numeric(Numeric::Auto);
    let locale = locale.into();
    let formatter = match unit {
        "y" => RelativeTimeFormatter::try_new_long_year(locale, options),
        "mo" => RelativeTimeFormatter::try_new_long_month(locale, options),
        "w" => RelativeTimeFormatter::try_new_long_week(locale, options),
        "d" => RelativeTimeFormatter::try_new_long_day(locale, options),
        "h" => RelativeTimeFormatter::try_new_long_hour(locale, options),
        "m" => RelativeTimeFormatter::try_new_long_minute(locale, options),
        _ => RelativeTimeFormatter::try_new_long_second(locale, options),
    };
    Some(formatter.ok()?.format(amount.into()).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn finds_a_language() {
        for (tag, ours) in [
            ("pt-BR", "pt"),
            ("es_MX.UTF-8", "es"),
            ("zh-TW", "zh-Hant"),
            ("zh", "zh-Hans"),
            ("sr-Latn-RS", "sr-Latn"),
            ("no", "nb"),
            ("iw", "he"),
        ] {
            assert_eq!(match_locale(tag), Some(ours), "{tag}");
        }
        assert_eq!(match_locale("C.UTF-8"), None);
        assert_eq!(match_locale(""), None);
        assert!(locales().len() > 50 && locales()[0] == ("en", "English"));
    }

    #[test]
    fn says_it_like_the_website() {
        let texts = json!({ "a.one": "{count} ответ", "a.few": "{count} ответа", "a.other": "{count} ответов", "hi": "привет {name} {x}" });
        let words = Words::new("ru", texts.as_object().cloned().unwrap_or_default());
        assert_eq!(words.many("a", 3, "3 replies"), "3 ответа");
        assert_eq!(words.many("a", 5, "5 replies"), "5 ответов");
        assert_eq!(words.many("b", 5, "5 replies"), "5 replies");
        assert_eq!(
            words.say("hi", "", &[("name", "{x}"), ("y", "")]),
            "привет {x} {x}"
        );
        assert_eq!(words.time(-3, "h").as_deref(), Some("3 часа назад"));
        assert_eq!(
            Words::new("es", Map::new()).time(-1, "d").as_deref(),
            Some("ayer")
        );
        // A language the library doesn't know.
        let chamorro = Words::new("ch", Map::new());
        assert_eq!(chamorro.time(3, "d").as_deref(), Some("in 3 days"));
    }
}
