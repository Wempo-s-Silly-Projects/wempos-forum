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

mod sides;

use std::cell::RefCell;
use std::collections::HashMap;
use std::ops::Range;
use std::rc::Rc;

use gpui::{
    accesskit::Role, canvas, div, img, point, prelude::*, px, relative, rgba, AnyElement, App,
    BoxShadow, Context, Div, FontStyle, FontWeight, HighlightStyle, Hsla, ImageSource,
    InteractiveElement, InteractiveText, ObjectFit, ScrollHandle, SharedString, Stateful,
    StrikethroughStyle, StyleRefinement, StyledText, TextAlign, UnderlineStyle, Window,
};
use web_to_native::{style_of, Rule, Style, Value};

/// Gets what a click should do, by name, with its values.
pub type OnAct = Rc<dyn Fn(&str, &[Value], &mut Window, &mut App)>;

/// The picture behind an address, or None while it isn't here (yet).
pub type Pictures = Rc<dyn Fn(&str) -> Option<ImageSource>>;

#[derive(Clone)]
pub struct Screen {
    pub styles: &'static [Rule],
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
    pub on_act: OnAct,
}

/// A piece by its `id`, at the top of the part that scrolls or in its middle.
#[derive(Clone)]
pub struct Show {
    pub id: String,
    pub middle: bool,
}

/// What a piece takes over from the ones around it.
#[derive(Clone, Default)]
struct Around {
    /// The part that scrolls it.
    scroll: Option<ScrollHandle>,
    text_align: Option<&'static str>,
    clamp: Option<f32>,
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

fn run(calls: &Value, on_act: &OnAct, window: &mut Window, cx: &mut App) {
    for call in calls.items() {
        if let Some(name) = call.field("do").as_text() {
            on_act(name, call.field("with").items(), window, cx);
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
    fn style(&self, piece: &Value) -> Style {
        let props = piece.field("props");
        let classes = props.field("class");
        let mut style = classes
            .as_text()
            .map_or(Style::NONE, |classes| style_of(classes, self.styles));
        // `style: { ... }` is for what only the data knows: one color of its own.
        let own = props.field("style");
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

    /// `place` is where this piece sits in the tree. GPUI uses it to keep a
    /// list scrolled where it was when the screen is drawn again.
    pub fn draw(&self, piece: &Value, place: &str) -> AnyElement {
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
        let style = self.style(piece);
        let tag = piece.field("tag");
        let around = Around {
            text_align: style.text_align.or(around.text_align),
            clamp: style.clamp.or(around.clamp),
            scroll: around.scroll,
        };
        if tag.as_text() == Some("img") {
            return self.picture(&props, &style);
        }
        if style.flow == Some(true) {
            let mut made = div();
            self.dress(made.style(), &style);
            return made
                .child(self.words(piece, place, around))
                .into_any_element();
        }
        let marker = self.marker(&props, &around);
        let handle = (style.scroll == Some(true)).then(|| {
            let mut places = self.scroll.borrow_mut();
            places.entry(place.to_owned()).or_default().clone()
        });
        let around = Around {
            scroll: handle.clone().or(around.scroll),
            ..around
        };
        let children: Vec<AnyElement> = piece
            .field("children")
            .items()
            .iter()
            .enumerate()
            .map(|(index, child)| self.piece(child, &format!("{place}.{index}"), around.clone()))
            .collect();

        let mut made = div().id(SharedString::from(place.to_owned()));
        self.dress(made.style(), &style);
        if style.floats == Some(true) {
            // What lies on top gets the clicks, not what's under it.
            made = made.occlude();
        }
        if let Some(handle) = &handle {
            made = made.overflow_y_scroll().track_scroll(handle);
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
            made = self.pressable(made, calls, props.field("disabled").truthy());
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
        made.children(marker).children(children).into_any_element()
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
                    let space = if show.middle { room / 2. } else { px(0.) };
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

    fn pressable(&self, piece: Stateful<Div>, calls: Value, disabled: bool) -> Stateful<Div> {
        let piece = piece.role(Role::Button);
        if disabled {
            return piece.opacity(0.6);
        }
        let on_act = self.on_act.clone();
        piece
            .cursor_pointer()
            .tab_index(0)
            .hover(|look| look.opacity(0.85))
            .focus_visible(|look| look.opacity(0.7))
            .on_click(move |_, window, cx| run(&calls, &on_act, window, cx))
    }

    /// A picture fills its box; what sticks out is cut off, or with
    /// `data-fit: "whole"` it stays whole.
    fn picture(&self, props: &Value, style: &Style) -> AnyElement {
        let source = props
            .field("src")
            .as_text()
            .and_then(|address| (self.pictures)(address));
        let Some(source) = source else {
            let mut empty = div();
            self.dress(empty.style(), style);
            return empty.into_any_element();
        };
        let whole = props.field("data-fit").as_text() == Some("whole");
        let mut made = img(source).object_fit(if whole {
            ObjectFit::ScaleDown
        } else {
            ObjectFit::Cover
        });
        self.dress(made.style(), style);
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
            return self.line(words, place);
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
                let word = !words.text[piece.clone()].trim_end().contains(' ');
                div()
                    .max_w_full()
                    .when(word, |piece| piece.whitespace_nowrap())
                    .child(self.line(words.part(piece, mark), &format!("{place}.{row}.{index}")))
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

    fn line(&self, words: Words, place: &str) -> AnyElement {
        let text = StyledText::new(words.text)
            .with_highlights(words.looks)
            .with_font_family_overrides(words.fonts);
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
                    run(calls, &on_act, window, cx);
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
            let style = self.style(child);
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

    /// The same meaning as in CSS. A piece without `display: flex` stacks its
    /// children, like a block.
    fn dress(&self, look: &mut StyleRefinement, style: &Style) {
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
            clip => |look: Look, yes| if yes { look.overflow_hidden() } else { look },
            floats => |look: Look, yes| if yes { look.absolute() } else { look },
            top => |look: Look, size| look.top(px(size)),
            right => |look: Look, size| look.right(px(size)),
            bottom => |look: Look, size| look.bottom(px(size)),
            left => |look: Look, size| look.left(px(size)),
            opacity => |look: Look, share| look.opacity(share),
            grow => |look: Look, grow| look.flex_grow(grow).flex_shrink_1().flex_basis(px(0.)).min_w(px(0.)),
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
            background => |look: Look, color| look.bg(self.color(color)),
            color => |look: Look, color| look.text_color(self.color(color)),
            border_color => |look: Look, color| look.border_color(self.color(color)),
            border_width => |look: Look, size| look.border(px(size)),
            radius_top_left => |look: Look, size| look.rounded_tl(px(size)),
            radius_top_right => |look: Look, size| look.rounded_tr(px(size)),
            radius_bottom_right => |look: Look, size| look.rounded_br(px(size)),
            radius_bottom_left => |look: Look, size| look.rounded_bl(px(size)),
            shadow_color => |look: Look, color| look.shadow(vec![BoxShadow {
                color: self.color(color),
                offset: point(px(style.shadow_x.unwrap_or(0.)), px(style.shadow_y.unwrap_or(0.))),
                blur_radius: px(0.),
                spread_radius: px(0.),
                inset: false,
            }]),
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

fn percent(text: &str) -> Option<f32> {
    let share: f32 = text.strip_suffix('%')?.parse().ok()?;
    Some((share / 100.).clamp(0., 1.))
}
