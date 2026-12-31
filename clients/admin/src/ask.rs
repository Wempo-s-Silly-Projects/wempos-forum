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

//! What the desk asks the forum, and the one place that does the asking.

use futures_util::future::join_all;
use reqwest::Method;
use serde_json::Value;
use wempos_forum_core::error::ForumError;
use wempos_forum_core::session::{BrowserTry, ForumClient, SignIn};
use wempos_forum_core::site::Site;

use crate::pieces::Call;

/// One address to read. A page is fine without an `extra` one.
#[derive(Debug, Clone, PartialEq)]
pub struct Read {
    pub path: String,
    pub extra: bool,
}

impl Read {
    pub fn new(path: impl Into<String>) -> Self {
        Self {
            path: path.into(),
            extra: false,
        }
    }

    pub fn extra(path: impl Into<String>) -> Self {
        Self {
            path: path.into(),
            extra: true,
        }
    }
}

/// `turn` says which page wanted to know: the reader may be on another by now.
/// No Debug on purpose: a password is in here.
#[derive(Clone, PartialEq)]
pub enum Ask {
    Site,
    Who,
    /// Whether people sign in here through their browser.
    Door,
    Page {
        turn: u64,
        reads: Vec<Read>,
    },
    Older {
        turn: u64,
        path: String,
    },
    Send(Call),
    SignIn {
        name: String,
        password: String,
    },
    Code {
        challenge: String,
        code: String,
    },
    /// The code the browser came back with.
    Redeem {
        tried: BrowserTry,
        code: String,
    },
    SignOut,
}

pub enum Answer {
    Site(Site),
    /// Whoever is signed in, or null.
    Who(Value),
    Door(bool),
    Page(Vec<Value>),
    Older(Value),
    Sent(Value),
    /// The password was right, the code comes next.
    Code(String),
    SignedOut,
}

/// Why it didn't work.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Trouble {
    /// 0 when the forum never answered.
    pub status: u16,
    /// The forum's own words, or ours when there are none.
    pub text: String,
    pub code: String,
    /// Posts that somebody else keeps hidden.
    pub still_held: Vec<Value>,
}

impl From<ForumError> for Trouble {
    fn from(error: ForumError) -> Self {
        match error {
            ForumError::Http(status, text) => Self {
                status,
                text,
                ..Self::default()
            },
            banned @ ForumError::Banned(_) => Self {
                status: 403,
                text: banned.message(),
                ..Self::default()
            },
            other => Self {
                text: other.message(),
                ..Self::default()
            },
        }
    }
}

async fn read(client: &ForumClient, path: &str) -> Result<Value, Trouble> {
    send(client, &Method::GET, path, None).await
}

async fn send(
    client: &ForumClient,
    method: &Method,
    path: &str,
    body: Option<&Value>,
) -> Result<Value, Trouble> {
    let (status, answer) = client.call(method, path, body).await?;
    if (200..300).contains(&status) {
        return Ok(answer);
    }
    Err(Trouble {
        status,
        text: answer["error"].as_str().unwrap_or_default().to_owned(),
        code: answer["code"].as_str().unwrap_or_default().to_owned(),
        still_held: answer["stillHeld"].as_array().cloned().unwrap_or_default(),
    })
}

pub async fn answer(client: &ForumClient, ask: &Ask) -> Result<Answer, Trouble> {
    Ok(match ask {
        Ask::Site => match client.ask(&wempos_forum_core::Ask::Site).await? {
            wempos_forum_core::Answer::Site(site) => Answer::Site(site),
            _ => Answer::Site(Site::default()),
        },
        Ask::Who => match client.who().await {
            // The live site's captcha is for browsers, so it's what an app
            // hears there while nobody is signed in.
            Err(ForumError::Http(401, _)) if client.has_browser_sign_in().await? => {
                Answer::Who(Value::Null)
            }
            user => Answer::Who(user?),
        },
        Ask::Door => Answer::Door(client.has_browser_sign_in().await?),
        Ask::Page { reads, .. } => {
            let answers = join_all(reads.iter().map(|one| async move {
                match read(client, &one.path).await {
                    Err(_) if one.extra => Ok(Value::Null),
                    answer => answer,
                }
            }));
            Answer::Page(answers.await.into_iter().collect::<Result<_, _>>()?)
        }
        Ask::Older { path, .. } => Answer::Older(read(client, path).await?),
        Ask::Send(call) => {
            let method = call.method.parse().map_err(|_| Trouble::default())?;
            Answer::Sent(send(client, &method, &call.path, call.body.as_ref()).await?)
        }
        Ask::SignIn { name, password } => match client.sign_in_as(name, password).await? {
            SignIn::Done(user) => Answer::Who(user),
            SignIn::Code(challenge) => Answer::Code(challenge),
        },
        Ask::Code { challenge, code } => Answer::Who(client.send_code(challenge, code).await?),
        Ask::Redeem { tried, code } => Answer::Who(client.redeem(tried, code).await?),
        Ask::SignOut => {
            client.sign_out().await?;
            Answer::SignedOut
        }
    })
}
