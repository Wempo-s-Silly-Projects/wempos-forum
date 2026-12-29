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

// Where the vendored browser libraries come from (owner decision
// 2026-12-13): every library that the npm registry publishes byte for byte is
// served from jsDelivr at an exact, pinned version, and every file carries a
// Subresource Integrity hash, so the browser refuses a file that differs by a
// single byte from the copy we reviewed. Nothing here is "latest": a new
// version means a new row (and a new hash).
//
// Each row is [path under /js/vendor/, "<package>@<version>/<file>", SRI,
// SPDX licence, optional bare specifier]. Every licence is compatible with AGPL-3.0-or-later; since
// the files no longer live in the repo, this column (not REUSE.toml) records
// them, and docs/vendor-libraries.md lists them per library.
// The sha384 is of the exact file in that package's registry tarball, which
// jsDelivr serves unchanged at https://cdn.jsdelivr.net/npm/<package>@<version>/<file>.
//
// How the rows are used:
//  - ES modules keep importing "./vendor/…": the import map in index.html
//    (built from these rows by vendorImportMap(), pinned equal by
//    tests/vendor-cdn.test.ts) points those URLs at jsDelivr and lists each
//    file's integrity, so static and dynamic imports are both checked. A
//    vendor module's own relative imports resolve to its jsDelivr siblings,
//    which are listed too.
//  - A row with a fifth column also maps that bare specifier (say
//    "@vibrant/core") to the row's file, for vendor ES modules that import
//    their dependencies by package name. That file must be the package's
//    ESM entry, and every file the import graph reaches needs its own row.
//  - Classic scripts, stylesheets and the modulepreload hint go through
//    pinVendorElement(): pinned URL, integrity, crossorigin="anonymous" (so
//    no cookies or credentials ever go to the CDN).
// SELF_HOSTED_VENDOR stays same-origin and committed: two files no
// registry tarball has a byte-identical copy of (Prism's custom download
// build and the core-js-builder bundle), plus Plyr's icon sprite, which Plyr inlines with <use> and which
// browsers refuse to reference across origins.
//
// scripts/vendor-fetch.ts downloads the pinned files from the registry into
// public/js/vendor/ (git-ignored, never deployed) and checks every hash, so
// the Node test suite can still import and inspect them.

export const VENDOR_CDN_ORIGIN = "https://cdn.jsdelivr.net";
export const VENDOR_CDN_BASE = VENDOR_CDN_ORIGIN + "/npm/";
export const VENDOR_PATH = "/js/vendor/";

export const SELF_HOSTED_VENDOR = Object.freeze(["core-js.js", "plyr.svg", "prism.js"]);

export const VENDOR_PINS = Object.freeze(([
  ["ansi_up.js", "ansi_up@6.0.6/ansi_up.js", "sha384-UqO5igYqtn31vMYkehbRHvHt4IjXnVP23CXozLpc755+milvKv//67GdhmweFyEF", "MIT"],
  ["auto-animate.js", "@formkit/auto-animate@0.11.0/index.mjs", "sha384-lgp4h2GMw5FR5Pd6sQ5U0Hr8yoOeb8YcjTwYdvLZFQ2lRR5OvKCA1UBkHR88Ysj6", "MIT"],
  ["bidi.js", "bidi-js@1.1.0/dist/bidi.mjs", "sha384-r5TNx/2kBQ5P5Kxri6VzIW2NzcH0dpMpFaU4g6OVZj8fWNja7SXBrkpiTePFdVpO", "MIT"],
  ["browser-image-compression.mjs", "browser-image-compression@2.0.2/dist/browser-image-compression.mjs", "sha384-V6+Yi25UbnX320LeJ7icQIu8QiRj5Nh89e3MlSW/6G/HFIAfhyLEOOy12dlXsUq/", "MIT"],
  ["canvas-txt.js", "canvas-txt@5.0.2/dist/index.js", "sha384-7Tmlu7teD2zOFbvDHIUez50umB1ZFMOpac774xM//rIN1/rdnIevGigiQQoBEhtF", "MIT"],
  ["client-zip.js", "client-zip@2.6.0/index.js", "sha384-tycddHNg6cyDPFh0X/+fHbHUyxWXVTGT2scLHg/tfRuJufAF2jWGJAAEwmtOFEQb", "MIT"],
  ["colord-a11y.mjs", "colord@2.14.1/plugins/a11y.mjs", "sha384-iK3ezprd8VYN/1nKy6gMEA2FdknZUVN03zsEnUdjBF5Py/PDGLJSzRPBQ1l/GgHW", "MIT"],
  ["colord.mjs", "colord@2.14.1/index.mjs", "sha384-WHQt7HGhiFa6Z1RHEkRiqSGypFFXxG9vSBX4pf1nh0oifZRkcjSTrAk0A7eMtnex", "MIT"],
  ["coloris.min.css", "@melloware/coloris@0.26.0/dist/coloris.min.css", "sha384-DY3umZptOgjUNshBFbvu1+3RVFPoD1/CgGcc1yyJ77/aFOJ7jtN4BORnz/D/xF0n", "MIT"],
  ["coloris.min.js", "@melloware/coloris@0.26.0/dist/esm/coloris.min.js", "sha384-2QDKzD4aaTnm7fcjxGCDF+i8yrvPKAv/R5u1sdGzWg38i2kU7y2wuwNV5SX3HAyB", "MIT"],
  ["confetti.browser.js", "canvas-confetti@1.9.4/dist/confetti.browser.js", "sha384-bopE5cbMjKUprmGnIRk2UdvCnHImrRLCtNW2uR6oDYqO+o3XWJeuIrWWxDzeDgNW", "ISC"],
  ["countUp.js", "countup.js@2.10.1/dist/countUp.js", "sha384-8wVK8LaBmA1tNvA42omWA4r8pGtDgkGEbDEk1MpBoqpc57LIjratTuSuL/Xxk8F7", "MIT"],
  ["cropper.esm.js", "cropperjs@2.3.1/dist/cropper.esm.js", "sha384-d+DNyxRoTh/XTR3n2/disoMGP4mRqAUOIoa75/XWKUh7UJyhYPU8uXQgfVodDcJ7", "MIT"],
  ["cursor-effects.browser.js", "cursor-effects@1.0.18/dist/browser.js", "sha384-FMINDQUdC3urm7GrtpM8jjwMf+IaoB4aRmEclDNrRhm3xXKvXq2xt7AgG83Thpk8", "MIT"],
  ["driver.css", "driver.js@1.14.0/dist/driver.css", "sha384-BJfO5/tOobs3YQKlK7AV19ilZxd21Hf8EaBcHREEzsJqlntNPqPWP27BSUqHQ45G", "MIT"],
  ["driver.js.iife.js", "driver.js@1.14.0/dist/driver.js.iife.js", "sha384-0fSBYDd+zN+yo/szH/rAT0tN30dPGCDcfyS9XXEQtz/tXLMqBh/ewu0KDMlZQKjQ", "MIT"],
  ["exifr/lite.esm.mjs", "exifr@7.1.3/dist/lite.esm.mjs", "sha384-4e0vIbisXOAFazhk8Xdn14QYn27tXbiJYqPQ9Fal+LvwHqLfCo0C6PFuJMK5wFRy", "MIT"],
  ["floating-ui.core.umd.min.js", "@floating-ui/core@1.8.0/dist/floating-ui.core.umd.min.js", "sha384-HNCdK6HYLs4EKIDg2Ml3NdfNMVD/LcFbGXnagRABpWmpJjiEuhrtSIckScRnqDOD", "MIT"],
  ["floating-ui.dom.umd.min.js", "@floating-ui/dom@1.8.0/dist/floating-ui.dom.umd.min.js", "sha384-h02fHnOrZRtL8NvKyMkr2vfTxUr0lTnQdZexzrbPfME4nd74qGfOZ97tbiroJo1Y", "MIT"],
  ["franc-min/data.js", "franc-min@6.2.0/data.js", "sha384-Q2vnUqQT2HtHGwtQezlyQx068ox+kgtQQOFHY7Ab7rZrxYJIEQCf9yoAqvEX/3yu", "MIT"],
  ["franc-min/expressions.js", "franc-min@6.2.0/expressions.js", "sha384-nbg2luLJBzBbFfgtNiAlP7kOqzDv3x8olTy8aSScwyGqvZbqg2UX7swjnk85hvMz", "MIT"],
  ["fuzzysort.min.js", "fuzzysort@4.0.2/fuzzysort.min.js", "sha384-n1hy/lLjSF/qXTpy24Av02QUNkFiKJpOgmt1ldmhYnctDlNPS9xZ/hY9nd9o4vZC", "MIT"],
  ["fzstd.mjs", "fzstd@0.1.1/esm/index.mjs", "sha384-/9U+PI4QddC9gB4/70Oc1Jky1kqgNYz0C+Bne06NjReFT5QhWw5R7nz2a+sIGmQ9", "MIT"],
  ["headroom.js", "headroom.js@0.12.0/dist/headroom.js", "sha384-CfdwAX1FglbMjCO9wZ43yKmy0nL9+GXJeoPHCdqDHpbFVAUDmTSGN1Sx4fUWIqx0", "MIT"],
  ["hls.light.min.mjs", "hls.js@1.7.5/dist/hls.light.min.mjs", "sha384-1j7D8H940A5QvXlQ9d3kofzhRXWig2cXw6Ki6MIXrhnizrgRT6MkjBENLAcx/drz", "Apache-2.0"],
  ["idb-keyval.js", "idb-keyval@6.3.0/dist/index.js", "sha384-6MX9HxdUFDE8aDbEiWuYu16jm4jmhhQJFItTZky0FKFaPevnCGHxI5UlG+Mc2Qd3", "Apache-2.0"],
  ["is-animated/index.mjs", "is-animated@3.0.22/src/index.mjs", "sha384-RL/KcarQdwr8op4D8eCbuefp2eHhed0mItGBQ/DQBOwJ2rcHlVJ2QboaHK8yue+N", "MIT"],
  ["is-animated/utils/avif.mjs", "is-animated@3.0.22/src/utils/avif.mjs", "sha384-OyLL9K76a0RIf9BmHX3JErYjIyODXy7mZk5ZQMSXsVpBxU4H66xRaFtMHijo0c49", "MIT"],
  ["is-animated/utils/gif.mjs", "is-animated@3.0.22/src/utils/gif.mjs", "sha384-rAHd2jHeUJFF8EUcEN/8ji2nDCLFBgpmRGR0EASX5WftKkxsKoZQp5p5hKjcLKtY", "MIT"],
  ["is-animated/utils/png.mjs", "is-animated@3.0.22/src/utils/png.mjs", "sha384-2O1Pq8NiNc0Ti/qBOyyDpZS0KgEQdHbo4Sgi0xvVVkvFs/0VKDd2UElP3uYMfVTw", "MIT"],
  ["is-animated/utils/webp.mjs", "is-animated@3.0.22/src/utils/webp.mjs", "sha384-J3NwpnlZ/bYroUDb7h8XlziCE7cpi20nsc8OJO6U9zvotyJfnld0FjuZzn3h4S+A", "MIT"],
  ["json-formatter.umd.js", "json-formatter-js@2.5.23/dist/json-formatter.umd.js", "sha384-8KRpy01QTg6FnhY7eTFnfxqfnEVhp+w02DwpW3625yhjkAPKT0zlJ278BBTdsjm5", "MIT"],
  ["katex/fonts/KaTeX_AMS-Regular.woff2", "katex@0.19.1/dist/fonts/KaTeX_AMS-Regular.woff2", "sha384-PY9KakbvJJoGRFr9TsImY6e9PzVmMRFtphQ0xTPhQj7VgIR9nnPXP2nA4P49sNux", "MIT"],
  ["katex/fonts/KaTeX_Caligraphic-Bold.woff2", "katex@0.19.1/dist/fonts/KaTeX_Caligraphic-Bold.woff2", "sha384-GhFwF3Lk94gRRX3fKvK8qVRIaPRKBawaOWoLpTeJCC1rYaTrY7A8sjVjyaJCdvb0", "MIT"],
  ["katex/fonts/KaTeX_Caligraphic-Regular.woff2", "katex@0.19.1/dist/fonts/KaTeX_Caligraphic-Regular.woff2", "sha384-0LpsQdZ8FRkW+0vIhMl+kNMsgYPhTA7pbCJDt43k6AHTpq7dv67sLl+bIaMuOiON", "MIT"],
  ["katex/fonts/KaTeX_Fraktur-Bold.woff2", "katex@0.19.1/dist/fonts/KaTeX_Fraktur-Bold.woff2", "sha384-23N9yDc6628Shv+2pdeDIDYIXemJPKfZaANtneHGjhBoaxqeQsZQFBRLj+0/drG9", "MIT"],
  ["katex/fonts/KaTeX_Fraktur-Regular.woff2", "katex@0.19.1/dist/fonts/KaTeX_Fraktur-Regular.woff2", "sha384-N4B5/o3aSwC8EE7MIGghu2mB6cSIwYHNyiY9bhuVnozyLoHpYT+VEEjdYqJ+7mN7", "MIT"],
  ["katex/fonts/KaTeX_Main-Bold.woff2", "katex@0.19.1/dist/fonts/KaTeX_Main-Bold.woff2", "sha384-MnzwPa3V5+Sly78huHTxfNszB+vQQmvhX4O4+m3UZ7LzQoA9wxEhsgxQsvW1y8dV", "MIT"],
  ["katex/fonts/KaTeX_Main-BoldItalic.woff2", "katex@0.19.1/dist/fonts/KaTeX_Main-BoldItalic.woff2", "sha384-XtHiL6YLLShFl6oq2ZOcqTQBsloU+AvJDaGE7Xz/76bt4BWZuJn8tsj7dHnKndKi", "MIT"],
  ["katex/fonts/KaTeX_Main-Italic.woff2", "katex@0.19.1/dist/fonts/KaTeX_Main-Italic.woff2", "sha384-pZ+saBD2/qiUjsKqk1z1NqixWQMZGxYCRcit0Dqfscp5Mj2xUX8bxMm8iKOYsAsQ", "MIT"],
  ["katex/fonts/KaTeX_Main-Regular.woff2", "katex@0.19.1/dist/fonts/KaTeX_Main-Regular.woff2", "sha384-K4rU/m6R4ygdFA2s4iphVuNOm4ksiQlo7BPut2DKbuGQFsmOTsh1vie2QdS8+qD/", "MIT"],
  ["katex/fonts/KaTeX_Math-BoldItalic.woff2", "katex@0.19.1/dist/fonts/KaTeX_Math-BoldItalic.woff2", "sha384-/bG/IuB65SsDidFgz28e7vwT1pxHih+EkPgQpjqmDVtOaSsPi/CXI7uT4nJnozAI", "MIT"],
  ["katex/fonts/KaTeX_Math-Italic.woff2", "katex@0.19.1/dist/fonts/KaTeX_Math-Italic.woff2", "sha384-ahAgpD3waV7F+QiHuM0WaQnVF/FMS0RXhS0dsThbGBuwv3RPHoxvT/8UGwzyOATH", "MIT"],
  ["katex/fonts/KaTeX_SansSerif-Bold.woff2", "katex@0.19.1/dist/fonts/KaTeX_SansSerif-Bold.woff2", "sha384-FWRmzdMUcxpbgWzOqA1THk/7QOuMshS6cTUeprW3TVnzjVrGnO9oCvWhE9lEwgGX", "MIT"],
  ["katex/fonts/KaTeX_SansSerif-Italic.woff2", "katex@0.19.1/dist/fonts/KaTeX_SansSerif-Italic.woff2", "sha384-cIAn4buHZvRkXL5LFuK8pAPVzxv0niY78zTOBRHvRmalHZh9IYFAzZQPwNnHj05g", "MIT"],
  ["katex/fonts/KaTeX_SansSerif-Regular.woff2", "katex@0.19.1/dist/fonts/KaTeX_SansSerif-Regular.woff2", "sha384-hFb2fFUxKsM3r80syP3hRUPdmRjMS09eYDF7almTU926xWabYjc1wdbrC7CaV5N/", "MIT"],
  ["katex/fonts/KaTeX_Script-Regular.woff2", "katex@0.19.1/dist/fonts/KaTeX_Script-Regular.woff2", "sha384-A6AdZ/mywRJao07EiGdwk4swWZyx+X1pi9aYMAdEYNUcIzbZzbrOlEnIBFn2tUvI", "MIT"],
  ["katex/fonts/KaTeX_Size1-Regular.woff2", "katex@0.19.1/dist/fonts/KaTeX_Size1-Regular.woff2", "sha384-vXXP3yBdT6+htUbz5gNLFqA/PE6AUmW++GDGZTnxOaHX2IFPIG1ie1qo3Ra6QXHy", "MIT"],
  ["katex/fonts/KaTeX_Size2-Regular.woff2", "katex@0.19.1/dist/fonts/KaTeX_Size2-Regular.woff2", "sha384-hCKAtKJzh4FhbOKEWInGgZoaS+sek0VFv7B866K51w2+KRZ5E6GJcpWQHbEPGPZz", "MIT"],
  ["katex/fonts/KaTeX_Size3-Regular.woff2", "katex@0.19.1/dist/fonts/KaTeX_Size3-Regular.woff2", "sha384-dJES0vnXQqt06SV8gVM87Qsddvp2jjMCSjJ/jfADNWOP1feq4AqxkHeo/HZRTeya", "MIT"],
  ["katex/fonts/KaTeX_Size4-Regular.woff2", "katex@0.19.1/dist/fonts/KaTeX_Size4-Regular.woff2", "sha384-N0i7aW7M3/ioHKtRjR78Td+YATjbmUh0waMuUQOjBtv/bp4qTWd58I4etzZ71USy", "MIT"],
  ["katex/fonts/KaTeX_Typewriter-Regular.woff2", "katex@0.19.1/dist/fonts/KaTeX_Typewriter-Regular.woff2", "sha384-EwGF1si4JOX2592vVUMe7CnToRBlq2lo+w+8tVWLrJW5ZiwBuSry7Ozgs+cGHjmB", "MIT"],
  ["katex/katex.min.css", "katex@0.19.1/dist/katex.min.css", "sha384-WwGtaC6ywCHxA5cstpj/3+xIZvTez8dq2IcBQaXRkenHZ7FVVq1ZROtURwfbtTlG", "MIT"],
  ["katex/katex.min.js", "katex@0.19.1/dist/katex.min.js", "sha384-a1WQdjRj162i159OYq041X6I4K8NenkrI09LlPmiHg0YOb7CR+wJOraXwK9abpnE", "MIT"],
  ["lottie_light.min.js", "lottie-web@5.13.0/build/player/lottie_light.min.js", "sha384-Gr3FGWSrOz4fzm9bvrWwhuQH87JMUCLlOTaHhpddbnlHHWCZPxMeQ3KUPsomzIii", "MIT"],
  ["matter.min.js", "matter-js@0.20.0/build/matter.min.js", "sha384-ZRKYEXtLBVeqs9z1WxyeKutCqnkqolS/r1EUWuoUpG4ZKbnRAIXnHhHdnNuiB6CL", "MIT"],
  ["mermaid.min.js", "mermaid@13.0.0/dist/mermaid.min.js", "sha384-TxQHtmX41zT7+Usuq2Lc2q3Scx8O5jnvSSzQp9Gc4i6ikEsihcZ8gi3eLehP3b5F", "MIT"],
  ["minidenticons.js", "minidenticons@4.2.1/minidenticons.js", "sha384-BH2lO7xa7heN2Q1h4goJgo4DRT744++4acM5okyZrSrFAB82NVJZxapvYnIJ1NwF", "MIT"],
  ["minisearch.js", "minisearch@7.2.0/dist/es/index.js", "sha384-73HZTDlk7Y+UQIKw2IbvMYEHyfu9QsDMUO3RA4L+Gfjl2p/nCUJxmKvGNx9jf+Z+", "MIT"],
  ["model-viewer.min.js", "@google/model-viewer@4.4.0/dist/model-viewer.min.js", "sha384-wjsPzEO+lXOf7d9csIDfAQpPt2OKuUU3m0K9qsdKIuzX4N8czSF6hdh23eAbZa3p", "Apache-2.0 AND BSD-3-Clause AND MIT"],
  ["nanoevents.js", "nanoevents@10.0.0/index.js", "sha384-GFmlVWvhQtcAvaqc47uOL6vnIGn5EV4doUARyKgkjqwcpiTgRskPvbRAOTW7ZL33", "MIT"],
  ["node-vibrant/browser.js", "node-vibrant@4.0.4/dist/esm/browser.js", "sha384-AopsiB8V/41f0jIRiGFkK6cPVmu9CbbuZ1fKMyTB3QTlGZYuFfCROHiFfY6oZpEw", "MIT"],
  ["node-vibrant/configs/browser.js", "node-vibrant@4.0.4/dist/esm/configs/browser.js", "sha384-xoQulSOg/SKgdRC4geEE6T4BP3/N1S37jiG7Zc0jSa5WRQM6V7Zo1Jsb6Odqw5eU", "MIT"],
  ["node-vibrant/configs/config.js", "node-vibrant@4.0.4/dist/esm/configs/config.js", "sha384-D6MVhVqzoB7u4M0Jbkr22kgkevoW5j30UexwcVgwQ6eM4rQIxsDgbttSBnFAz8iQ", "MIT"],
  ["node-vibrant/pipeline/index.js", "node-vibrant@4.0.4/dist/esm/pipeline/index.js", "sha384-hUZcqTEsRB8wRP2xOTiCEppv5NBQEod4dv331Ag9a/F+7Y0PSVi4GEhjJaDUIAkQ", "MIT"],
  ["nprogress.js", "nprogress@0.2.0/nprogress.js", "sha384-Khp+WGU135XsFuEWvnA1WVJNvQ7T6CI9uxs+8RZes7B2JOmM5kjifb3AJ6V3JxY8", "MIT"],
  ["plyr.css", "plyr@3.8.5/dist/plyr.css", "sha384-p0YVfjKTNwLVaOGiWwKhfEDyw4UgjInvxOpaqAyiSXGO4isZ8rwBkISLMxXR6ji/", "MIT"],
  ["plyr.min.mjs", "plyr@3.8.5/dist/plyr.min.mjs", "sha384-RZYup73eWO2/CidNVWfK6Gm1umdxVHwktlxNgY4XZ42VTHUXpIoNHpKPHPN7B0aq", "MIT"],
  ["prism-command-line.min.js", "prismjs@1.30.0/plugins/command-line/prism-command-line.min.js", "sha384-K/vQpJPxyIZDo6iKd0MMLPWmfEn4XkfqpDUbDvl2vlPfBszmLmDCpOPh0i5bvHpi", "MIT"],
  ["punycode/punycode.es6.js", "punycode@2.3.1/punycode.es6.js", "sha384-PFc26wvBRRy6a4xfJ9oTzm3i3yklyXvLykadL6eLk0UhW2jVTtV7QfZqtC0AEoEl", "MIT"],
  ["purify.min.js", "dompurify@3.5.1/dist/purify.min.js", "sha384-0wW2WsM7JTc/TTsxe+kNSzU+dvZH64ADzDeTAofsegjyZ0zHFqR13c2PNlRYidAV", "MPL-2.0 OR Apache-2.0"],
  ["qrcode-generator/qrcode.mjs", "qrcode-generator@2.0.4/dist/qrcode.mjs", "sha384-xHtsZTi0cOhTiha4kloGDUR5e5A8ixkKsF1Mmpqq3tkDpAhkA4YOKIDua/Tc0Ecd", "MIT"],
  ["screenfull.js", "screenfull@6.0.2/index.js", "sha384-EKMEd0IdeETu9GGRB11UiL4h2UkGpi9TZjjroyWonqXcdDVZ2/59WCtoY2cMxzwl", "MIT"],
  ["signature_pad.umd.min.js", "signature_pad@5.1.9/dist/signature_pad.umd.min.js", "sha384-KCCK+LlqzO+Et0JH6bgy4ybtnsHA1d4CCm63qBKou//o+gb4bbgjmIs1YYOBkuo1", "MIT"],
  ["simplewebauthn-browser/helpers/base64URLStringToBuffer.js", "@simplewebauthn/browser@14.2.0/esm/helpers/base64URLStringToBuffer.js", "sha384-uCisaYDRTuWK5mwDpdnDjxV+On03gURa62SJA4hxiFlnXU0envV6XZKMovcQixIi", "MIT"],
  ["simplewebauthn-browser/helpers/browserSupportsPasskeys.js", "@simplewebauthn/browser@14.2.0/esm/helpers/browserSupportsPasskeys.js", "sha384-zd+RZSbUDyvp3tRL30Y6xSTboGtzKMyPn/S1vvmsGwHq8vU/FkK/kVjgj8XlQGbY", "MIT"],
  ["simplewebauthn-browser/helpers/browserSupportsWebAuthn.js", "@simplewebauthn/browser@14.2.0/esm/helpers/browserSupportsWebAuthn.js", "sha384-/oaJxdzi3EgIwwANkcD195pVysstE0CizAcZ1CjKqz7Ml0rPrFoI2iZr5/tMoXPA", "MIT"],
  ["simplewebauthn-browser/helpers/browserSupportsWebAuthnAutofill.js", "@simplewebauthn/browser@14.2.0/esm/helpers/browserSupportsWebAuthnAutofill.js", "sha384-NLk15bSsrJHXs/p+zIlacNu/gE3b72pjROTDokXPoyfmM69koUlXOzRV+PsrYTxi", "MIT"],
  ["simplewebauthn-browser/helpers/bufferToBase64URLString.js", "@simplewebauthn/browser@14.2.0/esm/helpers/bufferToBase64URLString.js", "sha384-gRrhIB0Kygm98ttGhnbeAtqxKNYDgyoBUBMGp0+W/llZOglKxaywx5ejcJXfRcvZ", "MIT"],
  ["simplewebauthn-browser/helpers/getBrowserCapabilities.js", "@simplewebauthn/browser@14.2.0/esm/helpers/getBrowserCapabilities.js", "sha384-XpclpV1JcTjP4HPoqqbrz0n4cUwT4NBWdaiMfQE0DdBc9dpEDusb1EuIIg9dZMFf", "MIT"],
  ["simplewebauthn-browser/helpers/identifyAuthenticationError.js", "@simplewebauthn/browser@14.2.0/esm/helpers/identifyAuthenticationError.js", "sha384-jmwJ3WQwg6wSxPyoIlqFxKiq5SqT1zPjcoIlZlhkQSMeAf4wrdGpYPyG+p6vbw8/", "MIT"],
  ["simplewebauthn-browser/helpers/identifyRegistrationError.js", "@simplewebauthn/browser@14.2.0/esm/helpers/identifyRegistrationError.js", "sha384-CzXE/D3ROEM81+MbTLHgUNpsgWGA1RCzXRXrnfx4tqZYl2TnQKpx4xTvELvJqhqK", "MIT"],
  ["simplewebauthn-browser/helpers/identifySignalError.js", "@simplewebauthn/browser@14.2.0/esm/helpers/identifySignalError.js", "sha384-K7JR/G1WG3cTM7Sbv7Px5QNCouViVvy2U5iKONGvu7qIYs/JAggGN236zSu8FJOO", "MIT"],
  ["simplewebauthn-browser/helpers/isValidDomain.js", "@simplewebauthn/browser@14.2.0/esm/helpers/isValidDomain.js", "sha384-1XVD6ucAg42/VppESqqRpgoBjYkXIkHa5Y58Xp43sQ97jMadiuQnE2Owp7vEyKEa", "MIT"],
  ["simplewebauthn-browser/helpers/platformAuthenticatorIsAvailable.js", "@simplewebauthn/browser@14.2.0/esm/helpers/platformAuthenticatorIsAvailable.js", "sha384-8P+d/A/mENo7lBV/E9ixJPPpecibfc/lJvhU1rRqpRpQtC+fgy/DGReQ0/8GiOeT", "MIT"],
  ["simplewebauthn-browser/helpers/toAuthenticatorAttachment.js", "@simplewebauthn/browser@14.2.0/esm/helpers/toAuthenticatorAttachment.js", "sha384-DGqk9ew9705UktZpGlLFeL02+gJJnxynhZii8AHtqkyHnB4YPo2wIxA0nOtccZWl", "MIT"],
  ["simplewebauthn-browser/helpers/toPublicKeyCredentialDescriptor.js", "@simplewebauthn/browser@14.2.0/esm/helpers/toPublicKeyCredentialDescriptor.js", "sha384-cQcAqnhlK+PzFv+NLiPilGNVjCiHNTk9+bcIrNX/VPTZtOtsTP03oBcoJg0yF7FQ", "MIT"],
  ["simplewebauthn-browser/helpers/webAuthnAbortService.js", "@simplewebauthn/browser@14.2.0/esm/helpers/webAuthnAbortService.js", "sha384-tX/DsyvqoPlLLN8Zj3ECbeM9oEFln9o1Eibo2fgDSjf6V0bJp+mayXZr8C10Z7GK", "MIT"],
  ["simplewebauthn-browser/helpers/webAuthnError.js", "@simplewebauthn/browser@14.2.0/esm/helpers/webAuthnError.js", "sha384-Ee63ov4bi8l7TDjVxphaveZEpfhlllSQcEdGZ9U+f5Yz9swnNFsFaf0T1EenCeFr", "MIT"],
  ["simplewebauthn-browser/index.js", "@simplewebauthn/browser@14.2.0/esm/index.js", "sha384-cJvDidDB/bZ4GXnFN/rQDZ4TiWFBhvjXA7bxj2jIBP/nswXOo9N9u9HGJ60ap4nr", "MIT"],
  ["simplewebauthn-browser/methods/sendSignal.js", "@simplewebauthn/browser@14.2.0/esm/methods/sendSignal.js", "sha384-vabTy0DxCnpyqcFF/7GntpulCTesfaFAh2sfarJiURxglQbLaleVoqYiW58vrqc/", "MIT"],
  ["simplewebauthn-browser/methods/startAuthentication.js", "@simplewebauthn/browser@14.2.0/esm/methods/startAuthentication.js", "sha384-pkJOCmUesDmoFeMgTa7EZ/w5XZ3uXDeNMvhRsayMFML7Z3Kg9KVnkDfwLq8EmKXg", "MIT"],
  ["simplewebauthn-browser/methods/startRegistration.js", "@simplewebauthn/browser@14.2.0/esm/methods/startRegistration.js", "sha384-y83TwiVK8pxjyCyGJxymRI3lPUVHeUMezSKjEIw/K9jL6iQ7j9NdLNFqLzzthvrr", "MIT"],
  ["simplewebauthn-browser/types/index.js", "@simplewebauthn/browser@14.2.0/esm/types/index.js", "sha384-z0dQZuTpVhlJhRpzBVjQTCgdq+BUSh89DMD4c8ea5gn4XTF+416jeLVKPWSl2O8q", "MIT"],
  ["splitting.min.js", "splitting@1.1.0/dist/splitting.min.js", "sha384-4xKCEoe7sOCJeUwo9HheqN+yYVNglF+fjekGEZx4DcdgbJWToC2k5MgQ+6T9sfUT", "MIT"],
  ["svg-pan-zoom.min.js", "svg-pan-zoom@3.6.2/dist/svg-pan-zoom.min.js", "sha384-GGX4llYprEPGp9w5caepn95YWAEflHnsA5ewt+Y+cBEb95og5cXKllnWKSELlzbx", "BSD-2-Clause"],
  ["tablesort.min.js", "tablesort@5.8.0/dist/tablesort.min.js", "sha384-BF8BerSBzF+s4++V0+/ufS8sKsrZZnCL/ONx8oqjP5qDvXPtWp9lS1dAI1rjxbHf", "MIT"],
  ["tablesort.number.min.js", "tablesort@5.8.0/dist/sorts/tablesort.number.min.js", "sha384-VOkiL9AeOeov8tjB4PZROKVwMhhkGRKbCpOEbyXVPQYbywKyVC8TWb5r6tptS39Z", "MIT"],
  ["text-field-edit.js", "text-field-edit@4.1.1/index.js", "sha384-vuIGRkmWiSRHQHgwr99KxwMQSXFMsyireI1T4+GnCy3l3+T8Oy5I8AkVkEUaVS4r", "MIT"],
  ["three.module.js", "three@0.128.0/build/three.module.js", "sha384-LKlxEdW8EIaLsGQXf6tbodzIk3iElYdwYuFHYRIoTn89xvUzXM/9Ld9KPYTxk4Zc", "MIT"],
  ["tinykeys.js", "tinykeys@4.0.1/dist/tinykeys.mjs", "sha384-UbfUyCc14HWE2wy1RWv+W7PsEUauzvmV1+NqdyCxbhGn/Iay40sJnLOeA688rpYd", "MIT"],
  ["tldts/index.esm.min.js", "tldts@7.6.9/dist/index.esm.min.js", "sha384-Bqzz9tTSnPUPYgIYsh04wibqjVb7Ww+YGRCV6gD7xSfmQtWOZJFU4eQZp2aqA2MX", "MIT"],
  ["turndown.js", "turndown@7.2.5/lib/turndown.browser.es.js", "sha384-1JMk1vWH6WlOjPJeF+OpGNtROjUnT9hTmKLuJdcLEgBE+jhbL8rjPYjIxc0KMl9K", "MIT"],
  ["vanilla-tilt.min.js", "vanilla-tilt@1.8.1/dist/vanilla-tilt.min.js", "sha384-0k1dj5tm+KUH/4vkNk/i90XsjDA8Ltmt+ybcrFoH4t0dgv/WZsPpVBnkhcroX8UL", "MIT"],
  ["vibrant/color/converter.js", "@vibrant/color@4.0.4/dist/esm/converter.js", "sha384-FrMMXRVEPM/zJXuMY1FKbdRJPzlZMRQ0yBEYviVHCQqu6w8PO+lkeF2JwFagDSFV", "MIT"],
  ["vibrant/color/index.js", "@vibrant/color@4.0.4/dist/esm/index.js", "sha384-Q6rEmXaL4nA0u+W1mtja4kv2mzcgbsMMikMVQOGR/t1fvEp0VKr9tmk+3o3HcWAj", "MIT", "@vibrant/color"],
  ["vibrant/core/builder.js", "@vibrant/core@4.0.4/dist/esm/builder.js", "sha384-cVumW5EvTID3qbrBmHHK3XULXvcQCNb0d/QADHlXA5FE5y/g4HTAdArfD2veJOKX", "MIT"],
  ["vibrant/core/index.js", "@vibrant/core@4.0.4/dist/esm/index.js", "sha384-QRfhU7v3dBVz4QUFS+LMYOSDMD4yl0ZA1O9JJMLjKsufzraL8XTMxOZ4DcjX0aHA", "MIT", "@vibrant/core"],
  ["vibrant/core/options.js", "@vibrant/core@4.0.4/dist/esm/options.js", "sha384-28CK3VCDhHQFBxknzNhW5KE3NoE3g8GU1KFgWuZU5Fyo2eikkvKmcjEEjVWKu2E1", "MIT"],
  ["vibrant/core/pipeline/index.js", "@vibrant/core@4.0.4/dist/esm/pipeline/index.js", "sha384-2N/5g3aG16LYqRjhI/Pg/+Q3VsJ9dciXJR9bGDy8pv+I0B8AwcyMReox+iDhIvaX", "MIT"],
  ["vibrant/core/pipeline/worker/client.js", "@vibrant/core@4.0.4/dist/esm/pipeline/worker/client.js", "sha384-+f5Pj61h9EHkQ9iLd0NtJD5NbqN6VT3YbZCDPq7/lZfnPa4/yE1ZxLAVdFHNYgkv", "MIT"],
  ["vibrant/core/pipeline/worker/host.js", "@vibrant/core@4.0.4/dist/esm/pipeline/worker/host.js", "sha384-d0rJQ9whp+N5bJAxXxb1IRo3xXs72p04HkUpGYu6AbFQiNYHewTv8Z++Ff71wkz0", "MIT"],
  ["vibrant/core/utils.js", "@vibrant/core@4.0.4/dist/esm/utils.js", "sha384-0EvmrvsBpSeMZP0JiZN5O9K0Z3DiwZ1qfL0PNxa/TsyEUsj0wbrh2zL01VPSqCrH", "MIT"],
  ["vibrant/generator-default/index.js", "@vibrant/generator-default@4.0.4/dist/esm/index.js", "sha384-FJnGpQ7NoLw5kfrmRUyUAOHpBuB/5x96poRjmrrtuiNZGqr8vWTWbEvFGNRz0Qkq", "MIT", "@vibrant/generator-default"],
  ["vibrant/image-browser/index.js", "@vibrant/image-browser@4.0.4/dist/esm/index.js", "sha384-vcYfHIZjgegmVWMNUL3o8OUEhQptfVmUhViHA+/3T5zY2eYq18gJRJ6QFUZfoeg8", "MIT", "@vibrant/image-browser"],
  ["vibrant/image/histogram.js", "@vibrant/image@4.0.4/dist/esm/histogram.js", "sha384-UtgwVCZEb507CwT2nwFaTYFv+MJjTSu2bihlwpaYg91YdQLb2PXN8FesPoyg7Zbi", "MIT"],
  ["vibrant/image/index.js", "@vibrant/image@4.0.4/dist/esm/index.js", "sha384-dKCOOaCswKP1UZtKoi0AyXxpWDg4cqsGf1Y7AUnX0x23/vlObLVf1vM0jX3dcnyG", "MIT", "@vibrant/image"],
  ["vibrant/quantizer-mmcq/index.js", "@vibrant/quantizer-mmcq@4.0.4/dist/esm/index.js", "sha384-UdSIa7+/9vhm1ylBrp2CBiUAs7yKXz7yEQvsKWzlFHiVqgOk+QJxdRpo8gczrBfp", "MIT", "@vibrant/quantizer-mmcq"],
  ["vibrant/quantizer-mmcq/pqueue.js", "@vibrant/quantizer-mmcq@4.0.4/dist/esm/pqueue.js", "sha384-jDWPCuEFNX8wVyy48re0WO37v/c/NXGi099H5q+RJDgDKUr89E296kyeO6VGEpIU", "MIT"],
  ["vibrant/quantizer-mmcq/vbox.js", "@vibrant/quantizer-mmcq@4.0.4/dist/esm/vbox.js", "sha384-C2PWwdxm9IaoAh7YC8ysrj+KAFZeBahQvjOFZSiaSri18jh+56INj+LC4rDosW2h", "MIT"],
  ["vibrant/types/index.js", "@vibrant/types@4.0.4/dist/esm/index.js", "sha384-tMTpPv0AQ7QOPuw77wM0GNi+IPahlbF/2S4nsk9cSQqLCW6sFb1y0uRX9Dl7sV1g", "MIT", "@vibrant/types"],
  ["vibrant/worker/index.js", "@vibrant/worker@4.0.4/dist/esm/index.js", "sha384-ae7iGLO/RxSo35aNWNVErqCRCXcl7z2F5G7Me4RG+CgDnjHFjdFp5z+4N7Y2Y5iQ", "MIT", "@vibrant/worker"],
  ["vibrant/worker/pool.js", "@vibrant/worker@4.0.4/dist/esm/pool.js", "sha384-xVXelyTwn+DkMc1vcYcfBQNL4DeNSqdOKZNjIZwHcSyER9CVYCWyWl/z0/52iDKc", "MIT"],
  ["vibrant/worker/worker.js", "@vibrant/worker@4.0.4/dist/esm/worker.js", "sha384-ulSU0Pt3r4wv66+Fnwm2eOw84LTMBo9h2b45D5HNtfXs2x//krfBX40WSI2jAMtp", "MIT"],
  ["wavesurfer.esm.js", "wavesurfer.js@8.1.2/dist/wavesurfer.esm.js", "sha384-1+trwN41zvA0RthKlIrlQ3e0ymrwGtv/kDta8KrWpMDY1fqA+wgaDuqk8cX5jJlK", "BSD-3-Clause"],
  ["web-vitals.iife.js", "web-vitals@6.2.3/dist/web-vitals.iife.js", "sha384-sKh//42d8+X4ztiyB4ChMShr0tmbWDWrkHfy9pLz9napB81dM74xVylUQVmZ94PE", "Apache-2.0"],
  ["zxcvbn-ts/core.js", "@zxcvbn-ts/core@4.3.0/dist/zxcvbn-ts.js", "sha384-gftE2ILWcRhJFJdEJDshTU5/RawMV1fOTezhwmC0fyyCcCLxhPzW/xVkCZfgq+J/", "MIT AND ODC-By-1.0 AND CC-BY-4.0"],
  ["zxcvbn-ts/language-common.js", "@zxcvbn-ts/language-common@4.2.0/dist/zxcvbn-ts.js", "sha384-nD7SZFHjTpCHbjwaWu3C+/xepQnNKNDgOBgj8fFfRmGk1bOYqVucxxAkQTXpGOtw", "MIT AND ODC-By-1.0 AND CC-BY-4.0"],
  ["zxcvbn-ts/language-en.js", "@zxcvbn-ts/language-en@4.1.2/dist/zxcvbn-ts.js", "sha384-Lnk2I6AHeqDi+LYjblWTCKHvdA3616L8NjiQdr6bm3cnCOaQxx0wCR5UwE9X72BL", "MIT AND ODC-By-1.0 AND CC-BY-4.0"],
  ["zzfx.js", "zzfx@1.4.0/ZzFX.js", "sha384-7omgSSUFk2Nuv2eU4MnH5VjEOOFJJNaylmF/hBspk72oz0B/EgZneqe/nNTpuoxw", "MIT"],
]         ).map((row) => Object.freeze(row)));

const PINS = new Map(VENDOR_PINS.map(([path, spec, integrity]) => [
  VENDOR_PATH + path,
  Object.freeze({ url: VENDOR_CDN_BASE + spec, integrity }),
]));

const LICENSES = new Map(VENDOR_PINS.map(([path, , , license]) => [VENDOR_PATH + path, license]));

// "./vendor/x.js", "/js/vendor/x.js" and "js/vendor/x.js" all name one file.
function vendorKey(path         )         {
  const text = String(path ?? "");
  if (text.startsWith("./vendor/")) return VENDOR_PATH + text.slice("./vendor/".length);
  if (text.startsWith("js/vendor/")) return "/" + text;
  if (text.startsWith("public/js/vendor/")) return text.slice("public".length);
  return text;
}

// { url, integrity } for a pinned file; null for a self-hosted or unknown one.
                            
                       
                             
 

export function vendorPin(path         )                   {
  return PINS.get(vendorKey(path)) ?? null;
}

// The SPDX licence expression of a pinned file, or null.
export function vendorLicense(path         )                {
  return LICENSES.get(vendorKey(path)) ?? null;
}

export function vendorUrl(path        )         {
  return vendorPin(path)?.url ?? path;
}

// Points a <script src> or <link href> at the pinned copy with its SRI hash.
// A self-hosted file keeps its same-origin path and needs neither.
export function pinVendorElement                   (element   , attribute        , path        )    {
  const pin = vendorPin(path);
  if (!pin) {
    element.setAttribute(attribute, path);
    return element;
  }
  element.setAttribute("crossorigin", "anonymous");
  element.setAttribute("integrity", pin.integrity);
  element.setAttribute(attribute, pin.url);
  return element;
}

// The import map index.html carries: every pinned script remapped from its
// /js/vendor/ path (and from its bare specifier, when the row names one),
// with its integrity keyed by the jsDelivr URL.
export function vendorImportMap()                                                                         {
  const imports                         = {};
  const integrity                         = {};
  for (const [path, spec, hash, , bare] of VENDOR_PINS) {
    if (!/\.m?js$/.test(path)) continue;
    imports[VENDOR_PATH + path] = VENDOR_CDN_BASE + spec;
    if (bare) imports[bare] = VENDOR_CDN_BASE + spec;
    integrity[VENDOR_CDN_BASE + spec] = hash;
  }
  return { imports, integrity };
}
