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

//! A member's page: who they are, their latest posts and their wall. It says
//! what `public/js/members/profile.js` and the files around it say.

use jiff::civil::Date;
use jiff::tz::TimeZone;
use jiff::Timestamp;
use serde_json::{json, Value};

use crate::app::About;
use crate::card::board_label;
use crate::error::ForumError;
use crate::feed::Status;
use crate::text::one_line;
use crate::words::Words;

const EXCERPT: usize = 120;
/// Posts and replies together.
const BADGES: [(u64, &str); 5] = [
    (0, "profile.badgeNew"),
    (20, "profile.badgeStandard"),
    (100, "profile.badgeBig"),
    (1000, "profile.badgeMega"),
    (10_000, "profile.badgeFamous"),
];

/// Where else somebody can be found: the forum's word for it, its name, and
/// the address around the handle. The same list as `public/js/members/socials.js`.
pub const SOCIALS: [(&str, &str, &str, &str); 27] = [
    ("youtube", "YouTube", "https://www.youtube.com/@", ""),
    ("x", "X", "https://x.com/", ""),
    ("reddit", "Reddit", "https://www.reddit.com/user/", ""),
    ("github", "GitHub", "https://github.com/", ""),
    // Discord has no pages for its members.
    ("discord", "Discord", "", ""),
    ("gitlab", "GitLab", "https://gitlab.com/", ""),
    ("instagram", "Instagram", "https://www.instagram.com/", ""),
    ("tiktok", "TikTok", "https://www.tiktok.com/@", ""),
    ("twitch", "Twitch", "https://www.twitch.tv/", ""),
    ("facebook", "Facebook", "https://www.facebook.com/", ""),
    ("tumblr", "Tumblr", "https://", ".tumblr.com"),
    ("substack", "Substack", "https://", ".substack.com"),
    ("soundcloud", "SoundCloud", "https://soundcloud.com/", ""),
    ("spotify", "Spotify", "https://open.spotify.com/artist/", ""),
    ("linktree", "Linktree", "https://linktr.ee/", ""),
    ("beacons", "Beacons", "https://beacons.ai/", ""),
    ("cameo", "Cameo", "https://www.cameo.com/", ""),
    ("shopify", "Shopify", "https://", ".myshopify.com"),
    (
        "kickstarter",
        "Kickstarter",
        "https://www.kickstarter.com/profile/",
        "",
    ),
    (
        "indiegogo",
        "Indiegogo",
        "https://www.indiegogo.com/projects/",
        "",
    ),
    ("patreon", "Patreon", "https://www.patreon.com/", ""),
    ("kofi", "Ko-fi", "https://ko-fi.com/", ""),
    (
        "buymeacoffee",
        "Buy Me a Coffee",
        "https://buymeacoffee.com/",
        "",
    ),
    ("paypal", "PayPal", "https://www.paypal.me/", ""),
    ("cashapp", "Cash App", "https://cash.app/$", ""),
    ("venmo", "Venmo", "https://venmo.com/u/", ""),
    ("polytoria", "Polytoria", "https://polytoria.com/u/", ""),
];

/// A part of the page that comes on its own.
#[derive(Debug, Default)]
pub struct Shelf {
    pub status: Status,
    pub all: Vec<Value>,
}

impl Shelf {
    /// What's here is better than nothing: a later failure changes nothing.
    fn receive(&mut self, answer: Result<Value, ForumError>) {
        match answer {
            Ok(Value::Array(all)) => {
                *self = Self {
                    status: Status::Ready,
                    all,
                }
            }
            _ if self.status == Status::Ready => {}
            Ok(_) => self.status = Status::Failed(String::new()),
            Err(error) => self.status = Status::Failed(error.message()),
        }
    }
}

#[derive(Debug, Default)]
pub struct Profile {
    /// The name the way it stands in the address.
    pub name: String,
    pub status: Status,
    pub data: Value,
    pub posts: Shelf,
    pub wall: Shelf,
    /// Whether the member follows them. None: the forum didn't say.
    pub following: Option<bool>,
    /// The answer to a press on "follow" is on its way.
    pub changing: bool,
    pub summary: Value,
    pub fields: Value,
    pub year: Value,
    /// The list of links, once the reader opened or closed it.
    pub links: Option<bool>,
}

impl Profile {
    pub fn new(name: &str) -> Self {
        Self {
            name: name.to_owned(),
            ..Self::default()
        }
    }

    pub fn id(&self) -> Option<i64> {
        self.data["id"].as_i64()
    }

    /// The forum shows no more than the name, if that.
    pub fn is_closed(&self) -> bool {
        self.data["unavailable"] == true || self.data["hidden"] == true
    }

    /// Answers what to say about an answer that didn't come.
    pub fn receive(&mut self, what: About, answer: Result<Value, ForumError>) -> Option<String> {
        match (what, answer) {
            (About::Profile, Ok(mut data)) => {
                // Forums before 4.18 send the posts along.
                if let Some(posts) = data.get_mut("posts").filter(|posts| posts.is_array()) {
                    self.posts.receive(Ok(posts.take()));
                }
                self.data = data;
                self.status = Status::Ready;
            }
            (About::Profile, Err(error)) if self.status == Status::Ready => {
                return Some(error.message());
            }
            (About::Profile, Err(error)) => self.status = Status::Failed(error.message()),
            (About::Posts(_), answer) => {
                self.posts
                    .receive(answer.map(|mut answer| answer["threads"].take()));
            }
            (About::Wall(_), answer) => {
                self.wall
                    .receive(answer.map(|mut answer| answer["wall"].take()));
            }
            (About::Following, Ok(answer)) => self.following = answer["following"].as_bool(),
            (About::Summary, Ok(answer)) => self.summary = answer,
            (About::Fields, Ok(answer)) => self.fields = answer,
            (About::Year(_), Ok(answer)) => self.year = answer,
            // The page is fine without the others.
            _ => {}
        }
        None
    }
}

fn time(value: &Value) -> Option<Timestamp> {
    value.as_str()?.parse().ok()
}

fn filled(value: &Value) -> Option<&str> {
    value.as_str().filter(|text| !text.is_empty())
}

/// The badge for this many posts and replies.
pub fn badge(total: u64) -> &'static str {
    let earned = BADGES.iter().rfind(|(from, _)| total >= *from);
    earned.map_or(BADGES[0].1, |(_, word)| word)
}

/// Which badge that is, counted from the first.
pub fn badge_step(total: u64) -> usize {
    BADGES.iter().filter(|(from, _)| total >= *from).count()
}

/// How far it is to the next badge. Only on your own page.
pub fn next_badge(total: u64, words: &Words) -> Value {
    let Some((goal, word)) = BADGES.iter().find(|(from, _)| *from > total) else {
        return json!({ "text": words.fill("profile.topBadge", &[]), "share": null });
    };
    let text = words.fill(
        "profile.nextBadge",
        &[
            ("badge", &words.fill(word, &[])),
            ("done", &total.to_string()),
            ("goal", &goal.to_string()),
        ],
    );
    json!({ "text": text, "share": format!("{}%", total * 100 / goal) })
}

/// The day somebody joined, a year or more ago. Days are UTC; February 29
/// counts as March 1 in other years.
pub fn is_cakeday(joined: &Value, now: Timestamp) -> bool {
    let date = |time: Timestamp| time.to_zoned(TimeZone::UTC).date();
    let Some(joined) = time(joined).map(date) else {
        return false;
    };
    let today = date(now);
    let day =
        Date::new(today.year(), joined.month(), joined.day()).or(Date::new(today.year(), 3, 1));
    today.year() > joined.year() && day.is_ok_and(|day| day == today)
}

/// Where a handle leads. None: nowhere, or it can't be one.
fn social_address(handle: &str, before: &str, after: &str) -> Option<String> {
    let is_sign = |byte: u8| matches!(byte, b'.' | b'_' | b'-');
    // As a part of the host's name less is possible.
    let fits = if after.is_empty() {
        handle.bytes().any(|byte| !matches!(byte, b'.'))
            && handle
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || is_sign(byte))
    } else {
        handle
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
            && !handle.starts_with('-')
            && !handle.ends_with('-')
    };
    (fits && !before.is_empty()).then(|| format!("{before}{handle}{after}"))
}

/// `[{ name, handle, href }]`. `plain`: a new account's links stay words.
pub fn social_links(profile: &Value, plain: bool) -> Vec<Value> {
    let handle = |key: &str| {
        let own = filled(&profile["socials"][key]);
        own.or(filled(&profile["polytoriaUsername"]).filter(|_| key == "polytoria"))
    };
    let links = SOCIALS.iter().filter_map(|(key, name, before, after)| {
        let handle = handle(key)?;
        let href = social_address(handle, before, after).filter(|_| !plain);
        Some(json!({ "name": name, "handle": handle, "href": href }))
    });
    links.collect()
}

/// The start of a post, for a list of them.
pub fn excerpt(body: &Value, words: &Words) -> String {
    let line = one_line(body.as_str().unwrap_or_default());
    if line.is_empty() {
        return words.fill("profile.threadUntitled", &[]);
    }
    let mut short: String = line.chars().take(EXCERPT).collect();
    if short.len() < line.len() {
        short.push('\u{2026}');
    }
    short
}

pub fn day_of(when: &Value, words: &Words) -> Option<String> {
    time(when).map(|when| words.on(when))
}

/// A post in one of the lists: where it is, how it starts, when it's from.
pub fn post_row(post: &Value, words: &Words) -> Value {
    let id = &post["id"];
    let root = post["rootId"]
        .as_i64()
        .filter(|root| Some(*root) != id.as_i64());
    let href = root.map_or_else(
        || format!("/posts/{id}"),
        |root| format!("/posts/{root}#reply-{id}"),
    );
    let likes = post["likes"].as_u64().map(|count| count.to_string());
    json!({
        "id": id,
        "href": href,
        "text": excerpt(&post["body"], words),
        "day": day_of(&post["createdAt"], words),
        "likes": likes.map(|count| words.fill("userSummary.likeCount", &[("count", &count)])),
    })
}

/// The reader's own year on the forum. Null: there's none to show.
pub fn rewind(found: &Value, words: &Words) -> Value {
    let Some(year) = found["year"].as_u64() else {
        return Value::Null;
    };
    let numbers = [
        ("posts", "userSummary.posts"),
        ("replies", "userSummary.replies"),
        ("likesReceived", "userSummary.likesReceived"),
        ("likesGiven", "userSummary.likesGiven"),
        ("activeDays", "rewind.activeDays"),
    ];
    // Likes stay away where they may not be shown.
    let counts = numbers
        .iter()
        .filter_map(|(name, word)| Some((*name, *word, found["stats"][*name].as_u64()?)));
    let counts: Vec<_> = counts.collect();
    let did = counts
        .iter()
        .any(|(name, _, count)| *name != "activeDays" && *count > 0);
    let month = found["busiestMonth"].as_u64();
    let month = month.and_then(|month| words.month(month));
    let board = found["topBoard"].as_str();
    let board = board.and_then(|slug| board_label(slug, words));
    let lines = [
        month.map(|month| words.fill("rewind.busiestMonth", &[("month", month)])),
        board.map(|board| words.fill("rewind.topBoard", &[("board", &board)])),
    ];
    let lines: Vec<String> = lines.into_iter().flatten().filter(|_| did).collect();
    let best = Some(&found["topPost"]).filter(|post| did && post.is_object());
    let years = found["years"].as_array().into_iter().flatten();
    let years: Vec<Value> = years
        .filter_map(Value::as_u64)
        .map(|other| json!({ "year": other, "picked": other == year }))
        .collect();
    json!({
        "title": words.fill("rewind.title", &[("year", &year.to_string())]),
        "years": if years.len() > 1 { years } else { vec![] },
        "stats": counts.iter()
            .map(|(_, word, count)| json!({ "label": words.fill(word, &[]), "count": count }))
            .collect::<Vec<_>>(),
        "lines": lines,
        "best": best.map(|post| post_row(post, words)),
        "empty": (!did).then(|| words.fill("rewind.empty", &[])),
    })
}

/// What a member did here, in numbers. Null: the forum keeps it to itself.
pub fn summary(found: &Value, words: &Words) -> Value {
    if found["available"] != true {
        return Value::Null;
    }
    let numbers = [
        ("posts", "userSummary.posts"),
        ("replies", "userSummary.replies"),
        ("likesReceived", "userSummary.likesReceived"),
        ("likesGiven", "userSummary.likesGiven"),
    ];
    // Counts the forum leaves out have no place here.
    let stats = numbers.iter().filter_map(|(name, word)| {
        let count = found["stats"][*name].as_u64()?;
        Some(json!({ "label": words.fill(word, &[]), "count": count }))
    });
    let rows = |name: &str| -> Value {
        let all = found[name].as_array().into_iter().flatten();
        all.map(|post| post_row(post, words)).collect()
    };
    let boards = found["topBoards"].as_array().into_iter().flatten();
    let boards = boards.filter_map(|one| {
        let slug = one["board"].as_str()?;
        let label = board_label(slug, words)?;
        Some(json!({ "id": slug, "label": label, "count": one["count"] }))
    });
    json!({
        "stats": stats.collect::<Vec<_>>(),
        "lists": [
            { "title": words.fill("userSummary.topPosts", &[]), "rows": rows("topPosts") },
            { "title": words.fill("userSummary.topReplies", &[]), "rows": rows("topReplies") },
        ],
        "boards": boards.collect::<Vec<_>>(),
    })
}

/// What a member answered to the owner's own questions.
pub fn fields(found: &Value, words: &Words) -> Vec<Value> {
    let all = found["fields"].as_array().into_iter().flatten();
    let answers = all
        .filter(|_| found["available"] == true)
        .filter_map(|one| {
            let (label, value) = (filled(&one["label"])?, filled(&one["value"])?);
            let value = if one["kind"] == "checkbox" {
                words.fill("userFields.yes", &[])
            } else {
                value.to_owned()
            };
            Some(json!({ "label": label, "value": value }))
        });
    answers.collect()
}

/// Puts "@name " in front once, and leaves the rest as it was typed.
pub fn with_mention(typed: &str, name: &str) -> String {
    let text = typed.trim_start();
    let mention = format!("@{name} ");
    if text.starts_with(&mention) {
        return text.to_owned();
    }
    mention + text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_badge_for_every_member_and_how_far_the_next_one_is() {
        let words = Words::new(["en"]);
        assert_eq!(badge(0), "profile.badgeNew");
        assert_eq!(badge(20), "profile.badgeStandard");
        assert_eq!(badge(99_999), "profile.badgeFamous");
        let next = next_badge(5, &words);
        assert_eq!(next["text"], "next badge: standard forumer (5 of 20)");
        assert_eq!(next["share"], "25%");
        assert!(next_badge(10_000, &words)["share"].is_null());
    }

    #[test]
    fn a_cakeday_comes_once_a_year_and_never_right_away() {
        let on = |joined: &str, now: &str| is_cakeday(&json!(joined), now.parse().expect("a time"));
        assert!(on("2025-12-31T23:59:00Z", "2026-12-31T00:01:00Z"));
        assert!(!on("2026-12-31T00:00:00Z", "2026-12-31T10:00:00Z"), "today");
        assert!(!on("2025-12-30T10:00:00Z", "2026-12-31T10:00:00Z"));
        assert!(on("2024-02-29T10:00:00Z", "2026-03-01T10:00:00Z"));
        assert!(on("2024-02-29T10:00:00Z", "2028-02-29T10:00:00Z"));
        assert!(!on("nonsense", "2028-02-29T10:00:00Z"));
    }

    #[test]
    fn a_handle_only_leads_where_it_says() {
        let profile = json!({
            "socials": { "tumblr": "moss", "youtube": "../evil", "discord": "moss#1", "x": "..",
                "substack": "evil.example/", "cashapp": "moss", "github": "" },
            "polytoriaUsername": "toad",
        });
        let links = social_links(&profile, false);
        let found: Vec<_> = links
            .iter()
            .map(|link| {
                (
                    link["name"].as_str().unwrap_or_default(),
                    link["href"].as_str(),
                )
            })
            .collect();
        assert_eq!(
            found,
            [
                ("YouTube", None),
                ("X", None),
                ("Discord", None),
                ("Tumblr", Some("https://moss.tumblr.com")),
                ("Substack", None),
                ("Cash App", Some("https://cash.app/$moss")),
                ("Polytoria", Some("https://polytoria.com/u/toad")),
            ]
        );
        assert!(social_links(&profile, true)
            .iter()
            .all(|link| link["href"].is_null()));
    }

    #[test]
    fn the_name_goes_in_front_once() {
        assert_eq!(with_mention(" hi", "moss"), "@moss hi");
        assert_eq!(with_mention("@moss hi", "moss"), "@moss hi");
    }

    #[test]
    fn a_spoiler_stays_covered_in_a_list() {
        let words = Words::new(["en"]);
        let row = post_row(
            &json!({ "id": 9, "rootId": 5, "body": "so ||secret|| **toads**\n\nyes" }),
            &words,
        );
        assert_eq!(row["href"], "/posts/5#reply-9");
        let text = row["text"].as_str().unwrap_or_default();
        assert!(
            !text.contains("secret") && text.ends_with("toads yes"),
            "{text}"
        );
        assert_eq!(
            post_row(&json!({ "id": 9 }), &words)["text"],
            "untitled post"
        );
    }
}
