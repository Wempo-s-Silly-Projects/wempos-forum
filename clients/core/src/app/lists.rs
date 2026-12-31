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

//! The app's side of finding things: the lists besides the boards
//! (`crate::lists`), what somebody looked for lately, and folders for saved
//! posts.

use serde_json::{json, Value};

use super::extras::Over;
use super::{Answer, App, Ask, Asking, Page, Room, Step, Window};
use crate::error::ForumError;
use crate::feed::{Own, Status};
use crate::lists::{is_tag, Kind, List, ListRequest, LEGAL};
use crate::markup::Markup;
use crate::member::Change;
use crate::more::is_slug;
use crate::search::Search;
use crate::text::{read, Reading};
use crate::thread::id_of;

const MOST_SEARCHES: usize = 8;
const SEARCH_MOST: usize = 100;
const NAME_MOST: usize = 40;
/// The menu with the last searches.
const RECENT: &str = "recent";
/// Posts count from 1 and notes on a profile below zero, so up here it's free
/// for the pages with only text. A screen can still count this far exactly.
const TEXT_PAGES: i64 = 1 << 50;

fn text_id(page: &List) -> i64 {
    TEXT_PAGES + i64::try_from(page.turn).unwrap_or_default()
}

/// A folder while it gets a name.
#[derive(Default)]
pub(super) struct Naming {
    /// None: it's a new one.
    folder: Option<i64>,
    name: String,
    busy: bool,
    trouble: Option<String>,
}

fn is_folder_name(name: &str) -> bool {
    (1..=NAME_MOST).contains(&name.chars().count()) && !name.chars().any(char::is_control)
}

/// What runs this, when the forum doesn't say.
const SOURCE: &str = "https://github.com/Wempo-s-Silly-Projects/wempos-forum";

impl App {
    // ---- What somebody looked for

    fn searches(&self) -> &[String] {
        let place = self.kept.place(&self.origin.origin().ascii_serialization());
        place
            .filter(|_| self.me.is_some())
            .map_or(&[], |place| &place.searches)
    }

    /// Only a member's searches are kept, and only on this device.
    fn remember_search(&mut self, words: &str) -> Vec<Step> {
        let words = words.trim().to_owned();
        let fits = (1..=SEARCH_MOST).contains(&words.chars().count());
        if self.me.is_none() || !fits {
            return vec![];
        }
        let Some(place) = self.place_mut() else {
            return vec![];
        };
        let small = words.to_lowercase();
        place.searches.retain(|other| other.to_lowercase() != small);
        place.searches.insert(0, words);
        place.searches.truncate(MOST_SEARCHES);
        vec![Step::Keep]
    }

    /// Puts the cursor in the search box, with the last searches under it.
    pub(super) fn go_find(&mut self) -> Vec<Step> {
        let any = self.wanted.is_empty() && !self.searches().is_empty();
        self.menu = any.then(|| RECENT.to_owned());
        vec![Step::Focus("search".into())]
    }

    /// Looks for what's in the search box.
    pub(super) fn find(&mut self) -> Vec<Step> {
        let words = self.wanted.clone();
        let mut steps = self.remember_search(&words);
        steps.extend(self.follow(&self.search_address()));
        steps
    }

    // ---- The lists

    fn list_kind(path: &str) -> Option<(Kind, &str)> {
        let kind = match path {
            "/tags" => Kind::Tags,
            "/leaderboard" => Kind::Leaders,
            "/top" => Kind::Top,
            "/filter" => Kind::Filter,
            "/users" => Kind::Members,
            "/rules" => Kind::Rules,
            "/about" => Kind::About,
            _ => {
                let legal = path.strip_prefix('/').filter(|page| {
                    let mut known = LEGAL.iter();
                    known.any(|(name, _)| name == page)
                });
                if let Some(page) = legal {
                    return Some((Kind::Legal, page));
                }
                let slug = path.strip_prefix("/pub/").filter(|slug| is_slug(slug));
                if let Some(slug) = slug {
                    return Some((Kind::Published, slug));
                }
                let slug = path.strip_prefix("/tag/").filter(|slug| is_tag(slug))?;
                return Some((Kind::Tag, slug));
            }
        };
        Some((kind, ""))
    }

    /// Whether this forum has the list with this address.
    pub(super) fn has_list(&self, path: &str) -> bool {
        let Some((kind, _)) = Self::list_kind(path) else {
            return false;
        };
        let (address, module) = match kind {
            Kind::Tags => ("GET /api/tags", None),
            Kind::Tag => ("GET /api/tags/{tag}/posts", None),
            Kind::Leaders => ("GET /api/leaderboard", None),
            Kind::Top => ("GET /api/top-lists", Some("top-lists")),
            Kind::Filter => ("GET /api/list-filter", Some("list-filter")),
            Kind::Members => ("GET /api/user-directory", Some("user-directory")),
            Kind::Rules => ("GET /api/rules", None),
            Kind::About if !self.site.is_on("about") => return false,
            Kind::About => ("GET /api/about", None),
            Kind::Published => ("GET /api/published-pages/{page}", Some("page-publishing")),
            // No version says it has these: a forum without them answers 404,
            // and then the website shows the page.
            Kind::Legal => return true,
        };
        self.server().has(address) && module.is_none_or(|module| self.site.opted_in(module))
    }

    /// Opens the list at this address. None: this forum has none there.
    pub(super) fn open_list(
        &mut self,
        path: &str,
        asked: impl Fn(&str) -> String,
    ) -> Option<Vec<Step>> {
        let (kind, slug) = Self::list_kind(path).filter(|_| self.has_list(path))?;
        let wanted = match kind {
            Kind::Filter => asked("q"),
            Kind::Members => asked("name"),
            _ => slug.to_owned(),
        };
        self.searches += 1;
        let mut page = List::new(kind, &wanted, asked, self.searches);
        page.has_points = self.site.opted_in("discourse-gamification")
            && self.server().takes("GET /api/leaderboard", "period");
        let request = page.start();
        // Another order or period is the same page; another text isn't.
        let is_same = |page: &Page| {
            matches!(page, Page::List(page) if page.kind == kind
                && (!kind.is_text() || page.wanted == wanted))
        };
        self.pages.retain(|page| !is_same(page));
        self.pages.push(Page::List(Box::new(page)));
        let read = self.reading_place(Room::Phone);
        Some(vec![
            Step::Top(read.unwrap_or_else(|| self.list_place(Room::Phone))),
            Step::Ask(Ask::List(request)),
        ])
    }

    fn open_lists(&mut self) -> impl Iterator<Item = &mut List> {
        self.pages.iter_mut().rev().filter_map(|page| match page {
            Page::List(page) => Some(&mut **page),
            _ => None,
        })
    }

    /// The one with things to pick from, also while the rules are open.
    fn list_beside(&mut self) -> Option<&mut List> {
        self.open_lists().find(|page| !page.kind.is_text())
    }

    pub(super) fn receive_list(
        &mut self,
        request: &ListRequest,
        answer: Result<Answer, ForumError>,
    ) -> Vec<Step> {
        let mut answer = answer.and_then(|answer| match answer {
            Answer::List(found) if found.is_object() => Ok(found),
            _ => Err(ForumError::Json("not a list".into())),
        });
        let has_hashtags = self.site.opted_in("hashtags");
        let page = self.open_lists().find(|page| page.turn == request.turn);
        let Some(page) = page else { return vec![] };
        let is_missing = matches!(answer, Err(ForumError::Http(404, _)));
        if page.kind == Kind::Legal && is_missing {
            let (address, turn) = (page.address(), page.turn);
            let is_it = |page: &Page| matches!(page, Page::List(page) if page.turn == turn);
            self.pages.retain(|page| !is_it(page));
            let address = self.origin.join(&address).ok();
            return address.map(Step::Browse).into_iter().collect();
        }
        if page.kind == Kind::Tag && is_missing && has_hashtags {
            // A word nobody made a tag of is only an empty page.
            let label = format!("#{}", page.wanted);
            answer = Ok(json!({ "tag": { "label": label }, "threads": [] }));
        }
        if let Some(trouble) = page.receive(request, answer) {
            self.trouble = Some(trouble);
        }
        vec![]
    }

    /// The rules and the other pages with something to read.
    fn show_text(&self, page: &List, window: &Window) -> Value {
        let words = &self.words;
        let board_name = |slug: &str| crate::card::board_label(slug, words);
        page.text_page(words, |body| {
            let reading = Reading {
                hashtags: self.site.opted_in("hashtags"),
                board: Some(&board_name),
                opened: self.spoilers.get(&text_id(page)).map_or(&[], Vec::as_slice),
                markup: Markup::of(&self.site),
                words: Some(words),
                pressed: self.pressed.get(&text_id(page)),
                copied: self.copied_code.as_deref(),
                paper: Some(self.paper(window)),
                ..Reading::default()
            };
            read(body, reading)
        })
    }

    // ---- Folders for saved posts

    fn has_folders(&self) -> bool {
        self.me.is_some() && self.server().has("GET /api/me/bookmark-folders")
    }

    /// The names of the folders, for the list of saved posts.
    pub(super) fn ask_for_folders(&self) -> Option<Step> {
        let wanted = self.feed.own == Some(Own::Saved) && self.has_folders();
        wanted.then_some(Step::Ask(Ask::Folders))
    }

    fn folder_name(&self, folder: i64) -> Option<&str> {
        let found = self.folders.iter().find(|one| id_of(one) == folder)?;
        found["name"].as_str()
    }

    /// What the menu of a post in the list of saved posts can do with it.
    pub(super) fn shelf_of(&self, post: i64) -> Option<&'static str> {
        let is_saved = self.feed.own == Some(Own::Saved)
            && self.me.is_some()
            && self.feed.posts.iter().any(|saved| id_of(saved) == post);
        match self.feed.folder {
            _ if !is_saved => None,
            Some(_) => Some("out"),
            None => (!self.folders.is_empty()).then_some("in"),
        }
    }

    /// What the list of saved posts says when it's empty.
    pub(super) fn nothing_saved(&self) -> &'static str {
        if !self.feed.filter.trim().is_empty() {
            "feed.savedSearchNone"
        } else if self.feed.folder.is_some() {
            "folders.empty"
        } else {
            "feed.bookmarksEmpty"
        }
    }

    fn save_folder(&mut self) -> Vec<Step> {
        let Some(Over::Folder(naming)) = &mut self.over else {
            return vec![];
        };
        let name = naming.name.trim().to_owned();
        if naming.busy || !is_folder_name(&name) {
            return vec![];
        }
        (naming.busy, naming.trouble) = (true, None);
        let folder = naming.folder;
        vec![Step::Ask(Ask::Change(Change::NameFolder { folder, name }))]
    }

    /// The forum's answer to one of these.
    pub(super) fn folder_changed(
        &mut self,
        change: &Change,
        answer: Result<Value, ForumError>,
    ) -> Vec<Step> {
        // Closed in between, or another one is open by now.
        let mut window = match (&mut self.over, change) {
            (Some(Over::Folder(naming)), Change::NameFolder { folder, name })
                if naming.busy && naming.folder == *folder && naming.name.trim() == name =>
            {
                Some(naming)
            }
            _ => None,
        };
        let answer = match answer {
            Ok(answer) => answer,
            Err(error) => {
                let why = Some(error.message());
                match &mut window {
                    Some(naming) => (naming.busy, naming.trouble) = (false, why),
                    None => self.trouble = why,
                }
                return vec![];
            }
        };
        let is_open = window.is_some();
        if is_open {
            self.over = None;
        }
        let (key, name) = match change {
            Change::NameFolder { folder: None, .. } => ("folders.created", None),
            Change::NameFolder { .. } => ("folders.renamed", None),
            Change::DropFolder(_) => ("folders.deleted", None),
            Change::Shelve {
                folder, on: true, ..
            } => ("folders.added", self.folder_name(*folder)),
            _ => ("folders.removed", None),
        };
        self.said = Some(self.words.fill(key, &[("name", name.unwrap_or_default())]));
        if let Change::DropFolder(folder) = change {
            self.folders.retain(|one| id_of(one) != *folder);
        }
        let here = self.feed.own == Some(Own::Saved);
        match change {
            Change::NameFolder { folder: None, .. } if is_open && here => {
                let made = answer["folder"]["id"].as_i64();
                self.open_own(Own::Saved, made)
            }
            Change::DropFolder(folder) if here && self.feed.folder == Some(*folder) => {
                self.open_own(Own::Saved, None)
            }
            Change::NameFolder { .. } | Change::DropFolder(_) => {
                self.ask_for_folders().into_iter().collect()
            }
            Change::Shelve {
                folder,
                post,
                on: false,
            } if self.feed.folder == Some(*folder) => {
                self.feed.posts.retain(|saved| id_of(saved) != *post);
                vec![]
            }
            _ => vec![],
        }
    }

    // ---- The buttons, the boxes and what's shown

    /// The buttons of a list. None: it isn't one of them.
    pub(super) fn act_on_lists(&mut self, name: &str, with: &[Value]) -> Option<Vec<Step>> {
        let first = with.first().unwrap_or(&Value::Null);
        let number = first.as_f64().map(|number| number as i64);
        match (name, first.as_str(), number) {
            ("searchAgain", Some(words), _) => {
                self.wanted = words.to_owned();
                return Some(self.find());
            }
            ("forgetSearches", ..) => {
                if let Some(place) = self.place_mut() {
                    place.searches.clear();
                }
                return Some(vec![Step::Keep, Step::Focus("search".into())]);
            }
            ("closeList", ..) => {
                let is_it = |page: &Page| matches!(page, Page::List(_)) && !page.is_read();
                self.pages.retain(|page| !is_it(page));
            }
            ("findInList", ..) => {
                let address = self.list_beside().map(|page| page.typed_address());
                return Some(address.map_or_else(Vec::new, |address| self.follow(&address)));
            }
            ("newFolder" | "renameFolder", ..) if self.has_folders() => {
                let folder = number.filter(|_| name == "renameFolder");
                let before = folder.and_then(|folder| self.folder_name(folder));
                self.over = Some(Over::Folder(Naming {
                    folder,
                    name: before.unwrap_or_default().to_owned(),
                    ..Naming::default()
                }));
                return Some(vec![Step::Focus("folder".into())]);
            }
            ("saveFolder", ..) => return Some(self.save_folder()),
            ("deleteFolder", _, Some(folder)) => {
                let name = self.folder_name(folder).unwrap_or_default().to_owned();
                self.asking = Some(Asking::DropFolder { folder, name });
            }
            ("openShelf", _, Some(post)) => self.over = Some(Over::Shelf(post)),
            ("shelve", _, Some(folder)) => {
                let Some(Over::Shelf(post)) = self.over else {
                    return Some(vec![]);
                };
                self.over = None;
                let on = true;
                let change = Change::Shelve { folder, post, on };
                return Some(vec![Step::Ask(Ask::Change(change))]);
            }
            ("unshelve", _, Some(post)) => {
                let change = self.feed.folder.map(|folder| Change::Shelve {
                    folder,
                    post,
                    on: false,
                });
                let ask = change.map(|change| Step::Ask(Ask::Change(change)));
                return Some(ask.into_iter().collect());
            }
            _ => return None,
        }
        Some(vec![])
    }

    pub(super) fn typed_in_list(&mut self, name: &str, text: String) {
        match (name, &mut self.over) {
            ("folder", Some(Over::Folder(naming))) => naming.name = text,
            ("in-saved", _) => self.feed.filter = text,
            ("in-list", _) => {
                if let Some(page) = self.list_beside() {
                    page.typed = text;
                }
            }
            _ => {}
        }
    }

    /// The links at the bottom, like public/js/core/shell.js: the owner can
    /// change the first ones, and an empty one is left out. The law wants the
    /// last two on every page.
    fn footer(&self) -> Value {
        let owners = |setting, usual: &'static str| self.site.changed(setting).unwrap_or(usual);
        let source = Some(self.site.fact("source-url")).filter(|url| url.starts_with("https://"));
        let links = [
            ("source", source.unwrap_or(SOURCE)),
            ("terms", owners("tos_url", "/terms")),
            ("privacy", owners("privacy_policy_url", "/privacy")),
            ("faq", owners("faq_url", "")),
            ("copyright", "/copyright"),
            ("takeDown", "/take-it-down"),
        ];
        let links = links
            .into_iter()
            .filter(|(_, href)| !href.trim().is_empty());
        links
            .map(|(name, href)| json!({ "name": name, "href": href.trim() }))
            .collect()
    }

    pub(super) fn show_lists(&self, window: &Window) -> [(&'static str, Value); 7] {
        let mut list = match self.aside(window.room) {
            Some(Page::List(page)) => page.view(&self.words, self.has_list("/users")),
            _ => Value::Null,
        };
        let reader = match self.reading(window.room) {
            Some(Page::List(page)) => {
                let mut reader = page.view(&self.words, false);
                if page.status == Status::Ready {
                    reader["text"] = self.show_text(page, window);
                    reader["text"]["id"] = text_id(page).into();
                }
                reader
            }
            _ => Value::Null,
        };
        // A board has the same color here as among the boards.
        let posts = list.get_mut("posts").and_then(Value::as_array_mut);
        for post in posts.into_iter().flatten() {
            let at = self.boards().position(|(id, ..)| post["board"] == *id);
            post["boardIndex"] = at.unwrap_or_default().into();
        }
        let (mut naming, mut shelf) = (Value::Null, Value::Null);
        match &self.over {
            Some(Over::Folder(open)) => {
                naming = json!({
                    "new": open.folder.is_none(),
                    "text": open.name,
                    "fits": is_folder_name(open.name.trim()),
                    "busy": open.busy,
                    "trouble": open.trouble,
                });
            }
            Some(Over::Shelf(_)) => shelf = self.show_folders(),
            _ => {}
        }
        let search = self.search(window.room);
        // Under an empty box, once somebody goes there.
        let is_there = self.menu.as_deref() == Some(RECENT)
            || search.is_some_and(|search: &Search| search.query.is_empty());
        let recent = Some(self.searches()).filter(|all| !all.is_empty() && self.wanted.is_empty());
        [
            ("listed", list),
            ("reader", reader),
            ("links", self.footer()),
            ("naming", naming),
            ("shelf", shelf),
            (
                "recent",
                json!(recent.map(|all| json!({ "all": all, "open": is_there }))),
            ),
            ("savedList", self.show_saved()),
        ]
    }

    fn show_folders(&self) -> Value {
        let all = self.folders.iter().map(|one| {
            let id = id_of(one);
            json!({ "id": id, "name": one["name"], "picked": self.feed.folder == Some(id), "href": format!("/bookmarks?folder={id}") })
        });
        all.collect()
    }

    /// What stands above the saved posts.
    fn show_saved(&self) -> Value {
        if self.feed.own != Some(Own::Saved) {
            return Value::Null;
        }
        let folder = self.feed.folder;
        let finds = folder.is_none() && !self.feed.posts.is_empty();
        json!({
            "makes": self.has_folders(),
            "folders": self.show_folders(),
            "folder": folder,
            "name": folder.and_then(|folder| self.folder_name(folder)),
            "find": finds.then_some(&self.feed.filter),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{act, app, member as sign_in, post, with_posts, BIG, WINDOW};
    use super::*;
    use crate::feed::FeedPage;
    use crate::site::Site;

    fn forum(on: &str) -> App {
        let mut app = app();
        let page = format!(
            "<meta name=\"app-build\" content=\"5.3XTENDED@1\">\
             <meta name=\"site-modules-off\" content=\"\">\
             <meta name=\"site-modules-on\" content=\"{on}\">"
        );
        app.receive(&Ask::Site, Ok(Answer::Site(Site::read(&page))));
        app
    }

    fn go(app: &mut App, href: &str) -> Vec<Step> {
        act(app, "openLink", json!([href]))
    }

    fn asked_list(steps: &[Step]) -> Ask {
        let list = steps.iter().find_map(|step| match step {
            Step::Ask(ask @ Ask::List(_)) => Some(ask.clone()),
            _ => None,
        });
        list.expect("asks for a list")
    }

    fn saved(id: i64, body: &str) -> Value {
        let mut saved = post(id, &[]);
        saved["body"] = json!(body);
        saved
    }

    fn recent(app: &App) -> Value {
        app.view(&WINDOW)["recent"]["all"].clone()
    }

    fn type_in(app: &mut App, name: &str, text: &str) {
        act(app, "typed", json!([name, text]));
    }

    /// Moss looks at the saved posts, and has two folders.
    fn saver() -> App {
        let mut app = forum("");
        sign_in(&mut app);
        let steps = go(&mut app, "/bookmarks");
        assert!(steps.contains(&Step::Ask(Ask::Folders)));
        let Some(Step::Ask(ask)) = steps.get(1).cloned() else {
            panic!("asks for the posts")
        };
        let posts = vec![saved(1, "cat"), saved(2, "soup")];
        let page = FeedPage {
            posts,
            next_before: None,
        };
        app.receive(&ask, Ok(Answer::Posts(page)));
        let folders = json!([{ "id": 4, "name": "recipes" }, { "id": 5, "name": "later" }]);
        let folders = folders.as_array().cloned().unwrap_or_default();
        app.receive(&Ask::Folders, Ok(Answer::Folders(folders)));
        app
    }

    #[test]
    fn a_list_the_forum_has_switched_off_opens_the_website() {
        let mut app = forum("top-lists");
        for off in ["/filter?q=by:moss", "/users"] {
            assert!(matches!(go(&mut app, off)[..], [Step::Browse(_)]), "{off}");
        }
        let steps = go(&mut app, "/top?period=year");
        let ask = asked_list(&steps);
        assert_eq!(app.view(&WINDOW)["listed"]["status"], "loading");
        let rows = json!([{ "id": 7, "excerpt": "hi", "board": "help", "author": "moss" }]);
        let found = json!({ "rows": rows, "hasMore": true, "page": 0 });
        app.receive(&ask, Ok(Answer::List(found)));
        let view = app.view(&WINDOW);
        assert_eq!(view["listed"]["posts"][0]["id"], 7);
        assert_eq!(view["listed"]["posts"][0]["boardIndex"], 3);
        // Another period takes the place of this one, and a late answer to
        // the first one is thrown away.
        go(&mut app, "/top?period=all");
        app.receive(&ask, Ok(Answer::List(json!({ "rows": [] }))));
        assert_eq!(app.view(&WINDOW)["listed"]["status"], "loading");
        act(&mut app, "back", json!([]));
        assert!(app.view(&WINDOW)["listed"].is_null());
    }

    #[test]
    fn more_of_a_list_comes_below_it() {
        let mut app = forum("");
        let ask = asked_list(&go(&mut app, "/tag/soup"));
        let thread = json!({ "id": 9, "excerpt": "soup?" });
        let found = json!({ "tag": { "label": "soup" }, "threads": [thread], "nextBefore": 9 });
        app.receive(&ask, Ok(Answer::List(found)));
        let ask = asked_list(&act(&mut app, "loadMore", json!([])));
        let down = Err(ForumError::Http(503, "back in a bit".into()));
        app.receive(&ask, down);
        let view = app.view(&WINDOW);
        assert_eq!(view["trouble"], "back in a bit");
        assert_eq!(view["listed"]["posts"][0]["id"], 9, "what was there stays");
    }

    #[test]
    fn a_hashtag_without_a_tag_is_an_empty_page() {
        for (on, status) in [("hashtags", "ready"), ("", "failed")] {
            let mut app = forum(on);
            let ask = asked_list(&go(&mut app, "/tag/nope"));
            app.receive(&ask, Err(ForumError::Http(404, "no such tag".into())));
            assert_eq!(app.view(&WINDOW)["listed"]["status"], status);
        }
    }

    #[test]
    fn a_filter_is_typed_and_pressed() {
        let mut app = forum("list-filter");
        go(&mut app, "/filter");
        type_in(&mut app, "in-list", "solved:no");
        act(&mut app, "findInList", json!([]));
        let view = app.view(&WINDOW);
        assert_eq!(view["listed"]["find"]["text"], "solved:no");
        act(&mut app, "back", json!([]));
        assert!(app.view(&WINDOW)["listed"].is_null(), "one page, not two");
    }

    #[test]
    fn a_members_searches_are_kept_and_a_guests_are_not() {
        let mut app = forum("");
        type_in(&mut app, "search", "soup");
        act(&mut app, "search", json!([]));
        assert!(recent(&app).is_null());
        sign_in(&mut app);
        for text in ["one", "two", " Soup ", "soup", &"x".repeat(101)] {
            type_in(&mut app, "search", text);
            act(&mut app, "search", json!([]));
        }
        assert!(recent(&app).is_null(), "the box has words in it");
        type_in(&mut app, "search", "");
        assert_eq!(recent(&app), json!(["soup", "two", "one"]));
        let steps = act(&mut app, "searchAgain", json!(["one"]));
        assert!(steps.contains(&Step::Keep));
        assert_eq!(app.view(&WINDOW)["wanted"], "one");
        type_in(&mut app, "search", "");
        assert_eq!(recent(&app)[0], "one");
        act(&mut app, "forgetSearches", json!([]));
        assert!(recent(&app).is_null());
    }

    #[test]
    fn the_search_key_opens_nothing_when_there_is_nothing() {
        let mut app = forum("");
        act(&mut app, "key", json!(["/"]));
        assert!(app.menu.is_none());
        sign_in(&mut app);
        type_in(&mut app, "search", "soup");
        act(&mut app, "search", json!([]));
        type_in(&mut app, "search", "");
        act(&mut app, "key", json!(["/"]));
        assert_eq!(app.view(&WINDOW)["recent"]["open"], true);
    }

    #[test]
    fn searches_leave_with_the_member() {
        let mut app = forum("");
        sign_in(&mut app);
        type_in(&mut app, "search", "secret present");
        act(&mut app, "search", json!([]));
        let kept = |app: &App| serde_json::to_string(&app.kept).unwrap_or_default();
        assert!(kept(&app).contains("secret present"));
        app.receive(&Ask::SignOut, Ok(Answer::Member(None)));
        assert!(!kept(&app).contains("secret present"));
        assert_eq!(app.view(&WINDOW)["wanted"], "", "nor in the box");
    }

    #[test]
    fn saved_posts_go_in_folders() {
        let mut app = saver();
        assert_eq!(
            app.view(&WINDOW)["savedList"]["folders"][1]["name"],
            "later"
        );
        assert_eq!(app.shelf_of(1), Some("in"));
        assert_eq!(app.shelf_of(99), None, "not one of these");
        act(&mut app, "openShelf", json!([1]));
        assert_eq!(app.view(&WINDOW)["shelf"][0]["id"], 4);
        let shelve = |on| {
            Ask::Change(Change::Shelve {
                folder: 4,
                post: 1,
                on,
            })
        };
        assert_eq!(
            act(&mut app, "shelve", json!([4])),
            [Step::Ask(shelve(true))]
        );
        app.receive(&shelve(true), Ok(Answer::Changed(json!({}))));
        let said = app.view(&WINDOW)["said"].to_string();
        assert!(said.contains("recipes"), "{said}");

        let steps = go(&mut app, "/bookmarks?folder=4");
        let Some(Step::Ask(ask)) = steps.get(1).cloned() else {
            panic!("asks for the posts")
        };
        let page = FeedPage {
            posts: vec![saved(1, "cat")],
            next_before: None,
        };
        app.receive(&ask, Ok(Answer::Posts(page)));
        assert_eq!(app.shelf_of(1), Some("out"));
        assert_eq!(
            act(&mut app, "unshelve", json!([1])),
            [Step::Ask(shelve(false))]
        );
        app.receive(&shelve(false), Ok(Answer::Changed(json!({}))));
        assert_eq!(app.feed.posts.len(), 0, "it's out of this folder");
        assert_eq!(app.nothing_saved(), "folders.empty");
    }

    #[test]
    fn a_folder_gets_a_name_and_opens() {
        let mut app = saver();
        act(&mut app, "newFolder", json!([]));
        for bad in ["  ", &"x".repeat(41)] {
            type_in(&mut app, "folder", bad);
            assert_eq!(act(&mut app, "saveFolder", json!([])), []);
        }
        type_in(&mut app, "folder", " soups ");
        let change = Ask::Change(Change::NameFolder {
            folder: None,
            name: "soups".into(),
        });
        let asked = [Step::Ask(change.clone())];
        assert_eq!(act(&mut app, "saveFolder", json!([])), asked);
        assert_eq!(act(&mut app, "saveFolder", json!([])), [], "once is enough");
        let full = Err(ForumError::Http(400, "you've got 20 already".into()));
        app.receive(&change, full);
        let naming = &app.view(&WINDOW)["naming"];
        assert_eq!(naming["trouble"], "you've got 20 already");
        assert_eq!(naming["text"], " soups ", "nothing typed is lost");
        assert_eq!(act(&mut app, "saveFolder", json!([])), asked);
        let made = json!({ "folder": { "id": 6, "name": "soups" } });
        app.receive(&change, Ok(Answer::Changed(made)));
        assert_eq!(app.feed.folder, Some(6));
        assert!(app.view(&WINDOW)["naming"].is_null());
    }

    #[test]
    fn a_folder_goes_after_a_question() {
        let mut app = saver();
        go(&mut app, "/bookmarks?folder=5");
        act(&mut app, "deleteFolder", json!([5]));
        let title = app.view(&WINDOW)["asking"].to_string();
        assert!(title.contains("later"), "{title}");
        let drop = Ask::Change(Change::DropFolder(5));
        let steps = act(&mut app, "yes", json!([]));
        assert_eq!(steps, [Step::Ask(drop.clone())]);
        app.receive(&drop, Ok(Answer::Changed(json!({}))));
        assert_eq!((app.feed.own, app.feed.folder), (Some(Own::Saved), None));
        assert_eq!(app.folders.len(), 1, "gone at once");
    }

    #[test]
    fn saved_posts_are_found_by_their_words() {
        let mut app = saver();
        type_in(&mut app, "in-saved", "sou");
        let view = app.view(&WINDOW);
        assert_eq!(view["posts"].as_array().map(Vec::len), Some(1));
        type_in(&mut app, "in-saved", "bicycle");
        assert_eq!(app.nothing_saved(), "feed.savedSearchNone");
        go(&mut app, "/bookmarks");
        assert_eq!(app.feed.filter, "", "a list starts without a search");
    }

    #[test]
    fn the_rules_and_the_other_pages_to_read_open_in_the_app() {
        let mut app = with_posts(&[5]);
        let steps = act(&mut app, "openLink", json!(["/rules"]));
        let ask = steps.iter().find_map(|step| match step {
            Step::Ask(ask @ Ask::List(request)) => {
                assert_eq!(request.address(), "/api/rules");
                Some(ask.clone())
            }
            _ => None,
        });
        let ask = ask.expect("a question");
        let rules = json!({ "rules": "be **nice**", "updatedAt": "2026-12-30T10:00:00.000Z" });
        app.receive(&ask, Ok(Answer::List(rules)));
        let reader = app.view(&WINDOW)["reader"].clone();
        assert_eq!(reader["title"], "forum rules");
        assert_eq!(reader["text"]["blocks"][0]["lines"][0][1]["text"], "nice");
        assert!(reader["text"]["updated"]
            .as_str()
            .is_some_and(|day| day.contains("2026")));
        assert!(reader["empty"].is_null());
        let beside = app.view(&BIG);
        assert_eq!(beside["posts"][0]["id"], 5, "the list stays beside it");
        assert_eq!(beside["reader"]["kind"], "rules");

        let steps = act(&mut app, "openLink", json!(["/terms"]));
        let Some(Step::Ask(ask)) = steps.last().cloned() else {
            panic!("no question");
        };
        // An older forum only has the page.
        let steps = app.receive(&ask, Err(ForumError::Http(404, "no".into())));
        assert!(matches!(&steps[..], [Step::Browse(url)] if url.path() == "/terms"));
        assert_eq!(app.view(&WINDOW)["reader"]["kind"], "rules", "back there");
        let steps = act(&mut app, "openLink", json!(["/take-it-down"]));
        assert!(
            matches!(&steps[..], [Step::Browse(_)]),
            "that one has a form"
        );
    }

    #[test]
    fn the_page_about_the_forum_says_who_runs_it() {
        let mut app = with_posts(&[5]);
        let steps = act(&mut app, "openLink", json!(["/about"]));
        assert!(
            matches!(&steps[..], [Step::Browse(_)]),
            "not known to be on"
        );
        let mut app = forum("");
        let steps = act(&mut app, "openLink", json!(["/about"]));
        let Some(Step::Ask(ask)) = steps.last().cloned() else {
            panic!("no question");
        };
        let found = json!({
            "name": "Moss", "description": " hi ", "staff": [{ "username": "Wempo", "role": "owner" }],
            "stats": { "topics": 1200, "topicsWeek": 3, "replies": 4, "repliesWeek": 0, "members": 9 },
        });
        app.receive(&ask, Ok(Answer::List(found)));
        let reader = app.view(&WINDOW)["reader"].clone();
        assert_eq!(reader["title"], "about Moss");
        let blocks = &reader["text"]["blocks"];
        assert_eq!(blocks[0]["lines"][0][0]["text"], "hi");
        assert_eq!(blocks[2]["lines"][0][0]["href"], "/users/Wempo");
        assert!(blocks[4].to_string().contains("(3 this week)"));
    }

    #[test]
    fn the_owner_picks_where_the_links_at_the_bottom_go() {
        let mut app = with_posts(&[5]);
        let hrefs = |app: &App| -> Vec<String> {
            let view = app.view(&WINDOW);
            let links = view["links"].as_array().expect("links").iter();
            links
                .map(|link| link["href"].as_str().unwrap_or_default().to_owned())
                .collect()
        };
        assert_eq!(hrefs(&app)[..3], [SOURCE, "/terms", "/privacy"]);
        let page = "<meta name=\"source-url\" content=\"https://moss.example/code\">\
            <meta name=\"site-settings\" content=\"{&quot;tos_url&quot;:&quot;&quot;,&quot;faq_url&quot;:&quot;https://moss.example/faq&quot;}\">";
        app.receive(&Ask::Site, Ok(Answer::Site(Site::read(page))));
        assert_eq!(
            hrefs(&app),
            [
                "https://moss.example/code",
                "/privacy",
                "https://moss.example/faq",
                "/copyright",
                "/take-it-down"
            ]
        );
    }

    #[test]
    fn the_list_beside_the_rules_keeps_working() {
        let mut app = forum("list-filter");
        go(&mut app, "/filter");
        let rules = asked_list(&go(&mut app, "/rules"));
        let found = json!({ "rules": "||one||" });
        app.receive(&rules, Ok(Answer::List(found)));
        act(&mut app, "typed", json!(["in-list", "by:moss"]));
        assert_eq!(app.view(&BIG)["listed"]["find"]["text"], "by:moss");
        let steps = act(&mut app, "findInList", json!([]));
        assert!(matches!(asked_list(&steps), Ask::List(list) if list.address().contains("moss")));
        let id = app.view(&BIG)["reader"]["text"]["id"].clone();
        act(&mut app, "pressIn", json!([id, "x"]));
        go(&mut app, "/terms");
        let ids: Vec<i64> = app.open_lists().map(|page| text_id(page)).collect();
        let pressed = ids.iter().filter(|id| app.pressed.contains_key(id));
        assert_eq!((ids.len(), pressed.count()), (3, 1), "each has its own");

        let mut app = with_posts(&[5]);
        act(&mut app, "openLink", json!(["/rules"]));
        assert!(matches!(app.reload_list()[0], Step::Ask(Ask::Posts(_))));
    }
}
