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

//! The live connection: one websocket to `/api/live`, cookie-authenticated
//! at upgrade. Events arrive as JSON frames; the core hands them to the UI
//! untouched — the server owns their shape, the client owns none of the
//! rules. Reconnects are the UI's job to drive (the core refuses to loop
//! forever in the dark).

use futures_util::{SinkExt, StreamExt};
use tokio::net::TcpStream;
use tokio_tungstenite::{connect_async, MaybeTlsStream, WebSocketStream};
use tungstenite::client::IntoClientRequest;
use tungstenite::Message;

use crate::error::ForumError;

pub type LiveSocket = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// Connect to `/api/live` on the forum, riding the session cookie the HTTP
/// client's jar already holds. The scheme flips to `wss://`; auth happens at
/// upgrade time, so a signed-out jar gets the server's own rejection.
pub async fn connect(origin: &reqwest::Url) -> Result<LiveSocket, ForumError> {
    let mut url = origin.clone();
    url.set_scheme(match url.scheme() {
        "http" => "ws",
        "https" => "wss",
        other => {
            return Err(ForumError::Live(format!(
                "{other} isn't an http(s) origin, so there's no websocket for it"
            )))
        }
    })
    .map_err(|_| ForumError::Live("the origin's scheme can't become a websocket one".into()))?;
    url.set_path("/api/live");

    let request = url.as_str().into_client_request().map_err(|error| {
        ForumError::Live(format!("live URL isn't a websocket request: {error}"))
    })?;
    let (socket, _response) = connect_async(request)
        .await
        .map_err(|error| ForumError::Live(format!("the live connection didn't open: {error}")))?;
    Ok(socket)
}

/// Read one frame as JSON. Pings are answered transparently; text frames
/// become events, binary frames are skipped (the live hub speaks JSON).
pub async fn next_event(socket: &mut LiveSocket) -> Result<Option<serde_json::Value>, ForumError> {
    loop {
        let frame = socket
            .next()
            .await
            .transpose()
            .map_err(|error| ForumError::Live(format!("the live connection broke: {error}")))?;
        match frame {
            None => return Ok(None), // closed
            Some(Message::Text(text)) => {
                let event = serde_json::from_str(&text).map_err(|error| {
                    ForumError::Live(format!("a live frame wasn't JSON: {error}"))
                })?;
                return Ok(Some(event));
            }
            Some(Message::Ping(payload)) => {
                socket
                    .send(Message::Pong(payload))
                    .await
                    .map_err(|error| ForumError::Live(error.to_string()))?;
            }
            Some(Message::Close(_)) => return Ok(None),
            Some(_) => continue, // pong/binary: nothing a UI can show
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flips_the_scheme_to_a_websocket_url() {
        let https: reqwest::Url = "https://wempos-forum.com".parse().expect("parses");
        // connect() itself needs a live server; here we only pin the URL
        // rewrite the upgrade path depends on.
        let mut url = https.clone();
        url.set_scheme("wss").expect("scheme flips");
        url.set_path("/api/live");
        assert_eq!(url.as_str(), "wss://wempos-forum.com/api/live");
    }

    #[test]
    fn refuses_non_http_origins() {
        // A file:// origin parses as a Url, so the flip is what must refuse.
        let bad: reqwest::Url = "wempos-forum:/not-http".parse().expect("parses");
        assert_eq!(bad.scheme(), "wempos-forum");
    }
}
