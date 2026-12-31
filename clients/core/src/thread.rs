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

//! One post on its own page: the post, its replies, the replies to those, and
//! finding your way in them. Like `Feed` it only keeps what is here and
//! answers what to ask for; `public/js/read/thread-tools.js` has the same
//! rules for the website.

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use crate::app::Ask;
use crate::error::ForumError;
use crate::feed::Status;
use crate::text::mask_spoilers;

/// From this many replies on there's something to jump over.
pub const FEW: usize = 3;
pub const ENOUGH_TO_LIST: usize = 8;
const LIKES_FOR_TOP: u64 = 2;

/// The replies to one reply.
#[derive(Debug, Clone, Default)]
pub struct Under {
    pub open: bool,
    /// None while they're on their way.
    pub replies: Option<Vec<Value>>,
}

#[derive(Debug, Clone, Default)]
pub struct Thread {
    pub id: i64,
    pub status: Status,
    /// The forum says there's no such post, or not for you.
    pub gone: bool,
    /// There was no line to load it.
    pub offline: bool,
    /// This is a copy from then, in milliseconds.
    pub saved_at: Option<i64>,
    pub post: Value,
    pub replies: Vec<Value>,
    pub under: HashMap<i64, Under>,
    pub tags: Vec<Value>,
    /// Other posts to read next.
    pub suggested: Vec<Value>,
    older: Option<i64>,
    pub loading_older: bool,
    /// The newest reply that was here the last time.
    pub seen: Option<i64>,
    /// The card you jumped to last.
    pub at: Option<i64>,
    /// Only the replies with these words in them.
    pub filter: String,
    /// The reply a link was about, until it's here.
    linked: Option<i64>,
    /// The reply that is being answered, instead of the post itself.
    pub answering: Option<i64>,
    /// Whoever is signed in: their own replies are nothing new to them.
    pub me: Option<i64>,
}

pub fn id_of(post: &Value) -> i64 {
    post["id"].as_i64().unwrap_or_default()
}

fn author_of(post: &Value) -> Option<i64> {
    post["author"]["id"].as_i64()
}

impl Thread {
    pub fn new(id: i64, linked: Option<i64>) -> Self {
        Self {
            id,
            linked,
            ..Self::default()
        }
    }

    /// Whoever wrote the post itself.
    pub fn starter(&self) -> Option<i64> {
        author_of(&self.post)
    }

    pub fn is_reply(&self) -> bool {
        self.post["parent"].is_object()
    }

    pub fn has_older(&self) -> bool {
        self.older.is_some()
    }

    /// Enough replies to look for one.
    pub fn can_filter(&self) -> bool {
        self.replies.len() + usize::from(self.has_older()) >= FEW
    }

    pub fn is_filtered(&self) -> bool {
        !self.filter.trim().is_empty()
    }

    /// The replies to show. Hidden spoilers don't count as words.
    pub fn shown(&self) -> impl Iterator<Item = &Value> {
        let filter = self.filter.to_lowercase();
        self.replies.iter().filter(move |reply| {
            let mut words = filter.split_whitespace().peekable();
            words.peek().is_none() || {
                let body = reply["body"].as_str().unwrap_or_default();
                let body = mask_spoilers(body).to_lowercase();
                words.all(|word| body.contains(word))
            }
        })
    }

    /// One of the replies on the page itself, or one whose own are open.
    pub fn has(&self, reply: i64) -> bool {
        self.under.contains_key(&reply) || self.replies.iter().any(|one| id_of(one) == reply)
    }

    pub fn newest(&self) -> i64 {
        self.replies.iter().map(id_of).max().unwrap_or_default()
    }

    pub fn is_new(&self, reply: &Value) -> bool {
        let own = self.me.is_some() && author_of(reply) == self.me;
        !own && self.seen.is_some_and(|seen| id_of(reply) > seen)
    }

    /// Answers the card to show, for a link to one reply.
    pub fn receive(&mut self, answer: Result<Value, ForumError>) -> Option<i64> {
        match answer {
            Ok(mut post) => {
                self.replies = match post["replies"].take() {
                    Value::Array(replies) => replies,
                    _ => vec![],
                };
                self.older = post["repliesNextBefore"].as_i64();
                self.post = post;
                self.status = Status::Ready;
                let linked = self.linked.take()?;
                self.at = self.replies.iter().map(id_of).find(|id| *id == linked);
                self.at
            }
            Err(error) => {
                self.gone = matches!(error, ForumError::Http(404, _));
                self.status = Status::Failed(error.message());
                None
            }
        }
    }

    /// The next answer brings this reply: go there.
    pub fn link(&mut self, reply: Option<i64>) {
        self.linked = reply;
    }

    /// Opens the replies to a reply, to be asked again.
    pub fn show_under(&mut self, id: i64) {
        self.under.entry(id).or_default().open = true;
    }

    /// A reply that was deleted.
    pub fn remove(&mut self, id: i64) {
        self.answering = self.answering.filter(|to| *to != id);
        self.replies.retain(|reply| id_of(reply) != id);
        for under in self.under.values_mut() {
            if let Some(replies) = &mut under.replies {
                replies.retain(|reply| id_of(reply) != id);
            }
        }
    }

    /// The post, its replies and theirs.
    pub fn all(&self) -> impl Iterator<Item = &Value> {
        let under = self.under.values();
        let under = under.flat_map(|under| under.replies.iter().flatten());
        std::iter::once(&self.post)
            .chain(&self.replies)
            .chain(under)
    }

    pub fn cards_mut(&mut self) -> impl Iterator<Item = &mut Value> {
        let under = self.under.values_mut();
        let under = under.flat_map(|under| under.replies.iter_mut().flatten());
        std::iter::once(&mut self.post)
            .chain(&mut self.replies)
            .chain(under)
    }

    pub fn load_older(&mut self) -> Option<Ask> {
        let before = self.older.filter(|_| !self.loading_older)?;
        self.loading_older = true;
        Some(Ask::Replies {
            to: self.id,
            before: Some(before),
        })
    }

    /// Opens the replies to a reply, or closes them.
    pub fn toggle_under(&mut self, id: i64) -> Option<Ask> {
        let known = self.under.contains_key(&id);
        let under = self.under.entry(id).or_default();
        under.open = !under.open;
        (!known).then_some(Ask::Replies {
            to: id,
            before: None,
        })
    }

    /// Answers the card to show: older replies start with the oldest one.
    pub fn receive_replies(
        &mut self,
        to: i64,
        before: Option<i64>,
        answer: Result<Value, ForumError>,
    ) -> Result<Option<i64>, String> {
        if before.is_none() && to == self.id {
            // Nobody asked for these: without an answer nothing changes.
            if let Ok(page) = answer {
                self.add_new(page);
            }
            return Ok(None);
        }
        if before.is_none() {
            return match answer {
                Ok(mut page) => {
                    let all = page["replies"].as_array().map(Vec::len);
                    let is_all = page["nextBefore"].is_null();
                    let reply = self.replies.iter_mut().find(|reply| id_of(reply) == to);
                    if let (Some(reply), Some(all), true) = (reply, all, is_all) {
                        reply["replyCount"] = all.into();
                    }
                    if let (Some(under), Value::Array(replies)) =
                        (self.under.get_mut(&to), page["replies"].take())
                    {
                        under.replies = Some(replies);
                    }
                    Ok(None)
                }
                // What's here is better than nothing.
                Err(_)
                    if self
                        .under
                        .get(&to)
                        .is_none_or(|under| under.replies.is_some()) =>
                {
                    Ok(None)
                }
                Err(error) => {
                    // The next press asks again.
                    self.under.remove(&to);
                    Err(error.message())
                }
            };
        }
        if to != self.id || before != self.older {
            return Ok(None);
        }
        self.loading_older = false;
        let mut page = answer.map_err(|error| error.message())?;
        self.older = page["nextBefore"].as_i64();
        let Value::Array(mut all) = page["replies"].take() else {
            return Ok(None);
        };
        let here: HashSet<i64> = self.replies.iter().map(id_of).collect();
        all.retain(|reply| !here.contains(&id_of(reply)));
        let first = all.first().map(id_of);
        all.append(&mut self.replies);
        self.replies = all;
        self.at = first.or(self.at);
        Ok(first)
    }

    /// The newest page of replies, asked for while the post was open: the ones
    /// that aren't here yet go below the others.
    fn add_new(&mut self, mut page: Value) {
        let Value::Array(mut all) = page["replies"].take() else {
            return;
        };
        let (newest, here) = (self.newest(), self.replies.len());
        let first = all.first().map(id_of).unwrap_or_default();
        let known: HashSet<i64> = self.replies.iter().map(id_of).collect();
        // An older one that isn't here comes with the button for those. One in
        // between had to wait until somebody approved it.
        let oldest = self.older.and(known.iter().min().copied());
        all.retain(|reply| {
            let id = id_of(reply);
            oldest.is_none_or(|oldest| id > oldest) && !known.contains(&id)
        });
        if all.is_empty() {
            return;
        }
        self.seen = self.seen.or(Some(newest));
        let count = self.post["replyCount"].as_u64();
        if let Some(count) = count {
            self.post["replyCount"] = (count + all.len() as u64).into();
        }
        let older = page["nextBefore"].as_i64();
        if here > 0 && first > newest && older.is_some() {
            // So many came at once that some between these and the others are missing.
            self.replies.clear();
            self.older = older;
            // The answer to an earlier question doesn't fit any more.
            self.loading_older = false;
        }
        for reply in all {
            let id = id_of(&reply);
            let after = self.replies.iter().rposition(|here| id_of(here) < id);
            self.replies.insert(after.map_or(0, |at| at + 1), reply);
        }
    }

    pub fn people(&self) -> usize {
        let names = std::iter::once(&self.post)
            .chain(&self.replies)
            .filter_map(|post| Some(post["author"]["username"].as_str()?.to_lowercase()));
        names.collect::<HashSet<_>>().len()
    }

    /// The reply people liked most, if a few did. The first one wins a tie.
    pub fn top_reply(&self) -> Option<&Value> {
        let likes = |reply: &Value| reply["likeCount"].as_u64().unwrap_or_default();
        self.replies
            .iter()
            .filter(|reply| likes(reply) >= LIKES_FOR_TOP)
            .reduce(|best, reply| {
                if likes(reply) > likes(best) {
                    reply
                } else {
                    best
                }
            })
    }

    fn by_starter(&self) -> impl Iterator<Item = i64> + '_ {
        let starter = self.starter();
        self.replies
            .iter()
            .filter(move |reply| starter.is_some() && author_of(reply) == starter)
            .map(id_of)
    }

    pub fn starter_replied(&self) -> bool {
        self.by_starter().next().is_some()
    }

    /// The next reply from whoever wrote the post; after the last one, the first.
    pub fn next_by_starter(&self) -> Option<i64> {
        let mut all = self.by_starter();
        let first = all.next()?;
        let here = std::iter::once(first).chain(all);
        here.skip_while(|id| Some(*id) != self.at)
            .nth(1)
            .or(Some(first))
    }

    /// Every card on the page from top to bottom.
    fn cards(&self) -> Vec<i64> {
        let replies = self.shown().flat_map(|reply| {
            let id = id_of(reply);
            let under = self.under.get(&id).filter(|under| under.open);
            let under = under.and_then(|under| under.replies.as_ref());
            std::iter::once(id).chain(under.into_iter().flatten().map(id_of))
        });
        std::iter::once(self.id).chain(replies).collect()
    }

    /// The card after the one you're at, or the one before it.
    pub fn step(&self, back: bool) -> Option<i64> {
        let cards = self.cards();
        let here = self
            .at
            .and_then(|at| cards.iter().position(|id| *id == at))
            .unwrap_or_default();
        let next = if back { here.checked_sub(1)? } else { here + 1 };
        cards.get(next).copied()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn reply(id: i64, author: i64, likes: u64) -> Value {
        json!({ "id": id, "author": { "id": author, "username": format!("M{author}") }, "likeCount": likes })
    }

    fn opened(linked: Option<i64>) -> Thread {
        let mut thread = Thread::new(1, linked);
        let shown = thread.receive(Ok(json!({
            "id": 1, "author": { "id": 7, "username": "m7" }, "repliesNextBefore": 5,
            "replies": [reply(5, 7, 0), reply(6, 8, 3), reply(8, 7, 3)],
        })));
        assert_eq!(shown, linked.filter(|id| *id == 6));
        thread
    }

    #[test]
    fn new_replies_come_below_the_others() {
        let mut thread = opened(None);
        thread.post["replyCount"] = json!(40);
        let ids = |thread: &Thread| thread.replies.iter().map(id_of).collect::<Vec<_>>();
        let page =
            json!({ "nextBefore": 5, "replies": [reply(7, 8, 0), reply(8, 7, 3), reply(9, 8, 0)] });
        assert_eq!(thread.receive_replies(1, None, Ok(page.clone())), Ok(None));
        assert_eq!(ids(&thread), [5, 6, 7, 8, 9], "7 was approved late");
        assert_eq!(thread.post["replyCount"], 42);
        assert!(thread.is_new(&thread.replies[4]) && !thread.is_new(&thread.replies[3]));
        thread.receive_replies(1, None, Ok(page)).unwrap();
        assert_eq!(ids(&thread), [5, 6, 7, 8, 9], "only once");
        let page = json!({ "nextBefore": 3, "replies": [reply(4, 8, 0), reply(5, 7, 0)] });
        thread.receive_replies(1, None, Ok(page)).unwrap();
        assert_eq!(ids(&thread)[0], 5, "4 comes with the older ones");
        assert!(thread.load_older().is_some());
        let down = Err(ForumError::Network("gone".into()));
        assert_eq!(thread.receive_replies(1, None, down), Ok(None));
        // More than a page came in between.
        let page = json!({ "nextBefore": 20, "replies": [reply(20, 8, 0), reply(21, 8, 0)] });
        thread.receive_replies(1, None, Ok(page)).unwrap();
        assert_eq!(ids(&thread), [20, 21]);
        assert_eq!(thread.older, Some(20));
        assert!(thread.load_older().is_some(), "the last question is void");
    }

    #[test]
    fn who_talks_and_what_people_liked_most() {
        let thread = opened(None);
        assert_eq!(thread.people(), 2, "M7 and m7 are one person");
        assert_eq!(thread.top_reply().map(id_of), Some(6));
        assert!(thread.starter_replied());
    }

    #[test]
    fn a_link_to_a_reply_goes_there_if_it_is_here() {
        assert_eq!(opened(Some(6)).at, Some(6));
        assert_eq!(opened(Some(99)).at, None);
    }

    #[test]
    fn jumping_around() {
        let mut thread = opened(None);
        assert_eq!(
            thread.step(false),
            Some(5),
            "from the post to its first reply"
        );
        assert_eq!(thread.step(true), None);
        assert_eq!(thread.next_by_starter(), Some(5));
        thread.at = Some(5);
        assert_eq!(thread.next_by_starter(), Some(8));
        thread.at = Some(8);
        assert_eq!(thread.next_by_starter(), Some(5), "and around again");
        assert_eq!(thread.step(false), None);
    }

    #[test]
    fn older_replies_go_on_top_and_only_once() {
        let mut thread = opened(None);
        let ask = thread.load_older();
        assert_eq!(
            ask,
            Some(Ask::Replies {
                to: 1,
                before: Some(5)
            })
        );
        assert_eq!(thread.load_older(), None);
        let page = json!({ "replies": [reply(3, 8, 0), reply(5, 7, 0)], "nextBefore": null });
        assert_eq!(thread.receive_replies(1, Some(5), Ok(page)), Ok(Some(3)));
        let ids: Vec<i64> = thread.replies.iter().map(id_of).collect();
        assert_eq!(ids, [3, 5, 6, 8]);
        assert!(!thread.has_older());
    }

    #[test]
    fn replies_to_a_reply_open_close_and_can_be_tried_again() {
        let down = || Err(ForumError::Http(503, "later".into()));
        let mut thread = opened(None);
        assert!(thread.toggle_under(6).is_some());
        assert!(thread.receive_replies(6, None, down()).is_err());
        assert!(thread.toggle_under(6).is_some(), "it asks again");
        let page = json!({ "replies": [reply(7, 9, 0)] });
        assert_eq!(thread.receive_replies(6, None, Ok(page)), Ok(None));
        assert_eq!(thread.cards(), [1, 5, 6, 7, 8]);
        assert_eq!(thread.toggle_under(6), None, "they're here already");
        assert_eq!(thread.cards(), [1, 5, 6, 8]);
    }

    #[test]
    fn a_post_that_is_not_there() {
        let mut thread = Thread::new(1, None);
        thread.receive(Err(ForumError::Http(404, "couldn't find that.".into())));
        assert!(thread.gone);
    }
}
