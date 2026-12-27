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

// Builds stock Anubis for the Worker: "wine, but Go to Workers".
//
//   node scripts/build-anubis.ts             build (deploys run this first)
//   node scripts/build-anubis.ts --optional  `pnpm dev`: without Go, write
//                                             placeholders instead of failing
//   node scripts/build-anubis.ts --placeholder  branch previews: always write
//                                             placeholders, Anubis is off there
//
// It downloads upstream's own release source (the tarball with vendored
// dependencies and prebuilt assets, checked against the SHA-256 below),
// compiles ./cmd/anubis for GOOS=js GOARCH=wasm, and copies Go's JavaScript
// glue next to it. No upstream file is edited: `go build -overlay` adds the
// three small files in anubis/shim/ (each says why it exists).
//
// To upgrade Anubis: change VERSION and SHA256 (from the release's
// checksums), copy the release's data/botPolicies.yaml over
// anubis/botPolicies.yaml (keep the header and `DENY: 403`), and deploy.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "1.29.0";
const SHA256 = "037b101bf401070779cd60ae637eb9cab380c06f736f2c261c427805115ad43c";
const TARBALL = `anubis-src-vendor-npm-${VERSION}.tar.gz`;
const URL_ = `https://github.com/TecharoHQ/anubis/releases/download/v${VERSION}/${TARBALL}`;

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const shim = join(root, "anubis", "shim");
const build = join(root, "anubis", "build");
// Upstream's source is unpacked outside the tree that lint and tests walk.
const cache = join(root, "node_modules", ".cache", "anubis");
const source = join(cache, `anubis-src-vendor-npm-${VERSION}`);
const wasm = join(build, "anubis.wasm");
const glue = join(build, "wasm_exec.js");
const stampFile = join(build, "stamp");
// Where each shim file goes inside upstream's tree.
const OVERLAY = Object.freeze({
  "bridge_js.go": "cmd/anubis/bridge_js.go",
  "logrotate_js.go": "vendor/github.com/fahedouch/go-logrotate/logrotate_js.go",
  "stores.go": "lib/store/all/all.go",
});

const sha256 = (bytes: string | Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const go = (args: readonly string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): string => execFileSync("go", args, { stdio: ["ignore", "pipe", "inherit"], encoding: "utf8", ...options });

function hasGo() {
  try {
    go(["version"]);
    return true;
  } catch {
    return false;
  }
}

// The build is skipped when nothing it is made from has changed.
const stamp = sha256([VERSION, SHA256, ...readdirSync(shim).sort().map((name) => name + sha256(readFileSync(join(shim, name))))].join("\n"));
if (existsSync(wasm) && existsSync(glue) && existsSync(stampFile) && readFileSync(stampFile, "utf8") === stamp) {
  console.log(`Anubis v${VERSION} (WebAssembly) is up to date.`);
  process.exit(0);
}

mkdirSync(build, { recursive: true });
mkdirSync(cache, { recursive: true });
const placeholder = process.argv.includes("--placeholder");
if (placeholder || !hasGo()) {
  if (!placeholder && !process.argv.includes("--optional")) throw new Error("Go is needed to build Anubis (https://go.dev/dl/).");
  // Without the stamp no later build can take the placeholders for the real one.
  rmSync(stampFile, { force: true });
  // An empty module and empty glue: the Worker bundles, Anubis fails to
  // start, and the forum serves without the CAPTCHA (it fails open).
  writeFileSync(wasm, Uint8Array.of(0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00));
  writeFileSync(glue, "");
  console.warn(placeholder ? "Wrote placeholders for Anubis." : "Go is not installed: wrote placeholders, so the CAPTCHA will not run locally.");
  process.exit(0);
}

if (!existsSync(join(source, "go.mod"))) {
  console.log(`Downloading ${TARBALL} ...`);
  const response = await fetch(URL_);
  if (!response.ok) throw new Error(`${URL_}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== SHA256) throw new Error(`${TARBALL}: SHA-256 does not match the pinned one.`);
  const tarball = join(cache, TARBALL);
  writeFileSync(tarball, bytes);
  execFileSync("tar", ["-xzf", tarball, "-C", cache], { stdio: "inherit" });
  rmSync(tarball);
}

const overlay = join(cache, "overlay.json");
writeFileSync(overlay, JSON.stringify({
  Replace: Object.fromEntries(Object.entries(OVERLAY).map(([file, target]) => [join(source, target), join(shim, file)])),
}));
console.log(`Compiling Anubis v${VERSION} to WebAssembly ...`);
const env = { ...process.env, GOOS: "js", GOARCH: "wasm", GOTOOLCHAIN: "auto", GOFLAGS: "-mod=vendor", CGO_ENABLED: "0" };
go(["build", "-overlay", overlay, "-trimpath", "-ldflags", `-s -w -X github.com/TecharoHQ/anubis.Version=v${VERSION}`, "-o", wasm, "./cmd/anubis"], { cwd: source, env });
const goRoot = go(["env", "GOROOT"], { cwd: source, env }).trim();
copyFileSync(join(goRoot, "lib", "wasm", "wasm_exec.js"), glue);
// Community copies ship the compiled files, so the notices of Anubis, Go and
// every library compiled in have to travel with them.
const notices = readdirSync(source, { recursive: true, encoding: "utf8" })
  .filter((path) => !path.includes("node_modules") && /(?:^|\/)(?:LICEN[CS]E|COPYING|NOTICE)[^/]*$/i.test(path) && !/\.(?:go|js|ts)$/.test(path))
  .sort().map((path) => join(source, path)).filter((path) => statSync(path).isFile());
writeFileSync(join(build, "NOTICES.txt"), [...notices.map((path): [string, string] => [relative(source, path), path]), ["Go", join(goRoot, "LICENSE")] as const]
  .map(([name, path]) => `==== ${name}\n\n${readFileSync(path, "utf8").trim()}\n`).join("\n"));
writeFileSync(stampFile, stamp);
console.log(`Built ${wasm} (${(readFileSync(wasm).length / 1024 / 1024).toFixed(1)} MiB; the Worker cap is 64 MiB).`);
