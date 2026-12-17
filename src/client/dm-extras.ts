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

// DM extras (v4.7): the group-DM and DM-image pieces of the chat widget,
// kept out of chat-widget.js so that file stays focused. Builders return
// nodes (createElement/textContent only) and every request rides the one
// api() wrapper. Images render lazily from the members-only
// /api/dm/images/:id route; a message whose whole body is `[img:<uuid>]` is
// an image (only the upload routes can write that shape).
import { api, fieldOf } from "./api.ts";
import { t, tn } from "./i18n.ts";
import { readEffectsPref, writeEffectsPref } from "./dm-effects.ts";
import { prepareImageUpload } from "./upload-prep.ts";

const IMAGE_TOKEN = /^\[img:([0-9a-f-]{36})\]$/;
const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif";
const GROUP_TITLE_MAX_NAMES = 3;

export interface ConversationRef {
  kind?: unknown;
  id?: unknown;
}

export interface GroupMember {
  id?: unknown;
  username?: string;
}

export interface GroupLike {
  id?: unknown;
  name?: unknown;
  members?: unknown;
  canManage?: unknown;
}

export interface GroupManageOptions {
  viewerId?: unknown;
  onChange: () => unknown;
  onLeft: () => unknown;
  onError: (message: string) => void;
}

const failureText = (error: unknown, fallback: string): string => String(fieldOf(error, "message") || fallback);

const el = <K extends keyof HTMLElementTagNameMap>(tagName: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const safeStorage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

export const conversationBase = (conversation: ConversationRef): string => (conversation?.kind === "group"
  ? `/api/dm/groups/${encodeURIComponent(String(conversation.id))}`
  : `/api/dm/threads/${encodeURIComponent(String(conversation.id))}`);

export const imageIdOf = (body: unknown): string | null => {
  const match = typeof body === "string" ? body.trim().match(IMAGE_TOKEN) : null;
  return match?.[1] ?? null;
};

// A group's label: its name, else the first few member names (the viewer
// left out when known).
export const groupTitle = (group: GroupLike | null | undefined, viewerId: unknown): string => {
  if (typeof group?.name === "string" && group.name.trim()) return group.name.trim();
  const members: GroupMember[] = Array.isArray(group?.members) ? group.members : [];
  const names = members
    .filter((member) => Number(member.id) !== Number(viewerId))
    .map((member) => member.username);
  const shown = names.slice(0, GROUP_TITLE_MAX_NAMES).join(", ");
  return names.length > GROUP_TITLE_MAX_NAMES ? `${shown}, +${names.length - GROUP_TITLE_MAX_NAMES}` : shown;
};

// Fills a message body node with the lazy image; a failed load (removed,
// revoked, blocked) falls back to one quiet line.
export const fillImageBody = (node: HTMLElement, imageId: string, authorName: unknown): HTMLElement => {
  node.classList.add("chat-dm-image-body");
  const img = el("img", "chat-dm-image");
  img.src = "/api/dm/images/" + encodeURIComponent(imageId);
  img.alt = t("dm.imageFrom", { name: authorName || "" });
  img.loading = "lazy";
  img.decoding = "async";
  img.addEventListener("error", () => {
    node.classList.remove("chat-dm-image-body");
    node.replaceChildren(el("span", "chat-dm-image-missing", t("dm.imageUnavailable")));
  }, { once: true });
  node.append(img);
  return node;
};

// The image button: a hidden file input behind a real button; a pick hands
// the File to onFile and resets the input so the same file can go again.
export const buildImageButton = (onFile: (file: File) => void): HTMLSpanElement => {
  const wrap = el("span", "chat-widget-image-wrap");
  const input = el("input", "chat-widget-image-input");
  input.type = "file";
  input.accept = IMAGE_ACCEPT;
  input.hidden = true;
  const button = el("button", "chat-widget-image-button");
  button.type = "button";
  button.setAttribute("aria-label", t("dm.sendImage"));
  button.title = t("dm.sendImage");
  const glyph = el("span", "", "🖼");
  button.append(glyph);
  glyph.setAttribute("aria-hidden", "true");
  button.addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    const file = input.files && input.files[0];
    input.value = "";
    if (file) onFile(file);
  });
  wrap.append(input, button);
  return wrap;
};

export const uploadDmImage = async (conversation: ConversationRef, file: File): Promise<unknown> => {
  const form = new FormData();
  // Upload safety pipeline: byte-check, strip metadata, shrink photos.
  form.append("image", await prepareImageUpload(file));
  return api(`${conversationBase(conversation)}/images`, { method: "POST", body: form });
};

// The New-group strip: a native <details> holding the usernames list and the
// optional name. onCreated receives the new group's id.
export const buildNewGroupForm = (onCreated: (id: unknown) => unknown, onError: (message: string) => void): HTMLDetailsElement => {
  const details = el("details", "chat-widget-new-group");
  details.append(el("summary", "chat-widget-new-group-summary", t("dm.newGroup")));
  const form = el("form", "chat-widget-new-group-form");
  const members = el("input", "chat-widget-new-group-members");
  members.type = "text";
  members.required = true;
  members.autocomplete = "off";
  members.placeholder = t("dm.groupMembers");
  members.setAttribute("aria-label", t("dm.groupMembers"));
  const name = el("input", "chat-widget-new-group-name");
  name.type = "text";
  name.maxLength = 60;
  name.placeholder = t("dm.groupName");
  name.setAttribute("aria-label", t("dm.groupName"));
  const submit = el("button", "button button-primary chat-widget-new-group-send", t("dm.createGroup"));
  submit.type = "submit";
  form.append(members, name, submit);
  let inFlight = false;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const usernames = members.value.split(",").map((value) => value.trim().replace(/^@/, "")).filter(Boolean);
    if (inFlight || usernames.length === 0) return;
    inFlight = true;
    submit.disabled = true;
    try {
      const data = await api<{ id?: unknown }>("/api/dm/groups", { method: "POST", body: { usernames, name: name.value } });
      members.value = "";
      name.value = "";
      details.open = false;
      await onCreated(data.id);
    } catch (error) {
      onError(failureText(error, t("dm.groupFailed")));
    } finally {
      inFlight = false;
      submit.disabled = false;
    }
  });
  details.append(form);
  return details;
};

// The group strip above the messages: member count + names, the creator's
// add/remove controls, and Leave for everyone. onChange re-reads the group;
// onLeft returns to the list.
export const buildGroupManage = (group: GroupLike, { viewerId, onChange, onLeft, onError }: GroupManageOptions): HTMLDetailsElement => {
  const base = conversationBase({ kind: "group", id: group.id });
  const strip = el("details", "chat-widget-group-manage");
  const members: GroupMember[] = Array.isArray(group.members) ? group.members : [];
  strip.append(el("summary", "chat-widget-group-count", tn("dm.membersCount", members.length)));
  const list = el("ul", "chat-widget-group-members");
  const run = async (action: () => Promise<void>): Promise<void> => {
    try {
      await action();
    } catch (error) {
      onError(failureText(error, t("dm.manageFailed")));
    }
  };
  for (const member of members) {
    const item = el("li", "chat-widget-group-member", member.username);
    if (group.canManage && Number(member.id) !== Number(viewerId)) {
      const remove = el("button", "chat-widget-group-remove", "×");
      remove.type = "button";
      remove.setAttribute("aria-label", t("dm.removeMember", { name: member.username }));
      remove.addEventListener("click", () => run(async () => {
        await api(`${base}/members/${encodeURIComponent(String(member.id))}`, { method: "DELETE" });
        await onChange();
      }));
      item.append(remove);
    }
    list.append(item);
  }
  strip.append(list);
  if (group.canManage) {
    // v4.31: the creator renames (PATCH; "" clears back to the member names).
    strip.append(buildGroupRename(document, group, {
      onSave: (name: string) => run(async () => {
        await api(base, { method: "PATCH", body: { name } });
        await onChange();
      }),
    }));
    const add = el("form", "chat-widget-group-add");
    const input = el("input", "chat-widget-group-add-input");
    input.type = "text";
    input.autocomplete = "off";
    input.placeholder = t("dm.addMemberPlaceholder");
    input.setAttribute("aria-label", t("dm.addMember"));
    const submit = el("button", "button chat-widget-group-add-send", t("dm.addMember"));
    submit.type = "submit";
    add.append(input, submit);
    add.addEventListener("submit", (event) => {
      event.preventDefault();
      const username = input.value.trim().replace(/^@/, "");
      if (!username) return;
      void run(async () => {
        await api(`${base}/members`, { method: "POST", body: { username } });
        input.value = "";
        await onChange();
      });
    });
    strip.append(add);
  }
  const leave = el("button", "button chat-widget-group-leave", t("dm.leaveGroup"));
  leave.type = "button";
  leave.addEventListener("click", () => {
    if (!window.confirm(t("dm.leaveConfirm"))) return;
    void run(async () => {
      await api(`${base}/leave`, { method: "POST" });
      await onLeft();
    });
  });
  strip.append(leave);
  return strip;
};

// v5.18 "Report this conversation" (1:1 DMs): a reported conversation is the
// only kind staff review and AutoMod can read. The reason is typed into a
// prompt; success relabels the button.
export const buildDmReport = (conversation: ConversationRef, { onError }: { onError: (message: string) => void }): HTMLButtonElement => {
  const button = el("button", "button chat-widget-report", t("dm.reportConversation"));
  button.type = "button";
  button.addEventListener("click", async () => {
    const reason = window.prompt(t("dm.reportPrompt"));
    if (reason === null || !reason.trim()) return;
    button.disabled = true;
    try {
      // The server caps the reason (500 chars) and answers with its message.
      await api(`${conversationBase(conversation)}/reports`, { method: "POST", body: { reason: reason.trim() } });
      button.textContent = t("dm.reportSent");
    } catch (error) {
      button.disabled = false;
      onError(failureText(error, t("dm.manageFailed")));
    }
  });
  return button;
};

// The opt-in Message effects switch (off by default, this device only).
export const effectsEnabled = (): boolean => readEffectsPref(safeStorage());

export const buildEffectsToggle = (onToggle: (on: boolean) => void): HTMLLabelElement => {
  const label = el("label", "chat-widget-effects");
  label.title = t("dm.effectsHint");
  const box = el("input", "chat-widget-effects-box");
  box.type = "checkbox";
  box.checked = effectsEnabled();
  box.addEventListener("change", () => {
    writeEffectsPref(safeStorage(), box.checked);
    onToggle(box.checked);
  });
  label.append(box, el("span", "", t("dm.effects")));
  return label;
};

// Group rename (wave 2026-11-21-26, v4.31): the creator's one-line form in
// the group strip. A pure builder — the caller's onSave does the request
// (PATCH /api/dm/groups/:id via the one api wrapper); this module never
// fetches. The name is trimmed, capped at the server's 60 characters, an
// unchanged name sends nothing, an empty one clears back to the member-list
// title, and the send is single-flight (flag + disabled button).

const GROUP_NAME_MAX_CHARS = 60;

export const buildGroupRename = (
  doc: Document, group: GroupLike | null | undefined, { onSave }: { onSave: (name: string) => unknown },
): HTMLFormElement => {
  const make = <K extends keyof HTMLElementTagNameMap>(tagName: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tagName);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const current = typeof group?.name === "string" ? group.name.trim() : "";
  const form = make("form", "chat-widget-group-rename");
  const input = make("input", "chat-widget-group-rename-input");
  input.type = "text";
  input.autocomplete = "off";
  input.maxLength = GROUP_NAME_MAX_CHARS;
  input.value = current;
  input.placeholder = t("dm.groupNameLabel");
  input.setAttribute("aria-label", t("dm.groupNameLabel"));
  const send = make("button", "button chat-widget-group-rename-send", t("dm.renameGroup"));
  send.type = "submit";
  form.append(input, send);
  let inFlight = false;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = String(input.value ?? "").trim().slice(0, GROUP_NAME_MAX_CHARS);
    if (inFlight || name === current) return;
    inFlight = true;
    send.disabled = true;
    try {
      await onSave(name);
    } finally {
      inFlight = false;
      send.disabled = false;
    }
  });
  return form;
};
