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

// The easter egg, like the website's: balls that fall and bounce, with a trail
// of sparks. Any key takes it away.
const COLOURS = [[232, 163, 61], [91, 141, 239], [226, 93, 122], [79, 179, 154], [154, 111, 216]];
const BALLS = 24;
const FRAME_MS = 50;
const GRAVITY = 0.12;
const BOUNCE = 0.6;
const TRAIL = 3;

/** The balls, spread out, one after the other from above. */
export const newBalls = (width) => Array.from({ length: BALLS }, (_, index) => ({
  x: (index * 53) % Math.max(1, width), y: -index * 1.5, speed: 0, side: index % 2 ? 0.3 : -0.3, colour: COLOURS[index % COLOURS.length], trail: [],
}));

/** The same balls one frame later. */
export function moveBalls(balls, width, height) {
  return balls.map((ball) => {
    const speed = ball.speed + GRAVITY;
    const [x, y] = [ball.x + ball.side, ball.y + speed];
    const isDown = y >= height - 1;
    const isAtWall = x < 0 || x > width - 1;
    return {
      ...ball, trail: [[ball.x, ball.y], ...ball.trail].slice(0, TRAIL),
      x: Math.max(0, Math.min(width - 1, x)), y: Math.min(height - 1, y),
      speed: isDown ? -speed * BOUNCE : speed, side: isAtWall ? -ball.side : ball.side * (isDown ? 0.95 : 1),
    };
  });
}

export function drawBalls(balls, width, height) {
  const cells = Array.from({ length: height }, () => Array(width).fill(" "));
  const put = (x, y, sign, colour) => { if (y >= 0 && Math.round(y) < height) cells[Math.round(y)][Math.round(x)] = `\u001b[38;2;${colour.join(";")}m${sign}\u001b[0m`; };
  for (const { trail, colour } of balls) for (const [x, y] of trail) put(x, y, "·", colour);
  for (const { x, y, colour } of balls) put(x, y, "●", colour);
  return cells.map((row) => row.join("")).join("\r\n");
}

/** Plays on `screen` until the function it gives is called. */
export function playToy(screen) {
  const size = () => [Math.max(20, screen.columns ?? 80), Math.max(6, screen.rows ?? 24) - 1];
  let balls = newBalls(size()[0]);
  const timer = setInterval(() => {
    const [width, height] = size();
    balls = moveBalls(balls, width, height);
    screen.write(`\u001b[2J\u001b[H${drawBalls(balls, width, height)}\r\n\u001b[2many key to stop\u001b[0m`);
  }, FRAME_MS);
  return () => clearInterval(timer);
}
