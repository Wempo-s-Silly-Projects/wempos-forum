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

//! One post, ready to draw: every text in the reader's language, every count
//! and mark the website shows on a card, decided by the same rules as
//! `public/js/read/post-card.js`, `people.js` and `poll-block.js` there.

use std::collections::{HashMap, HashSet};

use jiff::Timestamp;
use reqwest::Url;
use serde_json::{json, Value};

use crate::drawing::drawing;
use crate::markup::{checklist_marks, Markup};
use crate::math::Paper;
use crate::more::safe_link;
use crate::site::Site;
use crate::text::{is_long, mask_spoilers, one_line, read_with_boxes, Reading};
use crate::words::Words;

/// Every board and the start of its texts, in the website's order.
pub const BOARDS: [(&str, &str, &str); 7] = [
    ("general", "boards.generalLabel", "boards.generalBlurb"),
    ("game-dev", "boards.gameDevLabel", "boards.gameDevBlurb"),
    ("showcase", "boards.showcaseLabel", "boards.showcaseBlurb"),
    ("help", "boards.helpLabel", "boards.helpBlurb"),
    (
        "suggestions",
        "boards.suggestionsLabel",
        "boards.suggestionsBlurb",
    ),
    ("updates", "boards.updatesLabel", "boards.updatesBlurb"),
    ("polls", "boards.pollsLabel", "boards.pollsBlurb"),
];
const BOTS: [&str; 2] = ["WemposClaude", "WempoGPT"];
const PREVIEW_REPLIES: usize = 3;
/// More than two lines of the list ever show.
const GIST: usize = 240;

/// Everything around a post that decides how it looks.
pub struct Look<'a> {
    /// What math is drawn on.
    pub paper: Option<Paper>,
    pub words: &'a Words,
    pub site: &'a Site,
    pub now: Timestamp,
    pub unfolded: bool,
    pub opened: &'a [usize],
    /// The boxes, footnotes and trees in it the reader opened or closed.
    pub pressed: Option<&'a HashSet<String>>,
    /// The code that was just copied.
    pub copied: Option<&'a str>,
    /// The reader wrote it, and may tick the boxes in it.
    pub ticks: bool,
    /// Its place on the ideas board, from 1 on.
    pub rank: Option<usize>,
    /// Its earlier versions, once the reader asked for them.
    pub history: Option<&'a Value>,
    /// Whoever wrote the post this one is a reply to.
    pub starter: Option<i64>,
    /// Somebody is signed in.
    pub member: bool,
    /// What the reader looked up behind links. None: links have no button for that.
    pub previews: Option<&'a HashMap<String, Preview>>,
    /// Where the forum is on the internet.
    pub origin: &'a Url,
    /// A poll can be closed and opened again.
    pub runs_polls: bool,
}

/// What's behind a link, once the reader asked for it.
pub enum Preview {
    Asked,
    Failed,
    Ready(Value),
}

/// The outside https link a line of its own is made of.
fn only_link<'a>(block: &'a Value, host: &str) -> Option<&'a str> {
    let line = block["lines"][0]
        .as_array()
        .filter(|_| block["kind"] == "paragraph")?;
    let said = |part: &&Value| !part["text"].as_str().unwrap_or_default().trim().is_empty();
    let mut parts = line.iter().filter(said);
    let link = parts.next().filter(|_| parts.next().is_none())?;
    let href = link["href"].as_str()?;
    let url = href.parse::<Url>().ok()?;
    (url.scheme() == "https" && url.host_str() != Some(host)).then_some(href)
}

/// Links on a line of their own get a button that shows what's behind them,
/// and then what the forum found there.
fn add_previews(blocks: &mut Value, look: &Look) {
    let Some(previews) = look.previews else {
        return;
    };
    for block in blocks.as_array_mut().into_iter().flatten() {
        let Some(href) =
            only_link(block, look.origin.host_str().unwrap_or_default()).map(str::to_owned)
        else {
            continue;
        };
        let text = |found: &Value, name: &str| filled(&found[name]).map(str::to_owned);
        let (status, found) = match previews.get(&href) {
            None => ("new", Value::Null),
            Some(Preview::Asked) => ("asked", Value::Null),
            Some(Preview::Failed) => ("failed", Value::Null),
            Some(Preview::Ready(found)) => (
                "ready",
                json!({
                    "title": text(found, "title"),
                    "about": text(found, "description"),
                    "site": text(found, "siteName").or(text(found, "host")),
                }),
            ),
        };
        block["preview"] = json!({ "href": href, "status": status, "found": found });
    }
}

fn time(value: &Value) -> Option<Timestamp> {
    value.as_str()?.parse().ok()
}

fn whole(value: &Value) -> u64 {
    value.as_u64().unwrap_or_default()
}

pub(crate) fn filled(value: &Value) -> Option<&str> {
    value.as_str().filter(|text| !text.is_empty())
}

/// `{ ago, full }`, or both empty for a date that isn't one.
pub fn moment(value: &Value, words: &Words, now: Timestamp) -> (String, String) {
    time(value).map_or_else(Default::default, |then| {
        (words.ago(then, now), words.full(then))
    })
}

/// A count gets warmer from the numbers the owner set. 0 is off.
fn heat(value: f64, name: &str, site: &Site) -> Option<&'static str> {
    ["low", "medium", "high"].into_iter().rfind(|step| {
        let limit = site.number(&format!("{name}_heat_{step}"));
        limit > 0. && value >= limit
    })
}

/// What stands behind a name. `starter`: whoever wrote the post itself.
pub fn chips(author: &Value, words: &Words, site: &Site, starter: Option<i64>) -> Vec<Value> {
    let chip = |kind: &str, text: String, title: String| json!({ "kind": kind, "text": text, "title": title });
    let named = |kind: &str, key: &str, title: &str| {
        let title = if title.is_empty() {
            String::new()
        } else {
            words.fill(title, &[])
        };
        chip(kind, words.fill(key, &[]), title)
    };
    let role = match author["role"].as_str() {
        Some("owner") => Some(named("owner", "render.roleOwner", "")),
        Some("admin") => Some(named("admin", "render.roleAdmin", "")),
        _ => None,
    };
    let bot = author["username"]
        .as_str()
        .is_some_and(|name| BOTS.contains(&name));
    let cake = author["cakeday"] == true && site.opted_in("discourse-cakeday");
    [
        role,
        bot.then(|| named("bot", "render.roleAi", "render.roleAiTitle")),
        (author["isNew"] == true)
            .then(|| named("new", "render.newMember", "render.newMemberTitle")),
        cake.then(|| chip("cake", "\u{1f382}".into(), words.fill("cakeday.title", &[]))),
        (author["earlyV2"] == true).then(|| named("v2", "render.earlyV2", "render.earlyV2Title")),
        filled(&author["flair"]).map(|flair| chip("flair", flair.to_owned(), String::new())),
        (starter.is_some() && author["id"].as_i64() == starter)
            .then(|| named("op", "render.threadAuthor", "render.threadAuthorTitle")),
    ]
    .into_iter()
    .flatten()
    .collect()
}

fn byline(author: &Value, look: &Look) -> Value {
    let mut member = member(author, look.words);
    if member.is_object() {
        member["chips"] = chips(author, look.words, look.site, look.starter).into();
    }
    member
}

/// A member's name, picture and page.
pub fn member(author: &Value, words: &Words) -> Value {
    let Some(name) = author["username"].as_str() else {
        return Value::Null;
    };
    json!({
        "name": name,
        "href": format!("/users/{name}"),
        "picture": filled(&author["avatarUrl"]),
        "drawing": drawing(name),
        "about": words.fill("render.avatarOf", &[("name", name)]),
        "crowned": author["role"] == "owner",
    })
}

/// Whether this author's links stay words: a new account's do, staff's never.
pub fn plain_links(author: &Value) -> bool {
    author["isNew"] == true && !matches!(author["role"].as_str(), Some("owner" | "admin"))
}

/// The outside link a post can carry, by the name of its site.
fn featured(post: &Value, site: &Site) -> Value {
    let link = post["featuredLink"].as_str().and_then(safe_link);
    let url = link.and_then(|link| link.parse::<Url>().ok());
    let url = url.filter(|_| site.opted_in("featured-link"));
    let Some((url, host)) = url.as_ref().and_then(|url| Some((url, url.host_str()?))) else {
        return Value::Null;
    };
    let href = (!plain_links(&post["author"])).then(|| url.as_str());
    json!({ "host": host.trim_start_matches("www."), "href": href })
}

fn notice(post: &Value, words: &Words) -> Option<String> {
    let name = post["author"]["username"].as_str().unwrap_or_default();
    let named = [("name", name)];
    match post["notice"]["type"].as_str()? {
        "new_user" => Some(words.fill("postNotices.newUser", &named)),
        "returning_user" => Some(words.fill("postNotices.returningUser", &named)),
        "custom" => post["notice"]["text"].as_str().map(str::to_owned),
        _ => None,
    }
}

fn pictures(post: &Value) -> Value {
    let all = post["attachments"].as_array();
    all.into_iter()
        .flatten()
        .filter(|picture| picture["id"].is_u64() || picture["id"].is_string())
        .map(|picture| {
            let id = picture["id"]
                .as_str()
                .map_or_else(|| picture["id"].to_string(), str::to_owned);
            let version = picture["version"]
                .as_str()
                .map_or_else(|| picture["version"].to_string(), str::to_owned);
            json!({
                "src": format!("/api/attachments/{id}?v={version}"),
                "width": picture["width"],
                "height": picture["height"],
                "awaiting": picture["awaiting"] == true,
            })
        })
        .collect()
}

fn latest_replies(post: &Value, look: &Look) -> Value {
    let replies = post["latestReplies"].as_array();
    replies
        .into_iter()
        .flatten()
        .take(PREVIEW_REPLIES)
        .map(|reply| {
            let (ago, full) = moment(&reply["createdAt"], look.words, look.now);
            json!({
                "name": reply["authorUsername"].as_str().unwrap_or_default(),
                "picture": filled(&reply["avatarUrl"]),
                "text": one_line(reply["snippet"].as_str().unwrap_or_default()),
                "ago": ago,
                "full": full,
            })
        })
        .collect()
}

fn poll(poll: &Value, look: &Look) -> Value {
    let Some(options) = poll["options"]
        .as_array()
        .filter(|options| !options.is_empty())
    else {
        return Value::Null;
    };
    let total = whole(&poll["totalVotes"]);
    let chosen = &poll["viewerOption"];
    let rows: Vec<Value> = options
        .iter()
        .map(|option| {
            let count = whole(&option["count"]);
            let share = if total > 0 {
                (count as f64 / total as f64 * 100.).round()
            } else {
                0.
            };
            let mine = look.member && !chosen.is_null() && option["id"] == *chosen;
            json!({
                "id": option["id"],
                "label": option["label"],
                "count": count,
                "share": format!("{share}%"),
                "mine": mine,
                "vote": look.words.fill("polls.voteFor", &[("label", option["label"].as_str().unwrap_or_default())]),
            })
        })
        .collect();
    let closed = poll["closed"] == true;
    let ends = time(&poll["closesAt"]).and_then(|end| look.words.until(end, look.now));
    let note = if closed {
        Some(look.words.fill("polls.closed", &[]))
    } else {
        ends.map(|time| look.words.fill("polls.closesIn", &[("time", &time)]))
    };
    json!({
        "question": poll["question"],
        "options": rows,
        "total": look.words.count("polls.total", total),
        "note": note,
        "open": !closed,
        "runs": look.member && look.runs_polls && poll["canManage"] == true,
        "voted": look.member && !closed && !chosen.is_null(),
    })
}

fn history(look: &Look) -> Value {
    let Some(edits) = look.history else {
        return Value::Null;
    };
    let versions = edits.as_array().into_iter().flatten();
    versions
        .map(|edit| {
            let (ago, full) = moment(&edit["editedAt"], look.words, look.now);
            let body = mask_spoilers(edit["body"].as_str().unwrap_or_default());
            json!({ "ago": ago, "full": full, "text": body })
        })
        .collect()
}

fn in_reply_to(post: &Value, words: &Words) -> Value {
    // A copy that's kept on the device has no words of another post.
    let body = post["parent"]["body"].as_str();
    let Some(body) = body.filter(|body| !body.is_empty()) else {
        return Value::Null;
    };
    json!({
        "href": format!("/posts/{}", post["parent"]["id"]),
        "text": words.fill("render.inReplyTo", &[("body", &one_line(body))]),
    })
}

pub fn card(post: &Value, look: &Look) -> Value {
    let (ago, full) = moment(&post["createdAt"], look.words, look.now);
    let body = post["body"].as_str().unwrap_or_default();
    let board_name = |slug: &str| board_label(slug, look.words);
    let reading = Reading {
        plain_links: plain_links(&post["author"]),
        hashtags: look.site.opted_in("hashtags"),
        board: Some(&board_name),
        opened: look.opened,
        markup: Markup::of(look.site),
        words: Some(look.words),
        pressed: look.pressed,
        copied: look.copied,
        paper: look.paper,
        players: look.site.is_on("embeds").then_some(look.origin),
    };
    let [likes, dislikes, views] =
        ["likeCount", "dislikeCount", "viewCount"].map(|name| post[name].as_u64());
    // Likes per post: a long conversation collects more of them anyway.
    let warmth = likes.unwrap_or_default() as f64 / (1 + whole(&post["replyCount"])) as f64;
    let decided = post["suggestionStatus"]
        .as_str()
        .filter(|_| post["board"] == "suggestions");
    let (mut blocks, boxes) = read_with_boxes(body, reading);
    // Something odd in the text: better no ticking than the wrong box.
    let ticks = look.ticks && boxes > 0 && checklist_marks(body).len() == boxes;
    add_previews(&mut blocks, look);
    let said = gist(&blocks);
    let question = post["poll"]["question"].as_str().unwrap_or_default();
    json!({
        "id": post["id"],
        "gist": if said.is_empty() { one_line(question) } else { said },
        "href": format!("/posts/{}", post["id"]),
        "author": byline(&post["author"], look),
        "ago": ago,
        "full": full,
        "edited": post["editedAt"].is_string(),
        "history": history(look),
        "pinned": post["pinnedAt"].is_string(),
        "locked": post["locked"] == true,
        "hidden": post["visibility"] == "hidden",
        "decided": decided,
        "opinion": post["viewerReaction"].as_str().filter(|_| look.member),
        "featured": featured(post, look.site),
        "notice": notice(post, look.words),
        "blocks": blocks,
        "ticks": ticks,
        // Only a list folds a long post, and only a list brings the newest replies.
        "long": post["latestReplies"].is_array() && is_long(body),
        "inReplyTo": in_reply_to(post, look.words),
        "unfolded": look.unfolded,
        "rank": look.rank,
        "pictures": pictures(post),
        "latestReplies": latest_replies(post, look),
        "poll": poll(&post["poll"], look),
        "likes": likes,
        "likeHeat": heat(warmth, "topic_post_like", look.site),
        "dislikes": dislikes,
        "views": views,
        "viewHeat": heat(views.unwrap_or_default() as f64, "topic_views", look.site),
        // Not every list counts them (/api/me/bookmarks).
        "replies": post.get("replyCount").map(whole),
    })
}

/// What a post says, in one plain line for a list.
fn gist(blocks: &Value) -> String {
    let texts = blocks.as_array().into_iter().flatten().flat_map(|block| {
        let lines = block["lines"].as_array().into_iter().flatten();
        let parts = lines.flat_map(|parts| {
            parts
                .as_array()
                .into_iter()
                .flatten()
                .filter(|part| part["type"] != "note" && part["type"] != "aside")
                .map(|part| &part["text"])
                .chain([&Value::Null])
        });
        // The footnotes are for whoever reads all of it.
        let parts = parts.filter(|_| block["kind"] != "notes");
        std::iter::once(&block["text"]).chain(parts)
    });
    // An empty text stands between two lines.
    let whole: String = texts.map(|text| text.as_str().unwrap_or(" ")).collect();
    let words: Vec<&str> = whole.split_whitespace().collect();
    words.join(" ").chars().take(GIST).collect()
}

pub fn board_label(slug: &str, words: &Words) -> Option<String> {
    let (_, label, _) = BOARDS.iter().find(|(id, ..)| *id == slug)?;
    Some(words.fill(label, &[]))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn draw(post: Value, page: &str) -> Value {
        let look = Look {
            paper: None,
            words: &Words::new(["en"]),
            site: &Site::read(page),
            now: "2026-12-30T12:00:00Z".parse().expect("a time"),
            unfolded: false,
            opened: &[],
            pressed: None,
            copied: None,
            ticks: false,
            rank: None,
            history: None,
            starter: Some(3),
            member: false,
            previews: None,
            origin: &"https://forum.example".parse().expect("an address"),
            runs_polls: true,
        };
        card(&post, &look)
    }

    #[test]
    fn a_post_has_what_the_website_shows() {
        let made = draw(
            json!({
                "id": 7, "body": "hi ||duck||", "createdAt": "2026-12-30T10:00:00.000Z", "editedAt": "2026-12-30T11:00:00.000Z",
                "author": { "username": "Moss", "role": "owner", "isNew": true, "flair": "frog", "cakeday": true },
                "likeCount": 0, "viewCount": 12, "replyCount": 2, "board": "help", "suggestionStatus": "resolved",
                "latestReplies": [{ "authorUsername": "a", "snippet": "no\n||way||", "createdAt": "2026-12-30T11:59:00.000Z" }],
                "poll": { "question": "?", "totalVotes": 3, "closesAt": "2026-12-30T15:00:00.000Z", "options": [{ "label": "x", "count": 2 }, { "label": "y", "count": 1 }] },
            }),
            "<meta name=\"site-settings\" content=\"{&quot;topic_views_heat_low&quot;:10,&quot;topic_views_heat_medium&quot;:20}\">",
        );
        assert_eq!(made["ago"], "2 hours ago");
        let kinds: Vec<_> = made["author"]["chips"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|chip| chip["kind"].clone())
            .collect();
        assert_eq!(
            kinds,
            ["owner", "new", "flair"],
            "no cake while that module is off"
        );
        assert_eq!(
            made["dislikes"],
            Value::Null,
            "a count the server left out stays out"
        );
        assert_eq!(
            (&made["viewHeat"], &made["likeHeat"]),
            (&json!("low"), &Value::Null)
        );
        assert_eq!(made["decided"], Value::Null, "only ideas are decided");
        assert_eq!(
            made["latestReplies"][0]["text"],
            "no \u{2592}\u{2592}\u{2592}"
        );
        assert_eq!(made["poll"]["options"][0]["share"], "67%");
        assert_eq!(
            (&made["poll"]["total"], &made["poll"]["note"]),
            (&json!("3 votes"), &json!("closes in 3 hours"))
        );
        assert!(!made.to_string().contains("duck"));
        let said = |body: &str| {
            draw(
                json!({ "id": 7, "body": body, "poll": { "question": "soup?" } }),
                "",
            )["gist"]
                .clone()
        };
        assert_eq!(
            said("# hi\n**all** of [you](https://a.example)\n- one\n- two"),
            "hi all of you one two"
        );
        assert_eq!(said(""), "soup?", "a poll without words says its question");
    }

    #[test]
    fn a_reply_says_what_it_answers_and_who_wrote_the_post() {
        let made = draw(
            json!({ "id": 8, "author": { "id": 3, "username": "Moss" }, "parent": { "id": 7, "body": "hi\n||duck||" } }),
            "",
        );
        assert_eq!(made["author"]["chips"][0]["kind"], "op");
        assert_eq!(
            made["inReplyTo"],
            json!({ "href": "/posts/7", "text": "in reply to: hi \u{2592}\u{2592}\u{2592}" })
        );
    }

    #[test]
    fn an_outside_link_is_checked_first() {
        let page = "<meta name=\"site-modules-on\" content=\"featured-link\">";
        let link = |link: &str, page: &str| {
            draw(json!({ "id": 1, "featuredLink": link }), page)["featured"].clone()
        };
        assert_eq!(
            link("https://www.moss.example/a", page),
            json!({ "host": "moss.example", "href": "https://www.moss.example/a" })
        );
        for bad in [
            "javascript:alert(1)",
            "https://me:pw@moss.example",
            "https://a b.example",
            "",
        ] {
            assert_eq!(link(bad, page), Value::Null, "{bad}");
        }
        assert_eq!(
            link("https://moss.example", ""),
            Value::Null,
            "off until the owner switches it on"
        );
    }
}
