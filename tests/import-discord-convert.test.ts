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

// Discord -> forum conversion (api/import/discord/convert.ts, markup.ts):
// markup, images vs files, embeds, stickers, polls, reactions, forwards,
// members, opt-out, and the "every message accounted for" invariant.
// All data is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type ConvertContext, convertMessage, convertPage } from '../api/import/discord/convert.ts';
import { convertMarkup, discordTimestampText, type MarkupNames } from '../api/import/discord/markup.ts';
import type { DiscordMessage } from '../api/import/discord/types.ts';

const G = '100000000000000000';
const EPOCH = 1420070400000n;
const T0 = 1767225600000;

const NAMES: MarkupNames = {
  guildId: G,
  users: new Map([['112', 'bobby']]),
  mentionUsernames: new Map([['113', 'carol.c!']]),
  roles: new Map([['200', 'Mod Squad']]),
  channels: new Map([['303', 'news']]),
};

const CTX: ConvertContext = {
  guildId: G, placeId: '301', placeName: 'general',
  userNames: new Map([['112', 'bobby']]), roleNames: new Map([['200', 'Mod Squad']]),
  channelNames: new Map([['303', 'news']]), optOut: new Set(), optOutPolicy: 'anonymise',
};

let seq = 0;
function msg(over: Partial<DiscordMessage> = {}): DiscordMessage {
  seq += 1;
  const at = T0 + seq * 1000;
  return {
    id: ((BigInt(at) - EPOCH) << 22n).toString(), channel_id: '301', type: 0,
    author: { id: '111', username: 'alice.w', global_name: 'Alice W' },
    content: 'hi', timestamp: new Date(at).toISOString(), ...over,
  };
}

const md = (s: string) => convertMarkup(s, NAMES);

test('markup: shared syntax passes through untouched', () => {
  for (const s of ['**bold**', '*it*', '~~gone~~', '||secret||', '`x`', '# H1', '## H2', '### H3', '> quoted', '- item', '[t](https://example.invalid)']) {
    assert.equal(md(s), s);
  }
});

test('markup: underline, _italic_, "* " lists, -# subtext, >>> quotes', () => {
  assert.equal(md('__under__'), 'under');
  assert.equal(md('an _italic_ word'), 'an *italic* word');
  assert.equal(md('snake_case_name stays'), 'snake_case_name stays');
  assert.equal(md('https://example.invalid/_a_/b'), 'https://example.invalid/_a_/b');
  assert.equal(md('* one\n* two'), '- one\n- two');
  assert.equal(md('-# tiny note'), 'tiny note');
  assert.equal(md('>>> a\nb\nc'), '> a\n> b\n> c');
});

test('markup: mentions, roles, channels, custom emoji, commands, suppressed links', () => {
  assert.equal(md('<@112> and <@!112>'), '@bobby and @bobby');
  assert.equal(md('<@113>'), '@carolc', 'falls back to the mention username, squeezed');
  assert.equal(md('<@999>'), '@former_member');
  assert.equal(md('<@&200>'), '@Mod Squad');
  assert.equal(md('<#303> <#404>'), '#news #deleted-channel');
  assert.equal(md('<:blob:123> <a:dance:456>'), ':blob: :dance:');
  assert.equal(md('</roll:789>'), '/roll');
  assert.equal(md('<https://example.invalid/x>'), 'https://example.invalid/x');
});

test('markup: timestamps become readable UTC text', () => {
  assert.equal(md('<t:1767225600>'), '2026-01-01 00:00 UTC');
  assert.equal(md('<t:1767225600:R>'), '2026-01-01 00:00 UTC');
  assert.equal(md('<t:1767225600:D>'), '2026-01-01');
  assert.equal(md('<t:1767268800:t>'), '12:00 UTC');
  assert.equal(discordTimestampText('99999999999999999', 'f'), null);
});

test('markup: same-server message links become {{discord-msg:id|url}}, others stay', () => {
  assert.equal(md(`see https://discord.com/channels/${G}/301/555`), `see {{discord-msg:555|https://discord.com/channels/${G}/301/555}}`);
  assert.equal(md(`[here](https://ptb.discord.com/channels/${G}/301/556)`), `[here]({{discord-msg:556|https://ptb.discord.com/channels/${G}/301/556}})`);
  assert.equal(md('https://discord.com/channels/42/1/2'), 'https://discord.com/channels/42/1/2');
});

test('markup: nothing inside code is touched', () => {
  assert.equal(md('`<@112> __x__`'), '`<@112> __x__`');
  assert.equal(md('```\n<@112>\n* a\n```\n* b'), '```\n<@112>\n* a\n```\n- b');
  assert.equal(md('`x` * not a list'), '`x` * not a list');
});

test('convert: post fields, member, edited, pinned, reply in same channel', () => {
  const parent = msg();
  const m = msg({
    type: 19, content: 'yes', pinned: true, edited_timestamp: new Date(T0 + 99_000).toISOString(),
    author: { id: '112', username: 'bob_b', global_name: null },
    message_reference: { message_id: parent.id, channel_id: '301' },
  });
  const r = convertMessage(m, CTX);
  assert.equal(r.post?.replyToId, parent.id);
  assert.equal(r.post?.pinned, true);
  assert.equal(r.post?.editedAt, Math.floor((T0 + 99_000) / 1000));
  assert.equal(r.post?.createdAt, Math.floor(Date.parse(m.timestamp) / 1000));
  assert.deepEqual(r.member, { sourceId: '112', displayName: 'bob_b', sourceUsername: 'bob_b' });
  const cross = convertMessage(msg({ type: 19, message_reference: { message_id: '1', channel_id: '999' } }), CTX);
  assert.equal(cross.post?.replyToId, undefined, 'reply into another channel is not linked');
});

test('convert: images kept, other files listed by name', () => {
  const r = convertMessage(msg({
    content: '',
    attachments: [
      { id: 'a1', filename: 'a.jpg', size: 10, content_type: 'image/jpeg', url: 'https://cdn.example.invalid/a.jpg' },
      { id: 'a2', filename: 'b.webp', size: 11, content_type: 'image/webp', url: 'https://cdn.example.invalid/b.webp' },
      { id: 'a3', filename: 'c.gif', size: 12, content_type: 'image/gif; charset=binary', url: 'https://cdn.example.invalid/c.gif' },
      { id: 'a4', filename: 'd.svg', size: 13, content_type: 'image/svg+xml', url: 'https://cdn.example.invalid/d.svg' },
      { id: 'a5', filename: 'clip.mp4', size: 14, content_type: 'video/mp4', url: 'https://cdn.example.invalid/clip.mp4' },
    ],
  }), CTX);
  assert.deepEqual(r.post?.images.map((i) => i.filename), ['a.jpg', 'b.webp', 'c.gif']);
  assert.equal(r.post?.images[2]?.contentType, 'image/gif');
  assert.deepEqual(r.missing.map((x) => [x.kind, x.reason, x.detail]), [['file', 'file_not_image', 'd.svg'], ['file', 'file_not_image', 'clip.mp4']]);
});

test('convert: one missing item per embed and sticker; custom reactions listed, unicode kept', () => {
  const r = convertMessage(msg({
    embeds: [{}, {}, {}],
    sticker_items: [{ id: '1', name: 'wave' }],
    reactions: [{ count: 4, emoji: { id: null, name: '👍' } }, { count: 2, emoji: { id: '9', name: 'blob' } }],
  }), CTX);
  assert.equal(r.missing.filter((x) => x.reason === 'embed').length, 3);
  assert.equal(r.missing.filter((x) => x.reason === 'sticker').length, 1);
  assert.deepEqual(r.missing.find((x) => x.reason === 'custom_emoji_reaction')?.detail, ':blob: x2');
  assert.deepEqual(r.post?.reactions, [{ emoji: '👍', count: 4 }]);
});

test('convert: poll keeps its question as text and is listed', () => {
  const r = convertMessage(msg({ content: '', poll: { question: { text: 'Syrup?' }, answers: [{ poll_media: { text: 'Yes' } }] } }), CTX);
  assert.equal(r.post?.body, 'Poll: Syrup?\n- Yes');
  assert.equal(r.missing[0]?.reason, 'poll');
});

test('convert: forwards take the snapshot content', () => {
  const r = convertMessage(msg({ content: '', message_snapshots: [{ message: { content: 'from elsewhere' } }] }), CTX);
  assert.equal(r.post?.body, 'from elsewhere');
});

test('convert: system, empty, thread starter, opt-out', () => {
  assert.equal(convertMessage(msg({ type: 7 }), CTX).missing[0]?.reason, 'system_message');
  assert.equal(convertMessage(msg({ type: 6 }), CTX).missing[0]?.kind, 'post');
  const empty = convertMessage(msg({ content: '', sticker_items: [{ id: '1', name: 'x' }] }), CTX);
  assert.equal(empty.post, undefined);
  assert.deepEqual(empty.missing.map((x) => `${x.kind}:${x.reason}`), ['post:empty_message', 'sticker:sticker']);
  assert.deepEqual(convertMessage(msg({ type: 21 }), CTX), { missing: [], skipped: 'thread_starter' });
  const skip = convertMessage(msg(), { ...CTX, optOut: new Set(['111']), optOutPolicy: 'skip' });
  assert.equal(skip.member, undefined);
  assert.equal(skip.missing[0]?.reason, 'opted_out');
  const anon = convertMessage(msg(), { ...CTX, optOut: new Set(['111']), optOutPolicy: 'anonymise' });
  assert.equal(anon.member?.anonymise, true);
  assert.ok(anon.post);
  assert.equal(convertMessage(msg({ author: { id: '5', username: 'bot', bot: true } }), CTX).member?.isBot, true);
});

test('convert: every message accounted for exactly once over a mixed page', () => {
  const kinds: Partial<DiscordMessage>[] = [
    {}, { type: 19 }, { type: 7 }, { type: 21 }, { content: '' }, { content: '', embeds: [{}] },
    { content: '', attachments: [{ id: 'x', filename: 'x.png', size: 1, content_type: 'image/png', url: 'https://cdn.example.invalid/x' }] },
    { author: { id: '666', username: 'gone' } }, { type: 20, content: 'bot reply' }, { type: 46 },
  ];
  const page: DiscordMessage[] = [];
  for (let i = 0; i < 100; i += 1) page.push(msg(kinds[i % kinds.length]));
  const r = convertPage(page.reverse(), { ...CTX, optOut: new Set(['666']), optOutPolicy: 'skip' }, null, { mode: 'chat' });
  const postIds = r.posts.map((p) => p.sourceId);
  const missingIds = r.missing.filter((m) => m.kind === 'post').map((m) => m.sourceId);
  for (const m of page) {
    const n = postIds.filter((id) => id === m.id).length + missingIds.filter((id) => id === m.id).length;
    assert.equal(n, m.type === 21 ? 0 : 1, `message type ${m.type}`);
  }
  assert.equal(r.posts.length + missingIds.length + r.skipped, page.length);
  assert.equal(r.skipped, 10);
  // Oldest first: the first post starts the topic.
  assert.equal(r.posts[0]?.topicId, null);
  assert.ok(r.posts.slice(1).every((p) => p.topicId === r.posts[0]?.sourceId));
});
