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

//! What stands above the posts on the front page: the hello, and one card a
//! day for somebody new. The same as clients/cli/src/newcomer.js.

use serde_json::{Map, Value};

use crate::values::seconds_of;
use crate::words::Words;

const DAY_MS: i64 = 86_400_000;
const FIRST_DAYS: i64 = 9;
/// New tips get a new name, so everybody sees that card once more.
pub const TIPS: &str = "tips-2026-11-21";
const OFF: &str = "onboarding-off";
pub const OFF_COMMAND: &str = "tips off";

/// Which account days a card is for (the last number is no longer in).
const CARDS: [(&str, i64, i64); 6] = [
    ("welcome", 0, 1),
    ("onboard-recovery", 1, 2),
    ("onboard-say-hi", 1, 3),
    ("onboard-profile", 3, 5),
    ("onboard-stuck", 5, 8),
    ("onboard-things", 8, FIRST_DAYS),
];

/// Something the forum didn't say never counts as a yes.
fn fits(id: &str, about: &Value, has_polls: bool) -> bool {
    match id {
        "welcome" => true,
        "onboard-recovery" => about["needsRecoveryEmail"] == true,
        "onboard-say-hi" | "onboard-stuck" => about["postCount"] == 0,
        "onboard-profile" => about["profileDefault"] == true,
        _ => has_polls,
    }
}

/// The one card to show now. away: { card id: when it was put away }.
pub fn next_card(
    user: &Value,
    away: &Map<String, Value>,
    now: i64,
    has_polls: bool,
) -> Option<&'static str> {
    let tips = (!away.contains_key(TIPS)).then_some(TIPS);
    let Some(joined) = user["joinedAt"].as_str().and_then(seconds_of) else {
        return tips;
    };
    let day_of = |at: i64| (at - joined * 1000).div_euclid(DAY_MS);
    if day_of(now) >= FIRST_DAYS {
        return tips;
    }
    // This clock may run a little behind the forum's.
    let today = day_of(now).max(0);
    let was_today = |(id, at): (&String, &Value)| {
        id != OFF && at.as_i64().is_some_and(|at| day_of(at) == today)
    };
    if away.iter().any(was_today) {
        return None;
    }
    let card = CARDS.iter().find(|(id, from, until)| {
        cards_on(away)
            && (*from..*until).contains(&today)
            && !away.contains_key(*id)
            && fits(id, &user["onboarding"], has_polls)
    });
    card.map(|(id, _, _)| *id).or(tips)
}

pub fn cards_on(away: &Map<String, Value>) -> bool {
    !away.contains_key(OFF)
}

pub fn turn_cards(away: &Map<String, Value>, is_on: bool, now: i64) -> Map<String, Value> {
    let mut next = away.clone();
    next.shift_remove(OFF);
    if !is_on {
        next.insert(OFF.into(), now.into());
    }
    next
}

/// The front page's hello.
pub fn hello_lines(words: &Words, site_name: &str) -> Vec<String> {
    let interests = [
        ("Online", "always online"),
        ("Themes", "custom profile themes"),
        ("Flairs", "flairs"),
        ("Banners", "banners"),
        ("More", "and more!"),
    ];
    vec![
        words.say(
            "feed.introTitle",
            "{siteName}: have fun and meet new people!",
            &[("siteName", site_name)],
        ),
        words.say(
            "intro.welcome",
            "welcome to my Forum! anyone is welcome. anyways bye, and i hope you enjoy:3",
            &[],
        ),
        interests
            .map(|(name, english)| words.say(&format!("intro.interest{name}"), english, &[]))
            .join(" · "),
    ]
}

/// A card as lines, its title first. Where the website has a link, this has the command.
pub fn card_lines(id: &str, user: &Value, words: &Words) -> Vec<String> {
    let text = |key: &str, english: &str| words.say(&format!("newcomer.{key}"), english, &[]);
    match id {
        "welcome" => {
            let mut lines = vec![text("onboardWelcomeTitle", "welcome! pull up a chair :3")];
            if let Some(friend) = user["invitedBy"].as_str().filter(|name| !name.is_empty()) {
                lines.push(format!("{friend} invited you."));
            }
            let start = user["onboarding"]["startHereId"].as_i64().unwrap_or(0);
            lines.extend([
                text("welcomeBody", "so glad you're here! this is a small, friendly spot. here are a few easy ways to jump in:"),
                if start > 0 {
                    format!("- {} (post {start})", text("onboardStartHere", "start here: the welcome post"))
                } else {
                    format!("- {} (board general)", text("linkGeneral", "say hi in general chatter :3"))
                },
                format!("- {} (board showcase)", text("linkShowcase", "peek at what people are making in show & tell")),
                format!("- {} (rules)", text("linkRules", "skim the house rules (they're short!)")),
                format!("- {} (tour)", text("tourStart", "take a quick tour")),
                text("sayHi", "psst: a quick hello is the easiest way to make friends here. nobody bites :3"),
            ]);
            lines
        }
        "onboard-recovery" => vec![
            text("onboardRecoveryTitle", "want to add a recovery email?"),
            text("onboardRecoveryBody", "it'll help you get back into your account if you forget your password. totally optional."),
            "- email set you@example.com".into(),
        ],
        "onboard-say-hi" => vec![
            text("onboardSayHiTitle", "say hi?"),
            text("onboardSayHiBody", "a quick hello is the easiest way in. tell everyone what you're playing or building!"),
            "- post new --board general".into(),
        ],
        "onboard-profile" => vec![
            text("onboardProfileTitle", "make your profile yours"),
            text("onboardProfileBody", "add an avatar, a colour or a flair so people can spot you in the replies."),
            format!("- member {}", user["username"].as_str().unwrap_or_default()),
            "- help me edit".into(),
        ],
        "onboard-stuck" => vec![
            text("onboardStuckTitle", "stuck on a build?"),
            text("onboardStuckBody", "ask away! someone's usually around to lend a hand :3"),
            "- post new --board help".into(),
        ],
        "onboard-things" => vec![
            text("onboardThingsTitle", "things you might like"),
            format!("- {} (board polls)", text("onboardThingsPolls", "vote in the forum's polls")),
        ],
        _ => vec![
            text("tipsTitle", "tricks to try"),
            text("tipsBody", "a few handy things that just landed:"),
            format!("- {}", text("tipSpoilers", "hide spoilers by wrapping text in double bars: ||like this||")),
            "- leave the text out and your own editor opens, so a long post is easy".into(),
            format!("- {} (browse)", text("tipPostKeys", "on a post, press J and K to hop between replies")),
        ],
    }
}

/// The quick tour's three stops.
pub const TOUR: [&str; 3] = [
    "you: `me` shows your account, `notifications` what's new for you, and `help settings` has the rest.",
    "finding things: `search tea` looks through posts and members. `emoji find heart` finds an emoji.",
    "looks: your terminal's own colours are used. NO_COLOR=1 turns them off, and `language` picks another language.",
];

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn one_card_a_day() {
        let joined = seconds_of("2027-01-01T00:00:00Z").expect("a date") * 1000;
        let card = |day: i64, about: Value, away: Value| {
            let user = json!({ "joinedAt": "2027-01-01T00:00:00Z", "onboarding": about });
            let away = away.as_object().cloned().unwrap_or_default();
            next_card(&user, &away, joined + day * DAY_MS + 1000, true)
        };
        assert_eq!(card(0, json!({}), json!({})), Some("welcome"));
        assert_eq!(card(-1, json!({}), json!({})), Some("welcome"));
        assert_eq!(card(0, json!({}), json!({ "welcome": joined + 5 })), None);
        assert_eq!(card(0, json!({}), json!({ OFF: joined })), Some(TIPS));
        assert_eq!(
            card(2, json!({ "postCount": 0 }), json!({ "welcome": joined })),
            Some("onboard-say-hi")
        );
        assert_eq!(card(2, json!({ "postCount": 1 }), json!({})), Some(TIPS));
        assert_eq!(card(30, json!({}), json!({ TIPS: joined })), None);
    }
}
