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

//! A picture of a post to share: who said it on the left, what they said on
//! the right. The same card as `public/js/read/quote-card.js` draws. It's made
//! on this device and sent nowhere.

use std::sync::{LazyLock, Mutex, PoisonError};

use cosmic_text::{
    fontdb::Source, Align, Attrs, Buffer, Color, Family, FontSystem, Metrics, Shaping, SwashCache,
    Weight,
};
use image::imageops::FilterType;
use image::{DynamicImage, ImageFormat, Rgba, RgbaImage};
use unicode_segmentation::UnicodeSegmentation;

use crate::picture::{open, Picture};
use crate::text::mask_spoilers;

const WIDTH: u32 = 1200;
const HEIGHT: u32 = 630;
const MOST_CHARS: usize = 500;
const FACE_WIDTH: u32 = 480;
const FADE_FROM: u32 = 250;
const TEXT: Box = Box {
    x: 540,
    y: 70,
    width: 600,
    height: 370,
};
const BAR: (u32, u32) = (6, 26);
const BIGGEST: u32 = 64;
const SMALLEST: u32 = 24;
const LETTER_SIZE: u32 = 220;
const FONT: &str = "Wempos Forum Text";
const FONTS: [&[u8]; 2] = [
    include_bytes!("../../fonts/text/wempos-forum-text-regular.ttf"),
    include_bytes!("../../fonts/text/wempos-forum-text-bold.ttf"),
];
/// Nobody looks for fonts there by itself.
const ANDROID_FONTS: &str = "/system/fonts";

#[derive(Clone, Copy)]
struct Box {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
}

struct Theme {
    background: [u8; 3],
    text: [u8; 3],
    muted: [u8; 3],
    accent: [u8; 3],
}

const DARK: Theme = Theme {
    background: [0x10, 0x12, 0x18],
    text: [0xf4, 0xf5, 0xf7],
    muted: [0xa3, 0xab, 0xb8],
    accent: [0x8a, 0xb4, 0xff],
};
const LIGHT: Theme = Theme {
    background: [0xf7, 0xf7, 0xf5],
    text: [0x16, 0x18, 0x1d],
    muted: [0x54, 0x5b, 0x68],
    accent: [0x2f, 0x5b, 0xd3],
};

/// What a card is made of.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Quote {
    pub text: String,
    pub username: String,
    pub name: String,
    /// Where the face is, on this forum.
    pub face: Option<String>,
    pub site: String,
    pub light: bool,
}

/// What goes on the card: the member's own lines, without markup, GIFs or
/// uncovered spoilers.
pub fn card_text(body: &str) -> String {
    let masked = without_gifs(&mask_spoilers(body));
    let is_own = |line: &&str| !line.trim_start().starts_with('>');
    let own = masked.lines().filter(is_own);
    let has_own = own.clone().any(|line| !line.trim().is_empty());
    let plain = |line: &str| {
        let line = ["**", "__", "~~", "`"]
            .iter()
            .fold(line.to_owned(), |line, mark| line.replace(mark, ""));
        line.split_whitespace().collect::<Vec<_>>().join(" ")
    };
    let lines: Vec<String> = if has_own {
        own.map(plain).collect()
    } else {
        masked.lines().map(plain).collect()
    };
    let lines: Vec<String> = lines.into_iter().filter(|line| !line.is_empty()).collect();
    let text = lines.join("\n");
    if text.graphemes(true).count() <= MOST_CHARS {
        return text;
    }
    let start: String = text.graphemes(true).take(MOST_CHARS - 1).collect();
    format!("{}\u{2026}", start.trim_end())
}

/// Takes out every "[gif:…]" with an id in it.
pub fn without_gifs(text: &str) -> String {
    const START: &str = "[gif:";
    const ID: usize = 36;
    let mut left = String::new();
    let mut rest = text;
    while let Some(at) = rest.find(START) {
        let after = &rest[at + START.len()..];
        let id = after.split(']').next().unwrap_or_default();
        let is_id = id.len() == ID
            && after.len() > ID
            && id
                .bytes()
                .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f' | b'-'));
        if is_id {
            left.push_str(&rest[..at]);
            rest = &after[ID + 1..];
        } else {
            left.push_str(&rest[..at + START.len()]);
            rest = after;
        }
    }
    left + rest
}

/// Looking through the computer's fonts takes a moment, so that's done once.
struct Pen {
    fonts: FontSystem,
    cache: SwashCache,
}

static PEN: LazyLock<Mutex<Pen>> = LazyLock::new(|| {
    let ours = FONTS.map(|font| Source::Binary(std::sync::Arc::new(font)));
    let mut fonts = FontSystem::new_with_fonts(ours);
    if cfg!(target_os = "android") {
        fonts.db_mut().load_fonts_dir(ANDROID_FONTS);
    }
    Mutex::new(Pen {
        fonts,
        cache: SwashCache::new(),
    })
});

#[derive(Clone, Copy)]
struct Look {
    size: u32,
    line: u32,
    weight: Weight,
    color: [u8; 3],
    align: Option<Align>,
}

impl Pen {
    fn lay_out(&mut self, text: &str, width: Option<u32>, look: Look) -> Buffer {
        let metrics = Metrics::new(look.size as f32, look.line as f32);
        let mut buffer = Buffer::new(&mut self.fonts, metrics);
        buffer.set_size(width.map(|width| width as f32), None);
        let attrs = Attrs::new().family(Family::Name(FONT)).weight(look.weight);
        buffer.set_text(text, &attrs, Shaping::Advanced, look.align);
        buffer.shape_until_scroll(&mut self.fonts, false);
        buffer
    }

    /// The most of the text that fits, with a "…" when that isn't all of it.
    fn cut(
        &mut self,
        text: &str,
        look: Look,
        fits: impl Fn(&Buffer) -> bool,
        width: Option<u32>,
    ) -> Buffer {
        let whole = self.lay_out(text, width, look);
        if fits(&whole) {
            return whole;
        }
        let parts: Vec<&str> = text.graphemes(true).collect();
        let start = |count: usize| format!("{}\u{2026}", parts[..count].concat().trim_end());
        let (mut least, mut most) = (0, parts.len());
        while least + 1 < most {
            let middle = (least + most) / 2;
            if fits(&self.lay_out(&start(middle), width, look)) {
                least = middle;
            } else {
                most = middle;
            }
        }
        self.lay_out(&start(least), width, look)
    }

    /// In the middle of the box, from top to bottom.
    fn write(&mut self, onto: &mut RgbaImage, buffer: &mut Buffer, place: Box, look: Look) {
        let top = place.y as i32 + (place.height as i32 - height(buffer) as i32) / 2;
        let [red, green, blue] = look.color;
        let color = Color::rgb(red, green, blue);
        let left = place.x as i32;
        buffer.draw(
            &mut self.fonts,
            &mut self.cache,
            color,
            |x, y, w, h, color| {
                for (x, y) in (0..h as i32)
                    .flat_map(|down| (0..w as i32).map(move |along| (x + along, y + down)))
                {
                    blend(onto, left + x, top + y, color.as_rgba());
                }
            },
        );
    }

    fn line(&mut self, onto: &mut RgbaImage, text: &str, place: Box, look: Look) {
        // Without an end to the line, so it stays one; then it's as wide as the box.
        let one_line = text.split_whitespace().collect::<Vec<_>>().join(" ");
        let fits = |buffer: &Buffer| widest(buffer) <= place.width as f32;
        let free = Look {
            align: None,
            ..look
        };
        let mut buffer = self.cut(&one_line, free, fits, None);
        let left = match look.align {
            Some(Align::Right) => place.width.saturating_sub(widest(&buffer).ceil() as u32),
            Some(Align::Center) => place.width.saturating_sub(widest(&buffer).ceil() as u32) / 2,
            _ => 0,
        };
        let place = Box {
            x: place.x + left,
            ..place
        };
        self.write(onto, &mut buffer, place, look);
    }
}

fn height(buffer: &Buffer) -> f32 {
    buffer.layout_runs().map(|run| run.line_height).sum()
}

fn widest(buffer: &Buffer) -> f32 {
    buffer
        .layout_runs()
        .map(|run| run.line_w)
        .fold(0., f32::max)
}

fn blend(onto: &mut RgbaImage, x: i32, y: i32, [red, green, blue, alpha]: [u8; 4]) {
    let (Ok(x), Ok(y)) = (u32::try_from(x), u32::try_from(y)) else {
        return;
    };
    if let Some(Rgba(under)) = onto.get_pixel_mut_checked(x, y) {
        for (under, over) in under.iter_mut().zip([red, green, blue]) {
            let (old, new, share) = (u32::from(*under), u32::from(over), u32::from(alpha));
            *under = ((old * (255 - share) + new * share + 127) / 255) as u8;
        }
    }
}

fn fill(onto: &mut RgbaImage, place: Box, [red, green, blue]: [u8; 3]) {
    for y in place.y..place.y + place.height {
        for x in place.x..place.x + place.width {
            onto.put_pixel(x, y, Rgba([red, green, blue, 255]));
        }
    }
}

/// The colour of a member without a picture: always the same for a name.
fn color_of(name: &str) -> [u8; 3] {
    const SATURATION: f64 = 0.42;
    const LIGHTNESS: f64 = 0.38;
    let hue = name
        .chars()
        .fold(7, |sum, letter| (sum * 31 + letter as u32) % 360);
    let part = |offset: f64| {
        let place = (offset + f64::from(hue) / 30.) % 12.;
        let reach = SATURATION * LIGHTNESS;
        let share = LIGHTNESS - reach * (place - 3.).min(9. - place).clamp(-1., 1.);
        (share * 255.).round() as u8
    };
    [part(0.), part(8.), part(4.)]
}

/// The part in the middle that has the shape of the card's side. Cut off first:
/// a picture that's only a thin line would grow to gigabytes.
fn middle(face: &DynamicImage) -> DynamicImage {
    let (width, height) = (face.width(), face.height());
    let part = |length: u32, side: u32, other: u32| {
        let fits = u64::from(length) * u64::from(side) / u64::from(other);
        u32::try_from(fits).unwrap_or(u32::MAX).max(1)
    };
    let wide = width.min(part(height, FACE_WIDTH, HEIGHT));
    let high = height.min(part(width, HEIGHT, FACE_WIDTH));
    face.crop_imm((width - wide) / 2, (height - high) / 2, wide, high)
}

/// The picture of the post's writer, or the first letter of their name.
fn draw_face(pen: &mut Pen, onto: &mut RgbaImage, quote: &Quote, face: Option<&[u8]>) {
    let face = face.and_then(|bytes| open(bytes)?.decode().ok());
    if let Some(face) = face {
        let face = middle(&face).resize_exact(FACE_WIDTH, HEIGHT, FilterType::CatmullRom);
        for (x, y, Rgba(color)) in face.to_rgba8().enumerate_pixels() {
            blend(onto, x as i32, y as i32, *color);
        }
        return;
    }
    let place = Box {
        x: 0,
        y: 0,
        width: FACE_WIDTH,
        height: HEIGHT,
    };
    fill(onto, place, color_of(&quote.username));
    let letter = quote.username.graphemes(true).next().unwrap_or("?");
    let look = Look {
        size: LETTER_SIZE,
        line: LETTER_SIZE,
        weight: Weight::BOLD,
        color: [255; 3],
        align: Some(Align::Center),
    };
    pen.line(onto, &letter.to_uppercase(), place, look);
}

/// The card as a PNG. `face` is what's at `Quote::face`.
pub fn draw(quote: &Quote, face: Option<&[u8]>) -> Option<Picture> {
    // A card that failed halfway left nothing in it that's wrong.
    let mut pen = PEN.lock().unwrap_or_else(PoisonError::into_inner);
    let theme = if quote.light { LIGHT } else { DARK };
    let [red, green, blue] = theme.background;
    let mut card = RgbaImage::from_pixel(WIDTH, HEIGHT, Rgba([red, green, blue, 255]));
    draw_face(&mut pen, &mut card, quote, face);
    for x in FADE_FROM..FACE_WIDTH {
        let share = (x - FADE_FROM) * 255 / (FACE_WIDTH - FADE_FROM);
        for y in 0..HEIGHT {
            blend(
                &mut card,
                x as i32,
                y as i32,
                [red, green, blue, share as u8],
            );
        }
    }

    let mut look = Look {
        size: BIGGEST,
        line: 0,
        weight: Weight::BOLD,
        color: theme.text,
        align: None,
    };
    let fits = |buffer: &Buffer| height(buffer) <= TEXT.height as f32;
    let mut size = BIGGEST;
    // As big as fits; the smallest size is cut off.
    let (mut text, rtl) = loop {
        look = Look {
            size,
            line: (size as f32 * 1.3).round() as u32,
            ..look
        };
        let buffer = pen.lay_out(&quote.text, Some(TEXT.width), look);
        let rtl = buffer.is_rtl(0).unwrap_or(false);
        look.align = Some(if rtl { Align::Right } else { Align::Left });
        if fits(&buffer) || size == SMALLEST {
            break (pen.cut(&quote.text, look, fits, Some(TEXT.width)), rtl);
        }
        size -= 2;
    };
    let (bar, gap) = BAR;
    let bar = Box {
        x: if rtl {
            TEXT.x + TEXT.width + gap - bar
        } else {
            TEXT.x - gap
        },
        width: bar,
        ..TEXT
    };
    fill(&mut card, bar, theme.accent);
    pen.write(&mut card, &mut text, TEXT, look);

    let (start, end) = if rtl {
        (Align::Right, Align::Left)
    } else {
        (Align::Left, Align::Right)
    };
    let lines = [
        (
            format!("\u{2014} {}", quote.name),
            462,
            52,
            34,
            Weight::BOLD,
            theme.text,
            start,
        ),
        (
            format!("@{}", quote.username),
            516,
            36,
            26,
            Weight::NORMAL,
            theme.muted,
            start,
        ),
        (
            quote.site.clone(),
            574,
            30,
            22,
            Weight::BOLD,
            theme.muted,
            end,
        ),
    ];
    for (text, y, height, size, weight, color, align) in lines {
        let look = Look {
            size,
            line: height,
            weight,
            color,
            align: Some(align),
        };
        pen.line(&mut card, &text, Box { y, height, ..TEXT }, look);
    }
    let mut made = std::io::Cursor::new(Vec::new());
    let card = DynamicImage::ImageRgba8(card).to_rgb8();
    card.write_to(&mut made, ImageFormat::Png).ok()?;
    Some(Picture::made(
        &file_name(&quote.username),
        made.into_inner(),
    ))
}

fn file_name(username: &str) -> String {
    let letter = |letter: char| {
        let stays = letter.is_ascii_alphanumeric() || matches!(letter, '_' | '-');
        if stays {
            letter
        } else {
            '_'
        }
    };
    format!(
        "quote-{}.png",
        username.chars().map(letter).collect::<String>()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn quote(text: &str) -> Quote {
        Quote {
            text: text.into(),
            username: "moss".into(),
            name: "Moss".into(),
            face: None,
            site: "Frogs".into(),
            light: false,
        }
    }

    fn drawn(quote: &Quote, face: Option<&[u8]>) -> RgbaImage {
        let made = draw(quote, face).expect("a card");
        assert_eq!(made.name, "quote-moss.png");
        let card = image::load_from_memory(&made.bytes)
            .expect("a PNG")
            .to_rgba8();
        assert_eq!(card.dimensions(), (WIDTH, HEIGHT));
        card
    }

    /// How much isn't the background, in the part where the text is.
    fn ink(card: &RgbaImage, from: u32, to: u32) -> usize {
        let Rgba(under) = *card.get_pixel(WIDTH - 1, 0);
        let area = card.enumerate_pixels().filter(|(x, y, _)| {
            (from..to).contains(x) && (TEXT.y..TEXT.y + TEXT.height).contains(y)
        });
        area.filter(|(_, _, Rgba(color))| *color != under).count()
    }

    #[test]
    fn only_their_own_plain_words() {
        let gif = "[gif:0b1c2d3e-0000-4000-8000-0123456789ab]";
        let body = format!("> an old one\n**so**  much `soup`\n\n{gif}\n~~no~~ [gif:soup]");
        assert_eq!(card_text(&body), "so much soup\nno [gif:soup]");
        assert_eq!(card_text("> only a quote"), "> only a quote");
        assert!(!card_text("||the frog did it||").contains("frog"));
        let long = card_text(&"é🐸".repeat(400));
        assert_eq!(long.graphemes(true).count(), MOST_CHARS);
        assert!(long.ends_with('\u{2026}'));
    }

    #[test]
    fn short_and_long_and_the_other_way_round() {
        let short = drawn(&quote("soup"), None);
        assert!(ink(&short, TEXT.x, TEXT.x + TEXT.width) > 500);
        let long = drawn(&quote(&"so much soup today, and more\n".repeat(30)), None);
        assert!(ink(&long, TEXT.x, TEXT.x + TEXT.width) > 5000);
        // Nothing runs out of the box into the name below it, or past the side.
        let below = |card: &RgbaImage| {
            (TEXT.x..WIDTH)
                .all(|x| (442..460).all(|y| card.get_pixel(x, y) == card.get_pixel(WIDTH - 1, 0)))
        };
        assert!(below(&short) && below(&long));
        assert_eq!(ink(&long, TEXT.x + TEXT.width + 2, WIDTH), 0);
        let hebrew = drawn(&quote("שלום"), None);
        assert!(
            ink(&hebrew, TEXT.x + TEXT.width + 2, WIDTH) > 0,
            "the bar is on the right"
        );
    }

    #[test]
    fn a_face_that_is_only_a_line_stays_small() {
        for (width, height) in [(1, 20_000), (20_000, 1), (1, 1), (480, 630)] {
            let part = middle(&DynamicImage::new_rgb8(width, height));
            assert!(part.width() >= 1 && part.height() >= 1);
            assert!(part.width() <= width && part.height() <= height);
            // Not much longer than the side of the card is.
            assert!(part.height() <= part.width() * 2 && part.width() <= part.height());
        }
    }

    #[test]
    fn a_face_goes_on_it_and_a_broken_one_is_a_letter() {
        let mut face = std::io::Cursor::new(Vec::new());
        let red = RgbaImage::from_pixel(8, 8, Rgba([200, 10, 10, 255]));
        red.write_to(&mut face, ImageFormat::Png).expect("a PNG");
        let card = drawn(&quote("soup"), Some(face.get_ref()));
        assert_eq!(card.get_pixel(5, 5), &Rgba([200, 10, 10, 255]));
        let [red, green, blue] = color_of("moss");
        for face in [None, Some(&b"not a picture at all"[..])] {
            let card = drawn(&quote("soup"), face);
            assert_eq!(card.get_pixel(5, 5), &Rgba([red, green, blue, 255]));
        }
        assert!(
            draw(&quote(""), None).is_some(),
            "nothing to say is no trouble"
        );
    }
}
