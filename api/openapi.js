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

// GET /openapi.json: the public reads, described in OpenAPI 3.1. Writes need a
// signed-in browser, so they aren't in here.
import { PROFILE_HEADER_STYLES } from "../public/js/shared/profile-header.js";
import { README_URL, cardVersion } from "./agent-docs.js";
import { BOARDS } from "./core/boards.js";

const BOARD_NAMES = Object.keys(BOARDS);

// Short names for the shapes that come back all the time.
const text = { type: "string" };
const whole = { type: "integer" };
const yesNo = { type: "boolean" };
const maybe = (type, extra = {}) => ({ type: [type, "null"], ...extra });
const date = { type: "string", format: "date-time" };
const maybeDate = maybe("string", { format: "date-time" });
const list = (items) => ({ type: "array", items });
const object = (properties, required) => ({ type: "object", ...(required ? { required } : {}), properties });
const schema = (name) => ({ $ref: `#/components/schemas/${name}` });
const extending = (name, properties) => ({ allOf: [schema(name), object(properties)] });

const jsonBody = (description, body) => ({ description, content: { "application/json": { schema: body } } });
const ok = (body) => jsonBody("OK", body);
const refusal = (description) => jsonBody(description, schema("Error"));

const query = (name, body, description, required = false) =>
  ({ name, in: "query", required, ...(description ? { description } : {}), schema: body });
const POST_ID = { name: "id", in: "path", required: true, schema: { type: "integer", minimum: 1 } };
const read = (operationId, summary, responses, parameters) =>
  ({ get: { operationId, summary, ...(parameters ? { parameters } : {}), responses } });

const SCHEMAS = {
  Error: object({ error: text }, ["error"]),
  Author: object({
    id: whole,
    username: text,
    flair: maybe("string"),
    profileAccent: maybe("string"),
    role: maybe("string", { description: "'owner' or 'admin' for staff, null for members" }),
    avatarUrl: maybe("string"),
  }, ["id", "username"]),
  Attachment: object({
    id: whole,
    status: text,
    mime: text,
    version: whole,
    awaiting: yesNo,
    width: maybe("integer", { description: "pixel width from the image header, when known" }),
    height: maybe("integer", { description: "pixel height from the image header, when known" }),
  }),
  Post: object({
    id: whole,
    body: text,
    visibility: { type: "string", enum: ["public"] },
    board: { type: "string", enum: BOARD_NAMES },
    suggestionStatus: maybe("string"),
    viewCount: whole,
    createdAt: date,
    lastActivityAt: maybeDate,
    editedAt: maybeDate,
    author: schema("Author"),
    parent: maybe("object", { properties: { id: whole, body: text } }),
    likeCount: whole,
    dislikeCount: whole,
    viewerReaction: maybe("string"),
    pinnedAt: maybeDate,
    publicLevel: { type: "integer", enum: [0, 1, 2] },
    attachments: list(schema("Attachment")),
  }, ["id", "body", "board", "createdAt", "author"]),
  LatestReply: object({ id: whole, authorUsername: text, avatarUrl: maybe("string"), snippet: text, createdAt: date, subReplyCount: whole }),
  FeedPost: extending("Post", { replyCount: whole, latestReplies: list(schema("LatestReply")) }),
  Reply: extending("Post", { subReplyCount: whole }),
  Poll: object({ question: text, options: list(object({ id: whole, label: text, count: whole })), totalVotes: whole }),
  PostDetail: extending("Post", {
    replies: list(schema("Reply")), repliesNextBefore: maybe("integer"), subscribed: yesNo, poll: schema("Poll"),
  }),
  User: object({
    id: whole,
    username: text,
    role: text,
    bio: text,
    socials: { type: "object", additionalProperties: text },
    polytoriaUsername: maybe("string"),
    profileAccent: text,
    profileHeader: {
      type: "string",
      enum: PROFILE_HEADER_STYLES,
      description: "member-picked header decoration: '' (plain), 'tint' or a pattern key",
    },
    avatarStatus: maybe("string"),
    avatarUrl: maybe("string"),
  }),
};

const PATHS = {
  "/api/posts": read("listPosts", "Recent public threads (root posts), newest activity first; suggestions sort by score", {
    200: ok(object({ posts: list(schema("FeedPost")), nextBefore: maybe("string") }, ["posts", "nextBefore"])),
    400: refusal("Unknown board or invalid cursor"),
  }, [
    query("board", { type: "string", enum: BOARD_NAMES }),
    query("before", text, "Opaque cursor from a previous page's nextBefore"),
  ]),
  "/api/posts/{id}": read("getPost", "One public post with its first page of public replies", {
    200: ok(schema("PostDetail")),
    404: refusal("Post not found or not public"),
  }, [POST_ID]),
  "/api/posts/{id}/replies": read("listReplies", "Public direct replies to a post, 100 per page", {
    200: ok(object({ replies: list(schema("Reply")), nextBefore: maybe("integer") }, ["replies", "nextBefore"])),
    400: refusal("Invalid cursor"),
    404: refusal("Post not found or not public"),
  }, [POST_ID, query("before", { type: "integer", minimum: 1 })]),
  "/api/search": read("search", "Search members and public thread text (optionally reply text)", {
    200: ok(object({
      users: list(schema("User")), posts: list(schema("FeedPost")), replies: list(extending("Post", { threadId: whole })),
    }, ["users", "posts"])),
    400: refusal("Query longer than 100 characters or bad 'in' value"),
  }, [
    query("q", { type: "string", minLength: 1, maxLength: 100 }, "", true),
    query("by", text, "Limit post results to one member's username"),
    query("in", { type: "string", enum: ["replies"] }, "'replies' also searches reply text"),
  ]),
  "/api/version": read("getVersion", "Deployed version and commit", {
    200: ok(object({ version: text, commit: text }, ["version", "commit"])),
  }),
  "/api/version/schema": read("getSchemaVersion", "Names of the database migrations applied on this forum", {
    200: ok(object({ migrations: list(text) }, ["migrations"])),
  }),
};

export const openApiDocument = (env, origin, name) => ({
  openapi: "3.1.0",
  info: {
    title: `${name} public read API`,
    version: cardVersion(env),
    description: "Unauthenticated read endpoints for public forum content. Hidden posts and " +
      "content by banned members are never returned. Writes require a browser session and are not described here.",
    license: { name: "AGPL-3.0-or-later", identifier: "AGPL-3.0-or-later" },
  },
  externalDocs: { url: README_URL },
  servers: [{ url: origin }],
  paths: PATHS,
  components: { schemas: SCHEMAS },
});
