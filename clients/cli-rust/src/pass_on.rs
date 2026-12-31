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

//! Passing a post on: quoting it in a reply, and links for other sites. The
//! same as clients/cli/src/pass-on.js.

use reqwest::Url;
use serde_json::Value;

use crate::commands::{oops, Fine};
use crate::markdown::mask_spoilers;

const LONGEST: usize = 120;
const TITLE_CHARS: usize = 100;

fn one_line(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}
fn cut(text: &str, longest: usize) -> String {
    if text.chars().count() > longest {
        text.chars().take(longest).collect::<String>() + "…"
    } else {
        text.into()
    }
}
fn body_of(post: &Value) -> String {
    mask_spoilers(post["body"].as_str().unwrap_or_default())
}

/// "> @name: what they said", to go on top of a reply. Spoilers stay covered.
pub fn quote_line(post: &Value, part: Option<&str>) -> Fine<String> {
    let said = one_line(&body_of(post));
    let wanted = part.map_or_else(|| said.clone(), one_line);
    if wanted.is_empty() || !said.contains(&wanted) {
        return oops("that part isn't in the post. type it just like it's there.");
    }
    let name = post["author"]["username"].as_str().unwrap_or("somebody");
    Ok(format!("> @{name}: {}\n", cut(&wanted, LONGEST)))
}

fn is_host(host: &str) -> bool {
    let parts: Vec<&str> = host.split('.').collect();
    let is_part = |part: &&str| {
        (1..=63).contains(&part.len())
            && !part.starts_with('-')
            && !part.ends_with('-')
            && part
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
    };
    let last = parts.last().copied().unwrap_or_default();
    parts.len() > 1
        && parts.iter().all(is_part)
        && last.len() > 1
        && last.bytes().all(|byte| byte.is_ascii_lowercase())
}

/// The page of a site to share a post on. `host` is somebody's Mastodon server.
pub fn share_page(to: &str, post: &Value, url: &str, host: Option<&str>) -> Fine<String> {
    let is_for_everyone =
        post["visibility"] == "public" && post["publicLevel"].as_i64().unwrap_or(0) <= 0;
    if post["parent"].is_object() || !is_for_everyone {
        return oops("not everyone can see that one, so it can't be shared. for just the link, leave the site out.");
    }
    let body = body_of(post);
    let first = body.lines().map(str::trim).find(|line| !line.is_empty());
    let title = cut(first.unwrap_or_default(), TITLE_CHARS);
    let text = format!("{title} {url}");
    let text = text.trim();
    let (page, query) = match to {
        "x" => (
            "https://x.com/intent/tweet".into(),
            vec![("text", title.as_str()), ("url", url)],
        ),
        "bluesky" => (
            "https://bsky.app/intent/compose".into(),
            vec![("text", text)],
        ),
        "reddit" => (
            "https://www.reddit.com/submit".into(),
            vec![("url", url), ("title", title.as_str())],
        ),
        _ => match host.filter(|host| is_host(host)) {
            Some(host) => (format!("https://{host}/share"), vec![("text", text)]),
            None => {
                return oops(
                    "which mastodon server are you on? add it like: --host mastodon.social",
                )
            }
        },
    };
    Ok(Url::parse_with_params(&page, query)
        .expect("an address")
        .into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn quotes_and_shares_like_the_node_version() {
        let post = json!({ "id": 5, "body": "one\n\ntwo ||secret|| three", "visibility": "public", "publicLevel": 0, "parent": null, "author": { "username": "Bob" } });
        assert_eq!(
            quote_line(&post, None).expect("fine"),
            "> @Bob: one two ▒▒▒ three\n"
        );
        assert!(quote_line(&post, Some("secret")).is_err());
        let share = |to, host| share_page(to, &post, "https://forum.test/posts/5", host);
        assert_eq!(
            share("reddit", None).expect("fine"),
            "https://www.reddit.com/submit?url=https%3A%2F%2Fforum.test%2Fposts%2F5&title=one"
        );
        assert!(share("mastodon", Some("mastodon.social")).is_ok());
        assert!(share("mastodon", Some("evil.example/x?")).is_err());
    }
}
