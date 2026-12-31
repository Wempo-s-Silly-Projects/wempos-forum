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

//! The sizes of the test app (`--features phone-test`): a phone and a tablet, each
//! upright and sideways, in the menu at the top of a Mac and on Command 1 to 4
//! (Control elsewhere). Which screens fit goes by the width, like on a real one.

use gpui::{px, size, Action, App, Menu, MenuItem, Pixels, Size, Window};

/// Name, width and height: a usual Android phone, and a tablet of about 11 inches.
const SIZES: [(&str, f32, f32); 4] = [
    ("Phone", 412., 892.),
    ("Phone, sideways", 892., 412.),
    ("Tablet", 800., 1280.),
    ("Tablet, sideways", 1280., 800.),
];
/// What the bars of the computer and the window itself take away.
const BARS: f32 = 110.;

#[derive(Clone, PartialEq, Action)]
#[action(namespace = phone_test, no_json)]
struct Pick(usize);

/// The size with this number, no taller than the screen: 1 is the first.
fn fitted(number: usize, tallest: f32) -> Option<Size<Pixels>> {
    let (_, width, height) = *SIZES.get(number.checked_sub(1)?)?;
    Some(size(px(width), px(height.min(tallest))))
}

/// False for a key that isn't one of the sizes.
pub fn pick(key: &str, window: &mut Window, cx: &App) -> bool {
    let screen = window.display(cx).or_else(|| cx.primary_display());
    let tallest = screen.map_or(f32::MAX, |screen| {
        f32::from(screen.bounds().size.height) - BARS
    });
    let picked = key.parse().ok().and_then(|key| fitted(key, tallest));
    if let Some(picked) = picked {
        window.resize(picked);
    }
    picked.is_some()
}

pub fn menu(cx: &mut App) {
    cx.on_action(|Pick(number): &Pick, cx| {
        let key = number.to_string();
        // The window is still busy with the menu until this is over.
        cx.defer(move |cx| {
            let picked = cx
                .active_window()
                .map(|window| window.update(cx, |_, window, cx| pick(&key, window, cx)));
            if let Some(Err(error)) = picked {
                eprintln!("couldn't change the window's size: {error}");
            }
        });
    });
    let items = (1..).zip(SIZES).map(|(number, (name, ..))| {
        MenuItem::action(format!("{name} (\u{2318}{number})"), Pick(number))
    });
    // A Mac names the first menu after the app.
    cx.set_menus([
        Menu::new("Phone and Tablet Test"),
        Menu::new("Size").items(items),
    ]);
}

#[cfg(test)]
mod tests {
    use super::*;
    use wempos_forum_core::Room;

    #[test]
    fn every_size_shows_what_the_real_one_would() {
        let rooms = (1..=4).map(|number| {
            let size = fitted(number, f32::MAX).expect("there are four");
            Room::of(size.width.into())
        });
        let wanted = [Room::Phone, Room::Two, Room::Two, Room::Three];
        assert_eq!(rooms.collect::<Vec<_>>(), wanted);
    }

    #[test]
    fn a_tablet_is_never_taller_than_the_screen() {
        assert_eq!(fitted(3, 790.), Some(size(px(800.), px(790.))));
        assert_eq!(fitted(1, 1200.), Some(size(px(412.), px(892.))));
    }

    #[test]
    fn other_numbers_are_no_size() {
        assert_eq!((fitted(0, 900.), fitted(5, 900.)), (None, None));
    }
}
