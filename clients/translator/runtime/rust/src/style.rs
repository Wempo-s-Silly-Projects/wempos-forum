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

/// What a class looks like. Sizes are pixels at normal text size, a color is
/// 0xRRGGBBAA for a light and for a dark screen.
#[derive(Debug, Clone, Copy)]
pub struct Rule {
    pub class: &'static str,
    /// "hover", "active" (it's being pressed) or "focus" (with the keyboard); "" always counts.
    pub when: &'static str,
    pub style: Style,
}

macro_rules! style {
    ($($field:ident: $kind:ty),* $(,)?) => {
        #[derive(Debug, Clone, Copy, PartialEq)]
        pub struct Style { $(pub $field: Option<$kind>,)* }

        impl Style {
            pub const NONE: Style = Style { $($field: None,)* };

            /// This style with `later` on top, like two rules in one CSS file.
            pub fn with(self, later: Style) -> Style {
                Style { $($field: later.$field.or(self.$field),)* }
            }
        }
    };
}

style! {
    row: bool, wrap: bool, scroll: bool, centered: bool, italic: bool, flow: bool, clip: bool,
    gap: f32, padding_top: f32, padding_right: f32, padding_bottom: f32, padding_left: f32,
    width: f32, height: f32, max_width: f32, min_height: f32, max_height: f32,
    grow: f32, align: &'static str, justify: &'static str,
    background: (u32, u32), color: (u32, u32), border_color: (u32, u32), border_width: f32,
    radius_top_left: f32, radius_top_right: f32, radius_bottom_right: f32, radius_bottom_left: f32,
    shadow_x: f32, shadow_y: f32, shadow_color: (u32, u32), opacity: f32,
    font_size: f32, line_height: f32, weight: f32, clamp: f32, text_align: &'static str, font: &'static str, decoration: &'static str,
    floats: bool, top: f32, right: f32, bottom: f32, left: f32,
    tilt: f32, lift: f32, letter_spacing: f32, shadow_blur: f32, dashed: bool, edge: &'static str,
    edge_width: f32, edge_color: (u32, u32), edge_dashed: bool, rule_gap: f32, rule_width: f32, rule_color: (u32, u32),
    dot_gap: f32, dot_size: f32, dot_color: (u32, u32), outline_width: f32, outline_color: (u32, u32), swipe: bool,
}

/// The look of `class="card quiet"`. As in CSS, the order of the rules counts,
/// not the order of the names.
pub fn style_of(classes: &str, rules: &[Rule]) -> Style {
    style_while(classes, rules, &[])
}

/// The same while the mouse is on it or it's being pressed: `now` names what's going on.
pub fn style_while(classes: &str, rules: &[Rule], now: &[&str]) -> Style {
    let names: Vec<&str> = classes.split_whitespace().collect();
    let always = |rule: &&Rule| rule.when.is_empty();
    let counts = |rule: &&Rule| names.contains(&rule.class);
    let first = rules.iter().filter(always);
    // `.button:hover` wins from `.quiet`, wherever they stand, as in CSS.
    let then = rules
        .iter()
        .filter(|rule| !always(rule) && now.contains(&rule.when));
    first
        .chain(then)
        .filter(counts)
        .fold(Style::NONE, |sofar, rule| sofar.with(rule.style))
}
