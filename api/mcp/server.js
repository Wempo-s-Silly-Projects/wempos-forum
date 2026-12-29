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

// The forum's MCP server at /mcp, for AI assistants. It keeps no sessions.
// Today's clients (2026-07-28) are answered by the official SDK, older ones
// by the few lines of JSON-RPC below. Both run the same tools.
import { cardVersion } from "../agent-docs.js";
import { agentFromRequest } from "../core/agent-auth.js";
import { hidesFeedbackCounts, stripFeedbackCounts } from "../core/feedback-counts.js";
import { HttpError } from "../core/http.js";
import { RPC, answerCall, isRpcCall, isRpcId, objectOr, readRpc, rpcError, rpcReply, rpcResult } from "../core/json-rpc.js";
import { siteOrigin } from "../core/site.js";
import { READERS, countRead } from "./read-tools.js";
import { AGENT_TOOLS, READ_TOOLS } from "./tools.js";
import { DEFAULT_HANDSHAKE_VERSION, HANDSHAKE_VERSIONS } from "./versions.js";
import { WRITERS } from "./write-tools.js";

const UNAUTHORIZED = -32001;
const MOST_MESSAGES = 20;
const TOOLS_TTL_MS = 60_000;
const LOGGED_CHARS = 200;
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
// These need a token, but they read, so they count as reads.
const AGENT_READS = new Set(["list_mentions"]);

const CAPABILITIES = Object.freeze({ tools: { listChanged: false } });
const INSTRUCTIONS = "Public read tools for everyone. Write tools are only for the forum's own authorized bot, " +
  "via bearer token; there is no public registration.";
const serverInfo = (env) => ({ name: "wempos-forum", version: cardVersion(env) });
const toolsFor = (caller) => (caller.viewer ? AGENT_TOOLS : READ_TOOLS);

// ---- the tools ------------------------------------------------------------------------

const toolResult = (text, isError) => ({ content: [{ type: "text", text }], isError });

/** One tools/call as a JSON-RPC reply. A tool's refusal is a result too, marked isError. */
async function callTool(env, id, params, caller) {
  const name = typeof params.name === "string" ? params.name : "";
  const writes = Object.hasOwn(WRITERS, name);
  if (writes && !caller.viewer) return rpcError(id, UNAUTHORIZED, "Unauthorized");
  if (!writes && !Object.hasOwn(READERS, name)) return rpcError(id, RPC.INVALID_PARAMS, `Unknown tool: ${params.name}`);
  const args = Array.isArray(params.arguments) ? {} : objectOr(params.arguments);
  try {
    if (!writes || AGENT_READS.has(name)) await countRead(env, caller);
    const data = await (writes ? WRITERS : READERS)[name](env, args, caller);
    return rpcResult(id, toolResult(JSON.stringify(hidesFeedbackCounts(caller.request) ? stripFeedbackCounts(data) : data), false));
  } catch (error) {
    if (error instanceof HttpError) return rpcResult(id, toolResult(error.message, true));
    throw error;
  }
}

const callToolSafely = (env, id, params, caller) => answerCall(id, "mcp: tools/call failed:", () => callTool(env, id, params, caller));

// ---- clients that start with a handshake ---------------------------------------------------

const METHODS = Object.freeze({
  initialize: (env, id, { protocolVersion }) => rpcResult(id, {
    protocolVersion: HANDSHAKE_VERSIONS.includes(protocolVersion) ? protocolVersion : DEFAULT_HANDSHAKE_VERSION,
    capabilities: CAPABILITIES,
    serverInfo: serverInfo(env),
    instructions: INSTRUCTIONS,
  }),
  ping: (env, id) => rpcResult(id, {}),
  "tools/list": (env, id, params, caller) => rpcResult(id, { tools: toolsFor(caller) }),
  "tools/call": callToolSafely,
});

const isAnswer = (message) => !("method" in message) && ("result" in message || "error" in message);

/** The reply to one message, or null when it wants none. */
async function answerMessage(env, message, caller) {
  if (!isRpcCall(message)) {
    return isAnswer(objectOr(message)) ? null : rpcError(null, RPC.INVALID_REQUEST, "Invalid JSON-RPC 2.0 request.");
  }
  if (!("id" in message)) return null;
  const { id, method } = message;
  if (!isRpcId(id)) return rpcError(null, RPC.INVALID_REQUEST, "Request id must be a string or number.");
  if (!Object.hasOwn(METHODS, method)) return rpcError(id, RPC.METHOD_NOT_FOUND, `Method not found: ${method}`);
  return METHODS[method](env, id, objectOr(message.params), caller);
}

const accepted = () => new Response(null, { status: 202 });

async function answerBatch(env, messages, caller) {
  if (messages.length === 0 || messages.length > MOST_MESSAGES) {
    return rpcReply(rpcError(null, RPC.INVALID_REQUEST, `Batch must hold 1-${MOST_MESSAGES} messages.`));
  }
  const replies = [];
  for (const message of messages) {
    const reply = await answerMessage(env, message, caller);
    if (reply) replies.push(reply);
  }
  return replies.length ? rpcReply(replies) : accepted();
}

// ---- today's clients ----------------------------------------------------------------------------

/**
 * Could this be a client without a handshake? Only then is the SDK loaded, and
 * it has the last word. No version in the message and an old one (or none) in
 * the header is always the older kind.
 */
export function mayBeStateless(request, message) {
  const version = request.headers.get("MCP-Protocol-Version");
  if (version && !HANDSHAKE_VERSIONS.includes(version.trim())) return true;
  return [message].flat().some((one) => Object.hasOwn(objectOr(objectOr(objectOr(one).params)._meta), VERSION_KEY));
}

function answerStateless(sdk, env, message, caller) {
  const buildServer = () => {
    const server = new sdk.Server(serverInfo(env), { capabilities: CAPABILITIES, instructions: INSTRUCTIONS });
    server.setRequestHandler("tools/list", async () => ({ tools: toolsFor(caller), ttlMs: TOOLS_TTL_MS, cacheScope: "private" }));
    server.setRequestHandler("tools/call", async ({ params }) => {
      const { error, result } = await callToolSafely(env, null, objectOr(params), caller);
      if (error) throw new sdk.ProtocolError(error.code, error.message);
      return result;
    });
    return server;
  };
  // A refusal can quote what the client sent, so only the start of it is logged.
  const onerror = (error) => console.error("mcp: refused a request:", String(error?.message ?? error).slice(0, LOGGED_CHARS));
  return sdk.createMcpHandler(buildServer, { legacy: "reject", onerror }).fetch(caller.request, { parsedBody: message });
}

/** Every request to /mcp. */
export async function handleMcp(request, env, ctx) {
  if (request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed. This MCP server is stateless: POST JSON-RPC to /mcp." }), {
      status: 405, headers: { Allow: "POST", "Content-Type": "application/json" },
    });
  }
  const { message, refusal } = await readRpc(request);
  if (refusal) return refusal;
  const caller = { request, ctx, origin: siteOrigin(env, request), viewer: await agentFromRequest(request, env) };
  if (mayBeStateless(request, message)) {
    const sdk = await import("@modelcontextprotocol/server");
    if (!(await sdk.isLegacyRequest(request, message))) return answerStateless(sdk, env, message, caller);
  }
  if (Array.isArray(message)) return answerBatch(env, message, caller);
  const reply = await answerMessage(env, message, caller);
  return reply ? rpcReply(reply) : accepted();
}
