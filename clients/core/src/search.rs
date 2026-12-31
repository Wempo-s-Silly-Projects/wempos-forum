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

//! Looking for something: people, replies and posts, or every word of every
//! post when the forum has that switched on (module "search"). The same
//! addresses, choices and marked words as public/js/read/search-address.js.

use reqwest::Url;
use serde_json::{json, Value};

use crate::error::ForumError;
use crate::feed::Status;
use crate::text::mask_spoilers;
use crate::words::Words;

/// The first one is what you get without choosing.
const SINCE: [(&str, &str); 4] = [
    ("any", "search.sinceAny"),
    ("week", "search.sinceWeek"),
    ("month", "search.sinceMonth"),
    ("year", "search.sinceYear"),
];
const SORT: [(&str, &str); 2] = [
    ("relevant", "search.sortRelevant"),
    ("new", "search.sortNew"),
];
/// The forum takes no more than this, and neither does the box.
const MOST_CHARS: usize = 100;

fn chosen(list: &[(&'static str, &str)], value: &str) -> &'static str {
    let known = list.iter().find(|(name, _)| *name == value);
    known.unwrap_or(&list[0]).0
}

#[derive(Debug, Clone, PartialEq)]
pub struct Search {
    pub query: String,
    /// Every word of every post, instead of people, replies and posts.
    pub full: bool,
    since: &'static str,
    sort: &'static str,
    pub status: Status,
    pub found: Value,
    pub loading_more: bool,
    /// An older forum doesn't look in replies, or has no dates and no order to choose.
    pub in_replies: bool,
    pub has_choices: bool,
    /// Tells this search from the ones before it, for an answer that's late.
    pub turn: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SearchRequest {
    pub(crate) turn: u64,
    address: String,
    more: bool,
}

impl SearchRequest {
    pub(crate) fn address(&self) -> &str {
        &self.address
    }
}

/// Puts the chosen filters behind the words, like the website's own links.
pub(crate) fn address(path: &str, more: &[(&str, &str)]) -> String {
    let more = more.iter().filter(|(_, value)| !value.is_empty());
    // Only what comes behind the question mark is used.
    let whole = Url::parse_with_params("https://forum.invalid/", more).ok();
    let query = whole.as_ref().and_then(Url::query).unwrap_or_default();
    format!("{path}?{query}")
}

/// Nothing for the choice that's on without asking.
fn unless_first(list: &[(&str, &str)], value: &'static str) -> &'static str {
    if list[0].0 == value {
        ""
    } else {
        value
    }
}

impl Search {
    pub fn new(query: &str, full: bool, since: &str, sort: &str, turn: u64) -> Self {
        Self {
            query: query.trim().chars().take(MOST_CHARS).collect(),
            full,
            since: chosen(&SINCE, since),
            sort: chosen(&SORT, sort),
            status: Status::Loading,
            found: Value::Null,
            loading_more: false,
            in_replies: true,
            has_choices: true,
            turn,
        }
    }

    /// The page on the website that shows this.
    pub fn address(&self) -> String {
        self.page(self.full, self.since, self.sort)
    }

    fn page(&self, full: bool, since: &'static str, sort: &'static str) -> String {
        let sort = unless_first(&SORT, sort);
        if full {
            return address("/search", &[("q", &self.query), ("sort", sort)]);
        }
        let since = unless_first(&SINCE, since);
        address("/", &[("q", &self.query), ("since", since), ("sort", sort)])
    }

    fn request(&self, cursor: &str) -> SearchRequest {
        let sort = unless_first(&SORT, self.sort);
        let address = if self.full {
            let asked = [
                ("q", self.query.as_str()),
                ("sort", sort),
                ("cursor", cursor),
            ];
            address("/api/search/full", &asked)
        } else {
            let since = unless_first(&SINCE, self.since);
            let asked = [
                ("q", self.query.as_str()),
                ("in", if self.in_replies { "replies" } else { "" }),
                ("since", since),
                ("sort", sort),
            ];
            address("/api/search", &asked)
        };
        SearchRequest {
            turn: self.turn,
            address,
            more: !cursor.is_empty(),
        }
    }

    /// The full search has a page without words too, with nothing to ask.
    pub fn start(&mut self) -> Option<SearchRequest> {
        self.status = Status::Loading;
        if self.query.is_empty() {
            self.status = Status::Ready;
            return None;
        }
        Some(self.request(""))
    }

    pub fn load_more(&mut self) -> Option<SearchRequest> {
        if self.loading_more {
            return None;
        }
        let cursor = self.found["nextCursor"].as_str()?;
        let more = self.request(cursor);
        self.loading_more = true;
        Some(more)
    }

    /// Answers what went wrong with loading more; the rest is in `status`.
    pub fn receive(
        &mut self,
        request: &SearchRequest,
        answer: Result<Value, ForumError>,
    ) -> Option<String> {
        if !request.more {
            self.status = match answer {
                Ok(found) => {
                    self.found = found;
                    Status::Ready
                }
                Err(error) => Status::Failed(error.message()),
            };
            return None;
        }
        self.loading_more = false;
        match answer {
            Ok(mut more) => {
                if let (Value::Array(here), Value::Array(mut next)) =
                    (&mut self.found["posts"], more["posts"].take())
                {
                    here.append(&mut next);
                }
                self.found["nextCursor"] = more["nextCursor"].take();
                None
            }
            Err(error) => Some(error.message()),
        }
    }

    /// Everything on the page except the posts of the quick search, which are
    /// cards like anywhere else.
    pub fn view(&self, words: &Words) -> Value {
        let say = |key: &str| words.fill(key, &[]);
        let list = |name: &str| self.found[name].as_array().cloned();
        let choices = |label: &str, all: &[(&'static str, &str)], now: &str, since: bool| {
            let all: Vec<Value> = all
                .iter()
                .map(|(value, key)| {
                    let href = if since {
                        self.page(self.full, value, self.sort)
                    } else {
                        self.page(self.full, self.since, value)
                    };
                    json!({ "text": say(key), "href": href, "picked": *value == now })
                })
                .collect();
            json!({ "kind": if since { "since" } else { "sort" }, "label": say(label), "all": all })
        };
        let by_date = choices("search.sinceLabel", &SINCE, self.since, true);
        let sorted = choices("search.sortLabel", &SORT, self.sort, false);
        // The forum never says who started the conversation.
        let replies = list("replies").map(|replies| {
            let replies = replies.iter().map(|reply| {
                let body = mask_spoilers(reply["body"].as_str().unwrap_or_default());
                json!({ "where": say("feed.replyThreadBySomeone"), "parts": marked(&body, &[&self.query]), "href": format!("/posts/{}", reply["threadId"]) })
            });
            replies.collect::<Vec<_>>()
        });
        let people = list("users").unwrap_or_default();
        let people: Vec<Value> = people
            .iter()
            .map(|person| {
                let name = person["username"].as_str().unwrap_or_default();
                let bio = person["bio"].as_str().filter(|bio| !bio.is_empty());
                json!({ "parts": marked(name, &[&self.query]), "href": format!("/users/{name}"), "bio": bio })
            })
            .collect();
        let terms = list("terms").unwrap_or_default();
        let terms: Vec<&str> = terms.iter().filter_map(Value::as_str).collect();
        let found = list("posts").filter(|_| self.full).unwrap_or_default();
        let found: Vec<Value> = found
            .iter()
            .map(|post| {
                let when = post["createdAt"]
                    .as_str()
                    .and_then(|when| when.parse().ok());
                let author = post["author"].as_str().unwrap_or_default();
                let when = when.map(|when| words.full(when)).unwrap_or_default();
                json!({
                    "href": format!("/posts/{}", post["threadId"]),
                    "parts": marked(post["excerpt"].as_str().unwrap_or_default(), &terms),
                    "line": format!("{author} \u{b7} {when}"),
                })
            })
            .collect();
        let (status, message) = self.status.said();
        json!({
            "status": status,
            "message": message,
            "full": self.full,
            "asked": !self.query.is_empty(),
            "title": words.fill("feed.searchResultsFor", &[("query", &self.query)]),
            "choices": if !self.has_choices { vec![] } else if self.full { vec![sorted] } else { vec![by_date, sorted] },
            "classic": self.page(false, SINCE[0].0, SORT[0].0),
            "replies": replies,
            "people": people,
            "found": found,
            "hasMore": self.found["nextCursor"].is_string(),
            "loadingMore": self.loading_more,
        })
    }

    /// The posts of the quick search.
    pub fn posts(&self) -> impl Iterator<Item = &Value> {
        let posts = self.found["posts"].as_array().filter(|_| !self.full);
        posts.into_iter().flatten()
    }

    pub fn posts_mut(&mut self) -> impl Iterator<Item = &mut Value> {
        let posts = self.found.get_mut("posts").filter(|_| !self.full);
        posts.and_then(Value::as_array_mut).into_iter().flatten()
    }
}

/// Small letters, as long as each letter stays one letter: then the places in
/// both texts are the same.
fn small(text: &str) -> Vec<char> {
    let one = |char: char| {
        let mut lower = char.to_lowercase();
        lower
            .next()
            .filter(|_| lower.next().is_none())
            .unwrap_or(char)
    };
    text.chars().map(one).collect()
}

/// A text cut around the words that were looked for.
fn marked(text: &str, terms: &[&str]) -> Vec<Value> {
    let (letters, lower): (Vec<char>, Vec<char>) = (text.chars().collect(), small(text));
    let mut hit = vec![false; letters.len()];
    for term in terms {
        let term = small(term.trim());
        let mut from = 0;
        while !term.is_empty() && from + term.len() <= lower.len() {
            if lower[from..].starts_with(&term) {
                hit[from..from + term.len()].fill(true);
                from += term.len();
            } else {
                from += 1;
            }
        }
    }
    let places: Vec<usize> = (0..letters.len()).collect();
    let runs = places.chunk_by(|a, b| hit[*a] == hit[*b]);
    runs.map(|run| {
        let text: String = run.iter().map(|at| letters[*at]).collect();
        json!({ "text": text, "hit": hit[run[0]] })
    })
    .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn quick() -> Search {
        Search::new(" soup & bread ", false, "week", "nonsense", 1)
    }

    #[test]
    fn it_asks_like_the_website() {
        let asked = |mut search: Search| search.start().map(|asked| asked.address);
        assert_eq!(
            asked(quick()).as_deref(),
            Some("/api/search?q=soup+%26+bread&in=replies&since=week")
        );
        assert_eq!(
            asked(Search::new("soup", true, "week", "new", 1)).as_deref(),
            Some("/api/search/full?q=soup&sort=new")
        );
        let mut nothing = Search::new("", true, "", "", 1);
        assert_eq!(nothing.start(), None);
        assert_eq!(nothing.status, Status::Ready);
    }

    #[test]
    fn a_choice_is_an_address_of_the_website() {
        let view = quick().view(&Words::new(["en"]));
        assert_eq!(view["choices"][0]["all"][0]["href"], "/?q=soup+%26+bread");
        assert_eq!(view["choices"][0]["all"][1]["picked"], true);
        assert_eq!(
            view["choices"][1]["all"][1]["href"],
            "/?q=soup+%26+bread&since=week&sort=new"
        );
    }

    #[test]
    fn the_words_you_looked_for_are_marked() {
        let parts = |text: &str, terms: &[&str]| -> Vec<(String, bool)> {
            let parts = marked(text, terms).into_iter();
            parts
                .map(|part| {
                    let text = part["text"].as_str().unwrap_or_default().to_owned();
                    (text, part["hit"] == true)
                })
                .collect()
        };
        let own = |text: &str, hit: bool| (text.to_owned(), hit);
        assert_eq!(
            parts("Soup, soup and more", &["soup"]),
            [
                own("Soup", true),
                own(", ", false),
                own("soup", true),
                own(" and more", false)
            ]
        );
        assert_eq!(
            parts("\u{130}stanbul \u{1f35c} soup", &["SOUP", "stan"]),
            [
                own("\u{130}", false),
                own("stan", true),
                own("bul \u{1f35c} ", false),
                own("soup", true)
            ]
        );
        assert_eq!(parts("", &["a"]), []);
    }

    #[test]
    fn a_spoiler_in_a_found_reply_stays_shut() {
        let mut search = quick();
        let asked = search.start().expect("asks");
        let found = json!({ "replies": [{ "threadId": 4, "body": "the ||soup|| did it" }] });
        assert_eq!(search.receive(&asked, Ok(found)), None);
        let view = search.view(&Words::new(["en"]));
        assert!(!view["replies"].to_string().contains("soup"));
        assert_eq!(view["replies"][0]["href"], "/posts/4");
    }

    #[test]
    fn more_results_go_below_the_ones_that_are_here() {
        let mut search = Search::new("soup", true, "", "", 1);
        let first = search.start().expect("asks");
        let page = |id: i64, next: Value| json!({ "terms": ["soup"], "posts": [{ "threadId": id, "excerpt": "soup" }], "nextCursor": next });
        search.receive(&first, Ok(page(1, "abc".into())));
        let more = search.load_more().expect("there's more");
        assert!(more.address.ends_with("cursor=abc"));
        assert_eq!(search.load_more(), None, "it's on its way");
        search.receive(&more, Ok(page(2, Value::Null)));
        let view = search.view(&Words::new(["en"]));
        assert_eq!(view["found"].as_array().map(Vec::len), Some(2));
        assert_eq!(view["hasMore"], false);
    }
}
