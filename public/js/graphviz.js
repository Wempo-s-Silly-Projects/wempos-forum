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

// Graphviz diagrams (Discourse-parity B5; opt-in module "discourse-graphviz", the
// discourse-graphviz plugin). Graphviz itself is EPL-2.0 with no GPL
// secondary licence, so it isn't loaded (owner's pick, 2026-12-17): this
// file parses the DOT language itself and turns the common subset into a
// Mermaid flowchart, which the existing Mermaid pipeline draws (strict mode,
// DOMPurify, lazy). Nodes, labels, shapes, edges and their labels/styles,
// rankdir and cluster subgraphs carry over; colours, ports, record fields,
// HTML labels and layout engines don't. Anything it can't read stays the
// plain code block the member wrote. Written as ```graphviz or ```dot
// (Discourse's [graphviz] BBCode isn't parsed). Pure functions, no DOM.
import { siteModuleOptedIn } from "./site-modules.js";

export const GRAPHVIZ_MODULE = "discourse-graphviz";
export const GRAPHVIZ_MAX_ITEMS = 500;
const FENCES = new Set(["graphviz", "dot"]);

export const graphvizOn = (doc = globalThis.document) => siteModuleOptedIn(GRAPHVIZ_MODULE, doc);
export const isGraphvizFence = (info         )          => FENCES.has((String(info ?? "").trim().split(/\s+/)[0] ?? "").toLowerCase());

// ---------------------------------------------------------------- tokens

const PUNCT = new Set(["{", "}", "[", "]", "=", ";", ",", ":"]);
const ID_CHAR = /[\p{L}\p{N}_.-]/u;

                           
                                        
                
 
                                              
                             
             
               
                  
                   
                            
 
                          
             
               
                  
                             
 
                          
               
             
                  
 
                           
                    
                  
                              
                   
                         
 
                 
                 
                 
                             
                        
 

function readQuoted(text        , start        )                                 {
  let value = "";
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\" && text[i + 1] === "\"") {
      value += "\"";
      i += 2;
      continue;
    }
    if (ch === "\\" && text[i + 1] === "\n") {
      i += 2;
      continue;
    }
    if (ch === "\"") return { value, end: i + 1 };
    value += ch;
    i += 1;
  }
  throw new SyntaxError("dot-unclosed-string");
}

function skipComment(text        , i        )         {
  if (text.startsWith("//", i)) {
    const end = text.indexOf("\n", i);
    return end === -1 ? text.length : end;
  }
  if (text.startsWith("/*", i)) {
    const end = text.indexOf("*/", i + 2);
    if (end === -1) throw new SyntaxError("dot-unclosed-comment");
    return end + 2;
  }
  // "#" lines are C-preprocessor output: ignored when they start a line.
  if (text[i] === "#" && (i === 0 || text[i - 1] === "\n")) {
    const end = text.indexOf("\n", i);
    return end === -1 ? text.length : end;
  }
  return -1;
}

// tokenize(text) -> [{type: "id"|"str"|"punct"|"edge", value}]; throws on
// what it can't read (HTML-like <labels> included).
export function tokenize(text         )             {
  const source = String(text ?? "");
  const tokens             = [];
  let i = 0;
  while (i < source.length) {
    const ch = source.charAt(i);
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    const skipped = skipComment(source, i);
    if (skipped !== -1) {
      i = skipped;
      continue;
    }
    if (source.startsWith("->", i) || source.startsWith("--", i)) {
      tokens.push({ type: "edge", value: source.slice(i, i + 2) });
      i += 2;
      continue;
    }
    if (PUNCT.has(ch)) {
      tokens.push({ type: "punct", value: ch });
      i += 1;
      continue;
    }
    if (ch === "\"") {
      const { value, end } = readQuoted(source, i);
      tokens.push({ type: "str", value });
      i = end;
      continue;
    }
    if (ID_CHAR.test(ch)) {
      let end = i + 1;
      while (end < source.length && ID_CHAR.test(source.charAt(end)) && !source.startsWith("->", end) && !source.startsWith("--", end)) end += 1;
      tokens.push({ type: "id", value: source.slice(i, end) });
      i = end;
      continue;
    }
    throw new SyntaxError("dot-unexpected-character");
  }
  return tokens;
}

// ---------------------------------------------------------------- parser

const KEYWORDS = new Set(["graph", "digraph", "subgraph", "node", "edge", "strict"]);
const lowerIs = (token                      , word        )          => token?.type === "id" && token.value.toLowerCase() === word;

class Parser {
  tokens            ;
  at        ;
  graph          ;
  constructor(tokens            ) {
    this.tokens = tokens;
    this.at = 0;
    this.graph = { directed: true, attrs: {}, nodes: new Map                 (), edges: [], clusters: [] };
  }
  peek(offset = 0)                       { return this.tokens[this.at + offset]; }
  next()           {
    const token = this.tokens[this.at++];
    if (!token) throw new SyntaxError("dot-unexpected-end");
    return token;
  }
  isPunct(value        , offset = 0)          { const token = this.peek(offset); return token?.type === "punct" && token.value === value; }
  expectPunct(value        )       {
    if (!this.isPunct(value)) throw new SyntaxError("dot-expected-" + value);
    this.at += 1;
  }
  isId(offset = 0)          {
    const token = this.peek(offset);
    return !!token && (token.type === "str" || (token.type === "id" && !KEYWORDS.has(token.value.toLowerCase())));
  }
  id()         {
    if (!this.isId()) throw new SyntaxError("dot-expected-name");
    return this.next().value;
  }
  count()       {
    if (this.graph.nodes.size + this.graph.edges.length > GRAPHVIZ_MAX_ITEMS) throw new SyntaxError("dot-too-big");
  }

  parseGraph()           {
    if (lowerIs(this.peek(), "strict")) this.at += 1;
    const kind = this.peek();
    this.at += 1;
    if (lowerIs(kind, "digraph")) this.graph.directed = true;
    else if (lowerIs(kind, "graph")) this.graph.directed = false;
    else throw new SyntaxError("dot-expected-graph");
    if (this.isId()) this.at += 1;
    const scope        = { node: {}, edge: {}, cluster: null };
    this.parseBlock(scope);
    if (this.at !== this.tokens.length) throw new SyntaxError("dot-trailing-text");
    return this.graph;
  }

  // "[a=b, c=d; …]" lists, possibly several in a row.
  parseAttrs()           {
    const attrs           = {};
    while (this.isPunct("[")) {
      this.at += 1;
      while (!this.isPunct("]")) {
        const key = this.id().toLowerCase();
        let value = "true";
        if (this.isPunct("=")) {
          this.at += 1;
          value = this.id();
        }
        attrs[key] = value;
        if (this.isPunct(",") || this.isPunct(";")) this.at += 1;
      }
      this.at += 1;
    }
    return attrs;
  }

  parseBlock(scope       )       {
    this.expectPunct("{");
    while (!this.isPunct("}")) {
      if (this.peek() === undefined) throw new SyntaxError("dot-unclosed-block");
      this.parseStatement(scope);
      if (this.isPunct(";") || this.isPunct(",")) this.at += 1;
    }
    this.at += 1;
  }

  parseStatement(scope       )       {
    const token = this.peek();
    if (token && (lowerIs(token, "graph") || lowerIs(token, "node") || lowerIs(token, "edge"))) {
      this.at += 1;
      const attrs = this.parseAttrs();
      const which = token.value.toLowerCase();
      if (which === "graph") this.applyGraphAttrs(scope, attrs);
      else Object.assign(which === "node" ? scope.node : scope.edge, attrs);
      return;
    }
    if (this.isId() && this.isPunct("=", 1)) {
      const key = this.id().toLowerCase();
      this.at += 1;
      this.applyGraphAttrs(scope, { [key]: this.id() });
      return;
    }
    const left = this.parseOperand(scope);
    if (this.peek()?.type !== "edge") {
      const attrs = this.parseAttrs();
      for (const name of left) this.touchNode(name, scope, attrs);
      return;
    }
    const chain             = [left];
    while (this.peek()?.type === "edge") {
      const op = this.next().value;
      if ((op === "->") !== this.graph.directed) throw new SyntaxError("dot-wrong-edge-operator");
      chain.push(this.parseOperand(scope));
    }
    const attrs = { ...scope.edge, ...this.parseAttrs() };
    for (let i = 0; i + 1 < chain.length; i += 1) {
      for (const from of chain[i] ?? []) {
        for (const to of chain[i + 1] ?? []) {
          this.graph.edges.push({ from, to, attrs });
          this.count();
        }
      }
    }
  }

  applyGraphAttrs(scope       , attrs          )       {
    if (scope.cluster) Object.assign(scope.cluster.attrs, attrs);
    else Object.assign(this.graph.attrs, attrs);
  }

  // A node name (ports dropped) or a subgraph; returns the node names.
  parseOperand(scope       )           {
    if (lowerIs(this.peek(), "subgraph") || this.isPunct("{")) return this.parseSubgraph(scope);
    const name = this.id();
    if (this.isPunct(":")) {
      this.at += 1;
      this.id();
      if (this.isPunct(":")) {
        this.at += 1;
        this.id();
      }
    }
    this.touchNode(name, scope, {});
    return [name];
  }

  parseSubgraph(scope       )           {
    let name = "";
    if (lowerIs(this.peek(), "subgraph")) {
      this.at += 1;
      if (this.isId()) name = this.id();
    }
    const cluster                    = name.toLowerCase().startsWith("cluster")
      ? { id: "s" + this.graph.clusters.length, name, attrs: {}, nodes: [], parent: scope.cluster }
      : null;
    if (cluster) this.graph.clusters.push(cluster);
    const inner                                   = { node: { ...scope.node }, edge: { ...scope.edge }, cluster: cluster ?? scope.cluster, members: new Set        () };
    this.parseBlock(inner);
    return [...inner.members];
  }

  touchNode(name        , scope       , attrs          )       {
    let node = this.graph.nodes.get(name);
    if (!node) {
      node = { id: "n" + this.graph.nodes.size, name, attrs: { ...scope.node }, cluster: scope.cluster };
      this.graph.nodes.set(name, node);
      if (scope.cluster) scope.cluster.nodes.push(node);
      this.count();
    } else if (!node.cluster && scope.cluster) {
      // Named inside a cluster after first use elsewhere: it joins the
      // cluster, as in Graphviz (the first cluster to list it wins).
      node.cluster = scope.cluster;
      scope.cluster.nodes.push(node);
    }
    Object.assign(node.attrs, attrs);
    scope.members?.add(name);
  }
}

// parseDot(text) -> { directed, attrs, nodes: Map, edges, clusters }; throws.
export function parseDot(text         )           {
  return new Parser(tokenize(text)).parseGraph();
}

// ---------------------------------------------------------------- mermaid

const DIRECTIONS                                   = Object.freeze({ TB: "TD", LR: "LR", BT: "BT", RL: "RL" });
const SHAPES                                                      = Object.freeze({
  box: ["[", "]"], rect: ["[", "]"], rectangle: ["[", "]"], square: ["[", "]"], record: ["[", "]"],
  mrecord: ["(", ")"], plaintext: ["[", "]"], plain: ["[", "]"], none: ["[", "]"], underline: ["[", "]"],
  ellipse: ["([", "])"], oval: ["([", "])"],
  circle: ["((", "))"], point: ["((", "))"], doublecircle: ["(((", ")))"],
  diamond: ["{", "}"], hexagon: ["{{", "}}"], octagon: ["{{", "}}"],
  cylinder: ["[(", ")]"], parallelogram: ["[/", "/]"], trapezium: ["[/", "\\]"], invtrapezium: ["[\\", "/]"],
});
const DEFAULT_SHAPE                            = ["([", "])"];

// Label text inside Mermaid quotes: DOT's \n \l \r line breaks become
// spaces, and the characters Mermaid would read (quotes, backticks, #, the
// markdown-string marker, and % so no %% comment or %%{init}%% directive
// can start inside a label) become its entity codes. It is text either
// way: the SVG is sanitised and labels never become HTML (htmlLabels off).
export function mermaidLabel(raw         )         {
  const text = String(raw ?? "").replace(/\\[nlr]/g, " ").replace(/\p{Cc}+/gu, " ").replace(/\s+/g, " ").trim();
  return text
    .replace(/#/g, "#35;")
    .replace(/%/g, "#37;")
    .replace(/"/g, "#quot;")
    .replace(/`/g, "#96;")
    .replace(/[<]/g, "#lt;")
    .replace(/[>]/g, "#gt;");
}

const nodeLabel = (node         )         => (node.attrs.label !== undefined && node.attrs.label !== "\\N" ? node.attrs.label : node.name);

function nodeLine(node         )         {
  const [open, close] = SHAPES[String(node.attrs.shape ?? "").toLowerCase()] ?? DEFAULT_SHAPE;
  return node.id + open + "\"" + mermaidLabel(nodeLabel(node)) + "\"" + close;
}

function edgeLine(graph          , edge         )         {
  const from = graph.nodes.get(edge.from)?.id ?? edge.from;
  const to = graph.nodes.get(edge.to)?.id ?? edge.to;
  const style = String(edge.attrs.style ?? "").toLowerCase();
  const dir = String(edge.attrs.dir ?? (graph.directed ? "forward" : "none")).toLowerCase();
  const head = dir === "forward" || dir === "both";
  const tail = dir === "back" || dir === "both";
  let arrow;
  if (style.includes("dashed") || style.includes("dotted")) arrow = head || tail ? "-.->" : "-.-";
  else if (style.includes("bold")) arrow = head || tail ? "==>" : "===";
  else arrow = head || tail ? "-->" : "---";
  if (dir === "both") arrow = "<" + arrow;
  const label = edge.attrs.label !== undefined ? mermaidLabel(edge.attrs.label) : "";
  const middle = label ? arrow + "|\"" + label + "\"|" : arrow;
  return dir === "back" ? `${to} ${middle} ${from}` : `${from} ${middle} ${to}`;
}

function clusterLines(graph          , cluster            , indent        )           {
  const raw = cluster.attrs.label ?? cluster.name.replace(/^cluster_?/i, "");
  const lines = [indent + "subgraph " + cluster.id + "[\"" + (mermaidLabel(raw) || " ") + "\"]"];
  for (const node of cluster.nodes) lines.push(indent + "  " + nodeLine(node));
  for (const child of graph.clusters.filter((other) => other.parent === cluster)) {
    lines.push(...clusterLines(graph, child, indent + "  "));
  }
  lines.push(indent + "end");
  return lines;
}

// graphToMermaid(graph) -> Mermaid flowchart source.
export function graphToMermaid(graph          )         {
  const direction = DIRECTIONS[String(graph.attrs.rankdir ?? "TB").toUpperCase()] ?? "TD";
  const lines = ["flowchart " + direction];
  for (const node of graph.nodes.values()) if (!node.cluster) lines.push("  " + nodeLine(node));
  for (const cluster of graph.clusters.filter((one) => !one.parent)) lines.push(...clusterLines(graph, cluster, "  "));
  for (const edge of graph.edges) lines.push("  " + edgeLine(graph, edge));
  return lines.join("\n");
}

// dotToMermaid(text) -> Mermaid source, or null when the DOT can't be read
// (the code block then stays as written).
export function dotToMermaid(text         )                {
  try {
    const graph = parseDot(text);
    return graph.nodes.size ? graphToMermaid(graph) : null;
  } catch {
    return null;
  }
}
