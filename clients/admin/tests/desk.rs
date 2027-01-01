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

    /// The forum says how people sign in there.
    fn door(&mut self, browser: bool) {
        self.app
            .receive(&Ask::Door, Ok(Answer::Door(browser)), self.window.now);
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
    phone.door(false);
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
    phone.door(false);
    let view = phone.view();
    assert!(view["desk"].is_null() && view["menu"].is_null());
    assert_eq!(view["notice"]["text"], "sign in again.");
    assert_eq!(view["form"]["fields"][0]["name"], "name");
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
    phone.door(false);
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

fn at_the_browser_door() -> Phone {
    let mut phone = Phone::new();
    phone.app = phone.app.on_device("Moss's phone".into());
    let steps = phone
        .app
        .receive(&Ask::Who, Ok(Answer::Who(Value::Null)), phone.window.now);
    assert!(only(&steps) == &Ask::Door);
    assert!(phone.view()["form"].is_null(), "no door before it's known");
    phone.door(true);
    phone
}

/// Presses the button; what the browser would come back with.
fn to_browser(phone: &mut Phone) -> String {
    let steps = phone.act("submit", &[]);
    let [Step::Browse(page)] = steps.as_slice() else {
        panic!("the browser opens")
    };
    let query: std::collections::HashMap<_, _> = page.query_pairs().into_owned().collect();
    assert_eq!(page.path(), "/app-signin");
    assert_eq!(
        [&query["app"], &query["desk"], &query["device"]],
        ["admin", "1", "Moss's phone"]
    );
    format!("wempos-forum-admin://app-signin?state={}", query["state"])
}

#[test]
fn signs_in_through_the_browser() {
    let mut phone = at_the_browser_door();
    let form = &phone.view()["form"];
    assert_eq!(
        (&form["fields"], &form["away"]),
        (&json!([]), &json!(false))
    );
    let back = to_browser(&mut phone);
    let steps = phone.act("returned", &[format!("{back}&code=c1").into()]);
    let Ask::Redeem { code, .. } = only(&steps) else {
        panic!("the code gets traded")
    };
    assert_eq!(code, "c1");
    assert_eq!(phone.view()["form"]["ready"], false);
    let member = json!({ "id": 1, "username": "wempo", "role": "owner" });
    phone
        .app
        .receive(only(&steps), Ok(Answer::Who(member)), phone.window.now);
    assert!(phone.view()["desk"].is_object());
}

#[test]
fn links_that_are_not_the_answer_do_nothing() {
    let mut phone = at_the_browser_door();
    let first = to_browser(&mut phone);
    let second = to_browser(&mut phone);
    for link in [
        "wempos-forum-admin://app-signin?code=c1",
        "wempos-forum-admin://app-signin?code=c1&state=x",
        "nonsense",
        &format!("{first}&code=c1"),
    ] {
        assert!(phone.act("returned", &[link.into()]).is_empty(), "{link}");
    }
    assert!(phone
        .act("returned", &[format!("{second}&error=denied").into()])
        .is_empty());
    let late = phone.act("returned", &[format!("{second}&code=c1").into()]);
    assert!(late.is_empty(), "no is no");

    let mut inside = Phone::signed_in("owner");
    let link = "wempos-forum-admin://app-signin?code=c1&state=x";
    assert!(inside.act("returned", &[link.into()]).is_empty());
    assert!(inside.view()["desk"].is_object() && inside.view()["notice"].is_null());
}

#[test]
fn an_answer_to_a_lost_try_waits_until_it_is_known_who_is_here() {
    let answer = "wempos-forum-admin://app-signin?code=c1&state=x";
    let who = |phone: &mut Phone, user: Value| {
        let now = phone.window.now;
        phone.app.receive(&Ask::Who, Ok(Answer::Who(user)), now);
    };

    // The phone ended the app while the browser was open.
    let mut phone = Phone::new();
    assert!(phone.act("returned", &[answer.into()]).is_empty());
    assert!(phone.view()["notice"].is_null(), "somebody may be here");
    who(&mut phone, Value::Null);
    phone.door(true);
    assert_eq!(phone.view()["notice"]["bad"], true);

    // Somebody was signed in all along, and signs out later.
    let mut phone = Phone::new();
    phone.act("returned", &[answer.into()]);
    who(&mut phone, user("owner", true));
    assert!(phone.view()["notice"].is_null());
    let now = phone.window.now;
    phone.app.receive(&Ask::SignOut, Ok(Answer::SignedOut), now);
    phone.door(true);
    assert!(phone.view()["notice"].is_null(), "that was long ago");

    // Any page can open the app with some address.
    let mut phone = at_the_browser_door();
    for odd in [
        "wempos-forum-admin://app-signin",
        "https://elsewhere.example/?code=1&state=2",
    ] {
        phone.act("returned", &[odd.into()]);
        assert!(phone.view()["notice"].is_null(), "{odd}");
    }

    // The same answer twice, while the first is being traded.
    let back = to_browser(&mut phone);
    let back = format!("{back}&code=c1");
    assert_eq!(phone.act("returned", &[back.clone().into()]).len(), 1);
    assert!(phone.act("returned", &[back.into()]).is_empty());
    assert!(phone.view()["notice"].is_null());
}

#[test]
fn a_used_up_code_says_so_and_the_button_works_again() {
    let mut phone = at_the_browser_door();
    let back = to_browser(&mut phone);
    let steps = phone.act("returned", &[format!("{back}&code=c1").into()]);
    let gone = Trouble {
        status: 400,
        text: "that code is used up.".into(),
        ..Trouble::default()
    };
    phone.app.receive(only(&steps), Err(gone), phone.window.now);
    assert_eq!(phone.view()["form"]["trouble"], "that code is used up.");
    to_browser(&mut phone);
}

/// What the button to make a member an admin does, on that member's page.
fn promote_button(owner: Value) -> Value {
    let mut phone = Phone::new();
    let now = phone.window.now;
    let steps = phone.app.receive(&Ask::Who, Ok(Answer::Who(owner)), now);
    phone.fill(&steps, &json!({}));
    let member = json!({ "at": "member", "id": 7, "name": "loud lemur" });
    let steps = phone.press(json!({ "do": "go", "place": member }));
    phone.fill(&steps, &json!({ "member": { "role": "member" } }));
    let view = phone.view();
    let buttons = view["desk"]["body"]["groups"][0]["cards"][0]["buttons"].as_array();
    let mut buttons = buttons.expect("the member's card").iter();
    let found = buttons.find(|button| button["text"] == "promote to admin");
    found.expect("an owner sees it")["press"].clone()
}

#[test]
fn a_session_from_the_browser_makes_admins_on_the_website() {
    let mut owner = user("owner", true);
    assert_eq!(promote_button(owner.clone())["do"], "form");
    owner["app"] = json!({ "id": "a1", "desk": true });
    assert_eq!(
        promote_button(owner),
        json!({ "do": "web", "path": "/users/loud%20lemur" })
    );
}

#[test]
fn a_captcha_after_the_session_ended_is_a_door() {
    let mut phone = Phone::signed_in("owner");
    let steps = phone.press(json!({ "do": "root", "slug": "cases" }));
    let wall = Trouble {
        status: 401,
        text: "captcha required".into(),
        ..Trouble::default()
    };
    phone.app.receive(only(&steps), Err(wall), phone.window.now);
    phone.door(true);
    let view = phone.view();
    assert_eq!(view["notice"]["text"], "you got signed out. sign in again.");
    assert_eq!(view["form"]["fields"], json!([]));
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
