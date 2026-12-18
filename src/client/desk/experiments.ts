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

// Desk > Experiments (A/B, api/experiments.ts). Owner only: every
// experiment, whether it's running, its split, the switch, the share box,
// "start over", and aggregate results per group (members who saw it, how
// many posted with a 95% range, return rate, early vs late) plus a verdict
// line. Group names show only here: members never see which group they're
// in. Everything is textContent.
import { api } from "../api.ts";
import type { ApiOptions } from "../api.ts";
import { t } from "../i18n.ts";

const PATH = "/api/admin/experiments";

interface Wilson {
  rate: number;
  low: number;
  high: number;
}

interface ArmResult {
  exposed?: number;
  engagement?: Wilson | null;
  returnRate?: Wilson | null;
  postsPerContributor?: number | null;
  reactionsPerActive?: number | null;
  early?: Wilson | null;
  late?: Wilson | null;
}

interface Votes {
  up?: number;
  down?: number;
}

type Arm = "a" | "b";

interface ExperimentResults {
  arms: Readonly<Record<Arm, ArmResult>>;
  votes: Readonly<Record<Arm, Votes>>;
  capped?: boolean;
  enough?: boolean;
  overlap?: boolean;
}

export interface Experiment {
  id: string;
  labelKey: string;
  descriptionKey: string;
  ready?: boolean;
  on?: boolean;
  startedAt?: string | number | null;
  share?: number;
  results: ExperimentResults;
}

export interface ExperimentsData {
  live?: boolean;
  minExposed?: unknown;
  experiments?: unknown;
}

type ExperimentRequest = <T = unknown>(path: string, options?: ApiOptions) => Promise<T>;

function node<K extends keyof HTMLElementTagNameMap>(document: Document, tag: K, value?: string, className?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

const DASH = "–";
const pct = (value: number): string => `${Math.round(value * 100)}%`;
// A Wilson result as "12% (8–17%)"; a dash with no data yet.
const rate = (wilson: Wilson | null | undefined): string => (wilson ? `${pct(wilson.rate)} (${Math.round(wilson.low * 100)}–${pct(wilson.high)})` : DASH);
const shortRate = (wilson: Wilson | null | undefined): string => (wilson ? pct(wilson.rate) : DASH);
const amount = (value: number | null | undefined): string => (value === null || value === undefined ? DASH : value.toFixed(1));

function armLines(arm: ArmResult, votes: Votes): string[] {
  return [
    t("experiments.reach", { seen: arm.exposed, rate: rate(arm.engagement), back: rate(arm.returnRate) }),
    t("experiments.depth", {
      posts: amount(arm.postsPerContributor), reactions: amount(arm.reactionsPerActive),
      early: shortRate(arm.early), late: shortRate(arm.late), up: votes.up, down: votes.down,
    }),
  ];
}

function verdict(results: ExperimentResults, minExposed: number): string {
  if (!results.enough) return t("experiments.tooFew", { min: minExposed });
  return t(results.overlap ? "experiments.overlap" : "experiments.apart");
}

function statusText(experiment: Experiment): string {
  if (!experiment.ready) return t("experiments.notReady");
  if (experiment.on && experiment.startedAt) {
    return t("experiments.since", { date: new Date(experiment.startedAt).toLocaleDateString() });
  }
  return t("slowMode.off");
}

function ownerControls(document: Document, experiment: Experiment, request: ExperimentRequest, rerender: (next: Experiment) => void): HTMLElement {
  const form = node(document, "div", undefined, "experiment-controls");
  const switchLabel = node(document, "label", undefined, "experiment-switch");
  const toggle = document.createElement("input");
  toggle.type = "checkbox";
  toggle.checked = experiment.on === true;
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
  const send = async (body: Readonly<Record<string, unknown>>, button: HTMLButtonElement) => {
    button.disabled = true;
    try {
      const out = await request<{ experiment?: Experiment } | null>(PATH + "/" + experiment.id, { method: "PUT", body });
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

function experimentCard(document: Document, experiment: Experiment, owner: boolean, request: ExperimentRequest, minExposed: number): HTMLElement {
  const card = node(document, "section", undefined, "experiment-card");
  card.dataset.experimentId = experiment.id;
  const paint = (current: Experiment): void => {
    const { arms, votes, capped } = current.results;
    const results = node(document, "ul", undefined, "experiment-results");
    for (const [labelKey, arm] of [["experiments.groupA", "a"], ["experiments.groupB", "b"]] as const) {
      const item = node(document, "li");
      item.append(node(document, "strong", t(labelKey)));
      for (const line of armLines(arms[arm], votes[arm])) item.append(node(document, "div", line));
      results.append(item);
    }
    card.replaceChildren(
      node(document, "h3", t(current.labelKey)),
      node(document, "p", t(current.descriptionKey), "muted"),
      node(document, "p", statusText(current), "experiment-status"),
      results,
      node(document, "p", verdict(current.results, minExposed), "experiment-verdict"),
      ...(capped ? [node(document, "p", t("experiments.capped"), "muted")] : []),
      ...(owner ? [ownerControls(document, current, request, paint)] : []),
    );
  };
  paint(experiment);
  return card;
}

// createExperimentsPanel(data, document, user, request) -> the desk body.
export function createExperimentsPanel(data: ExperimentsData | null | undefined, document: Document, user: { role?: unknown } | null | undefined, request: ExperimentRequest = api): HTMLElement {
  const panel = node(document, "div", undefined, "experiments");
  if (!data?.live) panel.append(node(document, "p", t("experiments.notLive"), "notice"));
  const owner = user?.role === "owner";
  const experiments: readonly Experiment[] = Array.isArray(data?.experiments) ? data.experiments : [];
  if (!experiments.length) panel.append(node(document, "p", t("experiments.none"), "muted"));
  for (const experiment of experiments) {
    panel.append(experimentCard(document, experiment, owner, request, Number(data?.minExposed) || 0));
  }
  return panel;
}

export const experimentsPath = (): string => PATH;
