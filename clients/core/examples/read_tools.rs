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

//! For `tools.native.js`: what the core makes of a JSON list of texts, and
//! every emoji in every tone.

use std::io::Read;

use serde_json::{json, Value};
use wempos_forum_core::tools::{find_emoji, is_shouting, sentence_case, EMOJI};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut given = String::new();
    std::io::stdin().read_to_string(&mut given)?;
    let texts: Vec<String> = serde_json::from_str(&given)?;
    let read = |text: &String| {
        let found: Vec<_> = find_emoji(text).iter().map(|emoji| emoji.slug).collect();
        json!([is_shouting(text), sentence_case(text), found])
    };
    let emoji = EMOJI.iter().flat_map(|(_, all)| all);
    let emoji: Vec<Value> = emoji
        .map(|emoji| json!([emoji.slug, ([0, 1, 5].map(|tone| emoji.text(tone)))]))
        .collect();
    let texts: Vec<Value> = texts.iter().map(read).collect();
    println!("{}", json!({ "texts": texts, "emoji": emoji }));
    Ok(())
}
