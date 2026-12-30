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

use std::rc::Rc;

use gpui::{
    accesskit::Role, div, prelude::*, px, rgba, AnyElement, App, Div, FontWeight, Hsla,
    InteractiveElement, SharedString, Stateful, StyleRefinement, TextAlign, Window,
};
use web_to_native::{style_of, Rule, Style, Value};

/// Gets what a click should do, by name, with its values.
pub type OnAct = Rc<dyn Fn(&str, &[Value], &mut Window, &mut App)>;

#[derive(Clone)]
pub struct Screen {
    pub styles: &'static [Rule],
    pub dark: bool,
    pub on_act: OnAct,
}

impl Screen {
    /// `place` is where this piece sits in the tree. GPUI uses it to keep a
    /// list scrolled where it was when the screen is drawn again.
    pub fn draw(&self, piece: &Value, place: &str) -> AnyElement {
        if let Some(text) = piece.as_text() {
            return SharedString::from(text.to_owned()).into_any_element();
        }
        let props = piece.field("props");
        let style = props
            .field("class")
            .as_text()
            .map_or(Style::NONE, |classes| style_of(classes, self.styles));
        let children: Vec<AnyElement> = piece
            .field("children")
            .items()
            .iter()
            .enumerate()
            .map(|(index, child)| self.draw(child, &format!("{place}.{index}")))
            .collect();

        let mut made = div().id(SharedString::from(place.to_owned()));
        self.dress(made.style(), &style);
        if style.scroll == Some(true) {
            made = made.overflow_y_scroll();
        }
        let tag = piece.field("tag");
        made = match tag.as_text() {
            Some("h1") => made.role(Role::Heading).aria_level(1),
            Some("nav") => made.role(Role::Navigation),
            Some("main") => made.role(Role::Main),
            Some("article") => made.role(Role::Article),
            _ => made,
        };
        let calls = piece.field("on").field("click");
        if tag.as_text() == Some("button") || !calls.items().is_empty() {
            made = self.pressable(made, calls, props.field("disabled").truthy());
        }
        made.children(children).into_any_element()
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
            .on_click(move |_, window, cx| {
                for call in calls.items() {
                    if let Some(name) = call.field("do").as_text() {
                        on_act(name, call.field("with").items(), window, cx);
                    }
                }
            })
    }

    fn color(&self, (light, dark): (u32, u32)) -> Hsla {
        rgba(if self.dark { dark } else { light }).into()
    }

    /// The same meaning as in CSS. A piece without `display: flex` stacks its
    /// children, like a block.
    fn dress(&self, look: &mut StyleRefinement, style: &Style) {
        let mut made = std::mem::take(look).flex();
        made = if style.row == Some(true) {
            made.flex_row()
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
            radius => |look: Look, size| look.rounded(px(size)),
            font_size => |look: Look, size| look.text_size(px(size)),
            weight => |look: Look, weight| look.font_weight(FontWeight(weight)),
            // The ellipsis is also what makes GPUI count the line breaks in the text.
            clamp => |look: Look, lines: f32| look.line_clamp(lines as usize).text_ellipsis(),
            text_align => |look: Look, align| look.text_align(match align {
                "center" => TextAlign::Center,
                "end" => TextAlign::Right,
                _ => TextAlign::Left,
            }),
        }
        *look = made;
    }
}
