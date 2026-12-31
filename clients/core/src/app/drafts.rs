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

//! What's written and not sent, on this device and on the forum, so it's on
//! the member's other devices too: `public/js/write/drafts.js`. The text itself
//! is in `Place::drafts`; here is when it was written and where it goes.

use std::collections::{HashMap, HashSet};

use jiff::Timestamp;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{AboutSite, Answer, App, Ask, Asking, Page, Step, NEW, REPLY};
use crate::error::ForumError;

/// When a text was last changed, and what the forum calls its box.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Written {
    /// In milliseconds. By the forum's clock once it's there.
    pub at: i64,
    pub key: String,
    /// The forum's copy we know of is from then.
    #[serde(default)]
    pub saved: Option<i64>,
    /// It was sent or thrown away then, and the forum doesn't know that yet.
    #[serde(default)]
    pub over: bool,
}

/// What to do with the forum's copy.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Copy {
    /// As long as nobody typed since this turn.
    Read(u64),
    Save(String),
    Forget,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Draft {
    /// The name of its box here, and on the forum.
    pub name: String,
    pub key: String,
    pub copy: Copy,
    /// Whose it is.
    pub member: i64,
}

impl Draft {
    /// A key has no signs in it that mean something in an address, except ":".
    pub fn path(&self) -> String {
        format!("/api/drafts/{}", self.key)
    }
}

#[derive(Default)]
pub(super) struct Drafts {
    /// How often each box was typed in.
    turns: HashMap<String, u64>,
    /// The boxes somebody is typing in.
    typing: HashSet<String>,
    /// Texts that were there from before, and when that was.
    brought: HashMap<String, String>,
}

fn now() -> i64 {
    Timestamp::now().as_millisecond()
}

impl App {
    fn turn_of(&self, name: &str) -> u64 {
        self.drafts.turns.get(name).copied().unwrap_or_default()
    }

    fn written(&self, name: &str) -> Option<&Written> {
        let place = self.kept.place(&self.origin.origin().ascii_serialization());
        place.and_then(|place| place.written.get(name))
    }

    /// There's something in this box that the member wrote.
    fn has_draft(&self, name: &str) -> bool {
        let text = self.draft(name);
        !text.trim().is_empty() && !(name == NEW && self.is_untouched())
    }

    /// The website has a box for every board, and one that asks for the board.
    fn draft_key(&self, name: &str) -> Option<String> {
        if let Some(post) = name.strip_prefix(REPLY) {
            return Some(format!("reply:{}", post.parse::<i64>().ok()?));
        }
        if name != NEW {
            return None;
        }
        let known = self.written(NEW).filter(|written| !written.over);
        if let Some(known) = known.filter(|_| self.has_draft(NEW)) {
            return Some(known.key.clone());
        }
        let board = self.feed.board.as_deref();
        Some(board.map_or("post-create:new".into(), |board| {
            format!("post-create:new:{board}")
        }))
    }

    fn follows_me(&self) -> bool {
        self.site.opted_in("server-drafts") && self.server().has("GET /api/drafts/{key}")
    }

    fn ask_draft(&self, name: &str, key: String, copy: Copy) -> Option<Step> {
        let member = self.me.as_ref()?["id"].as_i64()?;
        self.follows_me().then(|| {
            Step::Ask(Ask::Draft(Draft {
                name: name.to_owned(),
                key,
                copy,
                member,
            }))
        })
    }

    /// The text in this box is another one now.
    pub(super) fn wrote(&mut self, name: &str) -> Option<Step> {
        let key = self.draft_key(name)?;
        *self.drafts.turns.entry(name.to_owned()).or_default() += 1;
        self.write_down(name, key)?;
        let is_first =
            self.me.is_some() && self.follows_me() && self.drafts.typing.insert(name.to_owned());
        is_first.then(|| self.settle(name))
    }

    /// This text is from now.
    fn write_down(&mut self, name: &str, key: String) -> Option<()> {
        let written = &mut self.place_mut()?.written;
        let before = written.get(name).filter(|before| before.key == key);
        let new = Written {
            at: now(),
            saved: before.and_then(|before| before.saved),
            key,
            over: false,
        };
        written.insert(name.to_owned(), new);
        Some(())
    }

    fn settle(&self, name: &str) -> Step {
        Step::Ask(Ask::Settle {
            name: name.to_owned(),
            turn: self.turn_of(name),
        })
    }

    /// One request for a pause, not one for every word.
    pub(super) fn settled(&mut self, name: &str, turn: u64) -> Option<Step> {
        if !self.drafts.typing.contains(name) {
            return None;
        }
        if turn != self.turn_of(name) {
            return Some(self.settle(name));
        }
        self.drafts.typing.remove(name);
        self.save_copy(name)
    }

    fn save_copy(&self, name: &str) -> Option<Step> {
        let written = self.written(name).filter(|written| !written.over)?;
        let copy = if self.has_draft(name) {
            Copy::Save(self.draft(name).to_owned())
        } else {
            Copy::Forget
        };
        self.ask_draft(name, written.key.clone(), copy)
    }

    /// It was sent or thrown away.
    pub(super) fn draft_is_over(&mut self, name: &str) -> Option<Step> {
        self.drafts.brought.remove(name);
        self.drafts.typing.remove(name);
        *self.drafts.turns.entry(name.to_owned()).or_default() += 1;
        // Without a line at the start nobody knows yet if the forum has a copy.
        let may_follow = self.about_site != AboutSite::Here || self.follows_me();
        if !may_follow {
            self.place_mut()?.written.remove(name);
            return None;
        }
        let known = self.written(name).map(|written| written.key.clone());
        let key = known.or_else(|| self.draft_key(name))?;
        self.write_down(name, key.clone())?;
        self.place_mut()?.written.get_mut(name)?.over = true;
        self.ask_draft(name, key, Copy::Forget)
    }

    /// The forum has this text now. What was typed since then stays.
    pub(super) fn draft_sent(&mut self, name: &str, body: &str) -> Option<Step> {
        let place = self.place_mut()?;
        if place.drafts.get(name)?.trim() != body {
            return None;
        }
        place.drafts.remove(name);
        self.draft_is_over(name)
    }

    /// A box opened: says so if something was in it, and looks for a newer text.
    pub(super) fn open_draft(&mut self, name: &str) -> Option<Step> {
        self.me.as_ref()?;
        let key = self.draft_key(name)?;
        let written = self.written(name).filter(|written| !written.over);
        if let Some(at) = written.filter(|_| self.has_draft(name)).map(|one| one.at) {
            self.bring(name, at);
        }
        self.ask_draft(name, key, Copy::Read(self.turn_of(name)))
    }

    /// The boxes that were open before anybody knew whose they are.
    pub(super) fn open_drafts(&mut self) -> Vec<Step> {
        let mut names = vec![];
        for page in &self.pages {
            if let Page::Post(page) = page {
                if self.may_answer(page) {
                    let to = page.answering.unwrap_or(page.id);
                    names.push(format!("{REPLY}{to}"));
                }
            }
        }
        if self.writing.is_some() {
            names.push(NEW.to_owned());
        }
        let opened = names.iter().filter_map(|name| self.open_draft(name));
        opened.collect()
    }

    fn bring(&mut self, name: &str, at: i64) {
        let at = Timestamp::from_millisecond(at).unwrap_or(Timestamp::UNIX_EPOCH);
        let ago = self.words.ago(at, Timestamp::now());
        self.drafts.brought.insert(name.to_owned(), ago);
    }

    /// It's only a copy: when a request fails, nothing happens.
    pub(super) fn receive_draft(
        &mut self,
        asked: &Draft,
        answer: Result<Answer, ForumError>,
    ) -> Vec<Step> {
        let found = match answer {
            Ok(Answer::Draft(found)) => found,
            Err(ForumError::Http(401, why)) if self.me.is_some() => return self.leave(Some(why)),
            _ => return vec![],
        };
        if self.me.as_ref().and_then(|me| me["id"].as_i64()) != Some(asked.member) {
            return vec![];
        }
        let name = asked.name.as_str();
        match &asked.copy {
            Copy::Read(turn) if *turn == self.turn_of(name) => {}
            Copy::Forget => {
                let is_it = |written: &Written| written.over && written.key == asked.key;
                let place = self.place_mut();
                let place = place.filter(|place| place.written.get(name).is_some_and(is_it));
                let gone = place.and_then(|place| place.written.remove(name));
                return gone.map(|_| Step::Keep).into_iter().collect();
            }
            Copy::Save(text) => {
                let saved = found["savedAt"].as_i64();
                return self
                    .draft_saved(name, &asked.key, text, saved)
                    .into_iter()
                    .collect();
            }
            Copy::Read(_) => return vec![],
        }
        let is_known = |one: &&Written| one.key == asked.key;
        if self.has_draft(name) && self.written(name).filter(is_known).is_none() {
            // Older than this app's list of them. Nobody asked to lose it.
            self.write_down(name, asked.key.clone());
        }
        let (mine, over) = match self.written(name).filter(is_known) {
            Some(written) => (written.at.max(written.saved.unwrap_or(0)), written.over),
            None => (0, false),
        };
        let theirs = found["body"].as_str().zip(found["savedAt"].as_i64());
        match theirs.filter(|(body, _)| !body.trim().is_empty()) {
            Some((body, at)) if at > mine && body != self.draft(name) => {
                let written = Written {
                    at,
                    saved: Some(at),
                    key: asked.key.clone(),
                    over: false,
                };
                if let Some(place) = self.place_mut() {
                    place.drafts.insert(name.to_owned(), body.to_owned());
                    place.written.insert(name.to_owned(), written);
                }
                self.bring(name, at);
                vec![Step::Keep]
            }
            // What was sent from here must not come back.
            Some(_) if over => {
                let again = self.ask_draft(name, asked.key.clone(), Copy::Forget);
                again.into_iter().collect()
            }
            Some((body, at)) if at >= mine || body == self.draft(name) => vec![],
            _ if self.has_draft(name) => self.save_copy(name).into_iter().collect(),
            _ => vec![],
        }
    }

    /// From here on the forum's clock counts, unless there's more to save.
    fn draft_saved(&mut self, name: &str, key: &str, text: &str, at: Option<i64>) -> Option<Step> {
        let at = at?;
        let is_all = self.draft(name) == text;
        let written = self.place_mut()?.written.get_mut(name)?;
        if written.key != key || written.over {
            return None;
        }
        written.saved = Some(at);
        if is_all {
            written.at = at;
        }
        Some(Step::Keep)
    }

    pub(super) fn toss_draft(&mut self, name: &str) -> Vec<Step> {
        if self.is_sending(name) {
            return vec![];
        }
        let over = self.draft_is_over(name);
        if let Some(place) = self.place_mut() {
            place.drafts.remove(name);
        }
        let steps = [Step::Keep, Step::Focus(name.to_owned())];
        steps.into_iter().chain(over).collect()
    }

    pub(super) fn act_on_drafts(&mut self, name: &str, first: &Value) -> Option<Vec<Step>> {
        if name != "tossDraft" {
            return None;
        }
        let name = first.as_str().filter(|name| self.has_draft(name));
        self.asking = name.map(|name| Asking::Toss(name.to_owned()));
        Some(vec![])
    }

    /// The line under a box with a text from before.
    pub(super) fn show_brought(&self, name: &str) -> Value {
        let when = self.drafts.brought.get(name);
        let when = when.filter(|_| self.has_draft(name));
        when.map_or(Value::Null, |when| {
            json!(self.words.fill("drafts.restored", &[("when", when)]))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{act, app, open, post, WINDOW};
    use super::super::{Change, Kept};
    use super::*;
    use crate::site::Site;

    const BOX: &str = "reply-5";

    fn writer(kept: Kept) -> App {
        let mut app = app();
        if !kept.places.is_empty() {
            app.kept = kept;
        }
        let page = "<meta name=\"site-modules-on\" content=\"server-drafts\">";
        app.receive(&Ask::Site, Ok(Answer::Site(Site::read(page))));
        let me = json!({ "id": 7, "username": "moss", "role": "member" });
        app.receive(&Ask::Who, Ok(Answer::Member(Some(me))));
        app
    }

    fn drafts(steps: &[Step]) -> Vec<Draft> {
        let asked = steps.iter().filter_map(|step| match step {
            Step::Ask(Ask::Draft(draft)) => Some(draft.clone()),
            _ => None,
        });
        asked.collect()
    }

    fn settles(steps: &[Step]) -> Option<Ask> {
        steps.iter().find_map(|step| match step {
            Step::Ask(ask @ Ask::Settle { .. }) => Some(ask.clone()),
            _ => None,
        })
    }

    fn type_in(app: &mut App, name: &str, text: &str) -> Vec<Step> {
        act(app, "typed", json!([name, text]))
    }

    fn shown(app: &App) -> Value {
        app.view(&WINDOW)["thread"]["write"].clone()
    }

    fn there(body: &str, at: i64) -> Result<Answer, ForumError> {
        Ok(Answer::Draft(json!({ "body": body, "savedAt": at })))
    }

    fn forum_answers(app: &mut App, draft: &Draft, body: &str, at: i64) -> Vec<Step> {
        app.receive(&Ask::Draft(draft.clone()), there(body, at))
    }

    #[test]
    fn one_request_for_a_pause() {
        let mut app = writer(Kept::default());
        let read = drafts(&open(&mut app, "/posts/5", post(5, &[])));
        assert_eq!((read.len(), read[0].key.as_str()), (1, "reply:5"));
        let wait = settles(&type_in(&mut app, BOX, "h")).expect("a pause");
        assert!(
            settles(&type_in(&mut app, BOX, "hi")).is_none(),
            "one is on"
        );
        let steps = app.receive(&wait, Ok(Answer::Paused));
        assert_eq!(drafts(&steps), [], "still typing");
        let wait = settles(&steps).expect("another pause");
        let saved = drafts(&app.receive(&wait, Ok(Answer::Paused)));
        assert_eq!(saved[0].copy, Copy::Save("hi".into()));
        let wait = settles(&type_in(&mut app, BOX, " ")).expect("a pause");
        let saved = drafts(&app.receive(&wait, Ok(Answer::Paused)));
        assert_eq!(saved[0].copy, Copy::Forget);
        // The answer from the start is about an empty box that isn't empty now.
        assert_eq!(forum_answers(&mut app, &read[0], "old", i64::MAX), []);
    }

    #[test]
    fn a_newer_text_from_another_device_comes_here() {
        let mut app = writer(Kept::default());
        let read = drafts(&open(&mut app, "/posts/5", post(5, &[])));
        let steps = forum_answers(&mut app, &read[0], "from my phone", now());
        assert!(steps.contains(&Step::Keep));
        assert_eq!(shown(&app)["text"], "from my phone");
        assert!(shown(&app)["restored"].is_string());
        act(&mut app, "tossDraft", json!([BOX]));
        assert_eq!(shown(&app)["text"], "from my phone", "it asks first");
        let steps = act(&mut app, "yes", json!([]));
        assert_eq!(drafts(&steps)[0].copy, Copy::Forget);
        assert_eq!(shown(&app)["text"], "");
        assert!(shown(&app)["restored"].is_null());
    }

    #[test]
    fn the_newer_one_wins_after_a_new_start() {
        let mut app = writer(Kept::default());
        open(&mut app, "/posts/5", post(5, &[]));
        type_in(&mut app, BOX, "from here");
        let mut app = writer(app.kept.clone());
        let read = drafts(&open(&mut app, "/posts/5", post(5, &[])));
        assert!(shown(&app)["restored"].is_string(), "it was here before");
        let steps = forum_answers(&mut app, &read[0], "older", 1000);
        assert_eq!(drafts(&steps)[0].copy, Copy::Save("from here".into()));
        assert_eq!(shown(&app)["text"], "from here");
        let steps = app.receive(&Ask::Draft(read[0].clone()), Ok(Answer::Draft(Value::Null)));
        assert_eq!(drafts(&steps).len(), 1, "the forum has none");
    }

    #[test]
    fn what_was_sent_does_not_come_back() {
        let mut app = writer(Kept::default());
        open(&mut app, "/posts/5", post(5, &[]));
        type_in(&mut app, BOX, "hi");
        let steps = act(&mut app, "send", json!([BOX]));
        let send = steps.into_iter().find_map(|step| match step {
            Step::Ask(ask @ Ask::Change(Change::Write { .. })) => Some(ask),
            _ => None,
        });
        let steps = app.receive(&send.expect("sent"), Ok(Answer::Changed(json!({"id": 9}))));
        let forget = drafts(&steps)[0].clone();
        assert_eq!(forget.copy, Copy::Forget);
        // That got lost, and the app starts again.
        let mut app = writer(app.kept.clone());
        let read = drafts(&open(&mut app, "/posts/5", post(5, &[])));
        let again = drafts(&forum_answers(&mut app, &read[0], "hi", now() - 5000));
        assert_eq!(shown(&app)["text"], "");
        assert_eq!(again[0].copy, Copy::Forget);
        app.receive(
            &Ask::Draft(again[0].clone()),
            Ok(Answer::Draft(Value::Null)),
        );
        assert!(app.written(BOX).is_none());
    }

    #[test]
    fn boxes_that_were_open_are_read_after_signing_in() {
        let mut app = writer(Kept::default());
        open(&mut app, "/posts/5", post(5, &[]));
        let fern = json!({ "id": 8, "username": "fern", "role": "member" });
        let steps = app.receive(&Ask::Who, Ok(Answer::Member(Some(fern))));
        assert_eq!(drafts(&steps)[0].key, "reply:5");
    }

    #[test]
    fn a_text_from_before_the_list_is_not_replaced() {
        let mut app = writer(Kept::default());
        let read = drafts(&open(&mut app, "/posts/5", post(5, &[])));
        let place = app.place_mut().expect("this forum");
        place.drafts.insert(BOX.into(), "from long ago".into());
        let steps = forum_answers(&mut app, &read[0], "another", now() - 5000);
        assert_eq!(drafts(&steps)[0].copy, Copy::Save("from long ago".into()));
        assert_eq!(shown(&app)["text"], "from long ago");
        app.place_mut().expect("this forum").written.clear();
        act(&mut app, "tossDraft", json!([BOX]));
        let steps = act(&mut app, "yes", json!([]));
        assert_eq!(drafts(&steps)[0].copy, Copy::Forget);
    }

    #[test]
    fn sent_before_the_forum_said_what_it_has() {
        let mut app = writer(Kept::default());
        open(&mut app, "/posts/5", post(5, &[]));
        type_in(&mut app, BOX, "hi");
        app.site = Site::default();
        app.about_site = AboutSite::Failed;
        app.draft_is_over(BOX);
        assert!(app.written(BOX).is_some_and(|written| written.over));
        app.about_site = AboutSite::Here;
        app.draft_is_over(BOX);
        assert!(app.written(BOX).is_none(), "this forum keeps none");
    }

    #[test]
    fn a_clock_that_runs_ahead_does_not_win_forever() {
        let mut app = writer(Kept::default());
        open(&mut app, "/posts/5", post(5, &[]));
        type_in(&mut app, BOX, "from here");
        let theirs = now() - 3_600_000;
        let saved = Draft {
            name: BOX.into(),
            key: "reply:5".into(),
            copy: Copy::Save("from here".into()),
            member: 7,
        };
        let steps = app.receive(
            &Ask::Draft(saved),
            Ok(Answer::Draft(json!({ "savedAt": theirs }))),
        );
        assert_eq!(steps, [Step::Keep]);
        let mut app = writer(app.kept.clone());
        let read = drafts(&open(&mut app, "/posts/5", post(5, &[])));
        forum_answers(&mut app, &read[0], "from my phone", theirs + 1000);
        assert_eq!(shown(&app)["text"], "from my phone");
    }

    #[test]
    fn a_new_post_has_a_box_for_every_board() {
        let mut app = writer(Kept::default());
        let read = drafts(&act(&mut app, "startPost", json!([])));
        assert_eq!(read[0].key, "post-create:new");
        act(&mut app, "openBoard", json!(["help"]));
        let read = drafts(&act(&mut app, "startPost", json!([])));
        assert_eq!(read[0].key, "post-create:new:help");
        type_in(&mut app, NEW, "my duck broke");
        act(&mut app, "openBoard", json!([null]));
        let read = drafts(&act(&mut app, "startPost", json!([])));
        assert_eq!(read[0].key, "post-create:new:help", "still that text");
    }

    #[test]
    fn nobody_elses_and_only_where_it_is_on() {
        let mut app = writer(Kept::default());
        let read = drafts(&open(&mut app, "/posts/5", post(5, &[])));
        let fern = json!({ "id": 8, "username": "fern", "role": "member" });
        app.receive(&Ask::Who, Ok(Answer::Member(Some(fern))));
        assert_eq!(forum_answers(&mut app, &read[0], "moss's", now()), []);
        assert_eq!(shown(&app)["text"], "");
        app.receive(&Ask::Site, Ok(Answer::Site(Site::read(""))));
        assert!(settles(&type_in(&mut app, BOX, "h")).is_none());
        assert_eq!(drafts(&open(&mut app, "/posts/6", post(6, &[]))), []);
    }
}
