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

//! What a member does: signing in, liking, voting and writing. The forum
//! decides about all of it; this only knows how to ask, and what a post looks
//! like while the answer is on its way.

use std::fmt;

use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::compose::Poll;
use crate::more::Deed;
use crate::picture::Picture;
use crate::settings::{Body, Setting};

/// The longest a post or reply may be, as in `public/js/write/limits.js`.
const MOST: usize = 4750;
const MOST_FOR_STAFF: usize = 50_000;

/// A password, a code or a session: it never ends up in a log by accident.
#[derive(Clone, Default, PartialEq, Eq)]
pub struct Secret(pub String);

impl fmt::Debug for Secret {
    fn fmt(&self, out: &mut fmt::Formatter) -> fmt::Result {
        out.write_str("Secret")
    }
}

/// Where a text goes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum To {
    /// A new post. Forums before 2.4.1 have no boards.
    Board(Option<String>),
    /// A reply to a post or to another reply, written on the page of `page`.
    Reply { to: i64, page: i64 },
}

/// A member's own mark on a post. Only they see it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Mark {
    Save,
    Follow,
    Mute,
}

impl Mark {
    pub fn named(name: &str) -> Option<Self> {
        match name {
            "save" => Some(Self::Save),
            "follow" => Some(Self::Follow),
            "mute" => Some(Self::Mute),
            _ => None,
        }
    }

    /// Where the post says whether it's on.
    pub fn field(self) -> &'static str {
        match self {
            Self::Save => "viewerBookmarked",
            Self::Follow => "subscribed",
            Self::Mute => "viewerMuted",
        }
    }

    /// The text for after it's done.
    pub fn done(self, on: bool) -> &'static str {
        match (self, on) {
            (Self::Save, true) => "feed.bookmarkSaved",
            (Self::Save, false) => "feed.bookmarkRemoved",
            (Self::Follow, true) => "feed.subscribed",
            (Self::Follow, false) => "feed.unsubscribed",
            (Self::Mute, true) => "feed.threadMuted",
            (Self::Mute, false) => "feed.threadUnmuted",
        }
    }
}

/// Which notifications are read now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Seen {
    One(i64),
    /// All replies to this post.
    Thread(i64),
    All,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PollChange {
    Closed(bool),
    /// In so many seconds, or never.
    ClosesIn(Option<u32>),
}

/// Something a member changes on the forum.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Change {
    /// What a panel of the settings saves.
    Setting(Box<Setting>),
    /// "like", "dislike", or None to take it back.
    React {
        post: i64,
        value: Option<&'static str>,
    },
    Vote {
        post: i64,
        option: Option<i64>,
    },
    Mark {
        post: i64,
        mark: Mark,
        on: bool,
    },
    Edit {
        post: i64,
        body: String,
    },
    /// The same post with one box of its checklist ticked or not.
    Tick {
        post: i64,
        body: String,
    },
    Delete(i64),
    Report {
        post: i64,
        reason: String,
    },
    Seen(Seen),
    Write {
        to: To,
        body: String,
        /// The same for every try, so a shaky connection can't post it twice.
        key: String,
        pictures: Vec<Picture>,
        gifs: Vec<String>,
    },
    /// The poll of a post that was just made. `held`: the post waits for the team.
    Poll {
        post: i64,
        held: bool,
        poll: Poll,
    },
    /// Close the poll of this post, open it again, or let it close by itself.
    RunPoll {
        post: i64,
        to: PollChange,
    },
    /// Follow somebody, by their name in the address.
    Follow {
        name: String,
        on: bool,
    },
    Block {
        member: i64,
        name: String,
    },
    ReportMember {
        member: i64,
        reason: String,
    },
    WriteOnWall {
        member: i64,
        body: String,
    },
    /// Pin what somebody wrote on the member's own wall.
    PinNote {
        member: i64,
        note: i64,
        on: bool,
    },
    /// The post on top of the member's own page, or none.
    PinPost(Option<i64>),
    /// A folder for saved posts: a new one, or another name for this one.
    NameFolder {
        folder: Option<i64>,
        name: String,
    },
    DropFolder(i64),
    /// What to hear about from a board; "normal" is nothing of its own.
    WatchBoard {
        board: String,
        level: &'static str,
    },
    /// Put a saved post in a folder, or take it out.
    Shelve {
        folder: i64,
        post: i64,
        on: bool,
    },
    /// This saved reply was used.
    /// Something the owner switched on for posts.
    More {
        post: i64,
        deed: Deed,
    },
    UseReply(String),
    /// A picture for the gallery everybody can use, from the window with that place.
    Give {
        place: String,
        picture: Picture,
    },
}

/// Pictures that go along with a request, in the fields of a form.
#[derive(Clone, Copy)]
pub struct Files<'a> {
    pub field: &'static str,
    pub pictures: &'a [Picture],
    pub gifs: &'a [String],
}

/// Where a member's own folders for saved posts are.
pub const BOARD_WATCH: &str = "/api/board-watch";
pub const FOLDERS: &str = "/api/me/bookmark-folders";

impl Change {
    /// What to send: how, where and what.
    pub fn request(&self) -> (Method, String, Option<Value>) {
        match self {
            Self::Setting(setting) => (
                setting.method.clone(),
                setting.path.clone(),
                match &setting.body {
                    Body::Nothing => None,
                    Body::Json(body) => Some(body.clone()),
                    Body::Text(text) => Some(Value::String(text.clone())),
                },
            ),
            Self::React { post, value } => {
                let path = format!("/api/posts/{post}/reaction");
                match value {
                    Some(value) => (Method::PUT, path, Some(json!({ "value": value }))),
                    None => (Method::DELETE, path, None),
                }
            }
            Self::Vote { post, option } => {
                let path = format!("/api/posts/{post}/poll");
                match option {
                    Some(option) => (Method::PUT, path, Some(json!({ "optionId": option }))),
                    None => (Method::DELETE, path, None),
                }
            }
            Self::Mark { post, mark, on } => {
                let (method, path) = match mark {
                    Mark::Save => (Method::PUT, "bookmark"),
                    Mark::Follow => (Method::POST, "subscribe"),
                    Mark::Mute => (Method::PUT, "mute"),
                };
                let method = if *on { method } else { Method::DELETE };
                (method, format!("/api/posts/{post}/{path}"), None)
            }
            Self::Edit { post, body } | Self::Tick { post, body } => (
                Method::PATCH,
                format!("/api/posts/{post}"),
                Some(json!({ "body": body })),
            ),
            Self::Delete(post) => (Method::DELETE, format!("/api/posts/{post}"), None),
            Self::Report { post, reason } => (
                Method::POST,
                format!("/api/posts/{post}/reports"),
                Some(json!({ "reason": reason })),
            ),
            Self::Seen(seen) => {
                let what = match seen {
                    Seen::One(id) => format!("{id}/read"),
                    Seen::Thread(post) => format!("read-thread/{post}"),
                    Seen::All => "read-all".into(),
                };
                (Method::POST, format!("/api/me/notifications/{what}"), None)
            }
            Self::Poll { post, poll, .. } => (
                Method::POST,
                format!("/api/posts/{post}/poll"),
                Some(json!(poll)),
            ),
            Self::RunPoll { post, to } => {
                let to = match to {
                    PollChange::Closed(closed) => json!({ "closed": closed }),
                    PollChange::ClosesIn(seconds) => json!({ "closesIn": seconds }),
                };
                (Method::PATCH, format!("/api/posts/{post}/poll"), Some(to))
            }
            Self::Follow { name, on } => {
                let method = if *on { Method::POST } else { Method::DELETE };
                (method, format!("/api/users/{name}/follow"), None)
            }
            Self::Block { member, .. } => {
                (Method::POST, format!("/api/users/{member}/block"), None)
            }
            Self::ReportMember { member, reason } => (
                Method::POST,
                format!("/api/users/{member}/reports"),
                Some(json!({ "reason": reason })),
            ),
            Self::WriteOnWall { member, body } => (
                Method::POST,
                format!("/api/users/{member}/wall"),
                Some(json!({ "body": body })),
            ),
            Self::PinNote { note, on, .. } => {
                let method = if *on { Method::POST } else { Method::DELETE };
                (method, format!("/api/wall/{note}/pin"), None)
            }
            Self::PinPost(post) => {
                let path = "/api/me/profile-pin".into();
                match post {
                    Some(post) => (Method::PUT, path, Some(json!({ "postId": post }))),
                    None => (Method::DELETE, path, None),
                }
            }
            Self::NameFolder { folder, name } => {
                let name = Some(json!({ "name": name }));
                match folder {
                    Some(folder) => (Method::PATCH, format!("{FOLDERS}/{folder}"), name),
                    None => (Method::POST, FOLDERS.into(), name),
                }
            }
            Self::DropFolder(folder) => (Method::DELETE, format!("{FOLDERS}/{folder}"), None),
            Self::WatchBoard { board, level } => (
                Method::PUT,
                BOARD_WATCH.into(),
                Some(json!({ "board": board, "level": level })),
            ),
            Self::Shelve { folder, post, on } => {
                let method = if *on { Method::PUT } else { Method::DELETE };
                (method, format!("{FOLDERS}/{folder}/items/{post}"), None)
            }
            Self::More { post, deed } => deed.request(*post),
            Self::UseReply(id) => (Method::POST, format!("/api/canned-replies/{id}/use"), None),
            Self::Give { .. } => (Method::POST, "/api/gifs".into(), None),
            Self::Write { to, body, .. } => match to {
                To::Board(board) => {
                    let mut post = json!({ "body": body });
                    if let Some(board) = board {
                        post["board"] = json!(board);
                    }
                    (Method::POST, "/api/posts".into(), Some(post))
                }
                To::Reply { to, .. } => (
                    Method::POST,
                    format!("/api/posts/{to}/replies"),
                    Some(json!({ "body": body })),
                ),
            },
        }
    }

    pub fn files(&self) -> Option<Files<'_>> {
        let files = match self {
            Self::Write { pictures, gifs, .. } => Files {
                field: "images",
                pictures,
                gifs,
            },
            Self::Give { picture, .. } => Files {
                field: "gif",
                pictures: std::slice::from_ref(picture),
                gifs: &[],
            },
            Self::Setting(setting) => {
                let (field, picture) = setting.picture.as_ref()?;
                Files {
                    field,
                    pictures: std::slice::from_ref(picture),
                    gifs: &[],
                }
            }
            _ => return None,
        };
        Some(files).filter(|files| !files.pictures.is_empty() || !files.gifs.is_empty())
    }

    pub fn key(&self) -> Option<&str> {
        match self {
            Self::Write { key, .. } => Some(key),
            _ => None,
        }
    }
}

pub fn is_staff(member: &Value) -> bool {
    matches!(member["role"].as_str(), Some("owner" | "admin"))
}

/// How long a member's text may be, and how long this one is. An emoji counts
/// as two, the way the forum counts.
pub fn length(text: &str, member: &Value) -> (usize, usize) {
    let most = if is_staff(member) {
        MOST_FOR_STAFF
    } else {
        MOST
    };
    (text.encode_utf16().count(), most)
}

/// Switches a mark. Answers how it was.
pub fn mark(post: &mut Value, mark: Mark, on: bool) -> bool {
    let before = post[mark.field()] == true;
    post[mark.field()] = json!(on);
    before
}

/// A count the forum leaves out stays out.
fn add(count: &mut Value, by: i64) {
    if let Some(now) = count.as_i64() {
        *count = json!((now + by).max(0));
    }
}

/// The post as it is once the forum heard about this like. Answers what the
/// member thought of it before.
pub fn react(post: &mut Value, value: Option<&str>) -> Option<&'static str> {
    let before = ["like", "dislike"]
        .into_iter()
        .find(|name| post["viewerReaction"] == *name);
    for (name, count) in [("like", "likeCount"), ("dislike", "dislikeCount")] {
        let is = i64::from(value == Some(name));
        add(&mut post[count], is - i64::from(before == Some(name)));
    }
    post["viewerReaction"] = json!(value);
    before
}

/// The same for a vote. Answers the choice from before.
pub fn vote(post: &mut Value, option: Option<i64>) -> Option<i64> {
    let poll = &mut post["poll"];
    let before = poll["viewerOption"].as_i64();
    if !poll.is_object() || before == option {
        return before;
    }
    for choice in poll["options"].as_array_mut().into_iter().flatten() {
        let id = choice["id"].as_i64();
        let by = i64::from(id == option) - i64::from(id == before);
        add(&mut choice["count"], by);
    }
    let by = i64::from(option.is_some()) - i64::from(before.is_some());
    add(&mut poll["totalVotes"], by);
    poll["viewerOption"] = json!(option);
    before
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_secret_is_not_in_what_gets_printed() {
        assert_eq!(format!("{:?}", Secret("hunter2".into())), "Secret");
    }

    #[test]
    fn liking_disliking_and_taking_it_back() {
        let mut post = json!({ "likeCount": 2, "dislikeCount": 1, "viewerReaction": null });
        assert_eq!(react(&mut post, Some("like")), None);
        assert_eq!(react(&mut post, Some("dislike")), Some("like"));
        assert_eq!(
            post,
            json!({ "likeCount": 2, "dislikeCount": 2, "viewerReaction": "dislike" })
        );
        react(&mut post, None);
        assert_eq!(post["dislikeCount"], 1);
        let mut quiet = json!({ "viewerReaction": null });
        react(&mut quiet, Some("like"));
        assert!(quiet["likeCount"].is_null(), "no count, no made-up one");
    }

    #[test]
    fn moving_a_vote_counts_it_once() {
        let mut post = json!({ "poll": { "totalVotes": 3, "viewerOption": null,
            "options": [{ "id": 1, "count": 2 }, { "id": 2, "count": 1 }] } });
        assert_eq!(vote(&mut post, Some(1)), None);
        assert_eq!(vote(&mut post, Some(2)), Some(1));
        let poll = &post["poll"];
        assert_eq!(
            (&poll["totalVotes"], &poll["options"][1]["count"]),
            (&json!(4), &json!(2))
        );
        assert_eq!(vote(&mut post, None), Some(2));
        assert_eq!(post["poll"]["totalVotes"], 3);
        assert_eq!(vote(&mut json!({ "id": 1 }), Some(2)), None, "no poll");
    }

    #[test]
    fn a_text_is_counted_like_the_forum_does() {
        assert_eq!(
            length("hi \u{1f438}", &json!({ "role": "member" })),
            (5, MOST)
        );
        assert_eq!(length("", &json!({ "role": "owner" })).1, MOST_FOR_STAFF);
    }
}
