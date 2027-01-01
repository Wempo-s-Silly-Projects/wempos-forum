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

//! The moderation desk without a window. The phone hands over what was tapped
//! (`act`), does the `Step`s that come back, brings answers from `answer` to
//! `receive` and draws `view` with clients/admin/desk.js. The forum decides
//! who may do what; this only shows it.

mod ask;
mod forms;
mod pages;
mod pieces;

use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use wempos_forum_core::error::ForumError;
use wempos_forum_core::server::clean_origin;
use wempos_forum_core::session::{Asker, BrowserTry, Returned};
use wempos_forum_core::site::Site;
use wempos_forum_core::words::Words;
use wempos_forum_core::Timestamp;

pub use ask::{answer, Answer, Ask, Trouble};
use forms::{holds, Field, Form, Input, Kind, Then};
use pages::{sections_for, waiting, DASHBOARD};
use pieces::{icon, plain, Body, Button, Call, Me, Pen, Place, Press, Said};

pub const HOME: &str = "https://wempos-forum.com";
/// What the forum's captcha says to an app that nobody is signed in to.
const CAPTCHA: &str = "captcha required";

/// What the app remembers between two starts. The session isn't in here.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Kept {
    /// Another forum than Wempo's.
    pub origin: Option<String>,
    pub language: Option<String>,
    /// "light" or "dark"; None follows the phone.
    pub theme: Option<String>,
}

/// Something only the phone can do.
#[derive(Clone, PartialEq)]
pub enum Step {
    Ask(Ask),
    /// In the reader's own browser.
    Browse(Url),
    /// `kept()` changed.
    Keep,
    /// Another forum: the next questions go there, without the old session.
    Move(String),
    /// Show the start of the page.
    Top,
}

/// What only the phone knows.
#[derive(Debug, Clone, Copy)]
pub struct Window {
    pub now: Timestamp,
    pub dark: bool,
}

#[derive(Debug, Clone, Default, PartialEq)]
enum Who {
    /// The forum hasn't said yet.
    #[default]
    Asking,
    /// It couldn't be asked.
    Unknown(String),
    Guest,
    Member(Me),
}

/// One page that's open; the last one is in front.
#[derive(Debug, Clone)]
struct Page {
    place: Place,
    turn: u64,
    data: Option<Vec<Value>>,
    trouble: Option<String>,
    loading: bool,
}

struct Notice {
    text: String,
    bad: bool,
}

pub struct App {
    origin: String,
    /// What this phone calls itself, for the list of signed-in apps.
    device: String,
    /// Whether this forum signs people in through their browser, once it said.
    browser: Option<bool>,
    /// The sign-in that's open in the browser.
    trying: Option<BrowserTry>,
    /// An answer came to a try that's gone, before it was known who's here.
    late: bool,
    kept: Kept,
    /// The phone's languages, the favorite first.
    languages: Vec<String>,
    words: Words,
    site: Site,
    who: Who,
    me: Me,
    pages: Vec<Page>,
    turns: u64,
    form: Option<Form>,
    /// A change is on its way; nothing else goes out until it's back.
    busy: bool,
    /// "more" or "language".
    menu: Option<String>,
    notice: Option<Notice>,
    /// How many reports the overview counted last.
    reports: usize,
}

impl App {
    pub fn new(kept: Kept, languages: Vec<String>) -> Self {
        let words = choose(&kept, &languages, &Site::default());
        Self {
            origin: kept.origin.clone().unwrap_or_else(|| HOME.to_owned()),
            device: String::new(),
            browser: None,
            trying: None,
            late: false,
            kept,
            languages,
            words,
            site: Site::default(),
            who: Who::Asking,
            me: Me::default(),
            pages: vec![],
            turns: 0,
            form: None,
            busy: false,
            menu: None,
            notice: None,
            reports: 0,
        }
    }

    /// What this phone calls itself.
    pub fn on_device(mut self, name: String) -> Self {
        self.device = name;
        self
    }

    pub fn start(&mut self) -> Vec<Step> {
        self.who = Who::Asking;
        vec![Step::Ask(Ask::Site), Step::Ask(Ask::Who)]
    }

    pub fn kept(&self) -> &Kept {
        &self.kept
    }

    pub fn origin(&self) -> &str {
        &self.origin
    }

    pub fn dark(&self, phone: bool) -> bool {
        let own = self.kept.theme.as_deref();
        own.map_or(phone, |theme| theme == "dark")
    }

    /// Whether the phone's own back button has something to do in here.
    pub fn can_go_back(&self) -> bool {
        let sheet = self.menu.is_some() || self.form.is_some();
        match self.who {
            Who::Member(_) => sheet || self.pages.len() > 1,
            _ => self.form.as_ref().is_some_and(|form| !form.is_door()),
        }
    }

    fn pen(&self, now: Timestamp) -> Pen<'_> {
        Pen {
            words: &self.words,
            site: &self.site,
            me: &self.me,
            now,
        }
    }

    /// What the screen's `act.something(...)` calls do.
    pub fn act(&mut self, name: &str, with: &[Value], window: &Window) -> Vec<Step> {
        let first = with.first().unwrap_or(&Value::Null);
        let word = |at: usize| with.get(at).and_then(Value::as_str).unwrap_or_default();
        match name {
            "typed" | "choose" => {
                if let Some(form) = &mut self.form {
                    form.set(word(0), word(1));
                }
                return vec![];
            }
            "flip" => {
                if let Some(form) = &mut self.form {
                    form.flip(word(0));
                }
                return vec![];
            }
            "anotherReason" => {
                if let Some(mut form) = self.form.take() {
                    form.add_reason(&self.pen(window.now));
                    self.form = Some(form);
                }
                return vec![];
            }
            "submit" => return self.submit(window.now),
            // The browser opened this app again: anybody's link can do that.
            "returned" => return self.returned(word(0)),
            _ => {}
        }
        self.notice = None;
        let menu = self.menu.take();
        match name {
            "press" => match serde_json::from_value(first.clone()) {
                // Pressing it again closes it.
                Ok(Press::Menu { menu: wanted }) => {
                    self.menu = (menu.as_ref() != Some(&wanted)).then_some(wanted);
                    vec![]
                }
                Ok(press) => self.press(press, window),
                Err(error) => {
                    self.say(error.to_string(), true);
                    vec![]
                }
            },
            "back" => {
                if menu.is_some() {
                    return vec![];
                }
                if self.form.is_some() {
                    return self.close_form(window.now);
                }
                if self.pages.len() > 1 {
                    self.pages.pop();
                    return self.reload();
                }
                vec![]
            }
            "close" => self.close_form(window.now),
            "older" => {
                let pen = self.pen(window.now);
                let Some(page) = self.pages.last().filter(|page| !page.loading) else {
                    return vec![];
                };
                let older = page
                    .data
                    .as_ref()
                    .and_then(|data| page.place.build(&pen, data).older);
                let turn = page.turn;
                older.map_or_else(Vec::new, |path| {
                    self.front(|page| page.loading = true);
                    vec![Step::Ask(Ask::Older { turn, path })]
                })
            }
            other => {
                self.say(format!("this app doesn't know \"{other}\" yet."), true);
                vec![]
            }
        }
    }

    fn press(&mut self, press: Press, window: &Window) -> Vec<Step> {
        let now = window.now;
        match press {
            Press::Root { slug } => {
                self.pages.clear();
                self.go(Place::section(&slug))
            }
            Press::Menu { .. } => vec![],
            Press::Language { code } => {
                self.kept.language = Some(code);
                self.words = choose(&self.kept, &self.languages, &self.site);
                self.redo_door(now);
                vec![Step::Keep]
            }
            Press::Theme => {
                let next = if self.dark(window.dark) {
                    "light"
                } else {
                    "dark"
                };
                self.kept.theme = Some(next.to_owned());
                vec![Step::Keep]
            }
            Press::Go { place } => self.go(place),
            Press::Turn { view } => {
                let Some(Page {
                    place: Place::Section { slug, .. },
                    ..
                }) = self.pages.pop()
                else {
                    return vec![];
                };
                self.go(Place::Section {
                    slug,
                    view: Some(view),
                })
            }
            Press::Form { form } => {
                self.open_form(form, now);
                vec![]
            }
            Press::Send { call } => self.send(call, now),
            Press::Web { path } => {
                let url = Url::parse(&self.origin).and_then(|origin| origin.join(&path));
                url.map(Step::Browse).into_iter().collect()
            }
            Press::Reload if matches!(self.who, Who::Member(_)) && self.me.two_step => {
                self.reload()
            }
            Press::Reload => self.start(),
            Press::SignOut => {
                self.busy = true;
                vec![Step::Ask(Ask::SignOut)]
            }
        }
    }

    fn open_form(&mut self, kind: Kind, now: Timestamp) {
        let data = self
            .pages
            .last()
            .and_then(|page| page.data.as_deref())
            .unwrap_or_default();
        self.form = Some(Form::open(kind, &self.pen(now), data));
    }

    /// The door is a sheet too, so there's always one while nobody is signed in.
    fn redo_door(&mut self, now: Timestamp) {
        if self.who == Who::Guest {
            self.open_form(self.door_kind(), now);
            self.say_late();
        } else {
            self.form = None;
        }
    }

    fn close_form(&mut self, now: Timestamp) -> Vec<Step> {
        self.redo_door(now);
        vec![]
    }

    fn submit(&mut self, now: Timestamp) -> Vec<Step> {
        let Some(form) = self
            .form
            .as_ref()
            .filter(|form| !self.busy && form.is_ready())
        else {
            return vec![];
        };
        let values = form.values();
        let value = |name: &str| values.get(name).copied().unwrap_or_default().to_owned();
        let steps = match &form.kind {
            Kind::SignIn => vec![Step::Ask(Ask::SignIn {
                name: value("name").trim().to_owned(),
                password: value("password"),
            })],
            Kind::Browser => return self.open_browser(),
            Kind::Code { challenge } => {
                vec![Step::Ask(Ask::Code {
                    challenge: challenge.clone(),
                    code: value("code").trim().to_owned(),
                })]
            }
            Kind::Address { .. } => match clean_origin(&value("address")) {
                Ok(origin) => return self.move_to(origin),
                Err(error) => {
                    self.trouble(error.message());
                    return vec![];
                }
            },
            _ => match form.then(&self.pen(now), now.as_second()) {
                Ok(Some(Then::Call(call))) => return self.send(call, now),
                Ok(Some(Then::Go(place))) => {
                    self.form = None;
                    return self.go(place);
                }
                Ok(None) => vec![],
                Err(trouble) => {
                    self.trouble(trouble);
                    return vec![];
                }
            },
        };
        self.busy = true;
        self.trouble_gone();
        steps
    }

    fn move_to(&mut self, origin: String) -> Vec<Step> {
        self.kept.origin = (origin != HOME).then(|| origin.clone());
        self.origin.clone_from(&origin);
        self.site = Site::default();
        self.browser = None;
        self.trying = None;
        self.words = choose(&self.kept, &self.languages, &self.site);
        self.form = None;
        let mut steps = vec![Step::Move(origin), Step::Keep];
        steps.extend(self.start());
        steps
    }

    fn send(&mut self, mut call: Call, now: Timestamp) -> Vec<Step> {
        if self.busy {
            return vec![];
        }
        if let Some(question) = call.ask.take() {
            let mut form = Form::open(
                Kind::Sure {
                    title: "common.yes".into(),
                    call: Box::new(call),
                },
                &self.pen(now),
                &[],
            );
            form.title = question;
            self.form = Some(form);
            return vec![];
        }
        self.busy = true;
        self.trouble_gone();
        vec![Step::Ask(Ask::Send(call))]
    }

    fn go(&mut self, place: Place) -> Vec<Step> {
        self.turns += 1;
        self.pages.push(Page {
            place,
            turn: self.turns,
            data: None,
            trouble: None,
            loading: true,
        });
        let mut steps = self.read();
        steps.push(Step::Top);
        steps
    }

    /// The open page again, as it is now.
    fn reload(&mut self) -> Vec<Step> {
        self.turns += 1;
        let turn = self.turns;
        self.front(|page| {
            page.turn = turn;
            page.loading = true;
        });
        self.read()
    }

    fn read(&self) -> Vec<Step> {
        let page = self.pages.last();
        page.map(|page| {
            Step::Ask(Ask::Page {
                turn: page.turn,
                reads: page.place.reads(&self.me),
            })
        })
        .into_iter()
        .collect()
    }

    fn front(&mut self, change: impl FnOnce(&mut Page)) {
        if let Some(page) = self.pages.last_mut() {
            change(page);
        }
    }

    fn say(&mut self, text: String, bad: bool) {
        self.notice = Some(Notice { text, bad });
    }

    /// Next to what was tried: in the sheet if one is open, else on the page.
    fn trouble(&mut self, text: String) {
        match &mut self.form {
            Some(form) => form.trouble = Some(text),
            None => self.say(text, true),
        }
    }

    fn trouble_gone(&mut self) {
        if let Some(form) = &mut self.form {
            form.trouble = None;
        }
    }

    pub fn receive(
        &mut self,
        ask: &Ask,
        answer: Result<Answer, Trouble>,
        now: Timestamp,
    ) -> Vec<Step> {
        if matches!(
            ask,
            Ask::Send(_)
                | Ask::SignIn { .. }
                | Ask::Code { .. }
                | Ask::Redeem { .. }
                | Ask::SignOut
        ) {
            self.busy = false;
        }
        match (ask, answer) {
            (_, Ok(Answer::Site(site))) => {
                self.site = site;
                self.words = choose(&self.kept, &self.languages, &self.site);
                if self.who == Who::Guest
                    && self
                        .form
                        .as_ref()
                        .is_some_and(|form| form.values().values().all(|value| value.is_empty()))
                {
                    self.redo_door(now);
                }
                vec![]
            }
            // The forum's short answer doesn't say there's a second step, but
            // this was it.
            (Ask::Code { .. } | Ask::Redeem { .. }, Ok(Answer::Who(mut user)))
                if user.is_object() =>
            {
                user["totpEnabled"] = true.into();
                self.welcome(&user, now)
            }
            (_, Ok(Answer::Who(user))) => self.welcome(&user, now),
            (_, Ok(Answer::Door(browser))) => {
                self.browser = Some(browser);
                if self.who == Who::Asking {
                    self.who = Who::Guest;
                    self.redo_door(now);
                }
                vec![]
            }
            (_, Ok(Answer::SignedOut)) => self.leave(now),
            (_, Ok(Answer::Code(challenge))) => {
                self.open_form(Kind::Code { challenge }, now);
                vec![]
            }
            (Ask::Page { turn, .. }, Ok(Answer::Page(data))) => {
                if self.pages.first().is_some_and(|page| {
                    page.turn == *turn && page.place == Place::section(DASHBOARD)
                }) {
                    self.reports = waiting("reports", &data);
                }
                self.on(*turn, |page| page.data = Some(data));
                vec![]
            }
            (Ask::Older { turn, .. }, Ok(Answer::Older(more))) => {
                self.on(*turn, |page| page.data.get_or_insert_default().push(more));
                vec![]
            }
            (Ask::Send(call), Ok(Answer::Sent(answer))) => self.sent(call, &answer),
            (ask, Err(trouble)) => self.failed(ask, trouble, now),
            _ => vec![],
        }
    }

    fn on(&mut self, turn: u64, change: impl FnOnce(&mut Page)) {
        if let Some(page) = self.pages.iter_mut().find(|page| page.turn == turn) {
            page.loading = false;
            page.trouble = None;
            change(page);
        }
    }

    fn sent(&mut self, call: &Call, answer: &Value) -> Vec<Step> {
        self.form = None;
        if call.opens_case {
            let id = plain(&answer["case"]["id"]);
            self.say(self.words.fill("desk.cases.opened", &[("id", &id)]), false);
            return self.go(Place::Case { id });
        }
        self.say(Said::write(&call.said, answer, &self.words), false);
        self.reload()
    }

    fn failed(&mut self, ask: &Ask, trouble: Trouble, now: Timestamp) -> Vec<Step> {
        let status = trouble.status.to_string();
        let text = if trouble.text.is_empty() {
            self.words.fill("api.requestFailed", &[("status", &status)])
        } else {
            trouble.text
        };
        match ask {
            // Asked for a page that's closed since, maybe by somebody who
            // is signed out by now: says nothing about who is here.
            Ask::Page { turn, .. } | Ask::Older { turn, .. }
                if self.pages.iter().all(|page| page.turn != *turn) => {}
            // The page with the forum's name; everything works without.
            Ask::Site => {}
            Ask::Who | Ask::Door => self.who = Who::Unknown(text),
            Ask::SignIn { .. } | Ask::Code { .. } | Ask::Redeem { .. } => self.trouble(text),
            // Signed out somewhere else.
            _ if trouble.status == 401 => {
                let steps = self.leave(now);
                self.trouble(if text == CAPTCHA {
                    self.words.fill("door.ended", &[])
                } else {
                    text
                });
                return steps;
            }
            Ask::Page { turn, .. } => self.on(*turn, |page| page.trouble = Some(text)),
            Ask::Older { turn, .. } => {
                self.on(*turn, |_| {});
                self.say(text, true);
            }
            _ => {
                if let Some(kind) = holds(&trouble.still_held) {
                    self.open_form(kind, now);
                }
                self.trouble(text);
            }
        }
        vec![]
    }

    fn welcome(&mut self, user: &Value, now: Timestamp) -> Vec<Step> {
        if !user.is_object() {
            return self.leave(now);
        }
        self.me = Me::read(user);
        self.who = Who::Member(self.me.clone());
        self.form = None;
        self.late = false;
        self.pages.clear();
        let mut steps = vec![Step::Keep];
        if self.me.is_staff() && self.me.two_step {
            steps.extend(self.go(Place::section(DASHBOARD)));
        }
        steps
    }

    /// Nobody is signed in any more: nothing of the desk stays behind. Which
    /// door it is may be a question for the forum first.
    fn leave(&mut self, now: Timestamp) -> Vec<Step> {
        self.who = if self.browser.is_some() {
            Who::Guest
        } else {
            Who::Asking
        };
        self.me = Me::default();
        self.pages.clear();
        self.menu = None;
        self.reports = 0;
        self.redo_door(now);
        let mut steps = vec![Step::Keep];
        if self.browser.is_none() {
            steps.push(Step::Ask(Ask::Door));
        }
        steps
    }

    fn door_kind(&self) -> Kind {
        if self.browser == Some(true) {
            Kind::Browser
        } else {
            Kind::SignIn
        }
    }

    /// The forum's own page to sign in, with a new secret for every try.
    fn open_browser(&mut self) -> Vec<Step> {
        self.trouble_gone();
        let asker = Asker {
            app: "admin",
            port: None,
            device: &self.device,
            desk: true,
        };
        let page = BrowserTry::new().and_then(|tried| {
            let forum =
                Url::parse(&self.origin).map_err(|error| ForumError::Network(error.to_string()))?;
            Ok((tried.address(&forum, &asker)?, tried))
        });
        match page {
            Ok((page, tried)) => {
                self.trying = Some(tried);
                vec![Step::Browse(page)]
            }
            Err(error) => {
                self.trouble(error.message());
                vec![]
            }
        }
    }

    fn returned(&mut self, address: &str) -> Vec<Step> {
        let Ok(address) = Url::parse(address) else {
            return vec![];
        };
        let Some(tried) = &self.trying else {
            // The phone closed the app in the meantime, and the try with it.
            let here = matches!(self.who, Who::Member(_));
            self.late = !here && !self.busy && BrowserTry::is_answer(&address);
            self.say_late();
            return vec![];
        };
        match tried.read(&address) {
            Returned::NotOurs => {}
            Returned::Denied => self.trying = None,
            Returned::Code(code) => {
                if let (Some(tried), false) = (self.trying.take(), self.busy) {
                    self.busy = true;
                    self.trouble_gone();
                    return vec![Step::Ask(Ask::Redeem { tried, code })];
                }
            }
        }
        vec![]
    }

    /// Says so, once it's sure that nobody is signed in.
    fn say_late(&mut self) {
        if self.late && self.who == Who::Guest {
            self.late = false;
            self.say(self.words.fill("door.startOver", &[]), true);
        }
    }

    /// Everything for the screen.
    pub fn view(&self, window: &Window) -> Value {
        let pen = self.pen(window.now);
        let notice = self.notice.as_ref().map(|notice| {
            json!({ "text": notice.text, "bad": notice.bad, "icon": icon(if notice.bad { "svgkit/triangle-alert" } else { "svgkit/circle-check" }) })
        });
        let door = self.door(&pen);
        let form = self.form.as_ref().map(|form| self.form_view(form, &pen));
        json!({
            "rightToLeft": self.words.right_to_left(),
            "icons": { "back": icon(if self.words.right_to_left() { "forward" } else { "back" }), "open": icon("open"), "cross": icon("cross"), "older": icon("svgkit/history"), "plus": icon("svgkit/plus"), "check": icon("svgkit/check"), "mark": icon("mark"), "clock": icon("svgkit/hourglass"), "empty": icon("svgkit/circle-check"), "warning": icon("svgkit/triangle-alert") },
            "said": { "back": pen.say("common.back"), "loading": pen.say("common.loading"), "cancel": pen.say("common.cancel"), "older": pen.say("chat.loadOlder"), "another": pen.say("desk.cases.addReason"), "navigation": pen.say("admin.navLabel") },
            "busy": self.busy,
            "notice": notice,
            "desk": door.is_none().then(|| self.desk(&pen)),
            "door": door,
            "form": form,
            "menu": self.menu.as_deref().map(|menu| self.menu_view(menu, &pen, window)),
        })
    }

    /// What stands there while the desk can't be shown.
    fn door(&self, pen: &Pen) -> Option<Value> {
        let again = || {
            Button::new(
                "svgkit/refresh-cw",
                pen.say("common.retry"),
                "primary",
                Press::Reload,
            )
        };
        let leave = || Button::quiet("logout", pen.say("common.signOut"), Press::SignOut);
        let host = self.origin.split("://").nth(1).unwrap_or_default();
        let place = Button::quiet(
            "svgkit/globe",
            host.to_owned(),
            Press::Form {
                form: Kind::Address {
                    origin: self.origin.clone(),
                },
            },
        );
        let (text, buttons) = match &self.who {
            Who::Asking => (pen.say("shell.loading"), vec![]),
            Who::Unknown(text) => (text.clone(), vec![again(), place]),
            Who::Guest => (String::new(), vec![place]),
            Who::Member(me) if !me.is_staff() => (pen.say("admin.staffOnly"), vec![leave()]),
            Who::Member(me) if !me.two_step => {
                let set_up = Button::web(
                    pen.say("ownership.setUpTwoStep"),
                    "/?settings=twofactor".into(),
                );
                (
                    String::new(),
                    vec![
                        Button {
                            look: "primary",
                            ..set_up
                        },
                        Button {
                            look: "quiet",
                            ..again()
                        },
                        leave(),
                    ],
                )
            }
            Who::Member(_) => return None,
        };
        Some(
            json!({ "name": pen.say("shell.brand"), "title": pen.say("admin.staffOnlyTitle"), "text": text, "buttons": buttons }),
        )
    }

    fn desk(&self, pen: &Pen) -> Value {
        let Some(page) = self.pages.last() else {
            return Value::Null;
        };
        let body = page.data.as_ref().map(|data| page.place.build(pen, data));
        let older = body
            .as_ref()
            .is_some_and(|body: &Body| body.older.is_some());
        let at = |slug: &str| matches!(&self.pages[0].place, Place::Section { slug: open, .. } if open == slug);
        let item = |name: &str, label: &str, slug: &str, count: usize| json!({ "icon": icon(name), "text": pen.say(label), "picked": self.menu.is_none() && at(slug), "press": Press::Root { slug: slug.to_owned() }, "count": (count > 0).then(|| count.to_string()) });
        json!({
            "title": page.place.title(pen),
            "place": format!("page-{}-{}", self.pages.len(), page.place.title(pen)),
            "deep": self.pages.len() > 1,
            "body": body,
            "older": older,
            "loading": page.loading,
            "trouble": page.trouble,
            "again": Button::quiet("svgkit/refresh-cw", pen.say("common.retry"), Press::Reload),
            "bar": [
                item("svgkit/layout-grid", "admin.section.dashboard", DASHBOARD, 0),
                item("flag", "admin.section.allReports", "reports", self.reports),
                item("svgkit/gavel", "admin.section.cases", "cases", 0),
                item("person", "feed.peopleTitle", "bans", 0),
                json!({ "icon": icon("dots"), "text": pen.say("nav.more"), "picked": self.menu.is_some(), "press": Press::Menu { menu: "more".into() }, "count": null }),
            ],
        })
    }

    fn menu_view(&self, menu: &str, pen: &Pen, window: &Window) -> Value {
        if menu == "language" {
            let all = Words::languages();
            let items: Vec<Value> = all
                .as_array()
                .into_iter()
                .flatten()
                .map(|one| json!({ "icon": icon("svgkit/languages"), "text": one["name"], "press": Press::Language { code: plain(&one["code"]) }, "picked": one["code"] == self.words.code() }))
                .collect();
            return json!({ "title": pen.say("language.label"), "items": items });
        }
        let dark = self.dark(window.dark);
        let press = |name: &str, text: String, press: Press| json!({ "icon": icon(name), "text": text, "press": press, "picked": false });
        let mut items: Vec<Value> = sections_for(&self.me, &self.site)
            .filter(|section| ![DASHBOARD, "reports", "cases", "bans"].contains(&section.slug))
            .map(|section| {
                let mut item = press(section.icon, pen.say(section.label), section.press());
                item["outside"] = matches!(section.press(), Press::Web { .. }).into();
                item
            })
            .collect();
        items.push(press(
            if dark { "moon" } else { "sun" },
            pen.say(if dark {
                "theme.switchToLight"
            } else {
                "theme.switchToDark"
            }),
            Press::Theme,
        ));
        items.push(press(
            "svgkit/languages",
            pen.say("language.label"),
            Press::Menu {
                menu: "language".into(),
            },
        ));
        items.push(press("logout", pen.say("common.signOut"), Press::SignOut));
        json!({ "title": pen.fill("admin.signedInAs", &[("username", &self.me.name)]), "items": items })
    }

    fn form_view(&self, form: &Form, pen: &Pen) -> Value {
        json!({
            "icon": form.icon, "title": form.title, "lede": form.lede, "send": form.send, "look": form.look, "trouble": form.trouble,
            "ready": form.is_ready() && !self.busy,
            "fields": form.shown().map(|field| field_view(field, pen)).collect::<Vec<_>>(),
            "another": form.reasons().is_some(),
            // The door has a way back from the code and the address.
            "away": !form.is_door(),
        })
    }
}

fn field_view(field: &Field, _: &Pen) -> Value {
    let (input, choices) = match &field.input {
        Input::Text => ("text", vec![]),
        Input::Number => ("number", vec![]),
        Input::Password => ("password", vec![]),
        Input::Area => ("area", vec![]),
        Input::Tick => ("tick", vec![]),
        Input::Choice(choices) => ("choice", choices.clone()),
    };
    let choices: Vec<Value> = choices.iter().map(|one| json!({ "value": one.value, "text": one.text, "picked": one.value == field.value })).collect();
    json!({
        "name": field.name, "label": field.label, "help": field.help, "input": input, "value": field.value, "hint": field.hint,
        "most": field.most, "on": field.value == "on", "choices": choices,
    })
}

/// The owner's pick of a language comes before the phone's, the reader's own before both.
fn choose(kept: &Kept, phone: &[String], site: &Site) -> Words {
    let owners = Some(site.text("default_locale")).filter(|code| !code.is_empty());
    let own = if owners.is_none() { phone } else { &[] };
    let wanted = kept.language.as_deref().into_iter().chain(owners);
    let mut words = Words::new(wanted.chain(own.iter().map(String::as_str)));
    words.set_site(
        site.fact("site-name"),
        site.fact("site-tagline"),
        site.fact("site-footer"),
    );
    words
}
