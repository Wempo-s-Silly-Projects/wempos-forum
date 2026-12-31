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

// "Attach a sketch": a small drawing board in the writing box. The drawing
// becomes a picture like any other; it's only sent when the member posts.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { vendorScript } from "../core/vendor.js";
import { funStyles } from "./styles.js";

const SIZE_PX = 480;
const PNG = "image/png";
const PAPER = "rgb(255, 255, 255)";

const button = (kind, picture, text, click) => el("button", { type: "button", class: kind, icon: picture, text, on: { click } });

async function openBoard(takeFile) {
  const SignaturePad = await vendorScript("SignaturePad", "signature_pad.umd.min.js");
  funStyles();
  const canvas = el("canvas", { class: "fun-sketch-canvas", width: SIZE_PX, height: SIZE_PX, role: "img", "aria-label": t("fun.sketchCanvas") });
  const pad = new SignaturePad(canvas, { backgroundColor: PAPER });
  const attach = async () => {
    if (pad.isEmpty()) return;
    const picture = await new Promise((resolve) => { canvas.toBlob(resolve, PNG); });
    dialog.close();
    if (picture) takeFile(new File([picture], "sketch.png", { type: PNG }));
  };
  const dialog = el("dialog", { class: "fun-sketch", "aria-label": t("fun.sketchButton"), on: {
    close() {
      pad.off();
      dialog.remove();
    },
  } }, canvas, el("div", { class: "fun-sketch-actions" },
    button("button button-quiet", "undo-2", t("fun.sketchClear"), () => pad.clear()), button("button button-primary", "paperclip", t("fun.sketchAttach"), attach),
    button("button button-quiet", "x", t("common.cancel"), () => dialog.close())));
  document.body.append(dialog);
  dialog.showModal();
}

/** takeFile(file) puts the picture with the others in the writing box. */
export const sketchButton = (takeFile) => button("button button-quiet fun-sketch-open", "pen", t("fun.sketchButton"), () => openBoard(takeFile).catch(() => {}));
