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

//! Our own `const-random`: a random number picked while the app is built.
//!
//! GPUI's typing on X11 brings ahash, which wants this for its hash maps. The
//! original takes its numbers from tiny-keccak, and that one is CC0-1.0, which
//! the OSI hasn't approved. Not for secrets.

use proc_macro::{Literal, TokenStream, TokenTree};
use std::hash::{BuildHasher, RandomState};

/// `const_random!(u64)`, the only kind ahash asks for.
#[proc_macro]
pub fn const_random(kind: TokenStream) -> TokenStream {
    assert_eq!(kind.to_string(), "u64", "only u64 is made here");
    let number = RandomState::new().hash_one("const-random");
    TokenTree::from(Literal::u64_suffixed(number)).into()
}
