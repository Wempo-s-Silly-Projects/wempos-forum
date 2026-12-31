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

//! This forum's own facts: its name, what its owner switched on and the
//! settings they changed. The server writes them into every page as `<meta>`
//! tags, so the apps read them from the same place the website does.

use std::collections::HashMap;

use serde_json::Value;

#[derive(Debug, Clone, Default)]
pub struct Site {
    facts: HashMap<String, String>,
    settings: Value,
}

impl Site {
    /// Out of the forum's home page. What isn't there stays at its default.
    pub fn read(page: &str) -> Self {
        let facts: HashMap<String, String> = page
            .split("<meta ")
            .skip(1)
            .filter_map(|rest| {
                let tag = &rest[..rest.find('>')?];
                Some((attribute(tag, "name")?, attribute(tag, "content")?))
            })
            .collect();
        let settings = facts
            .get("site-settings")
            .and_then(|text| serde_json::from_str(text).ok())
            .unwrap_or_default();
        Self { facts, settings }
    }

    pub fn fact(&self, name: &str) -> &str {
        self.facts.get(name).map_or("", |fact| fact.trim())
    }

    /// Features that are off until the owner switches them on.
    pub fn opted_in(&self, module: &str) -> bool {
        let on = self.fact("site-modules-on");
        on.split(',').any(|id| id.trim() == module)
    }

    /// The page says which other features are off. Until it's here none is on.
    pub fn is_on(&self, module: &str) -> bool {
        let off = self.facts.get("site-modules-off");
        off.is_some_and(|off| off.split(',').all(|id| id.trim() != module))
    }

    pub fn number(&self, setting: &str) -> f64 {
        self.settings[setting].as_f64().unwrap_or_default()
    }

    /// A yes-or-no setting that's off until the owner switches it on.
    pub fn switched_on(&self, setting: &str) -> bool {
        self.settings[setting] == true
    }

    /// A text the owner changed; an empty one counts too.
    pub fn changed(&self, setting: &str) -> Option<&str> {
        self.settings[setting].as_str()
    }

    pub fn text(&self, setting: &str) -> &str {
        self.settings[setting].as_str().unwrap_or_default()
    }
}

fn attribute(tag: &str, name: &str) -> Option<String> {
    let from = tag.find(&format!("{name}=\""))? + name.len() + 2;
    let value = &tag[from..];
    let value = &value[..value.find('"')?];
    let plain = [
        ("&quot;", "\""),
        ("&#39;", "'"),
        ("&#x27;", "'"),
        ("&lt;", "<"),
        ("&gt;", ">"),
        // Last, or "&amp;lt;" would turn into "<".
        ("&amp;", "&"),
    ];
    Some(plain.iter().fold(value.to_owned(), |text, (code, sign)| {
        text.replace(code, sign)
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_the_server_wrote() {
        let site = Site::read(concat!(
            "<meta charset=\"utf-8\"><meta property=\"og:x\" content=\"no\">",
            "<meta name=\"site-name\" content=\"Moss &amp; &quot;Friends&quot; &amp;lt;3\">",
            "<meta name=\"site-modules-on\" content=\"hashtags, featured-link\">",
            "<meta name=\"site-settings\" content=\"{&quot;topic_views_heat_low&quot;:5,&quot;global_notice&quot;:&quot;hi&quot;}\">",
        ));
        assert_eq!(site.fact("site-name"), "Moss & \"Friends\" &lt;3");
        assert!(site.opted_in("featured-link") && !site.opted_in("feature"));
        assert_eq!(site.number("topic_views_heat_low"), 5.);
        assert_eq!(site.text("global_notice"), "hi");
        let empty = Site::read("<h1>nope</h1>");
        assert_eq!((empty.fact("site-name"), empty.number("x")), ("", 0.));
    }
}
