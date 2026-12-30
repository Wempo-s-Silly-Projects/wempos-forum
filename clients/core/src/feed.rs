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

//! What the post list is showing: which board, which posts, what is still on
//! its way. It never talks to the network itself. Every step that needs the
//! forum answers a `FeedRequest`, the app asks `ForumClient::feed`, and hands
//! the answer back to `receive`. `view` is the state that
//! `clients/screens/posts.js` draws, the same on a desktop and on a phone.

use reqwest::Url;
use serde::Deserialize;
use serde_json::{json, Value};
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

use crate::error::ForumError;

/// The answer of `GET /api/posts`. Posts stay the JSON the forum sent, since
/// the screen reads the API's own field names.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedPage {
    pub posts: Vec<Value>,
    pub next_before: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct FeedRequest {
    board: Option<String>,
    before: Option<String>,
    turn: u64,
}

impl FeedRequest {
    /// Adds `/api/posts` and what to ask for to the forum's address.
    pub(crate) fn url(&self, origin: &Url) -> Result<Url, ForumError> {
        let mut url = origin
            .join("/api/posts")
            .map_err(|error| ForumError::Network(error.to_string()))?;
        for (name, value) in [("board", &self.board), ("before", &self.before)] {
            if let Some(value) = value {
                url.query_pairs_mut().append_pair(name, value);
            }
        }
        Ok(url)
    }
}

#[derive(Debug, Clone, PartialEq, Default)]
enum Status {
    #[default]
    Loading,
    Ready,
    Failed(String),
}

#[derive(Debug, Clone, Default)]
pub struct Feed {
    board: Option<String>,
    posts: Vec<Value>,
    next: Option<String>,
    open_post: Option<i64>,
    status: Status,
    loading_more: bool,
    /// Counts the lists asked for, so a slow answer for a board you already
    /// left is dropped.
    turn: u64,
}

impl Feed {
    pub fn open_board(&mut self, board: Option<String>) -> FeedRequest {
        *self = Feed {
            board,
            turn: self.turn + 1,
            ..Feed::default()
        };
        self.request(None)
    }

    pub fn reload(&mut self) -> FeedRequest {
        self.open_board(self.board.clone())
    }

    /// Nothing to ask when everything is here or already on its way.
    pub fn load_more(&mut self) -> Option<FeedRequest> {
        if self.loading_more || self.status != Status::Ready {
            return None;
        }
        let next = self.next.clone()?;
        self.loading_more = true;
        Some(self.request(Some(next)))
    }

    pub fn toggle_post(&mut self, id: i64) {
        self.open_post = (self.open_post != Some(id)).then_some(id);
    }

    pub fn receive(&mut self, request: &FeedRequest, answer: Result<FeedPage, ForumError>) {
        if request.turn != self.turn {
            return;
        }
        self.loading_more = false;
        match answer {
            Ok(page) => {
                // A post that got a reply in between can come twice.
                let known = |posts: &[Value], post: &Value| {
                    posts.iter().any(|other| other["id"] == post["id"])
                };
                for post in page.posts {
                    if !known(&self.posts, &post) {
                        self.posts.push(post);
                    }
                }
                self.next = page.next_before;
                self.status = Status::Ready;
            }
            Err(error) => {
                self.status = Status::Failed(error.message());
            }
        }
    }

    pub fn view(&self, now: OffsetDateTime) -> Value {
        let (status, message) = match &self.status {
            Status::Loading => ("loading", None),
            Status::Ready => ("ready", None),
            Status::Failed(message) => ("failed", Some(message)),
        };
        json!({
            "status": status,
            "message": message,
            "board": self.board,
            "openPost": self.open_post,
            "hasMore": self.next.is_some(),
            "loadingMore": self.loading_more,
            "posts": self.posts.iter().map(|post| with_age(post, now)).collect::<Vec<_>>(),
        })
    }

    fn request(&self, before: Option<String>) -> FeedRequest {
        FeedRequest {
            board: self.board.clone(),
            before,
            turn: self.turn,
        }
    }
}

/// The post plus `minutesAgo`. A clock that runs behind says 0, never less.
fn with_age(post: &Value, now: OffsetDateTime) -> Value {
    let written = post["createdAt"]
        .as_str()
        .and_then(|text| OffsetDateTime::parse(text, &Rfc3339).ok());
    let mut post = post.clone();
    if let (Some(written), Some(fields)) = (written, post.as_object_mut()) {
        let minutes = (now - written).whole_minutes().max(0);
        fields.insert("minutesAgo".into(), minutes.into());
    }
    post
}

#[cfg(test)]
mod tests {
    use super::*;
    use time::macros::datetime;

    fn page(ids: &[i64], next: Option<&str>) -> Result<FeedPage, ForumError> {
        Ok(FeedPage {
            posts: ids
                .iter()
                .map(|id| json!({ "id": id, "createdAt": "2026-12-30T10:00:00.000Z" }))
                .collect(),
            next_before: next.map(str::to_owned),
        })
    }

    fn ids(feed: &Feed) -> Vec<i64> {
        let view = feed.view(OffsetDateTime::UNIX_EPOCH);
        let posts = view["posts"].as_array().expect("posts");
        posts
            .iter()
            .filter_map(|post| post["id"].as_i64())
            .collect()
    }

    #[test]
    fn asks_for_a_board_and_the_next_page() {
        let origin: Url = "https://forum.example".parse().expect("a url");
        let mut feed = Feed::default();
        let first = feed.open_board(Some("game-dev".into()));
        let url = first.url(&origin).expect("joins");
        assert_eq!(
            url.as_str(),
            "https://forum.example/api/posts?board=game-dev"
        );
        feed.receive(&first, page(&[3, 2], Some("0_9&9_2")));
        let more = feed.load_more().expect("there is more");
        let url = more.url(&origin).expect("joins");
        assert_eq!(url.query(), Some("board=game-dev&before=0_9%269_2"));
        assert_eq!(feed.load_more(), None, "asked once, not twice");
        feed.receive(&more, page(&[2, 1], None));
        assert_eq!(ids(&feed), [3, 2, 1], "a post that comes twice shows once");
        assert_eq!(feed.load_more(), None);
    }

    #[test]
    fn a_late_answer_for_a_board_you_left_is_dropped() {
        let mut feed = Feed::default();
        let slow = feed.open_board(Some("help".into()));
        let quick = feed.open_board(None);
        feed.receive(&quick, page(&[1], None));
        feed.receive(&slow, page(&[9], None));
        assert_eq!(ids(&feed), [1]);
    }

    #[test]
    fn a_failure_says_why_and_can_be_tried_again() {
        let mut feed = Feed::default();
        let request = feed.reload();
        feed.receive(&request, Err(ForumError::Http(503, "back in a bit".into())));
        let view = feed.view(OffsetDateTime::UNIX_EPOCH);
        assert_eq!(view["status"], "failed");
        assert_eq!(view["message"], "503: back in a bit");
        let again = feed.reload();
        feed.receive(&again, page(&[1], None));
        assert_eq!(feed.view(OffsetDateTime::UNIX_EPOCH)["status"], "ready");
    }

    #[test]
    fn posts_get_an_age_and_open_one_at_a_time() {
        let mut feed = Feed::default();
        let request = feed.reload();
        feed.receive(&request, page(&[1], None));
        let view = feed.view(datetime!(2026-12-30 11:30 UTC));
        assert_eq!(view["posts"][0]["minutesAgo"], 90);
        let early = feed.view(datetime!(2026-12-30 09:00 UTC));
        assert_eq!(early["posts"][0]["minutesAgo"], 0);
        feed.toggle_post(1);
        assert_eq!(feed.view(datetime!(2026-12-30 11:30 UTC))["openPost"], 1);
        feed.toggle_post(1);
        assert!(feed.view(datetime!(2026-12-30 11:30 UTC))["openPost"].is_null());
    }
}
