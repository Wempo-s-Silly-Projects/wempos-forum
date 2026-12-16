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

// Desk > Experiments (A/B, api/experiments.mjs). Staff see every experiment,
// whether it's running, its split and its results per group; only the owner
// gets the switch, the share box and "start over". Group names show only
// here: members never see which group they're in. Everything is textContent.
import { api } from "../api.js";
import { t } from "../i18n.js";

const PATH = "/api/admin/experiments";

function node(document, tag, value, className) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

function statsLine(arm, votes) {
  return t("experiments.stats", {
    members: arm.members, posts: arm.posts, replies: arm.replies, reactions: arm.reactions,
    up: votes.up, down: votes.down,
  });
}

function statusText(experiment) {
  if (!experiment.ready) return t("experiments.notReady");
  if (experiment.on && experiment.startedAt) {
    return t("experiments.since", { date: new Date(experiment.startedAt).toLocaleDateString() });
  }
  return t("slowMode.off");
}

function ownerControls(document, experiment, request, rerender) {
  const form = node(document, "div", undefined, "experiment-controls");
  const switchLabel = node(document, "label", undefined, "experiment-switch");
  const toggle = document.createElement("input");
  toggle.type = "checkbox";
  toggle.checked = experiment.on;
  toggle.disabled = !experiment.ready;
  switchLabel.append(toggle, node(document, "span", t("experiments.run")));
  const shareLabel = node(document, "label", undefined, "experiment-share");
  const share = document.createElement("input");
  Object.assign(share, { type: "number", min: "0", max: "100", step: "1", value: String(experiment.share) });
  shareLabel.append(node(document, "span", t("experiments.share")), share);
  const save = node(document, "button", t("common.save"), "button");
  save.type = "button";
  const restart = node(document, "button", t("experiments.restart"), "button-link");
  restart.type = "button";
  restart.disabled = !experiment.on;
  const send = async (body, button) => {
    button.disabled = true;
    try {
      const out = await request(PATH + "/" + experiment.id, { method: "PUT", body });
      if (out?.experiment) rerender(out.experiment);
    } finally {
      button.disabled = false;
    }
  };
  save.addEventListener("click", () => send({ on: toggle.checked, share: Number(share.value) }, save));
  restart.addEventListener("click", () => send({ restart: true }, restart));
  form.append(switchLabel, shareLabel, save, restart);
  return form;
}

function experimentCard(document, experiment, owner, request) {
  const card = node(document, "section", undefined, "experiment-card");
  card.dataset.experimentId = experiment.id;
  const paint = (current) => {
    const { arms, votes, capped } = current.results;
    const results = node(document, "ul", undefined, "experiment-results");
    const groupA = node(document, "li");
    groupA.append(node(document, "strong", t("experiments.groupA")), node(document, "span", " " + statsLine(arms.a, votes.a)));
    const groupB = node(document, "li");
    groupB.append(node(document, "strong", t("experiments.groupB")), node(document, "span", " " + statsLine(arms.b, votes.b)));
    results.append(groupA, groupB);
    card.replaceChildren(
      node(document, "h3", t(current.labelKey)),
      node(document, "p", t(current.descriptionKey), "muted"),
      node(document, "p", statusText(current), "experiment-status"),
      results,
      ...(capped ? [node(document, "p", t("experiments.capped"), "muted")] : []),
      ...(owner ? [ownerControls(document, current, request, paint)] : []),
    );
  };
  paint(experiment);
  return card;
}

// createExperimentsPanel(data, document, user, request) -> the desk body.
export function createExperimentsPanel(data, document, user, request = api) {
  const panel = node(document, "div", undefined, "experiments");
  if (!data?.live) panel.append(node(document, "p", t("experiments.notLive"), "notice"));
  const owner = user?.role === "owner";
  for (const experiment of Array.isArray(data?.experiments) ? data.experiments : []) {
    panel.append(experimentCard(document, experiment, owner, request));
  }
  return panel;
}

export const experimentsPath = () => PATH;
