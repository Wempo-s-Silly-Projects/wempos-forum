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

// Graphviz drawings, without Graphviz: its licence doesn't fit the forum's, so
// this reads the DOT language itself and writes the same drawing as a Mermaid
// flowchart. Nodes, labels, shapes, edges and their styles, the direction and
// clusters come along; colours, ports and HTML labels don't. What it can't
// read stays a code block.

const MAX_ITEMS = 500;
const RESERVED = new Set(["graph", "digraph", "subgraph", "node", "edge", "strict"]);

// Spaces, comments ("#" at the start of a line too), "text", arrows, signs, names.
const TOKEN = /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|^#[^\n]*|"(?<text>(?:\\"|\\\n|(?!\\")[^"])*)"|(?<edge>->|--)|(?<sign>[{}[\]=;,:])|(?<name>(?:(?!->|--)[\p{L}\p{N}_.-])+)/uym;

function readTokens(source) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(source);
    if (!match) throw new SyntaxError(`can't read this at ${at}`);
    const { text, edge, sign, name } = match.groups;
    if (text !== undefined) tokens.push({ text: text.replaceAll('\\"', '"').replaceAll("\\\n", "") });
    else if (name !== undefined) tokens.push(RESERVED.has(name.toLowerCase()) ? { word: name.toLowerCase() } : { text: name });
    else if (edge || sign) tokens.push({ sign: edge ?? sign });
  }
  return tokens;
}

/** { directed, settings, nodes: name -> node, edges, clusters }. Throws on what it can't read. */
export function readDot(source) {
  const tokens = readTokens(source);
  const graph = { directed: true, settings: new Map(), nodes: new Map(), edges: [], clusters: [] };
  let at = 0;

  const skip = (key, value) => {
    const found = tokens[at]?.[key] === value;
    if (found) at += 1;
    return found;
  };
  const need = (sign) => { if (!skip("sign", sign)) throw new SyntaxError(`expected ${sign}`); };
  const isText = (offset = 0) => tokens[at + offset]?.text !== undefined;
  const text = () => {
    if (!isText()) throw new SyntaxError("expected a name");
    at += 1;
    return tokens[at - 1].text;
  };
  const checkSize = () => { if (graph.nodes.size + graph.edges.length > MAX_ITEMS) throw new SyntaxError("too big"); };
  const add = (to, more) => { for (const [key, value] of more) to.set(key, value); };

  // [a=b, c=d], once or a few times
  const settings = () => {
    const found = new Map();
    while (skip("sign", "[")) {
      while (!skip("sign", "]")) {
        const key = text().toLowerCase();
        found.set(key, skip("sign", "=") ? text() : "true");
        if (!skip("sign", ",")) skip("sign", ";");
      }
    }
    return found;
  };

  const useNode = (name, scope, more = []) => {
    let node = graph.nodes.get(name);
    if (!node) {
      node = { id: `n${graph.nodes.size}`, name, settings: new Map(scope.node), cluster: null };
      graph.nodes.set(name, node);
      checkSize();
    }
    // The first cluster that names a node gets it.
    if (!node.cluster && scope.cluster) {
      node.cluster = scope.cluster;
      scope.cluster.nodes.push(node);
    }
    add(node.settings, more);
    scope.names.add(name);
  };

  // Answers the nodes in it.
  const subgraph = (scope) => {
    const name = skip("word", "subgraph") && isText() ? text() : "";
    let { cluster } = scope;
    if (name.toLowerCase().startsWith("cluster")) {
      cluster = { id: `s${graph.clusters.length}`, name, settings: new Map(), nodes: [], parent: scope.cluster };
      graph.clusters.push(cluster);
    }
    const inner = { node: new Map(scope.node), edge: new Map(scope.edge), cluster, names: new Set() };
    block(inner);
    return [...inner.names];
  };

  // One end of an edge: a node or a whole subgraph.
  const end = (scope) => {
    const { word, sign } = tokens[at] ?? {};
    if (word === "subgraph" || sign === "{") return subgraph(scope);
    const name = text();
    // Which side of the node: name:port:side
    for (let part = 0; part < 2 && skip("sign", ":"); part += 1) text();
    useNode(name, scope);
    return [name];
  };

  const statement = (scope) => {
    const own = scope.cluster?.settings ?? graph.settings;
    for (const [word, target] of [["graph", own], ["node", scope.node], ["edge", scope.edge]]) {
      if (skip("word", word)) {
        add(target, settings());
        return;
      }
    }
    if (isText() && tokens[at + 1]?.sign === "=") {
      const key = text().toLowerCase();
      need("=");
      own.set(key, text());
      return;
    }
    const ends = [end(scope)];
    const [arrow, wrong] = graph.directed ? ["->", "--"] : ["--", "->"];
    while (skip("sign", arrow)) ends.push(end(scope));
    if (tokens[at]?.sign === wrong) throw new SyntaxError("the wrong kind of edge");
    const more = settings();
    if (ends.length === 1) {
      for (const name of ends[0]) useNode(name, scope, more);
      return;
    }
    const edge = new Map([...scope.edge, ...more]);
    ends.slice(1).forEach((to, index) => {
      for (const start of ends[index]) {
        for (const finish of to) {
          graph.edges.push({ from: start, to: finish, settings: edge });
          checkSize();
        }
      }
    });
  };

  function block(scope) {
    need("{");
    while (!skip("sign", "}")) {
      statement(scope);
      if (!skip("sign", ";")) skip("sign", ",");
    }
  }

  skip("word", "strict");
  graph.directed = skip("word", "digraph");
  if (!graph.directed && !skip("word", "graph")) throw new SyntaxError("expected a graph");
  if (isText()) at += 1;
  block({ node: new Map(), edge: new Map(), cluster: null, names: new Set() });
  if (at !== tokens.length) throw new SyntaxError("there's more after the graph");
  return graph;
}

const DIRECTIONS = new Map([["LR", "LR"], ["BT", "BT"], ["RL", "RL"]]);
const ROUND = ["([", "])"];
const SHAPES = new Map([
  ...["box", "rect", "rectangle", "square", "record", "plaintext", "plain", "none", "underline"].map((name) => [name, ["[", "]"]]),
  ["mrecord", ["(", ")"]], ["circle", ["((", "))"]], ["point", ["((", "))"]], ["doublecircle", ["(((", ")))"]],
  ["diamond", ["{", "}"]], ["hexagon", ["{{", "}}"]], ["octagon", ["{{", "}}"]], ["cylinder", ["[(", ")]"]],
  ["parallelogram", ["[/", "/]"]], ["trapezium", ["[/", "\\]"]], ["invtrapezium", ["[\\", "/]"]],
]);
const CODES = new Map([["#", "#35;"], ["%", "#37;"], ['"', "#quot;"], ["`", "#96;"], ["<", "#lt;"], [">", "#gt;"]]);

/** A label on one line, with everything Mermaid would read as a command turned into its code. */
export const mermaidLabel = (label) => label.replace(/\\[nlr]/g, " ").replace(/[\p{Cc}\s]+/gu, " ").trim()
  .replace(/[#%"`<>]/g, (sign) => CODES.get(sign));

const read = ({ settings }, key, otherwise = "") => (settings.get(key) ?? otherwise).toLowerCase();

function nodeLine(node) {
  const [open, close] = SHAPES.get(read(node, "shape")) ?? ROUND;
  const label = node.settings.get("label") ?? "\\N";
  return `${node.id}${open}"${mermaidLabel(label === "\\N" ? node.name : label)}"${close}`;
}

function edgeLine({ nodes, directed }, edge) {
  const [from, to] = [nodes.get(edge.from).id, nodes.get(edge.to).id];
  const direction = read(edge, "dir", directed ? "forward" : "none");
  const style = read(edge, "style");
  const [line, arrow] = /dashed|dotted/.test(style) ? ["-.-", "-.->"] : style.includes("bold") ? ["===", "==>"] : ["---", "-->"];
  const drawn = (direction === "both" ? "<" : "") + (["forward", "back", "both"].includes(direction) ? arrow : line);
  const label = mermaidLabel(edge.settings.get("label") ?? "");
  const middle = label ? `${drawn}|"${label}"|` : drawn;
  return direction === "back" ? `${to} ${middle} ${from}` : `${from} ${middle} ${to}`;
}

function clusterLines(graph, cluster, indent) {
  const label = cluster.settings.get("label") ?? cluster.name.replace(/^cluster_?/i, "");
  return [
    `${indent}subgraph ${cluster.id}["${mermaidLabel(label) || " "}"]`,
    ...cluster.nodes.map((node) => `${indent}  ${nodeLine(node)}`),
    ...graph.clusters.filter(({ parent }) => parent === cluster).flatMap((inner) => clusterLines(graph, inner, `${indent}  `)),
    `${indent}end`,
  ];
}

/** The drawing as Mermaid, or null when there's nothing in it or it can't be read. */
export function dotToMermaid(source) {
  let graph;
  try {
    graph = readDot(source);
  } catch {
    return null;
  }
  if (!graph.nodes.size) return null;
  return [
    `flowchart ${DIRECTIONS.get((graph.settings.get("rankdir") ?? "").toUpperCase()) ?? "TD"}`,
    ...[...graph.nodes.values()].filter(({ cluster }) => !cluster).map((node) => `  ${nodeLine(node)}`),
    ...graph.clusters.filter(({ parent }) => !parent).flatMap((cluster) => clusterLines(graph, cluster, "  ")),
    ...graph.edges.map((edge) => `  ${edgeLine(graph, edge)}`),
  ].join("\n");
}
