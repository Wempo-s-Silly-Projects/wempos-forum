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

//! Whether someone asked their computer for less movement.

#[cfg(windows)]
pub fn less() -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SystemParametersInfoW, SPI_GETCLIENTAREAANIMATION,
    };
    let mut moves = 1i32;
    // SAFETY: this action writes one BOOL, which `moves` has the size of.
    let known =
        unsafe { SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, (&raw mut moves).cast(), 0) };
    known != 0 && moves == 0
}

/// A computer that doesn't know the setting hasn't been asked for it.
#[cfg(not(windows))]
pub fn less() -> bool {
    let (program, asked, yes) = if cfg!(target_os = "macos") {
        (
            "defaults",
            ["read", "com.apple.universalaccess", "reduceMotion"],
            "1",
        )
    } else {
        (
            "gsettings",
            ["get", "org.gnome.desktop.interface", "enable-animations"],
            "false",
        )
    };
    let answer = std::process::Command::new(program).args(asked).output();
    answer.is_ok_and(|answer| String::from_utf8_lossy(&answer.stdout).trim() == yes)
}
