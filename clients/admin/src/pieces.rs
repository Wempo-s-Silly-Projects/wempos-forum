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

//! What the desk's pages are made of. A page says which cards, buttons and
//! rows it has; the screen (clients/admin/desk.js) knows how each looks, so
//! every page looks alike and nothing can be left without a style.

use std::collections::HashMap;
use std::sync::OnceLock;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use wempos_forum_core::site::Site;
use wempos_forum_core::words::Words;
use wempos_forum_core::Timestamp;

use crate::forms::Kind;

/// Who is signed in, as far as the desk cares.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Me {
    pub id: i64,
    pub name: String,
    pub role: String,
    pub two_step: bool,
    /// The session came from the browser. Some things then only work on the
    /// website: a stolen phone must not make anybody an admin.
    pub from_browser: bool,
}

impl Me {
    pub fn read(user: &Value) -> Self {
        Self {
            id: user["id"].as_i64().unwrap_or_default(),
            name: text(&user["username"]).to_owned(),
            role: text(&user["role"]).to_owned(),
            two_step: user["totpEnabled"] == true,
            from_browser: user["app"].is_object(),
        }
    }

    pub fn is_owner(&self) -> bool {
        self.role == "owner"
    }

    pub fn is_staff(&self) -> bool {
        self.is_owner() || self.role == "admin"
    }
}

/// Everything a page needs to write in the reader's language.
#[derive(Clone, Copy)]
pub struct Pen<'a> {
    pub words: &'a Words,
    pub site: &'a Site,
    pub me: &'a Me,
    pub now: Timestamp,
}

impl Pen<'_> {
    pub fn say(&self, key: &str) -> String {
        self.words.fill(key, &[])
    }

    pub fn fill(&self, key: &str, values: &[(&str, &str)]) -> String {
        self.words.fill(key, values)
    }

    /// "2 hours ago", and the date after a week.
    pub fn ago(&self, when: &Value) -> String {
        moment(when).map_or_else(String::new, |when| self.words.ago(when, self.now))
    }

    pub fn full(&self, when: &Value) -> String {
        moment(when).map_or_else(String::new, |when| self.words.full(when))
    }
}

/// The forum writes a moment as text, in a few places as seconds.
fn moment(when: &Value) -> Option<Timestamp> {
    match when {
        Value::String(text) => text.parse().ok(),
        Value::Number(seconds) => Timestamp::from_second(seconds.as_i64()?).ok(),
        _ => None,
    }
}

pub fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

pub fn list(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}

/// A number or a word, as it stands in a sentence.
pub fn plain(value: &Value) -> String {
    match value {
        Value::Null => String::new(),
        Value::String(text) => text.clone(),
        other => other.to_string(),
    }
}

/// The letter of an icon in the font "Wempos Forum Icons".
pub fn icon(name: &str) -> String {
    static ALL: OnceLock<HashMap<String, String>> = OnceLock::new();
    let all = ALL.get_or_init(|| {
        serde_json::from_str(include_str!("../../fonts/icons.json")).expect("a list of icons")
    });
    let code = all
        .get(name)
        .unwrap_or_else(|| panic!("{name} isn't in clients/fonts/icons.json"));
    let letter = u32::from_str_radix(code, 16).ok().and_then(char::from_u32);
    letter.expect("a letter's number").to_string()
}

/// A page of the desk, or one the app has for itself.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "at", rename_all = "camelCase")]
pub enum Place {
    /// A page of the website's desk by its address, and which part of it.
    Section {
        slug: String,
        view: Option<String>,
    },
    /// The members with this in their name.
    Found {
        name: String,
    },
    Member {
        id: i64,
        name: String,
    },
    Case {
        id: String,
    },
    /// Everything a member was moderated for.
    History {
        name: String,
    },
}

impl Place {
    pub fn section(slug: &str) -> Self {
        Self::Section {
            slug: slug.to_owned(),
            view: None,
        }
    }
}

/// What a button does.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "do", rename_all = "camelCase")]
pub enum Press {
    /// A page on top of this one.
    Go {
        place: Place,
    },
    /// One of the bar's pages: everything else closes.
    Root {
        slug: String,
    },
    /// Another part of the same page.
    Turn {
        view: String,
    },
    Form {
        form: Kind,
    },
    Send {
        call: Call,
    },
    /// In the reader's own browser: a path on the forum.
    Web {
        path: String,
    },
    Reload,
    Menu {
        menu: String,
    },
    Language {
        code: String,
    },
    Theme,
    SignOut,
}

/// A change to ask the forum for.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Call {
    pub method: String,
    pub path: String,
    pub body: Option<Value>,
    /// What to say when it worked.
    pub said: Vec<Said>,
    /// The question to answer first.
    pub ask: Option<String>,
    /// The answer has a new case: show it.
    pub opens_case: bool,
}

/// A sentence about what happened.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Said {
    pub key: String,
    /// Names in the sentence and what goes there.
    pub with: Vec<(String, String)>,
    /// Names in the sentence and where the answer has them.
    pub from: Vec<(String, String)>,
    /// Where the answer has the number the sentence is about. None said for 0
    /// when it isn't the first sentence.
    pub count: Option<String>,
}

impl Call {
    pub fn new(method: &str, path: impl Into<String>, body: Option<Value>) -> Self {
        Self {
            method: method.to_owned(),
            path: path.into(),
            body,
            ..Self::default()
        }
    }

    pub fn post(path: impl Into<String>, body: Value) -> Self {
        Self::new("POST", path, Some(body))
    }

    pub fn delete(path: impl Into<String>) -> Self {
        Self::new("DELETE", path, None)
    }

    pub fn saying(self, key: &str) -> Self {
        self.saying_with(key, &[])
    }

    pub fn saying_with(mut self, key: &str, with: &[(&str, &str)]) -> Self {
        let with = with
            .iter()
            .map(|(name, value)| ((*name).into(), (*value).into()));
        self.said.push(Said {
            key: key.to_owned(),
            with: with.collect(),
            ..Said::default()
        });
        self
    }

    /// "restored 3 posts": the number is in the answer.
    pub fn counting(mut self, key: &str, field: &str) -> Self {
        self.said.push(Said {
            key: key.to_owned(),
            count: Some(field.to_owned()),
            ..Said::default()
        });
        self
    }

    /// The sentence's numbers are in the answer.
    pub fn reading(mut self, key: &str, from: &[(&str, &str)]) -> Self {
        let from = from
            .iter()
            .map(|(name, field)| ((*name).into(), (*field).into()));
        self.said.push(Said {
            key: key.to_owned(),
            from: from.collect(),
            ..Said::default()
        });
        self
    }

    pub fn asking(mut self, question: String) -> Self {
        self.ask = Some(question);
        self
    }

    pub fn opening_case(mut self) -> Self {
        self.opens_case = true;
        self
    }
}

impl Said {
    pub fn write(said: &[Self], answer: &Value, words: &Words) -> String {
        said.iter()
            .enumerate()
            .filter_map(|(index, one)| {
                if let Some(field) = &one.count {
                    let count = answer[field].as_u64().unwrap_or_default();
                    return (index == 0 || count > 0).then(|| words.count(&one.key, count));
                }
                let read = one
                    .from
                    .iter()
                    .map(|(name, field)| (name.clone(), plain(&answer[field])));
                let all: Vec<_> = one.with.iter().cloned().chain(read).collect();
                let all: Vec<_> = all
                    .iter()
                    .map(|(name, value)| (name.as_str(), value.as_str()))
                    .collect();
                Some(words.fill(&one.key, &all))
            })
            .collect()
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Body {
    pub lede: Option<String>,
    pub tabs: Vec<Tab>,
    /// Buttons for the whole page.
    pub tools: Vec<Button>,
    pub groups: Vec<Group>,
    /// Where the next part of a long list is.
    #[serde(skip)]
    pub older: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Tab {
    pub text: String,
    pub picked: bool,
    pub press: Press,
}

/// One part of a page. An empty list says so in `empty`.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Group {
    pub title: Option<String>,
    pub lede: Option<String>,
    /// How much waits where, as big numbers.
    pub tiles: Vec<Entry>,
    /// Other pages, one under the other.
    pub entries: Vec<Entry>,
    pub cards: Vec<Card>,
    pub bars: Vec<Bar>,
    pub empty: Option<String>,
}

impl Group {
    /// Cards, or a line that says there are none.
    pub fn cards(pen: &Pen, title: Option<&str>, cards: Vec<Card>, none: &str) -> Self {
        Self {
            title: title.map(|key| pen.say(key)),
            empty: cards.is_empty().then(|| pen.say(none)),
            cards,
            ..Self::default()
        }
    }
}

/// The way to another page.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Entry {
    pub icon: String,
    pub text: String,
    pub count: Option<String>,
    /// Something waits there.
    pub hot: bool,
    /// It opens in the browser.
    pub outside: bool,
    pub press: Press,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Card {
    pub icon: String,
    pub title: String,
    pub mark: Option<String>,
    pub tone: Tone,
    pub lines: Vec<Line>,
    pub buttons: Vec<Button>,
}

impl Card {
    pub fn new(name: &str, title: String) -> Self {
        Self {
            icon: icon(name),
            title,
            ..Self::default()
        }
    }

    pub fn tone(mut self, tone: Tone) -> Self {
        self.tone = tone;
        self
    }

    pub fn mark(mut self, mark: Option<String>) -> Self {
        self.mark = mark;
        self
    }

    pub fn line(self, text: String) -> Self {
        self.with(Look::Plain, text)
    }

    pub fn muted(self, text: String) -> Self {
        self.with(Look::Muted, text)
    }

    /// Somebody's own words.
    pub fn quote(self, text: &str) -> Self {
        self.with(Look::Quote, text.to_owned())
    }

    pub fn code(self, text: &str) -> Self {
        self.with(Look::Code, text.to_owned())
    }

    fn with(mut self, look: Look, text: String) -> Self {
        if !text.is_empty() {
            self.lines.push(Line { look, text });
        }
        self
    }

    pub fn button(mut self, button: Button) -> Self {
        self.buttons.push(button);
        self
    }

    pub fn button_if(self, wanted: bool, button: impl FnOnce() -> Button) -> Self {
        if wanted {
            self.button(button())
        } else {
            self
        }
    }
}

/// The color of a card's edge.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Tone {
    #[default]
    Green,
    Blue,
    Orange,
    Red,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Line {
    pub look: Look,
    pub text: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Look {
    Plain,
    Muted,
    Quote,
    Code,
}

/// A number with a bar as long as its share of the biggest one.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Bar {
    pub text: String,
    pub value: String,
    /// "40%"
    pub share: String,
}

/// Every button has an icon and one of four looks.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Button {
    pub icon: String,
    pub text: String,
    pub look: &'static str,
    pub press: Press,
}

impl Button {
    pub fn new(name: &str, text: String, look: &'static str, press: Press) -> Self {
        Self {
            icon: icon(name),
            text,
            look,
            press,
        }
    }

    pub fn quiet(name: &str, text: String, press: Press) -> Self {
        Self::new(name, text, "quiet", press)
    }

    pub fn form(name: &str, text: String, look: &'static str, form: Kind) -> Self {
        Self::new(name, text, look, Press::Form { form })
    }

    pub fn send(name: &str, text: String, look: &'static str, call: Call) -> Self {
        Self::new(name, text, look, Press::Send { call })
    }

    /// Out to the website.
    pub fn web(text: String, path: String) -> Self {
        Self::quiet("open", text, Press::Web { path })
    }
}
