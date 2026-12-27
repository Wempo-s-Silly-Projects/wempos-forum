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

// The goodbye page people in the UK get while the forum is closed there.
// It runs on wempos-forum.com/goodbye*, next to the forum, so the export button
// can see if you're signed in. It never reads or stores anything itself.
const MEDIA = "https://raw.githubusercontent.com/Wempo-s-Silly-Projects/wempos-forum/dd1c5312160eee3fdc66a347a099a3f33b426576/scripts/uk-goodbye/"; // this folder on GitHub, pinned to one commit
const FILES = new Map([
  ["/goodbye/goodbye.mp4", "video/mp4"],
  ["/goodbye/goodbye.jpg", "image/jpeg"],
]);

const CSS = `*{box-sizing:border-box;margin:0}
html{color-scheme:dark}
body{min-height:100vh;display:grid;place-items:center;padding:24px 16px;color:#f7f4ff;text-align:center;
font:400 1.125rem/1.5 "Comic Relief","Comic Neue","Forum Emoji",system-ui,sans-serif;
background:radial-gradient(circle at 50% 20%,#3b2a7a,#171433 75%) fixed}
main{width:min(800px,100%);display:grid;gap:20px;justify-items:center}
h1{font-size:clamp(1.8rem,6vw,2.9rem);line-height:1.2}
video{width:100%;aspect-ratio:16/9;border-radius:20px;background:#171433;box-shadow:0 14px 40px #0007}
p{max-width:56ch}
.big{display:inline-block;padding:16px 34px;border-radius:18px;background:#ffcf5c;color:#1c1a33;font-weight:700;
font-size:1.35rem;text-decoration:none;box-shadow:0 7px 0 #b88a1f}
.big:hover{background:#ffdb85}.big:active{transform:translateY(4px);box-shadow:0 3px 0 #b88a1f}
.row{display:flex;flex-wrap:wrap;gap:8px 22px;justify-content:center}
a{color:#ffdf94}:focus-visible{outline:3px solid #fff;outline-offset:4px;border-radius:8px}
small{color:#cfc9ea;font-size:.95rem}`;

const JS = `const b=document.getElementById("export"),s=document.getElementById("note");
const signedIn=async()=>{try{const r=await fetch("/api/session",{headers:{Accept:"application/json"},cache:"no-store"});
return r.ok&&Boolean((await r.json()).user)}catch{return false}};
let known=signedIn();
known.then(yes=>{if(yes)s.textContent="you're signed in, so the button downloads your data right away."});
b.addEventListener("click",async e=>{e.preventDefault();
if(await known){s.textContent="your download is starting. check your downloads folder!";location.assign("/api/me/export")}
else location.assign("/signin")});
addEventListener("pageshow",e=>{if(e.persisted)location.reload()});`;

const PAGE = `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>bye for now · Wempo's Forum</title>
<link rel="icon" href="/favicon.ico">
<link rel="stylesheet" href="/fonts/forum/forum-font.css">
<link rel="stylesheet" href="/fonts/twemoji/twemoji.css">
<style nonce="NONCE">${CSS}</style>
</head>
<body>
<main>
<h1>👋 bye for now, UK friends</h1>
<video controls playsinline preload="metadata" poster="/goodbye/goodbye.jpg" src="/goodbye/goodbye.mp4" aria-label="a short goodbye video from wempo's forum, with captions"></video>
<p>wempo's forum isn't available in the UK right now. the UK's Online Safety Act sets rules for every forum people there can use, even tiny ones, so for now it's closed there. it's not about anything you did.</p>
<a class="big" id="export" href="/signin">📦 export your data</a>
<small id="note" role="status">you'll sign in first, then you land back here. press it again and your data downloads.</small>
<p class="row"><a href="/?settings">delete my account</a><a href="/privacy">privacy</a><a href="/take-it-down">take it down</a></p>
</main>
<script nonce="NONCE">${JS}</script>
</body>
</html>`;

const SAFE = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "X-Frame-Options": "DENY",
  "Strict-Transport-Security": "max-age=31536000",
};

function page() {
  const nonce = crypto.randomUUID();
  return new Response(PAGE.replaceAll("NONCE", nonce), {
    headers: {
      ...SAFE,
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
      "Content-Security-Policy": `default-src 'none'; media-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; style-src 'self' 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    },
  });
}

// Safari only plays a video when it can ask for a piece of it (Range).
async function media(request, path, type) {
  const range = request.headers.get("Range");
  const from = await fetch(MEDIA + path.split("/").pop(), {
    headers: range ? { Range: range } : {},
    cf: { cacheEverything: true, cacheTtl: 31536000 },
  });
  if (!from.ok && from.status !== 416) return new Response("the video isn't loading right now. try again in a bit.", { status: 502, headers: SAFE });
  const headers = new Headers({ ...SAFE, "Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "public, max-age=86400" });
  for (const name of ["Content-Length", "Content-Range", "ETag"]) {
    const value = from.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(request.method === "HEAD" ? null : from.body, { status: from.status, headers });
}

export default {
  async fetch(request) {
    if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { ...SAFE, Allow: "GET, HEAD" } });
    const { pathname } = new URL(request.url);
    const type = FILES.get(pathname);
    if (type) return media(request, pathname, type);
    if (pathname === "/goodbye") return page();
    return new Response(null, { status: 302, headers: { ...SAFE, Location: "/goodbye" } });
  },
};
