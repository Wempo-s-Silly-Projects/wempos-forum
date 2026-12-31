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

// The easter egg: a box of balls to watch fall, and a trail of sparks behind
// the mouse. Close or Escape takes both away.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { vendorScript } from "../core/vendor.js";
import { funStyles } from "./styles.js";

const WIDTH = 360;
const HEIGHT = 300;
const WALL = 20;
const BALLS = 24;
const COLORS = Object.freeze(["#e8a33d", "#5b8def", "#e25d7a", "#4fb39a", "#9a6fd8"]);

/** Starts the balls; answers a function that stops them. */
function dropBalls({ Bodies, Composite, Engine, Render, Runner }, canvas) {
  const engine = Engine.create();
  const render = Render.create({ canvas, engine, options: { width: WIDTH, height: HEIGHT, wireframes: false, background: "transparent" } });
  const wall = (x, y, width, height) => Bodies.rectangle(x, y, width, height, { isStatic: true });
  Composite.add(engine.world, [
    wall(WIDTH / 2, HEIGHT + WALL / 2, WIDTH, WALL),
    wall(-WALL / 2, HEIGHT / 2, WALL, HEIGHT),
    wall(WIDTH + WALL / 2, HEIGHT / 2, WALL, HEIGHT),
    // Spread out, three sizes, one after the other from above.
    ...Array.from({ length: BALLS }, (_, index) => Bodies.circle(WALL + ((index * 53) % (WIDTH - 2 * WALL)), -index * 18, 10 + (index % 3) * 4,
      { restitution: 0.6, render: { fillStyle: COLORS[index % COLORS.length] } })),
  ]);
  const runner = Runner.create();
  Render.run(render);
  Runner.run(runner, engine);
  return () => {
    Runner.stop(runner);
    Render.stop(render);
    Composite.clear(engine.world, false);
    Engine.clear(engine);
  };
}

export async function openToy() {
  const [Matter, cursorEffects] = await Promise.all([vendorScript("Matter", "matter.min.js"), vendorScript("cursoreffects", "cursor-effects.browser.js")]);
  funStyles();
  const canvas = el("canvas", { class: "fun-toy-canvas", width: WIDTH, height: HEIGHT, "aria-hidden": "true" });
  const close = el("button", { type: "button", class: "button button-secondary fun-toy-close", icon: "x", text: t("common.close") });
  const box = el("section", { class: "fun-toy", "aria-label": t("fun.toyTitle") }, canvas, close);
  document.body.append(box);
  const stopBalls = dropBalls(Matter, canvas);
  const trail = cursorEffects.fairyDustCursor({ colors: COLORS });
  const stop = () => {
    document.removeEventListener("keydown", onKey);
    stopBalls();
    trail?.destroy?.();
    box.remove();
  };
  const onKey = ({ key }) => { if (key === "Escape") stop(); };
  close.addEventListener("click", stop);
  document.addEventListener("keydown", onKey);
  close.focus();
}
