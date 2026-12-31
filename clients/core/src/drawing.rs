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

//! The small drawing a member without a picture gets, made from the name
//! alone. The same one as on the website, which draws it with minidenticons
//! 4.2.1 by Laurent Payot (MIT), <https://github.com/laurentpayot/minidenticons>.

use serde_json::{json, Value};

const COLORS: u32 = 9;
const SATURATION: f64 = 0.55;
const LIGHTNESS: f64 = 0.45;

fn hash(name: &str) -> u32 {
    let hash = name.encode_utf16().fold(5_i64, |hash, unit| {
        // JavaScript's ^ works on the lowest 32 bits.
        i64::from(hash as i32 ^ i32::from(unit)) * -5
    });
    (hash as u32) >> 2
}

fn color(hue: f64) -> String {
    let reach = SATURATION * LIGHTNESS.min(1. - LIGHTNESS);
    let part = |offset: f64| {
        let place = (offset + hue / 30.) % 12.;
        let share = LIGHTNESS - reach * (place - 3.).min(9. - place).clamp(-1., 1.);
        (share * 255.).round() as u8
    };
    format!("#{:02x}{:02x}{:02x}", part(0.), part(8.), part(4.))
}

/// `{ color, rows }`: five rows of five squares, true where there's color.
pub fn drawing(name: &str) -> Value {
    let hash = hash(name);
    let filled = |column: usize, row: usize| {
        let column = if column > 2 { 4 - column } else { column };
        !name.is_empty() && hash & (1 << (column * 5 + row)) != 0
    };
    let rows: Vec<Vec<bool>> = (0..5)
        .map(|row| (0..5).map(|column| filled(column, row)).collect())
        .collect();
    json!({ "color": color(f64::from(hash % COLORS) * 40.), "rows": rows })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Written down from minidenticons itself, which isn't in this repository.
    #[test]
    fn draws_what_minidenticons_draws() {
        let made = drawing("Wempo");
        let rows = made["rows"].as_array().into_iter().flatten();
        let lines: Vec<String> = rows
            .map(|row| {
                let row = row.as_array().into_iter().flatten();
                row.map(|filled| if *filled == true { '#' } else { '.' })
                    .collect()
            })
            .collect();
        assert_eq!(made["color"], "#88b234");
        assert_eq!(lines, [".#.#.", ".#.#.", "#.#.#", "##.##", "#.#.#"]);
    }
}
