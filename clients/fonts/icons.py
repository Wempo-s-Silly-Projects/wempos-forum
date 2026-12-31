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


# python3 icons.py: the website's icons as a font, so an icon takes the size
# and the color of the text around it in every app. icons.json says which icon
# is which letter; nobody types those letters. Needs fonttools and picosvg.
import json
import re
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.svgLib.path import parse_path
from picosvg.svg import SVG

HERE = Path(__file__).resolve().parent
PUBLIC = HERE.parent.parent / "public"
OWN = (PUBLIC / "js" / "core" / "icons.js").read_text(encoding="utf-8")
FAMILY = "Wempos Forum Icons"
# An icon is drawn on a 24 by 24 grid and starts a bit under the line of the text.
GRID, SIZE, UNDER = 24, 1000, 130


def drawing(name):
    # Our own: the W on the forum's badge, a letter on the website, and what only an app needs.
    own = HERE / f"{name}.svg"
    if own.exists():
        return own.read_text(encoding="utf-8")
    folder, _, file = name.rpartition("/")
    if folder:
        return (PUBLIC / "icons" / folder / f"{file}.svg").read_text(encoding="utf-8").replace("currentColor", "#000")
    shapes = re.search(rf'^  "?{re.escape(name)}"?: \[(.*)\],$', OWN, re.M).group(1)
    paths = "".join(f'<path d="{shape}"/>' for shape in re.findall(r'"([^"]+)"', shapes))
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" '
            f'stroke-linecap="round" stroke-linejoin="round">{paths}</svg>')


def glyph(name):
    scale = SIZE / GRID
    pen = TTGlyphPen(None)
    into = TransformPen(Cu2QuPen(pen, 1.0, reverse_direction=True), (scale, 0, 0, -scale, 0, SIZE - UNDER))
    # Lines become shapes: a font only knows filled ones.
    for shape in SVG.fromstring(drawing(name)).topicosvg().shapes():
        parse_path(shape.as_path().d, into)
    return pen.glyph()


codes = json.loads((HERE / "icons.json").read_text(encoding="utf-8"))
# An empty "m" too: GPUI measures with it and skips a font that has none.
glyphs = {".notdef": TTGlyphPen(None).glyph(), "m": TTGlyphPen(None).glyph(), **{f"icon_{code}": glyph(name) for name, code in codes.items()}}
font = FontBuilder(SIZE, isTTF=True)
font.setupGlyphOrder(list(glyphs))
font.setupCharacterMap({ord("m"): "m", **{int(code, 16): f"icon_{code}" for code in codes.values()}})
font.setupGlyf(glyphs)
font.setupHorizontalMetrics({name: (SIZE, font.font["glyf"][name].xMin if drawn.numberOfContours else 0) for name, drawn in glyphs.items()})
font.setupHorizontalHeader(ascent=900, descent=-250)
font.setupNameTable({"familyName": FAMILY, "styleName": "Regular", "uniqueFontIdentifier": FAMILY, "fullName": FAMILY, "psName": "WemposForumIcons"}, mac=False)
font.setupOS2(sTypoAscender=900, sTypoDescender=-250, usWinAscent=900, usWinDescent=250)
font.setupPost()
font.updateHead(created=0, modified=0)
font.font.recalcTimestamp = False
font.save(HERE / "text" / "wempos-forum-icons.ttf")
