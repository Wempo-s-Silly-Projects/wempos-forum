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

//! The fun extras, as `public/js/fun/` has them: confetti for a new badge, a
//! sound when something comes in and a box of balls for whoever knows the keys.
//! They're on until somebody turns them off, on this device. What moves stays
//! still where the device asks for less movement: whoever draws it sees to that.

use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::{App, Step};
use crate::profile::badge_step;

/// The switches, and what each is called.
pub(super) const SWITCHES: [(&str, &str); 4] = [
    ("confetti", "fun.confetti"),
    ("motion", "fun.motion"),
    ("sounds", "fun.sounds"),
    ("eggs", "fun.easterEggs"),
];
const SECRET: [&str; 10] = [
    "up", "up", "down", "down", "left", "right", "left", "right", "b", "a",
];
const CHIME_GAP: Duration = Duration::from_secs(4);

#[derive(Default)]
pub(super) struct Fun {
    /// How many of the secret keys were right so far, in the order they came.
    typed: Vec<String>,
    /// The balls are falling.
    pub(super) toy: bool,
    /// There's a new badge to celebrate, until the member does something.
    party: bool,
    /// Whose bell it was and what it said last. The first count is no news.
    bell: Option<(i64, u64)>,
    rang: Option<Instant>,
}

/// The short "ping" of the website, made here: zzfx with 0.4, 0, 880, 0.01,
/// 0.05, 0.2, 0, 1.5, 0, 0, 220, 0.06.
pub fn chime(rate: u32) -> Vec<i16> {
    const VOLUME: f32 = 0.4 * 0.3;
    const ATTACK: f32 = 0.01;
    const HELD: f32 = 0.05;
    const GONE: f32 = 0.2;
    let all = ((ATTACK + HELD + GONE) * rate as f32) as u32;
    let mut turned = 0f32;
    let samples = (0..all).map(|at| {
        let now = at as f32 / rate as f32;
        let pitch = if now < 0.06 { 880. } else { 1100. };
        turned = (turned + pitch / rate as f32).fract();
        let wave = (turned * std::f32::consts::TAU).cos();
        let loud = if now < ATTACK {
            now / ATTACK
        } else {
            (1. - (now - ATTACK - HELD) / GONE).min(1.)
        };
        let sound = wave.signum() * wave.abs().powf(1.5) * loud * VOLUME;
        (sound * f32::from(i16::MAX)) as i16
    });
    samples.collect()
}

impl App {
    pub(super) fn has_fun(&self, switch: &str) -> bool {
        self.site.is_on("fun") && !self.kept.looks.off.contains(switch)
    }

    /// Takes each key; the last ones may be the secret.
    pub(super) fn secret_key(&mut self, key: &str) -> bool {
        let typed = &mut self.fun.typed;
        typed.push(key.to_lowercase());
        let extra = typed.len().saturating_sub(SECRET.len());
        typed.drain(..extra);
        if *typed != SECRET {
            return false;
        }
        typed.clear();
        self.fun.toy = self.has_fun("eggs");
        self.fun.toy
    }

    /// Something new for the bell since the last time.
    pub(super) fn ring(&mut self) -> Option<Step> {
        let who = self.me.as_ref().and_then(|me| me["id"].as_i64());
        let now = who.map(|who| (who, self.unread()));
        let before = std::mem::replace(&mut self.fun.bell, now);
        let more = now
            .zip(before)
            .is_some_and(|((who, count), (same, last))| who == same && count > last);
        let soon = self.fun.rang.is_some_and(|at| at.elapsed() < CHIME_GAP);
        if !more || soon || !self.has_fun("sounds") {
            return None;
        }
        self.fun.rang = Some(Instant::now());
        Some(Step::Chime)
    }

    /// Whoever does something has seen the confetti.
    pub(super) fn end_party(&mut self) {
        self.fun.party = false;
    }

    /// The member looks at their own page: is that badge new? A first look is
    /// no news, only a higher one than the last time is.
    pub(super) fn own_badge(&mut self, total: u64) -> Option<Step> {
        if !self.has_fun("confetti") {
            return None;
        }
        let now = badge_step(total);
        let before = self.place_mut()?.badge.replace(now);
        self.fun.party = before.is_some_and(|before| now > before);
        (before != Some(now)).then_some(Step::Keep)
    }

    pub(super) fn show_fun(&self) -> (&'static str, Value) {
        let shown = json!({
            "toy": self.fun.toy,
            "party": self.fun.party,
            "gold": self.has_fun("motion"),
        });
        ("fun", shown)
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{act, app, member, WINDOW};
    use super::super::{About, Answer, Ask};
    use super::*;
    use crate::site::Site;

    fn fun() -> App {
        let mut app = app();
        let page = "<meta name=\"site-modules-off\" content=\"\">";
        app.receive(&Ask::Site, Ok(Answer::Site(Site::read(page))));
        member(&mut app);
        app
    }

    fn know(app: &mut App) {
        for key in [
            "x", "up", "up", "down", "down", "left", "right", "left", "right", "B", "a",
        ] {
            act(app, "key", json!([key]));
        }
    }

    #[test]
    fn the_secret_keys_open_the_box_of_balls() {
        let mut app = fun();
        know(&mut app);
        assert_eq!(app.view(&WINDOW)["fun"]["toy"], true);
        act(&mut app, "key", json!(["escape"]));
        assert_eq!(app.view(&WINDOW)["fun"]["toy"], false);
        act(&mut app, "flipSetting", json!(["eggs", false]));
        know(&mut app);
        assert_eq!(app.view(&WINDOW)["fun"]["toy"], false, "switched off");
    }

    #[test]
    fn a_new_badge_gets_confetti_once() {
        let mut app = fun();
        let me = app.me.clone().unwrap();
        let name = me["username"].as_str().unwrap().to_owned();
        act(&mut app, "openLink", json!([format!("/users/{name}")]));
        let look = |app: &mut App, posts: u64| {
            let mut page = me.clone();
            (page["postsCount"], page["repliesCount"]) = (json!(posts), json!(0));
            let ask = Ask::About {
                name: name.clone(),
                what: About::Profile,
            };
            app.receive(&ask, Ok(Answer::About(page)));
            app.view(&WINDOW)["fun"]["party"].clone()
        };
        assert_eq!(look(&mut app, 25), false, "a first look is no news");
        assert_eq!(look(&mut app, 99), false);
        assert_eq!(look(&mut app, 100), true);
        act(&mut app, "back", json!([]));
        assert_eq!(app.view(&WINDOW)["fun"]["party"], false);
        act(&mut app, "openLink", json!([format!("/users/{name}")]));
        assert_eq!(look(&mut app, 101), false);
        act(&mut app, "flipSetting", json!(["confetti", false]));
        assert_eq!(look(&mut app, 1000), false, "switched off");
    }

    #[test]
    fn it_rings_when_there_is_more_on_the_bell() {
        let mut app = fun();
        let me = app.me.clone().unwrap();
        let count = |app: &mut App, count: u64| {
            let mut me = me.clone();
            me["unreadNotifications"] = count.into();
            let steps = app.receive(&Ask::Who, Ok(Answer::Member(Some(me))));
            steps.contains(&Step::Chime)
        };
        count(&mut app, 1);
        app.fun.rang = None;
        assert!(!count(&mut app, 1) && !count(&mut app, 0));
        assert!(count(&mut app, 2));
        assert!(!count(&mut app, 3), "not twice in a row");
        app.fun.rang = None;
        act(&mut app, "flipSetting", json!(["sounds", false]));
        assert!(!count(&mut app, 4), "switched off");
        act(&mut app, "flipSetting", json!(["sounds", true]));
        assert!(count(&mut app, 5));
    }

    #[test]
    fn the_sound_is_short_and_never_too_loud() {
        let sound = chime(44_100);
        assert_eq!(sound.len(), 11_466);
        let loudest = sound.iter().map(|sample| sample.unsigned_abs()).max();
        assert!(loudest.is_some_and(|most| (2_000..4_000).contains(&most)));
        assert!(sound[0].abs() < 50 && sound[11_465].abs() < 50, "no click");
    }
}
