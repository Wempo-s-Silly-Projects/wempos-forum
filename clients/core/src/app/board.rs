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

//! What stands on top of a board: the pictures of show & tell, what the member
//! hears about from this board, and what to post when there isn't much yet.
//! `category` in `public/js/read/feed.js`, `public/js/members/showcase.js`.

use serde_json::{json, Map, Value};

use super::{Answer, App, Ask, Step, Window, TEAM_BOARDS};
use crate::error::ForumError;
use crate::feed::Status;
use crate::member::Change;
use crate::text::{mask_spoilers, masked_excerpt};

const GALLERY: &str = "showcase";
const NORMAL: &str = "normal";
/// How much a member hears, in the order of the website.
const LEVELS: [(&str, &str); 4] = [
    (NORMAL, "boardWatch.normal"),
    ("first", "boardWatch.first"),
    ("watch", "boardWatch.watch"),
    ("mute", "boardWatch.mute"),
];
const TITLE: usize = 120;
/// Fewer posts than this and there are ideas for one.
const QUIET: usize = 5;
const DAY_MS: i64 = 86_400_000;
const IDEAS: [(&str, [&str; 3]); 4] = [
    (
        "showcase",
        [
            "quietBoard.showcase1",
            "quietBoard.showcase2",
            "quietBoard.showcase3",
        ],
    ),
    (
        "suggestions",
        [
            "quietBoard.suggestions1",
            "quietBoard.suggestions2",
            "quietBoard.suggestions3",
        ],
    ),
    (
        "game-dev",
        [
            "quietBoard.gameDev1",
            "quietBoard.gameDev2",
            "quietBoard.gameDev3",
        ],
    ),
    (
        "help",
        ["quietBoard.help1", "quietBoard.help2", "quietBoard.help3"],
    ),
];

#[derive(Default)]
pub(super) struct Boards {
    /// Which board has which level. None: the forum didn't say yet.
    levels: Option<Map<String, Value>>,
    /// Picked since the levels were asked for, so an answer that's late can't
    /// put the old ones back.
    picked: Map<String, Value>,
    /// The levels to pick from are on the screen.
    open: bool,
    /// The board and the level that are on their way.
    saving: Option<(String, &'static str)>,
    said: Option<&'static str>,
    /// The newest pictures of show & tell.
    gallery: Gallery,
}

#[derive(Default)]
enum Gallery {
    #[default]
    Loading,
    Ready(Vec<Value>),
    Failed,
}

impl App {
    fn watches(&self) -> bool {
        self.me.is_some()
            && self.site.opted_in("category-notification-levels")
            && self.server().has("PUT /api/board-watch")
    }

    fn has_gallery(&self) -> bool {
        self.feed.board.as_deref() == Some(GALLERY)
            && self.server().has("GET /api/traditions/showcase")
    }

    /// What goes along with the posts of the board that's open.
    pub(super) fn ask_about_board(&mut self) -> Vec<Step> {
        self.board.open = false;
        self.board.said = None;
        if self.feed.board.is_none() {
            return vec![];
        }
        let mut steps = vec![];
        if self.watches() {
            self.board.picked.clear();
            steps.push(Step::Ask(Ask::Watching));
        }
        if self.has_gallery() {
            if matches!(self.board.gallery, Gallery::Failed) {
                self.board.gallery = Gallery::Loading;
            }
            steps.push(Step::Ask(Ask::Showcase));
        }
        steps
    }

    pub(super) fn receive_watching(&mut self, answer: Result<Answer, ForumError>) {
        match answer {
            Ok(Answer::Board(found)) => {
                let mut levels = found["levels"].as_object().cloned().unwrap_or_default();
                levels.extend(self.board.picked.clone());
                self.board.levels = Some(levels);
            }
            // Without the level there's nothing to change.
            _ => {
                self.board.levels = None;
                self.board.said = Some("boardWatch.failed");
            }
        }
    }

    pub(super) fn receive_showcase(&mut self, answer: Result<Answer, ForumError>) {
        self.board.gallery = match (answer, &self.board.gallery) {
            (Ok(Answer::Board(found)), _) => {
                Gallery::Ready(found["items"].as_array().cloned().unwrap_or_default())
            }
            // The ones from before are better than none.
            (_, Gallery::Ready(_)) => return,
            _ => Gallery::Failed,
        };
    }

    pub(super) fn act_on_board(&mut self, name: &str, first: &Value) -> Option<Vec<Step>> {
        match name {
            "openWatching" => {
                self.board.open = !self.board.open;
                self.board.said = None;
                Some(vec![])
            }
            "watchBoard" => {
                let picked = LEVELS.iter().find(|(level, _)| first == level);
                let board = self.feed.board.clone();
                let ready = self.watches() && self.board.saving.is_none();
                let (Some((level, _)), Some(board), true) = (picked, board, ready) else {
                    return Some(vec![]);
                };
                self.board.saving = Some((board.clone(), level));
                self.board.said = None;
                let change = Change::WatchBoard { board, level };
                Some(vec![Step::Ask(Ask::Change(change))])
            }
            _ => None,
        }
    }

    pub(super) fn board_watched(&mut self, board: &str, level: &str, worked: bool) -> Vec<Step> {
        self.board.saving = None;
        let is_here = self.feed.board.as_deref() == Some(board);
        if worked {
            if let Some(levels) = &mut self.board.levels {
                levels.insert(board.to_owned(), level.into());
            }
            self.board.picked.insert(board.to_owned(), level.into());
            self.board.open &= !is_here;
        }
        let said = if worked {
            "boardWatch.saved"
        } else {
            "boardWatch.failed"
        };
        self.board.said = is_here.then_some(said);
        vec![]
    }

    fn show_watching(&self, board: &str) -> Value {
        let say = |key: &str| self.words.fill(key, &[]);
        let said = self.board.said.map(say);
        let Some(levels) = &self.board.levels else {
            return json!({ "level": null, "said": said, "open": false });
        };
        let saved = levels.get(board).and_then(Value::as_str).unwrap_or(NORMAL);
        let picked = match &self.board.saving {
            Some((on, level)) if on == board => level,
            _ => saved,
        };
        let known = LEVELS.iter().find(|(level, _)| *level == picked);
        let (picked, name) = *known.unwrap_or(&LEVELS[0]);
        let choices: Vec<Value> = LEVELS
            .iter()
            .map(|(level, name)| json!({ "id": level, "label": say(name), "picked": *level == picked }))
            .collect();
        json!({
            "level": picked,
            "name": say(name),
            "open": self.board.open,
            "busy": self.board.saving.is_some(),
            "said": said,
            "choices": choices,
        })
    }

    fn show_gallery(&self) -> Value {
        let (status, items) = match &self.board.gallery {
            Gallery::Loading => ("loading", &[][..]),
            Gallery::Ready(items) => ("ready", &items[..]),
            Gallery::Failed => ("failed", &[][..]),
        };
        let items = items.iter().filter_map(|item| {
            let post = item["id"].as_i64()?;
            let image = item["image"]["id"].as_str()?;
            let version = item["image"]["version"].as_str().unwrap_or_default();
            let known = |text: &str| {
                text.bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b"-_.".contains(&byte))
            };
            if !known(image) || !known(version) {
                return None;
            }
            let body = mask_spoilers(item["body"].as_str().unwrap_or_default());
            let line: Vec<&str> = body.split_whitespace().collect();
            let title = masked_excerpt(&line.join(" "), TITLE);
            Some(json!({
                "href": format!("/posts/{post}"),
                "src": format!("/api/attachments/{image}?v={version}"),
                "about": self.words.fill("traditions.galleryAlt", &[("title", &title)]),
                "title": title,
                "author": item["authorName"],
            }))
        });
        json!({ "status": status, "items": items.collect::<Vec<_>>() })
    }

    /// Two of them; other ones tomorrow.
    fn ideas(&self, board: &str, window: &Window) -> Option<Vec<String>> {
        let few = self.feed.posts.len() < QUIET && matches!(self.feed.status, Status::Ready);
        let may = self.me.is_some() && !TEAM_BOARDS.contains(&board) && !self.feed.newest;
        let (_, ideas) = IDEAS
            .iter()
            .find(|(known, _)| *known == board && few && may)?;
        let today = window.now.as_millisecond().div_euclid(DAY_MS) as usize;
        let say = |step| self.words.fill(ideas[(today + step) % ideas.len()], &[]);
        Some(vec![say(0), say(1)])
    }

    pub(super) fn show_board(&self, window: &Window) -> (&'static str, Value) {
        let Some(board) = self.feed.board.as_deref() else {
            return ("onBoard", Value::Null);
        };
        let shown = json!({
            "watching": self.watches().then(|| self.show_watching(board)),
            "gallery": self.has_gallery().then(|| self.show_gallery()),
            "ideas": self.ideas(board, window),
        });
        ("onBoard", shown)
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{act, app, member, WINDOW};
    use super::*;
    use crate::feed::FeedPage;
    use crate::site::Site;

    fn on(board: &str, signed_in: bool) -> (App, Vec<Step>) {
        let mut app = app();
        let page = "<meta name=\"app-build\" content=\"5.3XTENDED@1\"><meta name=\"site-modules-off\" content=\"\">\
             <meta name=\"site-modules-on\" content=\"category-notification-levels\">";
        app.receive(&Ask::Site, Ok(Answer::Site(Site::read(page))));
        if signed_in {
            member(&mut app);
        }
        let steps = act(&mut app, "openBoard", json!([board]));
        (app, steps)
    }

    fn shown(app: &App) -> Value {
        app.view(&WINDOW)["onBoard"].clone()
    }

    #[test]
    fn a_member_picks_what_to_hear_about_a_board() {
        let (mut app, steps) = on("help", true);
        assert!(
            steps.contains(&Step::Ask(Ask::Watching)) && !steps.contains(&Step::Ask(Ask::Showcase))
        );
        assert_eq!(
            shown(&app)["watching"]["level"],
            Value::Null,
            "nobody said yet"
        );
        let levels = json!({ "signedIn": true, "levels": { "general": "mute" } });
        app.receive(&Ask::Watching, Ok(Answer::Board(levels)));
        assert_eq!(shown(&app)["watching"]["level"], "normal");
        act(&mut app, "openWatching", json!([]));
        let steps = act(&mut app, "watchBoard", json!(["watch"]));
        let change = Change::WatchBoard {
            board: "help".into(),
            level: "watch",
        };
        assert_eq!(steps, [Step::Ask(Ask::Change(change.clone()))]);
        assert_eq!(
            act(&mut app, "watchBoard", json!(["mute"])),
            [],
            "one at a time"
        );
        assert_eq!(shown(&app)["watching"]["level"], "watch");
        app.receive(
            &Ask::Change(change.clone()),
            Err(ForumError::Http(400, "no".into())),
        );
        let after = shown(&app)["watching"].clone();
        assert_eq!(
            (&after["level"], &after["open"]),
            (&json!("normal"), &json!(true))
        );
        assert!(after["said"]
            .as_str()
            .is_some_and(|said| said.contains("try again")));
        act(&mut app, "watchBoard", json!(["watch"]));
        app.receive(
            &Ask::Change(change),
            Ok(Answer::Changed(json!({ "ok": true }))),
        );
        let after = shown(&app)["watching"].clone();
        assert_eq!(
            (&after["level"], &after["open"]),
            (&json!("watch"), &json!(false))
        );
        act(&mut app, "openBoard", json!(["general"]));
        assert_eq!(shown(&app)["watching"]["level"], "mute");
        assert_eq!(act(&mut app, "watchBoard", json!(["loud"])), []);
    }

    #[test]
    fn a_late_or_strange_answer_changes_nothing() {
        let (mut app, _) = on("help", true);
        for strange in [
            json!([]),
            json!("no"),
            json!(null),
            json!({ "levels": [1], "items": 5 }),
        ] {
            app.receive(&Ask::Watching, Ok(Answer::Board(strange.clone())));
            app.receive(&Ask::Showcase, Ok(Answer::Board(strange)));
        }
        app.board_watched("help", "mute", true);
        let old = json!({ "levels": { "help": "first" } });
        app.receive(&Ask::Watching, Ok(Answer::Board(old)));
        assert_eq!(app.show_watching("help")["level"], "mute");
    }

    #[test]
    fn a_guest_only_sees_the_pictures() {
        let (mut app, steps) = on("showcase", false);
        assert!(
            steps.contains(&Step::Ask(Ask::Showcase)) && !steps.contains(&Step::Ask(Ask::Watching))
        );
        assert_eq!(shown(&app)["gallery"]["status"], "loading");
        assert_eq!(act(&mut app, "watchBoard", json!(["mute"])), []);
        app.receive(&Ask::Showcase, Err(ForumError::Json("no".into())));
        assert_eq!(shown(&app)["gallery"]["status"], "failed");
        let image = |id: &str| json!({ "id": id, "version": "a1", "mime": "image/png" });
        let items = json!({ "items": [
            { "id": 7, "body": "my duck\n||in a hat||", "authorName": "moss", "image": image("12-ab") },
            { "id": 8, "body": "", "authorName": "moss", "image": image("../../me") },
        ] });
        app.receive(&Ask::Showcase, Ok(Answer::Board(items)));
        let gallery = shown(&app)["gallery"].clone();
        let only = gallery["items"].as_array().map(Vec::as_slice);
        assert!(
            matches!(only, Some([one]) if one["src"] == "/api/attachments/12-ab?v=a1"
            && one["href"] == "/posts/7" && one["title"] == "my duck \u{2592}\u{2592}\u{2592}")
        );
        app.receive(&Ask::Showcase, Err(ForumError::Json("no".into())));
        assert_eq!(
            shown(&app)["gallery"]["status"],
            "ready",
            "the old ones stay"
        );
    }

    #[test]
    fn a_quiet_board_has_two_ideas() {
        let (mut app, steps) = on("help", true);
        assert_eq!(shown(&app)["ideas"], Value::Null, "still loading");
        let ask = steps.into_iter().find_map(|step| match step {
            Step::Ask(ask @ Ask::Posts(_)) => Some(ask),
            _ => None,
        });
        let page = FeedPage {
            posts: vec![],
            next_before: None,
        };
        app.receive(&ask.expect("asks for posts"), Ok(Answer::Posts(page)));
        assert_eq!(shown(&app)["ideas"].as_array().map(Vec::len), Some(2));
        let (app, _) = on("general", true);
        assert_eq!(shown(&app)["ideas"], Value::Null);
    }
}
