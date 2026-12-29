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
import tseslint from 'typescript-eslint';

// defineConfig() + globalIgnores() follow the ESLint 10 configuration-files
// docs (https://eslint.org/docs/latest/use/configure/configuration-files).
// ecmaVersion already turns on the matching ES globals, so the worker block
// doesn't add globals.es2021. sourceType stays 'module' for every file
// (.pnpmfile.cjs included, which declares its CommonJS globals itself).
export default defineConfig([
  globalIgnores([
    'public/js/vendor/**',
    'public/translate/**', // Firefox's Bergamot glue, verbatim (MPL-2.0, REUSE.toml)
    '.tsbuild/**', // generated declarations from tsc -b (git-ignored)
    '.remember/**', // local session notes (git-ignored)
    'anubis/build/**',
    'node_modules/**',
    '.wrangler/**',
    'docs/**',
    'worker-configuration.d.ts',
    'public/polytoria/runner.js', // emscripten build output (REUSE.toml)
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
    files: ['worker.{mjs,ts}', 'constants.{mjs,ts}', 'api/**/*.{js,mjs,ts}'],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  // TypeScript (docs/typescript.md). The parser runs on the TypeScript 6 API
  // (see .pnpmfile.cjs); tsc itself is TypeScript 7. Type-safety rules start
  // early: no unexplained `any` and no `!` non-null assertions.
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.recommended],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-nocheck': false, 'ts-expect-error': 'allow-with-description' }],
    },
  },
  // Type-aware rules (TypeScript migration phase 7). The client project comes
  // first: the Worker imports some browser modules, and the parser uses the
  // first project that holds a file, so browser code must get the DOM lib.
  // Picked for real bugs, not style: unawaited promises, awaiting non-promises,
  // throwing non-errors, casts that do nothing. The no-unsafe-* family is left
  // off for now: most hits are JSON bodies in tests, not bugs.
  {
    files: ['**/*.ts'],
    ignores: ['public/**'],
    languageOptions: {
      parserOptions: { project: ['./tsconfig.client.json', './tsconfig.json'], tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // node:test's own test()/describe() return promises the runner tracks.
      '@typescript-eslint/no-floating-promises': ['error', {
        allowForKnownSafeCalls: [{ from: 'package', package: 'node:test', name: ['test', 'it', 'describe', 'suite', 'before', 'after', 'beforeEach', 'afterEach'] }],
      }],
      // Async event handlers and callbacks are fire-and-forget on purpose;
      // every other misused-promise check (conditions, spreads, returns) stays on.
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { arguments: false } }],
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/only-throw-error': 'error',
      '@typescript-eslint/prefer-promise-reject-errors': ['error', { allowThrowingUnknown: true }],
      '@typescript-eslint/no-for-in-array': 'error',
      '@typescript-eslint/no-implied-eval': 'error',
      '@typescript-eslint/no-array-delete': 'error',
      '@typescript-eslint/no-unnecessary-type-assertion': 'error',
      '@typescript-eslint/no-duplicate-type-constituents': 'error',
      '@typescript-eslint/no-redundant-type-constituents': 'error',
    },
  },
  {
    files: ['tests/**/*.{js,mjs}', 'scripts/**/*.{js,mjs}', '*.config.{js,mjs}'],
    languageOptions: { globals: { ...globals.node } },
  },
]);
