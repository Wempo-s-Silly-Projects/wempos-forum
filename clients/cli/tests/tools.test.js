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

// Other programs: fzf, gum, chafa, mpv and the rest. Small stand-ins that write
// down what they got take their place, so none of them has to be here.
import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { globalOptions } from "../src/cli.js";
import { fetchPicture, pickPost, picturesOf } from "../src/look.js";
import { showPicture, coloured, confirmWith, findProgram, icon, jq, mediaIn, pick, pictureArgs, playerArgs, toolFor } from "../src/tools.js";
import { makeWords } from "../src/words.js";
import { computer, program, setup } from "./server.js";

// The Rust version doesn't have these.
const skip = program ? "only in the Node version" : false;
const SITE = "https://forum.example";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** A folder of stand-ins: { name: what it does, as sh }. Each one writes what it was given to <name>.args. */
function standIns(t, all) {
  const folder = mkdtempSync(join(tmpdir(), "wempos-forum-tools-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const [name, does] of Object.entries(all)) {
    writeFileSync(join(folder, name), `#!/bin/sh\nprintf '%s\\n' "$@" > '${folder}/${name}.args'\n${does}\n`);
    chmodSync(join(folder, name), 0o755);
  }
  return { folder, path: [folder, "/usr/bin", "/bin"].join(delimiter), got: (name, what = "args") => readFileSync(join(folder, `${name}.${what}`), "utf8") };
}

/** Runs `work` in this program as if these were on the PATH, with settings of its own. */
async function here(t, all, work, env = {}) {
  const tools = standIns(t, all);
  const before = { ...process.env };
  Object.assign(process.env, { PATH: tools.folder, XDG_CONFIG_HOME: tools.folder, KITTY_WINDOW_ID: "", GHOSTTY_RESOURCES_DIR: "", TERM: "xterm", TERM_PROGRAM: "", LC_TERMINAL: "", ...env });
  try {
    return await work(tools);
  } finally {
    for (const name of Object.keys(process.env)) if (!Object.hasOwn(before, name)) delete process.env[name];
    Object.assign(process.env, before);
  }
}
const CAT = "/bin/cat";

test("the players' part is still the website's", () => {
  const part = (path, end) => { const text = readFileSync(new URL(path, import.meta.url), "utf8"); return text.slice(text.indexOf("const MAX_URL"), end ? text.indexOf(end) : undefined).trimEnd(); };
  assert.equal(part("../src/tools.js"), part("../../../public/js/text/embeds.js", "async function putPlayer"), "copy it from public/js/text/embeds.js");
});

test("only a link alone in its paragraph plays, from YouTube or this forum", () => {
  const body = "look:\n\nhttps://youtu.be/dQw4w9WgXcQ?t=1m5s\n\n[my song](/files/song.mp3)\n\nhttps://elsewhere.example/a.mp4\n\nsee https://youtu.be/dQw4w9WgXcQ\n\n```\nhttps://youtu.be/dQw4w9WgXcQ\n```\n\n--script=/tmp/x.lua";
  assert.deepEqual(mediaIn(body, SITE).map(({ kind, url, name }) => [kind, url, name]), [
    ["youtube", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "YouTube"], ["audio", `${SITE}/files/song.mp3`, "my song"],
  ]);
  assert.deepEqual(mediaIn("https://youtu.be/--script=ab\n\nhttps://user@forum.example/a.mp4\n\njavascript:a.mp4", SITE), []);
});

test("a player gets the address, where to start, and nothing of yours", () => {
  const video = { kind: "youtube", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", start: 65 };
  assert.deepEqual(playerArgs("mpv", video, { DISPLAY: ":0" }), ["--start=65", "--", video.url]);
  assert.deepEqual(playerArgs("vlc", video, {}), ["--play-and-exit", "--start-time=65", video.url]);
  assert.deepEqual(playerArgs("tplay", video, {}), ["--browser", "none", video.url]);
});

test("programs are only looked for in folders with a whole address", async (t) => {
  await here(t, { chafa: "" }, ({ folder }) => {
    assert.equal(findProgram("chafa"), join(folder, "chafa"));
    assert.equal(findProgram("chafa", { PATH: "." }), null);
    assert.equal(findProgram("chafa", { PATH: "" }), null);
    assert.equal(findProgram("fzf"), null);
  });
});

test("each job goes to the first program that's here, or the one you picked", async (t) => {
  await here(t, { gum: "", fzf: "", chafa: "", kitten: "", imgcat: "" }, () => {
    assert.equal(toolFor("picker").tool, "fzf");
    assert.equal(toolFor("pictures").tool, "chafa");
    assert.equal(toolFor("pictures", { KITTY_WINDOW_ID: "1" }).tool, "icat");
    assert.equal(toolFor("pictures", { TERM_PROGRAM: "iTerm.app" }).tool, "imgcat");
    assert.equal(toolFor("picker", { WEMPOS_FORUM_PICKER: "gum" }).tool, "gum");
    assert.equal(toolFor("picker", { WEMPOS_FORUM_PICKER: "off" }), null);
    assert.equal(toolFor("player"), null);
  });
});

test("fzf gets clean rows, and what it says is only a place in the list", async (t) => {
  const rows = [{ id: 7, label: "one\u001b]0;gotcha\u0007\n0\tzero" }, { id: 9, label: "$(touch /tmp/no) `id`" }];
  await here(t, { fzf: `${CAT} > "$0.input"; ${CAT} "$0.answer"` }, ({ folder, got }) => {
    const answer = (text) => { writeFileSync(join(folder, "fzf.answer"), text); return pick(rows, { title: "post", folder: "/some/where" }); };
    assert.equal(answer("1\t$(touch /tmp/no) `id`\n"), 9);
    assert.equal(got("fzf", "input"), "0\tone]0;gotcha 0 zero\n1\t$(touch /tmp/no) `id`");
    assert.match(got("fzf"), /^--preview='[^']+' '[^']+preview\.js' \{1\}$/m);
    assert.equal(answer("5\tnot there\n"), null);
    assert.equal(answer("something else\n"), null);
  });
  await here(t, { fzf: "exit 130" }, () => assert.equal(pick(rows, { title: "post" }), null));
  await here(t, { fzf: "exit 2" }, () => assert.throws(() => pick(rows, { title: "post" }), /tools set picker off/));
  await here(t, {}, () => assert.equal(pick(rows, { title: "post" }), undefined));
});

test("only a real post number gets to other programs", async (t) => {
  const posts = [{ id: "--danger", body: "a" }, { id: 4, body: "b" }, { id: "5; rm", body: "c" }];
  const cli = { options: {}, site: SITE, forum: {}, words: makeWords(), get: async () => ({ posts }), has: () => false, siteFacts: async () => ({}), plain: String, lines: ({ body }) => [body] };
  await here(t, { fzf: `${CAT} > "$0.input"; printf '0\\tx\\n'` }, async ({ got }) => {
    assert.equal(await pickPost(cli), 4);
    assert.match(got("fzf", "input"), /^0\t#4 [^\n]*$/);
  });
});

test("gum picks and asks too", async (t) => {
  await here(t, { gum: `[ -s /dev/stdin ] && ${CAT} > "$0.input"; echo '2  two'` }, ({ got }) => {
    assert.equal(pick([{ id: "a", label: "one" }, { id: "b", label: "two" }], { title: "board" }), "b");
    assert.equal(got("gum", "input"), "1  one\n2  two");
    assert.equal(confirmWith("--sure?"), true);
    assert.equal(got("gum"), "confirm\n--default=false\n--\n--sure?\n");
  });
  await here(t, { gum: "exit 1" }, () => assert.equal(confirmWith("sure?"), false));
  await here(t, { gum: "exit 2" }, () => assert.equal(confirmWith("sure?"), undefined));
});

test("a picture program gets a real picture in a file we named, and it's gone after", async (t) => {
  await here(t, { chafa: `for last; do :; done; ${CAT} "$last" > "$0.input"` }, async ({ folder, got }) => {
    assert.equal(await showPicture(PNG, { columns: 100, rows: 30 }), true);
    const [size, animate, file] = got("chafa").trim().split("\n");
    assert.deepEqual([size, animate], ["--size=80x24", "--animate=off"]);
    assert.match(file, /wempos-forum-\w+\/picture\.png$/);
    assert.equal(existsSync(file), false);
    assert.equal(readFileSync(join(folder, "chafa.input")).subarray(1, 4).toString(), "PNG");
    rmSync(join(folder, "chafa.args"));
    assert.equal(await showPicture(Buffer.from("<svg onload=x>")), false);
    assert.equal(existsSync(join(folder, "chafa.args")), false);
  });
  assert.deepEqual(pictureArgs("icat", "a.png", { columns: 40, rows: 12, isPane: true }), ["icat", "--clear", "--transfer-mode=memory", "--unicode-placeholder", "--stdin=no", "--place=40x12@0x0", "a.png"]);
  assert.deepEqual(pictureArgs("imgcat", "a.png", { columns: 40, rows: 12 }), ["-W", "40", "-H", "12", "a.png"]);
});

test("a post's pictures are only the ones you may see, and only on the forum", async () => {
  const gif = "0b0c4a3e-0000-4000-8000-00000000000";
  assert.deepEqual(picturesOf({ attachments: [{ id: "a-1" }, { id: "b", awaiting: true }], body: `[gif:${gif}1] ||[gif:${gif}2]|| [gif:../../x]` }), ["/api/attachments/a-1", `/api/gifs/${gif}1`]);
  await assert.rejects(fetchPicture({}, "/api/attachments/../../elsewhere"), /not a picture/);
});

test("bat and jq get the text over stdin, and a post can't give bat options", async (t) => {
  await here(t, { bat: CAT, jq: CAT }, ({ got }) => {
    assert.equal(coloured("let a;\n", "js"), "let a;");
    assert.match(got("bat"), /^--language=js$/m);
    assert.equal(coloured("a", "--config-file=x"), null);
    assert.equal(coloured("a", undefined), null);
    assert.equal(jq("--from-file x", "{}"), "{}");
    // An older jq doesn't know "--", so a space keeps it from being an option.
    assert.equal(got("jq"), "-r\n-M\n --from-file x\n");
  });
  await here(t, {}, () => assert.throws(() => jq(".", "{}"), /needs jq/));
});

test("icons only when they're on", () => {
  assert.equal(icon("like", false), "");
  assert.equal(icon("like", true), "\uf004 ");
  assert.equal(icon("nothing", true), "");
});

test("--jq and --curl", () => {
  assert.deepEqual([globalOptions(["feed", "--jq", ".posts"]).jq, globalOptions(["feed", "--jq=.a=1"]).jq, globalOptions(["feed", "--jq", "."]).json], [".posts", ".a=1", true]);
  assert.throws(() => globalOptions(["feed", "--jq"]), /needs a value/);
});

test("the commands: tools, play, --jq, --curl, and your own", { skip }, async (t) => {
  const { forum, site } = await setup(t);
  await forum.owner("admin/modules", "PUT", { id: "embeds", enabled: true });
  forum.post(500, 3, { body: "https://youtu.be/dQw4w9WgXcQ?t=30\n\n/files/song.mp3" });
  forum.post(501, 3, { body: "just words" });
  const { path, got } = standIns(t, { mpv: "", fzf: "", jq: "echo picked" });
  const me = computer(site);
  t.after(() => me.remove());
  const run = (typed) => me.run(typed, { env: { PATH: path } });

  assert.match((await run(["tools"])).out, /✓ mpv[\s\S]*player {4}mpv[\s\S]*your own commands: none/);
  assert.equal((await run(["play", "500"])).code, 0);
  assert.match(got("mpv"), /--start=30\n(?:.*\n)*--\nhttps:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ\n$/);
  await run(["tools", "set", "mpv-options", "--", "--mute=yes", "--volume=20"]);
  await run(["play", "500", "2"]);
  assert.match(got("mpv"), new RegExp(`--mute=yes\\n--volume=20\\n--\\n${site}/files/song\\.mp3\\n$`));
  assert.match((await run(["play", "501"])).trouble, /nothing to play/);
  assert.match((await run(["play", "500", "3"])).trouble, /has 2 to play/);
  await run(["tools", "set", "player", "off"]);
  assert.match((await run(["play", "500"])).trouble, /need mpv, vlc or tplay.*youtube/s);
  assert.match((await run(["tools", "set", "player", "rm"])).trouble, /one of: mpv, vlc, tplay, off, auto/);
  assert.match((await run(["tools", "set", "rm-options", "x"])).trouble, /there's no rm here/);
  await forum.owner("admin/modules", "PUT", { id: "embeds", enabled: false });

  assert.equal((await run(["post", "501", "--jq", ".body"])).out, "picked\n");
  assert.equal((await run(["board", "it's", "--curl"])).out, `curl --fail '${site}/api/posts?board=it%27s'\n`);
  assert.match((await run(["like", "501", "--curl"])).trouble, /only for commands that read/);
  assert.match((await run(["pick"])).trouble, /real terminal/);
  await run(["tools", "set", "picker", "off"]);
  assert.match((await run(["pick"])).trouble, /fzf or gum/);

  const own = join(me.home, "wempos-forum", "commands");
  mkdirSync(own, { recursive: true });
  writeFileSync(join(own, "hey"), "#!/bin/sh\necho \"$WEMPOS_FORUM_SITE $1\"\n");
  assert.match((await run(["hey"])).trouble, /there's no "hey"/);
  chmodSync(join(own, "hey"), 0o755);
  writeFileSync(join(own, "feed"), "#!/bin/sh\necho not this one\n");
  chmodSync(join(own, "feed"), 0o755);
  assert.equal((await run(["hey", "you; rm"])).out, `${site} you; rm\n`);
  assert.doesNotMatch((await run(["feed"])).out, /not this one/);
});
