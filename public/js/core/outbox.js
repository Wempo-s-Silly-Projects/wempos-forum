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

// Everything a member does without a signal waits here and goes out by itself:
// new posts, replies, pictures, polls, edits, votes, reactions, saves, deletes.
//
// Nothing is lost: a thing is written down before the first try, and leaves
// after the forum said yes. No answer, or trouble on the forum's side, keeps
// it. A clear no is shown to the member, who decides. Pressing "throw away" is
// the only other way out.
//
// Nothing is doubled: a post carries the same Idempotency-Key on every try, an
// edit says which text it started from (api/post-edit.js), a vote or a save
// sets a state, and a delete that was done already is a 404.
//
// Order: what belongs to the same post goes one after the other. A reply to a
// post that isn't out yet has that post's key as its `target`, and waits for
// its number.
//
// Nobody else can read it: each one is locked with the member's own key
// (offline-store.js). Outside the lock are only its key, whose it is (a hash),
// when it was written, and `rev`, which goes up with each change so two tabs
// never undo each other's.
import { uploadBody } from "./composer-files.js";
import { currentOwner, lineKey, oldOutboxStore, outboxStore, ownerName, pictureStore, readingOwner } from "./offline-store.js";

const LOCK = "wempos-forum-outbox";
const SYNC_TAG = "forum-outbox"; // public/sw.js listens for it
const DAY_MS = 24 * 60 * 60 * 1000;
/** After this long it isn't sent without asking again. */
export const ASK_AGAIN_MS = 14 * DAY_MS;
const DONE_KEPT_MS = 7 * DAY_MS;
const OTHERS_KEPT_MS = 90 * DAY_MS;
const TEXT_TIMEOUT_MS = 30_000;
const PICTURES_TIMEOUT_MS = 180_000;
const MAX_REASON = 300;
const IV_BYTES = 12;
const MOST_ROUNDS = 8;
const [UNAUTHORIZED, NOT_FOUND, TIMEOUT, CONFLICT, GONE, TOO_MANY, SERVER_ERROR] = [401, 404, 408, 409, 410, 429, 500];
// How Chromium, Firefox and WebKit say that no answer came.
const NO_ANSWER = /failed to fetch|networkerror|network error|load failed|network connection/i;
/** Kinds that make a post, so others can hang on them. */
const MAKES_POST = ["post", "reply"];

/** True when no answer came at all. A bug of ours must still show as one. */
export const isNetworkFailure = (error, isOffline = globalThis.navigator?.onLine === false) =>
  error instanceof TypeError && error.status === undefined && (isOffline || NO_ANSWER.test(error.message));

// ---- Locked away

const encoder = new TextEncoder();
const lockFor = (key, iv) => ({ name: "AES-GCM", iv, additionalData: encoder.encode(key) });

async function seal(secret, key, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  return { iv, data: await crypto.subtle.encrypt(lockFor(key, iv), secret, bytes) };
}
const unseal = (secret, key, { iv, data }) => crypto.subtle.decrypt(lockFor(key, iv), secret, data);

async function sealed({ key, owner, at, rev, ...content }, secret) {
  return { key, owner, at, rev, box: await seal(secret, key, encoder.encode(JSON.stringify(content))) };
}

/** The item in a record. Null: it's done, or this member can't open it. */
async function opened(record, secret) {
  if (!record?.box) return null;
  try {
    const { box, ...rest } = record;
    return { ...rest, ...JSON.parse(new TextDecoder().decode(await unseal(secret, record.key, box))) };
  } catch {
    return null;
  }
}

async function need() {
  const owner = currentOwner();
  const secret = owner && await lineKey();
  if (!secret) throw new Error("nothing can wait in this browser");
  return { owner, secret };
}

const recordsOf = async (owner) => (await outboxStore().all()).filter((record) => record.owner === owner).sort((a, b) => a.at - b.at);

async function itemsOf(owner, secret) {
  const items = await Promise.all((await recordsOf(owner)).map((record) => opened(record, secret)));
  return items.filter(Boolean);
}

/** Changes one item; change(item) answers the new one, or null to leave it. Answers what's there now, or null when it's gone. */
async function update(key, secret, change) {
  for (;;) {
    const record = await outboxStore().get(key);
    const item = await opened(record, secret);
    const next = item && change(item);
    if (!next) return item;
    const written = { ...next, key, rev: record.rev + 1 };
    if (await outboxStore().swap(key, record.rev, await sealed(written, secret))) return written;
  }
}

async function remove(key) {
  await outboxStore().remove(key);
  await pictureStore().remove(key);
}

// ---- Writing something down

/** A service worker with Background Sync wakes an open tab when the line is back. */
async function askForSync() {
  const { sync } = await globalThis.navigator?.serviceWorker?.ready ?? {};
  await sync?.register(SYNC_TAG);
}

async function keepPictures(key, owner, secret, files) {
  if (!files.length) return;
  const boxes = [];
  for (const file of files) boxes.push(await seal(secret, key, await file.arrayBuffer()));
  await pictureStore().set(key, { owner, at: Date.now(), boxes });
}

async function picturesOf({ key, files = [] }, secret) {
  if (!files.length) return [];
  const { boxes = [] } = await pictureStore().get(key) ?? {};
  if (boxes.length !== files.length) return null;
  return Promise.all(boxes.map(async (box, index) => new File([await unseal(secret, key, box)], files[index].name, files[index])));
}

const isUntried = (item) => item.state === "failed" || !item.tried;
const isWritable = ({ kind }) => MAKES_POST.includes(kind) || kind === "edit";

/** An edit of something that waits itself changes that; a second edit of a post takes the first one's place while that never left. */
async function mergeEdit(content, secret, owner) {
  if (content.kind !== "edit") return null;
  const items = await itemsOf(owner, secret);
  const earlier = typeof content.target === "string" ? items.find(({ key }) => key === content.target)
    : items.findLast(({ kind, target }) => kind === "edit" && target === content.target);
  if (!earlier || !isWritable(earlier)) return null;
  if (earlier.kind === "edit" && !isUntried(earlier)) return { after: earlier.key };
  // A failed edit was refused, so the new one starts from what the member sees now.
  const base = earlier.kind === "edit" && earlier.state === "waiting" ? earlier.base : content.base;
  let isMerged = false;
  await update(earlier.key, secret, (item) => {
    isMerged = MAKES_POST.includes(item.kind) || isUntried(item);
    if (!isMerged) return null;
    return { ...item, body: content.body, ...(item.kind === "edit" ? { base, after: item.state === "failed" ? null : item.after } : {}), state: "waiting", tried: item.kind === "edit" ? false : item.tried, error: null, code: null };
  });
  return isMerged ? { key: earlier.key } : mergeEdit(content, secret, owner);
}

/**
 * Writes one thing down. Throws when this browser can't keep it.
 *   { kind: "post", body, board, gifs, poll }   files: its pictures, ready to upload
 *   { kind: "reply", target, threadId, body, gifs }
 *   { kind: "edit", target, body, base }        base: { text, at }, see baseOf()
 *   { kind: "delete", target }
 *   { kind: "set", target, slot, path, method, data }   the last one per slot counts; "{post}" in path is the post's number
 * target: a post's number, or the key of one that waits here.
 */
export async function writeDown(content, files = [], now = Date.now()) {
  const { owner, secret } = await need();
  const merged = await mergeEdit(content, secret, owner);
  if (merged?.key) return { ...await opened(await outboxStore().get(merged.key), secret), isMerged: true };
  const key = content.kind === "set" ? await ownerName(`${owner}:${content.slot}:${content.target}`) : crypto.randomUUID();
  const last = (await recordsOf(owner)).at(-1)?.at ?? 0;
  const item = {
    ...content, ...merged, key, owner, at: Math.max(now, last + 1), writtenAt: now, state: "waiting",
    files: files.map(({ name, type, lastModified }) => ({ name, type, lastModified })),
  };
  try {
    // First the pictures: an item without them could never go out.
    await keepPictures(key, owner, secret, files);
    let isWritten = false;
    while (!isWritten) {
      const rev = (await outboxStore().get(key))?.rev ?? 0;
      item.rev = rev + 1;
      isWritten = await outboxStore().swap(key, rev, await sealed(item, secret));
    }
  } catch (error) {
    await pictureStore().remove(key).catch(() => {});
    throw error;
  }
  askForSync().catch(() => {});
  globalThis.navigator?.storage?.persist?.().catch(() => {});
  return item;
}

/** What an edit starts from, for a post as the forum sent it. */
export async function baseOf(body, editedAt = null) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(body)));
  return { text: [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join(""), at: editedAt };
}

// ---- Looking, and deciding

/** Everything this member has waiting, oldest first. The offline page may look too. */
export async function waiting() {
  try {
    const owner = await readingOwner();
    const secret = owner && await lineKey();
    return secret ? await itemsOf(owner, secret) : [];
  } catch {
    return [];
  }
}

const hangsOn = (key) => (item) => item.target === key || item.after === key;

/** An edit that came after this one takes over what it started from. */
async function passOn(item, items, secret) {
  for (const next of items.filter(({ after }) => after === item.key)) {
    await update(next.key, secret, (found) => ({ ...found, base: item.base, after: null }));
  }
}

/** Throws one away, with what hangs on it. Answers how many went. A post that may have arrived is taken back. */
export async function throwAway(key) {
  const owner = await readingOwner();
  const secret = await lineKey();
  const items = secret ? await itemsOf(owner, secret) : [];
  const item = items.find((one) => one.key === key);
  if (!item) return 0;
  let gone = 1;
  if (item.madeId) {
    // Its post is out already; only what came after that goes.
    await outboxStore().set(key, { key, owner, at: item.at, rev: item.rev + 1, doneAt: Date.now(), madeId: item.madeId });
    return gone;
  }
  if (item.kind === "edit") await passOn(item, items, secret);
  else for (const next of items.filter(hangsOn(key))) gone += await throwAway(next.key);
  const left = await update(key, secret, (found) => (MAKES_POST.includes(found.kind) && found.tried
    ? { key, owner, at: found.at, writtenAt: found.writtenAt, kind: "take-back", state: "waiting" } : null));
  if (left?.kind === "take-back") await pictureStore().remove(key);
  else await remove(key);
  return gone;
}

/** Other words for a post, reply or edit that waits or was refused. It goes back in line. */
export async function reword(key, body) {
  const secret = await lineKey();
  let left = null; // an edit that may have arrived: the new words go after it
  const changed = await update(key, secret, (item) => {
    left = item.kind === "edit" && !isUntried(item) ? item : null;
    return left ? null : { ...item, body, state: "waiting", error: null, code: null };
  });
  return left ? writeDown({ kind: "edit", target: left.target, threadId: left.threadId, body, base: null }) : changed;
}

/** Try a refused one again. isOver: an edit goes over whatever is there now, and a post does without pictures this device lost. */
export async function tryAgain(key, { isOver = false, now = Date.now() } = {}) {
  const secret = await lineKey();
  return update(key, secret, (item) => ({ ...item, writtenAt: now, state: "waiting", error: null, code: null, ...(isOver ? { base: null, files: item.code === "pictures_gone" ? [] : item.files } : {}) }));
}

// ---- Sending

const PATHS = {
  post: () => ["/api/posts", "POST"], reply: (id) => [`/api/posts/${id}/replies`, "POST"], edit: (id) => [`/api/posts/${id}`, "PATCH"],
  delete: (id) => [`/api/posts/${id}`, "DELETE"], poll: (id) => [`/api/posts/${id}/poll`, "POST"],
  set: (id, { path, method }) => [path.replace("{post}", id), method], "take-back": (_, { key }) => [`/api/posts/sent/${key}`, "DELETE"],
};
const dataOf = (item, files) => {
  if (MAKES_POST.includes(item.kind)) return uploadBody({ ...item, files });
  if (item.kind === "edit") return { body: item.body, ...(item.base ? { base: item.base } : {}) };
  return item.kind === "poll" ? item.poll : item.data;
};

/** One request for one item. `ask` is api(). */
function carry(ask, item, id, files) {
  const [path, method] = PATHS[item.kind](id, item);
  return ask(path, {
    method, body: dataOf(item, files), idempotent: true, ...(MAKES_POST.includes(item.kind) ? { idempotencyKey: item.key } : {}),
    signal: globalThis.AbortSignal?.timeout?.(files.length ? PICTURES_TIMEOUT_MS : TEXT_TIMEOUT_MS),
  });
}

/** What a failed try means: done already, wait ("stop": nothing else will work now either; "later": only this one), or a clear no. */
function verdict(item, error, parent) {
  const { status, code } = error;
  if (status === undefined) return isNetworkFailure(error) || ["TimeoutError", "AbortError"].includes(error.name) ? "stop" : "refused";
  if ((MAKES_POST.includes(item.kind) && status === GONE) || (["delete", "take-back"].includes(item.kind) && status === NOT_FOUND)) return "done";
  // It got its poll the first time.
  if (item.kind === "poll" && status === CONFLICT) return "done";
  if (status === UNAUTHORIZED || code === "csrf_stale") return "signed-out";
  // An answer that isn't the forum's (a hotel's Wi-Fi page) says nothing.
  if (error.isUnreadable || status < 400) return "stop";
  if (code === "post_processing" || code === "slow_mode" || status === TIMEOUT) return "later";
  if (status === TOO_MANY) return "stop";
  if (status >= SERVER_ERROR) return "trouble";
  // Its post waits for staff; once that's up, this can go too.
  if (parent?.isHeld && [400, NOT_FOUND].includes(status)) return "later";
  return "refused";
}

const refuse = (item, secret, error, code = null) => update(item.key, secret, (found) => (found.rev === item.rev
  ? { ...found, state: "failed", error: String(error).slice(0, MAX_REASON), code } : null));

/** Still waiting, and this is why. A missing line needs no words. */
const note = (item, secret, { message, code, status }, parent) => (status === undefined ? null : update(item.key, secret, (found) => (found.rev === item.rev
  ? { ...found, error: message.slice(0, MAX_REASON), code: parent?.isHeld && status === NOT_FOUND ? "parent_held" : code ?? null } : null)));

/** The forum has it. False: it was changed in the meantime, so there's more to send. */
async function finish(item, answer, items, secret) {
  const { key, owner, at, rev } = item;
  if (MAKES_POST.includes(item.kind)) {
    const id = answer?.id ?? null;
    // Its number stays for a while: what hangs on it needs it.
    const next = item.poll && id ? await sealed({ key, owner, at, rev: rev + 1, writtenAt: item.writtenAt, kind: "poll", target: id, madeId: id, poll: item.poll, state: "waiting" }, secret)
      : { key, owner, at, rev: rev + 1, doneAt: Date.now(), madeId: id, isHeld: answer?.held === true };
    if (!(await outboxStore().swap(key, rev, next))) return false;
    await pictureStore().remove(key);
    return !item.poll || !id;
  }
  const tellLater = async (all) => {
    for (const later of all.filter(({ after }) => after === key)) await update(later.key, secret, (found) => ({ ...found, base: answer?.base ?? null, after: null }));
  };
  if (item.kind === "edit") await tellLater(items);
  const left = item.madeId ? { key, owner, at, rev: rev + 1, doneAt: Date.now(), madeId: item.madeId } : undefined;
  if (!(await outboxStore().swap(key, rev, left))) return false;
  // One more may have come in just now.
  if (item.kind === "edit") await tellLater(await itemsOf(owner, secret));
  // Whatever else waited for a post that's gone now has nowhere to go.
  if (item.kind === "delete") for (const other of items.filter(({ target, kind }) => target === item.target && ["edit", "set"].includes(kind))) await remove(other.key);
  return true;
}

/** An earlier version of this post did arrive, so the newer words go out as an edit of it. */
async function turnIntoEdit(item, { sentAs, base }, secret) {
  const { key, owner, at, rev, writtenAt, body } = item;
  const next = { key, owner, at, rev: rev + 1, writtenAt, kind: "edit", target: sentAs, madeId: sentAs, body, base, state: base ? "waiting" : "failed", code: base ? null : "edit_conflict" };
  if (await outboxStore().swap(key, rev, await sealed(next, secret))) await pictureStore().remove(key);
}

/** Where an item goes: { id, parent }, or { isBlocked } while its post isn't out, or { isLost } when it never will be. */
async function placeOf(item, secret) {
  if (typeof item.target !== "string") return { id: item.target };
  const record = await outboxStore().get(item.target);
  const parent = record?.box ? await opened(record, secret) : record;
  if (!parent || (parent.doneAt && !parent.madeId) || parent.kind === "take-back") return { isLost: true };
  return parent.madeId ? { id: parent.madeId, parent } : { isBlocked: true };
}

/** Sends one item: { outcome: "sent" | "refused" | "gone" | "later" | "trouble" | "stop" | "signed-out", answer, error }. */
async function sendOne(key, ask, owner, secret, now) {
  let answer = null;
  for (let round = 0; round < MOST_ROUNDS; round += 1) {
    const found = await opened(await outboxStore().get(key), secret);
    if (!found) return { outcome: "gone" };
    if (found.state !== "waiting") return { outcome: "refused", error: Object.assign(new Error(found.error), { code: found.code }) };
    const { id, parent, isBlocked, isLost } = await placeOf(found, secret);
    if (isBlocked) return { outcome: "later" };
    if (found.after) {
      const before = await opened(await outboxStore().get(found.after), secret);
      if (before?.state === "waiting") return { outcome: "later" };
      if (before) {
        await passOn(before, [found], secret);
        continue;
      }
    }
    const files = await picturesOf(found, secret);
    const problem = [[isLost, "parent_gone"], [found.after, "edit_conflict"], [now - found.writtenAt > ASK_AGAIN_MS, "too_old"], [!files, "pictures_gone"]].find(([is]) => is);
    if (problem) {
      await refuse(found, secret, "", problem[1]);
      return { outcome: "refused", error: Object.assign(new Error(""), { code: problem[1] }) };
    }
    // From here on nobody knows whether it arrived until the forum says so.
    // A full device can't even note that; sending it is worth more.
    const item = found.tried ? found : await update(key, secret, (one) => ({ ...one, tried: true })).catch(() => found);
    if (!item) return { outcome: "gone" };
    if (item !== found && item.rev !== found.rev + 1) continue;
    if (currentOwner() !== owner) return { outcome: "stop" };
    try {
      const said = await carry(ask, item, id, files);
      if (item.kind !== "poll" || !answer) answer = said;
    } catch (error) {
      if (error.status === CONFLICT && error.sentAs) {
        await turnIntoEdit(item, error, secret);
        continue;
      }
      const outcome = verdict(item, error, parent);
      if (outcome === "refused") {
        const items = await itemsOf(owner, secret);
        const isReplaced = item.kind === "edit" && items.some(({ after }) => after === key);
        await refuse(item, secret, error.message, error.code);
        // A newer edit of the same post is waiting: that one counts.
        if (isReplaced) await throwAway(key);
        // The post itself is out; only its poll wasn't taken, and that stays in the line.
        if (answer) return { outcome: "sent", item, answer: { ...answer, isPollRefused: true } };
      } else if (outcome !== "done") await note(item, secret, error, parent);
      if (outcome !== "done") return { outcome, error };
    }
    if (await finish(item, answer, await itemsOf(owner, secret), secret)) return { outcome: "sent", item, answer };
  }
  return { outcome: "later" };
}

// Without Web Locks two tabs can send the same thing; the forum sorts that out.
const alone = (key, work) => (globalThis.navigator?.locks ? navigator.locks.request(`${LOCK}:${key}`, work) : work());

/** What has to be out before one of them: its post, and what came earlier for the same post. */
function neededFor(key, items) {
  const needed = new Set();
  const add = (wanted) => {
    const item = items.find((one) => one.key === wanted);
    if (!item || needed.has(wanted)) return;
    needed.add(wanted);
    if (typeof item.target === "string") add(item.target);
    if (item.kind === "edit" || item.kind === "delete" || item.kind === "set") {
      for (const other of items) if (other.target === item.target && other.at < item.at && other.kind !== "reply") add(other.key);
    }
  };
  add(key);
  return needed;
}

const laneOf = (item) => (item.kind === "reply" ? item.key : String(item.target ?? item.key));

/**
 * Sends what waits, oldest first, until the signal is gone again.
 * only: the key of the one somebody is waiting for; the rest stays.
 * Answers [{ item, outcome, answer, error }].
 */
export async function sendWaiting(ask, { only = null, now = Date.now() } = {}) {
  const owner = currentOwner();
  const secret = owner && await lineKey(() => ask("/api/me/line-key")).catch(() => null);
  if (!secret) return [];
  const items = await itemsOf(owner, secret);
  const needed = only && neededFor(only, items);
  const results = [];
  const stuck = new Set();
  let troubles = 0;
  for (const item of items.filter(({ key, state }) => state === "waiting" && (!needed || needed.has(key)))) {
    if (currentOwner() !== owner) break;
    if (stuck.has(laneOf(item))) continue;
    // Trouble with this browser's storage: it's still written down, so it's tried again later.
    const result = await alone(item.key, () => sendOne(item.key, ask, owner, secret, now)).catch((error) => ({ outcome: "stop", error }));
    if (result.outcome !== "gone") results.push({ ...result, item: result.item ?? item });
    troubles = result.outcome === "trouble" ? troubles + 1 : 0;
    if (["stop", "signed-out"].includes(result.outcome) || troubles > 1) break;
    if (["later", "trouble"].includes(result.outcome)) stuck.add(laneOf(item));
  }
  return results;
}

// Tries of things this browser couldn't write down: the same thing again has the same key.
const unkept = new Map();
const printOf = (content, files) => JSON.stringify([content, files.map(({ name, size, lastModified }) => [name, size, lastModified])]);

/** Nothing can be kept here (full, or a private window), so it's now or never. */
async function sendUnkept(ask, content, files) {
  const print = printOf(content, files);
  const key = unkept.get(print) ?? crypto.randomUUID();
  unkept.set(print, key);
  try {
    const answer = await carry(ask, { ...content, key }, content.target, files);
    if (content.poll) await carry(ask, { kind: "poll", poll: content.poll }, answer.id, []).catch((error) => { if (error.status !== CONFLICT) throw error; });
    unkept.delete(print);
    return answer;
  } catch (error) {
    if (error.status >= 400 && error.status < SERVER_ERROR) unkept.delete(print);
    throw error;
  }
}

/**
 * Does something now if there's a signal, else when it's back.
 * Answers { isWaiting, key, reason } or { answer }; throws the forum's clear no.
 * onKept() runs once it's written down.
 */
export async function sendOrWait(ask, content, files = [], onKept = null) {
  let item;
  try {
    await lineKey(() => ask("/api/me/line-key"));
    item = await writeDown(content, files);
  } catch (error) {
    if (typeof content.target === "string") throw error;
    return { answer: await sendUnkept(ask, content, files) };
  }
  await onKept?.();
  // From here on it's written down, so nothing may say it wasn't.
  const mine = (await sendWaiting(ask, { only: item.key }).catch(() => [])).find((result) => result.item.key === item.key);
  if (mine?.outcome === "refused") {
    if (!item.isMerged) await remove(item.key).catch(() => {});
    throw mine.error;
  }
  if (!mine) {
    // Another tab may have sent it already.
    const record = await outboxStore().get(item.key).catch(() => item);
    if (!record?.box && record !== item) return { answer: { id: record?.madeId ?? null, held: record?.isHeld } };
  }
  return mine?.outcome === "sent" ? { answer: mine.answer } : { isWaiting: true, key: item.key, reason: mine?.error?.status ? mine.error.message : null };
}

// ---- Tidying up

/** Replies that an older version of the forum kept, for anybody to read. */
async function bringOver(owner, secret) {
  const old = await oldOutboxStore()?.all() ?? [];
  for (const { key, owner: whose, targetId, threadId, body, createdAt } of old.filter((item) => item.owner === owner)) {
    const item = { key, owner, at: createdAt, writtenAt: createdAt, rev: 1, kind: "reply", target: targetId, threadId, body, gifs: [], files: [], state: "waiting", tried: true };
    if (whose === owner) await outboxStore().swap(key, 0, await sealed(item, secret));
  }
  if (old.length) await oldOutboxStore().clear();
}

/** Once per sign-in: gets the key, and drops what nobody needs any more. */
export async function tidy(ask, now = Date.now()) {
  const owner = currentOwner();
  const secret = await lineKey(() => ask("/api/me/line-key"));
  if (!secret) return;
  await bringOver(owner, secret);
  const records = await outboxStore().all();
  const items = await itemsOf(owner, secret);
  const isOver = ({ key, owner: whose, at, doneAt }) => (doneAt ? now - doneAt > DONE_KEPT_MS && !items.some(hangsOn(key)) : whose !== owner && now - at > OTHERS_KEPT_MS);
  for (const { key } of records.filter(isOver)) await remove(key);
  // Pictures whose post was never written down: the app was closed in between.
  for (const key of (await pictureStore().keys()).filter((one) => !records.some((record) => record.key === one))) {
    if (now - ((await pictureStore().get(key))?.at ?? now) > DAY_MS) await pictureStore().remove(key);
  }
}
