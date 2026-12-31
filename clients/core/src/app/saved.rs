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

//! The posts a member opened, to read again without a line. The rules are the
//! ones of `public/js/core/offline-store.js`: only for members, only public
//! posts, the newest 50 for two weeks at most. When somebody else signs in, on
//! signing out, or when the session ran out, all of them go. With a line the
//! forum is asked which of them this member may still see, and a forum that
//! can't answer that gets no copies at all.

use std::collections::{BTreeMap, HashMap, HashSet};

use jiff::Timestamp;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{AboutSite, Answer, App, Ask, Page, Step, Window};
use crate::error::ForumError;
use crate::feed::Status;
use crate::text::mask_spoilers;
use crate::thread::id_of;

const MOST: usize = 50;
const MOST_REPLIES: usize = 200;
const KEPT_MS: i64 = 14 * 24 * 60 * 60 * 1000;
const CLOCK_SLACK_MS: i64 = 60_000;
/// All of one forum's copies together, as they're written down.
const MOST_BYTES: usize = 4 * 1024 * 1024;
const MOST_TITLE: usize = 120;
/// Asking again takes one request, and a forum has only so many a day.
const CHECK_MS: i64 = 60 * 60 * 1000;
const CHECK_AFTER_TROUBLE_MS: i64 = 5 * 60 * 1000;
/// A line that comes and goes isn't a reason to ask for the same every time.
const TRY_AGAIN_MS: i64 = 60 * 1000;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Copy {
    id: i64,
    /// In milliseconds.
    at: i64,
    bytes: usize,
    post: Value,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
struct Copies {
    /// Whose they are.
    member: i64,
    /// The newest one first.
    posts: Vec<Copy>,
}

/// What `Step::KeepSaved` writes down.
#[derive(Default)]
pub(super) struct Saved {
    forums: BTreeMap<String, Copies>,
    /// Not before this moment, in milliseconds.
    next_check: i64,
    /// The same for what couldn't load.
    next_try: i64,
}

/// A post, and the replies of it that are kept.
pub type KeptPost = (i64, Vec<i64>);

fn now() -> i64 {
    Timestamp::now().as_millisecond()
}

fn is_public(post: &Value) -> bool {
    matches!(post["visibility"].as_str(), None | Some("public"))
}

fn replies(post: &Value) -> impl Iterator<Item = &Value> {
    post["replies"].as_array().into_iter().flatten()
}

/// What a reply answers may be hidden later, and nobody asks about that one.
fn without_quote(post: &Value) -> Value {
    let mut post = post.clone();
    if let Some(parent) = post["parent"].as_object_mut() {
        parent.insert("body".into(), "".into());
    }
    post
}

/// The post and its public replies, or none when the post itself isn't public.
fn clean(post: &Value) -> Option<Value> {
    if !is_public(post) || id_of(post) < 1 {
        return None;
    }
    let public = replies(post).filter(|reply| is_public(reply));
    let public: Vec<Value> = public.take(MOST_REPLIES).map(without_quote).collect();
    let mut post = without_quote(post);
    post["replies"] = public.into();
    // The older ones aren't here.
    post["repliesNextBefore"] = Value::Null;
    Some(post)
}

fn is_by(post: &Value, member: i64) -> bool {
    post["author"]["id"].as_i64() == Some(member)
}

/// The first line with something in it, without its marks.
fn title(post: &Value) -> Option<String> {
    let body = mask_spoilers(post["body"].as_str().unwrap_or_default());
    let mut lines = body.lines().map(|line| {
        let marks = |letter: char| letter.is_whitespace() || "#>*-".contains(letter);
        line.trim_start_matches(marks).trim_end()
    });
    let line = lines.find(|line| !line.is_empty())?;
    Some(line.chars().take(MOST_TITLE).collect())
}

impl Copy {
    /// Keeps only these replies.
    fn keep_replies(&mut self, stays: impl Fn(&Value) -> bool) {
        if let Some(replies) = self.post["replies"].as_array_mut() {
            replies.retain(stays);
        }
    }
}

impl Copies {
    fn sort_out(&mut self, now: i64) {
        self.posts.retain(|copy| copy.is_fresh(now));
        self.posts.sort_by_key(|copy| std::cmp::Reverse(copy.at));
        self.posts.truncate(MOST);
        let mut bytes = 0;
        self.posts.retain(|copy| {
            bytes += copy.bytes;
            bytes <= MOST_BYTES
        });
    }
}

impl Copy {
    fn is_fresh(&self, now: i64) -> bool {
        now - self.at <= KEPT_MS && self.at <= now + CLOCK_SLACK_MS
    }
}

impl App {
    /// What `Step::KeepSaved` gave last.
    pub fn read_saved(&mut self, text: &str) {
        self.saved.forums = serde_json::from_str(text).unwrap_or_default();
    }

    fn here(&self) -> String {
        self.origin.origin().ascii_serialization()
    }

    /// Of the member who's here. Without a line nobody can say who that is, so
    /// then it's whoever kept them: they weren't signed out since.
    fn own_copies(&self) -> Option<&Copies> {
        let copies = self.saved.forums.get(&self.here())?;
        let is_theirs = match &self.me {
            Some(me) => id_of(me) == copies.member,
            None => self.unsure,
        };
        is_theirs.then_some(copies)
    }

    /// Changes this forum's copies, and answers what to do when that did something.
    fn change_copies(&mut self, change: impl FnOnce(&mut Copies)) -> Option<Step> {
        let here = self.here();
        let mut copies = self.saved.forums.get(&here)?.clone();
        change(&mut copies);
        if self.saved.forums.get(&here) == Some(&copies) {
            return None;
        }
        if copies.posts.is_empty() {
            self.saved.forums.remove(&here);
        } else {
            self.saved.forums.insert(here, copies);
        }
        Some(self.write_saved())
    }

    fn write_saved(&self) -> Step {
        let text = match self.saved.forums.is_empty() {
            true => String::new(),
            false => json!(self.saved.forums).to_string(),
        };
        Step::KeepSaved(text)
    }

    /// The post somebody just opened, or its old copy goes when it isn't public any more.
    pub(super) fn save_copy_of(&mut self, id: i64, post: &Value) -> Option<Step> {
        let member = id_of(self.me.as_ref()?);
        if !self.server().has("POST /api/posts/still-visible") {
            return None;
        }
        let Some(post) = clean(post).filter(|post| id_of(post) == id) else {
            return self.drop_copy(id);
        };
        let bytes = post.to_string().len();
        let at = now();
        let here = self.here();
        let copies = self.saved.forums.entry(here).or_default();
        if copies.member != member {
            *copies = Copies {
                member,
                posts: vec![],
            };
        }
        copies.posts.retain(|copy| copy.id != id);
        copies.posts.insert(
            0,
            Copy {
                id,
                at,
                bytes,
                post,
            },
        );
        copies.sort_out(at);
        Some(self.write_saved())
    }

    pub(super) fn drop_copy(&mut self, id: i64) -> Option<Step> {
        self.change_copies(|copies| {
            copies.posts.retain(|copy| copy.id != id);
            for copy in &mut copies.posts {
                copy.keep_replies(|reply| id_of(reply) != id);
            }
        })
    }

    /// Closes what's open by somebody you just blocked, so going back doesn't
    /// show it.
    pub(super) fn close_pages_by(&mut self, member: i64) {
        self.pages
            .retain(|page| !matches!(page, Page::Post(page) if is_by(&page.post, member)));
        for page in self.posts() {
            page.replies.retain(|reply| !is_by(reply, member));
            for replies in page
                .under
                .values_mut()
                .filter_map(|under| under.replies.as_mut())
            {
                replies.retain(|reply| !is_by(reply, member));
            }
        }
    }

    /// Blocking somebody: their posts leave every copy.
    pub(super) fn drop_copies_by(&mut self, member: i64) -> Option<Step> {
        self.change_copies(|copies| {
            copies.posts.retain(|copy| !is_by(&copy.post, member));
            for copy in &mut copies.posts {
                copy.keep_replies(|reply| !is_by(reply, member));
            }
        })
    }

    /// Nobody is signed in on this forum any more, or somebody else is.
    pub(super) fn drop_copies(&mut self, but: Option<i64>) -> Option<Step> {
        self.saved.next_check = 0;
        self.change_copies(|copies| {
            if but != Some(copies.member) {
                copies.posts.clear();
            }
        })
    }

    /// The same for a forum that isn't open.
    pub(super) fn drop_copies_from(&mut self, forum: &str) -> Option<Step> {
        self.saved.forums.remove(forum)?;
        Some(self.write_saved())
    }

    pub(super) fn take_saved(&mut self) -> Saved {
        std::mem::take(&mut self.saved)
    }

    pub(super) fn give_saved(&mut self, saved: Saved) {
        self.saved = Saved {
            next_check: 0,
            next_try: 0,
            ..saved
        };
    }

    /// The copy of this post, and when it was kept.
    pub(super) fn copy_of(&self, id: i64) -> Option<(Value, i64)> {
        let now = now();
        let mut posts = self.own_copies()?.posts.iter();
        let copy = posts.find(|copy| copy.id == id && copy.is_fresh(now))?;
        Some((copy.post.clone(), copy.at))
    }

    /// There's a line again: what couldn't load gets another try, and the copies a check.
    pub(super) fn line_is_back(&mut self) -> Vec<Step> {
        let mut steps = vec![];
        let now = now();
        if now >= self.saved.next_try {
            steps = self.what_did_not_load();
            if !steps.is_empty() {
                self.saved.next_try = now + TRY_AGAIN_MS;
            }
        }
        steps.extend(self.check_copies());
        steps
    }

    fn what_did_not_load(&mut self) -> Vec<Step> {
        let mut steps = vec![];
        if self.about_site == AboutSite::Failed {
            self.about_site = AboutSite::Asked;
            steps.push(Step::Ask(Ask::Site));
        }
        if self.feed.offline {
            steps.push(Step::Ask(Ask::Posts(self.feed.reload())));
        }
        for page in self.posts().filter(|page| page.offline) {
            page.offline = false;
            if page.saved_at.is_none() {
                page.status = Status::Loading;
            }
            steps.push(Step::Ask(Ask::Thread(page.id)));
        }
        steps
    }

    fn check_copies(&mut self) -> Option<Step> {
        let now = now();
        if self.me.is_none() || now < self.saved.next_check {
            return None;
        }
        let kept: Vec<KeptPost> = self.own_copies()?.posts.iter().map(Copy::ids).collect();
        self.saved.next_check = now + CHECK_MS;
        Some(Step::Ask(Ask::StillVisible(kept)))
    }

    /// When asking failed nothing changes; an answer that makes no sense drops
    /// everything it was about.
    pub(super) fn receive_visible(
        &mut self,
        asked: &[KeptPost],
        answer: Result<Answer, ForumError>,
    ) -> Vec<Step> {
        let answer = match answer {
            Ok(Answer::StillVisible(answer)) => answer,
            Err(ForumError::Http(401, why)) => return self.leave(Some(why)),
            _ => {
                self.saved.next_check = now() + CHECK_AFTER_TROUBLE_MS;
                return vec![];
            }
        };
        let list = answer["threads"].as_array().into_iter().flatten();
        let visible = list.filter(|thread| thread["visible"] == true);
        let visible: HashMap<i64, HashSet<i64>> = visible
            .map(|thread| {
                let replies = thread["replies"].as_array().into_iter().flatten();
                (id_of(thread), replies.filter_map(Value::as_i64).collect())
            })
            .collect();
        let asked: HashMap<i64, HashSet<i64>> = asked
            .iter()
            .map(|(id, replies)| (*id, replies.iter().copied().collect()))
            .collect();
        let now = now();
        let changed = self.change_copies(|copies| {
            copies.sort_out(now);
            // One that was opened in between is newer than the question.
            copies.posts.retain_mut(|copy| {
                let Some(asked) = asked.get(&copy.id) else {
                    return true;
                };
                let Some(visible) = visible.get(&copy.id) else {
                    return false;
                };
                copy.keep_replies(|reply| {
                    let id = id_of(reply);
                    visible.contains(&id) || !asked.contains(&id)
                });
                true
            });
        });
        changed.into_iter().collect()
    }

    /// The line over a copy.
    pub(super) fn copy_note(&self, at: Option<i64>, window: &Window) -> Value {
        at.map_or(Value::Null, |at| {
            json!(self
                .words
                .fill("offline.savedCopyNote", &[("time", &self.ago(at, window))]))
        })
    }

    fn ago(&self, at: i64, window: &Window) -> String {
        let at = Timestamp::from_millisecond(at).unwrap_or(Timestamp::UNIX_EPOCH);
        self.words.ago(at, window.now)
    }

    /// The posts to read while the list, or a post, can't load.
    pub(super) fn show_copies(&self, window: &Window) -> Value {
        let is_gone = |page: &Page| matches!(page, Page::Post(page) if page.offline && page.saved_at.is_none());
        if !self.feed.offline && !self.pages.iter().any(is_gone) {
            return Value::Null;
        }
        let Some(copies) = self.own_copies() else {
            return Value::Null;
        };
        let now = now();
        let posts = copies.posts.iter().filter(|copy| copy.is_fresh(now));
        let posts: Vec<Value> = posts
            .map(|copy| {
                let title = title(&copy.post);
                json!({
                    "href": format!("/posts/{}", copy.id),
                    "text": title.unwrap_or_else(|| self.words.fill("offline.untitled", &[])),
                    "ago": self.ago(copy.at, window),
                })
            })
            .collect();
        json!(posts)
    }
}

impl Copy {
    fn ids(&self) -> KeptPost {
        (self.id, replies(&self.post).map(id_of).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{act, app, member, open, post, WINDOW};
    use super::super::Change;
    use super::*;

    fn gone<T>() -> Result<T, ForumError> {
        Err(ForumError::Network("no line".into()))
    }

    fn written(steps: &[Step]) -> Option<String> {
        steps.iter().rev().find_map(|step| match step {
            Step::KeepSaved(text) => Some(text.clone()),
            _ => None,
        })
    }

    /// Moss opened post 5 with replies 8 and 9: the app, and what it wrote down.
    fn reader() -> (App, String) {
        let mut app = app();
        member(&mut app);
        let steps = open(&mut app, "/posts/5", post(5, &[8, 9]));
        let text = written(&steps).expect("a copy");
        (app, text)
    }

    /// The app starts again, without a line.
    fn without_a_line(text: &str) -> App {
        let mut app = app();
        app.read_saved(text);
        for step in app.start() {
            if let Step::Ask(ask) = step {
                app.receive(&ask, gone());
            }
        }
        app
    }

    fn try_to_open(app: &mut App, id: i64) -> Value {
        act(app, "openLink", json!([format!("/posts/{id}")]));
        app.receive(&Ask::Thread(id), gone());
        app.view(&WINDOW)["thread"].clone()
    }

    #[test]
    fn a_post_opens_without_a_line() {
        let (_, text) = reader();
        let mut app = without_a_line(&text);
        let list = app.view(&WINDOW)["copies"].clone();
        assert_eq!(list[0]["href"], "/posts/5");
        let thread = try_to_open(&mut app, 5);
        assert_eq!(thread["status"], "ready");
        assert_eq!(thread["replies"].as_array().map(Vec::len), Some(2));
        assert!(thread["copy"].is_string());
        let thread = try_to_open(&mut app, 6);
        assert_eq!(thread["status"], "failed");
        assert!(app.view(&WINDOW)["copies"].is_array());
    }

    #[test]
    fn the_real_one_comes_with_the_line() {
        let (_, text) = reader();
        let mut app = without_a_line(&text);
        try_to_open(&mut app, 5);
        let steps = app.receive(&Ask::Online, Ok(Answer::Online(vec![])));
        assert!(steps.contains(&Step::Ask(Ask::Thread(5))));
        assert!(steps
            .iter()
            .any(|step| matches!(step, Step::Ask(Ask::Posts(_)))));
        let steps = app.receive(&Ask::Online, Ok(Answer::Online(vec![])));
        assert_eq!(steps, [], "asked once");
        app.receive(&Ask::Thread(5), Ok(Answer::Thread(post(5, &[8, 9, 10]))));
        let thread = app.view(&WINDOW)["thread"].clone();
        assert!(thread["copy"].is_null());
        assert_eq!(thread["replies"].as_array().map(Vec::len), Some(3));
    }

    #[test]
    fn only_public_ones_and_only_for_members() {
        let mut guest = app();
        guest.receive(&Ask::Who, Ok(Answer::Member(None)));
        let steps = open(&mut guest, "/posts/5", post(5, &[]));
        assert_eq!(written(&steps), None);

        let (mut app, _) = reader();
        let mut hidden = post(5, &[8, 9]);
        hidden["replies"][0]["visibility"] = json!("hidden");
        let steps = app.receive(&Ask::Thread(5), Ok(Answer::Thread(hidden.clone())));
        let text = written(&steps).expect("a copy");
        let copies: Value = serde_json::from_str(&text).unwrap();
        let copies = copies.as_object().unwrap().values().next().unwrap();
        let kept = copies["posts"][0]["post"]["replies"].as_array().unwrap();
        assert_eq!(kept.len(), 1);
        hidden["visibility"] = json!("hidden");
        let steps = app.receive(&Ask::Thread(5), Ok(Answer::Thread(hidden)));
        assert_eq!(written(&steps).as_deref(), Some(""), "nothing is left");
    }

    #[test]
    fn a_post_that_is_not_there_any_more_has_no_copy() {
        let (mut app, _) = reader();
        let gone = Err(ForumError::Http(404, "gone".into()));
        let steps = app.receive(&Ask::Thread(5), gone);
        assert_eq!(written(&steps).as_deref(), Some(""));
    }

    #[test]
    fn they_go_with_their_member() {
        let (mut app, text) = reader();
        let steps = app.receive(&Ask::SignOut, Ok(Answer::Member(None)));
        assert_eq!(written(&steps).as_deref(), Some(""));

        // The session ran out while the app was closed.
        let mut app = without_a_line(&text);
        let steps = app.receive(&Ask::Who, Ok(Answer::Member(None)));
        assert_eq!(written(&steps).as_deref(), Some(""));

        let mut app = without_a_line(&text);
        let fern = json!({ "id": 888, "username": "fern", "role": "member" });
        let steps = app.receive(&Ask::Who, Ok(Answer::Member(Some(fern))));
        assert_eq!(written(&steps).as_deref(), Some(""));
        assert_eq!(try_to_open(&mut app, 5)["status"], "failed");
    }

    #[test]
    fn blocking_somebody_drops_theirs() {
        let (mut app, _) = reader();
        let mut one = post(6, &[8]);
        one["replies"][0]["author"] = json!({ "id": 3, "username": "Toad" });
        open(&mut app, "/posts/6", one);
        let toad = Change::Block {
            member: 3,
            name: "Toad".into(),
        };
        let steps = app.receive(
            &Ask::Change(toad),
            Ok(Answer::Changed(json!({ "ok": true }))),
        );
        let copies: Value = serde_json::from_str(&written(&steps).expect("less")).unwrap();
        let copies = copies.as_object().unwrap().values().next().unwrap();
        assert_eq!(copies["posts"][0]["post"]["replies"], json!([]));
    }

    #[test]
    fn going_back_after_blocking_shows_nothing_of_theirs() {
        let (mut app, _) = reader();
        let mut one = post(6, &[]);
        one["author"] = json!({ "id": 3, "username": "Toad" });
        open(&mut app, "/posts/6", one);
        let mut other = post(7, &[8]);
        other["replies"][0]["author"] = json!({ "id": 3, "username": "Toad" });
        open(&mut app, "/posts/7", other);
        let toad = Change::Block {
            member: 3,
            name: "Toad".into(),
        };
        let steps = app.receive(
            &Ask::Change(toad),
            Ok(Answer::Changed(json!({ "ok": true }))),
        );
        assert!(app.page(6).is_none(), "their own post closes");
        assert!(app.page(7).expect("still open").replies.is_empty());
        assert!(!steps.contains(&Step::Ask(Ask::Thread(6))), "{steps:?}");
    }

    #[test]
    fn the_forum_says_which_may_stay() {
        let (_, text) = reader();
        let mut app = without_a_line(&text);
        let ask = Ask::StillVisible(vec![(5, vec![8, 9])]);
        let steps = member(&mut app);
        assert!(steps.contains(&Step::Ask(ask.clone())), "{steps:?}");
        assert_eq!(app.receive(&ask, gone()), [], "nothing changes");
        let some = json!({ "threads": [{ "id": 5, "visible": true, "replies": [9] }] });
        app.receive(&ask, Ok(Answer::StillVisible(some)));
        assert_eq!(app.copy_of(5).unwrap().0["replies"][0]["id"], 9);
        let steps = app.receive(&ask, Ok(Answer::StillVisible(json!("soup"))));
        assert_eq!(written(&steps).as_deref(), Some(""));
    }

    #[test]
    fn old_ones_and_too_many_go() {
        let copy = |id: i64, at: i64, bytes| Copy {
            id,
            at,
            bytes,
            post: json!({ "id": id }),
        };
        let now = now();
        let mut copies = Copies {
            member: 7,
            posts: (0..60).map(|id| copy(id, now - id, 10)).collect(),
        };
        copies.posts.push(copy(99, now - KEPT_MS - 1, 10));
        copies.posts.push(copy(98, now + 2 * CLOCK_SLACK_MS, 10));
        copies.sort_out(now);
        assert_eq!(copies.posts.len(), MOST);
        assert_eq!(copies.posts[0].id, 0);
        copies.posts[1].bytes = MOST_BYTES;
        copies.sort_out(now);
        assert_eq!(copies.posts.len(), 1);
    }

    #[test]
    fn a_copy_has_no_words_of_the_post_it_answers() {
        let mut one = post(9, &[]);
        one["parent"] = json!({ "id": 5, "body": "a secret, later" });
        let kept = clean(&one).expect("public");
        assert_eq!(kept["parent"], json!({ "id": 5, "body": "" }));
    }

    #[test]
    fn a_forum_with_trouble_is_not_a_missing_line() {
        let (_, text) = reader();
        let mut app = without_a_line(&text);
        try_to_open(&mut app, 5);
        let online = || Ok(Answer::Online(vec![]));
        let again = Step::Ask(Ask::Thread(5));
        assert!(app.receive(&Ask::Online, online()).contains(&again));
        let busy = Err(ForumError::Http(503, "resting".into()));
        app.receive(&Ask::Thread(5), busy);
        app.saved.next_try = 0;
        assert!(!app.receive(&Ask::Online, online()).contains(&again));
        app.receive(&Ask::Thread(5), gone());
        assert!(app.receive(&Ask::Online, online()).contains(&again));
        app.receive(&Ask::Thread(5), gone());
        let steps = app.receive(&Ask::Online, online());
        assert!(!steps.contains(&again), "not twice in a minute");
    }

    #[test]
    fn asking_with_an_old_session_signs_out() {
        let (mut app, _) = reader();
        let over = Err(ForumError::Http(401, "sign in".into()));
        let steps = app.receive(&Ask::StillVisible(vec![(5, vec![])]), over);
        assert_eq!(written(&steps).as_deref(), Some(""));
        assert!(app.me.is_none());
    }

    #[test]
    fn a_title_is_the_first_line_without_marks() {
        let of = |body: &str| title(&json!({ "body": body }));
        assert_eq!(of("\n\n## > soup day\nmore").as_deref(), Some("soup day"));
        assert_eq!(of("  \n"), None);
        assert!(!of("||the frog did it||").unwrap().contains("frog"));
    }
}
