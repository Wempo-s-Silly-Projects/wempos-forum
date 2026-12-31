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

//! Replies written without a line, as `public/js/core/outbox.js` has them. Each
//! waits on this device with the key it got first, and goes out when the line
//! is back: the forum answers a second try with the reply it already has, so
//! nothing is posted twice. Pictures need a line, so only text waits.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{App, Ask, Change, Step};
use crate::error::ForumError;
use crate::member::To;

const MAX_REASON: usize = 300;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Waiting {
    pub to: To,
    pub body: String,
    pub key: String,
    /// The forum's clear no. This one isn't tried again.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refused: Option<String>,
}

/// What this start of the app is doing about them.
#[derive(Default)]
pub(super) struct Outbox {
    /// The key of the one that's on its way.
    going: Option<String>,
    /// The line is still gone: not again before the next minute.
    resting: bool,
}

impl Outbox {
    pub(super) fn wake(&mut self) {
        self.resting = false;
    }
}

/// No answer, or trouble on the server's side: later is another chance. So is
/// "that one is still arriving".
fn is_later(error: &ForumError) -> bool {
    match error {
        ForumError::Http(status, why) => {
            matches!(status, 408 | 429 | 500..)
                || *status == 409 && !why.contains("Idempotency-Key")
        }
        _ => true,
    }
}

impl App {
    /// Keeps a reply that couldn't go out. None: it isn't one that can wait.
    pub(super) fn wait_for_line(
        &mut self,
        change: &Change,
        name: &str,
        error: &ForumError,
    ) -> Option<Vec<Step>> {
        let Change::Write {
            to: to @ To::Reply { page, .. },
            body,
            key,
            pictures,
            gifs,
        } = change
        else {
            return None;
        };
        if !matches!(error, ForumError::Network(_)) {
            return None;
        }
        if !pictures.is_empty() || !gifs.is_empty() {
            let why = self.say("offline.picturesNeedSignal");
            let sending = self.sending.entry(name.to_owned()).or_default();
            (sending.busy, sending.trouble) = (false, Some(why));
            return Some(vec![Step::Keep]);
        }
        let place = self.place_mut()?;
        place.outbox.push(Waiting {
            to: to.clone(),
            body: body.clone(),
            key: key.clone(),
            refused: None,
        });
        place.tries.remove(name);
        // What was typed since then stays.
        if place.drafts.get(name).is_some_and(|now| now.trim() == body) {
            place.drafts.remove(name);
        }
        self.sending.remove(name);
        self.outbox.resting = true;
        if let Some(open) = self.page(*page) {
            open.answering = None;
        }
        self.said = Some(self.say("offline.replyQueued"));
        Some(vec![Step::Keep])
    }

    /// The oldest one that waits, one at a time.
    pub(super) fn send_waiting(&mut self) -> Option<Step> {
        let is_free = self.outbox.going.is_none() && !self.outbox.resting;
        if !is_free || self.me.is_none() || self.unsure {
            return None;
        }
        let mut waiting = self.place_mut()?.outbox.iter();
        let next = waiting.find(|one| one.refused.is_none())?.clone();
        self.outbox.going = Some(next.key.clone());
        Some(Step::Ask(Ask::Change(Change::Write {
            to: next.to,
            body: next.body,
            key: next.key,
            pictures: vec![],
            gifs: vec![],
        })))
    }

    /// How sending a waiting one went. None: this wasn't one of them.
    pub(super) fn waiting_sent(
        &mut self,
        key: &str,
        answer: &Result<Value, ForumError>,
    ) -> Option<Vec<Step>> {
        if self.outbox.going.as_deref() != Some(key) {
            return None;
        }
        self.outbox.going = None;
        let place = self.place_mut()?;
        let Some(at) = place.outbox.iter().position(|one| one.key == key) else {
            return Some(vec![]);
        };
        let answer = match answer {
            Ok(answer) => answer,
            Err(error) if is_later(error) => {
                self.outbox.resting = true;
                return Some(vec![]);
            }
            // It went out before and was deleted since.
            Err(ForumError::Http(410, _)) => {
                place.outbox.remove(at);
                return Some(vec![Step::Keep]);
            }
            Err(error) => {
                let why: String = error.message().chars().take(MAX_REASON).collect();
                place.outbox[at].refused = Some(why.clone());
                let said = self
                    .words
                    .fill("offline.sendFailed", &[("reason", why.as_str())]);
                self.trouble = Some(said);
                return Some(vec![Step::Keep]);
            }
        };
        let sent = place.outbox.remove(at);
        let more = place.outbox.iter().any(|one| one.refused.is_none());
        let mut steps = vec![Step::Keep];
        if answer["held"] == true {
            self.said = Some(self.say("composer.replyHeld"));
            return Some(steps);
        }
        if !more {
            self.said = Some(self.say("offline.repliesSent"));
        }
        if let To::Reply { to, page } = sent.to {
            if let Some(open) = self.page(page) {
                if to != page {
                    open.show_under(to);
                    steps.push(Step::Ask(Ask::Replies { to, before: None }));
                }
                steps.push(Step::Ask(Ask::Thread(page)));
            }
        }
        Some(steps)
    }

    /// Nothing is on its way any more: whoever was signed in isn't.
    pub(super) fn stop_waiting(&mut self) {
        self.outbox = Outbox::default();
    }

    /// The member threw one away. Too late for one that's going out right now.
    pub(super) fn drop_waiting(&mut self, key: &str) -> Vec<Step> {
        if self.outbox.going.as_deref() == Some(key) {
            return vec![];
        }
        let Some(place) = self.place_mut() else {
            return vec![];
        };
        place.outbox.retain(|one| one.key != key);
        vec![Step::Keep]
    }

    /// What still waits on this page, the oldest first.
    pub(super) fn show_waiting(&self, on: i64) -> Vec<Value> {
        let place = self.kept.place(&self.origin.origin().ascii_serialization());
        let all = place.into_iter().flat_map(|place| &place.outbox);
        all.filter(|one| {
            self.me.is_some() && matches!(one.to, To::Reply { page, .. } if page == on)
        })
        .map(|one| {
            let refused = one
                .refused
                .as_deref()
                .map(|why| self.words.fill("offline.sendFailed", &[("reason", why)]));
            json!({
                "key": one.key,
                "text": one.body,
                "failed": refused.is_some(),
                "note": refused.unwrap_or_else(|| self.say("offline.waitingToSend")),
                "going": self.outbox.going.as_deref() == Some(&one.key),
            })
        })
        .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{act, app, member, open, post, WINDOW};
    use super::super::Answer;
    use super::*;

    fn gone() -> ForumError {
        ForumError::Network("no line".into())
    }

    fn asked(steps: &[Step]) -> Ask {
        let write = steps.iter().find_map(|step| match step {
            Step::Ask(ask @ Ask::Change(Change::Write { .. })) => Some(ask.clone()),
            _ => None,
        });
        write.expect("a reply that goes out")
    }

    fn waiting(app: &App) -> Value {
        app.view(&WINDOW)["thread"]["waiting"].clone()
    }

    /// Moss wrote "soup" under post 5 without a line.
    fn offline() -> (App, Ask) {
        let mut app = app();
        open(&mut app, "/posts/5", post(5, &[8]));
        member(&mut app);
        act(&mut app, "typed", json!(["reply-5", "soup"]));
        let ask = asked(&act(&mut app, "send", json!(["reply-5"])));
        assert_eq!(app.receive(&ask, Err(gone())), [Step::Keep]);
        (app, ask)
    }

    #[test]
    fn a_reply_waits_and_goes_out_with_the_key_it_had() {
        let (mut app, ask) = offline();
        let shown = waiting(&app);
        assert_eq!(shown[0]["text"], "soup");
        assert_eq!(shown[0]["failed"], false);
        assert_eq!(app.view(&WINDOW)["thread"]["write"]["text"], "");
        assert!(app.view(&WINDOW)["said"].is_string());
        // The next minute tries again, once.
        let steps = app.minute();
        assert_eq!(asked(&steps), ask, "the same reply with the same key");
        assert!(!app.minute().contains(&Step::Ask(ask.clone())));
        assert_eq!(app.receive(&ask, Err(gone())), []);
        assert_eq!(waiting(&app).as_array().map(Vec::len), Some(1));
        app.minute();
        let steps = app.receive(&ask, Ok(Answer::Changed(json!({ "id": 9 }))));
        assert_eq!(steps, [Step::Keep, Step::Ask(Ask::Thread(5))]);
        assert_eq!(waiting(&app), json!([]));
    }

    #[test]
    fn it_goes_out_with_the_first_sign_of_a_line() {
        let (mut app, ask) = offline();
        app.outbox.wake();
        let steps = app.receive(&Ask::Online, Ok(Answer::Online(vec![])));
        assert_eq!(asked(&steps), ask);
    }

    #[test]
    fn a_clear_no_is_shown_and_can_be_thrown_away() {
        let (mut app, ask) = offline();
        app.minute();
        app.receive(&ask, Err(ForumError::Http(400, "too spicy".into())));
        let shown = waiting(&app);
        assert_eq!(shown[0]["failed"], true);
        assert!(shown[0]["note"].as_str().unwrap().contains("too spicy"));
        assert!(!app.minute().contains(&Step::Ask(ask)), "not again");
        let key = shown[0]["key"].clone();
        assert_eq!(act(&mut app, "dropWaiting", json!([key])), [Step::Keep]);
        assert_eq!(waiting(&app), json!([]));
    }

    #[test]
    fn a_forum_in_trouble_gets_it_later_and_one_that_had_it_does_not() {
        let (mut app, ask) = offline();
        for status in [503, 429, 409] {
            app.minute();
            app.receive(&ask, Err(ForumError::Http(status, "wait".into())));
            assert_eq!(waiting(&app)[0]["failed"], false, "{status}");
        }
        app.minute();
        app.receive(&ask, Err(ForumError::Http(410, "deleted".into())));
        assert_eq!(waiting(&app), json!([]));
    }

    #[test]
    fn only_a_reply_without_pictures_waits() {
        let mut app = app();
        member(&mut app);
        let write = |to, gifs| Change::Write {
            to,
            body: "soup".into(),
            key: "k".into(),
            pictures: vec![],
            gifs,
        };
        let board = write(To::Board(None), vec![]);
        assert!(app.wait_for_line(&board, "new", &gone()).is_none());
        let reply = To::Reply { to: 5, page: 5 };
        let with_gif = write(reply, vec!["wave".into()]);
        app.wait_for_line(&with_gif, "reply-5", &gone());
        assert_eq!(app.show_waiting(5), Vec::<Value>::new());
        assert!(app.sending["reply-5"].trouble.is_some());
    }

    #[test]
    fn whoever_signs_in_next_does_not_send_it() {
        let (mut app, ask) = offline();
        app.leave(None);
        let toad = json!({ "id": 3, "username": "toad" });
        app.receive(&Ask::Who, Ok(Answer::Member(Some(toad))));
        assert!(!app.minute().contains(&Step::Ask(ask)));
        assert_eq!(app.show_waiting(5), Vec::<Value>::new());
    }
}
