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

//! The desk from the outside: what a tap asks of the forum, and what the
//! answers put on the screen.

use serde_json::{json, Value};
use wempos_forum_admin::{Answer, App, Ask, Kept, Step, Trouble, Window, HOME};

struct Phone {
    app: App,
    window: Window,
}

fn window() -> Window {
    Window {
        now: "2026-12-31T01:40:00Z".parse().expect("a time"),
        dark: false,
    }
}

fn user(role: &str, two_step: bool) -> Value {
    json!({ "id": 1, "username": "wempo", "role": role, "totpEnabled": two_step })
}

fn asks(steps: &[Step]) -> Vec<&Ask> {
    steps
        .iter()
        .filter_map(|step| {
            if let Step::Ask(ask) = step {
                Some(ask)
            } else {
                None
            }
        })
        .collect()
}

fn only(steps: &[Step]) -> &Ask {
    let all = asks(steps);
    assert_eq!(all.len(), 1, "one question");
    all[0]
}

impl Phone {
    fn new() -> Self {
        Self {
            app: App::new(Kept::default(), vec!["en".into()]),
            window: window(),
        }
    }

    fn signed_in(role: &str) -> Self {
        let mut phone = Self::new();
        let steps = phone.app.receive(
            &Ask::Who,
            Ok(Answer::Who(user(role, true))),
            phone.window.now,
        );
        phone.fill(&steps, &json!({}));
        phone
    }

    /// Answers every read of the page with the same thing.
    fn fill(&mut self, steps: &[Step], with: &Value) {
        for ask in asks(steps) {
            if let Ask::Page { reads, .. } = ask {
                let data = reads.iter().map(|_| with.clone()).collect();
                self.app
                    .receive(ask, Ok(Answer::Page(data)), self.window.now);
            }
        }
    }

    fn act(&mut self, name: &str, with: &[Value]) -> Vec<Step> {
        self.app.act(name, with, &self.window)
    }

    fn press(&mut self, press: Value) -> Vec<Step> {
        self.act("press", &[press])
    }

    fn typed(&mut self, name: &str, text: &str) {
        self.act("typed", &[name.into(), text.into()]);
    }

    fn view(&self) -> Value {
        self.app.view(&self.window)
    }
}

fn ban() -> Value {
    json!({ "do": "form", "form": { "kind": "ban", "id": 7, "name": "loudlemur" } })
}

fn sent(steps: &[Step]) -> Value {
    let Ask::Send(call) = only(steps) else {
        panic!("nothing was sent")
    };
    serde_json::to_value(call).expect("plain values")
}

#[test]
fn signs_in_with_the_second_step() {
    let mut phone = Phone::new();
    phone
        .app
        .receive(&Ask::Who, Ok(Answer::Who(Value::Null)), phone.window.now);
    assert!(
        phone.act("submit", &[]).is_empty(),
        "nothing is filled in yet"
    );
    phone.typed("name", " wempo ");
    phone.typed("password", " spaces count ");
    let steps = phone.act("submit", &[]);
    let Ask::SignIn { name, password } = only(&steps) else {
        panic!("not a sign-in")
    };
    assert_eq!(
        (name.as_str(), password.as_str()),
        ("wempo", " spaces count ")
    );
    assert!(phone.act("submit", &[]).is_empty(), "one at a time");

    let asked = only(&steps).clone();
    phone
        .app
        .receive(&asked, Ok(Answer::Code("ticket".into())), phone.window.now);
    assert_eq!(phone.view()["form"]["fields"][0]["name"], "code");
    assert!(phone.app.can_go_back());
    phone.typed("code", "123456");
    let steps = phone.act("submit", &[]);
    let Ask::Code { challenge, code } = only(&steps) else {
        panic!("not a code")
    };
    assert_eq!((challenge.as_str(), code.as_str()), ("ticket", "123456"));
}

#[test]
fn the_desk_stays_shut_without_the_role_or_the_second_step() {
    for (role, two_step) in [("member", true), ("moderator", false), ("owner", false)] {
        let mut phone = Phone::new();
        let steps = phone.app.receive(
            &Ask::Who,
            Ok(Answer::Who(user(role, two_step))),
            phone.window.now,
        );
        assert!(asks(&steps).is_empty(), "{role} reads nothing");
        let view = phone.view();
        assert!(
            view["desk"].is_null() && view["door"].is_object(),
            "{role} {two_step}"
        );
    }
}

#[test]
fn only_the_owner_sees_the_owners_pages_and_the_network_box() {
    let count = |role: &str| {
        let mut phone = Phone::signed_in(role);
        phone.press(json!({ "do": "menu", "menu": "more" }));
        let pages = phone.view()["menu"]["items"].as_array().map_or(0, Vec::len);
        phone.press(ban());
        let boxes = phone.view()["form"]["fields"]
            .as_array()
            .is_some_and(|all| all.iter().any(|field| field["name"] == "network"));
        (pages, boxes)
    };
    let (owner, moderator) = (count("owner"), count("moderator"));
    assert!(owner.0 > moderator.0, "{owner:?} {moderator:?}");
    assert_eq!((owner.1, moderator.1), (true, false));
}

#[test]
fn a_ban_goes_out_once_with_its_end() {
    let mut phone = Phone::signed_in("owner");
    phone.press(ban());
    assert_eq!(phone.view()["form"]["ready"], false);
    phone.typed("reason", "too many socks");
    phone.act("choose", &["hours".into(), "24".into()]);
    let steps = phone.act("submit", &[]);
    let call = sent(&steps);
    assert_eq!(
        (&call["method"], &call["path"]),
        (&json!("POST"), &json!("/api/admin/users/7/bans"))
    );
    assert_eq!(
        call["body"],
        json!({ "reason": "too many socks", "expiresAt": window().now.as_second() + 86_400 })
    );
    assert!(
        phone.act("submit", &[]).is_empty(),
        "a second tap sends nothing"
    );

    let asked = only(&steps).clone();
    let after = phone
        .app
        .receive(&asked, Ok(Answer::Sent(json!({}))), phone.window.now);
    assert!(
        matches!(only(&after), Ask::Page { .. }),
        "the page is read again"
    );
    let view = phone.view();
    assert!(view["form"].is_null());
    assert_eq!(view["notice"]["bad"], false);
}

#[test]
fn a_refused_change_keeps_what_was_typed() {
    let mut phone = Phone::signed_in("owner");
    phone.press(ban());
    phone.typed("reason", "too many socks");
    let steps = phone.act("submit", &[]);
    let trouble = Trouble {
        status: 403,
        text: "that's an owner.".into(),
        ..Trouble::default()
    };
    phone
        .app
        .receive(&only(&steps).clone(), Err(trouble), phone.window.now);
    let form = &phone.view()["form"];
    assert_eq!(
        (
            &form["trouble"],
            &form["fields"][0]["value"],
            &form["ready"]
        ),
        (
            &json!("that's an owner."),
            &json!("too many socks"),
            &json!(true)
        )
    );
}

#[test]
fn a_lost_session_leaves_nothing_of_the_desk() {
    let mut phone = Phone::signed_in("owner");
    let steps = phone.press(json!({ "do": "root", "slug": "cases" }));
    let trouble = Trouble {
        status: 401,
        text: "sign in again.".into(),
        ..Trouble::default()
    };
    phone
        .app
        .receive(&only(&steps).clone(), Err(trouble), phone.window.now);
    let view = phone.view();
    assert!(view["desk"].is_null() && view["menu"].is_null());
    assert_eq!(view["form"]["trouble"], "sign in again.");
}

fn session_over() -> Trouble {
    Trouble {
        status: 401,
        text: "sign in again.".into(),
        ..Trouble::default()
    }
}

#[test]
fn a_second_lost_answer_keeps_the_name_being_typed() {
    let mut phone = Phone::signed_in("owner");
    let old = phone.press(json!({ "do": "root", "slug": "cases" }));
    let new = phone.press(json!({ "do": "root", "slug": "bans" }));
    let now = phone.window.now;
    phone
        .app
        .receive(&only(&new).clone(), Err(session_over()), now);
    phone.typed("name", "wempo");
    phone
        .app
        .receive(&only(&old).clone(), Err(session_over()), now);
    assert_eq!(phone.view()["form"]["fields"][0]["value"], "wempo");
}

#[test]
fn an_answer_from_the_last_session_does_not_end_the_new_one() {
    let mut phone = Phone::signed_in("owner");
    let old = phone.press(json!({ "do": "root", "slug": "cases" }));
    let now = phone.window.now;
    phone.app.receive(&Ask::SignOut, Ok(Answer::SignedOut), now);
    phone
        .app
        .receive(&Ask::Who, Ok(Answer::Who(user("owner", true))), now);
    phone
        .app
        .receive(&only(&old).clone(), Err(session_over()), now);
    assert!(phone.view()["desk"].is_object());
}

#[test]
fn a_code_that_worked_is_a_second_step() {
    let mut phone = Phone::new();
    let ask = Ask::Code {
        challenge: "c1".into(),
        code: "123456".into(),
    };
    // The short member of the sign-in's own answer, when nothing came after it.
    let short = json!({ "id": 1, "username": "wempo", "role": "owner" });
    phone
        .app
        .receive(&ask, Ok(Answer::Who(short)), phone.window.now);
    assert!(phone.view()["desk"].is_object());
}

#[test]
fn a_late_answer_does_not_land_on_another_page() {
    let mut phone = Phone::signed_in("owner");
    let old = phone.press(json!({ "do": "root", "slug": "cases" }));
    phone.press(json!({ "do": "root", "slug": "bans" }));
    phone.fill(&old, &json!({ "cases": [] }));
    let desk = &phone.view()["desk"];
    assert!(desk["body"].is_null() && desk["loading"] == true);
}

#[test]
fn hiding_many_posts_asks_first() {
    let mut phone = Phone::signed_in("owner");
    phone.press(
        json!({ "do": "form", "form": { "kind": "hideRecent", "id": 7, "name": "loudlemur" } }),
    );
    phone.typed("count", "51");
    assert!(phone.act("submit", &[]).is_empty());
    assert!(phone.view()["form"]["trouble"].is_string());
    phone.typed("count", "3");
    assert!(
        phone.act("submit", &[]).is_empty(),
        "the question comes first"
    );
    let steps = phone.act("submit", &[]);
    assert_eq!(sent(&steps)["body"], json!({ "count": 3 }));
}

#[test]
fn another_forum_never_gets_the_old_session() {
    let mut phone = Phone::new();
    phone
        .app
        .receive(&Ask::Who, Ok(Answer::Who(Value::Null)), phone.window.now);
    phone.press(json!({ "do": "form", "form": { "kind": "address", "origin": HOME } }));
    phone.typed("address", "http://someone.example");
    assert!(phone.act("submit", &[]).is_empty(), "only over https");
    phone.typed("address", "https://someone.example/hello");
    let steps = phone.act("submit", &[]);
    assert!(matches!(&steps[0], Step::Move(origin) if origin == "https://someone.example"));
    assert_eq!(
        phone.app.kept().origin.as_deref(),
        Some("https://someone.example")
    );
}

#[test]
fn the_back_button_closes_what_is_in_front() {
    let mut phone = Phone::signed_in("owner");
    assert!(!phone.app.can_go_back());
    phone.press(json!({ "do": "go", "place": { "at": "member", "id": 7, "name": "loudlemur" } }));
    phone.press(ban());
    phone.act("back", &[]);
    assert!(phone.view()["form"].is_null());
    assert_eq!(phone.view()["desk"]["deep"], true);
    phone.act("back", &[]);
    assert_eq!(phone.view()["desk"]["deep"], false);
}
