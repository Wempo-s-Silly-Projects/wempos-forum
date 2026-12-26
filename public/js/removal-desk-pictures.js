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

// The pictures of one removal request: where each one is, a look at it on
// request only, and what to do with a possible altered copy. A picture in
// somebody's private messages is only named, never shown.
import { t } from "./i18n.js";
import { node } from "./safety-notices.js";
import { actionButton, confirmButton, tick,                                                    } from "./removal-desk-parts.js";

// The server shows a copy only when it's also somewhere public.
const canShow = (picture             )          => picture.places.some((place) => place.kind !== "message");

function placeText(place       )         {
  const name = place.by ?? "?";
  if (place.kind === "message") return t("takeItDown.placeMessage");
  if (place.kind === "gif") return t("takeItDown.placeGif", { name });
  if (place.kind === "emoji") return t("takeItDown.placeEmoji", { name });
  if (place.kind === "avatar") return t("takeItDown.placeAvatar", { name });
  return t("takeItDown.holdPost", { post: place.postId ?? "?", name });
}

// A link that opens beside the desk, so nothing ticked here is lost.
export function besideLink(doc          , text        , url        )                    {
  const link = node(doc, "a", text);
  link.setAttribute("href", url);
  link.setAttribute("target", "_blank"); // i18n-ignore: link target
  link.setAttribute("rel", "noopener"); // i18n-ignore: link relation token
  return link;
}

function placeList(doc          , picture             )              {
  const list = node(doc, "ul", undefined, "removal-places");
  list.append(...picture.places.map((place) => {
    const item = node(doc, "li");
    if (place.url) item.append(besideLink(doc, placeText(place), place.url));
    else item.textContent = placeText(place);
    return item;
  }));
  return list;
}

// Loads the picture only when asked. The blob link is dropped as soon as the
// browser has drawn it (or couldn't).
export function pictureViewer(desk      , requestId        , picture             , number        )                     {
  if (!canShow(picture)) return null;
  const box = node(desk.doc, "div", undefined, "removal-viewer");
  const show = t("takeItDown.showPicture", { number });
  const button = actionButton(desk, show, `${requestId}:show:${picture.key}`, "quiet", async () => {
    const open = box.querySelector("img");
    if (open) {
      open.remove();
      button.textContent = show;
      button.setAttribute("aria-expanded", "false");
      return;
    }
    const blob = await desk.tools.send(`/api/admin/take-it-down/${requestId}/picture?key=${encodeURIComponent(picture.key)}`, { as: "blob" });
    if (!(blob instanceof Blob)) throw new Error(t("errors.pictureNotFound"));
    const url = desk.tools.urls.createObjectURL(blob);
    const image = node(desk.doc, "img");
    const release = () => desk.tools.urls.revokeObjectURL(url);
    image.addEventListener("load", release);
    image.addEventListener("error", release);
    image.alt = t("takeItDown.pictureNumber", { number });
    image.src = url;
    box.append(image);
    button.textContent = t("takeItDown.hidePicture", { number });
    button.setAttribute("aria-expanded", "true");
  });
  button.setAttribute("aria-expanded", "false");
  box.append(button);
  return box;
}

                                                                                       

// A reported picture that isn't on the named posts: remove it or not.
export function reportedPicture(desk      , requestId        , picture             , number        )                                             {
  const item = node(desk.doc, "li", undefined, "removal-picture");
  const { row, input } = tick(desk, "checkbox", t("takeItDown.pictureNumber", { number }), `${requestId}:picture:${picture.key}`, true);
  const viewer = pictureViewer(desk, requestId, picture, number);
  item.append(row, placeList(desk.doc, picture), ...(viewer ? [viewer] : []));
  return { item, choice: { key: picture.key, input } };
}

                                                                                                                        

function copyBox(desk      , requestId        , copy             , number        )              {
  const box = node(desk.doc, "fieldset", undefined, "removal-picture");
  const verdict = copy.verdict === "copy" ? t("takeItDown.verdictCopy", { number }) : t("takeItDown.verdictMaybe", { number });
  const viewer = pictureViewer(desk, requestId, copy, number);
  box.append(node(desk.doc, "legend", verdict), placeList(desk.doc, copy), ...(viewer ? [viewer] : []));
  return box;
}

// While the request is open: remove / not a copy / not decided yet. Only a
// near-certain copy starts on "remove"; a "maybe" waits for a person.
export function copyQuestion(desk      , requestId        , copy             , number        )                                            {
  const box = copyBox(desk, requestId, copy, number);
  const sure = copy.verdict === "copy";
  const option = (name        , label        , checked         )       => {
    const made = tick(desk, "radio", label, `${requestId}:${name}:${copy.key}`, checked);
    made.input.name = `copy-${requestId}-${number}`;
    return made;
  };
  const remove = option("copy", t("common.remove"), sure);
  const keep = option("keep", t("takeItDown.notACopy"), false);
  const later = option("later", t("takeItDown.copyUndecided"), !sure);
  const row = node(desk.doc, "div", undefined, "removal-row");
  row.append(remove.row, keep.row, later.row);
  box.append(row);
  return { item: box, choice: { key: copy.key, remove: remove.input, keep: keep.input } };
}

// After the request was removed, each copy found later is decided by itself.
export function lateCopy(desk      , requestId        , copy             , number        , decide                                                                 )              {
  const box = copyBox(desk, requestId, copy, number);
  const row = node(desk.doc, "div", undefined, "removal-row");
  row.append(
    confirmButton(desk, t("common.remove"), `${requestId}:copy:${copy.key}`, "danger", () => decide({ remove: [copy.key], keep: [] })),
    actionButton(desk, t("takeItDown.notACopy"), `${requestId}:keep:${copy.key}`, "quiet", () => decide({ remove: [], keep: [copy.key] })),
  );
  box.append(row);
  return box;
}
