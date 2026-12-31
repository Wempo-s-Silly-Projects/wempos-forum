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

//! The rules behind the settings: which groups there are, what a handle looks
//! like, when a color is hard to read, and how the app looks on this device.
//! The panels themselves are made in `app/settings.rs`.

use std::collections::{BTreeSet, HashMap, HashSet};

use std::fmt;
use std::io::Cursor;

use image::{DynamicImage, GrayImage, ImageFormat, Luma};
use qrcodegen::{QrCode, QrCodeEcc};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::picture::Picture;

/// Where the picture of the member goes, instead of a text box.
pub const FACE: &str = "set-avatar";
/// This address says what it knows when it's told nothing.
pub const PRESENCE: &str = "/api/presence";

/// The word in the address, the icon and the title, in the website's order.
pub const GROUPS: [(&str, &str, &str); 9] = [
    ("profile", "person", "settingsGroups.profile"),
    ("account", "database", "settingsGroups.account"),
    ("security", "key", "settingsGroups.security"),
    ("twofactor", "shield", "settingsGroups.twofactor"),
    ("appearance", "palette", "settingsGroups.appearance"),
    ("fun", "sparkles", "settingsGroups.fun"),
    ("notifications", "bell", "settingsGroups.notifications"),
    ("people", "people", "settingsGroups.people"),
    ("moderation", "gavel", "settingsGroups.moderation"),
];
/// What there is to set without an account: it stays on this device.
pub const FOR_EVERYBODY: [&str; 2] = ["appearance", "fun"];

/// What the handle of each of `profile::SOCIALS` looks like, in its order.
const HANDLES: [&str; 27] = [
    "[A-Za-z0-9._-]{1,60}",
    "[A-Za-z0-9_]{1,15}",
    "[A-Za-z0-9_-]{3,20}",
    "[A-Za-z0-9-]{1,39}",
    "[A-Za-z0-9._#-]{2,64}",
    "[A-Za-z0-9_.]{1,30}",
    "[A-Za-z0-9_.]{1,30}",
    "[A-Za-z0-9_.]{1,24}",
    "[A-Za-z0-9_]{1,25}",
    "[A-Za-z0-9.]{5,50}",
    "[A-Za-z0-9](?:[A-Za-z0-9-]{0,30}[A-Za-z0-9])?",
    "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?",
    "[a-z0-9_-]{3,25}",
    "[A-Za-z0-9]{22}",
    r"(?!\.{1,2}$)[A-Za-z0-9_.]{1,30}",
    r"(?!\.{1,2}$)[A-Za-z0-9_.]{1,30}",
    r"(?!\.{1,2}$)[A-Za-z0-9_.-]{1,40}",
    "[a-z0-9][a-z0-9-]{1,58}[a-z0-9]",
    "[A-Za-z0-9_-]{1,40}",
    "[a-z0-9-]{1,80}",
    "[A-Za-z0-9_-]{1,64}",
    "[A-Za-z0-9_]{1,40}",
    "[A-Za-z0-9_]{1,50}",
    "[A-Za-z0-9]{1,20}",
    "[A-Za-z][A-Za-z0-9_-]{0,19}",
    "[A-Za-z0-9_-]{5,30}",
    "[A-Za-z0-9_]{1,24}",
];

fn is_like(pattern: &str, text: &str) -> bool {
    let whole = regress::Regex::new(&format!("^{pattern}$"));
    whole.is_ok_and(|whole| whole.find(text).is_some())
}

/// People paste a cashtag with its $.
pub fn clean_handle<'a>(key: &str, typed: &'a str) -> &'a str {
    let handle = typed.trim();
    match key {
        "cashapp" => handle.strip_prefix('$').unwrap_or(handle),
        _ => handle,
    }
}

/// `at`: the place in `profile::SOCIALS`.
pub fn is_handle(at: usize, handle: &str) -> bool {
    HANDLES.get(at).is_some_and(|like| is_like(like, handle))
}

pub fn is_pronouns(text: &str) -> bool {
    text.is_empty() || is_like("[A-Za-z][A-Za-z /-]{0,23}", text)
}

/// "#4d8fc4", the way the forum keeps a color.
pub fn is_color(text: &str) -> bool {
    is_like("#[0-9a-fA-F]{6}", text)
}

/// A page here ("/x", never "//x") or an https address, as in core/menu-links.js.
pub fn is_menu_link(href: &str) -> bool {
    let odd = |sign: char| sign.is_whitespace() || "\"'<>`\\".contains(sign);
    let outside = || is_like("https://[^/?#].*", &href.to_ascii_lowercase());
    href.encode_utf16().count() <= 300
        && !href.contains(odd)
        && (href.starts_with('/') && !href.starts_with("//") || outside())
}

/// ":Cat:" and "cat" are both "cat".
pub fn emoji_name(typed: &str) -> String {
    let name = typed.trim().to_lowercase();
    let name = name.strip_prefix(':').unwrap_or(&name);
    name.strip_suffix(':').unwrap_or(name).to_owned()
}

// ---- Colors that are hard to read, as in members/profile-colours.js

const LEAST_CONTRAST: f64 = 4.5;
const STEP: f64 = 0.02;
const MOST_STEPS: u32 = 50;
/// The paper of both themes: an accent is text on it.
const PAPERS: [(&str, &str); 2] = [
    ("#fffaf0", "profile2.contrastLight"),
    ("#1d2836", "profile2.contrastDark"),
];

fn channels(hex: &str) -> Option<[f64; 3]> {
    let digits = hex.strip_prefix('#').filter(|_| is_color(hex))?;
    let one = |at: usize| u8::from_str_radix(&digits[at..at + 2], 16).ok();
    Some([one(0)?, one(2)?, one(4)?].map(|part| f64::from(part) / 255.))
}

fn luminance(color: [f64; 3]) -> f64 {
    let [red, green, blue] = color.map(|part| {
        if part <= 0.03928 {
            part / 12.92
        } else {
            ((part + 0.055) / 1.055).powf(2.4)
        }
    });
    0.2126 * red + 0.7152 * green + 0.0722 * blue
}

fn contrast(one: [f64; 3], other: [f64; 3]) -> f64 {
    let (one, other) = (luminance(one) + 0.05, luminance(other) + 0.05);
    let ratio = one.max(other) / one.min(other);
    // Cut off, not rounded: 4.499 isn't enough.
    (ratio * 100.).floor() / 100.
}

/// The same color with this much more light: its lightness in HSL goes up or down.
fn lit(color: [f64; 3], by: f64) -> [f64; 3] {
    let (most, least) = (
        color.into_iter().fold(0., f64::max),
        color.into_iter().fold(1., f64::min),
    );
    let light = (most + least) / 2.;
    let spread = most - least;
    let strength = if spread == 0. {
        0.
    } else {
        spread / (1. - (2. * light - 1.).abs())
    };
    let now = (light + by).clamp(0., 1.);
    let wide = strength * (1. - (2. * now - 1.).abs());
    color.map(|part| {
        let at = if spread == 0. {
            0.
        } else {
            (part - least) / spread
        };
        now - wide / 2. + wide * at
    })
}

fn hex(color: [f64; 3]) -> String {
    let [red, green, blue] = color.map(|part| (part * 255.).round() as u8);
    format!("#{red:02x}{green:02x}{blue:02x}")
}

/// The same color, as little darker (or lighter, on dark paper) as it takes to read it.
fn readable_on(color: [f64; 3], paper: [f64; 3]) -> String {
    let way = if luminance(paper) > 0.5 { -1. } else { 1. };
    let mut tries = (0..=MOST_STEPS).map(|step| hex(lit(color, way * STEP * f64::from(step))));
    let good = tries
        .find(|next| channels(next).is_some_and(|next| contrast(next, paper) >= LEAST_CONTRAST));
    good.unwrap_or_else(|| if way < 0. { "#000000" } else { "#ffffff" }.into())
}

/// What to say about a color that's hard to read, its contrast and a better one.
/// A banner has white words on it.
pub fn hard_to_read(color: &str, banner: bool) -> Option<(&'static str, String, String)> {
    let color = channels(color)?;
    let papers: &[(&str, &str)] = if banner {
        &[("#ffffff", "profile2.contrastBanner")]
    } else {
        &PAPERS
    };
    papers.iter().find_map(|(paper, key)| {
        let paper = channels(paper)?;
        let ratio = contrast(color, paper);
        let said = (ratio * 10.).round() / 10.;
        (ratio < LEAST_CONTRAST).then(|| (*key, said.to_string(), readable_on(color, paper)))
    })
}

// ---- How the app looks on this device

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Looks {
    /// "default", "large" or "larger". None: what the forum's owner picked.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<String>,
    /// "relaxed" or "spacious".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spacing: Option<String>,
    /// "on" or "off". None follows the device.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub contrast: Option<String>,
    pub square: bool,
    pub easy: bool,
    /// The device's own font.
    pub plain: bool,
    /// The headline is there at once, instead of typing itself.
    pub still: bool,
    /// The fun extras that are switched off.
    #[serde(skip_serializing_if = "BTreeSet::is_empty")]
    pub off: BTreeSet<String>,
}

impl Looks {
    /// `owner`: the forum's own text size, in Discourse's names.
    pub fn size_on<'a>(&'a self, owner: &str) -> &'a str {
        match (self.size.as_deref(), owner) {
            (Some(size @ ("default" | "large" | "larger")), _) => size,
            (None, "larger") => "large",
            (None, "largest") => "larger",
            _ => "default",
        }
    }

    pub fn scale(&self, owner: &str) -> f64 {
        match self.size_on(owner) {
            "large" => 1.125,
            "larger" => 1.25,
            _ => 1.,
        }
    }

    /// For the window: `wempiler::fitted` reads it.
    pub fn view(&self, owner: &str) -> Value {
        // Lines you picked win over the ones of easy reading.
        let lines = match self.spacing.as_deref() {
            Some("relaxed") => Some(2.),
            Some("spacious") => Some(2.4),
            _ => self.easy.then_some(1.8),
        };
        let letters = self.easy.then_some(0.12);
        let rules: Vec<Value> = [("body", letters), ("words", letters), ("write-box", None)]
            .into_iter()
            .filter(|(_, letters)| lines.is_some() || letters.is_some())
            .map(|(class, letters)| json!({ "class": class, "lineHeight": lines, "letterSpacing": letters }))
            .collect();
        json!({
            "scale": self.scale(owner),
            "square": self.square,
            "plain": self.plain,
            "contrast": self.contrast.as_deref().unwrap_or("auto"),
            "rules": rules,
        })
    }
}

// ---- What's asked and saved

/// What goes along with a change. It can have a password in it, so it never
/// ends up in a log.
#[derive(Clone, Default, PartialEq, Eq)]
pub enum Body {
    #[default]
    Nothing,
    Json(Value),
    /// Just the text: a member's own CSS.
    Text(String),
}

impl fmt::Debug for Body {
    fn fmt(&self, out: &mut fmt::Formatter) -> fmt::Result {
        out.write_str("Body")
    }
}

/// Something a panel saves.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Setting {
    pub panel: &'static str,
    /// What it's about, for when the answer is here.
    pub deed: &'static str,
    pub about: String,
    /// Which member's settings: `Settings::turn`.
    pub turn: u64,
    pub method: Method,
    pub path: String,
    pub body: Body,
    /// With the name of its field.
    pub picture: Option<(&'static str, Picture)>,
    /// It has a password or a code in it. A 401 then says that this was wrong,
    /// and not that the session ended.
    pub proves: bool,
}

impl Setting {
    /// A question that the forum only takes as a change.
    pub fn question(path: &str) -> Self {
        Self {
            panel: "",
            deed: "",
            about: String::new(),
            turn: 0,
            method: Method::POST,
            path: path.to_owned(),
            body: Body::Json(json!({})),
            picture: None,
            proves: false,
        }
    }
}

/// The settings while they're open.
#[derive(Default)]
pub struct Settings {
    /// What's in the box that finds a setting.
    pub find: String,
    /// What the forum answered, by the name of the question.
    pub known: HashMap<&'static str, Value>,
    pub failed: HashMap<&'static str, String>,
    pub asked: HashSet<&'static str>,
    /// The panels that are saving.
    pub busy: HashSet<&'static str>,
    /// What a panel says about the last try, and whether that's good news.
    pub said: HashMap<&'static str, (bool, String)>,
    /// What was typed or picked and not saved, by the name of its box.
    pub typed: HashMap<String, String>,
    /// Shown this one time: a key, a secret or backup codes.
    pub once: HashMap<&'static str, Value>,
    /// The group that's open, as of the last thing the reader did.
    pub open: Option<&'static str>,
    /// The code to scan, as a picture that's only here.
    pub code: Option<Picture>,
    /// Goes up when somebody else is here.
    pub turn: u64,
}

impl Settings {
    /// For somebody else, or for nobody.
    pub fn forget(&mut self) {
        *self = Self {
            turn: self.turn + 1,
            ..Self::default()
        };
    }

    /// The page opens again: nothing half-typed, nothing that was shown once.
    pub fn open_again(&mut self) {
        self.find.clear();
        self.said.clear();
        self.typed.clear();
        self.once.clear();
        self.code = None;
    }

    /// The reader went somewhere else: passwords and what's shown once stay behind.
    pub fn moved(&mut self, open: Option<&'static str>) {
        if open.is_some() && open == self.open {
            return;
        }
        self.open = open;
        self.once.clear();
        self.code = None;
        let is_secret = |name: &str| {
            ["password", "new", "code"]
                .iter()
                .any(|end| name.ends_with(end))
        };
        self.typed.retain(|name, _| !is_secret(name));
    }
}

/// The QR code of an address as a picture. It's made here, so the secret in it
/// goes nowhere.
pub fn qr_picture(address: &str) -> Option<Picture> {
    const EDGE: i32 = 4;
    const DOT: i32 = 6;
    let code = QrCode::encode_text(address, QrCodeEcc::Medium).ok()?;
    let size = u32::try_from((code.size() + 2 * EDGE) * DOT).ok()?;
    let drawn = GrayImage::from_fn(size, size, |x, y| {
        let at = |place: u32| place as i32 / DOT - EDGE;
        // Outside the code it answers no.
        Luma([if code.get_module(at(x), at(y)) {
            0
        } else {
            255
        }])
    });
    let mut made = Cursor::new(Vec::new());
    let drawn = DynamicImage::ImageLuma8(drawn);
    drawn.write_to(&mut made, ImageFormat::Png).ok()?;
    Some(Picture::made("code.png", made.into_inner()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profile::SOCIALS;

    fn at(key: &str) -> usize {
        let place = SOCIALS.iter().position(|(name, ..)| *name == key);
        place.expect("known")
    }

    #[test]
    fn every_pattern_is_one_and_knows_its_handles() {
        for pattern in HANDLES {
            assert!(regress::Regex::new(pattern).is_ok(), "{pattern}");
        }
        for (key, good, bad) in [
            ("youtube", "moss.goblin-1", "moss goblin"),
            ("x", "moss_goblin", "moss-goblin"),
            ("spotify", "0123456789abcdefABCDEF", "short"),
            ("linktree", "moss.", ".."),
            ("shopify", "moss-shop", "-moss"),
            ("venmo", "moss-goblin", "moss"),
        ] {
            assert!(is_handle(at(key), good), "{key} {good}");
            assert!(!is_handle(at(key), bad), "{key} {bad}");
        }
        assert_eq!(clean_handle("cashapp", " $moss "), "moss");
        assert_eq!(clean_handle("x", "$moss"), "$moss");
    }

    #[test]
    fn pronouns_colors_links_and_names() {
        assert!(is_pronouns("they/them") && is_pronouns(""));
        assert!(!is_pronouns("7up") && !is_pronouns(&"a".repeat(25)));
        assert!(is_color("#4d8fc4") && !is_color("4d8fc4") && !is_color("#fff"));
        assert!(is_menu_link("/c/general") && is_menu_link("https://example.com/a?b"));
        for bad in [
            "//evil.test",
            "http://example.com",
            "/a b",
            "https://",
            "",
            "javascript:x",
        ] {
            assert!(!is_menu_link(bad), "{bad}");
        }
        assert_eq!(emoji_name(" :Cat: "), "cat");
    }

    #[test]
    fn a_color_that_is_hard_to_read_gets_a_better_one() {
        assert_eq!(hard_to_read("#333333", true), None);
        assert_eq!(hard_to_read("nope", true), None);
        let (key, ratio, better) = hard_to_read("#d9a627", true).expect("too light");
        assert_eq!((key, ratio.as_str()), ("profile2.contrastBanner", "2.2"));
        assert!(hard_to_read(&better, true).is_none(), "{better}");
        let (key, ..) = hard_to_read("#222222", false).expect("too dark");
        assert_eq!(key, "profile2.contrastDark");
    }

    #[test]
    fn a_look_for_the_window() {
        let looks = Looks::default();
        let view = looks.view("");
        assert_eq!(
            (&view["scale"], &view["contrast"]),
            (&json!(1.), &json!("auto"))
        );
        assert_eq!(view["rules"], json!([]));
        assert_eq!(looks.view("largest")["scale"], 1.25);
        let looks = Looks {
            size: Some("default".into()),
            spacing: Some("spacious".into()),
            easy: true,
            ..looks
        };
        let view = looks.view("largest");
        assert_eq!(view["scale"], 1., "what you pick wins");
        let body = json!({ "class": "body", "lineHeight": 2.4, "letterSpacing": 0.12 });
        assert_eq!(view["rules"][0], body);
    }

    #[test]
    fn nothing_secret_in_what_gets_printed() {
        let setting = Setting {
            panel: "password",
            deed: "password",
            about: String::new(),
            turn: 1,
            method: Method::PATCH,
            path: "/api/me/password".into(),
            body: Body::Json(json!({ "currentPassword": "hunter2" })),
            picture: None,
            proves: true,
        };
        assert!(!format!("{setting:?}").contains("hunter2"));
    }

    #[test]
    fn a_code_to_scan_is_a_picture() {
        let picture = qr_picture("otpauth://totp/x?secret=ABC").expect("small enough");
        let read = image::load_from_memory(&picture.bytes).expect("a png");
        assert_eq!(read.width(), read.height());
    }
}
