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

//! What greets a member on the first page: one small card a day in their
//! first week, the tips, and the tour. Which card it is and when is what
//! `public/js/members/newcomer.js` says. What was put away is only kept on
//! this device.

use jiff::Timestamp;
use serde_json::{json, Value};

use super::settings::{text_of, BANNER, HELLO};
use super::{App, Step, Window};

const DAY_MS: i64 = 24 * 60 * 60 * 1000;
const FIRST_DAYS: i64 = 9;
/// New tips get a new name, so everybody sees that card once more.
const TIPS: &str = "tips-2026-11-21";
const OFF: &str = "onboarding-off";
/// Before the hello that was put away. Another text shows again.
const HELLO_AWAY: &str = "hello: ";
/// The same for the banner's post.
const BANNER_AWAY: &str = "banner: ";
/// The forum where new things are tried out.
const BETA: &str = "beta.wempos-forum.com";
/// A card, the first and the last account day it's for.
const CARDS: [(&str, i64, i64); 6] = [
    ("welcome", 0, 0),
    ("onboard-recovery", 1, 1),
    ("onboard-say-hi", 1, 2),
    ("onboard-profile", 3, 4),
    ("onboard-stuck", 5, 7),
    ("onboard-things", 8, 8),
];
/// Where the tour stops: a name the screens know, and what it says there.
const STOPS: [(&str, &str); 3] = [
    ("account", "tour.account"),
    ("search", "newcomer.tourSearch"),
    ("theme", "newcomer.tourTheme"),
];

fn day_of(joined: Timestamp, at_ms: i64) -> i64 {
    (at_ms - joined.as_millisecond()).div_euclid(DAY_MS)
}

impl App {
    fn put_away(&self) -> impl Iterator<Item = (&str, i64)> {
        let place = self.kept.place(&self.origin.origin().ascii_serialization());
        let away = place.into_iter().flat_map(|place| &place.away);
        away.map(|(id, at)| (id.as_str(), *at))
    }

    pub(super) fn cards_on(&self) -> bool {
        self.put_away().all(|(id, _)| id != OFF)
    }

    pub(super) fn turn_cards(&mut self, on: bool, now: Timestamp) -> Vec<Step> {
        if let Some(place) = self.place_mut() {
            if on {
                place.away.remove(OFF);
            } else {
                place.away.insert(OFF.into(), now.as_millisecond());
            }
        }
        vec![Step::Keep]
    }

    /// Something the server didn't say never counts as a yes.
    fn fits(&self, card: &str) -> bool {
        let facts = self.me.as_ref().map(|me| &me["onboarding"]);
        let Some(facts) = facts else { return false };
        match card {
            "welcome" => true,
            "onboard-recovery" => facts["needsRecoveryEmail"] == true,
            "onboard-say-hi" | "onboard-stuck" => facts["postCount"] == 0,
            "onboard-profile" => facts["profileDefault"] == true,
            _ => self.site.is_on("polls"),
        }
    }

    /// The one card to show now.
    fn next_card(&self, now: Timestamp) -> Option<&'static str> {
        let me = self.me.as_ref()?;
        let is_away = |card: &str| self.put_away().any(|(id, _)| id == card);
        let tips = (!is_away(TIPS)).then_some(TIPS);
        let Ok(joined) = text_of(&me["joinedAt"]).parse::<Timestamp>() else {
            return tips;
        };
        let day = day_of(joined, now.as_millisecond());
        if day >= FIRST_DAYS {
            return tips;
        }
        // This clock may run a little behind the server's.
        let today = day.max(0);
        let mut away = self.put_away().filter(|(id, _)| {
            *id != OFF && !id.starts_with(HELLO_AWAY) && !id.starts_with(BANNER_AWAY)
        });
        if away.any(|(_, at)| day_of(joined, at) == today) {
            return None;
        }
        let mut cards = CARDS.iter().filter(|_| self.cards_on());
        let card = cards.find(|(id, from, last)| {
            (*from..=*last).contains(&today) && !is_away(id) && self.fits(id)
        });
        card.map(|(id, ..)| *id).or(tips)
    }

    pub(super) fn act_on_home(
        &mut self,
        name: &str,
        first: &Value,
        window: &Window,
    ) -> Option<Vec<Step>> {
        match name {
            "hideCard" => {
                let card = self.next_card(window.now).filter(|card| first == card);
                let Some(card) = card else {
                    return Some(vec![]);
                };
                if let Some(place) = self.place_mut() {
                    let now = window.now.as_millisecond();
                    place.away.insert(card.to_owned(), now);
                }
                if self.next_card(window.now).is_none() {
                    self.said = Some(self.say("newcomer.allSet"));
                }
                Some(vec![Step::Keep])
            }
            "hideHello" => Some(self.hide(HELLO_AWAY, self.hello(), window)),
            "hideBanner" => {
                let post = self.banner().map(|(post, _)| post.to_string());
                Some(self.hide(BANNER_AWAY, post, window))
            }
            "startTour" => {
                self.tour = Some(0);
                Some(vec![])
            }
            "tourOn" | "tourBack" => {
                let on = name == "tourOn";
                self.tour = self.tour.and_then(|at| {
                    let next = if on { at + 1 } else { at.saturating_sub(1) };
                    (next < STOPS.len()).then_some(next)
                });
                Some(vec![])
            }
            _ => None,
        }
    }

    /// Only the last one of a kind is remembered.
    fn hide(&mut self, kind: &str, what: Option<String>, window: &Window) -> Vec<Step> {
        if let (Some(what), Some(place)) = (what, self.place_mut()) {
            place.away.retain(|id, _| !id.starts_with(kind));
            let now = window.now.as_millisecond();
            place.away.insert(kind.to_owned() + &what, now);
        }
        vec![Step::Keep]
    }

    /// The post the team put on top, and how it starts.
    fn banner(&self) -> Option<(i64, &str)> {
        let banner = &self.known(BANNER)["banner"];
        let post = banner["postId"].as_i64()?;
        if !self.sources(HELLO).contains(&BANNER) {
            return None;
        }
        let away = format!("{BANNER_AWAY}{post}");
        let is_there = self.put_away().all(|(id, _)| id != away);
        is_there.then_some((post, text_of(&banner["excerpt"])))
    }

    /// The first page, with nothing in front of the list.
    fn is_home(&self) -> bool {
        self.feed.board.is_none()
            && self.feed.own.is_none()
            && !self.pages.iter().any(|page| !page.is_read())
    }

    /// The owner's own words, or the forum's.
    fn hello(&self) -> Option<String> {
        let banner = &self.known(HELLO)["banner"];
        if !banner.is_object() || !self.sources(HELLO).contains(&HELLO) {
            return None;
        }
        let text = match (text_of(&banner["text"]).trim(), text_of(&banner["name"])) {
            ("", "") => self.say("welcome.bannerGuest"),
            ("", name) => self.words.fill("welcome.bannerMember", &[("name", name)]),
            (own, _) => own.to_owned(),
        };
        let away = HELLO_AWAY.to_owned() + &text;
        self.put_away().all(|(id, _)| id != away).then_some(text)
    }

    pub(super) fn show_home(&self, window: &Window) -> [(&'static str, Value); 6] {
        let card = self.next_card(window.now).filter(|_| self.is_home());
        let tour = self.tour.map(|at| {
            let (place, text) = STOPS[at];
            json!({
                "place": place,
                "text": self.say(text),
                "first": at == 0,
                "last": at + 1 == STOPS.len(),
            })
        });
        let banner = self
            .banner()
            .map(|(post, text)| json!({ "href": format!("/posts/{post}"), "text": text }));
        [
            ("notices", self.show_notices().into()),
            ("hello", self.hello().filter(|_| self.is_home()).into()),
            ("greeting", card.map(|card| self.show_card_for(card)).into()),
            ("tour", tour.into()),
            ("beta", (self.origin.host_str() == Some(BETA)).into()),
            ("banner", banner.into()),
        ]
    }

    fn show_card_for(&self, card: &str) -> Value {
        let me = self.me.as_ref().unwrap_or(&Value::Null);
        let link = |icon: &str, href: String, key: &str| json!({ "icon": icon, "href": href, "text": self.say(key) });
        let (title, texts, links, hide) = match card {
            "welcome" => {
                let start = me["onboarding"]["startHereId"].as_i64();
                let first = start.filter(|id| *id > 0).map_or_else(
                    || link("chat", "/c/general".into(), "newcomer.linkGeneral"),
                    |id| link("pin", format!("/posts/{id}"), "newcomer.onboardStartHere"),
                );
                let links = vec![
                    first,
                    link("palette", "/c/showcase".into(), "newcomer.linkShowcase"),
                    link("scroll", "/rules".into(), "newcomer.linkRules"),
                ];
                (
                    "newcomer.onboardWelcomeTitle",
                    vec!["newcomer.welcomeBody"],
                    links,
                    "newcomer.hideWelcome",
                )
            }
            "onboard-recovery" => (
                "newcomer.onboardRecoveryTitle",
                vec!["newcomer.onboardRecoveryBody"],
                vec![json!({
                    "icon": "key",
                    "outside": "/?settings=security",
                    "text": self.say("newcomer.onboardRecoveryLink"),
                })],
                "newcomer.hideOnboard",
            ),
            "onboard-say-hi" => (
                "newcomer.onboardSayHiTitle",
                vec!["newcomer.onboardSayHiBody"],
                vec![link("chat", "/c/general".into(), "newcomer.linkGeneral")],
                "newcomer.hideOnboard",
            ),
            "onboard-profile" => (
                "newcomer.onboardProfileTitle",
                vec!["newcomer.onboardProfileBody"],
                vec![link(
                    "person",
                    format!("/users/{}", text_of(&me["username"])),
                    "newcomer.onboardProfileLink",
                )],
                "newcomer.hideOnboard",
            ),
            "onboard-stuck" => (
                "newcomer.onboardStuckTitle",
                vec!["newcomer.onboardStuckBody"],
                vec![link("question", "/c/help".into(), "boards.helpLabel")],
                "newcomer.hideOnboard",
            ),
            "onboard-things" => (
                "newcomer.onboardThingsTitle",
                vec![],
                vec![link(
                    "poll",
                    "/c/polls".into(),
                    "newcomer.onboardThingsPolls",
                )],
                "newcomer.hideOnboard",
            ),
            _ => (
                "newcomer.tipsTitle",
                vec!["newcomer.tipsBody"],
                vec![],
                "newcomer.hideTips",
            ),
        };
        let is_welcome = card == "welcome";
        let mut texts: Vec<String> = texts.into_iter().map(|key| self.say(key)).collect();
        if let Some(name) = me["invitedBy"].as_str().filter(|_| is_welcome) {
            texts.insert(0, self.words.fill("invite.invitedBy", &[("name", name)]));
        }
        // The first card of somebody's first days says where to turn them off.
        let mut seen = self.put_away().map(|(id, _)| id);
        let first = card != TIPS && !seen.any(|id| CARDS.iter().any(|(card, ..)| *card == id));
        let settings = self.say("common.settings");
        let place = self.say("settingsGroups.notifications");
        let names = [
            ("settings", settings.as_str()),
            ("notifications", place.as_str()),
        ];
        let tip =
            |key: &str, keyboard: bool| json!({ "text": self.say(key), "keyboard": keyboard });
        let tips = if card == TIPS {
            vec![
                tip("newcomer.tipSpoilers", false),
                tip("newcomer.tipShortcut", true),
                tip("newcomer.tipPostKeys", true),
            ]
        } else {
            vec![]
        };
        json!({
            "id": card,
            "title": self.say(title),
            "texts": texts,
            "links": links,
            "tips": tips,
            "tour": is_welcome,
            "after": is_welcome.then(|| self.say("newcomer.sayHi")),
            "hint": first.then(|| self.words.fill("newcomer.onboardOffHint", &names)),
            "hide": self.say(hide),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{act, app, WINDOW};
    use super::super::{Answer, Ask};
    use super::*;
    use crate::site::Site;

    const JOINED: &str = "2026-12-01T10:00:00Z";

    fn on_day(day: i64) -> Window {
        let joined: Timestamp = JOINED.parse().expect("a time");
        let now = joined.as_millisecond() + day * DAY_MS + 1000;
        Window {
            now: Timestamp::from_millisecond(now).expect("a time"),
            ..WINDOW
        }
    }

    fn newcomer(facts: Value) -> App {
        let mut app = app();
        let page = "<meta name=\"site-modules-off\" content=\"\">";
        app.receive(&Ask::Site, Ok(Answer::Site(Site::read(page))));
        let me = json!({ "id": 7, "username": "moss", "joinedAt": JOINED, "onboarding": facts, "invitedBy": "fern" });
        app.receive(&Ask::Who, Ok(Answer::Member(Some(me))));
        app
    }

    fn card(app: &App, day: i64) -> Value {
        app.view(&on_day(day))["greeting"]["id"].clone()
    }

    fn hide(app: &mut App, day: i64) {
        let card = card(app, day);
        app.act("hideCard", &[card], &on_day(day));
    }

    #[test]
    fn one_card_a_day_in_the_first_week() {
        let mut app = newcomer(json!({ "postCount": 0, "profileDefault": true }));
        let shown = app.view(&on_day(0))["greeting"].clone();
        assert_eq!(shown["id"], "welcome");
        assert!(shown["texts"][0]
            .as_str()
            .is_some_and(|text| text.contains("fern")));
        assert!(
            shown["hint"].is_string(),
            "the first one says how to stop them"
        );
        hide(&mut app, 0);
        assert!(card(&app, 0).is_null(), "that was today's");
        assert!(app.view(&on_day(0))["said"].is_string());
        assert_eq!(
            card(&app, 1),
            "onboard-say-hi",
            "no word about a recovery email"
        );
        assert!(app.view(&on_day(1))["greeting"]["hint"].is_null());
        assert_eq!(card(&app, 3), "onboard-profile");
        assert_eq!(card(&app, 5), "onboard-stuck");
        assert_eq!(card(&app, 8), "onboard-things");
        assert_eq!(card(&app, 9), TIPS);
        hide(&mut app, 9);
        assert!(card(&app, 30).is_null());
    }

    #[test]
    fn whoever_turns_them_off_only_gets_the_tips() {
        let mut app = newcomer(json!({ "postCount": 0 }));
        app.act("flipSetting", &[json!("cards"), json!(false)], &on_day(1));
        assert!(!app.cards_on());
        assert_eq!(card(&app, 1), TIPS);
        app.act("flipSetting", &[json!("cards"), json!(true)], &on_day(1));
        assert_eq!(card(&app, 1), "onboard-say-hi");
    }

    #[test]
    fn only_on_the_first_page_and_not_for_guests() {
        assert!(app().view(&on_day(0))["greeting"].is_null());
        let mut app = newcomer(json!({}));
        act(&mut app, "openBoard", json!(["general"]));
        assert!(card(&app, 0).is_null());
    }

    #[test]
    fn the_next_member_gets_their_own_cards() {
        let mut app = newcomer(json!({}));
        hide(&mut app, 0);
        app.leave(None);
        assert!(app.put_away().next().is_none());
    }

    #[test]
    fn the_tour_goes_there_and_back() {
        let mut app = newcomer(json!({}));
        let place = |app: &App| app.view(&WINDOW)["tour"]["place"].clone();
        act(&mut app, "startTour", json!([]));
        assert_eq!(place(&app), "account");
        act(&mut app, "tourOn", json!([]));
        act(&mut app, "tourBack", json!([]));
        act(&mut app, "tourOn", json!([]));
        assert_eq!(place(&app), "search");
        act(&mut app, "tourOn", json!([]));
        assert_eq!(app.view(&WINDOW)["tour"]["last"], true);
        act(&mut app, "tourOn", json!([]));
        assert!(place(&app).is_null());
        act(&mut app, "startTour", json!([]));
        act(&mut app, "close", json!([]));
        assert!(place(&app).is_null(), "Escape ends it");
    }

    #[test]
    fn the_owner_says_hello_until_it_is_put_away() {
        let mut app = app();
        app.receive(&Ask::Who, Ok(Answer::Member(None)));
        let page = "<meta name=\"site-modules-on\" content=\"welcome\">";
        let steps = app.receive(&Ask::Site, Ok(Answer::Site(Site::read(page))));
        let ask = steps.iter().find_map(|step| match step {
            Step::Ask(ask @ Ask::Setting { source: HELLO, .. }) => Some(ask.clone()),
            _ => None,
        });
        let ask = ask.expect("guests get it too");
        let say = |app: &mut App, banner: Value| {
            let answer = json!({ "banner": banner });
            app.receive(&ask, Ok(Answer::Setting(answer)));
            app.view(&WINDOW)["hello"].clone()
        };
        assert!(say(&mut app, Value::Null).is_null());
        let forums = say(&mut app, json!({ "text": " ", "name": null }));
        assert!(forums.as_str().is_some_and(|text| text.contains("welcome")));
        let own = json!({ "text": "soup is at six", "name": null });
        assert_eq!(say(&mut app, own.clone()), "soup is at six");
        act(&mut app, "openBoard", json!(["general"]));
        assert!(
            app.view(&WINDOW)["hello"].is_null(),
            "only on the first page"
        );
        act(&mut app, "openBoard", json!([null]));
        act(&mut app, "hideHello", json!([]));
        assert!(say(&mut app, own).is_null());
        let other = json!({ "text": "soup is at seven", "name": null });
        assert_eq!(say(&mut app, other), "soup is at seven");
    }

    #[test]
    fn a_warning_stands_above_everything_until_you_say_you_read_it() {
        let mut app = newcomer(json!({}));
        let ask = |steps: &[Step]| {
            steps.iter().find_map(|step| match step {
                Step::Ask(
                    ask @ Ask::Setting {
                        source: "cases", ..
                    },
                ) => Some(ask.clone()),
                _ => None,
            })
        };
        let steps = app.settings_again();
        let cases = ask(&steps).expect("every start asks for them");
        let case = |id: &str, outcome: &str, appeal: Value| json!({ "id": id, "outcome": outcome, "status": "active", "createdAt": JOINED, "infractions": [{ "reason": "spam", "snapshot": "buy!!" }], "appeal": appeal });
        let answer = json!({
            "cases": [case("A1", "removal", json!({ "status": "pending" })), case("B2", "warning", Value::Null), case("C3", "ban", Value::Null)],
            "blockingWarning": "B2",
            "notices": ["A1", "gone"],
        });
        app.receive(&cases, Ok(Answer::Setting(answer)));
        let notices = app.view(&WINDOW)["notices"].clone();
        let ids = |notice: &Value| -> Vec<String> {
            let items = notice["items"].as_array().into_iter().flatten();
            let buttons = items.flat_map(|item| item["buttons"].as_array().into_iter().flatten());
            buttons
                .map(|button| text_of(&button["id"]).to_owned())
                .collect()
        };
        assert_eq!(ids(&notices[0]), ["understand:B2", "appeal:B2"]);
        assert_eq!(ids(&notices[1]), ["seen:A1"], "that appeal is on its way");
        assert!(notices[2].is_null());

        let steps = act(&mut app, "pressSetting", json!(["understand:B2"]));
        let Some(Step::Ask(change @ Ask::Change(_))) = steps.last() else {
            panic!("it goes to the forum");
        };
        let shown = format!("{change:?}");
        assert!(shown.contains("/api/me/cases/B2/acknowledge"), "{shown}");
        let steps = app.receive(change, Ok(Answer::Changed(json!({ "ok": true }))));
        assert!(ask(&steps).is_some(), "and then it's read again");
        assert!(act(&mut app, "pressSetting", json!(["seen:../x"])).is_empty());
    }

    #[test]
    fn the_teams_banner_is_there_until_it_is_put_away() {
        let mut app = app();
        assert_eq!(app.view(&WINDOW)["beta"], false);
        let page = "<meta name=\"site-modules-on\" content=\"banner\">";
        let steps = app.receive(&Ask::Site, Ok(Answer::Site(Site::read(page))));
        let ask = steps.into_iter().find_map(|step| match step {
            Step::Ask(ask @ Ask::Setting { source: BANNER, .. }) => Some(ask),
            _ => None,
        });
        let ask = ask.expect("guests see it too");
        let banner =
            |id: i64| Answer::Setting(json!({ "banner": { "postId": id, "excerpt": "read me" } }));
        app.receive(&ask, Ok(banner(5)));
        let shown = app.view(&WINDOW)["banner"].clone();
        assert_eq!(shown, json!({ "href": "/posts/5", "text": "read me" }));
        assert_eq!(act(&mut app, "hideBanner", json!([])), [Step::Keep]);
        assert!(app.view(&WINDOW)["banner"].is_null());
        app.receive(&ask, Ok(banner(6)));
        assert!(app.view(&WINDOW)["banner"].is_object(), "another post");
    }

    #[test]
    fn the_beta_forum_says_so() {
        let beta = "https://beta.wempos-forum.com".parse().expect("a url");
        let app = App::new(beta, super::super::Kept::default(), vec![]);
        assert_eq!(app.view(&WINDOW)["beta"], true);
    }
}
