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

// Everything else about the look comes from the forum's own stylesheets.
const CSS = `.header-inner{grid-template-columns:auto}
.main-content{min-height:0;margin-block:1.6rem 2.5rem}
.goodbye{text-align:center}
.goodbye h1{margin:0 0 1rem;font-size:clamp(1.6rem,5vw,2.2rem);line-height:1.2;letter-spacing:-.025em}
.goodbye video{display:block;width:100%;aspect-ratio:16/9;border:2px solid var(--ink);border-radius:.7rem .9rem .65rem .8rem;background:#171433}
.goodbye p{max-width:56ch;margin:1rem auto;line-height:1.55}
.goodbye .big{min-height:3.4rem;padding:.8rem 1.6rem;font-size:1.25rem}
.goodbye .note{margin-block:.9rem .2rem;color:var(--muted);font-size:.95rem}
.links{display:flex;flex-wrap:wrap;gap:.4rem 1.2rem}`;

const JS = `try{const t=localStorage.getItem("forum-theme");if(t==="dark"||t==="light")document.documentElement.dataset.theme=t}catch{}
const b=document.getElementById("export"),s=document.getElementById("note");
const session=async()=>{try{const r=await fetch("/api/session",{headers:{Accept:"application/json"},cache:"no-store"});const d=await r.json();
return r.ok?(d.user?"in":"out"):d.error==="captcha required"?"check":"out"}catch{return "out"}};
// A run-out browser check looks like being signed out, so pass it first and come back here.
const run=async back=>{const now=await session();
if(now==="in"){s.textContent="your download is starting. check your downloads folder!";location.assign("/api/me/export")}
else if(now==="check"&&!back)location.assign("/.within.website/?redir="+encodeURIComponent(location.origin+"/goodbye?export"));
else location.assign("/signin")};
if(location.search==="?export"){history.replaceState(null,"","/goodbye");run(true)}
else session().then(now=>{if(now==="in")s.textContent="you're signed in, so the button downloads your data right away."});
b.addEventListener("click",e=>{e.preventDefault();run(false)});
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
<link rel="stylesheet" href="/styles.css">
<link rel="stylesheet" href="/responsive.css">
<style nonce="NONCE">${CSS}</style>
</head>
<body>
<header class="site-header"><div class="header-inner">
<a class="brand" href="/goodbye"><span class="brand-mark" aria-hidden="true">W</span><span>Wempo's Forum</span></a>
</div></header>
<main class="main-content">
<section class="panel goodbye">
<h1>👋 bye for now, UK friends</h1>
<video controls playsinline preload="metadata" poster="/goodbye/goodbye.jpg" src="/goodbye/goodbye.mp4" aria-label="a short goodbye video from wempo's forum, with captions"></video>
<p>wempo's forum isn't available in the UK right now. the UK's Online Safety Act sets rules for every forum people there can use, even tiny ones, so for now it's closed there. it's not about anything you did.</p>
<a class="button button-primary big" id="export" href="/signin">📦 export your data</a>
<p class="note" id="note" role="status">you'll sign in first, then you land back here. press it again and your data downloads.</p>
</section>
</main>
<footer class="site-footer"><p class="links"><a href="/?settings">delete my account</a><a href="/privacy">privacy</a><a href="/terms">terms</a><a href="/copyright">copyright</a><a href="/take-it-down">take it down</a></p></footer>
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
      "Content-Security-Policy": `default-src 'none'; media-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; style-src 'self' 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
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
