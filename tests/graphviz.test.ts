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

// Graphviz diagrams (Discourse-parity B5): off-by-default module; DOT is
// parsed here and drawn as a Mermaid flowchart (Graphviz itself is EPL-2.0,
// never loaded). Unreadable DOT stays the plain code block.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import {
  GRAPHVIZ_MAX_ITEMS, dotToMermaid, isGraphvizFence, mermaidLabel, parseDot, tokenize,
} from "#client/graphviz.js";
import { MERMAID_CONFIG, MERMAID_SRC } from "#client/rich-blocks.js";
import { renderBodyBlocks } from "#client/render.js";
import { vendorUrl } from "#client/vendor-cdn.js";
import { FakeNode, findByClass, makeFakeDocument, toDom } from "./helpers/fake-dom.ts";

const ROOT = new URL("../", import.meta.url);
const tick = () => new Promise((resolve) => setImmediate(resolve));

test("fences: ```graphviz and ```dot by their first word only", () => {
  for (const info of ["graphviz", "dot", "DOT", "graphviz engine=dot"]) assert.equal(isGraphvizFence(info), true, info);
  for (const info of ["", "mermaid", "dotnet", "graphviz2", null]) assert.equal(isGraphvizFence(info), false, String(info));
});

test("tokenize: ids, quoted strings with escapes, edge operators and all three comment kinds", () => {
  const tokens = tokenize('a -> "b \\"c\\"" // x\n/* y */\n# z\nd -- e1.5');
  assert.deepEqual(tokens.map((token) => token.value), ["a", "->", 'b "c"', "d", "--", "e1.5"]);
  assert.throws(() => tokenize('"open'), /dot-unclosed-string/);
  assert.throws(() => tokenize("a -> <b>"), /dot-unexpected-character/);
});

test("parseDot: digraph, attributes, edge chains, subgraph operands and ports", () => {
  const graph = parseDot('digraph G { rankdir=LR; node [shape=box]; a -> b -> {c d} [label="go"]; c:p1 -> a }');
  assert.equal(graph.directed, true);
  assert.equal(graph.attrs.rankdir, "LR");
  assert.deepEqual([...graph.nodes.keys()], ["a", "b", "c", "d"]);
  assert.equal(graph.nodes.get("c")?.attrs.shape, "box");
  assert.deepEqual(graph.edges.map((edge) => edge.from + edge.to), ["ab", "bc", "bd", "ca"]);
  assert.equal(graph.edges[1]?.attrs.label, "go");
  assert.throws(() => parseDot("digraph { a -- b }"), /dot-wrong-edge-operator/);
  assert.throws(() => parseDot("graph { a -> b }"), /dot-wrong-edge-operator/);
  assert.throws(() => parseDot("digraph { a -> b } extra"), /dot-trailing-text/);
});

test("dotToMermaid: direction, shapes, clusters, edge styles and labels", () => {
  const out = dotToMermaid([
    "digraph {",
    "  rankdir=LR",
    '  a [shape=box label="Start"]; b [shape=diamond]; c [shape=circle]',
    "  a -> b [label=\"ok?\"]; b -> c [style=dashed]; c -> a [style=bold, dir=both]; b -> a [dir=back]",
    '  subgraph cluster_one { label="Box"; c; subgraph cluster_two { d } }',
    "}",
  ].join("\n"));
  const lines = (out ?? "").split("\n");
  assert.equal(lines[0], "flowchart LR");
  assert.ok(lines.includes('  n0["Start"]'));
  assert.ok(lines.includes('  n1{"b"}'));
  assert.ok(lines.includes('  subgraph s0["Box"]'));
  assert.ok(lines.includes('    n2(("c"))'), "c joined the cluster that listed it");
  assert.ok(lines.includes('    subgraph s1["two"]'));
  assert.ok(lines.includes('  n0 -->|"ok?"| n1'));
  assert.ok(lines.includes("  n1 -.-> n2"));
  assert.ok(lines.includes("  n2 <==> n0"));
  assert.ok(lines.includes("  n0 --> n1"), "dir=back flips the arrow");
  assert.equal((dotToMermaid("graph { a -- b }") ?? "").split("\n")[3], "  n0 --- n1");
});

test("dotToMermaid: unreadable, empty and oversized graphs give null", () => {
  for (const bad of ["", "not dot", "digraph {}", "digraph { a -> }", "digraph { a [label=<b>x</b>] }"]) {
    assert.equal(dotToMermaid(bad), null, bad);
  }
  const huge = "digraph {" + Array.from({ length: GRAPHVIZ_MAX_ITEMS }, (_, i) => `n${i} -> m${i};`).join("") + "}";
  assert.equal(dotToMermaid(huge), null);
});

test("mermaidLabel turns every character Mermaid reads into an entity, and flattens line breaks", () => {
  assert.equal(mermaidLabel('a "b" `c` #d <e>\\nf'), "a #quot;b#quot; #96;c#96; #35;d #lt;e#gt; f");
  assert.equal(mermaidLabel("%%{init}%%"), "#37;#37;{init}#37;#37;");
  assert.equal(mermaidLabel("x\u0000\ny"), "x y");
});

// The real vendored Mermaid (it renders without a DOM) with our exact config.
async function realMermaid() {
  const sandbox: Record<string, unknown> = { console: { ...console, warn() {}, error() {} }, TextEncoder, TextDecoder, URL, setTimeout, clearTimeout,
    queueMicrotask, structuredClone };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  vm.runInNewContext(readFileSync(new URL("public/js/vendor/mermaid.min.js", ROOT), "utf8"), sandbox);
  const mermaid = sandbox.mermaid as {
    initialize(config: unknown): void;
    render(id: string, text: string): Promise<{ svg: string }>;
  };
  mermaid.initialize({ ...JSON.parse(JSON.stringify(MERMAID_CONFIG)), theme: "default" });
  return mermaid;
}

test("real Mermaid draws converted DOT, and hostile DOT labels stay inert text", async () => {
  const mermaid = await realMermaid();
  const source = dotToMermaid([
    "digraph {",
    '  a [label="<img src=x onerror=alert(1)><script>alert(2)</script>"]',
    '  b [shape=diamond label="click a \\"javascript:alert(3)\\""]',
    '  a -> b [label="%%{init: {\\"securityLevel\\":\\"loose\\"}}%%"]',
    '  subgraph cluster_x { label="`**md**`"; c } b -> c',
    "}",
  ].join("\n"));
  assert.ok(source);
  const { svg } = await mermaid.render("graphviz-hostile", source);
  assert.match(svg, /^<svg[\s>]/);
  assert.doesNotMatch(svg, /<script/i);
  assert.doesNotMatch(svg, /<[^>]*\son\w+\s*=/i);
  assert.doesNotMatch(svg, /<foreignObject/i);
  assert.doesNotMatch(svg, /<(img|a|iframe)[\s>]/i);
  assert.match(svg, /&lt;script&gt;alert\(2\)/, "the label survives as escaped text");
  assert.match(svg, /&lt;\/script&gt;/, "the closing tag is escaped text too");
  assert.match(svg, /%%\{init/, "a %%{init}%% label is drawn as text, never read as a directive");
});

function pageDocument(modulesOn: string) {
  const appended: FakeNode[] = [];
  const head = new FakeNode("head");
  head.append = (...nodes: FakeNode[]) => {
    appended.push(...nodes);
  };
  const document = makeFakeDocument({ head });
  document.querySelector = (selector: string) => (selector === 'meta[name="site-modules-on"]'
    ? { getAttribute: () => modulesOn }
    : null);
  return { document, appended };
}
const srcs = (appended: FakeNode[]) => appended.map((node) => node.getAttribute("src") ?? node.getAttribute("href"));
const DOT_POST = { body: "```graphviz\ndigraph { a -> b }\n```" };

test("module on: a ```graphviz block queues Mermaid and keeps the DOT block as the fallback", async () => {
  const { document, appended } = pageDocument("discourse-graphviz");
  const article = document.createElement("article");
  renderBodyBlocks(DOT_POST, document, toDom(article));
  await tick();
  assert.ok(srcs(appended).includes(vendorUrl(MERMAID_SRC)));
  assert.ok(findByClass(article, "post-codeblock"));
});

test("module off, or unreadable DOT: just a code block, Mermaid never loads", async () => {
  const cases: [string, { body: string }][] = [["", DOT_POST], ["discourse-graphviz", { body: "```dot\nnot a graph\n```" }]];
  for (const [modules, post] of cases) {
    const { document, appended } = pageDocument(modules);
    const article = document.createElement("article");
    renderBodyBlocks(post, document, toDom(article));
    await tick();
    assert.ok(!srcs(appended).includes(vendorUrl(MERMAID_SRC)), modules + post.body);
    assert.ok(findByClass(article, "post-codeblock"));
  }
});
