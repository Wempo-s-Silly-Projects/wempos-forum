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
# one, the same pair public/fonts/forum/forum-font.css uses. Needs
# fonttools[woff].
from pathlib import Path

from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent
WEBSITE = HERE.parent.parent / "public" / "fonts" / "forum"
FAMILY = "Wempos Forum Text"

for source, style, weight in (("comic-neue-bold", "Regular", 400), ("comic-relief-bold-latin", "Bold", 700)):
    font = TTFont(WEBSITE / f"{source}.woff2", recalcTimestamp=False)
    font.flavor = None
    for number, text in ((1, FAMILY), (2, style), (3, f"{FAMILY} {style}"), (4, f"{FAMILY} {style}"), (6, f"WemposForumText-{style}")):
        font["name"].setName(text, number, 3, 1, 0x409)
    for number in (16, 17):
        font["name"].removeNames(nameID=number)
    font["name"].names = [name for name in font["name"].names if name.platformID == 3]
    font["OS/2"].usWeightClass = weight
    bold = weight == 700
    font["OS/2"].fsSelection = font["OS/2"].fsSelection & ~0x61 | (0x20 if bold else 0x40)
    font["head"].macStyle = 1 if bold else 0
    font.save(HERE / "text" / f"wempos-forum-text-{style.lower()}.ttf")
