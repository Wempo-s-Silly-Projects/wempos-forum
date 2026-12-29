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

// Discord messages turned into posts (api/import/discord/convert.js and
// markup.js). The law: every message is one post or one missing item.
import { test } from "node:test";
import assert from "node:assert/strict";
import { convertMessage, convertPage } from "../api/import/discord/convert.js";
import { convertMarkup, timeText } from "../api/import/discord/markup.js";

const GUILD = "100000000000000000";
const EPOCH = 1_420_070_400_000n;
const START = Date.UTC(2026, 0, 1);
const HOUR = 3_600_000;
const CHAT = { open: null, isThread: false, gapHours: 6 };
const CONTEXT = {
  guildId: GUILD, placeId: "301", placeName: "general", users: new Map([["112", "bobby"]]),
  roles: { 200: "Mod Squad" }, channels: { 303: "news" }, optedOut: new Set(), optOutPolicy: "anonymise",
};

const idAt = (ms) => ((BigInt(ms) - EPOCH) << 22n).toString();
let sent = 0;
function message(changes = {}, at = START + (sent += 1) * 1000) {
  return {
    id: idAt(at), channel_id: "301", type: 0, author: { id: "111", username: "alice.w", global_name: "Alice W" },
    content: "hi", timestamp: new Date(at).toISOString(), ...changes,
  };
}
const convert = (changes, context = {}) => convertMessage(message(changes), { ...CONTEXT, ...context });
const markup = (text) => convertMarkup(text, { ...CONTEXT, mentioned: new Map([["113", "carol.c!"]]) });
const file = (id, filename, type) => ({ id, filename, size: 10, content_type: type, url: `https://cdn.example.invalid/${filename}` });

const linkTo = (host, id, guild = GUILD) => `https://${host}/channels/${guild}/301/${id}`;
const MARKUP = {
  "shared markup stays": ["**bold**", "*it*", "~~gone~~", "||secret||", "`x`", "# H1", "### H3", "> quoted", "- item", "[t](https://example.invalid)"].map((text) => [text, text]),
  "underline, italic, lists, small print, long quotes": [
    ["__under__", "under"], ["an _italic_ word", "an *italic* word"], ["snake_case_name stays", "snake_case_name stays"],
    ["https://example.invalid/_a_/b", "https://example.invalid/_a_/b"], ["* one\n* two", "- one\n- two"], ["-# tiny note", "tiny note"], [">>> a\nb\nc", "> a\n> b\n> c"],
  ],
  "mentions, emoji, commands and quiet links": [
    ["<@112> and <@!112>", "@bobby and @bobby"], ["<@113>", "@carolc"], ["<@999>", "@former_member"], ["<@&200>", "@Mod Squad"],
    ["<#303> <#404>", "#news #deleted-channel"], ["<:blob:123> <a:dance:456>", ":blob: :dance:"], ["</roll:789>", "/roll"], ["<https://example.invalid/x>", "https://example.invalid/x"],
  ],
  "times": [
    ["<t:1767225600>", "2026-01-01 00:00 UTC"], ["<t:1767225600:R>", "2026-01-01 00:00 UTC"], ["<t:1767225600:D>", "2026-01-01"], ["<t:1767268800:t>", "12:00 UTC"],
  ],
  "only this server's message links wait for their post": [
    [`see ${linkTo("discord.com", 555)}`, `see {{discord-msg:555|${linkTo("discord.com", 555)}}}`],
    [`[here](${linkTo("ptb.discord.com", 556)})`, `[here]({{discord-msg:556|${linkTo("ptb.discord.com", 556)}}})`],
    [linkTo("discord.com", 2, 42), linkTo("discord.com", 2, 42)],
  ],
  "code stays as typed": [
    ["`<@112> __x__`", "`<@112> __x__`"], ["```\n<@112>\n* a\n```\n* b", "```\n<@112>\n* a\n```\n- b"], ["`x` * not a list", "`x` * not a list"],
  ],
};
for (const [name, cases] of Object.entries(MARKUP)) {
  test(`markup: ${name}`, () => {
    for (const [typed, expected] of cases) assert.equal(markup(typed), expected);
  });
}

test("a time that can't be real is no time", () => assert.equal(timeText("99999999999999999"), null));

test("a post keeps its date, edit, pin, author and reply", () => {
  const parent = message();
  const { post, member } = convert({
    type: 19, pinned: true, edited_timestamp: "2026-01-01T00:01:39.000Z", timestamp: "2026-01-01T00:00:09.000Z",
    author: { id: "112", username: "bob_b", global_name: null }, message_reference: { message_id: parent.id, channel_id: "301" },
  });
  assert.deepEqual([post.replyToId, post.pinned, post.createdAt, post.editedAt], [parent.id, true, START / 1000 + 9, START / 1000 + 99]);
  assert.deepEqual(member, { sourceId: "112", displayName: "bob_b", sourceUsername: "bob_b" });
  assert.equal(convert({ type: 19, message_reference: { message_id: "1", channel_id: "999" } }).post.replyToId, undefined, "a reply into another channel");
});

test("pictures come, other files are listed by name", () => {
  const { post, missing } = convert({ content: "", attachments: [
    file("a1", "a.jpg", "image/jpeg"), file("a2", "b.webp", "image/webp"), file("a3", "c.gif", "image/gif; charset=binary"),
    file("a4", "d.svg", "image/svg+xml"), file("a5", "clip.mp4", "video/mp4"),
  ] });
  assert.deepEqual(post.images.map(({ filename, contentType }) => [filename, contentType]), [["a.jpg", "image/jpeg"], ["b.webp", "image/webp"], ["c.gif", "image/gif"]]);
  assert.deepEqual(missing.map(({ kind, reason, detail }) => [kind, reason, detail]), [["file", "file_not_image", "d.svg"], ["file", "file_not_image", "clip.mp4"]]);
});

test("embeds, stickers, polls and the server's own emoji are listed, plain reactions kept", () => {
  const { post, missing } = convert({
    embeds: [{}, {}, {}], sticker_items: [{ id: "1", name: "wave" }], poll: { question: { text: "Syrup?" }, answers: [{ poll_media: { text: "Yes" } }] },
    reactions: [{ count: 4, emoji: { id: null, name: "👍" } }, { count: 2, emoji: { id: "9", name: "blob" } }],
  });
  assert.deepEqual(missing.map(({ reason }) => reason), ["embed", "embed", "embed", "sticker", "custom_emoji_reaction", "poll"]);
  assert.equal(missing[4].detail, ":blob: x2");
  assert.deepEqual(post.reactions, [{ emoji: "👍", count: 4 }]);
  assert.equal(post.body, "hi\n\nPoll: Syrup?\n- Yes");
});

test("a forward brings the words it carries", () => {
  assert.equal(convert({ content: "", message_snapshots: [{ message: { content: "from elsewhere" } }] }).post.body, "from elsewhere");
});

test("system lines, empty messages and people who said no", () => {
  const why = ({ post, missing }) => [Boolean(post), missing.map(({ kind, reason }) => `${kind}:${reason}`).join()];
  const optedOut = new Set(["111"]);
  assert.deepEqual(why(convert({ type: 7 })), [false, "post:system_message"]);
  assert.deepEqual(why(convert({ content: "", sticker_items: [{ id: "1", name: "x" }] })), [false, "post:empty_message,sticker:sticker"]);
  assert.deepEqual(convert({ type: 21 }), { missing: [] }, "a thread's copy of its first message");
  assert.deepEqual(why(convert({}, { optedOut, optOutPolicy: "skip" })), [false, "post:opted_out"]);
  const nameless = convert({}, { optedOut });
  assert.deepEqual([nameless.member.anonymise, Boolean(nameless.post)], [true, true]);
  assert.equal(convert({ author: { id: "5", username: "bot", bot: true } }).member.isBot, true);
});

test("a mixed page: every message is there once, oldest first", () => {
  const kinds = [
    {}, { type: 19 }, { type: 7 }, { type: 21 }, { content: "" }, { content: "", embeds: [{}] }, { content: "", attachments: [file("x", "x.png", "image/png")] },
    { author: { id: "666", username: "gone" } }, { type: 20, content: "bot reply" }, { type: 46 },
  ];
  const page = Array.from({ length: 100 }, (_, index) => message(kinds[index % kinds.length]));
  const { batch } = convertPage(page.toReversed(), { ...CONTEXT, optedOut: new Set(["666"]), optOutPolicy: "skip" }, CHAT);
  const seen = [...batch.posts, ...batch.missing.filter(({ kind }) => kind === "post")].map(({ sourceId }) => sourceId);
  assert.deepEqual(seen.toSorted(), page.filter(({ type }) => type !== 21).map(({ id }) => id).toSorted());
  const [first, ...rest] = batch.posts;
  assert.equal(first.topicId, null);
  assert.ok(rest.every(({ topicId }) => topicId === first.sourceId));
});

test("a channel gets a new topic after the silence, also across pages; a thread never does", () => {
  const at = [0, 1, 8, 9, 16].map((hours) => message({}, START + hours * HOUR));
  const topics = (messages, how) => {
    const { batch, open } = convertPage(messages, CONTEXT, how);
    return { roots: batch.posts.map(({ topicId, sourceId }) => at.findIndex(({ id }) => id === (topicId ?? sourceId))), open };
  };
  assert.deepEqual(topics(at, CHAT).roots, [0, 0, 2, 2, 4]);
  const first = topics(at.slice(0, 1), CHAT);
  assert.deepEqual(topics(at.slice(1), { ...CHAT, open: first.open }).roots, [0, 2, 2, 4]);
  assert.deepEqual(topics(at, { ...CHAT, isThread: true }).roots, [0, 0, 0, 0, 0]);
});
