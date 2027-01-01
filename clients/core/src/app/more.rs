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

//! What the owner can switch on for a post's own page, and the small windows
//! to change it. The rules are in `crate::more`.

use std::collections::{HashMap, HashSet};

use serde_json::{json, Value};

use super::extras::Over;
use super::{Answer, App, Ask, Asking, Room, Step, Window};
use crate::error::ForumError;
use crate::member::{is_staff, Change};
use crate::more::{
    is_slug, main_reaction, react, reaction_set, reactions, reminder_time, safe_link, slug_for,
    Deed, Extra, ExtraRequest, PolicyDeed, AT_ONCE, MOST_TAGS, OF_A_CARD, OF_A_PAGE, SLUG_MOST,
};
use crate::thread::{id_of, Thread};

/// What the forum said about the posts, and what's on its way.
#[derive(Default)]
pub(super) struct Extras {
    known: HashMap<(Extra, i64), Value>,
    busy: HashSet<(Extra, i64)>,
    /// What people thought of a post before the member's emoji went out.
    before: HashMap<i64, Value>,
    /// The post whose replies stand in the order of their votes.
    by_votes: Option<i64>,
    /// Goes up when somebody else is reading: an answer from before that is old.
    turn: u64,
}

impl Extras {
    fn is(&self, extra: Extra, post: i64) -> &Value {
        self.known.get(&(extra, post)).unwrap_or(&Value::Null)
    }

    pub(super) fn forget(&mut self) {
        let turn = self.turn + 1;
        *self = Self {
            turn,
            ..Self::default()
        };
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Remind,
    Link,
    Slug,
    Tags,
}

impl Kind {
    fn named(name: &str) -> Option<Self> {
        match name {
            "remind" => Some(Self::Remind),
            "link" => Some(Self::Link),
            "slug" => Some(Self::Slug),
            "tags" => Some(Self::Tags),
            _ => None,
        }
    }

    fn name(self) -> &'static str {
        match self {
            Self::Remind => "remind",
            Self::Link => "link",
            Self::Slug => "slug",
            Self::Tags => "tags",
        }
    }
}

/// One of the small windows.
pub(super) struct Form {
    post: i64,
    kind: Kind,
    text: String,
    picked: Vec<i64>,
    /// The forum's tags. None: not here yet.
    choices: Option<Vec<Value>>,
    busy: bool,
    trouble: Option<String>,
}

impl App {
    fn offers(&self, extra: Extra) -> bool {
        let is_on = self.site.opted_in(extra.module());
        is_on && self.server().has(&format!("GET {}", extra.path()))
    }

    fn ask_extra(&self, extra: Extra, posts: &[i64]) -> Vec<Step> {
        if !self.offers(extra) {
            return vec![];
        }
        let ask = |posts: &[i64]| {
            Step::Ask(Ask::Extra(ExtraRequest {
                extra,
                posts: posts.to_vec(),
                turn: self.extras.turn,
            }))
        };
        posts.chunks(AT_ONCE).map(ask).collect()
    }

    /// About new cards on the page of a post.
    pub(super) fn ask_about_cards(&mut self, posts: &[i64]) -> Vec<Step> {
        let is_member = self.me.is_some();
        let mut saved = posts.to_vec();
        saved.retain(|id| {
            is_member
                && self
                    .copies(*id)
                    .any(|post| post["viewerBookmarked"] == true)
        });
        let ask = |extra| {
            let about = if extra == Extra::Reminders {
                &saved
            } else {
                posts
            };
            self.ask_extra(extra, about)
        };
        OF_A_CARD.into_iter().flat_map(ask).collect()
    }

    /// About the whole page of this post.
    pub(super) fn ask_about_page(&mut self, id: i64) -> Vec<Step> {
        let Some(page) = self.page(id) else {
            return vec![];
        };
        let is_reply = page.is_reply();
        let cards: Vec<i64> = page.cards_mut().map(|post| id_of(post)).collect();
        let mut steps = self.ask_about_cards(&cards);
        if !is_reply {
            steps.extend(
                OF_A_PAGE
                    .into_iter()
                    .flat_map(|extra| self.ask_extra(extra, &[id])),
            );
        }
        steps
    }

    /// Everything that's open: who reads or what's switched on wasn't clear yet.
    pub(super) fn extras_again(&mut self) -> Vec<Step> {
        let open: Vec<i64> = self.posts().map(|page| page.id).collect();
        let mut steps: Vec<Step> = open
            .into_iter()
            .flat_map(|id| self.ask_about_page(id))
            .collect();
        steps.extend(self.ask_for_solved(true));
        steps.extend(self.settings_again());
        steps
    }

    /// Which posts in the lists have an answer. `again`: also the ones it knows.
    pub(super) fn ask_for_solved(&self, again: bool) -> Vec<Step> {
        let mut posts: Vec<i64> = self.feed.posts.iter().map(id_of).collect();
        posts.extend(self.pages.iter().flat_map(|page| match page {
            super::Page::Search(page) => page.posts().map(id_of).collect(),
            _ => vec![],
        }));
        let mut seen = HashSet::new();
        posts.retain(|id| {
            let is_known = self.extras.known.contains_key(&(Extra::Solved, *id));
            (again || !is_known) && seen.insert(*id)
        });
        self.ask_extra(Extra::Solved, &posts)
    }

    /// The page is fine without it, so nothing is said when it fails.
    pub(super) fn receive_extra(
        &mut self,
        asked: &ExtraRequest,
        answer: Result<Answer, ForumError>,
    ) {
        let (Ok(Answer::Extra(answer)), true) = (answer, asked.turn == self.extras.turn) else {
            return;
        };
        for post in &asked.posts {
            let key = (asked.extra, *post);
            if !self.extras.busy.contains(&key) {
                self.extras
                    .known
                    .insert(key, asked.extra.of(*post, &answer));
            }
        }
    }

    /// The post this one stands under, on the page that's open.
    fn root_of(&mut self, reply: i64) -> Option<i64> {
        let page = self.posts().find(|page| {
            let mut replies = page.replies.iter();
            replies.any(|one| id_of(one) == reply)
        });
        page.map(|page| page.id)
    }

    fn do_more(&mut self, post: i64, deed: Deed) -> Vec<Step> {
        if self.me.is_none() {
            return self.knock();
        }
        if let Some(extra) = deed.extra() {
            if !self.extras.busy.insert((extra, post)) {
                return vec![];
            }
        }
        vec![Step::Ask(Ask::Change(Change::More { post, deed }))]
    }

    fn react_with(&mut self, post: i64, emoji: &str) -> Vec<Step> {
        if self.me.is_none() {
            return self.knock();
        }
        let key = (Extra::Reactions, post);
        if self.extras.busy.contains(&key) {
            return vec![];
        }
        let counts = self.extras.is(Extra::Reactions, post).clone();
        let mut all = counts.as_array().into_iter().flatten();
        let is_mine = all.any(|one| one["emoji"] == emoji && one["mine"] == true);
        let picked = self.reaction_set();
        if !is_mine && !picked.contains(&emoji) {
            return vec![];
        }
        let wanted = (!is_mine).then_some(emoji);
        self.extras.known.insert(key, react(&counts, wanted));
        self.extras.before.insert(post, counts);
        self.do_more(post, Deed::React(wanted.map(str::to_owned)))
    }

    /// The setting is only on the page when the owner changed it.
    fn reaction_set(&self) -> Vec<&str> {
        reaction_set(self.site.changed("discourse_reactions_enabled_reactions"))
    }

    /// The same arrow again takes the vote back.
    fn vote_on(&mut self, post: i64, up: bool) -> Vec<Step> {
        let votes = self.extras.is(Extra::Votes, post);
        if votes["votes"] != true {
            return vec![];
        }
        let again = votes["mine"].as_i64() == Some(if up { 1 } else { -1 });
        self.do_more(post, Deed::Vote((!again).then_some(up)))
    }

    fn mark_answer(&mut self, reply: i64) -> Vec<Step> {
        let Some(root) = self.root_of(reply) else {
            return vec![];
        };
        let answer = self.extras.is(Extra::Answer, root);
        if answer["canMark"] != true {
            return vec![];
        }
        let again = answer["answerId"].as_i64() == Some(reply);
        self.do_more(root, Deed::Answer((!again).then_some(reply)))
    }

    fn open_form(&mut self, kind: Kind, post: i64) -> Vec<Step> {
        if self.me.is_none() {
            return self.knock();
        }
        let copy = self.copies(post).next().cloned().unwrap_or_default();
        let slug = self.extras.is(Extra::Page, post)["slug"].as_str();
        let text = match kind {
            Kind::Link => copy["featuredLink"].as_str().unwrap_or_default().to_owned(),
            Kind::Slug => slug.map_or_else(
                || slug_for(copy["body"].as_str().unwrap_or_default()),
                str::to_owned,
            ),
            Kind::Remind | Kind::Tags => String::new(),
        };
        let tags = self.page(post).map(|page| page.tags.clone());
        let picked = tags.unwrap_or_default().iter().map(id_of).collect();
        self.over = Some(Over::More(Box::new(Form {
            post,
            kind,
            text,
            picked,
            choices: None,
            busy: false,
            trouble: None,
        })));
        match kind {
            Kind::Remind => vec![],
            Kind::Tags => vec![Step::Ask(Ask::TagChoices(post))],
            Kind::Link | Kind::Slug => vec![Step::Focus("more".into())],
        }
    }

    pub(super) fn typed_more(&mut self, text: String) {
        if let Some(Over::More(form)) = &mut self.over {
            form.text = text;
        }
    }

    pub(super) fn receive_tag_choices(&mut self, post: i64, answer: Result<Answer, ForumError>) {
        let Some(Over::More(form)) = &mut self.over else {
            return;
        };
        if form.kind != Kind::Tags || form.post != post {
            return;
        }
        match answer {
            Ok(Answer::Tags(Value::Array(tags))) => form.choices = Some(tags),
            Ok(_) => {}
            Err(error) => form.trouble = Some(error.message()),
        }
    }

    /// What the window says goes to the forum. `off`: take it away instead.
    fn send_form(&mut self, off: bool) -> Vec<Step> {
        let Some(Over::More(form)) = &mut self.over else {
            return vec![];
        };
        if form.busy {
            return vec![];
        }
        let typed = form.text.trim();
        let found = match (form.kind, off) {
            (Kind::Link, true) => Ok(Deed::Link(None)),
            // As on the website, an empty box takes the link off.
            (Kind::Link, false) if typed.is_empty() => Ok(Deed::Link(None)),
            (Kind::Link, false) => safe_link(typed)
                .map(|link| Deed::Link(Some(link)))
                .ok_or("featuredLink.bad"),
            (Kind::Slug, true) => Ok(Deed::Publish(None)),
            (Kind::Slug, false) if is_slug(typed) => Ok(Deed::Publish(Some(typed.to_owned()))),
            (Kind::Slug, false) => Err("publishedPage.badSlug"),
            (Kind::Tags, _) if form.choices.is_none() => return vec![],
            (Kind::Tags, _) => Ok(Deed::Tags(form.picked.clone())),
            (Kind::Remind, _) => return vec![],
        };
        let deed = match found {
            Ok(deed) => deed,
            Err(key) => {
                form.trouble = Some(self.words.fill(key, &[]));
                return vec![];
            }
        };
        (form.busy, form.trouble) = (true, None);
        let post = form.post;
        self.do_more(post, deed)
    }

    fn remind(&mut self, choice: &str, window: &Window) -> Vec<Step> {
        let Some(Over::More(form)) = &mut self.over else {
            return vec![];
        };
        let at = reminder_time(choice, window.now, self.words.zone());
        if form.busy || form.kind != Kind::Remind || (at.is_none() && choice != "clear") {
            return vec![];
        }
        (form.busy, form.trouble) = (true, None);
        let post = form.post;
        self.do_more(post, Deed::Remind(at))
    }

    fn pick_tag(&mut self, tag: i64) {
        if let Some(Over::More(form)) = &mut self.over {
            let before = form.picked.len();
            form.picked.retain(|id| *id != tag);
            if before == form.picked.len() && before < MOST_TAGS {
                form.picked.push(tag);
            }
        }
    }

    pub(super) fn act_on_more(
        &mut self,
        name: &str,
        with: &[Value],
        window: &Window,
    ) -> Option<Vec<Step>> {
        let at = |at: usize| with.get(at).unwrap_or(&Value::Null);
        let text = at(0).as_str().unwrap_or_default();
        let id = at(0).as_f64().unwrap_or_default() as i64;
        let second = at(1).as_f64().unwrap_or_default() as i64;
        Some(match name {
            "reactWith" => self.react_with(id, at(1).as_str().unwrap_or_default()),
            "voteOn" => self.vote_on(id, at(1) == true),
            "markAnswer" => self.mark_answer(id),
            "makeWiki" => self.do_more(id, Deed::Wiki(at(1) == true)),
            "unpinForMe" => self.do_more(id, Deed::Unpin),
            "openMore" => match Kind::named(text) {
                Some(kind) => self.open_form(kind, second),
                None => vec![],
            },
            "saveMore" => self.send_form(false),
            "takeOff" => self.send_form(true),
            "remind" => self.remind(text, window),
            "pickTag" => {
                self.pick_tag(id);
                vec![]
            }
            "changePolicy" => match PolicyDeed::named(text) {
                Some(PolicyDeed::Stop) => {
                    self.asking = Some(Asking::StopPolicy(second));
                    vec![]
                }
                Some(deed) => self.do_more(second, Deed::Policy(deed)),
                None => vec![],
            },
            "sortByVotes" => {
                let here = self.posts().next().map(|page| page.id);
                let before = self.extras.by_votes;
                self.extras.by_votes = here.filter(|_| before != here);
                vec![]
            }
            _ => return None,
        })
    }

    pub(super) fn stop_policy(&mut self, post: i64) -> Vec<Step> {
        self.do_more(post, Deed::Policy(PolicyDeed::Stop))
    }

    /// The forum's answer to one of these.
    pub(super) fn more_changed(
        &mut self,
        post: i64,
        deed: &Deed,
        answer: Result<Value, ForumError>,
    ) -> Vec<Step> {
        let extra = deed.extra();
        if let Some(extra) = extra {
            self.extras.busy.remove(&(extra, post));
        }
        let before = self
            .extras
            .before
            .remove(&post)
            .filter(|_| extra == Some(Extra::Reactions));
        // Closed in between, or another one is open by now.
        let mut window = match &mut self.over {
            Some(Over::More(form)) if form.busy && form.post == post => Some(form),
            _ => None,
        };
        let answer = match answer {
            Ok(answer) => answer,
            Err(error) => {
                if let Some(before) = before {
                    self.extras.known.insert((Extra::Reactions, post), before);
                }
                let why = Some(error.message());
                match &mut window {
                    Some(form) => (form.busy, form.trouble) = (false, why),
                    None => self.trouble = why,
                }
                return vec![];
            }
        };
        if window.is_some() {
            self.over = None;
        }
        let mut keep = |extra, fields: &[(&str, Value)]| {
            let known = self.extras.known.entry((extra, post)).or_default();
            for (name, value) in fields {
                known[*name] = value.clone();
            }
        };
        let said = match deed {
            Deed::React(_) => return vec![],
            Deed::Wiki(on) => {
                self.said = Some(
                    self.words
                        .fill(if *on { "wiki.saved" } else { "wiki.cleared" }, &[]),
                );
                // Who may edit it changed too.
                return self.ask_extra(Extra::Wiki, &[post]);
            }
            Deed::Remind(_) => {
                let at = answer["at"].clone();
                self.extras.known.insert((Extra::Reminders, post), at);
                self.reminder(post)
                    .unwrap_or_else(|| self.words.fill("bookmarkReminder.cleared", &[]))
            }
            Deed::Vote(_) => {
                let fields = ["score", "mine"].map(|name| (name, answer[name].clone()));
                keep(Extra::Votes, &fields);
                return vec![];
            }
            Deed::Answer(_) => {
                let reply = answer["answerId"].clone();
                let is_solved = reply.is_i64();
                keep(
                    Extra::Answer,
                    &[("answerId", reply), ("solved", is_solved.into())],
                );
                let list = (Extra::Solved, post);
                self.extras.known.insert(list, is_solved.into());
                let key = if is_solved {
                    "solved.saved"
                } else {
                    "solved.cleared"
                };
                self.words.fill(key, &[])
            }
            Deed::Policy(_) => {
                self.extras.known.insert((Extra::Policy, post), answer);
                self.words.fill("policy.saved", &[])
            }
            Deed::Publish(_) => {
                let slug = answer["slug"].clone();
                let path = slug.as_str().map(|slug| format!("/pub/{slug}"));
                keep(Extra::Page, &[("slug", slug)]);
                match path {
                    Some(path) => self.words.fill("publishedPage.saved", &[("path", &path)]),
                    None => self.words.fill("publishedPage.removed", &[]),
                }
            }
            Deed::Unpin => {
                for copy in self.copies(post) {
                    copy["pinnedAt"] = Value::Null;
                }
                self.words.fill("pinOptions.cleared", &[])
            }
            Deed::Link(link) => {
                for copy in self.copies(post) {
                    copy["featuredLink"] = json!(link);
                }
                let key = if link.is_some() {
                    "featuredLink.saved"
                } else {
                    "featuredLink.removed"
                };
                self.words.fill(key, &[])
            }
            Deed::Tags(_) => {
                if let (Some(page), Value::Array(tags)) = (self.page(post), &answer["tags"]) {
                    page.tags = tags.clone();
                }
                self.words.fill("tags.saved", &[])
            }
        };
        self.said = Some(said);
        vec![]
    }

    /// "i'll remind you tomorrow at nine", when there is a reminder.
    fn reminder(&self, post: i64) -> Option<String> {
        let at = self.extras.is(Extra::Reminders, post).as_str()?;
        let when = self.words.full(at.parse().ok()?);
        Some(self.words.fill("bookmarkReminder.set", &[("when", &when)]))
    }

    /// A post that isn't saved any more has no reminder.
    pub(super) fn drop_reminder(&mut self, post: i64) {
        self.extras.known.remove(&(Extra::Reminders, post));
    }

    pub(super) fn is_solved(&self, post: i64) -> bool {
        let known = &self.extras;
        *known.is(Extra::Solved, post) == true || known.is(Extra::Answer, post)["solved"] == true
    }

    /// The replies, the most votes first when the reader wants that. What can't
    /// be voted on goes last.
    pub(super) fn sorted<'a>(&self, page: &'a Thread) -> Vec<&'a Value> {
        let mut replies: Vec<&Value> = page.shown().collect();
        if self.sorts_by_votes(page) == Some(true) {
            replies.sort_by_key(|reply| {
                let votes = self.extras.is(Extra::Votes, id_of(reply));
                let score = votes
                    .is_object()
                    .then(|| votes["score"].as_i64().unwrap_or(0));
                std::cmp::Reverse(score)
            });
        }
        replies
    }

    /// None: there's nothing to sort.
    pub(super) fn sorts_by_votes(&self, page: &Thread) -> Option<bool> {
        let votes = |reply: &&Value| self.extras.is(Extra::Votes, id_of(reply)).is_object();
        let enough = page.replies.iter().filter(votes).count() >= 2;
        enough.then(|| self.extras.by_votes == Some(page.id))
    }

    /// What stands on a card on the page of a post, besides what's always there.
    pub(super) fn more_of(&self, post: &Value, page: &Thread) -> Value {
        let (id, words, known) = (id_of(post), &self.words, &self.extras);
        let is_root = id == page.id && !page.is_reply();
        let answer = known.is(Extra::Answer, page.id);
        let answer_id = answer["answerId"].as_i64();
        let on_page = |id: &i64| page.replies.iter().any(|reply| id_of(reply) == *id);
        let is_direct = on_page(&id);
        let votes = known.is(Extra::Votes, id);
        let shows_votes = !votes["score"].is_null() || votes["votes"] == true;
        json!({
            "face": self.offers(Extra::Reactions).then(||
                main_reaction(self.site.changed("discourse_reactions_reaction_for_like"))),
            "reactions": self.show_reactions(id),
            "wiki": known.is(Extra::Wiki, id)["wiki"] == true,
            "votes": shows_votes.then(|| json!({
                "score": votes["score"],
                "label": votes["score"].as_i64().map(|score| words.fill("postVotes.score", &[("score", &score.to_string())])),
                "up": votes["mine"] == 1,
                "down": votes["mine"] == -1,
                "can": votes["votes"],
                "busy": known.busy.contains(&(Extra::Votes, id)),
            })),
            "answer": is_direct && answer_id == Some(id),
            "marks": is_direct && answer["eligible"] == true && answer["canMark"] == true,
            "marking": known.busy.contains(&(Extra::Answer, page.id)),
            "see": answer_id.filter(|answer| is_root && on_page(answer)),
            "reminder": self.reminder(id).filter(|_| post["viewerBookmarked"] == true),
            "policy": if is_root { self.show_policy(id) } else { Value::Null },
            "slug": known.is(Extra::Page, id)["slug"].as_str().filter(|_| is_root)
                .filter(|slug| is_slug(slug)).map(|slug| format!("/pub/{slug}")),
        })
    }

    fn show_reactions(&self, post: i64) -> Vec<Value> {
        let key = (Extra::Reactions, post);
        let Some(counts) = self.extras.known.get(&key) else {
            return vec![];
        };
        let rows = reactions(&self.reaction_set(), counts);
        let show = |row: crate::more::Reaction| {
            let key = if row.frozen {
                "emojiReactions.frozen"
            } else {
                "emojiReactions.react"
            };
            let count = row.count.map(|count| count.to_string());
            let with = [
                ("emoji", row.emoji.as_str()),
                ("count", count.as_deref().unwrap_or_default()),
            ];
            // Without a count the text loses its brackets.
            let label = self.words.fill(key, &with);
            let label = label.replace(" ()", "").replace("（）", "");
            json!({
                "emoji": row.emoji,
                "count": row.count.filter(|count| *count > 0),
                "mine": row.mine,
                "frozen": row.frozen,
                "label": label,
            })
        };
        rows.into_iter().map(show).collect()
    }

    fn show_policy(&self, post: i64) -> Value {
        let known = self.extras.is(Extra::Policy, post);
        let policy = &known["policy"];
        if !policy.is_object() {
            return Value::Null;
        }
        let say = |key: &str, name: &str, value: &Value| {
            self.words.fill(key, &[(name, &value.to_string())])
        };
        let manages = known["canManage"] == true;
        let members = policy["members"].as_array().into_iter().flatten();
        let names: Vec<&str> = members.filter_map(|one| one["username"].as_str()).collect();
        json!({
            "version": say("policy.version", "version", &policy["version"]),
            "count": say("policy.count", "count", &policy["acceptedCount"]),
            "accepted": policy["accepted"] == true,
            "accepts": known["canAccept"] == true,
            "manages": manages,
            "names": manages.then_some(names),
            "busy": self.extras.busy.contains(&(Extra::Policy, post)),
        })
    }

    /// What the menu of a post has on top of the usual.
    pub(super) fn held_more(&self, post: &Value, room: Room) -> Value {
        let (id, server, known) = (id_of(post), self.server(), &self.extras);
        let Some(me) = self.me.as_ref() else {
            return json!({});
        };
        let root = !post["parent"].is_object();
        let own = post["author"]["id"].as_i64() == Some(id_of(me));
        let open = self.post(room).filter(|page| page.id == id && root);
        let edits = root && (own || is_staff(me));
        let wiki = known.is(Extra::Wiki, id);
        let is_wiki = wiki["wiki"] == true;
        let link = edits
            && self.site.opted_in("featured-link")
            && server.has("PUT /api/posts/{post}/featured-link");
        let policy = known.is(Extra::Policy, id);
        json!({
            "reminds": post["viewerBookmarked"] == true && self.offers(Extra::Reminders),
            "wikiEdits": is_wiki && wiki["edits"] == true && post["body"].is_string(),
            "wiki": (wiki["changes"] == true).then_some(is_wiki),
            "unpins": root && post["pinnedAt"].is_string() && self.site.opted_in("pin-options")
                && server.has("POST /api/threads/{post}/pin-clear"),
            "link": link.then(|| post["featuredLink"].is_string()),
            "tags": edits && open.is_some() && server.has("PUT /api/posts/{post}/tags"),
            "makesPolicy": open.is_some() && policy["canManage"] == true && !policy["policy"].is_object(),
            "publishes": open.is_some() && known.is(Extra::Page, id)["canPublish"] == true,
        })
    }

    pub(super) fn show_form(&self) -> Value {
        let Some(Over::More(form)) = &self.over else {
            return Value::Null;
        };
        let is_there =
            match form.kind {
                Kind::Remind => self.extras.is(Extra::Reminders, form.post).is_string(),
                Kind::Slug => self.extras.is(Extra::Page, form.post)["slug"].is_string(),
                Kind::Link => {
                    let mut posts = self.feed.posts.iter().chain(self.pages.iter().filter_map(
                        |page| match page {
                            super::Page::Post(page) => Some(&page.post),
                            _ => None,
                        },
                    ));
                    posts.any(|post| id_of(post) == form.post && post["featuredLink"].is_string())
                }
                Kind::Tags => false,
            };
        let choices = form.choices.iter().flatten().map(|tag| {
            let picked = form.picked.contains(&id_of(tag));
            json!({ "id": tag["id"], "label": tag["label"], "picked": picked })
        });
        json!({
            "kind": form.kind.name(),
            "text": form.text,
            "most": if form.kind == Kind::Slug { SLUG_MOST } else { 500 },
            "there": is_there,
            "waiting": form.kind == Kind::Tags && form.choices.is_none() && form.trouble.is_none(),
            "choices": choices.collect::<Vec<_>>(),
            "full": form.picked.len() >= MOST_TAGS,
            "tagsLabel": self.words.fill("tags.editLabel", &[("count", &MOST_TAGS.to_string())]),
            "busy": form.busy,
            "trouble": form.trouble,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{act, app, member as sign_in, open, post, WINDOW};
    use super::*;
    use crate::member::Mark;
    use crate::site::Site;

    const ALL: &str = "discourse-reactions,wiki-posts,bookmark-reminders,discourse-post-voting,discourse-solved,discourse-policy,page-publishing,pin-options,featured-link";

    fn switched_on(modules: &str) -> App {
        let mut app = app();
        let page = format!("<meta name=\"app-build\" content=\"5.3XTENDED@1\"><meta name=\"site-modules-on\" content=\"{modules}\">");
        app.receive(&Ask::Site, Ok(Answer::Site(Site::read(&page))));
        app
    }

    /// Answers whatever was asked about the posts with this.
    fn tell(app: &mut App, steps: &[Step], extra: Extra, answer: &Value) -> usize {
        let mut count = 0;
        for step in steps {
            let Step::Ask(ask @ Ask::Extra(asked)) = step else {
                continue;
            };
            if asked.extra == extra {
                app.receive(ask, Ok(Answer::Extra(answer.clone())));
                count += 1;
            }
        }
        count
    }

    /// Changes something and answers what the forum heard.
    fn deed_in(steps: &[Step]) -> Option<(i64, Deed)> {
        steps.iter().find_map(|step| match step {
            Step::Ask(Ask::Change(Change::More { post, deed })) => Some((*post, deed.clone())),
            _ => None,
        })
    }

    fn answer_to(app: &mut App, steps: &[Step], answer: Result<Value, ForumError>) -> Vec<Step> {
        let (post, deed) = deed_in(steps).expect("it tells the forum");
        let ask = Ask::Change(Change::More { post, deed });
        app.receive(&ask, answer.map(Answer::Changed))
    }

    fn refused() -> ForumError {
        ForumError::Http(400, "nope".into())
    }

    fn root(app: &App) -> Value {
        app.view(&WINDOW)["thread"]["post"]["more"].clone()
    }

    fn replies(app: &App) -> Vec<Value> {
        let replies = app.view(&WINDOW)["thread"]["replies"].clone();
        let replies = replies.as_array().cloned().unwrap_or_default();
        replies.iter().map(|one| one["card"].clone()).collect()
    }

    #[test]
    fn nothing_is_asked_that_the_owner_didnt_switch_on() {
        let mut app = switched_on("hashtags");
        let steps = open(&mut app, "/posts/5", post(5, &[6]));
        assert!(!steps
            .iter()
            .any(|step| matches!(step, Step::Ask(Ask::Extra(_)))));
        let mut app = switched_on(ALL);
        let steps = open(&mut app, "/posts/5", post(5, &[6]));
        let asked = steps
            .iter()
            .filter(|step| matches!(step, Step::Ask(Ask::Extra(_))));
        // Reminders are for members.
        assert_eq!(asked.count(), 6);
    }

    #[test]
    fn an_emoji_shows_right_away_and_goes_when_the_forum_says_no() {
        let mut app = switched_on(ALL);
        sign_in(&mut app);
        let steps = open(&mut app, "/posts/5", post(5, &[6]));
        let counts =
            json!({ "reactions": { "5": [{ "emoji": "👍", "count": 2, "mine": false }] } });
        assert_eq!(tell(&mut app, &steps, Extra::Reactions, &counts), 1);
        let thumb = |app: &App| {
            let rows = root(app)["reactions"].clone();
            let row = rows
                .as_array()
                .and_then(|rows| rows.iter().find(|row| row["emoji"] == "👍"))
                .cloned();
            row.map(|row| (row["count"].as_i64(), row["mine"] == true))
        };
        assert_eq!(root(&app)["face"], "❤️");
        let steps = act(&mut app, "reactWith", json!([5, "👍"]));
        assert_eq!(thumb(&app), Some((Some(3), true)));
        assert_eq!(
            act(&mut app, "reactWith", json!([5, "👏"])),
            [],
            "one at a time"
        );
        answer_to(&mut app, &steps, Err(refused()));
        assert_eq!(thumb(&app), Some((Some(2), false)));
        assert!(app.view(&WINDOW)["trouble"].is_string());
        assert_eq!(
            act(&mut app, "reactWith", json!([5, "🐸"])),
            [],
            "not in the set"
        );
    }

    #[test]
    fn a_guest_who_presses_an_emoji_gets_the_door() {
        let mut app = switched_on(ALL);
        open(&mut app, "/posts/5", post(5, &[]));
        act(&mut app, "reactWith", json!([5, "👍"]));
        assert!(app.view(&WINDOW)["door"].is_object());
    }

    #[test]
    fn what_a_guest_was_told_is_not_for_a_member() {
        let mut app = switched_on(ALL);
        let steps = open(&mut app, "/posts/5", post(5, &[6]));
        let again = app.receive(
            &Ask::Who,
            Ok(Answer::Member(Some(json!({ "id": 7, "username": "moss" })))),
        );
        let old = json!({ "eligible": true, "canMark": false, "solved": true, "answerId": 6 });
        tell(&mut app, &steps, Extra::Answer, &old);
        assert!(root(&app)["see"].is_null());
        assert_eq!(tell(&mut app, &again, Extra::Answer, &old), 1);
        assert_eq!(root(&app)["see"], 6);
    }

    #[test]
    fn whoever_asked_picks_the_answer() {
        let mut app = switched_on(ALL);
        sign_in(&mut app);
        let steps = open(&mut app, "/posts/5", post(5, &[6, 7]));
        let can = json!({ "eligible": true, "canMark": true, "solved": false, "answerId": null });
        tell(&mut app, &steps, Extra::Answer, &can);
        assert!(replies(&app)
            .iter()
            .all(|card| card["more"]["marks"] == true));
        let steps = act(&mut app, "markAnswer", json!([6]));
        assert_eq!(deed_in(&steps), Some((5, Deed::Answer(Some(6)))));
        answer_to(&mut app, &steps, Ok(json!({ "answerId": 6 })));
        assert_eq!(replies(&app)[0]["more"]["answer"], true);
        assert_eq!(app.view(&WINDOW)["thread"]["post"]["solved"], true);
        let steps = act(&mut app, "markAnswer", json!([6]));
        assert_eq!(deed_in(&steps), Some((5, Deed::Answer(None))));
        answer_to(&mut app, &steps, Ok(json!({ "answerId": null })));
        assert_eq!(app.view(&WINDOW)["thread"]["post"]["solved"], false);
    }

    #[test]
    fn the_most_votes_first_when_you_want() {
        let mut app = switched_on(ALL);
        sign_in(&mut app);
        let steps = open(&mut app, "/posts/5", post(5, &[6, 7, 8]));
        let votes = json!({ "scores": { "7": 1, "8": 4 }, "mine": { "8": 1 }, "votable": [7, 8], "own": [7], "canVote": true });
        tell(&mut app, &steps, Extra::Votes, &votes);
        let order = |app: &App| {
            replies(app)
                .iter()
                .map(|card| card["id"].as_i64())
                .collect::<Vec<_>>()
        };
        assert_eq!(order(&app), [Some(6), Some(7), Some(8)]);
        act(&mut app, "sortByVotes", json!([]));
        assert_eq!(order(&app), [Some(8), Some(7), Some(6)]);
        act(&mut app, "sortByVotes", json!([]));
        assert_eq!(act(&mut app, "voteOn", json!([7, true])), [], "your own");
        let steps = act(&mut app, "voteOn", json!([8, true]));
        assert_eq!(
            deed_in(&steps),
            Some((8, Deed::Vote(None))),
            "the same again"
        );
        answer_to(&mut app, &steps, Ok(json!({ "score": 3, "mine": null })));
        assert_eq!(replies(&app)[2]["more"]["votes"]["score"], 3);
    }

    #[test]
    fn a_reminder_is_for_a_saved_post() {
        let mut app = switched_on(ALL);
        sign_in(&mut app);
        let mut saved = post(5, &[6]);
        saved["viewerBookmarked"] = json!(true);
        let steps = open(&mut app, "/posts/5", saved);
        let asked = steps.iter().find_map(|step| match step {
            Step::Ask(Ask::Extra(asked)) if asked.extra == Extra::Reminders => {
                Some(asked.posts.clone())
            }
            _ => None,
        });
        assert_eq!(asked, Some(vec![5]));
        act(&mut app, "openMenu", json!([5]));
        assert_eq!(app.view(&WINDOW)["held"]["more"]["reminds"], true);
        act(&mut app, "openMore", json!(["remind", 5]));
        let steps = act(&mut app, "remind", json!(["later"]));
        answer_to(&mut app, &steps, Err(refused()));
        assert!(app.view(&WINDOW)["form"]["trouble"].is_string());
        let steps = act(&mut app, "remind", json!(["later"]));
        answer_to(
            &mut app,
            &steps,
            Ok(json!({ "at": "2027-01-02T09:00:00Z" })),
        );
        assert!(app.view(&WINDOW)["form"].is_null());
        assert!(root(&app)["reminder"].is_string());
        let steps = act(&mut app, "mark", json!([5, "save", false]));
        assert!(root(&app)["reminder"].is_null());
        let unsave = Ask::Change(Change::Mark {
            post: 5,
            mark: Mark::Save,
            on: false,
        });
        assert_eq!(steps, [Step::Ask(unsave.clone())]);
        app.receive(&unsave, Ok(Answer::Changed(json!({}))));
        act(&mut app, "mark", json!([5, "save", true]));
        assert!(
            root(&app)["reminder"].is_null(),
            "it went with the bookmark"
        );
    }

    #[test]
    fn a_policy_can_be_accepted_and_stopped() {
        let mut app = switched_on(ALL);
        sign_in(&mut app);
        let steps = open(&mut app, "/posts/5", post(5, &[]));
        let none = json!({ "policy": null, "canManage": true, "canAccept": true });
        tell(&mut app, &steps, Extra::Policy, &none);
        act(&mut app, "openMenu", json!([5]));
        assert_eq!(app.view(&WINDOW)["held"]["more"]["makesPolicy"], true);
        let steps = act(&mut app, "changePolicy", json!(["start", 5]));
        let policy = |accepted: bool| json!({ "policy": { "version": 1, "acceptedCount": 0, "accepted": accepted, "members": [] }, "canManage": true, "canAccept": true });
        answer_to(&mut app, &steps, Ok(policy(false)));
        assert_eq!(root(&app)["policy"]["accepts"], true);
        let steps = act(&mut app, "changePolicy", json!(["accept", 5]));
        answer_to(&mut app, &steps, Ok(policy(true)));
        assert_eq!(root(&app)["policy"]["accepted"], true);
        assert_eq!(
            act(&mut app, "changePolicy", json!(["stop", 5])),
            [],
            "it asks first"
        );
        let steps = act(&mut app, "yes", json!([]));
        assert_eq!(deed_in(&steps), Some((5, Deed::Policy(PolicyDeed::Stop))));
    }

    #[test]
    fn your_own_post_gets_a_link_and_tags() {
        let mut app = switched_on(ALL);
        sign_in(&mut app);
        let me = app.view(&WINDOW)["me"]["name"].clone();
        let mut own = post(5, &[]);
        own["author"] = json!({ "id": 7, "username": me });
        open(&mut app, "/posts/5", own);
        act(&mut app, "openMenu", json!([5]));
        let held = app.view(&WINDOW)["held"]["more"].clone();
        assert_eq!(
            (&held["link"], &held["tags"]),
            (&json!(false), &json!(true))
        );
        act(&mut app, "openMore", json!(["link", 5]));
        act(&mut app, "typed", json!(["more", "javascript:alert(1)"]));
        assert_eq!(act(&mut app, "saveMore", json!([])), []);
        assert!(app.view(&WINDOW)["form"]["trouble"].is_string());
        act(&mut app, "typed", json!(["more", "https://stairs.example"]));
        let steps = act(&mut app, "saveMore", json!([]));
        assert_eq!(
            deed_in(&steps),
            Some((5, Deed::Link(Some("https://stairs.example/".into()))))
        );
        answer_to(&mut app, &steps, Ok(json!({})));
        assert_eq!(
            app.view(&WINDOW)["thread"]["post"]["featured"]["host"],
            "stairs.example"
        );

        let steps = act(&mut app, "openMore", json!(["tags", 5]));
        assert_eq!(steps, [Step::Ask(Ask::TagChoices(5))]);
        let tags: Vec<Value> = (1..=4)
            .map(|id| json!({ "id": id, "slug": format!("t{id}"), "label": "t" }))
            .collect();
        app.receive(&Ask::TagChoices(5), Ok(Answer::Tags(tags.clone().into())));
        for id in [1, 2, 3, 4, 2] {
            act(&mut app, "pickTag", json!([id]));
        }
        let steps = act(&mut app, "saveMore", json!([]));
        assert_eq!(deed_in(&steps), Some((5, Deed::Tags(vec![1, 3]))));
        answer_to(&mut app, &steps, Ok(json!({ "tags": tags[..1] })));
        assert_eq!(
            app.view(&WINDOW)["thread"]["tags"].as_array().map(Vec::len),
            Some(1)
        );
    }

    #[test]
    fn a_page_of_its_own() {
        let mut app = switched_on(ALL);
        sign_in(&mut app);
        let mut long = post(5, &[]);
        long["body"] = json!("The Stairs, ranked");
        let steps = open(&mut app, "/posts/5", long);
        tell(
            &mut app,
            &steps,
            Extra::Page,
            &json!({ "slug": null, "canPublish": true }),
        );
        act(&mut app, "openMore", json!(["slug", 5]));
        assert_eq!(app.view(&WINDOW)["form"]["text"], "the-stairs-ranked");
        let steps = act(&mut app, "saveMore", json!([]));
        answer_to(&mut app, &steps, Ok(json!({ "slug": "the-stairs-ranked" })));
        assert_eq!(root(&app)["slug"], "/pub/the-stairs-ranked");
    }

    #[test]
    fn signing_out_forgets_all_of_it() {
        let mut app = switched_on(ALL);
        sign_in(&mut app);
        let steps = open(&mut app, "/posts/5", post(5, &[6]));
        let can = json!({ "eligible": true, "canMark": true, "solved": true, "answerId": 6 });
        tell(&mut app, &steps, Extra::Answer, &can);
        app.receive(&Ask::SignOut, Ok(Answer::Member(None)));
        let steps = open(&mut app, "/posts/5", post(5, &[6]));
        assert!(root(&app)["see"].is_null());
        assert!(!steps.is_empty());
    }
}
