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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck.json (docs/typescript.md)
// A2A (Agent2Agent) service: POST /a2a speaks A2A v1.0 over JSON-RPC 2.0, with
// the v0.3 "message/send" method kept as a legacy alias. It is read-only and
// public: a text message is routed to one skill, answered by the MCP server's
// public read tools as a guest (api/mcp.ts runGuestReadTool), so the
// visibility law, block filtering, spoiler masking and the read rate tier all
// ride along. Replies are direct Messages; there are no tasks, no streaming
// and no push notifications, and the agent card says so.
// Card: GET /.well-known/agent-card.json (routed in api/discovery.ts).
// Spec: https://a2a-protocol.org/latest/specification/ (v1.0, read 2026-12-17).
import { BOARD_VALUES } from "./boards.ts";
import { runGuestReadTool } from "./mcp.ts";
import { HttpError, parseJsonSafely, readLimitedBody } from "./core/http.ts";
import { siteOrigin } from "./core/site.ts";
import { maskedExcerpt } from "./core/spoilers.ts";

const PROTOCOL_VERSION = "1.0";
const DEFAULT_VERSION = "4.4.0";
const MAX_BODY_BYTES = 64 * 1024;
const MAX_QUERY_LENGTH = 100;
const MARKDOWN_EXCERPT_CHARS = 280;

// JSON-RPC 2.0 + A2A error codes (spec section 5.4).
const RPC_PARSE_ERROR = -32700;
const RPC_INVALID_REQUEST = -32600;
const RPC_METHOD_NOT_FOUND = -32601;
const RPC_INVALID_PARAMS = -32602;
const RPC_INTERNAL_ERROR = -32603;
const TASK_NOT_FOUND = -32001;
const PUSH_NOT_SUPPORTED = -32003;
const UNSUPPORTED_OPERATION = -32004;

const SKILLS = Object.freeze([
  {
    id: "search_posts",
    name: "Search the forum",
    description: "search public forum discussions with a short query of up to 100 characters. read-only.",
    tags: ["forum", "search", "read-only"],
    examples: ["pancakes", "godot tilemap help"],
  },
  {
    id: "read_post",
    name: "Read a post",
    description: "read one public forum post and its public replies, with hidden content filtered and spoilers kept masked. read-only.",
    tags: ["forum", "post", "read-only"],
    examples: ["post 123", "https://wempos-forum.com/posts/123"],
  },
  {
    id: "list_board",
    name: "Browse a board",
    description: "see the latest public posts in one board (" + BOARD_VALUES.join(", ") + "). read-only.",
    tags: ["forum", "board", "read-only"],
    examples: ["showcase", "help"],
  },
  {
    id: "recent_posts",
    name: "Catch up",
    description: "catch up on the newest public posts across the whole forum. read-only.",
    tags: ["forum", "recent", "read-only"],
    examples: ["recent", "latest"],
  },
]);
const SKILL_IDS = new Set(SKILLS.map((skill) => skill.id));
const RECENT_WORDS = new Set(["recent", "latest", "new", "newest"]);

export function agentCard(env, origin) {
  return {
    name: "Wempo's Forum",
    description: "a little window into wempo's forum. i can help you find boards, catch up on recent posts, " +
      "search discussions, and read individual posts. i'm read-only, so i can fetch public forum information " +
      "but can't post, edit, moderate, or change anything. :3 only public content comes back: hidden posts, " +
      "banned members and blocked users are filtered out, and spoilers stay masked. requests are rate-limited, " +
      "so slow down if a reply says so.",
    supportedInterfaces: [{ url: origin + "/a2a", protocolBinding: "JSONRPC", protocolVersion: PROTOCOL_VERSION }],
    provider: { organization: "Wempo's Forum", url: origin },
    version: typeof env.VERSION === "string" && env.VERSION ? env.VERSION : DEFAULT_VERSION,
    documentationUrl: origin + "/auth.md",
    iconUrl: origin + "/icons/icon-192.png",
    capabilities: { streaming: false, pushNotifications: false, extendedAgentCard: false },
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["text/markdown", "application/json"],
    skills: SKILLS,
  };
}

// ---- HTTP edge ------------------------------------------------------------

export async function handleA2a(request: Request, env: Env) {
  if (request.method !== "POST") {
    return new Response(JSON.stringify({ error: "POST A2A JSON-RPC to /a2a. The agent card is at /.well-known/agent-card.json." }), {
      status: 405,
      headers: { Allow: "POST", "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
  let text;
  try {
    text = new TextDecoder().decode(await readLimitedBody(request, MAX_BODY_BYTES));
  } catch (error) {
    if (error instanceof HttpError && error.status === 413) {
      return jsonResponse(rpcError(null, RPC_INVALID_REQUEST, "Request body too large."), 413);
    }
    throw error;
  }
  let message;
  try {
    message = parseJsonSafely(text);
  } catch {
    return jsonResponse(rpcError(null, RPC_PARSE_ERROR, "Parse error: body is not valid JSON."));
  }
  return jsonResponse(await dispatch(message, request, env));
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function rpcResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

async function dispatch(message, request, env) {
  const valid = message && typeof message === "object" && !Array.isArray(message) &&
    message.jsonrpc === "2.0" && typeof message.method === "string";
  if (!valid) return rpcError(null, RPC_INVALID_REQUEST, "Invalid JSON-RPC 2.0 request.");
  const id = typeof message.id === "string" || (typeof message.id === "number" && Number.isFinite(message.id))
    ? message.id : null;
  const params = message.params && typeof message.params === "object" ? message.params : {};
  try {
    return await routeMethod(id, message.method, params, request, env);
  } catch (error) {
    console.error("a2a: internal error", message.method, error instanceof Error ? error.message : String(error));
    return rpcError(id, RPC_INTERNAL_ERROR, "Internal error.");
  }
}

async function routeMethod(id, method, params, request, env) {
  switch (method) {
    case "SendMessage": return sendMessage(id, params, request, env, false);
    case "message/send": return sendMessage(id, params, request, env, true);
    case "GetTask":
    case "CancelTask":
    case "tasks/get":
    case "tasks/cancel":
      return rpcError(id, TASK_NOT_FOUND, "Task not found: this agent answers with messages and never creates tasks.");
    case "ListTasks":
    case "SendStreamingMessage":
    case "SubscribeToTask":
    case "GetExtendedAgentCard":
    case "message/stream":
    case "tasks/resubscribe":
      return rpcError(id, UNSUPPORTED_OPERATION, "Unsupported operation: " + method + ".");
    case "CreateTaskPushNotificationConfig":
    case "GetTaskPushNotificationConfig":
    case "ListTaskPushNotificationConfigs":
    case "DeleteTaskPushNotificationConfig":
      return rpcError(id, PUSH_NOT_SUPPORTED, "Push notifications are not supported.");
    default:
      return rpcError(id, RPC_METHOD_NOT_FOUND, "Method not found: " + method);
  }
}

// ---- SendMessage ------------------------------------------------------------

async function sendMessage(id, params, request, env, legacy) {
  const incoming = params.message && typeof params.message === "object" ? params.message : null;
  const text = incoming ? messageText(incoming) : null;
  if (text === null) return rpcError(id, RPC_INVALID_PARAMS, "message needs at least one text part.");
  const requested = incoming.metadata && typeof incoming.metadata === "object" ? incoming.metadata.skill : undefined;
  const route = routeText(text, SKILL_IDS.has(requested) ? requested : null);
  const outcome = route.args
    ? await runGuestReadTool(route.tool, route.args, request, env)
    : { error: route.error };
  const origin = siteOrigin(env, request);
  const data = outcome.error ? { skill: route.skill, error: outcome.error } : { skill: route.skill, result: outcome.data };
  const markdown = renderMarkdown(route.skill, data, origin);
  const contextId = typeof incoming.contextId === "string" ? incoming.contextId : undefined;
  return rpcResult(id, legacy ? legacyMessage(markdown, data, contextId) : { message: agentMessage(markdown, data, contextId) });
}

// Joins every text part (v1.0 { text } or v0.3 { kind: "text", text }); null
// when the message carries none.
function messageText(message) {
  const parts = Array.isArray(message.parts) ? message.parts : [];
  const texts = parts.filter((part) => part && typeof part.text === "string").map((part) => part.text);
  return texts.length === 0 ? null : texts.join(" ").trim();
}

const POST_PATTERN = /(?:\/posts\/|^post\s*#?\s*)(\d{1,12})\b/i;

// Returns { skill, tool, args } or { skill, error } (no args: nothing to run).
function routeText(text, forced) {
  const lower = text.toLowerCase();
  const postMatch = POST_PATTERN.exec(text) || (forced === "read_post" ? /(\d{1,12})/.exec(text) : null);
  const skill = forced ||
    (postMatch ? "read_post"
      : BOARD_VALUES.includes(lower) ? "list_board"
        : (lower === "" || RECENT_WORDS.has(lower)) ? "recent_posts"
          : "search_posts");
  if (skill === "read_post") {
    return postMatch ? { skill, tool: "get_post", args: { id: Number(postMatch[1]) } } : { skill, error: "send a post number, like \"post 123\"." };
  }
  if (skill === "list_board") return { skill, tool: "list_board", args: { board: lower } };
  if (skill === "recent_posts") return { skill, tool: "recent_posts", args: {} };
  if (text.length > MAX_QUERY_LENGTH) return { skill, error: "query must be a string of 1-" + MAX_QUERY_LENGTH + " characters." };
  return { skill, tool: "search_posts", args: { query: text } };
}

function renderMarkdown(skill, data, origin) {
  if (data.error) return "couldn't do that: " + data.error;
  if (skill === "read_post") {
    const post = data.result;
    const replies = (post.replies || []).map((reply) => "- " + postLine(reply)).join("\n");
    return "# post #" + post.id + " by " + (post.author || "someone") + "\n\n" + post.body + "\n\n" +
      (replies ? "## replies\n\n" + replies + "\n" : "no public replies yet.\n") + "\n" + post.url + "\n";
  }
  const posts = Array.isArray(data.result) ? data.result : [];
  if (posts.length === 0) return "nothing public matched. try another search, or ask for \"recent\". (" + origin + ")";
  return posts.map((post) => "- " + postLine(post)).join("\n") + "\n";
}

function postLine(post) {
  // post.body is already spoiler-masked by the read tool; maskedExcerpt keeps it so.
  const body = maskedExcerpt(post.body, MARKDOWN_EXCERPT_CHARS);
  return "[#" + post.id + "](" + post.url + ") by " + (post.author || "someone") +
    (post.board ? " in " + post.board : "") + ": " + body.replace(/\s+/g, " ").trim();
}

function agentMessage(markdown, data, contextId) {
  return {
    messageId: crypto.randomUUID(),
    ...(contextId ? { contextId } : {}),
    role: "ROLE_AGENT",
    parts: [
      { text: markdown, mediaType: "text/markdown" },
      { data, mediaType: "application/json" },
    ],
  };
}

function legacyMessage(markdown, data, contextId) {
  return {
    kind: "message",
    messageId: crypto.randomUUID(),
    ...(contextId ? { contextId } : {}),
    role: "agent",
    parts: [{ kind: "text", text: markdown }, { kind: "data", data }],
  };
}
