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

// "Bring your community in" from an old forum. A backup is read right here in
// the page (import-readers/): only its public posts and names go up, in pieces.
// NodeBB is read by the forum itself, over its web address.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t, tn } from "../core/i18n.js";
import { BACKUPS } from "../import-readers/sources.js";
import { packedReport } from "./import-packed.js";
import { button, copyText, count, labelled, muted, statusLine, tick, whileBusy } from "./parts.js";

const BASE = "/api/admin/import";
const ERROR = "import.error.generic";
/** What to type: the same in every language. */
const COMMAND = "pnpm import:run backup.sql";
const NEW_TAB = Object.freeze({ target: "_blank", rel: "noopener noreferrer" });

/** Brand names, by the source they stand for. */
export const FORUMS = Object.freeze({ ...BACKUPS, nodebb: "NodeBB" });

/** Only the forum's own answers are fit to read; the rest is technical. */
const serverSaid = (error) => (Number(error?.status) > 0 && error.message) || t(ERROR);

export const failureText = (error) =>
  (error?.code === "backup_unreadable" ? t("import.upload.badFile") : t("import.upload.failed", { why: serverSaid(error) }));

/** How far: first the file is read, then the posts are packed and sent. */
export function howFar({ step, bytesRead = 0, totalBytes = 0, posts = 0, total = 0 }) {
  const [done, all] = step === "pack" || step === "open" ? [posts, total] : [bytesRead, totalBytes];
  return { pass: step === "pack" ? 2 : 1, percent: all > 0 ? Math.min(100, Math.floor((done / all) * 100)) : 0 };
}

export function progressText(progress) {
  const { posts = 0, members = 0, missing = 0 } = progress;
  return t("import.upload.progress", { ...howFar(progress), passes: 2, posts: count(posts), members: count(members), missing: count(missing) });
}

/** How runPackedUpload talks to the forum. onStarted hears the import's id as soon as there is one. */
const uploadIo = (onStarted) => ({
  async json(path, body) {
    const answer = await api(path, { method: "POST", body });
    if (path.endsWith("/start")) onStarted(Number(answer.id));
    return answer;
  },
  put: (path, bytes) => api(path, { method: "PUT", body: new Blob([bytes], { type: "application/json" }), idempotent: true }),
});

const addressField = (value = "") => el("input", { type: "url", placeholder: "https://", value });
const question = (name, title, help) => el("fieldset", { class: name, hidden: true, tabindex: "-1" }, el("legend", { text: t(title) }), muted(t(help)));

function agreements() {
  const owner = tick("import-consent", t("import.upload.ownerOfForum"), { name: "ownerOfForum" });
  const told = tick("import-consent", t("import.consent.membersTold"), { name: "membersTold" });
  return {
    node: el("fieldset", { class: "import-consents" }, el("legend", { text: t("import.upload.consent") }), owner.label, told.label),
    given: () => ({ ownerOfForum: owner.box.checked, membersTold: told.box.checked }),
  };
}

/** One tick per add-on that may have hidden things. One left empty stops the
 *  import again, so what it hid never gets out by accident. */
function addonQuestion() {
  const node = question("import-consents", "import.addons.title", "import.addons.help");
  const boxes = new Map();
  return {
    node,
    ask(addons) {
      for (const { id, name } of addons) {
        if (boxes.has(id)) continue;
        const { box, label } = tick("import-consent", name ? t("import.addons.harmless", { name }) : t("import.addons.unlisted"), { name: "harmlessAddon" });
        boxes.set(id, box);
        node.append(label);
      }
      node.hidden = false;
      node.focus();
    },
    harmless: () => [...boxes].filter(([, box]) => box.checked).map(([id]) => id),
  };
}

/** A backup that doesn't name its add-ons: a few posts from every board, to
 *  hold against the old forum. Anything but a clear yes stops the import. */
function sampleQuestion() {
  const node = question("import-consents import-sample", "import.sample.title", "import.sample.help");
  const choices = ["same", "different", "unsure"].map((answer) => tick("import-consent", t(`import.sample.${answer}`), { type: "radio", name: "import-sample", value: answer }));
  const site = addressField();
  const links = [];
  const point = () => {
    const start = site.value.trim().replace(/\/+$/, "");
    for (const { link, url } of links) {
      const href = url.startsWith("/") ? start + url : url;
      link.textContent = href || t("import.sample.noLink");
      if (/^https?:\/\/./i.test(href)) link.href = href;
      else link.removeAttribute("href");
    }
  };
  site.addEventListener("input", point);

  const row = ({ url, text, replies, reply }) => {
    const link = el("a", NEW_TAB);
    links.push({ link, url });
    return el("li", {}, link, !reply && el("span", { class: "muted", text: ` · ${tn("counts.replies", replies)}` }), el("blockquote", { text }));
  };
  return {
    node,
    ask(sample) {
      links.length = 0;
      const boards = sample.map(({ board, posts }) => el("section", {}, el("h4", { text: board }), el("ul", {}, posts.map(row))));
      const noAddress = links.some(({ url }) => url.startsWith("/"));
      node.replaceChildren(...[...node.children].slice(0, 2), ...(noAddress ? [labelled("import-field", t("import.nodebb.address"), site)] : []),
        ...boards, ...choices.map(({ label }) => label));
      point();
      node.hidden = false;
      node.focus();
    },
    /** "same", "different", "unsure", "" (not answered yet) or null (never asked). */
    answer: () => (node.hidden ? null : choices.find(({ box }) => box.checked)?.box.value ?? ""),
  };
}

/** "Use one command instead": the import and its key, which is shown only once. */
function commandBox(details, onMade) {
  const status = statusLine("import-status");
  const make = button(t("import.command.make"), "hammer", () => whileBusy(make, async () => {
    status.textContent = "";
    try {
      const { key } = await api(`${BASE}/packed/start`, { method: "POST", body: { ...details(), command: true } });
      onMade();
      const copy = button(t("import.command.copy"), "copy", async () => {
        status.textContent = t(await copyText(key) ? "import.notice.copied" : ERROR);
      }, "button-link");
      make.replaceWith(el("code", { class: "import-command-line", text: `${COMMAND} ${location.origin}` }),
        labelled("import-field", t("import.command.key"), el("input", { readOnly: true, value: key })), copy);
    } catch (error) {
      status.textContent = failureText(error);
    }
  }), "button-link");
  return el("details", { class: "import-command" }, el("summary", { text: t("import.command.title") }), muted(t("import.command.help")), make, status);
}

/** Everything is up and still closed: what came, what couldn't, and the owner's go. */
function approval(summary) {
  const node = el("div", { class: "import-ready" });
  const answer = new Promise((resolve) => {
    node.append(packedReport("import.packed.ready", summary), button(t("import.go"), "play", () => resolve(true), "button button-primary"));
  });
  return { node, answer };
}

/**
 * The steps for a backup file. `begun` is an import that was cut off: the same
 * file carries on. finished() is told once it is open.
 */
export function uploadSetup(source, finished, begun) {
  let packedId = begun?.id;
  let fileBytes = begun?.fileBytes;
  const file = el("input", { type: "file", accept: ".sql,.gz,.tgz,.tar,.zip" });
  const name = el("input", { maxLength: 200, value: begun?.name ?? "" });
  const oldSite = addressField(begun?.oldSiteUrl);
  const consent = agreements();
  const addons = addonQuestion();
  const sample = sampleQuestion();
  const bar = el("progress", { hidden: true });
  const status = statusLine("import-status");
  const say = (key) => { status.textContent = t(key); };
  const details = () => ({ source, communityName: name.value.trim(), oldSiteUrl: oldSite.value.trim(), consent: consent.given() });

  const stopped = (error) => {
    bar.hidden = true;
    if (error?.code === "addons_unknown") {
      addons.ask(error.addons);
      return say("import.addons.stopped");
    }
    if (error?.code === "sample_unchecked") {
      sample.ask(error.sample);
      return say("import.sample.stopped");
    }
    status.textContent = failureText(error);
  };
  const send = async (picked) => {
    bar.hidden = false;
    say("import.uploading");
    const { runPackedUpload } = await import("../import-readers/upload-run.js");
    const io = uploadIo((id) => {
      packedId = id;
      fileBytes = picked.size;
    });
    const approve = (summary) => {
      const { node, answer } = approval(summary);
      ready.replaceChildren(node);
      return answer.finally(() => ready.replaceChildren());
    };
    const request = { ...details(), harmlessAddons: addons.harmless(), sampleMatches: sample.answer() === "same", approve, ...(packedId ? { packedId } : {}) };
    bar.max = 200;
    await runPackedUpload(picked, request, io, (progress) => {
      const { pass, percent } = howFar(progress);
      if (progress.step === "open") return;
      bar.value = (pass - 1) * 100 + percent;
      status.textContent = progressText(progress);
    });
  };
  const ready = el("div", { "aria-live": "polite" });
  const start = button(t("import.upload.start"), "play", async () => {
    const [picked] = file.files;
    if (!picked) return say("import.upload.file");
    if (packedId && fileBytes > 0 && picked.size !== fileBytes) return say("import.upload.otherFile");
    const compared = sample.answer();
    if (compared === "") return say("import.sample.stopped");
    if (compared === "different" || compared === "unsure") return say("import.sample.no");
    await whileBusy(start, () => send(picked).then(finished, stopped));
  });

  return el("section", { class: "import-step import-upload" },
    el("h3", { icon: "upload", text: t("import.upload.title") }), muted(t("import.upload.help")),
    labelled("import-field", t("import.upload.file"), file), labelled("import-field", t("import.upload.name"), name),
    source !== "discourse" && labelled("import-field", t("import.upload.oldSite"), oldSite),
    consent.node, addons.node, sample.node, start, bar, status, ready,
    !begun && commandBox(details, () => { start.disabled = true; }));
}

/** NodeBB needs no backup: the forum reads what a visitor sees at that address. */
export function nodebbSetup(started) {
  const address = addressField();
  const consent = agreements();
  const status = statusLine("import-status");
  const start = button(t("import.nodebb.start"), "play", () => whileBusy(start, async () => {
    status.textContent = "";
    try {
      await api(`${BASE}/nodebb/start`, { method: "POST", body: { address: address.value.trim(), consent: consent.given() } });
      started();
    } catch (error) {
      status.textContent = serverSaid(error);
    }
  }));
  return el("section", { class: "import-step import-upload" },
    el("h3", { icon: "plug", text: t("import.nodebb.title") }), muted(t("import.nodebb.help")),
    labelled("import-field", t("import.nodebb.address"), address), consent.node, start, status);
}
