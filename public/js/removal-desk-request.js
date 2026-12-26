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

// One removal request on the desk: the countdown, who's on it, what's
// missing, the posts and pictures it names, and the decision.
import { fieldOf } from "./api.js";
import { t } from "./i18n.js";
import { node, postIdsIn, readPostNumbers } from "./safety-notices.js";
import {
  FOCUS_KEY, actionButton, confirmButton, createClock, textField, tick, when,
                                                               
} from "./removal-desk-parts.js";
import { besideLink, copyQuestion, lateCopy, pictureViewer, reportedPicture,                                   } from "./removal-desk-pictures.js";
import { packetTool } from "./removal-desk-owner.js";

const base = (id        )         => "/api/admin/take-it-down/" + id;

const statusText = (status        )         => {
  if (status === "removed") return t("takeItDown.statusRemoved");
  if (status === "declined") return t("takeItDown.statusDeclined");
  return t("takeItDown.statusOpen");
};

const missingText = (part        )         => {
  if (part === "locations") return t("takeItDown.missingLocations");
  if (part === "good_faith") return t("takeItDown.missingGoodFaith");
  return t("takeItDown.missingSignature");
};

// ---- the state of things ---------------------------------------------------

function ackLine(desk      , request             )              {
  const line = node(desk.doc, "div", undefined, "removal-row");
  if (request.ackedAt) {
    line.append(node(desk.doc, "p", t("takeItDown.ackBy", { name: request.ackedBy ?? "?", date: when(request.ackedAt) })));
    return line;
  }
  line.append(node(desk.doc, "p", t("takeItDown.ackNobody")), actionButton(desk, t("takeItDown.ack"), request.id + ":ack", "secondary", async () => {
    await desk.tools.send(base(request.id) + "/ack", { method: "POST" });
    await desk.reload();
  }));
  return line;
}

function stateLines(desk      , request             )                {
  const { doc } = desk;
  const alert = request.firstAlertAt
    ? node(doc, "p", t("takeItDown.alertSent", { date: when(request.firstAlertAt) }), "muted")
    : node(doc, "p", t("takeItDown.alertNone"), "removal-warning");
  return [
    createClock(desk, request.dueAt),
    node(doc, "p", t("takeItDown.due") + " " + when(request.dueAt), "muted"),
    ackLine(desk, request),
    alert,
    ...(request.heldAt ? [node(doc, "p", t("takeItDown.held", { date: when(request.heldAt) }), "removal-note")] : []),
    ...(request.missing.length
      ? [node(doc, "p", t("takeItDown.missing", { parts: request.missing.map(missingText).join(", ") }), "removal-warning")]
      : []),
  ];
}

function requestWords(doc          , request             )                {
  return [
    node(doc, "p", t("takeItDown.actingFor") + " " + t(request.actingFor === "behalf" ? "takeItDown.actingBehalf" : "takeItDown.actingSelf")),
    node(doc, "p", request.locations, "take-it-down-text"),
    ...(request.details ? [node(doc, "p", request.details, "take-it-down-text")] : []),
    ...(request.signature || request.contact
      ? [node(doc, "p", t("takeItDown.signedBy", { name: request.signature ?? "?", contact: request.contact ?? "?" }))]
      : []),
  ];
}

// ---- what to remove --------------------------------------------------------

                                                                            
                   
                                         
                                      
                                        
                                            
                                         
 
                                                                             

const onPost = (picture             , post          )          => picture.places.some((place) => place.postId === post.id);

function postItem(desk      , requestId        , post          , pictures                     )                                          {
  const words = t("takeItDown.holdPost", { post: post.id, name: post.by ?? "?" });
  const { row, input } = tick(desk, "checkbox", words, `${requestId}:post:${post.id}`, true);
  // The link next to it says the same words, so the box keeps them for
  // screen readers only.
  row.lastElementChild?.setAttribute("class", "visually-hidden"); // i18n-ignore: class name
  const item = node(desk.doc, "li", undefined, "removal-post");
  const line = node(desk.doc, "div", undefined, "removal-row");
  line.append(row, besideLink(desk.doc, words, post.url), ...(post.hidden ? [node(desk.doc, "span", t("takeItDown.postHidden"), "muted")] : []));
  item.append(line, ...pictures.flatMap(({ picture, number }) => pictureViewer(desk, requestId, picture, number) ?? []));
  return { item, choice: { id: post.id, input } };
}

function section(doc          , title        , items                        , tag               = "ul")                {
  if (!items.length) return [];
  const list = node(doc, tag, undefined, "removal-list");
  list.append(...items);
  return [node(doc, "h5", title), list];
}

function choicesFor(desk      , request             )          {
  const { doc } = desk;
  const numbered = request.pictures.map((picture, index) => ({ picture, number: index + 1 }));
  const postOf = ({ picture }          ) => request.posts.find((post) => onPost(picture, post));
  const posts = request.posts.map((post) => postItem(desk, request.id, post, numbered.filter((one) => postOf(one) === post)));
  const loose = numbered.filter((one) => !postOf(one)).map(({ picture, number }) => reportedPicture(desk, request.id, picture, number));
  const copies = request.copies.map((copy, index) => copyQuestion(desk, request.id, copy, request.pictures.length + index + 1));
  const other = textField(desk, t("takeItDown.postNumbers"), request.id + ":numbers", { inputmode: "text", autocomplete: "off" });
  const gone = postIdsIn(request.locations).filter((id) => !request.posts.some((post) => post.id === id));
  const searching = request.pictures.filter((picture) => picture.searched === false).length;
  return {
    parts: [
      ...section(doc, t("takeItDown.namedPosts"), posts.map((post) => post.item)),
      ...(gone.length ? [node(doc, "p", t("takeItDown.postsGone", { posts: gone.join(", ") }), "muted")] : []),
      other.field,
      ...section(doc, t("takeItDown.otherPictures"), loose.map((picture) => picture.item)),
      ...section(doc, t("takeItDown.copiesTitle"), copies.map((copy) => copy.item), "div"),
      ...(searching ? [node(doc, "p", t("takeItDown.searching", { count: searching }), "muted")] : []),
    ],
    posts: posts.map((post) => post.choice),
    otherPosts: other.input,
    pictures: loose.map((picture) => picture.choice),
    copies: copies.map((copy) => copy.choice),
  };
}

// What "remove" sends. A copy nobody decided is in neither list, so it stays
// a question on the desk.
export function removalBody(choices                                                               )                                                            {
  const ticked = choices.posts.filter((post) => post.input.checked).map((post) => post.id);
  return {
    postIds: [...new Set([...ticked, ...readPostNumbers(choices.otherPosts.value)])],
    pictures: [
      ...choices.pictures.filter((picture) => picture.input.checked).map((picture) => picture.key),
      ...choices.copies.filter((copy) => copy.remove.checked).map((copy) => copy.key),
    ],
    keep: choices.copies.filter((copy) => copy.keep.checked && !copy.remove.checked).map((copy) => copy.key),
  };
}

function decisionButtons(desk      , request             , choices         )              {
  const row = node(desk.doc, "div", undefined, "removal-row removal-decide");
  row.append(
    confirmButton(desk, t("common.remove"), request.id + ":remove", "danger", async () => {
      const reply = await desk.tools.send(base(request.id) + "/remove", { method: "POST", body: removalBody(choices) });
      desk.say(t("takeItDown.removedDone", { posts: Number(fieldOf(reply, "posts")) || 0, copies: Number(fieldOf(reply, "copies")) || 0 }));
      await desk.reload();
    }),
    confirmButton(desk, t("takeItDown.decline"), request.id + ":decline", "quiet", async () => {
      await desk.tools.send(base(request.id) + "/decline", { method: "POST" });
      desk.say("#" + request.id + " · " + t("takeItDown.statusDeclined"));
      await desk.reload();
    }),
  );
  return row;
}

// ---- the item --------------------------------------------------------------

function decidedLines(desk      , request             )                {
  const { doc } = desk;
  const counts = request.status === "removed" ? " · " + t("takeItDown.removedCounts", { posts: request.removedPosts, copies: request.removedCopies }) : "";
  const decided = node(doc, "p", t("takeItDown.decided", { who: request.decidedBy ?? "?", date: when(request.decidedAt) }) + counts, "muted");
  const decide = async (body                                      )                => {
    const reply = await desk.tools.send(base(request.id) + "/copies", { method: "POST", body });
    desk.say(t("takeItDown.copiesDone", { removed: Number(fieldOf(reply, "removed")) || 0, kept: Number(fieldOf(reply, "kept")) || 0 }));
    await desk.reload();
  };
  const copies = request.status === "removed" ? request.copies.map((copy, index) => lateCopy(desk, request.id, copy, index + 1, decide)) : [];
  return [decided, ...section(doc, t("takeItDown.copiesTitle"), copies, "div")];
}

export function requestItem(desk      , request             )                {
  const { doc } = desk;
  const open = request.status === "open";
  const item = node(doc, "li", undefined, open ? "take-it-down-item is-open" : "take-it-down-item");
  const head = node(doc, "h4", "#" + request.id + " · " + statusText(request.status) + " · " + t("takeItDown.received", { date: when(request.submittedAt) }));
  // Where the focus goes when the button somebody used is gone.
  head.setAttribute("tabindex", "-1");
  head.setAttribute(FOCUS_KEY, String(request.id));
  item.append(head);
  const packet = desk.owner ? [packetTool(desk, request.id)] : [];
  if (!open) {
    item.append(...decidedLines(desk, request), ...requestWords(doc, request), ...packet);
    return item;
  }
  const choices = choicesFor(desk, request);
  item.append(
    ...stateLines(desk, request), ...requestWords(doc, request), ...choices.parts,
    decisionButtons(desk, request, choices), node(doc, "p", t("takeItDown.removeHint"), "muted"), ...packet,
  );
  return item;
}
