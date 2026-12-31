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

//! What happened since the member was last here: replies, mentions and what the
//! team did. The same rows as `public/js/members/notification-rows.js`, and
//! like there, replies to one post share a row.

use jiff::Timestamp;
use serde_json::{json, Value};

use crate::card::board_label;
use crate::error::ForumError;
use crate::feed::Status;
use crate::member::Seen;
use crate::text::{mask_spoilers, one_line};
use crate::words::Words;

/// The forum keeps codes, so everybody reads them in their own language.
const CODES: [(&str, &str); 9] = [
    ("dsa:received", "dsaReports.received"),
    ("dsa:actioned", "dsaReports.actioned"),
    ("dsa:dismissed", "dsaReports.dismissed"),
    ("takeitdown:new", "takeItDown.ownerNotification"),
    ("takeitdown:waiting", "takeItDown.waitingNotification"),
    ("solved:answer", "solved.notification"),
    ("bookmark:reminder", "bookmarkReminder.notification"),
    ("approval:post", "postApprovals.notification"),
    ("assign:post", "assign.notification"),
];

#[derive(Debug, Clone, PartialEq)]
struct Row {
    id: i64,
    post: Option<i64>,
    /// The reply it's about, when it's about one.
    reply: Option<i64>,
    label: Option<String>,
    preview: String,
    when: Option<Timestamp>,
    /// How many of them are still unread.
    unread: u64,
    count: u64,
}

#[derive(Debug, Default)]
pub struct Bell {
    rows: Vec<Row>,
    pub status: Status,
    /// Only what isn't read yet.
    pub unread_only: bool,
}

/// The forum cuts previews short, maybe in the middle of a spoiler: nothing
/// after a lone || is shown.
fn preview(text: &str) -> String {
    let masked = mask_spoilers(text);
    match masked.split_once("||") {
        Some((before, _)) => format!("{}\u{2026}", one_line(before)),
        None => one_line(&masked),
    }
}

/// What a label says. Codes the app doesn't know stay as they are.
fn label_text(label: &str, on_post: bool, words: &Words) -> String {
    if let Some((_, key)) = CODES.iter().find(|(code, _)| *code == label) {
        return words.fill(key, &[]);
    }
    let known = || {
        if let Some((post, law)) = label.strip_prefix("dsa:hidden:")?.split_once(':') {
            let law = law.trim();
            return Some(match law {
                "" => words.fill("dsaReports.authorHiddenNoLaw", &[("post", post)]),
                law => words.fill("dsaReports.authorHidden", &[("post", post), ("law", law)]),
            });
        }
        None
    };
    let welcome = || {
        let note = label.strip_prefix("welcome:").filter(|_| !on_post)?.trim();
        Some(match note {
            "" => words.fill("welcome.message", &[]),
            note => note.to_owned(),
        })
    };
    let hidden =
        || (label == "flags:hidden" && !on_post).then(|| words.fill("flagHide.notification", &[]));
    let board = |code: &str, key: &str| {
        let slug = label.strip_prefix(code).filter(|_| on_post)?;
        let name = board_label(slug, words)?;
        Some(words.fill(key, &[("board", &name)]))
    };
    let follow = || {
        let username = label.strip_prefix("New thread from ")?;
        Some(words.fill("bell.followThread", &[("username", username)]))
    };
    known()
        .or_else(welcome)
        .or_else(hidden)
        .or_else(|| board("move:board:", "moveBoard.notification"))
        .or_else(|| board("boardwatch:", "boardWatch.notification"))
        .or_else(follow)
        .unwrap_or_else(|| label.to_owned())
}

/// Replies to the same post share a row, where the newest of them is.
fn grouped(items: &[Value]) -> Vec<Row> {
    let mut rows: Vec<Row> = Vec::new();
    for item in items {
        let above_zero = |name: &str| item[name].as_i64().filter(|id| *id > 0);
        let post = above_zero("targetPostId");
        let label = item["label"].as_str().filter(|label| !label.is_empty());
        let unread = u64::from(item["read"] != true);
        if let (Some(post), None) = (post, label) {
            let same = |row: &&mut Row| row.label.is_none() && row.post == Some(post);
            if let Some(row) = rows.iter_mut().find(same) {
                row.count += 1;
                row.unread += unread;
                continue;
            }
        }
        rows.push(Row {
            id: item["id"].as_i64().unwrap_or_default(),
            post,
            reply: above_zero("replyId").filter(|reply| Some(*reply) != post),
            label: label.map(str::to_owned),
            preview: preview(item["postPreview"].as_str().unwrap_or_default()),
            when: item["createdAt"]
                .as_str()
                .and_then(|time| time.parse().ok()),
            unread,
            count: 1,
        });
    }
    rows
}

/// What a press on a row does: what to tell the forum, and the post to open.
pub struct Opened {
    pub seen: Option<Seen>,
    /// How many of them were still unread.
    pub unread: u64,
    pub post: Option<(i64, Option<i64>)>,
}

impl Bell {
    pub fn receive(&mut self, answer: Result<Vec<Value>, ForumError>) -> Option<String> {
        match answer {
            Ok(items) => {
                self.rows = grouped(&items);
                self.status = Status::Ready;
                None
            }
            // What's here is better than nothing.
            Err(error) if self.status == Status::Ready => Some(error.message()),
            Err(error) => {
                self.status = Status::Failed(error.message());
                None
            }
        }
    }

    pub fn open(&mut self, id: i64) -> Option<Opened> {
        let row = self.rows.iter_mut().find(|row| row.id == id)?;
        let unread = std::mem::take(&mut row.unread);
        let many = row.count > 1;
        let seen = match row.post {
            Some(post) if many => Seen::Thread(post),
            _ => Seen::One(row.id),
        };
        Some(Opened {
            seen: (unread > 0).then_some(seen),
            unread,
            post: row.post.map(|post| (post, row.reply)),
        })
    }

    pub fn read_all(&mut self) {
        for row in &mut self.rows {
            row.unread = 0;
        }
    }

    pub fn view(&self, words: &Words, now: Timestamp) -> Value {
        let (status, message) = self.status.said();
        let mut last = None;
        let shown = self
            .rows
            .iter()
            .filter(|row| !self.unread_only || row.unread > 0);
        let rows: Vec<Value> = shown
            .map(|row| {
                let day = row.when.map(|when| words.day(when, now));
                // A row without a date stays under the heading it's at.
                let heading = day.filter(|day| last != Some(*day));
                last = day.or(last);
                let text = match &row.label {
                    Some(label) => label_text(label, row.post.is_some(), words),
                    None if row.count > 1 && row.preview.is_empty() => {
                        words.count("bell.threadGroup", row.count)
                    }
                    None if row.count > 1 => words
                        .count("bell.threadGroupPreview", row.count)
                        .replace("{preview}", &row.preview),
                    None if row.preview.is_empty() => words.fill("bell.newReply", &[]),
                    None => words.fill("bell.newReplyPreview", &[("preview", &row.preview)]),
                };
                json!({
                    "id": row.id,
                    "day": heading.map(|key| words.fill(key, &[])),
                    "text": text,
                    "kind": if row.label.is_some() { "news" } else { "reply" },
                    "unread": row.unread > 0,
                    "post": row.post,
                    "ago": row.when.map(|when| words.ago(when, now)),
                    "full": row.when.map(|when| words.full(when)),
                })
            })
            .collect();
        json!({
            "status": status,
            "message": message,
            "rows": rows,
            "any": !self.rows.is_empty(),
            "unreadOnly": self.unread_only,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(id: i64, post: Option<i64>, label: Option<&str>, read: bool) -> Value {
        json!({ "id": id, "targetPostId": post, "replyId": post.map(|post| post * 10 + id), "label": label,
            "createdAt": "2026-12-30T12:00:00.000Z", "read": read, "postPreview": "hi **you** ||sec" })
    }

    fn now() -> Timestamp {
        "2026-12-30T12:05:00Z".parse().expect("a time")
    }

    #[test]
    fn replies_to_one_post_share_a_row() {
        let mut bell = Bell::default();
        let items = vec![
            item(9, Some(5), None, true),
            item(8, Some(5), Some("solved:answer"), true),
            item(7, Some(5), None, false),
            item(6, None, Some("welcome:"), false),
        ];
        bell.receive(Ok(items));
        let words = Words::new(["en"]);
        let view = bell.view(&words, now());
        let rows = view["rows"].as_array().expect("rows");
        assert_eq!(rows.len(), 3);
        assert_eq!(
            rows[0]["text"],
            "2 new replies on your post. latest: hi you\u{2026}"
        );
        assert_eq!(rows[0]["unread"], true, "one of them is");
        assert_eq!(rows[1]["text"], "your reply was picked as the answer!");
        assert_eq!(rows[0]["day"], "today");
        assert!(rows[1]["day"].is_null(), "one heading for a day");

        let opened = bell.open(9).expect("a row");
        assert_eq!(opened.seen, Some(Seen::Thread(5)));
        assert_eq!((opened.unread, opened.post), (1, Some((5, Some(59)))));
        assert_eq!(bell.open(9).expect("a row").seen, None, "told once");
        bell.unread_only = true;
        assert_eq!(bell.view(&words, now())["rows"][0]["id"], 6);
        assert!(bell.open(6).expect("a row").post.is_none());
    }

    #[test]
    fn labels_are_in_the_readers_language_and_unknown_ones_stay() {
        let words = Words::new(["en"]);
        let say = |label: &str, on_post: bool| label_text(label, on_post, &words);
        assert_eq!(say("New thread from Moss", true), "new post from @Moss");
        assert_eq!(
            say("boardwatch:help", true),
            "new post in help & questions".replace(
                "help & questions",
                &board_label("help", &words).expect("a board")
            )
        );
        assert_eq!(say("boardwatch:nope", true), "boardwatch:nope");
        assert_eq!(say("welcome: hey you ", false), "hey you");
        assert!(say("dsa:hidden:12: some law", false).contains("(some law)"));
        assert_eq!(
            say("You were mentioned by Moss", true),
            "You were mentioned by Moss"
        );
    }

    #[test]
    fn a_failure_keeps_the_rows_that_are_here() {
        let mut bell = Bell::default();
        let down = || Err(ForumError::Http(503, "back in a bit".into()));
        bell.receive(down());
        assert_eq!(bell.status, Status::Failed("back in a bit".into()));
        bell.receive(Ok(vec![item(1, None, Some("hi"), false)]));
        assert_eq!(bell.receive(down()), Some("back in a bit".into()));
        assert_eq!(bell.status, Status::Ready);
    }
}
