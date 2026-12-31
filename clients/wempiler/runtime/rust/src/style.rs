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

use crate::Value;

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

/// The rules as this reader wants them: `strong` are the colors with more contrast, by the place of
/// their rule (None: the usual ones), and `look` is `{ scale, square, rules: [{ class, lineHeight, letterSpacing }] }`.
/// Its own rules come last, so they win. What isn't there stays as it is.
pub fn fitted(styles: &[Rule], strong: Option<&[(usize, Style)]>, look: &Value) -> Vec<Rule> {
    let number = |value: Value| match value {
        Value::Number(number) => Some(number as f32),
        _ => None,
    };
    let mut fitted = styles.to_vec();
    for (at, colors) in strong.into_iter().flatten() {
        if let Some(rule) = fitted.get_mut(*at) {
            rule.style = rule.style.with(*colors);
        }
    }
    let scale = number(look.field("scale")).unwrap_or(1.);
    let square = look.field("square").truthy();
    for rule in &mut fitted {
        if square {
            rule.style = rule.style.squared();
        }
        if scale != 1. {
            rule.style = rule.style.scaled(scale);
        }
    }
    let own = look.field("rules");
    fitted.extend(own.items().iter().filter_map(|rule| {
        let class = rule.field("class");
        let known = styles
            .iter()
            .find(|known| class.as_text() == Some(known.class))?;
        Some(Rule {
            class: known.class,
            when: "",
            style: Style {
                line_height: number(rule.field("lineHeight")),
                letter_spacing: number(rule.field("letterSpacing")),
                ..Style::NONE
            },
        })
    }));
    fitted
}

impl Style {
    /// Hand-drawn corners are uneven; pills, circles and even ones stay round.
    fn squared(self) -> Self {
        let corners = [
            self.radius_top_left,
            self.radius_top_right,
            self.radius_bottom_right,
            self.radius_bottom_left,
        ];
        if corners.iter().all(|corner| *corner == corners[0]) {
            return self;
        }
        let none = Some(0.);
        Self {
            radius_top_left: none,
            radius_top_right: none,
            radius_bottom_right: none,
            radius_bottom_left: none,
            ..self
        }
    }

    /// Text and the room around it. Lines and shadows stay as thin as they are.
    fn scaled(self, by: f32) -> Self {
        let sized = |size: Option<f32>| size.map(|size| size * by);
        Self {
            gap: sized(self.gap),
            padding_top: sized(self.padding_top),
            padding_right: sized(self.padding_right),
            padding_bottom: sized(self.padding_bottom),
            padding_left: sized(self.padding_left),
            width: sized(self.width),
            height: sized(self.height),
            max_width: sized(self.max_width),
            min_height: sized(self.min_height),
            max_height: sized(self.max_height),
            radius_top_left: sized(self.radius_top_left),
            radius_top_right: sized(self.radius_top_right),
            radius_bottom_right: sized(self.radius_bottom_right),
            radius_bottom_left: sized(self.radius_bottom_left),
            font_size: sized(self.font_size),
            ..self
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule(class: &'static str, style: Style) -> Rule {
        let when = "";
        Rule { class, when, style }
    }

    #[test]
    fn a_reader_gets_the_sizes_corners_and_colors_they_want() {
        let (thin, soft) = (Some(2.), Some(8.));
        let card = Style {
            font_size: Some(16.),
            border_width: thin,
            radius_top_left: soft,
            radius_top_right: Some(9.),
            color: Some((1, 2)),
            ..Style::NONE
        };
        let pill = Style {
            radius_top_left: soft,
            radius_top_right: soft,
            radius_bottom_right: soft,
            radius_bottom_left: soft,
            ..Style::NONE
        };
        let rules = [rule("card", card), rule("pill", pill)];
        let colors = Style {
            color: Some((3, 4)),
            ..Style::NONE
        };
        let look = serde_json::json!({ "scale": 1.25, "square": true,
            "rules": [{ "class": "card", "lineHeight": 2 }, { "class": "nobody", "lineHeight": 9 }] });
        let fitted = fitted(
            &rules,
            Some(&[(0, colors), (7, colors)]),
            &Value::from_json(&look),
        );
        let card = style_of("card", &fitted);
        assert_eq!((card.font_size, card.border_width), (Some(20.), thin));
        assert_eq!(
            (card.radius_top_right, card.color),
            (Some(0.), Some((3, 4)))
        );
        assert_eq!(card.line_height, Some(2.));
        assert_eq!(style_of("pill", &fitted).radius_top_left, Some(10.));
        assert_eq!(fitted.len(), 3);
    }

    #[test]
    fn without_a_wish_nothing_changes() {
        let style = Style {
            gap: Some(3.),
            radius_top_left: Some(1.),
            ..Style::NONE
        };
        let same = fitted(&[rule("a", style)], None, &Value::Null);
        assert_eq!(style_of("a", &same), style);
    }
}
