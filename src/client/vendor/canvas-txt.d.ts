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


// Types for public/js/vendor/canvas-txt.js (third-party, never edited),
// covering the parts the forum calls. TypeScript resolves src/client's
// "./vendor/canvas-txt.js" import here.

export interface TextLayoutConfig {
  width: number;
  height: number;
  font?: string;
  fontSize?: number;
  fontWeight?: string;
  fontStyle?: string;
  fontVariant?: string;
  lineHeight?: number;
  letterSpacing?: string;
  direction?: CanvasDirection;
  align?: "left" | "center" | "right";
  vAlign?: "top" | "middle" | "bottom";
  justify?: boolean;
  overflow?: "visible" | "ellipsis";
  maxLines?: number;
  cache?: boolean;
}

export interface TextLayoutLine {
  text: string;
  x: number;
  y: number;
  width: number;
  words: unknown[];
}

export interface TextLayout {
  lines: TextLayoutLine[];
  width: number;
  height: number;
  lineHeight: number;
  font: string;
  letterSpacing: string | undefined;
  direction: CanvasDirection | undefined;
  clipped: boolean;
}

export interface DrawLayoutOptions {
  x: number;
  y: number;
  style?: { fill?: string | CanvasGradient | CanvasPattern; stroke?: string; lineWidth?: number };
}

export declare function layoutText(ctx: CanvasRenderingContext2D, text: string, config: TextLayoutConfig): TextLayout;
export declare function drawTextLayout(ctx: CanvasRenderingContext2D, layout: TextLayout, options: DrawLayoutOptions): void;
export declare function clearMeasurementCache(): void;
