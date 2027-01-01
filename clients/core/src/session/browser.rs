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
//! Signing in through the reader's own browser: the app opens a page of the
//! forum, the person says who they are there, and the app gets a session of
//! its own. It never sees a password, a code or a passkey. The forum's half is
//! api/app-signin.js; a forum without it answers 404.
//!
//! Every try has a secret (PKCE) that only the forum hears, in the trade. So a
//! code that lands in the wrong hands on its way back is worth nothing.

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use reqwest::{Method, Url};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::{session_message, ForumClient, Load};
use crate::error::ForumError;

const PAGE: &str = "/app-signin";
const VERSION: u64 = 1;
/// The forum shows this many letters of a device's name.
const NAME_MAX: usize = 40;

/// Which app asks, and how it gets its answer.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Asker<'a> {
    /// "cli", "desktop", "mobile" or "admin".
    pub app: &'a str,
    /// Where a computer listens for the answer, on 127.0.0.1.
    pub port: Option<u16>,
    /// What the person calls this device; may be empty.
    pub device: &'a str,
    /// The admin tools too.
    pub desk: bool,
}

/// One try to sign in. It lives in memory only, and a new try is a new one of
/// these. Its Debug leaves the secret out.
#[derive(Clone, PartialEq)]
pub struct BrowserTry {
    verifier: String,
    state: String,
}

impl std::fmt::Debug for BrowserTry {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("BrowserTry(..)")
    }
}

/// What came back from the browser.
#[derive(Clone, PartialEq)]
pub enum Returned {
    /// `redeem` makes a session of it. Good for one time, for a few minutes.
    Code(String),
    /// The person said no.
    Denied,
    /// Not the answer to this try: keep waiting.
    NotOurs,
}

fn random() -> Result<String, ForumError> {
    let mut bytes = [0; 32];
    getrandom::fill(&mut bytes)
        .map_err(|error| ForumError::Network(format!("no random numbers here: {error}")))?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

impl BrowserTry {
    pub fn new() -> Result<Self, ForumError> {
        Ok(Self {
            verifier: random()?,
            state: random()?,
        })
    }

    /// The page to open, in the system's own browser and never in the app.
    pub fn address(&self, forum: &Url, asker: &Asker) -> Result<Url, ForumError> {
        let mut page = forum
            .join(PAGE)
            .map_err(|error| ForumError::Network(format!("bad page {PAGE}: {error}")))?;
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(&self.verifier));
        let device: String = asker.device.trim().chars().take(NAME_MAX).collect();
        let mut query = page.query_pairs_mut();
        query
            .append_pair("app", asker.app)
            .append_pair("challenge", &challenge)
            .append_pair("state", &self.state);
        if let Some(port) = asker.port {
            query.append_pair("port", &port.to_string());
        }
        if !device.is_empty() {
            query.append_pair("device", &device);
        }
        if asker.desk {
            query.append_pair("desk", "1");
        }
        drop(query);
        Ok(page)
    }

    /// Whether it looks like what the forum's page sends a browser back with,
    /// for a try that's gone.
    pub fn is_answer(address: &Url) -> bool {
        let has = |wanted: &str| address.query_pairs().any(|(name, _)| name == wanted);
        address.host_str() == Some("app-signin") && has("state") && (has("code") || has("error"))
    }

    /// Reads the address the browser came back with. Anybody can open one of
    /// those, so without this try's own state it says nothing.
    pub fn read(&self, address: &Url) -> Returned {
        let one = |name: &str| {
            let mut found = address.query_pairs().filter(|(key, _)| key == name);
            let first = found.next().map(|(_, value)| value.into_owned());
            first.filter(|_| found.next().is_none())
        };
        if one("state").as_deref() != Some(&self.state) {
            return Returned::NotOurs;
        }
        match (one("code"), one("error")) {
            (Some(code), None) if !code.is_empty() => Returned::Code(code),
            (None, Some(_)) => Returned::Denied,
            _ => Returned::NotOurs,
        }
    }
}

impl ForumClient {
    /// Whether this forum can do it, and has it on.
    pub async fn has_browser_sign_in(&self) -> Result<bool, ForumError> {
        let (status, answer) = self.look("/api/app-signin").await?;
        match status {
            200 => Ok(answer["version"] == VERSION),
            // Not there or off; or an older forum's captcha, which is for browsers.
            401 | 403 | 404 => Ok(false),
            _ => Err(ForumError::Http(status, session_message(&answer))),
        }
    }

    /// Trades the code for a session. The member, with what the forum says
    /// about this app's session in "app".
    pub async fn redeem(&self, tried: &BrowserTry, code: &str) -> Result<Value, ForumError> {
        let body = json!({ "verifier": tried.verifier, "code": code });
        let url = self.url("/api/app-signin/redeem")?;
        let (status, answer) = self
            .send_to(Method::POST, url, None, Load::Json(body), None, None)
            .await?;
        if !status.is_success() {
            return Err(ForumError::Http(status.as_u16(), session_message(&answer)));
        }
        self.signed_in(&answer).await
    }
}

#[cfg(test)]
mod tests {
    use super::super::account::tests::forum;
    use super::*;

    const FORUM: &str = "https://wempos-forum.com";

    fn address(tried: &BrowserTry, asker: &Asker) -> Url {
        let forum = FORUM.parse().expect("an address");
        tried.address(&forum, asker).expect("a page")
    }

    fn back(query: &str) -> Url {
        format!("wempos-forum-admin://app-signin?{query}")
            .parse()
            .expect("an address")
    }

    #[test]
    fn the_challenge_is_the_one_from_the_rfc() {
        // RFC 7636, appendix B.
        let tried = BrowserTry {
            verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk".into(),
            state: "s".into(),
        };
        let asker = Asker {
            app: "admin",
            device: " Moss's phone & co ",
            desk: true,
            port: None,
        };
        assert_eq!(
            address(&tried, &asker).as_str(),
            "https://wempos-forum.com/app-signin?app=admin&challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&state=s&device=Moss%27s+phone+%26+co&desk=1"
        );
    }

    #[test]
    fn every_try_is_new_and_keeps_its_secret() {
        let (one, two) = (BrowserTry::new().unwrap(), BrowserTry::new().unwrap());
        assert!(one.verifier != two.verifier && one.state != two.state);
        assert_eq!((one.verifier.len(), one.state.len()), (43, 43));
        let asker = Asker {
            app: "desktop",
            port: Some(50_123),
            ..Asker::default()
        };
        let page = address(&one, &asker).to_string();
        assert!(page.contains("&port=50123") && !page.contains("desk=1"));
        assert!(!page.contains("device") && !page.contains(&one.verifier));
    }

    #[test]
    fn only_the_answer_to_this_try_counts() {
        let tried = BrowserTry::new().unwrap();
        let state = &tried.state;
        let read = |query: String| tried.read(&back(&query));
        assert!(read(format!("code=abc&state={state}")) == Returned::Code("abc".into()));
        assert!(read(format!("error=denied&state={state}")) == Returned::Denied);
        for other in [
            "code=abc".to_owned(),
            "code=abc&state=x".to_owned(),
            format!("state={state}"),
            format!("code=&state={state}"),
            format!("code=abc&state=x&state={state}"),
            format!("code=abc&code=b&state={state}"),
        ] {
            assert!(read(other.clone()) == Returned::NotOurs, "{other}");
        }
    }

    #[tokio::test]
    async fn a_code_becomes_a_session() {
        let app = r#""app":{"id":"a1","desk":true,"expiresAt":"2027-01-07T00:00:00Z"}"#;
        let (client, asked) = forum(&[
            (200, "", r#"{"version":1}"#),
            (
                200,
                "Set-Cookie: __Host-s=abc; Path=/; Secure; HttpOnly\r\n",
                &format!(r#"{{"user":{{"username":"moss"}},"csrfToken":"own",{app}}}"#),
            ),
            (
                200,
                "",
                &format!(
                    r#"{{"user":{{"username":"moss","totpEnabled":true}},"csrfToken":"own",{app}}}"#
                ),
            ),
        ]);
        assert!(client.has_browser_sign_in().await.expect("answers"));
        let tried = BrowserTry::new().unwrap();
        let user = client.redeem(&tried, "c1").await.expect("answers");
        assert_eq!(
            (&user["totpEnabled"], &user["app"]["id"]),
            (&json!(true), &json!("a1"))
        );
        assert!(client.kept_session().is_some());
        let asked = asked.lock().unwrap();
        let trade = asked[1].to_lowercase();
        assert!(trade.starts_with("post /api/app-signin/redeem "));
        assert!(trade.contains("x-wempo-client: ") && !trade.contains("x-csrf-token"));
        assert!(asked[1].contains(&tried.verifier) && !asked[2].contains(&tried.verifier));
    }

    #[tokio::test]
    async fn a_member_from_the_trade_alone_knows_its_app_too() {
        let (client, _) = forum(&[
            (
                200,
                "",
                r#"{"user":{"username":"moss"},"csrfToken":"own","app":{"desk":true}}"#,
            ),
            (503, "", r#"{"error":"back in a minute."}"#),
        ]);
        let user = client.redeem(&BrowserTry::new().unwrap(), "c1").await;
        assert_eq!(user.expect("it worked")["app"]["desk"], true);
    }

    #[tokio::test]
    async fn a_forum_without_it_says_so_and_a_used_code_is_refused() {
        let (client, _) = forum(&[
            (404, "", r#"{"error":"not found"}"#),
            (401, "", r#"{"error":"captcha required"}"#),
            (503, "", r#"{"error":"back in a minute."}"#),
            (
                400,
                "",
                r#"{"error":"that code is used up.","code":"app_code_gone"}"#,
            ),
        ]);
        assert!(!client.has_browser_sign_in().await.expect("an answer"));
        assert!(!client.has_browser_sign_in().await.expect("an answer"));
        assert!(client.has_browser_sign_in().await.is_err());
        let refused = client.redeem(&BrowserTry::new().unwrap(), "c1").await;
        let Err(ForumError::Http(400, words)) = refused else {
            panic!("a used code can't work")
        };
        assert_eq!(words, "that code is used up.");
        assert!(client.kept_session().is_none());
    }
}
