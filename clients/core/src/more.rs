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

//! What the features an owner can switch on add to a post: emoji reactions,
//! an answer, votes, a policy, a wiki, reminders and an address of its own.
//! The rules of `public/js/read/card-extras.js` and `thread-extras.js`; what a
//! member may do is always the forum's call.

use std::collections::HashSet;

use jiff::civil::time;
use jiff::tz::TimeZone;
use jiff::{Timestamp, ToSpan};
use reqwest::{Method, Url};
use serde_json::{json, Value};

/// The forum answers about this many posts at once.
pub const AT_ONCE: usize = 50;
pub const MOST_TAGS: usize = 3;
pub const SLUG_MOST: usize = 100;
const SLUG_LEAST: usize = 3;
const SLUG_SUGGESTED: usize = 60;
const LINK_MOST: usize = 500;
const MORNING: i8 = 9;
const LATER_HOURS: i64 = 3;
const REACTIONS: &str = "❤️ 👍 😆 😮 👏 🎊 🤗";
const MAIN_REACTION: &str = "❤️";
const MOST_REACTIONS: usize = 10;
const EMOJI_BYTES: usize = 32;

/// Something the forum only tells when it's asked about a post.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Extra {
    Reactions,
    Wiki,
    Reminders,
    Votes,
    /// Which of these posts have an answer.
    Solved,
    /// Which reply is this post's answer, and who may pick it.
    Answer,
    Policy,
    /// The post's address of its own.
    Page,
}

/// What a post's own page asks about the post, and what about every card on it.
pub const OF_A_PAGE: [Extra; 3] = [Extra::Answer, Extra::Policy, Extra::Page];
pub const OF_A_CARD: [Extra; 4] = [
    Extra::Reactions,
    Extra::Wiki,
    Extra::Reminders,
    Extra::Votes,
];

impl Extra {
    pub fn module(self) -> &'static str {
        match self {
            Self::Reactions => "discourse-reactions",
            Self::Wiki => "wiki-posts",
            Self::Reminders => "bookmark-reminders",
            Self::Votes => "discourse-post-voting",
            Self::Solved | Self::Answer => "discourse-solved",
            Self::Policy => "discourse-policy",
            Self::Page => "page-publishing",
        }
    }

    pub fn path(self) -> &'static str {
        match self {
            Self::Reactions => "/api/post-reactions",
            Self::Wiki => "/api/wiki-posts",
            Self::Reminders => "/api/bookmark-reminders",
            Self::Votes => "/api/post-votes",
            Self::Solved | Self::Answer => "/api/solved",
            Self::Policy => "/api/policy",
            Self::Page => "/api/published-pages",
        }
    }

    /// What its answer says about one of the posts. Nothing: it has nothing to
    /// do with that post.
    pub fn of(self, post: i64, answer: &Value) -> Value {
        let id = post.to_string();
        let has = |name: &str| {
            let ids = answer[name].as_array().into_iter().flatten();
            ids.into_iter().any(|id| id.as_i64() == Some(post))
        };
        match self {
            Self::Reactions => answer["reactions"][&id].clone(),
            Self::Reminders => answer["reminders"][&id].clone(),
            Self::Solved => has("solved").into(),
            Self::Wiki => json!({
                "wiki": has("wiki"),
                "edits": has("canEdit"),
                "changes": has("canToggle"),
            }),
            Self::Votes if has("votable") => json!({
                "score": answer["scores"][&id],
                "mine": answer["mine"][&id],
                "votes": answer["canVote"] == true && !has("own"),
            }),
            Self::Votes => Value::Null,
            Self::Answer | Self::Policy | Self::Page => answer.clone(),
        }
    }
}

/// A question about a few posts. `turn` says who was signed in then.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExtraRequest {
    pub extra: Extra,
    pub posts: Vec<i64>,
    pub turn: u64,
}

impl ExtraRequest {
    pub fn address(&self) -> String {
        let posts: Vec<String> = self.posts.iter().map(i64::to_string).collect();
        let name = if OF_A_PAGE.contains(&self.extra) {
            "post"
        } else {
            "posts"
        };
        format!("{}?{name}={}", self.extra.path(), posts.join(","))
    }
}

/// What a member does with one of these. None takes it back.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Deed {
    React(Option<String>),
    Wiki(bool),
    /// At this time, in seconds.
    Remind(Option<i64>),
    /// Up or down.
    Vote(Option<bool>),
    /// This reply is the answer.
    Answer(Option<i64>),
    Policy(PolicyDeed),
    /// The end of the address of its page.
    Publish(Option<String>),
    /// Put the pin away, only for this member.
    Unpin,
    Link(Option<String>),
    Tags(Vec<i64>),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PolicyDeed {
    Accept,
    Start,
    /// A new version asks everybody again.
    Bump,
    Stop,
}

impl PolicyDeed {
    pub fn named(name: &str) -> Option<Self> {
        match name {
            "accept" => Some(Self::Accept),
            "start" => Some(Self::Start),
            "bump" => Some(Self::Bump),
            "stop" => Some(Self::Stop),
            _ => None,
        }
    }
}

impl Deed {
    /// What it changes. None: that's on the post itself.
    pub fn extra(&self) -> Option<Extra> {
        Some(match self {
            Self::React(_) => Extra::Reactions,
            Self::Wiki(_) => Extra::Wiki,
            Self::Remind(_) => Extra::Reminders,
            Self::Vote(_) => Extra::Votes,
            Self::Answer(_) => Extra::Answer,
            Self::Policy(_) => Extra::Policy,
            Self::Publish(_) => Extra::Page,
            Self::Unpin | Self::Link(_) | Self::Tags(_) => return None,
        })
    }

    pub fn request(&self, post: i64) -> (Method, String, Option<Value>) {
        let own = |extra: Extra| format!("{}?post={post}", extra.path());
        // Something to put there, or nothing to take it away.
        let put = |path: String, body: Option<Value>| match body {
            Some(body) => (Method::PUT, path, Some(body)),
            None => (Method::DELETE, path, None),
        };
        match self {
            Self::React(emoji) => put(
                own(Extra::Reactions),
                emoji.as_ref().map(|emoji| json!({ "emoji": emoji })),
            ),
            Self::Wiki(on) => {
                let method = if *on { Method::PUT } else { Method::DELETE };
                (method, own(Extra::Wiki), None)
            }
            Self::Remind(at) => put(own(Extra::Reminders), at.map(|at| json!({ "at": at }))),
            Self::Vote(up) => put(
                own(Extra::Votes),
                up.map(|up| json!({ "direction": if up { "up" } else { "down" } })),
            ),
            Self::Answer(reply) => put(
                own(Extra::Answer),
                reply.map(|reply| json!({ "replyId": reply })),
            ),
            Self::Policy(deed) => {
                let (body, path) = (Some(json!({ "post": post })), Extra::Policy.path());
                match deed {
                    PolicyDeed::Accept => (Method::POST, format!("{path}/accept"), body),
                    PolicyDeed::Bump => (Method::POST, format!("{path}/bump"), body),
                    PolicyDeed::Start => (Method::PUT, path.to_owned(), body),
                    PolicyDeed::Stop => (Method::DELETE, own(Extra::Policy), None),
                }
            }
            Self::Publish(slug) => put(
                own(Extra::Page),
                slug.as_ref().map(|slug| json!({ "slug": slug })),
            ),
            Self::Unpin => (Method::POST, format!("/api/threads/{post}/pin-clear"), None),
            Self::Link(url) => put(
                format!("/api/posts/{post}/featured-link"),
                url.as_ref().map(|url| json!({ "url": url })),
            ),
            Self::Tags(ids) => (
                Method::PUT,
                format!("/api/posts/{post}/tags"),
                Some(json!({ "tagIds": ids })),
            ),
        }
    }
}

/// One emoji, as far as it takes to show it. The forum checked it already.
fn is_emoji(text: &str) -> bool {
    !text.is_empty() && text.len() <= EMOJI_BYTES && !text.chars().any(char::is_alphabetic)
}

/// The emoji the owner picked; None: they didn't change anything.
pub fn reaction_set(picked: Option<&str>) -> Vec<&str> {
    let read = |text| {
        let mut all: Vec<&str> = str::split_whitespace(text).collect();
        let mut seen = HashSet::new();
        all.retain(|emoji| seen.insert(*emoji));
        let fits = all.len() <= MOST_REACTIONS && all.iter().all(|emoji| is_emoji(emoji));
        fits.then_some(all)
    };
    let picked = picked.and_then(read);
    picked.unwrap_or_else(|| REACTIONS.split(' ').collect())
}

/// The emoji on the button for a like.
pub fn main_reaction(picked: Option<&str>) -> &str {
    let picked = picked.map(str::trim);
    picked
        .filter(|emoji| is_emoji(emoji))
        .unwrap_or(MAIN_REACTION)
}

/// One emoji under a post.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reaction {
    pub emoji: String,
    /// None: the forum doesn't say how many.
    pub count: Option<i64>,
    pub mine: bool,
    /// The owner took it out of the set.
    pub frozen: bool,
}

/// The set, and what people used before it changed.
pub fn reactions(set: &[&str], counts: &Value) -> Vec<Reaction> {
    let counts: Vec<&Value> = counts.as_array().into_iter().flatten().collect();
    let hidden = counts.iter().any(|one| !one["count"].is_i64());
    let count = |one: Option<&&Value>| {
        let count = one.and_then(|one| one["count"].as_i64());
        (!hidden).then(|| count.unwrap_or_default())
    };
    let row = |emoji: &str, one: Option<&&Value>, frozen| Reaction {
        emoji: emoji.to_owned(),
        count: count(one),
        mine: one.is_some_and(|one| one["mine"] == true),
        frozen,
    };
    let picked = set.iter().map(|emoji| {
        let one = counts.iter().find(|one| one["emoji"] == *emoji);
        row(emoji, one, false)
    });
    let old = counts.iter().filter_map(|one| {
        let emoji = one["emoji"].as_str()?;
        let is_used = hidden || one["count"].as_i64().unwrap_or_default() > 0;
        (is_used && !set.contains(&emoji)).then(|| row(emoji, Some(one), true))
    });
    picked.chain(old).collect()
}

/// The counts once the forum heard about it: a member has one emoji on a post.
pub fn react(counts: &Value, wanted: Option<&str>) -> Value {
    let mut all: Vec<Value> = counts.as_array().cloned().unwrap_or_default();
    let hidden = all.iter().any(|one| !one["count"].is_i64());
    if let Some(emoji) = wanted.filter(|emoji| all.iter().all(|one| one["emoji"] != *emoji)) {
        let mut one = json!({ "emoji": emoji, "mine": false });
        if !hidden {
            one["count"] = json!(0);
        }
        all.push(one);
    }
    for one in &mut all {
        let (before, now) = (one["mine"] == true, one["emoji"].as_str() == wanted);
        if let Some(count) = one["count"].as_i64() {
            one["count"] = json!((count + i64::from(now) - i64::from(before)).max(0));
        }
        one["mine"] = json!(now);
    }
    all.into()
}

/// "later" is in three hours; the others are at nine in the morning. In seconds.
pub fn reminder_time(choice: &str, now: Timestamp, zone: &TimeZone) -> Option<i64> {
    let days = match choice {
        "later" => return Some(now.as_second() + LATER_HOURS * 3600),
        "tomorrow" => 1,
        "nextWeek" => 7,
        _ => return None,
    };
    let day = now.to_zoned(zone.clone()).date();
    let day = day.checked_add(days.days()).ok()?;
    let when = day.to_datetime(time(MORNING, 0, 0, 0));
    Some(when.to_zoned(zone.clone()).ok()?.timestamp().as_second())
}

/// The link in its normal form, or None unless it's a plain web address
/// without a login in it.
pub fn safe_link(typed: &str) -> Option<String> {
    let text = typed.trim();
    let odd = |char: char| char <= ' ' || char == '\u{7f}' || char == '\\';
    if text.is_empty() || text.encode_utf16().count() > LINK_MOST || text.contains(odd) {
        return None;
    }
    let url: Url = text.parse().ok()?;
    let is_plain = matches!(url.scheme(), "http" | "https")
        && url.host_str().is_some_and(|host| !host.is_empty())
        && url.username().is_empty()
        && url.password().is_none();
    (is_plain && url.as_str().len() <= LINK_MOST).then(|| url.into())
}

pub fn is_slug(text: &str) -> bool {
    let fits = (SLUG_LEAST..=SLUG_MOST).contains(&text.len());
    let is_part = |part: &str| {
        let mut bytes = part.bytes();
        !part.is_empty() && bytes.all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
    };
    fits && text.split('-').all(is_part)
}

/// A post's first line as the end of an address, or nothing when nothing
/// useful is left of it.
pub fn slug_for(body: &str) -> String {
    let title = body.lines().find(|line| !line.trim().is_empty());
    let mut slug = String::new();
    for char in title.unwrap_or_default().to_lowercase().chars() {
        if char.is_ascii_alphanumeric() {
            slug.push(char);
        } else if !slug.ends_with('-') && !slug.is_empty() {
            slug.push('-');
        }
    }
    slug.truncate(SLUG_SUGGESTED);
    let slug = slug.trim_end_matches('-');
    if is_slug(slug) {
        slug.to_owned()
    } else {
        String::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_member_has_one_emoji_on_a_post() {
        let set = reaction_set(Some("❤️ 👍 👍"));
        assert_eq!(set, ["❤️", "👍"]);
        let counts = json!([
            { "emoji": "👍", "count": 2, "mine": true },
            { "emoji": "🐸", "count": 1, "mine": false },
        ]);
        let shown = |counts: &Value| {
            let rows = reactions(&set, counts);
            let row = |row: &Reaction| format!("{}{:?}{}", row.emoji, row.count, row.mine);
            rows.iter().map(row).collect::<Vec<_>>()
        };
        assert_eq!(
            shown(&counts),
            ["❤️Some(0)false", "👍Some(2)true", "🐸Some(1)false"]
        );
        assert!(reactions(&set, &counts)[2].frozen);
        let after = react(&counts, Some("❤️"));
        assert_eq!(
            shown(&after),
            ["❤️Some(1)true", "👍Some(1)false", "🐸Some(1)false"]
        );
        assert_eq!(shown(&react(&after, None))[0], "❤️Some(0)false");
    }

    #[test]
    fn hidden_counts_stay_hidden() {
        let counts = json!([{ "emoji": "👍", "mine": false }]);
        let after = react(&counts, Some("❤️"));
        let rows = reactions(&["❤️", "👍"], &after);
        assert!(rows.iter().all(|row| row.count.is_none()));
        assert!(rows[0].mine);
    }

    #[test]
    fn the_owners_emoji_or_the_usual_ones() {
        assert_eq!(reaction_set(None).len(), 7);
        assert_eq!(reaction_set(Some("nope")).len(), 7);
        assert!(reaction_set(Some("")).is_empty(), "they want none");
        assert_eq!(main_reaction(Some("🐸")), "🐸");
        assert_eq!(main_reaction(Some("")), "❤️");
    }

    #[test]
    fn a_reminder_comes_in_the_morning() {
        let zone = TimeZone::get("America/New_York").expect("a zone");
        let now: Timestamp = "2026-03-07T20:30:00Z".parse().expect("a time");
        let at = |choice: &str| {
            let at = reminder_time(choice, now, &zone)?;
            Some(Timestamp::from_second(at).ok()?.to_string())
        };
        assert_eq!(at("later").as_deref(), Some("2026-03-07T23:30:00Z"));
        // The clocks change that night.
        assert_eq!(at("tomorrow").as_deref(), Some("2026-03-08T13:00:00Z"));
        assert_eq!(at("nextWeek").as_deref(), Some("2026-03-14T13:00:00Z"));
        assert_eq!(at("never"), None);
    }

    #[test]
    fn only_plain_web_addresses() {
        assert_eq!(
            safe_link(" https://Stairs.example ").as_deref(),
            Some("https://stairs.example/")
        );
        for bad in [
            "",
            "stairs",
            "javascript:alert(1)",
            "https://a:b@stairs.example",
            "https://a b",
            "file:///x",
        ] {
            assert_eq!(safe_link(bad), None, "{bad}");
        }
    }

    #[test]
    fn an_address_out_of_the_first_line() {
        assert_eq!(slug_for("\n  Soup, ranked!!\nmore"), "soup-ranked");
        assert_eq!(slug_for("สวัสดี"), "");
        assert!(slug_for(&"soup ".repeat(40)).len() <= SLUG_SUGGESTED);
        for (slug, fits) in [
            ("a-b", true),
            ("ab", false),
            ("a--b", false),
            ("-ab", false),
        ] {
            assert_eq!(is_slug(slug), fits, "{slug}");
        }
    }

    #[test]
    fn an_answer_about_many_posts_is_about_each() {
        let answer = json!({
            "scores": { "1": 3, "2": 0 }, "mine": { "1": 1 }, "votable": [1, 2], "own": [2], "canVote": true,
        });
        let of = |post| Extra::Votes.of(post, &answer);
        assert_eq!(of(1), json!({ "score": 3, "mine": 1, "votes": true }));
        assert_eq!(of(2)["votes"], false);
        assert!(of(3).is_null());
        let asked = ExtraRequest {
            extra: Extra::Votes,
            posts: vec![1, 2],
            turn: 0,
        };
        assert_eq!(asked.address(), "/api/post-votes?posts=1,2");
    }
}
