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

//! Arabic, Hebrew and their neighbours are written from right to left. GPUI
//! draws a line of them fine, but breaks a long one in the wrong places, so
//! the screen breaks such a text into pieces itself and lets them wrap.

use std::ops::Range;

/// Put in front of a piece, it makes the whole piece read from the right.
pub const FROM_THE_RIGHT: &str = "\u{200f}";

fn from_the_right(letter: char) -> bool {
    matches!(letter as u32, 0x590..=0x8ff | 0xfb1d..=0xfdff | 0xfe70..=0xfeff)
        && letter.is_alphabetic()
}

/// Which way a text is read: from the right, from the left, or neither.
fn side(text: &str) -> Option<bool> {
    text.chars()
        .find(|letter| letter.is_alphabetic())
        .map(from_the_right)
}

pub fn has_right(text: &str) -> bool {
    text.contains(FROM_THE_RIGHT) || text.chars().any(from_the_right)
}

pub struct Line {
    /// The line starts on the right.
    pub right: bool,
    /// A word each, with the space behind it. Words that go the other way
    /// than the line stay together, or they'd end up in the wrong order.
    pub pieces: Vec<Range<usize>>,
}

/// `page` is true when the whole page starts on the right.
pub fn lines(text: &str, page: bool) -> Vec<Line> {
    let mut start = 0;
    text.split('\n')
        .map(|line| {
            let from = start;
            start += line.len() + 1;
            let right = has_right(line) && (page || side(line) == Some(true));
            let mut pieces: Vec<Range<usize>> = Vec::new();
            let mut at = from;
            let mut other = false;
            for word in line.split_inclusive(' ') {
                let range = at..at + word.len();
                at = range.end;
                let turned =
                    side(word).map_or(other && !word.trim().is_empty(), |side| side != right);
                match pieces.last_mut() {
                    Some(last) if turned && other => last.end = range.end,
                    _ => pieces.push(range),
                }
                other = turned;
            }
            Line { right, pieces }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(text: &str, page: bool) -> Vec<(bool, Vec<&str>)> {
        lines(text, page)
            .into_iter()
            .map(|line| {
                (
                    line.right,
                    line.pieces.into_iter().map(|piece| &text[piece]).collect(),
                )
            })
            .collect()
    }

    #[test]
    fn a_line_goes_the_way_of_its_first_letter() {
        assert_eq!(
            read("שלום לכולם\n\nhi there", false),
            [
                (true, vec!["שלום ", "לכולם"]),
                (false, vec![]),
                (false, vec!["hi ", "there"])
            ]
        );
    }

    #[test]
    fn on_a_page_from_the_right_every_arabic_line_starts_there() {
        assert_eq!(
            read("Demo forum: שלום", true),
            [(true, vec!["Demo forum: ", "שלום"])]
        );
        assert_eq!(read("hi there", true), [(false, vec!["hi ", "there"])]);
    }

    #[test]
    fn words_that_go_the_other_way_stay_together() {
        assert_eq!(
            read("שלום my forum 3 כאן", false),
            [(true, vec!["שלום ", "my forum 3 ", "כאן"])]
        );
        assert_eq!(
            read("they say שלום לכולם here", false),
            [(false, vec!["they ", "say ", "שלום לכולם ", "here"])]
        );
    }
}
