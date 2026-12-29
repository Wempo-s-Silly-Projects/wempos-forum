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

// Emailed removal requests (api/removal-email.ts): what is read from a mail,
// what gets filed, who gets an answer, and that broken or hostile mail can
// neither crash it nor keep it busy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { ORIGIN, seedUser } from "./helpers/seed.ts";
import {
  findLocations, handleRemovalEmail, htmlToText, parseRemovalEmail, MAX_EMAILS_PER_DAY, MAX_EMAILS_PER_SENDER, MAX_RAW_BYTES, NO_LINK_TEXT, type MailMaker,
} from "../api/removal-email.ts";

const PICTURE = "/api/attachments/00000000-0000-4000-8000-000000000001";
const GOOD_BODY = `Hello,\r\nplease take this down: \r\n${ORIGIN}/posts/12#reply-34\r\nIt was shared without my consent.\r\nsigned: Sam Example`;
const bytes = (text: string) => new TextEncoder().encode(text);
const b64 = (text: string) => Buffer.from(text).toString("base64").replace(/.{76}/g, "$&\r\n");
const parse = (text: string) => parseRemovalEmail(bytes(text));
const places = (text: string) => findLocations(parse(text).text, ORIGIN, false);

let counter = 0;
interface MailOptions { from?: string; to?: string; headers?: Readonly<Record<string, string>>; body?: string }
function rawMail({ from = "sam@example.com", headers = {}, body = GOOD_BODY }: MailOptions = {}): string {
  counter += 1;
  const all = { From: `Sam Example <${from}>`, Subject: "take it down", "Message-ID": `<m${counter}@example.com>`, Date: "Sat, 26 Dec 2026 10:00:00 +0000", ...headers };
  return `${Object.entries(all).filter(([, value]) => value).map(([name, value]) => `${name}: ${value}`).join("\r\n")}\r\n\r\n${body}`;
}

interface Sent { from: string; to: string; raw: string }
interface Outcome { rejected: string[]; sent: Sent[] }
interface SendOptions extends MailOptions { raw?: string; stream?: ReadableStream<Uint8Array>; makeMail?: MailMaker }
const fakeMail: MailMaker = (from, to, raw) => ({ from, to, raw }) as unknown as EmailMessage;

async function send(env: Env, options: SendOptions = {}): Promise<Outcome> {
  const raw = options.raw ?? rawMail(options);
  const outcome: Outcome = { rejected: [], sent: [] };
  const headers = new Headers();
  for (const [name, value] of Object.entries(options.headers ?? {})) if (value) headers.set(name, value.replace(/[^\x20-\x7e]+/g, " "));
  const message = {
    from: options.from ?? "sam@example.com",
    to: options.to ?? "removal@forum.example.com",
    headers, raw: options.stream ?? new Blob([raw]).stream(), rawSize: raw.length, canBeForwarded: false,
    setReject: (reason: string) => { outcome.rejected.push(reason); },
    reply: (mail: unknown) => { outcome.sent.push(mail as Sent); return Promise.resolve({ messageId: "x" }); },
  } as unknown as ForwardableEmailMessage;
  await handleRemovalEmail(message, env, undefined, options.makeMail ?? fakeMail);
  return outcome;
}

async function setup(): Promise<TestEnv> {
  const env = makeEnv({ SITE_ORIGIN: ORIGIN });
  await seedUser(env.__sqlite, { username: "mailowner", role: "admin" });
  return env;
}
const filed = (env: TestEnv) => env.__sqlite.prepare("SELECT * FROM ncii_requests ORDER BY id").all();
const answerBody = (mail: Sent | undefined) => Buffer.from(mail?.raw.split("\r\n\r\n")[1] ?? "", "base64").toString("utf8");

async function quietly<T>(run: () => Promise<T>): Promise<{ result: T; logged: string }> {
  const original = console.error;
  const lines: string[] = [];
  console.error = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
  try { return { result: await run(), logged: lines.join("\n") }; } finally { console.error = original; }
}

test("a complete plain mail is filed with nothing missing and answered once", async () => {
  const env = await setup();
  const { rejected, sent } = await send(env);
  const [row, ...more] = filed(env);
  assert.equal(more.length, 0);
  assert.deepEqual(rejected, []);
  assert.equal(row?.source, "email");
  assert.equal(row?.missing, "");
  assert.equal(row?.drill, 0);
  assert.equal(row?.acting_for, "self");
  assert.equal(row?.signature, "Sam Example");
  assert.equal(row?.contact, "sam@example.com");
  assert.equal(row?.locations, `${ORIGIN}/posts/12#reply-34`);
  assert.match(String(row?.details), /^take it down\n\nHello,/);
  assert.match(String(row?.mail_key), /^[0-9a-f]{64}$/);
  assert.equal(Number(row?.due_at) - Number(row?.created_at), 48 * 3600);
  assert.equal(sent.length, 1);
  const text = answerBody(sent[0]);
  assert.match(text, new RegExp(`request number is ${row?.id}\\.`));
  assert.match(text, /within 48 hours/);
  assert.ok(text.includes(`${ORIGIN}/take-it-down`));
  assert.doesNotMatch(text, /was not in your email|\u2014/);
});

test("missing parts are listed, and the mail is still filed", async () => {
  const env = await setup();
  const { sent } = await send(env, { headers: { From: "sam@example.com" }, body: "someone put my picture on your site, please help" });
  const [row] = filed(env);
  assert.equal(row?.missing, "locations,good_faith,signature");
  assert.equal(row?.locations, NO_LINK_TEXT);
  assert.equal(row?.signature, null);
  const text = answerBody(sent[0]);
  assert.match(text, /this was not in your email:\r\n\r\n- a link to each place/);
  assert.match(text, /believe in good faith/);
  assert.match(text, /your signature/);
});

test("consent, signature and who it's for are read from plain sentences", () => {
  const says = (body: string) => parse(rawMail({ body }));
  for (const words of ["i say this in good faith", "posted without my permission", "I did not consent", "i didn\u2019t give him my consent", "this is non-consensual", "shared without\r\ntheir consent", "i never gave permission"]) {
    assert.equal(says(words).goodFaith, true, words);
  }
  for (const words of ["please remove it", "i have your permission", "consent form attached"]) assert.equal(says(words).goodFaith, false, words);
  for (const words of ["it shows my daughter", "on behalf of a friend", "I represent the person", "as their parent i ask"]) assert.equal(says(words).actingFor, "behalf", words);
  for (const words of ["it shows me", "i write on behalf of myself"]) assert.equal(says(words).actingFor, "self", words);
  assert.equal(says("Signature: Alex Example").signature, "Alex Example");
  assert.equal(says("bye\r\n/s/ Alex Example").signature, "Alex Example");
  assert.equal(says("signature: ______").signature, "Sam Example", "falls back to the From name");
  assert.equal(parse(rawMail({ headers: { From: "\"sam@example.com\" <sam@example.com>" } , body: "x" })).signature, null);
});

test("multipart: the text is read, attachments and inline pictures never are", async () => {
  const env = await setup();
  const secret = b64("SECRET-ATTACHMENT /posts/99 ".repeat(50));
  const inner = `--in\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${GOOD_BODY}\r\n--in\r\nContent-Type: text/html\r\n\r\n<p>html copy /posts/98</p>\r\n--in--\r\n`;
  const body = ["preamble", "--out", "Content-Type: multipart/alternative; boundary=in", "", inner,
    "--out", "Content-Type: image/jpeg; name=a.jpg", "Content-Transfer-Encoding: base64", "Content-Disposition: inline", "", secret,
    "--out", "Content-Type: text/plain; name=\"notes.txt\"", "Content-Transfer-Encoding: base64", "", secret,
    "--out", "Content-Type: text/plain", "Content-Disposition: attachment", "", "SECRET-ATTACHMENT /posts/97", "--out--", ""].join("\r\n");
  await send(env, { headers: { "Content-Type": "multipart/mixed;\r\n boundary=\"out\"" }, body });
  const [row] = filed(env);
  assert.equal(row?.locations, `${ORIGIN}/posts/12#reply-34`);
  assert.doesNotMatch(JSON.stringify(row), /SECRET|html copy|U0VDUkVU/);
  assert.equal(row?.missing, "");
});

test("base64, quoted-printable, latin1 and encoded names are decoded", () => {
  const coded = (encoding: string, body: string, charset = "utf-8") =>
    parse(rawMail({ headers: { "Content-Type": `text/plain; charset=${charset}`, "Content-Transfer-Encoding": encoding }, body }));
  assert.match(coded("base64", b64(`caf\u00e9 ${GOOD_BODY}`)).ownText, /^caf\u00e9 Hello/);
  assert.match(coded("quoted-printable", `caf=C3=A9 ${ORIGIN}/po=\r\nsts/12?a=3D1`).ownText, new RegExp(`^caf\u00e9 ${ORIGIN}/posts/12\\?a=1$`));
  assert.equal(coded("quoted-printable", "caf=E9", "iso-8859-1").ownText, "caf\u00e9");
  assert.equal(coded("quoted-printable", "caf=E9", "no-such-charset").ownText, "caf\u00e9");
  const named = parse(rawMail({ headers: { From: "=?utf-8?B?U8OhbQ==?= =?ISO-8859-1?Q?_Ex=E1mple?= <sam@example.com>", Subject: "=?utf-8?q?caf=C3=A9_picture?=" } }));
  assert.equal(named.fromName, "S\u00e1m Ex\u00e1mple");
  assert.equal(named.subject, "caf\u00e9 picture");
  assert.equal(parse(rawMail({ headers: { Subject: "caf\u00e9" } })).subject, "caf\u00e9");
});

test("html-only mail becomes plain words with the forum links kept", () => {
  const html = `<html><head><title>no</title><style>p{color:red}</style></head><body><!-- <b>hidden</b> --><p>Hi &amp; hello</p><script>alert(1)</script>`
    + `<div>it is <a class="x" href="${ORIGIN}/posts/7?a=1&amp;b=2">here</a> and <a href='https://other.example/x'>there</a></div>i did not consent<br>signed: Sam &#83;mith</body>`;
  const mail = parse(rawMail({ headers: { "Content-Type": "text/html; charset=utf-8" }, body: html }));
  assert.doesNotMatch(mail.text, /[<>]|alert|color|hidden|other\.example/);
  assert.match(mail.text, /Hi & hello/);
  assert.equal(mail.signature, "Sam Smith");
  assert.equal(mail.goodFaith, true);
  assert.match(findLocations(mail.text, ORIGIN, false), new RegExp(`${ORIGIN}/posts/7\\?a=1&b=2`));
  assert.equal(htmlToText("i <3 you"), "i <3 you");
});

test("links: replies, pictures, members, bare paths, other sites and half links", () => {
  assert.equal(places(rawMail({ body: `see (${ORIGIN}/posts/5#reply-9).` })), `see (${ORIGIN}/posts/5#reply-9).`);
  assert.equal(places(rawMail({ body: `it is at ${ORIGIN}/users/sam. thanks` })), `${ORIGIN}/users/sam`);
  assert.equal(places(rawMail({ body: `the second picture: ${PICTURE}` })), `the second picture: ${PICTURE}`);
  assert.equal(places(rawMail({ body: "wempos-forum.com/posts/3\r\nwempos-forum.com/posts/3\r\n/posts/4" })), "wempos-forum.com/posts/3\n/posts/4");
  assert.equal(places(rawMail({ body: "https://other.example/posts/3" })), "");
  assert.equal(places(rawMail({ body: `${"word ".repeat(200)}${ORIGIN}/posts/6 ${"word ".repeat(200)}` })), `${ORIGIN}/posts/6`);
  assert.equal(findLocations(`${ORIGIN}/posts/1\n${ORIGIN}/posts/12`, ORIGIN, true), `${ORIGIN}/posts/1`, "a link cut off by our own limit is not used");
  assert.ok(places(rawMail({ body: Array.from({ length: 300 }, (_, n) => `${ORIGIN}/posts/${n + 1}`).join("\r\n") })).length <= 2000);
});

test("quoted mails are searched for links but stay out of the words", async () => {
  const env = await setup();
  const body = `yes that one, please\r\n\r\nOn Mon, 21 Dec 2026 at 10:00, Forum <removal@forum.example.com>\r\nwrote:\r\n> believe in good faith\r\n> ${ORIGIN}/posts/44\r\nleftover`;
  await send(env, { body });
  const [row] = filed(env);
  assert.equal(row?.locations, `${ORIGIN}/posts/44`);
  assert.equal(row?.missing, "good_faith", "our own quoted words are not their statement");
  assert.equal(row?.details, "take it down\n\nyes that one, please");
  assert.match(parse(rawMail({ body: "On my profile he wrote:\r\nmean things" })).ownText, /mean things/);
  assert.equal(parse(rawMail({ body: "On 1 Dec 2026, Sam wrote:\r\n> hi\r\n\r\nmy words below" })).ownText.includes("my words below"), true);
});

test("the same mail twice is one request and one answer", async () => {
  const env = await setup();
  const raw = rawMail();
  assert.equal((await send(env, { raw })).sent.length, 1);
  const again = await send(env, { raw });
  assert.deepEqual(again, { rejected: [], sent: [] });
  assert.equal(filed(env).length, 1);
  const noId = rawMail({ headers: { "Message-ID": "" } });
  assert.equal((await send(env, { raw: noId })).sent.length, 0, "Cloudflare can't answer a mail without a Message-ID");
  await send(env, { raw: `Received: by another.example.com\r\n${noId}` });
  assert.equal(filed(env).length, 2);
});

test("too many mails are turned away with the form link, per sender and in total", async () => {
  const env = await setup();
  const first = rawMail();
  await send(env, { raw: first });
  for (let n = 1; n < MAX_EMAILS_PER_SENDER; n += 1) assert.equal((await send(env)).rejected.length, 0);
  const over = await send(env, { from: "SAM@example.com" });
  assert.equal(over.sent.length, 0);
  assert.match(over.rejected[0] ?? "", /was not filed.*https:\/\/wempos-forum\.com\/take-it-down$/);
  assert.deepEqual(await send(env, { raw: first }), { rejected: [], sent: [] }, "a re-delivery isn't told it wasn't filed");
  for (let n = MAX_EMAILS_PER_SENDER; n < MAX_EMAILS_PER_DAY; n += 1) await send(env, { from: `person${n}@example.com` });
  assert.equal(filed(env).length, MAX_EMAILS_PER_DAY);
  assert.equal((await send(env, { from: "late@example.com" })).rejected.length, 1);
  env.__sqlite.prepare("UPDATE ncii_requests SET created_at = created_at - 86401").run();
  assert.equal((await send(env, { from: "late@example.com" })).rejected.length, 0, "a day later there is room again");
});

test("robots, bounces, lists and our own address are dropped silently", async () => {
  const env = Object.assign(await setup(), { MAIL_FROM: "Forum <alerts@forum.example.com>" });
  const dropped: SendOptions[] = [
    { headers: { "Auto-Submitted": "auto-replied; owner-email=\"a@example.com\"" } }, { headers: { Precedence: "Bulk" } }, { headers: { Precedence: "list" } },
    { from: "" }, { from: "<>" }, { from: "MAILER-DAEMON@example.com" }, { from: "no-reply@example.com" }, { from: "noreply+1@example.com" }, { from: "postmaster@example.com" },
    { from: "removal@forum.example.com" }, { from: "alerts@forum.example.com" },
  ];
  for (const options of dropped) assert.deepEqual(await send(env, options), { rejected: [], sent: [] }, JSON.stringify(options));
  assert.equal(filed(env).length, 0);
  await send(env, { headers: { "Auto-Submitted": "no" } });
  await send(env, { from: "noreen@example.com" });
  assert.equal(filed(env).length, 2);
});

test("answer headers: threaded, marked automatic, and nothing can be injected", async () => {
  const env = await setup();
  const { sent } = await send(env, { headers: { "Message-ID": "<abc@example.com>", Subject: "Re: =?utf-8?B?" + Buffer.from("hi\r\nBcc: x@example.com\r\n\r\nbody \u{1F600}".repeat(4)).toString("base64") + "?=" } });
  const head = (sent[0]?.raw ?? "").split("\r\n\r\n")[0] ?? "";
  const names = head.replace(/\r\n /g, "").split("\r\n").map((line) => line.split(":")[0]);
  assert.deepEqual(names, ["From", "To", "Subject", "Date", "Message-ID", "In-Reply-To", "References", "Auto-Submitted", "MIME-Version", "Content-Type", "Content-Transfer-Encoding"]);
  assert.match(head, /\r\nIn-Reply-To: <abc@example\.com>\r\nReferences: <abc@example\.com>\r\nAuto-Submitted: auto-replied\r\n/);
  assert.match(head, /\r\nDate: \w{3}, \d\d \w{3} \d{4} [\d:]{8} \+0000\r\nMessage-ID: <[0-9a-f-]{36}@forum\.example\.com>/);
  assert.ok((sent[0]?.raw ?? "").split("\r\n").every((line) => line.length <= 78 && /^[\x20-\x7e]*$/.test(line)));
  assert.equal(sent[0]?.from, "removal@forum.example.com");
  assert.equal(sent[0]?.to, "sam@example.com");
  const thread = await send(env, { headers: { References: "<a@example.com> <b@example.com>" } });
  assert.doesNotMatch(thread.sent[0]?.raw ?? "", /\r\nReferences:/, "Cloudflare fills in the whole thread");
  assert.equal((await send(env, { headers: { "Message-ID": "<a@example.com> x" } })).sent.length, 0);
});

test("a failed answer keeps the request, a failed filing makes the mail server try again, and logs stay clean", async () => {
  const env = await setup();
  const broken = await quietly(() => send(env, { makeMail: () => { throw new TypeError("sam@example.com refused"); } }));
  assert.equal(filed(env).length, 1);
  assert.deepEqual(broken.result.rejected, []);
  assert.equal(broken.logged, "removal email answer failed TypeError");
  const down = { SITE_ORIGIN: ORIGIN, FORUM_DB: { prepare: () => { throw new RangeError("sam@example.com"); } } } as unknown as Env;
  const failed = await quietly(() => assert.rejects(send(down), /^Error: removal email not filed$/));
  assert.equal(failed.logged, "removal email failed RangeError");
});

test("only the first 128 KB are read and the rest is cancelled", async () => {
  const env = await setup();
  let pulls = 0;
  let cancelled = false;
  const first = bytes(rawMail());
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) { controller.enqueue(pulls++ ? new Uint8Array(50_000).fill(97) : first); },
    cancel() { cancelled = true; },
  });
  await send(env, { stream });
  assert.equal(cancelled, true);
  assert.ok(pulls <= 5);
  assert.equal(filed(env).length, 1);
});

const FULL = MAX_RAW_BYTES;
const multi = (body: string, type = "multipart/mixed; boundary=b") => rawMail({ headers: { "Content-Type": type }, body });
const HOSTILE: Readonly<Record<string, string>> = {
  empty: "",
  "headers only": "Subject: x",
  "no colon anywhere": "x\n".repeat(FULL / 2),
  "endless header fold": `Subject: x${"\r\n y".repeat(FULL / 4)}`,
  "no boundary": multi(GOOD_BODY, "multipart/mixed"),
  "wrong boundary": multi(`--real\r\n\r\n${GOOD_BODY}\r\n--real--`, "multipart/mixed; boundary=other"),
  "cut in a part": multi(`--b\r\nContent-Type: text/plain\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(GOOD_BODY).slice(0, -3)}`),
  "10,000 parts": multi("--b\r\n\r\nx\r\n".repeat(10_000)),
  "10,000 part headers": multi("--b\r\nA: b\r\n".repeat(10_000)),
  "almost boundaries": multi("--bb\r\n".repeat(FULL / 6)),
  "nested in itself": multi("--b\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n".repeat(2000)),
  "one huge line": rawMail({ body: "a".repeat(FULL) }),
  "huge host": rawMail({ body: `${"a.".repeat(FULL / 2 - 300)}/posts/1` }),
  "link marks": rawMail({ body: "/posts/".repeat(FULL / 7) }),
  "links to elsewhere": rawMail({ body: `${"a-".repeat(45)}/posts/x `.repeat(FULL / 100) }),
  "spaces": rawMail({ body: " ".repeat(FULL) }),
  "blank lines": rawMail({ body: "\n".repeat(FULL) }),
  "quote starts": rawMail({ body: "On 1 1 1 1\r\n".repeat(FULL / 12) }),
  "consent words": rawMail({ body: "without never my did not ".repeat(FULL / 25) }),
  "signatures": rawMail({ body: "signed: \r\n".repeat(FULL / 10) }),
  "encoded words": rawMail({ headers: { Subject: "=?utf-8?B?".repeat(12_000) } }),
  "bad quoted-printable": rawMail({ headers: { "Content-Transfer-Encoding": "quoted-printable" }, body: "=".repeat(FULL) }),
  ...Object.fromEntries(Object.entries({
    "open tags": "<a".repeat(FULL / 2), "open comments": "<!--".repeat(FULL / 4), "long tag": `<${"a".repeat(FULL)}`, "tag without end": `<a href="${"x ".repeat(FULL / 2)}`,
    "href run": `<a ${"href=".repeat(FULL / 5)}>`, "open scripts": "<script>".repeat(FULL / 8), "links": "<a href=\"/posts/1\">".repeat(FULL / 19), "entities": "&#1114112;&amp;".repeat(FULL / 15), "deep quotes": "<blockquote>".repeat(FULL / 12),
  }).map(([name, body]) => [`html ${name}`, rawMail({ headers: { "Content-Type": "text/html" }, body })])),
};

test("broken and hostile mail never throws and never takes long", async (t) => {
  let slowest = { name: "", ms: 0 };
  for (const [name, raw] of Object.entries(HOSTILE)) {
    const env = await setup();
    const started = performance.now();
    const mail = parse(raw);
    findLocations(mail.text, ORIGIN, mail.cut);
    const ms = performance.now() - started;
    if (ms > slowest.ms) slowest = { name, ms };
    assert.ok(ms < 250, `${name} took ${ms.toFixed(1)} ms`);
    const { rejected } = await send(env, { raw });
    assert.deepEqual(rejected, [], name);
    const [row] = filed(env);
    assert.ok(row, name);
    assert.ok(String(row?.locations).length <= 2000 && String(row?.details).length <= 2000 && String(row?.signature ?? "").length <= 200, name);
  }
  for (const name of ["no boundary", "wrong boundary", "cut in a part"]) assert.match(parse(HOSTILE[name] ?? "").ownText, /take this down/, name);
  t.diagnostic(`slowest hostile mail: ${slowest.name}, ${slowest.ms.toFixed(1)} ms`);
});

test("random damage never throws", () => {
  const source = bytes(multi(`--b\r\nContent-Type: text/html\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n<p>${GOOD_BODY}</p>\r\n--b--`));
  let seed = 7;
  const random = (limit: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % limit; };
  for (let round = 0; round < 2000; round += 1) {
    const copy = source.slice(0, 1 + random(source.length));
    for (let hits = 0; hits < 5; hits += 1) copy[random(copy.length)] = random(256);
    const mail = parseRemovalEmail(copy);
    findLocations(mail.text, ORIGIN, mail.cut);
  }
});

test("CPU time of a 128 KB mail", (t) => {
  const words = `${GOOD_BODY}\r\n${"these are ordinary words in a long mail.\r\n".repeat(4000)}`;
  const kinds: Readonly<Record<string, string>> = {
    plain: rawMail({ body: words }),
    base64: rawMail({ headers: { "Content-Transfer-Encoding": "base64" }, body: b64(words) }),
    "quoted-printable": rawMail({ headers: { "Content-Transfer-Encoding": "quoted-printable" }, body: `${GOOD_BODY}\r\n${"=D0=B0=D0=B1".repeat(12_000)}` }),
    html: rawMail({ headers: { "Content-Type": "text/html" }, body: `<p>${GOOD_BODY}</p>${"<div><b>some</b> words</div>\r\n".repeat(5000)}` }),
    "with a photo": multi(`--b\r\n\r\n${GOOD_BODY}\r\n--b\r\nContent-Type: image/jpeg\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64("x".repeat(120_000))}`),
  };
  for (const [name, raw] of Object.entries(kinds)) {
    const full = bytes(raw).subarray(0, MAX_RAW_BYTES);
    const times = Array.from({ length: 15 }, () => {
      const started = process.cpuUsage();
      const mail = parseRemovalEmail(full);
      findLocations(mail.text, ORIGIN, mail.cut);
      const used = process.cpuUsage(started);
      return (used.user + used.system) / 1000;
    });
    const middle = times.toSorted((a, b) => a - b)[7] ?? 0;
    t.diagnostic(`${name}, ${full.length} bytes: first ${times[0]?.toFixed(2)} ms, median ${middle.toFixed(2)} ms`);
    assert.ok(middle < 100, name);
  }
});
