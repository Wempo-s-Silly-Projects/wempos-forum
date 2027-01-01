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

//! Math: $…$ in a line and $$…$$ on its own, taken apart the way
//! `public/js/text/math.js` does it. What the website asks KaTeX for is drawn
//! here, with KaTeX's own fonts. Whatever can't be drawn stays as it was typed.

use std::collections::HashMap;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::{LazyLock, Mutex, PoisonError};

use ratex_layout::{layout, to_display_list, validate_layout, LayoutOptions};
use ratex_render::{render_to_png, RenderOptions};
use ratex_types::color::Color;
use ratex_types::display_item::{DisplayItem, DisplayList};
use ratex_types::math_style::MathStyle;
use serde_json::{json, Value};

use crate::picture::Picture;
use crate::text::{is_space, tokenize, Kind};

const MAX_MATH: usize = 2000;
/// KaTeX's letters look small next to others, so the website has them larger too.
const EM: f64 = 1.21;
/// How far above the line the middle of a small letter is.
const MIDDLE: f64 = 0.25;
/// The most dots for one rem of the screen.
const MOST_DOTS: u8 = 60;
/// Room around it, for what sticks out of a letter's box.
const EDGE: f64 = 0.08;
/// Sizes that are remembered, so a screen isn't measured each time it's drawn.
const REMEMBERED: usize = 4000;
/// Taller or wider than this, in rem, nobody could read it.
const MOST_HIGH: f64 = 40.0;
const MOST_WIDE: f64 = 150.0;
/// The website stops KaTeX at 10em for a block somebody asks for.
const MOST_BLOCK: f64 = 10.0;
/// What may be on top of each other, as so many times the whole picture.
const MOST_LAYERS: f64 = 8.0;
const MOST_ITEMS: usize = 3000;
/// Big brackets and roots.
const MOST_SHAPES: usize = 200;
const PLACE: &str = "math:";

/// How the reader's screen shows math.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Paper {
    /// The color of the words, as "24364a".
    pub ink: &'static str,
    /// The widest it can be, in rem.
    pub room: f64,
    /// How much larger than usual the words are.
    pub scale: f64,
    /// Dots for one rem: a phone's screen shows more of them.
    pub dots: u8,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Piece<'a> {
    Words(&'a str),
    Math { tex: &'a str, own: bool },
}

fn is_usable(tex: &str) -> bool {
    !tex.trim_matches(is_space).is_empty()
        && tex.encode_utf16().count() <= MAX_MATH
        && !tex.contains("||")
}

/// Where `code` that starts here ends. None: it's a lone `.
fn after_code(text: &str, at: usize) -> Option<usize> {
    let length = text[at + 1..].find('`')?;
    (length > 0).then_some(at + length + 2)
}

/// The $ that closes the one before `from`: no space in front of it and no
/// number behind it. One inside `code` closes nothing.
fn closer(text: &str, from: usize) -> usize {
    let bytes = text.as_bytes();
    let mut at = from;
    while at < bytes.len() {
        match bytes[at] {
            b'`' => at = after_code(text, at).unwrap_or(at + 1),
            b'$' => {
                let before = text[..at].chars().next_back();
                let opens = before.is_none_or(|char| is_space(char) || char == '\\');
                if !opens && !bytes.get(at + 1).is_some_and(u8::is_ascii_digit) {
                    return at;
                }
                at += 1;
            }
            _ => at += 1,
        }
    }
    usize::MAX
}

/// "so $x^2$ is" is words, math and words. "$5 and $10" is only words.
pub fn split(text: &str) -> Vec<Piece<'_>> {
    let bytes = text.as_bytes();
    let mut pieces = Vec::new();
    // The marks can also pair up another way than counting them does. What's
    // hidden without math in it stays hidden.
    let covered: Vec<(usize, usize)> = tokenize(text, false)
        .iter()
        .filter(|token| token.kind == Kind::Spoiler)
        .map(|token| (token.start, token.end))
        .collect();
    let mut covered = covered.into_iter().peekable();
    let (mut from, mut at, mut closes) = (0, 0, 0);
    let mut in_spoiler = false;
    while at < bytes.len() {
        let (tex, own, end) = match bytes[at] {
            b'`' => {
                at = after_code(text, at).unwrap_or(at + 1);
                continue;
            }
            b'|' if bytes.get(at + 1) == Some(&b'|') => {
                in_spoiler = !in_spoiler;
                at += 2;
                continue;
            }
            b'\\' => {
                at += 1 + text[at + 1..].chars().next().map_or(0, char::len_utf8);
                continue;
            }
            b'$' if bytes.get(at + 1) == Some(&b'$') => {
                let end = text[at + 2..].find("$$").map(|length| at + 2 + length);
                match end.filter(|_| !in_spoiler) {
                    Some(end) => (&text[at + 2..end], true, end + 2),
                    None => {
                        at += 2;
                        continue;
                    }
                }
            }
            b'$' => {
                let opens = text[at + 1..]
                    .chars()
                    .next()
                    .is_some_and(|char| !is_space(char));
                if !opens || in_spoiler {
                    at += 1;
                    continue;
                }
                if closes <= at {
                    closes = closer(text, at + 1);
                }
                if closes == usize::MAX || text[at + 1..closes].contains('\n') {
                    at += 1;
                    continue;
                }
                (&text[at + 1..closes], false, closes + 1)
            }
            _ => {
                at += 1;
                continue;
            }
        };
        while covered.next_if(|(_, until)| *until <= at).is_some() {}
        let is_covered = covered.peek().is_some_and(|(start, _)| *start < end);
        if is_covered || !is_usable(tex) {
            at += if own { 2 } else { 1 };
            continue;
        }
        if at > from {
            pieces.push(Piece::Words(&text[from..at]));
        }
        pieces.push(Piece::Math { tex, own });
        from = end;
        at = end;
    }
    if from < text.len() {
        pieces.push(Piece::Words(&text[from..]));
    }
    pieces
}

fn channel(ink: &str, at: usize) -> Option<f32> {
    let value = u8::from_str_radix(ink.get(at..at + 2)?, 16).ok()?;
    Some(f32::from(value) / 255.0)
}

fn color(ink: &str) -> Option<Color> {
    Some(Color {
        r: channel(ink, 0)?,
        g: channel(ink, 2)?,
        b: channel(ink, 4)?,
        a: 1.0,
    })
}

/// Nothing a member types may take the app down with it.
fn careful<T>(work: impl FnOnce() -> Option<T>) -> Option<T> {
    catch_unwind(AssertUnwindSafe(work)).ok().flatten()
}

fn set(tex: &str, own: bool, ink: Color) -> Option<DisplayList> {
    let nodes = ratex_parser::parser::parse(tex).ok()?;
    let options = LayoutOptions {
        style: if own {
            MathStyle::Display
        } else {
            MathStyle::Text
        },
        color: ink,
        ..LayoutOptions::default()
    };
    let mut whole = layout(&nodes, &options);
    validate_layout(&whole).ok()?;
    if !own {
        // The same above and below the middle of the words next to it, so that
        // a row that puts everything on its middle puts it on the line.
        let half = (whole.height - MIDDLE).max(whole.depth + MIDDLE);
        whole.height = half + MIDDLE;
        whole.depth = half - MIDDLE;
    }
    Some(to_display_list(&whole))
}

/// Drawing it takes no longer than drawing a line or two of math does.
fn is_quick(list: &DisplayList) -> bool {
    let mut painted = 0.0;
    let small = list.items.iter().all(|item| {
        let (width, height) = match item {
            DisplayItem::Rect { width, height, .. } => (*width, *height),
            DisplayItem::GlyphPath { scale, .. } => (*scale, *scale),
            DisplayItem::Line { .. } | DisplayItem::Path { .. } => return true,
        };
        painted += width.abs() * height.abs();
        let is_letter = matches!(item, DisplayItem::GlyphPath { .. });
        is_letter || width.min(height) < 0.5 || width.max(height) <= MOST_BLOCK
    });
    let is_shape = |item: &&DisplayItem| matches!(item, DisplayItem::Path { .. });
    let shapes = list.items.iter().filter(is_shape).count();
    let whole = (list.width * (list.height + list.depth)).max(1.0);
    small
        && shapes <= MOST_SHAPES
        && list.items.len() <= MOST_ITEMS
        && painted <= whole * MOST_LAYERS
}

fn paint(list: &DisplayList, dots: u8) -> Option<Vec<u8>> {
    let dots = f32::from(dots);
    let options = RenderOptions {
        font_size: EM as f32 * dots,
        padding: EDGE as f32 * dots,
        background_color: Color {
            a: 0.0,
            ..Color::WHITE
        },
        ..RenderOptions::default()
    };
    render_to_png(list, &options).ok()
}

type Size = Option<(f64, f64)>;

/// How wide and high it is, in rem. None: it can't be drawn.
fn size(tex: &str, own: bool) -> Size {
    static KNOWN: LazyLock<Mutex<HashMap<(String, bool), Size>>> = LazyLock::new(Mutex::default);
    let key = (tex.to_owned(), own);
    let known = || KNOWN.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(size) = known().get(&key) {
        return *size;
    }
    // Only measured: this is asked while a screen is made. `draw` comes later.
    let size = careful(|| {
        let list = set(tex, own, Color::BLACK)?;
        let side = |length: f64| length * EM + 2.0 * EDGE;
        let (width, height) = (side(list.width), side(list.height + list.depth));
        let fits = (0.0..=MOST_WIDE).contains(&width) && (0.0..=MOST_HIGH).contains(&height);
        (fits && is_quick(&list)).then_some((width, height))
    });
    let mut known = known();
    if known.len() >= REMEMBERED {
        known.clear();
    }
    known.insert(key, size);
    size
}

/// The math as a part of a line, with the address of its picture. The address
/// says all that `draw` needs to know.
pub fn part(tex: &str, own: bool, paper: Paper) -> Option<Value> {
    let (width, height) = size(tex, own)?;
    let fits = (paper.room / width).min(paper.scale);
    // No more dots than are shown.
    let dots = (f64::from(paper.dots) * fits)
        .ceil()
        .clamp(4.0, f64::from(MOST_DOTS));
    let marks = if own { "$$" } else { "$" };
    let style = if own { "own" } else { "in" };
    let hex: String = tex.bytes().map(|byte| format!("{byte:02x}")).collect();
    Some(json!({
        "type": "math",
        "text": format!("{marks}{tex}{marks}"),
        "own": own,
        "picture": format!("{PLACE}{style}:{}:{}:{hex}", dots as u8, paper.ink),
        "width": format!("{:.3}rem", width * fits),
        "height": format!("{:.3}rem", height * fits),
    }))
}

pub fn is_math(address: &str) -> bool {
    address.starts_with(PLACE)
}

/// The picture behind an address from `part`. It can take a moment.
pub fn draw(address: &str) -> Option<Picture> {
    let mut said = address.strip_prefix(PLACE)?.splitn(4, ':');
    let own = said.next()? == "own";
    let dots: u8 = said.next()?.parse().ok()?;
    let ink = color(said.next()?)?;
    let hex = said.next()?;
    if hex.len() > MAX_MATH * 8 || dots > MOST_DOTS {
        return None;
    }
    let bytes: Option<Vec<u8>> = (0..hex.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(hex.get(at..at + 2)?, 16).ok())
        .collect();
    let tex = String::from_utf8(bytes?).ok()?;
    let bytes = careful(|| {
        size(&tex, own)?;
        paint(&set(&tex, own, ink)?, dots)
    })?;
    Some(Picture::made("math.png", bytes))
}

/// The lines of a text with math in it, each as words that stay together:
/// `[{ own, words: [[part]] }]`. A picture can't stand between the letters of a
/// paragraph on every kind of screen, so the words wrap around it one by one.
pub fn rows(parts: &[Value]) -> Vec<Value> {
    let mut rows: Vec<(bool, Vec<Vec<Value>>)> = vec![(false, vec![vec![]])];
    for part in parts {
        if part["type"] == "math" && part["own"] == true {
            rows.push((true, vec![vec![part.clone()]]));
            rows.push((false, vec![vec![]]));
            continue;
        }
        let typed = part["type"].as_str().unwrap_or_default();
        let splits = matches!(typed, "text" | "strong" | "em" | "del" | "link" | "code");
        let Some(text) = part["text"].as_str().filter(|_| splits) else {
            add(&mut rows, part.clone());
            continue;
        };
        for (index, line) in text.split('\n').enumerate() {
            if index > 0 {
                rows.push((false, vec![vec![]]));
            }
            for (index, word) in line.split(is_space).enumerate() {
                if index > 0 {
                    rows.last_mut()
                        .into_iter()
                        .for_each(|row| row.1.push(vec![]));
                }
                if !word.is_empty() {
                    let mut one = part.clone();
                    one["text"] = word.into();
                    add(&mut rows, one);
                }
            }
        }
    }
    rows.into_iter()
        .filter_map(|(own, words)| {
            let words: Vec<_> = words.into_iter().filter(|word| !word.is_empty()).collect();
            (!words.is_empty()).then(|| json!({ "own": own, "words": words }))
        })
        .collect()
}

fn add(rows: &mut [(bool, Vec<Vec<Value>>)], part: Value) {
    if let Some(word) = rows.last_mut().and_then(|row| row.1.last_mut()) {
        word.push(part);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::text::{read, Reading};

    const PAPER: Paper = Paper {
        ink: "24364a",
        room: 30.0,
        scale: 1.0,
        dots: 32,
    };

    fn math(text: &str) -> Vec<(&str, bool)> {
        let pieces = split(text).into_iter();
        pieces
            .filter_map(|piece| match piece {
                Piece::Math { tex, own } => Some((tex, own)),
                Piece::Words(_) => None,
            })
            .collect()
    }

    #[test]
    fn it_finds_what_the_website_finds() {
        assert_eq!(math("so $x^2$ is"), [("x^2", false)]);
        assert_eq!(math("$$\na\n$$ and $b$"), [("\na\n", true), ("b", false)]);
        for text in [
            "$5 and $10",
            "$5 and 10$5",
            "`$x$`",
            "\\$x$",
            "||a $x$ b||",
            "$ x$",
            "$x\ny$",
            "$$ $$",
            "$",
            "$$",
            "$a||b$",
            "a `b $c` $",
            "",
        ] {
            assert_eq!(math(text), [], "{text:?}");
            let back: String = split(text)
                .iter()
                .map(|piece| match piece {
                    Piece::Words(words) => *words,
                    Piece::Math { .. } => "?",
                })
                .collect();
            assert_eq!(back, text);
        }
        assert_eq!(math("$a `$` b$"), [("a `$` b", false)]);
        assert_eq!(math("||no|| $é$ ü"), [("é", false)]);
        assert_eq!(math(&format!("${}$", "x".repeat(2001))), []);
    }

    #[test]
    fn it_draws_math_and_leaves_the_rest_alone() {
        for (tex, own) in [("x^2", false), ("\\frac{a}{b}", true), ("\\ce{H2O}", false)] {
            let part = part(tex, own, PAPER).expect(tex);
            let picture = draw(part["picture"].as_str().expect("one")).expect(tex);
            assert!(picture.bytes.starts_with(b"\x89PNG"));
        }
        for tex in [
            "\\frac{a",
            "\\nope",
            "\\rule{9999em}{9999em}",
            "\\rule{50em}{95em}",
            "x}",
        ] {
            assert_eq!(part(tex, true, PAPER), None, "{tex}");
        }
        for address in [
            "math:",
            "math:in:32:24364a:7",
            "math:in:32:é:78",
            "math:in:32:24364a:ffff",
            "math:in:99:24364a:78",
            "own:1",
        ] {
            assert!(draw(address).is_none(), "{address}");
        }
    }

    #[test]
    fn hostile_math_ends_soon() {
        let doubling: String = ('a'..='z')
            .zip('b'..='z')
            .map(|(one, next)| format!("\\def\\{one}{{\\{next}\\{next}}}"))
            .collect();
        for tex in [
            format!("{doubling}\\def\\z{{x}}\\a"),
            "{".repeat(1999),
            "\\sqrt".repeat(300) + "x",
            "\\frac".repeat(300),
            "x^".repeat(900),
            "\\def\\a{\\a\\a}\\a".to_owned(),
            "\\begin{matrix}".repeat(100),
            format!(
                "\\def\\a{{{}}}\\def\\b{{{}}}\\b\\b\\b\\rule{{9em}}{{9em}}",
                "\\rule{9em}{9em}\\kern-9em".repeat(20),
                "\\a".repeat(30)
            ),
        ] {
            let started = std::time::Instant::now();
            size(&tex, true);
            assert!(started.elapsed().as_millis() < 1500, "{}", &tex[..20]);
        }
    }

    #[test]
    fn math_never_uncovers_a_spoiler() {
        let known = [
            "||||secret $x$||",
            "\\||secret $x$||",
            "**`** ||` secret $x$||",
        ];
        let bits = ["||", "`", "$", "$$", "x", "\\", " ", "secret", "**", "\n"];
        let mut seed = 7_u64;
        let made = (0..20_000).map(|_| {
            let mut next = || {
                seed = seed
                    .wrapping_mul(6_364_136_223_846_793_005)
                    .wrapping_add(1_442_695_040_888_963_407);
                (seed >> 33) as usize
            };
            (0..2 + next() % 12)
                .map(|_| bits[next() % bits.len()])
                .collect::<String>()
        });
        for text in known.into_iter().map(str::to_owned).chain(made) {
            let reading = Reading {
                paper: Some(PAPER),
                ..Reading::default()
            };
            let shown = read(&text, reading).to_string().matches("secret").count();
            let plain = read(&text, Reading::default()).to_string();
            // A line with math has its words twice.
            let fewest = plain.matches("secret").count();
            assert!(shown <= fewest * 2, "{text:?}");
        }
    }

    #[test]
    fn something_wide_is_made_to_fit() {
        let wide = part(&"x+".repeat(40), true, PAPER);
        assert_eq!(
            wide.map(|part| part["width"].clone()),
            Some("30.000rem".into())
        );
    }

    #[test]
    fn words_wrap_around_it_one_by_one() {
        let parts = [
            json!({ "type": "text", "text": "so it's (" }),
            json!({ "type": "math", "text": "$x$", "own": false }),
            json!({ "type": "text", "text": "), ok\nand" }),
            json!({ "type": "math", "text": "$$y$$", "own": true }),
        ];
        let rows = rows(&parts);
        let texts: Vec<Vec<String>> = rows
            .iter()
            .map(|row| {
                let words = row["words"].as_array().expect("words").iter();
                words
                    .map(|word| {
                        let parts = word.as_array().expect("parts").iter();
                        parts.filter_map(|part| part["text"].as_str()).collect()
                    })
                    .collect()
            })
            .collect();
        assert_eq!(
            texts,
            [
                vec!["so", "it's", "($x$),", "ok"],
                vec!["and"],
                vec!["$$y$$"]
            ]
        );
        assert_eq!(rows[2]["own"], true);
    }
}
