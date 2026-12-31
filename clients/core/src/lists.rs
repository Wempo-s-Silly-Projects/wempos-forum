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

//! The lists there are besides the boards: tags and the posts with one, the
//! leaderboard, top posts, posts by filter, and all members. The same
//! addresses and words as `public/js/read/list-views.js`; where the website
//! turns to a next page, more comes below what's here.

use jiff::Timestamp;
use serde_json::{json, Value};

use crate::card::{board_label, filled};
use crate::error::ForumError;
use crate::feed::Status;
use crate::profile::{day_of, excerpt};
use crate::search::address;
use crate::words::Words;

const FILTER_MOST: usize = 200;
const NAME_MOST: usize = 32;
/// What a filter understands, exactly as somebody types it.
const FILTERS: &str = "board:<slug> by:<name> solved:yes|no replies:none|some after:yyyy-mm-dd before:yyyy-mm-dd order:new|active";

type Choice = (&'static str, &'static str);

const ORDERS: [Choice; 5] = [
    ("likes_received", "userSummary.likesReceived"),
    ("likes_given", "userSummary.likesGiven"),
    ("posts", "userSummary.posts"),
    ("replies", "userSummary.replies"),
    ("joined", "userDirectory.joined"),
];
const PERIODS: [Choice; 4] = [
    ("all", "userDirectory.period.all"),
    ("year", "userDirectory.period.year"),
    ("month", "userDirectory.period.month"),
    ("week", "userDirectory.period.week"),
];
const TOP_PERIODS: [Choice; 4] = [
    ("day", "topLists.period.day"),
    ("month", "userDirectory.period.month"),
    ("year", "userDirectory.period.year"),
    ("all", "userDirectory.period.all"),
];
const LEADER_PERIODS: [Choice; 3] = [
    ("month", "gamification.periodMonth"),
    ("year", "gamification.periodYear"),
    ("all", "gamification.periodAll"),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Tags,
    /// The posts with one tag.
    Tag,
    Leaders,
    Top,
    Filter,
    Members,
    /// Pages with something to read. `wanted` says which of the legal ones, or
    /// the name of a published post.
    Rules,
    About,
    Legal,
    Published,
}

/// The legal pages an app shows itself, and their titles. "take-it-down" has a
/// form, so that one stays on the website.
pub const LEGAL: [Choice; 3] = [
    ("terms", "pages.termsTitle"),
    ("privacy", "pages.privacyTitle"),
    ("copyright", "pages.copyrightTitle"),
];

impl Kind {
    fn name(self) -> &'static str {
        match self {
            Self::Tags => "tags",
            Self::Tag => "tag",
            Self::Leaders => "leaders",
            Self::Top => "top",
            Self::Filter => "filter",
            Self::Members => "members",
            Self::Rules => "rules",
            Self::About => "about",
            Self::Legal => "legal",
            Self::Published => "published",
        }
    }

    pub fn is_text(self) -> bool {
        matches!(
            self,
            Self::Rules | Self::About | Self::Legal | Self::Published
        )
    }

    fn periods(self) -> &'static [Choice] {
        match self {
            Self::Leaders => &LEADER_PERIODS,
            Self::Top => &TOP_PERIODS,
            Self::Members => &PERIODS,
            _ => &[],
        }
    }

    fn first_period(self) -> &'static str {
        match self {
            Self::Top => "month",
            Self::Leaders | Self::Members => "all",
            _ => "",
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct ListRequest {
    pub(crate) turn: u64,
    /// How many times this list started.
    start: u32,
    address: String,
    more: bool,
}

impl ListRequest {
    pub(crate) fn address(&self) -> &str {
        &self.address
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct List {
    pub kind: Kind,
    /// The tag, the words of the filter, or how the names start.
    pub wanted: String,
    /// What's in its text box.
    pub typed: String,
    order: &'static str,
    period: &'static str,
    /// The leaderboard has its points and its periods.
    pub has_points: bool,
    pub status: Status,
    /// The first answer.
    found: Value,
    /// The posts or members of all answers.
    rows: Vec<Value>,
    page: u32,
    more: Option<String>,
    pub loading_more: bool,
    /// Tells the answer from the one before a reload or signing in.
    starts: u32,
    /// Tells this list from the ones before it, for an answer that's late.
    pub turn: u64,
}

/// What the address asks for, else what you get without choosing.
fn chosen(list: &[Choice], value: &str, first: &'static str) -> &'static str {
    let known = list.iter().find(|(name, _)| *name == value);
    known.map_or(first, |(name, _)| name)
}

fn is_name(text: &str) -> bool {
    let fits = |letter: char| letter.is_alphanumeric() || matches!(letter, '_' | '.' | '-');
    (1..=NAME_MOST).contains(&text.chars().count()) && text.chars().all(fits)
}

impl List {
    pub fn new(kind: Kind, wanted: &str, asked: impl Fn(&str) -> String, turn: u64) -> Self {
        let wanted = match kind {
            Kind::Filter => wanted.trim().chars().take(FILTER_MOST).collect(),
            Kind::Members => Some(wanted.trim().to_lowercase())
                .filter(|name| is_name(name))
                .unwrap_or_default(),
            _ => wanted.to_owned(),
        };
        let has_pages = matches!(kind, Kind::Filter | Kind::Top | Kind::Members);
        let page = asked("page").parse().ok().filter(|page| *page < 1000);
        Self {
            kind,
            typed: if matches!(kind, Kind::Filter | Kind::Members) {
                wanted.clone()
            } else {
                String::new()
            },
            wanted,
            order: chosen(&ORDERS, &asked("order"), ORDERS[0].0),
            period: chosen(kind.periods(), &asked("period"), kind.first_period()),
            has_points: false,
            status: Status::Loading,
            found: Value::Null,
            rows: vec![],
            page: page.filter(|_| has_pages).unwrap_or_default(),
            more: None,
            loading_more: false,
            starts: 0,
            turn,
        }
    }

    /// The page on the website that shows this.
    pub fn address(&self) -> String {
        self.page_with(&self.wanted, self.order, self.period)
    }

    /// The page for what's in the text box now.
    pub fn typed_address(&self) -> String {
        self.page_with(self.typed.trim(), self.order, self.period)
    }

    fn page_with(&self, wanted: &str, order: &str, period: &str) -> String {
        let period = if period == self.kind.first_period() {
            ""
        } else {
            period
        };
        let order = if order == ORDERS[0].0 { "" } else { order };
        let asked = match self.kind {
            Kind::Tags => return "/tags".into(),
            Kind::Tag => return format!("/tag/{wanted}"),
            Kind::Rules => return "/rules".into(),
            Kind::About => return "/about".into(),
            Kind::Legal => return format!("/{wanted}"),
            Kind::Published => return format!("/pub/{wanted}"),
            Kind::Leaders => ("/leaderboard", vec![("period", period)]),
            Kind::Top => ("/top", vec![("period", period)]),
            Kind::Filter => ("/filter", vec![("q", wanted)]),
            Kind::Members => (
                "/users",
                vec![("order", order), ("period", period), ("name", wanted)],
            ),
        };
        let (path, asked) = asked;
        address(path, &asked).trim_end_matches('?').to_owned()
    }

    fn request(&self, page: u32) -> String {
        let page = Some(page).filter(|page| *page > 0);
        let page = page.map(|page| page.to_string()).unwrap_or_default();
        let wanted = self.wanted.as_str();
        let whole = match self.kind {
            Kind::Tags => "/api/tags".into(),
            Kind::Tag => format!("/api/tags/{wanted}/posts"),
            Kind::Rules => "/api/rules".into(),
            Kind::About => "/api/about".into(),
            Kind::Legal => format!("/api/legal/{wanted}"),
            Kind::Published => format!("/api/published-pages/{wanted}"),
            // Without points there's only one board.
            Kind::Leaders if !self.has_points => "/api/leaderboard".into(),
            Kind::Leaders => address("/api/leaderboard", &[("period", self.period)]),
            Kind::Top => address(
                "/api/top-lists",
                &[("period", self.period), ("page", &page)],
            ),
            Kind::Filter => address("/api/list-filter", &[("q", wanted), ("page", &page)]),
            Kind::Members => {
                let asked = [
                    ("order", self.order),
                    ("period", self.period),
                    ("page", &page),
                    ("name", wanted),
                ];
                address("/api/user-directory", &asked)
            }
        };
        whole.trim_end_matches('?').to_owned()
    }

    pub fn start(&mut self) -> ListRequest {
        self.status = Status::Loading;
        self.loading_more = false;
        self.starts += 1;
        ListRequest {
            turn: self.turn,
            start: self.starts,
            address: self.request(self.page),
            more: false,
        }
    }

    pub fn load_more(&mut self) -> Option<ListRequest> {
        if self.loading_more || self.status != Status::Ready {
            return None;
        }
        let address = self.more.clone()?;
        self.loading_more = true;
        Some(ListRequest {
            turn: self.turn,
            start: self.starts,
            address,
            more: true,
        })
    }

    /// Answers what went wrong with loading more; the rest is in `status`.
    pub fn receive(
        &mut self,
        request: &ListRequest,
        answer: Result<Value, ForumError>,
    ) -> Option<String> {
        if request.start != self.starts {
            return None;
        }
        let mut found = match answer {
            Ok(found) => found,
            Err(error) if request.more => {
                self.loading_more = false;
                return Some(error.message());
            }
            Err(error) => {
                self.status = Status::Failed(error.message());
                return None;
            }
        };
        let page = if request.more {
            // A second answer to the first question must not turn the page twice.
            if !std::mem::take(&mut self.loading_more) {
                return None;
            }
            found["page"].as_u64().and_then(|page| page.try_into().ok())
        } else {
            self.rows.clear();
            Some(self.page)
        };
        let page: u32 = page.unwrap_or(self.page.saturating_add(1));
        let rows = match self.kind {
            Kind::Tags => found["tags"].take(),
            Kind::Tag => found["threads"].take(),
            Kind::Top | Kind::Filter => found["rows"].take(),
            Kind::Members => found["members"].take(),
            Kind::Leaders => {
                let board = if found["board"].is_object() {
                    "board"
                } else {
                    "allTime"
                };
                let board = found.pointer_mut(&format!("/{board}/leaderboard"));
                board.map(Value::take).unwrap_or_default()
            }
            Kind::Rules | Kind::About | Kind::Legal | Kind::Published => Value::Null,
        };
        // Somebody can move to the next page in between.
        if let Value::Array(rows) = rows {
            for row in rows {
                let known =
                    row["id"].is_number() && self.rows.iter().any(|other| other["id"] == row["id"]);
                if !known {
                    self.rows.push(row);
                }
            }
        }
        self.more = match self.kind {
            Kind::Tag => found["nextBefore"]
                .as_i64()
                .map(|before| format!("/api/tags/{}/posts?before={before}", self.wanted)),
            Kind::Top | Kind::Filter if found["hasMore"] == true => {
                Some(self.request(page.saturating_add(1)))
            }
            Kind::Members if found["more"] == true => Some(self.request(page.saturating_add(1))),
            _ => None,
        };
        if !request.more {
            self.found = found;
        }
        self.status = Status::Ready;
        None
    }

    fn title(&self, words: &Words) -> String {
        let key = match self.kind {
            Kind::Tags => "nav.tags",
            Kind::Tag => {
                let label = self.found["tag"]["label"].as_str();
                let label = label.unwrap_or(&self.wanted);
                return words.fill("tags.pageTitle", &[("label", label)]);
            }
            Kind::Leaders => "pages.leaderboardTitle",
            Kind::Top => "app.pageTop",
            Kind::Filter => "app.pageFilter",
            Kind::Members => "app.pageUsers",
            Kind::Rules => "pages.rulesTitle",
            Kind::About => {
                let name = self.found["name"].as_str().unwrap_or_default();
                return words.fill("about.title", &[("name", name)]);
            }
            Kind::Legal => {
                let known = LEGAL.iter().find(|(name, _)| *name == self.wanted);
                known.map_or(LEGAL[0].1, |(_, title)| title)
            }
            Kind::Published => {
                let by = self.found["page"]["author"]["username"].as_str();
                return by.map_or_else(String::new, |name| {
                    words.fill("publishedPage.byline", &[("name", name)])
                });
            }
        };
        words.fill(key, &[])
    }

    fn choices(&self, words: &Words) -> Vec<Value> {
        let row = |kind: &str, label: &str, all: &[Choice], now: &str| {
            let all = all.iter().map(|(value, key)| {
                let href = if kind == "sort" {
                    self.page_with(&self.wanted, value, self.period)
                } else {
                    self.page_with(&self.wanted, self.order, value)
                };
                json!({ "text": words.fill(key, &[]), "href": href, "picked": *value == now })
            });
            let all: Vec<Value> = all.collect();
            json!({ "kind": kind, "label": words.fill(label, &[]), "all": all })
        };
        let periods = |label: &str| row("since", label, self.kind.periods(), self.period);
        match self.kind {
            Kind::Leaders if self.has_points => vec![periods("gamification.periodsLabel")],
            Kind::Top => vec![periods("userDirectory.periodsLabel")],
            Kind::Members => vec![
                periods("userDirectory.periodsLabel"),
                row("sort", "search.sortLabel", &ORDERS, self.order),
            ],
            _ => vec![],
        }
    }

    fn post(&self, row: &Value, words: &Words) -> Value {
        let board = row["board"].as_str().unwrap_or_default();
        let by = row["author"].as_str().or(row["authorName"].as_str());
        let replies = row["replies"].as_u64().or(row["replyCount"].as_u64());
        json!({
            "id": row["id"],
            "text": excerpt(&row["excerpt"], words),
            "board": board,
            "boardLabel": board_label(board, words),
            "by": by,
            "replies": replies.map(|count| count.to_string()),
            "likes": row["likes"].as_u64().map(|count| count.to_string()),
            "day": day_of(&row["createdAt"], words),
        })
    }

    /// Somebody on the leaderboard or in the list of members. The forum leaves
    /// out what may not be shown.
    fn person(&self, index: usize, row: &Value, words: &Words) -> Value {
        let is_leader = self.kind == Kind::Leaders;
        let counts: &[Choice] = if is_leader {
            &[
                ("threads", "ux.lbThreads"),
                ("replies", "feed.repliesTitle"),
                ("reactionsReceived", "ux.lbReactions"),
            ]
        } else {
            &[
                ("likesReceived", "userSummary.likesReceived"),
                ("likesGiven", "userSummary.likesGiven"),
                ("posts", "userSummary.posts"),
                ("replies", "userSummary.replies"),
            ]
        };
        let stats = counts.iter().filter_map(|(name, key)| {
            let count = row[*name].as_u64()?;
            Some(json!({ "name": name, "label": words.fill(key, &[]), "count": count.to_string() }))
        });
        let score = row["score"].as_i64().filter(|_| is_leader);
        let joined = day_of(&row["joinedAt"], words);
        json!({
            "name": row["username"],
            "href": row["username"].as_str().map(|name| format!("/users/{name}")),
            "rank": is_leader.then(|| index + 1),
            "stats": stats.collect::<Vec<_>>(),
            "score": score.map(|score| json!({ "label": words.fill("ux.lbScore", &[]), "count": score.to_string() })),
            "joined": joined.map(|day| words.fill("profile.joined", &[("date", &day)])),
        })
    }

    /// A page to read. `read` makes blocks of what somebody wrote.
    pub fn text_page(&self, words: &Words, read: impl Fn(&str) -> Value) -> Value {
        let found = &self.found;
        let say = |key: &str, values: &[(&str, &str)]| words.fill(key, values);
        let own = |kind: &str, lines: Vec<Vec<Value>>| json!({ "kind": kind, "level": 2, "lines": lines });
        let part = |text: String| json!({ "type": "text", "text": text });
        let updated = |day: String| say("pages.rulesUpdated", &[("date", &day)]);
        let body = |value: &Value| read(value.as_str().unwrap_or_default());
        let (blocks, note, updated) = match self.kind {
            Kind::Rules => {
                let at = found["updatedAt"].as_str();
                let at: Option<Timestamp> = at.and_then(|at| at.parse().ok());
                let updated = at.map(|at| updated(words.full(at)));
                (body(&found["rules"]), None, updated)
            }
            Kind::Legal => {
                let day = format!(
                    "{}T00:00:00Z",
                    found["updated"].as_str().unwrap_or_default()
                );
                let day = day.parse().ok().map(|day| updated(words.on_day(day)));
                let note = say("pages.legalDraft", &[]);
                (body(&found["body"]), Some(note), day)
            }
            Kind::Published => (body(&found["page"]["body"]), None, None),
            _ => {
                let about = found["description"].as_str().unwrap_or_default().trim();
                let staff = found["staff"].as_array().into_iter().flatten();
                let staff = staff.filter_map(|one| {
                    let name = one["username"].as_str()?;
                    let role = match one["role"].as_str() {
                        Some("owner") => say("profile.roleOwner", &[]),
                        Some("admin") => say("profile.roleAdmin", &[]),
                        _ => String::new(),
                    };
                    let who = json!({ "type": "mention", "text": name, "href": format!("/users/{name}") });
                    Some(vec![who, part(format!(" {role}"))])
                });
                let staff: Vec<_> = staff.collect();
                let stats = &found["stats"];
                let count = |name: &str| words.number(stats[name].as_i64().unwrap_or_default(), 1);
                let line = |key: &str, total: &str, week: &str| {
                    let values = [("total", count(total)), ("week", count(week))];
                    vec![part(say(
                        key,
                        &values
                            .each_ref()
                            .map(|(name, value)| (*name, value.as_str())),
                    ))]
                };
                let staff = if staff.is_empty() {
                    own("paragraph", vec![vec![part(say("about.staffNone", &[]))]])
                } else {
                    own("list", staff)
                };
                let numbers = vec![
                    line("about.statPosts", "topics", "topicsWeek"),
                    line("about.statReplies", "replies", "repliesWeek"),
                    line("about.statMembers", "members", ""),
                ];
                let title = |key: &str| own("heading", vec![vec![part(say(key, &[]))]]);
                let mut all = vec![
                    title("about.staffTitle"),
                    staff,
                    title("about.statsTitle"),
                    own("list", numbers),
                ];
                if !about.is_empty() {
                    all.insert(0, own("paragraph", vec![vec![part(about.to_owned())]]));
                }
                (all.into(), None, None)
            }
        };
        json!({
            "blocks": blocks,
            "note": note,
            "updated": updated,
            "post": found["page"]["postId"].as_i64().map(|id| format!("/posts/{id}")),
        })
    }

    /// `members`: the forum has a list of all of them to go to.
    pub fn view(&self, words: &Words, members: bool) -> Value {
        let (status, message) = self.status.said();
        let say = |key: &str| words.fill(key, &[]);
        let is_people = matches!(self.kind, Kind::Leaders | Kind::Members);
        let rows = || self.rows.iter().enumerate();
        let people: Vec<Value> = rows()
            .filter(|(_, row)| is_people && row["username"].is_string())
            .map(|(index, row)| self.person(index, row, words))
            .collect();
        let posts: Vec<Value> = rows()
            .filter(|(_, row)| !is_people && self.kind != Kind::Tags && row["id"].is_number())
            .map(|(_, row)| self.post(row, words))
            .collect();
        let tags: Vec<Value> = rows()
            .filter(|_| self.kind == Kind::Tags)
            .filter_map(|(_, row)| {
                let slug = row["slug"].as_str().filter(|slug| is_tag(slug))?;
                Some(json!({ "label": row["label"], "href": format!("/tag/{slug}") }))
            })
            .collect();
        let empty = match self.kind {
            Kind::Tags => "tags.none",
            Kind::Tag => "tags.empty",
            Kind::Leaders => "pages.leaderboardEmpty",
            Kind::Members => "userDirectory.empty",
            Kind::Rules => "pages.rulesEmpty",
            _ => "userSummary.empty",
        };
        let is_empty = if self.kind.is_text() {
            self.kind == Kind::Rules && filled(&self.found["rules"]).is_none()
        } else {
            self.rows.is_empty()
        };
        let find = match self.kind {
            Kind::Filter => Some(("filter.inputLabel", "common.search", FILTER_MOST)),
            Kind::Members => Some((
                "userDirectory.searchLabel",
                "userDirectory.searchButton",
                NAME_MOST,
            )),
            _ => None,
        };
        let find = find.map(|(label, button, most)| {
            json!({ "label": say(label), "button": say(button), "text": self.typed, "most": most })
        });
        let ignored = self.found["ignored"].as_array().into_iter().flatten();
        let ignored: Vec<&str> = ignored.filter_map(Value::as_str).collect();
        let weights = &self.found["weights"];
        let points = weights.is_object().then(|| {
            let worth = ["thread", "reply", "reaction"].map(|name| weights[name].to_string());
            let [thread, reply, reaction] = &worth;
            let worth = [
                ("thread", &**thread),
                ("reply", reply),
                ("reaction", reaction),
            ];
            words.fill("gamification.pointsLine", &worth)
        });
        json!({
            "kind": self.kind.name(),
            "title": self.title(words),
            "status": status,
            "message": message,
            "choices": self.choices(words),
            "find": find,
            "syntax": (self.kind == Kind::Filter).then_some(FILTERS),
            "ignored": (!ignored.is_empty()).then(|| words.fill("filter.ignored", &[("terms", &ignored.join(" "))])),
            "points": points,
            "tags": tags,
            "posts": posts,
            "people": people,
            "empty": is_empty.then(|| say(empty)),
            "members": members && self.kind == Kind::Leaders,
            "hasMore": self.more.is_some(),
            "loadingMore": self.loading_more,
        })
    }
}

/// A tag whose address works.
pub fn is_tag(slug: &str) -> bool {
    (2..=24).contains(&slug.len())
        && slug
            .bytes()
            .all(|byte| matches!(byte, b'a'..=b'z' | b'0'..=b'9' | b'-'))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn list(kind: Kind, wanted: &str, asked: &[(&str, &str)]) -> List {
        let find = |name: &str| {
            let found = asked.iter().find(|(key, _)| *key == name);
            found
                .map(|(_, value)| (*value).to_owned())
                .unwrap_or_default()
        };
        List::new(kind, wanted, find, 1)
    }

    fn both(mut list: List) -> [String; 2] {
        [list.address(), list.start().address]
    }

    #[test]
    fn it_asks_like_the_website() {
        assert_eq!(both(list(Kind::Tags, "", &[])), ["/tags", "/api/tags"]);
        assert_eq!(
            both(list(Kind::Tag, "soup", &[])),
            ["/tag/soup", "/api/tags/soup/posts"]
        );
        assert_eq!(
            both(list(Kind::Leaders, "", &[("period", "year")])),
            ["/leaderboard?period=year", "/api/leaderboard"],
            "without points there's one board"
        );
        assert_eq!(
            both(list(
                Kind::Top,
                "",
                &[("period", "nonsense"), ("page", "2")]
            )),
            ["/top", "/api/top-lists?period=month&page=2"]
        );
        assert_eq!(
            both(list(Kind::Filter, " by:moss solved:no ", &[])),
            [
                "/filter?q=by%3Amoss+solved%3Ano",
                "/api/list-filter?q=by%3Amoss+solved%3Ano"
            ]
        );
        let members = [("order", "joined"), ("period", "week")];
        assert_eq!(
            both(list(Kind::Members, "Moss", &members)),
            [
                "/users?order=joined&period=week&name=moss",
                "/api/user-directory?order=joined&period=week&name=moss"
            ]
        );
        assert_eq!(list(Kind::Members, "no spaces", &[]).wanted, "");
    }

    #[test]
    fn more_goes_below_what_is_here_and_nobody_comes_twice() {
        let mut top = list(Kind::Top, "", &[]);
        let first = top.start();
        let page = |ids: &[i64], page: u32, more: bool| {
            let rows: Vec<Value> = ids
                .iter()
                .map(|id| json!({ "id": id, "excerpt": "hi" }))
                .collect();
            Ok(json!({ "rows": rows, "hasMore": more, "page": page }))
        };
        top.receive(&first, page(&[1, 2], 0, true));
        let more = top.load_more().expect("there's more");
        assert_eq!(more.address, "/api/top-lists?period=month&page=1");
        assert_eq!(top.load_more(), None, "asked once, not twice");
        let down = Err(ForumError::Http(503, "back in a bit".into()));
        assert_eq!(top.receive(&more, down).as_deref(), Some("back in a bit"));
        let more = top.load_more().expect("try again");
        top.receive(&more, page(&[2, 3], 1, false));
        let view = top.view(&Words::new(["en"]), false);
        assert_eq!(view["posts"].as_array().map(Vec::len), Some(3));
        assert_eq!(view["hasMore"], false);
    }

    #[test]
    fn an_answer_from_before_a_reload_is_thrown_away() {
        let mut leaders = list(Kind::Leaders, "", &[]);
        let (guest, member) = (leaders.start(), leaders.start());
        let board = |name: &str| {
            Ok(json!({ "allTime": { "leaderboard": [{ "username": name, "threads": 1 }] } }))
        };
        leaders.receive(&member, board("moss"));
        leaders.receive(&guest, board("blocked"));
        assert_eq!(leaders.rows[0]["username"], "moss");
        for odd in [
            json!({ "allTime": [] }),
            json!({ "allTime": 3, "board": {} }),
        ] {
            let asked = leaders.start();
            leaders.receive(&asked, Ok(odd));
            assert!(leaders.rows.is_empty());
        }
    }

    #[test]
    fn a_count_that_may_not_be_shown_is_left_out() {
        let words = Words::new(["en"]);
        let mut members = list(Kind::Members, "", &[]);
        let asked = members.start();
        let moss = json!({ "id": 2, "username": "moss", "posts": 3, "replies": 4, "joinedAt": "2025-01-02T00:00:00Z" });
        members.receive(&asked, Ok(json!({ "members": [moss], "more": false })));
        let person = &members.view(&words, true)["people"][0];
        let names: Vec<_> = person["stats"].as_array().into_iter().flatten().collect();
        assert_eq!(names.len(), 2, "{person}");
        assert!(person["rank"].is_null() && person["score"].is_null());

        let mut leaders = list(Kind::Leaders, "", &[]);
        leaders.has_points = true;
        let asked = leaders.start();
        assert_eq!(asked.address, "/api/leaderboard?period=all");
        let toad = json!({ "userId": 3, "username": "Toad", "threads": 1, "replies": 2, "reactionsReceived": 5, "score": 9 });
        let found = json!({ "weights": { "thread": 2, "reply": 1, "reaction": 1 }, "board": { "leaderboard": [toad] } });
        leaders.receive(&asked, Ok(found));
        let view = leaders.view(&words, true);
        assert_eq!(view["people"][0]["rank"], 1);
        assert_eq!(view["people"][0]["score"]["count"], "9");
        assert_eq!(
            view["points"],
            "each post is worth 2, each reply 1 and each reaction 1."
        );
    }

    #[test]
    fn a_tag_that_can_not_be_an_address_stays_out() {
        let mut tags = list(Kind::Tags, "", &[]);
        let asked = tags.start();
        let all = json!([{ "id": 1, "slug": "soup", "label": "soup" }, { "id": 2, "slug": "../x", "label": "no" }]);
        tags.receive(&asked, Ok(json!({ "tags": all })));
        let view = tags.view(&Words::new(["en"]), false);
        assert_eq!(
            view["tags"],
            json!([{ "label": "soup", "href": "/tag/soup" }])
        );
    }
}
