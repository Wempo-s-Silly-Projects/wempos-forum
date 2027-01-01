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

//! Shared Rust core for Wempo's Forum native clients.
//!
//! The core owns everything that talks to the forum: the API session
//! (reqwest + cookie jar), the Altcha proof-of-work solver, the serde models,
//! and the `/api/live` websocket. UIs (GPUI desktop, SwiftUI/Kotlin mobile
//! later) are thin consumers of this crate and never do networking of
//! their own.
//!
//! Server rules are owned by the server: visibility, bans, rate limits and
//! the removal clock are all decided there. This crate renders state, it
//! never decides who may see what.

pub mod altcha;
pub mod app;
pub mod bell;
pub mod card;
pub mod code;
pub mod compose;
pub mod drawing;
pub mod embed;
pub mod error;
pub mod export;
pub mod feed;
pub mod format;
pub mod keys;
pub mod listen;
pub mod lists;
pub mod live;
pub mod markup;
pub mod math;
pub mod member;
pub mod models;
pub mod more;
pub mod paste;
pub mod picture;
pub mod prism;
pub mod profile;
pub mod quote;
pub mod search;
pub mod server;
pub mod session;
pub mod settings;
pub mod site;
pub mod text;
pub mod thread;
pub mod tools;
pub mod words;

pub use app::{chime, About, Answer, App, Ask, Frame, Kept, Room, Spot, Step, Window};
pub use error::ForumError;
pub use jiff::Timestamp;

/// The version the client reports in its `X-Wempo-Client` header. Desktop
/// self-declaration, never trusted for anything but challenge-format choice.
pub const CLIENT_HEADER: &str = "desktop-rust";
