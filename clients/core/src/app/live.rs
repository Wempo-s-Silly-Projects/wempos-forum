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

//! What the live connection (`crate::live`) says, and who hears it. While it's
//! up, the app doesn't ask for the bell and who's online every few minutes.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use serde_json::Value;

use super::{Answer, App, Ask, Page, Step};
use crate::error::ForumError;
use crate::live::Tune;

/// The forum says something every 50 seconds. After this many without anybody
/// at the window the app hangs up, until somebody is back.
const MOST_ALONE: u32 = 6;
/// A first hello that takes longer than this counts as a break.
const SETTLED: Duration = Duration::from_secs(3);

#[derive(Default)]
pub(super) struct Live {
    /// What the connection was told last.
    told: Tune,
    /// Somebody listens for the next word.
    listening: bool,
    up: bool,
    /// It was up before: something may have been missed in between.
    greeted: bool,
    alone: u32,
    /// Since when it's being called, for whoever it is now.
    since: Option<Instant>,
    /// Whose replies are being fetched, and the last one that came in since.
    fetching: HashMap<i64, Option<i64>>,
}

impl Live {
    pub(super) fn is_up(&self) -> bool {
        self.up
    }

    pub(super) fn someone_is_here(&mut self) {
        self.alone = 0;
    }
}

impl App {
    /// Tells the connection what has changed for it, and listens.
    pub(super) fn tune(&mut self) -> Vec<Step> {
        let on = self.site.fact("live-connection") == "1"
            && !self.unsure
            && self.live.alone < MOST_ALONE;
        let post = self.pages.iter().rev().find_map(|page| match page {
            Page::Post(page) if !page.is_reply() => Some(page.id),
            _ => None,
        });
        let who = self.me.as_ref().and_then(|me| me["id"].as_i64());
        let wanted = if on {
            Tune { on, post, who }
        } else {
            Tune::default()
        };
        let mut steps = vec![];
        let is_over = self.live.told.on && !on;
        if wanted != self.live.told {
            if wanted.who != self.live.told.who {
                (self.live.up, self.live.greeted) = (false, false);
            }
            if wanted.on && (!self.live.told.on || wanted.who != self.live.told.who) {
                self.live.since = Some(Instant::now());
            }
            self.live.told = wanted;
            steps.push(Step::Ask(Ask::Tune(wanted)));
        }
        if is_over {
            self.live.up = false;
        }
        // The last one closes it: only a listener can hang up.
        if (on || is_over) && !self.live.listening {
            self.live.listening = true;
            steps.push(Step::Ask(Ask::Live));
        }
        steps
    }

    /// Before another client takes over: this one's connection ends here.
    pub(super) fn hang_up(&mut self) -> Vec<Step> {
        let was_on = std::mem::take(&mut self.live).told.on;
        let over = was_on.then_some(Step::Ask(Ask::Tune(Tune::default())));
        over.into_iter().collect()
    }

    pub(super) fn heard(&mut self, answer: Result<Answer, ForumError>) -> Vec<Step> {
        self.live.listening = false;
        let Ok(Answer::Live(event)) = answer else {
            // The app asks for itself again until it's back.
            self.live.up = false;
            self.live.alone += 1;
            return vec![];
        };
        if event.is_null() {
            self.live.up = false;
            return vec![];
        }
        let kind = event["t"].as_str().unwrap_or_default();
        let mut steps = vec![];
        if kind == "hb" {
            self.live.alone += 1;
        }
        // One that couldn't say hello properly still has a heartbeat.
        if !self.live.up && matches!(kind, "hello" | "hb") {
            self.live.up = true;
            let slow = self.live.since.is_some_and(|at| at.elapsed() > SETTLED);
            let missed = self.live.greeted || slow || kind == "hb" || event["gap"] == true;
            self.live.greeted = true;
            if missed {
                let open = self.live.told.post;
                steps.extend(open.and_then(|post| self.fetch(post, None)));
            }
        }
        let count = match kind {
            "hello" => &event["unread"],
            "unread" => &event["count"],
            _ => &Value::Null,
        };
        if let Some(count) = count.as_u64() {
            steps.extend(self.new_unread(count));
        }
        if let ("hello" | "roster", Some(online)) = (kind, event["online"].as_array()) {
            self.online = Some(online.clone());
        }
        if kind == "reply" {
            steps.extend(self.new_reply(&event));
        }
        steps
    }

    fn new_unread(&mut self, count: u64) -> Vec<Step> {
        let is_more = count > self.unread();
        self.set_unread(count);
        let is_open = matches!(self.pages.last(), Some(Page::Bell(_)));
        let again = is_open && is_more;
        again.then_some(Step::Ask(Ask::Bell)).into_iter().collect()
    }

    /// Somebody replied somewhere under the open post.
    fn new_reply(&mut self, event: &Value) -> Option<Step> {
        let number = |name: &str| event[name].as_i64();
        let (id, parent, root) = (number("id")?, number("parent")?, number("root")?);
        let page = self.page(root)?;
        let is_here = page.cards_mut().any(|card| card["id"] == id);
        // One under a reply that's further up waits until somebody goes there.
        let wanted = !is_here && (parent == root || page.has(parent));
        wanted.then(|| self.fetch(parent, Some(id))).flatten()
    }

    /// One question at a time for each post, however many replies come in.
    fn fetch(&mut self, to: i64, reply: Option<i64>) -> Option<Step> {
        if let Some(later) = self.live.fetching.get_mut(&to) {
            *later = reply.or(*later);
            return None;
        }
        self.live.fetching.insert(to, None);
        Some(ask_for_replies(to))
    }

    /// The answer is here: which reply came in since it was asked for?
    pub(super) fn asked_for(&mut self, to: i64) -> Option<i64> {
        self.live.fetching.remove(&to).flatten()
    }

    /// Once more, if that one wasn't in the answer.
    pub(super) fn ask_again(&mut self, to: i64, reply: i64) -> Option<Step> {
        let is_missing = !self
            .posts()
            .any(|page| page.cards_mut().any(|card| card["id"] == reply));
        is_missing.then(|| self.fetch(to, None)).flatten()
    }
}

fn ask_for_replies(to: i64) -> Step {
    Step::Ask(Ask::Replies { to, before: None })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::super::tests::{act, app, member, open, post, WINDOW};
    use super::*;
    use crate::site::Site;

    fn hear(app: &mut App, event: Value) -> Vec<Step> {
        app.receive(&Ask::Live, Ok(Answer::Live(event)))
    }

    fn tune(post: Option<i64>, who: Option<i64>) -> Step {
        Step::Ask(Ask::Tune(Tune {
            on: true,
            post,
            who,
        }))
    }

    const LISTEN: Step = Step::Ask(Ask::Live);

    /// A guest on a forum with a live connection.
    fn live() -> App {
        let mut app = app();
        app.receive(&Ask::Who, Ok(Answer::Member(None)));
        let page = "<meta name=\"live-connection\" content=\"1\">";
        let steps = app.receive(&Ask::Site, Ok(Answer::Site(Site::read(page))));
        assert!(steps.ends_with(&[tune(None, None), LISTEN]), "{steps:?}");
        app
    }

    #[test]
    fn a_forum_without_one_is_never_asked() {
        let mut app = app();
        member(&mut app);
        assert!(!app.minute().contains(&LISTEN));
    }

    #[test]
    fn it_knows_who_and_what_is_open() {
        let mut app = live();
        assert!(!app.minute().contains(&LISTEN), "one ear is enough");
        hear(&mut app, json!({ "t": "hello", "gap": false }));
        assert!(app.live.is_up());
        assert!(!app.minute().contains(&Step::Ask(Ask::Online)));
        let steps = act(&mut app, "openLink", json!(["/posts/5"]));
        assert_eq!(steps.last(), Some(&tune(Some(5), None)));
        act(&mut app, "back", json!([]));
        member(&mut app);
        assert!(!app.live.is_up(), "a connection of their own");
        let who = app.me.as_ref().and_then(|me| me["id"].as_i64());
        assert_eq!(app.live.told.who, who);
        // Nobody else hears what's for them.
        let steps = app.leave(None);
        assert_eq!(steps[0], Step::Ask(Ask::Tune(Tune::default())));
        assert!(steps.contains(&Step::Forget));
        assert_eq!(app.live.told, Tune::default());
    }

    #[test]
    fn a_new_reply_is_fetched_and_marked() {
        let mut app = live();
        open(&mut app, "/posts/5", post(5, &[8]));
        assert_eq!(hear(&mut app, json!({ "t": "hello" })), [LISTEN]);
        let event = |id: i64, parent: i64| json!({ "t": "reply", "id": id, "parent": parent, "root": 5, "n": 3 });
        let ask = |to: i64| ask_for_replies(to);
        assert_eq!(hear(&mut app, event(8, 5)), [LISTEN], "that one is here");
        assert_eq!(hear(&mut app, event(9, 5)), [ask(5), LISTEN]);
        assert_eq!(hear(&mut app, event(12, 5)), [LISTEN], "already asked");
        assert_eq!(hear(&mut app, event(10, 8)), [ask(8), LISTEN]);
        assert_eq!(hear(&mut app, event(11, 7)), [LISTEN], "further up");
        let page = post(5, &[8, 9]);
        let page = json!({ "nextBefore": null, "replies": page["replies"] });
        let Step::Ask(asked) = ask(5) else {
            unreachable!()
        };
        let steps = app.receive(&asked, Ok(Answer::Replies(page.clone())));
        assert!(steps.contains(&ask(5)), "12 wasn't in there: {steps:?}");
        let steps = app.receive(&asked, Ok(Answer::Replies(page)));
        assert!(!steps.contains(&ask(5)), "maybe it isn't for everybody");
        let shown = app.view(&WINDOW)["thread"].clone();
        assert!(shown["news"].is_string(), "one new reply");
        assert!(app.kept.places.iter().any(|place| place.seen == [(5, 9)]));
        // After a break something may have been missed, also before the first hello.
        app.live.greeted = false;
        app.live.since = Instant::now().checked_sub(SETTLED * 2);
        app.live.up = false;
        assert_eq!(hear(&mut app, json!({ "t": "hello" })), [ask(5), LISTEN]);
        app.live.fetching.clear();
        app.receive(&Ask::Live, Err(ForumError::Live("gone".into())));
        assert!(!app.live.is_up());
        assert_eq!(hear(&mut app, json!({ "t": "hello" })), [ask(5), LISTEN]);
    }

    #[test]
    fn the_bell_and_who_is_online_come_by_themselves() {
        let mut app = live();
        member(&mut app);
        let online = json!([{ "username": "toad", "role": "member" }]);
        hear(
            &mut app,
            json!({ "t": "hello", "unread": 2, "online": online }),
        );
        let view = app.view(&WINDOW);
        assert_eq!(view["unread"]["count"], "2");
        assert_eq!(view["online"]["count"], 1);
        act(&mut app, "openLink", json!(["/notifications"]));
        let steps = hear(&mut app, json!({ "t": "unread", "count": 3 }));
        assert!(steps.contains(&Step::Ask(Ask::Bell)));
        let steps = hear(&mut app, json!({ "t": "unread", "count": 0 }));
        assert!(!steps.contains(&Step::Ask(Ask::Bell)));
        assert_eq!(hear(&mut app, json!({})), [LISTEN], "nonsense is nothing");
    }

    #[test]
    fn it_hangs_up_when_nobody_is_there() {
        let mut app = live();
        for _ in 1..MOST_ALONE {
            assert_eq!(hear(&mut app, json!({ "t": "hb" })), [LISTEN]);
        }
        let steps = hear(&mut app, json!({ "t": "hb" }));
        assert_eq!(steps, [Step::Ask(Ask::Tune(Tune::default())), LISTEN]);
        assert!(!app.live.is_up(), "so the app asks for itself again");
        assert_eq!(hear(&mut app, Value::Null), [], "it's closed");
        let steps = app.minute();
        assert!(steps.ends_with(&[tune(None, None), LISTEN]), "{steps:?}");
    }
}
