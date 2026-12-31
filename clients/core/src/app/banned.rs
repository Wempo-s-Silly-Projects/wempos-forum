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

//! What a banned account sees instead of the forum: why, until when, and the
//! appeal. There's no session, so the name and the password go along with it.
//! `public/js/members/banned.js`.

use jiff::Timestamp;
use serde_json::{json, Value};

use super::{Answer, App, Ask, Door, Secret, Step};
use crate::error::ForumError;

const MOST: usize = 1000;

pub(super) struct Ban {
    reason: Option<String>,
    /// None: for good.
    until: Option<Timestamp>,
    case: Option<String>,
    text: String,
    /// The account has a second step, so its code goes along too.
    wants_code: bool,
    /// Sent and not answered yet. An older one can still come in after it.
    asked: Option<Box<Appeal>>,
    sent: bool,
}

/// What goes to the forum. The password is in here.
#[derive(Clone, Debug, PartialEq)]
pub struct Appeal {
    username: String,
    password: Secret,
    code: Option<Secret>,
    text: String,
}

impl Appeal {
    pub(crate) fn body(&self) -> Value {
        let mut body = json!({
            "username": self.username, "password": self.password.0, "body": self.text,
        });
        if let Some(code) = &self.code {
            body["code"] = code.0.clone().into();
        }
        body
    }
}

impl Ban {
    pub(super) fn read(answer: &Value) -> Self {
        let text = |name: &str| {
            let text = answer[name].as_str().filter(|text| !text.is_empty());
            text.map(str::to_owned)
        };
        let until = answer["expiresAt"].as_f64();
        Self {
            reason: text("reason"),
            until: until.and_then(|at| Timestamp::from_second(at as i64).ok()),
            case: text("caseId"),
            text: String::new(),
            wants_code: false,
            asked: None,
            sent: false,
        }
    }
}

impl Door {
    pub(super) fn write_appeal(&mut self, text: String) {
        if let Some(ban) = &mut self.ban {
            ban.text = text;
        }
    }

    fn appeal(&self) -> Option<Appeal> {
        let ban = self.ban.as_ref().filter(|ban| !ban.sent)?;
        let (username, text) = (self.username.trim(), ban.text.trim());
        let code = self.code.trim();
        let is_whole = !username.is_empty()
            && !self.password.is_empty()
            && !text.is_empty()
            && text.encode_utf16().count() <= MOST
            && !(ban.wants_code && code.is_empty());
        is_whole.then(|| Appeal {
            username: username.to_owned(),
            password: Secret(self.password.clone()),
            code: ban.wants_code.then(|| Secret(code.to_owned())),
            text: text.to_owned(),
        })
    }
}

impl App {
    pub(super) fn send_appeal(&mut self) -> Vec<Step> {
        let Some(door) = self.door.as_mut().filter(|door| !door.busy) else {
            return vec![];
        };
        let Some(appeal) = door.appeal() else {
            return vec![];
        };
        (door.busy, door.trouble) = (true, None);
        let appeal = Box::new(appeal);
        if let Some(ban) = &mut door.ban {
            ban.asked = Some(appeal.clone());
        }
        vec![Step::Ask(Ask::Appeal(appeal))]
    }

    pub(super) fn receive_appeal(
        &mut self,
        appeal: &Appeal,
        answer: Result<Answer, ForumError>,
    ) -> Vec<Step> {
        // Closed in between, or it's another sign-in by now.
        let Some(door) = &mut self.door else {
            return vec![];
        };
        let Some(ban) = &mut door.ban else {
            return vec![];
        };
        if ban.asked.as_deref() != Some(appeal) {
            return vec![];
        }
        ban.asked = None;
        door.busy = false;
        match answer {
            Ok(Answer::Appeal(Some(why))) => {
                ban.wants_code = true;
                door.trouble = Some(why);
                return vec![Step::Focus("code".into())];
            }
            Ok(_) => {
                ban.sent = true;
                (door.password, door.code) = (String::new(), String::new());
            }
            Err(error) => door.trouble = Some(error.message()),
        }
        vec![]
    }

    pub(super) fn show_own_ban(&self, door: &Door, ban: &Ban, now: Timestamp) -> Value {
        let say = |key: &str| self.say(key);
        let case = ban.case.as_deref();
        let until = ban.until.map(|until| {
            let time = self.words.left(until, now);
            self.words.fill("banned.reactivates", &[("time", &time)])
        });
        json!({
            "reason": ban.reason.clone().unwrap_or_else(|| say("banned.noReason")),
            "case": case.map(|id| self.words.fill("banned.caseId", &[("id", id)])),
            "until": until.unwrap_or_else(|| say("banned.noReactivation")),
            "text": ban.text,
            "count": format!("{} / {MOST}", ban.text.trim().encode_utf16().count()),
            "wantsCode": ban.wants_code,
            "ready": door.appeal().is_some(),
            "sent": ban.sent,
            "can": self.server().has("POST /api/appeals"),
        })
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::super::tests::{act, app, WINDOW};
    use super::*;

    fn banned(answer: Value) -> App {
        let mut app = app();
        act(&mut app, "openLink", json!(["/signin"]));
        act(&mut app, "typed", json!(["username", "moss"]));
        act(&mut app, "typed", json!(["password", " pw "]));
        let steps = act(&mut app, "signIn", json!([]));
        let [Step::Ask(ask)] = &steps[..] else {
            panic!("{steps:?}");
        };
        app.receive(ask, Err(ForumError::Banned(Box::new(answer))));
        app
    }

    #[test]
    fn a_banned_member_can_appeal() {
        let until = WINDOW.now.as_second() + 3 * 3600;
        let ban =
            json!({ "banned": true, "reason": "too loud", "expiresAt": until, "caseId": "K7" });
        let mut app = banned(ban);
        let door = app.view(&WINDOW)["door"].clone();
        assert_eq!(door["ban"]["reason"], "too loud");
        assert_eq!(door["ban"]["until"], "you're back in 3h 0m");
        assert!(door["ban"]["case"].as_str().expect("a case").contains("K7"));
        assert_eq!(door["ban"]["ready"], false);
        assert_eq!(
            act(&mut app, "sendAppeal", json!([])),
            [],
            "nothing typed yet"
        );
        act(&mut app, "typed", json!(["appeal", " sorry "]));
        assert_eq!(app.view(&WINDOW)["door"]["ban"]["ready"], true);
        let steps = act(&mut app, "signIn", json!([])); // what Enter does in every box
        let [Step::Ask(ask @ Ask::Appeal(appeal))] = &steps[..] else {
            panic!("{steps:?}");
        };
        let body = json!({ "username": "moss", "password": " pw ", "body": "sorry" });
        assert_eq!(appeal.body(), body);
        assert_eq!(act(&mut app, "sendAppeal", json!([])), [], "not twice");
        app.receive(ask, Ok(Answer::Appeal(Some("the code too".into()))));
        assert_eq!(
            act(&mut app, "sendAppeal", json!([])),
            [],
            "without the code"
        );
        act(&mut app, "typed", json!(["code", "123456"]));
        let steps = act(&mut app, "sendAppeal", json!([]));
        let [Step::Ask(ask @ Ask::Appeal(appeal))] = &steps[..] else {
            panic!("{steps:?}");
        };
        assert_eq!(appeal.body()["code"], "123456");
        app.receive(ask, Ok(Answer::Appeal(None)));
        let door = app.view(&WINDOW)["door"].clone();
        assert_eq!(
            (&door["ban"]["sent"], &door["typed"]["password"]),
            (&json!(true), &json!(""))
        );
        assert_eq!(act(&mut app, "sendAppeal", json!([])), []);
        assert_eq!(
            act(&mut app, "close", json!([])),
            [],
            "nobody was signed in"
        );
        assert!(app.view(&WINDOW)["door"].is_null());
        app.receive(ask, Ok(Answer::Appeal(None)));
        assert!(app.view(&WINDOW)["door"].is_null(), "too late");
    }

    #[test]
    fn an_answer_only_counts_for_its_own_appeal() {
        let mut app = banned(json!({ "banned": true }));
        act(&mut app, "typed", json!(["appeal", "sorry"]));
        let old = act(&mut app, "sendAppeal", json!([]));
        act(&mut app, "close", json!([]));
        act(&mut app, "openLink", json!(["/signin"]));
        act(&mut app, "typed", json!(["username", "fern"]));
        act(&mut app, "typed", json!(["password", "other"]));
        let steps = act(&mut app, "signIn", json!([]));
        let [Step::Ask(ask)] = &steps[..] else {
            panic!("{steps:?}");
        };
        app.receive(ask, Err(ForumError::Banned(Box::new(json!({})))));
        act(&mut app, "typed", json!(["appeal", "me too"]));
        let new = act(&mut app, "sendAppeal", json!([]));
        let ([Step::Ask(old)], [Step::Ask(new)]) = (&old[..], &new[..]) else {
            panic!("{old:?} {new:?}");
        };
        app.receive(old, Ok(Answer::Appeal(None)));
        assert_eq!(app.view(&WINDOW)["door"]["ban"]["sent"], false);
        app.receive(new, Ok(Answer::Appeal(None)));
        assert_eq!(app.view(&WINDOW)["door"]["ban"]["sent"], true);
    }

    #[test]
    fn a_ban_without_an_end_or_a_reason_says_so() {
        let app = banned(json!({ "banned": true, "reason": "", "expiresAt": null }));
        let ban = app.view(&WINDOW)["door"]["ban"].clone();
        assert_eq!(ban["reason"], "no reason was given.");
        assert_eq!(ban["until"], "no reactivation time set....");
        assert!(ban["case"].is_null());
        let app = banned(json!({ "banned": true, "expiresAt": 1e300 }));
        assert!(app.view(&WINDOW)["door"]["ban"].is_object());
    }
}
