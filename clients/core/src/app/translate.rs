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

//! Posts in another language, in the reader's: `public/js/read/translate.js`.
//! Which language a post is in is worked out here; the forum translates it.

use std::collections::HashMap;
use std::sync::LazyLock;

use jiff::Timestamp;
use reqwest::Method;
use serde::Deserialize;
use serde_json::{json, Value};

use super::{Answer, App, Ask, Page, Room, Step};
use crate::error::ForumError;
use crate::settings::Body;
use crate::text::prose;
use crate::thread::id_of;

/// On their way at the same time.
const AT_ONCE: usize = 2;
/// Shorter texts are guesses.
const LEAST_LETTERS: usize = 40;
const MOST_CHARS: usize = 2048;
/// So many are translated without asking: about what fits in a window. The
/// forum has only so much of it a day, so for the others there's a button.
const BY_ITSELF: usize = 6;
/// The forum used up its share, or needs a break.
const REST_MS: i64 = 15 * 60 * 1000;
const PATH: &str = "GET /api/posts/{post}/translation";
/// The panel in the settings, and what it saves.
pub(super) const SWITCH: &str = "translate";

#[derive(Deserialize)]
struct Languages {
    /// Of the crate's code, in the forum's.
    short: HashMap<String, String>,
    /// Of the language the reader picked. Some of those can't be translated.
    reader: HashMap<String, Option<String>>,
    names: HashMap<String, HashMap<String, String>>,
}

static LANGUAGES: LazyLock<Languages> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../languages.json")).expect("made by languages.js")
});

/// The language a post is in, if that's clear.
fn language_of(body: &str) -> Option<&'static str> {
    let words: String = prose(body).chars().take(MOST_CHARS).collect();
    if words.chars().filter(|sign| sign.is_alphabetic()).count() < LEAST_LETTERS {
        return None;
    }
    let found = whatlang::detect(&words).filter(whatlang::Info::is_reliable)?;
    LANGUAGES.short.get(found.lang().code()).map(String::as_str)
}

enum State {
    New,
    Asked,
    Failed,
    Ready(String),
}

struct Translation {
    /// What it's made from. An edited post needs a new one.
    body: String,
    from: Option<&'static str>,
    state: State,
    /// The reader looks at the original.
    original: bool,
    /// It isn't made unless somebody asks for it, and somebody did.
    waits: bool,
    pressed: bool,
}

/// Every post that was here, for the language the app is in.
#[derive(Default)]
pub(super) struct Translations {
    to: Option<&'static str>,
    all: HashMap<i64, Translation>,
    /// Nothing is asked before this moment, in milliseconds.
    rests_until: i64,
}

fn now() -> i64 {
    Timestamp::now().as_millisecond()
}

impl Translations {
    /// What was on its way doesn't come any more.
    pub(super) fn forget_asked(&mut self) {
        let all = &mut self.all;
        all.retain(|_, one| !matches!(one.state, State::Asked));
    }

    /// One that failed may be asked again on the next page.
    pub(super) fn forget_failed(&mut self) {
        let all = &mut self.all;
        all.retain(|_, one| !matches!(one.state, State::Failed));
    }
}

/// A post that needs a translation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Wanted {
    pub post: i64,
    pub from: &'static str,
    pub to: &'static str,
    body: String,
}

impl Wanted {
    pub fn address(&self) -> String {
        let Self { post, from, to, .. } = self;
        format!("/api/posts/{post}/translation?from={from}&to={to}")
    }
}

impl App {
    pub(super) fn can_translate(&self) -> bool {
        self.site.is_on(SWITCH) && self.server().has(PATH)
    }

    /// The account's own choice wins over what this device had.
    pub(super) fn follow_account(&mut self) {
        // What the reader just picked isn't on the account yet.
        if self.settings.busy.contains(SWITCH) {
            return;
        }
        let chosen = self
            .me
            .as_ref()
            .and_then(|me| me["autoTranslate"].as_bool());
        if let Some(on) = chosen {
            self.kept.untranslated = !on;
        }
    }

    pub(super) fn turn_translation(&mut self, on: bool) -> Vec<Step> {
        self.kept.untranslated = !on;
        if let Some(me) = &mut self.me {
            me["autoTranslate"] = on.into();
        }
        let mut steps = vec![Step::Keep];
        steps.extend(self.save_translation());
        steps
    }

    /// While one is on its way this does nothing: `translation_saved` looks again.
    fn save_translation(&mut self) -> Vec<Step> {
        if !self.server().has("PUT /api/me/auto-translate") {
            return vec![];
        }
        let on = !self.kept.untranslated;
        self.save_about(
            (SWITCH, SWITCH),
            (Method::PUT, "/api/me/auto-translate"),
            Body::Json(json!({ "on": on })),
            if on { "on" } else { "off" },
        )
    }

    /// The reader may have changed their mind on the way.
    pub(super) fn translation_saved(&mut self, about: &str) -> Vec<Step> {
        if (about == "on") == self.kept.untranslated {
            return self.save_translation();
        }
        vec![]
    }

    pub(super) fn act_on_translations(&mut self, name: &str, first: &Value) -> Option<Vec<Step>> {
        match name {
            "turnTranslation" => Some(self.turn_translation(first == &Value::Bool(true))),
            "switchOriginal" => {
                let post = first.as_f64().map(|id| id as i64);
                let one = post.and_then(|id| self.translations.all.get_mut(&id));
                match one {
                    Some(one) if one.waits => one.pressed = true,
                    Some(one) => one.original = !one.original,
                    None => {}
                }
                Some(vec![])
            }
            _ => None,
        }
    }

    /// What's in front of the reader, the open post first. The list beside a
    /// post only shows two lines of each, so that one waits until it's opened.
    fn in_front(&self) -> Vec<(i64, String)> {
        let beside = self.room == Room::Three;
        let posts: Vec<&Value> = match (self.reading(self.room), self.pages.last()) {
            (Some(Page::Post(page)), _) => page.all().collect(),
            _ if beside => vec![],
            (None, Some(Page::Search(page))) => page.posts().collect(),
            (None, None) => self.feed.posts.iter().collect(),
            _ => vec![],
        };
        let said = |post: &&Value| Some((id_of(post), post["body"].as_str()?.to_owned()));
        posts.iter().filter_map(said).collect()
    }

    /// Asks for what's missing. This runs after everything the reader does and
    /// every answer, so a post that is known costs next to nothing.
    pub(super) fn translate(&mut self) -> Vec<Step> {
        if !self.can_translate() {
            return vec![];
        }
        let to = LANGUAGES.reader.get(self.words.code());
        let to = to.and_then(Option::as_deref);
        if self.translations.to != to {
            self.translations = Translations {
                to,
                all: HashMap::new(),
                ..self.translations
            };
        }
        let Some(to) = to else { return vec![] };
        let rests = now() < self.translations.rests_until;
        let on = !self.kept.untranslated && !rests;
        let is_asked = |one: &Translation| matches!(one.state, State::Asked);
        let running = self.translations.all.values().filter(|one| is_asked(one));
        let mut free = AT_ONCE.saturating_sub(running.count());
        let mut steps = vec![];
        for (at, (post, body)) in self.in_front().into_iter().enumerate() {
            let all = &mut self.translations.all;
            if all.get(&post).is_none_or(|one| one.body != body) {
                // One that's on its way for the older text still counts.
                if all.get(&post).is_some_and(is_asked) {
                    continue;
                }
                let one = Translation {
                    from: language_of(&body).filter(|from| *from != to),
                    body,
                    state: State::New,
                    original: false,
                    waits: false,
                    pressed: false,
                };
                all.insert(post, one);
            }
            let Some(one) = all.get_mut(&post) else {
                continue;
            };
            let is_new = matches!(one.state, State::New);
            one.waits = is_new && !rests && at >= BY_ITSELF && !one.pressed;
            let may = is_new && on && free > 0 && !one.waits;
            let (Some(from), true) = (one.from, may) else {
                continue;
            };
            one.state = State::Asked;
            free -= 1;
            steps.push(Step::Ask(Ask::Translation(Wanted {
                post,
                from,
                to,
                body: one.body.clone(),
            })));
        }
        steps
    }

    /// The original is there, so nothing is said when it fails.
    pub(super) fn receive_translation(
        &mut self,
        wanted: &Wanted,
        answer: Result<Answer, ForumError>,
    ) {
        if self.translations.to != Some(wanted.to) {
            return;
        }
        let one = self.translations.all.get_mut(&wanted.post);
        let Some(one) = one.filter(|one| one.body == wanted.body) else {
            return;
        };
        let (body, rests) = match &answer {
            Ok(Answer::Translation(made)) => {
                let rests = made["capped"] == true || made["resting"] == true;
                (made["translation"]["body"].as_str(), rests)
            }
            Err(ForumError::Http(429 | 503, _)) => (None, true),
            _ => (None, false),
        };
        if rests {
            one.state = State::New;
            self.translations.rests_until = now() + REST_MS;
            return;
        }
        let body = body.filter(|body| !body.trim().is_empty());
        one.state = body.map_or(State::Failed, |body| State::Ready(body.to_owned()));
    }

    /// The text to show instead of the post's own, and the line under it.
    pub(super) fn translated(&self, post: &Value) -> (Option<&str>, Value) {
        let one = self.translations.all.get(&id_of(post));
        let one = one.filter(|one| post["body"] == one.body.as_str() && self.can_translate());
        let Some((one, from)) = one.and_then(|one| Some((one, one.from?))) else {
            return (None, Value::Null);
        };
        let names = LANGUAGES.names.get(self.words.code());
        let name = names.and_then(|names| names.get(from));
        let language = [("language", name.map_or(from, String::as_str))];
        if self.kept.untranslated {
            let said = self.words.fill("autoTranslate.offNote", &language);
            return (None, json!({ "said": said, "on": false }));
        }
        if one.waits {
            let name = name.map_or(from, String::as_str);
            return (None, json!({ "said": name, "on": true, "original": true }));
        }
        let State::Ready(body) = &one.state else {
            return (None, Value::Null);
        };
        let said = self.words.fill("autoTranslate.translatedByAi", &language);
        let line = json!({ "said": said, "on": true, "original": one.original });
        ((!one.original).then_some(body.as_str()), line)
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{act, app, open, WINDOW};
    use super::*;
    use crate::site::Site;

    const SPANISH: &str = "Hola a todos, esta es una rana que vive en el bosque y le gusta mucho la lluvia de la mañana.";
    const ENGLISH: &str = "Hello everybody, this is a frog that lives in the woods and really likes the rain in the morning.";

    fn reader(off: &str) -> App {
        let mut app = app();
        let page = format!("<meta name=\"site-modules-off\" content=\"{off}\">");
        app.receive(&Ask::Site, Ok(Answer::Site(Site::read(&page))));
        app
    }

    fn thread(bodies: &[&str]) -> Value {
        let replies: Vec<Value> = bodies
            .iter()
            .enumerate()
            .skip(1)
            .map(|(at, body)| json!({ "id": 5 + at, "body": body }))
            .collect();
        json!({ "id": 5, "parent": null, "body": bodies[0], "replies": replies })
    }

    fn asked(steps: &[Step]) -> Vec<Wanted> {
        let wanted = steps.iter().filter_map(|step| match step {
            Step::Ask(Ask::Translation(wanted)) => Some(wanted.clone()),
            _ => None,
        });
        wanted.collect()
    }

    fn made(body: &str) -> Result<Answer, ForumError> {
        Ok(Answer::Translation(
            json!({ "translation": { "body": body } }),
        ))
    }

    fn shown(app: &App) -> Value {
        app.view(&WINDOW)["thread"]["post"].clone()
    }

    #[test]
    fn knows_the_language_of_what_people_wrote() {
        assert_eq!(language_of(SPANISH), Some("es"));
        assert_eq!(language_of(ENGLISH), Some("en"));
        assert_eq!(language_of("hola a todos"), None, "too short to tell");
        let code = format!("hi\n```\n{SPANISH}\n```\n||{SPANISH}||");
        assert_eq!(language_of(&code), None, "code and spoilers aren't read");
        for (long, short) in &LANGUAGES.short {
            let known = whatlang::Lang::from_code(long.as_str());
            assert!(known.is_some(), "{long}");
            assert!(LANGUAGES.names["en"].contains_key(short), "{short}");
        }
    }

    #[test]
    fn a_post_in_another_language_gets_a_translation() {
        let mut app = reader("");
        let steps = open(&mut app, "/posts/5", thread(&[SPANISH, ENGLISH]));
        let wanted = asked(&steps);
        assert_eq!(wanted.len(), 1, "the one in English is fine");
        assert_eq!(
            wanted[0].address(),
            "/api/posts/5/translation?from=es&to=en"
        );
        assert!(shown(&app)["translation"].is_null(), "not here yet");
        app.receive(&Ask::Translation(wanted[0].clone()), made("a frog!"));
        let post = shown(&app);
        assert_eq!(post["gist"], "a frog!");
        assert_eq!(post["translation"]["said"], "translated by AI from Spanish");
        act(&mut app, "switchOriginal", json!([5]));
        assert!(shown(&app)["gist"]
            .as_str()
            .is_some_and(|gist| gist.starts_with("Hola")));
        assert_eq!(shown(&app)["translation"]["original"], true);
    }

    #[test]
    fn two_at_a_time_and_each_only_once() {
        let mut app = reader("");
        let bodies: Vec<String> = (0..4).map(|at| format!("{SPANISH} {at}")).collect();
        let bodies: Vec<&str> = bodies.iter().map(String::as_str).collect();
        let first = asked(&open(&mut app, "/posts/5", thread(&bodies)));
        assert_eq!(first.len(), 2);
        assert_eq!(asked(&act(&mut app, "toggleJumps", json!([]))), []);
        let error = Err(ForumError::Json("no".into()));
        let next = asked(&app.receive(&Ask::Translation(first[0].clone()), error));
        assert_eq!(next.len(), 1);
        assert!(shown(&app)["translation"].is_null(), "a failure is quiet");
        let next = asked(&app.receive(&Ask::Translation(first[1].clone()), made("x")));
        assert_eq!(next.len(), 1);
        assert!(!next.contains(&first[0]), "not again on this page");
    }

    #[test]
    fn the_ones_further_down_wait_for_a_press() {
        let mut app = reader("");
        let bodies: Vec<String> = (0..8).map(|at| format!("{SPANISH} {at}")).collect();
        let bodies: Vec<&str> = bodies.iter().map(String::as_str).collect();
        let mut wanted = asked(&open(&mut app, "/posts/5", thread(&bodies)));
        let mut done = vec![];
        while let Some(one) = wanted.pop() {
            done.push(one.post);
            wanted.extend(asked(&app.receive(&Ask::Translation(one), made("x"))));
        }
        assert_eq!(done.len(), BY_ITSELF);
        let last = app.view(&WINDOW)["thread"]["replies"][6]["card"].clone();
        assert_eq!(last["translation"]["original"], true);
        let steps = act(&mut app, "switchOriginal", json!([last["id"]]));
        assert_eq!(asked(&steps).len(), 1);
    }

    #[test]
    fn a_forum_that_used_up_its_share_is_left_alone() {
        let mut app = reader("");
        let bodies: Vec<String> = (0..4).map(|at| format!("{SPANISH} {at}")).collect();
        let bodies: Vec<&str> = bodies.iter().map(String::as_str).collect();
        let first = asked(&open(&mut app, "/posts/5", thread(&bodies)));
        let capped = json!({ "translation": null, "capped": true });
        let ask = Ask::Translation(first[0].clone());
        assert_eq!(
            asked(&app.receive(&ask, Ok(Answer::Translation(capped)))),
            []
        );
        let busy = Err(ForumError::Http(503, "no".into()));
        assert_eq!(
            asked(&app.receive(&Ask::Translation(first[1].clone()), busy)),
            []
        );
        app.translations.rests_until = 0;
        assert_eq!(asked(&act(&mut app, "toggleJumps", json!([]))).len(), 2);
    }

    #[test]
    fn an_answer_that_never_comes_does_not_block_the_next() {
        let mut app = reader("");
        app.me = Some(json!({ "id": 7, "username": "moss" }));
        let page = thread(&[SPANISH]);
        assert_eq!(asked(&open(&mut app, "/posts/5", page.clone())).len(), 1);
        app.leave(Some("your session ran out".into()));
        assert_eq!(asked(&open(&mut app, "/posts/5", page)).len(), 1);
    }

    #[test]
    fn a_pick_on_its_way_wins_over_the_account() {
        let mut app = reader("");
        let me = json!({ "id": 7, "username": "moss", "autoTranslate": false });
        let who = || Ok(Answer::Member(Some(me.clone())));
        app.receive(&Ask::Who, who());
        act(&mut app, "turnTranslation", json!([true]));
        app.receive(&Ask::Who, who());
        assert!(!app.kept.untranslated);
    }

    #[test]
    fn the_switch_is_on_the_account_too() {
        let mut app = reader("");
        let me = json!({ "id": 7, "username": "moss", "autoTranslate": false });
        app.receive(&Ask::Who, Ok(Answer::Member(Some(me))));
        let steps = open(&mut app, "/posts/5", thread(&[SPANISH]));
        assert_eq!(asked(&steps), [], "the account says no");
        assert_eq!(shown(&app)["translation"]["on"], false);
        let steps = act(&mut app, "turnTranslation", json!([true]));
        assert_eq!(asked(&steps).len(), 1);
        let saves = |steps: &[Step]| {
            let mut changes = steps.iter().filter_map(|step| match step {
                Step::Ask(Ask::Change(crate::member::Change::Setting(setting))) => {
                    Some(setting.clone())
                }
                _ => None,
            });
            changes.next()
        };
        let first = saves(&steps).expect("saved");
        assert_eq!(first.body, Body::Json(json!({ "on": true })));
        // Off again before the forum answered.
        assert!(saves(&act(&mut app, "turnTranslation", json!([false]))).is_none());
        let change = Ask::Change(crate::member::Change::Setting(first));
        let steps = app.receive(&change, Ok(Answer::Changed(json!({}))));
        let second = saves(&steps).expect("the last word counts");
        assert_eq!(second.body, Body::Json(json!({ "on": false })));
    }

    #[test]
    fn an_edited_post_gets_a_new_one_and_a_late_answer_is_for_nobody() {
        let mut app = reader("");
        let wanted = asked(&open(&mut app, "/posts/5", thread(&[SPANISH])));
        for copy in app.copies(5) {
            copy["body"] = ENGLISH.into();
        }
        app.receive(&Ask::Translation(wanted[0].clone()), made("old"));
        assert!(shown(&app)["translation"].is_null());
        let next = asked(&act(&mut app, "setLanguage", json!(["fr"])));
        assert_eq!((next[0].from, next[0].to), ("en", "fr"));
    }

    #[test]
    fn off_when_the_owner_says_so() {
        let mut app = reader("translate");
        let steps = open(&mut app, "/posts/5", thread(&[SPANISH]));
        assert_eq!(asked(&steps), []);
        assert!(shown(&app)["translation"].is_null());
    }
}
