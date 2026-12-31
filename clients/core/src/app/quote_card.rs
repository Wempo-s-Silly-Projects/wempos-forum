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

//! The window with a quote card: `public/js/read/quote-card.js`. The picture
//! itself is made in `crate::quote`.

use serde_json::{json, Value};

use super::extras::Over;
use super::{Answer, App, Ask, Step, Window};
use crate::error::ForumError;
use crate::export::Export;
use crate::member::is_staff;
use crate::picture::Picture;
use crate::quote::{card_text, without_gifs, Quote};
use crate::thread::id_of;

/// The part of the forum where members' faces are.
const FACES: &str = "/api/avatars/";

pub(super) struct QuoteCard {
    quote: Quote,
    /// The one that was drawn last: perhaps still in the other colours.
    pub(super) picture: Option<Picture>,
    is_ready: bool,
    said: Option<&'static str>,
    trouble: Option<String>,
}

impl App {
    /// Staff sees what others can't, so they only get one of their own words.
    pub(super) fn can_quote_card(&self, post: &Value) -> bool {
        let by = post["author"]["id"].as_i64();
        let is_public = matches!(post["visibility"].as_str(), None | Some("public"));
        let body = post["body"].as_str().unwrap_or_default();
        is_public
            && post["author"]["username"]
                .as_str()
                .is_some_and(|name| !name.is_empty())
            && !without_gifs(body).trim().is_empty()
            && self
                .me
                .as_ref()
                .is_none_or(|me| !is_staff(me) || by == Some(id_of(me)))
    }

    fn quote_of(&mut self, id: i64) -> Option<Quote> {
        let post = self.copies(id).next()?.clone();
        if !self.can_quote_card(&post) {
            return None;
        }
        let author = &post["author"];
        let username = author["username"].as_str()?.to_owned();
        let name = author["displayName"]
            .as_str()
            .filter(|name| !name.is_empty());
        let face = author["avatarUrl"]
            .as_str()
            .filter(|face| face.starts_with(FACES));
        Some(Quote {
            text: card_text(post["body"].as_str()?),
            name: name.unwrap_or(&username).to_owned(),
            username,
            face: face.map(str::to_owned),
            site: self.title(),
            light: false,
        })
    }

    pub(super) fn act_on_quote_card(&mut self, name: &str, first: &Value) -> Option<Vec<Step>> {
        if name == "openQuoteCard" {
            let quote = first.as_f64().and_then(|id| self.quote_of(id as i64));
            let steps = quote.map(|quote| {
                self.over = Some(Over::Quote(Box::new(QuoteCard {
                    quote: quote.clone(),
                    picture: None,
                    is_ready: false,
                    said: None,
                    trouble: None,
                })));
                Step::Ask(Ask::Quote(quote))
            });
            return Some(steps.into_iter().collect());
        }
        if !matches!(name, "turnQuoteCard" | "saveQuoteCard" | "copyQuoteCard") {
            return None;
        }
        let Some(Over::Quote(card)) = &mut self.over else {
            return Some(vec![]);
        };
        (card.said, card.trouble) = (None, None);
        if name == "turnQuoteCard" {
            card.quote.light = !card.quote.light;
            card.is_ready = false;
            return Some(vec![Step::Ask(Ask::Quote(card.quote.clone()))]);
        }
        let Some(picture) = card.picture.clone().filter(|_| card.is_ready) else {
            return Some(vec![]);
        };
        if name == "copyQuoteCard" {
            card.said = Some("quotecard.copied");
            return Some(vec![Step::CopyPicture(picture)]);
        }
        Some(match Export::of(&picture) {
            Ok(file) => vec![Step::Save(file)],
            Err(error) => {
                card.trouble = Some(error.message());
                vec![]
            }
        })
    }

    /// One for a card that's closed, or in the other colours by now, is for nobody.
    pub(super) fn receive_quote_card(&mut self, asked: &Quote, answer: Result<Answer, ForumError>) {
        let Some(Over::Quote(card)) = &mut self.over else {
            return;
        };
        if card.quote != *asked {
            return;
        }
        if let Ok(Answer::Quote(picture)) = answer {
            card.picture = Some(picture);
            card.is_ready = true;
        } else {
            card.trouble = Some(self.words.fill("quotecard.failed", &[]));
        }
    }

    /// The file couldn't go where the reader wanted it. The card may be closed by now.
    pub(super) fn quote_card_not_saved(&mut self, why: String) {
        match &mut self.over {
            Some(Over::Quote(card)) => card.trouble = Some(why),
            _ => self.trouble = Some(why),
        }
    }

    pub(super) fn show_quote_card(&self, window: &Window) -> Value {
        let Some(Over::Quote(card)) = &self.over else {
            return Value::Null;
        };
        let is_busy = !card.is_ready && card.trouble.is_none();
        let said = if is_busy {
            Some("quotecard.preparing")
        } else {
            card.said
        };
        json!({
            "picture": card.picture.as_ref().map(|picture| &picture.address),
            "text": card.quote.text,
            "light": card.quote.light,
            "ready": card.is_ready,
            "copies": !window.shares,
            "said": said.map(|key| self.say(key)),
            "trouble": card.trouble,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{act, app, open, post, WINDOW};
    use super::*;

    fn soup() -> Value {
        let mut post = post(5, &[]);
        post["author"] = json!({ "id": 3, "username": "moss", "displayName": "Moss", "avatarUrl": "/api/avatars/3?v=1" });
        post["body"] = json!("**so** much soup");
        post
    }

    fn asked(steps: &[Step]) -> Quote {
        match steps {
            [Step::Ask(Ask::Quote(quote))] => quote.clone(),
            _ => panic!("{steps:?}"),
        }
    }

    #[test]
    fn makes_one_turns_it_and_saves_it() {
        let mut app = app();
        open(&mut app, "/posts/5", soup());
        let dark = asked(&act(&mut app, "openQuoteCard", json!([5])));
        assert_eq!(
            (dark.text.as_str(), dark.name.as_str()),
            ("so much soup", "Moss")
        );
        assert_eq!(dark.face.as_deref(), Some("/api/avatars/3?v=1"));
        assert_eq!(
            act(&mut app, "saveQuoteCard", json!([])),
            [],
            "not drawn yet"
        );
        let light = asked(&act(&mut app, "turnQuoteCard", json!([])));
        assert!(light.light);
        let made = |bytes: &[u8]| {
            Ok(Answer::Quote(Picture::made(
                "quote-moss.png",
                bytes.to_vec(),
            )))
        };
        app.receive(&Ask::Quote(dark), made(b"dark"));
        assert_eq!(
            app.view(&WINDOW)["quoteCard"]["ready"],
            false,
            "that was the other one"
        );
        app.receive(&Ask::Quote(light.clone()), made(b"light"));
        let shown = app.view(&WINDOW)["quoteCard"].clone();
        assert_eq!(shown["ready"], true);
        let address = shown["picture"].as_str().expect("a picture");
        assert_eq!(
            app.own_picture(address).expect("here").bytes[..],
            b"light"[..]
        );
        let steps = act(&mut app, "saveQuoteCard", json!([]));
        let [Step::Save(file)] = &steps[..] else {
            panic!("{steps:?}");
        };
        assert_eq!(file.name, "quote-moss.png");
        assert_eq!(std::fs::read(file.path()).expect("a file"), b"light");
        app.not_saved("quote-moss.png", "the disk is full".into());
        assert_eq!(
            app.view(&WINDOW)["quoteCard"]["trouble"],
            "the disk is full"
        );
        let steps = act(&mut app, "copyQuoteCard", json!([]));
        assert!(matches!(steps[..], [Step::CopyPicture(_)]));
        act(&mut app, "goBack", json!([]));
        assert!(app.view(&WINDOW)["quoteCard"].is_null());
        app.receive(&Ask::Quote(light), made(b"late"));
        assert!(app.view(&WINDOW)["quoteCard"].is_null());
        app.not_saved("quote-moss.png", "no room left".into());
        assert_eq!(app.trouble.as_deref(), Some("no room left"));
    }

    #[test]
    fn only_of_what_everybody_can_read() {
        let mut app = app();
        assert!(app.can_quote_card(&soup()));
        let mut hidden = soup();
        hidden["visibility"] = json!("hidden");
        assert!(!app.can_quote_card(&hidden));
        let mut gif = soup();
        gif["body"] = json!(" [gif:0b1c2d3e-0000-4000-8000-0123456789ab] ");
        assert!(!app.can_quote_card(&gif), "nothing to read on it");
        app.me = Some(json!({ "id": 9, "role": "admin" }));
        assert!(
            !app.can_quote_card(&soup()),
            "the team sees more than others"
        );
        app.me = Some(json!({ "id": 3, "role": "admin" }));
        assert!(app.can_quote_card(&soup()));
    }

    #[test]
    fn a_face_from_somewhere_else_is_not_asked_for() {
        let mut app = app();
        let mut one = soup();
        one["author"]["avatarUrl"] = json!("https://elsewhere.example/face.png");
        open(&mut app, "/posts/5", one);
        assert_eq!(
            asked(&act(&mut app, "openQuoteCard", json!([5]))).face,
            None
        );
    }
}
