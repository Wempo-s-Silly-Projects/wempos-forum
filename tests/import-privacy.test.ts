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

// Only boards a guest could read may come over. Tiny made-up backups, one
// per forum kind, with every way we know a board can be closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { ForumBatch, ForumReaderOptions } from '../api/import/forums/common.ts';
import { readFlarum } from '../api/import/forums/flarum.ts';
import { readMybb } from '../api/import/forums/mybb.ts';
import { readPhpbb } from '../api/import/forums/phpbb.ts';
import { readXenforo } from '../api/import/forums/xenforo.ts';

type Cell = string | number | null;
type Tables = Record<string, { cols: string; rows: Cell[][] }>;
type Reader = (reopen: () => AsyncIterable<string>, options?: ForumReaderOptions) => AsyncGenerator<ForumBatch>;

function dump(tables: Tables): string {
  return Object.entries(tables).map(([name, t]) => {
    const cols = t.cols.split(' ');
    const create = `CREATE TABLE \`${name}\` (${cols.map((c) => `\`${c}\` text`).join(', ')});\n`;
    const cell = (v: Cell): string => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v}'`);
    return create + t.rows.map((r) => `INSERT INTO \`${name}\` VALUES (${r.map(cell).join(',')});\n`).join('');
  }).join('');
}

async function read(reader: Reader, tables: Tables): Promise<ForumBatch> {
  const all: ForumBatch = { members: [], places: [], posts: [], missing: [] };
  const text = dump(tables);
  for await (const b of reader(async function* () { yield text; })) {
    all.members.push(...b.members); all.places.push(...b.places); all.posts.push(...b.posts); all.missing.push(...b.missing);
  }
  return all;
}

/** Board ids whose one post came, checking the rest is listed and that no
 *  word of a closed board travels. Each board N has topic N with post N. */
async function openBoards(reader: Reader, tables: Tables, boards: readonly string[]): Promise<string[]> {
  const r = await read(reader, tables);
  const came = r.posts.map((p) => p.sourceId).sort();
  const listed = r.missing.filter((m) => m.kind === 'post' && m.reason === 'private_place').map((m) => m.sourceId);
  assert.deepEqual([...came, ...listed].sort(), [...boards].sort(), 'every post came or is listed');
  const text = JSON.stringify([r.posts, r.places, r.members]);
  for (const id of listed) {
    assert.ok(!text.includes(`secret${id}.`), `words of board ${id}`);
    assert.ok(!r.places.some((p) => p.sourceId === id || p.sourceId === `tag:${id}`), `board ${id} not made`);
    assert.ok(!r.members.some((m) => m.sourceId === `10${id}`), `its author ${id} not sent`);
  }
  return came;
}

// ------------------------------------------------------------------ phpBB

/** boards: [id, parent, password]; acl: [group, forum, option, role, setting] */
function phpbb(boards: [string, string, string?][], acl: number[][], more: Tables = {}): Tables {
  return {
    phpbb_acl_groups: { cols: 'group_id forum_id auth_option_id auth_role_id auth_setting', rows: acl },
    phpbb_acl_options: { cols: 'auth_option_id auth_option', rows: [[13, 'f_list'], [20, 'f_read'], [21, 'f_reply']] },
    phpbb_acl_roles_data: { cols: 'role_id auth_option_id auth_setting', rows: [[17, 13, 1], [17, 20, 1], [16, 13, 0], [16, 20, 0], [15, 13, 1]] },
    phpbb_acl_users: { cols: 'user_id forum_id auth_option_id auth_role_id auth_setting', rows: [] },
    phpbb_user_group: { cols: 'group_id user_id user_pending', rows: [[1, 1, 0], [2, 7, 0], [6, 1, 1]] },
    phpbb_forums: { cols: 'forum_id parent_id forum_name forum_type forum_password', rows: boards.map(([id, parent, pass]) => [id, parent, `Board ${id}`, 1, pass ?? '']) },
    phpbb_topics: { cols: 'topic_id forum_id topic_title topic_first_post_id topic_visibility', rows: boards.map(([id]) => [id, id, `title secret${id}.`, id, 1]) },
    phpbb_users: { cols: 'user_id username user_regdate user_type', rows: boards.map(([id]) => [`10${id}`, `user${id}`, 1, 0]) },
    phpbb_posts: { cols: 'post_id topic_id forum_id poster_id post_time post_visibility post_text bbcode_uid', rows: boards.map(([id]) => [id, id, id, `10${id}`, 5, 1, `secret${id}.`, '']) },
    ...more,
  };
}

test('phpBB: only boards with a "yes, read" for guests come', async () => {
  const boards: [string, string, string?][] = [['1', '0'], ['2', '0'], ['3', '0'], ['4', '0'], ['5', '0'], ['6', '0', 'hash'], ['7', '6'], ['8', '3'], ['9', '0']];
  const tables = phpbb(boards, [
    [1, 1, 0, 17, 0],                    // a role with read
    [1, 2, 13, 0, 1], [1, 2, 20, 0, 1],  // set one by one
    [2, 3, 0, 17, 0],                    // members only
    [1, 4, 0, 17, 0], [1, 4, 20, 0, 0],  // "never" beats "yes"
    [6, 5, 0, 17, 0],                    // a group the guest only asked to join
    [1, 6, 0, 17, 0], [1, 7, 0, 17, 0],  // password, and under it: a password covers one board
    [1, 8, 0, 17, 0],                    // readable by its link, though its parent is closed
    [1, 9, 0, 15, 0],                    // may see it, may not read it
  ]);
  assert.deepEqual(await openBoards(readPhpbb, tables, boards.map(([id]) => id)), ['1', '2', '7', '8']);
});

test('phpBB: a parent does not matter, and guest-only user rights count', async () => {
  const tables = phpbb([['1', '0'], ['2', '1'], ['3', '0']], [[1, 1, 0, 15, 0], [1, 2, 0, 17, 0], [1, 3, 0, 17, 0]], {
    phpbb_acl_users: { cols: 'user_id forum_id auth_option_id auth_role_id auth_setting', rows: [[1, 3, 20, 0, 0], [7, 2, 20, 0, 0]] },
  });
  assert.deepEqual(await openBoards(readPhpbb, tables, ['1', '2', '3']), ['2']);
});

// ------------------------------------------------------------------ MyBB

interface MybbBoard { id: string; parent?: string; password?: string; active?: number }
function mybb(boards: MybbBoard[], custom: number[][], guests: [number, number] = [1, 1], more: Tables = {}): Tables {
  return {
    mybb_forumpermissions: { cols: 'fid gid canview canviewthreads canonlyviewownthreads', rows: custom },
    mybb_usergroups: { cols: 'gid canview canviewthreads', rows: [[1, ...guests], [2, 1, 1]] },
    mybb_forums: { cols: 'fid name linkto type pid active password', rows: boards.map((b) => [b.id, `Board ${b.id}`, '', 'f', b.parent ?? '0', b.active ?? 1, b.password ?? '']) },
    mybb_threads: { cols: 'tid fid subject firstpost visible closed sticky', rows: boards.map(({ id }) => [id, id, `title secret${id}.`, id, 1, '', 0]) },
    mybb_users: { cols: 'uid username regdate', rows: boards.map(({ id }) => [`10${id}`, `user${id}`, 1]) },
    mybb_posts: { cols: 'pid tid fid uid username dateline visible message replyto', rows: boards.map(({ id }) => [id, id, id, `10${id}`, '', 5, 1, `secret${id}.`, 0]) },
    ...more,
  };
}

test('MyBB: board rights, inherited rights, passwords and switched-off boards', async () => {
  const boards: MybbBoard[] = [
    { id: '1' }, { id: '2' }, { id: '3', parent: '2' }, { id: '4', parent: '2' }, { id: '5' }, { id: '6' },
    { id: '7', password: 'pw' }, { id: '8', parent: '7' }, { id: '9', active: 0 },
  ];
  const tables = mybb(boards, [
    [2, 1, 0, 0, 0],                  // staff room; 3 inherits it
    [4, 1, 1, 1, 0],                  // opened again, though under 2
    [5, 1, 1, 0, 0], [6, 1, 1, 1, 1], // titles only; own threads only
    [1, 2, 0, 0, 0],                  // another group's row says nothing here
  ]);
  assert.deepEqual(await openBoards(readMybb, tables, boards.map((b) => b.id)), ['1', '4']);
});

test('MyBB: a site closed to guests has no public board, whatever a board says', async () => {
  const tables = mybb([{ id: '1' }, { id: '2' }], [[2, 1, 1, 1, 0]], [0, 1]);
  assert.deepEqual(await openBoards(readMybb, tables, ['1', '2']), []);
});

test('MyBB: "only your own threads" still shows guests the threads guests began', async () => {
  const tables = mybb([{ id: '6' }], [[6, 1, 1, 1, 1]]);
  const withUid = (uids: number[]): Tables => ({
    ...tables,
    mybb_threads: { cols: 'tid fid uid subject firstpost visible closed sticky', rows: uids.map((uid, i) => [60 + i, 6, uid, `title ${i}`, 60 + i, 1, '', 0]) },
    mybb_posts: { cols: 'pid tid fid uid username dateline visible message replyto', rows: uids.map((uid, i) => [60 + i, 60 + i, 6, uid, 'someone', 5, 1, `words ${i}`, 0]) },
  });
  const r = await read(readMybb, withUid([0, 106]));
  assert.deepEqual(r.posts.map((p) => p.sourceId), ['60']);
  assert.ok(!JSON.stringify(r).includes('words 1') && !JSON.stringify(r).includes('title 1'));
});

test('MyBB: a poll in a private board does not make the board or show its question', async () => {
  const r = await read(readMybb, mybb([{ id: '1' }], [[1, 1, 0, 0, 0]], [1, 1], {
    mybb_polls: { cols: 'pid tid question', rows: [[1, 1, 'secret1. poll']] },
  }));
  assert.deepEqual(r.places, []);
  assert.ok(!JSON.stringify(r).includes('secret1.'));
  assert.ok(r.missing.some((m) => m.kind === 'other' && m.reason === 'private_place' && m.sourceId === '1'));
});

// ------------------------------------------------------------------ XenForo

const SITE: Cell[][] = [[1, 0, 'general', 'view', 'allow'], [1, 0, 'general', 'viewNode', 'allow'], [1, 0, 'forum', 'viewOthers', 'allow'], [1, 0, 'forum', 'viewContent', 'allow']];
function xenforo(boards: [string, string][], content: Cell[][], site: Cell[][] = SITE, more: Tables = {}): Tables {
  return {
    xf_permission_entry: { cols: 'user_group_id user_id permission_group_id permission_id permission_value', rows: site },
    xf_permission_entry_content: { cols: 'content_type content_id user_group_id user_id permission_group_id permission_id permission_value', rows: content },
    xf_node: { cols: 'node_id title node_type_id parent_node_id', rows: boards.map(([id, parent]) => [id, `Board ${id}`, 'Forum', parent]) },
    xf_thread: { cols: 'thread_id node_id title first_post_id discussion_state sticky', rows: boards.map(([id]) => [id, id, `title secret${id}.`, id, 'visible', 0]) },
    xf_user: { cols: 'user_id username register_date', rows: boards.map(([id]) => [`10${id}`, `user${id}`, 1]) },
    xf_post: { cols: 'post_id thread_id user_id username post_date message message_state', rows: boards.map(([id]) => [id, id, `10${id}`, '', 5, `secret${id}.`, 'visible']) },
    ...more,
  };
}

test('XenForo: private nodes, Never, and what children inherit', async () => {
  const boards: [string, string][] = [['1', '0'], ['2', '0'], ['3', '2'], ['4', '0'], ['5', '0'], ['6', '0'], ['7', '2'], ['8', '0']];
  const tables = xenforo(boards, [
    ['node', 2, 0, 0, 'general', 'viewNode', 'reset'],          // private node; 3 is under it
    ['node', 2, 3, 0, 'general', 'viewNode', 'content_allow'],  // staff may
    ['node', 4, 1, 0, 'general', 'viewNode', 'deny'],
    ['node', 5, 1, 0, 'forum', 'viewContent', 'deny'],
    ['node', 6, 0, 0, 'general', 'viewNode', 'reset'],          // private, but guests let in
    ['node', 6, 1, 0, 'general', 'viewNode', 'content_allow'],
    ['node', 7, 1, 0, 'general', 'viewNode', 'content_allow'],  // open under a private one
    ['node', 8, 1, 0, 'forum', 'viewOthers', 'reset'],
    ['node', 1, 0, 5, 'general', 'viewNode', 'deny'],           // one member, not guests
    ['category', 1, 1, 0, 'general', 'viewNode', 'deny'],       // something else's id 1
  ]);
  assert.deepEqual(await openBoards(readXenforo, tables, boards.map(([id]) => id)), ['1', '6']);
});

test('XenForo: the address of a moved thread stays with the thread', async () => {
  const r = await read(readXenforo, xenforo([['1', '0'], ['2', '0']], [], SITE, {
    xf_thread_redirect: { cols: 'thread_id target_url redirect_key', rows: [[17, 'x', 'thread-1-3-'], [18, 'x', 'thread-1-2-'], [19, 'x', '']] },
  }));
  assert.deepEqual(r.posts.map((p) => p.sourceTopicAliases), [['17', '18'], undefined]);
});

test('XenForo: a site closed to guests has no public board', async () => {
  assert.deepEqual(await openBoards(readXenforo, xenforo([['1', '0']], [], SITE.slice(1)), ['1']), []);
});

// ------------------------------------------------------------------ Flarum

function flarum(tags: Cell[][], discussionTags: number[][], permissions: Cell[][], ids: readonly string[]): Tables {
  return {
    group_permission: { cols: 'group_id permission', rows: permissions },
    tags: { cols: 'id name parent_id position is_restricted', rows: tags },
    discussion_tag: { cols: 'discussion_id tag_id', rows: discussionTags },
    discussions: { cols: 'id title slug first_post_id is_private is_approved', rows: ids.map((id) => [id, `title secret${id}.`, '', id, 0, 1]) },
    users: { cols: 'id username joined_at', rows: ids.map((id) => [`10${id}`, `user${id}`, '2024-01-01 00:00:00']) },
    posts: { cols: 'id discussion_id user_id number created_at type content is_private is_approved', rows: ids.map((id) => [id, id, `10${id}`, 1, '2024-01-01 00:00:00', 'comment', `<t>secret${id}.</t>`, 0, 1]) },
  };
}
const TAGS: Cell[][] = [[11, 'Open', null, 0, 0], [12, 'Staff', null, 1, 1], [13, 'Staff child', 12, null, 0], [14, 'Guests may', null, 2, 1]];

test('Flarum: every tag must be readable, not just one', async () => {
  const tables = flarum(TAGS, [[1, 11], [2, 12], [3, 11], [3, 12], [4, 13], [5, 14], [6, 99]],
    [[2, 'viewForum'], [2, 'tag14.viewForum'], [3, 'tag12.viewForum']], ['1', '2', '3', '4', '5', '6', '7']);
  assert.deepEqual(await openBoards(readFlarum, tables, ['1', '2', '3', '4', '5', '6', '7']), ['1', '5', '7']);
});

test('Flarum: a site closed to guests keeps only tags opened to them', async () => {
  const tables = flarum(TAGS, [[1, 11], [5, 14]], [[3, 'viewForum'], [2, 'tag14.viewForum']], ['1', '5', '7']);
  assert.deepEqual(await openBoards(readFlarum, tables, ['1', '5', '7']), ['5']);
});

test('Flarum: the version says which permission counts', async () => {
  const ids = ['1', '5'];
  const at = (version: string, permission: string): Tables => ({
    ...flarum(TAGS, [[1, 11], [5, 14]], [[2, 'viewForum'], [2, 'viewDiscussions'], [2, `tag14.${permission}`]], ids),
    settings: { cols: 'key value', rows: [['version', version]] },
  });
  for (const [version, permission, open] of [
    ['0.1.0-beta.13', 'viewForum', ['1']], ['0.1.0-beta.13', 'viewDiscussions', ids], ['1.7.1', 'viewForum', ids], ['v1.0.0', 'viewDiscussions', ['1']],
  ] as const) assert.deepEqual(await openBoards(readFlarum, at(version, permission), ids), open, `${version} ${permission}`);
});

test('Flarum: a blog article nobody approved stays behind', async () => {
  const tables = (enabled: string | null): Tables => ({
    ...flarum(TAGS, [[1, 11], [5, 11]], [[2, 'viewForum']], ['1', '5']),
    blog_meta: { cols: 'id discussion_id is_pending_review', rows: [[1, 1, 0], [2, 5, 1]] },
    ...(enabled === null ? {} : { settings: { cols: 'key value', rows: [['extensions_enabled', enabled]] } }),
  });
  const came = async (enabled: string | null): Promise<string[]> => (await read(readFlarum, tables(enabled))).posts.map((p) => p.sourceId);
  assert.deepEqual(await came('["v17development-blog"]'), ['1']);
  assert.deepEqual(await came(null), ['1']);
  assert.deepEqual(await came('["flarum-tags"]'), ['1', '5']);
});

// ------------------------------------------------------------------ all

const OPEN: [string, Reader, Tables, string][] = [
  ['phpBB', readPhpbb, phpbb([['1', '0']], [[1, 1, 0, 17, 0]]), 'phpbb_acl_groups'],
  ['MyBB', readMybb, mybb([{ id: '1' }], []), 'mybb_usergroups'],
  ['XenForo', readXenforo, xenforo([['1', '0']], []), 'xf_permission_entry_content'],
  ['Flarum', readFlarum, flarum(TAGS, [[1, 11]], [[2, 'viewForum']], ['1']), 'group_permission'],
];

test('a backup without its permission tables is refused, not guessed at', async () => {
  for (const [label, reader, tables, gone] of OPEN) {
    assert.equal((await read(reader, tables)).posts.length, 1, label);
    const without = Object.fromEntries(Object.entries(tables).filter(([name]) => name !== gone));
    await assert.rejects(read(reader, without), new RegExp(`${label} permission tables \\(${gone}\\)`));
  }
});

test('private messages are counted in one line, never read', async () => {
  const pm = { cols: 'id body', rows: [[1, 'secretpm'], [2, 'secretpm'], [3, 'secretpm']] };
  const kinds: [Reader, Tables][] = [
    [readPhpbb, { ...phpbb([['1', '0']], []), phpbb_privmsgs: pm }],
    [readMybb, { ...mybb([{ id: '1' }], []), mybb_privatemessages: pm }],
    [readXenforo, { ...xenforo([['1', '0']], []), xf_conversation_message: pm }],
  ];
  for (const [reader, tables] of kinds) {
    const r = await read(reader, tables);
    assert.deepEqual(r.missing.filter((m) => m.sourceId === 'pm:*'), [
      { kind: 'other', reason: 'private_place', sourceId: 'pm:*', detail: 'private messages: 3' },
    ]);
    assert.ok(!JSON.stringify(r).includes('secretpm'));
  }
});

test('MyBB: Google SEO names come along for open topics only', async () => {
  const r = await read(readMybb, mybb([{ id: '1' }, { id: '2' }], [[2, 1, 0, 0, 0]], [1, 1], {
    mybb_google_seo: { cols: 'rowid idtype id url active', rows: [[1, 4, 1, 'New-name', 1], [2, 4, 1, 'Old-name', null], [3, 3, 1, 'A-board', 1], [4, 4, 2, 'secret2.', 1]] },
  }));
  assert.deepEqual(r.posts.map((p) => p.sourceTopicAliases), [['path:Thread-New-name', 'path:Thread-Old-name']]);
  assert.ok(!JSON.stringify(r).includes('secret2.'));
});

test('MyBB: a category opens no topics, and a closed parent keeps its name', async () => {
  const tables = mybb([{ id: '1' }, { id: '2' }, { id: '3', parent: '2' }], [[2, 1, 0, 0, 0], [3, 1, 1, 1, 0]]);
  const forums = tables.mybb_forums;
  assert.ok(forums);
  forums.rows = forums.rows.map((row) => (row[0] === '1' ? row.map((v, i) => (i === 3 ? 'c' : v)) : row));
  const r = await read(readMybb, tables);
  assert.deepEqual(r.posts.map((p) => p.sourceId), ['3']);
  assert.ok(r.missing.some((m) => m.sourceId === '1' && m.reason === 'private_place'));
  assert.ok(!JSON.stringify([r.places, r.posts]).includes('Board 2'));
});

test('MyBB: Google SEO names survive a topic whose first post is gone', async () => {
  const tables = mybb([{ id: '1' }], [], [1, 1], { mybb_google_seo: { cols: 'rowid idtype id url active', rows: [[1, 4, 1, 'A-name', 1]] } });
  const threads = tables.mybb_threads;
  assert.ok(threads);
  threads.rows = [['1', '1', 'title', 99, 1, '', 0]];
  const r = await read(readMybb, tables);
  assert.deepEqual(r.posts.map((p) => p.sourceTopicAliases), [['path:Thread-A-name']]);
});

test('MyBB: Google SEO addresses follow the shape the owner set', async () => {
  const shaped = async (settings: Cell[][]): Promise<string[] | undefined> => (await read(readMybb, mybb([{ id: '1' }], [], [1, 1], {
    mybb_google_seo: { cols: 'rowid idtype id url active', rows: [[1, 4, 1, 'Boletes/First_find$&', 1]] },
    mybb_settings: { cols: 'name value', rows: settings },
  }))).posts[0]?.sourceTopicAliases;
  assert.deepEqual(await shaped([['google_seo_url_threads', 'topic/{url}/']]), ['path:topic/Boletes/First_find$&']);
  assert.deepEqual(await shaped([['google_seo_url_threads', 'topic/{url}/'], ['google_seo_url_lowercase', '1']]), ['path:topic/boletes/first_find$&']);
  assert.deepEqual(await shaped([['google_seo_url_threads', 'broken']]), ['path:Thread-Boletes/First_find$&']);
});

test('phpBB: a code this board closes to visitors is cut there only', async () => {
  // Board 1 lets visitors see [note], board 2 doesn't.
  const base = phpbb([['1', '0'], ['2', '0']], [[1, 1, 0, 17, 0], [1, 2, 0, 17, 0], [1, 1, 900, 0, 1]]);
  const posts = base.phpbb_posts;
  const options = base.phpbb_acl_options;
  assert.ok(posts && options);
  const textAt = posts.cols.split(' ').indexOf('post_text');
  posts.rows = posts.rows.map((row) => row.map((v, i) => (i === textAt ? '<r>a <NOTE><s>[note]</s>members<e>[/note]</e></NOTE></r>' : v)));
  options.rows.push(options.cols.split(' ').map((c) => (c === 'auth_option_id' ? 900 : c === 'auth_option' ? 'f_bbcode_permission_3_post_view' : 0)));
  const rights = { cols: 'permission_id bbcode_tag permission_mode', rows: [[3, 'note', 'post_view']] as Cell[][] };
  const seen = async (active: number): Promise<boolean[]> => (await read(readPhpbb, {
    ...base, phpbb_bbcode_permissions: rights, phpbb_ext: { cols: 'ext_name ext_active', rows: [['kasimi/bbcodepermissions', active]] },
  })).posts.map((p) => p.body.includes('members'));
  assert.deepEqual(await seen(1), [true, false]);
  assert.deepEqual(await seen(0), [true, true]);
});

// ------------------------------------------------------------------ add-ons nobody here has read

/** Six open topics with one post each; an add-on's tables on top. */
const SIX = ['1', '2', '3', '4', '5', '6'];
const ADDON_KINDS: [string, Reader, Tables, { prefix: string; topic: string; post: string }][] = [
  ['phpBB', readPhpbb, phpbb(SIX.map((id) => [id, '0']), SIX.map((id) => [1, Number(id), 0, 17, 0])), { prefix: 'phpbb_', topic: 'topic_id', post: 'post_id' }],
  ['MyBB', readMybb, mybb(SIX.map((id) => ({ id })), []), { prefix: 'mybb_', topic: 'tid', post: 'pid' }],
  ['XenForo', readXenforo, xenforo(SIX.map((id) => [id, '0']), []), { prefix: 'xf_', topic: 'thread_id', post: 'post_id' }],
  ['Flarum', readFlarum, flarum(TAGS, SIX.map((id) => [Number(id), 11]), [[2, 'viewForum']], SIX), { prefix: '', topic: 'discussion_id', post: 'post_id' }],
];

test('an unknown add-on that says private, pending or not approved keeps the item back', async () => {
  for (const [label, reader, tables, { prefix, topic, post }] of ADDON_KINDS) {
    const r = await read(reader, {
      ...tables,
      [`${prefix}zz_vault`]: { cols: `id ${topic} is_private`, rows: [[1, 1, 1], [2, 2, 0]] },
      [`${prefix}zz_queue`]: { cols: `id ${topic} ${post} approved`, rows: [[1, 6, 3, 0], [2, 6, 2, 1]] },
      [`${prefix}zz_field`]: { cols: `${post} field_id field_value`, rows: [[4, 'staff_hidden', '1'], [5, 'colour', '1'], [6, 'private_note', '0']] },
      // The row about the add-on itself was thrown away, not the post.
      [`${prefix}zz_party`]: { cols: `${post} deleted_at`, rows: [[2, '2024-01-01 00:00:00']] },
    });
    assert.deepEqual(r.posts.map((p) => p.sourceId).sort(), ['2', '5', '6'], label);
    assert.deepEqual(r.missing.filter((m) => m.kind === 'post').map((m) => m.sourceId).sort(), ['1', '3', '4'], `${label}: listed`);
    for (const id of ['1', '3', '4']) assert.ok(!JSON.stringify(r.posts).includes(`"secret${id}.`), `${label}: words of ${id}`);
  }
});

test('an add-on column on the topic or post itself counts the same', async () => {
  const own: Record<string, [string, string]> = {
    phpBB: ['phpbb_topics', 'phpbb_posts'], MyBB: ['mybb_threads', 'mybb_posts'], XenForo: ['xf_thread', 'xf_post'], Flarum: ['discussions', 'posts'],
  };
  for (const [label, reader, tables] of ADDON_KINDS) {
    const [topics, posts] = own[label] ?? ['', ''];
    const flag = (name: string, column: string, id: string) => {
      const t = tables[name] ?? { cols: '', rows: [] };
      return { [name]: { cols: `${t.cols} ${column}`, rows: t.rows.map((row) => [...row, String(row[0]) === id ? 1 : 0]) } };
    };
    const r = await read(reader, { ...tables, ...flag(topics, 'zz_members_only', '1'), ...flag(posts, 'zz_is_secret', '3') });
    assert.deepEqual(r.posts.map((p) => p.sourceId).sort(), ['2', '4', '5', '6'], label);
  }
});

test('XenForo: add-ons that point at content by its type', async () => {
  const r = await read(readXenforo, {
    ...xenforo(SIX.map((id) => [id, '0']), []),
    xf_zz_lock: { cols: 'content_type content_id is_hidden', rows: [['thread', 1, 1], ['post', 3, 1], ['media', 5, 1], ['post', 2, 0]] },
  });
  assert.deepEqual(r.posts.map((p) => p.sourceId).sort(), ['2', '4', '5', '6']);
});

test('the net only listens to tables of the forum being read', async () => {
  const r = await read(readPhpbb, { ...phpbb(SIX.map((id) => [id, '0']), SIX.map((id) => [1, Number(id), 0, 17, 0])), old_zz_vault: { cols: 'topic_id is_private', rows: [[1, 1]] } });
  assert.equal(r.posts.length, 6);
});
