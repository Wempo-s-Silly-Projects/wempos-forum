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

// The owner's experiments: what runs, how it splits, and how the two groups
// did. Members never see which group they are in.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { button, dateOnly, errorText, list, muted, statusLine, tick, whileBusy } from "./parts.js";

const PATH = "/api/admin/experiments";
const NOTHING = "–";

const percent = (share) => Math.round(share * 100);
const short = (result) => (result ? `${percent(result.rate)}%` : NOTHING);
/** "12% (8–17%)": the measured share and how far off it may be. */
export const withRange = (result) => (result ? `${short(result)} (${percent(result.low)}–${percent(result.high)}%)` : NOTHING);
const average = (value) => value?.toFixed(1) ?? NOTHING;

const groupLines = (group, votes) => [
  t("experiments.reach", { seen: group.exposed, rate: withRange(group.engagement), back: withRange(group.returnRate) }),
  t("experiments.depth", {
    posts: average(group.postsPerContributor), reactions: average(group.reactionsPerActive),
    early: short(group.early), late: short(group.late), up: votes.up, down: votes.down,
  }),
];

function verdict({ enough, overlap }, least) {
  if (!enough) return t("experiments.tooFew", { min: least });
  return t(overlap ? "experiments.overlap" : "experiments.apart");
}

function standing({ ready, on, startedAt }) {
  if (!ready) return t("experiments.notReady");
  return on && startedAt ? t("experiments.since", { date: dateOnly(startedAt) }) : t("slowMode.off");
}

function controls(experiment, repaint) {
  const { box, label } = tick("experiment-switch", t("experiments.run"), { checked: experiment.on === true, disabled: !experiment.ready });
  const share = el("input", { type: "number", min: 0, max: 100, step: 1, value: String(experiment.share) });
  const status = statusLine("experiment-status");
  const send = (read) => async ({ currentTarget }) => {
    try {
      const { experiment: now } = await whileBusy(currentTarget, () => api(`${PATH}/${experiment.id}`, { method: "PUT", body: read() }));
      repaint(now);
    } catch (error) {
      status.textContent = errorText(error);
    }
  };
  const restart = button(t("experiments.restart"), "refresh-cw", send(() => ({ restart: true })), "button-link");
  restart.disabled = !experiment.on;
  return [el("div", { class: "experiment-controls" }, label,
    el("label", { class: "experiment-share" }, el("span", { text: t("experiments.share") }), share),
    button(t("common.save"), "save", send(() => ({ on: box.checked, share: Number(share.value) }))), restart), status];
}

function experimentCard(first, least) {
  const card = el("section", { class: "experiment-card", data: { experimentId: first.id } });
  const paint = (experiment) => {
    const { arms, votes, capped } = experiment.results;
    const group = (words, id) => el("li", {}, el("strong", { text: words }), groupLines(arms[id], votes[id]).map((line) => el("div", { text: line })));
    card.replaceChildren(
      el("h3", { text: t(experiment.labelKey) }), muted(t(experiment.descriptionKey)),
      el("p", { class: "experiment-status", text: standing(experiment) }),
      el("ul", { class: "experiment-results" }, group(t("experiments.groupA"), "a"), group(t("experiments.groupB"), "b")),
      el("p", { class: "experiment-verdict", text: verdict(experiment.results, least) }),
      ...(capped ? [muted(t("experiments.capped"))] : []),
      ...controls(experiment, paint));
  };
  paint(first);
  return card;
}

const experimentsPage = ({ live, minExposed, experiments: all }) => el("div", { class: "experiments" },
  !live && el("p", { class: "notice", text: t("experiments.notLive") }),
  !list(all).length && muted(t("experiments.none")),
  list(all).map((experiment) => experimentCard(experiment, Number(minExposed) || 0)));

export const experiments = { load: (ask) => ask(PATH), build: experimentsPage };
