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

//! What a link on a line of its own plays: a YouTube video, or a video, sound
//! or 3D model on the forum itself. The rules of `public/js/text/embeds.js`.

use percent_encoding::percent_decode_str;
use reqwest::Url;
use serde_json::{json, Value};

const MAX_URL: usize = 2048;
const DAY_SECONDS: u32 = 86_400;
const YOUTUBE: [&str; 6] = [
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "youtu.be",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
];

fn kind_of(ending: &str) -> Option<&'static str> {
    Some(match ending.to_ascii_lowercase().as_str() {
        "m3u8" | "mp4" | "webm" | "ogv" => "video",
        "mp3" | "ogg" | "oga" | "opus" | "wav" | "flac" | "m4a" => "audio",
        "glb" | "gltf" => "model",
        _ => return None,
    })
}

fn count(typed: &str, digits: usize) -> Option<u32> {
    let whole =
        (1..=digits).contains(&typed.len()) && typed.bytes().all(|one| one.is_ascii_digit());
    typed.parse().ok().filter(|_| whole)
}

/// Where a video starts: "90", "1m30s", "1h2m3s". Anything else is the beginning.
fn start_seconds(typed: &str) -> u32 {
    let typed = typed.trim().to_ascii_lowercase();
    if let Some(seconds) = count(&typed, 6) {
        return if seconds <= DAY_SECONDS { seconds } else { 0 };
    }
    let mut rest = typed.as_str();
    let mut total = 0;
    for (unit, digits, worth) in [('h', 2, 3600), ('m', 4, 60), ('s', 6, 1)] {
        if let Some((number, after)) = rest.split_once(unit) {
            let Some(number) = count(number, digits) else {
                return 0;
            };
            total += number * worth;
            rest = after;
        }
    }
    if rest.is_empty() && total <= DAY_SECONDS {
        total
    } else {
        0
    }
}

/// The video's own page, without anything else that was in the address.
fn youtube(url: &Url) -> Option<String> {
    let host = url.host_str().filter(|host| YOUTUBE.contains(host))?;
    let asked = |wanted: &str| {
        let mut pairs = url.query_pairs();
        pairs
            .find(|(name, _)| name == wanted)
            .map(|(_, value)| value.into_owned())
    };
    let mut path = url
        .path()
        .trim_start_matches('/')
        .trim_end_matches('/')
        .split('/');
    let id = match (host, path.next()?, path.next()) {
        ("youtu.be", id, None) => id.to_owned(),
        (_, "watch", None) => asked("v")?,
        (_, "shorts" | "embed" | "live", Some(id)) => id.to_owned(),
        _ => return None,
    };
    let known = |one: char| one.is_ascii_alphanumeric() || one == '-' || one == '_';
    if path.next().is_some() || id.len() != 11 || !id.chars().all(known) {
        return None;
    }
    let start = start_seconds(&asked("t").or_else(|| asked("start")).unwrap_or_default());
    let from = if start > 0 {
        format!("&t={start}")
    } else {
        String::new()
    };
    Some(format!("https://www.youtube.com/watch?v={id}{from}"))
}

#[derive(Debug, PartialEq)]
struct Embed {
    kind: &'static str,
    href: String,
    name: String,
}

fn embed_for(address: &str, forum: &Url) -> Option<Embed> {
    if address.len() > MAX_URL {
        return None;
    }
    let url = forum.join(address).ok()?;
    let is_web = matches!(url.scheme(), "http" | "https");
    if !is_web || !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    if let Some(href) = youtube(&url) {
        return Some(Embed {
            kind: "youtube",
            href,
            name: String::new(),
        });
    }
    if url.origin() != forum.origin() {
        return None;
    }
    let file = url.path().rsplit('/').next()?;
    let kind = kind_of(file.rsplit_once('.')?.1)?;
    let name = percent_decode_str(file).decode_utf8();
    Some(Embed {
        kind,
        href: url.to_string(),
        name: name.map_or_else(|_| file.to_owned(), |name| name.into_owned()),
    })
}

/// A text that is one link and nothing else, bare or as `[words](address)`,
/// and the words on it.
fn lone_link(text: &str) -> Option<(&str, &str)> {
    let link = text.trim();
    let one_word = |address: &str| !address.is_empty() && !address.contains(char::is_whitespace);
    if let Some((label, address)) = link
        .strip_prefix('[')
        .and_then(|rest| rest.strip_suffix(')')?.split_once("]("))
    {
        let plain = one_word(address) && !address.contains(['(', ')']);
        let named = !label.is_empty() && !label.contains(['[', ']', '\n']);
        return (plain && named).then(|| (address, label.trim()));
    }
    let start = link.get(..8).unwrap_or(link).to_ascii_lowercase();
    let is_web = start.starts_with("http://") || start.starts_with("https://");
    let is_here = link.starts_with('/') && !link.starts_with("//") && link.len() > 1;
    (one_word(link) && (is_web || is_here)).then_some((link, ""))
}

/// The block for a text that is only a link to something that plays:
/// `{ kind: "player", plays, href, text }`. `video` names one without a name.
pub fn player(text: &str, forum: &Url, video: &str) -> Option<Value> {
    let (address, label) = lone_link(text)?;
    let embed = embed_for(address, forum)?;
    let names = [label, embed.name.as_str(), video];
    let title = names.into_iter().find(|one| !one.is_empty());
    Some(json!({ "kind": "player", "plays": embed.kind, "href": embed.href, "text": title }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn here() -> Url {
        "https://forum.test".parse().expect("an address")
    }

    #[test]
    fn only_a_link_by_itself_plays() {
        assert_eq!(lone_link(" [Clip](/v.mp4) "), Some(("/v.mp4", "Clip")));
        assert_eq!(lone_link("/v.mp4"), Some(("/v.mp4", "")));
        for text in [
            "look https://youtu.be/dQw4w9WgXcQ",
            "//evil.test/x",
            "a\nb",
            "[a](b c)",
            "[](/v.mp4)",
            "",
            "/",
        ] {
            assert_eq!(lone_link(text), None, "{text}");
        }
        let shown = player("/a/duck.glb", &here(), "a video").expect("a model");
        assert_eq!(shown["text"], "duck.glb");
        let shown = player("https://youtu.be/dQw4w9WgXcQ", &here(), "a video").expect("a video");
        assert_eq!(shown["text"], "a video");
    }

    #[test]
    fn plays_what_the_website_plays() {
        let found = |address: &str| {
            let embed = embed_for(address, &here())?;
            Some((embed.kind, embed.href, embed.name))
        };
        let video = |href: &str| Some(("youtube", href.into(), String::new()));
        let watch = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
        assert_eq!(
            found("https://youtu.be/dQw4w9WgXcQ?t=1m5s"),
            video(&format!("{watch}&t=65"))
        );
        assert_eq!(
            found("https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=x"),
            video(watch)
        );
        assert_eq!(
            found("https://www.youtube.com/shorts/dQw4w9WgXcQ/"),
            video(watch)
        );
        assert_eq!(
            found("/a/my%20clip.MP4"),
            Some((
                "video",
                "https://forum.test/a/my%20clip.MP4".into(),
                "my clip.MP4".into()
            ))
        );
        let kind = |address: &str| found(address).map(|(kind, ..)| kind);
        assert_eq!(kind("/tune.ogg"), Some("audio"));
        assert_eq!(kind("/live.m3u8"), Some("video"));
        assert_eq!(kind("/duck.glb"), Some("model"));
        for address in [
            "https://other.test/v.mp4",
            "https://evil.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://youtu.be/short",
            "https://youtu.be/dQw4w9WgXcQ/more",
            "javascript:alert(1)//.mp4",
            "https://a:b@forum.test/v.mp4",
            "/page",
        ] {
            assert_eq!(found(address), None, "{address}");
        }
        let starts = ["90", "1h2m3s", "25h", "soon", "", "5m1h", "99999999999s"];
        assert_eq!(starts.map(start_seconds), [90, 3723, 0, 0, 0, 0, 0]);
    }
}
