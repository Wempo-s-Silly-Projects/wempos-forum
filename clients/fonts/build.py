# Copyright 2026 ItsWempo
#
# This file is part of Wempo's Forum.
#
# Wempo's Forum is free software: you can redistribute it and/or modify it
# under the terms of the GNU Affero General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful, but
# WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the
# GNU Affero General Public License along with this program.  If not,
# see <https://www.gnu.org/licenses/>.
# SPDX-License-Identifier: AGPL-3.0-or-later
# SPDX-FileCopyrightText: 2026 ItsWempo

# python3 build.py: the website's two text fonts as .ttf, because native apps
# can't read .woff2. Both go under one family name, so "bold" finds the bold
# one, the same pair public/fonts/forum/forum-font.css uses. A browser leans
# them over for *slanted* text by itself; an app needs those two as well. Needs
# fonttools[woff].
from pathlib import Path

from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent
WEBSITE = HERE.parent.parent / "public" / "fonts" / "forum"
FAMILY = "Wempos Forum Text"

# How far a browser leans a letter: 14 degrees.
LEAN = 0.25


def lean(font):
    for name in font.getGlyphOrder():
        glyph = font["glyf"][name]
        if glyph.isComposite():
            for part in glyph.components:
                part.x += round(LEAN * part.y)
        elif glyph.numberOfContours:
            glyph.coordinates.transform(((1, 0), (LEAN, 1)))
            glyph.coordinates.toInt()
    for name in font.getGlyphOrder():
        font["glyf"][name].recalcBounds(font["glyf"])
        width, _ = font["hmtx"][name]
        font["hmtx"][name] = (width, getattr(font["glyf"][name], "xMin", 0))
    font["post"].italicAngle = -14


# forum-font.css has these three numbers as size-adjust, ascent-override and
# descent-override. Without them the text comes out smaller than the website's.
LOOKS = {400: (1.084, 1.017, 0.269), 700: (1.0, 1.102, 0.292)}

for source, weight, leans in (("comic-neue-bold", 400, False), ("comic-neue-bold", 400, True), ("comic-relief-bold-latin", 700, False), ("comic-relief-bold-latin", 700, True)):
    font = TTFont(WEBSITE / f"{source}.woff2", recalcTimestamp=False)
    font.flavor = None
    bold = weight == 700
    style = " ".join([*(["Bold"] if bold else []), *(["Italic"] if leans else [])]) or "Regular"
    file = style.replace(" ", "-")
    if leans:
        lean(font)
    for number, text in ((1, FAMILY), (2, style), (3, f"{FAMILY} {style}"), (4, f"{FAMILY} {style}"), (6, f"WemposForumText-{file}")):
        font["name"].setName(text, number, 3, 1, 0x409)
    for number in (16, 17):
        font["name"].removeNames(nameID=number)
    font["name"].names = [name for name in font["name"].names if name.platformID == 3]
    bigger, above, below = LOOKS[weight]
    # The same shapes in a smaller square are bigger letters.
    square = font["head"].unitsPerEm = round(font["head"].unitsPerEm / bigger)
    font["hhea"].ascent = font["OS/2"].sTypoAscender = font["OS/2"].usWinAscent = round(above * square)
    font["hhea"].descent = font["OS/2"].sTypoDescender = -round(below * square)
    font["OS/2"].usWinDescent = round(below * square)
    font["hhea"].lineGap = font["OS/2"].sTypoLineGap = 0
    font["OS/2"].usWeightClass = weight
    font["OS/2"].fsSelection = font["OS/2"].fsSelection & ~0x61 | (0x20 if bold else 0 if leans else 0x40) | (0x01 if leans else 0)
    font["head"].macStyle = (1 if bold else 0) | (2 if leans else 0)
    font.save(HERE / "text" / f"wempos-forum-text-{file.lower()}.ttf")
