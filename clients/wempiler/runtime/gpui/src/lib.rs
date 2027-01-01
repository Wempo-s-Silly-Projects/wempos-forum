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

//! Draws a translated screen with GPUI. Every piece becomes a real GPUI
//! element with the look its classes give it; there is no web page anywhere.

mod falling;
mod moving;
mod sides;
mod text_box;
mod turned;
mod typing;

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::rc::Rc;
use std::time::Duration;

use gpui::{
    accesskit::Role, anchored, canvas, deferred, div, ease_out_quint, img, point, prelude::*, px,
    relative, rgba, Animation, AnimationExt, AnyElement, App, BoxShadow, Context, Corners, Div,
    FontStyle, FontWeight, HighlightStyle, Hsla, ImageSource, InteractiveElement, InteractiveText,
    MouseButton, Pixels, Point, ScrollHandle, SharedString, Stateful, StrikethroughStyle,
    StyleRefinement, StyledText, TextAlign, UnderlineStyle, Window,
};
use wempiler::{style_while, Rule, Style, Value};

use moving::Moving;
use text_box::TextBoxPiece;
pub use text_box::{forget_passwords, TextBox, TextBoxes};
pub use turned::Face;
use turned::{Letters, Sheet, Turn};
pub use typing::Entered;
use typing::Typing;

/// A piece of text with fewer letters mostly fits on a line of its own.
const MAY_BREAK: usize = 40;

/// How long a sheet takes to come up.
const RISE: Duration = Duration::from_millis(280);

/// Once when the app starts: the keys that work in a text box.
pub fn init(cx: &mut App) {
    gpui_base::init(cx);
}

/// Gets what a click should do, by name, with its values.
pub type OnAct = Rc<dyn Fn(&str, &[Value], &mut Window, &mut App)>;

/// The picture behind an address, or None while it isn't here (yet).
pub type Pictures = Rc<dyn Fn(&str) -> Option<ImageSource>>;

#[derive(Clone)]
pub struct Screen {
    pub styles: Rc<[Rule]>,
    pub dark: bool,
    /// Arabic or Hebrew: everything starts on the right.
    pub right_to_left: bool,
    /// The font for `font-family: monospace`; every computer has another one.
    pub mono: SharedString,
    pub pictures: Pictures,
    /// Where each scrolling part is, by its place. An empty map is the top.
    pub scroll: Rc<RefCell<HashMap<String, ScrollHandle>>>,
    /// The piece to bring into the window, once. It goes back to None then.
    pub show: Rc<RefCell<Option<Show>>>,
    /// What's being typed, kept while the screen is drawn again.
    pub boxes: TextBoxes,
    /// The app's own fonts, for letters that don't stand straight.
    pub faces: Rc<Vec<Face>>,
    /// Which button the mouse is on, kept while the screen is drawn again.
    pub touched: Rc<RefCell<Touched>>,
    /// Which texts are typing themselves, kept while the screen is drawn again.
    pub entered: Rc<RefCell<Entered>>,
    pub on_act: OnAct,
}

/// The places of the buttons under the mouse and of the one being pressed.
#[derive(Default)]
pub struct Touched {
    /// A button and the card it's on can both have the mouse on them.
    over: HashSet<String>,
    down: Option<String>,
    /// Where the last click was.
    at: Point<Pixels>,
}

/// A piece by its `id`.
#[derive(Clone)]
pub struct Show {
    pub id: String,
    pub spot: Spot,
}

/// Where a piece goes that comes into the window.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Spot {
    Top,
    Middle,
    /// It only moves as far as it takes to see all of it.
    Near,
}

/// What a piece takes over from the ones around it.
#[derive(Clone, Default)]
struct Around {
    /// The part that scrolls it.
    scroll: Option<ScrollHandle>,
    text_align: Option<&'static str>,
    clamp: Option<f32>,
    letter_spacing: Option<f32>,
    /// How the crooked piece around it lies.
    turn: Option<Turn>,
    typing: Option<Typing>,
    /// It's in a row that is pushed along, so it keeps its size.
    swiped: bool,
}

/// A text that is being put together out of a piece's words and spans.
#[derive(Default)]
struct Words {
    text: String,
    looks: Vec<(Range<usize>, HighlightStyle)>,
    fonts: Vec<(Range<usize>, SharedString)>,
    clicks: Vec<(Range<usize>, Value)>,
}

impl Words {
    /// A part of the text with what belongs to it, behind `mark`.
    fn part(&self, part: &Range<usize>, mark: &str) -> Words {
        let inside = |range: &Range<usize>| {
            let (start, end) = (range.start.max(part.start), range.end.min(part.end));
            (start < end).then(|| start - part.start + mark.len()..end - part.start + mark.len())
        };
        Words {
            text: format!("{mark}{}", &self.text[part.clone()]),
            looks: self
                .looks
                .iter()
                .filter_map(|(range, look)| Some((inside(range)?, *look)))
                .collect(),
            fonts: self
                .fonts
                .iter()
                .filter_map(|(range, font)| Some((inside(range)?, font.clone())))
                .collect(),
            clicks: self
                .clicks
                .iter()
                .filter_map(|(range, calls)| Some((inside(range)?, calls.clone())))
                .collect(),
        }
    }
}

/// `typed` is what's in a text box, and the part before the cursor when that
/// changed. It goes along behind the call's own values.
fn run(calls: &Value, typed: Vec<Value>, on_act: &OnAct, window: &mut Window, cx: &mut App) {
    for call in calls.items() {
        if let Some(name) = call.field("do").as_text() {
            let with: Vec<Value> = call
                .field("with")
                .items()
                .iter()
                .cloned()
                .chain(typed.iter().cloned())
                .collect();
            on_act(name, &with, window, cx);
        }
    }
}

/// What a button says when the mouse rests on it.
struct Tip {
    text: SharedString,
    paper: Hsla,
    ink: Hsla,
}

impl Render for Tip {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .px_2()
            .py_1()
            .rounded_md()
            .bg(self.ink)
            .text_color(self.paper)
            .text_size(px(13.))
            .child(self.text.clone())
    }
}

impl Screen {
    fn style(&self, piece: &Value, place: &str) -> Style {
        let props = piece.field("props");
        let classes = props.field("class");
        let mut style = classes.as_text().map_or(Style::NONE, |classes| {
            style_while(classes, &self.styles, &self.now(place))
        });
        // `style: { ... }` is for what only the data knows: a color or a size of its own.
        let own = props.field("style");
        let size = |name: &str| own.field(name).as_text().and_then(rem);
        style.width = size("width").or(style.width);
        style.height = size("height").or(style.height);
        let color = |name: &str| own.field(name).as_text().and_then(hex);
        style.background = color("background").or(style.background);
        style.color = color("color").or(style.color);
        style.border_color = color("borderColor").or(style.border_color);
        if self.right_to_left {
            mirrored(style)
        } else {
            style
        }
    }

    /// What the mouse is doing with the piece at this place.
    fn now(&self, place: &str) -> Vec<&'static str> {
        let touched = self.touched.borrow();
        let over = touched.over.contains(place);
        let down = touched.down.as_deref() == Some(place);
        let now = [over.then_some("hover"), (over && down).then_some("active")];
        now.into_iter().flatten().collect()
    }

    /// `place` is where this piece sits in the tree. GPUI uses it to keep a
    /// list scrolled where it was when the screen is drawn again.
    pub fn draw(&self, piece: &Value, place: &str) -> AnyElement {
        self.entered.borrow_mut().next_drawing();
        self.piece(piece, place, Around::default())
    }

    fn piece(&self, piece: &Value, place: &str, around: Around) -> AnyElement {
        if let Some(text) = piece.as_text() {
            let words = Words {
                text: text.to_owned(),
                ..Words::default()
            };
            return self.text(words, place, around);
        }
        let props = piece.field("props");
        // A part that scrolls can say what's in it. Something else in it starts at the top.
        let named = props.field("data-place");
        let place = named.as_text().unwrap_or(place);
        let style = self.style(piece, place);
        let tag = piece.field("tag");
        let swiped = around.swiped;
        let around = Around {
            text_align: style.text_align.or(around.text_align),
            clamp: style.clamp.or(around.clamp),
            letter_spacing: style.letter_spacing.or(around.letter_spacing),
            scroll: around.scroll,
            turn: around.turn,
            typing: around.typing,
            swiped: false,
        };
        let (tilt, lift) = (style.tilt.unwrap_or(0.), style.lift.unwrap_or(0.));
        let outer = around.turn.clone();
        let around = if tilt != 0. || lift != 0. {
            Around {
                turn: Some(Turn::default()),
                ..around
            }
        } else {
            around
        };
        let by_hand = around.turn.is_some();
        if tag.as_text() == Some("img") {
            return self.picture(&props, &style, place);
        }
        if matches!(tag.as_text(), Some("input" | "textarea")) {
            let mut frame = div();
            self.dress(frame.style(), &style, false);
            return TextBoxPiece {
                frame,
                piece: piece.clone(),
                boxes: self.boxes.clone(),
                on_act: self.on_act.clone(),
                right_to_left: self.right_to_left,
            }
            .into_any_element();
        }
        if style.flow == Some(true) {
            let mut made = div();
            self.dress(made.style(), &style, by_hand);
            return made
                .children(self.sheet(&style, outer, &around))
                .child(self.words(piece, place, around))
                .into_any_element();
        }
        let marker = self.marker(&props, &around);
        let handle = (style.scroll == Some(true) || style.swipe == Some(true)).then(|| {
            let mut places = self.scroll.borrow_mut();
            places.entry(place.to_owned()).or_default().clone()
        });
        let around = Around {
            // What `show` looks for is further down or up, never beside.
            scroll: handle
                .clone()
                .filter(|_| style.scroll == Some(true))
                .or(around.scroll),
            swiped: style.swipe == Some(true),
            ..around
        };
        let types = props.field("data-enter").as_text() == Some("type");
        let children: Vec<AnyElement> = piece
            .field("children")
            .items()
            .iter()
            .enumerate()
            .map(|(index, child)| {
                let typing = child
                    .as_text()
                    .filter(|_| types)
                    .map(|text| self.entered.borrow_mut().typing(place, text));
                self.piece(
                    child,
                    &format!("{place}.{index}"),
                    Around {
                        typing,
                        ..around.clone()
                    },
                )
            })
            .collect();

        let mut made = div().id(SharedString::from(place.to_owned()));
        self.dress(made.style(), &style, by_hand);
        let sheet = self.sheet(&style, outer, &around);
        let only_for_the_eye = props.field("data-enter").as_text() == Some("confetti");
        if style.floats == Some(true) && !only_for_the_eye {
            // What lies on top gets the clicks, not what's under it.
            made = made.occlude();
        }
        if let Some(handle) = &handle {
            made = if style.swipe == Some(true) {
                made.overflow_x_scroll()
            } else {
                made.overflow_y_scroll()
            }
            .track_scroll(handle);
        }
        if swiped {
            made = made.flex_none().whitespace_nowrap();
        }
        if let Some(share) = props
            .field("style")
            .field("width")
            .as_text()
            .and_then(percent)
        {
            made = made.w(relative(share));
        }
        made = match tag.as_text() {
            Some("h1") => made.role(Role::Heading).aria_level(1),
            Some("h2") => made.role(Role::Heading).aria_level(2),
            Some("h3") => made.role(Role::Heading).aria_level(3),
            Some("nav") => made.role(Role::Navigation),
            Some("main") => made.role(Role::Main),
            Some("article") => made.role(Role::Article),
            _ => made,
        };
        let calls = piece.field("on").field("click");
        if tag.as_text() == Some("button") || !calls.items().is_empty() {
            // A card you can click is still a card for someone who can't see it.
            if tag.as_text() != Some("article") {
                made = made.role(Role::Button);
            }
            made = self.pressable(
                made,
                calls,
                props.field("disabled").truthy(),
                place,
                &style,
                &props,
            );
        }
        let menu = piece.field("on").field("contextmenu");
        if !menu.items().is_empty() {
            let (on_act, touched) = (self.on_act.clone(), self.touched.clone());
            made = made.on_mouse_down(MouseButton::Right, move |event, window, cx| {
                touched.borrow_mut().at = event.position;
                cx.stop_propagation();
                run(&menu, vec![], &on_act, window, cx);
            });
        }
        if let Some(name) = props.field("aria-label").as_text() {
            made = made.aria_label(name.to_owned());
        }
        if let Some(text) = props.field("title").as_text() {
            let text: SharedString = text.to_owned().into();
            let (paper, ink) = if self.dark {
                (0x1d2836ff, 0xe8e4d8ff)
            } else {
                (0xfffaf0ff, 0x24364aff)
            };
            made = made.tooltip(move |_, cx| {
                cx.new(|_| Tip {
                    text: text.clone(),
                    paper: rgba(paper).into(),
                    ink: rgba(ink).into(),
                })
                .into()
            });
        }
        let enter = props.field("data-enter");
        let kind = enter.as_text().and_then(falling::Kind::named);
        let falling = kind.map(|kind| {
            let bits = self.entered.borrow_mut().falling(place, kind);
            falling::layer(
                bits,
                props.field("data-colors").as_text().unwrap_or_default(),
            )
        });
        let made = made.children(sheet).children(marker).children(children);
        let made = made.children(falling);
        if props.field("data-enter").as_text() == Some("rise") {
            // From below the window up to where it belongs.
            let rise = Animation::new(RISE).with_easing(ease_out_quint());
            let name = SharedString::from(format!("{place}.rise"));
            return made
                .with_animation(name, rise, |made, share| made.bottom(relative(share - 1.)))
                .into_any_element();
        }
        if props.field("data-at").as_text() == Some("mouse") {
            // Beside the mouse, but never outside the window, and on top of everything.
            let at = self.touched.borrow().at;
            let beside = anchored()
                .position(at)
                .snap_to_window_with_margin(px(8.))
                .child(made);
            return deferred(beside).with_priority(1).into_any_element();
        }
        made.into_any_element()
    }

    /// Lies under the piece that `show` wants, to find out where it is.
    fn marker(&self, props: &Value, around: &Around) -> Option<AnyElement> {
        let id = props.field("id");
        let wanted = self.show.borrow().clone();
        let show = wanted.filter(|show| id.as_text() == Some(&show.id))?;
        let handle = around.scroll.clone()?;
        let done = self.show.clone();
        let mark = canvas(
            move |piece, window, _| {
                done.take();
                // Now the scrolling part is still being laid out.
                window.on_next_frame(move |window, _| {
                    let around = handle.bounds();
                    let room = (around.size.height - piece.size.height).max(px(0.));
                    let space = match show.spot {
                        Spot::Top => px(0.),
                        Spot::Middle => room / 2.,
                        Spot::Near => (piece.top() - around.top()).clamp(px(0.), room),
                    };
                    let offset = handle.offset();
                    let lowest = -handle.max_offset().y;
                    let y = offset.y + around.top() + space - piece.top();
                    handle.set_offset(point(offset.x, y.clamp(lowest.min(px(0.)), px(0.))));
                    window.refresh();
                });
            },
            |_, (), _, _| {},
        );
        Some(mark.absolute().size_full().into_any_element())
    }

    /// The part of a piece's look that GPUI can't draw, behind what's in it.
    fn sheet(&self, style: &Style, outer: Option<Turn>, around: &Around) -> Option<AnyElement> {
        let own = style.edge.is_some() || style.rule_color.is_some() || style.dot_color.is_some();
        let turn = around.turn.clone();
        if turn.is_none() && !own {
            return None;
        }
        let color = |shades: Option<(u32, u32)>| shades.map(|shades| self.color(shades));
        let size = |size: Option<f32>| size.unwrap_or(0.);
        let shadow = color(style.shadow_color);
        let sheet = Sheet {
            corners: [
                style.radius_top_left,
                style.radius_top_right,
                style.radius_bottom_right,
                style.radius_bottom_left,
            ]
            .map(size),
            background: color(style.background),
            border: color(style.border_color)
                .map(|color| (size(style.border_width), color, style.dashed == Some(true))),
            shadow: shadow.map(|color| (size(style.shadow_x), size(style.shadow_y), color)),
            edge: style
                .edge
                .zip(color(style.edge_color))
                .map(|(side, color)| {
                    (
                        side,
                        (
                            size(style.edge_width),
                            color,
                            style.edge_dashed == Some(true),
                        ),
                    )
                }),
            rules: color(style.rule_color)
                .map(|color| (size(style.rule_gap), size(style.rule_width), color)),
            dots: color(style.dot_color)
                .map(|color| (size(style.dot_gap), size(style.dot_size), color)),
        };
        let (tilt, lift) = (size(style.tilt), size(style.lift));
        let turns = tilt != 0. || lift != 0.;
        let line = size(style.border_width);
        let side = |name: &str| {
            if style.edge == Some(name) {
                size(style.edge_width)
            } else {
                line
            }
        };
        let (top, right, bottom, left) = (side("top"), side("right"), side("bottom"), side("left"));
        let made = canvas(
            |_, _, _| (),
            move |inside, (), window, cx| {
                // GPUI gives the room inside the border.
                let from = inside.origin - point(px(left), px(top));
                let whole = gpui::size(
                    inside.size.width + px(left + right),
                    inside.size.height + px(top + bottom),
                );
                let bounds = gpui::Bounds::new(from, whole);
                let Some(turn) = &turn else {
                    return sheet.paint_over(bounds, window, cx);
                };
                if turns {
                    turn.set(turned::turned(outer.as_ref(), bounds, tilt, lift));
                }
                sheet.paint(bounds, turn.get(), window, cx);
            },
        );
        Some(
            made.absolute()
                .top_0()
                .left_0()
                .size_full()
                .into_any_element(),
        )
    }

    fn pressable(
        &self,
        piece: Stateful<Div>,
        calls: Value,
        disabled: bool,
        place: &str,
        style: &Style,
        props: &Value,
    ) -> Stateful<Div> {
        if disabled {
            return piece.opacity(0.6);
        }
        let on_act = self.on_act.clone();
        let classes = props.field("class");
        let reacts = |when: &str| {
            let names = classes.as_text().unwrap_or_default();
            self.styles.iter().any(|rule| {
                rule.when == when && names.split_whitespace().any(|name| name == rule.class)
            })
        };
        let piece = if reacts("hover") || reacts("active") {
            self.touchable(piece, place)
        } else {
            piece
        };
        let focused = style_while(
            classes.as_text().unwrap_or_default(),
            &self.styles,
            &["focus"],
        );
        let ring = focused
            .outline_color
            .map(|color| self.color(color))
            .zip(focused.outline_width);
        let shadow = self.shadow(style);
        let touched = self.touched.clone();
        piece
            .cursor_pointer()
            .tab_index(0)
            .focus_visible(move |look| match ring {
                Some((color, width)) => {
                    let ring = BoxShadow {
                        color,
                        offset: point(px(0.), px(0.)),
                        blur_radius: px(0.),
                        spread_radius: px(width),
                        inset: false,
                    };
                    look.shadow(shadow.into_iter().chain([ring]).collect())
                }
                None => look.opacity(0.7),
            })
            .on_click(move |event, window, cx| {
                // A button on a card that is a button itself only does its own thing.
                cx.stop_propagation();
                let mut now = touched.borrow_mut();
                (now.down, now.at) = (None, event.position());
                drop(now);
                run(&calls, vec![], &on_act, window, cx);
            })
    }

    /// Remembers that the mouse is on this piece or presses it, and draws it again.
    fn touchable(&self, piece: Stateful<Div>, place: &str) -> Stateful<Div> {
        let place = place.to_owned();
        let (touched, down, up, out) = (
            self.touched.clone(),
            self.touched.clone(),
            self.touched.clone(),
            self.touched.clone(),
        );
        let pressed = place.clone();
        let release = |touched: &RefCell<Touched>, window: &mut Window| {
            if touched.borrow_mut().down.take().is_some() {
                window.refresh();
            }
        };
        piece
            .on_hover(move |over, window, _| {
                let mut touched = touched.borrow_mut();
                if *over {
                    touched.over.insert(place.clone());
                } else {
                    touched.over.remove(&place);
                }
                window.refresh();
            })
            .on_mouse_down(MouseButton::Left, move |_, window, _| {
                // The button under the mouse hears it before the card around it.
                down.borrow_mut()
                    .down
                    .get_or_insert_with(|| pressed.clone());
                window.refresh();
            })
            .on_mouse_up(MouseButton::Left, move |_, window, _| release(&up, window))
            .on_mouse_up_out(MouseButton::Left, move |_, window, _| release(&out, window))
    }

    /// A picture fills its box; what sticks out is cut off, or with
    /// `data-fit: "whole"` it stays whole. Where nothing may move, one with a
    /// name for it in `data-gif` has a button that plays it.
    fn picture(&self, props: &Value, style: &Style, place: &str) -> AnyElement {
        let source = props
            .field("src")
            .as_text()
            .and_then(|address| (self.pictures)(address));
        let Some(source) = source else {
            let mut empty = div();
            self.dress(empty.style(), style, false);
            return empty.into_any_element();
        };
        let whole = props.field("data-fit").as_text() == Some("whole");
        if let ImageSource::Image(picture) = source {
            let mut look = StyleRefinement::default();
            self.dress(&mut look, style, false);
            let line = style.border_width.unwrap_or(0.);
            let inside = |radius: Option<f32>| px((radius.unwrap_or(0.) - line).max(0.));
            return Moving {
                place: place.to_owned(),
                picture,
                look,
                whole,
                corners: Corners {
                    top_left: inside(style.radius_top_left),
                    top_right: inside(style.radius_top_right),
                    bottom_right: inside(style.radius_bottom_right),
                    bottom_left: inside(style.radius_bottom_left),
                },
                button: props
                    .field("data-gif")
                    .as_text()
                    .map(|name| name.to_owned().into()),
            }
            .into_any_element();
        }
        let mut made = img(source).object_fit(moving::fit(whole));
        self.dress(made.style(), style, false);
        made.into_any_element()
    }

    /// Words and spans as one text, so a line breaks where any text would.
    fn words(&self, piece: &Value, place: &str, around: Around) -> AnyElement {
        let mut words = Words::default();
        self.collect(piece, HighlightStyle::default(), None, &mut words);
        self.text(words, place, around)
    }

    fn text(&self, words: Words, place: &str, around: Around) -> AnyElement {
        if !sides::has_right(&words.text) {
            return self.line(words, place, &around);
        }
        let one = around.clamp == Some(1.);
        let lines = sides::lines(&words.text, self.right_to_left)
            .into_iter()
            .enumerate();
        let lines = lines.map(|(row, line)| {
            let mark = if line.right {
                sides::FROM_THE_RIGHT
            } else {
                ""
            };
            let pieces = line.pieces.iter().enumerate().map(|(index, piece)| {
                let said = &words.text[piece.clone()];
                let word = !said.trim_end().contains(' ');
                // GPUI breaks a line of English wrong when it stands behind the mark. Without it only a
                // bracket at the end of one is on the wrong side.
                let mark = if said.len() < MAY_BREAK || sides::has_right(said) {
                    mark
                } else {
                    ""
                };
                div()
                    .max_w_full()
                    .when(word, |piece| piece.whitespace_nowrap())
                    // GPUI would count the lines of each piece on its own, and cut the wrong end off.
                    .when(!one, |piece| piece.line_clamp(usize::MAX))
                    .child(
                        self.line(
                            words.part(piece, mark),
                            &format!("{place}.{row}.{index}"),
                            // Letters that hang together can't be moved apart.
                            &Around {
                                letter_spacing: None,
                                typing: around
                                    .typing
                                    .map(|typing| typing.part(&words.text, piece.start, mark)),
                                ..around.clone()
                            },
                        ),
                    )
            });
            let mut made = div().flex().min_h(relative(0.));
            made = if one {
                made.overflow_hidden()
            } else {
                made.flex_wrap()
            };
            made = if line.right {
                made.flex_row_reverse()
            } else {
                made.flex_row()
            };
            // Start is the left here, whichever way the row goes.
            made = match around.text_align {
                Some("center") => made.justify_center(),
                side if (side == Some("end")) != self.right_to_left => made.justify_end(),
                _ => made.justify_start(),
            };
            // An empty line is as tall as any other.
            made.when(line.pieces.is_empty(), |made| made.child(" "))
                .children(pieces)
        });
        div().flex().flex_col().children(lines).into_any_element()
    }

    fn line(&self, words: Words, place: &str, around: &Around) -> AnyElement {
        let spacing = around.letter_spacing.unwrap_or(0.);
        let looks = words.looks.clone();
        let text = StyledText::new(words.text)
            .with_highlights(words.looks)
            .with_font_family_overrides(words.fonts);
        if words.clicks.is_empty()
            && (around.turn.is_some() || spacing != 0. || around.typing.is_some())
        {
            let turn = around.turn.clone();
            let letters = Letters {
                text,
                looks,
                turn,
                spacing,
                typing: around.typing,
                faces: self.faces.clone(),
            };
            if spacing >= 0. {
                return letters.into_any_element();
            }
            // GPUI breaks lines as if the letters stood where they always do, so closer letters get a wider
            // box to break in. An average letter is a bit more than half as wide as the text size.
            const LETTER: f32 = 0.55;
            return div()
                .mr(relative(1. - 1. / (1. + spacing / LETTER)))
                .child(letters)
                .into_any_element();
        }
        if words.clicks.is_empty() {
            return text.into_any_element();
        }
        let on_act = self.on_act.clone();
        let layout = text.layout().clone();
        let clicks = words.clicks;
        let ranges = clicks.iter().map(|(range, _)| range.clone()).collect();
        // GPUI's own clicks on a text miss a tap: they only see the finger go up
        // if the screen was drawn since it went down. So its part here is only
        // the hand over a link, and the box around the text hears the click.
        let text = InteractiveText::new(SharedString::from(format!("{place}.words")), text)
            .on_click(ranges, |_, _, _| {});
        div()
            .id(SharedString::from(format!("{place}.clicks")))
            .on_click(move |event, window, cx| {
                let Ok(at) = layout.index_for_position(event.position()) else {
                    return;
                };
                if let Some((_, calls)) = clicks.iter().find(|(range, _)| range.contains(&at)) {
                    cx.stop_propagation();
                    run(calls, vec![], &on_act, window, cx);
                }
            })
            .child(text)
            .into_any_element()
    }

    fn collect(
        &self,
        piece: &Value,
        look: HighlightStyle,
        font: Option<SharedString>,
        words: &mut Words,
    ) {
        for child in piece.field("children").items() {
            let start = words.text.len();
            if let Some(text) = child.as_text() {
                words.text.push_str(text);
                let range = start..words.text.len();
                if !range.is_empty() {
                    words.looks.push((range.clone(), look));
                    if let Some(font) = &font {
                        words.fonts.push((range, font.clone()));
                    }
                }
                continue;
            }
            let style = self.style(child, "");
            let color = style.color.map(|color| self.color(color)).or(look.color);
            let line = match style.decoration {
                Some("underline") => look.underline.or(Some(UnderlineStyle {
                    thickness: px(1.),
                    color,
                    wavy: false,
                })),
                Some("none") => None,
                _ => look.underline,
            };
            let through = match style.decoration {
                Some("through") => Some(StrikethroughStyle {
                    thickness: px(1.),
                    color,
                }),
                _ => look.strikethrough,
            };
            let inner = HighlightStyle {
                color,
                font_weight: style.weight.map(FontWeight).or(look.font_weight),
                font_style: style
                    .italic
                    .map(|yes| {
                        if yes {
                            FontStyle::Italic
                        } else {
                            FontStyle::Normal
                        }
                    })
                    .or(look.font_style),
                background_color: style
                    .background
                    .map(|color| self.color(color))
                    .or(look.background_color),
                underline: line,
                strikethrough: through,
                fade_out: look.fade_out,
            };
            self.collect(
                child,
                inner,
                style.font.map(|name| self.font(name)).or(font.clone()),
                words,
            );
            let calls = child.field("on").field("click");
            if !calls.items().is_empty() && words.text.len() > start {
                words.clicks.push((start..words.text.len(), calls));
            }
        }
    }

    fn font(&self, name: &'static str) -> SharedString {
        if name == "monospace" {
            self.mono.clone()
        } else {
            name.into()
        }
    }

    fn color(&self, (light, dark): (u32, u32)) -> Hsla {
        rgba(if self.dark { dark } else { light }).into()
    }

    fn shadow(&self, style: &Style) -> Option<BoxShadow> {
        Some(BoxShadow {
            color: self.color(style.shadow_color?),
            offset: point(
                px(style.shadow_x.unwrap_or(0.)),
                px(style.shadow_y.unwrap_or(0.)),
            ),
            blur_radius: px(style.shadow_blur.unwrap_or(0.)),
            spread_radius: px(0.),
            inset: false,
        })
    }

    /// The same meaning as in CSS. A piece without `display: flex` stacks its
    /// children, like a block.
    ///
    /// `by_hand` leaves out what a crooked piece paints itself; see turned.rs.
    fn dress(&self, look: &mut StyleRefinement, style: &Style, by_hand: bool) {
        let mut made = std::mem::take(look).flex();
        made = if style.row == Some(true) {
            if self.right_to_left {
                made.flex_row_reverse()
            } else {
                made.flex_row()
            }
        } else {
            made.flex_col()
        };
        macro_rules! set {
            ($($field:ident => $apply:expr),* $(,)?) => {
                $(if let Some(value) = style.$field { made = $apply(made, value); })*
            };
        }
        type Look = StyleRefinement;
        set! {
            wrap => |look: Look, yes| if yes { look.flex_wrap() } else { look },
            // Without min_h a scrolling part would grow past the window instead.
            scroll => |look: Look, yes| if yes { look.min_h(px(0.)) } else { look },
            centered => |look: Look, yes| if yes { look.w_full().mx_auto() } else { look },
            italic => |look: Look, yes| if yes { look.italic() } else { look },
            gap => |look: Look, size| look.gap(px(size)),
            padding_top => |look: Look, size| look.pt(px(size)),
            padding_right => |look: Look, size| look.pr(px(size)),
            padding_bottom => |look: Look, size| look.pb(px(size)),
            padding_left => |look: Look, size| look.pl(px(size)),
            width => |look: Look, size| look.w(px(size)).flex_shrink_0(),
            height => |look: Look, size| look.h(px(size)).flex_shrink_0(),
            max_width => |look: Look, size| look.max_w(px(size)),
            min_height => |look: Look, size| look.min_h(px(size)),
            max_height => |look: Look, size| look.max_h(px(size)),
            swipe => |look: Look, yes| if yes { look.min_w(px(0.)) } else { look },
            clip => |look: Look, yes| if yes { look.overflow_hidden() } else { look },
            floats => |look: Look, yes| if yes { look.absolute() } else { look },
            top => |look: Look, size| look.top(px(size)),
            right => |look: Look, size| look.right(px(size)),
            bottom => |look: Look, size| look.bottom(px(size)),
            left => |look: Look, size| look.left(px(size)),
            opacity => |look: Look, share| look.opacity(share),
            // Smaller than what's in it, or a scrolling part in a row pushes the row past the window.
            grow => |look: Look, grow| look.flex_grow(grow).flex_shrink_1().flex_basis(px(0.)).min_w(px(0.)).min_h(px(style.min_height.unwrap_or(0.))),
            align => |look: Look, align| match align {
                "start" => look.items_start(),
                "center" => look.items_center(),
                "end" => look.items_end(),
                _ => look.items_stretch(),
            },
            justify => |look: Look, justify| match justify {
                "center" => look.justify_center(),
                "end" => look.justify_end(),
                "between" => look.justify_between(),
                _ => look.justify_start(),
            },
            background => |look: Look, color| if by_hand { look } else { look.bg(self.color(color)) },
            color => |look: Look, color| look.text_color(self.color(color)),
            // GPUI draws a border over what's in the piece, so one with a side of its own is painted before that.
            border_color => |look: Look, color| if by_hand || style.edge.is_some() { look } else { look.border_color(self.color(color)) },
            border_width => |look: Look, size| look.border(px(size)),
            dashed => |look: Look, yes| if yes { look.border_dashed() } else { look },
            edge => |look: Look, side| {
                let size = px(style.edge_width.unwrap_or(0.));
                match side {
                    "top" => look.border_t(size),
                    "bottom" => look.border_b(size),
                    "right" => look.border_r(size),
                    _ => look.border_l(size),
                }
            },
            radius_top_left => |look: Look, size| look.rounded_tl(px(size)),
            radius_top_right => |look: Look, size| look.rounded_tr(px(size)),
            radius_bottom_right => |look: Look, size| look.rounded_br(px(size)),
            radius_bottom_left => |look: Look, size| look.rounded_bl(px(size)),
            shadow_color => |look: Look, _| if by_hand { look } else { look.shadow(self.shadow(style).into_iter().collect()) },
            line_height => |look: Look, times| look.line_height(relative(times)),
            font => |look: Look, name| look.font_family(self.font(name)),
            decoration => |look: Look, line| match line {
                "underline" => look.underline(),
                "through" => look.line_through(),
                _ => look,
            },
            font_size => |look: Look, size| look.text_size(px(size)),
            weight => |look: Look, weight| look.font_weight(FontWeight(weight)),
            // The ellipsis is also what makes GPUI count the line breaks in the text.
            clamp => |look: Look, lines: f32| look.line_clamp(lines as usize).text_ellipsis(),
            text_align => |look: Look, align| look.text_align(match align {
                "center" => TextAlign::Center,
                "end" if self.right_to_left => TextAlign::Left,
                "end" => TextAlign::Right,
                _ if self.right_to_left => TextAlign::Right,
                _ => TextAlign::Left,
            }),
        }
        *look = made;
    }
}

/// The same style for a page that starts on the right. Rows turn around in
/// `dress`; a stack only has to change sides.
fn mirrored(style: Style) -> Style {
    let stacked = style.row != Some(true);
    Style {
        padding_left: style.padding_right,
        padding_right: style.padding_left,
        left: style.right,
        right: style.left,
        edge: style.edge.map(|side| match side {
            "left" => "right",
            "right" => "left",
            side => side,
        }),
        radius_top_left: style.radius_top_right,
        radius_top_right: style.radius_top_left,
        radius_bottom_left: style.radius_bottom_right,
        radius_bottom_right: style.radius_bottom_left,
        align: match style.align {
            Some("start") if stacked => Some("end"),
            Some("end") if stacked => Some("start"),
            align => align,
        },
        justify: match style.justify {
            Some("start") if !stacked => Some("end"),
            Some("end") if !stacked => Some("start"),
            justify => justify,
        },
        ..style
    }
}

/// "#7fd0a2" as one color for light and dark.
fn hex(text: &str) -> Option<(u32, u32)> {
    let digits = text.strip_prefix('#').filter(|digits| digits.len() == 6)?;
    let color = u32::from_str_radix(digits, 16).ok()? << 8 | 0xff;
    Some((color, color))
}

/// "1.5rem" in pixels.
fn rem(text: &str) -> Option<f32> {
    let size: f32 = text.strip_suffix("rem")?.parse().ok()?;
    (size.is_finite() && size >= 0.).then_some(size * 16.)
}

fn percent(text: &str) -> Option<f32> {
    let share: f32 = text.strip_suffix('%')?.parse().ok()?;
    Some((share / 100.).clamp(0., 1.))
}
