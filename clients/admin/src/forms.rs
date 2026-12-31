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

//! The sheets that ask for something before they change it: what each one
//! asks, and what it sends to the forum.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::pages::{unhide, BRAND, REASONS, WATCHED};
use crate::pieces::{icon, list, plain, text, Call, Pen, Place};

const REASON: usize = 500;
const NOTE: usize = 1000;
const NAME: usize = 24;
const MOST_REASONS: usize = 10;
const MOST_POSTS: usize = 50;
const CONTENT_EXAMPLE: &str = "post:42";
/// 0 is for good.
const BAN_HOURS: [(&str, &str); 5] = [
    ("0", "desk.bans.durPermanent"),
    ("24", "desk.bans.dur1d"),
    ("72", "desk.bans.dur3d"),
    ("168", "desk.bans.dur7d"),
    ("720", "desk.bans.dur30d"),
];
const OUTCOMES: [(&str, &str); 4] = [
    ("removal", "modnotice.outcome.removal"),
    ("warning", "modnotice.outcome.warning"),
    ("ban", "modnotice.outcome.ban"),
    ("permanent_ban", "modnotice.outcome.permanentBan"),
];
const SEVERITIES: [(&str, &str); 3] = [
    ("light", "desk.cases.severity.light"),
    ("moderate", "desk.cases.severity.moderate"),
    ("severe", "desk.cases.severity.severe"),
];

/// Somebody else's reason to keep a post hidden.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Hold {
    pub id: i64,
    pub kind: String,
    /// This person can let go of it.
    pub loose: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Kind {
    SignIn,
    /// Signing in happens in the browser: only a button here.
    Browser,
    Code {
        challenge: String,
    },
    Address {
        origin: String,
    },
    /// Something without a way back.
    Sure {
        title: String,
        call: Box<Call>,
    },
    Ban {
        id: i64,
        name: String,
    },
    Unban {
        id: i64,
        name: String,
    },
    HideRecent {
        id: i64,
        name: String,
    },
    Promote {
        id: i64,
        name: String,
    },
    Demote {
        id: i64,
        name: String,
    },
    Note {
        id: i64,
        name: String,
    },
    FindMember,
    FindCase,
    FindHistory,
    OpenCase {
        name: String,
    },
    ConfirmCase {
        id: String,
    },
    AmendCase {
        id: String,
        outcome: String,
    },
    OverturnCase {
        id: String,
    },
    CaseNotes {
        id: String,
        seen: String,
        own: String,
    },
    Release {
        posts: Vec<i64>,
        holds: Vec<Hold>,
    },
    Silence,
    BulkHide,
    BulkRestore,
    MoveReply,
    NewTag,
    NewLink,
    WatchedWord,
    Rules,
    FilterAdd,
    FilterList,
    Branding,
    Fools,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Input {
    #[default]
    Text,
    Number,
    Password,
    /// Many lines.
    Area,
    /// One of these.
    Choice(Vec<Choice>),
    Tick,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Choice {
    pub value: String,
    pub text: String,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Field {
    pub name: String,
    pub label: String,
    pub help: Option<String>,
    pub input: Input,
    pub value: String,
    pub hint: String,
    pub most: usize,
    pub needed: bool,
}

impl Field {
    fn new(pen: &Pen, name: &str, label: &str, most: usize) -> Self {
        Self::said(name, pen.say(label), most)
    }

    fn said(name: &str, label: String, most: usize) -> Self {
        Self {
            name: name.to_owned(),
            label,
            most,
            ..Self::default()
        }
    }

    fn needed(mut self) -> Self {
        self.needed = true;
        self
    }

    fn value(mut self, value: &str) -> Self {
        self.value = value.to_owned();
        self
    }

    fn help(mut self, help: String) -> Self {
        self.help = Some(help);
        self
    }

    fn input(mut self, input: Input) -> Self {
        self.input = input;
        self
    }

    fn choice(self, pen: &Pen, choices: &[(&str, &str)]) -> Self {
        let first = choices[0].0;
        let all = choices.iter().map(|(value, label)| Choice {
            value: (*value).to_owned(),
            text: pen.say(label),
        });
        self.value(first).input(Input::Choice(all.collect()))
    }
}

/// A sheet as it stands on the screen.
#[derive(Debug, Clone, PartialEq)]
pub struct Form {
    pub kind: Kind,
    pub icon: String,
    pub title: String,
    pub lede: Option<String>,
    pub fields: Vec<Field>,
    pub send: String,
    pub look: &'static str,
    pub trouble: Option<String>,
}

/// What a filled-in sheet leads to.
#[derive(Debug, Clone, PartialEq)]
pub enum Then {
    Call(Call),
    Go(Place),
}

fn reason(pen: &Pen, name: &str, label: &str) -> Field {
    Field::said("reason", pen.fill(label, &[("username", name)]), REASON)
}

fn hours(pen: &Pen) -> Field {
    Field::new(pen, "hours", "desk.cases.hours", 5).input(Input::Number)
}

fn case_notes(pen: &Pen, seen: &str, own: &str) -> [Field; 2] {
    [
        Field::new(pen, "seen", "desk.cases.moderatorNote", NOTE)
            .input(Input::Area)
            .value(seen),
        Field::new(pen, "own", "desk.cases.staffNote", NOTE)
            .input(Input::Area)
            .value(own),
    ]
}

fn infraction(pen: &Pen, at: usize) -> [Field; 4] {
    let example = pen.fill("desk.cases.content", &[("example", CONTENT_EXAMPLE)]);
    [
        Field::new(pen, &format!("why{at}"), "desk.cases.reason", 0).choice(pen, &REASONS),
        Field::new(pen, &format!("severity{at}"), "desk.cases.severity", 0)
            .choice(pen, &SEVERITIES),
        Field::new(pen, &format!("details{at}"), "desk.cases.details", REASON),
        Field::said(&format!("content{at}"), example, 40),
    ]
}

impl Form {
    fn new(pen: &Pen, kind: Kind, name: &str, title: &str, send: &str, look: &'static str) -> Self {
        Self {
            kind,
            icon: icon(name),
            title: pen.say(title),
            lede: None,
            fields: vec![],
            send: pen.say(send),
            look,
            trouble: None,
        }
    }

    fn with(mut self, fields: impl IntoIterator<Item = Field>) -> Self {
        self.fields.extend(fields);
        self
    }

    fn lede(mut self, lede: String) -> Self {
        self.lede = Some(lede);
        self
    }

    /// The sheet for `kind`. `data` is what the open page read.
    pub fn open(kind: Kind, pen: &Pen, data: &[Value]) -> Self {
        let none = Value::Null;
        let first = data.first().unwrap_or(&none);
        let tick = |name: &str, label: &str| Field::new(pen, name, label, 0).input(Input::Tick);
        let new = |name, title, send, look| Self::new(pen, kind.clone(), name, title, send, look);
        match &kind {
            Kind::SignIn => new(
                "svgkit/log-in",
                "nav.moderationDesk",
                "common.signIn",
                "primary",
            )
            .with([
                Field::new(pen, "name", "auth.username", 100).needed(),
                Field::new(pen, "password", "auth.password", 1000)
                    .input(Input::Password)
                    .needed(),
            ]),
            Kind::Browser => new(
                "svgkit/log-in",
                "nav.moderationDesk",
                "door.inBrowser",
                "primary",
            )
            .lede(pen.say("door.browserNote")),
            Kind::Code { .. } => new(
                "svgkit/key-round",
                "auth.totpTitle",
                "common.signIn",
                "primary",
            )
            .with([Field::new(pen, "code", "twofa.codeOrBackup", 64).needed()]),
            Kind::Address { origin } => {
                let mut address = Field::said("address", pen.say("shell.brand"), 200)
                    .needed()
                    .value(origin);
                address.hint = "https://".into();
                new("svgkit/globe", "shell.brand", "common.save", "primary").with([address])
            }
            Kind::Sure { title, .. } => {
                let title = title.clone();
                new("svgkit/triangle-alert", &title, &title, "danger")
            }
            Kind::Ban { name, .. } => {
                let title = format!("{}: {name}", pen.say("desk.bans.banButton"));
                let mut form = new(
                    "svgkit/ban",
                    "desk.bans.banButton",
                    "desk.bans.banButton",
                    "danger",
                )
                .with([
                    reason(pen, name, "desk.bans.reasonLabel").needed(),
                    Field::new(pen, "hours", "desk.bans.durationLabel", 0)
                        .choice(pen, &BAN_HOURS)
                        .help(pen.say("desk.bans.durationHelp")),
                ]);
                form.title = title;
                // Only the owner can block a whole network.
                if pen.me.is_owner() {
                    form.fields.push(
                        tick("network", "desk.bans.ipLabel").help(pen.say("desk.bans.ipHelp")),
                    );
                }
                form
            }
            Kind::Unban { name, .. } => new(
                "svgkit/undo-2",
                "desk.bans.unbanMember",
                "desk.bans.unbanUser",
                "primary",
            )
            .with([reason(pen, name, "desk.bans.unbanReason").needed()]),
            Kind::HideRecent { name, .. } => {
                let label = pen.fill("desk.hideRecent.label", &[("username", name)]);
                new(
                    "lucide/eye-off",
                    "desk.hideRecent.button",
                    "desk.hideRecent.button",
                    "danger",
                )
                .with([Field::said("count", label, 2)
                    .input(Input::Number)
                    .needed()
                    .value("5")])
            }
            Kind::Promote { name, .. } => new(
                "svgkit/shield-user",
                "desk.reports.promoteButton",
                "desk.reports.promoteButton",
                "primary",
            )
            .with([reason(pen, name, "desk.reports.promoteReason")]),
            Kind::Demote { name, .. } => new(
                "svgkit/user-minus",
                "desk.reports.demoteButton",
                "desk.reports.demoteButton",
                "danger",
            )
            .with([reason(pen, name, "desk.reports.demoteReason")]),
            Kind::Note { name, .. } => new("pen", "desk.notes.title", "desk.notes.add", "primary")
                .lede(pen.say("desk.notes.hint"))
                .with([Field::said(
                    "body",
                    pen.fill("desk.notes.label", &[("username", name)]),
                    REASON,
                )
                .input(Input::Area)
                .needed()]),
            Kind::FindMember => new(
                "magnifier",
                "desk.bans.searchLabel",
                "desk.bans.searchButton",
                "primary",
            )
            .lede(pen.say("desk.bans.searchHelp"))
            .with([Field::new(pen, "name", "desk.cases.username", NAME).needed()]),
            Kind::FindCase => new(
                "magnifier",
                "desk.cases.findTitle",
                "desk.cases.findButton",
                "primary",
            )
            .with([Field::new(pen, "id", "desk.cases.caseId", 10).needed()]),
            Kind::FindHistory => new(
                "person",
                "desk.cases.lookupTitle",
                "desk.cases.lookupButton",
                "primary",
            )
            .with([Field::new(pen, "name", "desk.cases.username", NAME).needed()]),
            Kind::OpenCase { name } => {
                let mut form = new(
                    "svgkit/gavel",
                    "desk.cases.openTitle",
                    "desk.cases.openButton",
                    "danger",
                )
                .with([
                    Field::new(pen, "name", "desk.cases.username", NAME)
                        .needed()
                        .value(name),
                    Field::new(pen, "outcome", "desk.cases.outcome", 0).choice(pen, &OUTCOMES),
                    hours(pen),
                ])
                .with(infraction(pen, 0))
                .with(case_notes(pen, "", ""))
                .with([tick("remove", "desk.cases.removeContent")]);
                if pen.me.is_owner() {
                    form.fields.push(tick("network", "desk.cases.ipBan"));
                }
                form
            }
            Kind::ConfirmCase { .. } => new(
                "svgkit/check",
                "desk.cases.confirmButton",
                "desk.cases.confirmButton",
                "primary",
            )
            .with([
                hours(pen),
                Field::new(pen, "reason", "desk.cases.actionReason", REASON).needed(),
            ]),
            Kind::AmendCase { outcome, .. } => new(
                "pen",
                "desk.cases.amendButton",
                "desk.cases.amendButton",
                "primary",
            )
            .with([
                Field::new(pen, "outcome", "desk.cases.outcome", 0)
                    .choice(pen, &OUTCOMES)
                    .value(outcome),
                hours(pen),
                Field::new(pen, "reason", "desk.cases.actionReason", REASON).needed(),
            ]),
            Kind::OverturnCase { .. } => new(
                "svgkit/undo-2",
                "desk.cases.overturnButton",
                "desk.cases.overturnButton",
                "danger",
            )
            .with([Field::new(pen, "reason", "desk.cases.actionReason", REASON).needed()]),
            Kind::CaseNotes { seen, own, .. } => new(
                "svgkit/clipboard",
                "desk.cases.notesButton",
                "desk.cases.notesButton",
                "primary",
            )
            .with(case_notes(pen, seen, own)),
            Kind::Release { holds, .. } => {
                let fixed = holds
                    .iter()
                    .filter(|hold| !hold.loose && hold.kind == "case");
                let fixed: Vec<String> = fixed
                    .map(|hold| pen.fill("desk.holds.caseHold", &[("id", &hold.id.to_string())]))
                    .collect();
                let ticks = holds.iter().filter(|hold| hold.loose).map(|hold| {
                    let label = pen.fill(
                        "desk.holds.hold",
                        &[("kind", &hold.kind), ("id", &hold.id.to_string())],
                    );
                    Field::said(&format!("hold{}", hold.id), label, 0).input(Input::Tick)
                });
                let lede = [vec![pen.say("desk.holds.title")], fixed]
                    .concat()
                    .join("\n");
                new(
                    "svgkit/archive-restore",
                    "admin.restore",
                    "desk.holds.release",
                    "primary",
                )
                .lede(lede)
                .with(ticks)
                .with([Field::new(pen, "reason", "desk.holds.reason", REASON).needed()])
            }
            Kind::Silence => new(
                "svgkit/volume-x",
                "modules.label.silence",
                "staffTools.silence",
                "danger",
            )
            .with([
                Field::new(pen, "name", "staffTools.username", 40).needed(),
                Field::new(pen, "hours", "staffTools.hours", 4)
                    .input(Input::Number)
                    .needed(),
                Field::new(pen, "reason", "staffTools.reason", REASON).needed(),
            ]),
            Kind::BulkHide => new(
                "lucide/eye-off",
                "modules.label.bulkActions",
                "staffTools.hide",
                "danger",
            )
            .with([
                Field::new(pen, "ids", "staffTools.postIds", 700)
                    .input(Input::Area)
                    .needed(),
                Field::new(pen, "reason", "staffTools.reason", REASON),
            ]),
            Kind::BulkRestore => new(
                "svgkit/archive-restore",
                "staffTools.restore",
                "staffTools.restore",
                "primary",
            )
            .with([Field::new(pen, "ids", "staffTools.postIds", 700)
                .input(Input::Area)
                .needed()]),
            Kind::MoveReply => new(
                "svgkit/arrow-right",
                "staffTools.move",
                "staffTools.move",
                "primary",
            )
            .with([
                Field::new(pen, "reply", "staffTools.replyId", 12)
                    .input(Input::Number)
                    .needed(),
                Field::new(pen, "root", "staffTools.rootId", 12)
                    .input(Input::Number)
                    .needed(),
                Field::new(pen, "reason", "staffTools.reason", REASON),
            ]),
            Kind::NewTag => new("tag", "tags.create", "tags.create", "primary").with([
                Field::new(pen, "slug", "tags.slugLabel", NAME).needed(),
                Field::new(pen, "label", "tags.labelField", NAME).needed(),
            ]),
            Kind::NewLink => {
                let mut href = Field::new(pen, "href", "sidebarLinks.href", 300).needed();
                href.hint = "/c/general".into();
                new("link", "sidebarLinks.add", "sidebarLinks.add", "primary").with([
                    Field::new(pen, "label", "sidebarLinks.label", 40).needed(),
                    href,
                ])
            }
            Kind::WatchedWord => new("eye", "watchedWords.add", "watchedWords.add", "primary")
                .with([
                    Field::new(pen, "action", "watchedWords.actionLabel", 0).choice(pen, &WATCHED),
                    Field::new(pen, "word", "watchedWords.word", 50).needed(),
                    Field::new(pen, "replacement", "watchedWords.replacement", 500),
                ]),
            Kind::Rules => new(
                "scroll",
                "admin.section.rules",
                "admin.saveRules",
                "primary",
            )
            .with([Field::new(pen, "rules", "admin.rulesLabel", 1_000_000)
                .input(Input::Area)
                .value(text(&first["rules"]))]),
            Kind::FilterAdd => new(
                "svgkit/funnel",
                "desk.filter.bulkLabel",
                "desk.filter.bulkButton",
                "primary",
            )
            .with(
                [Field::new(pen, "entries", "desk.filter.bulkLabel", 262_144)
                    .input(Input::Area)
                    .needed()
                    .help(pen.say("desk.filter.bulkHelp"))],
            ),
            Kind::FilterList => new(
                "svgkit/funnel",
                "admin.section.filter",
                "desk.filter.saveButton",
                "primary",
            )
            .with([Field::new(pen, "words", "desk.filter.listLabel", 262_144)
                .input(Input::Area)
                .value(text(&first["words"]))
                .help(pen.say("desk.filter.listHelp"))]),
            Kind::Branding => new(
                "svgkit/sparkles",
                "admin.section.branding",
                "desk.branding.saveButton",
                "primary",
            )
            .with(BRAND.map(|(field, label)| {
                let most = first["limits"][field].as_u64().unwrap_or(200) as usize;
                let mut made =
                    Field::new(pen, field, label, most).value(text(&first["saved"][field]));
                made.hint = text(&first["defaults"][field]).to_owned();
                if field == "tagline" {
                    made = made.help(pen.say("desk.branding.taglineHelp"));
                }
                made
            })),
            Kind::Fools => {
                let off = data.get(1).is_some_and(|fools| fools["forcedOff"] == true);
                new(
                    "svgkit/party-popper",
                    "desk.fools.title",
                    "desk.fools.save",
                    "primary",
                )
                .with([tick("off", "desk.fools.offLabel").value(if off {
                    "on"
                } else {
                    ""
                })])
            }
        }
    }

    /// The fields that fit what is picked so far.
    pub fn shown(&self) -> impl Iterator<Item = &Field> {
        let picked = |name: &str| {
            self.fields
                .iter()
                .find(|field| field.name == name)
                .map(|field| field.value.as_str())
        };
        let hours = !matches!(
            picked("outcome"),
            Some("removal" | "warning" | "permanent_ban")
        );
        let replaced = matches!(picked("action"), None | Some("replace" | "link"));
        self.fields
            .iter()
            .filter(move |field| match field.name.as_str() {
                "hours" => hours,
                "replacement" => replaced,
                _ => true,
            })
    }

    /// "add another reason" on a case: how many there are, if there can be more.
    pub fn reasons(&self) -> Option<usize> {
        let many = self
            .fields
            .iter()
            .filter(|field| field.name.starts_with("why"))
            .count();
        (1..MOST_REASONS).contains(&many).then_some(many)
    }

    pub fn add_reason(&mut self, pen: &Pen) {
        if let Some(many) = self.reasons() {
            let last = self
                .fields
                .iter()
                .rposition(|field| field.name.starts_with("content"));
            let at = last.map_or(self.fields.len(), |at| at + 1);
            self.fields.splice(at..at, infraction(pen, many));
        }
    }

    pub fn set(&mut self, name: &str, value: &str) {
        if let Some(field) = self.fields.iter_mut().find(|field| field.name == name) {
            field.value = value.to_owned();
        }
    }

    pub fn flip(&mut self, name: &str) {
        if let Some(field) = self.fields.iter_mut().find(|field| field.name == name) {
            field.value = if field.value == "on" {
                String::new()
            } else {
                "on".into()
            };
        }
    }

    /// Everything that has to be filled in is.
    /// The first thing there is while nobody is signed in: no way back from it.
    pub fn is_door(&self) -> bool {
        matches!(self.kind, Kind::SignIn | Kind::Browser)
    }

    pub fn is_ready(&self) -> bool {
        self.shown()
            .all(|field| !field.needed || !field.value.trim().is_empty())
    }

    pub fn values(&self) -> HashMap<&str, &str> {
        self.fields
            .iter()
            .map(|field| (field.name.as_str(), field.value.as_str()))
            .collect()
    }

    /// What it sends, or why it can't. `now` is in seconds. The door's own
    /// sheets have nothing here: App::submit knows them.
    pub fn then(&self, pen: &Pen, now: i64) -> Result<Option<Then>, String> {
        let values = self.values();
        let raw = |name: &str| values.get(name).copied().unwrap_or_default();
        let get = |name: &str| raw(name).trim();
        let on = |name: &str| raw(name) == "on";
        let hours = || get("hours").parse::<i64>().ok().filter(|hours| *hours > 0);
        let user = |id: &i64, what: &str| format!("/api/admin/users/{id}/{what}");
        let case = |id: &str, what: &str| format!("/api/admin/cases/{id}/{what}");
        let or_null = |name: &str| Some(get(name)).filter(|text| !text.is_empty());
        Ok(Some(Then::Call(match &self.kind {
            Kind::SignIn | Kind::Browser | Kind::Code { .. } | Kind::Address { .. } => {
                return Ok(None)
            }
            Kind::Sure { call, .. } => (**call).clone(),
            Kind::Ban { id, .. } => {
                let mut body = json!({ "reason": raw("reason") });
                if let Some(hours) = hours() {
                    body["expiresAt"] = (now + hours * 3600).into();
                }
                if on("network") {
                    body["ipBan"] = true.into();
                }
                Call::post(user(id, "bans"), body).saying(if hours().is_some() {
                    "admin.msg.bannedTimed"
                } else {
                    "admin.msg.banned"
                })
            }
            Kind::Unban { id, .. } => Call::new(
                "DELETE",
                user(id, "bans"),
                Some(json!({ "reason": raw("reason") })),
            )
            .saying("admin.msg.unbanned"),
            Kind::HideRecent { id, name } => {
                let count = get("count")
                    .parse::<u64>()
                    .ok()
                    .filter(|count| (1..=MOST_POSTS as u64).contains(count));
                let count = count.ok_or_else(|| format!("1 – {MOST_POSTS}"))?;
                Call::post(user(id, "hide-recent"), json!({ "count": count }))
                    .counting("admin.msg.hidRecent", "hidden")
                    .asking(
                        pen.words
                            .count("desk.hideRecent.confirm", count)
                            .replace("{username}", name),
                    )
            }
            Kind::Promote { id, .. } | Kind::Demote { id, .. } => {
                let up = matches!(self.kind, Kind::Promote { .. });
                let body = or_null("reason")
                    .map_or_else(|| json!({}), |reason| json!({ "reason": reason }));
                let (what, said) = if up {
                    ("promote", "admin.msg.promoted")
                } else {
                    ("demote", "admin.msg.demoted")
                };
                Call::post(user(id, what), body).saying(said)
            }
            Kind::Note { id, .. } => Call::post(
                format!("/api/admin/members/{id}/notes"),
                json!({ "body": raw("body") }),
            )
            .saying("desk.notes.added"),
            Kind::FindMember => {
                return Ok(Some(Then::Go(Place::Found {
                    name: get("name").to_owned(),
                })))
            }
            Kind::FindCase => {
                return Ok(Some(Then::Go(Place::Case {
                    id: get("id").to_uppercase(),
                })))
            }
            Kind::FindHistory => {
                return Ok(Some(Then::Go(Place::History {
                    name: get("name").to_owned(),
                })))
            }
            Kind::OpenCase { .. } => {
                let many = self
                    .fields
                    .iter()
                    .filter(|field| field.name.starts_with("why"))
                    .count();
                let infractions = (0..many).map(|at| {
                    let part = |name: &str| get(&format!("{name}{at}"));
                    let mut one = json!({ "reason": part("why"), "severity": part("severity") });
                    if !part("details").is_empty() {
                        one["details"] = part("details").into();
                    }
                    if !part("content").is_empty() {
                        let content = read_content(part("content")).ok_or_else(|| {
                            pen.fill("desk.cases.contentInvalid", &[("example", CONTENT_EXAMPLE)])
                        })?;
                        one.as_object_mut().expect("made above").extend(content);
                    }
                    Ok(one)
                });
                let outcome = get("outcome");
                let mut body = json!({
                    "username": get("name"), "outcome": outcome, "infractions": infractions.collect::<Result<Vec<_>, String>>()?,
                    "moderatorNote": or_null("seen"), "staffNote": or_null("own"), "removeContent": on("remove"), "ipBan": on("network"),
                });
                if outcome == "ban" {
                    body["hours"] = hours().into();
                }
                Call::post("/api/admin/cases", body).opening_case()
            }
            Kind::ConfirmCase { id } | Kind::AmendCase { id, .. } | Kind::OverturnCase { id } => {
                let mut body = json!({ "reason": get("reason") });
                if let Some(hours) =
                    hours().filter(|_| self.shown().any(|field| field.name == "hours"))
                {
                    body["hours"] = hours.into();
                }
                let what = match &self.kind {
                    Kind::ConfirmCase { .. } => "confirm",
                    Kind::OverturnCase { .. } => "overturn",
                    _ => {
                        body["outcome"] = get("outcome").into();
                        "amend"
                    }
                };
                Call::post(case(id, what), body).saying("desk.cases.saved")
            }
            Kind::CaseNotes { id, .. } => Call::new(
                "PATCH",
                case(id, "notes"),
                Some(json!({ "moderatorNote": get("seen"), "staffNote": get("own") })),
            )
            .saying("desk.cases.saved"),
            Kind::Release { posts, holds } => {
                let ticked = holds
                    .iter()
                    .map(|hold| hold.id)
                    .filter(|id| on(&format!("hold{id}")))
                    .collect();
                unhide(json!(posts), Some((ticked, get("reason").to_owned())))
            }
            Kind::Silence => Call::post(
                "/api/admin/silence",
                json!({ "username": get("name"), "hours": hours(), "reason": raw("reason") }),
            )
            .saying("watchedWords.saved"),
            Kind::BulkHide | Kind::BulkRestore => {
                let ids = post_numbers(raw("ids")).ok_or_else(|| pen.say("staffTools.postIds"))?;
                if self.kind == Kind::BulkRestore {
                    unhide(json!(ids), None)
                } else {
                    Call::post(
                        "/api/admin/bulk-hide",
                        json!({ "ids": ids, "reason": raw("reason") }),
                    )
                    .reading(
                        "staffTools.bulkDone",
                        &[("count", "hidden"), ("skipped", "skipped")],
                    )
                }
            }
            Kind::MoveReply => {
                let id = |name: &str| get(name).parse::<i64>().ok();
                Call::post("/api/admin/move-reply", json!({ "replyId": id("reply"), "rootId": id("root"), "reason": raw("reason") })).saying("staffTools.moved")
            }
            Kind::NewTag => Call::post(
                "/api/admin/tags",
                json!({ "slug": get("slug"), "label": raw("label") }),
            )
            .saying("tags.created"),
            Kind::NewLink => {
                let href = get("href");
                if !(href.starts_with("https://")
                    || (href.starts_with('/') && !href.starts_with("//")))
                {
                    return Err(pen.say("sidebarLinks.invalid"));
                }
                Call::post(
                    "/api/sidebar-links",
                    json!({ "scope": "community", "label": get("label"), "href": href }),
                )
                .saying("sidebarLinks.saved")
            }
            Kind::WatchedWord => {
                let action = get("action");
                let swap = if ["replace", "link"].contains(&action) {
                    get("replacement")
                } else {
                    ""
                };
                Call::new(
                    "PUT",
                    "/api/admin/watched-words",
                    Some(json!({ "action": action, "word": get("word"), "replacement": swap })),
                )
                .saying("watchedWords.saved")
            }
            Kind::Rules => Call::post("/api/rules", raw("rules").into()).saying("pages.rulesSaved"),
            Kind::FilterAdd => Call::post(
                "/api/admin/filter/entries",
                json!({ "entries": raw("entries") }),
            )
            .counting("admin.msg.filterAdded", "added")
            .counting("admin.msg.filterSkipped", "skipped"),
            Kind::FilterList => Call::new(
                "PUT",
                "/api/admin/filter",
                Some(json!({ "words": raw("words") })),
            )
            .saying("admin.msg.filterSaved"),
            Kind::Branding => Call::post(
                "/api/admin/branding",
                json!({ "name": raw("name"), "tagline": raw("tagline"), "footer": raw("footer") }),
            )
            .saying("admin.msg.brandingSaved"),
            Kind::Fools => Call::post(
                "/api/admin/saturday-fools",
                json!({ "forcedOff": on("off") }),
            )
            .saying("admin.msg.foolsSaved"),
        })))
    }
}

/// The sheet to let go of what others hold, if there's anything in it for this person.
pub fn holds(still_held: &[Value]) -> Option<Kind> {
    let all = || still_held.iter().flat_map(|post| list(&post["holds"]));
    let holds: Vec<Hold> = all()
        .map(|hold| Hold {
            id: hold["id"].as_i64().unwrap_or_default(),
            kind: plain(&hold["holderKind"]),
            loose: hold["mayRelease"] == true,
        })
        .collect();
    let posts = still_held
        .iter()
        .filter_map(|post| post["postId"].as_i64())
        .collect();
    holds
        .iter()
        .any(|hold| hold.loose)
        .then_some(Kind::Release { posts, holds })
}

/// "profile:7:bio" as the forum wants it, or nothing when it's no such thing.
fn read_content(text: &str) -> Option<serde_json::Map<String, Value>> {
    const KINDS: [&str; 7] = [
        "post", "reply", "lobby", "dm", "group_dm", "wall", "profile",
    ];
    let mut parts = text.split(':');
    let kind = parts.next().filter(|kind| KINDS.contains(kind))?;
    let id = parts
        .next()
        .filter(|id| id.len() <= 15 && id.bytes().all(|byte| byte.is_ascii_digit()))?;
    let mut content = serde_json::Map::from_iter([
        ("contentKind".to_owned(), kind.into()),
        ("contentId".to_owned(), id.parse::<i64>().ok()?.into()),
    ]);
    if let Some(part) = parts.next() {
        ["bio", "status", "custom_css"]
            .contains(&part)
            .then(|| content.insert("field".to_owned(), part.into()))?;
    }
    parts.next().is_none().then_some(content)
}

/// "12, 15 18" as numbers; nothing when anything else is in there, or too many.
fn post_numbers(text: &str) -> Option<Vec<u64>> {
    let parts: Vec<&str> = text
        .split(|letter: char| letter == ',' || letter.is_whitespace())
        .filter(|part| !part.is_empty())
        .collect();
    if parts.is_empty() || parts.len() > MOST_POSTS {
        return None;
    }
    let mut numbers = Vec::new();
    for part in parts {
        let number = part
            .parse()
            .ok()
            .filter(|number| *number > 0 && part.len() <= 12)?;
        if !numbers.contains(&number) {
            numbers.push(number);
        }
    }
    Some(numbers)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_a_case_is_about() {
        assert_eq!(
            Value::Object(read_content("profile:7:bio").expect("fits")),
            json!({ "contentKind": "profile", "contentId": 7, "field": "bio" })
        );
        for wrong in [
            "post",
            "post:x",
            "post:1:hat",
            "post:1:bio:2",
            "hat:1",
            "post:-1",
        ] {
            assert_eq!(read_content(wrong), None, "{wrong}");
        }
    }

    #[test]
    fn reads_post_numbers() {
        assert_eq!(post_numbers("12, 15 18\n12"), Some(vec![12, 15, 18]));
        assert_eq!(
            [
                post_numbers(""),
                post_numbers("1 x"),
                post_numbers("0"),
                post_numbers(&"1 ".repeat(51))
            ],
            [None, None, None, None]
        );
    }
}
