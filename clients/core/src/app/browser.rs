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

//! Signing in through the reader's own browser, on a forum that can do that:
//! the app never sees a password there. Its secrets are in `session/browser.rs`.

use reqwest::Url;

use super::{Answer, App, Ask, Door, Secret, Step};
use crate::error::ForumError;
use crate::listen::Farewell;
use crate::session::{Asker, BrowserTry, Returned};

/// What a forum's captcha says to an app nobody is signed in to.
const CAPTCHA: &str = "captcha required";
/// The app on a computer waits for the browser on its own; a phone gets woken up.
const COMPUTER: &str = "desktop";
const PHONE: &str = "mobile";

/// The sign-in that's open in the browser.
struct Trying {
    tried: BrowserTry,
    /// Its page, once it's known where the answer goes.
    page: Option<Url>,
}

#[derive(Default)]
pub(super) struct Browser {
    /// Whether this forum can do it, once it said.
    can: Option<bool>,
    /// What this computer or phone is, for the member's list of signed-in apps.
    device: String,
    is_computer: bool,
    /// The forum's captcha keeps an app out that nobody is signed in to.
    locked: bool,
    trying: Option<Trying>,
    /// An answer came to a try that's gone, before anybody knew who's reading.
    late: bool,
}

impl Browser {
    /// For another forum: nobody asked that one yet.
    pub(super) fn moved(self) -> Self {
        Self {
            can: None,
            locked: false,
            trying: None,
            late: false,
            ..self
        }
    }

    pub(super) fn is_waiting(&self) -> bool {
        self.trying.is_some()
    }
}

/// Whether it looks like what the forum's page sends a browser back with.
fn is_answer(address: &Url) -> bool {
    let has = |wanted: &str| address.query_pairs().any(|(name, _)| name == wanted);
    address.host_str() == Some("app-signin") && has("state") && (has("code") || has("error"))
}

pub(super) fn is_captcha(error: &ForumError) -> bool {
    matches!(error, ForumError::Http(401, why) if why == CAPTCHA)
}

impl App {
    /// This is a computer, called this. Without it, it's a phone.
    pub fn on_computer(mut self, name: &str) -> Self {
        self.browser.is_computer = true;
        self.browser.device = name.to_owned();
        self
    }

    pub fn on_phone(mut self, name: String) -> Self {
        self.browser.device = name;
        self
    }

    /// Which sign-in it is: "browser", "password", or "" while the forum still
    /// has to say it.
    pub(super) fn way_in(&self) -> &'static str {
        match (self.browser.can, &self.door) {
            (Some(true), _) => "browser",
            (None, Some(door)) if !door.unanswered => "",
            _ => "password",
        }
    }

    /// The door opened: what does it look like here?
    pub(super) fn look_at_door(&self) -> Vec<Step> {
        match self.browser.can {
            None => vec![Step::Ask(Ask::Door)],
            Some(true) => vec![],
            Some(false) => vec![Step::Focus("username".into())],
        }
    }

    pub(super) fn receive_way_in(&mut self, answer: Result<Answer, ForumError>) -> Vec<Step> {
        match answer {
            Ok(Answer::Door(can)) => self.browser.can = Some(can),
            // No line, perhaps. The password still works the way it always did.
            _ => {
                if let Some(door) = &mut self.door {
                    door.unanswered = true;
                }
            }
        }
        let by_browser = self.browser.can == Some(true);
        if self.door.is_some() {
            return if by_browser {
                vec![]
            } else {
                vec![Step::Focus("username".into())]
            };
        }
        if !by_browser || !self.browser.locked || self.me.is_some() {
            return vec![];
        }
        // Nothing here can be read before somebody signs in, and whoever was
        // signed in before isn't any more.
        self.trouble = None;
        let mut steps = vec![Step::Session(None)];
        steps.extend(self.drop_copies(None));
        steps.extend(self.knock());
        steps.extend(self.say_late());
        steps
    }

    /// The forum's captcha is for browsers, so everything is closed to an app
    /// that nobody is signed in to. A member hears it when their session ended.
    pub(super) fn receive_captcha(&mut self) -> Option<Vec<Step>> {
        if self.browser.can != Some(true) || self.me.is_none() {
            return None;
        }
        let ended = self.words.fill("door.ended", &[]);
        Some(self.leave(Some(ended)))
    }

    /// The captcha's own words are no help to somebody who can just sign in.
    pub(super) fn say_closed(&self, error: ForumError) -> ForumError {
        if self.browser.can == Some(true) && is_captcha(&error) {
            return ForumError::Http(401, self.words.fill("errors.signInRequired", &[]));
        }
        error
    }

    /// The first time everything turns out to be closed, there's one way in to look for.
    pub(super) fn find_way_in(&mut self) -> Vec<Step> {
        self.unsure = false;
        let first = !std::mem::replace(&mut self.browser.locked, true);
        match self.browser.can {
            None if first => vec![Step::Ask(Ask::Door)],
            _ => vec![],
        }
    }

    /// The forum's own page to sign in, with a new secret for every try.
    pub(super) fn open_browser(&mut self) -> Vec<Step> {
        let Some(door) = self.door.as_mut().filter(|door| !door.busy) else {
            return vec![];
        };
        door.trouble = None;
        match BrowserTry::new() {
            Ok(tried) => {
                self.browser.trying = Some(Trying {
                    tried: tried.clone(),
                    page: None,
                });
                if self.browser.is_computer {
                    vec![Step::Listen(Some(tried))]
                } else {
                    self.show_sign_in(None)
                }
            }
            Err(error) => self.no_browser(&error),
        }
    }

    /// The computer listens for the answer on this port, or it can't.
    pub fn listens(&mut self, port: Result<u16, ForumError>) -> Vec<Step> {
        match port {
            Ok(port) => self.show_sign_in(Some(port)),
            Err(error) => self.no_browser(&error),
        }
    }

    fn show_sign_in(&mut self, port: Option<u16>) -> Vec<Step> {
        let asker = Asker {
            app: if self.browser.is_computer {
                COMPUTER
            } else {
                PHONE
            },
            port,
            device: &self.browser.device,
            desk: false,
        };
        let Some(trying) = &mut self.browser.trying else {
            return vec![];
        };
        match trying.tried.address(&self.origin, &asker) {
            Ok(page) => {
                trying.page = Some(page.clone());
                vec![Step::Browse(page)]
            }
            Err(error) => self.no_browser(&error),
        }
    }

    fn no_browser(&mut self, error: &ForumError) -> Vec<Step> {
        self.browser.trying = None;
        if let Some(door) = &mut self.door {
            door.trouble = Some(error.message());
        }
        vec![]
    }

    /// What the page in the browser says when somebody answered.
    pub fn farewell(&self) -> Farewell {
        let say = |key| self.words.fill(key, &[]);
        Farewell {
            yes: say("appSignIn.done"),
            no: say("appSignIn.denied"),
        }
    }

    /// What a computer heard while it listened. None: nothing, for too long.
    pub fn browser_said(&mut self, answer: Option<Returned>) -> Vec<Step> {
        self.returned(answer.unwrap_or(Returned::Denied))
    }

    /// The page for a browser that didn't open by itself.
    pub(super) fn copy_sign_in(&self) -> Vec<Step> {
        let page = self.browser.trying.as_ref();
        let page = page.and_then(|trying| trying.page.as_ref());
        page.map(|page| Step::CopySecret(page.to_string()))
            .into_iter()
            .collect()
    }

    /// Nobody waits for the browser any more.
    pub(super) fn stop_trying(&mut self) -> Option<Step> {
        self.browser.trying.take()?;
        self.browser.is_computer.then_some(Step::Listen(None))
    }

    /// The browser opened the app with this address. Any page and any other
    /// app can do that, so it only counts with this try's own secret in it.
    pub fn came_back(&mut self, address: &str) -> Vec<Step> {
        let Ok(address) = Url::parse(address) else {
            return vec![];
        };
        if let Some(trying) = &self.browser.trying {
            let answer = trying.tried.read(&address);
            return self.returned(answer);
        }
        // The phone ended the app in the meantime, and the try with it.
        self.browser.late = self.door.is_none() && is_answer(&address);
        if self.unsure {
            return vec![];
        }
        self.say_late()
    }

    /// Says so, once it's sure that nobody is signed in.
    pub(super) fn say_late(&mut self) -> Vec<Step> {
        if !std::mem::take(&mut self.browser.late) || self.me.is_some() {
            return vec![];
        }
        let trouble = Some(self.words.fill("door.startOver", &[]));
        if let Some(door) = &mut self.door {
            door.trouble = trouble;
            return vec![];
        }
        self.door = Some(Door {
            trouble,
            ..Door::default()
        });
        self.look_at_door()
    }

    /// What the browser came back with.
    fn returned(&mut self, answer: Returned) -> Vec<Step> {
        if answer == Returned::NotOurs {
            return vec![];
        }
        let Some(trying) = self.browser.trying.take() else {
            return vec![];
        };
        let (Returned::Code(code), Some(door)) = (answer, &mut self.door) else {
            return vec![];
        };
        (door.busy, door.trouble) = (true, None);
        vec![Step::Ask(Ask::Redeem {
            tried: trying.tried,
            code: Secret(code),
        })]
    }

    /// Signed in through the browser: whatever wants the password is only on
    /// the website then.
    pub(super) fn came_by_browser(&self) -> bool {
        self.me.as_ref().is_some_and(|me| me["app"].is_object())
    }

    /// What this member's session says about it.
    pub(super) fn notice_app_session(&mut self) {
        self.browser.locked = false;
        self.browser.late = false;
        if self.came_by_browser() {
            self.browser.can = Some(true);
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use super::super::tests::{act, app, WINDOW};
    use super::*;

    fn closed() -> Result<Answer, ForumError> {
        Err(ForumError::Http(401, CAPTCHA.into()))
    }

    fn at_the_door(app: &App) -> Value {
        app.view(&WINDOW)["door"].clone()
    }

    fn knocked(can: bool) -> App {
        let mut app = app().on_computer("Linux");
        assert_eq!(app.knock(), [Step::Ask(Ask::Door)]);
        assert_eq!(at_the_door(&app)["way"], "");
        app.receive(&Ask::Door, Ok(Answer::Door(can)));
        app
    }

    /// The browser is open, and this is the state in its address.
    fn waiting(app: &mut App) -> String {
        let steps = act(app, "signIn", json!([]));
        assert!(matches!(steps[..], [Step::Listen(Some(_))]));
        let steps = app.listens(Ok(50_123));
        let [Step::Browse(page)] = &steps[..] else {
            panic!("the browser opens: {steps:?}")
        };
        assert_eq!(page.path(), "/app-signin");
        let query: Vec<_> = page.query_pairs().into_owned().collect();
        let one = |name: &str| {
            let found = query.iter().find(|(key, _)| key == name);
            found.map(|(_, value)| value.clone())
        };
        assert_eq!(one("app").as_deref(), Some("desktop"));
        assert_eq!(one("port").as_deref(), Some("50123"));
        assert_eq!(one("device").as_deref(), Some("Linux"));
        assert_eq!(one("desk"), None);
        one("state").expect("in every address")
    }

    fn member() -> Value {
        json!({ "id": 7, "username": "Moss", "role": "member", "app": { "id": 1, "desk": false } })
    }

    #[test]
    fn a_forum_without_it_keeps_the_password() {
        let mut app = knocked(false);
        assert_eq!(at_the_door(&app)["way"], "password");
        app.door = None;
        assert_eq!(app.knock(), [Step::Focus("username".into())]);

        // Without an answer the password is there too, and it asks again the next time.
        let mut app = super::super::tests::app();
        app.knock();
        let steps = app.receive(&Ask::Door, Err(ForumError::Network("no line".into())));
        assert!(steps.contains(&Step::Focus("username".into())));
        assert_eq!(at_the_door(&app)["way"], "password");
        app.shut();
        assert_eq!(app.knock(), [Step::Ask(Ask::Door)]);
    }

    #[test]
    fn the_browser_brings_a_session() {
        let mut app = knocked(true);
        assert_eq!(at_the_door(&app)["way"], "browser");
        waiting(&mut app);
        assert_eq!(at_the_door(&app)["waiting"], true);
        assert!(
            matches!(&act(&mut app, "copySignIn", json!([]))[..], [Step::CopySecret(page)] if page.contains("/app-signin?"))
        );
        let steps = app.browser_said(Some(Returned::Code("c1".into())));
        let [Step::Ask(ask @ Ask::Redeem { code, .. })] = &steps[..] else {
            panic!("it's traded: {steps:?}")
        };
        assert_eq!(code.0, "c1");
        assert_eq!(at_the_door(&app)["busy"], true);
        let steps = app.receive(ask, Ok(Answer::Member(Some(member()))));
        assert!(steps.contains(&Step::Session(Some("Moss".into()))));
        assert!(at_the_door(&app).is_null());
        assert!(app.came_by_browser());
    }

    #[test]
    fn a_no_and_a_closed_window_end_it() {
        let mut app = knocked(true);
        waiting(&mut app);
        assert_eq!(app.browser_said(Some(Returned::Denied)), []);
        assert_eq!(at_the_door(&app)["waiting"], false);
        waiting(&mut app);
        assert_eq!(app.browser_said(None), [], "nobody answered");
        waiting(&mut app);
        assert_eq!(act(&mut app, "close", json!([])), [Step::Listen(None)]);
        let late = Some(Returned::Code("c1".into()));
        assert_eq!(app.browser_said(late), [], "nobody wants it any more");
        assert_eq!(app.listens(Ok(1024)), []);
    }

    #[test]
    fn a_phone_only_listens_to_its_own_try() {
        let mut app = app().on_phone("Pixel".into());
        app.knock();
        app.receive(&Ask::Door, Ok(Answer::Door(true)));
        let steps = act(&mut app, "signIn", json!([]));
        let [Step::Browse(page)] = &steps[..] else {
            panic!("the browser opens: {steps:?}")
        };
        assert!(page.as_str().contains("app=mobile") && !page.as_str().contains("port="));
        let mut query = page.query_pairs();
        let state = query.find(|(name, _)| name == "state").expect("a state").1;
        for other in ["wempos-forum://app-signin?code=c1&state=no", "nonsense", ""] {
            assert_eq!(app.came_back(other), []);
        }
        let back = format!("wempos-forum://app-signin?code=c1&state={state}");
        assert!(matches!(
            app.came_back(&back)[..],
            [Step::Ask(Ask::Redeem { .. })]
        ));
        assert_eq!(app.came_back(&back), [], "only once");

        // Android ended the app while the browser was open.
        let nobody = || Ok(Answer::Member(None));
        let mut app = super::super::tests::app();
        assert_eq!(app.came_back(&back), [], "somebody may be signed in");
        assert!(at_the_door(&app).is_null());
        let steps = app.receive(&Ask::Who, nobody());
        assert!(steps.contains(&Step::Ask(Ask::Door)), "{steps:?}");
        assert!(at_the_door(&app)["trouble"].is_string());

        // Somebody was signed in all along.
        let mut app = super::super::tests::app();
        app.came_back(&back);
        let me = json!({ "id": 7, "username": "sleepy_cactus" });
        app.receive(&Ask::Who, Ok(Answer::Member(Some(me))));
        assert!(at_the_door(&app).is_null());

        // Any page can open the app with an address like that.
        let mut app = super::super::tests::app();
        app.receive(&Ask::Who, nobody());
        for odd in [
            "wempos-forum://app-signin",
            "https://elsewhere.example/?code=1&state=2",
        ] {
            assert_eq!(app.came_back(odd), []);
        }
        app.knock();
        app.receive(&Ask::Door, Ok(Answer::Door(false)));
        act(&mut app, "typed", json!(["password", "half a pass"]));
        let before = at_the_door(&app);
        assert_eq!(app.came_back(&back), []);
        assert_eq!(at_the_door(&app), before, "nothing typed is lost");
    }

    #[test]
    fn a_forum_that_is_closed_to_apps_shows_the_way_in() {
        let mut app = app();
        let steps = app.receive(&Ask::Who, closed());
        assert!(steps.contains(&Step::Ask(Ask::Door)));
        let steps = app.receive(&Ask::Online, closed());
        assert!(!steps.contains(&Step::Ask(Ask::Door)), "once is enough");
        let steps = app.receive(&Ask::Door, Ok(Answer::Door(true)));
        assert!(steps.contains(&Step::Session(None)));
        assert_eq!(at_the_door(&app)["way"], "browser");
        app.shut();
        app.receive(&Ask::Edits(1), closed());
        assert_ne!(app.view(&WINDOW)["trouble"], CAPTCHA);
        assert!(!app.minute().contains(&Step::Ask(Ask::Who)));
        assert!(at_the_door(&app).is_null(), "it stays closed");
    }

    #[test]
    fn an_ended_session_signs_out() {
        let mut app = app();
        app.receive(&Ask::Who, Ok(Answer::Member(Some(member()))));
        let steps = app.receive(&Ask::Bell, closed());
        assert_eq!(steps[..2], [Step::Session(None), Step::Forget]);
        assert_eq!(
            at_the_door(&app)["trouble"],
            app.words.fill("door.ended", &[])
        );
        assert_eq!(at_the_door(&app)["way"], "browser");
    }

    #[test]
    fn whatever_needs_the_password_is_on_the_website() {
        let mut app = app();
        let mut plain = member();
        plain["app"] = Value::Null;
        for (who, elsewhere) in [(plain, false), (member(), true)] {
            app.receive(&Ask::Who, Ok(Answer::Member(Some(who))));
            app.settings
                .known
                .insert("keys", json!({ "keys": [], "max": 5, "scopes": ["read"] }));
            app.settings
                .known
                .insert("hooks", json!({ "webhooks": [], "max": 5, "events": [] }));
            let all: Vec<Value> = ["account", "security", "twofactor"]
                .into_iter()
                .flat_map(|group| app.panels(group))
                .collect();
            for key in ["password", "delete", "keys", "hooks", "two-step"] {
                let panel = all.iter().find(|panel| panel["key"] == key);
                let items = panel.expect(key)["items"].as_array().expect("a list");
                let has = |kind: &str| items.iter().any(|item| item["kind"] == kind);
                assert_eq!(has("outside"), elsewhere, "{key}");
            }
            let asks = all
                .iter()
                .flat_map(|panel| panel["items"].as_array().into_iter().flatten());
            let asks = asks.filter(|item| item["kind"] == "password").count();
            assert_eq!(asks == 0, elsewhere);
        }
    }
}
