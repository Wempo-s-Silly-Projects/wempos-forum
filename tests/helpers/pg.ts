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

// A real PgClient over node-postgres, for tests and (later) the self-hosted
// runtime. Lives outside api/ so the Worker bundle never pulls in `pg`.
import pg from "pg";
import type { PgClient, PgQueryable, PgQueryResult } from "../../api/core/forum-db-postgres.ts";

// D1 hands back count(*) and other 64-bit integers as numbers; pg defaults
// to strings. Match D1.
pg.types.setTypeParser(pg.types.builtins.INT8, (value: string) => Number(value));

function wrap(target: { query: (text: string, values: unknown[]) => Promise<pg.QueryResult> }): PgQueryable {
  return {
    async query(text: string, values: unknown[]): Promise<PgQueryResult> {
      const result = await target.query(text, values);
      return { rows: result.rows as Record<string, unknown>[], rowCount: result.rowCount };
    },
  };
}

export interface PgPoolClient extends PgClient {
  end(): Promise<void>;
}

export function pgPoolClient(connectionString: string): PgPoolClient {
  const pool = new pg.Pool({ connectionString, max: 4 });
  return {
    ...wrap(pool),
    async transaction<T>(run: (tx: PgQueryable) => Promise<T>): Promise<T> {
      const connection = await pool.connect();
      try {
        await connection.query("BEGIN");
        const out = await run(wrap(connection));
        await connection.query("COMMIT");
        return out;
      } catch (error) {
        await connection.query("ROLLBACK");
        throw error;
      } finally {
        connection.release();
      }
    },
    async end(): Promise<void> {
      await pool.end();
    },
  };
}
