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

//! What GPUI can't draw by itself: a piece that lies a little crooked, paper
//! with lines or dots, dashed lines, and one side of a box with its own color.
//!
//! GPUI lays every piece out straight, as CSS does too. A crooked piece then
//! gets painted by hand, and so does everything in it: its box as a path and
//! its letters as the shapes in the font. Clicks still go to where it would
//! lie straight, which is a pixel or two away at most.

use std::cell::Cell;
use std::rc::Rc;

use gpui::{
    font, point, px, size, App, Bounds, Element, ElementId, FillOptions, FillRule, FontId,
    FontStyle, FontWeight, GlobalElementId, HighlightStyle, Hsla, InspectorElementId, LayoutId,
    PathBuilder, PathStyle, Pixels, Point, SharedString, StyledText, TextAlign,
    TransformationMatrix, Window,
};
use ttf_parser::{GlyphId, OutlineBuilder};

use crate::typing::Typing;

/// How a piece lies, for itself and everything in it. Known once it's painted.
pub type Turn = Rc<Cell<TransformationMatrix>>;

/// A font of the app, so the letters of a crooked text can be drawn as shapes.
/// A letter from any other font is placed right but stands straight.
pub struct Face {
    pub family: SharedString,
    pub bold: bool,
    pub italic: bool,
    pub bytes: &'static [u8],
}

type Line = (f32, Hsla, bool);

/// The box of a piece: sizes in pixels, corners clockwise from the top left.
#[derive(Clone, Default)]
pub struct Sheet {
    pub corners: [f32; 4],
    pub background: Option<Hsla>,
    /// Width, color, and whether it's dashed.
    pub border: Option<Line>,
    pub shadow: Option<(f32, f32, Hsla)>,
    pub edge: Option<(&'static str, Line)>,
    /// Gap, width and color of the lines on ruled paper.
    pub rules: Option<(f32, f32, Hsla)>,
    /// Gap, size and color of the dots on dotted paper.
    pub dots: Option<(f32, f32, Hsla)>,
}

/// `tilt` degrees around the middle of `bounds` and `lift` pixels down, on top of how the piece around it lies.
pub fn turned(
    around: Option<&Turn>,
    bounds: Bounds<Pixels>,
    tilt: f32,
    lift: f32,
) -> TransformationMatrix {
    let (sin, cos) = tilt.to_radians().sin_cos();
    let middle = bounds.center();
    let (x, y) = (f32::from(middle.x), f32::from(middle.y));
    let own = TransformationMatrix {
        rotation_scale: [[cos, -sin], [sin, cos]],
        translation: [x - cos * x + sin * y, y - sin * x - cos * y + lift],
    };
    around.map_or(own, |turn| turn.get().compose(own))
}

/// Draws in the coordinates of one box, wherever and however that box lies.
struct Pen {
    from: Point<Pixels>,
    lies: TransformationMatrix,
}

/// How far along a quarter circle a Bézier curve's handles go.
const ROUND: f32 = 0.552_284_8;

impl Pen {
    fn at(&self, x: f32, y: f32) -> Point<Pixels> {
        self.lies.apply(self.from + point(px(x), px(y)))
    }

    fn polygon(&self, path: &mut PathBuilder, points: &[(f32, f32)]) {
        let points: Vec<_> = points.iter().map(|(x, y)| self.at(*x, *y)).collect();
        path.add_polygon(&points, true);
    }

    fn rectangle(&self, path: &mut PathBuilder, x: f32, y: f32, wide: f32, tall: f32) {
        let (right, bottom) = (x + wide, y + tall);
        self.polygon(path, &[(x, y), (right, y), (right, bottom), (x, bottom)]);
    }

    /// `inset` is how far each corner's curve lies inside a box of `wide` by `tall`.
    fn rounded(&self, path: &mut PathBuilder, wide: f32, tall: f32, inset: f32, corners: [f32; 4]) {
        let (left, top, right, bottom) = (inset, inset, wide - inset, tall - inset);
        let [a, b, c, d] = corners.map(|corner| (corner - inset).max(0.));
        let far = 1. - ROUND;
        path.move_to(self.at(left + a, top));
        path.line_to(self.at(right - b, top));
        path.cubic_bezier_to(
            self.at(right, top + b),
            self.at(right - b * far, top),
            self.at(right, top + b * far),
        );
        path.line_to(self.at(right, bottom - c));
        path.cubic_bezier_to(
            self.at(right - c, bottom),
            self.at(right, bottom - c * far),
            self.at(right - c * far, bottom),
        );
        path.line_to(self.at(left + d, bottom));
        path.cubic_bezier_to(
            self.at(left, bottom - d),
            self.at(left + d * far, bottom),
            self.at(left, bottom - d * far),
        );
        path.line_to(self.at(left, top + a));
        path.cubic_bezier_to(
            self.at(left + a, top),
            self.at(left, top + a * far),
            self.at(left + a * far, top),
        );
        path.close();
    }
}

fn paint(path: PathBuilder, color: Hsla, window: &mut Window) {
    // A path only fails to build when nothing is in it.
    if let Ok(path) = path.build() {
        window.paint_path(path, color);
    }
}

/// One corner of a side with its own color: it ends where it meets the next side, on the
/// line from the outer corner to the inner one. Points from that line to the side.
fn corner(radius: f32, side: f32, next: f32, inner: bool) -> Vec<(f32, f32)> {
    let (across, along) = if inner {
        ((radius - side).max(0.), (radius - next).max(0.))
    } else {
        (radius, radius)
    };
    if across == 0. || along == 0. {
        return vec![if inner { (side, next) } else { (0., 0.) }];
    }
    let on = |turn: f32| (radius - across * turn.cos(), radius - along * turn.sin());
    let mine = |(x, y): (f32, f32)| y * side >= x * next;
    let (mut from, mut to) = (0., std::f32::consts::FRAC_PI_2);
    for _ in 0..16 {
        let middle = (from + to) / 2.;
        if mine(on(middle)) {
            from = middle;
        } else {
            to = middle;
        }
    }
    (0..=12)
        .rev()
        .map(|step| on(from * step as f32 / 12.))
        .collect()
}

/// The left side of a box, as wide as `side`, between borders of `next`.
fn left_side(tall: f32, corners: [f32; 4], side: f32, next: f32) -> Vec<(f32, f32)> {
    let below = |points: Vec<(f32, f32)>| points.into_iter().map(move |(x, y)| (x, tall - y));
    let mut points = corner(corners[0], side, next, false);
    points.extend(below(corner(corners[3], side, next, false)).rev());
    points.extend(below(corner(corners[3], side, next, true)));
    points.extend(corner(corners[0], side, next, true).into_iter().rev());
    points
}

impl Sheet {
    /// Everything, for a piece that lies crooked. `bounds` go around the border.
    pub fn paint(
        &self,
        bounds: Bounds<Pixels>,
        lies: TransformationMatrix,
        window: &mut Window,
        cx: &App,
    ) {
        let (wide, tall) = (f32::from(bounds.size.width), f32::from(bounds.size.height));
        let pen = Pen {
            from: bounds.origin,
            lies,
        };
        if let Some((x, y, color)) = self.shadow {
            let mut path = PathBuilder::fill();
            let under = Pen {
                from: bounds.origin + point(px(x), px(y)),
                lies,
            };
            under.rounded(&mut path, wide, tall, 0., self.corners);
            paint(path, color, window);
        }
        if let Some(color) = self.background {
            let mut path = PathBuilder::fill();
            pen.rounded(&mut path, wide, tall, 0., self.corners);
            paint(path, color, window);
        }
        self.paint_paper(bounds, Some(lies), window, cx);
        self.paint_border(bounds, lies, window);
        self.paint_edge(bounds, Some(lies), window);
    }

    /// Only what GPUI has no word for, on top of the box it drew.
    pub fn paint_over(&self, bounds: Bounds<Pixels>, window: &mut Window, cx: &App) {
        self.paint_paper(bounds, None, window, cx);
        if self.edge.is_some() {
            self.paint_border(bounds, TransformationMatrix::unit(), window);
        }
        self.paint_edge(bounds, None, window);
    }

    fn paint_border(
        &self,
        bounds: Bounds<Pixels>,
        lies: TransformationMatrix,
        window: &mut Window,
    ) {
        let Some((line, color, dashed)) = self.border.filter(|(line, ..)| *line > 0.) else {
            return;
        };
        let (wide, tall) = (f32::from(bounds.size.width), f32::from(bounds.size.height));
        let pen = Pen {
            from: bounds.origin,
            lies,
        };
        let mut path = PathBuilder::fill();
        if dashed {
            path = PathBuilder::stroke(px(line)).dash_array(&[px(line * 3.), px(line * 2.)]);
            pen.rounded(&mut path, wide, tall, line / 2., self.corners);
        } else {
            pen.rounded(&mut path, wide, tall, 0., self.corners);
            pen.rounded(&mut path, wide, tall, line, self.corners);
        }
        paint(path, color, window);
    }

    fn paint_paper(
        &self,
        bounds: Bounds<Pixels>,
        lies: Option<TransformationMatrix>,
        window: &mut Window,
        cx: &App,
    ) {
        let (wide, tall) = (f32::from(bounds.size.width), f32::from(bounds.size.height));
        let border = self.border.map_or(0., |(line, ..)| line);
        if let Some((gap, line, color)) = self.rules.filter(|(gap, ..)| *gap > 0.) {
            let pen = Pen {
                from: bounds.origin,
                lies: lies.unwrap_or_default(),
            };
            let mut path = PathBuilder::fill();
            let mut y = border + gap - line * 1.5;
            while y < tall - border {
                pen.rectangle(&mut path, border, y, wide - border * 2., line);
                y += gap;
            }
            paint(path, color, window);
        }
        if let Some((gap, dot, color)) = self.dots.filter(|(gap, ..)| *gap > 0.) {
            // Thousands of dots, so they come as squares of 20 by 20 that are drawn once.
            const EACH: f32 = 20.;
            let side = gap * EACH;
            let art = format!(
                r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {side} {side}"><pattern id="p" width="{gap}" height="{gap}" patternUnits="userSpaceOnUse"><circle cx="{0}" cy="{0}" r="{1}"/></pattern><rect width="{side}" height="{side}" fill="url(#p)"/></svg>"#,
                gap / 2.,
                dot / 2.
            );
            let name = SharedString::from(format!("dots {gap} {dot}"));
            for row in 0..(tall / side).ceil() as usize {
                for column in 0..(wide / side).ceil() as usize {
                    let from =
                        bounds.origin + point(px(side * column as f32), px(side * row as f32));
                    let square = Bounds::new(from, size(px(side), px(side)));
                    // Without its dots the paper is still paper.
                    let _ = window.paint_svg(
                        square,
                        name.clone(),
                        Some(art.as_bytes()),
                        TransformationMatrix::unit(),
                        color,
                        cx,
                    );
                }
            }
        }
    }

    fn paint_edge(
        &self,
        bounds: Bounds<Pixels>,
        lies: Option<TransformationMatrix>,
        window: &mut Window,
    ) {
        let Some((side, (line, color, dashed))) = self.edge else {
            return;
        };
        let (wide, tall) = (f32::from(bounds.size.width), f32::from(bounds.size.height));
        let flat = matches!(side, "top" | "bottom");
        if flat || dashed {
            let long = if flat { wide } else { tall };
            let (dash, space) = if dashed {
                (line * 2., line)
            } else {
                (long, 0.)
            };
            let mut at = 0.;
            let pen = Pen {
                from: bounds.origin,
                lies: lies.unwrap_or_default(),
            };
            let mut path = PathBuilder::fill();
            while at < long {
                let piece = dash.min(long - at);
                match side {
                    "top" => pen.rectangle(&mut path, at, 0., piece, line),
                    "bottom" => pen.rectangle(&mut path, at, tall - line, piece, line),
                    "right" => pen.rectangle(&mut path, wide - line, at, line, piece),
                    _ => pen.rectangle(&mut path, 0., at, line, piece),
                }
                at += dash + space;
            }
            return paint(path, color, window);
        }
        let [a, b, c, d] = self.corners;
        let next = self.border.map_or(0., |(line, ..)| line);
        let right = side == "right";
        let points = left_side(
            tall,
            if right { [b, a, d, c] } else { [a, b, c, d] },
            line,
            next,
        );
        let points: Vec<_> = points
            .into_iter()
            .map(|(x, y)| (if right { wide - x } else { x }, y))
            .collect();
        let mut path = PathBuilder::fill();
        Pen {
            from: bounds.origin,
            lies: lies.unwrap_or_default(),
        }
        .polygon(&mut path, &points);
        paint(path, color, window);
    }
}

/// A text painted letter by letter: crooked, or with more or less room between the letters.
pub struct Letters {
    pub text: StyledText,
    pub looks: Vec<(std::ops::Range<usize>, HighlightStyle)>,
    pub turn: Option<Turn>,
    /// As a share of the text size.
    pub spacing: f32,
    /// Set while the text types itself.
    pub typing: Option<Typing>,
    pub faces: Rc<Vec<Face>>,
}

/// Writes the shape of one letter into a path, where it belongs.
struct Shape<'a> {
    path: &'a mut PathBuilder,
    pen: Pen,
    scale: f32,
}

impl Shape<'_> {
    fn at(&self, x: f32, y: f32) -> Point<Pixels> {
        self.pen.at(x * self.scale, -y * self.scale)
    }
}

impl OutlineBuilder for Shape<'_> {
    fn move_to(&mut self, x: f32, y: f32) {
        let to = self.at(x, y);
        self.path.move_to(to);
    }
    fn line_to(&mut self, x: f32, y: f32) {
        let to = self.at(x, y);
        self.path.line_to(to);
    }
    fn quad_to(&mut self, x1: f32, y1: f32, x: f32, y: f32) {
        let (to, by) = (self.at(x, y), self.at(x1, y1));
        self.path.curve_to(to, by);
    }
    fn curve_to(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) {
        let (to, first, second) = (self.at(x, y), self.at(x1, y1), self.at(x2, y2));
        self.path.cubic_bezier_to(to, first, second);
    }
    fn close(&mut self) {
        self.path.close();
    }
}

impl Letters {
    fn faces(&self, window: &Window) -> Vec<(FontId, ttf_parser::Face<'static>)> {
        let known = self.faces.iter().filter_map(|face| {
            let mut wanted = font(face.family.clone());
            wanted.weight = if face.bold {
                FontWeight::BOLD
            } else {
                FontWeight::NORMAL
            };
            wanted.style = if face.italic {
                FontStyle::Italic
            } else {
                FontStyle::Normal
            };
            let id = window.text_system().resolve_font(&wanted);
            Some((id, ttf_parser::Face::parse(face.bytes, 0).ok()?))
        });
        known.collect()
    }

    fn paint_letters(&self, window: &mut Window, typing: Option<(&Typing, &str)>) {
        let layout = self.text.layout();
        let (bounds, tall) = (layout.bounds(), f32::from(layout.line_height()));
        let lies = self
            .turn
            .as_ref()
            .map(|turn| turn.get())
            .unwrap_or_default();
        let around = window.text_style();
        let faces = self.faces(window);
        let look_at = |index: usize| {
            let own = self
                .looks
                .iter()
                .rev()
                .find(|(range, _)| range.contains(&index));
            own.map(|(_, look)| *look).unwrap_or_default()
        };
        let mut top = 0.;
        let mut before = 0;
        for line in layout.line_layouts() {
            let shaped = line.unwrapped_layout.clone();
            let text_size = f32::from(shaped.font_size);
            let spacing = self.spacing * text_size;
            let base = (tall - f32::from(shaped.ascent) - f32::from(shaped.descent)) / 2.
                + f32::from(shaped.ascent);
            let breaks: Vec<_> = line
                .wrap_boundaries
                .iter()
                .map(|at| (at.run_ix, at.glyph_ix))
                .collect();
            // Every row as: how far into the line it starts, how wide it is, how many letters come before it.
            let mut starts = vec![(0., 0)];
            let mut count = 0;
            for (run, shapes) in shaped.runs.iter().enumerate() {
                for (index, glyph) in shapes.glyphs.iter().enumerate() {
                    if breaks.contains(&(run, index)) {
                        starts.push((f32::from(glyph.position.x), count));
                    }
                    count += 1;
                }
            }
            let ends = starts
                .iter()
                .skip(1)
                .copied()
                .chain([(f32::from(shaped.width), count)]);
            let rows: Vec<_> = starts
                .iter()
                .zip(ends)
                .map(|((from, first), (to, last))| {
                    let spare = f32::from(bounds.size.width)
                        - (to - from)
                        - spacing * (last - first) as f32;
                    let side = match around.text_align {
                        TextAlign::Center => spare / 2.,
                        TextAlign::Right => spare,
                        _ => 0.,
                    };
                    (*from, *first, side)
                })
                .collect();
            let (mut row, mut count) = (0, 0);
            for (run, shapes) in shaped.runs.iter().enumerate() {
                let face = faces
                    .iter()
                    .find(|(id, _)| *id == shapes.font_id)
                    .map(|(_, face)| face);
                let mut path = PathBuilder::fill().with_style(PathStyle::Fill(FillOptions {
                    fill_rule: FillRule::NonZero,
                    ..Default::default()
                }));
                let mut color = around.color;
                for (index, glyph) in shapes.glyphs.iter().enumerate() {
                    if breaks.contains(&(run, index)) {
                        row += 1;
                    }
                    let (from, first, side) = rows[row.min(rows.len() - 1)];
                    let look = look_at(before + glyph.index);
                    let wanted = look.color.unwrap_or(around.color);
                    if wanted != color {
                        let next = PathBuilder::fill().with_style(PathStyle::Fill(FillOptions {
                            fill_rule: FillRule::NonZero,
                            ..Default::default()
                        }));
                        paint(std::mem::replace(&mut path, next), color, window);
                        color = wanted;
                    }
                    let x = side + f32::from(glyph.position.x) - from
                        + spacing * (count - first) as f32;
                    let y = top + tall * row as f32 + base + f32::from(glyph.position.y);
                    let origin = bounds.origin + point(px(x), px(y));
                    count += 1;
                    let Some(up) = typing.map_or(Some(0.), |(typing, text)| {
                        typing.letter(text, before + glyph.index)
                    }) else {
                        continue;
                    };
                    let origin = origin - point(px(0.), px(up * text_size));
                    if let (Some(face), false) = (face, glyph.is_emoji) {
                        let scale = text_size / f32::from(face.units_per_em());
                        let mut shape = Shape {
                            path: &mut path,
                            pen: Pen { from: origin, lies },
                            scale,
                        };
                        face.outline_glyph(GlyphId(glyph.id.0 as u16), &mut shape);
                        continue;
                    }
                    // A letter that doesn't load is a gap, not a reason to stop.
                    let place = lies.apply(origin);
                    let _ = if glyph.is_emoji {
                        window.paint_emoji(place, shapes.font_id, glyph.id, shaped.font_size)
                    } else {
                        window.paint_glyph(
                            place,
                            shapes.font_id,
                            glyph.id,
                            shaped.font_size,
                            wanted,
                        )
                    };
                }
                paint(path, color, window);
            }
            top += tall * rows.len() as f32;
            before += shaped.len + 1;
        }
    }
}

impl Element for Letters {
    type RequestLayoutState = ();
    type PrepaintState = ();

    fn id(&self) -> Option<ElementId> {
        None
    }

    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> {
        None
    }

    fn request_layout(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, ()) {
        self.text.request_layout(id, inspector, window, cx)
    }

    fn prepaint(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        state: &mut (),
        window: &mut Window,
        cx: &mut App,
    ) {
        self.text.prepaint(id, inspector, bounds, state, window, cx);
    }

    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut (),
        _: &mut (),
        window: &mut Window,
        cx: &mut App,
    ) {
        let text = self.text.layout().text();
        let typing = self
            .typing
            .as_ref()
            .filter(|typing| !cx.reduce_motion() && !typing.done(&text));
        if typing.is_some() {
            window.request_animation_frame();
        }
        self.paint_letters(window, typing.map(|typing| (typing, text.as_str())));
    }
}
