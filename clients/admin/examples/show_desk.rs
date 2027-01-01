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

//! cargo run -p wempos-forum-admin --example show_desk: the desk in a few
//! states, as JSON for the pictures in the tests. Everybody in it is made up.

use serde_json::{json, Map, Value};
use wempos_forum_admin::{Answer, App, Ask, Kept, Step, Window};
use wempos_forum_core::site::Site;

const PAGE: &str = "<meta name=\"site-name\" content=\"Wempo&#39;s Forum\"><meta name=\"site-modules-on\" content=\"must-approve-users,approve-post-count,discourse-assign,watched-words,user-silence\"><meta name=\"site-modules-off\" content=\"\">";

fn forum(path: &str) -> Value {
    let post = |id: i64, name: &str, body: &str| json!({ "id": id, "body": body, "author": { "id": id + 100, "username": name } });
    let report = |id: i64, by: &str, why: &str, claim: Value, post: Value| json!({ "id": id, "reporter": { "username": by }, "reason": why, "claiming": "optional", "claim": claim, "post": post });
    match path {
        "/api/admin/reports" => json!({ "reports": [
            report(31, "fernpixel", "it's the same link in four posts", Value::Null, post(812, "bargainbeetle", "BEST socks on the whole internet!! click my page for socks")),
            report(30, "mossy_max", "wrong board, belongs in game dev", json!({ "username": "wempo" }), post(806, "tinytoad", "how do i make my slime jump higher? it only does a tiny hop")),
        ] }),
        "/api/admin/profile-reports" => json!({ "profileReports": [
            { "id": 4, "profileUsername": "bargainbeetle", "profileUserId": 912, "reporter": "fernpixel", "reason": "the whole bio is a sock ad" },
        ] }),
        "/api/admin/appeals" => json!({ "appeals": [
            { "id": 7, "username": "loudlemur", "kind": "ban", "status": "pending", "createdAt": "2026-12-30T18:20:00Z", "banReason": "posted the same meme 40 times", "body": "sorry about the meme. i got excited. it won't happen again" },
        ] }),
        "/api/admin/attachments" => json!({ "attachments": [] }),
        "/api/admin/avatars" => json!({ "avatars": [] }),
        "/api/admin/gifs" => json!({ "gifs": [] }),
        "/api/admin/emoji" => json!({ "emoji": [] }),
        "/api/admin/css" => json!({ "cssSubmissions": [] }),
        "/api/admin/hidden" => json!({ "hidden": [
            { "id": 790, "threadId": 790, "author": { "username": "bargainbeetle" }, "body": "socks socks socks", "visibility": "hidden", "createdAt": "2026-12-30T09:00:00Z", "autoModReason": "too many posts in a row" },
        ] }),
        "/api/admin/users/912/recent-posts" => json!({
            "member": { "id": 912, "username": "bargainbeetle", "role": "member" }, "publicCount": 3, "activeBan": false,
            "posts": [
                { "id": 812, "threadId": 812, "body": "BEST socks on the whole internet!! click my page for socks", "createdAt": "2026-12-30T21:12:00Z", "hidden": false },
                { "id": 790, "threadId": 790, "body": "socks socks socks", "createdAt": "2026-12-30T09:00:00Z", "hidden": true },
            ],
        }),
        "/api/admin/members/912/notes" => {
            json!({ "member": { "id": 912, "username": "bargainbeetle" }, "notes": [
            { "id": 1, "author": { "username": "mossy_max" }, "body": "asked nicely about the sock links once already", "createdAt": "2026-12-29T15:00:00Z" },
        ] })
        }
        "/api/admin/cases?status=pending_review" => json!({ "cases": [
            { "id": "K7Q2", "user": { "id": 912, "username": "bargainbeetle" }, "status": "pending_review", "outcome": "ban", "suggestedHours": 72, "infractions": [{ "reason": "advertising" }] },
        ] }),
        "/api/admin/case-events" => json!({ "events": [
            { "createdAt": "2026-12-30T21:30:00Z", "actor": "AutoMod", "action": "open", "caseId": "K7Q2", "target": "bargainbeetle", "reason": "advertising" },
        ] }),
        _ => json!({}),
    }
}

struct Phone {
    app: App,
    window: Window,
}

impl Phone {
    fn new(language: &str) -> Self {
        let window = Window {
            now: "2026-12-31T01:40:00Z".parse().expect("a time"),
            dark: false,
        };
        Self {
            app: App::new(Kept::default(), vec![language.to_owned()]),
            window,
        }
    }

    /// Does what comes back, with the made-up forum above.
    fn run(&mut self, steps: Vec<Step>, user: &Value) {
        let mut steps = steps;
        while let Some(step) = steps.pop() {
            let Step::Ask(ask) = step else { continue };
            let answer = match &ask {
                Ask::Site => Answer::Site(Site::read(PAGE)),
                Ask::Who => Answer::Who(user.clone()),
                Ask::Page { reads, .. } => {
                    Answer::Page(reads.iter().map(|read| forum(&read.path)).collect())
                }
                _ => Answer::Sent(json!({})),
            };
            steps.extend(self.app.receive(&ask, Ok(answer), self.window.now));
        }
    }

    fn press(&mut self, press: Value) {
        let steps = self.app.act("press", &[press], &self.window);
        self.run(steps, &Value::Null);
    }

    fn signed_in(language: &str) -> Self {
        let mut phone = Self::new(language);
        let steps = phone.app.start();
        phone.run(
            steps,
            &json!({ "id": 1, "username": "wempo", "role": "owner", "totpEnabled": true }),
        );
        phone
    }

    fn view(&self) -> Value {
        self.app.view(&self.window)
    }
}

fn main() {
    let member = json!({ "at": "member", "id": 912, "name": "bargainbeetle" });
    let mut states = Map::new();
    let mut door = Phone::new("en");
    let steps = door.app.start();
    door.run(steps, &Value::Null);
    states.insert("door".into(), door.view());
    let show = |language: &str, presses: &[Value]| {
        let mut phone = Phone::signed_in(language);
        for press in presses {
            phone.press(press.clone());
        }
        phone.view()
    };
    let root = |slug: &str| json!({ "do": "root", "slug": slug });
    let to = json!({ "do": "go", "place": member });
    states.insert("overview".into(), show("en", &[]));
    states.insert("reports".into(), show("en", &[root("reports")]));
    states.insert("arabic".into(), show("ar", &[root("reports")]));
    states.insert(
        "appeals".into(),
        show(
            "en",
            &[json!({ "do": "go", "place": { "at": "section", "slug": "appeals", "view": null } })],
        ),
    );
    states.insert("member".into(), show("en", std::slice::from_ref(&to)));
    states.insert("ban".into(), show("en", &[to, json!({ "do": "form", "form": { "kind": "ban", "id": 912, "name": "bargainbeetle" } })]));
    states.insert("cases".into(), show("en", &[root("cases")]));
    states.insert(
        "case".into(),
        show(
            "en",
            &[
                root("cases"),
                json!({ "do": "form", "form": { "kind": "openCase", "name": "bargainbeetle" } }),
            ],
        ),
    );
    states.insert(
        "more".into(),
        show("en", &[json!({ "do": "menu", "menu": "more" })]),
    );
    println!(
        "{}",
        serde_json::to_string_pretty(&states).expect("plain values")
    );
}
