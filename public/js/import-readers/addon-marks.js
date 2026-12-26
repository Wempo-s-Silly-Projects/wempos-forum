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

// A safety net for add-ons nobody here has read. Whatever the add-on, a
// table that points at a topic or a post and calls it private, hidden,
// pending or not approved most likely kept it from visitors. Such an item
// stays behind and is listed: a post too few can be fixed, a leak can't.
import { str,          } from './common.js';

const ENDING = '(?:_(?:at|on|date|time|state|status|flag|review|approval|moderation))?$';
/** Set means: kept from visitors. */
const HIDES = new RegExp(`(?:^|_)(?:private|hidden|pending|unapproved|unpublished|draft|secret|restricted|invisible|confidential|members?_?only|login_?(?:required|only)|(?:soft_?)?deleted|quarantined|embargoed)${ENDING}`, 'i');
/** 0 means: kept from visitors. */
const SHOWS = /(?:^|_)(?:approved|published|public|visible)$/i;
/** The same for name-and-value tables, where the name says more. */
const HIDING_NAME = /(?:^|[_-])(?:private|hidden|pending|unapproved|unpublished|draft|secret|restricted|lock(?:ed)?_?down|members_only|login_required)(?:$|[_-])/i;
const OFF = new Set(['', '0', 'f', 'false', 'n', 'no', '0000-00-00 00:00:00']);

/** Rails and Laravel stamp this on a side row that was itself thrown away. */
const OWN_TRASH = 'deleted_at';

const isOff = (value                         )          => value === undefined || value === null || OFF.has(String(value).toLowerCase());

/** What a column's name promises; remembered, as every row asks again. */
const says = new Map                                  ();
function nameSays(name        )                           {
  let verdict = says.get(name);
  if (verdict === undefined) {
    if (name === OWN_TRASH) verdict = null;
    else if (HIDES.test(name)) verdict = 'hides';
    else verdict = SHOWS.test(name) ? 'shows' : null;
    says.set(name, verdict);
  }
  return verdict;
}

/** Does a row say, in its own words, that visitors don't get to see it? */
export function saysHidden(row                                       , ignore                      = NONE)          {
  for (const name in row) {
    const verdict = nameSays(name);
    if (verdict === null || ignore.has(name)) continue;
    const value = row[name];
    if (verdict === 'hides' ? !isOff(value) : value !== null && isOff(value)) return true;
  }
  return false;
}

const NONE                      = new Set();

/** A custom field such as "private_replies" = "t". */
export const fieldHides = (name        , value        )          => HIDING_NAME.test(name) && !isOff(value);

                              
                                                      
                           
                          
                                                                            
                             
                                                                      
                                          
 

/** Pairs of columns that hold a setting's name and its value. */
const FIELDS = [['name', 'value'], ['field_id', 'field_value'], ['field_name', 'field_value'], ['meta_key', 'meta_value'], ['key', 'value']]         ;

                             
                                                                                              

/** Collects those items over the first pass through a backup. */
export class AddonMarks {
                   tables = new Map               ();
                   ids = { topic: new Map                     (), post: new Map                     () };
                   items             ;
  constructor(items             ) {
    this.items = items;
  }

  /** Hears every CREATE TABLE. */
  create(table        , columns                   )       {
    const field = FIELDS.find(([name, value]) => columns.includes(name) && columns.includes(value)) ?? null;
    if (field === null && !columns.some((c) => nameSays(c) !== null)) return;
    // A row about a post often names its topic as well: the post is meant.
    const post = this.items.post.find((c) => columns.includes(c));
    const topic = this.items.topic.find((c) => columns.includes(c));
    const column = post ?? topic;
    if (column !== undefined) this.tables.set(table, { column, kind: post !== undefined ? 'post' : 'topic', field });
    else if (this.items.types && columns.includes('content_type') && columns.includes('content_id')) {
      this.tables.set(table, { column: 'content_id', kind: null, field });
    }
  }

  wants(table        )          {
    return this.tables.has(table);
  }

  add(table        , row     )       {
    const known = this.tables.get(table);
    if (!known) return;
    const byField = known.field !== null && fieldHides(str(row[known.field[0]]), str(row[known.field[1]]));
    if (!byField && !saysHidden(row)) return;
    const kind = known.kind ?? this.typeOf(row);
    if (kind === null) return;
    const ids = this.ids[kind].get(table) ?? new Set        ();
    ids.add(str(row[known.column]));
    this.ids[kind].set(table, ids);
  }

          typeOf(row     )              {
    const type = str(row.content_type);
    if (type === this.items.types?.post) return 'post';
    return type === this.items.types?.topic ? 'topic' : null;
  }

  /** The marked topics or posts of the forum with this table prefix. */
  marked(kind      , prefix        )                      {
    const out = new Set        ();
    for (const [table, ids] of this.ids[kind]) {
      if (!table.startsWith(prefix) || this.items.known.has(table.slice(prefix.length))) continue;
      for (const id of ids) out.add(id);
    }
    return out;
  }
}

/** Topics the net caught are hidden topics from here on. */
export function hideMarked                               (topics                , ids                     )       {
  for (const id of ids) {
    const topic = topics.get(id);
    if (topic) topics.set(id, { ...topic, hidden: true });
  }
}
