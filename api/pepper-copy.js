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

// A sealed copy of the password pepper, for the owner.
//
//   GET /api/owner/pepper-copy   a download only the keys below can open
//
// Cloudflare never shows a secret again once it's set, so when nobody saved
// the pepper, the running site holds the only copy. This hands the owner that
// copy as a hand-over envelope (handover/SECRETS.md), sealed with age before
// it leaves the server. The value itself is never in a reply or a log.
//
// Who can open it is decided here, in the code, never by the request: someone
// who gets into the owner's account can download the file and still can't read
// it. With no key in the list the address doesn't exist. Once the owner has
// opened a copy and it works, empty the list again.
//
// Sealing for a long key takes around 100 ms of CPU and a free Worker gets 10,
// so it runs in the Durable Object class the forum already has (30 s, see
// api/core/anubis.js), in an object of its own.
import { requireAdmin } from "./core/auth.js";
import { HttpError, rateLimit } from "./core/http.js";
import { isValidPasswordPepper } from "./core/passwords.js";
import { routesFrom } from "./core/routes.js";
import { noteStaffAction } from "./core/staff-log.js";

/** Public age keys (age1...). Only the owner's own, not the trustee's. */
export const PEPPER_COPY_KEYS = Object.freeze([
  // Wempo, 2026-12-30. The long, post-quantum kind.
  "age1pq1ldxrmen48mgtnxg9rfe0cg4cyhs2kk4r4wuvv3ada9qanhpjxldyddfmy629fgfgfx5usyynljnn4jhygschdfcggfh9fn9p0emvg7hszv42q5fh9yzr8956y579yez5wfa6rwnh7arv3yq5yk949qckfky43wl874usnem4mdqk6p6frfhwc9xkva5dg4rtlkm87xqjfvs9zdfpq7jee2qlfatf2cxses2lcwhha3a7qw38me4ytpmr50nnj3rysstrtn9wzuvkdetyea3fcvt7g32gycvzl5pmtqrhqp35yry7j2g3elr76egn5za3kgnhw8mv8zpp8dm7zypmmzz6jqh0x8evujh24aapauet995r5ye4eq0x0gr65vtw22nqyp2f500srwc5awdvey9cfsrqe6cqh4m94qjxl9ekpk4h0z3zx4y69kpfs4c95y4jxjp4t346ukt8jw0dnryassl4yf6nxdvkx7nee8tky2k8qk54gz67t9jma2cg0rzayfqq0k9taaty8wdzu97rh68jgfgzcxp63kq7yhcylplm8apcd9ywzjg9ksjeff3j7x2hk2ytsz97j24qf96q2n2v5xyxhtjpvq9y77yt5570r8mydlfvwm255ew783nj92uepye43nz99sjfdqupq2mhgzp9y0emy39mrarld9atn24q8w9604z4vy6hqvcagy943d0tn9t0742gv0fsjmdwpf8dqz3guqrml2gsdhan8lgfxqgsr245wxay9z4jesz8kdc0wf0qazvuqjn347am2308tl90t9fwetqaa762gkcnuk4ytvx44ntguy8fzaef89sxx38hf5nkgnqt3qqxcj53wrqewxdtnv7ac0q742ynaark0a253dnvt083yd5vnqwpju6524k2yy9cvrsl5y88fdw90cgptf26ahg4jwscqvmeujy42vvpmjmmd3de9hnvdscded3hcvt7c2y3rrhmc0pzqphzuk3cls3amtfvqvak9q45t8l7x6qzfcfwfnazttrkv56xvcytyfkcq7gsfcntpdxjr9pwgwlgt88kwxad8v2mvyyutdwwj7xdpzkq7p9e0d3e5794qyug25vx6jcdr9c5h9xvdgmse69xn8jrnp5m26t04djvyezrz9s9juazn9ly4spmutdryed29yr3svfszquaqvufc0yeguq6kh73kdfh7qsu9jejkvc3x97ut5g2dzy339q5lkjln4m9hsxe4yr7zvw4sf2hfcnl77xzgrsfdrxqnxw263fsz9jr0y7yv32mflwt0xlnh2tvfux28g338fnjymqrslsnsexcafrlnyjc2qgg4m6a5lfpmspmxuctdrcqu296ry0sz7atq8zdq890876f9x4fhrxh8jf2xpttvlynpaw2knguerfzzupauyjx5hqwdwrnc6qxwpq5s03dr3zcgmyge9zy0d2u5w49gk276w0r7pzlq3uvvnm3fm0ywmx0tydswlz06xrr7qe207snqczrmwlfxwu3lgppss594c8lds7cgz7dg9ummq9y5fzsvyt5vwwlsx99efntcvjeryqczc2wkq2na9jav4nfsxsxszses676yshlrn9m4x470a7fzy99njltxcmcumq7t6dvxkfvlcagq6xdn39ek7kdw8p0yuj5sn3xtrmxs3fugn83elpel72j9nf8q5sznd390jtxmyfuckgcxgyx864s33ph9y3ttsztppjzg72q0wke2uxwj5nhs445nhq8lutkecgukfu9rt8vj6s5f4dfu09ryuuns7ta56h4r55hx279wkh6xtrtrplkl3sz0qrsuyjnrxett77ggj883a2uyh97sy3t0xm8dgp5m2h3zm5mksxmqgcc90pcgn6alfuw0r0nmtar2ra7zj3krc7smwnrd9srp3ppqgtpreu9",
]);

/** The envelope `pnpm handover:unseal` opens, sealed for every key given. The notes say which site it came from. */
export async function sealPepper(pepper, keys, site, now = new Date()) {
  // Loaded here, so no other request pays for it.
  const { Encrypter } = await import("age-encryption");
  const sealer = new Encrypter();
  for (const key of keys) sealer.addRecipient(key);
  return sealer.encrypt(JSON.stringify({
    kind: "wempos-forum-envelope",
    version: 1,
    created: now.toISOString(),
    rehearsal: false,
    secrets: { PASSWORD_PEPPER: pepper },
    notes: `The password pepper of ${site}, and nothing else.`,
  }));
}

/** The path only our own Worker can ask the object for: visitors' requests always reach it under /.within.website/. */
export const SEAL_PATH = "/internal/pepper-copy";
const SEALER_NAME = "pepper-copy";

/** Runs inside the object: its own pepper, sealed for the keys in the code. Nothing in the request changes who can open it. */
export async function sealInObject(request, env, keys = PEPPER_COPY_KEYS) {
  if (keys.length === 0 || !isValidPasswordPepper(env.PASSWORD_PEPPER)) return new Response(null, { status: 404 });
  return new Response(await sealPepper(env.PASSWORD_PEPPER, keys, new URL(request.url).hostname));
}

// A copy of the forum without the object (a preview) seals right here.
async function sealedCopy(env, keys, site) {
  const request = new Request(`http://${site}${SEAL_PATH}`);
  try {
    const reply = env.ANUBIS ? await env.ANUBIS.getByName(SEALER_NAME).fetch(request) : await sealInObject(request, env, keys);
    if (reply.ok) return await reply.arrayBuffer();
  } catch (error) {
    // Only the kind of error: nothing that was being sealed may reach a log.
    console.warn("The pepper copy could not be made:", error instanceof Error ? error.name : "error");
  }
  throw new HttpError(503, "there's no copy: making it didn't work. nothing on the site changed, so try again in a minute.");
}

export const pepperCopyRoutes = (keys) => routesFrom([{
  path: /^\/api\/owner\/pepper-copy$/,
  async GET(request, env) {
    if (keys.length === 0) return null;
    const { user } = await requireAdmin(request, env, false);
    await rateLimit(request, env, "password-change", String(user.id));
    if (!isValidPasswordPepper(env.PASSWORD_PEPPER)) throw new HttpError(503, "this site has no password pepper set, so there's nothing to save.");
    const site = new URL(request.url).hostname;
    const sealed = await sealedCopy(env, keys, site);
    noteStaffAction(request, user.id);
    return new Response(sealed, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="pepper-${site}-${new Date().toISOString().slice(0, 10)}.age"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
}]);

export const handlePepperCopyRoutes = pepperCopyRoutes(PEPPER_COPY_KEYS);
