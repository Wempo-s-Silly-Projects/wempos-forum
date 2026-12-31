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

//! Every failure the core can hand to a UI. The `message` values are written
//! to be shown to the member as they are, in the same voice the site's own
//! API errors use: what happened and what to do next.

use thiserror::Error;

#[derive(Clone, Debug, Error)]
pub enum ForumError {
    /// The forum answered with a status and a message to show.
    #[error("{0}: {1}")]
    Http(u16, String),
    /// The account is banned: the forum's whole answer, with why and until when.
    #[error("{}", self.message())]
    Banned(Box<serde_json::Value>),
    /// The network itself failed: DNS, TLS, timeouts, connection refused.
    #[error("the forum didn't answer: {0}")]
    Network(String),
    /// That address isn't a forum we can use, in words of our own.
    #[error("{0}")]
    Server(String),
    /// The answer wasn't the JSON shape we were promised.
    #[error("the forum's answer didn't make sense: {0}")]
    Json(String),
    /// The live websocket failed or spoke nonsense.
    #[error("the live connection failed: {0}")]
    Live(String),
    /// An Altcha challenge came in a shape that can't be solved.
    #[error("the challenge didn't make sense: {0}")]
    Altcha(String),
}

impl ForumError {
    /// The message a UI shows. For `Http` this is the forum's own copy; for
    /// anything else it's this crate's honest description of the failure.
    pub fn message(&self) -> String {
        match self {
            Self::Http(_, text) => text.clone(),
            Self::Banned(answer) => answer["error"].as_str().unwrap_or_default().to_owned(),
            other => other.to_string(),
        }
    }
}

impl From<reqwest::Error> for ForumError {
    fn from(error: reqwest::Error) -> Self {
        if let Some(status) = error.status() {
            return ForumError::Http(status.as_u16(), error.to_string());
        }
        ForumError::Network(plain_reason(&error))
    }
}

/// What a person can do something with; reqwest's own words are for programmers.
fn plain_reason(error: &reqwest::Error) -> String {
    if error.is_timeout() {
        return "it took too long. try again in a moment.".into();
    }
    if error.is_connect() {
        return "couldn't connect. check your internet, then try again.".into();
    }
    "the connection broke off. try again.".into()
}

impl From<serde_json::Error> for ForumError {
    fn from(error: serde_json::Error) -> Self {
        ForumError::Json(error.to_string())
    }
}

#[cfg(test)]
mod tests {
    use crate::session::ForumClient;

    #[tokio::test]
    async fn no_connection_is_said_in_plain_words() {
        // Nobody listens on port 1.
        let client = ForumClient::new("http://localhost:1").expect("an origin");
        let error = client.look("/api/session").await.expect_err("no answer");
        assert_eq!(
            error.message(),
            "the forum didn't answer: couldn't connect. check your internet, then try again."
        );
    }
}
