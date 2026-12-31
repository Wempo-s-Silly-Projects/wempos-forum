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

//! For `text.native.js`: a JSON list of texts comes in, what the core makes of
//! each one goes out.

use std::io::Read;

use serde_json::{json, Value};
use wempos_forum_core::text::{mask_spoilers, masked_excerpt, one_line, scan, tokenize};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut given = String::new();
    std::io::stdin().read_to_string(&mut given)?;
    let texts: Vec<String> = serde_json::from_str(&given)?;
    let answers: Vec<Value> = texts
        .iter()
        .map(|text| {
            let tokens = |hashtags| -> Vec<Value> {
                tokenize(text, hashtags)
                    .into_iter()
                    .map(|token| json!([token.kind.name(), token.text, token.href]))
                    .collect()
            };
            let blocks: Vec<Value> = scan(text)
                .into_iter()
                .map(|block| {
                    let lines: Vec<_> = block.lines.into_iter().map(|(line, _)| line).collect();
                    json!([format!("{:?}", block.kind).to_lowercase(), lines, block.level, block.info])
                })
                .collect();
            json!({
                "tokens": tokens(false), "tagged": tokens(true), "blocks": blocks,
                "masked": mask_spoilers(text), "excerpt": masked_excerpt(text, 12), "line": one_line(text),
            })
        })
        .collect();
    println!("{}", serde_json::to_string(&answers)?);
    Ok(())
}
