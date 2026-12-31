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

//! What a member can still read without a line, and the replies that wait for
//! one: the same file and rules as clients/cli/src/offline.js. Only for the
//! member who opened them, only public posts, the 50 newest, for two weeks.

use std::collections::{HashMap, HashSet};

use serde_json::{json, Map, Value};

use crate::commands::Fine;
use crate::forum::{change_kept, read_kept, OFFLINE};

const MOST_POSTS: usize = 50;
const MOST_REPLIES: usize = 200; // api/offline-visibility.js has the same
const KEPT_MS: i64 = 14 * 86_400_000;
const CLOCK_SLACK_MS: i64 = 60_000;
pub const RECHECK_MS: i64 = 3_600_000;

/// posts: { savedAt, post }. waiting: { key, path, json, at, trouble }.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Offline {
    pub posts: Vec<Value>,
    pub waiting: Vec<Value>,
    pub checked_at: i64,
}

fn is_public(post: &Value) -> bool {
    post.get("visibility").is_none_or(|seen| seen == "public")
}

fn list(value: &Value) -> Vec<Value> {
    value.as_array().cloned().unwrap_or_default()
}

pub fn read_offline(site: &str, me: Option<i64>, now: i64) -> Fine<Offline> {
    Ok(offline_in(&read_kept(OFFLINE)?, site, me, now))
}

fn offline_in(all: &Map<String, Value>, site: &str, me: Option<i64>, now: i64) -> Offline {
    let Some(mine) = all
        .get(site)
        .filter(|mine| me.is_some() && mine["me"].as_i64() == me)
    else {
        return Offline::default();
    };
    let mut posts = list(&mine["posts"]);
    posts.retain(|one| {
        let saved = one["savedAt"].as_i64().unwrap_or(0);
        one["post"].is_object() && now - saved <= KEPT_MS && saved <= now + CLOCK_SLACK_MS
    });
    Offline {
        posts,
        waiting: list(&mine["waiting"]),
        checked_at: mine["checkedAt"].as_i64().unwrap_or(0),
    }
}

pub fn change_offline(
    site: &str,
    me: Option<i64>,
    now: i64,
    change: impl FnOnce(&mut Offline),
) -> Fine<()> {
    let Some(id) = me else { return Ok(()) };
    change_kept(OFFLINE, |all| {
        let mut mine = offline_in(all, site, me, now);
        change(&mut mine);
        all.insert(site.into(), json!({ "posts": mine.posts, "waiting": mine.waiting, "checkedAt": mine.checked_at, "me": id }));
    })
}

pub fn forget_offline(site: &str) -> Fine<()> {
    if !read_kept(OFFLINE)?.contains_key(site) {
        return Ok(());
    }
    change_kept(OFFLINE, |all| {
        all.shift_remove(site);
    })
}

/// Puts the one just opened on top, or takes it out when it isn't public any more.
pub fn with_post(posts: &mut Vec<Value>, post: &Value, now: i64) {
    posts.retain(|one| one["post"]["id"] != post["id"]);
    if !post["id"].is_i64() || !is_public(post) {
        return;
    }
    let mut copy = post.clone();
    let mut replies = list(&post["replies"]);
    replies.retain(is_public);
    replies.truncate(MOST_REPLIES);
    copy["replies"] = replies.into();
    posts.insert(0, json!({ "savedAt": now, "post": copy }));
    posts.truncate(MOST_POSTS);
}

fn keep_replies(one: &mut Value, stays: impl Fn(&Value) -> bool) {
    if let Some(replies) = one["post"]["replies"].as_array_mut() {
        replies.retain(stays);
    }
}

/// Takes out anything a member wrote: for when you block them.
pub fn without_author(posts: &mut Vec<Value>, id: i64) {
    let is_other = |post: &Value| post["author"]["id"] != id;
    posts.retain(|one| is_other(&one["post"]));
    for one in posts {
        keep_replies(one, is_other);
    }
}

/// What to ask POST /api/posts/still-visible.
pub fn ask_visible(posts: &[Value]) -> Value {
    let ids = |replies: &Value| -> Vec<Value> {
        list(replies).iter().map(|one| one["id"].clone()).collect()
    };
    let threads: Vec<Value> = posts
        .iter()
        .map(|one| json!({ "id": one["post"]["id"], "replies": ids(&one["post"]["replies"]) }))
        .collect();
    json!({ "threads": threads })
}

/// What stays after its answer. One that makes no sense drops everything.
pub fn still_visible(posts: &mut Vec<Value>, answer: &Value) {
    let allowed: HashMap<i64, HashSet<i64>> = list(&answer["threads"])
        .iter()
        .filter(|one| one["visible"] == true)
        .filter_map(|one| {
            let replies = one["replies"].as_array()?;
            Some((
                one["id"].as_i64()?,
                replies.iter().filter_map(Value::as_i64).collect(),
            ))
        })
        .collect();
    posts.retain_mut(|one| {
        let found = one["post"]["id"].as_i64().and_then(|id| allowed.get(&id));
        if let Some(replies) = found {
            keep_replies(one, |reply| {
                reply["id"].as_i64().is_some_and(|id| replies.contains(&id))
            });
        }
        found.is_some()
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_only_what_you_may_see() {
        let mut posts = vec![];
        let post = json!({ "id": 1, "body": "x", "author": { "id": 3 }, "replies": [
            { "id": 2, "author": { "id": 4 } }, { "id": 3, "author": { "id": 5 }, "visibility": "hidden" }, { "id": 4, "author": { "id": 5 } },
        ] });
        with_post(&mut posts, &post, 9);
        assert_eq!(
            ask_visible(&posts),
            json!({ "threads": [{ "id": 1, "replies": [2, 4] }] })
        );
        without_author(&mut posts, 4);
        assert_eq!(
            ask_visible(&posts),
            json!({ "threads": [{ "id": 1, "replies": [4] }] })
        );
        let answer = json!({ "threads": [{ "id": 1, "visible": true, "replies": [] }] });
        still_visible(&mut posts, &answer);
        assert_eq!(posts[0]["post"]["replies"], json!([]));
        with_post(&mut posts, &json!({ "id": 1, "visibility": "hidden" }), 9);
        assert!(posts.is_empty());
        with_post(&mut posts, &post, 9);
        still_visible(&mut posts, &json!({ "oops": 1 }));
        assert!(posts.is_empty());
    }
}
