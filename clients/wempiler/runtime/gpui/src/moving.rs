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

//! Pictures that move. GPUI's own ones redraw the window all the time, also
//! for a GIF nobody can see, and stay still for good where nothing may move.

use std::sync::Arc;
use std::time::{Duration, Instant};

use gpui::{
    canvas, div, img, prelude::*, px, rgba, App, Bounds, Context, Corners, Div, Entity, FontWeight,
    Image, IntoElement, MouseButton, ObjectFit, Pixels, RenderImage, SharedString, StyleRefinement,
    Window,
};

/// Browsers do this too: many GIFs say 0 and mean "as slow as usual".
const TOO_FAST: Duration = Duration::from_millis(10);
const USUAL: Duration = Duration::from_millis(100);

pub(crate) fn fit(whole: bool) -> ObjectFit {
    if whole {
        ObjectFit::ScaleDown
    } else {
        ObjectFit::Cover
    }
}

#[derive(IntoElement)]
pub(crate) struct Moving {
    pub place: String,
    pub picture: Arc<Image>,
    /// How the piece looks: its size, line, corners and what's behind it.
    pub look: StyleRefinement,
    /// Nothing of it is cut off.
    pub whole: bool,
    /// The corners inside the line.
    pub corners: Corners<Pixels>,
    /// What the button that plays it is called.
    pub button: Option<SharedString>,
}

struct Film {
    plays: bool,
    frame: usize,
    since: Instant,
    /// The next one is on its way.
    waits: bool,
}

fn lasts(picture: &RenderImage, frame: usize) -> Duration {
    let said = Duration::from(picture.delay(frame));
    if said <= TOO_FAST {
        USUAL
    } else {
        said
    }
}

/// Which frame it is after `passed`, and how long that one still stays.
fn frame_after(delays: &[Duration], from: usize, passed: Duration) -> (usize, Duration) {
    let round: Duration = delays.iter().sum();
    let mut left = Duration::from_nanos((passed.as_nanos() % round.as_nanos().max(1)) as u64);
    let mut frame = from % delays.len();
    while left >= delays[frame] {
        left -= delays[frame];
        frame = (frame + 1) % delays.len();
    }
    (frame, delays[frame] - left)
}

impl Film {
    fn go_on(&mut self, delays: &[Duration]) -> Duration {
        let (frame, left) = frame_after(delays, self.frame, self.since.elapsed());
        if frame != self.frame {
            self.frame = frame;
            self.since = Instant::now() - (delays[frame] - left);
        }
        left
    }

    fn switch(&mut self, cx: &mut Context<Self>) {
        self.plays = !self.plays;
        self.since = Instant::now();
        cx.notify();
    }
}

/// Draws the frame it's at, and comes back for the next one while it's in view.
fn paint(
    film: &Entity<Film>,
    picture: &Arc<RenderImage>,
    (whole, corners): (bool, Corners<Pixels>),
    bounds: Bounds<Pixels>,
    window: &mut Window,
    cx: &mut App,
) {
    let seen = bounds.intersect(&window.content_mask().bounds);
    if seen.size.width <= px(0.) || seen.size.height <= px(0.) {
        return;
    }
    let delays: Vec<Duration> = (0..picture.frame_count())
        .map(|frame| lasts(picture, frame))
        .collect();
    let (frame, left, waits) = film.update(cx, |film, _| {
        let left = film.go_on(&delays);
        let waited = std::mem::replace(&mut film.waits, true);
        (film.frame, left, waited)
    });
    let place = fit(whole).get_bounds(bounds, picture.size(frame));
    let corners = corners.clamp_radii_for_quad_size(place.intersect(&bounds).size);
    // Without room for it in the memory of the screen it's drawn next time.
    let _ = window.paint_image(bounds, place, corners, picture.clone(), frame, false);
    if waits {
        return;
    }
    let film = film.downgrade();
    window
        .spawn(cx, async move |cx| {
            cx.background_executor().timer(left).await;
            // An error here only means the window is gone.
            let _ = film.update(cx, |film, cx| {
                film.waits = false;
                cx.notify();
            });
        })
        .detach();
}

impl RenderOnce for Moving {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let mut still = img(self.picture.clone()).object_fit(fit(self.whole));
        *still.style() = self.look.clone();
        let picture = self.picture.use_render_image(window, cx);
        let Some(picture) = picture.filter(|picture| picture.frame_count() > 1) else {
            return still.into_any_element();
        };
        let name = SharedString::from(format!("{}.film", self.place));
        let film = window.use_keyed_state(name.clone(), cx, |_, cx| Film {
            plays: !cx.reduce_motion(),
            frame: 0,
            since: Instant::now(),
            waits: false,
        });
        let plays = film.read(cx).plays;
        let button = self.button.filter(|_| cx.reduce_motion());
        if !plays && button.is_none() {
            return still.into_any_element();
        }
        // The still one keeps the room, and the frames are drawn over it.
        let mut around: Div = div().relative().flex().flex_col();
        around.style().flex_grow = self.look.flex_grow;
        around.style().size = self.look.size.clone();
        around.style().max_size = self.look.max_size.clone();
        let over = plays.then(|| {
            let mut over = div();
            *over.style() = self.look;
            let (film, how) = (film.clone(), (self.whole, self.corners));
            over.absolute().inset_0().size_full().child(
                canvas(
                    |_, _, _| (),
                    move |bounds, (), window, cx| paint(&film, &picture, how, bounds, window, cx),
                )
                .size_full(),
            )
        });
        let badge = button.map(|label| {
            div()
                .id(name)
                .role(gpui::accesskit::Role::Button)
                .aria_label(label)
                .tab_index(0)
                .absolute()
                .left(px(8.))
                .bottom(px(8.))
                .px(px(10.))
                .py(px(6.))
                .rounded(px(8.))
                .bg(rgba(0x24364ae6))
                .text_color(rgba(0xffffffff))
                .font_weight(FontWeight::BOLD)
                .cursor_pointer()
                .child("GIF")
                // The picture under it is a button too.
                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                .on_click(move |_, _, cx| {
                    cx.stop_propagation();
                    film.update(cx, Film::switch);
                })
        });
        around
            .child(still.when(plays, |still| still.opacity(0.)))
            .children(over)
            .children(badge)
            .into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_frame_stays_as_long_as_it_says() {
        let delays = [100, 50, 200].map(Duration::from_millis);
        let after = |from, passed| {
            let (frame, left) = frame_after(&delays, from, Duration::from_millis(passed));
            (frame, left.as_millis())
        };
        assert_eq!(after(0, 0), (0, 100));
        assert_eq!(after(0, 100), (1, 50));
        assert_eq!(after(0, 149), (1, 1));
        assert_eq!(after(2, 230), (0, 70), "over the end");
        assert_eq!(after(1, 350 * 1000 + 60), (2, 190), "after a long time");
    }
}
