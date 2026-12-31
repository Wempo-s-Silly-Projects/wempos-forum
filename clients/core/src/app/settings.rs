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

//! Your settings: opening them, what the buttons of the panels do, and what
//! the forum answers. What the panels say is in `panels.rs`. The words and
//! rules are the website's (`public/js/members`).

use reqwest::Method;
use serde_json::{json, Value};

use super::fun::SWITCHES;
use super::translate::SWITCH;
use super::{id_of, Answer, App, Ask, Asking, Page, Room, Step, Window};
use crate::error::ForumError;
use crate::member::Change;
use crate::picture::{self, Picture};
use crate::profile::SOCIALS;
use crate::settings::{
    clean_handle, emoji_name, is_color, is_handle, is_menu_link, is_pronouns, qr_picture, Body,
    Looks, Setting, FACE, FOR_EVERYBODY, GROUPS, PRESENCE,
};

/// Every text box here starts with this.
pub(super) const BOX: &str = "set-";
const FIND: &str = "find-setting";
/// The place of a new emoji's picture, instead of a text box.
const EMOJI: &str = "set-emoji-picture";
/// The menu links have a place outside the settings too.
pub(super) const LINKS: &str = "links";
/// The group with the moderator's decisions. They're above the page too.
const CASES: &str = "moderation";
/// The owner's hello to guests and new members, on the first page.
pub(super) const HELLO: &str = "welcome";
/// The post the team put on top of every page.
pub(super) const BANNER: &str = "banner";
/// The rest you tick yourself: they read as you or write as you.
const TICKED: [&str; 2] = ["whoami", "unread"];

pub(super) fn array(value: &Value) -> impl Iterator<Item = &Value> + Clone {
    value.as_array().into_iter().flatten()
}

pub(super) fn text_of(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

/// An id or a count, as text.
pub(super) fn number_of(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        other => other.to_string(),
    }
}

fn is_case(id: &str) -> bool {
    !id.is_empty() && id.bytes().all(|byte| byte.is_ascii_alphanumeric())
}

impl App {
    // ---- What there is

    /// Only what works without an account, or everything.
    fn groups(&self) -> impl Iterator<Item = &'static (&'static str, &'static str, &'static str)> {
        let member = self.me.is_some();
        GROUPS
            .iter()
            .filter(move |(key, ..)| member || FOR_EVERYBODY.contains(key))
    }

    /// The questions behind a group, that this forum can answer.
    pub(super) fn sources(&self, group: &str) -> Vec<&'static str> {
        if self.me.is_none() && group != HELLO {
            return vec![];
        }
        let site = &self.site;
        let all: &[(&'static str, bool)] = &match group {
            "profile" => vec![
                ("profile", true),
                ("fields", site.opted_in("user-fields")),
                ("tutorial", site.opted_in("discourse-narrative-bot")),
            ],
            "account" => vec![
                ("hidden", site.switched_on("allow_users_to_hide_profile")),
                ("fediverse", site.opted_in("fediverse")),
            ],
            "security" => vec![
                ("safety", true),
                ("keys", site.opted_in("user-api-keys")),
                ("hooks", site.opted_in("webhooks")),
            ],
            "twofactor" => vec![("safety", true), ("passkeys", true)],
            "appearance" => vec![(LINKS, site.opted_in("custom-sidebar-sections"))],
            "fun" => vec![("emoji", true)],
            "notifications" => vec![("kinds", true)],
            "people" => vec![("blocks", true), ("following", true), ("presence", true)],
            CASES => vec![("cases", true)],
            HELLO => vec![
                (HELLO, site.opted_in(HELLO)),
                (BANNER, site.opted_in(BANNER)),
            ],
            _ => vec![],
        };
        let there = |source: &&'static str| self.server().has(self.address_of(source).1);
        all.iter()
            .filter(|(_, on)| *on)
            .map(|(source, _)| *source)
            .filter(there)
            .collect()
    }

    /// Where a question goes, and how the list of versions knows it.
    fn address_of(&self, source: &str) -> (String, &'static str) {
        let known = match source {
            "profile" => {
                let name = self.me.as_ref().map(|me| text_of(&me["username"]));
                let path = format!("/api/users/{}", name.unwrap_or_default());
                return (path, "GET /api/users/{username}");
            }
            "fields" => "GET /api/me/user-fields",
            "tutorial" => "GET /api/me/tutorial",
            "hidden" => "GET /api/me/hide-profile",
            "fediverse" => "GET /api/me/fediverse",
            "safety" => "GET /api/me/security",
            "keys" => "GET /api/api-keys",
            "hooks" => "GET /api/webhooks",
            "passkeys" => "GET /api/me/passkeys",
            LINKS => "GET /api/sidebar-links",
            "emoji" => "GET /api/emoji/mine",
            "kinds" => "GET /api/me/notification-prefs",
            "blocks" => "GET /api/me/blocks",
            "following" => "GET /api/me/following",
            "presence" => "POST /api/presence",
            HELLO => "GET /api/welcome",
            BANNER => "GET /api/banner",
            _ => "GET /api/me/cases",
        };
        let path = known.rsplit(' ').next().unwrap_or_default();
        (path.to_owned(), known)
    }

    fn ask_setting(&mut self, source: &'static str) -> Step {
        self.settings.asked.insert(source);
        self.settings.failed.remove(source);
        Step::Ask(Ask::Setting {
            source,
            path: self.address_of(source).0,
            turn: self.settings.turn,
        })
    }

    /// The questions of a group again. What's here stays until then.
    pub(super) fn ask_group(&mut self, group: &str) -> Vec<Step> {
        let sources = self.sources(group);
        sources
            .into_iter()
            .map(|source| self.ask_setting(source))
            .collect()
    }

    /// What's there without the settings too: the member's own links in the
    /// menu, what a moderator decided, the owner's hello
    /// and the banner.
    fn ask_for_outside(&mut self) -> Vec<Step> {
        let has = self.sources("appearance").contains(&LINKS);
        let links = has.then(|| self.ask_setting(LINKS));
        let mut steps: Vec<Step> = links.into_iter().collect();
        steps.extend(self.ask_for_cases());
        steps.extend(self.ask_group(HELLO));
        steps
    }

    pub(super) fn ask_for_cases(&mut self) -> Vec<Step> {
        self.ask_group(CASES)
    }

    pub(super) fn open_group_key(&self) -> Option<&'static str> {
        self.pages.iter().find_map(|page| match page {
            Page::Group(key) => Some(*key),
            _ => None,
        })
    }

    /// What's there of the settings, for whoever is here now.
    pub(super) fn settings_again(&mut self) -> Vec<Step> {
        let open = self.open_group_key();
        let mut steps = self.ask_for_outside();
        if let Some(key) = open.filter(|key| !["appearance", CASES].contains(key)) {
            steps.extend(self.ask_group(key));
        }
        steps
    }

    // ---- Opening it

    pub(super) fn open_settings(&mut self, group: &str) -> Vec<Step> {
        self.close_all();
        self.settings.open_again();
        self.pages.push(Page::Settings);
        let mut steps = vec![Step::Top("settings".into())];
        let named = self.groups().find(|(key, ..)| *key == group);
        // Beside the list there's room for the first one.
        let first = self.groups().next().filter(|_| self.room == Room::Three);
        if let Some(key) = named.or(first).map(|(key, ..)| *key) {
            steps.extend(self.open_group(key));
        }
        steps
    }

    fn open_group(&mut self, key: &str) -> Vec<Step> {
        let Some((key, ..)) = self.groups().find(|(known, ..)| *known == key).copied() else {
            return vec![];
        };
        self.settings.find.clear();
        self.settings.said.clear();
        self.pages.retain(|page| !matches!(page, Page::Group(_)));
        self.pages.push(Page::Group(key));
        let mut steps = vec![Step::Top(group_place(key))];
        steps.extend(self.ask_group(key));
        steps
    }

    /// Somebody types what they're looking for: then every group has to be here.
    fn find_setting(&mut self) -> Vec<Step> {
        if self.settings.find.trim().is_empty() {
            return vec![];
        }
        let groups: Vec<&str> = self.groups().map(|(key, ..)| *key).collect();
        let sources = groups.into_iter().flat_map(|group| self.sources(group));
        let mut missing: Vec<&'static str> = sources
            .filter(|source| !self.settings.asked.contains(source))
            .collect();
        missing.sort_unstable();
        missing.dedup();
        missing
            .into_iter()
            .map(|source| self.ask_setting(source))
            .collect()
    }

    pub(super) fn is_setting(name: &str) -> bool {
        name == FIND || name.starts_with(BOX)
    }

    pub(super) fn typed_setting(&mut self, name: &str, text: &str) -> Vec<Step> {
        if name == FIND {
            text.clone_into(&mut self.settings.find);
            return self.find_setting();
        }
        if let Some(name) = name.strip_prefix(BOX) {
            self.put_typed(name, text);
        }
        vec![]
    }

    fn put_typed(&mut self, name: &str, text: &str) {
        self.settings.typed.insert(name.to_owned(), text.to_owned());
    }

    /// What's in a box: what was typed, else what the forum has.
    pub(super) fn typed_or<'a>(&'a self, name: &str, known: &'a str) -> &'a str {
        self.settings.typed.get(name).map_or(known, String::as_str)
    }

    pub(super) fn typed_in(&self, name: &str) -> &str {
        self.typed_or(name, "")
    }

    pub(super) fn known(&self, source: &str) -> &Value {
        self.settings.known.get(source).unwrap_or(&Value::Null)
    }

    pub(super) fn act_on_settings(
        &mut self,
        name: &str,
        with: &[Value],
        window: &Window,
    ) -> Option<Vec<Step>> {
        let at = |at: usize| with.get(at).unwrap_or(&Value::Null);
        let id = text_of(at(0));
        Some(match name {
            "openSettings" => self.open_settings(id),
            "openGroup" => self.open_group(id),
            "flipSetting" if id == "cards" => {
                self.turn_cards(at(1) == &Value::Bool(true), window.now)
            }
            "flipSetting" => self.flip(id, at(1) == &Value::Bool(true)),
            "chooseSetting" => self.choose(id, text_of(at(1))),
            "pressSetting" => self.press(id),
            "copySetting" => vec![Step::CopySecret(id.to_owned())],
            _ => return None,
        })
    }

    // ---- Saving

    fn tell(&mut self, panel: &'static str, good: bool, text: String) -> Vec<Step> {
        self.settings.said.insert(panel, (good, text));
        vec![]
    }

    fn refuse(&mut self, panel: &'static str, key: &str) -> Vec<Step> {
        let text = self.say(key);
        self.tell(panel, false, text)
    }

    fn save(
        &mut self,
        (panel, deed): (&'static str, &'static str),
        (method, path): (Method, &str),
        body: Body,
    ) -> Vec<Step> {
        self.save_about((panel, deed), (method, path), body, "")
    }

    /// One change of a panel at a time.
    pub(super) fn save_about(
        &mut self,
        (panel, deed): (&'static str, &'static str),
        (method, path): (Method, &str),
        body: Body,
        about: &str,
    ) -> Vec<Step> {
        if self.me.is_none() || !self.settings.busy.insert(panel) {
            return vec![];
        }
        self.settings.said.remove(panel);
        let secret = |body: &Value| !(body["currentPassword"].is_null() && body["code"].is_null());
        let proves = matches!(&body, Body::Json(body) if secret(body));
        vec![Step::Ask(Ask::Change(Change::Setting(Box::new(Setting {
            panel,
            deed,
            about: about.to_owned(),
            turn: self.settings.turn,
            method,
            path: path.to_owned(),
            body,
            picture: None,
            proves,
        }))))]
    }

    /// The password and, with two-step sign-in, the code from these boxes. None: one is empty.
    fn proof(&self, panel: &str, code: bool) -> Option<Value> {
        let password = self.typed_in(&format!("{panel}-password"));
        let mut proof = json!({ "currentPassword": password });
        let typed = self.typed_in(&format!("{panel}-code")).trim();
        if code {
            proof["code"] = typed.into();
        }
        (!password.is_empty() && (!code || !typed.is_empty())).then_some(proof)
    }

    fn change_looks(&mut self, change: impl FnOnce(&mut Looks)) -> Vec<Step> {
        self.settings.said.remove("look");
        change(&mut self.kept.looks);
        vec![Step::Keep]
    }

    fn flip(&mut self, id: &str, on: bool) -> Vec<Step> {
        match id.split_once(':').unwrap_or((id, "")) {
            ("square", _) => self.change_looks(|looks| looks.square = on),
            ("easy", _) => self.change_looks(|looks| looks.easy = on),
            (extra, _) if SWITCHES.iter().any(|(id, _)| *id == extra) => {
                let extra = extra.to_owned();
                self.change_looks(|looks| {
                    if on {
                        looks.off.remove(&extra);
                    } else {
                        looks.off.insert(extra);
                    }
                })
            }
            (SWITCH, _) => self.turn_translation(on),
            ("headline", _) => self.change_looks(|looks| looks.still = !on),
            ("hidden", _) => {
                let body = Body::Json(json!({ "hidden": on }));
                self.save(
                    ("hidden", "hidden"),
                    (Method::PUT, "/api/me/hide-profile"),
                    body,
                )
            }
            ("fediverse", _) => {
                let body = Body::Json(json!({ "optOut": !on }));
                self.save(
                    ("fediverse", "fediverse"),
                    (Method::PUT, "/api/me/fediverse"),
                    body,
                )
            }
            ("kind", kind) => {
                let mut muted: Vec<&str> = array(&self.known("kinds")["muted"])
                    .filter_map(Value::as_str)
                    .filter(|muted| *muted != kind)
                    .collect();
                if !on {
                    muted.push(kind);
                }
                let body = Body::Json(json!({ "muted": muted }));
                self.save(
                    ("kinds", "kinds"),
                    (Method::PUT, "/api/me/notification-prefs"),
                    body,
                )
            }
            // Only saved together with the rest of its panel.
            ("tick", name) => {
                self.put_typed(name, if on { "1" } else { "0" });
                vec![]
            }
            _ => vec![],
        }
    }

    fn choose(&mut self, id: &str, value: &str) -> Vec<Step> {
        let picked = |usual: &str| Some(value.to_owned()).filter(|value| value != usual);
        match id {
            "size" => self.change_looks(|looks| looks.size = Some(value.to_owned())),
            "spacing" => self.change_looks(|looks| looks.spacing = picked("default")),
            "font" => self.change_looks(|looks| looks.plain = value == "standard"),
            "contrast" => self.change_looks(|looks| looks.contrast = picked("auto")),
            "accent" => self.save_accent(value.to_owned()),
            "header" => {
                let body = Body::Json(json!({ "style": value }));
                self.save(
                    ("header", "header"),
                    (Method::PUT, "/api/me/profile-header"),
                    body,
                )
            }
            "presence" => {
                let body = Body::Json(json!({ "invisible": value == "1" }));
                self.save(("presence", "presence"), (Method::POST, PRESENCE), body)
            }
            // Which social's box is open: another one of the boxes.
            "social" => {
                let name = format!("social-{value}");
                let known = text_of(&self.known("profile")["socials"][value]);
                if self.typed_or(&name, known).is_empty() && self.settings.typed.contains_key(&name)
                {
                    self.settings.typed.remove(&name);
                    vec![]
                } else if self.settings.typed.contains_key(&name) || !known.is_empty() {
                    vec![Step::Focus(format!("{BOX}{name}"))]
                } else {
                    self.put_typed(&name, "");
                    vec![Step::Focus(format!("{BOX}{name}"))]
                }
            }
            other => {
                if let Some(name) = other.strip_prefix("pick:") {
                    self.put_typed(name, value);
                }
                vec![]
            }
        }
    }

    fn save_accent(&mut self, color: String) -> Vec<Step> {
        if !color.is_empty() && !is_color(&color) {
            return self.refuse("accent", "profileEditor.customColorTitle");
        }
        self.settings.typed.remove("accent");
        let body = Body::Json(json!({ "profileAccent": color.to_lowercase() }));
        self.save(("accent", "accent"), (Method::PATCH, "/api/me"), body)
    }

    fn press(&mut self, id: &str) -> Vec<Step> {
        let (what, about) = id.split_once(':').unwrap_or((id, ""));
        let json = Body::Json;
        match what {
            "reset" => {
                let (still, off) = (self.kept.looks.still, self.kept.looks.off.clone());
                self.kept.looks = Looks {
                    size: Some("default".into()),
                    still,
                    off,
                    ..Looks::default()
                };
                let text = self.say("feed.appearanceResetDone");
                self.tell("look", true, text);
                vec![Step::Keep]
            }
            "profile" => self.save_profile(),
            "use-accent" => self.save_accent(about.to_owned()),
            "accent" => self.save_accent(self.typed_in("accent").trim().to_owned()),
            "use-banner" => {
                self.put_typed("bannerColor", about);
                vec![]
            }
            "css" => {
                let css = text_of(&self.known("profile")["customCssRaw"]);
                let css = self.typed_or("css", css).to_owned();
                if css.trim().is_empty() {
                    return self.refuse("css", "profile.cssEmpty");
                }
                let path = (Method::POST, "/api/me/css");
                self.save(("css", "css"), path, Body::Text(css))
            }
            "drop-css" => {
                let path = (Method::DELETE, "/api/me/css");
                self.save(("css", "drop-css"), path, Body::Nothing)
            }
            "status" => self.save_status(),
            "drop-status" => {
                let path = (Method::DELETE, "/api/me/status");
                self.save(("status", "drop-status"), path, Body::Nothing)
            }
            "avatar" => vec![Step::Pick(FACE.into())],
            "fields" => self.save_fields(),
            "upgrade" => {
                let new = self.typed_in("upgrade-new");
                let Some(mut body) = self.proof("upgrade", false).filter(|_| !new.is_empty())
                else {
                    return vec![];
                };
                body["newPassword"] = new.into();
                let path = (Method::POST, "/api/me/accounts-v2/upgrade");
                self.save(("upgrade", "upgrade"), path, json(body))
            }
            "password" => {
                let new = self.typed_in("password-new");
                let Some(mut body) = self.proof("password", false).filter(|_| !new.is_empty())
                else {
                    return vec![];
                };
                body["newPassword"] = new.into();
                let path = (Method::PATCH, "/api/me/password");
                self.save(("password", "password"), path, json(body))
            }
            "data" => self.ask_for_data(),
            "delete-account" => {
                if self.proof("delete", false).is_some() {
                    self.asking = Some(Asking::DropAccount);
                }
                vec![]
            }
            "devices" => {
                let path = (Method::POST, "/api/me/sessions/sign-out-others");
                self.save(("devices", "devices"), path, json(json!({})))
            }
            "key" => self.make_key(),
            "drop-key" => {
                let path = format!("/api/api-keys/{about}");
                self.save(("keys", "drop-key"), (Method::DELETE, &path), Body::Nothing)
            }
            "hook" => self.make_hook(),
            "try-hook" => {
                let path = format!("/api/webhooks/{about}/test");
                self.save(
                    ("hooks", "try-hook"),
                    (Method::POST, &path),
                    json(json!({})),
                )
            }
            "drop-hook" => {
                let path = format!("/api/webhooks/{about}");
                self.save(
                    ("hooks", "drop-hook"),
                    (Method::DELETE, &path),
                    Body::Nothing,
                )
            }
            "two-step" | "two-step-on" | "two-step-off" | "ask-codes" | "codes" | "codes-done" => {
                self.press_two_step(what)
            }
            "drop-passkey" => {
                let path = format!("/api/me/passkeys/{about}");
                self.save(
                    ("passkeys", "drop-passkey"),
                    (Method::DELETE, &path),
                    Body::Nothing,
                )
            }
            "link" => self.add_link(),
            "drop-link" => {
                let path = format!("/api/sidebar-links/{about}");
                self.save(
                    ("links", "drop-link"),
                    (Method::DELETE, &path),
                    Body::Nothing,
                )
            }
            "emoji" if is_emoji_name(&emoji_name(self.typed_in("emoji-name"))) => {
                vec![Step::Pick(EMOJI.into())]
            }
            "emoji" => self.refuse("emoji", "communityEmoji.rules"),
            "drop-emoji" => {
                let path = format!("/api/emoji/{about}");
                self.save(
                    ("emoji", "drop-emoji"),
                    (Method::DELETE, &path),
                    Body::Nothing,
                )
            }
            "unblock" => {
                let known = array(&self.known("blocks")["blocks"])
                    .find(|block| number_of(&block["id"]) == about);
                let asking = known.map(|block| Asking::Unblock {
                    member: id_of(block),
                    name: text_of(&block["username"]).to_owned(),
                });
                self.asking = asking;
                vec![]
            }
            "unfollow" => {
                let path = format!("/api/users/{about}/follow");
                self.save_about(
                    ("following", "unfollow"),
                    (Method::DELETE, &path),
                    Body::Nothing,
                    about,
                )
            }
            "invite" => {
                let link = self.invite_link();
                let text = self.say("render.linkCopied");
                self.tell("invite", true, text);
                vec![Step::Copy(link)]
            }
            "understand" | "seen" if is_case(about) => {
                let deed = if what == "seen" {
                    "seen"
                } else {
                    "acknowledge"
                };
                let path = format!("/api/me/cases/{about}/{deed}");
                self.save(("cases", "seen"), (Method::POST, &path), json(json!({})))
            }
            "appeal" => {
                let body = self.typed_in(&format!("appeal-{about}")).trim().to_owned();
                if body.is_empty() || !is_case(about) {
                    return vec![];
                }
                let path = format!("/api/me/cases/{about}/appeal");
                let body = json(json!({ "body": body }));
                self.save(("cases", "appeal"), (Method::POST, &path), body)
            }
            _ => vec![],
        }
    }

    fn save_profile(&mut self) -> Vec<Step> {
        let me = self.known("profile");
        if !me.is_object() {
            return vec![];
        }
        let mut socials = serde_json::Map::new();
        let mut wrong = None;
        for (at, (key, name, ..)) in SOCIALS.iter().enumerate() {
            let typed = self.typed_or(&format!("social-{key}"), text_of(&me["socials"][key]));
            let handle = clean_handle(key, typed);
            if !handle.is_empty() && !is_handle(at, handle) {
                wrong = wrong.or(Some(*name));
            }
            let handle = Some(handle).filter(|handle| !handle.is_empty());
            socials.insert((*key).to_owned(), handle.into());
        }
        if let Some(platform) = wrong {
            let values = [("platform", platform)];
            let text = self.words.fill("profile.invalidHandle", &values);
            return self.tell("profile", false, text);
        }
        let before = text_of(&me["pronouns"]);
        let pronouns = self.typed_or("pronouns", before).trim().to_owned();
        if !is_pronouns(&pronouns) {
            return self.refuse("profile", "profileEditor.pronounsHelp");
        }
        let color = self.typed_or("bannerColor", text_of(&me["bannerColor"]));
        let color = color.trim().to_lowercase();
        if !color.is_empty() && !is_color(&color) {
            return self.refuse("profile", "profileEditor.bannerColorHelp");
        }
        // Pronouns go first: when the forum doesn't take them, nothing is saved.
        if pronouns != before && self.server().has("PUT /api/me/pronouns") {
            let body = Body::Json(json!({ "pronouns": pronouns }));
            let path = (Method::PUT, "/api/me/pronouns");
            return self.save(("profile", "pronouns"), path, body);
        }
        let line = |name: &str| self.typed_or(name, text_of(&me[name])).trim().to_owned();
        let body = json!({
            "bio": self.typed_or("bio", text_of(&me["bio"])),
            "socials": socials,
            "bannerColor": color,
            "bannerText": line("bannerText"),
            "flair": line("flair"),
        });
        let path = (Method::PATCH, "/api/me");
        self.save(("profile", "profile"), path, Body::Json(body))
    }

    fn save_status(&mut self) -> Vec<Step> {
        let status = &self.known("profile")["status"];
        let line = |name: &str| {
            let known = text_of(&status[name]);
            self.typed_or(&format!("status-{name}"), known).trim()
        };
        // "Today" ends at the member's midnight, not the forum's. Browsers count
        // these minutes the other way around.
        let zone = self.words.zone();
        let ahead = zone.to_offset(jiff::Timestamp::now()).seconds() / 60;
        let body = json!({
            "text": line("text"),
            "emoji": line("emoji"),
            "expiry": self.typed_or("status-expiry", "never"),
            "tzOffset": -ahead,
        });
        let path = (Method::PUT, "/api/me/status");
        self.save(("status", "status"), path, Body::Json(body))
    }

    fn save_fields(&mut self) -> Vec<Step> {
        let known = self.known("fields");
        let mut values = serde_json::Map::new();
        for field in array(&known["fields"]) {
            let id = number_of(&field["id"]);
            let before = answer_text(&known["values"][&id]);
            if field["editable"] == false && !before.is_empty() {
                continue;
            }
            let now = self.typed_or(&format!("field-{id}"), &before).trim();
            let answer = if field["kind"] == "checkbox" {
                json!(now == "1")
            } else {
                json!(now)
            };
            values.insert(id, answer);
        }
        let body = Body::Json(json!({ "values": values }));
        let path = (Method::PUT, "/api/me/user-fields");
        self.save(("fields", "fields"), path, body)
    }

    fn make_key(&mut self) -> Vec<Step> {
        let name = self.typed_in("key-name").trim().to_owned();
        if name.is_empty() {
            return vec![];
        }
        let scopes: Vec<&str> = array(&self.known("keys")["scopes"])
            .filter_map(Value::as_str)
            .filter(|scope| self.is_ticked("scope", scope))
            .collect();
        let body = Body::Json(json!({ "name": name, "scopes": scopes }));
        self.save(("keys", "key"), (Method::POST, "/api/api-keys"), body)
    }

    fn make_hook(&mut self) -> Vec<Step> {
        let url = self.typed_in("hook-url").trim().to_owned();
        if url.is_empty() {
            return vec![];
        }
        let events: Vec<&str> = array(&self.known("hooks")["events"])
            .filter_map(Value::as_str)
            .filter(|event| self.is_ticked("event", event))
            .collect();
        let body = Body::Json(json!({ "url": url, "events": events }));
        self.save(("hooks", "hook"), (Method::POST, "/api/webhooks"), body)
    }

    pub(super) fn is_ticked(&self, kind: &str, name: &str) -> bool {
        let usual = if kind == "scope" && TICKED.contains(&name) {
            "1"
        } else {
            "0"
        };
        self.typed_or(&format!("{kind}-{name}"), usual) == "1"
    }

    fn press_two_step(&mut self, what: &str) -> Vec<Step> {
        match what {
            "two-step" => {
                let Some(mut body) = self.proof("two-step", false) else {
                    return vec![];
                };
                let strong = self.typed_in("two-step-sha256") == "1";
                body["algorithm"] = if strong { "SHA256" } else { "SHA1" }.into();
                let path = (Method::POST, "/api/me/totp/setup");
                self.save(("two-step", "two-step"), path, Body::Json(body))
            }
            "two-step-on" | "two-step-off" => {
                let code = self.typed_in("two-step-code").trim();
                if code.is_empty() {
                    return vec![];
                }
                let body = Body::Json(json!({ "code": code }));
                if what == "two-step-on" {
                    let path = (Method::POST, "/api/me/totp/confirm");
                    self.save(("two-step", "two-step-on"), path, body)
                } else {
                    let path = (Method::POST, "/api/me/totp/disable");
                    self.save(("two-step", "two-step-off"), path, body)
                }
            }
            "ask-codes" => {
                self.settings.said.remove("codes");
                self.settings.once.insert("codes", Value::Null);
                vec![]
            }
            "codes" => {
                let Some(body) = self.proof("codes", true) else {
                    return vec![];
                };
                let path = (Method::POST, "/api/me/totp/backups/generate");
                self.save(("codes", "codes"), path, Body::Json(body))
            }
            _ => {
                self.settings.once.remove("codes");
                vec![]
            }
        }
    }

    fn add_link(&mut self) -> Vec<Step> {
        let label = self.typed_in("link-label").trim().to_owned();
        let href = self.typed_in("link-href").trim().to_owned();
        if label.is_empty() || !is_menu_link(&href) {
            return self.refuse("links", "sidebarLinks.invalid");
        }
        let body = Body::Json(json!({ "scope": "mine", "label": label, "href": href }));
        self.save(
            ("links", "link"),
            (Method::POST, "/api/sidebar-links"),
            body,
        )
    }

    /// The question about deleting the account or unblocking somebody: yes.
    pub(super) fn leave_for_good(&mut self) -> Vec<Step> {
        let Some(body) = self.proof("delete", false) else {
            return vec![];
        };
        let path = (Method::POST, "/api/me/delete");
        self.save(("delete", "delete"), path, Body::Json(body))
    }

    pub(super) fn unblock(&mut self, member: i64, name: &str) -> Vec<Step> {
        let path = format!("/api/users/{member}/block");
        let path = (Method::DELETE, path.as_str());
        self.save_about(("blocks", "unblock"), path, Body::Nothing, name)
    }

    // ---- Pictures

    /// A file for the member's picture or for an emoji. None: it isn't for here.
    pub(super) fn attach_setting(
        &mut self,
        name: &str,
        files: &mut Vec<(String, Vec<u8>)>,
    ) -> Option<Vec<Step>> {
        let panel = match name {
            FACE => "avatar",
            EMOJI => "emoji",
            _ => return None,
        };
        let is_open = self.pages.iter().any(|page| matches!(page, Page::Group(_)));
        let Some((file, bytes)) = files.pop().filter(|_| is_open && self.me.is_some()) else {
            return Some(vec![]);
        };
        if self.settings.busy.contains(panel) {
            return Some(vec![]);
        }
        let named = [("name", file.as_str()), ("limit", "10 MiB")];
        let trouble = if bytes.len() > picture::MOST_BYTES {
            Some("attachments.tooLarge")
        } else if picture::kind(&bytes).is_none() {
            Some("attachments.wrongType")
        } else {
            None
        };
        if let Some(key) = trouble {
            let text = self.words.fill(key, &named);
            return Some(self.tell(panel, false, text));
        }
        self.settings.said.remove(panel);
        self.settings.busy.insert(panel);
        let bytes = bytes.into();
        let file = picture::Raw { name: file, bytes };
        let name = name.to_owned();
        Some(vec![Step::Ask(Ask::Prepare { name, file })])
    }

    fn ask_for_data(&mut self) -> Vec<Step> {
        if self.me.is_none() || !self.settings.busy.insert("data") {
            return vec![];
        }
        let text = self.say("settings.dataPreparing");
        let mut steps = self.tell("data", true, text);
        steps.push(Step::Ask(Ask::Export));
        steps
    }

    pub(super) fn receive_export(&mut self, answer: Result<Answer, ForumError>) -> Vec<Step> {
        // Somebody else is here by now, or nobody.
        if !self.settings.busy.remove("data") {
            return vec![];
        }
        let export = match answer {
            Ok(Answer::Export(export)) => export,
            Err(ForumError::Http(401, why)) => return self.leave(Some(why)),
            Err(error) => return self.tell("data", false, error.message()),
            Ok(_) => return vec![],
        };
        let text = match export.missing {
            0 => self.say("data.zipReady"),
            missing => self
                .words
                .fill("data.imagesMissing", &[("count", &missing.to_string())]),
        };
        let mut steps = self.tell("data", true, text);
        steps.push(Step::Save(export));
        steps
    }

    /// The file with this name couldn't be put where the member wanted it.
    pub fn not_saved(&mut self, file: &str, why: String) {
        if file.ends_with(".png") {
            return self.quote_card_not_saved(why);
        }
        self.tell("data", false, why);
    }

    /// None: it isn't for here.
    pub(super) fn setting_prepared(
        &mut self,
        name: &str,
        file: &str,
        ready: Option<&Picture>,
    ) -> Option<Vec<Step>> {
        let (panel, field) = match name {
            FACE => ("avatar", "avatar"),
            EMOJI => ("emoji", "image"),
            _ => return None,
        };
        // Somebody else is here by now, or nobody.
        if !self.settings.busy.remove(panel) {
            return Some(vec![]);
        }
        let Some(ready) = ready else {
            let text = self.words.fill("attachments.wrongType", &[("name", file)]);
            return Some(self.tell(panel, false, text));
        };
        let (path, body) = if panel == "avatar" {
            ("/api/me/avatar", Body::Nothing)
        } else {
            let name = emoji_name(self.typed_in("emoji-name"));
            ("/api/emoji", Body::Json(json!({ "name": name })))
        };
        let mut steps = self.save((panel, panel), (Method::POST, path), body);
        if let Some(Step::Ask(Ask::Change(Change::Setting(setting)))) = steps.first_mut() {
            setting.picture = Some((field, ready.clone()));
        }
        Some(steps)
    }

    // ---- Answers

    pub(super) fn receive_setting(
        &mut self,
        source: &'static str,
        turn: u64,
        answer: Result<Answer, ForumError>,
    ) -> Vec<Step> {
        if turn != self.settings.turn {
            return vec![];
        }
        match answer {
            Ok(Answer::Setting(answer)) => {
                self.settings.failed.remove(source);
                self.settings.known.insert(source, answer);
                if source == "profile" {
                    self.forget_what_is_saved();
                }
            }
            Ok(_) => {}
            Err(ForumError::Http(401, why)) => return self.leave(Some(why)),
            // What's here is better than nothing.
            Err(_) if self.settings.known.contains_key(source) => {}
            Err(error) => {
                self.settings.failed.insert(source, error.message());
            }
        }
        vec![]
    }

    /// A box that says what the forum says isn't changed any more.
    fn forget_what_is_saved(&mut self) {
        let me = self.settings.known["profile"].clone();
        self.settings.typed.retain(|name, typed| {
            let known = match name.as_str() {
                "bio" | "bannerColor" | "bannerText" | "flair" | "pronouns" => &me[name.as_str()],
                "css" => &me["customCssRaw"],
                "status-text" => &me["status"]["text"],
                "status-emoji" => &me["status"]["emoji"],
                other => match other.strip_prefix("social-") {
                    Some(key) => &me["socials"][key],
                    None => return true,
                },
            };
            typed.trim() != text_of(known).trim()
        });
    }

    pub(super) fn setting_changed(
        &mut self,
        setting: &Setting,
        answer: Result<Value, ForumError>,
    ) -> Vec<Step> {
        // Somebody else is here by now.
        if setting.turn != self.settings.turn {
            return vec![];
        }
        let panel = setting.panel;
        self.settings.busy.remove(panel);
        let answer = match answer {
            Ok(answer) => answer,
            Err(ForumError::Http(401, why)) if !setting.proves => return self.leave(Some(why)),
            Err(_) if panel == SWITCH => return self.refuse(panel, "autoTranslate.saveError"),
            Err(error) => {
                let mut steps = self.tell(panel, false, error.message());
                if matches!(error, ForumError::Http(401, _)) {
                    // A wrong password, or nobody is signed in any more: this one knows.
                    steps.extend(self.asked_again("safety"));
                }
                return steps;
            }
        };
        if setting.proves {
            // Passwords and codes were good for this one time.
            for part in ["password", "code", "new"] {
                self.settings.typed.remove(&format!("{panel}-{part}"));
            }
        }
        let about = [("username", setting.about.as_str())];
        // What it says, and which question to ask again.
        let (key, again) = match setting.deed {
            SWITCH => return self.translation_saved(&setting.about),
            "pronouns" => {
                let typed = self.settings.typed.get("pronouns").cloned();
                if let Some(me) = self.settings.known.get_mut("profile") {
                    me["pronouns"] = typed.unwrap_or_default().trim().into();
                }
                return self.save_profile();
            }
            "profile" => ("profile.updated", Some("profile")),
            "accent" | "header" => ("profile.updated", Some("profile")),
            "css" if answer["approved"] == true => ("profile.cssLive", Some("profile")),
            "css" => {
                // It's only on the profile once somebody looked at it.
                ("profile.cssSaved", None)
            }
            "drop-css" => {
                self.settings.typed.remove("css");
                ("profile.cssRemoved", Some("profile"))
            }
            "status" => ("userFields.saved", Some("profile")),
            "drop-status" => {
                self.settings
                    .typed
                    .retain(|name, _| !name.starts_with("status-"));
                ("userFields.saved", Some("profile"))
            }
            "avatar" => ("profile.pictureUpdated", Some("profile")),
            "fields" => {
                self.settings.known.insert("fields", answer);
                self.settings
                    .typed
                    .retain(|name, _| !name.starts_with("field-"));
                ("userFields.saved", None)
            }
            "hidden" | "presence" => {
                self.settings.known.insert(panel, answer);
                return vec![];
            }
            "kinds" => {
                if let Some(kinds) = self.settings.known.get_mut("kinds") {
                    kinds["muted"] = answer["muted"].clone();
                }
                ("notifPrefs.saved", None)
            }
            "fediverse" => {
                let out = matches!(&setting.body, Body::Json(body) if body["optOut"] == true);
                if let Some(known) = self.settings.known.get_mut("fediverse") {
                    known["optOut"] = out.into();
                }
                (
                    if out {
                        "outside.me.out"
                    } else {
                        "outside.me.in"
                    },
                    None,
                )
            }
            "upgrade" => {
                if let Some(me) = &mut self.me {
                    me["accountsV2"]["version"] = json!(2);
                }
                self.tell(panel, true, self.say("accountsV2.upgraded"));
                return self.other_keys_are_gone();
            }
            "password" => {
                self.tell(panel, true, self.say("profile.passwordChanged"));
                return self.other_keys_are_gone();
            }
            "delete" => {
                let steps = self.leave(None);
                self.said = Some(self.say("profile.accountDeleted"));
                return steps;
            }
            "devices" => {
                if let Some(known) = self.settings.known.get_mut("safety") {
                    known["otherSessions"] = json!(0);
                }
                let count = answer["signedOut"].as_u64().unwrap_or_default().to_string();
                let values = [("count", count.as_str())];
                let text = self.words.fill("account.sessionsDone", &values);
                self.tell(panel, true, text);
                return self.other_keys_are_gone();
            }
            "key" => {
                let token = answer["token"].clone();
                self.settings.once.insert("keys", token);
                self.settings.typed.remove("key-name");
                return self.asked_again("keys");
            }
            "hook" => {
                let secret = answer["secret"].clone();
                self.settings.once.insert("hooks", secret);
                self.settings.typed.remove("hook-url");
                return self.asked_again("hooks");
            }
            "drop-key" => return self.asked_again("keys"),
            "drop-hook" => return self.asked_again("hooks"),
            "try-hook" => {
                let good = answer["ok"] == true;
                let status = number_of(&answer["status"]);
                let text = if good {
                    self.say("webhooks.arrived")
                } else {
                    let values = [("status", status.as_str())];
                    self.words.fill("webhooks.failed", &values)
                };
                self.tell(panel, good, text);
                return self.asked_again("hooks");
            }
            "two-step" => {
                self.settings.code = answer["otpauth"].as_str().and_then(qr_picture);
                self.settings.once.insert("two-step", answer);
                ("twofa.setupMessage", None)
            }
            "two-step-on" | "two-step-off" => {
                self.settings.once.remove("two-step");
                self.settings.once.remove("codes");
                self.settings.code = None;
                self.settings.typed.remove("two-step-code");
                let on = answer["totpEnabled"] == true;
                if let Some(me) = &mut self.me {
                    me["totpEnabled"] = on.into();
                }
                let key = if on { "twofa.nowOn" } else { "twofa.nowOff" };
                (key, Some("safety"))
            }
            "codes" => {
                self.settings.once.insert("codes", answer["codes"].clone());
                return self.asked_again("safety");
            }
            "drop-passkey" => ("security.passkeyRemoved", Some("passkeys")),
            "link" => {
                self.settings.typed.remove("link-label");
                self.settings.typed.remove("link-href");
                ("sidebarLinks.saved", Some(LINKS))
            }
            "drop-link" => ("sidebarLinks.saved", Some(LINKS)),
            "emoji" => {
                self.settings.typed.remove("emoji-name");
                let live = answer["status"] == "approved";
                let key = if live {
                    "communityEmoji.addedNow"
                } else {
                    "communityEmoji.sentForReview"
                };
                (key, Some("emoji"))
            }
            "drop-emoji" => return self.asked_again("emoji"),
            "unblock" => ("blocks.unblocked", Some("blocks")),
            "unfollow" => ("follow.unfollowed", Some("following")),
            "seen" => return self.asked_again("cases"),
            "appeal" => ("modnotice.appealSent", Some("cases")),
            _ => return vec![],
        };
        let text = self.words.fill(key, &about);
        self.tell(panel, true, text);
        let mut steps: Vec<Step> = again
            .into_iter()
            .flat_map(|source| self.asked_again(source))
            .collect();
        if again == Some("profile") {
            // Their picture and name are around the app too.
            steps.push(Step::Ask(Ask::Who));
        }
        steps
    }

    /// The forum took out every other way in: sessions, keys, webhooks and passkeys.
    fn other_keys_are_gone(&mut self) -> Vec<Step> {
        self.settings.once.remove("keys");
        self.settings.once.remove("hooks");
        let mut sources = self.sources("security");
        sources.extend(
            self.sources("twofactor")
                .into_iter()
                .filter(|source| *source != "safety"),
        );
        sources
            .into_iter()
            .map(|source| self.ask_setting(source))
            .collect()
    }

    fn asked_again(&mut self, source: &'static str) -> Vec<Step> {
        let has = self.server().has(self.address_of(source).1);
        has.then(|| self.ask_setting(source)).into_iter().collect()
    }

    // ---- The view

    pub(super) fn show_settings(&self, window: &Window) -> [(&'static str, Value); 5] {
        let group = match self.reading(window.room) {
            Some(Page::Group(key)) => self.show_group(key),
            _ => Value::Null,
        };
        let is_open = matches!(self.aside(window.room), Some(Page::Settings));
        let owner = self.site.text("default_text_size");
        [
            (
                "settings",
                is_open.then(|| self.show_groups(window.room)).into(),
            ),
            ("group", group),
            ("look", self.kept.looks.view(owner)),
            (
                "lively",
                (self.site.is_on("fun") && !self.kept.looks.still).into(),
            ),
            ("menuLinks", self.menu_links()),
        ]
    }

    fn show_group(&self, key: &str) -> Value {
        let known = GROUPS.iter().find(|(known, ..)| *known == key);
        let title = known.map(|(_, icon, title)| (icon, self.say(title)));
        let (icon, title) = title.unwrap_or((&"person", String::new()));
        json!({ "key": key, "icon": icon, "title": title, "panels": self.panels(key) })
    }

    fn show_groups(&self, room: Room) -> Value {
        let open = match self.reading(room) {
            Some(Page::Group(key)) => *key,
            _ => "",
        };
        let words = self.settings.find.trim().to_lowercase();
        let groups: Vec<Value> = self
            .groups()
            .map(|(key, icon, title)| {
                json!({ "key": key, "icon": icon, "title": self.say(title), "picked": *key == open })
            })
            .collect();
        let found = (!words.is_empty()).then(|| {
            let all = self.groups().flat_map(|(key, _, title)| {
                let group = self.say(title);
                let panels = self.panels(key).into_iter();
                panels.filter(|panel| says(panel, &words)).map(move |panel| {
                    json!({ "group": key, "icon": panel["icon"], "title": panel["title"], "about": group })
                })
            });
            all.collect::<Vec<_>>()
        });
        json!({ "find": self.settings.find, "groups": groups, "found": found, "guest": self.me.is_none() })
    }

    /// The community's links and the member's own.
    fn menu_links(&self) -> Value {
        let known = self.known(LINKS);
        let all = ["community", "mine"]
            .into_iter()
            .flat_map(|whose| array(&known[whose]));
        let good = all.filter(|link| {
            let label = link["label"]
                .as_str()
                .is_some_and(|label| !label.is_empty());
            label && link["href"].as_str().is_some_and(is_menu_link)
        });
        good.map(|link| json!({ "label": link["label"], "href": link["href"] }))
            .collect()
    }
}

pub(super) fn group_place(key: &str) -> String {
    format!("settings-{key}")
}

fn is_emoji_name(name: &str) -> bool {
    let fits = |sign: char| matches!(sign, 'a'..='z' | '0'..='9' | '_');
    (2..=32).contains(&name.len()) && name.chars().all(fits)
}
/// An answer to one of the owner's questions, as text.
pub(super) fn answer_text(answer: &Value) -> String {
    match answer {
        Value::Null => String::new(),
        Value::Bool(yes) => String::from(if *yes { "1" } else { "0" }),
        other => number_of(other),
    }
}

/// Does anything the reader sees on this panel have these words?
fn says(panel: &Value, words: &str) -> bool {
    const SEEN: [&str; 6] = ["title", "note", "label", "text", "about", "help"];
    match panel {
        Value::Object(parts) => parts.iter().any(|(name, part)| match part {
            Value::String(text) => {
                SEEN.contains(&name.as_str()) && text.to_lowercase().contains(words)
            }
            part => says(part, words),
        }),
        Value::Array(parts) => parts.iter().any(|part| says(part, words)),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{act, app, member as sign_in, BIG, WINDOW};
    use super::*;
    use crate::member::Files;

    fn asked(steps: &[Step]) -> Vec<&str> {
        let path = |step: &Step| match step {
            Step::Ask(Ask::Setting { source, .. }) => Some(*source),
            _ => None,
        };
        steps.iter().filter_map(path).collect()
    }

    fn know(app: &mut App, source: &'static str, answer: Value) {
        let turn = app.settings.turn;
        let ask = Ask::Setting {
            source,
            path: String::new(),
            turn,
        };
        app.receive(&ask, Ok(Answer::Setting(answer)));
    }

    /// Moss, with this group open and the page of Moss known.
    fn open(group: &str) -> App {
        let mut app = app();
        sign_in(&mut app);
        act(&mut app, "openSettings", json!([group]));
        let me = json!({
            "username": "moss", "bio": "hi", "pronouns": "they/them", "flair": "",
            "bannerColor": "#3f8a63", "bannerText": "", "profileAccent": "#d05f4c",
            "socials": { "github": "moss" }, "status": null, "customCssRaw": "",
        });
        know(&mut app, "profile", me);
        app
    }

    #[test]
    fn the_data_comes_as_a_file() {
        let mut app = open("account");
        let steps = act(&mut app, "pressSetting", json!(["data"]));
        assert_eq!(steps, [Step::Ask(Ask::Export)]);
        assert_eq!(act(&mut app, "pressSetting", json!(["data"])), [], "once");
        let no = ForumError::Http(429, "slow down".into());
        app.receive(&Ask::Export, Err(no));
        assert_eq!(app.settings.said["data"], (false, "slow down".into()));

        act(&mut app, "pressSetting", json!(["data"]));
        let file = crate::export::Writer::new(&json!({})).unwrap();
        let export = file.finish(2).unwrap();
        let answer = || Ok(Answer::Export(export.clone()));
        let steps = app.receive(&Ask::Export, answer());
        assert_eq!(steps, [Step::Save(export.clone())]);
        assert!(app.settings.said["data"].1.contains('2'));
        assert_eq!(app.receive(&Ask::Export, answer()), [], "nobody asked");
    }

    fn typing(app: &mut App, name: &str, text: &str) {
        act(app, "typed", json!([format!("set-{name}"), text]));
    }

    fn pressed(app: &mut App, id: &str) -> Option<Setting> {
        saving(&act(app, "pressSetting", json!([id])))
    }

    fn saving(steps: &[Step]) -> Option<Setting> {
        steps.iter().find_map(|step| match step {
            Step::Ask(Ask::Change(Change::Setting(setting))) => Some((**setting).clone()),
            _ => None,
        })
    }

    fn body(setting: &Setting) -> &Value {
        match &setting.body {
            Body::Json(body) => body,
            _ => &Value::Null,
        }
    }

    fn answer(app: &mut App, setting: Setting, answer: Result<Value, ForumError>) -> Vec<Step> {
        let ask = Ask::Change(Change::Setting(Box::new(setting)));
        app.receive(&ask, answer.map(Answer::Changed))
    }

    fn panel(app: &App, key: &str) -> Value {
        let view = app.view(&WINDOW);
        let panels = array(&view["group"]["panels"]);
        let mut found = panels.filter(|panel| panel["key"] == key);
        found.next().cloned().unwrap_or_default()
    }

    fn item(panel: &Value, name: &str) -> Value {
        let is_it = |item: &&Value| item["name"] == name || item["id"] == name;
        let found = array(&panel["items"]).find(is_it);
        found.cloned().unwrap_or_default()
    }

    #[test]
    fn without_an_account_there_is_only_what_stays_on_this_device() {
        let mut app = app();
        assert!(asked(&act(&mut app, "openLink", json!(["/?settings=security"]))).is_empty());
        let view = app.view(&WINDOW);
        let groups: Vec<&Value> = array(&view["settings"]["groups"])
            .map(|group| &group["key"])
            .collect();
        assert_eq!(groups, ["appearance", "fun"]);
        assert!(view["group"].is_null());
        act(&mut app, "openGroup", json!(["security"]));
        assert!(app.view(&WINDOW)["group"].is_null());
        act(&mut app, "openGroup", json!(["appearance"]));
        assert_eq!(panel(&app, "look")["key"], "look");
        assert!(pressed(&mut app, "devices").is_none());
    }

    #[test]
    fn a_link_opens_its_group_and_back_goes_to_the_list() {
        let mut app = app();
        sign_in(&mut app);
        let steps = act(&mut app, "openLink", json!(["/?settings=people"]));
        assert_eq!(asked(&steps), ["blocks", "following", "presence"]);
        assert_eq!(app.view(&WINDOW)["group"]["key"], "people");
        act(&mut app, "back", json!([]));
        let view = app.view(&WINDOW);
        assert!(view["group"].is_null() && view["settings"]["groups"][0]["key"] == "profile");
        act(&mut app, "back", json!([]));
        assert!(app.view(&WINDOW)["settings"].is_null());
    }

    #[test]
    fn a_big_window_shows_the_groups_beside_the_first_one() {
        let mut app = app();
        sign_in(&mut app);
        app.act("openSettings", &[], &BIG);
        let view = app.view(&BIG);
        assert_eq!(view["group"]["key"], "profile");
        assert_eq!(view["settings"]["groups"][0]["picked"], true);
        app.act("openGroup", &[json!("people")], &BIG);
        assert_eq!(app.view(&BIG)["group"]["key"], "people");
        app.act("close", &[], &BIG);
        assert!(app.pages.is_empty(), "both parts are one thing to close");
    }

    #[test]
    fn the_box_finds_panels_in_every_group() {
        let mut app = app();
        sign_in(&mut app);
        act(&mut app, "openSettings", json!([]));
        let steps = act(&mut app, "typed", json!(["find-setting", "Two-Factor"]));
        assert!(
            asked(&steps).contains(&"safety"),
            "what isn't here yet is asked"
        );
        let steps = act(&mut app, "typed", json!(["find-setting", "two-factor "]));
        assert!(asked(&steps).is_empty(), "only once");
        let found = app.view(&WINDOW)["settings"]["found"].clone();
        assert!(array(&found).any(|panel| panel["group"] == "twofactor"));
        act(&mut app, "typed", json!(["find-setting", "zzzz"]));
        assert_eq!(app.view(&WINDOW)["settings"]["found"], json!([]));
        act(&mut app, "openGroup", json!(["twofactor"]));
        assert_eq!(app.view(&WINDOW)["settings"], Value::Null);
        assert!(app.settings.find.is_empty());
    }

    #[test]
    fn pronouns_go_first_and_then_the_rest() {
        let mut app = open("profile");
        typing(&mut app, "pronouns", " she/her ");
        typing(&mut app, "social-cashapp", "$moss");
        typing(&mut app, "bannerColor", "#4D8FC4");
        let first = pressed(&mut app, "profile").expect("something to save");
        assert_eq!(first.path, "/api/me/pronouns");
        assert_eq!(*body(&first), json!({ "pronouns": "she/her" }));
        assert!(pressed(&mut app, "profile").is_none(), "one at a time");
        let steps = answer(&mut app, first, Ok(json!({ "pronouns": "she/her" })));
        let then = saving(&steps).expect("the rest");
        assert_eq!(
            (then.method.as_str(), then.path.as_str()),
            ("PATCH", "/api/me")
        );
        assert_eq!(body(&then)["bio"], "hi");
        assert_eq!(body(&then)["bannerColor"], "#4d8fc4");
        assert_eq!(body(&then)["socials"]["cashapp"], "moss");
        assert_eq!(body(&then)["socials"]["github"], "moss");
        assert!(body(&then)["socials"]["x"].is_null());
        let steps = answer(&mut app, then, Ok(json!({ "ok": true })));
        assert_eq!(asked(&steps), ["profile"]);
        assert_eq!(panel(&app, "profile")["good"], true);
        know(
            &mut app,
            "profile",
            json!({ "pronouns": "she/her", "bannerColor": "#4d8fc4" }),
        );
        assert!(!app.settings.typed.contains_key("pronouns"), "it's saved");
    }

    #[test]
    fn a_wrong_handle_or_color_is_not_sent() {
        let mut app = open("profile");
        typing(&mut app, "social-x", "moss goblin");
        assert!(pressed(&mut app, "profile").is_none());
        let said = panel(&app, "profile");
        assert!(
            said["good"] == false && said["said"].as_str().is_some_and(|text| !text.is_empty())
        );
        typing(&mut app, "social-x", "");
        typing(&mut app, "bannerColor", "green");
        assert!(pressed(&mut app, "profile").is_none());
        typing(&mut app, "accent", "#12");
        assert!(pressed(&mut app, "accent").is_none());
    }

    #[test]
    fn a_wrong_password_is_no_reason_to_sign_out() {
        let mut app = open("security");
        assert!(pressed(&mut app, "password").is_none(), "nothing typed");
        typing(&mut app, "password-password", "old one");
        typing(&mut app, "password-new", "a new long one");
        let change = pressed(&mut app, "password").expect("both are there");
        assert!(!format!("{change:?}").contains("old one"), "never in a log");
        let no = Err(ForumError::Http(401, "that's not it".into()));
        answer(&mut app, change, no);
        assert!(app.me.is_some());
        assert_eq!(panel(&app, "password")["said"], "that's not it");
        let change = pressed(&mut app, "password").expect("again");
        answer(&mut app, change, Ok(json!({ "ok": true })));
        assert!(app.settings.typed.is_empty(), "gone once it worked");

        let change = pressed(&mut app, "devices").expect("no password needed");
        answer(
            &mut app,
            change,
            Err(ForumError::Http(401, "sign in".into())),
        );
        assert!(app.me.is_none(), "this one says that the session ended");
    }

    #[test]
    fn the_next_member_sees_nothing_of_the_last_one() {
        let mut app = open("security");
        typing(&mut app, "password-password", "secret");
        app.settings.once.insert("keys", json!("wk_secret"));
        let late = pressed(&mut app, "devices").expect("a change");
        let turn = app.settings.turn;
        app.leave(None);
        assert!(app.settings.typed.is_empty() && app.settings.once.is_empty());
        let ask = Ask::Setting {
            source: "keys",
            path: String::new(),
            turn,
        };
        app.receive(&ask, Ok(Answer::Setting(json!({ "keys": [] }))));
        assert!(app.settings.known.is_empty(), "too late");
        assert!(answer(&mut app, late, Ok(json!({ "signedOut": 2 }))).is_empty());
        assert!(app.settings.said.is_empty());
    }

    #[test]
    fn two_step_sign_in_goes_on_and_off() {
        let mut app = open("twofactor");
        typing(&mut app, "two-step-password", "pw");
        act(
            &mut app,
            "flipSetting",
            json!(["tick:two-step-sha256", true]),
        );
        let start = pressed(&mut app, "two-step").expect("a password");
        assert_eq!(
            *body(&start),
            json!({ "currentPassword": "pw", "algorithm": "SHA256" })
        );
        let secret = json!({ "secret": "ABC", "otpauth": "otpauth://totp/x?secret=ABC" });
        answer(&mut app, start, Ok(secret));
        let shown = panel(&app, "two-step");
        let code = array(&shown["items"]).find(|item| item["kind"] == "code-to-scan");
        let address = text_of(&code.expect("a code to scan")["address"]).to_owned();
        assert!(app.own_picture(&address).is_some(), "it's drawn here");
        typing(&mut app, "two-step-code", " 123456 ");
        let on = pressed(&mut app, "two-step-on").expect("a code");
        assert!(on.proves && *body(&on) == json!({ "code": "123456" }));
        answer(&mut app, on, Ok(json!({ "totpEnabled": true })));
        assert!(app.own_picture(&address).is_none());
        assert!(!panel(&app, "codes").is_null(), "backup codes come with it");
        pressed(&mut app, "ask-codes");
        typing(&mut app, "codes-password", "pw");
        assert!(
            pressed(&mut app, "codes").is_none(),
            "it wants the code too"
        );
        typing(&mut app, "codes-code", "1");
        let codes = pressed(&mut app, "codes").expect("both");
        answer(&mut app, codes, Ok(json!({ "codes": ["one", "two"] })));
        let shown = panel(&app, "codes");
        assert!(array(&shown["items"]).any(|item| item["text"] == "one\ntwo"));
        pressed(&mut app, "codes-done");
        assert!(app.settings.once.is_empty());
    }

    #[test]
    fn a_key_is_shown_this_one_time() {
        let mut app = open("security");
        let known = json!({ "keys": [], "max": 5, "scopes": ["whoami", "unread", "read", "post"] });
        know(&mut app, "keys", known);
        assert!(pressed(&mut app, "key").is_none(), "it needs a name");
        typing(&mut app, "key-name", "bot");
        act(&mut app, "flipSetting", json!(["tick:scope-read", true]));
        act(&mut app, "flipSetting", json!(["tick:scope-unread", false]));
        let made = pressed(&mut app, "key").expect("a name");
        assert_eq!(
            *body(&made),
            json!({ "name": "bot", "scopes": ["whoami", "read"] })
        );
        answer(&mut app, made, Ok(json!({ "token": "wk_1" })));
        let text = panel(&app, "keys").to_string();
        assert!(text.contains("wk_1"));
        act(&mut app, "openSettings", json!(["security"]));
        assert!(!panel(&app, "keys").to_string().contains("wk_1"));
    }

    #[test]
    fn what_cannot_be_undone_asks_first() {
        let mut app = open("account");
        act(&mut app, "pressSetting", json!(["delete-account"]));
        assert!(
            app.asking.is_none(),
            "without a password there's nothing to ask"
        );
        typing(&mut app, "delete-password", "pw");
        assert!(pressed(&mut app, "delete-account").is_none());
        let gone = saving(&act(&mut app, "yes", json!([]))).expect("yes means yes");
        assert_eq!(gone.path, "/api/me/delete");
        answer(&mut app, gone, Ok(json!({ "ok": true })));
        assert!(app.me.is_none() && app.said.is_some());

        let mut app = open("people");
        let blocks = json!({ "blocks": [
            { "id": 4, "username": "wasp", "ownDirection": true },
            { "id": 5, "username": "bee", "ownDirection": false },
        ] });
        know(&mut app, "blocks", blocks);
        let shown = panel(&app, "blocks");
        assert_eq!(array(&shown["items"][1]["buttons"]).count(), 0);
        assert!(pressed(&mut app, "unblock:4").is_none());
        let free = saving(&act(&mut app, "yes", json!([]))).expect("yes");
        assert_eq!(free.path, "/api/users/4/block");
        answer(&mut app, free, Ok(Value::Null));
        assert!(text_of(&panel(&app, "blocks")["said"]).contains("wasp"));
    }

    #[test]
    fn looks_stay_on_this_device() {
        let mut app = open("appearance");
        let steps = act(&mut app, "chooseSetting", json!(["size", "larger"]));
        assert_eq!(steps, [Step::Keep]);
        act(&mut app, "flipSetting", json!(["square", true]));
        act(&mut app, "flipSetting", json!(["headline", false]));
        let view = app.view(&WINDOW);
        assert_eq!(view["look"]["scale"], 1.25);
        assert!(view["look"]["square"] == true && view["lively"] == false);
        pressed(&mut app, "reset");
        let view = app.view(&WINDOW);
        assert_eq!(view["look"]["scale"], 1.);
        assert_eq!(view["lively"], false, "that one isn't about reading");
        // They aren't the member's, so they stay for whoever is next.
        act(&mut app, "flipSetting", json!(["easy", true]));
        app.leave(None);
        assert!(app.kept.looks.easy);
    }

    #[test]
    fn your_links_are_in_the_menu() {
        let mut app = open("appearance");
        typing(&mut app, "link-label", "ideas");
        typing(&mut app, "link-href", "//evil.test");
        assert!(pressed(&mut app, "link").is_none());
        typing(&mut app, "link-href", "/c/suggestions");
        assert!(pressed(&mut app, "link").is_some());
        let links = json!({
            "community": [{ "id": 1, "label": "blog", "href": "https://example.com" }],
            "mine": [{ "id": 2, "label": "bad", "href": "javascript:alert(1)" }],
            "max": { "mine": 10 },
        });
        know(&mut app, "links", links);
        let shown = app.view(&WINDOW)["menuLinks"].clone();
        assert_eq!(
            shown,
            json!([{ "label": "blog", "href": "https://example.com" }])
        );
    }

    #[test]
    fn a_picture_of_you_goes_as_a_form() {
        let mut app = open("profile");
        assert_eq!(
            act(&mut app, "pressSetting", json!(["avatar"])),
            [Step::Pick(FACE.into())]
        );
        app.attach(FACE, vec![("a.txt".into(), b"not a picture".to_vec())]);
        assert_eq!(panel(&app, "avatar")["good"], false);
        let mut png = b"\x89PNG\r\n\x1a\n".to_vec();
        png.extend([0; 20]);
        let steps = app.attach(FACE, vec![("me.png".into(), png.clone())]);
        let Some(Step::Ask(ask @ Ask::Prepare { .. })) = steps.first() else {
            panic!("it's made ready first");
        };
        let ready = Picture::made("me.png", png);
        let steps = app.receive(ask, Ok(Answer::Prepared(ready.clone())));
        let sent = saving(&steps).expect("the picture");
        let change = Change::Setting(Box::new(sent));
        assert_eq!(change.request().1, "/api/me/avatar");
        let Some(Files {
            field, pictures, ..
        }) = change.files()
        else {
            panic!("a form");
        };
        assert!(field == "avatar" && pictures[0] == ready);
    }

    #[test]
    fn an_answer_you_may_give_once_is_only_shown() {
        let mut app = open("profile");
        let fields = json!({
            "fields": [
                { "id": 1, "label": "age of your cat", "kind": "text", "editable": true, "showOnProfile": false },
                { "id": 2, "label": "robot", "kind": "checkbox", "editable": true },
                { "id": 3, "label": "locked", "kind": "text", "editable": false },
            ],
            "values": { "2": "1", "3": "yes" },
        });
        know(&mut app, "fields", fields);
        typing(&mut app, "field-1", "7");
        let saved = pressed(&mut app, "fields").expect("answers");
        assert_eq!(*body(&saved), json!({ "values": { "1": "7", "2": true } }));
        assert_eq!(item(&panel(&app, "fields"), "set-field-1")["value"], "7");
    }

    #[test]
    fn a_ban_has_no_form_to_disagree() {
        let mut app = open("moderation");
        let case = |id: &str, outcome| json!({ "id": id, "outcome": outcome, "status": "active", "createdAt": "2026-12-01T10:00:00Z", "infractions": [{ "reason": "spam" }] });
        know(
            &mut app,
            "cases",
            json!({ "cases": [case("0D4B11C2A7", "ban"), case("3FA91C07BE", "warning")] }),
        );
        let shown = panel(&app, "cases");
        assert!(
            item(&shown, "set-appeal-0D4B11C2A7").is_null()
                && !item(&shown, "set-appeal-3FA91C07BE").is_null()
        );
        assert!(
            pressed(&mut app, "appeal:3FA91C07BE").is_none(),
            "it's empty"
        );
        typing(&mut app, "appeal-3FA91C07BE", " why? ");
        let sent = pressed(&mut app, "appeal:3FA91C07BE").expect("a reason");
        assert_eq!(sent.path, "/api/me/cases/3FA91C07BE/appeal");
        assert_eq!(*body(&sent), json!({ "body": "why?" }));
    }

    #[test]
    fn invisible_is_a_number_on_the_forum() {
        let mut app = open("people");
        know(&mut app, "presence", json!({ "invisible": 1 }));
        let options = item(&panel(&app, "presence"), "presence")["options"].clone();
        assert!(options[0]["picked"] == false && options[1]["picked"] == true);
    }

    #[test]
    fn secrets_stay_behind_when_you_go_somewhere_else() {
        for away in ["openGroup", "close", "openLink"] {
            let mut app = open("security");
            app.settings.once.insert("keys", json!("wk_1"));
            app.settings.code = qr_picture("otpauth://totp/x");
            typing(&mut app, "password-password", "old");
            typing(&mut app, "password-new", "newer");
            typing(&mut app, "key-name", "bot");
            assert_eq!(app.settings.once.len(), 1, "it's still open");
            let to = if away == "openLink" {
                "/posts/2"
            } else {
                "fun"
            };
            act(&mut app, away, json!([to]));
            assert!(
                app.settings.once.is_empty() && app.settings.code.is_none(),
                "{away}"
            );
            let left: Vec<&String> = app.settings.typed.keys().collect();
            assert!(
                left.iter().all(|name| *name == "key-name"),
                "{away}: {left:?}"
            );
        }
    }

    #[test]
    fn a_session_that_ended_is_noticed_with_a_password_too() {
        let mut app = open("security");
        typing(&mut app, "password-password", "old");
        typing(&mut app, "password-new", "newer");
        let change = pressed(&mut app, "password").expect("both");
        let ended = || ForumError::Http(401, "your session ran out".into());
        let steps = answer(&mut app, change, Err(ended()));
        assert!(app.me.is_some(), "it can be only the password");
        assert_eq!(asked(&steps), ["safety"]);
        let Some(Step::Ask(ask)) = steps.into_iter().find(|step| matches!(step, Step::Ask(_)))
        else {
            panic!("a question");
        };
        app.receive(&ask, Err(ended()));
        assert!(app.me.is_none() && app.settings.typed.is_empty());
    }

    #[test]
    fn a_new_password_ends_every_other_way_in() {
        let mut app = open("security");
        app.settings.once.insert("keys", json!("wk_1"));
        typing(&mut app, "password-password", "old");
        typing(&mut app, "password-new", "newer");
        let change = pressed(&mut app, "password").expect("both");
        let steps = answer(&mut app, change, Ok(json!({ "ok": true })));
        let again = asked(&steps);
        assert!(
            ["safety", "passkeys"]
                .iter()
                .all(|source| again.contains(source)),
            "{again:?}"
        );
        assert!(app.settings.once.is_empty());
    }
}
