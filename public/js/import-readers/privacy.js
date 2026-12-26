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

// Which boards of an old forum a guest could read. An imported post is
// public here, so only those may come; everything else is listed as left
// out. When a backup doesn't say, the board counts as private.
//
// The rules follow each forum's own code (read 2026-12-26):
//   phpBB   phpbb/auth/auth.php (acl_raw_data_single_user), viewtopic.php
//   MyBB    inc/functions.php (fetch_forum_permissions, check_forum_password)
//   Flarum  extensions/tags/src/Tag.php, ScopeDiscussionVisibilityForAbility.php
//   XenForo isn't public source: its documented permission values
//           (Never beats Yes, Yes beats a "private node" reset).
// A board under a private one is private too in XenForo and Flarum. phpBB and
// MyBB ask only the board itself (MyBB also its parents' password and switch).
                                                
import { num, str,                        } from './common.js';

export const PRIVATE_BOARD_DETAIL = 'guests could not read this board';
/** One line for all of them: a line each would cost more than the posts. */
export const PRIVATE_MESSAGES_ID = 'pm:*';

                             
                                                     
                                      
                                                                     
                                                            
                                                       
 

                                    

/** Boards a guest couldn't read, on their own or because a parent says so
 *  (canRead with asParent). */
export class ClosedBoards {
                   hidden = new Map                 ();
                   answers = new Map                 ();
                   boards                            ;
                   canRead                                            ;
  constructor(boards                            , canRead                                            ) {
    this.boards = boards;
    this.canRead = canRead;
  }

  has(id        )          {
    const known = this.answers.get(id);
    if (known !== undefined) return known;
    const board = this.boards.get(id);
    // Unknown board: nothing says it was public.
    const closed = !board || !this.canRead(id, false) || (!isTop(board.parentId) && this.isHidden(board.parentId));
    this.answers.set(id, closed);
    return closed;
  }

          isHidden(id        )          {
    const known = this.hidden.get(id);
    if (known !== undefined) return known;
    // Set first, so parents in a loop (a damaged backup) end as hidden.
    this.hidden.set(id, true);
    const board = this.boards.get(id);
    const hidden = !board || !this.canRead(id, true) || (!isTop(board.parentId) && this.isHidden(board.parentId));
    this.hidden.set(id, hidden);
    return hidden;
  }
}

const isTop = (parentId        )          => parentId === '' || parentId === '0' || parentId === '-1';

export function closedBoardItem(sourceId        , name        , detail = PRIVATE_BOARD_DETAIL)              {
  return { kind: 'place', reason: 'private_place', sourceId, place: name, detail };
}

export function closedPostItem(sourceId        , name                    , detail = PRIVATE_BOARD_DETAIL)              {
  return { kind: 'post', reason: 'private_place', sourceId, ...(name ? { place: name } : {}), detail };
}

/** Private messages never come; the report says how many there were. */
export function listPrivateMessages(count        , out         )       {
  if (count > 0) out.missing({ kind: 'other', reason: 'private_place', sourceId: PRIVATE_MESSAGES_ID, detail: `private messages: ${count}` });
}

/** Without these tables nobody can tell a staff room from a public board,
 *  so there is no import rather than a guess. */
export function needPermissionTables(tables                     , prefix        , suffixes                   , label        )       {
  const gone = suffixes.map((s) => prefix + s).filter((t) => !tables.has(t));
  if (gone.length === 0) return;
  throw new Error(`This backup leaves out the ${label} permission tables (${gone.join(', ')}), so private boards can't be told from public ones. Export the whole database, structure and data, and try again.`);
}

const on = (v                         )          => num(v) === 1;

// ------------------------------------------------------------------ phpBB

const ANONYMOUS = '1';
const NEVER = 0;
const YES = 1;
export const PHPBB_PERMISSION_TABLES = ['acl_groups', 'acl_options', 'acl_roles_data', 'acl_users', 'user_group']         ;

                                                                                                      

export class PhpbbGuest                       {
                   groups = new Set        ();
                   optionIds = new Map                ();
                   roles = new Map                             ();
                   byForum = new Map                    ();
  /** kasimi/bbcodepermissions: code -> the right to see it in a post. */
                   codeRights = new Map                ();
          codeRightsOff = false;
                   closedCodesOf = new Map                             ();

  add(suffix        , row     )       {
    if (suffix === 'user_group') {
      if (str(row.user_id) === ANONYMOUS && !on(row.user_pending)) this.groups.add(str(row.group_id));
    } else if (suffix === 'acl_options') {
      this.optionIds.set(str(row.auth_option), str(row.auth_option_id));
    } else if (suffix === 'acl_roles_data') {
      const role = this.roles.get(str(row.role_id)) ?? new Map                ();
      this.roles.set(str(row.role_id), role.set(str(row.auth_option_id), num(row.auth_setting)));
    } else if (suffix === 'bbcode_permissions') {
      if (str(row.permission_mode) === 'post_view') this.codeRights.set(str(row.bbcode_tag).toUpperCase(), `f_bbcode_permission_${str(row.permission_id)}_post_view`);
    } else if (suffix === 'ext') {
      if (str(row.ext_name) === 'kasimi/bbcodepermissions') this.codeRightsOff = !on(row.ext_active);
    } else if (suffix === 'acl_groups' || (suffix === 'acl_users' && str(row.user_id) === ANONYMOUS)) {
      const forumId = str(row.forum_id);
      const entry           = {
        who: suffix === 'acl_groups' ? str(row.group_id) : '', forumId, optionId: str(row.auth_option_id),
        roleId: str(row.auth_role_id), setting: num(row.auth_setting),
      };
      const list = this.byForum.get(forumId);
      if (list) list.push(entry);
      else this.byForum.set(forumId, [entry]);
    }
  }

  /** Only the board's own "can read" counts: viewtopic.php never looks at the
   *  boards above it (phpBB 3.2 viewtopic.php 399-412), so a topic under a
   *  closed parent was open to anyone with the link, search engines too. */
  canRead(forumId        )          {
    return this.allowed(forumId, 'f_read');
  }

  /** Codes the bbcodepermissions add-on cuts out of a visitor's posts here
   *  (its helper/text_helper.php, process_xml). */
  closedCodes(forumId        )                      {
    const known = this.closedCodesOf.get(forumId);
    if (known) return known;
    const closed = new Set(this.codeRightsOff ? [] : [...this.codeRights].filter(([, right]) => !this.allowed(forumId, right)).map(([tag]) => tag));
    this.closedCodesOf.set(forumId, closed);
    return closed;
  }

          allowed(forumId        , option        )          {
    const optionId = this.optionIds.get(option);
    if (optionId === undefined) return false;
    const settings = (this.byForum.get(forumId) ?? [])
      .filter((e) => e.who === '' || this.groups.has(e.who))
      .map((e) => (e.roleId !== '' && e.roleId !== '0' ? this.roles.get(e.roleId)?.get(optionId) : e.optionId === optionId ? e.setting : undefined));
    return settings.includes(YES) && !settings.includes(NEVER);
  }
}

// ------------------------------------------------------------------ MyBB

const MYBB_GUESTS = '1';
export const MYBB_PERMISSION_TABLES = ['forumpermissions', 'usergroups']         ;

                                                                          

export class MybbGuest                       {
          group                        ;
                   custom = new Map                    ();
                   parentOf                                    ;
  constructor(parentOf                                    ) {
    this.parentOf = parentOf;
  }

  add(suffix        , row     )       {
    if (str(row.gid) !== MYBB_GUESTS) return;
    const rights = { view: on(row.canview), threads: on(row.canviewthreads), ownOnly: on(row.canonlyviewownthreads) };
    if (suffix === 'usergroups') this.group = rights;
    else if (suffix === 'forumpermissions') this.custom.set(str(row.fid), rights);
  }

  /** The board's own row, else the nearest parent's, else the group's. */
          rights(forumId        )                         {
    const seen = new Set        ();
    for (let id                     = forumId; id !== undefined && !seen.has(id); id = this.parentOf(id)) {
      const own = this.custom.get(id);
      if (own) return own;
      seen.add(id);
    }
    return this.group;
  }

  /** The board's own rights settle it (MyBB 1.8 showthread.php 126-160): a
   *  row that opens a board counts even under a closed category. */
  canRead(forumId        , threadByGuest = false)          {
    const r = this.rights(forumId);
    // The group's own "can view" is for the whole site.
    if (this.group?.view !== true || !r?.view) return false;
    return r.threads && (!r.ownOnly || threadByGuest);
  }
}

// ------------------------------------------------------------------ XenForo

const XF_GUESTS = '1';
const XF_EVERYONE = '0';
export const XENFORO_PERMISSION_TABLES = ['permission_entry_content', 'permission_entry']         ;
const XF_SEE = ['general.view', 'general.viewNode']         ;
const XF_READ = [...XF_SEE, 'forum.viewOthers', 'forum.viewContent']         ;

                                          

/** One level of the tree: Never sticks, Yes beats a reset, a reset clears. */
function xfLevel(from         , entries                   )          {
  if (from === 'deny' || entries.includes('deny')) return 'deny';
  if (entries.includes('content_allow') || entries.includes('allow')) return 'allow';
  return entries.includes('reset') ? 'unset' : from;
}

export class XenforoGuest                       {
  /** '' is the whole site, else a node id. */
                   entries = new Map                               ();
                   parentOf                                    ;
  constructor(parentOf                                    ) {
    this.parentOf = parentOf;
  }

  add(suffix        , row     )       {
    const content = suffix === 'permission_entry_content';
    if (!content && suffix !== 'permission_entry') return;
    if (content && str(row.content_type) !== 'node') return;
    // Group 1 is Unregistered; group 0 with user 0 is the "private" tick box.
    if (str(row.user_id) !== '0' || ![XF_GUESTS, XF_EVERYONE].includes(str(row.user_group_id))) return;
    const where = content ? str(row.content_id) : '';
    const name = `${str(row.permission_group_id)}.${str(row.permission_id)}`;
    const level = this.entries.get(where) ?? new Map                  ();
    this.entries.set(where, level.set(name, [...(level.get(name) ?? []), str(row.permission_value)]));
  }

          value(path                   , name        )          {
    return path.reduce         ((from, id) => xfLevel(from, this.entries.get(id)?.get(name) ?? []), 'unset');
  }

  canRead(nodeId        , asParent         )          {
    const path           = [];
    for (let id                     = nodeId; id !== undefined && !path.includes(id); id = this.parentOf(id)) path.unshift(id);
    return (asParent ? XF_SEE : XF_READ).every((name) => this.value(['', ...path], name) === 'allow');
  }
}

// ------------------------------------------------------------------ Flarum

const FLARUM_GUESTS = '2';
export const FLARUM_PERMISSION_TABLES = ['group_permission']         ;
// Flarum 1.0 renamed viewDiscussions to viewForum (its migration
// 2021_05_10_000000_rename_permissions.php); a version asks for one only.
const FLARUM_VIEW = ['viewForum', 'viewDiscussions']         ;

export class FlarumGuest {
                   granted = new Set        ();
          view                    = FLARUM_VIEW;

  /** settings.version, such as "0.1.0-beta.13" or "1.7.1". */
  setVersion(version        )       {
    const major = /^v?(\d+)\./.exec(version.trim())?.[1];
    if (major !== undefined) this.view = [major === '0' ? 'viewDiscussions' : 'viewForum'];
  }

  add(row     )       {
    if (str(row.group_id) === FLARUM_GUESTS) this.granted.add(str(row.permission));
  }

  get canReadUntagged()          {
    return this.view.some((p) => this.granted.has(p));
  }

  canReadTag(tagId        , restricted         )          {
    return restricted ? this.view.some((p) => this.granted.has(`tag${tagId}.${p}`)) : this.canReadUntagged;
  }
}
