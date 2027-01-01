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

//! `data-enter="type"`: a text that types itself when it comes on the screen,
//! and then goes up and down once like a wave, letter by letter.

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;
use std::time::{Duration, Instant};

use crate::falling::{Falling, Kind};
use crate::sides;

const LETTER: Duration = Duration::from_millis(45);
const WAVE_LETTER: Duration = Duration::from_millis(30);
const WAVE: Duration = Duration::from_millis(600);
/// How high a letter goes, as a share of the text size, and when it's there.
const HIGH: f32 = 0.15;
const TOP: f32 = 0.4;

/// When every typing text came on the screen, by its place and words.
#[derive(Default)]
pub struct Entered {
    before: HashMap<(String, String), Instant>,
    now: HashMap<(String, String), Instant>,
    fell: HashMap<String, Rc<RefCell<Falling>>>,
    falling: HashMap<String, Rc<RefCell<Falling>>>,
}

impl Entered {
    /// A text that isn't in this drawing starts over when it comes back.
    pub(crate) fn next_drawing(&mut self) {
        self.before = std::mem::take(&mut self.now);
        self.fell = std::mem::take(&mut self.falling);
    }

    pub(crate) fn falling(&mut self, place: &str, kind: Kind) -> Rc<RefCell<Falling>> {
        let same = self.fell.get(place).cloned();
        let falling = same.unwrap_or_else(|| Rc::new(RefCell::new(Falling::new(kind))));
        self.falling.insert(place.to_owned(), falling.clone());
        falling
    }

    pub(crate) fn typing(&mut self, place: &str, text: &str) -> Typing {
        let key = (place.to_owned(), text.to_owned());
        let since = self.before.get(&key).copied().unwrap_or_else(Instant::now);
        self.now.insert(key, since);
        Typing {
            since,
            first: 0,
            all: text.chars().count(),
            waves: !sides::has_right(text),
        }
    }
}

/// How far a text is, or one part of it.
#[derive(Clone, Copy)]
pub(crate) struct Typing {
    since: Instant,
    /// How many letters of the whole text come before this part.
    first: usize,
    all: usize,
    /// Letters that hang together, as in Arabic, stay where they are.
    waves: bool,
}

/// CSS's ease-out, near enough to not see the difference.
fn ease_out(share: f32) -> f32 {
    1. - (1. - share).powf(1.7)
}

impl Typing {
    /// The part of `text` that starts at `start`, with `mark` in front of it.
    pub fn part(self, text: &str, start: usize, mark: &str) -> Self {
        let before = text[..start].chars().count();
        Typing {
            first: (self.first + before).saturating_sub(mark.chars().count()),
            ..self
        }
    }

    pub fn done(&self, text: &str) -> bool {
        let last = self.first + text.chars().count();
        let end = LETTER * self.all as u32
            + if self.waves {
                WAVE_LETTER * last as u32 + WAVE
            } else {
                Duration::ZERO
            };
        self.since.elapsed() >= end
    }

    /// How high the letter at `index` is, as a share of the text size, or None before it's typed.
    pub fn letter(&self, text: &str, index: usize) -> Option<f32> {
        self.letter_after(self.since.elapsed(), text, index)
    }

    fn letter_after(&self, passed: Duration, text: &str, index: usize) -> Option<f32> {
        let letter = (self.first + text[..index].chars().count()) as u32;
        if passed < LETTER * (letter + 1) {
            return None;
        }
        let Some(wave) = passed
            .checked_sub(LETTER * self.all as u32 + WAVE_LETTER * letter)
            .filter(|_| self.waves)
        else {
            return Some(0.);
        };
        let share = wave.as_secs_f32() / WAVE.as_secs_f32();
        Some(match share {
            share if share < TOP => HIGH * ease_out(share / TOP),
            share if share < 1. => HIGH * (1. - ease_out((share - TOP) / (1. - TOP))),
            _ => 0.,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn types_every_letter_and_then_waves_once() {
        let text = "h\u{e9}llo";
        let typing = Entered::default().typing("0", text);
        let at = |millis, index| typing.letter_after(Duration::from_millis(millis), text, index);
        assert_eq!(at(0, 0), None);
        assert_eq!(at(46, 0), Some(0.));
        assert_eq!(at(91, 1), Some(0.), "the second letter is two bytes long");
        assert_eq!(at(91, 3), None);
        assert_eq!(at(225, 5), Some(0.));
        assert!(at(225 + 240, 0).is_some_and(|up| (up - HIGH).abs() < 0.001));
        assert_eq!(at(225 + 600, 0), Some(0.));
        assert!(at(225 + 600, 5).is_some_and(|up| up > 0.));
    }

    #[test]
    fn a_text_goes_on_while_it_stays_and_starts_over_when_it_comes_back() {
        let mut entered = Entered::default();
        let first = entered.typing("0", "hi").since;
        entered.next_drawing();
        assert_eq!(entered.typing("0", "hi").since, first);
        entered.next_drawing();
        entered.next_drawing();
        assert!(entered.typing("0", "hi").since > first);
    }

    #[test]
    fn arabic_types_but_stays_down() {
        let text = "\u{0645}\u{0631}\u{062d}\u{0628}\u{0627}";
        let typing = Entered::default().typing("0", text);
        assert_eq!(
            typing.letter_after(Duration::from_millis(225 + 240), text, 0),
            Some(0.)
        );
        assert_eq!(
            typing
                .part(text, 4, "")
                .letter_after(Duration::from_millis(100), &text[4..], 0),
            None
        );
    }
}
