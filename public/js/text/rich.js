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

// What needs a big library: math, diagrams, coloured terminal output and the
// JSON tree. Fetched when a text has one of them. What a library makes out of
// a member's text goes through DOMPurify before it's shown, and when anything
// fails the text stays as it was written.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { vendorScript, vendorStylesheet } from "../core/vendor.js";
import { toggleButton } from "./code.js";

const MAX_DIAGRAM = 20_000;
const PAN_FROM_WIDTH = 800;

// --- cleaning

// No links, no HTML labels, nothing from outside. <style> comes through so
// drawDiagram can take its text out; it never gets on the page as an element.
export const CLEAN_SVG = Object.freeze({
  USE_PROFILES: { svg: true, svgFilters: true },
  FORBID_TAGS: ["foreignObject", "script", "a", "image", "use", "iframe", "object", "embed", "animate", "set"],
  FORBID_ATTR: ["href", "xlink:href"],
  ALLOW_DATA_ATTR: false,
  RETURN_DOM_FRAGMENT: true,
});
export const CLEAN_TERMINAL = Object.freeze({
  ALLOWED_TAGS: ["span"], ALLOWED_ATTR: ["class", "style"], ALLOW_DATA_ATTR: false, RETURN_DOM_FRAGMENT: true,
});
export const CLEAN_IN_PLACE = Object.freeze({
  IN_PLACE: true,
  ADD_ATTR: ["target"],
  FORBID_TAGS: ["script", "iframe", "object", "embed", "style", "form", "input", "textarea", "button", "link", "meta", "base"],
  ALLOW_DATA_ATTR: false,
});
const purifier = () => vendorScript("DOMPurify", "purify.min.js");

// The page's security policy refuses style="" in markup, but not a style set by a script.
function keepStyles(root) {
  for (const node of [root, ...root.querySelectorAll("[style]")]) {
    const style = node.getAttribute?.("style");
    if (!style) continue;
    node.removeAttribute("style");
    node.style.cssText = style;
  }
}

// --- math

export const KATEX = Object.freeze({ throwOnError: false, trust: false, strict: "ignore", maxSize: 10, maxExpand: 1000, output: "htmlAndMathml" });

async function drawMath(items) {
  vendorStylesheet("katex/katex.min.css").catch((error) => console.warn("Skipped:", error));
  const [katex, purify] = await Promise.all([vendorScript("katex", "katex/katex.min.js"), purifier()]);
  for (const { node, tex, display, raw } of items) {
    try {
      katex.render(tex, node, { ...KATEX, displayMode: display });
      purify.sanitize(node, { ...CLEAN_IN_PLACE });
    } catch {
      node.textContent = raw;
    }
  }
}

// --- the JSON tree

export async function jsonTree(value) {
  const [JSONFormatter, purify] = await Promise.all([vendorScript("JSONFormatter", "json-formatter.umd.js"), purifier()]);
  const tree = new JSONFormatter(value, 1, { hoverPreviewEnabled: false, animateOpen: false, animateClose: false, theme: "" }).render();
  // It makes links of the web addresses in the JSON.
  for (const link of tree.querySelectorAll("a")) {
    if (/^https?:\/\/[^\s\\]+$/i.test(link.getAttribute("href") ?? "")) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    } else {
      link.removeAttribute("href");
    }
  }
  purify.sanitize(tree, { ...CLEAN_IN_PLACE });
  return el("div", { class: "json-tree" }, tree);
}

// --- terminal colours

async function drawTerminal(items) {
  const [{ AnsiUp }, purify] = await Promise.all([import("/js/vendor/ansi_up.js"), purifier()]);
  for (const { code, text } of items) {
    const colours = Object.assign(new AnsiUp(), { use_classes: true, escape_html: true, url_allowlist: {} });
    const lines = purify.sanitize(colours.ansi_to_html(text), { ...CLEAN_TERMINAL });
    keepStyles(lines);
    code.replaceChildren(lines);
    code.classList.add("ansi-rendered");
  }
}

// --- diagrams

/** A post can carry its own Mermaid settings; it can't change the ones under "secure". */
export const mermaidSettings = (dark) => ({
  startOnLoad: false,
  securityLevel: "strict",
  htmlLabels: false,
  flowchart: { htmlLabels: false },
  maxTextSize: MAX_DIAGRAM,
  maxEdges: 500,
  secure: ["secure", "securityLevel", "startOnLoad", "maxTextSize", "maxEdges", "htmlLabels", "flowchart",
    "themeCSS", "themeVariables", "fontFamily", "dompurifyConfig", "theme", "darkMode"],
  theme: dark ? "dark" : "default",
});

const DIAGRAM_CSS = `:host{display:block}svg{display:block;max-width:100%;height:auto;margin:0 auto}
:host(.post-mermaid-pan) svg{width:100%;max-width:none;height:min(70vh,600px)}`;

let diagrams = 0;
let startedMermaid = null;

async function mermaid() {
  const library = await vendorScript("mermaid", "mermaid.min.js");
  if (startedMermaid !== library) library.initialize(mermaidSettings(document.documentElement.dataset.theme === "dark"));
  startedMermaid = library;
  return library;
}

// A wide diagram can be zoomed and moved around.
async function addZoom(figure, canvas, svg) {
  const width = Number(svg.getAttribute("viewBox")?.trim().split(/[\s,]+/)[2]);
  if (!(width >= PAN_FROM_WIDTH)) return;
  const svgPanZoom = await vendorScript("svgPanZoom", "svg-pan-zoom.min.js");
  canvas.classList.add("post-mermaid-pan");
  const view = svgPanZoom(svg, {
    zoomEnabled: true, controlIconsEnabled: false, mouseWheelZoomEnabled: false, dblClickZoomEnabled: true,
    fit: true, center: true, minZoom: 0.5, maxZoom: 10,
  });
  const button = (picture, label, click) => el("button", { type: "button", class: "button button-quiet", icon: picture, on: { click } }, label);
  figure.append(el("div", { class: "post-mermaid-zoom" },
    button("plus", t("render.zoomIn"), () => view.zoomIn()),
    button("minus", t("render.zoomOut"), () => view.zoomOut()),
    button("undo-2", t("render.zoomReset"), () => view.reset())));
}

async function drawDiagram({ pre, source }, library, purify) {
  diagrams += 1;
  const { svg: markup } = await library.render(`post-mermaid-${diagrams}`, source);
  const svg = purify.sanitize(markup, { ...CLEAN_SVG }).querySelector("svg");
  if (!svg || !pre.parentNode) return;
  const styles = [...svg.querySelectorAll("style")];
  for (const style of styles) style.remove();
  keepStyles(svg);
  // Its styles are for every svg, so it gets a place of its own.
  const canvas = el("div", { class: "post-mermaid-canvas" });
  const inside = canvas.attachShadow({ mode: "open" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync([DIAGRAM_CSS, ...styles.map((style) => style.textContent)].join("\n"));
  inside.adoptedStyleSheets = [sheet];
  inside.append(svg);
  const figure = el("figure", { class: "post-mermaid", role: "group", "aria-label": t("render.diagram") }, canvas,
    toggleButton("mermaid-source-toggle", "code", t("render.diagramSource"), (shown) => { pre.hidden = !shown; }));
  pre.before(figure);
  pre.hidden = true;
  await addZoom(figure, canvas, svg);
}

async function drawDiagrams(items) {
  const isDot = items.some(({ kind }) => kind === "dot");
  const { dotToMermaid } = isDot ? await import("./dot.js") : {};
  const ready = items.map((item) => ({ ...item, source: item.kind === "dot" ? dotToMermaid(item.text) : item.text }))
    .filter(({ source }) => source?.trim() && source.length <= MAX_DIAGRAM);
  if (!ready.length) return;
  const [library, purify] = await Promise.all([mermaid(), purifier()]);
  for (const item of ready) {
    // A diagram with a typo in it stays code.
    await drawDiagram(item, library, purify).catch((error) => console.warn("No diagram:", error));
  }
}

/** math: from inline.js; drawn: from code.js. One that fails doesn't stop the others. */
export async function enrich({ math, drawn }) {
  const terminal = drawn.filter(({ kind }) => kind === "ansi");
  const pictures = drawn.filter(({ kind }) => kind !== "ansi");
  const work = [math.length && drawMath(math), terminal.length && drawTerminal(terminal), pictures.length && drawDiagrams(pictures)];
  for (const { status, reason } of await Promise.allSettled(work)) if (status === "rejected") console.warn("Left as text:", reason);
}
