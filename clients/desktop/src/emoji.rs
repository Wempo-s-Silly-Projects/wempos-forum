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

//! Emoji in color on Linux.
//!
//! GPUI there takes the first font that has a letter, and DejaVu Sans, which has
//! smileys without colors, comes before the emoji font. An emoji font can't be
//! asked for by name either: GPUI only takes fonts with an "m", or one of two
//! names it makes an exception for. So this gives the app a copy of the computer's
//! own emoji font under such a name. Only the name is different.

use std::{fs, process::Command};

/// What the copy is called.
pub const FAMILY: &str = "Wempos Forum Emoji";
/// The name inside a font that GPUI also takes without an "m".
const TAKEN: &str = "SegoeFluentIcons";

/// The computer's own color emoji font, or None where there isn't one the app can draw.
pub fn font() -> Option<Vec<u8>> {
    let found = Command::new("fc-match")
        .args(["-f", "%{file}", ":lang=und-zsye:color=true"])
        .output()
        .ok()?;
    let path = String::from_utf8(found.stdout).ok()?;
    renamed(&fs::read(path).ok()?)
}

fn number(font: &[u8], at: usize) -> Option<usize> {
    let bytes = font.get(at..at + 4)?;
    usize::try_from(u32::from_be_bytes(bytes.try_into().ok()?)).ok()
}

/// The same font with a new list of names behind it. None for a font without
/// pictures: the newer kind made of layers would come out empty.
fn renamed(font: &[u8]) -> Option<Vec<u8>> {
    if font.get(..4)? != [0, 1, 0, 0] {
        return None;
    }
    let tables = usize::from(u16::from_be_bytes(font.get(4..6)?.try_into().ok()?));
    let entry = |tag: &[u8]| {
        (0..tables)
            .map(|index| 12 + index * 16)
            .find(|at| font.get(*at..at + 4) == Some(tag))
    };
    entry(b"CBDT")?;
    let entry = entry(b"name")?;
    number(font, entry + 12)?;

    let names = names();
    let mut made = font.to_vec();
    made.resize(font.len().next_multiple_of(4), 0);
    let place = u32::try_from(made.len()).ok()?;
    let size = u32::try_from(names.len()).ok()?;
    made[entry + 8..entry + 12].copy_from_slice(&place.to_be_bytes());
    made[entry + 12..entry + 16].copy_from_slice(&size.to_be_bytes());
    made.extend(names);
    Some(made)
}

/// The "name" table: the family, the look, and the name GPUI checks.
fn names() -> Vec<u8> {
    let names = [(1_u16, FAMILY), (2, "Regular"), (6, TAKEN)];
    let start = 6 + names.len() * 12;
    let mut table: Vec<u8> = Vec::new();
    let mut texts: Vec<u8> = Vec::new();
    for word in [0, names.len(), start] {
        table.extend((word as u16).to_be_bytes());
    }
    for (kind, name) in names {
        let text: Vec<u8> = name.encode_utf16().flat_map(u16::to_be_bytes).collect();
        // Windows, Unicode, English.
        let record = [3, 1, 0x409, kind, text.len() as u16, texts.len() as u16];
        table.extend(record.iter().flat_map(|word| word.to_be_bytes()));
        texts.extend(text);
    }
    table.extend(texts);
    table
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_names_change() {
        // Two tables: pictures and names, both empty.
        let mut font = vec![0, 1, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0];
        for tag in [b"CBDT", b"name"] {
            font.extend(tag);
            font.extend([0; 12]);
        }
        let made = renamed(&font).expect("a font");
        assert_eq!(made[..36], font[..36]);
        let place = number(&made, 36).expect("a place");
        assert_eq!(made[place..], names());
        assert_eq!(number(&made, 40), Some(names().len()));
    }

    #[test]
    fn anything_else_is_left_alone() {
        assert_eq!(renamed(b""), None);
        assert_eq!(renamed(b"OTTO and more"), None);
        assert_eq!(renamed(&[0, 1, 0, 0, 0, 9, 0, 0, 0, 0, 0, 0]), None);
    }
}
