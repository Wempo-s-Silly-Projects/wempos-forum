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

// The forum as an A2A agent (Agent2Agent, https://a2a-protocol.org): POST
// /a2a. A text message is matched to one of four skills and answered with
// what a guest may read, by the same tools as /mcp. It answers with messages
// only: no tasks, no streaming, no push. Both the v1.0 method names and
// v0.3's "message/send" work.
import { cardVersion } from "./agent-docs.js";
import { BOARDS } from "./core/boards.js";
import { RPC, answerCall, isRpcCall, isRpcId, objectOr, readRpc, rpcError, rpcReply, rpcResult } from "./core/json-rpc.js";
import { siteOrigin } from "./core/site.js";
import { maskedExcerpt } from "./core/spoilers.js";
import { readAsGuest } from "./mcp/read-tools.js";
import { QUERY_CHARS } from "./mcp/tools.js";

const PROTOCOL_VERSION = "1.0";
const EXCERPT_CHARS = 280;
const BOARD_NAMES = Object.freeze(Object.keys(BOARDS));
const RECENT_WORDS = new Set(["", "recent", "latest", "new", "newest"]);
const POST_ADDRESS = /(?:\/posts\/|^post\s*#?\s*)(\d{1,12})\b/i;
const ANY_NUMBER = /(\d{1,12})/;

const TASK_NOT_FOUND = -32001;
const PUSH_NOT_SUPPORTED = -32003;
const UNSUPPORTED = -32004;

// ---- who we are ----------------------------------------------------------------------

const skill = (id, name, description, topic, examples) =>
  Object.freeze({ id, name, description: `${description} read-only.`, tags: ["forum", topic, "read-only"], examples });

const SKILLS = Object.freeze([
  skill("search_posts", "Search the forum", `search public forum discussions with a short query of up to ${QUERY_CHARS} characters.`,
    "search", ["pancakes", "godot tilemap help"]),
  skill("read_post", "Read a post", "read one public forum post and its public replies, with hidden content filtered and spoilers kept masked.",
    "post", ["post 123", "https://wempos-forum.com/posts/123"]),
  skill("list_board", "Browse a board", `see the latest public posts in one board (${BOARD_NAMES.join(", ")}).`, "board", ["showcase", "help"]),
  skill("recent_posts", "Catch up", "catch up on the newest public posts across the whole forum.", "recent", ["recent", "latest"]),
]);

/** The card at /.well-known/agent-card.json. */
export const agentCard = (env, origin) => ({
  name: "Wempo's Forum",
  description: "a little window into wempo's forum. i can help you find boards, catch up on recent posts, " +
    "search discussions, and read individual posts. i'm read-only, so i can fetch public forum information " +
    "but can't post, edit, moderate, or change anything. :3 only public content comes back: hidden posts, " +
    "banned members and blocked users are filtered out, and spoilers stay masked. requests are rate-limited, " +
    "so slow down if a reply says so.",
  supportedInterfaces: [{ url: `${origin}/a2a`, protocolBinding: "JSONRPC", protocolVersion: PROTOCOL_VERSION }],
  provider: { organization: "Wempo's Forum", url: origin },
  version: cardVersion(env),
  documentationUrl: `${origin}/auth.md`,
  iconUrl: `${origin}/icons/icon-192.png`,
  capabilities: { streaming: false, pushNotifications: false, extendedAgentCard: false },
  defaultInputModes: ["text/plain"],
  defaultOutputModes: ["text/markdown", "application/json"],
  skills: SKILLS,
});

// ---- from a message to a tool --------------------------------------------------------------

/** The text parts of a message, joined, or null when it has none. */
function textOf(message) {
  const parts = Array.isArray(message.parts) ? message.parts : [];
  const texts = parts.map((part) => objectOr(part).text).filter((text) => typeof text === "string");
  return texts.length ? texts.join(" ").trim() : null;
}

function guessSkill(text) {
  if (POST_ADDRESS.test(text)) return "read_post";
  if (BOARD_NAMES.includes(text.toLowerCase())) return "list_board";
  return RECENT_WORDS.has(text.toLowerCase()) ? "recent_posts" : "search_posts";
}

/** What to run for each skill: { tool, args }, or { error }. */
const PLANS = Object.freeze({
  read_post(text) {
    const id = (POST_ADDRESS.exec(text) ?? ANY_NUMBER.exec(text))?.[1];
    return id ? { tool: "get_post", args: { id: Number(id) } } : { error: 'send a post number, like "post 123".' };
  },
  list_board: (text) => ({ tool: "list_board", args: { board: text.toLowerCase() } }),
  recent_posts: () => ({ tool: "recent_posts", args: {} }),
  // Too long is refused here, before it counts as a read.
  search_posts: (text) => (text.length > QUERY_CHARS
    ? { error: `query must be a string of 1-${QUERY_CHARS} characters.` } : { tool: "search_posts", args: { query: text } }),
});

// ---- and back to a message ----------------------------------------------------------------------

const authorOf = (post) => post.author || "someone";

function postLine(post) {
  const place = post.board ? ` in ${post.board}` : "";
  return `- [#${post.id}](${post.url}) by ${authorOf(post)}${place}: ${maskedExcerpt(post.body, EXCERPT_CHARS).replace(/\s+/g, " ").trim()}`;
}

const postLines = (posts) => `${posts.map(postLine).join("\n")}\n`;

const onePost = (post) => `# post #${post.id} by ${authorOf(post)}\n\n${post.body}\n\n` +
  `${post.replies.length ? `## replies\n\n${postLines(post.replies)}` : "no public replies yet.\n"}\n${post.url}\n`;

function asMarkdown({ skill: id, error, result }, origin) {
  if (error) return `couldn't do that: ${error}`;
  if (id === "read_post") return onePost(result);
  return result.length ? postLines(result) : `nothing public matched. try another search, or ask for "recent". (${origin})`;
}

const VERSION_1 = Object.freeze({
  wrap: (message) => ({ message }),
  build: (base, markdown, data) => ({
    ...base, role: "ROLE_AGENT", parts: [{ text: markdown, mediaType: "text/markdown" }, { data, mediaType: "application/json" }],
  }),
});
const VERSION_0_3 = Object.freeze({
  wrap: (message) => message,
  build: (base, markdown, data) => ({ kind: "message", ...base, role: "agent", parts: [{ kind: "text", text: markdown }, { kind: "data", data }] }),
});

const sendMessage = ({ wrap, build }) => async (env, request, id, params) => {
  const incoming = objectOr(params.message);
  const text = textOf(incoming);
  if (text === null) return rpcError(id, RPC.INVALID_PARAMS, "message needs at least one text part.");
  const asked = objectOr(incoming.metadata).skill;
  const chosen = typeof asked === "string" && Object.hasOwn(PLANS, asked) ? asked : guessSkill(text);
  const plan = PLANS[chosen](text);
  const outcome = plan.error ? plan : await readAsGuest(env, request, plan.tool, plan.args);
  const data = outcome.error ? { skill: chosen, error: outcome.error } : { skill: chosen, result: outcome.data };
  const base = { messageId: crypto.randomUUID(), ...(incoming.contextId && typeof incoming.contextId === "string" ? { contextId: incoming.contextId } : {}) };
  return rpcResult(id, wrap(build(base, asMarkdown(data, siteOrigin(env, request)), data)));
};

// ---- the methods --------------------------------------------------------------------------------------

const refuse = (code, messageFor) => (methods) =>
  methods.map((method) => [method, (env, request, id) => rpcError(id, code, messageFor(method))]);
const noTask = refuse(TASK_NOT_FOUND, () => "Task not found: this agent answers with messages and never creates tasks.");
const unsupported = refuse(UNSUPPORTED, (method) => `Unsupported operation: ${method}.`);
const noPush = refuse(PUSH_NOT_SUPPORTED, () => "Push notifications are not supported.");

const METHODS = new Map([
  ["SendMessage", sendMessage(VERSION_1)],
  ["message/send", sendMessage(VERSION_0_3)],
  ...noTask(["GetTask", "CancelTask", "tasks/get", "tasks/cancel"]),
  ...unsupported(["ListTasks", "SendStreamingMessage", "SubscribeToTask", "GetExtendedAgentCard", "message/stream", "tasks/resubscribe"]),
  ...noPush(["CreateTaskPushNotificationConfig", "GetTaskPushNotificationConfig", "ListTaskPushNotificationConfigs", "DeleteTaskPushNotificationConfig"]),
]);

async function answerMessage(env, request, message) {
  if (!isRpcCall(message)) return rpcError(null, RPC.INVALID_REQUEST, "Invalid JSON-RPC 2.0 request.");
  const id = isRpcId(message.id) ? message.id : null;
  const method = METHODS.get(message.method);
  if (!method) return rpcError(id, RPC.METHOD_NOT_FOUND, `Method not found: ${message.method}`);
  return answerCall(id, "a2a: a message failed:", async () => method(env, request, id, objectOr(message.params)));
}

/** Every request to /a2a. */
export async function handleA2a(request, env) {
  if (request.method !== "POST") {
    return rpcReply({ error: "POST A2A JSON-RPC to /a2a. The agent card is at /.well-known/agent-card.json." }, 405, { Allow: "POST" });
  }
  const { message, refusal } = await readRpc(request);
  return refusal ?? rpcReply(await answerMessage(env, request, message));
}
