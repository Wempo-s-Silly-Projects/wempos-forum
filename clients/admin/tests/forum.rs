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

//! Every page and every sheet against a real forum on this computer:
//!
//!     DESK_FORUM=http://localhost:8787 DESK_CODE=123456 cargo test -p wempos-forum-admin --test forum
//!
//! `node scripts/desk-test-forum.js` makes the people and posts it
//! needs and says the code. It changes a lot, so it only ever talks to
//! localhost. Without DESK_FORUM it does nothing.

use serde_json::{json, Value};
use wempos_forum_admin::{answer, App, Ask, Kept, Step, Window};
use wempos_forum_core::session::ForumClient;
use wempos_forum_core::Timestamp;

const MODULES: [&str; 10] = [
    "must-approve-users",
    "approve-post-count",
    "discourse-assign",
    "watched-words",
    "custom-sidebar-sections",
    "user-silence",
    "bulk-actions",
    "move-posts",
    "shared-drafts",
    "user-fields",
];

struct Desk {
    app: App,
    client: ForumClient,
    wrong: Vec<String>,
}

fn now() -> Window {
    Window {
        now: Timestamp::now(),
        dark: false,
    }
}

impl Desk {
    /// Does what comes back until nothing is left to ask.
    async fn run(&mut self, mut steps: Vec<Step>) {
        while let Some(step) = steps.pop() {
            let Step::Ask(ask) = step else { continue };
            let answer = answer(&self.client, &ask).await;
            if let (Err(trouble), false) = (&answer, matches!(ask, Ask::Who)) {
                self.wrong
                    .push(format!("{} {}", trouble.status, trouble.text));
            }
            steps.extend(self.app.receive(&ask, answer, now().now));
        }
    }

    async fn act(&mut self, name: &str, with: &[Value]) {
        let steps = self.app.act(name, with, &now());
        self.run(steps).await;
    }

    async fn press(&mut self, press: Value) {
        self.act("press", &[press]).await;
    }

    async fn section(&mut self, slug: &str) {
        self.press(json!({ "do": "root", "slug": slug })).await;
    }

    /// Opens a sheet, fills it in and sends it, with a yes to a question on the way.
    async fn form(&mut self, form: Value, fill: &[(&str, &str)]) {
        let before = self.wrong.len();
        self.press(json!({ "do": "form", "form": form })).await;
        for (name, value) in fill {
            let how = if *value == "on" { "flip" } else { "typed" };
            self.act(how, &[(*name).into(), (*value).into()]).await;
        }
        self.act("submit", &[]).await;
        let left = &self.app.view(&now())["form"];
        if left["fields"] == json!([]) {
            self.act("submit", &[]).await;
        }
        let view = self.app.view(&now());
        if !view["form"].is_null() && self.wrong.len() == before {
            self.wrong
                .push(format!("stayed open: {}", view["form"]["trouble"]));
        }
        if self.wrong.len() > before {
            let last = self.wrong.len() - 1;
            self.wrong[last] = format!("{form}: {}", self.wrong[last]);
            self.act("close", &[]).await;
        }
        println!(
            "{:<14} {}",
            form["kind"].as_str().unwrap_or_default(),
            view["notice"]["text"]
        );
    }

    /// The first button on the page whose press has `part` in it.
    fn button(&self, part: &str) -> Option<Value> {
        let view = self.app.view(&now());
        let groups = view["desk"]["body"]["groups"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        let cards = groups
            .iter()
            .flat_map(|group| group["cards"].as_array().cloned().unwrap_or_default());
        let mut presses = cards
            .flat_map(|card| card["buttons"].as_array().cloned().unwrap_or_default())
            .map(|button| button["press"].clone());
        presses.find(|press| press.to_string().contains(part))
    }

    async fn tap(&mut self, part: &str) {
        match self.button(part) {
            Some(press) => self.press(press).await,
            None => self.wrong.push(format!("no button with {part}")),
        }
        if self.app.view(&now())["form"]["fields"] == json!([]) {
            self.act("submit", &[]).await;
        }
        println!("{part:<30} {}", self.app.view(&now())["notice"]["text"]);
    }
}

#[tokio::test]
async fn every_page_and_sheet_works() {
    let Ok(origin) = std::env::var("DESK_FORUM") else {
        return;
    };
    assert!(
        origin.starts_with("http://localhost:"),
        "only ever on this computer"
    );
    let kept = Kept {
        origin: Some(origin.clone()),
        ..Kept::default()
    };
    let client = ForumClient::new(&origin).expect("an address");
    let mut desk = Desk {
        app: App::new(kept, vec!["en".into()]),
        client,
        wrong: vec![],
    };
    let steps = desk.app.start();
    desk.run(steps).await;
    for (name, value) in [("name", "deskowner"), ("password", "made-up-password-1")] {
        desk.act("typed", &[name.into(), value.into()]).await;
    }
    desk.act("submit", &[]).await;
    desk.act(
        "typed",
        &[
            "code".into(),
            std::env::var("DESK_CODE").expect("the code of now").into(),
        ],
    )
    .await;
    desk.act("submit", &[]).await;
    assert!(
        desk.app.view(&now())["desk"].is_object(),
        "{:?}",
        desk.wrong
    );
    for id in MODULES {
        let (status, said) = desk
            .client
            .call(
                &"PUT".parse().expect("a method"),
                "/api/admin/modules",
                Some(&json!({ "id": id, "enabled": true })),
            )
            .await
            .expect("answers");
        assert!(status < 300, "{id}: {status} {said}");
    }
    let steps = desk.app.start();
    desk.run(steps).await;
    desk.press(json!({ "do": "menu", "menu": "more" })).await;
    let menu = desk.app.view(&now())["menu"]["items"].clone();
    for item in menu.as_array().expect("a menu") {
        if item["press"]["do"] == "go" {
            let before = desk.wrong.len();
            desk.press(item["press"].clone()).await;
            let view = desk.app.view(&now());
            println!(
                "page {:<18} {} groups",
                view["desk"]["title"].as_str().unwrap_or_default(),
                view["desk"]["body"]["groups"]
                    .as_array()
                    .map_or(0, Vec::len)
            );
            if desk.wrong.len() > before || view["desk"]["body"].is_null() {
                desk.wrong.push(format!("page {}", item["text"]));
            }
        }
    }
    let beetle = json!({ "id": 3, "name": "bargainbeetle" });
    let about = |kind: &str| {
        let mut form = beetle.clone();
        form["kind"] = kind.into();
        form
    };
    desk.section("reports").await;
    desk.tap("/claim").await;
    desk.tap("/claim").await;
    desk.tap("/resolve").await;
    let stamp = Timestamp::now().as_second().to_string();
    desk.section("tags").await;
    desk.form(
        json!({ "kind": "newTag" }),
        &[
            ("slug", &format!("t{stamp}")),
            ("label", &format!("tag {stamp}")),
        ],
    )
    .await;
    desk.tap("/api/admin/tags/").await;
    desk.section("rules").await;
    desk.form(
        json!({ "kind": "rules" }),
        &[("rules", "be nice.\nno sock ads.")],
    )
    .await;
    desk.section("filter").await;
    desk.form(
        json!({ "kind": "filterAdd" }),
        &[("entries", &format!("sockword{stamp}"))],
    )
    .await;
    desk.form(json!({ "kind": "filterList" }), &[("words", "sockword")])
        .await;
    desk.section("watched-words").await;
    desk.form(
        json!({ "kind": "watchedWord" }),
        &[
            ("action", "replace"),
            ("word", "sokcs"),
            ("replacement", "socks"),
        ],
    )
    .await;
    desk.tap("/api/admin/watched-words").await;
    desk.section("sidebar-links").await;
    desk.form(
        json!({ "kind": "newLink" }),
        &[("label", "the rules"), ("href", "/rules")],
    )
    .await;
    desk.tap("/api/sidebar-links").await;
    desk.section("branding").await;
    desk.form(
        json!({ "kind": "branding" }),
        &[("tagline", "a made-up forum")],
    )
    .await;
    desk.form(json!({ "kind": "fools" }), &[("off", "on")])
        .await;
    desk.press(
        json!({ "do": "go", "place": { "at": "member", "id": 3, "name": "bargainbeetle" } }),
    )
    .await;
    desk.form(about("note"), &[("body", "a made-up note")])
        .await;
    desk.tap("/api/admin/members/3/notes/").await;
    desk.form(about("hideRecent"), &[("count", "1")]).await;
    desk.form(about("promote"), &[("reason", "helpful")]).await;
    desk.form(about("demote"), &[("reason", "just a test")])
        .await;
    desk.form(about("ban"), &[("reason", "socks"), ("network", "on")])
        .await;
    desk.form(about("unban"), &[("reason", "said sorry")]).await;
    desk.form(
        json!({ "kind": "bulkHide" }),
        &[("ids", "1, 2"), ("reason", "socks")],
    )
    .await;
    desk.section("hidden").await;
    desk.tap("/api/admin/posts/unhide").await;
    desk.form(json!({ "kind": "bulkRestore" }), &[("ids", "1 2")])
        .await;
    desk.form(
        json!({ "kind": "silence" }),
        &[
            ("name", "bargainbeetle"),
            ("hours", "1"),
            ("reason", "socks"),
        ],
    )
    .await;
    desk.section("silence").await;
    desk.tap("/api/admin/silence").await;
    desk.section("cases").await;
    desk.act(
        "press",
        &[json!({ "do": "form", "form": { "kind": "openCase", "name": "bargainbeetle" } })],
    )
    .await;
    desk.act("anotherReason", &[]).await;
    desk.act("close", &[]).await;
    desk.form(
        json!({ "kind": "openCase", "name": "bargainbeetle" }),
        &[
            ("outcome", "ban"),
            ("hours", "24"),
            ("why0", "advertising"),
            ("details0", "socks"),
            ("content0", "post:1"),
            ("seen", "no ads please"),
            ("own", "third time"),
            ("remove", "on"),
        ],
    )
    .await;
    let view = desk.app.view(&now());
    let id = view["notice"]["text"]
        .as_str()
        .unwrap_or_default()
        .split_whitespace()
        .find(|word| {
            word.len() >= 4
                && word
                    .chars()
                    .any(|letter| letter.is_ascii_digit() || letter.is_uppercase())
        })
        .unwrap_or_default()
        .trim_matches(|letter: char| !letter.is_alphanumeric())
        .to_owned();
    println!("case {id}: {}", view["desk"]["title"]);
    desk.form(
        json!({ "kind": "caseNotes", "id": id, "seen": "no ads please", "own": "third time" }),
        &[("own", "changed")],
    )
    .await;
    desk.form(
        json!({ "kind": "amendCase", "id": id, "outcome": "ban" }),
        &[("outcome", "warning"), ("reason", "first real one")],
    )
    .await;
    desk.form(
        json!({ "kind": "overturnCase", "id": id }),
        &[("reason", "was a test")],
    )
    .await;
    for place in [
        json!({ "at": "history", "name": "bargainbeetle" }),
        json!({ "at": "found", "name": "fern" }),
    ] {
        desk.press(json!({ "do": "go", "place": place })).await;
        println!(
            "{}",
            desk.app.view(&now())["desk"]["body"]["groups"]
                .to_string()
                .chars()
                .take(300)
                .collect::<String>()
        );
    }
    desk.press(json!({ "do": "signOut" })).await;
    assert!(desk.app.view(&now())["door"].is_object());
    assert!(desk.wrong.is_empty(), "\n{}", desk.wrong.join("\n"));
}
