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

// Removal requests sent by email (47 USC 223a, TAKE IT DOWN Act). Each mail
// becomes the same kind of request as the form's (api/removal-clock.ts).
//
// - Only the first 128 KB are read, and only text parts are ever decoded.
//   Attachments and inline pictures are skipped by their headers.
// - A mail that misses something is still filed: a person has to look at it.
// - Nothing here logs an address, a subject or any words from the mail.
// - The free plan gives 10 ms of CPU, so every step is linear in the mail.
//   readPlaces() isn't on one huge line, so it only sees short pieces.
//
// Cloudflare docs, read 2026-12-26:
// https://developers.cloudflare.com/email-service/api/route-emails/email-handler/
// https://developers.cloudflare.com/email-service/reference/headers/
// reply() works once per mail, needs a Message-ID and a DMARC pass on the
// incoming mail, and throws otherwise. setReject() is a permanent (5xx) no.
import { forumDb } from "./core/forum-db.ts";
import { nowSeconds, sha256Hex } from "./core/crypto.ts";
import { configuredOrigin } from "./core/site.ts";
import { fileRemovalRequest, readPlaces, type Filed, type MissingPart, type RemovalFiling } from "./removal-clock.ts";
import { MAX_CONTACT, MAX_DETAILS, MAX_LOCATIONS, MAX_SIGNATURE } from "./take-it-down.ts";

export const MAX_RAW_BYTES = 128 * 1024;
export const MAX_EMAILS_PER_DAY = 40;
export const MAX_EMAILS_PER_SENDER = 5;
export const NO_LINK_TEXT = "(no link given, read the message below)";
const MAX_DEPTH = 3;
const MAX_PARTS = 100;
const MAX_PIECES = 20_000;
const MAX_HEADER = 4000;
const MAX_OWN_TEXT = 32 * 1024;
const MAX_LINE = 300;
const MAX_LINKS_CHECKED = 150;
const MAX_LINK = 500;

export interface ParsedRemovalEmail {
  readonly subject: string;
  readonly fromName: string;
  readonly fromAddress: string;
  readonly messageId: string;
  readonly date: string;
  readonly hasReferences: boolean;
  readonly bodyHead: string; // the first 4 KB after the headers, only for telling mails apart
  readonly text: string; // everything readable, quoted mails too: searched for links
  readonly ownText: string; // what the sender wrote, without quoted earlier mails
  readonly signature: string | null;
  readonly goodFaith: boolean;
  readonly actingFor: "self" | "behalf";
  readonly cut: boolean; // the mail was longer than we read
}

// ---- bytes and text --------------------------------------------------------

// One character per byte, for string searches. Spreading the bytes is 9x slower.
function toBinary(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += 8192) text += Reflect.apply(String.fromCharCode, null, bytes.subarray(at, at + 8192));
  return text;
}

function toBytes(binary: string): Uint8Array {
  const bytes = new Uint8Array(binary.length);
  for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
  return bytes;
}

// `stream` forgives a character cut in half at the end of a long mail.
function decodeText(bytes: Uint8Array, charset: string): string {
  for (const label of [charset || "utf-8", "utf-8", "windows-1252"]) {
    try {
      return new TextDecoder(label, { fatal: true, ignoreBOM: false }).decode(bytes, { stream: bytes.length > 4096 });
    } catch { /* an unknown charset or the wrong one: try the next */ }
  }
  return new TextDecoder().decode(bytes);
}

// Quoted-printable in one pass. In headers "_" means a space.
function decodeQuoted(text: string, header = false): Uint8Array {
  const joined = text.replace(/=\r?\n/g, "");
  const digit = (at: number): number => "0123456789abcdef".indexOf(joined.charAt(at).toLowerCase() || "?");
  const bytes = new Uint8Array(joined.length);
  let size = 0;
  for (let at = 0; at < joined.length; at += 1) {
    const code = joined.charCodeAt(at);
    const escaped = code === 61 && digit(at + 1) >= 0 && digit(at + 2) >= 0;
    bytes[size++] = escaped ? digit(at + 1) * 16 + digit(at + 2) : header && code === 95 ? 32 : code;
    if (escaped) at += 2;
  }
  return bytes.subarray(0, size);
}

function decodeBase64(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]+/g, "");
  // One leftover character can't be a byte: a mail that was cut short.
  return toBytes(atob(clean.length % 4 === 1 ? clean.slice(0, -1) : clean));
}

// Line breaks stay, other control characters go.
const cleanText = (text: string): string =>
  // eslint-disable-next-line no-control-regex -- dropping control characters is the point
  text.replace(/\r\n?|[\u2028\u2029]/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f\u00a0]+/g, " ");
const oneLine = (text: string): string => cleanText(text).replace(/\s+/g, " ").trim();
const clip = (text: string, limit: number): string => text.slice(0, limit).toWellFormed().trim();

// Raw header bytes to words, with RFC 2047 names (=?utf-8?B?...?=).
function decodeHeader(raw: string): string {
  const joined = raw.replace(/\?=\s{1,20}=\?/g, "?==?");
  const words = joined.replace(/=\?([^?\s]{1,40})\?([bq])\?([^?]{0,400})\?=/gi, (_whole, charset: string, kind: string, data: string) =>
    decodeText(kind.toLowerCase() === "b" ? decodeBase64(data) : decodeQuoted(data, true), charset.split("*")[0] ?? ""));
  // Bytes above 0x7f only stay byte-sized when no encoded word was decoded.
  return oneLine(words === joined ? decodeText(toBytes(joined), "utf-8") : words);
}

// ---- MIME ------------------------------------------------------------------

interface Part { readonly headers: ReadonlyMap<string, string>; readonly body: string }
interface Leaf { readonly html: boolean; readonly encoding: string; readonly charset: string; readonly body: string }

// `part` and the body it returns both start with the line break before them,
// so an empty header block and a boundary on the first line need no special case.
function splitPart(part: string): Part {
  const crlf = part.indexOf("\n\r\n");
  const lf = part.indexOf("\n\n");
  const useLf = lf >= 0 && (crlf < 0 || lf < crlf);
  const end = useLf ? lf : crlf;
  const headers = new Map<string, string>();
  // Folded lines belong to the one above. The first of a repeated header counts.
  for (const line of (end < 0 ? part : part.slice(0, end)).replace(/\r?\n[ \t]+/g, " ").split("\n")) {
    const colon = line.indexOf(":");
    const name = colon > 0 && colon <= 100 ? line.slice(0, colon).trim().toLowerCase() : "";
    if (name && !headers.has(name)) headers.set(name, line.slice(colon + 1, colon + 1 + MAX_HEADER).trim());
  }
  return { headers, body: end < 0 ? "" : part.slice(end + (useLf ? 1 : 2)) };
}

function splitMultipart(body: string, boundary: string, limit: number): string[] {
  const parts: string[] = [];
  const mark = `\n--${boundary}`;
  let start = -1;
  let at = body.indexOf(mark);
  while (at >= 0 && parts.length < limit) {
    const after = at + mark.length;
    const last = body.startsWith("--", after);
    const lineEnd = body.indexOf("\n", after);
    if (!last && lineEnd >= 0 && body.slice(after, lineEnd).trim()) {
      at = body.indexOf(mark, after);
      continue;
    }
    if (start >= 0) parts.push(body.slice(start, at));
    if (last || lineEnd < 0) return parts;
    start = lineEnd;
    at = body.indexOf(mark, lineEnd);
  }
  // No closing line: the mail was cut short, so the last part ends with it.
  if (start >= 0 && parts.length < limit) parts.push(body.slice(start));
  return parts;
}

const paramOf = (value: string, name: "boundary" | "charset"): string => {
  const match = new RegExp(`\\b${name}\\s{0,5}=\\s{0,5}(?:"([^"]{1,200})"|([^\\s;"]{1,200}))`, "i").exec(value);
  return match?.[1] ?? match?.[2] ?? "";
};
const FILE_NAME = /\b(?:file)?name[*0-9]{0,4}\s{0,5}=/i;

// Collects the text parts. Everything else is passed over undecoded.
function collectText(part: Part, depth: number, leaves: Leaf[], seen: { parts: number }): void {
  const type = part.headers.get("content-type") ?? "";
  const kind = (type.split(";")[0] ?? "").trim().toLowerCase() || "text/plain";
  const leaf = (html: boolean): Leaf => ({
    html, body: part.body, charset: paramOf(type, "charset"), encoding: (part.headers.get("content-transfer-encoding") ?? "").trim().toLowerCase(),
  });
  if (kind.startsWith("multipart/")) {
    if (depth >= MAX_DEPTH) return;
    const room = MAX_PARTS - seen.parts;
    const named = paramOf(type, "boundary");
    // A missing or wrong boundary: the first "--something" line is it.
    const guessed = /\n--(\S[^\r\n]{0,199})/.exec(part.body)?.[1]?.trim() ?? "";
    const parts = named ? splitMultipart(part.body, named, room) : [];
    const found = parts.length || !guessed ? parts : splitMultipart(part.body, guessed, room);
    if (!found.length && !guessed) leaves.push(leaf(false));
    for (const child of found) {
      if (seen.parts >= MAX_PARTS) return;
      seen.parts += 1;
      collectText(splitPart(child), depth + 1, leaves, seen);
    }
    return;
  }
  if (kind !== "text/plain" && kind !== "text/html") return;
  const disposition = `${part.headers.get("content-disposition") ?? ""};${type}`;
  if (!/^\s*attachment/i.test(disposition) && !FILE_NAME.test(disposition)) leaves.push(leaf(kind === "text/html"));
}

const decodeLeaf = ({ encoding, body, charset }: Leaf): string =>
  decodeText(encoding === "base64" ? decodeBase64(body) : encoding === "quoted-printable" ? decodeQuoted(body) : toBytes(body), charset);

const ENTITIES: Readonly<Record<string, string>> = Object.freeze({ amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", rsquo: "'", lsquo: "'" });
const decodeEntities = (text: string): string => (!text.includes("&") ? text
  : text.replace(/&(?:#([0-9]{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (whole, decimal?: string, hex?: string, name?: string) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = decimal ? Number(decimal) : parseInt(hex ?? "", 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
  }));

const BLOCKS = /^(?:br|p|div|li|tr|h[1-6]|blockquote|table|ul|ol|hr)$/;
const HIDDEN = /^(?:script|style|head|title)$/;
const HREF = /\bhref\s{0,5}=\s{0,5}(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;
const FORUM_PATH = /\/(?:posts|users|api)\//i;

// Walks the markup once, front to back. Only words come out, plus the address
// behind a link that looks like a forum page. Quoted mails get "> " lines.
export function htmlToText(html: string): string {
  const visible = html.split("<!--").map((piece, index) => (index ? (piece.includes("-->") ? piece.slice(piece.indexOf("-->") + 3) : "") : piece)).join(" ");
  const out: string[] = [];
  let [quotes, hidden] = [0, ""];
  for (const [whole, words = "", slash = "", tag = "", rest = ""] of visible.matchAll(/([^<]*)(?:<(\/?)([a-z!?][a-z0-9]{0,30})(?![a-z0-9])([^<>]*)>|<|$)/gi)) {
    const name = tag.toLowerCase();
    if (out.length > MAX_PIECES) break;
    if (hidden && !(slash && name === hidden)) continue;
    if (!hidden && words) out.push(decodeEntities(words.replace(/\s+/g, " ")));
    if (!hidden && !name && whole.endsWith("<")) out.push("<");
    hidden = !slash && HIDDEN.test(name) ? name : "";
    const match = name === "a" ? HREF.exec(rest.slice(0, MAX_HEADER)) : null;
    const href = decodeEntities((match?.[1] ?? match?.[2] ?? match?.[3] ?? "").slice(0, MAX_LINK)).trim();
    if (FORUM_PATH.test(href)) out.push(` ${href} `);
    if (name === "blockquote") quotes = Math.max(0, quotes + (slash ? -1 : 1));
    if (BLOCKS.test(name)) out.push(quotes ? "\n> " : "\n");
  }
  return out.join("");
}

// "On Mon, 1 Dec 2026, Sam wrote:", sometimes wrapped onto a second line. It
// needs a number, so "On my profile he wrote:" isn't taken for one.
const startsQuote = (line: string, next: string): boolean => /^on\s.{0,300}[0-9]/i.test(line.slice(0, MAX_LINE))
  && (line.endsWith("wrote:") || next.trimEnd().endsWith("wrote:"));

function splitQuotes(text: string): { own: string; rest: string } {
  const own: string[] = [];
  const rest: string[] = [];
  let [size, quoted] = [0, false];
  const lines = text.split("\n");
  for (const [index, full] of lines.entries()) {
    const line = full.trim().slice(0, MAX_OWN_TEXT);
    if (line.startsWith(">")) continue;
    quoted ||= startsQuote(line, lines[index + 1] ?? "");
    (quoted ? rest : own).push(line);
    size += line.length + 1;
    if (size > MAX_OWN_TEXT) break;
  }
  const join = (lines: readonly string[]) => lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { own: join(own), rest: join(rest) };
}

const NO_CONSENT = [
  /\b(?:good[ -]faith\b|non[ -]?consensual|not consensual\b)/,
  /\bwithout(?: [a-z']{1,20}){0,3} (?:consent|permission)\b/,
  /\b(?:did not|didn't|do not|don't|have not|haven't|never)(?: [a-z']{1,20}){0,3} consent/,
  /\b(?:did not|didn't|have not|haven't|never)(?: [a-z']{1,20}){0,2} (?:give|gave|given)(?: [a-z']{1,20}){0,3} permission\b/,
];
const ON_BEHALF = /\b(?:on behalf of (?!my ?self\b)|i represent |my (?:\w{1,12} )?(?:child|daughter|son|kid|client|student)\b|as (?:their|his|her|the) (?:parent|mother|father|mom|mum|dad|guardian|lawyer|attorney)\b)/;
const SIGNED = /^(?:(?:electronically )?(?:signed(?: by)?|signature) ?[:,]|\/s\/)(.{0,300})$/gim;
// The last signature line with a letter in it ("signed: Sam Example").
const signatureIn = (own: string): string | null =>
  [...own.matchAll(SIGNED)].map((match) => (match[1] ?? "").trim()).findLast((name) => /\p{L}/u.test(name)) ?? null;

const ADDRESS = /^[^\s<>()",:;\\@]{1,64}@[^\s<>()",:;\\@]{1,255}$/;
function readFrom(raw: string): { name: string; address: string } {
  const open = raw.lastIndexOf("<");
  const address = (open < 0 ? raw : raw.slice(open + 1)).replace(/>.*$/s, "").trim();
  const name = open < 0 ? "" : decodeHeader(raw.slice(0, open).replace(/["\\]/g, ""));
  return { name: name.includes("@") ? "" : name, address: ADDRESS.test(address) ? address : "" };
}

// Never throws: a broken mail comes back with whatever could be read.
export function parseRemovalEmail(raw: Uint8Array): ParsedRemovalEmail {
  const root = splitPart(`\n${toBinary(raw.subarray(0, MAX_RAW_BYTES))}`);
  const header = (name: string): string => root.headers.get(name) ?? "";
  const leaves: Leaf[] = [];
  collectText(root, 0, leaves, { parts: 0 });
  const plain = leaves.filter((leaf) => !leaf.html).map(decodeLeaf).join("\n");
  const text = cleanText(plain.trim() ? plain : leaves.filter((leaf) => leaf.html).map((leaf) => htmlToText(decodeLeaf(leaf))).join("\n"));
  const { own, rest } = splitQuotes(text);
  const subject = decodeHeader(header("subject"));
  const from = readFrom(header("from"));
  const flat = `${subject} ${own}`.replace(/\s+/g, " ").replace(/[\u2018\u2019]/g, "'").toLowerCase();
  return {
    subject,
    fromName: from.name,
    fromAddress: from.address,
    messageId: oneLine(header("message-id")),
    date: oneLine(header("date")),
    hasReferences: root.headers.has("references"),
    bodyHead: root.body.slice(0, 4096),
    text,
    // Someone who only wrote under the quoted mail still gets read.
    ownText: own || rest,
    signature: signatureIn(own) ?? (from.name || null),
    goodFaith: NO_CONSENT.some((pattern) => pattern.test(flat)),
    actingFor: ON_BEHALF.test(flat) ? "behalf" : "self",
    cut: raw.length >= MAX_RAW_BYTES,
  };
}

const LINK_EDGE = /[\s<>"'()[\]]/;
const namesSomething = (link: string, origin: string): boolean => Object.values(readPlaces(link, origin)).some((found: readonly unknown[]) => found.length > 0);

// The short line around a link, or "" when the line is long.
function lineAround(text: string, start: number, end: number): string {
  const before = text.slice(Math.max(0, start - MAX_LINE), start);
  const after = text.slice(end, end + MAX_LINE);
  const [from, to] = [before.lastIndexOf("\n"), after.indexOf("\n")];
  if ((from < 0 && start > MAX_LINE) || (to < 0 && end + MAX_LINE < text.length)) return "";
  const line = (before.slice(from + 1) + text.slice(start, end) + (to < 0 ? after : after.slice(0, to))).replace(/^[>\s]+/, "").trimEnd();
  return line.length <= MAX_LINE ? line : "";
}

// The lines with a link to something on this forum. Whole lines or whole
// links only: half a link would name somebody else's post.
export function findLocations(text: string, origin: string, cut: boolean): string {
  const lines = new Set<string>();
  const marks = new RegExp(FORUM_PATH, "gi");
  let size = 0;
  for (let checked = 0; checked < MAX_LINKS_CHECKED; checked += 1) {
    const at = marks.exec(text)?.index;
    if (at === undefined) break;
    let start = at;
    while (start > 0 && at - start < MAX_LINE && !LINK_EDGE.test(text.charAt(start - 1))) start -= 1;
    let end = at;
    while (end < text.length && end - at < MAX_LINK && !LINK_EDGE.test(text.charAt(end))) end += 1;
    marks.lastIndex = end;
    if (cut && end === text.length) break;
    const whole = text.slice(start, end).replace(/[.,;:!?]{1,9}$/, "");
    const link = end - at < MAX_LINK ? whole : (whole.split("#")[0] ?? "");
    if (!namesSomething(link, origin)) continue;
    // With a full stop stuck to the link, the link alone names it better.
    const line = (link.length === end - start && lineAround(text, start, end)) || link;
    if (lines.has(line)) continue;
    if (size + line.length + 1 > MAX_LOCATIONS) break;
    lines.add(line);
    size += line.length + 1;
  }
  return [...lines].join("\n");
}

// ---- filing ----------------------------------------------------------------

async function filingOf(mail: ParsedRemovalEmail, sender: string, origin: string): Promise<RemovalFiling> {
  const locations = findLocations(`${mail.subject}\n${mail.text}`, origin, mail.cut);
  const signature = clip(oneLine(mail.signature ?? ""), MAX_SIGNATURE) || null;
  const parts = [["locations", locations], ["good_faith", mail.goodFaith], ["signature", signature]] as const;
  return {
    locations: locations || NO_LINK_TEXT,
    details: clip(`${mail.subject}\n\n${mail.ownText}`.trim(), MAX_DETAILS),
    actingFor: mail.actingFor,
    signature,
    contact: clip(oneLine(ADDRESS.test(sender) ? sender : mail.fromAddress || sender), MAX_CONTACT),
    source: "email",
    missing: parts.flatMap(([part, given]) => (given ? [] : [part])),
    mailKey: await sha256Hex(JSON.stringify([mail.fromAddress || sender, mail.messageId || [mail.date, mail.bodyHead]])),
    drill: false,
  };
}

// known = this mail was filed before; full = too many emailed requests today.
async function intake(env: Env, filing: RemovalFiling, now: number): Promise<{ known: boolean; full: boolean }> {
  const row = await forumDb(env).prepare(
    "SELECT COUNT(*) AS total, COALESCE(SUM(lower(contact) = lower(?1)), 0) AS mine, EXISTS (SELECT 1 FROM ncii_requests WHERE mail_key = ?2) AS known " +
      "FROM (SELECT contact FROM ncii_requests WHERE source = 'email' AND created_at > ?3 LIMIT 1000)",
  ).bind(filing.contact, filing.mailKey, now - 24 * 60 * 60).first<Readonly<Record<string, unknown>>>();
  return { known: Number(row?.known) === 1, full: Number(row?.total) >= MAX_EMAILS_PER_DAY || Number(row?.mine) >= MAX_EMAILS_PER_SENDER };
}

const addressIn = (value: unknown): string => (typeof value === "string" ? readFrom(value).address.toLowerCase() : "");
const ROBOT = /^(?:mailer-daemon|postmaster|no[-_.]?reply|do[-_.]?not[-_.]?reply)(?:$|[-+._0-9])/;

// Bounces, robots, lists and our own mail: never a request, never answered.
function isAutomatic(message: ForwardableEmailMessage, env: Env): boolean {
  const sender = message.from.trim().toLowerCase();
  const marked = (message.headers.get("auto-submitted") ?? "").split(/[;,(\s]/, 1)[0]?.toLowerCase() ?? "";
  const precedence = (message.headers.get("precedence") ?? "").trim().toLowerCase();
  return !sender || sender === "<>" || ROBOT.test(sender.split("@")[0] ?? "")
    || (marked !== "" && marked !== "no") || ["bulk", "junk", "list"].includes(precedence)
    || sender === message.to.trim().toLowerCase() || sender === addressIn(env.MAIL_FROM);
}

async function readStart(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const bytes = new Uint8Array(MAX_RAW_BYTES);
  let size = 0;
  for await (const chunk of stream) {
    const piece = chunk.subarray(0, MAX_RAW_BYTES - size);
    bytes.set(piece, size);
    size += piece.length;
    // Leaving the loop cancels the rest of the mail.
    if (size === MAX_RAW_BYTES) break;
  }
  return bytes.subarray(0, size);
}

export type MailMaker = (from: string, to: string, raw: string) => EmailMessage | Promise<EmailMessage>;
// Only the Workers runtime has this module, so it's loaded when it's needed.
const cloudflareMail: MailMaker = async (from, to, raw) => new (await import("cloudflare:email")).EmailMessage(from, to, raw);

const MISSING_WORDS = Object.freeze({
  locations: "a link to each place on our site where the picture or video is",
  good_faith: "a short statement that you believe in good faith it was shared without consent",
  signature: "your signature (typing your full name is enough)",
});

function answerText(filed: Filed, missing: readonly MissingPart[], form: string): string {
  const due = `${new Date(filed.dueAt * 1000).toUTCString().slice(0, 22)} UTC`;
  const more = missing.length
    ? ["this was not in your email:", missing.map((part) => `- ${MISSING_WORDS[part]}`).join("\n"),
      `a person will still look at your request, but we may not be able to act on it without this. please send it with our form and mention number ${filed.id}. you don't need an account:\n${form}`]
    : [`if you want to add something, use our form and mention number ${filed.id}. you don't need an account:\n${form}`];
  return ["hi,", `we got your request to take something down. your request number is ${filed.id}.`,
    `a person will look at it. we remove what a valid request is about as soon as we can, and within 48 hours of getting it. for your email that is before ${due}.`,
    ...more, "please don't send us the picture or video itself.", "this answer was sent automatically.\nWempo's Forum"].join("\n\n");
}

const base64 = (text: string): string => btoa(toBinary(new TextEncoder().encode(text)));

// Header-safe: one line, and encoded in short pieces unless it's plain ASCII.
function encodeSubject(subject: string): string {
  const line = clip(oneLine(subject).replace(/^(?:re: ?)+/i, ""), 150);
  if (/^[\x20-\x7e]*$/.test(line) && !line.includes("=?")) return `Re: ${line}`.trim();
  return `Re: ${(line.match(/.{1,10}/gu) ?? []).map((piece) => `=?UTF-8?B?${base64(piece)}?=`).join("\r\n ")}`;
}

export function buildAnswer(from: string, to: string, mail: ParsedRemovalEmail, body: string): string {
  return [
    `From: <${from}>`,
    `To: <${to}>`,
    `Subject: ${encodeSubject(mail.subject)}`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${crypto.randomUUID()}@${from.split("@")[1] ?? ""}>`,
    `In-Reply-To: ${mail.messageId}`,
    // Cloudflare refuses a References that isn't the one it works out itself.
    // In a longer thread that's more than this id, so it fills that in alone.
    ...(mail.hasReferences ? [] : [`References: ${mail.messageId}`]),
    "Auto-Submitted: auto-replied",
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    base64(body.replace(/\n/g, "\r\n")).replace(/.{76}/g, "$&\r\n"),
  ].join("\r\n");
}

async function answer(message: ForwardableEmailMessage, mail: ParsedRemovalEmail, body: string, makeMail: MailMaker): Promise<void> {
  const safe = (address: string) => ADDRESS.test(address) && /^[\x21-\x7e]+$/.test(address);
  // Without a proper Message-ID Cloudflare refuses the reply anyway.
  if (!safe(message.from) || !safe(message.to) || !/^<[\x21-\x3b\x3d\x3f-\x7e]{1,900}>$/.test(mail.messageId)) return;
  try {
    await message.reply(await makeMail(message.to, message.from, buildAnswer(message.to, message.from, mail, body)));
  } catch (error) {
    console.error("removal email answer failed", errorName(error));
  }
}

const errorName = (error: unknown): string => (error instanceof Error ? error.name : "unknown");

// The Worker's email() handler.
export async function handleRemovalEmail(
  message: ForwardableEmailMessage, env: Env, _ctx?: ExecutionContext, makeMail: MailMaker = cloudflareMail,
): Promise<void> {
  if (isAutomatic(message, env)) return;
  const origin = configuredOrigin(env.SITE_ORIGIN);
  const form = `${origin || `https://${message.to.split("@")[1] ?? ""}`}/take-it-down`;
  try {
    const mail = parseRemovalEmail(await readStart(message.raw));
    const filing = await filingOf(mail, message.from.trim(), origin);
    const { known, full } = await intake(env, filing, nowSeconds());
    if (known) return;
    if (full) return message.setReject(`We can't take more requests by email right now, so this one was not filed. Please use our form, no account needed: ${form}`);
    const filed = await fileRemovalRequest(env, null, filing);
    if (!filed.duplicate) await answer(message, mail, answerText(filed, filing.missing, form), makeMail);
  } catch (error) {
    console.error("removal email failed", errorName(error));
    // Thrown on, Cloudflare answers with a temporary (4xx) no and the sender's
    // mail server tries again by itself; mailKey stops it being filed twice.
    // eslint-disable-next-line preserve-caught-error -- the cause can quote the mail, and thrown errors are logged
    throw new Error("removal email not filed");
  }
}
