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

//! The API's shapes, as serde models. Every field name matches the JSON the
//! forum sends (`publicNotification`, the session object); unknown fields are
//! tolerated, so a server that grows fields never breaks an older client.

use serde::Deserialize;

/// A row of `GET /api/me/notifications` (the server's `publicNotification`).
/// All displayed copy is server-written; `post_preview` is spoiler-masked
/// before the cut, at output only.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Notification {
    pub id: i64,
    /// null = a label-only row (appeal outcome, chat ping): nowhere to go.
    pub target_post_id: Option<i64>,
    pub reply_id: Option<i64>,
    pub created_at: String,
    pub read: bool,
    pub post_preview: Option<String>,
    /// Server-written copy only; the UI draws it with plain text.
    pub label: Option<String>,
}

/// A row of `GET /api/session`.
#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Session {
    pub user: Option<User>,
    pub csrf_token: Option<String>,
    /// True while a TOTP/passkey step is still owed before sign-in completes.
    pub needs_second_factor: Option<bool>,
}

/// The signed-in member, as far as the session response cares.
#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct User {
    pub id: i64,
    pub username: String,
    pub role: Option<String>,
}

impl Session {
    /// The CSRF token every non-GET request must echo back. Kept until the
    /// member signs in again, exactly like the web client does.
    pub fn csrf(&self) -> Option<&str> {
        self.csrf_token.as_deref()
    }

    pub fn is_signed_in(&self) -> bool {
        self.user.is_some()
    }
}

/// A row of the answer the Altcha challenge arrives wrapped in, when the
/// server hands it over as an Altcha-style envelope. Both the raw fields and
/// the base64-encoded payload forms are handled by the solver.
#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ChallengeEnvelope {
    pub altcha: Option<String>,
    pub challenge: Option<String>,
    pub salt: Option<String>,
    pub signature: Option<String>,
    pub max_number: Option<u64>,
}
