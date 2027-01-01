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

//! Every page of the desk: what it reads and what stands on it, the same as
//! public/js/desk does it for the website.

use serde_json::{json, Value};
use wempos_forum_core::card::board_label;

use crate::ask::Read;
use crate::forms::Kind;
use crate::pieces::{
    icon, list, plain, text, Bar, Body, Button, Call, Card, Entry, Group, Me, Pen, Place, Press,
    Tab, Tone,
};
use wempos_forum_core::site::Site;

pub const DASHBOARD: &str = "dashboard";

type Reads = fn(view: Option<&str>, me: &Me) -> Vec<Read>;
type Build = fn(pen: &Pen, view: Option<&str>, data: &[Value]) -> Body;

/// A page in the desk's menu, in the website's order.
pub struct Section {
    pub slug: &'static str,
    pub icon: &'static str,
    pub label: &'static str,
    lede: &'static str,
    module: Option<&'static str>,
    owner: bool,
    /// How the app shows it. Without it, it opens on the website.
    own: Option<(Reads, Build)>,
}

const fn page(
    slug: &'static str,
    icon: &'static str,
    label: &'static str,
    lede: &'static str,
) -> Section {
    Section {
        slug,
        icon,
        label,
        lede,
        module: None,
        owner: false,
        own: None,
    }
}

impl Section {
    const fn shown(mut self, reads: Reads, build: Build) -> Self {
        self.own = Some((reads, build));
        self
    }

    const fn module(mut self, module: &'static str) -> Self {
        self.module = Some(module);
        self
    }

    const fn owner(mut self) -> Self {
        self.owner = true;
        self
    }

    fn is_for(&self, me: &Me, site: &Site) -> bool {
        (!self.owner || me.is_owner()) && self.module.is_none_or(|module| site.opted_in(module))
    }

    pub fn press(&self) -> Press {
        match self.own {
            Some(_) => Press::Go {
                place: Place::section(self.slug),
            },
            None => Press::Web {
                path: format!("/admin/{}", self.slug),
            },
        }
    }
}

macro_rules! one {
    ($path:literal) => {
        |_, _| vec![Read::new($path)]
    };
}

pub const SECTIONS: [Section; 29] = [
    page(
        DASHBOARD,
        "svgkit/layout-grid",
        "admin.section.dashboard",
        // The website's own line talks about its rail, which a phone doesn't have.
        "",
    )
    .shown(waiting_reads, overview),
    page(
        "reports",
        "flag",
        "admin.section.allReports",
        "admin.lede.allReports",
    )
    .shown(report_reads, reports),
    page(
        "appeals",
        "svgkit/scale",
        "admin.section.appeals",
        "admin.lede.appeals",
    )
    .shown(one!("/api/admin/appeals"), appeals),
    page(
        "approvals",
        "svgkit/user-plus",
        "admin.section.approvals",
        "admin.lede.approvals",
    )
    .module("must-approve-users")
    .shown(one!("/api/admin/member-approvals"), approvals),
    page(
        "held-posts",
        "svgkit/hourglass",
        "admin.section.heldPosts",
        "admin.lede.heldPosts",
    )
    .module("approve-post-count")
    .shown(one!("/api/admin/post-approvals"), held_posts),
    page(
        "assigned",
        "svgkit/user-check",
        "admin.section.assigned",
        "admin.lede.assigned",
    )
    .module("discourse-assign")
    .shown(one!("/api/admin/assignments"), assigned),
    page(
        "cases",
        "svgkit/gavel",
        "admin.section.cases",
        "admin.lede.cases",
    )
    .shown(
        |_, _| {
            vec![
                Read::new("/api/admin/cases?status=pending_review"),
                Read::new("/api/admin/case-events"),
            ]
        },
        cases,
    ),
    page("media", "image", "admin.section.media", "admin.lede.media"),
    page(
        "css",
        "svgkit/palette",
        "admin.section.css",
        "admin.lede.css",
    )
    .shown(one!("/api/admin/css"), css),
    page("hidden", "lucide/eye-off", "admin.section.hidden", "")
        .shown(one!("/api/admin/hidden"), hidden),
    page(
        "bans",
        "svgkit/ban",
        "admin.section.bans",
        "admin.lede.bans",
    )
    .shown(one!("/api/admin/bans"), bans),
    page(
        "automod",
        "shield",
        "admin.section.automod",
        "admin.lede.automod",
    )
    .shown(one!("/api/admin/automod"), automod),
    page("tags", "tag", "admin.section.tags", "admin.lede.tags").shown(one!("/api/tags"), tags),
    page("rules", "scroll", "admin.section.rules", "admin.lede.rules")
        .shown(one!("/api/rules"), rules),
    page(
        "filter",
        "svgkit/funnel",
        "admin.section.filter",
        "admin.lede.filter",
    )
    .shown(one!("/api/admin/filter"), filter),
    page(
        "watched-words",
        "eye",
        "admin.section.watchedWords",
        "admin.lede.watchedWords",
    )
    .module("watched-words")
    .shown(one!("/api/admin/watched-words"), watched_words),
    page(
        "branding",
        "svgkit/sparkles",
        "admin.section.branding",
        "admin.lede.branding",
    )
    .shown(branding_reads, branding),
    page(
        "sidebar-links",
        "link",
        "admin.section.sidebarLinks",
        "admin.lede.sidebarLinks",
    )
    .module("custom-sidebar-sections")
    .shown(one!("/api/sidebar-links"), menu_links),
    page(
        "shared-drafts",
        "pen",
        "admin.section.sharedDrafts",
        "admin.lede.sharedDrafts",
    )
    .module("shared-drafts"),
    page(
        "silence",
        "svgkit/volume-x",
        "modules.label.silence",
        "modules.desc.silence",
    )
    .module("user-silence")
    .shown(one!("/api/admin/silence"), silence),
    page(
        "bulk-actions",
        "svgkit/list-checks",
        "modules.label.bulkActions",
        "modules.desc.bulkActions",
    )
    .module("bulk-actions")
    .shown(|_, _| vec![], bulk),
    page(
        "move-reply",
        "svgkit/arrow-right",
        "modules.label.movePosts",
        "modules.desc.movePosts",
    )
    .module("move-posts")
    .shown(|_, _| vec![], move_reply),
    page(
        "board-moves",
        "svgkit/arrow-up-down",
        "admin.section.boardMoves",
        "admin.lede.boardMoves",
    )
    .shown(one!("/api/admin/move-board"), board_moves),
    page(
        "site-texts",
        "svgkit/type",
        "admin.section.siteTexts",
        "admin.lede.siteTexts",
    )
    .owner()
    .module("site-texts"),
    page(
        "user-fields",
        "svgkit/user-cog",
        "admin.section.userFields",
        "admin.lede.userFields",
    )
    .owner()
    .module("user-fields"),
    page(
        "site-health",
        "svgkit/activity",
        "admin.section.siteHealth",
        "admin.lede.siteHealth",
    )
    .shown(health_reads, health),
    page(
        "staff-log",
        "svgkit/history",
        "admin.section.staffLog",
        "admin.lede.staffLog",
    )
    .owner()
    .shown(one!("/api/admin/actions"), staff_log),
    page(
        "experiments",
        "svgkit/flask-conical",
        "admin.section.experiments",
        "admin.lede.experiments",
    )
    .owner(),
    page(
        "settings",
        "sliders",
        "admin.section.siteSettings",
        "admin.lede.siteSettings",
    )
    .owner(),
];
const IMPORT: Section = page(
    "import",
    "svgkit/download",
    "admin.section.import",
    "admin.lede.import",
)
.owner()
.module("community-import");

/// The pages this person has on this forum.
pub fn sections_for<'a>(me: &'a Me, site: &'a Site) -> impl Iterator<Item = &'static Section> + 'a {
    SECTIONS
        .iter()
        .chain([&IMPORT])
        .filter(|section| section.is_for(me, site))
}

fn find(slug: &str) -> &'static Section {
    let found = SECTIONS.iter().find(|section| section.slug == slug);
    found.unwrap_or(&SECTIONS[0])
}

/// Text in an address.
pub fn escaped(text: &str) -> String {
    reqwest::Url::parse_with_params("x:", [("", text)])
        .map(|url| url.query().unwrap_or_default()[1..].replace('+', "%20"))
        .unwrap_or_default()
}

impl Place {
    pub fn reads(&self, me: &Me) -> Vec<Read> {
        match self {
            Self::Section { slug, view } => find(slug)
                .own
                .map_or_else(Vec::new, |(reads, _)| reads(view.as_deref(), me)),
            Self::Found { name } => vec![Read::new(format!(
                "/api/admin/users/search?q={}",
                escaped(name)
            ))],
            Self::Member { id, .. } => vec![
                Read::new(format!("/api/admin/users/{id}/recent-posts")),
                Read::new(format!("/api/admin/members/{id}/notes")),
            ],
            Self::Case { id } => vec![Read::new(format!("/api/admin/cases/{}", escaped(id)))],
            Self::History { name } => vec![Read::new(format!(
                "/api/admin/moderation/member?username={}",
                escaped(name)
            ))],
        }
    }

    pub fn title(&self, pen: &Pen) -> String {
        match self {
            Self::Section { slug, .. } => pen.say(find(slug).label),
            Self::Found { .. } => pen.say("desk.bans.searchLabel"),
            Self::Member { name, .. } => name.clone(),
            Self::Case { .. } => pen.say("admin.section.cases"),
            Self::History { .. } => pen.say("desk.cases.lookupTitle"),
        }
    }

    pub fn build(&self, pen: &Pen, data: &[Value]) -> Body {
        match self {
            Self::Section { slug, view } => {
                let section = find(slug);
                let mut body = section.own.map_or_else(Body::default, |(_, build)| {
                    build(pen, view.as_deref(), data)
                });
                body.lede = (!section.lede.is_empty()).then(|| pen.say(section.lede));
                body
            }
            Self::Found { .. } => found(pen, &data[0]),
            Self::Member { id, name } => member(pen, *id, name, &data[0], &data[1]),
            Self::Case { .. } => Body {
                groups: vec![Group {
                    cards: vec![case_card(pen, &data[0]["case"], true)],
                    ..Group::default()
                }],
                ..Body::default()
            },
            Self::History { .. } => history(pen, &data[0]),
        }
    }
}

fn body(groups: Vec<Group>) -> Body {
    Body {
        groups,
        ..Body::default()
    }
}

fn cards(pen: &Pen, rows: &Value, none: &str, card: impl Fn(&Value) -> Card) -> Group {
    Group::cards(pen, None, list(rows).iter().map(card).collect(), none)
}

fn member_button(pen: &Pen, id: &Value, name: &str) -> Button {
    let place = Place::Member {
        id: id.as_i64().unwrap_or_default(),
        name: name.to_owned(),
    };
    let text = pen.fill("nav.profileOf", &[("name", name)]);
    Button::quiet("person", text, Press::Go { place })
}

fn post_button(pen: &Pen, id: &Value) -> Button {
    Button::web(pen.say("admin.openPost"), format!("/posts/{id}"))
}

fn restore(pen: &Pen, id: &Value) -> Button {
    Button::send(
        "svgkit/archive-restore",
        pen.say("admin.restore"),
        "primary",
        unhide(json!([id]), None),
    )
}

/// Bringing posts back, with other people's holds to let go of and why.
pub fn unhide(ids: Value, release: Option<(Vec<i64>, String)>) -> Call {
    let mut wanted = json!({ "ids": ids });
    if let Some((holds, reason)) = release {
        wanted["release"] = holds.into();
        wanted["reason"] = reason.into();
    }
    Call::post("/api/admin/posts/unhide", wanted).counting("admin.msg.restored", "restored")
}

// ---- What waits where

/// (page, address, field)
const QUEUES: [(&str, &str, &str); 9] = [
    ("reports", "reports", "reports"),
    ("reports", "profile-reports", "profileReports"),
    ("appeals", "appeals", "appeals"),
    ("media", "attachments", "attachments"),
    ("media", "avatars", "avatars"),
    ("media", "gifs", "gifs"),
    ("media", "emoji", "emoji"),
    ("css", "css", "cssSubmissions"),
    ("hidden", "hidden", "hidden"),
];

fn waiting_reads(_: Option<&str>, _: &Me) -> Vec<Read> {
    QUEUES
        .iter()
        .map(|(_, path, _)| Read::new(format!("/api/admin/{path}")))
        .collect()
}

/// How many wait on a page, out of what the overview read.
pub fn waiting(slug: &str, data: &[Value]) -> usize {
    let rows = QUEUES
        .iter()
        .zip(data)
        .filter(|((page, ..), _)| *page == slug);
    rows.flat_map(|((.., field), answer)| list(&answer[*field]))
        .filter(|row| slug != "appeals" || row["status"].is_null() || row["status"] == "pending")
        .count()
}

fn overview(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    let entry = |section: &Section, count: Option<usize>| Entry {
        icon: icon(section.icon),
        text: pen.say(section.label),
        hot: count.is_some_and(|count| count > 0),
        count: count.map(|count| count.to_string()),
        outside: section.own.is_none(),
        press: section.press(),
    };
    let (queues, rest): (Vec<_>, Vec<_>) = sections_for(pen.me, pen.site)
        .filter(|section| section.slug != DASHBOARD)
        .partition(|section| QUEUES.iter().any(|(slug, ..)| *slug == section.slug));
    let tiles = queues
        .iter()
        .map(|section| entry(section, Some(waiting(section.slug, data))));
    body(vec![Group {
        tiles: tiles.collect(),
        entries: rest.iter().map(|section| entry(section, None)).collect(),
        ..Group::default()
    }])
}

// ---- Reports

fn report_reads(view: Option<&str>, _: &Me) -> Vec<Read> {
    match view {
        Some("posts") => vec![Read::new("/api/admin/reports")],
        Some("profiles") => vec![Read::new("/api/admin/profile-reports")],
        _ => vec![
            Read::new("/api/admin/reports"),
            Read::new("/api/admin/profile-reports"),
        ],
    }
}

fn reports(pen: &Pen, view: Option<&str>, data: &[Value]) -> Body {
    let view = view
        .filter(|view| ["posts", "profiles"].contains(view))
        .unwrap_or("all");
    let tabs = [
        ("all", "desk.reports.all"),
        ("posts", "admin.section.reports"),
        ("profiles", "admin.section.profileReports"),
    ];
    let groups = data.iter().map(|answer| {
        if answer["reports"].is_array() {
            let rows = list(&answer["reports"]);
            let cards = rows.iter().map(|report| {
                let same = rows
                    .iter()
                    .filter(|other| other["post"]["id"] == report["post"]["id"])
                    .count();
                post_report(pen, report, same)
            });
            return Group::cards(
                pen,
                Some("admin.section.reports"),
                cards.collect(),
                "desk.reports.empty",
            );
        }
        let cards = list(&answer["profileReports"])
            .iter()
            .map(|report| profile_report(pen, report));
        Group::cards(
            pen,
            Some("admin.section.profileReports"),
            cards.collect(),
            "admin.noProfileReports",
        )
    });
    Body {
        tabs: tabs
            .iter()
            .map(|(id, label)| Tab {
                text: pen.say(label),
                picked: *id == view,
                press: Press::Turn {
                    view: (*id).to_owned(),
                },
            })
            .collect(),
        groups: groups.collect(),
        ..Body::default()
    }
}

fn post_report(pen: &Pen, report: &Value, same: usize) -> Card {
    let (id, post) = (&report["id"], &report["post"]);
    let author = text(&post["author"]["username"]);
    let claim = &report["claim"];
    let claiming = text(&report["claiming"]);
    let path = format!("/api/admin/reports/{id}");
    let decide = |action: &str| {
        Call::post(format!("{path}/resolve"), json!({ "action": action }))
            .saying("admin.msg.reportUpdated")
    };
    let said = pen.fill(
        "desk.reports.reportedBy",
        &[
            ("username", text(&report["reporter"]["username"])),
            ("reason", text(&report["reason"])),
        ],
    );
    let mut card = Card::new(
        "flag",
        pen.fill("desk.reports.title", &[("id", &plain(id))]),
    )
    .tone(Tone::Red)
    .line(said)
    .quote(&pen.fill(
        "desk.reports.postBy",
        &[("username", author), ("body", text(&post["body"]))],
    ));
    if same > 1 {
        card = card.muted(pen.fill("desk.reports.repeat", &[("count", &same.to_string())]));
    }
    if claim.is_object() {
        card = card.muted(pen.fill(
            "desk.claim.claimedBy",
            &[("username", text(&claim["username"]))],
        ));
    } else if claiming == "required" {
        card = card.muted(pen.say("desk.claim.required"));
    }
    card = card
        .button(Button::send(
            "svgkit/check",
            pen.say("desk.reports.dismiss"),
            "secondary",
            decide("dismiss"),
        ))
        .button(Button::send(
            "lucide/eye-off",
            pen.say("desk.reports.hidePost"),
            "danger",
            decide("hide_post"),
        ));
    if claim.is_object() {
        let call = Call::delete(format!("{path}/claim")).saying("desk.claim.released");
        card = card.button(Button::send(
            "svgkit/undo-2",
            pen.say("desk.claim.release"),
            "quiet",
            call,
        ));
    } else if claiming != "disabled" {
        let call = Call::new("POST", format!("{path}/claim"), None).saying("desk.claim.claimed");
        card = card.button(Button::send(
            "svgkit/user-check",
            pen.say("desk.claim.claim"),
            "quiet",
            call,
        ));
    }
    card.button(member_button(pen, &post["author"]["id"], author))
        .button(post_button(pen, &post["id"]))
}

fn profile_report(pen: &Pen, report: &Value) -> Card {
    let name = text(&report["profileUsername"]);
    let call = Call::new(
        "POST",
        format!("/api/admin/profile-reports/{}/resolve", report["id"]),
        None,
    )
    .saying("admin.msg.reportResolved");
    Card::new(
        "person",
        pen.fill(
            "admin.profileReportHead",
            &[("profile", name), ("reporter", text(&report["reporter"]))],
        ),
    )
    .tone(Tone::Red)
    .quote(text(&report["reason"]))
    .button(Button::send(
        "svgkit/check",
        pen.say("admin.resolve"),
        "primary",
        call,
    ))
    .button(member_button(pen, &report["profileUserId"], name))
    .button(Button::web(
        pen.say("admin.viewProfile"),
        format!("/users/{}", escaped(name)),
    ))
}

/// The AI helpers sign their reports: "WempoGPT first pass ...".
fn helper(reason: &str) -> Option<String> {
    let word = reason
        .split(|letter: char| !letter.is_alphanumeric() && letter != '_')
        .next()?;
    ["WemposClaude", "WempoGPT"]
        .contains(&word)
        .then(|| word.to_owned())
}

fn automod(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    body(vec![cards(
        pen,
        &data[0]["actions"],
        "admin.noAutomod",
        |entry| {
            let user = Some(text(&entry["target"]["username"]))
                .filter(|name| !name.is_empty())
                .unwrap_or("?");
            let (name, tone, title) = match text(&entry["action"]) {
                "hide" => (
                    "lucide/eye-off",
                    Tone::Orange,
                    pen.fill("admin.automodHid", &[("user", user)]),
                ),
                "ban" => (
                    "svgkit/ban",
                    Tone::Red,
                    pen.fill(
                        "admin.automodBanned",
                        &[("user", user), ("hours", &plain(&entry["banHours"]))],
                    ),
                ),
                _ => (
                    "flag",
                    Tone::Blue,
                    pen.fill("admin.automodReported", &[("user", user)]),
                ),
            };
            let reason = text(&entry["reason"]);
            Card::new(name, title)
                .tone(tone)
                .mark(helper(reason))
                .line(reason.to_owned())
                .muted(pen.ago(&entry["createdAt"]))
                .button_if(
                    entry["action"] == "hide" && entry["stillHidden"] == true,
                    || restore(pen, &entry["targetId"]),
                )
        },
    )])
}

// ---- Appeals and the two waiting rooms

fn appeals(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    body(vec![cards(
        pen,
        &data[0]["appeals"],
        "desk.appeals.empty",
        |appeal| {
            let id = plain(&appeal["id"]);
            let about = match text(&appeal["kind"]) {
                "case" => {
                    let outcome = appeal["caseOutcome"]
                        .as_str()
                        .map_or_else(|| "?".to_owned(), |outcome| pen.say(outcome_label(outcome)));
                    let case = Some(plain(&appeal["caseId"]))
                        .filter(|id| !id.is_empty())
                        .unwrap_or_else(|| "?".to_owned());
                    pen.fill(
                        "desk.appeals.kindCase",
                        &[("id", &case), ("outcome", &outcome)],
                    )
                }
                "ban" => pen.say("desk.appeals.kindBan"),
                _ => pen.say("desk.appeals.kindLegacy"),
            };
            let reason = appeal["banReason"]
                .as_str()
                .filter(|reason| !reason.is_empty());
            let reason = reason.map_or_else(|| pen.say("desk.appeals.noReason"), str::to_owned);
            let pending = appeal["status"] == "pending";
            let standing = match text(&appeal["status"]) {
                "pending" => ("desk.appeals.pending", &appeal["createdAt"]),
                "approved" => ("desk.appeals.approved", &appeal["decidedAt"]),
                _ => ("desk.appeals.denied", &appeal["decidedAt"]),
            };
            let decide = |decision: &str, said: &str| {
                Call::new("POST", format!("/api/admin/appeals/{id}/{decision}"), None).saying(said)
            };
            Card::new(
                "svgkit/scale",
                pen.fill(
                    "desk.appeals.title",
                    &[("id", &id), ("username", text(&appeal["username"]))],
                ),
            )
            .tone(if pending { Tone::Orange } else { Tone::Green })
            .muted(about)
            .line(pen.fill("desk.appeals.banReason", &[("reason", &reason)]))
            .quote(text(&appeal["body"]))
            .muted(pen.fill(standing.0, &[("when", &pen.ago(standing.1))]))
            .button_if(pending, || {
                Button::send(
                    "svgkit/check",
                    pen.say("desk.appeals.approveButton"),
                    "primary",
                    decide("approve", "appeals.approved"),
                )
            })
            .button_if(pending, || {
                // There's no way back from a no.
                let sure = Kind::Sure {
                    title: "desk.appeals.denyButton".into(),
                    call: Box::new(decide("deny", "appeals.denied")),
                };
                Button::form("cross", pen.say("desk.appeals.denyButton"), "danger", sure)
            })
        },
    )])
}

/// What a waiting room calls things.
struct Room {
    path: &'static str,
    icon: &'static str,
    pending: &'static str,
    rejected: &'static str,
    none_pending: &'static str,
    none_rejected: &'static str,
    approve: &'static str,
    reject: &'static str,
    approved: &'static str,
    turned_away: &'static str,
}

fn waiting_room(
    pen: &Pen,
    room: &Room,
    data: &Value,
    about: impl Fn(Card, &Value, bool) -> Card,
) -> Body {
    let card = |entry: &Value, rejected: bool| {
        let name = text(&entry["username"]);
        let path = format!("{}/{}", room.path, entry["id"]);
        // The version goes along: a post changed after you looked isn't let in.
        let seen = entry
            .get("version")
            .map(|version| json!({ "version": version }));
        let yes = Call::new("POST", format!("{path}/approve"), seen)
            .saying_with(room.approved, &[("username", name)]);
        let no = Call::new("POST", format!("{path}/reject"), None)
            .saying_with(room.turned_away, &[("username", name)]);
        let card = Card::new(room.icon, name.to_owned()).tone(if rejected {
            Tone::Red
        } else {
            Tone::Orange
        });
        about(card, entry, rejected)
            .button(Button::send(
                "svgkit/check",
                pen.say(room.approve),
                "primary",
                yes,
            ))
            .button_if(!rejected, || {
                Button::send("cross", pen.say(room.reject), "danger", no)
            })
    };
    let group = |title, rows: &Value, none, rejected| {
        Group::cards(
            pen,
            Some(title),
            list(rows)
                .iter()
                .map(|entry| card(entry, rejected))
                .collect(),
            none,
        )
    };
    body(vec![
        group(room.pending, &data["pending"], room.none_pending, false),
        group(room.rejected, &data["rejected"], room.none_rejected, true),
    ])
}

fn either<'a>(first: &'a Value, second: &'a Value) -> &'a Value {
    if first.is_null() {
        second
    } else {
        first
    }
}

fn approvals(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    let room = Room {
        path: "/api/admin/member-approvals",
        icon: "svgkit/user-plus",
        pending: "memberApprovals.pendingTitle",
        rejected: "memberApprovals.rejectedTitle",
        none_pending: "memberApprovals.nonePending",
        none_rejected: "memberApprovals.noneRejected",
        approve: "memberApprovals.approve",
        reject: "memberApprovals.reject",
        approved: "memberApprovals.approved",
        turned_away: "memberApprovals.rejected",
    };
    waiting_room(pen, &room, &data[0], |card, entry, rejected| {
        let key = if rejected {
            "memberApprovals.rejectedOn"
        } else {
            "memberApprovals.signedUp"
        };
        card.muted(pen.fill(
            key,
            &[(
                "date",
                &pen.ago(either(&entry["decidedAt"], &entry["createdAt"])),
            )],
        ))
    })
}

fn held_posts(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    let room = Room {
        path: "/api/admin/post-approvals",
        icon: "svgkit/hourglass",
        pending: "postApprovals.pendingTitle",
        rejected: "postApprovals.rejectedTitle",
        none_pending: "postApprovals.nonePending",
        none_rejected: "postApprovals.noneRejected",
        approve: "postApprovals.approve",
        reject: "postApprovals.reject",
        approved: "postApprovals.approved",
        turned_away: "postApprovals.rejected",
    };
    waiting_room(pen, &room, &data[0], |card, entry, _| {
        let kind = pen.say(if entry["isReply"] == true {
            "postApprovals.reply"
        } else {
            "postApprovals.post"
        });
        let date = pen.ago(either(&entry["decidedAt"], &entry["createdAt"]));
        card.muted(pen.fill("postApprovals.meta", &[("kind", &kind), ("date", &date)]))
            .quote(text(&entry["preview"]))
            .button(post_button(pen, &entry["id"]))
    })
}

fn assigned(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    let card = |entry: &Value| {
        let key = if entry["isReply"] == true {
            "assign.reply"
        } else {
            "assign.post"
        };
        let with = pen.fill(
            "assign.with",
            &[("assignee", text(&entry["assignee"]["username"]))],
        );
        let call = Call::delete(format!("/api/admin/assignments/post/{}", entry["id"]))
            .saying("assign.none");
        Card::new(
            "svgkit/user-check",
            pen.fill(key, &[("author", text(&entry["author"]))]),
        )
        .tone(Tone::Blue)
        .muted(format!("{with} · {}", pen.ago(&entry["assignedAt"])))
        .quote(text(&entry["preview"]))
        .button(Button::send(
            "svgkit/user-minus",
            pen.say("assign.unassign"),
            "secondary",
            call,
        ))
        .button(post_button(pen, &entry["rootId"]))
    };
    let part = |title, rows: &Value| {
        Group::cards(
            pen,
            Some(title),
            list(rows).iter().map(card).collect(),
            "assign.empty",
        )
    };
    body(vec![
        part("assign.mine", &data[0]["mine"]),
        part("assign.all", &data[0]["all"]),
    ])
}

// ---- Hidden posts and profile styles

fn hidden(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    body(vec![cards(
        pen,
        &data[0]["hidden"],
        "admin.nothingHidden",
        |post| {
            let author = text(&post["author"]["username"]);
            let until = pen.full(&post["banExpiresAt"]);
            let title = match (post["banReason"].as_str(), post["autoModReason"].as_str()) {
                (None, Some(reason)) => pen.fill(
                    "admin.hiddenByAutoMod",
                    &[("author", author), ("reason", reason)],
                ),
                (Some(reason), _) if until.is_empty() => pen.fill(
                    "admin.hiddenBanPermanent",
                    &[("author", author), ("reason", reason)],
                ),
                (Some(reason), _) => pen.fill(
                    "admin.hiddenBanUntil",
                    &[("author", author), ("reason", reason), ("when", &until)],
                ),
                _ if until.is_empty() => {
                    pen.fill("admin.hiddenPostPermanent", &[("author", author)])
                }
                _ => pen.fill(
                    "admin.hiddenPostUntil",
                    &[("author", author), ("when", &until)],
                ),
            };
            // A banned member's posts come back with the ban, a picture's post
            // with the picture. Only what an admin hid can be put back here.
            let ours = post["visibility"] == "hidden" && !flag(&post["staged"]);
            Card::new("lucide/eye-off", title)
                .tone(Tone::Orange)
                .quote(text(&post["body"]))
                .muted(pen.ago(&post["createdAt"]))
                .button_if(ours, || restore(pen, &post["id"]))
                .button(post_button(pen, &post["threadId"]))
        },
    )])
}

fn flag(value: &Value) -> bool {
    !matches!(value, Value::Null | Value::Bool(false))
}

fn css(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    body(vec![cards(
        pen,
        &data[0]["cssSubmissions"],
        "admin.noCss",
        |one| {
            // The version goes along: what's approved is what stands here.
            let version = escaped(&plain(&one["version"]));
            let decide = |verdict: &str, said: &str| {
                Call::new(
                    "POST",
                    format!(
                        "/api/admin/css/{}/{verdict}?version={version}",
                        one["userId"]
                    ),
                    None,
                )
                .saying(said)
            };
            Card::new(
                "svgkit/palette",
                pen.fill(
                    "admin.cssHead",
                    &[
                        ("username", text(&one["username"])),
                        ("bytes", &plain(&one["bytes"])),
                    ],
                ),
            )
            .code(text(&one["css"]))
            .button(Button::send(
                "svgkit/check",
                pen.say("admin.approve"),
                "primary",
                decide("approve", "admin.msg.cssApproved"),
            ))
            .button(Button::send(
                "cross",
                pen.say("admin.reject"),
                "danger",
                decide("reject", "admin.msg.cssRejected"),
            ))
        },
    )])
}

// ---- Members

fn find_member(pen: &Pen) -> Button {
    Button::form(
        "magnifier",
        pen.say("desk.bans.searchLabel"),
        "primary",
        Kind::FindMember,
    )
}

fn bans(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    let groups = vec![cards(pen, &data[0]["bans"], "desk.bans.empty", |ban| {
        let (id, name) = (&ban["user"]["id"], text(&ban["user"]["username"]));
        let when = pen.full(&ban["expiresAt"]);
        let ends = if when.is_empty() {
            pen.say("desk.bans.durPermanent")
        } else {
            pen.fill("desk.bans.expires", &[("when", &when)])
        };
        Card::new("svgkit/ban", name.to_owned())
            .tone(Tone::Red)
            .line(pen.fill("desk.bans.reason", &[("reason", text(&ban["reason"]))]))
            .muted(ends)
            .button(unban(pen, id, name))
            .button(member_button(pen, id, name))
    })];
    Body {
        tools: vec![find_member(pen)],
        groups,
        ..Body::default()
    }
}

fn unban(pen: &Pen, id: &Value, name: &str) -> Button {
    let form = Kind::Unban {
        id: id.as_i64().unwrap_or_default(),
        name: name.to_owned(),
    };
    Button::form(
        "svgkit/undo-2",
        pen.say("desk.bans.unbanUser"),
        "primary",
        form,
    )
}

fn role(pen: &Pen, role: &Value) -> Option<String> {
    match text(role) {
        "owner" => Some(pen.say("desk.bans.owner")),
        "admin" => Some(pen.say("desk.bans.admin")),
        _ => None,
    }
}

fn found(pen: &Pen, data: &Value) -> Body {
    let groups = vec![cards(
        pen,
        &data["members"],
        "desk.bans.noMatch",
        |member| {
            let name = text(&member["username"]);
            let reason = member["banReason"]
                .as_str()
                .filter(|reason| !reason.is_empty());
            let reason =
                reason.map_or_else(|| pen.say("desk.bans.noReasonRecorded"), str::to_owned);
            let banned = member["banned"] == true;
            let when = pen.full(&member["banExpiresAt"]);
            let standing = match (banned, when.is_empty()) {
                (false, _) => pen.say("desk.bans.notBanned"),
                (true, true) => pen.fill("desk.bans.bannedInfoPermanent", &[("reason", &reason)]),
                (true, false) => pen.fill(
                    "desk.bans.bannedInfoExpires",
                    &[("reason", &reason), ("when", &when)],
                ),
            };
            Card::new("person", name.to_owned())
                .mark(role(pen, &member["role"]))
                .tone(if banned { Tone::Red } else { Tone::Green })
                .muted(standing)
                .button_if(banned, || unban(pen, &member["id"], name))
                .button(member_button(pen, &member["id"], name))
        },
    )];
    Body {
        tools: vec![find_member(pen)],
        groups,
        ..Body::default()
    }
}

fn member(pen: &Pen, id: i64, name: &str, recent: &Value, notes: &Value) -> Body {
    let banned = recent["activeBan"] == true;
    let own_role = text(&recent["member"]["role"]);
    let about = |form: fn(i64, String) -> Kind| form(id, name.to_owned());
    let count = pen.words.count(
        "desk.peek.publicCount",
        recent["publicCount"].as_u64().unwrap_or_default(),
    );
    let mut card = Card::new("person", name.to_owned())
        .mark(role(pen, &recent["member"]["role"]))
        .tone(if banned { Tone::Red } else { Tone::Green })
        .muted(count)
        .muted(if banned {
            pen.say("desk.peek.banned")
        } else {
            String::new()
        })
        .button(if banned {
            unban(pen, &id.into(), name)
        } else {
            Button::form(
                "svgkit/ban",
                pen.say("desk.bans.banButton"),
                "danger",
                about(|id, name| Kind::Ban { id, name }),
            )
        })
        .button(Button::form(
            "lucide/eye-off",
            pen.say("desk.hideRecent.button"),
            "danger",
            about(|id, name| Kind::HideRecent { id, name }),
        ))
        .button(Button::form(
            "svgkit/gavel",
            pen.say("desk.cases.openTitle"),
            "secondary",
            Kind::OpenCase {
                name: name.to_owned(),
            },
        ));
    if pen.me.is_owner() && own_role == "admin" {
        card = card.button(Button::form(
            "svgkit/user-minus",
            pen.say("desk.reports.demoteButton"),
            "quiet",
            about(|id, name| Kind::Demote { id, name }),
        ));
    } else if pen.me.is_owner() && own_role != "owner" {
        let label = pen.say("desk.reports.promoteButton");
        card = card.button(if pen.me.from_browser {
            Button::web(label, format!("/users/{}", escaped(name)))
        } else {
            Button::form(
                "svgkit/shield-user",
                label,
                "quiet",
                about(|id, name| Kind::Promote { id, name }),
            )
        });
    }
    card = card
        .button(Button::quiet(
            "svgkit/history",
            pen.say("admin.section.cases"),
            Press::Go {
                place: Place::History {
                    name: name.to_owned(),
                },
            },
        ))
        .button(Button::web(
            pen.say("admin.viewProfile"),
            format!("/users/{}", escaped(name)),
        ));
    let note = |note: &Value| {
        let by = pen.fill(
            "desk.notes.by",
            &[
                ("username", text(&note["author"]["username"])),
                ("date", &pen.full(&note["createdAt"])),
            ],
        );
        let call = Call::delete(format!("/api/admin/members/{id}/notes/{}", note["id"]))
            .saying("desk.notes.deleted");
        let sure = Kind::Sure {
            title: "desk.notes.delete".into(),
            call: Box::new(call),
        };
        Card::new(
            "svgkit/clipboard",
            text(&note["author"]["username"]).to_owned(),
        )
        .tone(Tone::Blue)
        .quote(text(&note["body"]))
        .muted(by)
        .button(Button::form(
            "trash",
            pen.say("desk.notes.delete"),
            "quiet",
            sure,
        ))
    };
    let post = |post: &Value| {
        Card::new("chat", pen.full(&post["createdAt"]))
            .mark((post["hidden"] == true).then(|| pen.say("desk.peek.hiddenTag")))
            .tone(if post["hidden"] == true {
                Tone::Orange
            } else {
                Tone::Green
            })
            .quote(text(&post["body"]))
            .button(post_button(pen, &post["threadId"]))
    };
    let mut kept = Group::cards(
        pen,
        Some("desk.notes.title"),
        list(&notes["notes"]).iter().map(note).collect(),
        "desk.notes.empty",
    );
    kept.lede = Some(pen.say("desk.notes.hint"));
    let mut posts = Group::cards(
        pen,
        None,
        list(&recent["posts"]).iter().map(post).collect(),
        "desk.peek.empty",
    );
    posts.title = Some(pen.fill("desk.peek.title", &[("username", name)]));
    Body {
        tools: vec![Button::form(
            "pen",
            pen.say("desk.notes.add"),
            "secondary",
            about(|id, name| Kind::Note { id, name }),
        )],
        groups: vec![
            Group {
                cards: vec![card],
                ..Group::default()
            },
            kept,
            posts,
        ],
        ..Body::default()
    }
}

// ---- Cases

pub fn outcome_label(outcome: &str) -> &'static str {
    match outcome {
        "removal" => "modnotice.outcome.removal",
        "warning" => "modnotice.outcome.warning",
        "permanent_ban" => "modnotice.outcome.permanentBan",
        _ => "modnotice.outcome.ban",
    }
}

pub const REASONS: [(&str, &str); 9] = [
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

fn case_title(pen: &Pen, case: &Value) -> String {
    let status = match text(&case["status"]) {
        "pending_review" => "modnotice.status.pendingReview",
        "overturned" => "modnotice.status.overturned",
        _ => "modnotice.status.active",
    };
    let name = Some(text(&case["user"]["username"]))
        .filter(|name| !name.is_empty())
        .unwrap_or("?");
    pen.fill(
        "desk.cases.caseHead",
        &[
            ("id", &plain(&case["id"])),
            ("username", name),
            ("outcome", &pen.say(outcome_label(text(&case["outcome"])))),
            ("status", &pen.say(status)),
        ],
    )
}

fn or_mark(value: &Value, mark: &str) -> String {
    Some(plain(value))
        .filter(|text| !text.is_empty())
        .unwrap_or_else(|| mark.to_owned())
}

/// A case with everything about it, or the short way to it from a list.
fn case_card(pen: &Pen, case: &Value, whole: bool) -> Card {
    let id = plain(&case["id"]);
    let status = text(&case["status"]);
    let pending = status == "pending_review";
    let tone = match status {
        "pending_review" => Tone::Orange,
        "overturned" => Tone::Green,
        _ => Tone::Red,
    };
    let mut card = Card::new("svgkit/gavel", case_title(pen, case)).tone(tone);
    let mut why: Vec<String> = Vec::new();
    for infraction in list(&case["infractions"]) {
        let known = REASONS
            .iter()
            .find(|(reason, _)| infraction["reason"] == *reason);
        let said = pen.say(known.map_or("modnotice.reason.other", |(_, label)| label));
        if !why.contains(&said) {
            why.push(said);
        }
    }
    if !why.is_empty() {
        card = card.line(pen.fill("modnotice.reasons", &[("list", &why.join(", "))]));
    }
    if let Some(note) = case["moderatorNote"]
        .as_str()
        .filter(|note| !note.is_empty())
    {
        card = card.line(pen.fill("modnotice.note", &[("note", note)]));
    }
    if let Some(note) = case["staffNote"].as_str().filter(|note| !note.is_empty()) {
        card = card.muted(pen.fill("desk.cases.staffNoteLine", &[("note", note)]));
    }
    if pending
        && case["suggestedHours"]
            .as_f64()
            .is_some_and(|hours| hours > 0.)
    {
        card = card.muted(pen.fill(
            "desk.cases.suggested",
            &[("hours", &plain(&case["suggestedHours"]))],
        ));
    }
    if !whole {
        let place = Place::Case { id };
        return card.button(Button::new(
            "svgkit/folder-open",
            pen.say("desk.cases.findButton"),
            "secondary",
            Press::Go { place },
        ));
    }
    for infraction in list(&case["infractions"]) {
        card = card.quote(text(&infraction["snapshot"]));
    }
    if list(&case["effects"])
        .iter()
        .any(|effect| effect["skipped"] == "not_restorable")
    {
        card = card.muted(pen.say("modnotice.notRestorable"));
    }
    for event in list(&case["events"]) {
        card = card.muted(pen.fill(
            "desk.cases.eventLine",
            &[
                ("when", &pen.full(&event["createdAt"])),
                ("actor", &or_mark(&event["actor"], "?")),
                ("action", text(&event["action"])),
                ("reason", text(&event["reason"])),
            ],
        ));
    }
    // An admin doesn't undo a case they made, or one about themselves.
    let theirs = [&case["createdBy"], &case["user"]["id"]]
        .iter()
        .any(|who| **who == pen.me.id);
    card.button_if(pending, || {
        Button::form(
            "svgkit/check",
            pen.say("desk.cases.confirmButton"),
            "primary",
            Kind::ConfirmCase { id: id.clone() },
        )
    })
    .button_if(status != "overturned", || {
        let form = Kind::AmendCase {
            id: id.clone(),
            outcome: text(&case["outcome"]).to_owned(),
        };
        Button::form("pen", pen.say("desk.cases.amendButton"), "secondary", form)
    })
    .button_if(
        status != "overturned" && (pen.me.is_owner() || !theirs),
        || {
            Button::form(
                "svgkit/undo-2",
                pen.say("desk.cases.overturnButton"),
                "danger",
                Kind::OverturnCase { id: id.clone() },
            )
        },
    )
    .button(Button::form(
        "svgkit/clipboard",
        pen.say("desk.cases.notesButton"),
        "quiet",
        Kind::CaseNotes {
            id: id.clone(),
            seen: plain(&case["moderatorNote"]),
            own: plain(&case["staffNote"]),
        },
    ))
}

fn cases(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    let waiting = list(&data[0]["cases"])
        .iter()
        .map(|case| case_card(pen, case, false));
    let log = list(&data[1]["events"]).iter().map(|event| {
        let line = pen.fill(
            "desk.cases.logLine",
            &[
                ("when", &pen.full(&event["createdAt"])),
                ("actor", &or_mark(&event["actor"], "?")),
                ("action", text(&event["action"])),
                ("id", &or_mark(&event["caseId"], "-")),
                ("target", &or_mark(&event["target"], "-")),
                ("reason", text(&event["reason"])),
            ],
        );
        Card::new("svgkit/history", pen.ago(&event["createdAt"]))
            .tone(Tone::Blue)
            .muted(line)
    });
    let own = Kind::OpenCase {
        name: String::new(),
    };
    Body {
        tools: vec![
            Button::form(
                "svgkit/gavel",
                pen.say("desk.cases.openTitle"),
                "primary",
                own,
            ),
            Button::form(
                "magnifier",
                pen.say("desk.cases.findTitle"),
                "quiet",
                Kind::FindCase,
            ),
            Button::form(
                "person",
                pen.say("desk.cases.lookupTitle"),
                "quiet",
                Kind::FindHistory,
            ),
        ],
        groups: vec![
            Group::cards(
                pen,
                Some("desk.cases.pendingTitle"),
                waiting.collect(),
                "desk.cases.pendingEmpty",
            ),
            Group::cards(
                pen,
                Some("desk.cases.logTitle"),
                log.collect(),
                "desk.cases.logEmpty",
            ),
        ],
        ..Body::default()
    }
}

fn history(pen: &Pen, data: &Value) -> Body {
    let name = text(&data["user"]["username"]);
    let points = pen.fill(
        "desk.cases.points",
        &[
            ("username", name),
            ("points", &plain(&data["activePoints"])),
        ],
    );
    let all = list(&data["cases"])
        .iter()
        .map(|case| case_card(pen, case, false))
        .collect();
    let mut known = Group::cards(pen, None, all, "modnotice.historyEmpty");
    known.lede = Some(points);
    // What happened before there were cases.
    let old = |entry: &Value, action: String| {
        let line = pen.fill(
            "desk.cases.archiveLine",
            &[
                ("when", &pen.full(&entry["createdAt"])),
                ("action", &action),
                ("reason", text(&entry["reason"])),
            ],
        );
        Card::new("svgkit/archive", pen.ago(&entry["createdAt"]))
            .tone(Tone::Blue)
            .muted(line)
    };
    let bans = list(&data["archive"]["bans"])
        .iter()
        .map(|ban| old(ban, pen.say("modnotice.outcome.ban")));
    let robot = list(&data["archive"]["automod"])
        .iter()
        .map(|entry| old(entry, format!("AutoMod {}", text(&entry["action"]))));
    let archive: Vec<Card> = bans.chain(robot).collect();
    let mut groups = vec![known];
    if !archive.is_empty() {
        groups.push(Group {
            title: Some(pen.say("desk.cases.archive")),
            cards: archive,
            ..Group::default()
        });
    }
    let again = Kind::OpenCase {
        name: name.to_owned(),
    };
    Body {
        tools: vec![Button::form(
            "svgkit/gavel",
            pen.say("desk.cases.openTitle"),
            "primary",
            again,
        )],
        groups,
        ..Body::default()
    }
}

// ---- What the forum looks like and what it lets through

fn sure(pen: &Pen, title: &str, call: Call) -> Button {
    let form = Kind::Sure {
        title: title.to_owned(),
        call: Box::new(call),
    };
    Button::form("trash", pen.say(title), "quiet", form)
}

fn tags(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    let groups = vec![cards(pen, &data[0]["tags"], "tags.none", |tag| {
        Card::new("tag", text(&tag["label"]).to_owned())
            .muted(text(&tag["slug"]).to_owned())
            .button(sure(
                pen,
                "common.delete",
                Call::delete(format!("/api/admin/tags/{}", tag["id"])).saying("tags.deleted"),
            ))
            .button(Button::web(
                pen.say("postApprovals.open"),
                format!("/tag/{}", escaped(text(&tag["slug"]))),
            ))
    })];
    Body {
        tools: vec![Button::form(
            "svgkit/plus",
            pen.say("tags.create"),
            "primary",
            Kind::NewTag,
        )],
        groups,
        ..Body::default()
    }
}

fn rules(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    let card = Card::new("scroll", pen.say("admin.section.rules"))
        .quote(text(&data[0]["rules"]))
        .button(Button::form(
            "pen",
            pen.say("common.edit"),
            "primary",
            Kind::Rules,
        ))
        .button(Button::web(pen.say("postApprovals.open"), "/rules".into()));
    body(vec![Group {
        cards: vec![card],
        ..Group::default()
    }])
}

fn filter(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    let data = &data[0];
    let source = match text(&data["source"]) {
        "database" => "desk.filter.sourceDatabase",
        "secret" => "desk.filter.sourceSecret",
        _ => "desk.filter.sourceNone",
    };
    let saved = pen.full(&data["updatedAt"]);
    let saved = if saved.is_empty() {
        saved
    } else {
        pen.fill("desk.filter.lastSaved", &[("when", &saved)])
    };
    let count = pen.words.count(
        "desk.filter.stats",
        data["totalEntries"].as_u64().unwrap_or_default(),
    );
    // The list itself only shows when somebody opens it to change it.
    let card = Card::new("svgkit/funnel", format!("{count}{saved}"))
        .muted(pen.say(source))
        .button(Button::form(
            "svgkit/plus",
            pen.say("desk.filter.bulkLabel"),
            "primary",
            Kind::FilterAdd,
        ))
        .button(Button::form(
            "pen",
            pen.say("desk.filter.listLabel"),
            "quiet",
            Kind::FilterList,
        ));
    body(vec![Group {
        cards: vec![card],
        ..Group::default()
    }])
}

pub const WATCHED: [(&str, &str); 5] = [
    ("block", "watchedWords.action.block"),
    ("require_approval", "watchedWords.action.requireApproval"),
    ("flag", "watchedWords.action.flag"),
    ("replace", "watchedWords.action.replace"),
    ("link", "watchedWords.action.link"),
];

fn watched_words(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    let words = list(&data[0]["words"]);
    let groups = WATCHED.iter().filter_map(|(action, label)| {
        let cards: Vec<Card> = words
            .iter()
            .filter(|entry| entry["action"] == *action)
            .map(|entry| {
                let word = text(&entry["word"]);
                let path = format!(
                    "/api/admin/watched-words?action={action}&word={}",
                    escaped(word)
                );
                Card::new("eye", word.to_owned())
                    .muted(text(&entry["replacement"]).to_owned())
                    .button(sure(
                        pen,
                        "watchedWords.remove",
                        Call::delete(path).saying("watchedWords.saved"),
                    ))
            })
            .collect();
        (!cards.is_empty()).then(|| Group {
            title: Some(pen.say(label)),
            cards,
            ..Group::default()
        })
    });
    let mut groups: Vec<Group> = groups.collect();
    if groups.is_empty() {
        groups.push(Group {
            empty: Some(pen.say("watchedWords.none")),
            ..Group::default()
        });
    }
    groups[0].lede = Some(pen.say("watchedWords.note"));
    Body {
        tools: vec![Button::form(
            "svgkit/plus",
            pen.say("watchedWords.add"),
            "primary",
            Kind::WatchedWord,
        )],
        groups,
        ..Body::default()
    }
}

fn branding_reads(_: Option<&str>, me: &Me) -> Vec<Read> {
    let mut reads = vec![Read::new("/api/branding")];
    if me.is_owner() {
        reads.push(Read::new("/api/admin/saturday-fools"));
    }
    reads
}

/// The forum's own words for itself, or the usual ones.
pub const BRAND: [(&str, &str); 3] = [
    ("name", "desk.branding.nameLabel"),
    ("tagline", "desk.branding.taglineLabel"),
    ("footer", "desk.branding.footerLabel"),
];

fn branding(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    let mut card = Card::new("svgkit/sparkles", pen.say("admin.section.branding"));
    for (field, label) in BRAND {
        let own = Some(text(&data[0]["saved"][field])).filter(|own| !own.is_empty());
        let shown = own.unwrap_or_else(|| text(&data[0]["defaults"][field]));
        card = card.muted(pen.say(label)).line(shown.to_owned());
    }
    let mut cards = vec![card.button(Button::form(
        "pen",
        pen.say("common.edit"),
        "primary",
        Kind::Branding,
    ))];
    if let Some(fools) = data.get(1) {
        let off = fools["forcedOff"] == true;
        let card = Card::new("svgkit/party-popper", pen.say("desk.fools.title"))
            .line(pen.say("desk.fools.offLabel"))
            .mark(Some(pen.say(if off { "common.yes" } else { "common.no" })))
            .button(Button::form(
                "svgkit/toggle-left",
                pen.say("common.edit"),
                "quiet",
                Kind::Fools,
            ));
        cards.push(card);
    }
    body(vec![Group {
        cards,
        ..Group::default()
    }])
}

fn menu_links(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    let links = &data[0]["community"];
    let most = data[0]["max"]["community"]
        .as_u64()
        .unwrap_or(20)
        .to_string();
    let count = list(links).len().to_string();
    let mut group = cards(pen, links, "sidebarLinks.none", |link| {
        Card::new("link", text(&link["label"]).to_owned())
            .muted(text(&link["href"]).to_owned())
            .button(sure(
                pen,
                "sidebarLinks.remove",
                Call::delete(format!("/api/sidebar-links/{}", link["id"]))
                    .saying("sidebarLinks.saved"),
            ))
    });
    group.lede = Some(pen.fill("sidebarLinks.count", &[("count", &count), ("max", &most)]));
    Body {
        tools: vec![Button::form(
            "svgkit/plus",
            pen.say("sidebarLinks.add"),
            "primary",
            Kind::NewLink,
        )],
        groups: vec![group],
        ..Body::default()
    }
}

fn silence(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    let groups = vec![cards(pen, &data[0]["silences"], "staffTools.none", |one| {
        let name = text(&one["username"]);
        let call = Call::delete(format!("/api/admin/silence/{}", one["userId"]))
            .saying("watchedWords.saved");
        Card::new("svgkit/volume-x", name.to_owned())
            .tone(Tone::Orange)
            .muted(pen.fill(
                "staffTools.until",
                &[("date", &pen.full(&one["expiresAt"]))],
            ))
            .button(Button::send(
                "svgkit/undo-2",
                pen.say("staffTools.lift"),
                "primary",
                call,
            ))
            .button(member_button(pen, &one["userId"], name))
    })];
    Body {
        tools: vec![Button::form(
            "svgkit/volume-x",
            pen.say("staffTools.silence"),
            "danger",
            Kind::Silence,
        )],
        groups,
        ..Body::default()
    }
}

fn bulk(pen: &Pen, _: Option<&str>, _: &[Value]) -> Body {
    Body {
        tools: vec![
            Button::form(
                "lucide/eye-off",
                pen.say("staffTools.hide"),
                "danger",
                Kind::BulkHide,
            ),
            Button::form(
                "svgkit/archive-restore",
                pen.say("staffTools.restore"),
                "primary",
                Kind::BulkRestore,
            ),
        ],
        ..Body::default()
    }
}

fn move_reply(pen: &Pen, _: Option<&str>, _: &[Value]) -> Body {
    Body {
        tools: vec![Button::form(
            "svgkit/arrow-right",
            pen.say("staffTools.move"),
            "primary",
            Kind::MoveReply,
        )],
        ..Body::default()
    }
}

fn board_moves(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    let board = |slug: &Value| board_label(text(slug), pen.words).unwrap_or_else(|| plain(slug));
    let mut groups = vec![];
    let since = &data[0]["since"];
    let counted: Vec<Card> = list(&data[0]["boards"])
        .iter()
        .filter(|row| {
            since.as_i64().is_some_and(|since| since > 0)
                && board_label(text(&row["board"]), pen.words).is_some()
        })
        .map(|row| {
            let line = |label: String, field: &str| format!("{label}: {}", plain(&row[field]));
            Card::new("list", board(&row["board"]))
                .line(line(pen.say("quietStats.new"), "newPosts"))
                .muted(line(pen.say("feed.peopleTitle"), "authors"))
                .muted(line(pen.say("feed.repliesTitle"), "replies"))
                .muted(line(
                    pen.fill("quietStats.before", &[("date", &pen.full(since))]),
                    "baseline",
                ))
        })
        .collect();
    let moved = cards(pen, &data[0]["moves"], "moveBoard.logEmpty", |one| {
        let line = pen.fill(
            "moveBoard.logLine",
            &[
                ("who", &or_mark(&one["actor"], "?")),
                ("from", &board(&one["from"])),
                ("to", &board(&one["to"])),
                ("at", &pen.full(&one["at"])),
            ],
        );
        Card::new("svgkit/arrow-up-down", line)
            .tone(Tone::Blue)
            .button(post_button(pen, &one["postId"]))
    });
    groups.push(moved);
    if !counted.is_empty() {
        groups.push(Group {
            title: Some(pen.fill("quietStats.title", &[("date", &pen.full(since))])),
            cards: counted,
            ..Group::default()
        });
    }
    body(groups)
}

// ---- How the forum is doing

const DAYS: [u32; 2] = [7, 30];

fn days(view: Option<&str>) -> u32 {
    view.and_then(|view| view.parse().ok())
        .filter(|days| DAYS.contains(days))
        .unwrap_or(DAYS[0])
}

fn health_reads(view: Option<&str>, _: &Me) -> Vec<Read> {
    vec![
        Read::new("/api/admin/site-health"),
        Read::new(format!("/api/admin/analytics?days={}", days(view))),
        Read::extra("/api/admin/push-stats?days=30"),
    ]
}

fn bars(rows: &Value, label: &str) -> Vec<Bar> {
    let views = |row: &Value| row["views"].as_f64().unwrap_or_default();
    let most = list(rows).iter().map(views).fold(1., f64::max);
    list(rows)
        .iter()
        .map(|row| Bar {
            text: plain(&row[label]),
            value: plain(&row["views"]),
            share: format!("{}%", (views(row) / most * 100.).round()),
        })
        .collect()
}

fn speed_card(pen: &Pen, row: &Value) -> Card {
    let (metric, week) = (text(&row["metric"]), &row["week"]);
    let line = |column: &str, summary: &Value| {
        let label = match text(&summary["band"]) {
            "good" => "desk.health.good",
            "needs-improvement" => "desk.health.needsWork",
            "poor" => "desk.health.poor",
            _ => return format!("{}: {}", pen.say(column), pen.say("desk.health.noData")),
        };
        let value = summary["p75"].as_f64().unwrap_or_default();
        // CLS has no unit; the rest are milliseconds.
        let value = if metric == "CLS" {
            format!("{:.3}", value)
        } else {
            format!("{value:.0} ms")
        };
        let samples = pen.fill(
            "desk.health.samples",
            &[("count", &plain(&summary["count"]))],
        );
        format!(
            "{}: {value} · {} · {samples}",
            pen.say(column),
            pen.say(label)
        )
    };
    let tone = match text(&week["band"]) {
        "poor" => Tone::Red,
        "needs-improvement" => Tone::Orange,
        "good" => Tone::Green,
        _ => Tone::Blue,
    };
    Card::new("svgkit/gauge", plain(&row["route"]))
        .mark(Some(metric.to_owned()))
        .tone(tone)
        .line(line("desk.health.weekColumn", week))
        .muted(line("desk.health.monthColumn", &row["month"]))
}

fn health(pen: &Pen, view: Option<&str>, data: &[Value]) -> Body {
    let (speed, seen, pushed) = (&data[0], &data[1], &data[2]);
    let days = days(view);
    let kept = |answer: &Value| plain(either(&answer["retentionDays"], &json!(90)));
    let mut fast = cards(pen, &speed["rows"], "desk.health.empty", |row| {
        speed_card(pen, row)
    });
    fast.title = Some(pen.say("admin.section.siteHealth"));
    fast.lede = Some(pen.fill("desk.health.privacyNote", &[("days", &kept(speed))]));

    let sum: u64 = list(&seen["totals"])
        .iter()
        .filter_map(|row| row["views"].as_u64())
        .sum();
    let total = pen.fill(
        "desk.visits.total",
        &[("days", &days.to_string()), ("count", &sum.to_string())],
    );
    let mut visits = Card::new("svgkit/chart-line", total)
        .tone(Tone::Blue)
        .muted(pen.fill("desk.visits.privacyNote", &[("days", &kept(seen))]));
    if seen["enabled"] == false {
        visits = visits.line(pen.say("desk.visits.disabled"));
    }
    let mut groups = vec![Group {
        title: Some(pen.say("admin.section.visits")),
        cards: vec![visits],
        empty: list(&seen["totals"])
            .is_empty()
            .then(|| pen.say("desk.visits.empty")),
        ..Group::default()
    }];
    for (title, rows, label) in [
        ("desk.visits.byDay", "totals", "day"),
        ("desk.visits.topPages", "routes", "route"),
        ("desk.visits.topSites", "referrers", "host"),
    ] {
        let bars = bars(&seen[rows], label);
        if !bars.is_empty() {
            groups.push(Group {
                title: Some(pen.say(title)),
                bars,
                ..Group::default()
            });
        }
    }
    groups.push(fast);
    if pushed.is_object() {
        let on = pen.fill(
            "desk.push.optIn",
            &[
                ("count", &plain(&pushed["membersOn"])),
                ("total", &plain(&pushed["membersSignedIn"])),
            ],
        );
        let mut cards =
            vec![Card::new("bell", on)
                .tone(Tone::Blue)
                .muted(if pushed["configured"] == false {
                    pen.say("push.notSetUp")
                } else {
                    String::new()
                })];
        cards.extend(list(&pushed["daily"]).iter().map(|day| {
            let part =
                |label: &str, field: &str| format!("{}: {}", pen.say(label), plain(&day[field]));
            Card::new("bell", plain(&day["day"])).line(
                [
                    part("desk.push.sent", "sent"),
                    part("desk.push.failed", "failed"),
                    part("desk.push.opened", "opened"),
                ]
                .join(" · "),
            )
        }));
        groups.push(Group {
            title: Some(pen.say("push.title")),
            lede: Some(pen.say("desk.push.lede")),
            cards,
            ..Group::default()
        });
    }
    let tabs = DAYS.iter().map(|each| Tab {
        text: pen.fill("desk.visits.lastDays", &[("days", &each.to_string())]),
        picked: *each == days,
        press: Press::Turn {
            view: each.to_string(),
        },
    });
    Body {
        tabs: tabs.collect(),
        groups,
        ..Body::default()
    }
}

fn staff_log(pen: &Pen, _: Option<&str>, data: &[Value]) -> Body {
    // The first page, and every older one that was asked for since.
    let rows = data
        .iter()
        .flat_map(|answer| list(&answer["actions"]))
        .map(|entry| {
            Card::new("svgkit/history", or_mark(&entry["actor"]["username"], "?"))
                .tone(Tone::Blue)
                .mark(Some(plain(&entry["method"])))
                .code(text(&entry["path"]))
                .muted(pen.full(&entry["at"]))
        });
    let next = data
        .last()
        .map(|answer| &answer["nextBefore"])
        .filter(|next| !next.is_null());
    Body {
        groups: vec![Group::cards(
            pen,
            None,
            rows.collect(),
            "desk.cases.logEmpty",
        )],
        older: next.map(|next| format!("/api/admin/actions?before={}", escaped(&plain(next)))),
        ..Body::default()
    }
}
