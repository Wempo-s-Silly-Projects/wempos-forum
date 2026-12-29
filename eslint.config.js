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

import { defineConfig, globalIgnores } from 'eslint/config';
import js from '@eslint/js';
import globals from 'globals';

// defineConfig() + globalIgnores() follow the ESLint 10 configuration-files
// docs (https://eslint.org/docs/latest/use/configure/configuration-files).
// ecmaVersion already turns on the matching ES globals, so the worker block
// doesn't add globals.es2021. sourceType stays 'module' for every file
// (.pnpmfile.cjs included, which declares its CommonJS globals itself).
export default defineConfig([
  globalIgnores([
    'public/js/vendor/**',
<<<<<<< HEAD
    'public/translate/**', // Firefox's Bergamot glue, verbatim (MPL-2.0, REUSE.toml)
    '.tsbuild/**', // generated declarations from tsc -b (git-ignored)
=======
>>>>>>> origin/claude/project-thread-d14gsv
    '.remember/**', // local session notes (git-ignored)
    'anubis/build/**',
    'awesome/repos/**', // third-party awesome-list mirror (git-ignored, read-only)
    'node_modules/**',
    '.wrangler/**',
    'docs/**',
<<<<<<< HEAD
    'worker-configuration.d.ts',
    'public/polytoria/runner.js', // emscripten build output (REUSE.toml)
=======
>>>>>>> origin/claude/project-thread-d14gsv
  ]),
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2023, sourceType: 'module' },
    linterOptions: { reportUnusedInlineConfigs: 'warn' },
  },
  {
    files: ['public/js/**/*.{js,mjs}'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    // The Polytoria preview's world modules and worker glue, ported as-is
    // from the reference implementation (page, module worker, blob worker).
    files: ['public/polytoria/**/*.js'],
    languageOptions: { globals: { ...globals.browser, ...globals.worker, createPolyRunner: 'readonly' } },
    rules: { 'no-useless-escape': 'off' },
  },
  {
    files: ['public/sw.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.serviceworker } },
  },
  {
    files: ['public/maintenance.js'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ['worker.js', 'api/**/*.{js,mjs}'],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  {
    files: ['tests/**/*.{js,mjs}', 'scripts/**/*.{js,mjs}', 'deploy/**/*.{js,mjs}', '*.config.{js,mjs}'],
    languageOptions: { globals: { ...globals.node } },
  },
]);
