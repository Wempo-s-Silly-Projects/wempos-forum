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

// Types for public/js/vendor/text-field-edit.js (third-party, never edited).
// TypeScript resolves src/client's "./vendor/text-field-edit.js" import here.

type EditableField = HTMLTextAreaElement | HTMLInputElement | HTMLElement;

/** Inserts text at the caret (replacing any selection) with undo support; fires "input". */
export declare function insertTextIntoField(field: EditableField, text: string): void;
/** Replaces the whole value with undo support; fires "input". */
export declare function setFieldText(field: EditableField, text: string): void;
/** The selected text, or "" when nothing is selected. */
export declare function getFieldSelection(field: EditableField): string;
/** Wraps the selection (or caret) in wrap ... wrapEnd. */
export declare function wrapFieldSelection(field: EditableField, wrap: string, wrapEnd?: string): void;
/** Find-and-replace inside an input or textarea, with undo support. */
export declare function replaceFieldText(
  field: HTMLTextAreaElement | HTMLInputElement,
  searchValue: string | RegExp,
  replacer: string | ((substring: string, ...args: unknown[]) => string),
  cursor?: string,
): void;

export declare const insert: typeof insertTextIntoField;
export declare const set: typeof setFieldText;
export declare const replace: typeof replaceFieldText;
export declare const wrapSelection: typeof wrapFieldSelection;
export declare const getSelection: typeof getFieldSelection;
