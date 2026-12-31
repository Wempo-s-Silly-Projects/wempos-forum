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

// Add-ons can keep a post, a link or a line of text from visitors in ways
// only their own code knows, so a backup alone can't say what was public. An
// add-on that isn't on the list below stops the import before anything is
// sent, and the owner is asked if it hid things. Only the ones they say hid
// nothing go through (upload-run.js).

/** Stands for "this backup can't say which add-ons there were". */
export const UNLISTED_ADDONS = "*";

/** The forum's own, plus the ones whose rules the readers follow or that have
 *  nothing to do with who sees what. Add one here only after reading its code. */
const KNOWN = {
  phpbb: new Set(["phpbb/viglink", "kasimi/bbcodepermissions"]),
  xenforo: new Set(["XF", "XenForo", "XFMG", "XFRM", "XFES"]),
  mybb: new Set(["hello", "akismet", "google_seo"]),
  flarum: new Set([
    ...["akismet", "approval", "bbcode", "embed", "emoji", "extension-manager", "flags", "likes", "lock", "markdown", "mentions", "messages",
      "nicknames", "package-manager", "pusher", "statistics", "sticky", "subscriptions", "suspend", "tags"].map((name) => `flarum-${name}`),
    "datlechin-bbcode-hide-content", "fof-bbcode-details", "fof-best-answer", "fof-byobu", "fof-discussion-views", "fof-drafts", "fof-gamification",
    "fof-polls", "fof-reactions", "fof-upload", "irony-login2see", "jslirola-login2seeplus", "v17development-blog", "v17development-seo",
  ]),
  discourse: new Set(),
  // Its own blog and CMS. WoltLab's own packages never get here (burningboard.js).
  vbulletin: new Set(["vbulletin", "vbblog", "vbcms"]),
  burningboard: new Set(),
  // A Vanilla backup never has a list: it stood in conf/config.php.
  vanilla: new Set(),
  // WordPress plugins by folder. Hooks read 2026-12-31 on https://wordpress.org/plugins/<name>/: none keeps a topic or reply from visitors.
  bbpress: new Set([
    "bbpress", "akismet", "hello.php", "hello-dolly", "classic-editor", "classic-widgets", "contact-form-7", "wordpress-seo", "wp-super-cache", "w3-total-cache",
    "litespeed-cache", "wp-fastest-cache", "autoptimize", "wordfence", "limit-login-attempts-reloaded", "updraftplus", "duplicator", "duplicate-post",
    "all-in-one-wp-migration", "backwpup", "google-sitemap-generator", "seo-by-rank-math", "google-analytics-for-wordpress", "google-captcha",
    "si-captcha-for-wordpress", "wp-mail-smtp", "redirection", "wp-optimize", "wp-smushit", "regenerate-thumbnails", "tinymce-advanced", "antispam-bee",
    "simple-custom-css", "loco-translate", "wp-migrate-db", "wp-pagenavi", "cookie-notice", "cookie-law-info", "bbp-signature", "bbp-toolkit",
    "bbpress-notify-nospam", "bbpress-enable-tinymce-visual-tab", "gd-bbpress-attachments", "buddypress",
  ]),
  smf: new Set(),
  // Invision's own apps, by the folder they live in.
  invision: new Set(["core", "forums", "members", "calendar", "chat", "portal", "gallery", "blog", "downloads", "nexus", "ccs", "cms"]),
  // The ones NodeBB itself installs (install/package.json), whose hooks (each
  // one's plugin.json) hide nothing from visitors. Read 2026-12-31:
  // https://github.com/NodeBB/NodeBB/blob/master/install/package.json
  nodebb: new Set([
    ...["2factor", "composer-default", "dbsearch", "emoji", "emoji-android", "link-preview", "markdown", "mentions", "spam-be-gone", "web-push"].map((name) => `nodebb-plugin-${name}`),
    "nodebb-rewards-essentials", "nodebb-widget-essentials", ...["harmony", "lavender", "peace", "persona"].map((name) => `nodebb-theme-${name}`),
  ]),
};

/** The owner has to say something about these first. */
export class UnknownAddonsError extends Error {
  code = "addons_unknown";
  addons;
  constructor(addons) {
    super(`these add-ons may have hidden things from visitors: ${addons.map((addon) => addon.name || "the backup has no list of them").join(", ")}`);
    this.addons = addons;
  }
}

/** `on`: the add-ons that were switched on, or null when the backup has no
 *  list. `harmless`: ids the owner says hid nothing. */
export function needKnownAddons(source, on, harmless = []) {
  const asked = (on ?? [{ id: UNLISTED_ADDONS, name: "" }]).filter(({ id }) => !KNOWN[source].has(id) && !harmless.includes(id));
  if (asked.length > 0) throw new UnknownAddonsError(asked);
}

/** MyBB's "plugins" cache: a:1:{s:6:"active";a:1:{s:5:"hello";s:5:"hello";}} */
export function mybbPlugins(cache) {
  if (cache === undefined) return null;
  const active = /s:6:"active";a:(\d+):\{([^{}]*)\}/.exec(cache);
  if (!active) return cache === "a:0:{}" || cache === "" ? [] : null;
  const names = new Set([...(active[2] ?? "").matchAll(/[;^]?s:\d+:"([^"]+)";s:\d+:"[^"]*"/g)].map((m) => m[1] ?? ""));
  // Anything that doesn't add up counts as "no list".
  return names.size === Number(active[1]) ? [...names].map((id) => ({ id, name: id })) : null;
}
