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

//! The app's side of a member's page (`crate::profile`): opening it, following,
//! blocking and reporting somebody, their wall, and the small card behind a name.

use serde_json::{json, Value};

use super::extras::Over;
use super::{About, Answer, App, Ask, Asking, Page, Room, Step, Window};
use crate::card::{chips, member, moment, plain_links};
use crate::error::ForumError;
use crate::feed::Status;
use crate::markup::Markup;
use crate::member::Change;
use crate::profile::{
    badge, day_of, fields, is_cakeday, next_badge, post_row, rewind, social_links, summary,
    with_mention, Profile,
};
use crate::text::{read, Reading};
use crate::thread::id_of;

/// The box for a member's wall, with their number.
pub(super) const WALL: &str = "wall-";
pub(super) const WALL_MOST: usize = 280;
/// The box for reporting a member. It's a report like the others.
const MEMBER: &str = "report-member-";

/// The small card behind a name.
pub(super) struct Card {
    name: String,
    status: Status,
    data: Value,
}

/// The address of somebody's page as the forum's own address book has it.
const ADDRESS: &str = "GET /api/users/{name}";

impl App {
    /// The page of a member that's in front of the list.
    pub(super) fn profile(&self, room: Room) -> Option<&Profile> {
        match self.reading(room)? {
            Page::Profile(page) => Some(page),
            _ => None,
        }
    }

    fn profiles(&mut self) -> impl Iterator<Item = &mut Profile> {
        self.pages.iter_mut().rev().filter_map(|page| match page {
            Page::Profile(page) => Some(&mut **page),
            _ => None,
        })
    }

    pub(super) fn profile_place(&self, profile: &Profile) -> String {
        let is_it =
            |page: &Page| matches!(page, Page::Profile(page) if std::ptr::eq(&**page, profile));
        let depth = self.pages.iter().position(is_it).unwrap_or_default();
        format!("member-{}-{depth}", profile.name)
    }

    /// Opens the page of whoever is behind "/users/<name>". None: this forum
    /// has none, or it isn't the address of one.
    pub(super) fn open_profile(&mut self, path: &str) -> Option<Vec<Step>> {
        let name = path.strip_prefix("/users/")?;
        if name.is_empty() || name.contains('/') || !self.server().has(ADDRESS) {
            return None;
        }
        let is_open = matches!(self.pages.last(), Some(Page::Profile(page)) if page.name == name);
        if !is_open {
            self.pages.push(Page::Profile(Box::new(Profile::new(name))));
        }
        let place = self
            .profile(Room::Phone)
            .map(|page| self.profile_place(page));
        let top = place.into_iter().map(Step::Top);
        let asked = (!is_open).then(|| ask(name, About::Profile));
        Some(top.chain(asked).collect())
    }

    /// The buttons on a member's page. None: it isn't one of them.
    pub(super) fn act_on_profiles(&mut self, name: &str, with: &[Value]) -> Option<Vec<Step>> {
        let first = with.first().unwrap_or(&Value::Null);
        let number = first.as_f64().map(|number| number as i64);
        let on = with.get(1).and_then(Value::as_bool);
        match (name, first.as_str(), number) {
            ("openMember", Some(member), _) => return Some(self.open_member(member)),
            // The way out of the card.
            ("openLink", ..) if matches!(self.over, Some(Over::Card(_))) => {
                self.over = None;
                return None;
            }
            ("openLink", ..) => return None,
            _ => {}
        }
        let is_one = matches!(
            name,
            "followMember"
                | "blockMember"
                | "reportMember"
                | "toggleLinks"
                | "wallReply"
                | "wallPin"
                | "pinPost"
                | "pickYear"
        );
        if !is_one {
            return None;
        }
        let me = self.me.is_some();
        let Some(page) = self.profiles().next() else {
            return Some(vec![]);
        };
        let Some(id) = page.id() else {
            return Some(vec![]);
        };
        if name == "toggleLinks" {
            page.links = first.as_bool();
            return Some(vec![]);
        }
        if !me {
            return Some(self.knock());
        }
        if name == "pickYear" {
            let year = number.and_then(|year| u16::try_from(year).ok());
            let name = page.name.clone();
            return Some(vec![ask(&name, About::Year(year))]);
        }
        let change = match (name, first.as_str(), number) {
            ("followMember", ..) => {
                let on = first.as_bool().unwrap_or_default();
                if page.changing || page.following.is_none() {
                    return Some(vec![]);
                }
                page.changing = true;
                let name = page.name.clone();
                Change::Follow { name, on }
            }
            ("blockMember", ..) => {
                let name = page.data["username"]
                    .as_str()
                    .unwrap_or_default()
                    .to_owned();
                self.asking = Some(Asking::Block { member: id, name });
                return Some(vec![]);
            }
            ("reportMember", ..) => {
                return Some(self.write_about(MEMBER, id));
            }
            ("wallReply", Some(author), _) => {
                let place = format!("{WALL}{id}");
                let text = with_mention(self.draft(&place), author);
                return Some(self.rewrite(&place, text));
            }
            ("wallPin", _, Some(note)) => Change::PinNote {
                member: id,
                note,
                on: on.unwrap_or_default(),
            },
            // Without a number: none is pinned any more.
            ("pinPost", ..) => Change::PinPost(number),
            _ => return Some(vec![]),
        };
        Some(vec![Step::Ask(Ask::Change(change))])
    }

    /// Somebody's name was pressed: their card where the forum has those, else
    /// their page.
    fn open_member(&mut self, name: &str) -> Vec<Step> {
        let Ok(address) = self.origin.join(&format!("/users/{name}")) else {
            return vec![];
        };
        let path = address.path().to_owned();
        let has_card =
            self.site.opted_in("user-card") && self.server().has("GET /api/user-card/{name}");
        let encoded = path.strip_prefix("/users/").filter(|_| has_card);
        let Some(encoded) = encoded.filter(|name| !name.is_empty()) else {
            return self.follow(&path);
        };
        self.over = Some(Over::Card(Box::new(Card {
            name: encoded.to_owned(),
            status: Status::Loading,
            data: json!({ "username": name }),
        })));
        vec![ask(encoded, About::Card)]
    }

    pub(super) fn receive_about(
        &mut self,
        name: &str,
        what: About,
        answer: Result<Answer, ForumError>,
    ) -> Vec<Step> {
        let answer = answer.and_then(|answer| match answer {
            Answer::About(found) if found.is_object() => Ok(found),
            _ => Err(ForumError::Json("not about a member".into())),
        });
        if what == About::Card {
            if let Some(Over::Card(card)) = &mut self.over {
                if card.name == name {
                    match answer {
                        Ok(found) => (card.status, card.data) = (Status::Ready, found),
                        Err(_) => card.status = Status::Failed(String::new()),
                    }
                }
            }
            return vec![];
        }
        let came = answer.is_ok();
        let is_it = |page: &&mut Profile| match what {
            About::Posts(id) | About::Wall(id) => page.name == name && page.id() == Some(id),
            _ => page.name == name,
        };
        // The same page may be open twice, with another one in between.
        let mut trouble = None;
        for page in self.profiles().filter(is_it) {
            trouble = page.receive(what, answer.clone());
        }
        self.trouble = trouble.or(self.trouble.take());
        if came && what == About::Profile {
            let me = self.me.as_ref().map(id_of);
            let own = self.profiles().find(|page| page.name == name);
            let own = own.filter(|page| me.is_some() && page.id() == me);
            let total = own.and_then(|page| {
                let count = |name: &str| page.data[name].as_u64();
                Some(count("postsCount")? + count("repliesCount")?)
            });
            let badge = total.and_then(|total| self.own_badge(total));
            let mut steps: Vec<Step> = badge.into_iter().collect();
            steps.extend(self.ask_for_rest(name));
            return steps;
        }
        vec![]
    }

    /// What isn't in the first answer about a member.
    fn ask_for_rest(&mut self, name: &str) -> Vec<Step> {
        let Some(page) = self.profiles().find(|page| page.name == name) else {
            return vec![];
        };
        let Some(id) = page.id().filter(|_| !page.is_closed()) else {
            return vec![];
        };
        let server = self.server();
        let others = self.me.as_ref().is_some_and(|me| id_of(me) != id);
        let parts = [
            (
                server.has("GET /api/users/{member}/threads"),
                About::Posts(id),
            ),
            (self.has_wall(), About::Wall(id)),
            (
                others && server.has("GET /api/users/{name}/follow"),
                About::Following,
            ),
            (
                self.site.opted_in("user-summary") && server.has("GET /api/user-summary/{name}"),
                About::Summary,
            ),
            (
                self.site.opted_in("user-fields") && server.has("GET /api/user-fields/u/{name}"),
                About::Fields,
            ),
            (
                !others
                    && self.me.is_some()
                    && self.site.opted_in("discourse-rewind")
                    && server.has("GET /api/me/rewind"),
                About::Year(None),
            ),
        ];
        let wanted = parts.into_iter().filter(|(wanted, _)| *wanted);
        wanted.map(|(_, what)| ask(name, what)).collect()
    }

    fn has_wall(&self) -> bool {
        self.site.is_on("wall") && self.server().has("GET /api/users/{member}/wall")
    }

    // ---- What the member does

    /// The number of the member a report in this box is about.
    pub(super) fn reported(name: &str) -> Option<i64> {
        name.strip_prefix(MEMBER)?.parse().ok()
    }

    /// Sends a report about a member, or what's for their wall. None: this box
    /// is for something else.
    pub(super) fn send_to_member(&mut self, name: &str, body: &str) -> Option<Vec<Step>> {
        let body = body.to_owned();
        let on_wall = name.strip_prefix(WALL).and_then(|id| id.parse().ok());
        let change = match (Self::reported(name), on_wall) {
            (Some(member), _) => Change::ReportMember {
                member,
                reason: body,
            },
            (_, Some(member)) => Change::WriteOnWall { member, body },
            _ => return None,
        };
        let sending = self.sending.entry(name.to_owned()).or_default();
        if sending.busy {
            return Some(vec![]);
        }
        (sending.busy, sending.trouble, sending.said) = (true, None, None);
        Some(vec![Step::Keep, Step::Ask(Ask::Change(change))])
    }

    /// The forum's answer to one of these.
    pub(super) fn member_changed(
        &mut self,
        change: &Change,
        answer: Result<Value, ForumError>,
    ) -> Vec<Step> {
        let box_name = match change {
            Change::ReportMember { member, .. } => Some(format!("{MEMBER}{member}")),
            Change::WriteOnWall { member, .. } => Some(format!("{WALL}{member}")),
            _ => None,
        };
        if let Change::Follow { name, .. } = change {
            let mut named = String::new();
            for page in self.profiles().filter(|page| page.name == *name) {
                page.changing = false;
                // What the button says is the forum's answer, never the press.
                if let Some(following) = answer.as_ref().ok().map(|now| now["following"] == true) {
                    page.following = Some(following);
                }
                named = page.data["username"]
                    .as_str()
                    .unwrap_or_default()
                    .to_owned();
            }
            if let (Ok(now), false) = (&answer, named.is_empty()) {
                let key = if now["following"] == true {
                    "follow.followed"
                } else {
                    "follow.unfollowed"
                };
                self.said = Some(self.words.fill(key, &[("username", &named)]));
            }
        }
        let error = match (answer, box_name) {
            (Err(error), Some(name)) => return self.not_sent(name, &error),
            (Err(error), None) => error,
            (Ok(_), name) => return self.member_did(change, name.as_deref()),
        };
        self.trouble = Some(error.message());
        vec![]
    }

    fn member_did(&mut self, change: &Change, box_name: Option<&str>) -> Vec<Step> {
        match (change, box_name) {
            (Change::ReportMember { reason, .. }, Some(name)) => {
                self.taken(name, reason, "reports.sent")
            }
            (Change::WriteOnWall { member, body }, Some(name)) => {
                let mut steps = self.taken(name, body, "wall.posted");
                steps.extend(self.wall_again(*member));
                steps
            }
            (Change::PinNote { member, on, .. }, _) => {
                let key = if *on {
                    "wall.pinnedMsg"
                } else {
                    "wall.unpinnedMsg"
                };
                self.said = Some(self.words.fill(key, &[]));
                self.wall_again(*member)
            }
            (Change::Block { member, name }, _) => {
                self.said = Some(self.words.fill("profile.blocked", &[("name", name)]));
                self.close_pages_by(*member);
                let copies = self.drop_copies_by(*member);
                self.everything().into_iter().chain(copies).collect()
            }
            (Change::PinPost(_), _) => self.profiles_again(),
            _ => vec![],
        }
    }

    /// Asks for every open page again.
    pub(super) fn profiles_again(&mut self) -> Vec<Step> {
        let mut steps = vec![];
        for page in self.profiles() {
            let step = ask(&page.name, About::Profile);
            if !steps.contains(&step) {
                steps.push(step);
            }
        }
        steps
    }

    fn wall_again(&mut self, member: i64) -> Vec<Step> {
        let page = self.profiles().find(|page| page.id() == Some(member));
        let again = page.map(|page| ask(&page.name, About::Wall(member)));
        again.into_iter().collect()
    }

    // ---- What the screens show

    pub(super) fn show_people(&self, window: &Window) -> [(&'static str, Value); 2] {
        let page = self.profile(window.room);
        let page = page.map(|page| self.show_profile(page, window));
        [("profile", page.into()), ("card", self.show_card())]
    }

    /// The small card behind a name, while it's open.
    fn show_card(&self) -> Value {
        let Some(Over::Card(card)) = &self.over else {
            return Value::Null;
        };
        let words = &self.words;
        let data = &card.data;
        let closed = data["minimal"] == true;
        let note = match (&card.status, data["reason"].as_str()) {
            (Status::Failed(_), _) => Some("userCard.error"),
            (Status::Ready, Some("private")) if closed => Some("userCard.private"),
            (Status::Ready, _) if closed => Some("userCard.unavailable"),
            _ => None,
        };
        let joined = day_of(&data["joinedAt"], words);
        json!({
            "status": card.status.said().0,
            "member": member(data, words),
            "chips": if closed { vec![] } else { chips(data, words, &self.site, None) },
            "note": note.map(|key| words.fill(key, &[])),
            "bio": data["bio"],
            "joined": joined.map(|date| words.fill("profile.joined", &[("date", &date)])),
            "posts": data["postCount"].as_u64().map(|count| words.count("userCard.posts", count)),
            "href": format!("/users/{}", card.name),
        })
    }

    fn show_profile(&self, page: &Profile, window: &Window) -> Value {
        let words = &self.words;
        let data = &page.data;
        let (status, message) = page.status.said();
        if page.status != Status::Ready || page.is_closed() {
            let closed = page.is_closed().then(|| {
                if data["unavailable"] == true {
                    json!({ "title": words.fill("profile.unavailableTitle", &[]), "text": words.fill("profile.unavailableBody", &[]) })
                } else {
                    json!({ "title": data["username"], "text": words.fill("profile.hiddenBody", &[]) })
                }
            });
            return json!({ "status": status, "message": message, "closed": closed, "name": null });
        }
        let id = page.id();
        let me = self.me.as_ref();
        let own = me.is_some() && me.map(id_of) == id;
        let others = me.is_some() && !own;
        let server = self.server();
        let counts = [data["postsCount"].as_u64(), data["repliesCount"].as_u64()];
        let total = counts.iter().flatten().sum();
        let mut author = data.clone();
        author["cakeday"] = json!(is_cakeday(&data["joinedAt"], window.now));
        // The page says how long they're here.
        author["isNew"] = json!(false);
        let mut all_chips = chips(&author, words, &self.site, None);
        all_chips
            .push(json!({ "kind": "badge", "text": words.fill(badge(total), &[]), "title": "" }));
        let mood = &data["status"];
        let has_mood = [&mood["text"], &mood["emoji"]]
            .iter()
            .any(|part| part.as_str().is_some_and(|part| !part.is_empty()));
        let links = social_links(data, plain_links(data));
        let pinned = Some(&data["pinnedThread"]).filter(|post| post.is_object());
        let pinned_id = pinned.map(id_of);
        let pins = own && server.has("PUT /api/me/profile-pin");
        let posts: Vec<Value> = page
            .posts
            .all
            .iter()
            .map(|post| {
                let mut row = post_row(post, words);
                row["pins"] = json!(pins && Some(id_of(post)) != pinned_id);
                row
            })
            .collect();
        let joined = day_of(&data["joinedAt"], words);
        let counted = counts[0].is_some().then(|| {
            let [posts, replies] = counts.map(Option::unwrap_or_default);
            [
                words.count("counts.posts", posts),
                words.count("counts.replies", replies),
            ]
            .join(&words.fill("counts.separator", &[]))
        });
        let color = |name: &str| data[name].as_str().filter(|color| is_color(color));
        let banner = data["bannerText"].as_str().unwrap_or_default().trim();
        json!({
            "status": status,
            "message": null,
            "closed": null,
            "name": data["username"],
            "own": own,
            "member": member(data, words),
            "awaiting": own && me.is_some_and(|me| me["avatarStatus"] == "pending"),
            "accent": color("profileAccent"),
            "banner": (!banner.is_empty() || color("bannerColor").is_some())
                .then(|| json!({ "text": banner, "color": color("bannerColor") })),
            "pronouns": data["pronouns"],
            "chips": all_chips,
            "mood": has_mood.then(|| json!({ "emoji": mood["emoji"], "text": mood["text"] })),
            "next": own.then(|| next_badge(total, words)),
            "counts": counted,
            "joined": joined.map(|date| words.fill("profile.joined", &[("date", &date)])),
            "follow": page.following.filter(|_| others).map(|on| json!({ "on": on, "busy": page.changing })),
            "blocks": others && server.has("POST /api/users/{member}/block"),
            "reports": others && server.has("POST /api/users/{member}/reports"),
            "pinned": pinned.map(|post| post_row(post, words)),
            "pins": pins,
            "banned": self.show_ban(data, window),
            "bio": data["bio"].as_str().map(str::trim),
            "links": (!links.is_empty()).then(|| json!({
                "title": words.count("profileEditor.links", links.len() as u64),
                "open": page.links.unwrap_or(own),
                "all": links,
            })),
            "summary": summary(&page.summary, words),
            "year": own.then(|| rewind(&page.year, words)),
            "fields": fields(&page.fields, words),
            "posts": posts,
            "postsStatus": page.posts.status.said().0,
            "wall": self.has_wall().then(|| self.show_wall(page, own, window)),
        })
    }

    fn show_ban(&self, data: &Value, window: &Window) -> Option<String> {
        if data["banned"] != true {
            return None;
        }
        let words = &self.words;
        let ends = data["banExpiresAt"].as_i64();
        let ends = ends.and_then(|seconds| jiff::Timestamp::from_second(seconds).ok());
        let text = ends.map_or_else(
            || words.fill("profile.banned", &[]),
            |end| {
                words.fill(
                    "profile.bannedUntil",
                    &[("time", &words.left(end, window.now))],
                )
            },
        );
        // Only the team gets to know why.
        let reason = data["banReason"]
            .as_str()
            .filter(|reason| !reason.is_empty());
        let reason = reason.map(|reason| words.fill("profile.banReason", &[("reason", reason)]));
        Some(
            [Some(text), reason]
                .into_iter()
                .flatten()
                .collect::<Vec<_>>()
                .join(" "),
        )
    }

    fn show_wall(&self, page: &Profile, own: bool, window: &Window) -> Value {
        let words = &self.words;
        let me = self.me.as_ref().map(id_of);
        let board_name = |slug: &str| crate::card::board_label(slug, words);
        let notes = page.wall.all.iter().map(|note| {
            let id = id_of(note);
            let author = &note["author"];
            // Below zero: the numbers above are for posts.
            let opened = self.spoilers.get(&-id);
            let reading = Reading {
                plain_links: plain_links(author),
                hashtags: self.site.opted_in("hashtags"),
                board: Some(&board_name),
                opened: opened.map_or(&[], Vec::as_slice),
                markup: Markup::of(&self.site),
                words: Some(words),
                pressed: self.pressed.get(&-id),
                copied: self.copied_code.as_deref(),
                paper: Some(self.paper(window)),
                players: self.site.is_on("embeds").then_some(&self.origin),
            };
            let role = json!({ "role": author["role"] });
            let (ago, full) = moment(&note["createdAt"], words, window.now);
            let pinned = note["pinnedAt"].is_string();
            json!({
                "id": -id,
                "note": id,
                "author": member(author, words),
                "chips": chips(&role, words, &self.site, None),
                "ago": ago,
                "full": full,
                "pinned": pinned,
                "blocks": read(note["body"].as_str().unwrap_or_default(), reading),
                "long": false,
                "replies": me.is_some() && author["id"].as_i64() != me,
                "pins": own,
            })
        });
        let notes: Vec<Value> = notes.collect();
        let (status, _) = page.wall.status.said();
        let empty = if me.is_some() {
            "wall.emptyViewer"
        } else {
            "wall.emptyGuest"
        };
        let write = page.id().filter(|_| me.is_some());
        let write = write.map(|id| {
            let mut write = self.text_box(&format!("{WALL}{id}"));
            write["plain"] = json!(true);
            write
        });
        json!({ "status": status, "notes": notes, "empty": words.fill(empty, &[]), "write": write })
    }
}

fn ask(name: &str, what: About) -> Step {
    Step::Ask(Ask::About {
        name: name.to_owned(),
        what,
    })
}

/// "#12ab9f". Nothing else gets into the look of a page.
fn is_color(text: &str) -> bool {
    text.len() == 7
        && text.starts_with('#')
        && text[1..].bytes().all(|byte| byte.is_ascii_hexdigit())
}

#[cfg(test)]
mod tests {
    use super::super::tests::{act, app, member as sign_in, open, post, with_posts, BIG, WINDOW};
    use super::*;
    use crate::site::Site;

    fn said(app: &App) -> Value {
        app.view(&WINDOW)["said"].clone()
    }

    fn page(on: &str, version: &str) -> Result<Answer, ForumError> {
        Ok(Answer::Site(Site::read(&format!(
            "<meta name=\"app-build\" content=\"{version}@1\">\
             <meta name=\"site-modules-off\" content=\"about\">\
             <meta name=\"site-modules-on\" content=\"{on}\">"
        ))))
    }

    fn about(what: About) -> Ask {
        Ask::About {
            name: "Toad".into(),
            what,
        }
    }

    fn toad() -> Value {
        json!({ "id": 3, "username": "Toad", "role": "admin", "postsCount": 12, "repliesCount": 8,
            "joinedAt": "2025-01-02T00:00:00Z", "bio": "ribbit", "flair": "swamp", "isNew": false,
            "socials": { "github": "toad" }, "bannerColor": "#112233", "profileAccent": "url(x)",
            "pinnedThread": { "id": 5, "body": "look at **this**" } })
    }

    fn answer(app: &mut App, what: About, found: Value) -> Vec<Step> {
        app.receive(&about(what), Ok(Answer::About(found)))
    }

    /// Moss is signed in and looks at Toad's page.
    fn visiting() -> App {
        let mut app = app();
        app.receive(&Ask::Site, page("", "5.97.14"));
        sign_in(&mut app);
        act(&mut app, "openLink", json!(["/users/Toad"]));
        answer(&mut app, About::Profile, toad());
        app
    }

    #[test]
    fn a_page_opens_here_and_asks_for_its_parts() {
        let mut app = app();
        app.receive(&Ask::Site, page("user-summary,user-fields", "5.3XTENDED"));
        assert_eq!(
            act(&mut app, "openLink", json!(["/users/Toad"])),
            [
                Step::Top("member-Toad-0".into()),
                Step::Ask(about(About::Profile))
            ]
        );
        assert_eq!(app.view(&WINDOW)["profile"]["status"], "loading");
        let parts = [
            About::Posts(3),
            About::Wall(3),
            About::Summary,
            About::Fields,
        ];
        assert_eq!(
            answer(&mut app, About::Profile, toad()),
            parts.map(|what| Step::Ask(about(what))),
            "a guest follows nobody"
        );
        answer(
            &mut app,
            About::Posts(3),
            json!({ "threads": [{ "id": 5, "body": "hi" }] }),
        );
        let shown = &app.view(&WINDOW)["profile"];
        assert_eq!(shown["name"], "Toad");
        assert_eq!(shown["counts"], "12 posts · 8 replies");
        assert_eq!(shown["posts"][0]["href"], "/posts/5");
        assert_eq!(shown["pinned"]["text"], "look at this");
        assert_eq!(shown["banner"]["color"], "#112233");
        assert!(shown["accent"].is_null(), "that isn't a color");
        for only_members in ["follow", "next"] {
            assert!(shown[only_members].is_null());
        }
        assert_eq!(
            (&shown["blocks"], &shown["wall"]["write"]),
            (&json!(false), &Value::Null)
        );
        // A path with more in it is another page.
        let steps = act(&mut app, "openLink", json!(["/users/Toad/x"]));
        assert!(matches!(steps[..], [Step::Browse(_)]));
        act(&mut app, "back", json!([]));
        assert!(app.view(&WINDOW)["profile"].is_null());
    }

    #[test]
    fn your_own_page_looks_back_at_a_year() {
        let mut app = app();
        app.receive(&Ask::Site, page("discourse-rewind", "5.3XTENDED"));
        sign_in(&mut app);
        let me = app.me.clone().expect("a member");
        let name = me["username"].as_str().expect("a name").to_owned();
        let mine = |what| Ask::About {
            name: name.clone(),
            what,
        };
        act(&mut app, "openLink", json!([format!("/users/{name}")]));
        let steps = app.receive(&mine(About::Profile), Ok(Answer::About(me)));
        assert!(steps.contains(&Step::Ask(mine(About::Year(None)))));
        let found = json!({ "year": 2026, "years": [2026, 2025], "busiestMonth": 3,
            "topBoard": null, "topPost": { "id": 5, "body": "hi" },
            "stats": { "posts": 2, "replies": 0, "likesGiven": 1, "activeDays": 4 } });
        app.receive(&mine(About::Year(None)), Ok(Answer::About(found)));
        let shown = &app.view(&WINDOW)["profile"]["year"];
        assert_eq!(shown["years"][1], json!({ "year": 2025, "picked": false }));
        assert_eq!(shown["stats"].as_array().map(Vec::len), Some(4));
        assert!(shown["lines"][0].as_str().unwrap().contains("March"));
        assert_eq!(shown["best"]["href"], "/posts/5");
        assert_eq!(
            act(&mut app, "pickYear", json!([2025])),
            [Step::Ask(mine(About::Year(Some(2025))))]
        );
        // A year with nothing in it says so, and leaves out the rest.
        let quiet = json!({ "year": 2025, "years": [2026, 2025], "busiestMonth": 3,
            "stats": { "posts": 0, "replies": 0, "activeDays": 0 } });
        app.receive(&mine(About::Year(Some(2025))), Ok(Answer::About(quiet)));
        let shown = &app.view(&WINDOW)["profile"]["year"];
        assert_eq!(shown["lines"], json!([]));
        assert!(shown["empty"].is_string() && shown["best"].is_null());
    }

    #[test]
    fn a_closed_page_says_no_more_than_the_forum_does() {
        let mut app = visiting();
        let steps = answer(
            &mut app,
            About::Profile,
            json!({ "id": 3, "username": "Toad", "hidden": true }),
        );
        assert_eq!(steps, []);
        let shown = &app.view(&WINDOW)["profile"];
        assert_eq!(shown["closed"]["title"], "Toad");
        assert!(shown["name"].is_null() && shown["blocks"].is_null());
        answer(&mut app, About::Profile, json!({ "unavailable": true }));
        assert_eq!(
            app.view(&WINDOW)["profile"]["closed"]["title"],
            "profile unavailable"
        );
    }

    #[test]
    fn a_page_is_read_beside_the_list_like_a_post() {
        let mut app = with_posts(&[4, 5]);
        app.act("pick", &[json!(5)], &BIG);
        app.act("openLink", &["/users/Toad".into()], &BIG);
        let view = app.view(&BIG);
        assert_eq!(view["posts"].as_array().map(Vec::len), Some(2));
        assert_eq!(view["pagePlace"], "member-Toad-1");
        assert_eq!(
            (&view["deep"], &view["thread"]),
            (&json!(true), &Value::Null)
        );
        assert_eq!(app.act("nextCard", &[], &BIG), [], "that key is for a post");
        app.act("pick", &[json!(4)], &BIG);
        assert!(app.view(&BIG)["profile"].is_null());
        assert_eq!(app.pages.len(), 1);
        // In a small window it's instead of the list.
        app.act("openLink", &["/users/Toad".into()], &WINDOW);
        assert_eq!(app.view(&WINDOW)["posts"], json!([]));
        assert_eq!(
            app.act("refresh", &[], &WINDOW),
            [Step::Ask(about(About::Profile))]
        );
    }

    #[test]
    fn the_follow_button_says_what_the_forum_says() {
        let mut app = visiting();
        assert_eq!(
            act(&mut app, "followMember", json!([true])),
            [],
            "not known yet"
        );
        answer(&mut app, About::Following, json!({ "following": false }));
        let follow = Change::Follow {
            name: "Toad".into(),
            on: true,
        };
        assert_eq!(
            act(&mut app, "followMember", json!([true])),
            [Step::Ask(Ask::Change(follow.clone()))]
        );
        assert_eq!(
            act(&mut app, "followMember", json!([true])),
            [],
            "one at a time"
        );
        let shown = app.view(&WINDOW)["profile"]["follow"].clone();
        assert_eq!(shown, json!({ "on": false, "busy": true }));
        let ask = Ask::Change(follow);
        app.receive(&ask, Err(ForumError::Http(429, "slow down.".into())));
        assert_eq!(app.view(&WINDOW)["trouble"], "slow down.");
        assert_eq!(app.view(&WINDOW)["profile"]["follow"]["busy"], false);
        app.receive(&ask, Ok(Answer::Changed(json!({ "following": true }))));
        assert_eq!(app.view(&WINDOW)["profile"]["follow"]["on"], true);
        assert!(said(&app)
            .as_str()
            .is_some_and(|said| said.contains("@Toad")));
    }

    #[test]
    fn blocking_asks_first_and_then_reads_everything_again() {
        let mut app = visiting();
        assert_eq!(act(&mut app, "blockMember", json!([])), []);
        let asking = app.view(&WINDOW)["asking"].clone();
        assert_eq!(
            (&asking["title"], &asking["kind"]),
            (&json!("block @Toad?"), &json!("block"))
        );
        let block = Change::Block {
            member: 3,
            name: "Toad".into(),
        };
        assert_eq!(
            act(&mut app, "yes", json!([])),
            [Step::Ask(Ask::Change(block.clone()))]
        );
        let steps = app.receive(
            &Ask::Change(block),
            Ok(Answer::Changed(json!({ "ok": true }))),
        );
        assert!(matches!(steps[0], Step::Ask(Ask::Posts(_))));
        assert_eq!(steps[1], Step::Ask(about(About::Profile)));
        assert_eq!(said(&app), "blocked @Toad.");
    }

    #[test]
    fn a_report_about_a_member_goes_to_the_member() {
        let mut app = visiting();
        let name = "report-member-3";
        assert_eq!(
            act(&mut app, "reportMember", json!([])),
            [Step::Focus(name.into())]
        );
        act(&mut app, "typed", json!([name, " spam "]));
        let about = app.view(&WINDOW)["about"].clone();
        assert_eq!(
            (&about["member"], &about["most"]),
            (&json!(true), &json!(500))
        );
        assert_eq!(about["removal"], "/take-it-down");
        let change = Change::ReportMember {
            member: 3,
            reason: "spam".into(),
        };
        assert_eq!(
            act(&mut app, "send", json!([name])),
            [Step::Keep, Step::Ask(Ask::Change(change.clone()))]
        );
        app.receive(&Ask::Change(change), Ok(Answer::Changed(json!({}))));
        assert!(app.view(&WINDOW)["about"].is_null());
        assert_eq!(app.draft(name), "");
    }

    #[test]
    fn a_wall_takes_words_and_shows_them() {
        let mut app = visiting();
        let wall = json!({ "wall": [
            { "id": 5, "body": "||boo|| **hi**", "pinnedAt": null, "createdAt": "2026-01-01T00:00:00Z",
                "author": { "id": 3, "username": "Toad", "role": "owner", "isNew": false } },
            { "id": 6, "body": "https://moss.example", "pinnedAt": "2026-01-01T00:00:00Z",
                "author": { "id": 8, "username": "Newt", "role": "member", "isNew": true } },
        ] });
        answer(&mut app, About::Wall(3), wall);
        act(&mut app, "showSpoiler", json!([-5, 0]));
        let notes = app.view(&WINDOW)["profile"]["wall"]["notes"].clone();
        assert_eq!(notes[0]["blocks"][0]["lines"][0][0]["text"], "boo");
        assert_eq!(notes[0]["chips"][0]["kind"], "owner");
        assert!(
            notes[1]["blocks"][0]["lines"][0][0]["href"].is_null(),
            "a new account"
        );
        assert_eq!(
            (&notes[1]["pinned"], &notes[1]["pins"]),
            (&json!(true), &json!(false))
        );

        // Ctrl+Enter gets past the button, and the forum would cut the end off.
        act(&mut app, "typed", json!(["wall-3", "a".repeat(281)]));
        assert_eq!(act(&mut app, "send", json!(["wall-3"])), []);
        act(&mut app, "typed", json!(["wall-3", "nice frogs"]));
        act(&mut app, "wallReply", json!(["Newt"]));
        assert_eq!(app.draft("wall-3"), "@Newt nice frogs");
        let write = app.view(&WINDOW)["profile"]["wall"]["write"].clone();
        assert_eq!(
            (&write["most"], &write["plain"]),
            (&json!(280), &json!(true))
        );
        let change = Change::WriteOnWall {
            member: 3,
            body: "@Newt nice frogs".into(),
        };
        let ask = Ask::Change(change);
        assert_eq!(
            act(&mut app, "send", json!(["wall-3"])),
            [Step::Keep, Step::Ask(ask.clone())]
        );
        assert_eq!(act(&mut app, "send", json!(["wall-3"])), [], "once");
        app.receive(&ask, Err(ForumError::Http(400, "too long.".into())));
        assert_eq!(app.draft("wall-3"), "@Newt nice frogs", "still there");
        let steps = app.receive(&ask, Ok(Answer::Changed(json!({}))));
        assert_eq!(steps, [Step::Keep, Step::Ask(about(About::Wall(3)))]);
        assert_eq!(app.draft("wall-3"), "");
    }

    #[test]
    fn your_own_page_pins_and_has_nobody_to_block() {
        let mut app = visiting();
        let mut moss = toad();
        (moss["id"], moss["username"]) = (json!(7), json!("Moss"));
        act(&mut app, "openLink", json!(["/users/Moss"]));
        let own = |what| Ask::About {
            name: "Moss".into(),
            what,
        };
        let steps = app.receive(&own(About::Profile), Ok(Answer::About(moss)));
        assert!(!steps.contains(&Step::Ask(own(About::Following))));
        let posts = json!({ "threads": [{ "id": 5 }, { "id": 6 }] });
        app.receive(&own(About::Posts(7)), Ok(Answer::About(posts)));
        let shown = app.view(&WINDOW)["profile"].clone();
        assert_eq!(
            (&shown["blocks"], &shown["reports"]),
            (&json!(false), &json!(false))
        );
        assert_eq!(shown["next"]["share"], "20%");
        assert_eq!(shown["posts"][0]["pins"], false, "it's the pinned one");
        assert_eq!(shown["posts"][1]["pins"], true);
        assert_eq!(shown["links"]["open"], true);
        act(&mut app, "toggleLinks", json!([false]));
        assert_eq!(app.view(&WINDOW)["profile"]["links"]["open"], false);
        assert_eq!(
            act(&mut app, "pinPost", json!([6])),
            [Step::Ask(Ask::Change(Change::PinPost(Some(6))))]
        );
        assert_eq!(
            act(&mut app, "pinPost", json!([null])),
            [Step::Ask(Ask::Change(Change::PinPost(None)))]
        );
        let steps = app.receive(
            &Ask::Change(Change::PinPost(None)),
            Ok(Answer::Changed(json!({}))),
        );
        assert!(steps.contains(&Step::Ask(own(About::Profile))));
        assert_eq!(
            act(&mut app, "wallPin", json!([5, true])),
            [Step::Ask(Ask::Change(Change::PinNote {
                member: 7,
                note: 5,
                on: true
            }))]
        );
    }

    #[test]
    fn an_older_forum_sends_the_posts_along() {
        let mut app = app();
        app.receive(&Ask::Site, page("", "3.0.0"));
        sign_in(&mut app);
        act(&mut app, "openLink", json!(["/users/Toad"]));
        let mut old = toad();
        old["posts"] = json!([{ "id": 5, "body": "old frogs" }]);
        assert_eq!(answer(&mut app, About::Profile, old), []);
        let shown = &app.view(&WINDOW)["profile"];
        assert_eq!(shown["posts"][0]["text"], "old frogs");
        assert_eq!(shown["postsStatus"], "ready");
        assert!(shown["wall"].is_null() && shown["follow"].is_null());
    }

    #[test]
    fn a_name_opens_the_small_card_where_the_forum_has_it() {
        let mut app = visiting();
        act(&mut app, "back", json!([]));
        assert_eq!(
            act(&mut app, "openMember", json!(["Toad"]))[1],
            Step::Ask(about(About::Profile)),
            "without it their page"
        );
        app.receive(&Ask::Site, page("user-card", "5.3XTENDED"));
        assert_eq!(
            act(&mut app, "openMember", json!(["Toad"])),
            [Step::Ask(about(About::Card))]
        );
        assert_eq!(app.view(&WINDOW)["card"]["status"], "loading");
        let card = json!({ "username": "Toad", "minimal": false, "postCount": 1, "bio": "ribbit" });
        answer(&mut app, About::Card, card);
        assert_eq!(app.view(&WINDOW)["card"]["posts"], "1 post");
        answer(
            &mut app,
            About::Card,
            json!({ "username": "Toad", "minimal": true, "reason": "private" }),
        );
        assert_eq!(
            app.view(&WINDOW)["card"]["note"],
            "this profile is private."
        );
        act(&mut app, "openLink", json!(["/users/Toad"]));
        assert!(app.view(&WINDOW)["card"].is_null());
        assert_eq!(app.view(&WINDOW)["profile"]["status"], "loading");
    }

    #[test]
    fn a_page_that_is_open_twice_hears_everything_twice() {
        let mut app = visiting();
        let again = act(&mut app, "openLink", json!(["/users/Toad"]));
        assert_eq!(again, [Step::Top("member-Toad-0".into())], "it's in front");
        act(&mut app, "openLink", json!(["/posts/5"]));
        act(&mut app, "openLink", json!(["/users/Toad"]));
        let mut closed = toad();
        closed["unavailable"] = json!(true);
        answer(&mut app, About::Profile, closed);
        act(&mut app, "back", json!([]));
        act(&mut app, "back", json!([]));
        let shown = &app.view(&WINDOW)["profile"];
        assert_eq!(shown["closed"]["title"], "profile unavailable");
    }

    #[test]
    fn an_answer_that_is_no_profile_breaks_nothing() {
        let mut app = visiting();
        for what in [About::Profile, About::Posts(3), About::Wall(3)] {
            answer(&mut app, what, json!(["what"]));
            assert_eq!(app.view(&WINDOW)["profile"]["name"], "Toad");
        }
    }

    #[test]
    fn whoever_turns_out_to_be_signed_in_can_follow() {
        let mut app = app();
        act(&mut app, "openLink", json!(["/users/Toad"]));
        answer(&mut app, About::Profile, toad());
        let moss = json!({ "id": 7, "username": "Moss", "role": "member" });
        let steps = app.receive(&Ask::Who, Ok(Answer::Member(Some(moss))));
        assert!(steps.contains(&Step::Ask(about(About::Profile))));
    }

    #[test]
    fn a_ban_says_how_long() {
        let mut app = visiting();
        let mut banned = toad();
        (banned["banned"], banned["banExpiresAt"]) = (json!(true), json!(3 * 3600 + 120));
        answer(&mut app, About::Profile, banned);
        assert_eq!(
            app.view(&WINDOW)["profile"]["banned"],
            "this user is banned. they're back in 3h 2m."
        );
    }

    #[test]
    fn a_picture_does_not_land_in_a_reply_under_a_page() {
        let mut app = app();
        sign_in(&mut app);
        open(&mut app, "/posts/5", post(5, &[]));
        assert!(app.picture_place().is_some());
        act(&mut app, "openLink", json!(["/users/Toad"]));
        assert_eq!(app.picture_place(), None);
    }
}
