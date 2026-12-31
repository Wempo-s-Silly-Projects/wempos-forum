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

//! For `prism.native.js`: a JSON list of [language, code] comes in, the
//! coloured lines of each go out, and how long the slowest took in milliseconds.

use std::io::Read;
use std::time::Instant;

use serde_json::json;
use wempos_forum_core::prism::lines;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut given = String::new();
    std::io::stdin().read_to_string(&mut given)?;
    let texts: Vec<(String, String)> = serde_json::from_str(&given)?;
    let answers: Vec<_> = texts
        .iter()
        .map(|(language, code)| {
            let began = Instant::now();
            let found = lines(language, code);
            json!([found, began.elapsed().as_millis()])
        })
        .collect();
    println!("{}", serde_json::to_string(&answers)?);
    Ok(())
}
