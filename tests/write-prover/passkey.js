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

// A made-up security key: it answers the browser's passkey questions the way a
// real one does (WebAuthn level 3, "none" attestation, ES256), so the two
// passkey writes can really go through.
import { createHash, generateKeyPairSync, sign } from "node:crypto";

const sha256 = (data) => createHash("sha256").update(data).digest();
const PRESENT_AND_VERIFIED = 0x05;
const HAS_NEW_KEY = 0x40;
const CHALLENGE = Buffer.from("a challenge the prover made up!!").toString("base64url");
const CREDENTIAL = Buffer.from("prover-credential");

// The little bit of CBOR these answers need.
const head = (major, length) => (length < 24 ? Buffer.from([major << 5 | length]) : Buffer.from([major << 5 | 24, length]));
const bytes = (data) => Buffer.concat([head(2, data.length), data]);
const text = (value) => Buffer.concat([head(3, value.length), Buffer.from(value)]);
const whole = (value) => (value >= 0 ? head(0, value) : head(1, -1 - value));
const map = (...pairs) => Buffer.concat([head(5, pairs.length), ...pairs.flat()]);

const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const { x, y } = publicKey.export({ format: "jwk" });
const coseKey = map(
  [whole(1), whole(2)], [whole(3), whole(-7)], [whole(-1), whole(1)],
  [whole(-2), bytes(Buffer.from(x, "base64url"))], [whole(-3), bytes(Buffer.from(y, "base64url"))],
);

function authenticatorData(origin, flags, more = Buffer.alloc(0)) {
  const counter = Buffer.from([0, 0, 0, 9]);
  return Buffer.concat([sha256(new URL(origin).hostname), Buffer.from([flags]), counter, more]);
}
const clientData = (type, origin) => Buffer.from(JSON.stringify({ type, challenge: CHALLENGE, origin, crossOrigin: false }));
const answer = (response) => ({
  response: { id: CREDENTIAL.toString("base64url"), rawId: CREDENTIAL.toString("base64url"), type: "public-key", clientExtensionResults: {}, response },
});
const remember = (add, purpose, { userId, sessionHash, now }) => add("webauthn_challenges", {
  challenge_hash: createHash("sha256").update(CHALLENGE).digest("hex"), purpose, session_hash: sessionHash, user_id: userId, expires_at: now + 120,
});

/** The body of POST /api/me/passkeys, with its challenge waiting. */
export function registration({ userId, sessionHash, origin, add, now }) {
  remember(add, "register", { userId, sessionHash, now });
  const newKey = Buffer.concat([Buffer.alloc(16), Buffer.from([0, CREDENTIAL.length]), CREDENTIAL, coseKey]);
  const attestation = map(
    [text("fmt"), text("none")], [text("attStmt"), map()],
    [text("authData"), bytes(authenticatorData(origin, PRESENT_AND_VERIFIED | HAS_NEW_KEY, newKey))],
  );
  return answer({
    clientDataJSON: clientData("webauthn.create", origin).toString("base64url"), attestationObject: attestation.toString("base64url"), transports: ["internal"],
  });
}

/** The body of POST /api/auth/passkey for a member who already has this key. */
export function signIn({ userId, sessionHash, origin, add, now }) {
  remember(add, "login", { userId: null, sessionHash, now });
  add("passkeys", { user_id: userId, credential_id: CREDENTIAL.toString("base64url"), public_key: coseKey.toString("base64url"), counter: 1, transports: "[]", name: "key", created_at: now });
  const data = authenticatorData(origin, PRESENT_AND_VERIFIED);
  const client = clientData("webauthn.get", origin);
  return answer({
    clientDataJSON: client.toString("base64url"), authenticatorData: data.toString("base64url"),
    signature: sign("sha256", Buffer.concat([data, sha256(client)]), privateKey).toString("base64url"),
    userHandle: Buffer.from(String(userId)).toString("base64url"),
  });
}
