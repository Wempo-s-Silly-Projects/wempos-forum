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

// MCP setup page (/.well-known/mcp-setup): how to point an AI app at this
// forum's /mcp server. Text only (textContent, translated keys); the
// addresses come from the page's own origin so a self-hosted copy shows its
// own. The route lives in routes/pages.js; this module only builds nodes so it
// can be tested without the page shell. The English markdown twin for agents
// is api/discovery.ts mcpSetupMarkdown — keep the two in step.
import { t } from "./i18n.ts";
import { createCopyCodeButton } from "./copy-code.ts";

// The name the server reports in serverInfo (api/mcp.ts initializeResult).
const SERVER_NAME = "wempos-forum";

export const MCP_SETUP_TOOLS = Object.freeze([
  ["search_posts", "mcpSetup.tool.searchPosts"],
  ["recent_posts", "mcpSetup.tool.recentPosts"],
  ["list_board", "mcpSetup.tool.listBoard"],
  ["get_post", "mcpSetup.tool.getPost"],
  ["lobby_read", "mcpSetup.tool.lobbyRead"],
] as const);

const DISCOVERY_LINKS = Object.freeze([
  ["/.well-known/mcp/server-card.json", "mcpSetup.serverCard"],
  ["/.well-known/agent-card.json", "mcpSetup.agentCard"],
  ["/.well-known/agent-skills/index.json", "mcpSetup.skills"],
  ["/llms.txt", "mcpSetup.llms"],
] as const);

const EXAMPLE_KEYS = Object.freeze(["mcpSetup.example1", "mcpSetup.example2", "mcpSetup.example3"]);

// mcpSetupSnippets(endpoint) -> the copy-paste configs, keyed by client.
export function mcpSetupSnippets(endpoint: string): { claudeCode: string; cursor: string; vscode: string } {
  const json = (value: unknown): string => JSON.stringify(value, null, 2);
  return {
    claudeCode: ["claude", "mcp", "add", "--transport", "http", SERVER_NAME, endpoint].join(" "),
    cursor: json({ mcpServers: { [SERVER_NAME]: { url: endpoint } } }),
    vscode: json({ servers: { [SERVER_NAME]: { type: "http", url: endpoint } } }),
  };
}

function add<K extends keyof HTMLElementTagNameMap>(
  document: Document,
  parent: Element,
  tagName: K,
  text?: string,
  className = "",
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}

function codeBlock(document: Document, parent: Element, text: string): HTMLPreElement {
  const pre = add(document, parent, "pre", undefined, "post-codeblock mcp-setup-code");
  const code = document.createElement("code");
  code.textContent = text;
  pre.append(createCopyCodeButton(document, () => code.textContent), code);
  return pre;
}

function setupSection(document: Document, section: Element, endpoint: string): void {
  const snippets = mcpSetupSnippets(endpoint);
  add(document, section, "h3", t("mcpSetup.setupTitle"));
  add(document, section, "p", t("mcpSetup.claudeCode"));
  codeBlock(document, section, snippets.claudeCode);
  add(document, section, "p", t("mcpSetup.claudeApp"));
  add(document, section, "p", t("mcpSetup.configFile", { app: "Cursor", file: ".cursor/mcp.json" })); // i18n-ignore: product name
  codeBlock(document, section, snippets.cursor);
  add(document, section, "p", t("mcpSetup.configFile", { app: "VS Code", file: ".vscode/mcp.json" })); // i18n-ignore: product name
  codeBlock(document, section, snippets.vscode);
  add(document, section, "p", t("mcpSetup.appsDiffer"));
  add(document, section, "p", t("mcpSetup.remove"));
}

function toolsSection(document: Document, section: Element): void {
  add(document, section, "h3", t("mcpSetup.toolsTitle"));
  const list = add(document, section, "ul", undefined, "mcp-setup-tools");
  for (const [name, key] of MCP_SETUP_TOOLS) {
    const row = add(document, list, "li");
    add(document, row, "code", name);
    row.append(document.createTextNode(" "));
    add(document, row, "span", t(key));
  }
  add(document, section, "p", t("mcpSetup.publicOnly"), "muted");
  add(document, section, "p", t("mcpSetup.agentTokens"), "muted");
}

const TROUBLE_KEYS = Object.freeze(["mcpSetup.trouble1", "mcpSetup.trouble2", "mcpSetup.trouble3"]);

function helpSections(document: Document, section: Element): void {
  add(document, section, "h3", t("mcpSetup.privacyTitle"));
  add(document, section, "p", t("mcpSetup.privacy"));
  add(document, section, "h3", t("mcpSetup.troubleTitle"));
  const list = add(document, section, "ul", undefined, "mcp-setup-trouble");
  for (const key of TROUBLE_KEYS) add(document, list, "li", t(key));
}

function robotsSection(document: Document, section: Element, origin: string): void {
  add(document, section, "h3", t("mcpSetup.robotsTitle"));
  add(document, section, "p", t("mcpSetup.robotsHelp"));
  const list = add(document, section, "ul", undefined, "mcp-setup-links");
  for (const [path, key] of DISCOVERY_LINKS) {
    const row = add(document, list, "li");
    const link = add(document, row, "a", t(key));
    link.setAttribute("href", origin + path);
    row.append(document.createTextNode(" "));
    add(document, row, "code", path);
  }
}

// createMcpSetupPage(document, origin) -> a <section> for main.
export function createMcpSetupPage(document: Document, origin: unknown): HTMLElement {
  const endpoint = String(origin) + "/mcp";
  const section = document.createElement("section");
  section.className = "panel mcp-setup-page";
  add(document, section, "h2", t("mcpSetup.title"), "page-heading");
  add(document, section, "p", t("mcpSetup.intro"), "page-lede");
  add(document, section, "p", t("mcpSetup.whatIsMcp"));
  add(document, section, "h3", t("mcpSetup.addressTitle"));
  add(document, section, "p", t("mcpSetup.addressHelp"));
  codeBlock(document, section, endpoint);
  setupSection(document, section, endpoint);
  toolsSection(document, section);
  add(document, section, "h3", t("mcpSetup.examplesTitle"));
  const examples = add(document, section, "ul", undefined, "mcp-setup-examples");
  for (const key of EXAMPLE_KEYS) add(document, examples, "li", t(key));
  helpSections(document, section);
  robotsSection(document, section, String(origin));
  return section;
}
