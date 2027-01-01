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

//! For `words.native.js`: `[[then, now]]` comes in, every language's words for
//! those times go out.

use std::io::Read;

use jiff::Timestamp;
use serde_json::{json, Value};
use wempos_forum_core::words::Words;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut given = String::new();
    std::io::stdin().read_to_string(&mut given)?;
    let times: Vec<[i64; 2]> = serde_json::from_str(&given)?;
    let mut said = serde_json::Map::new();
    for language in Words::languages().as_array().into_iter().flatten() {
        let code = language["code"].as_str().unwrap_or_default();
        let words = Words::new([code]);
        let lines = times
            .iter()
            .map(|[then, now]| {
                let (then, now) = (
                    Timestamp::from_millisecond(*then)?,
                    Timestamp::from_millisecond(*now)?,
                );
                Ok(json!([
                    words.ago(then, now),
                    words.full(then),
                    words.until(then, now).unwrap_or_default(),
                    words.left(then, now),
                ]))
            })
            .collect::<Result<Vec<Value>, jiff::Error>>()?;
        said.insert(code.to_owned(), lines.into());
    }
    println!("{}", Value::from(said));
    Ok(())
}
