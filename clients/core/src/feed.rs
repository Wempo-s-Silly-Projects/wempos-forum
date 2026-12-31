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

//! The posts of one board: which ones are here and what is still on its way.
//! It never talks to the network itself: every step that needs the forum
//! answers a `FeedRequest`, and the answer comes back to `receive`.

use reqwest::Url;
use serde::{Deserialize, Deserializer};
use serde_json::Value;

use crate::error::ForumError;

/// The answer of `GET /api/posts`. Posts stay the JSON the forum sent, since
/// the screen reads the API's own field names.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedPage {
    #[serde(alias = "bookmarks")]
    pub posts: Vec<Value>,
    /// Older forums send a number.
    #[serde(default, deserialize_with = "cursor")]
    pub next_before: Option<String>,
}

fn cursor<'de, D: Deserializer<'de>>(from: D) -> Result<Option<String>, D::Error> {
    Ok(match Value::deserialize(from)? {
        Value::Null => None,
        Value::String(text) => Some(text),
        other => Some(other.to_string()),
    })
}

/// A list that's the member's own.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Own {
    /// What they wrote.
    Mine,
    /// What they saved, posts and replies.
    Saved,
}

#[derive(Debug, Clone, PartialEq)]
pub struct FeedRequest {
    board: Option<String>,
    newest: bool,
    own: Option<Own>,
    before: Option<String>,
    turn: u64,
}

impl FeedRequest {
    /// Adds where the list is and what to ask for to the forum's address.
    pub(crate) fn url(&self, origin: &Url) -> Result<Url, ForumError> {
        let mut url = origin
            .join(match self.own {
                Some(Own::Saved) => "/api/me/bookmarks",
                _ => "/api/posts",
            })
            .map_err(|error| ForumError::Network(error.to_string()))?;
        let asked = [
            ("board", self.board.as_deref()),
            ("mine", (self.own == Some(Own::Mine)).then_some("1")),
            ("sort", self.newest.then_some("new")),
            ("before", self.before.as_deref()),
        ];
        for (name, value) in asked {
            if let Some(value) = value {
                url.query_pairs_mut().append_pair(name, value);
            }
        }
        Ok(url)
    }
}

#[derive(Debug, Clone, PartialEq, Default)]
pub enum Status {
    #[default]
    Loading,
    Ready,
    Failed(String),
}

impl Status {
    /// Its name for a screen, and what went wrong.
    pub fn said(&self) -> (&'static str, Option<&str>) {
        match self {
            Status::Loading => ("loading", None),
            Status::Ready => ("ready", None),
            Status::Failed(message) => ("failed", Some(message)),
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct Feed {
    pub board: Option<String>,
    /// The newest first, instead of where something last happened.
    pub newest: bool,
    pub own: Option<Own>,
    pub posts: Vec<Value>,
    next: Option<String>,
    pub status: Status,
    pub loading_more: bool,
    /// Older posts were asked for and there are none left.
    pub ended: bool,
    /// Counts the lists asked for, so a slow answer for a board you already
    /// left is dropped.
    turn: u64,
}

impl Feed {
    pub fn open(&mut self, board: Option<String>, newest: bool) -> FeedRequest {
        *self = Feed {
            board,
            newest,
            turn: self.turn + 1,
            ..Feed::default()
        };
        self.request(None)
    }

    pub fn reload(&mut self) -> FeedRequest {
        let own = self.own;
        self.open(self.board.clone(), self.newest);
        self.own = own;
        self.request(None)
    }

    /// The member's own posts, or the ones they saved.
    pub fn open_own(&mut self, own: Own) -> FeedRequest {
        self.open(None, false);
        self.own = Some(own);
        self.request(None)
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

    pub fn has_more(&self) -> bool {
        self.next.is_some()
    }

    /// Answers what went wrong when the posts that are here can stay.
    pub fn receive(
        &mut self,
        request: &FeedRequest,
        answer: Result<FeedPage, ForumError>,
    ) -> Option<String> {
        if request.turn != self.turn {
            return None;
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
                self.ended = request.before.is_some() && self.next.is_none();
                self.status = Status::Ready;
                None
            }
            Err(error) if request.before.is_some() => Some(error.message()),
            Err(error) => {
                self.status = Status::Failed(error.message());
                None
            }
        }
    }

    fn request(&self, before: Option<String>) -> FeedRequest {
        FeedRequest {
            board: self.board.clone(),
            newest: self.newest,
            own: self.own,
            before,
            turn: self.turn,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn page(ids: &[i64], next: Option<&str>) -> Result<FeedPage, ForumError> {
        Ok(FeedPage {
            posts: ids.iter().map(|id| json!({ "id": id })).collect(),
            next_before: next.map(str::to_owned),
        })
    }

    fn ids(feed: &Feed) -> Vec<i64> {
        feed.posts
            .iter()
            .filter_map(|post| post["id"].as_i64())
            .collect()
    }

    #[test]
    fn asks_for_a_board_and_the_next_page() {
        let origin: Url = "https://forum.example".parse().expect("a url");
        let mut feed = Feed::default();
        let first = feed.open(Some("game-dev".into()), true);
        let url = first.url(&origin).expect("joins");
        assert_eq!(
            url.as_str(),
            "https://forum.example/api/posts?board=game-dev&sort=new"
        );
        feed.receive(&first, page(&[3, 2], Some("0_9&9_2")));
        let more = feed.load_more().expect("there is more");
        let url = more.url(&origin).expect("joins");
        assert_eq!(
            url.query(),
            Some("board=game-dev&sort=new&before=0_9%269_2")
        );
        assert_eq!(feed.load_more(), None, "asked once, not twice");
        feed.receive(&more, page(&[2, 1], None));
        assert_eq!(ids(&feed), [3, 2, 1], "a post that comes twice shows once");
        assert_eq!(feed.load_more(), None);
        assert!(feed.ended);
    }

    #[test]
    fn a_late_answer_for_a_board_you_left_is_dropped() {
        let mut feed = Feed::default();
        let slow = feed.open(Some("help".into()), false);
        let quick = feed.open(None, false);
        feed.receive(&quick, page(&[1], None));
        feed.receive(&slow, page(&[9], None));
        assert_eq!(ids(&feed), [1]);
    }

    #[test]
    fn a_failure_says_why_and_can_be_tried_again() {
        let down = || Err(ForumError::Http(503, "back in a bit".into()));
        let mut feed = Feed::default();
        let request = feed.reload();
        feed.receive(&request, down());
        assert_eq!(feed.status, Status::Failed("back in a bit".into()));
        let again = feed.reload();
        feed.receive(&again, page(&[1], Some("x")));
        assert_eq!(feed.status, Status::Ready);
        let more = feed.load_more().expect("there is more");
        assert_eq!(feed.receive(&more, down()), Some("back in a bit".into()));
        assert_eq!(ids(&feed), [1], "the posts that are here stay");
        assert!(feed.load_more().is_some(), "and the next try can work");
    }
}
