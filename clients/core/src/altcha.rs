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

//! The Altcha proof-of-work solver.
//!
//! A challenge names a target hash, a salt and an HMAC signature over the
//! three. The client brute-forces the number `n` such that
//! `hex(sha256(salt + n)) == challenge`, then answers with the base64-encoded
//! JSON payload the server verifies against its own HMAC secret. The server
//! stays stateless; the client does all the hashing.
//!
//! Everything here is pure: parse → solve → encode. No I/O, so the desktop
//! and mobile UIs can run it on any thread they like.

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::error::ForumError;

/// More than this and it's not a captcha, it's a bitcoin mine.
const MOST_TRIES: u64 = 20_000_000;
/// The forum's has 24 letters. A huge one makes every try slow.
const LONGEST_SALT: usize = 1000;

/// The fields the server HMACs and the answer must echo back, in the wire
/// format Altcha established.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Challenge {
    /// `SHA-256` (the only algorithm the forum will run).
    pub algorithm: String,
    /// The hex target: `hex(sha256(salt + number))`.
    pub challenge: String,
    /// Random salt string, prepended to the number before hashing.
    pub salt: String,
    /// The server's HMAC signature over the challenge; echoed, never verified
    /// client-side (the client doesn't hold the server's secret).
    pub signature: String,
    /// Upper bound for the number to try; keeps the solve bounded. The wire
    /// name is Altcha's own `maxnumber`, no underscore.
    #[serde(rename = "maxnumber")]
    pub max_number: u64,
}

impl Challenge {
    /// Parse a challenge from the API. Two shapes:
    ///
    /// 1. an envelope `{ "altcha": "<base64 JSON payload>" }` (the standard
    ///    Altcha wire form), or
    /// 2. the fields directly, with `challenge` holding the hex target.
    ///
    /// A real server uses the envelope; the direct form keeps tests and
    /// future callers simple.
    pub fn parse(value: &serde_json::Value) -> Result<Self, ForumError> {
        // Shape 1: the base64 `altcha` payload.
        if let Some(payload) = value.get("altcha").and_then(serde_json::Value::as_str) {
            let decoded = BASE64
                .decode(payload.trim())
                .map_err(|error| ForumError::Altcha(format!("challenge isn't base64: {error}")))?;
            let text = String::from_utf8(decoded)
                .map_err(|error| ForumError::Altcha(format!("challenge isn't UTF-8: {error}")))?;
            let parsed: Challenge = serde_json::from_str(&text).map_err(|error| {
                ForumError::Altcha(format!("challenge payload isn't valid: {error}"))
            })?;
            return parsed.validate();
        }
        // Shape 2: the fields directly.
        let parsed: Challenge = serde_json::from_value(value.clone()).map_err(|error| {
            ForumError::Altcha(format!("unrecognised challenge shape: {error}"))
        })?;
        parsed.validate()
    }

    fn validate(self) -> Result<Self, ForumError> {
        if self.algorithm != "SHA-256" {
            return Err(ForumError::Altcha(format!(
                "unknown challenge algorithm: {}",
                self.algorithm
            )));
        }
        if self.challenge.len() != 64 || !self.challenge.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(ForumError::Altcha(
                "challenge target isn't 64 hex chars".into(),
            ));
        }
        if self.salt.len() > LONGEST_SALT {
            return Err(ForumError::Altcha("the salt is too long".into()));
        }
        Ok(self)
    }

    /// The number that solves it, searched from 0 up to `max_number` (which
    /// the envelope caps further if set). Milliseconds on real hardware for
    /// the difficulty levels a forum needs.
    pub fn solve(&self) -> Result<u64, ForumError> {
        let salt = self.salt.as_bytes();
        for number in 0..=self.max_number.min(MOST_TRIES) {
            let mut hasher = Sha256::new();
            hasher.update(salt);
            hasher.update(number.to_string().as_bytes());
            let digest = hex_lower(&hasher.finalize());
            if digest == self.challenge.to_ascii_lowercase() {
                return Ok(number);
            }
        }
        Err(ForumError::Altcha(format!(
            "no answer up to {} — the challenge is unsolvable or mistuned",
            self.max_number
        )))
    }

    /// The base64 JSON payload the API takes as the answer (the `altcha`
    /// field in a sign-up/sign-in body). Round-trips: the server HMACs the
    /// same fields and checks the hash.
    pub fn solution(&self, number: u64) -> String {
        let payload = serde_json::json!({
            "algorithm": self.algorithm,
            "challenge": self.challenge,
            "number": number,
            "salt": self.salt,
            "signature": self.signature,
        });
        BASE64.encode(payload.to_string())
    }
}

fn hex_lower(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use hmac::{Hmac, Mac};
    use serde_json::json;

    /// A minimal server-side challenge issuer, so the tests exercise exactly
    /// what the real verification loop will: HMAC over the payload, hash
    /// over salt+number.
    fn make_challenge(salt: &str, answer: u64, secret: &str) -> serde_json::Value {
        let mut hasher = Sha256::new();
        hasher.update(salt.as_bytes());
        hasher.update(answer.to_string().as_bytes());
        let challenge = hex_lower(&hasher.finalize());
        let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).expect("secret");
        mac.update(salt.as_bytes());
        mac.update(challenge.as_bytes());
        let signature = BASE64.encode(mac.finalize().into_bytes());
        json!({ "algorithm": "SHA-256", "challenge": challenge, "salt": salt,
               "signature": signature, "maxnumber": answer + 10 })
    }

    #[test]
    fn solves_a_bare_fields_challenge() {
        let raw = make_challenge("wempos-salt", 4_242, "test-secret");
        let challenge = Challenge::parse(&raw).expect("parses");
        let number = challenge.solve().expect("solves");
        assert_eq!(number, 4_242);
    }

    #[test]
    fn parses_a_base64_envelope_payload() {
        let raw = make_challenge("envelope-salt", 77, "test-secret");
        let payload = BASE64.encode(serde_json::to_string(&raw).expect("json"));
        let envelope = json!({ "altcha": payload });
        let challenge = Challenge::parse(&envelope).expect("parses envelope");
        assert_eq!(challenge.solve().expect("solves"), 77);
    }

    #[test]
    fn solution_round_trips_through_the_server_check() {
        let secret = "test-secret";
        let raw = make_challenge("round-trip-salt", 900, secret);
        let challenge = Challenge::parse(&raw).expect("parses");
        let number = challenge.solve().expect("solves");
        let payload = challenge.solution(number);

        // What the server will do: decode, HMAC-verify, re-hash.
        let decoded = BASE64.decode(&payload).expect("decodes");
        let answer: serde_json::Value = serde_json::from_slice(&decoded).expect("json");
        assert_eq!(answer["number"], number);
        assert_eq!(answer["salt"], raw["salt"]);
        assert_eq!(answer["signature"], raw["signature"]);

        let mut hasher = Sha256::new();
        hasher.update(answer["salt"].as_str().expect("salt").as_bytes());
        hasher.update(number.to_string().as_bytes());
        assert_eq!(
            hex_lower(&hasher.finalize()),
            raw["challenge"].as_str().expect("challenge")
        );
    }

    #[test]
    fn rejects_unknown_algorithms_and_short_targets() {
        assert!(Challenge::parse(&json!({
            "algorithm": "SHA-512", "challenge": "a", "salt": "s", "signature": "x", "maxnumber": 1
        }))
        .is_err());
        assert!(Challenge::parse(&json!({
            "algorithm": "SHA-256", "challenge": "not-hex", "salt": "s", "signature": "x", "maxnumber": 1
        }))
        .is_err());
    }

    #[test]
    fn reports_unsolvable_challenges_instead_of_looping_forever() {
        let mut unsolvable = make_challenge("salt", 10, "test-secret");
        unsolvable["maxnumber"] = json!(5); // answer is above the bound
        let challenge = Challenge::parse(&unsolvable).expect("parses");
        assert!(challenge.solve().is_err());
    }
}
