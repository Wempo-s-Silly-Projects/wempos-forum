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

//! A picture before it leaves the device: what it really is, smaller, and
//! without what the camera wrote in it (where it was taken). The same rules as
//! the website's public/js/core/upload-prep.js. The server checks and cleans
//! again.

use std::fmt;
use std::io::Cursor;
use std::sync::Arc;

use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngDecoder;
use image::codecs::webp::WebPDecoder;
use image::imageops::FilterType;
use image::{DynamicImage, ImageDecoder, ImageEncoder, ImageFormat, ImageReader, Limits};
use sha2::{Digest, Sha256};

pub const MOST_BYTES: usize = 10 * 1024 * 1024;
const MOST_SIDE: u32 = 2560;
/// A member's picture is never shown bigger than this.
const FACE_SIDE: u32 = 512;
/// A photo aims for this, with less and less of its detail.
const AIM: usize = 2 * 1024 * 1024;
const QUALITIES: [u8; 4] = [85, 75, 65, 55];
/// A small file can unfold into a picture that fills a phone's memory.
const MOST_MEMORY: u64 = 256 * 1024 * 1024;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n";
/// What a picture is made of: how it looks, its colors and how it moves. Every
/// other part goes, because nobody knows what's written in it.
const PNG_PARTS: [&[u8]; 16] = [
    b"IHDR", b"PLTE", b"IDAT", b"IEND", b"tRNS", b"gAMA", b"cHRM", b"sRGB", b"iCCP", b"cICP",
    b"sBIT", b"pHYs", b"bKGD", b"acTL", b"fcTL", b"fdAT",
];
const WEBP_PARTS: [&[u8]; 7] = [
    b"VP8 ", b"VP8L", b"VP8X", b"ANIM", b"ANMF", b"ALPH", b"ICCP",
];
/// The start of the one extra in a GIF that's needed: how often it goes round.
const GIF_ROUNDS: [&[u8]; 2] = [b"!\xff\x0bNETSCAPE2.0", b"!\xff\x0bANIMEXTS1.0"];
/// That one with everything it can say; a longer one says something else.
const GIF_ROUNDS_LONG: usize = 25;
/// The two bits in a WebP's head that promise those notes.
const WEBP_HAS_NOTES: u8 = 0b0000_1100;

/// A file somebody picked. It stays on this device.
#[derive(Clone, PartialEq, Eq)]
pub struct Raw {
    pub name: String,
    pub bytes: Arc<[u8]>,
}

/// One that's ready to send, or that the app drew itself.
#[derive(Clone, PartialEq, Eq)]
pub struct Picture {
    pub name: String,
    pub bytes: Arc<[u8]>,
    /// For the screen. The same picture always has the same one, and no other has it.
    pub address: String,
}

impl fmt::Debug for Raw {
    fn fmt(&self, out: &mut fmt::Formatter) -> fmt::Result {
        write!(out, "Raw({:?}, {} bytes)", self.name, self.bytes.len())
    }
}

impl fmt::Debug for Picture {
    fn fmt(&self, out: &mut fmt::Formatter) -> fmt::Result {
        write!(out, "Picture({:?}, {} bytes)", self.name, self.bytes.len())
    }
}

/// What a file really is, by its first bytes: its name doesn't count.
pub fn kind(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        _ if bytes.len() < 12 => None,
        [0xff, 0xd8, 0xff, ..] => Some("image/jpeg"),
        _ if bytes.starts_with(PNG) => Some("image/png"),
        _ if bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP" => Some("image/webp"),
        _ if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") => Some("image/gif"),
        _ => None,
    }
}

fn address(bytes: &[u8]) -> String {
    let hash = Sha256::digest(bytes);
    let name: String = hash[..12]
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    format!("own:{name}")
}

impl Picture {
    pub fn made(name: &str, bytes: Vec<u8>) -> Self {
        Self {
            name: name.to_owned(),
            address: address(&bytes),
            bytes: bytes.into(),
        }
    }
}

impl Raw {
    /// A picture of a member: the middle of it, small enough for the forum.
    /// It's drawn again, so nothing but the picture is left.
    pub fn face(&self) -> Option<Picture> {
        kind(&self.bytes)?;
        let mut decoder = open(&self.bytes)?.into_decoder().ok()?;
        if decoder.total_bytes() > MOST_MEMORY {
            return None;
        }
        let turned = decoder.orientation().ok()?;
        let mut picture = DynamicImage::from_decoder(decoder).ok()?;
        picture.apply_orientation(turned);
        let side = picture.width().min(picture.height());
        let (left, top) = ((picture.width() - side) / 2, (picture.height() - side) / 2);
        let mut square = picture.crop_imm(left, top, side, side);
        if side > FACE_SIDE {
            square = square.resize_exact(FACE_SIDE, FACE_SIDE, FilterType::CatmullRom);
        }
        let mut made = Cursor::new(Vec::new());
        // Only a PNG keeps what's see-through.
        if square.color().has_alpha() {
            square.write_to(&mut made, ImageFormat::Png).ok()?;
        } else {
            let encoder = JpegEncoder::new_with_quality(&mut made, QUALITIES[0]);
            square.to_rgb8().write_with_encoder(encoder).ok()?;
        }
        Some(Picture::made(&self.name, made.into_inner()))
    }

    /// The picture to send. It takes a while, so not where the window is drawn.
    /// None: it can't be read, so nobody knows what else is in it.
    pub fn cleaned(&self) -> Option<Picture> {
        let bytes = match kind(&self.bytes)? {
            "image/jpeg" => smaller_photo(&self.bytes)?,
            "image/png" => {
                let clean = png_without_notes(&self.bytes)?;
                let decoder = PngDecoder::new(Cursor::new(&clean)).ok()?;
                // Drawing it again would stop it.
                let (moves, size) = (decoder.is_apng().ok()?, decoder.dimensions());
                fit(clean, moves, size, ImageFormat::Png)
            }
            "image/webp" => {
                let clean = webp_without_notes(&self.bytes)?;
                let decoder = WebPDecoder::new(Cursor::new(&clean)).ok()?;
                let (moves, size) = (decoder.has_animation(), decoder.dimensions());
                fit(clean, moves, size, ImageFormat::WebP)
            }
            _ => gif_without_notes(&self.bytes)?,
        };
        Some(Picture::made(&self.name, bytes))
    }
}

pub(crate) fn open(bytes: &[u8]) -> Option<ImageReader<Cursor<&[u8]>>> {
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .ok()?;
    let mut limits = Limits::default();
    limits.max_alloc = Some(MOST_MEMORY);
    reader.limits(limits);
    Some(reader)
}

fn shrink(picture: DynamicImage) -> DynamicImage {
    if picture.width().max(picture.height()) <= MOST_SIDE {
        return picture;
    }
    picture.resize(MOST_SIDE, MOST_SIDE, FilterType::CatmullRom)
}

/// A photo drawn again: turned the way it was held, and nothing but the picture
/// and its colors.
fn smaller_photo(bytes: &[u8]) -> Option<Vec<u8>> {
    let mut decoder = open(bytes)?.into_decoder().ok()?;
    // A JPEG only looks at the other limits by itself.
    if decoder.total_bytes() > MOST_MEMORY {
        return None;
    }
    let turned = decoder.orientation().ok()?;
    let colors = decoder.icc_profile().ok().flatten();
    let mut picture = shrink(DynamicImage::from_decoder(decoder).ok()?);
    picture.apply_orientation(turned);
    let picture = DynamicImage::ImageRgb8(picture.into_rgb8());
    let mut made = Vec::new();
    for quality in QUALITIES {
        made.clear();
        let mut encoder = JpegEncoder::new_with_quality(&mut made, quality);
        if let Some(colors) = &colors {
            // Without them the colors are a little off, and nothing worse.
            let _ = encoder.set_icc_profile(colors.clone());
        }
        picture.write_with_encoder(encoder).ok()?;
        if made.len() <= AIM {
            break;
        }
    }
    Some(made)
}

/// Drawn again only when it's too big, and only when that worked.
fn fit(clean: Vec<u8>, moves: bool, (width, height): (u32, u32), format: ImageFormat) -> Vec<u8> {
    if moves || width.max(height) <= MOST_SIDE {
        return clean;
    }
    let drawn = || {
        let picture = shrink(open(&clean)?.decode().ok()?);
        let mut made = Cursor::new(Vec::new());
        picture.write_to(&mut made, format).ok()?;
        Some(made.into_inner())
    };
    // Fewer dots can still be more bytes: a drawing with few colors gets many.
    let made = drawn().filter(|made| made.len() <= MOST_BYTES);
    made.unwrap_or(clean)
}

/// None: its parts don't add up.
fn png_without_notes(bytes: &[u8]) -> Option<Vec<u8>> {
    let mut clean = PNG.to_vec();
    let mut rest = &bytes[PNG.len()..];
    // What's behind the last part doesn't belong to the picture.
    while clean.len() < PNG.len() + 12 || !clean.ends_with(b"IEND\xae\x42\x60\x82") {
        let long = u32::from_be_bytes(rest.get(..4)?.try_into().ok()?) as usize;
        let part = rest.get(..long.checked_add(12)?)?;
        if PNG_PARTS.contains(&&part[4..8]) {
            clean.extend_from_slice(part);
        }
        rest = &rest[part.len()..];
    }
    Some(clean)
}

fn gif_without_notes(bytes: &[u8]) -> Option<Vec<u8>> {
    let colors = |flags: u8| match flags & 0x80 {
        0 => 0,
        _ => 3 << ((flags & 7) + 1),
    };
    // Small blocks, each with its length in front, up to an empty one.
    let end = |mut at: usize| loop {
        let long = usize::from(*bytes.get(at)?);
        at += 1 + long;
        if long == 0 {
            return Some(at);
        }
    };
    let mut at = 13 + colors(*bytes.get(10)?);
    let mut clean = bytes.get(..at)?.to_vec();
    loop {
        let start = at;
        let stays = match *bytes.get(at)? {
            b';' => {
                clean.push(b';');
                return Some(clean);
            }
            b',' => {
                at = end(at + 11 + colors(*bytes.get(at + 9)?))?;
                true
            }
            b'!' => {
                let kind = *bytes.get(at + 1)?;
                at = end(at + 2)?;
                let part = &bytes[start..at];
                let rounds = GIF_ROUNDS.iter().any(|round| part.starts_with(round));
                // How long a frame stays, or how often all of them come by.
                kind == 0xf9 || (rounds && part.len() <= GIF_ROUNDS_LONG)
            }
            _ => return None,
        };
        if stays {
            clean.extend_from_slice(&bytes[start..at]);
        }
    }
}

fn webp_without_notes(bytes: &[u8]) -> Option<Vec<u8>> {
    let long = u32::from_le_bytes(bytes[4..8].try_into().ok()?) as usize;
    let mut rest = bytes.get(12..long.checked_add(8)?)?;
    let mut clean = bytes[..12].to_vec();
    while !rest.is_empty() {
        let long = u32::from_le_bytes(rest.get(4..8)?.try_into().ok()?) as usize;
        // An odd one has a byte more; some programs forget it on the last.
        let padded = long.checked_add(8 + long % 2)?;
        let part = rest.get(..padded.min(rest.len()))?;
        if part.len() < long + 8 {
            return None;
        }
        if WEBP_PARTS.contains(&&part[..4]) {
            let start = clean.len();
            clean.extend_from_slice(part);
            if part.starts_with(b"VP8X") {
                *clean.get_mut(start + 8)? &= !WEBP_HAS_NOTES;
            }
            if part.len() < padded {
                clean.push(0);
            }
        }
        rest = &rest[part.len()..];
    }
    let long = u32::try_from(clean.len() - 8).ok()?;
    clean[4..8].copy_from_slice(&long.to_le_bytes());
    Some(clean)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    const SECRET: &[u8] = b"taken at home";

    pub(crate) fn drawn(width: u32, height: u32, format: ImageFormat) -> Vec<u8> {
        let picture = image::RgbImage::from_fn(width, height, |x, y| {
            image::Rgb([
                (x % 256) as u8,
                (y % 256) as u8,
                if x < width / 2 { 250 } else { 0 },
            ])
        });
        let mut made = Cursor::new(Vec::new());
        picture.write_to(&mut made, format).expect("drawn");
        made.into_inner()
    }

    fn cleaned(bytes: Vec<u8>) -> Option<Vec<u8>> {
        let picture = Raw {
            name: "frog.png".into(),
            bytes: bytes.into(),
        };
        picture.cleaned().map(|picture| picture.bytes.to_vec())
    }

    fn has_secret(bytes: &[u8]) -> bool {
        bytes.windows(SECRET.len()).any(|part| part == SECRET)
    }

    fn size(bytes: &[u8]) -> (u32, u32) {
        let picture = image::load_from_memory(bytes).expect("a picture");
        (picture.width(), picture.height())
    }

    /// Camera notes that say: held on its side.
    fn on_its_side() -> Vec<u8> {
        let mut notes =
            b"Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0".to_vec();
        notes.extend_from_slice(SECRET);
        notes
    }

    #[test]
    fn a_photo_forgets_where_it_was_and_stands_upright() {
        let plain = drawn(40, 20, ImageFormat::Jpeg);
        let notes = on_its_side();
        let mut photo = plain[..2].to_vec();
        photo.extend_from_slice(&[0xff, 0xe1]);
        photo.extend_from_slice(&(notes.len() as u16 + 2).to_be_bytes());
        photo.extend_from_slice(&notes);
        photo.extend_from_slice(&plain[2..]);
        assert!(has_secret(&photo));
        let clean = cleaned(photo).expect("a photo");
        assert!(!has_secret(&clean));
        assert_eq!(kind(&clean), Some("image/jpeg"));
        assert_eq!(size(&clean), (20, 40));
    }

    #[test]
    fn a_face_is_the_middle_of_a_photo_and_nothing_else() {
        let face = |mut bytes: Vec<u8>| {
            bytes.extend_from_slice(SECRET);
            let name = "me.png".into();
            let bytes = bytes.into();
            Raw { name, bytes }.face().expect("a picture").bytes
        };
        let small = face(drawn(30, 20, ImageFormat::Png));
        assert_eq!(size(&small), (20, 20));
        let photo = face(drawn(1200, 900, ImageFormat::Jpeg));
        assert_eq!(size(&photo), (512, 512));
        assert_eq!(kind(&photo), Some("image/jpeg"));
        assert!(!has_secret(&small) && !has_secret(&photo));
        assert!(photo.len() < 1024 * 1024);
        let nothing = Raw {
            name: "a.txt".into(),
            bytes: SECRET.into(),
        };
        assert!(nothing.face().is_none());
    }

    #[test]
    fn a_huge_picture_gets_smaller() {
        for format in [ImageFormat::Jpeg, ImageFormat::Png, ImageFormat::WebP] {
            let clean = cleaned(drawn(3000, 30, format)).expect("a picture");
            assert_eq!(size(&clean), (2560, 26), "{format:?}");
        }
    }

    #[test]
    fn notes_in_a_png_go_and_the_picture_stays() {
        let plain = drawn(8, 8, ImageFormat::Png);
        let mut noted = plain[..33].to_vec();
        noted.extend_from_slice(&(SECRET.len() as u32).to_be_bytes());
        noted.extend_from_slice(b"tEXt");
        noted.extend_from_slice(SECRET);
        noted.extend_from_slice(&[0; 4]);
        noted.extend_from_slice(&plain[33..]);
        noted.extend_from_slice(SECRET);
        assert_eq!(cleaned(noted), Some(plain));
    }

    #[test]
    fn notes_in_a_webp_go_and_the_picture_stays() {
        let plain = drawn(8, 8, ImageFormat::WebP);
        let mut noted = plain[..12].to_vec();
        noted.extend_from_slice(b"VP8X\x0a\0\0\0\x0c\0\0\0\x07\0\0\x07\0\0");
        noted.extend_from_slice(&plain[12..]);
        noted.extend_from_slice(b"EXIF");
        noted.extend_from_slice(&(SECRET.len() as u32).to_le_bytes());
        noted.extend_from_slice(SECRET);
        let long = noted.len() as u32 - 8;
        noted[4..8].copy_from_slice(&long.to_le_bytes());
        let clean = cleaned(noted).expect("a picture");
        assert!(!has_secret(&clean));
        assert_eq!(clean[20], 0, "it doesn't promise them any more");
        assert_eq!(size(&clean), (8, 8));
    }

    #[test]
    fn what_isnt_a_picture_is_not_one() {
        assert_eq!(cleaned(b"hello, i'm a frog".to_vec()), None);
        assert_eq!(cleaned(b"\xff\xd8\xffhello, i'm a frog".to_vec()), None);
        let mut half = drawn(8, 8, ImageFormat::Png);
        half.truncate(40);
        assert_eq!(cleaned(half), None);
        assert_eq!(cleaned(b"RIFF\xff\xff\xff\xffWEBPVP8 ".to_vec()), None);
    }

    #[test]
    fn a_moving_picture_keeps_moving() {
        let gif = b"GIF89a\x01\0\x01\0\0\0\0;".to_vec();
        assert_eq!(cleaned(gif.clone()), Some(gif));
    }

    /// Editors and phones make up parts of their own, and one of those can say who and where, too.
    #[test]
    fn a_part_nobody_knows_goes_as_well() {
        let plain = drawn(8, 8, ImageFormat::Png);
        let mut noted = plain[..33].to_vec();
        noted.extend_from_slice(&(SECRET.len() as u32).to_be_bytes());
        noted.extend_from_slice(b"caBX");
        noted.extend_from_slice(SECRET);
        noted.extend_from_slice(&[0; 4]);
        noted.extend_from_slice(&plain[33..]);
        assert_eq!(cleaned(noted), Some(plain));

        let mut noted = drawn(8, 8, ImageFormat::WebP);
        noted.extend_from_slice(b"C2PA");
        noted.extend_from_slice(&(SECRET.len() as u32).to_le_bytes());
        noted.extend_from_slice(SECRET);
        noted.push(0);
        let long = noted.len() as u32 - 8;
        noted[4..8].copy_from_slice(&long.to_le_bytes());
        assert!(!has_secret(&cleaned(noted).expect("a picture")));
    }

    #[test]
    fn a_gif_keeps_going_round_and_forgets_the_rest() {
        let head = b"GIF89a\x01\0\x01\0\0\0\0";
        let round = b"!\xff\x0bNETSCAPE2.0\x03\x01\0\0\0";
        let frame = b"!\xf9\x04\0\x0a\0\0\0,\0\0\0\0\x01\0\x01\0\0\x02\x02\x4c\x01\0";
        let note = |start: &[u8]| {
            let long = [SECRET.len() as u8];
            [start, &long, SECRET, b"\0"].concat()
        };
        let noted = [
            &head[..],
            round,
            &note(b"!\xfe"),
            &note(b"!\xff\x0bXMP DataXMP"),
            frame,
            b";",
            SECRET,
        ];
        let clean = [&head[..], round, frame, b";"].concat();
        assert_eq!(cleaned(noted.concat()), Some(clean.clone()));
        assert_eq!(cleaned(clean[..clean.len() - 4].to_vec()), None);
        assert_eq!(cleaned([&head[..], b"hello"].concat()), None);
    }

    #[test]
    fn a_small_file_cant_unfold_into_a_giant() {
        let mut photo = drawn(8, 8, ImageFormat::Jpeg);
        let at = photo.windows(2).position(|two| two == [0xff, 0xc0]);
        let at = at.expect("its size is in there") + 5;
        photo[at..at + 4].copy_from_slice(&[0x4e, 0x20, 0x4e, 0x20]);
        assert_eq!(cleaned(photo), None);
    }
}
