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

// JSON-RPC 2.0, the way /mcp and /a2a both speak it.
import { HttpError, parseJsonSafely, readLimitedBody } from "./http.js";

const MAX_BODY_BYTES = 64 * 1024;

export const RPC = Object.freeze({
  PARSE: -32700, INVALID_REQUEST: -32600, METHOD_NOT_FOUND: -32601, INVALID_PARAMS: -32602, INTERNAL: -32603,
});

export const rpcResult = (id, result) => ({ jsonrpc: "2.0", id, result });
export const rpcError = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });

export const rpcReply = (payload, status = 200, headers = {}) =>
  new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });

export const isRpcId = (id) => typeof id === "string" || (typeof id === "number" && Number.isFinite(id));
export const isRpcCall = (message) => message?.jsonrpc === "2.0" && typeof message.method === "string" && !Array.isArray(message);

/** An object, or an empty one for anything else. */
export const objectOr = (value) => (value !== null && typeof value === "object" ? value : {});

/** { message } from the body, or { refusal } when it is too big or no JSON. */
export async function readRpc(request) {
  let text;
  try {
    text = new TextDecoder().decode(await readLimitedBody(request, MAX_BODY_BYTES));
  } catch (error) {
    if (!(error instanceof HttpError) || error.status !== 413) throw error;
    return { refusal: rpcReply(rpcError(null, RPC.INVALID_REQUEST, "Request body too large."), 413) };
  }
  try {
    return { message: parseJsonSafely(text) };
  } catch {
    return { refusal: rpcReply(rpcError(null, RPC.PARSE, "Parse error: body is not valid JSON.")) };
  }
}

/** Runs one call. What went wrong inside is for the log only, never for the caller. */
export async function answerCall(id, label, work) {
  try {
    return await work();
  } catch (error) {
    console.error(label, error instanceof Error ? `${error.name}: ${error.message}` : "unknown error");
    return rpcError(id, RPC.INTERNAL, "Internal error.");
  }
}
