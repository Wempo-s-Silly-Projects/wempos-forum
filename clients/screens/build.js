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

// node clients/screens/build.js: writes every screen again for the desktop
// and phone apps. The results are committed, so building an app needs no Node.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { translate } from "../translator/src/index.js";

const HERE = import.meta.dirname;
const CLIENTS = join(HERE, "..");
export const PLACES = Object.freeze({
  rust: "desktop/src/screens",
  kotlin: "mobile/android/screens/src/main/kotlin/webtonative/screens",
  swift: "mobile/ios/Screens",
});
const NOTICE = `${readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(0, 19).join("\n")}\n\n`;

// The moderation desk is an app of its own, for phones only.
const FOLDERS = Object.freeze({ screens: PLACES, admin: { kotlin: PLACES.kotlin, swift: PLACES.swift } });

/** A screen's CSS; `@import "../screens/posts.css";` on a line of its own brings that file in. */
export const readStyles = (file) => readFileSync(file, "utf8").replace(/^@import "([^"]+)";$/gm, (_, other) => readFileSync(join(file, "..", other), "utf8"));

/** [{ path, code }] for every screen in every language. */
export function madeScreens() {
  return Object.entries(FOLDERS).flatMap(([from, places]) => {
    const names = readdirSync(join(CLIENTS, from)).filter((file) => file.endsWith(".css")).map((file) => basename(file, ".css"));
    return names.flatMap((name) => Object.entries(places).map(([language, folder]) => {
      const js = readFileSync(join(CLIENTS, from, `${name}.js`), "utf8");
      const css = readStyles(join(CLIENTS, from, `${name}.css`));
      const { file, code } = translate({ name, js, css, language });
      return { path: join(CLIENTS, folder, file), code: `${NOTICE}// Made from clients/${from}/${name}.js by clients/screens/build.js. Change that file, not this one.\n${code}` };
    }));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const { path, code } of madeScreens()) {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, code);
  }
}
