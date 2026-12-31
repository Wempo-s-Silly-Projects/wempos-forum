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

//! `data-enter="confetti"` and `data-enter="balls"`: things that fly up or fall
//! down inside a piece when it comes on the screen. `data-colors` has their
//! colors. They're only for the eye: a press goes to what's below them.

use std::cell::RefCell;
use std::rc::Rc;
use std::time::Instant;

use gpui::{canvas, point, prelude::*, px, rgba, size, AnyElement, Bounds, Pixels, Window};

/// So many steps in a second.
const STEPS: f32 = 60.;
const CONFETTI: usize = 120;
/// So many steps until the last bit of confetti is gone.
const CONFETTI_LASTS: u32 = 200;
const BALLS: usize = 24;
/// By then the balls lie still.
const BALLS_LAST: u32 = 600;
const WALL: f32 = 20.;
const GRAVITY: f32 = 0.28;
const BOUNCE: f32 = 0.6;
/// Slower than this it lies still instead of trembling.
const STILL: f32 = 0.6;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Kind {
    Confetti,
    Balls,
}

impl Kind {
    pub fn named(name: &str) -> Option<Self> {
        match name {
            "confetti" => Some(Self::Confetti),
            "balls" => Some(Self::Balls),
            _ => None,
        }
    }

    fn lasts(self) -> u32 {
        match self {
            Self::Confetti => CONFETTI_LASTS,
            Self::Balls => BALLS_LAST,
        }
    }
}

#[derive(Clone, Copy)]
struct Bit {
    at: [f32; 2],
    speed: [f32; 2],
    /// Half its width.
    size: f32,
}

/// What flies or falls in one piece.
pub(crate) struct Falling {
    kind: Kind,
    since: Instant,
    /// How much room there is; known once it's drawn.
    room: [f32; 2],
    done: u32,
    bits: Vec<Bit>,
}

/// Always the same for the same number, and looks like no order at all.
fn scattered(number: usize, salt: f32) -> f32 {
    ((number as f32 + 1.) * salt).sin().abs().fract() * 1000. % 1.
}

impl Falling {
    pub fn new(kind: Kind) -> Self {
        Self {
            kind,
            since: Instant::now(),
            room: [0.; 2],
            done: 0,
            bits: vec![],
        }
    }

    fn start(&mut self) {
        let [wide, tall] = self.room;
        let confetti = |index| {
            // Up, and at most 35 degrees to either side.
            let angle = (scattered(index, 12.99) - 0.5) * 70f32.to_radians();
            let speed = 45. * (0.5 + 0.5 * scattered(index, 78.23));
            Bit {
                at: [wide / 2., tall * 0.6],
                speed: [angle.sin() * speed, -angle.cos() * speed],
                size: 4.,
            }
        };
        // Spread out, three sizes, one after the other from above.
        let ball = |index: usize| {
            let along = (index as f32 * 53.) % (wide - 2. * WALL).max(1.);
            Bit {
                at: [WALL + along, index as f32 * -18.],
                speed: [0.; 2],
                size: 10. + (index % 3) as f32 * 4.,
            }
        };
        self.bits = match self.kind {
            Kind::Confetti => (0..CONFETTI).map(confetti).collect(),
            Kind::Balls => (0..BALLS).map(ball).collect(),
        };
    }

    fn step(&mut self) {
        let [wide, tall] = self.room;
        for bit in &mut self.bits {
            if self.kind == Kind::Confetti {
                bit.at[0] += bit.speed[0];
                bit.at[1] += bit.speed[1] + 3.;
                bit.speed = bit.speed.map(|speed| speed * 0.9);
                continue;
            }
            bit.speed[1] += GRAVITY;
            bit.at[0] += bit.speed[0];
            bit.at[1] += bit.speed[1];
        }
        if self.kind == Kind::Confetti {
            return;
        }
        for one in 0..self.bits.len() {
            for other in one + 1..self.bits.len() {
                let (mut a, mut b) = (self.bits[one], self.bits[other]);
                push_apart(&mut a, &mut b);
                (self.bits[one], self.bits[other]) = (a, b);
            }
        }
        // The walls last: nothing is ever outside them.
        for Bit { at, speed, size } in &mut self.bits {
            if at[1] > tall - *size {
                at[1] = tall - *size;
                speed[1] = if speed[1] > STILL {
                    -speed[1] * BOUNCE
                } else {
                    0.
                };
                speed[0] *= 0.98;
            }
            let inside = at[0].clamp(*size, (wide - *size).max(*size));
            if inside != at[0] {
                (at[0], speed[0]) = (inside, -speed[0] * BOUNCE);
            }
        }
    }

    /// Goes on until so many steps are done. Another size of the piece starts over.
    fn go_on(&mut self, room: [f32; 2], until: u32) {
        if self.room != room {
            (self.room, self.done) = (room, 0);
            self.start();
        }
        while self.done < until.min(self.kind.lasts()) {
            self.step();
            self.done += 1;
        }
    }
}

/// Two balls never lie in each other, and bounce where they meet.
fn push_apart(a: &mut Bit, b: &mut Bit) {
    let (x, y) = (b.at[0] - a.at[0], b.at[1] - a.at[1]);
    let (far, need) = (x.hypot(y), a.size + b.size);
    if far >= need || far == 0. {
        return;
    }
    let way = [x / far, y / far];
    let meet = (a.speed[0] - b.speed[0]) * way[0] + (a.speed[1] - b.speed[1]) * way[1];
    let bounce = if meet > STILL { BOUNCE } else { 0. };
    let hit = meet.max(0.) * (1. + bounce) / 2.;
    for (axis, way) in way.into_iter().enumerate() {
        let push = way * (need - far) / 2.;
        a.at[axis] -= push;
        b.at[axis] += push;
        a.speed[axis] -= way * hit;
        b.speed[axis] += way * hit;
    }
}

/// "#e8a33d #5b8def" as numbers. What isn't a color is left out.
fn colors(all: &str) -> Vec<u32> {
    let all = all.split_whitespace();
    let color = |color: &str| u32::from_str_radix(color.strip_prefix('#')?, 16).ok();
    all.filter_map(color)
        .map(|color| color << 8 | 0xff)
        .collect()
}

/// The layer they're drawn on, as big as the piece they're in.
pub(crate) fn layer(falling: Rc<RefCell<Falling>>, all: &str) -> AnyElement {
    let colors = colors(all);
    let paint = move |bounds: Bounds<Pixels>, (), window: &mut Window, cx: &mut gpui::App| {
        let mut falling = falling.borrow_mut();
        let still = cx.reduce_motion();
        // Without movement there's no confetti, and the balls just lie there.
        if colors.is_empty() || still && falling.kind == Kind::Confetti {
            return;
        }
        let passed = (falling.since.elapsed().as_secs_f32() * STEPS) as u32;
        let until = if still { u32::MAX } else { passed };
        let room = [bounds.size.width.into(), bounds.size.height.into()];
        falling.go_on(room, until);
        if falling.done < falling.kind.lasts() {
            window.request_animation_frame();
        } else if falling.kind == Kind::Confetti {
            return;
        }
        let round = falling.kind == Kind::Balls;
        let left = 1. - falling.done as f32 / CONFETTI_LASTS as f32;
        for (index, bit) in falling.bits.iter().enumerate() {
            let mut color = rgba(colors[index % colors.len()]);
            if !round {
                color.a = left;
            }
            let half = point(
                px(bit.size),
                px(if round { bit.size } else { bit.size * 0.7 }),
            );
            let middle = bounds.origin + point(px(bit.at[0]), px(bit.at[1]));
            let place = Bounds::new(middle - half, size(half.x * 2., half.y * 2.));
            let quad = gpui::fill(place, color);
            let corner = if round { bit.size } else { 0. };
            window.paint_quad(quad.corner_radii(px(corner)));
        }
    };
    canvas(|_, _, _| (), paint)
        .absolute()
        .size_full()
        .into_any_element()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_balls_end_up_in_the_box_beside_each_other() {
        let room = [360., 300.];
        let mut falling = Falling::new(Kind::Balls);
        falling.go_on(room, 30);
        let high = falling.bits.iter().filter(|bit| bit.at[1] < 0.).count();
        assert!(high > 0, "they come one after the other");
        falling.go_on(room, u32::MAX);
        assert_eq!(falling.done, BALLS_LAST);
        for (index, bit) in falling.bits.iter().enumerate() {
            let [x, y] = bit.at;
            assert!(
                x >= bit.size - 1. && x <= room[0] - bit.size + 1.,
                "{index}"
            );
            assert!(y > 100. && y <= room[1] - bit.size + 1., "{index} at {y}");
            for other in &falling.bits[index + 1..] {
                let far = (x - other.at[0]).hypot(y - other.at[1]);
                assert!(far > (bit.size + other.size) * 0.8, "{index}: {far}");
            }
        }
    }

    #[test]
    fn confetti_goes_up_first_and_then_down() {
        let room = [1000., 800.];
        let mut falling = Falling::new(Kind::Confetti);
        falling.go_on(room, 10);
        let highest = |falling: &Falling| {
            let up = falling.bits.iter().map(|bit| bit.at[1]);
            up.fold(f32::MAX, f32::min)
        };
        let early = highest(&falling);
        assert!(early < 480.);
        let sides: Vec<bool> = falling.bits.iter().map(|bit| bit.at[0] < 500.).collect();
        let left = sides.iter().filter(|left| **left).count();
        assert!((30..90).contains(&left), "to both sides: {left}");
        falling.go_on(room, u32::MAX);
        assert!(highest(&falling) > early);
        // Another size starts over.
        falling.go_on([500., 400.], 0);
        assert!(falling.bits.iter().all(|bit| bit.at == [250., 400. * 0.6]));
    }

    #[test]
    fn colors_are_read_and_others_left_out() {
        assert_eq!(colors("#e8a33d red  #000000"), [0xe8a3_3dff, 0xff]);
    }
}
