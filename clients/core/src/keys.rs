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

//! The keys that work everywhere while nobody is typing, the same as in
//! public/js/core/keys.js. The first three are single keys, so they can be
//! switched off (WCAG 2.1.4).

use jiff::Timestamp;

const SECOND_KEY_MS: i64 = 1000;

#[derive(Debug, Default)]
pub struct Keys {
    /// G was pressed, and when. H after it goes home.
    first: Option<Timestamp>,
}

impl Keys {
    /// What a key does, if it does something.
    pub fn read(&mut self, key: &str, now: Timestamp, all: bool) -> Option<&'static str> {
        let first = self.first.take();
        let soon = first.is_some_and(|first| {
            (0..=SECOND_KEY_MS).contains(&(now.as_millisecond() - first.as_millisecond()))
        });
        match key.to_lowercase().as_str() {
            "h" if all && soon => Some("home"),
            "g" if all => {
                self.first = Some(now);
                None
            }
            "/" if all => Some("search"),
            "?" if all => Some("help"),
            "j" => Some("nextCard"),
            "k" => Some("cardBefore"),
            "escape" => Some("close"),
            "down" => Some("nextPost"),
            "up" => Some("postBefore"),
            "pagedown" | "space" => Some("pageDown"),
            "pageup" => Some("pageUp"),
            "home" => Some("toStart"),
            "end" => Some("toEnd"),
            "f5" => Some("refresh"),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn g_and_then_h_goes_home() {
        let at = |ms: i64| Timestamp::from_millisecond(ms).expect("a time");
        let mut keys = Keys::default();
        assert_eq!(keys.read("h", at(0), true), None);
        assert_eq!(keys.read("G", at(0), true), None);
        assert_eq!(keys.read("h", at(900), true), Some("home"));
        keys.read("g", at(2000), true);
        assert_eq!(keys.read("h", at(3001), true), None, "too late");
        assert_eq!(keys.read("/", at(4000), false), None, "switched off");
        assert_eq!(keys.read("j", at(4000), false), Some("nextCard"));
    }
}
