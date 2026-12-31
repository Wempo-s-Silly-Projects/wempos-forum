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

// One small made-up forum per program and version, for import-columns.test.js.
// Every column that keeps something from visitors keeps back at least one post
// here. The text of post N is "mkNmk", so a leak is easy to spot; a hidden
// file is called "mkfNmk.png".
//
// { name, source, read, tables: { table: ["columns", [values], ...] },
//   open: the numbers a visitor could read,
//   nullIsAnAnswer: { "table.column": why NULL there really means "open" } }
import { readBbpress } from "../../../public/js/import-readers/bbpress.js";
import { readBurningboard } from "../../../public/js/import-readers/burningboard.js";
import { readDiscourse } from "../../../public/js/import-readers/discourse.js";
import { readFlarum } from "../../../public/js/import-readers/flarum.js";
import { readInvision } from "../../../public/js/import-readers/invision.js";
import { readMybb } from "../../../public/js/import-readers/mybb.js";
import { readPhpbb } from "../../../public/js/import-readers/phpbb.js";
import { readSmf } from "../../../public/js/import-readers/smf.js";
import { readVanilla } from "../../../public/js/import-readers/vanilla.js";
import { readVbulletin } from "../../../public/js/import-readers/vbulletin.js";
import { readXenforo } from "../../../public/js/import-readers/xenforo.js";

const mk = (id) => `mk${id}mk`;
const NOT_SET = "not set: the row says nothing is wrong with the post";

// ------------------------------------------------------------------- phpBB

const PHPBB_RIGHTS = {
  phpbb_acl_options: ["auth_option_id auth_option", [1, "f_read"], [2, "f_list"], [3, "f_bbcode_permission_1_post_view"]],
  phpbb_acl_roles_data: ["role_id auth_option_id auth_setting", [20, 1, 0], [21, 1, 1]],
  // 1 guests, 5 a group that shuts, 7 still waits to be let in, 8 led by the guest account.
  phpbb_acl_groups: ["group_id forum_id auth_option_id auth_role_id auth_setting",
    [1, 2, 1, 0, 1], [1, 3, 1, 0, 1], [5, 3, 1, 0, 0], [7, 4, 1, 0, 1], [8, 5, 1, 0, 1], [1, 6, 1, 0, 1], [1, 7, 1, 20, 1], [1, 8, 1, 0, 0], [6, 9, 1, 0, 1], [1, 10, 1, 0, 1]],
  phpbb_acl_users: ["user_id forum_id auth_option_id auth_role_id auth_setting", [1, 6, 1, 0, 0], [2, 8, 1, 0, 1]],
  phpbb_user_group: ["group_id user_id user_pending group_leader", [1, 1, 0, 0], [5, 1, 0, 0], [7, 1, 1, 0], [8, 1, 0, 1], [6, 2, 0, 0]],
  phpbb_groups: ["group_id group_skip_auth", [1, 0], [5, 0], [7, 0], [8, 1], [6, 0]],
  phpbb_ext: ["ext_name ext_active", ["kasimi/bbcodepermissions", 1]],
  phpbb_bbcode_permissions: ["permission_id bbcode_tag permission_mode", [1, "staff", "post_view"]],
  phpbb_bbcodes: ["bbcode_id bbcode_tag bbcode_match bbcode_tpl", [13, "staff", "[staff]{TEXT}[/staff]", "<div>{TEXT}</div>"]],
};
const PHPBB_FORUMS = ["forum_id parent_id forum_name forum_password forum_type forum_status", [1, 0, "Main", "", 0, 0],
  ...[2, 3, 4, 5, 6, 7, 8, 9].map((id) => [id, 1, `Forum ${id}`, "", 1, 0]), [10, 1, "Locked", "secret", 1, 0]];

const phpbb = (name, topicColumn, postColumn, states) => ({
  name, source: "phpbb", read: readPhpbb, open: [100, 101],
  tables: {
    ...PHPBB_RIGHTS, phpbb_forums: PHPBB_FORUMS,
    phpbb_topics: [`topic_id forum_id topic_title topic_first_post_id ${topicColumn} topic_type topic_status`, [10, 2, "Hi", 100, 1, 0, 0],
      ...states.map((state, i) => [20 + i, 2, "Kept", 200 + i, state, 0, 0]), ...[3, 4, 5, 6, 7, 8, 9, 10].map((f) => [30 + f, f, "In", 300 + f, 1, 0, 0])],
    phpbb_posts: [`post_id topic_id poster_id post_username post_time bbcode_uid post_text ${postColumn}`, [100, 10, 2, "", 5, "ab", `${mk(100)} [staff:ab]${mk(109)}[/staff:ab]`, 1], [101, 10, 2, "", 6, "ab", mk(101), 1],
      ...states.flatMap((state, i) => [[110 + i, 10, 2, "", 7, "ab", mk(110 + i), state], [200 + i, 20 + i, 2, "", 8, "ab", mk(200 + i), 1]]),
      ...[3, 4, 5, 6, 7, 8, 9, 10].map((f) => [300 + f, 30 + f, 2, "", 9, "ab", mk(300 + f), 1])],
    phpbb_users: ["user_id username user_regdate user_type user_new", [1, "Anonymous", 0, 2, 0], [2, "Ann", 1, 0, 0]],
  },
});

// ----------------------------------------------------------------- XenForo

const xenforo = {
  name: "XenForo 2", source: "xenforo", read: readXenforo, open: [100, 101],
  tables: {
    xf_permission_entry: ["user_group_id user_id permission_group_id permission_id permission_value",
      ...["view", "viewNode"].map((right) => [1, 0, "general", right, "allow"]), ...["viewOthers", "viewContent"].map((right) => [1, 0, "forum", right, "allow"])],
    xf_permission_entry_content: ["content_type content_id user_group_id user_id permission_group_id permission_id permission_value",
      ["node", 3, 0, 0, "general", "viewNode", "reset"], ["node", 3, 0, 5, "general", "viewNode", "content_allow"], ["node", 3, 2, 0, "general", "viewNode", "content_allow"],
      ["resource", 3, 1, 0, "general", "viewNode", "content_allow"], ["node", 5, 1, 0, "forum", "viewContent", "deny"], ["node", 6, 1, 0, "forum", "viewOthers", "reset"]],
    xf_node: ["node_id parent_node_id title node_type_id", [1, 0, "Main", "Category"], [2, 1, "Talk", "Forum"], [3, 1, "Staff", "Forum"], [4, 3, "Under staff", "Forum"], [5, 1, "Titles", "Forum"], [6, 1, "Own", "Forum"]],
    xf_thread: ["thread_id node_id title first_post_id sticky discussion_open discussion_state discussion_type", [10, 2, "Hi", 100, 0, 1, "visible", ""], [20, 2, "Waits", 200, 0, 1, "moderated", ""],
      [21, 2, "Bin", 201, 0, 1, "deleted", ""], ...[3, 4, 5, 6].map((f) => [30 + f, f, "In", 300 + f, 0, 1, "visible", ""])],
    xf_post: ["post_id thread_id user_id username post_date message message_state", [100, 10, 2, "Ann", 5, mk(100), "visible"], [101, 10, 2, "Ann", 6, mk(101), "visible"], [110, 10, 2, "Ann", 7, mk(110), "moderated"],
      [111, 10, 2, "Ann", 8, mk(111), "deleted"], [200, 20, 2, "Ann", 9, mk(200), "visible"], [201, 21, 2, "Ann", 9, mk(201), "visible"], ...[3, 4, 5, 6].map((f) => [300 + f, 30 + f, 2, "Ann", 9, mk(300 + f), "visible"])],
    xf_user: ["user_id username register_date", [2, "Ann", 1]],
    xf_addon: ["addon_id title active", ["XF", "XenForo", 1]],
  },
};

// -------------------------------------------------------------------- MyBB

const mybb = (name, ownThreads) => {
  const own = ownThreads ? " canonlyviewownthreads" : "";
  const add = (value) => (ownThreads ? [value] : []);
  const boards = [3, 4, 5, 6, 7, 8, ...(ownThreads ? [9] : [])];
  return {
    name, source: "mybb", read: readMybb, open: [100, 101],
    tables: {
      mybb_usergroups: [`gid title canview canviewthreads${ownThreads ? " canundovotes" : ""}`, [1, "Guests", 1, 1, ...add(0)], [2, "Members", 1, 1, ...add(1)]],
      mybb_forumpermissions: [`pid fid gid canview canviewthreads${own}`, [1, 3, 1, 0, 1, ...add(0)], [2, 4, 1, 1, 0, ...add(0)], [3, 2, 2, 0, 0, ...add(0)], [4, 1, 1, 1, 1, ...add(0)], ...(ownThreads ? [[5, 9, 1, 1, 1, 1]] : [])],
      mybb_forums: ["fid name pid type password active open allowhtml linkto", [1, "Main", 0, "c", "", 1, 1, 0, ""], [2, "Talk", 1, "f", "", 1, 1, 0, ""], [3, "Staff", 1, "f", "", 1, 1, 0, ""], [4, "Titles", 1, "f", "", 1, 1, 0, ""],
        [5, "Locked", 1, "f", "secret", 1, 1, 0, ""], [6, "Off", 1, "f", "", 0, 1, 0, ""], [7, "Under staff", 3, "f", "", 1, 1, 0, ""], [8, "Under locked", 5, "f", "", 1, 1, 0, ""], [9, "Own", 1, "f", "", 1, 1, 0, ""]],
      mybb_threads: ["tid fid subject firstpost sticky closed visible uid", [10, 2, "Hi", 100, 0, "", 1, 2], [20, 2, "Waits", 200, 0, "", 0, 2], [21, 2, "Bin", 201, 0, "", -1, 2], ...boards.map((f) => [30 + f, f, "In", 300 + f, 0, "", 1, 2])],
      mybb_posts: ["pid tid uid username dateline message visible replyto", [100, 10, 2, "Ann", 5, mk(100), 1, 0], [101, 10, 2, "Ann", 6, mk(101), 1, 0], [110, 10, 2, "Ann", 7, mk(110), 0, 0], [111, 10, 2, "Ann", 8, mk(111), -1, 0],
        [200, 20, 2, "Ann", 9, mk(200), 1, 0], [201, 21, 2, "Ann", 9, mk(201), 1, 0], ...boards.map((f) => [300 + f, 30 + f, 2, "Ann", 9, mk(300 + f), 1, 0])],
      mybb_attachments: ["aid pid filename filetype filesize visible", [1, 100, "cat.png", "image/png", 5, 1], [2, 100, "mkf2mk.png", "image/png", 5, 0]],
      mybb_users: ["uid username regdate usergroup", [2, "Ann", 1, 2]],
      mybb_datacache: ["title cache", ["plugins", "a:0:{}"]],
    },
  };
};

// ------------------------------------------------------------------ Flarum

const flarum = {
  name: "Flarum 1", source: "flarum", read: readFlarum, open: [100, 101],
  nullIsAnAnswer: { "tags.parent_id": "a tag of its own", "discussions.hidden_at": NOT_SET, "posts.hidden_at": NOT_SET },
  tables: {
    group_permission: ["group_id permission", [2, "viewForum"], [3, "tag2.viewForum"]],
    tags: ["id name position parent_id is_restricted", [1, "Talk", 0, null, 0], [2, "Staff", 1, null, 1], [3, "Under staff", 0, 2, 0]],
    discussion_tag: ["discussion_id tag_id", [10, 1], [20, 1], [21, 1], [22, 1], [32, 2], [33, 3], [34, 1], [34, 2]],
    discussions: ["id title slug first_post_id hidden_at is_private is_approved is_sticky is_locked", [10, "Hi", "hi", 100, null, 0, 1, 0, 0], [20, "Bin", "b", 200, "2020-01-01 00:00:00", 0, 1, 0, 0], [21, "Byobu", "c", 201, null, 1, 1, 0, 0],
      [22, "Waits", "d", 202, null, 0, 0, 0, 0], [32, "In", "e", 302, null, 0, 1, 0, 0], [33, "In", "f", 303, null, 0, 1, 0, 0], [34, "Both", "g", 304, null, 0, 1, 0, 0]],
    posts: ["id discussion_id number user_id created_at type content hidden_at is_private is_approved", ...[[100, 10], [101, 10], [200, 20], [201, 21], [202, 22], [302, 32], [303, 33], [304, 34]].map(([id, d]) => [id, d, id, 2, "2020-01-01 00:00:00", "comment", `<t>${mk(id)}</t>`, null, 0, 1]),
      [110, 10, 3, 2, "2020-01-01 00:00:00", "comment", `<t>${mk(110)}</t>`, "2020-01-02 00:00:00", 0, 1], [111, 10, 4, 2, "2020-01-01 00:00:00", "comment", `<t>${mk(111)}</t>`, null, 1, 1], [112, 10, 5, 2, "2020-01-01 00:00:00", "comment", `<t>${mk(112)}</t>`, null, 0, 0]],
    settings: ["key value", ["version", "1.8.0"], ["extensions_enabled", '["flarum-tags","flarum-approval"]']],
    users: ["id username joined_at", [2, "ann", "2020-01-01 00:00:00"]],
  },
};

// --------------------------------------------------------------- Discourse

const discourse = {
  name: "Discourse", source: "discourse", read: readDiscourse, isPostgres: true, open: [100, 101],
  nullIsAnAnswer: {
    "categories.parent_category_id": "a category of its own", "topics.deleted_at": NOT_SET, "posts.deleted_at": NOT_SET,
  },
  tables: {
    site_settings: ["id name value", [1, "title", "Forum"], [2, "login_required", "f"]],
    categories: ["id name parent_category_id read_restricted", [1, "Talk", null, "f"], [2, "Staff", null, "t"], [3, "Under staff", 2, "f"]],
    topics: ["id title slug category_id archetype visible deleted_at pinned_at closed archived", [10, "Hi", "hi", 1, "regular", "t", null, null, "f", "f"], [20, "Bin", "b", 1, "regular", "t", "2020-01-01 00:00:00", null, "f", "f"], [21, "Unlisted", "c", 1, "regular", "f", null, null, "f", "f"],
      [22, "Private", "d", null, "private_message", "t", null, null, "f", "f"], [32, "In", "e", 2, "regular", "t", null, null, "f", "f"], [33, "In", "f", 3, "regular", "t", null, null, "f", "f"]],
    posts: ["id user_id topic_id post_number raw created_at updated_at deleted_at hidden post_type reply_to_post_number cook_method", ...[[100, 10, 1], [101, 10, 2], [200, 20, 1], [201, 21, 1], [202, 22, 1], [302, 32, 1], [303, 33, 1]].map(([id, t, n]) => [id, 2, t, n, mk(id), "2020-01-01 00:00:00", "2020-01-01 00:00:00", null, "f", 1, null, 1]),
      [110, 2, 10, 3, mk(110), "2020-01-01 00:00:00", "2020-01-01 00:00:00", "2020-01-02 00:00:00", "f", 1, null, 1], [111, 2, 10, 4, mk(111), "2020-01-01 00:00:00", "2020-01-01 00:00:00", null, "t", 1, null, 1], [112, 2, 10, 5, mk(112), "2020-01-01 00:00:00", "2020-01-01 00:00:00", null, "f", 4, null, 1]],
    users: ["id username name created_at", [2, "ann", "Ann", "2020-01-01 00:00:00"]],
  },
};
/** The same forum, but only for members. */
const discourseForMembers = {
  ...discourse, name: "Discourse for members", open: [], tables: { ...discourse.tables, site_settings: ["id name value", [1, "title", "Forum"], [2, "login_required", "t"]] },
};

// --------------------------------------------------------------- Invision

const ipbList = (values) => `a:${Object.keys(values).length}:{${Object.entries(values).map(([k, v]) => `s:${k.length}:"${k}";s:${v.length}:"${v}";`).join("")}}`;
const INVISION_BOARDS = [3, 4, 5, 6, 7, 8];
const invisionTables = (names, { topicTimes, postTimes, forumRights }) => ({
  [names.forums]: [`id name parent_id sub_can_post redirect_on password password_override can_view_others min_posts_view${forumRights ? " permission_array" : ""}`,
    ...[[1, "Main", -1, 0, 0, "", "", 1, 0], [2, "Talk", 1, 1, 0, "", "", 1, 0], [3, "Staff", 1, 1, 0, "", "", 1, 0], [4, "Titles", 1, 1, 0, "", "", 1, 0], [5, "Locked", 1, 1, 0, "secret", "", 1, 0], [6, "Own", 1, 1, 0, "", "", 0, 0],
      [7, "Later", 1, 1, 0, "", "", 1, 5], [8, "Under staff", 3, 1, 0, "", "", 1, 0]].map((row) => (forumRights ? [...row, forumRights(row[0])] : row))],
  [names.topics]: [`tid title state poll_state moved_to forum_id approved pinned topic_firstpost title_seo${topicTimes ? " tdelete_time topic_archive_status" : ""}`,
    ...[[10, "Hi", 2, 1, 100], [20, "Waits", 2, 0, 200], [21, "Hidden", 2, -1, 201], ...(topicTimes ? [[22, "Bin", 2, 1, 202, 5]] : []), ...INVISION_BOARDS.map((f) => [30 + f, "In", f, 1, 300 + f])]
      .map(([id, title, board, approved, first, bin = 0]) => [id, title, "open", "0", null, board, approved, 0, first, "t", ...(topicTimes ? [bin, 0] : [])])],
  [names.posts]: [`pid topic_id author_id author_name post_date edit_time post new_topic queued${postTimes ? " pdelete_time" : ""}`,
    ...[[100, 10], [101, 10], [110, 10, 1], [111, 10, 2], ...(postTimes ? [[112, 10, 0, 5]] : []), ...(topicTimes ? [[202, 22]] : []), [200, 20], [201, 21], ...INVISION_BOARDS.map((f) => [300 + f, 30 + f])]
      .map(([id, topic, queued = 0, bin = 0]) => [id, topic, 5, "Ann", 100 + id, 0, `<p>${mk(id)}</p>`, id >= 200 || id === 100 ? 1 : 0, queued, ...(postTimes ? [bin] : [])])],
});
const INVISION_WHY = { password: "no password (the column's own default)" };

const invision2 = {
  name: "Invision Power Board 2", source: "invision", read: readInvision, open: [100, 101], nullIsAnAnswer: { "ibf_forums.password": INVISION_WHY.password },
  tables: {
    ibf_groups: ["g_id g_view_board g_perm_id g_other_topics", [2, 1, "2", 1], [3, 1, "3", 1]],
    ...invisionTables({ forums: "ibf_forums", topics: "ibf_topics", posts: "ibf_posts" }, {
      forumRights: (id) => ipbList({ start_perms: "3", show_perms: id === 3 ? "3" : "*", read_perms: id === 4 ? "3" : "*", download_perms: "*" }),
    }),
    ibf_members: ["id name members_display_name joined", [5, "ann", "Ann", 1]],
  },
};
const invision3 = {
  name: "Invision Power Board 3", source: "invision", read: readInvision, open: [100, 101], nullIsAnAnswer: { "ibf_forums.password": INVISION_WHY.password },
  tables: {
    ibf_groups: ["g_id g_view_board g_perm_id g_other_topics", [2, 1, "2", 1], [3, 1, "3", 1]],
    ibf_permission_index: ["app perm_type perm_type_id perm_view perm_2 perm_6", ...[1, 2, 5, 6, 7, 8].map((id) => ["forums", "forum", id, "*", "*", "*"]), ["forums", "forum", 3, ",3,", "*", "*"], ["forums", "forum", 4, "*", ",3,", "*"],
      ["gallery", "forum", 3, "*", "*", "*"], ["forums", "blog", 4, "*", "*", "*"]],
    ...invisionTables({ forums: "ibf_forums", topics: "ibf_topics", posts: "ibf_posts" }, { topicTimes: true, postTimes: true }),
    ibf_forums_archive_posts: ["archive_id archive_topic_id archive_author_id archive_author_name archive_content archive_content_date archive_queued", [150, 10, 5, "Ann", mk(150), 5, 1]],
    ibf_members: ["member_id name members_display_name joined", [5, "ann", "Ann", 1]],
    ibf_core_applications: ["app_id app_directory app_title app_enabled", [1, "core", "System", 1], [2, "forums", "Forums", 1]],
    ibf_core_hooks: ["hook_id hook_enabled hook_name hook_key", [1, 0, "Off", "off"]],
    ibf_core_sys_conf_settings: ["conf_key conf_value conf_default", ["force_login", "", "0"]],
  },
};
const invision4 = {
  name: "Invision Community 4", source: "invision", read: readInvision, open: [100, 101], nullIsAnAnswer: { "forums_forums.password": INVISION_WHY.password },
  tables: {
    core_groups: ["g_id g_view_board g_other_topics", [2, 1, 1], [3, 1, 1]],
    core_permission_index: ["app perm_type perm_type_id perm_view perm_2 perm_6", ...[1, 2, 5, 6, 7, 8].map((id) => ["forums", "forum", id, "*", "*", "*"]), ["forums", "forum", 3, "3", "*", "*"], ["forums", "forum", 4, "*", "3", "*"]],
    ...invisionTables({ forums: "forums_forums", topics: "forums_topics", posts: "forums_posts" }, { topicTimes: false, postTimes: true }),
    core_members: ["member_id name joined", [5, "Ann", 1]],
    core_applications: ["app_id app_directory app_enabled app_version", [1, "core", 1, "4.7.1"], [2, "forums", 1, "4.7.1"]],
  },
};
/** The forums app closed to visitors, in its module's row. */
const invisionShut = {
  ...invision4, name: "Invision Community 4, app shut", open: [],
  tables: {
    ...invision4.tables,
    core_permission_index: [...invision4.tables.core_permission_index, ["core", "module", 9, "3", "", ""]],
    core_modules: ["sys_module_id sys_module_application sys_module_key sys_module_area", [9, "forums", "forums", "front"]],
  },
};

// --------------------------------------------------------------------- SMF

const smf = (name, version) => {
  const isOld = version === "1.1";
  const is21 = version.startsWith("2.1");
  const boards = [3, 4, 9, ...(is21 ? [5] : [])];
  const state = isOld ? "" : " approved";
  const add = (value) => (isOld ? [] : [value]);
  const kept = isOld ? [] : [[20, 1, 200, 0]];
  const c = isOld
    ? { board: "ID_BOARD ID_CAT memberGroups name", topic: "ID_TOPIC ID_BOARD ID_FIRST_MSG isSticky locked numReplies ID_POLL", post: "ID_MSG ID_TOPIC posterTime ID_MEMBER subject posterName body icon", member: "ID_MEMBER memberName realName dateRegistered passwd passwordSalt",
      right: "ID_GROUP ID_BOARD permission addDeny", file: "ID_ATTACH ID_MSG attachmentType filename size" }
    : { board: `id_board id_cat member_groups name id_profile redirect${is21 ? " deny_member_groups" : ""}`, topic: `id_topic id_board id_first_msg is_sticky locked num_replies id_poll${is21 ? " id_redirect_topic" : ""}`, post: "id_msg id_topic poster_time id_member subject poster_name body icon",
      member: "id_member member_name real_name date_registered passwd password_salt", right: "id_group id_profile permission add_deny", file: "id_attach id_msg attachment_type filename size mime_type" };
  const board = (id, groups, title, denied = "") => [id, 1, groups, title, ...(isOld ? [] : [1, ""]), ...(is21 ? [denied] : [])];
  return {
    name, source: "smf", read: readSmf, open: [100, 101],
    tables: {
      smf_settings: ["variable value", ["smfVersion", version], ["allow_guestAccess", "1"], ["recycle_board", "9"], ["deny_boards_access", "1"], ["attachmentEnable", "1"]],
      smf_boards: [c.board, board(1, "-1,0", "Talk"), board(3, "0,2", "Staff"), board(4, "", "Admins"), board(9, "-1,0", "Bin"), ...(is21 ? [board(5, "-1,0", "Denied", "-1")] : [])],
      smf_board_permissions: [c.right, [-1, isOld ? 0 : 1, "view_attachments", 1]],
      smf_topics: [`${c.topic}${state}`, ...[[10, 1, 100, 1], ...kept, ...boards.map((b) => [30 + b, b, 300 + b, 1])].map(([id, b, first, ok]) => [id, b, first, 0, 0, 1, 0, ...(is21 ? [0] : []), ...add(ok)])],
      smf_messages: [`${c.post}${state}`, ...[[100, 10], [101, 10], ...(isOld ? [] : [[110, 10, 0], [200, 20]]), ...boards.map((b) => [300 + b, 30 + b])].map(([id, topic, ok = 1]) => [id, topic, 1000 + id, 2, "Hi", "ann", mk(id), "xx", ...add(ok)])],
      smf_attachments: [`${c.file}${state}`, [1, 100, 0, "cat.png", 5, ...(isOld ? [] : ["image/png"]), ...add(1)], ...(isOld ? [] : [[2, 100, 0, "mkf2mk.png", 5, "image/png", 0]])],
      smf_members: [c.member, [2, "ann", "Ann", 1, "", ""]],
      smf_log_packages: ["id_install package_id name install_state", [1, "x", "Off", 0]],
    },
  };
};

// ----------------------------------------------------------------- Vanilla

const vanilla = (name, isTyped) => ({
  name, source: "vanilla", read: readVanilla, open: [100, 101],
  nullIsAnAnswer: { "GDN_Discussion.GroupID": "in no group (the column's own default)", "GDN_Comment.DateDeleted": NOT_SET },
  // The start of topic N is post "d-N": its marker has the number + 1000.
  tables: {
    GDN_Category: ["CategoryID ParentCategoryID Name PermissionCategoryID", [-1, null, "Root", -1], [2, -1, "Talk", -1], [3, -1, "Staff", 3], [4, 3, "Under staff", 3], [6, -1, "Half switched", -1]],
    GDN_Permission: ["RoleID JunctionTable JunctionColumn JunctionID Vanilla.Discussions.View", [2, "Category", "PermissionCategoryID", -1, 1], [8, "Category", "PermissionCategoryID", 3, 1], [2, "Category", "PermissionCategoryID", 3, 0], [2, "Category", "PermissionCategoryID", 6, 0],
      [2, "Page", "PageID", 3, 1]],
    ...(isTyped ? { GDN_Group: ["GroupID Name Privacy", [9, "Club", "Private"]] } : {}),
    GDN_Role: isTyped ? ["RoleID Name Type PersonalInfo", [2, "Guest", "guest", 0], [8, "Member", "member", 0]] : ["RoleID Name", [2, "Guest"], [8, "Member"]],
    GDN_Discussion: [`DiscussionID Type CategoryID InsertUserID Name Body Format Closed Announce DateInserted${isTyped ? " GroupID" : ""}`,
      ...[[10, 2], [33, 3], [34, 4], [36, 6], ...(isTyped ? [[20, 2, 9]] : [])]
        .map(([id, cat, group = null]) => [id, null, cat, 2, "T", id === 10 ? mk(100) : mk(1000 + id), "Html", 0, 0, "2020-01-01 00:00:00", ...(isTyped ? [group] : [])])],
    GDN_Comment: [`CommentID DiscussionID InsertUserID Body Format DateInserted DateDeleted`,
      ...[[101, 10], [333, 33], [334, 34], [336, 36], [110, 10, "2020-01-01 00:00:00"], ...(isTyped ? [[220, 20]] : [])].map(([id, d, gone = null]) => [id, d, 2, mk(id), "Html", "2020-01-01 00:00:00", gone])],
    GDN_User: ["UserID Name Password HashMethod Admin Deleted DateInserted", [2, "Ann", "", "", 0, 0, "2020-01-01 00:00:00"]],
    GDN_UserRole: ["UserID RoleID", [0, 2], [2, 8]],
  },
});

// ----------------------------------------------------------------- bbPress

const wp = (id, type, parent, status = "publish", password = "") => [id, 2, "2020-01-01 00:00:00", mk(id), "T", status, password, `n${id}`, parent, "https://old.example/x", type];
const bbpress2 = {
  name: "bbPress 2", source: "bbpress", read: readBbpress, open: [100, 101],
  tables: {
    wp_options: ["option_id option_name option_value", [1, "home", "https://old.example"], [2, "active_plugins", 'a:1:{i:0;s:19:"bbpress/bbpress.php";}'], [3, "blog_public", "1"]],
    wp_postmeta: ["meta_id post_id meta_key meta_value", [1, 102, "_members_only", "1"], [2, 100, "_bbp_reply_count", "3"]],
    wp_posts: ["ID post_author post_date_gmt post_content post_title post_status post_password post_name post_parent guid post_type", wp(1, "page", 0), wp(2, "forum", 0), wp(3, "forum", 0, "private"), wp(4, "forum", 3), wp(5, "forum", 0, "publish", "secret"),
      wp(100, "topic", 2), wp(101, "reply", 100), wp(102, "reply", 100), wp(110, "reply", 100, "spam"), wp(111, "reply", 100, "publish", "secret"), wp(120, "topic", 2, "pending"), wp(121, "reply", 120), wp(122, "topic", 2, "publish", "secret"), wp(123, "reply", 122),
      wp(303, "topic", 3), wp(304, "topic", 4), wp(305, "topic", 5), wp(306, "reply", 303)],
    wp_users: ["ID user_login user_nicename display_name user_registered user_pass", [2, "ann", "ann", "Ann", "2020-01-01 00:00:00", ""]],
  },
};
/** The site was for its members only, and one of a network's that was closed. */
const bbpressShut = {
  ...bbpress2, name: "bbPress 2, members' site", open: [],
  tables: { ...bbpress2.tables, wp_options: [...bbpress2.tables.wp_options.slice(0, 3), [3, "blog_public", "-2"]] },
};
const bbpressNetwork = {
  ...bbpress2, name: "bbPress 2, closed site of a network", open: [],
  tables: {
    ...bbpress2.tables, wp_sitemeta: ["meta_id site_id meta_key meta_value", [1, 1, "active_sitewide_plugins", "a:0:{}"]],
    wp_blogs: ["blog_id site_id archived spam deleted", [1, 1, 1, 0, 0]],
  },
};
const bbpress1 = {
  name: "bbPress 1", source: "bbpress", read: readBbpress, open: [100, 101],
  tables: {
    bb_forums: ["forum_id forum_name forum_parent", [2, "Talk", 0]],
    bb_meta: ["meta_id object_type object_id meta_key meta_value", [1, "bb_option", 0, "uri", "https://old.example"]],
    bb_topics: ["topic_id topic_title topic_slug topic_poster forum_id topic_status topic_open topic_sticky", [10, "Hi", "hi", 2, 2, 0, 1, 0], [20, "Bin", "b", 2, 2, 1, 1, 0], [21, "Lost", "c", 2, 9, 0, 1, 0]],
    bb_posts: ["post_id forum_id topic_id poster_id post_text post_time post_status post_position", ...[[100, 10, 0, 1], [101, 10, 0, 2], [110, 10, 1, 3], [111, 10, 2, 4], [200, 20, 0, 1], [210, 21, 0, 1]].map(([id, topic, state, at]) => [id, 2, topic, 2, mk(id), "2020-01-01 00:00:00", state, at])],
    bb_users: ["ID user_login user_nicename display_name user_registered user_pass", [2, "ann", "ann", "Ann", "2020-01-01 00:00:00", ""]],
  },
};

// --------------------------------------------------------------- vBulletin

const VB_READ = 1 | 2 | 4096 | 524288;
const VB_OPEN = 1 | 2 | 4;
const VB_BOARDS = [3, 4, 6, 8, 9];
/** Member 9 is on the forum-wide ignore list. */
const VB_SETTING = ["varname value", ["languageid", "1"], ["globalignore", "9 12"]];
const VB_PRODUCT = ["productid title active", ["vbulletin", "vBulletin", 0]];

const vbulletin = (name, is4) => ({
  name, source: "vbulletin", read: readVbulletin, open: [100, 101],
  tables: {
    setting: VB_SETTING, product: VB_PRODUCT,
    usergroup: ["usergroupid title forumpermissions", [1, "Guests", VB_READ], [2, "Members", VB_READ]],
    forum: ["forumid title parentid options password link", [1, "Main", -1, 1, "", ""], [2, "Talk", 1, VB_OPEN, "", ""], [3, "Staff", 1, VB_OPEN, "", ""], [4, "Under staff", 3, VB_OPEN, "", ""], [6, "Locked", 1, VB_OPEN, "secret", ""], [8, "Own", 1, VB_OPEN, "", ""],
      [9, "Titles", 1, VB_OPEN, "", ""]],
    forumpermission: ["forumpermissionid forumid usergroupid forumpermissions", [1, 3, 1, 0], [2, 8, 1, VB_READ & ~2], [3, 9, 1, VB_READ & ~524288], [4, 2, 2, 0], [5, 3, 2, VB_READ]],
    thread: ["threadid title firstpostid forumid open pollid postuserid sticky visible", [10, "Hi", 100, 2, 1, 0, 2, 0, 1], [20, "Waits", 200, 2, 1, 0, 2, 0, 0], [21, "Bin", 201, 2, 1, 0, 2, 0, 2], [22, "Old bin", 202, 2, 1, 0, 2, 0, 1], [23, "Ignored", 203, 2, 1, 0, 9, 0, 1],
      ...VB_BOARDS.map((f) => [30 + f, "In", 300 + f, f, 1, 0, 2, 0, 1])],
    post: ["postid threadid parentid username userid dateline pagetext visible", [100, 10, 0, "Ann", 2, 5, mk(100), 1], [101, 10, 100, "Ann", 2, 6, mk(101), 1], [110, 10, 100, "Ann", 2, 7, mk(110), 0], [111, 10, 100, "Ann", 2, 7, mk(111), 2], [112, 10, 100, "Ann", 2, 7, mk(112), 1],
      [113, 10, 100, "Troll", 9, 7, mk(113), 1], [200, 20, 0, "Ann", 2, 7, mk(200), 1], [201, 21, 0, "Ann", 2, 7, mk(201), 1], [202, 22, 0, "Ann", 2, 7, mk(202), 1], [203, 23, 0, "Troll", 9, 7, mk(203), 1], [204, 23, 203, "Ann", 2, 8, mk(204), 1],
      ...VB_BOARDS.map((f) => [300 + f, 30 + f, 0, "Ann", 2, 9, mk(300 + f), 1])],
    deletionlog: ["primaryid type", [112, "post"], [22, "thread"]],
    attachment: is4 ? ["attachmentid contentid contenttypeid filename filesize state", [1, 100, 1, "cat.png", 5, "visible"], [2, 100, 1, "mkf2mk.png", 5, "moderation"]]
      : ["attachmentid postid filename filesize visible", [1, 100, "cat.png", 5, 1], [2, 100, "mkf2mk.png", 5, 0]],
    ...(is4 ? { contenttype: ["contenttypeid class", [1, "Post"], [2, "Thread"]] } : {}),
    user: ["userid username joindate", [2, "Ann", 1], [9, "Troll", 1]],
  },
});

const FORUM_ROOT = "vbulletin-4ecbdf567f2c35.70389590";
/** nodeid, parentid, contenttypeid, and what differs from a public post. */
const vbNode = (id, parent, type, more = {}) => {
  const node = { user: 2, approved: 1, showapproved: 1, showpublished: 1, unpublish: 0, deleter: null, guarded: 0, viewperms: 2, ...more };
  return [id, parent, node.user, "Ann", 1000 + id, type, "T", type === 2 ? 0 : parent < 10 ? id : parent, 1, 0, node.approved, node.showapproved, node.showpublished, node.unpublish, node.deleter, node.guarded, node.viewperms];
};
const VB5_KEPT = [{ approved: 0 }, { showapproved: 0 }, { showpublished: 0 }, { unpublish: 5 }, { deleter: 3 }, { guarded: 1 }, { viewperms: 1 }, { user: 9 }];
const VB5_POSTS = [vbNode(100, 3, 1), vbNode(101, 100, 1), vbNode(102, 3, 3), ...VB5_KEPT.flatMap((why, i) => [vbNode(110 + i, 100, 1, why), vbNode(200 + i, 3, 1, why), vbNode(220 + i, 200 + i, 1)]), vbNode(304, 4, 1), vbNode(305, 5, 1), vbNode(306, 6, 1), vbNode(307, 304, 1)];
const vbulletin5 = {
  name: "vBulletin 5", source: "vbulletin", read: readVbulletin, open: [100, 101],
  nullIsAnAnswer: { "node.unpublishdate": NOT_SET, "node.deleteuserid": NOT_SET },
  tables: {
    setting: VB_SETTING, product: VB_PRODUCT,
    usergroup: ["usergroupid title forumpermissions", [1, "Guests", VB_READ], [2, "Members", VB_READ]],
    permission: ["permissionid nodeid groupid forumpermissions", [1, 2, 1, VB_READ], [2, 4, 1, 0], [3, 4, 2, VB_READ], [4, 6, 1, VB_READ & ~524288]],
    contenttype: ["contenttypeid class", [1, "Text"], [2, "Channel"], [3, "PrivateMessage"]],
    channel: ["nodeid guid options category", [1, "root", VB_OPEN, 0], [2, FORUM_ROOT, VB_OPEN, 1], [3, "a", VB_OPEN, 0], [4, "b", VB_OPEN, 0], [5, "blogs", VB_OPEN, 0], [6, "c", VB_OPEN, 0]],
    node: ["nodeid parentid userid authorname publishdate contenttypeid title starter open sticky approved showapproved showpublished unpublishdate deleteuserid protected viewperms",
      vbNode(1, 0, 2), vbNode(2, 1, 2), vbNode(3, 2, 2), vbNode(4, 2, 2), vbNode(5, 1, 2), vbNode(6, 2, 2), ...VB5_POSTS],
    text: ["nodeid rawtext", ...VB5_POSTS.map(([id]) => [id, mk(id)])],
    user: ["userid username joindate", [2, "Ann", 1], [9, "Troll", 1]],
  },
};

// ----------------------------------------------------------- Burning Board

const WBB_RIGHTS = ["canViewBoard", "canEnterBoard", "canReadThread"];
const wbbBoards = (hasPrivate) => [3, 4, 5, 6, ...(hasPrivate ? [7] : []), 8];
const wbbForum = (prefix, top, hasPrivate = false) => ({
  [`${prefix}board`]: [`boardID parentID title boardType isInvisible${hasPrivate ? " isPrivate" : ""}`, ...[[1, top, "Main", 1, 0, 0], [2, 1, "Talk", 0, 0, 0], [3, 1, "Staff", 0, 0, 0], [4, 3, "Under staff", 0, 0, 0], [5, 1, "Titles", 0, 0, 0], [6, 1, "Unlisted", 0, 1, 0], [7, 1, "Own", 0, 0, 1], [8, 1, "No door", 0, 0, 0]].filter(([id]) => hasPrivate || id !== 7).map((row) => (hasPrivate ? row : row.slice(0, 5)))],
  [`${prefix}thread`]: ["threadID boardID topic firstPostID isSticky isClosed isDisabled isDeleted movedThreadID", [10, 2, "Hi", 100, 0, 0, 0, 0, 0], [20, 2, "Off", 200, 0, 0, 1, 0, 0], [21, 2, "Bin", 201, 0, 0, 0, 1, 0], ...wbbBoards(hasPrivate).map((b) => [30 + b, b, "In", 300 + b, 0, 0, 0, 0, 0])],
  [`${prefix}post`]: ["postID threadID userID username message time isDeleted isDisabled", [100, 10, 2, "Ann", mk(100), 5, 0, 0], [101, 10, 2, "Ann", mk(101), 6, 0, 0], [110, 10, 2, "Ann", mk(110), 7, 1, 0], [111, 10, 2, "Ann", mk(111), 7, 0, 1], [200, 20, 2, "Ann", mk(200), 7, 0, 0],
    [201, 21, 2, "Ann", mk(201), 7, 0, 0], ...wbbBoards(hasPrivate).map((b) => [300 + b, 30 + b, 2, "Ann", mk(300 + b), 8, 0, 0])],
});
const WBB_OPTIONS = ["optionID optionName", ...WBB_RIGHTS.map((right, i) => [i + 1, `user.board.${right}`])];
const WBB_VALUES = ["groupID optionID optionValue", ...WBB_RIGHTS.flatMap((_right, i) => [[1, i + 1, "1"], [2, i + 1, "0"]])];

const burningboard3 = {
  name: "Burning Board 3", source: "burningboard", read: readBurningboard, open: [100, 101],
  tables: {
    ...wbbForum("wbb1_1_", 0),
    wbb1_1_board_to_group: [`boardID groupID ${WBB_RIGHTS.join(" ")}`, [3, 2, 0, -1, -1], [5, 1, -1, -1, 0], [8, 2, -1, 0, -1], [2, 4, 0, 0, 0], [3, 4, 1, 1, 1]],
    wcf1_group_option: WBB_OPTIONS, wcf1_group_option_value: WBB_VALUES,
    wcf1_user: ["userID username registrationDate", [2, "Ann", 1]],
    wcf1_package: ["packageID package packageName packageVersion", [1, "com.woltlab.wcf", "WCF", "1.1.9"]],
  },
};
const woltlab = (name, version, hasPrivate) => ({
  name, source: "burningboard", read: readBurningboard, open: [100, 101],
  nullIsAnAnswer: { "wbb1_board.parentID": "a board at the top" },
  tables: {
    ...wbbForum("wbb1_", null, hasPrivate),
    wcf1_acl_option: ["optionID objectTypeID optionName", ...WBB_RIGHTS.map((right, i) => [i + 1, 50, right])],
    wcf1_acl_option_to_group: ["optionID objectID groupID optionValue", [1, 3, 2, 0], [3, 5, 1, 0], [2, 8, 2, 0], [1, 2, 4, 0], [1, 3, 4, 1]],
    wcf1_object_type: ["objectTypeID definitionID objectType", [50, 1, "com.woltlab.wbb.board"], [51, 1, "com.woltlab.blog.category"]],
    wcf1_user_group_option: WBB_OPTIONS, wcf1_user_group_option_value: WBB_VALUES,
    wcf1_user: ["userID username registrationDate", [2, "Ann", 1]],
    wcf1_package: ["packageID package packageName packageVersion", [1, "com.woltlab.wcf", "WCF", version]],
  },
});

export const FORUMS = [
  phpbb("phpBB 3.0", "topic_approved", "post_approved", [0]), phpbb("phpBB 3.3", "topic_visibility", "post_visibility", [0, 2, 3]), xenforo, mybb("MyBB 1.4", false), mybb("MyBB 1.8", true), flarum, discourse, discourseForMembers,
  invision2, invision3, invision4, invisionShut, smf("SMF 1.1", "1.1"), smf("SMF 2.0", "2.0.19"), smf("SMF 2.1", "2.1.4"), vanilla("Vanilla 2.0", false), vanilla("Vanilla 2.8", true),
  bbpress2, bbpressShut, bbpressNetwork, bbpress1, vbulletin("vBulletin 3", false), vbulletin("vBulletin 4", true), vbulletin5, burningboard3, woltlab("Burning Board 4", "2.1.9", false), woltlab("WoltLab Suite Forum 5.4", "5.4.12", true),
];
