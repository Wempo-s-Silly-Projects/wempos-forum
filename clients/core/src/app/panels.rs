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

//! What each panel of the settings says. A panel is only data: a title, a
//! note and pieces of a few kinds, so one part of the screen draws all of
//! them. What its buttons do is in `settings.rs`.

use serde_json::{json, Value};

use super::fun::SWITCHES;
use super::settings::{answer_text, array, number_of, text_of, BOX, LINKS};
use super::translate::SWITCH;
use super::App;
use crate::profile::SOCIALS;
use crate::settings::hard_to_read;

const FEW_CODES: u64 = 3;

const ACCENTS: [(&str, &str); 8] = [
    ("", "profileEditor.colorDefault"),
    ("#3f8a63", "profileEditor.colorForest"),
    ("#d05f4c", "profileEditor.colorCoral"),
    ("#d9a627", "profileEditor.colorGold"),
    ("#4d8fc4", "profileEditor.colorSky"),
    ("#8b6cc4", "profileEditor.colorViolet"),
    ("#c95f86", "profileEditor.colorRose"),
    ("#3d9aa0", "profileEditor.colorTeal"),
];
const HEADERS: [(&str, &str); 5] = [
    ("", "profile2.headerNone"),
    ("tint", "profile2.headerTint"),
    ("dots", "profile2.headerDots"),
    ("stripes", "profile2.headerStripes"),
    ("grid", "profile2.headerGrid"),
];
const EXPIRY: [(&str, &str); 5] = [
    ("never", "status.expiryNever"),
    ("1h", "status.expiryHour"),
    ("4h", "status.expiryFourHours"),
    ("today", "status.expiryToday"),
    ("week", "status.expiryWeek"),
];
const STEPS: [(&str, &str); 5] = [
    ("bio", "tutorial.step.bio"),
    ("avatar", "tutorial.step.avatar"),
    ("post", "tutorial.step.post"),
    ("reply", "tutorial.step.reply"),
    ("bookmark", "tutorial.step.bookmark"),
];
const SIZES: [(&str, &str); 3] = [
    ("default", "feed.textSizeDefault"),
    ("large", "feed.textSizeLarge"),
    ("larger", "feed.textSizeLarger"),
];
const SPACINGS: [(&str, &str); 3] = [
    ("default", "readingComfort.lineSpacingDefault"),
    ("relaxed", "readingComfort.lineSpacingRelaxed"),
    ("spacious", "readingComfort.lineSpacingSpacious"),
];
const FONTS: [(&str, &str); 2] = [
    ("default", "readingComfort.fontDefault"),
    ("standard", "readingComfort.fontStandard"),
];
const CONTRASTS: [(&str, &str); 3] = [
    ("auto", "readingComfort.contrastAuto"),
    ("on", "readingComfort.contrastOn"),
    ("off", "readingComfort.contrastOff"),
];
const KINDS: [(&str, &str); 5] = [
    ("reply", "notifPrefs.kindReply"),
    ("subscription", "notifPrefs.kindSubscription"),
    ("mention", "notifPrefs.kindMention"),
    ("follow_thread", "notifPrefs.kindFollowThread"),
    ("invite_joined", "notifPrefs.kindInviteJoined"),
];
const SCOPES: [(&str, &str); 8] = [
    ("whoami", "apiKeys.scope.whoami"),
    ("unread", "apiKeys.scope.unread"),
    ("read", "apiKeys.scope.read"),
    ("post", "apiKeys.scope.post"),
    ("reply", "common.reply"),
    ("react", "apiKeys.scope.react"),
    ("notifications", "notificationsPage.title"),
    ("saves", "feed.savedTitle"),
];
const EVENTS: [(&str, &str); 4] = [
    ("post", "boardWatch.first"),
    ("reply", "feed.repliesTitle"),
    ("mention", "notifPrefs.kindMention"),
    ("report", "admin.section.allReports"),
];
const OUTCOMES: [(&str, &str); 4] = [
    ("removal", "modnotice.outcome.removal"),
    ("warning", "modnotice.outcome.warning"),
    ("ban", "modnotice.outcome.ban"),
    ("permanent_ban", "modnotice.outcome.permanentBan"),
];
const STATES: [(&str, &str); 3] = [
    ("active", "modnotice.status.active"),
    ("pending_review", "modnotice.status.pendingReview"),
    ("overturned", "modnotice.status.overturned"),
];
const REASONS: [(&str, &str); 9] = [
    ("spam", "modnotice.reason.spam"),
    ("advertising", "modnotice.reason.advertising"),
    ("harassment", "modnotice.reason.harassment"),
    ("hate", "modnotice.reason.hate"),
    ("nsfw", "modnotice.reason.nsfw"),
    ("personal_info", "modnotice.reason.personalInfo"),
    ("ban_evasion", "modnotice.reason.banEvasion"),
    ("impersonation", "modnotice.reason.impersonation"),
    ("other", "modnotice.reason.other"),
];
// ---- The pieces a panel is made of

fn quiet(text: String) -> Value {
    json!({ "kind": "text", "text": text, "look": "muted" })
}

fn plain(text: String) -> Value {
    json!({ "kind": "text", "text": text })
}

fn button(id: &str, label: String, icon: &str) -> Value {
    json!({ "id": id, "label": label, "icon": icon })
}

fn main_button(id: &str, label: String, icon: &str) -> Value {
    json!({ "id": id, "label": label, "icon": icon, "look": "primary" })
}

fn buttons(all: Vec<Value>) -> Value {
    json!({ "kind": "buttons", "buttons": all })
}

/// A text that's there to be copied.
fn to_copy(label: String, text: &str) -> Value {
    json!({ "kind": "copy", "label": label, "text": text })
}

struct Panel {
    key: &'static str,
    icon: &'static str,
    title: String,
    note: Option<String>,
    items: Vec<Value>,
}

/// A box to fill in. `sends`: the button that Enter presses.
struct Line<'a> {
    name: &'a str,
    label: String,
    kind: &'static str,
    most: usize,
    help: Option<String>,
    sends: &'a str,
}

impl App {
    pub(super) fn panels(&self, group: &str) -> Vec<Value> {
        let panels = match group {
            "profile" => vec![
                self.profile_panel(),
                self.accent_panel(),
                self.header_panel(),
                self.status_panel(),
                self.avatar_panel(),
                self.fields_panel(),
                self.tutorial_panel(),
                self.css_panel(),
            ],
            "account" => vec![
                self.upgrade_panel(),
                self.hidden_panel(),
                self.fediverse_panel(),
                self.data_panel(),
                self.delete_panel(),
            ],
            "security" => vec![
                self.password_panel(),
                self.devices_panel(),
                self.keys_panel(),
                self.hooks_panel(),
            ],
            "twofactor" => vec![
                self.two_step_panel(),
                self.codes_panel(),
                self.passkeys_panel(),
            ],
            "appearance" => vec![
                Some(self.look_panel()),
                self.translate_panel(),
                self.links_panel(),
            ],
            "fun" => vec![self.fun_panel(), self.emoji_panel()],
            "notifications" => vec![self.kinds_panel(), self.cards_panel()],
            "people" => vec![
                self.blocks_panel(),
                self.following_panel(),
                self.presence_panel(),
                self.invite_panel(),
            ],
            _ => vec![self.cases_panel()],
        };
        let shown = panels.into_iter().flatten();
        shown.map(|panel| self.show_panel(panel)).collect()
    }

    fn show_panel(&self, panel: Panel) -> Value {
        let said = self.settings.said.get(panel.key);
        let mut items = panel.items;
        items.retain(|item| !item.is_null());
        json!({
            "key": panel.key,
            "icon": panel.icon,
            "title": panel.title,
            "note": panel.note,
            "items": items,
            "busy": self.settings.busy.contains(panel.key),
            "said": said.map(|(_, text)| text),
            "good": said.is_some_and(|(good, _)| *good),
        })
    }

    fn panel(
        &self,
        key: &'static str,
        icon: &'static str,
        title: &str,
        note: Option<&str>,
        items: Vec<Value>,
    ) -> Option<Panel> {
        Some(Panel {
            key,
            icon,
            title: self.say(title),
            note: note.map(|note| self.say(note)),
            items,
        })
    }

    /// Whoever signed in through the browser does this one on the website: the
    /// app has no password to give, and the forum takes none from it.
    fn on_website(&self, group: &str, label: &str) -> Value {
        json!({ "kind": "outside", "href": format!("/?settings={group}"), "label": self.say(label) })
    }

    /// The panel is there, and its list is on its way or didn't come.
    fn waiting(&self, source: &str) -> Vec<Value> {
        match self.settings.failed.get(source) {
            Some(why) => vec![json!({ "kind": "failed", "text": why })],
            None => vec![json!({ "kind": "loading" })],
        }
    }

    fn line(&self, line: &Line<'_>, known: &str) -> Value {
        json!({
            "kind": line.kind,
            "name": format!("{BOX}{}", line.name),
            "label": line.label,
            "help": line.help,
            "most": line.most,
            "value": self.typed_or(line.name, known),
            "sends": line.sends,
        })
    }

    fn password_line(&self, name: &str, label: &str, sends: &str) -> Value {
        let line = Line {
            name,
            label: self.say(label),
            kind: "password",
            most: 128,
            help: None,
            sends,
        };
        self.line(&line, "")
    }

    fn code_line(&self, name: &str, label: &str, help: Option<&str>, sends: &str) -> Value {
        let line = Line {
            name,
            label: self.say(label),
            kind: "line",
            most: 16,
            help: help.map(|help| self.say(help)),
            sends,
        };
        self.line(&line, "")
    }

    fn flip_line(&self, id: &str, label: String, on: bool, help: Option<&str>) -> Value {
        let help = help.map(|help| self.say(help));
        json!({ "kind": "switch", "id": id, "label": label, "on": on, "help": help })
    }

    fn choice(
        &self,
        id: &str,
        label: &str,
        all: &[(&str, &str)],
        now: &str,
        help: Option<&str>,
    ) -> Value {
        let options: Vec<Value> = all
            .iter()
            .map(|(value, key)| {
                json!({ "value": value, "label": self.say(key), "picked": *value == now })
            })
            .collect();
        json!({
            "kind": "choice",
            "id": id,
            "label": self.say(label),
            "options": options,
            "help": help.map(|help| self.say(help)),
        })
    }

    /// A warning, never a refusal, with a button for a better color.
    fn color_note(&self, color: &str, banner: bool, uses: &str) -> Value {
        let Some((key, ratio, better)) = hard_to_read(color.trim(), banner) else {
            return Value::Null;
        };
        let label = self
            .words
            .fill("profile2.contrastUse", &[("color", &better)]);
        json!({
            "kind": "warning",
            "text": self.words.fill(key, &[("ratio", &ratio)]),
            "color": better,
            "button": button(&format!("{uses}:{better}"), label, "palette"),
        })
    }

    fn profile_panel(&self) -> Option<Panel> {
        const TITLE: &str = "profileEditor.title";
        let Some(me) = self.settings.known.get("profile") else {
            let waiting = self.waiting("profile");
            return self.panel("profile", "pen", TITLE, None, waiting);
        };
        let line = |name: &'static str, kind, most, label: &str, help: &str| {
            let line = Line {
                name,
                label: self.say(label),
                kind,
                most,
                help: Some(self.say(help)),
                sends: if kind == "text-box" { "" } else { "profile" },
            };
            self.line(&line, text_of(&me[name]))
        };
        let color = self.typed_or("bannerColor", text_of(&me["bannerColor"]));
        let mut items = vec![line(
            "bio",
            "text-box",
            10_000,
            "profileEditor.bio",
            "profileEditor.bioHelp",
        )];
        if self.server().has("PUT /api/me/pronouns") {
            items.push(line(
                "pronouns",
                "line",
                24,
                "profileEditor.pronouns",
                "profileEditor.pronounsHelp",
            ));
        }
        items.extend([
            line(
                "flair",
                "line",
                32,
                "profileEditor.flair",
                "profileEditor.flairHelp",
            ),
            line(
                "bannerText",
                "line",
                80,
                "profileEditor.bannerText",
                "profileEditor.bannerTextHelp",
            ),
            line(
                "bannerColor",
                "color",
                7,
                "profileEditor.bannerColor",
                "profileEditor.bannerColorHelp",
            ),
            self.color_note(color, true, "use-banner"),
        ]);
        let mut open = vec![];
        let mut names = vec![];
        for (key, name, ..) in SOCIALS {
            let boxed = format!("social-{key}");
            let known = text_of(&me["socials"][key]);
            let is_open = !known.is_empty() || self.settings.typed.contains_key(&boxed);
            names.push(json!({ "value": key, "label": name, "picked": is_open }));
            if !is_open {
                continue;
            }
            let help = if key == "polytoria" {
                self.say("profileEditor.polytoriaHelp")
            } else {
                let values = [("platform", name)];
                self.words.fill("profileEditor.handleHelp", &values)
            };
            let line = Line {
                name: &boxed,
                label: name.to_owned(),
                kind: "line",
                most: 120,
                help: Some(help),
                sends: "profile",
            };
            open.push(self.line(&line, known));
        }
        items.push(json!({ "kind": "choice", "id": "social", "label": self.say("settings.elsewhere"), "options": names, "adds": true }));
        items.extend(open);
        items.push(quiet(self.say("profileEditor.paymentNote")));
        let save = main_button("profile", self.say("profileEditor.save"), "save");
        items.push(buttons(vec![save]));
        self.panel("profile", "pen", TITLE, None, items)
    }

    fn accent_panel(&self) -> Option<Panel> {
        let me = self.settings.known.get("profile")?;
        let now = text_of(&me["profileAccent"]).to_lowercase();
        let options: Vec<Value> = ACCENTS
            .iter()
            .map(|(color, key)| {
                json!({ "value": color, "label": self.say(key), "picked": *color == now, "color": color })
            })
            .collect();
        let line = Line {
            name: "accent",
            label: self.say("profileEditor.customColor"),
            kind: "color",
            most: 7,
            help: Some(self.say("profileEditor.customColorTitle")),
            sends: "accent",
        };
        let color = self.typed_or("accent", &now);
        let items = vec![
            json!({ "kind": "choice", "id": "accent", "options": options }),
            self.line(&line, &now),
            self.color_note(color, false, "use-accent"),
            buttons(vec![button("accent", self.say("common.save"), "save")]),
        ];
        self.panel("accent", "palette", "profileEditor.colorTitle", None, items)
    }

    fn header_panel(&self) -> Option<Panel> {
        let me = self.settings.known.get("profile")?;
        if !self.server().has("PUT /api/me/profile-header") {
            return None;
        }
        let now = text_of(&me["profileHeader"]);
        let options: Vec<Value> = HEADERS
            .iter()
            .map(|(value, key)| json!({ "value": value, "label": self.say(key), "picked": *value == now }))
            .collect();
        let items = vec![json!({ "kind": "choice", "id": "header", "options": options })];
        self.panel("header", "image", "profile2.headerLabel", None, items)
    }

    fn css_panel(&self) -> Option<Panel> {
        let me = self.settings.known.get("profile")?;
        if !self.server().has("POST /api/me/css") {
            return None;
        }
        let css = text_of(&me["customCssRaw"]);
        let line = Line {
            name: "css",
            label: self.say("profileEditor.cssLabel"),
            kind: "code",
            most: 20_000,
            help: None,
            sends: "",
        };
        let mut line = self.line(&line, css);
        line["placeholder"] = self.say("profileEditor.cssPlaceholder").into();
        // The title says it already.
        line["bare"] = true.into();
        let items = vec![
            line,
            buttons(vec![
                main_button("css", self.say("profileEditor.cssSave"), "save"),
                button("drop-css", self.say("profileEditor.cssRemove"), "trash"),
            ]),
        ];
        let note = Some("profileEditor.cssNote");
        self.panel("css", "code", "profileEditor.cssLabel", note, items)
    }

    fn status_panel(&self) -> Option<Panel> {
        let me = self.settings.known.get("profile")?;
        if !self.server().has("PUT /api/me/status") {
            return None;
        }
        let status = &me["status"];
        let line = |name: &'static str, label: &str, most| {
            let field = name.trim_start_matches("status-");
            let line = Line {
                name,
                label: self.say(label),
                kind: "line",
                most,
                help: None,
                sends: "status",
            };
            self.line(&line, text_of(&status[field]))
        };
        let expiry = self.typed_or("status-expiry", "never");
        let mut last = vec![main_button("status", self.say("status.save"), "smile")];
        if status.is_object() {
            last.push(button("drop-status", self.say("status.clear"), "cross"));
        }
        let items = vec![
            line("status-emoji", "status.emojiLabel", 16),
            line("status-text", "status.textLabel", 60),
            self.choice(
                "pick:status-expiry",
                "status.expiryLabel",
                &EXPIRY,
                expiry,
                None,
            ),
            buttons(last),
        ];
        self.panel("status", "smile", "status.label", None, items)
    }

    fn avatar_panel(&self) -> Option<Panel> {
        self.server().has("POST /api/me/avatar").then_some(())?;
        let items = vec![
            json!({ "kind": "face", "text": self.say("profile.pictureLabel") }),
            buttons(vec![main_button(
                "avatar",
                self.say("profile.uploadPicture"),
                "upload",
            )]),
        ];
        let note = Some("profile.pictureNote");
        self.panel("avatar", "image", "profile.pictureTitle", note, items)
    }

    fn fields_panel(&self) -> Option<Panel> {
        let known = self.settings.known.get("fields")?;
        let mut items = vec![];
        for field in array(&known["fields"]) {
            let id = number_of(&field["id"]);
            let Some(label) = field["label"].as_str().filter(|label| !label.is_empty()) else {
                continue;
            };
            let before = answer_text(&known["values"][&id]);
            let locked = field["editable"] == false;
            let mut notes = vec![];
            if field["showOnProfile"] == false {
                notes.push(self.say("userFields.private"));
            }
            if locked {
                notes.push(self.say(if before.is_empty() {
                    "userFields.lockOnce"
                } else {
                    "userFields.locked"
                }));
            }
            let help = Some(notes.join(" \u{b7} ")).filter(|help| !help.is_empty());
            let name = format!("field-{id}");
            let now = self.typed_or(&name, &before);
            if locked && !before.is_empty() {
                let answer = match before.as_str() {
                    "1" if field["kind"] == "checkbox" => self.say("userFields.yes"),
                    answer => answer.to_owned(),
                };
                items.push(
                    json!({ "kind": "row", "title": label, "about": answer, "help": help, "icon": "lock", "buttons": [] }),
                );
                continue;
            }
            items.push(match field["kind"].as_str() {
                Some("checkbox") => json!({
                    "kind": "switch", "id": format!("tick:{name}"), "label": label, "on": now == "1", "help": help,
                }),
                Some("dropdown") => {
                    let none = json!({ "value": "", "label": self.say("userFields.noAnswer"), "picked": now.is_empty() });
                    let options = array(&field["options"]).filter_map(Value::as_str);
                    let options = options.map(|option| {
                        json!({ "value": option, "label": option, "picked": option == now })
                    });
                    let options: Vec<Value> = std::iter::once(none).chain(options).collect();
                    json!({ "kind": "choice", "id": format!("pick:{name}"), "label": label, "options": options, "help": help })
                }
                Some("text") => {
                    let line = Line {
                        name: &name,
                        label: label.to_owned(),
                        kind: "line",
                        most: 200,
                        help,
                        sends: "fields",
                    };
                    self.line(&line, &before)
                }
                _ => continue,
            });
        }
        if items.is_empty() {
            return None;
        }
        let save = main_button("fields", self.say("userFields.save"), "save");
        items.push(buttons(vec![save]));
        let note = Some("userFields.hint");
        self.panel("fields", "person", "userFields.title", note, items)
    }

    fn tutorial_panel(&self) -> Option<Panel> {
        let known = self.settings.known.get("tutorial")?;
        let steps: Vec<(bool, String)> = array(&known["steps"])
            .filter_map(|step| {
                let (_, key) = STEPS.iter().find(|(id, _)| step["id"] == *id)?;
                Some((step["done"] == true, self.say(key)))
            })
            .collect();
        let done = steps.iter().filter(|(done, _)| *done).count();
        let (count, total) = (done.to_string(), steps.len().to_string());
        let values = [("count", count.as_str()), ("total", total.as_str())];
        let mut items = vec![quiet(self.words.fill("tutorial.progress", &values))];
        items.extend(
            steps
                .iter()
                .map(|(done, text)| json!({ "kind": "step", "text": text, "done": done })),
        );
        if !steps.is_empty() && done == steps.len() {
            items.push(plain(self.say("tutorial.allDone")));
        }
        let note = Some("tutorial.intro");
        self.panel("tutorial", "compass", "tutorial.title", note, items)
    }

    fn upgrade_panel(&self) -> Option<Panel> {
        let status = &self.me.as_ref()?["accountsV2"];
        let deadline = status["deadline"].as_i64()?;
        let passed = status["deadlinePassed"] == true;
        let is_old = status["version"] == 1;
        // The last whole day: the second before the deadline.
        let last = jiff::Timestamp::from_second(deadline - 1).ok()?;
        let day = self.words.on_day(last);
        let day = [("date", day.as_str())];
        let note = match (is_old, passed) {
            (false, _) => self.say("accountsV2.panelDone"),
            (true, true) => self.say("accountsV2.panelNoteLate"),
            (true, false) => self.words.fill("accountsV2.panelNote", &day),
        };
        let mut items = vec![];
        if is_old && self.came_by_browser() {
            items.push(self.on_website("account", "accountsV2.upgradeButton"));
        } else if is_old {
            if !passed {
                let text = self.words.fill("accountsV2.perkBadge", &day);
                items.push(json!({ "kind": "step", "text": text, "done": true }));
            }
            for key in ["accountsV2.perkPassword", "accountsV2.perkFirst"] {
                items.push(json!({ "kind": "step", "text": self.say(key), "done": true }));
            }
            items.extend([
                self.password_line("upgrade-password", "feed.currentPassword", "upgrade"),
                self.password_line("upgrade-new", "feed.newPassword", "upgrade"),
                buttons(vec![main_button(
                    "upgrade",
                    self.say("accountsV2.upgradeButton"),
                    "sparkles",
                )]),
            ]);
        }
        Some(Panel {
            key: "upgrade",
            icon: "sparkles",
            title: self.say("accountsV2.panelTitle"),
            note: Some(note),
            items,
        })
    }

    /// Whoever is hidden can always come back.
    fn hidden_panel(&self) -> Option<Panel> {
        if !self.sources("account").contains(&"hidden") {
            return None;
        }
        let items = match self.settings.known.get("hidden") {
            Some(known) => {
                let hidden = known["hidden"] == true;
                let label = self.say("hideProfile.toggle");
                let mut switch = self.flip_line("hidden", label, hidden, None);
                switch["off"] = (known["allowed"] != true && !hidden).into();
                vec![switch]
            }
            None => self.waiting("hidden"),
        };
        let note = Some("hideProfile.note");
        self.panel("hidden", "eyeOff", "hideProfile.title", note, items)
    }

    fn fediverse_panel(&self) -> Option<Panel> {
        let known = self.settings.known.get("fediverse")?;
        if known["allowed"] != true {
            return None;
        }
        let label = self.say("outside.me.toggle");
        let items = vec![self.flip_line("fediverse", label, known["optOut"] != true, None)];
        let note = Some("outside.me.note");
        self.panel("fediverse", "globe", "outside.me.title", note, items)
    }

    fn data_panel(&self) -> Option<Panel> {
        self.server().has("GET /api/me/export").then_some(())?;
        let get = button("data", self.say("settings.dataDownload"), "download");
        let note = Some("data.zipNote");
        self.panel(
            "data",
            "download",
            "settings.dataTitle",
            note,
            vec![buttons(vec![get])],
        )
    }

    fn delete_panel(&self) -> Option<Panel> {
        self.server().has("POST /api/me/delete").then_some(())?;
        let mut last = button("delete-account", self.say("feed.deleteAccount"), "trash");
        last["look"] = "danger".into();
        let items = if self.came_by_browser() {
            vec![self.on_website("account", "feed.deleteAccount")]
        } else {
            vec![
                self.password_line("delete-password", "feed.currentPassword", "delete-account"),
                buttons(vec![last]),
            ]
        };
        let note = Some("feed.deleteAccountNote");
        self.panel("delete", "trash", "feed.deleteAccountTitle", note, items)
    }

    fn password_panel(&self) -> Option<Panel> {
        let items = if self.came_by_browser() {
            vec![self.on_website("security", "feed.updatePassword")]
        } else {
            vec![
                self.password_line("password-password", "feed.currentPassword", "password"),
                self.password_line("password-new", "feed.newPassword", "password"),
                buttons(vec![main_button(
                    "password",
                    self.say("feed.updatePassword"),
                    "key",
                )]),
            ]
        };
        let note = Some("feed.changePasswordNote");
        self.panel("password", "key", "feed.changePasswordTitle", note, items)
    }

    fn devices_panel(&self) -> Option<Panel> {
        if !self.sources("security").contains(&"safety") {
            return None;
        }
        let items = match self.settings.known.get("safety") {
            Some(known) => {
                let others = known["otherSessions"].as_u64().unwrap_or_default();
                let count = others.to_string();
                let values = [("count", count.as_str())];
                if others == 0 {
                    vec![plain(self.say("account.sessionsNone"))]
                } else {
                    let out = if self.came_by_browser() {
                        self.on_website("security", "account.sessionsSignOut")
                    } else {
                        let label = self.say("account.sessionsSignOut");
                        buttons(vec![button("devices", label, "logout")])
                    };
                    vec![
                        plain(self.words.fill("account.sessionsCount", &values)),
                        out,
                    ]
                }
            }
            None => self.waiting("safety"),
        };
        let note = Some("account.sessionsNote");
        self.panel(
            "devices",
            "smartphone",
            "account.sessionsTitle",
            note,
            items,
        )
    }

    /// The day of a time in the forum's own writing, or in seconds.
    fn day_of(&self, time: &Value) -> Option<String> {
        let at = match time {
            Value::String(text) => text.parse().ok()?,
            time => jiff::Timestamp::from_second(time.as_i64()?).ok()?,
        };
        Some(self.words.on_day(at))
    }

    fn keys_panel(&self) -> Option<Panel> {
        let known = self.settings.known.get("keys")?;
        let (all, max) = (array(&known["keys"]), number_of(&known["max"]));
        let count = all.clone().count().to_string();
        let values = [("count", count.as_str()), ("max", max.as_str())];
        let mut items = vec![quiet(self.words.fill("apiKeys.count", &values))];
        for key in all {
            let used = match self.day_of(&key["lastUsedAt"]) {
                Some(day) => self.words.fill("apiKeys.lastUsed", &[("when", &day)]),
                None => self.say("apiKeys.neverUsed"),
            };
            let mut about = vec![format!("wk_{}\u{2026}", text_of(&key["prefix"])), used];
            if known["requestsPerDay"].is_number() {
                let today = number_of(&key["requestsToday"]);
                let most = number_of(&known["requestsPerDay"]);
                let values = [("count", today.as_str()), ("max", most.as_str())];
                about.push(self.words.fill("apiKeys.today", &values));
            }
            let id = format!("drop-key:{}", number_of(&key["id"]));
            items.push(json!({
                "kind": "row", "icon": "key", "title": key["name"], "about": about.join(" \u{b7} "),
                "buttons": [button(&id, self.say("common.delete"), "trash")],
            }));
        }
        if let Some(token) = self.settings.once.get("keys").and_then(Value::as_str) {
            items.push(plain(self.say("apiKeys.once")));
            items.push(to_copy(self.say("apiKeys.title"), token));
        }
        if self.came_by_browser() {
            items.push(self.on_website("security", "apiKeys.create"));
        } else {
            let line = Line {
                name: "key-name",
                label: self.say("apiKeys.name"),
                kind: "line",
                most: 40,
                help: None,
                sends: "key",
            };
            items.push(self.line(&line, ""));
            items.extend(self.ticks("scope", &known["scopes"], &SCOPES));
            let make = main_button("key", self.say("apiKeys.create"), "plus");
            items.push(buttons(vec![make]));
        }
        let reads = array(&known["scopes"]).any(|scope| scope == "read");
        let note = if reads {
            "apiKeys.introFull"
        } else {
            "apiKeys.intro"
        };
        self.panel("keys", "key", "apiKeys.title", Some(note), items)
    }

    /// A box to tick for each of these, called what `names` says.
    fn ticks(&self, kind: &str, all: &Value, names: &[(&str, &str)]) -> Vec<Value> {
        let named = |name: &str| {
            let first = name.split('.').next().unwrap_or(name);
            let known = names.iter().find(|(known, _)| *known == first);
            known.map_or_else(|| name.to_owned(), |(_, key)| self.say(key))
        };
        array(all)
            .filter_map(Value::as_str)
            .map(|name| {
                let id = format!("tick:{kind}-{name}");
                self.flip_line(&id, named(name), self.is_ticked(kind, name), None)
            })
            .collect()
    }

    fn hooks_panel(&self) -> Option<Panel> {
        let known = self.settings.known.get("hooks")?;
        let all = array(&known["webhooks"]);
        let mut items = vec![];
        for hook in all.clone() {
            let events = array(&hook["events"]).filter_map(Value::as_str);
            let events: Vec<String> = events
                .map(|event| {
                    let first = event.split('.').next().unwrap_or(event);
                    let known = EVENTS.iter().find(|(known, _)| *known == first);
                    known.map_or_else(|| event.to_owned(), |(_, key)| self.say(key))
                })
                .collect();
            let id = number_of(&hook["id"]);
            let off = (hook["isOff"] == true).then(|| self.say("webhooks.off"));
            items.push(json!({
                "kind": "row", "icon": "terminal", "title": hook["url"], "about": events.join(", "), "help": off,
                "buttons": [
                    button(&format!("try-hook:{id}"), self.say("webhooks.test"), "send"),
                    button(&format!("drop-hook:{id}"), self.say("common.delete"), "trash"),
                ],
            }));
        }
        if let Some(secret) = self.settings.once.get("hooks").and_then(Value::as_str) {
            items.push(plain(self.say("webhooks.once")));
            items.push(to_copy(self.say("twofa.secret"), secret));
        }
        let most = known["max"].as_u64().unwrap_or(u64::MAX);
        let room = (all.count() as u64) < most;
        if room && self.came_by_browser() {
            items.push(self.on_website("security", "modules.label.webhooks"));
        } else if room {
            let line = Line {
                name: "hook-url",
                label: self.say("webhooks.address"),
                kind: "line",
                most: 2000,
                help: None,
                sends: "hook",
            };
            items.push(self.line(&line, ""));
            items.extend(self.ticks("event", &known["events"], &EVENTS));
            let save = main_button("hook", self.say("common.save"), "save");
            items.push(buttons(vec![save]));
        }
        let note = Some("webhooks.intro");
        self.panel("hooks", "terminal", "modules.label.webhooks", note, items)
    }

    fn has_two_steps(&self) -> bool {
        self.me.as_ref().is_some_and(|me| me["totpEnabled"] == true)
    }

    fn two_step_panel(&self) -> Option<Panel> {
        self.server().has("POST /api/me/totp/setup").then_some(())?;
        let on = self.has_two_steps();
        let items = if self.came_by_browser() {
            let label = if on { "twofa.disable" } else { "twofa.enable" };
            vec![self.on_website("twofactor", label)]
        } else if let Some(once) = self.settings.once.get("two-step") {
            let picture = self.settings.code.as_ref();
            vec![
                plain(self.say("twofa.setupNote")),
                picture.map_or(Value::Null, |picture| {
                    json!({ "kind": "code-to-scan", "address": picture.address, "label": self.say("security.qrLabel") })
                }),
                to_copy(self.say("twofa.secret"), text_of(&once["secret"])),
                to_copy(self.say("twofa.otpauthUri"), text_of(&once["otpauth"])),
                self.code_line("two-step-code", "twofa.confirmCode", None, "two-step-on"),
                buttons(vec![main_button(
                    "two-step-on",
                    self.say("twofa.confirmButton"),
                    "shield",
                )]),
            ]
        } else if on {
            let help = Some("twofa.disableCodeHelp");
            vec![
                self.code_line("two-step-code", "twofa.codeOrBackup", help, "two-step-off"),
                buttons(vec![button(
                    "two-step-off",
                    self.say("twofa.disable"),
                    "cross",
                )]),
            ]
        } else {
            let mut password =
                self.password_line("two-step-password", "twofa.currentPassword", "two-step");
            password["help"] = self.say("twofa.currentPasswordHelp").into();
            let strong = self.typed_in("two-step-sha256") == "1";
            let label = self.say("twofa.useSha256");
            let help = Some("twofa.useSha256Help");
            vec![
                password,
                self.flip_line("tick:two-step-sha256", label, strong, help),
                buttons(vec![main_button(
                    "two-step",
                    self.say("twofa.enable"),
                    "shield",
                )]),
            ]
        };
        let note = if on {
            "twofa.introOn"
        } else {
            "twofa.introOff"
        };
        self.panel("two-step", "shield", "twofa.title", Some(note), items)
    }

    /// Only while two-step sign-in is on; the codes go when it does.
    fn codes_panel(&self) -> Option<Panel> {
        if !self.has_two_steps() || !self.server().has("POST /api/me/totp/backups/generate") {
            return None;
        }
        let mut items = vec![];
        if let Some(left) = self.known("safety")["backupCodesLeft"].as_u64() {
            let count = left.to_string();
            let values = [("count", count.as_str())];
            let mut text = self.words.fill("account.backupLeft", &values);
            if left == 0 {
                text = self.say("account.backupNone");
            } else if left <= FEW_CODES {
                text = format!("{text} {}", self.say("account.backupLow"));
            }
            items.push(plain(text));
        }
        match self.settings.once.get("codes") {
            _ if self.came_by_browser() => {
                items.push(self.on_website("twofactor", "twofa.generateAsk"));
            }
            None => items.push(buttons(vec![main_button(
                "ask-codes",
                self.say("twofa.generateAsk"),
                "refresh",
            )])),
            Some(Value::Array(codes)) => {
                let codes: Vec<&str> = codes.iter().filter_map(Value::as_str).collect();
                items.extend([
                    plain(self.say("twofa.backupShownOnce")),
                    to_copy(self.say("twofa.backupTitle"), &codes.join("\n")),
                    buttons(vec![button("codes-done", self.say("common.done"), "check")]),
                ]);
            }
            Some(_) => {
                let help = Some("twofa.generateCodeHelp");
                items.extend([
                    plain(self.say("twofa.generateWarn")),
                    self.password_line("codes-password", "twofa.currentPassword", "codes"),
                    self.code_line("codes-code", "twofa.codeOrBackup", help, "codes"),
                    buttons(vec![
                        main_button("codes", self.say("twofa.generate"), "refresh"),
                        button("codes-done", self.say("common.cancel"), "cross"),
                    ]),
                ]);
            }
        }
        let note = Some("twofa.backupIntro");
        self.panel("codes", "refresh", "twofa.backupTitle", note, items)
    }

    /// Yours, to look at and take away. Making one needs the browser.
    fn passkeys_panel(&self) -> Option<Panel> {
        if !self.sources("twofactor").contains(&"passkeys") {
            return None;
        }
        let mut items = vec![quiet(self.say("security.passkeysResetNote"))];
        match self.settings.known.get("passkeys") {
            Some(known) => {
                let mut any = false;
                for key in array(&known["passkeys"]) {
                    any = true;
                    let day = self.day_of(&key["createdAt"]).unwrap_or_default();
                    let id = format!("drop-passkey:{}", number_of(&key["id"]));
                    let mut buttons = vec![];
                    if !self.came_by_browser() {
                        buttons.push(button(&id, self.say("security.passkeyRemove"), "trash"));
                    }
                    items.push(json!({
                        "kind": "row", "icon": "fingerprint", "title": key["name"],
                        "about": self.words.fill("security.passkeyAddedOn", &[("date", &day)]),
                        "buttons": buttons,
                    }));
                }
                if !any {
                    items.push(quiet(self.say("security.passkeyNone")));
                }
            }
            None => items.extend(self.waiting("passkeys")),
        }
        items.push(json!({ "kind": "outside", "href": "/?settings=twofactor", "label": self.say("security.passkeyAdd") }));
        let note = Some("security.passkeysIntro");
        self.panel(
            "passkeys",
            "fingerprint",
            "security.passkeysTitle",
            note,
            items,
        )
    }

    /// Links are underlined in the app anyway, so there's no switch for it.
    fn look_panel(&self) -> Panel {
        let looks = &self.kept.looks;
        let size = looks.size_on(self.site.text("default_text_size"));
        let spacing = looks.spacing.as_deref().unwrap_or("default");
        let font = if looks.plain { "standard" } else { "default" };
        let contrast = looks.contrast.as_deref().unwrap_or("auto");
        let items = vec![
            self.choice("size", "feed.textSize", &SIZES, size, None),
            self.choice(
                "spacing",
                "readingComfort.lineSpacing",
                &SPACINGS,
                spacing,
                None,
            ),
            self.choice("font", "readingComfort.font", &FONTS, font, None),
            self.choice(
                "contrast",
                "readingComfort.contrast",
                &CONTRASTS,
                contrast,
                Some("readingComfort.contrastHelp"),
            ),
            self.flip_line("square", self.say("feed.squareCorners"), looks.square, None),
            self.flip_line(
                "easy",
                self.say("readingComfort.easyReading"),
                looks.easy,
                Some("readingComfort.easyReadingHelp"),
            ),
            buttons(vec![button(
                "reset",
                self.say("feed.resetAppearance"),
                "undo",
            )]),
        ];
        Panel {
            key: "look",
            icon: "palette",
            title: self.say("feed.appearanceTitle"),
            note: Some(self.say("settings.onDevice")),
            items,
        }
    }

    fn translate_panel(&self) -> Option<Panel> {
        self.can_translate().then_some(())?;
        let on = !self.kept.untranslated;
        let label = self.say("autoTranslate.toggle");
        let items = vec![self.flip_line(SWITCH, label, on, None)];
        let note = Some("autoTranslate.note");
        self.panel(SWITCH, "languages", "autoTranslate.title", note, items)
    }

    fn links_panel(&self) -> Option<Panel> {
        let known = self.settings.known.get(LINKS)?;
        let mine = array(&known["mine"]);
        let max = known["max"]["mine"].as_u64().unwrap_or(10).to_string();
        let count = mine.clone().count().to_string();
        let values = [("count", count.as_str()), ("max", max.as_str())];
        let mut items = vec![quiet(self.words.fill("sidebarLinks.count", &values))];
        for link in mine {
            let id = format!("drop-link:{}", number_of(&link["id"]));
            items.push(json!({
                "kind": "row", "icon": "link", "title": link["label"], "about": link["href"],
                "buttons": [button(&id, self.say("sidebarLinks.remove"), "trash")],
            }));
        }
        if count == "0" {
            items.push(quiet(self.say("sidebarLinks.none")));
        }
        let line = |name, label: &str, most| {
            let line = Line {
                name,
                label: self.say(label),
                kind: "line",
                most,
                help: None,
                sends: "link",
            };
            self.line(&line, "")
        };
        let mut href = line("link-href", "sidebarLinks.href", 300);
        href["placeholder"] = "/c/general".into();
        items.extend([
            line("link-label", "sidebarLinks.label", 40),
            href,
            buttons(vec![main_button(
                "link",
                self.say("sidebarLinks.add"),
                "plus",
            )]),
        ]);
        let note = Some("sidebarLinks.mineIntro");
        self.panel(LINKS, "link", "sidebarLinks.mine", note, items)
    }

    /// Only the switches for what this app does.
    fn fun_panel(&self) -> Option<Panel> {
        self.site.is_on("fun").then_some(())?;
        let label = self.say("fun.heroType");
        let mut items = vec![self.flip_line("headline", label, !self.kept.looks.still, None)];
        let off = &self.kept.looks.off;
        let extras = SWITCHES
            .iter()
            .map(|(id, word)| self.flip_line(id, self.say(word), !off.contains(*id), None));
        items.extend(extras);
        self.panel("fun", "sparkles", "fun.title", None, items)
    }

    fn emoji_panel(&self) -> Option<Panel> {
        let known = self.settings.known.get("emoji")?;
        let line = Line {
            name: "emoji-name",
            label: self.say("communityEmoji.name"),
            kind: "line",
            most: 34,
            help: Some(self.say("communityEmoji.rules")),
            sends: "emoji",
        };
        let send = self.say("communityEmoji.upload");
        let mut items = vec![
            self.line(&line, ""),
            buttons(vec![main_button("emoji", send, "upload")]),
        ];
        let mine = array(&known["emoji"]).filter_map(|emoji| {
            let live = match emoji["status"].as_str()? {
                "approved" => "communityEmoji.approved",
                "pending" => "communityEmoji.pending",
                _ => return None,
            };
            let id = format!("drop-emoji:{}", number_of(&emoji["id"]));
            let take = button(&id, self.say("communityEmoji.withdraw"), "cross");
            let take = (emoji["status"] == "pending").then_some(take);
            Some(json!({
                "kind": "row", "picture": emoji["url"], "title": format!(":{}:", text_of(&emoji["name"])),
                "about": self.say(live), "buttons": take.into_iter().collect::<Vec<_>>(),
            }))
        });
        let mine: Vec<Value> = mine.collect();
        if !mine.is_empty() {
            items.push(json!({ "kind": "title", "text": self.say("communityEmoji.mine") }));
            items.extend(mine);
        }
        let note = Some("communityEmoji.intro");
        self.panel("emoji", "smile", "communityEmoji.title", note, items)
    }

    fn kinds_panel(&self) -> Option<Panel> {
        if !self.sources("notifications").contains(&"kinds") {
            return None;
        }
        let items = match self.settings.known.get("kinds") {
            Some(known) => {
                let muted = |kind: &str| array(&known["muted"]).any(|muted| muted == kind);
                // A kind the app has no words for yet isn't shown.
                KINDS
                    .iter()
                    .filter(|(kind, _)| array(&known["kinds"]).any(|known| known == kind))
                    .map(|(kind, key)| {
                        let id = format!("kind:{kind}");
                        self.flip_line(&id, self.say(key), !muted(kind), None)
                    })
                    .collect()
            }
            None if self.settings.failed.contains_key("kinds") => {
                vec![json!({ "kind": "failed", "text": self.say("notifPrefs.loadError") })]
            }
            None => self.waiting("kinds"),
        };
        let note = Some("notifPrefs.help");
        self.panel("kinds", "bell", "notifPrefs.title", note, items)
    }

    fn cards_panel(&self) -> Option<Panel> {
        let label = self.say("newcomer.onboardSettingLabel");
        let items = vec![self.flip_line("cards", label, self.cards_on(), None)];
        self.panel(
            "cards",
            "sparkles",
            "newcomer.onboardSettingTitle",
            None,
            items,
        )
    }

    /// The members in a list, or why there are none.
    fn people_rows(
        &self,
        source: &str,
        field: &str,
        (none, failed): (&str, &str),
        row: impl Fn(&Value) -> Value,
    ) -> Vec<Value> {
        match self.settings.known.get(source) {
            Some(known) => {
                let rows: Vec<Value> = array(&known[field]).map(row).collect();
                if rows.is_empty() {
                    vec![quiet(self.say(none))]
                } else {
                    rows
                }
            }
            None if self.settings.failed.contains_key(source) => {
                vec![json!({ "kind": "failed", "text": self.say(failed) })]
            }
            None => self.waiting(source),
        }
    }

    fn blocks_panel(&self) -> Option<Panel> {
        if !self.sources("people").contains(&"blocks") {
            return None;
        }
        let texts = ("blocks.empty", "blocks.loadError");
        let items = self.people_rows("blocks", "blocks", texts, |block| {
            let own = block["ownDirection"] == true;
            let id = format!("unblock:{}", block["id"]);
            let undo = button(&id, self.say("common.unblock"), "followed");
            json!({
                "kind": "row", "icon": "ban", "title": format!("@{}", text_of(&block["username"])),
                "about": (!own).then(|| self.say("blocks.blockedByThem")),
                "buttons": own.then_some(undo).into_iter().collect::<Vec<_>>(),
            })
        });
        let note = Some("blocks.description");
        self.panel("blocks", "ban", "blocks.title", note, items)
    }

    fn following_panel(&self) -> Option<Panel> {
        if !self.sources("people").contains(&"following") {
            return None;
        }
        let texts = ("follow.empty", "follow.loadError");
        let items = self.people_rows("following", "following", texts, |one| {
            let name = text_of(&one["username"]);
            let id = format!("unfollow:{name}");
            json!({
                "kind": "row", "icon": "person", "title": format!("@{name}"), "href": format!("/users/{name}"),
                "buttons": [button(&id, self.say("follow.unfollow"), "unfollow")],
            })
        });
        let note = Some("follow.description");
        self.panel("following", "followed", "follow.title", note, items)
    }

    fn presence_panel(&self) -> Option<Panel> {
        if !self.sources("people").contains(&"presence") {
            return None;
        }
        let known = self.settings.known.get("presence");
        let now = known.map(|known| known["invisible"] == true || known["invisible"] == 1);
        // Until the forum said it, neither is marked.
        let option = |value: &str, key: &str, on: bool, icon: &str| json!({ "value": value, "label": self.say(key), "picked": now == Some(on), "icon": icon });
        let options = [
            option("0", "feed.presenceVisible", false, "eye"),
            option("1", "feed.presenceInvisible", true, "eyeOff"),
        ];
        let items = vec![json!({ "kind": "choice", "id": "presence", "options": options })];
        let note = Some("feed.presenceNote");
        self.panel("presence", "eye", "feed.presenceTitle", note, items)
    }

    pub(super) fn invite_link(&self) -> String {
        let name = self.me.as_ref().map(|me| text_of(&me["username"]));
        let join = self.origin.join("/join");
        join.map(|mut link| {
            link.query_pairs_mut()
                .append_pair("ref", name.unwrap_or_default());
            link.into()
        })
        .unwrap_or_default()
    }

    fn invite_panel(&self) -> Option<Panel> {
        let copied = self.settings.said.contains_key("invite");
        let icon = if copied { "check" } else { "copy" };
        let items = vec![
            json!({ "kind": "copy", "label": self.say("invite.linkLabel"), "text": self.invite_link(), "bare": true }),
            buttons(vec![button("invite", self.say("invite.copy"), icon)]),
        ];
        let note = Some("invite.body");
        self.panel("invite", "newPerson", "invite.title", note, items)
    }

    fn cases_panel(&self) -> Option<Panel> {
        const TITLE: &str = "modnotice.historyTitle";
        if !self.sources("moderation").contains(&"cases") {
            return None;
        }
        let Some(known) = self.settings.known.get("cases") else {
            let waiting = self.waiting("cases");
            return self.panel("cases", "gavel", TITLE, None, waiting);
        };
        let mut items = vec![];
        for case in array(&known["cases"]) {
            let title = self.named(&OUTCOMES, &case["outcome"]);
            items.push(json!({ "kind": "title", "text": title }));
            items.push(self.case_line(case));
            let active = case["status"] == "active";
            if !active {
                items.push(quiet(self.named(&STATES, &case["status"])));
            }
            items.extend(self.case_body(case));
            let is_ban = matches!(case["outcome"].as_str(), Some("ban" | "permanent_ban"));
            if active && !is_ban && case["appeal"].is_null() {
                items.extend(self.appeal_form(case));
            }
        }
        if items.is_empty() {
            items.push(quiet(self.say("modnotice.historyEmpty")));
        }
        self.panel("cases", "gavel", TITLE, None, items)
    }

    /// Our word for a code of the forum; one we don't know stays as it is.
    fn named(&self, all: &[(&str, &str)], code: &Value) -> String {
        let known = all.iter().find(|(known, _)| code == known);
        known.map_or_else(|| text_of(code).to_owned(), |(_, key)| self.say(key))
    }

    fn case_line(&self, case: &Value) -> Value {
        let when = text_of(&case["createdAt"]).parse();
        let when = when.map_or_else(|_| String::new(), |at| self.words.full(at));
        let values = [("id", text_of(&case["id"])), ("when", when.as_str())];
        quiet(self.words.fill("modnotice.caseLine", &values))
    }

    /// Why, what it was about, and how the appeal is going.
    fn case_body(&self, case: &Value) -> Vec<Value> {
        let mut items = vec![];
        let infractions = array(&case["infractions"]);
        let mut reasons: Vec<String> = vec![];
        for infraction in infractions.clone() {
            let reason = self.named(&REASONS, &infraction["reason"]);
            if !reasons.contains(&reason) {
                reasons.push(reason);
            }
        }
        if !reasons.is_empty() {
            let list = reasons.join(", ");
            items.push(plain(
                self.words.fill("modnotice.reasons", &[("list", &list)]),
            ));
        }
        if let Some(note) = case["moderatorNote"]
            .as_str()
            .filter(|note| !note.is_empty())
        {
            items.push(plain(self.words.fill("modnotice.note", &[("note", note)])));
        }
        let quotes = infractions.filter_map(|one| one["snapshot"].as_str());
        let quotes = quotes.filter(|text| !text.is_empty());
        items.extend(quotes.map(|text| json!({ "kind": "quote", "text": text })));
        if array(&case["effects"]).any(|effect| effect["skipped"] == "not_restorable") {
            items.push(quiet(self.say("modnotice.notRestorable")));
        }
        match case["appeal"]["status"].as_str() {
            Some("pending") => items.push(quiet(self.say("modnotice.appealPending"))),
            Some("approved") => items.push(quiet(self.say("appeals.approved"))),
            Some(_) => items.push(quiet(self.say("appeals.denied"))),
            None => {}
        }
        items
    }

    fn appeal_form(&self, case: &Value) -> [Value; 2] {
        let id = text_of(&case["id"]);
        let name = format!("appeal-{id}");
        let line = Line {
            name: &name,
            label: self.say("modnotice.appealLabel"),
            kind: "text-box",
            most: 1000,
            help: None,
            sends: "",
        };
        let send = self.say("modnotice.appeal");
        let send = button(&format!("appeal:{id}"), send, "send");
        [self.line(&line, ""), buttons(vec![send])]
    }

    /// Above every page: the warning nobody has read yet, then what was removed.
    pub(super) fn show_notices(&self) -> Vec<Value> {
        // The history says the same, with the same boxes.
        if self.me.is_none() || self.open_group_key() == Some("moderation") {
            return vec![];
        }
        let known = self.known("cases");
        let waiting = std::iter::once(&known["blockingWarning"]).chain(array(&known["notices"]));
        let cases = waiting
            .filter(|id| id.is_string())
            .filter_map(|id| array(&known["cases"]).find(|case| case["id"] == *id));
        let panels = cases.map(|case| {
            let id = text_of(&case["id"]);
            let is_warning = case["outcome"] == "warning";
            let (title, note, button, label) = if is_warning {
                (
                    "modnotice.warningTitle",
                    Some("modnotice.warningBody"),
                    format!("understand:{id}"),
                    "modnotice.understand",
                )
            } else {
                (
                    "modnotice.removalTitle",
                    None,
                    format!("seen:{id}"),
                    "modnotice.gotIt",
                )
            };
            let mut items = self.case_body(case);
            items.push(self.case_line(case));
            items.push(buttons(vec![main_button(
                &button,
                self.say(label),
                "check",
            )]));
            if case["appeal"].is_null() {
                items.extend(self.appeal_form(case));
            }
            self.panel("cases", "gavel", title, note, items)
        });
        let shown = panels.flatten().map(|panel| self.show_panel(panel));
        // How the last press went is said once.
        let shown = shown.enumerate().map(|(at, mut panel)| {
            if at > 0 {
                panel["said"] = Value::Null;
            }
            panel
        });
        shown.collect()
    }
}
