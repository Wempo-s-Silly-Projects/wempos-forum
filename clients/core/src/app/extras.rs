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

//! What goes along with a text (`compose`), quoting somebody and sharing a
//! post: the part of the app around the text box.

use reqwest::Url;
use serde_json::{json, Value};

use super::lists::Naming;
use super::profiles::Card;
use super::tools::{Part, Saved};
use super::{Answer, App, Ask, Page, Room, Step, Window, NEW, REPLY};
use crate::compose::{best_names, name_at_end, remember, Gallery, Gif, Mention, PollForm, OPTIONS};
use crate::error::ForumError;
use crate::feed::Status;
use crate::member::{is_staff, Change};
use crate::picture::{self, Picture, Raw};
use crate::text::{mask_spoilers, masked_excerpt, one_line};
use crate::tools::EmojiPicker;

/// The place of a picture for the gallery, instead of a text box. A number follows.
const GALLERY: &str = "gallery-";
const TITLE: usize = 100;
const QUOTE: usize = 120;
const LONGEST_HOST: usize = 253;

/// A window on top of the text.
pub(super) enum Over {
    Poll,
    Gallery(Box<Gallery>),
    /// Where to share this post, on a computer.
    Share(i64),
    Emoji(EmojiPicker),
    Saved(Box<Saved>),
    /// When the poll of this post closes.
    PollTime(i64),
    Part(Box<Part>),
    /// The small card behind a name.
    Card(Box<Card>),
    /// A name for a folder of saved posts.
    Folder(Naming),
    /// In which folder this post goes.
    Shelf(i64),
    /// A reminder, a link, an address or tags for a post.
    More(Box<super::more::Form>),
    /// A picture of what somebody wrote.
    Quote(Box<super::quote_card::QuoteCard>),
}

impl App {
    pub(super) fn say(&self, key: &str) -> String {
        self.words.fill(key, &[])
    }

    /// A post or a reply, not a change to an old one: those can have pictures.
    pub(super) fn takes_pictures(name: &str) -> bool {
        name == NEW || name.starts_with(REPLY)
    }

    pub(super) fn is_sending(&self, name: &str) -> bool {
        self.sending.get(name).is_some_and(|sending| sending.busy)
    }

    fn free(&self, name: &str) -> usize {
        let attached = self.attached.get(name);
        attached.map_or(crate::compose::MOST_PICTURES, |attached| attached.free())
    }

    /// Where a picture goes that's dropped on the window: what's in front.
    pub fn picture_place(&self) -> Option<String> {
        match &self.over {
            Some(Over::Gallery(gallery)) => return Some(gallery.place.clone()),
            Some(_) => return None,
            None => {}
        }
        if self.writing.is_some() {
            return Some(NEW.into());
        }
        let covered = self.is_covered();
        let page = self.pages.iter().rev().find(|page| page.is_read());
        let page = page.and_then(|page| match page {
            Page::Post(page) => Some(page),
            _ => None,
        });
        let page = page.filter(|page| !covered && self.may_answer(page))?;
        Some(format!("{REPLY}{}", page.answering.unwrap_or(page.id)))
    }

    /// The window couldn't show its files.
    pub fn not_picked(&mut self, why: String) {
        self.trouble = Some(why);
    }

    /// Files somebody picked, pasted or dropped for this text box (or for the
    /// gallery). A window may leave out the bytes of what can't fit anyway.
    pub fn attach(&mut self, name: &str, mut files: Vec<(String, Vec<u8>)>) -> Vec<Step> {
        if let Some(steps) = self.attach_setting(name, &mut files) {
            return steps;
        }
        let is_box = Self::takes_pictures(name) && self.me.is_some() && !self.is_sending(name);
        let is_gallery = matches!(&self.over, Some(Over::Gallery(gallery)) if name == gallery.place && !gallery.sending);
        if !is_box && !is_gallery {
            return vec![];
        }
        let mut free = if is_box { self.free(name) } else { 1 };
        let most = crate::compose::MOST_PICTURES as u64;
        let mut wrong = vec![];
        let mut steps = vec![];
        for (file, bytes) in files {
            let named = [("name", file.as_str())];
            if free == 0 {
                if is_box {
                    let text = self.words.count("attachments.tooMany", most);
                    wrong.push(text.replace("{name}", &file));
                }
            } else if bytes.len() > picture::MOST_BYTES {
                let limit = ("limit", "10 MiB");
                wrong.push(self.words.fill("attachments.tooLarge", &[named[0], limit]));
            } else if picture::kind(&bytes).is_none() {
                wrong.push(self.words.fill("attachments.wrongType", &named));
            } else {
                free -= 1;
                let file = Raw {
                    name: file,
                    bytes: bytes.into(),
                };
                let name = name.to_owned();
                steps.push(Step::Ask(Ask::Prepare { name, file }));
            }
        }
        let trouble = Some(wrong.join(" ")).filter(|text| !text.is_empty());
        if let (true, Some(Over::Gallery(gallery))) = (is_gallery, &mut self.over) {
            gallery.sending = !steps.is_empty();
            gallery.trouble = trouble;
        } else {
            let attached = self.attached.entry(name.to_owned()).or_default();
            attached.preparing += steps.len();
            attached.trouble = trouble;
        }
        steps
    }

    pub(super) fn receive_prepared(
        &mut self,
        name: &str,
        file: &Raw,
        answer: Result<Answer, ForumError>,
    ) -> Vec<Step> {
        let ready = match answer {
            Ok(Answer::Prepared(ready)) => Some(ready),
            _ => None,
        };
        if let Some(steps) = self.setting_prepared(name, &file.name, ready.as_ref()) {
            return steps;
        }
        let wrong = || {
            self.words
                .fill("attachments.wrongType", &[("name", &file.name)])
        };
        let trouble = ready.is_none().then(wrong);
        if name.starts_with(GALLERY) {
            // Closed in between: it stays on this device.
            let Some(gallery) = self.gallery_at(name) else {
                return vec![];
            };
            gallery.sending = ready.is_some();
            gallery.trouble = trouble;
            let place = name.to_owned();
            let give = ready.map(|picture| Step::Ask(Ask::Change(Change::Give { place, picture })));
            return give.into_iter().collect();
        }
        if let Some(attached) = self.attached.get_mut(name) {
            attached.preparing = attached.preparing.saturating_sub(1);
            attached.pictures.extend(ready);
            attached.trouble = trouble.or(attached.trouble.take());
        }
        vec![]
    }

    /// The gallery with this place, if it's still open.
    fn gallery_at(&mut self, place: &str) -> Option<&mut Gallery> {
        match &mut self.over {
            Some(Over::Gallery(gallery)) if gallery.place == place => Some(gallery),
            _ => None,
        }
    }

    /// The bytes behind the address of a picture that's on a text here;
    /// everything else is on the forum.
    pub fn own_picture(&self, address: &str) -> Option<Picture> {
        if let Some(drawn) = crate::math::draw(address) {
            return Some(drawn);
        }
        let mut all = self
            .attached
            .values()
            .flat_map(|attached| &attached.pictures)
            .chain(&self.settings.code)
            .chain(match &self.over {
                Some(Over::Quote(card)) => &card.picture,
                _ => &None,
            });
        all.find(|picture| picture.address == address).cloned()
    }

    /// The buttons and windows around a text box. None: it isn't one of them.
    pub(super) fn act_on_extras(
        &mut self,
        name: &str,
        with: &[Value],
        window: &Window,
    ) -> Option<Vec<Step>> {
        let first = with.first().unwrap_or(&Value::Null);
        let text = first.as_str();
        let number = |at: usize| {
            with.get(at)
                .and_then(Value::as_f64)
                .map(|number| number as i64)
        };
        match (name, text) {
            ("pickPictures", Some(place)) if self.free(place) > 0 && !self.is_sending(place) => {
                return Some(vec![Step::Pick(place.to_owned())]);
            }
            ("pickPictures", _) => {}
            ("dropPicture", Some(place)) if !self.is_sending(place) => {
                let at = number(1).and_then(|at| usize::try_from(at).ok());
                if let (Some(attached), Some(at)) = (self.attached.get_mut(place), at) {
                    if at < attached.pictures.len() {
                        attached.pictures.remove(at);
                    }
                    (attached.trouble, attached.said) = (None, None);
                }
            }
            ("dropGif", Some(place)) if !self.is_sending(place) => {
                let gone = with.get(1).and_then(Value::as_str).unwrap_or_default();
                if let Some(attached) = self.attached.get_mut(place) {
                    attached.gifs.retain(|id| id != gone);
                    (attached.trouble, attached.said) = (None, None);
                }
            }
            ("dropPicture" | "dropGif", _) => {}
            ("openGallery", Some(place)) if Self::takes_pictures(place) => {
                self.galleries += 1;
                let gallery =
                    Gallery::new(format!("{GALLERY}{}", self.galleries), place.to_owned());
                self.over = Some(Over::Gallery(Box::new(gallery)));
                return Some(vec![Step::Ask(Ask::Gallery)]);
            }
            ("pickGif", Some(id)) => self.pick_gif(id),
            ("sortGallery" | "moreGifs" | "addToGallery" | "insertGifs", _) => {
                let Some(Over::Gallery(gallery)) = &mut self.over else {
                    return Some(vec![]);
                };
                match name {
                    "sortGallery" => gallery.popular = text == Some("popular"),
                    "moreGifs" => gallery.more(),
                    "addToGallery" => return Some(vec![Step::Pick(gallery.place.clone())]),
                    _ => {
                        let name = gallery.name.clone();
                        self.insert_gifs();
                        let mut steps = self.type_on(&name, window);
                        steps.push(Step::Keep);
                        return Some(steps);
                    }
                }
            }
            ("openPoll", _) => {
                self.poll_form.trouble = None;
                self.over = Some(Over::Poll);
                return Some(vec![Step::Focus("poll-question".into())]);
            }
            ("pollCloses", _) => {
                let seconds = number(0).and_then(|seconds| u32::try_from(seconds).ok());
                self.poll_form.closes = seconds.filter(|seconds| *seconds > 0);
            }
            ("addPoll", _) => {
                self.add_poll();
                return Some(self.type_on(NEW, window));
            }
            ("dropPoll", _) if !self.is_sending(NEW) => {
                if let Some(attached) = self.attached.get_mut(NEW) {
                    attached.poll = None;
                }
            }
            ("dropPoll", _) => {}
            ("mention", Some(place)) => {
                let name = with.get(1).and_then(Value::as_str).unwrap_or_default();
                return Some(mention_step(place, name));
            }
            ("quote", _) => {
                return Some(number(0).map_or_else(Vec::new, |id| self.quote(id, None)))
            }
            ("share", _) => {
                return Some(number(0).map_or_else(Vec::new, |id| self.share(id, window)))
            }
            ("shareOn", Some(service)) => return Some(self.share_on(service)),
            ("saveMastodon", _) => {
                let host = mastodon_host(&self.mastodon);
                self.mastodon_wrong = host.is_none();
                if host.is_some() {
                    self.kept.mastodon = host;
                    return Some(vec![Step::Keep]);
                }
            }
            _ => return None,
        }
        Some(vec![])
    }

    fn pick_gif(&mut self, id: &str) {
        let Some(Over::Gallery(gallery)) = &self.over else {
            return;
        };
        let is_full = gallery.picked.len() >= self.free(&gallery.name);
        let max = crate::compose::MOST_PICTURES.to_string();
        let full = self.words.fill("composer.slotsExceeded", &[("max", &max)]);
        let Some(Over::Gallery(gallery)) = &mut self.over else {
            return;
        };
        gallery.trouble = None;
        if gallery.picked.iter().any(|picked| picked == id) {
            gallery.picked.retain(|picked| picked != id);
        } else if is_full {
            gallery.trouble = Some(full);
        } else if gallery.all.iter().any(|gif| gif.id == id) {
            gallery.picked.push(id.to_owned());
        }
    }

    /// Puts them on the text, as far as they fit. Answers how many did.
    fn use_gifs(&mut self, name: &str, mut ids: Vec<String>) -> usize {
        if self.is_sending(name) {
            return 0;
        }
        ids.truncate(self.free(name));
        let attached = self.attached.entry(name.to_owned()).or_default();
        attached.trouble = None;
        ids.retain(|id| !attached.gifs.contains(id));
        attached.gifs.extend(ids.iter().cloned());
        if let Some(place) = self.place_mut() {
            remember(&mut place.gifs, &ids);
        }
        ids.len()
    }

    /// Back to the text when a window over it closed. On a phone that would
    /// bring up the keyboard, right over what was just added.
    fn type_on(&self, name: &str, window: &Window) -> Vec<Step> {
        let types = self.over.is_none() && window.room != Room::Phone;
        types
            .then(|| Step::Focus(name.to_owned()))
            .into_iter()
            .collect()
    }

    fn insert_gifs(&mut self) {
        let Some(Over::Gallery(gallery)) = self.over.take() else {
            return;
        };
        self.use_gifs(&gallery.name, gallery.picked);
    }

    pub(super) fn receive_gallery(&mut self, answer: Result<Answer, ForumError>) {
        let Some(Over::Gallery(gallery)) = &mut self.over else {
            return;
        };
        match answer {
            Ok(Answer::Gallery(all)) => {
                let read = |gif| serde_json::from_value::<Gif>(gif).ok();
                gallery.all = all.into_iter().filter_map(read).collect();
                gallery.status = Status::Ready;
            }
            // Nothing else answers it.
            Ok(_) => {}
            Err(error) => gallery.status = Status::Failed(error.message()),
        }
    }

    /// The forum looked at a picture for the gallery.
    pub(super) fn receive_given(
        &mut self,
        place: &str,
        answer: Result<Value, ForumError>,
    ) -> Vec<Step> {
        // Closed in between: then it isn't for a text any more.
        let name = match self.gallery_at(place) {
            Some(gallery) => {
                gallery.sending = false;
                gallery.name.clone()
            }
            None => String::new(),
        };
        let answer = match answer {
            Ok(answer) => answer,
            Err(error) => {
                match self.gallery_at(place) {
                    Some(gallery) => gallery.trouble = Some(error.message()),
                    None => self.trouble = Some(error.message()),
                }
                return vec![];
            }
        };
        let (reuse, approved) = (answer["reuse"] == true, answer["approved"] == true);
        let id = answer["id"].as_str().filter(|_| reuse || approved);
        let key = match id {
            Some(id) if !name.is_empty() => {
                if self.use_gifs(&name, vec![id.to_owned()]) > 0 {
                    self.over = None;
                    "composer.gifAttached"
                } else {
                    "composer.gifNoSlots"
                }
            }
            _ if reuse => "composer.gifAlreadyApproved",
            _ if approved => "composer.gifAddedToLibrary",
            _ => "composer.gifSubmitted",
        };
        let said = self.say(key);
        match self.gallery_at(place) {
            Some(gallery) => gallery.said = Some(said),
            _ if name.is_empty() => self.said = Some(said),
            _ => self.attached.entry(name).or_default().said = Some(said),
        }
        vec![Step::Keep]
    }

    /// Somebody typed in the window for a poll.
    pub(super) fn typed_poll(&mut self, name: &str, text: String) {
        self.poll_form.trouble = None;
        let option = name
            .strip_prefix("poll-option-")
            .and_then(|at| at.parse::<usize>().ok());
        match option {
            Some(at @ 1..=OPTIONS) => self.poll_form.options[at - 1] = text,
            Some(_) => {}
            None => self.poll_form.question = text,
        }
    }

    fn add_poll(&mut self) {
        if self.is_sending(NEW) {
            return;
        }
        match self.poll_form.poll() {
            Ok(poll) => {
                self.attached.entry(NEW.into()).or_default().poll = Some(poll);
                // It's on the post now. One you close keeps its words.
                self.poll_form = PollForm::default();
                self.over = None;
            }
            Err(key) => self.poll_form.trouble = Some(key),
        }
    }

    /// Looks if a name is being typed. `before` is the text up to the cursor;
    /// a window that can't tell where that is gives nothing.
    pub(super) fn look_for_names(&mut self, name: &str, before: Option<&str>) -> Vec<Step> {
        self.turn += 1;
        let wanted = before
            .and_then(name_at_end)
            .filter(|_| self.server().has("GET /api/search"));
        let Some(wanted) = wanted else {
            self.mention = None;
            return vec![];
        };
        let names = self.mention.take().filter(|mention| mention.name == name);
        self.mention = Some(Mention {
            name: name.to_owned(),
            wanted: wanted.to_owned(),
            names: names.map(|mention| mention.names).unwrap_or_default(),
            at: 0,
        });
        // Whoever types on is asked about once, not for every letter.
        vec![Step::Ask(Ask::Pause(self.turn))]
    }

    pub(super) fn after_pause(&mut self, turn: u64) -> Vec<Step> {
        let wanted = self.mention.as_ref().filter(|_| turn == self.turn);
        let ask = wanted.map(|mention| Ask::Names {
            turn,
            wanted: mention.wanted.clone(),
        });
        ask.into_iter().map(Step::Ask).collect()
    }

    /// No answer just means no list; typing goes on.
    pub(super) fn receive_names(&mut self, turn: u64, answer: Result<Answer, ForumError>) {
        if turn != self.turn {
            return;
        }
        let users = match answer {
            Ok(Answer::Names(users)) => users,
            _ => vec![],
        };
        if let Some(mention) = &mut self.mention {
            mention.names = best_names(&users, &mention.wanted);
            mention.at = 0;
        }
    }

    /// Names are shown, so the arrows, enter, tab and escape are for them.
    pub fn is_suggesting(&self) -> bool {
        self.mention
            .as_ref()
            .is_some_and(|mention| !mention.names.is_empty())
    }

    pub(super) fn mention_key(&mut self, key: &str) -> Vec<Step> {
        if key == "escape" {
            self.mention = None;
        }
        let Some(mention) = self
            .mention
            .as_mut()
            .filter(|mention| !mention.names.is_empty())
        else {
            return vec![];
        };
        let count = mention.names.len();
        match key {
            "down" => mention.at = (mention.at + 1) % count,
            "up" => mention.at = (mention.at + count - 1) % count,
            "enter" | "tab" => {
                let steps = mention_step(&mention.name, &mention.names[mention.at]);
                self.mention = None;
                return steps;
            }
            _ => self.mention = None,
        }
        vec![]
    }

    /// The line a post starts with, for whoever isn't there yet: spoilers stay covered.
    fn share_title(&mut self, id: i64) -> Option<String> {
        let body = self
            .copies(id)
            .find_map(|post| post["body"].as_str().map(str::to_owned))?;
        let masked = mask_spoilers(&body);
        let first = masked.lines().map(str::trim).find(|line| !line.is_empty());
        Some(masked_excerpt(first.unwrap_or_default(), TITLE))
    }

    /// Only what everybody can open. The team sees posts others can't.
    pub(super) fn can_share(&self, post: &Value) -> bool {
        post["visibility"] == "public"
            && !post["parent"].is_object()
            && post["publicLevel"].as_i64().unwrap_or_default() <= 0
            && !self.me.as_ref().is_some_and(is_staff)
    }

    fn share(&mut self, id: i64, window: &Window) -> Vec<Step> {
        if !window.shares {
            self.mastodon = self.kept.mastodon.clone().unwrap_or_default();
            self.mastodon_wrong = false;
            self.over = Some(Over::Share(id));
            return vec![];
        }
        let title = self.share_title(id).unwrap_or_default();
        let address = self.origin.join(&format!("/posts/{id}")).ok();
        address
            .map(|address| Step::Share { title, address })
            .into_iter()
            .collect()
    }

    fn share_on(&mut self, service: &str) -> Vec<Step> {
        let Some(Over::Share(id)) = self.over else {
            return vec![];
        };
        let title = self.share_title(id).unwrap_or_default();
        let Ok(address) = self.origin.join(&format!("/posts/{id}")) else {
            return vec![];
        };
        let address = address.as_str();
        let text = if title.is_empty() {
            address.to_owned()
        } else {
            format!("{title} {address}")
        };
        let mastodon = self
            .kept
            .mastodon
            .as_ref()
            .map(|host| format!("https://{host}/share"));
        let (site, query) = match (service, mastodon) {
            ("X", _) => (
                "https://x.com/intent/tweet".to_owned(),
                vec![("text", &*title), ("url", address)],
            ),
            ("Bluesky", _) => (
                "https://bsky.app/intent/compose".to_owned(),
                vec![("text", &*text)],
            ),
            ("Reddit", _) => (
                "https://www.reddit.com/submit".to_owned(),
                vec![("url", address), ("title", &*title)],
            ),
            ("Mastodon", Some(site)) => (site, vec![("text", &*text)]),
            _ => return vec![],
        };
        let url = Url::parse_with_params(&site, query).ok();
        self.over = None;
        url.map(Step::Browse).into_iter().collect()
    }

    /// Puts what somebody said on top of your reply, or only this part of it.
    pub(super) fn quote(&mut self, id: i64, part: Option<&str>) -> Vec<Step> {
        let post = self
            .copies(id)
            .find(|post| post["body"].is_string())
            .cloned();
        let Some(post) = post else { return vec![] };
        let name = post["author"]["username"].as_str().map(str::to_owned);
        let name = name.unwrap_or_else(|| self.say("glance.aMember"));
        let said = match part {
            Some(part) => part.split_whitespace().collect::<Vec<_>>().join(" "),
            None => one_line(post["body"].as_str().unwrap_or_default()),
        };
        let line = format!("> @{}: {}\n", one_line(&name), masked_excerpt(&said, QUOTE));
        let Some(page) = self.posts().next() else {
            return vec![];
        };
        let place = format!("{REPLY}{}", page.answering.unwrap_or(page.id));
        if self.is_sending(&place) {
            return vec![];
        }
        let text = format!("{line}{}", self.draft(&place));
        if let Some(kept) = self.place_mut() {
            kept.drafts.insert(place.clone(), text);
        }
        let wrote = self.wrote(&place);
        super::write_steps(place).into_iter().chain(wrote).collect()
    }

    /// What the screen shows of all this for one text box; null where nothing can be added.
    pub(super) fn show_attached(&self, name: &str) -> Value {
        if !Self::takes_pictures(name) {
            return Value::Null;
        }
        let attached = self.attached.get(name);
        let pictures: Vec<Value> = attached
            .iter()
            .flat_map(|attached| &attached.pictures)
            .map(|picture| json!({ "src": picture.address, "name": picture.name }))
            .collect();
        let gifs: Vec<Value> = attached
            .iter()
            .flat_map(|attached| &attached.gifs)
            .map(|id| json!({ "src": format!("/api/gifs/{id}"), "id": id }))
            .collect();
        let max = crate::compose::MOST_PICTURES.to_string();
        let server = self.server();
        json!({
            "pictures": pictures,
            "gifs": gifs,
            "poll": attached.and_then(|attached| attached.poll.as_ref()),
            "preparing": attached.is_some_and(|attached| attached.preparing > 0),
            "trouble": attached.and_then(|attached| attached.trouble.as_deref()),
            "said": attached.and_then(|attached| attached.said.as_deref()),
            "free": self.free(name) > 0,
            "note": self.words.fill("composer.imageNote", &[("max", &max)]),
            "gallery": server.has("GET /api/gifs"),
            "polls": name == NEW && server.has("POST /api/posts/{post}/poll"),
        })
    }

    pub(super) fn show_names(&self, name: &str) -> Value {
        let mention = self.mention.as_ref().filter(|mention| mention.name == name);
        let names = mention.iter().flat_map(|mention| {
            let names = mention.names.iter().enumerate();
            names.map(|(at, name)| json!({ "name": name, "here": at == mention.at }))
        });
        names.collect()
    }

    /// The windows on top: at most one of them is there.
    pub(super) fn show_over(&self) -> [(&'static str, Value); 3] {
        let (mut poll, mut gallery, mut share) = (Value::Null, Value::Null, Value::Null);
        match &self.over {
            Some(Over::Poll) => {
                poll = self.poll_form.view();
                poll["deadline"] = json!(self
                    .server()
                    .takes("POST /api/posts/{post}/poll", "closesIn"));
            }
            Some(Over::Gallery(open)) => {
                let origin = self.origin.origin().ascii_serialization();
                let place = self.kept.place(&origin);
                gallery = open.view(place.map_or(&[], |place| &place.gifs));
                gallery["said"] = json!(open.said);
            }
            Some(Over::Share(id)) => {
                let on = |service: &str| self.words.fill("share.on", &[("service", service)]);
                let mut all = vec!["X", "Bluesky", "Reddit"];
                all.extend(self.kept.mastodon.as_ref().map(|_| "Mastodon"));
                let all: Vec<Value> = all
                    .into_iter()
                    .map(|name| json!({ "name": name, "label": on(name) }))
                    .collect();
                share = json!({ "id": id, "services": all, "mastodon": self.mastodon, "wrong": self.mastodon_wrong });
            }
            _ => {}
        }
        [("pollForm", poll), ("gallery", gallery), ("sharing", share)]
    }

    /// The poll of a new post is there, or isn't.
    pub(super) fn poll_sent(&mut self, post: i64, held: bool, worked: bool) -> Vec<Step> {
        let key = match (held, worked) {
            (true, _) => "composer.postHeld",
            (false, true) => "composer.postLive",
            (false, false) => "composer.postLivePollFailed",
        };
        self.said = Some(self.say(key));
        if held {
            return vec![];
        }
        // The list and the open post may have come without it.
        let mut steps = vec![Step::Ask(Ask::Posts(self.feed.reload()))];
        if self.page(post).is_some() {
            steps.push(Step::Ask(Ask::Thread(post)));
        }
        steps
    }
}

/// The window writes the name over what's typed of it: only it knows the cursor.
fn mention_step(place: &str, name: &str) -> Vec<Step> {
    let is_name = !name.is_empty()
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_');
    let step = is_name.then(|| Step::Format {
        name: place.to_owned(),
        kind: format!("@{name}"),
    });
    step.into_iter().collect()
}

/// Somebody's Mastodon server as they typed it, tidied up. None: it can't be one.
fn mastodon_host(typed: &str) -> Option<String> {
    let typed = typed.trim().to_lowercase();
    let host = typed
        .strip_prefix("https://")
        .or(typed.strip_prefix("http://"));
    let host = host.unwrap_or(&typed).trim_end_matches('/');
    let name = host.split_once(':').map_or(host, |(name, _)| name);
    let is_part = |part: &str| {
        let ends = |letter: Option<&u8>| letter.is_some_and(u8::is_ascii_alphanumeric);
        let bytes = part.as_bytes();
        bytes.len() <= 63
            && ends(bytes.first())
            && ends(bytes.last())
            && bytes
                .iter()
                .all(|byte| byte.is_ascii_alphanumeric() || *byte == b'-')
    };
    let parts: Vec<&str> = name.split('.').collect();
    let last = parts.last()?;
    let is_name = parts.len() > 1
        && name.len() <= LONGEST_HOST
        && parts.iter().all(|part| is_part(part))
        && last.len() > 1
        && last.bytes().all(|byte| byte.is_ascii_lowercase());
    // A port like 443 or 0 changes what the address means.
    let url = Url::parse(&format!("https://{host}"))
        .ok()
        .filter(|_| is_name)?;
    let port = url
        .port()
        .map(|port| format!(":{port}"))
        .unwrap_or_default();
    let same =
        url.host_str() == Some(name) && url.port() != Some(0) && format!("{name}{port}") == host;
    same.then(|| host.to_owned())
}

#[cfg(test)]
mod tests {
    use super::super::tests::{act, app, member, open, post, with_posts, WINDOW};
    use super::super::{Kept, Place};
    use super::*;
    use crate::picture::tests::drawn;

    fn png(size: u32) -> Vec<u8> {
        drawn(size, 4, image::ImageFormat::Png)
    }

    /// Everything the app wants made ready is.
    fn ready(app: &mut App, steps: &[Step]) {
        for step in steps {
            let Step::Ask(ask @ Ask::Prepare { file, .. }) = step else {
                panic!("{step:?}");
            };
            let picture = file.cleaned().expect("a picture");
            app.receive(ask, Ok(Answer::Prepared(picture)));
        }
    }

    fn sent(app: &mut App, name: &str) -> (Ask, String, usize, Vec<String>) {
        let steps = act(app, "send", json!([name]));
        let [Step::Keep, Step::Ask(ask)] = &steps[..] else {
            panic!("{steps:?}");
        };
        let Ask::Change(Change::Write {
            key,
            pictures,
            gifs,
            ..
        }) = ask
        else {
            panic!("{ask:?}");
        };
        (ask.clone(), key.clone(), pictures.len(), gifs.clone())
    }

    fn attached(app: &App) -> Value {
        app.view(&WINDOW)["writing"]["attached"].clone()
    }

    #[test]
    fn three_pictures_go_along_and_the_rest_stays_home() {
        let mut app = with_posts(&[5]);
        assert_eq!(
            app.attach("new", vec![("a.png".into(), png(1))]),
            [],
            "a guest"
        );
        member(&mut app);
        act(&mut app, "startPost", json!([]));
        assert_eq!(app.attach("edit-5", vec![("a.png".into(), png(1))]), []);
        let steps = app.attach(
            "new",
            vec![("a.txt".into(), b"hi".to_vec()), ("a.png".into(), png(1))],
        );
        assert!(attached(&app)["trouble"]
            .as_str()
            .is_some_and(|why| why.contains("a.txt")));
        act(&mut app, "typed", json!(["new", "soup"]));
        assert_eq!(act(&mut app, "send", json!(["new"])), [], "not ready yet");
        ready(&mut app, &steps);
        let (ask, key, count, _) = sent(&mut app, "new");
        assert_eq!(count, 1);
        assert_eq!(
            app.attach("new", vec![("b.png".into(), png(2))]),
            [],
            "on its way"
        );
        act(&mut app, "dropPicture", json!(["new", 0]));
        app.receive(&ask, Err(ForumError::Network("gone".into())));
        assert_eq!(attached(&app)["pictures"].as_array().map(Vec::len), Some(1));
        let (_, again, ..) = sent(&mut app, "new");
        assert_eq!(key, again, "the same post");
        app.receive(&ask, Err(ForumError::Network("gone".into())));

        let more = (2..5)
            .map(|size| (format!("{size}.png"), png(size)))
            .collect();
        let steps = app.attach("new", more);
        assert_eq!(steps.len(), 2);
        ready(&mut app, &steps);
        let view = attached(&app);
        assert!(view["trouble"]
            .as_str()
            .is_some_and(|why| why.contains("4.png")));
        assert_eq!(view["free"], false);
        assert_eq!(act(&mut app, "pickPictures", json!(["new"])), []);
        let address = view["pictures"][2]["src"]
            .as_str()
            .unwrap_or_default()
            .to_owned();
        assert_eq!(
            app.own_picture(&address).map(|picture| picture.name),
            Some("3.png".into())
        );
        act(&mut app, "dropPicture", json!(["new", 2]));
        assert!(app.own_picture(&address).is_none());
        assert_eq!(
            act(&mut app, "pickPictures", json!(["new"])),
            [Step::Pick("new".into())]
        );
        let (ask, other, count, _) = sent(&mut app, "new");
        assert!(count == 2 && other != key, "another post");
        app.receive(&ask, Ok(Answer::Changed(json!({ "id": 9 }))));
        act(&mut app, "startPost", json!([]));
        assert_eq!(attached(&app)["pictures"], json!([]));
    }

    #[test]
    fn a_post_thats_still_arriving_stays_the_same_post() {
        let mut app = with_posts(&[5]);
        member(&mut app);
        act(&mut app, "startPost", json!([]));
        act(&mut app, "typed", json!(["new", "soup"]));
        let (ask, first, ..) = sent(&mut app, "new");
        let not_yet = "this post is still processing. try again in a moment.";
        app.receive(&ask, Err(ForumError::Http(409, not_yet.into())));
        let (ask, second, ..) = sent(&mut app, "new");
        assert_eq!(first, second);
        let other = "Idempotency-Key was already used for a different submission.";
        app.receive(&ask, Err(ForumError::Http(409, other.into())));
        let (_, third, ..) = sent(&mut app, "new");
        assert_ne!(first, third);
    }

    #[test]
    fn gifs_come_from_the_gallery() {
        let mut app = with_posts(&[5]);
        member(&mut app);
        act(&mut app, "startPost", json!([]));
        assert_eq!(
            act(&mut app, "openGallery", json!(["new"])),
            [Step::Ask(Ask::Gallery)]
        );
        let gifs =
            ["a", "b", "c", "d"].map(|id| json!({ "id": id, "url": format!("/api/gifs/{id}") }));
        app.receive(&Ask::Gallery, Ok(Answer::Gallery(gifs.to_vec())));
        for id in ["a", "b", "b", "c", "d", "nope"] {
            act(&mut app, "pickGif", json!([id]));
        }
        let gallery = app.view(&WINDOW)["gallery"].clone();
        let picked = gallery["rest"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|gif| gif["picked"] == true);
        assert_eq!(picked.count(), 3);
        act(&mut app, "pickGif", json!(["b"]));
        assert!(app.view(&WINDOW)["gallery"]["trouble"].is_string());
        assert_eq!(
            act(&mut app, "insertGifs", json!([])),
            [Step::Focus("new".into()), Step::Keep]
        );
        assert!(app.view(&WINDOW)["gallery"].is_null());
        act(&mut app, "typed", json!(["new", "soup"]));
        act(&mut app, "dropGif", json!(["new", "a"]));
        let (.., gifs) = sent(&mut app, "new");
        assert_eq!(gifs, ["c", "d"]);
        app.leave(None);
        assert!(app.attached.is_empty(), "it was theirs");
    }

    #[test]
    fn your_own_gif_waits_for_the_team() {
        let mut app = with_posts(&[5]);
        member(&mut app);
        act(&mut app, "startPost", json!([]));
        let give = |app: &mut App, answer| {
            act(app, "openGallery", json!(["new"]));
            let place = app.picture_place().expect("the gallery");
            assert_eq!(
                act(app, "addToGallery", json!([])),
                [Step::Pick(place.clone())]
            );
            let steps = app.attach(&place, vec![("a.png".into(), png(1))]);
            let [Step::Ask(ask @ Ask::Prepare { file, .. })] = &steps[..] else {
                panic!("{steps:?}");
            };
            assert_eq!(
                app.attach(&place, vec![("b.png".into(), png(2))]),
                [],
                "one at a time"
            );
            let picture = file.cleaned().expect("a picture");
            let steps = app.receive(ask, Ok(Answer::Prepared(picture)));
            let [Step::Ask(ask)] = &steps[..] else {
                panic!("{steps:?}");
            };
            app.receive(ask, Ok(Answer::Changed(answer)));
        };
        give(&mut app, json!({ "id": "x", "approved": false }));
        let gallery = app.view(&WINDOW)["gallery"].clone();
        assert!(gallery["said"].is_string() && gallery["sending"] == false);
        give(&mut app, json!({ "id": "x", "approved": true }));
        assert!(app.view(&WINDOW)["gallery"].is_null());
        assert_eq!(attached(&app)["gifs"][0]["id"], "x");
    }

    #[test]
    fn a_closed_gallery_has_nothing_to_do_with_the_next() {
        let mut app = with_posts(&[5]);
        member(&mut app);
        act(&mut app, "startPost", json!([]));
        act(&mut app, "openGallery", json!(["new"]));
        let old = app.picture_place().expect("the gallery");
        let steps = app.attach(&old, vec![("a.png".into(), png(1))]);
        act(&mut app, "openGallery", json!(["reply-5"]));
        let [Step::Ask(ask @ Ask::Prepare { file, .. })] = &steps[..] else {
            panic!("{steps:?}");
        };
        let picture = file.cleaned().expect("a picture");
        let steps = app.receive(ask, Ok(Answer::Prepared(picture.clone())));
        assert_eq!(steps, [], "it stays on this device");
        assert_eq!(app.attach(&old, vec![("b.png".into(), png(2))]), []);
        let give = Ask::Change(Change::Give {
            place: old,
            picture,
        });
        let answer = json!({ "id": "x", "approved": true });
        app.receive(&give, Ok(Answer::Changed(answer)));
        assert!(!app.view(&WINDOW)["gallery"].is_null(), "still open");
        let gifs = app.attached.values().map(|attached| attached.gifs.len());
        assert_eq!(gifs.sum::<usize>(), 0);
    }

    #[test]
    fn a_session_that_ends_takes_the_waiting_along() {
        let mut app = with_posts(&[5]);
        member(&mut app);
        act(&mut app, "startPost", json!([]));
        app.attach("new", vec![("a.png".into(), png(1))]);
        app.leave(Some("sign in again".into()));
        member(&mut app);
        act(&mut app, "startPost", json!([]));
        assert_eq!(attached(&app)["preparing"], false);
    }

    #[test]
    fn a_poll_follows_its_post() {
        let mut app = with_posts(&[5]);
        member(&mut app);
        for (answer, works, said) in [
            (json!({ "id": 9 }), true, "composer.postLive"),
            (json!({ "id": 9 }), false, "composer.postLivePollFailed"),
            (json!({ "id": 9, "held": true }), false, "composer.postHeld"),
        ] {
            act(&mut app, "startPost", json!([]));
            act(&mut app, "typed", json!(["new", "soup"]));
            act(&mut app, "openPoll", json!([]));
            act(&mut app, "typed", json!(["poll-question", "soup?"]));
            act(&mut app, "typed", json!(["poll-option-1", "yes"]));
            act(&mut app, "addPoll", json!([]));
            assert_eq!(
                app.view(&WINDOW)["pollForm"]["trouble"],
                "composer.pollInvalid"
            );
            act(&mut app, "typed", json!(["poll-option-4", "no"]));
            act(&mut app, "typed", json!(["poll-option-9", "what"]));
            act(&mut app, "pollCloses", json!([3600]));
            act(&mut app, "addPoll", json!([]));
            assert_eq!(attached(&app)["poll"]["options"], json!(["yes", "no"]));
            let (ask, ..) = sent(&mut app, "new");
            let steps = app.receive(&ask, Ok(Answer::Changed(answer)));
            let poll = steps.iter().find_map(|step| match step {
                Step::Ask(ask @ Ask::Change(Change::Poll { post: 9, .. })) => Some(ask),
                _ => None,
            });
            let answer = if works {
                Ok(Answer::Changed(json!({})))
            } else {
                Err(ForumError::Network("gone".into()))
            };
            app.receive(poll.expect("a poll"), answer);
            assert_eq!(app.view(&WINDOW)["said"], app.say(said).as_str());
        }
    }

    #[test]
    fn names_come_up_after_a_moment_and_only_for_the_last_letter() {
        let mut app = with_posts(&[5]);
        member(&mut app);
        act(&mut app, "startPost", json!([]));
        let typed = |app: &mut App, text: &str| act(app, "typed", json!(["new", text, text]));
        assert_eq!(typed(&mut app, "hi"), []);
        let first = typed(&mut app, "hi @m");
        let second = typed(&mut app, "hi @mo");
        let ([Step::Ask(first)], [Step::Ask(second)]) = (&first[..], &second[..]) else {
            panic!("{first:?} {second:?}");
        };
        assert_eq!(app.receive(first, Ok(Answer::Paused)), []);
        let steps = app.receive(second, Ok(Answer::Paused));
        let [Step::Ask(ask @ Ask::Names { wanted, .. })] = &steps[..] else {
            panic!("{steps:?}");
        };
        assert_eq!(wanted, "mo");
        let users = ["Moss", "mole"]
            .map(|name| json!({ "username": name }))
            .to_vec();
        app.receive(ask, Ok(Answer::Names(users.clone())));
        assert!(app.is_suggesting());
        assert_eq!(
            app.view(&WINDOW)["writing"]["names"][0],
            json!({ "name": "mole", "here": true })
        );
        act(&mut app, "mentionKey", json!(["up"]));
        let picked = Step::Format {
            name: "new".into(),
            kind: "@Moss".into(),
        };
        assert_eq!(
            act(&mut app, "mentionKey", json!(["enter"])),
            std::slice::from_ref(&picked)
        );
        assert!(!app.is_suggesting());
        app.receive(ask, Ok(Answer::Names(users)));
        assert!(!app.is_suggesting(), "too late");
        assert_eq!(act(&mut app, "mention", json!(["new", "Moss"])), [picked]);
        assert_eq!(act(&mut app, "mention", json!(["new", "Moss](x)"])), []);
    }

    #[test]
    fn a_quote_goes_on_top_of_your_reply() {
        let mut app = app();
        let mut said = post(5, &[8]);
        said["body"] = json!("soup is\n||a drink||");
        said["author"] = json!({ "username": "Moss" });
        open(&mut app, "/posts/5", said);
        member(&mut app);
        act(&mut app, "typed", json!(["reply-5", "no"]));
        act(&mut app, "openMenu", json!([5]));
        assert_eq!(app.view(&WINDOW)["held"]["quotes"], true);
        let steps = act(&mut app, "quote", json!([5]));
        assert_eq!(steps.last(), Some(&Step::Focus("reply-5".into())));
        let text = app.draft("reply-5").to_owned();
        assert!(
            text.starts_with("> @Moss: soup is ") && text.ends_with("\nno"),
            "{text}"
        );
        assert!(!text.contains("drink"), "still a secret");
    }

    #[test]
    fn what_everybody_can_see_can_be_shared() {
        let mut app = app();
        let mut said = post(5, &[]);
        said["body"] = json!("\n# soup & bread\nmore");
        said["visibility"] = json!("public");
        open(&mut app, "/posts/5", said);
        assert_eq!(app.view(&WINDOW)["thread"]["share"], true);
        let phone = Window {
            shares: true,
            ..WINDOW
        };
        let steps = app.act("share", &[json!(5)], &phone);
        assert!(
            matches!(&steps[..], [Step::Share { title, address }] if title.contains("soup") && address.path() == "/posts/5")
        );

        act(&mut app, "share", json!([5]));
        assert_eq!(act(&mut app, "shareOn", json!(["Mastodon"])), [], "where?");
        act(&mut app, "typed", json!(["mastodon", "nope"]));
        act(&mut app, "saveMastodon", json!([]));
        assert_eq!(app.view(&WINDOW)["sharing"]["wrong"], true);
        act(
            &mut app,
            "typed",
            json!(["mastodon", " https://Moss.example/ "]),
        );
        assert_eq!(act(&mut app, "saveMastodon", json!([])), [Step::Keep]);
        let steps = act(&mut app, "shareOn", json!(["Mastodon"]));
        let [Step::Browse(url)] = &steps[..] else {
            panic!("{steps:?}");
        };
        assert_eq!(
            (url.host_str(), url.path()),
            (Some("moss.example"), "/share")
        );
        let text = url.query_pairs().next().map(|(_, text)| text.into_owned());
        assert!(
            text.is_some_and(|text| text.contains("soup & bread") && text.ends_with("/posts/5"))
        );
        assert!(app.view(&WINDOW)["sharing"].is_null());
    }

    #[test]
    fn a_mastodon_server_is_a_name_and_nothing_else() {
        for (typed, host) in [
            ("mastodon.social", Some("mastodon.social")),
            ("http://moss.example:8443/", Some("moss.example:8443")),
            ("me@moss.example", None),
            ("moss.example/evil", None),
            ("moss.example?x", None),
            ("127.0.0.1", None),
            ("localhost", None),
            ("-moss.example", None),
            ("", None),
        ] {
            assert_eq!(mastodon_host(typed).as_deref(), host, "{typed}");
        }
    }

    #[test]
    fn an_old_file_still_opens() {
        let kept: Kept = serde_json::from_value(json!({ "places": [] })).expect("as before");
        assert_eq!(kept.mastodon, None);
        assert_eq!(Place::default().gifs, Vec::<String>::new());
    }
}
