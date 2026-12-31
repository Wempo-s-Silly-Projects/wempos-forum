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

// api/import/old-passwords.js against published test vectors and against PHP
// itself. Hashes are put together at run time: a literal one trips secret scanners.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, createHmac, pbkdf2Sync } from "node:crypto";
import { readFileSync } from "node:fs";
import { mock, test } from "node:test";
import { finishBcrypt, keyWords, readState, runBcrypt, startBcrypt, writeState } from "../api/import/bcrypt-steps.js";
import { checkOldPassword, schemeFrom } from "../api/import/old-passwords.js";
import { PASSWORD_OBJECT } from "./helpers/import.js";

const env = { PASSWORD_PEPPER: "test-pepper-".repeat(4) };
const hex = (name, data) => createHash(name).update(data).digest("hex");
const md5 = (data) => hex("md5", data);
const sha1 = (data) => hex("sha1", data);
const sha256 = (data) => hex("sha256", data);

/** Sends `sealed` back until there's an answer, like the browser does. */
async function check(row, password, options = {}) {
  let sealed;
  for (let calls = 1; ; calls += 1) {
    const answer = await checkOldPassword(row, password, sealed, env);
    if (answer.done) return options.count ? { ...answer, calls } : answer;
    assert.deepEqual(Object.keys(answer), ["done", "sealed"]);
    sealed = answer.sealed;
  }
}
const right = async (row, password) => assert.deepEqual(await check(row, password), { done: true, ok: true }, row.scheme);
const wrong = async (row, password) => assert.deepEqual(await check(row, password), { done: true, ok: false }, row.scheme);
const link = async (row, password = "pony") =>
  assert.deepEqual(await check(row, password), { done: true, ok: false, needsLink: true }, JSON.stringify(row));

const hasPhp = spawnSync("php", ["-v"]).status === 0;
const needsPhp = { skip: hasPhp ? false : "php isn't installed" };
/** Runs PHP code that may use $in and must return something JSON can hold. */
function php(code, input = null) {
  const run = spawnSync("php", ["-r", `$in = json_decode(stream_get_contents(STDIN), true); echo json_encode((function ($in) { ${code} })($in));`], { input: JSON.stringify(input) });
  assert.equal(run.status, 0, String(run.stderr));
  return JSON.parse(run.stdout);
}

// Openwall's crypt_blowfish 1.3, wrapper.c (public domain), read 2026-12-31.
const LONG = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const VECTORS = [
  ["2a", "CCCCCCCCCCCCCCCCCCCCC.", "E5YPO9kmyuRGyh0XouQYb4YMJKvyOeW", "U*U"],
  ["2a", "CCCCCCCCCCCCCCCCCCCCC.", "VGOzA784oUp/Z0DY336zx7pLYAy0lwK", "U*U*"],
  ["2a", "XXXXXXXXXXXXXXXXXXXXXO", "AcXxm9kjPGEMsLznoKqmqw7tc8WCx4a", "U*U*U"],
  ["2a", "abcdefghijklmnopqrstuu", "5s2v8.iXieOjg/.AySBTTZIIVFJeBui", LONG + "chars after 72 are ignored"],
];
const bcryptRow = ([version, salt, hash], scheme = "bcrypt") => ({ scheme, hash: ["", version, "05", salt + hash].join("$") });

test("bcrypt gives Openwall's answers", async () => {
  for (const vector of VECTORS) {
    await right(bcryptRow(vector), vector[3]);
    await wrong(bcryptRow(vector), "x" + vector[3]);
  }
});

test("bcrypt reads 72 bytes and no more", async () => {
  const row = bcryptRow(VECTORS[3]);
  await right(row, LONG);
  await right(row, LONG + "something else");
  await wrong(row, LONG.slice(0, 71));
});

test("bcrypt's starting tables are the digits of pi", () => {
  const spare = 128n;
  const one = 1n << (1042n * 32n + spare);
  const arccot = (x) => {
    let sum = 0n;
    for (let term = one / x, n = 1n, sign = 1n; term > 0n; term /= x * x, n += 2n, sign = -sign) sum += sign * (term / n);
    return sum;
  };
  const digits = (4n * (4n * arccot(5n) - arccot(239n)) - 3n * one) >> spare;
  const bytes = Buffer.from(digits.toString(16).padStart(1042 * 8, "0"), "hex");
  const source = readFileSync(new URL("../api/import/bcrypt-steps.js", import.meta.url), "utf8");
  const table = source.slice(source.indexOf("const PI = ("), source.indexOf(");\n", source.indexOf("const PI = (")));
  assert.equal([...table.matchAll(/"([^"]+)"/g)].map((match) => match[1]).join(""), bytes.toString("base64"));
});

test("a bcrypt state survives being saved after any round", () => {
  const salt = Buffer.from("sixteen byte salt").subarray(0, 16);
  const key = keyWords(Buffer.from("pony"));
  const whole = startBcrypt(key, salt);
  runBcrypt(whole, key, salt, 16);
  let steps = startBcrypt(key, salt);
  for (let i = 0; i < 16; i += 1) {
    runBcrypt(steps, key, salt, 1);
    steps = readState(writeState(steps));
  }
  assert.deepEqual(finishBcrypt(steps), finishBcrypt(whole));
});

test("bcrypt agrees with PHP for every cost, prefix and odd password", needsPhp, async () => {
  const passwords = ["", "a", "pony", "pässwörd", "пароль", "🐴🐴🐴", "\xa3", "ÿ".repeat(50), "x".repeat(71), "x".repeat(72), "é".repeat(36) + "z"];
  const hashes = php(`$out = []; foreach ($in as $p) foreach (["2a", "2x", "2y"] as $v)
    $out[] = [$p, crypt($p, "$" . $v . "$04$" . substr(strtr(base64_encode(random_bytes(17)), "+=", "./"), 0, 22))]; return $out;`, passwords);
  assert.equal(hashes.length, 33);
  for (const [password, hash] of hashes) {
    if (password === "") continue; // an empty password is refused before any hashing
    await right({ scheme: "bcrypt", hash }, password);
    await right({ scheme: "bcrypt", hash: hash.replace("$2y$", "$2b$") }, password);
    await wrong({ scheme: "bcrypt", hash }, "q" + password);
  }
  for (const cost of [5, 6, 7, 10]) {
    const hash = php("return password_hash($in[0], PASSWORD_BCRYPT, ['cost' => $in[1]]);", ["Grüße", cost]);
    await right({ scheme: schemeFrom(hash, "flarum"), hash }, "Grüße");
    await wrong({ scheme: "bcrypt", hash }, "Grusse");
  }
});

test("the forums that feed bcrypt something else", needsPhp, async () => {
  const password = 'Grüße & "<pony>" \'5$';
  const hashes = php(`
    [$p, $name] = $in; $b = ['cost' => 4];
    $phpbb = htmlspecialchars($p, ENT_COMPAT, 'UTF-8');
    $wolt = '$2a$04$' . 'abcdefghijklmnopqrstuu';
    return [
      'phpbb' => password_hash($phpbb, PASSWORD_BCRYPT, $b),
      'smf' => password_hash(mb_strtolower($name) . $p, PASSWORD_BCRYPT, $b),
      'nodebb' => password_hash(hash('sha512', $p), PASSWORD_BCRYPT, $b),
      'vbulletin' => password_hash(md5($p), PASSWORD_BCRYPT, $b),
      'wordpress' => '$wp' . password_hash(base64_encode(hash_hmac('sha384', $p, 'wp-sha384', true)), PASSWORD_BCRYPT, $b),
      'woltlab' => crypt(crypt($p, $wolt), $wolt),
      'invision' => crypt($p, $wolt),
    ];`, [password, "PönyFan"]);
  for (const [engine, hash] of Object.entries(hashes)) {
    const row = { scheme: schemeFrom(hash, engine), hash, name: "PönyFan" };
    assert.match(row.scheme, engine === "invision" ? /^bcrypt$/ : new RegExp(`^${engine}-bcrypt$`));
    await right(row, password);
    await wrong(row, password + "!");
    if (engine !== "invision") await wrong({ ...row, scheme: "bcrypt", hash: hash.replace("$wp", "") }, password);
  }
  // Knowing the hash, or what bcrypt was fed, isn't knowing the password.
  await wrong({ scheme: "nodebb-bcrypt", hash: hashes.nodebb }, hex("sha512", password));
  await wrong({ scheme: "vbulletin-bcrypt", hash: hashes.vbulletin }, md5(password));
});

// ---- phpass ----

const ITOA = "./0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
/** phpass's portable hash, written down from its own description. */
function phpass(password, log2, salt = "saltsalt", prefix = "$H$") {
  let hash = createHash("md5").update(salt + password).digest();
  for (let i = 0; i < 2 ** log2; i += 1) hash = createHash("md5").update(hash).update(password).digest();
  let bits = hash.reduceRight((number, byte) => (number << 8n) | BigInt(byte), 0n);
  let text = "";
  for (let i = 0; i < 22; i += 1, bits >>= 6n) text += ITOA[Number(bits & 63n)];
  // each group of three bytes is four characters, which is the same as one long number
  return prefix + ITOA[log2] + salt + text;
}

test("phpass gives Openwall's answer and counts every log2", async () => {
  // phpass 0.5, test.php (public domain), read 2026-12-31
  const vector = ["", "P", "9IQRaTwmfeRo7ud9Fh4E2PdI0S3r.L0"].join("$");
  assert.equal(phpass("test12345", 11, "IQRaTwmf", "$P$"), vector);
  await right({ scheme: "phpass", hash: vector }, "test12345");
  await wrong({ scheme: "phpass", hash: vector }, "test12346");
  for (let log2 = 7; log2 <= 14; log2 += 1) {
    const hash = phpass("пароль", log2, "$a b'\\;\"", log2 % 2 ? "$H$" : "$P$");
    await right({ scheme: schemeFrom(hash, "vanilla"), hash }, "пароль");
    await wrong({ scheme: "phpass", hash }, "parol");
  }
  await link({ scheme: "phpass", hash: phpass("pony", 6) });
  await link({ scheme: "phpass", hash: "$H$" + ITOA[18] + "saltsalt" + "a".repeat(22) });
  await link({ scheme: "phpass", hash: "$H$" + ITOA[30] + "saltsalt" + "a".repeat(22) });
});

test("how many calls the common ones take in a warm isolate", async () => {
  const calls = async (row) => (await check(row, "pony", { count: true })).calls;
  assert.equal((await check({ scheme: "phpass", hash: phpass("pony", 7) }, "pony", { count: true })).ok, true);
  assert.equal(await calls({ scheme: "phpbb-phpass", hash: phpass("pony", 11) }), 2);
  assert.equal(await calls({ scheme: "phpass", hash: phpass("pony", 13) }), 7);
  await wrong(bcryptRow(VECTORS[0]), "pony");
  assert.equal(await calls({ scheme: "bcrypt", hash: slowHash() }), 26);
});

test("phpBB hashes the escaped, trimmed text", async () => {
  const hash = phpass("a&amp;b&lt;c&quot;'", 7);
  assert.equal(schemeFrom(hash, "phpbb"), "phpbb-phpass");
  await right({ scheme: "phpbb-phpass", hash }, " a&b<c\"' ");
  await wrong({ scheme: "phpbb-phpass", hash }, "a&b<c\"");
});

test("a phpBB 2 member who never signed in to phpBB 3", async () => {
  for (const old of [Buffer.from("caf\\'é"), Buffer.from("caf\\'\xe9", "latin1")]) {
    const hash = "$CP$" + phpass(md5(old), 7);
    assert.equal(schemeFrom(hash, "phpbb"), "phpbb2-phpass");
    await right({ scheme: "phpbb2-phpass", hash }, "caf'é");
    await right({ scheme: "phpbb2-phpass", hash: hash.slice(4) }, "caf'é");
    await right({ scheme: "phpbb-md5", hash: "$CP$" + md5(old) }, "caf'é");
    await wrong({ scheme: "phpbb2-phpass", hash }, "cafe");
    await wrong({ scheme: "phpbb2-phpass", hash }, md5(old));
  }
});

test("phpBB 3.1's bcrypt over phpass", needsPhp, async () => {
  for (const inside of ["a&amp;b", md5("a&amp;b")]) {
    const inner = phpass(inside, 7);
    const outer = php("return crypt($in, '$2y$04$abcdefghijklmnopqrstuu');", inner.slice(12));
    const hash = `$H\\2y$${inner.slice(3, 12)}$04\\${outer.slice(7, 29)}$${outer.slice(29)}`;
    assert.equal(schemeFrom(hash, "phpbb"), "phpbb-phpass-bcrypt");
    await right({ scheme: "phpbb-phpass-bcrypt", hash }, "a&b");
    await wrong({ scheme: "phpbb-phpass-bcrypt", hash }, "a&c");
  }
});

// ---- The quick ones ----

test("quick hashes answer in one call", async () => {
  const rows = [
    ["phpbb", md5("pony"), {}],
    ["vanilla", md5("pony"), {}],
    ["mybb", md5(md5("s4lt") + md5("pony")), { salt: "s4lt" }],
    ["vbulletin", md5(md5("pony") + "#'x"), { salt: "#'x" }],
    ["vbulletin", md5(md5("pony") + "#'x") + " #'x", {}],
    ["invision", md5(md5("s4lt") + md5("pony")), { salt: "s4lt" }],
    ["smf", sha1("ponyfanpony"), { name: "PonyFan" }],
    ["smf", md5("pony"), {}],
    ["smf", md5(md5("pony")), {}],
    ["smf", md5("ponyponyfan"), { name: "PonyFan" }],
    ["smf", createHmac("md5", "ponyfan").update("pony").digest("hex"), { name: "PonyFan" }],
    ["xenforo", sha256(sha256("pony") + "s4lt"), { salt: "s4lt" }],
    ["xenforo", sha1(sha1("pony") + "s4lt"), { salt: "s4lt" }],
  ];
  for (const [engine, hash, more] of rows) {
    const row = { scheme: schemeFrom(hash, engine), hash, ...more };
    assert.deepEqual(await checkOldPassword(row, "pony", undefined, env), { done: true, ok: true }, engine);
    await right({ ...row, hash: hash.toUpperCase() === hash ? hash : hash.slice(0, 32).toUpperCase() + hash.slice(32) }, "pony");
    for (const password of ["Pony", "ponyy", hash]) await wrong(row, password);
  }
  await wrong({ scheme: "mybb-md5", hash: md5(md5("s4lt") + md5("pony")), salt: "other" }, "pony");
  await wrong({ scheme: "smf-sha1", hash: sha1("ponyfanpony"), name: "Someone" }, "pony");
});

test("letters outside English, as old boards stored them", async () => {
  const latin = (text) => Buffer.from(text, "latin1");
  await right({ scheme: "mybb-md5", hash: md5(md5("s") + md5("grün")), salt: "s" }, "grün");
  await right({ scheme: "mybb-md5", hash: md5(md5("s") + md5(latin("grün"))), salt: "s" }, "grün");
  await right({ scheme: "vbulletin", hash: md5(md5(Buffer.from([0xef, 0xee, 0xed, 0xe8])) + "s"), salt: "s" }, "пони"); // windows-1251
  await right({ scheme: "vbulletin", hash: md5(md5(Buffer.from("caf\xe9&#8364;", "latin1")) + "s"), salt: "s" }, "café€"); // vBulletin's own script
  await right({ scheme: "vbulletin", hash: md5(md5("a pony") + "s"), salt: "s" }, " a pony "); // it cut the spaces around it off
  await right({ scheme: "vbulletin", hash: md5(md5(" a pony ") + "s"), salt: "s" }, " a pony ");
  await right({ scheme: "vbulletin", hash: md5(md5("&#23567;&#39340;") + "s"), salt: "s" }, "小馬");
  await right({ scheme: "vbulletin", hash: md5(md5(Buffer.from([0x80, 0x35])) + "s"), salt: "s" }, "€5"); // windows-1252
  await right({ scheme: "smf-sha1", hash: sha1(latin("jörgpäss")), name: "Jörg" }, "päss");
  await right({ scheme: "smf-sha1", hash: sha1("Ärnepass"), name: "ÄrNE" }, "pass");
  await right({ scheme: "smf-sha1", hash: sha1("ärnepass"), name: "ÄrNE" }, "pass");
});

test("Invision replaced some characters before hashing", async () => {
  const hash = md5(md5("s") + md5("a&amp;b&#33;&#036;&#39;&#092;&lt;&gt;&quot;"));
  await right({ scheme: "invision", hash, salt: "s" }, "a&b!$'\\<>\"");
  await right({ scheme: "invision", hash: md5(md5("s") + md5("a&b!")), salt: "s" }, "a&b!");
});

// ---- PBKDF2 ----

test("PBKDF2 at Discourse's counts", async () => {
  const salt = "00ff".repeat(8);
  const make = (rounds, password = "pässword", name = "sha256") => pbkdf2Sync(password, salt, rounds, 32, name).toString("hex");
  await right({ scheme: schemeFrom(make(64_000), "discourse"), hash: make(64_000), salt }, "pässword");
  await wrong({ scheme: "pbkdf2", hash: make(64_000), salt }, "password");
  for (const rounds of [1, 2, 9_999, 10_000, 10_001, 15_001, 600_000]) {
    const hash = `$pbkdf2-sha256$i=${rounds},l=32$${make(rounds)}`;
    assert.equal(schemeFrom(hash, "discourse"), "pbkdf2");
    await right({ scheme: "pbkdf2", hash, salt }, "pässword");
  }
  const long = "x".repeat(150);
  await right({ scheme: "pbkdf2", hash: `$pbkdf2-sha256$i=12000,l=32$${make(12_000, long)}`, salt }, long);
  await right({ scheme: "pbkdf2", hash: `$pbkdf2-sha512$i=5000,l=32$${make(5000, "a", "sha512")}`, salt }, "a");
  for (const settings of ["sha256$i=0,l=32", "sha256$i=99999999,l=32", "sha256$i=5,l=64", "sha512$i=600000,l=32", "md5$i=5,l=32"]) {
    await link({ scheme: "pbkdf2", hash: `$pbkdf2-${settings}$${"a".repeat(64)}`, salt });
  }
  await link({ scheme: "pbkdf2", hash: "a".repeat(64), salt: "" });
});

// ---- Forums that keep the hashes of the one they came from ----

test("the names the backup readers give are all understood", async () => {
  const pw = "pony & co";
  const salt = "s4lt";
  for (const [scheme, hash, more = {}] of [
    ["vbulletin-md5", md5(md5(pw) + salt)],
    ["wcf-vb3", md5(md5(pw) + salt)],
    ["ipb-md5", md5(md5(salt) + md5(pw))],
    ["mybb-as-vanilla", md5(md5(salt) + pw)],
    ["joomla-md5", md5(pw + salt)],
    ["punbb-sha1", sha1(salt + sha1(pw))],
    ["sha1", sha1(pw)],
    ["django-md5", md5(salt + pw)],
    ["django-sha1", sha1(salt + pw)],
    ["xenforo-md5", md5(md5(pw) + salt)],
    ["wcf1", sha1(salt + sha1(salt + sha1(pw)))],
    ["wcf1em1a0", md5(salt + md5(pw + salt))],
    ["wcf1es0b1", sha1(salt + sha1(pw))],
    ["wcf-wbb2", md5(pw), { salt: "" }],
    ["wcf-wbb2", sha1(pw), { salt: "" }],
    ["wcf-ipb2", md5(md5(pw) + salt)],
    ["wcf-ipb3", md5(md5(salt) + md5(pw))],
    ["wcf-mybb1", md5(md5(salt) + md5(pw))],
    ["wcf-joomla2", md5(pw + salt)],
    ["wcf-phpfox3", md5(md5(pw) + md5(salt))],
    ["wcf-smf2", sha1("rosa" + pw), { salt: "Rosa", name: "renamed since" }],
    ["smf-sha1", sha1("rosa" + pw), { salt: "Rosa", name: "renamed since" }],
    ["smf-md5-hmac", createHmac("md5", "rosa").update(pw).digest("hex"), { salt: "Rosa", name: "renamed since" }],
    ["wcf-xf1", sha256(sha256(pw) + salt)],
    ["wcf-xf1", sha1(sha1(pw) + salt)],
  ]) {
    const row = { scheme, hash, salt, name: "Rosa", ...more };
    await right(row, pw);
    await wrong(row, pw + "x");
  }
  for (const scheme of ["vbulletin-argon2", "wcf-argon2", "wcf-pbkdf2", "crypt", "drupal-sha512", "vanilla-other", "wcf1ec1b1", "wcf-__proto__", "wcf1e"]) await link({ scheme, hash: md5(pw), salt }, pw);
});

test("and the slow ones among them", needsPhp, async () => {
  const pw = "pony & co";
  const slow = (input) => php(`return crypt($in, '$2y$04$abcdefghijklmnopqrstuu');`, input);
  for (const [scheme, hash, more] of [
    ["wcf2", php(`$s = '$2y$04$abcdefghijklmnopqrstuu'; return crypt(crypt($in, $s), $s);`, pw), {}],
    ["wcf-xf12", slow(pw), {}],
    ["flarum-bcrypt", slow(pw), {}],
    ["vbulletin5-crypt", slow(md5(pw)), {}],
    ["wcf-smf21", slow("rosa" + pw), { salt: "Rosa", name: "renamed since" }],
  ]) {
    await right({ scheme, hash, ...more }, pw);
    await wrong({ scheme, hash, ...more }, pw + "x");
  }
});

// ---- What we can't or won't do ----

test("argon2 is checked in the Durable Object", async () => {
  const withObject = { ...env, ANUBIS: PASSWORD_OBJECT };
  const says = async (scheme, hash, password) => (await checkOldPassword({ scheme, hash }, password, undefined, withObject));
  // Made with PHP 8.3's password_hash. The first has phpBB 3.3's own settings.
  const phpbb = "$argon2id$v=19$m=65536,t=4,p=2$Q0wyNjlsRG4vNFphRkxuQg$K/dtJi+XlhxoF4HTyfwiMhdqGiuaTZZU8fUt2d+TfD8";
  assert.deepEqual(await says("argon2", phpbb, "made-up & <words>"), { done: true, ok: true });
  assert.deepEqual(await says("argon2", phpbb, "made-up & words"), { done: true, ok: false });
  const umlaut = "$argon2i$v=19$m=1024,t=2,p=1$b2ZKQWhHbHFFOVBiZ2tSZw$TXinD6w3AcVcgu0Zpnq99o25W3VAZ/xpz4SgZmXlOO4";
  assert.deepEqual(await says("argon2", umlaut, "pässword"), { done: true, ok: true });
  // vBulletin's is over the md5.
  const vbulletin = "$argon2id$v=19$m=1024,t=2,p=1$SUxScXFuLmFIYmVnNUxqNA$QC4Hkg/ze1LoTBgtCmz0dkvP13PoBbDgphCv0eikgZ4";
  assert.deepEqual(await says("vbulletin-argon2", vbulletin, "old words"), { done: true, ok: true });
  assert.deepEqual(await says("argon2", vbulletin, "old words"), { done: true, ok: false });
  // Work nobody should be able to order, and the object breaking down.
  for (const settings of ["m=1048576,t=4,p=2", "m=65536,t=99,p=2", "m=8,t=1,p=8"]) {
    assert.deepEqual(await says("argon2", phpbb.replace("m=65536,t=4,p=2", settings), "x"), { done: true, ok: false, needsLink: true }, settings);
  }
  const broken = { ...env, ANUBIS: { getByName: () => ({ fetch: async () => { throw new Error("made-up & <words>"); } }) } };
  await assert.rejects(checkOldPassword({ scheme: "argon2", hash: phpbb }, "made-up & <words>", undefined, broken), { status: 503 });
});

test("a forum without the object asks for a link for argon2", async () => {
  for (const kind of ["argon2id", "argon2i"]) {
    const hash = hasPhp ? php(`return password_hash("pony", PASSWORD_${kind.toUpperCase()}, ["memory_cost" => 64, "time_cost" => 1]);`)
      : ["", kind, "v=19", "m=64,t=1,p=1", "c2FsdHNhbHQ", "aGFzaA"].join("$");
    for (const engine of ["phpbb", "flarum"]) assert.equal(schemeFrom(hash, engine), "argon2");
    assert.equal(schemeFrom(hash, "vbulletin"), "vbulletin-argon2", "it hashes the md5 of a password, as with its bcrypt");
    await link({ scheme: "argon2", hash });
  }
});

test("broken and hostile rows never throw and never let anyone in", async () => {
  const good = bcryptRow(VECTORS[0]).hash;
  const hashes = [
    "", " ", "$", "$2y$", "$H$", "$CP$", "$wp$", "$H\\2y$", "$2y$10$", "x".repeat(60), "0".repeat(1e6), "\0".repeat(32), "é".repeat(32),
    good.replace("$05$", "$14$"), good.replace("$05$", "$31$"), good.replace("$05$", "$99$"), good.replace("$05$", "$03$"), good.replace("$05$", "$00$"),
    good.replace("$2a$", "$2z$"), good + "a", good.slice(0, -1), good.replace("E5", "é5"), good + "\n", null, undefined, 5, {}, [], true,
    "$H\\2y$9saltsalt$04\\" + "a".repeat(22) + "$" + "é".repeat(31), "$pbkdf2-sha256$i=1e3,l=32$" + "a".repeat(64),
  ];
  const schemes = ["md5", "phpbb-md5", "mybb-md5", "vbulletin", "invision", "smf-sha1", "smf-md5", "xenforo-sha256", "xenforo-sha1",
    "bcrypt", "phpbb-bcrypt", "smf-bcrypt", "nodebb-bcrypt", "vbulletin-bcrypt", "wordpress-bcrypt", "woltlab-bcrypt",
    "phpass", "phpbb-phpass", "phpbb2-phpass", "phpbb-phpass-bcrypt", "pbkdf2", "argon2", "constructor", "__proto__", "", undefined, 7];
  for (const hash of hashes) {
    for (const scheme of schemes) await link({ scheme, hash, salt: "s", name: "Pony" });
    for (const engine of ["phpbb", "smf", "constructor", undefined]) schemeFrom(hash, engine);
  }
  for (const row of [null, undefined, {}, 5]) await link(row);
  await link({ scheme: "mybb-md5", hash: md5("a"), salt: "s".repeat(1e6) });
  await right({ scheme: "mybb-md5", hash: md5(md5("") + md5("pony")), salt: null }, "pony");
  for (const password of ["", null, undefined, 5, {}, "x".repeat(1001)]) await wrong({ scheme: "bcrypt", hash: good }, password);
});

test("bcrypt reads 72 bytes, so a long name in front may not push the password out", needsPhp, async () => {
  const name = "猫".repeat(24);
  const hash = php("return crypt($in, '$2y$04$abcdefghijklmnopqrstuu');", name + "a real password");
  await link({ scheme: "smf-bcrypt", hash, name }, "z");
  await link({ scheme: "smf-bcrypt", hash, salt: name, name: "short" }, "z");
  const short = "ж".repeat(20);
  await right({ scheme: "smf-bcrypt", hash: php("return crypt($in, '$2y$04$abcdefghijklmnopqrstuu');", short + "a real password"), name: short }, "a real password");
});

test("only spaces are no password, where the old forum took them off", async () => {
  await wrong({ scheme: "phpbb-md5", hash: md5("") }, "   ");
  await wrong({ scheme: "md5", hash: md5("") }, " ");
});

test("a zero byte doesn't cut the password short", async () => {
  await wrong(bcryptRow(VECTORS[0]), "U*U\0");
  await wrong(bcryptRow(VECTORS[0]), "U*U\0more");
  await wrong({ scheme: "md5", hash: md5("a\0b") }, "a\0b");
});

// ---- The seal ----

/** The state after one call on a row that needs more. */
async function halfway(row, password) {
  const answer = await checkOldPassword(row, password, undefined, env);
  assert.equal(answer.done, false);
  return answer.sealed;
}
const slowHash = (salt = "abcdefghijklmnopqrstuu") => ["", "2y", "10", salt + "a".repeat(30) + "."].join("$");
const EXPIRED = { done: true, ok: false, expired: true };

test("sealed gives away nothing and differs each time", async () => {
  const password = "correct horse battery";
  const row = { scheme: "bcrypt", hash: slowHash() };
  const [one, two] = [await halfway(row, password), await halfway(row, password)];
  assert.notEqual(one, two);
  assert.ok(one.length < 6000, `${one.length} characters`);
  for (const secret of [password, sha256(password), md5(password), row.hash]) {
    assert.ok(!one.includes(secret));
    assert.ok(!Buffer.from(one.slice(5), "base64url").includes(secret));
    assert.ok(!Buffer.from(one.slice(5), "base64url").includes(Buffer.from(secret, "hex")) || !/^[0-9a-f]+$/.test(secret));
  }
});

test("sealed only opens for its own row, password and pepper", async () => {
  const row = { scheme: "bcrypt", hash: slowHash(), salt: "s", name: "Pony" };
  const sealed = await halfway(row, "pony");
  const other = await halfway({ ...row, name: "Other" }, "pony");
  const refused = async (...args) => assert.deepEqual(await checkOldPassword(...args), EXPIRED);
  await refused({ ...row, hash: slowHash("zbcdefghijklmnopqrstuu") }, "pony", sealed, env);
  await refused({ ...row, scheme: "phpbb-bcrypt" }, "pony", sealed, env);
  await refused({ ...row, salt: "t" }, "pony", sealed, env);
  await refused(row, "pony", other, env); // another member's
  await refused(row, "Pony", sealed, env); // start with one password, finish with another
  await refused(row, "pony", sealed, { PASSWORD_PEPPER: "another-pepper-".repeat(3) });
  for (const at of [0, 5, 20, 100, 3000, sealed.length - 1]) {
    const changed = sealed.slice(0, at) + (sealed[at] === "A" ? "B" : "A") + sealed.slice(at + 1);
    if (Buffer.from(changed, "base64url").equals(Buffer.from(sealed, "base64url"))) continue;
    await refused(row, "pony", changed, env);
  }
  for (const junk of ["", "opw1.", "opw1.AAAA", "opw1.%%%", sealed.slice(0, 200), sealed + "A".repeat(9000), 5, {}, true, [sealed]]) {
    await refused(row, "pony", junk, env);
  }
  assert.equal((await checkOldPassword(row, "pony", sealed, env)).done, false);
});

test("sealed lasts two minutes from the first call, however often it's renewed", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  try {
    const row = { scheme: "bcrypt", hash: slowHash() };
    const first = await halfway(row, "pony");
    mock.timers.tick(119_000);
    const second = await checkOldPassword(row, "pony", first, env);
    assert.equal(second.done, false);
    mock.timers.tick(1000);
    assert.deepEqual(await checkOldPassword(row, "pony", first, env), EXPIRED);
    assert.deepEqual(await checkOldPassword(row, "pony", second.sealed, env), EXPIRED);
  } finally {
    mock.timers.reset();
  }
});

test("without a pepper the slow ones fail out loud and the quick ones still work", async () => {
  await assert.rejects(checkOldPassword({ scheme: "bcrypt", hash: slowHash() }, "pony", undefined, {}), /PASSWORD_PEPPER/);
  assert.deepEqual(await checkOldPassword({ scheme: "md5", hash: md5("pony") }, "pony", undefined, {}), { done: true, ok: true });
});

test("schemeFrom says null for what it doesn't know", () => {
  for (const [hash, engine] of [[md5("a"), "flarum"], [sha1("a"), "mybb"], [sha256("a"), "smf"], ["pony", "phpbb"], ["", "smf"], [md5("a"), "toString"]]) {
    assert.equal(schemeFrom(hash, engine), null);
  }
});
