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

//! The whole app without its windows. The window calls `act` with what the
//! reader pressed, does the `Step`s that come back, hands answers from
//! `ForumClient::ask` to `receive`, and draws `view` with the screens from
//! `clients/screens`. Desktop and phones share all of it, so a feature that is
//! in here is in every one of them.

use std::collections::{HashMap, HashSet};

use jiff::Timestamp;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::card::{board_label, card, Look, BOARDS};
use crate::error::ForumError;
use crate::feed::{Feed, FeedPage, FeedRequest, Status};
use crate::keys::Keys;
use crate::search::{Search, SearchRequest};
use crate::server::{clean_origin, one_line, version_in_page, Server, HOME};
use crate::site::Site;
use crate::thread::{id_of, Thread, ENOUGH_TO_LIST, FEW};
use crate::words::Words;

/// What the list of shortcuts says, as on the website: "G then H: go to the
/// home page".
const SHORTCUTS: [&str; 5] = [
    "ux.keysHome",
    "ux.keysSearch",
    "ux.keysHelp",
    "shortcuts.posts",
    "shortcuts.close",
];
const IDEAS: &str = "suggestions";
const ONLINE_NAMES: usize = 12;
const MOST_SEEN: usize = 300;
const FEED: &str = "feed";
/// How far a key scrolls, in heights of what's scrolled.
const LINE: f32 = 0.12;
const PAGE: f32 = 0.9;

/// Something to ask the forum.
#[derive(Debug, Clone, PartialEq)]
pub enum Ask {
    Site,
    Posts(FeedRequest),
    Online,
    Edits(i64),
    /// One post with its newest replies.
    Thread(i64),
    Replies {
        to: i64,
        before: Option<i64>,
    },
    Tags(i64),
    Suggested(i64),
    Search(SearchRequest),
    /// Is there a forum at this address, and which version? Any forum's
    /// client can ask this.
    Check(String),
}

pub enum Answer {
    Site(Site),
    Posts(FeedPage),
    Online(Vec<Value>),
    Edits(Value),
    Thread(Value),
    Replies(Value),
    Tags(Value),
    Suggested(Value),
    Search(Value),
    Server(Server),
}

/// Something only the window can do.
#[derive(Debug, Clone, PartialEq)]
pub enum Step {
    Ask(Ask),
    /// Another forum from here on: a new `ForumClient` for this address. Answers
    /// and pictures of the one before don't count any more.
    Connect(Url),
    /// In the reader's own browser.
    Browse(Url),
    Copy(String),
    /// Show the start of the part that scrolls with this name.
    Top(String),
    /// Bring the piece with this `id` into the window.
    Show {
        id: String,
        spot: Spot,
    },
    /// Move the part that scrolls with this name by so many of its own
    /// heights; an endless number goes to its start or its end.
    Scroll {
        place: String,
        by: f32,
    },
    /// Put the cursor in the text box with this name.
    Focus(&'static str),
    /// `kept()` changed: write it down for the next start.
    Keep,
}

/// Where a piece goes that comes into the window.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Spot {
    Top,
    Middle,
    /// It only moves as far as it takes to see all of it.
    Near,
}

/// What fits next to each other.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Room {
    /// One thing at a time, with a bar at the bottom.
    Phone,
    /// The boards and one thing beside them.
    Two,
    /// The boards, the list and the open post.
    Three,
}

impl Room {
    /// The website switches to its phone layout below 760 too.
    const TWO: f32 = 760.;
    const THREE: f32 = 1120.;

    pub fn of(width: f32) -> Self {
        match width {
            width if width >= Self::THREE => Self::Three,
            width if width >= Self::TWO => Self::Two,
            _ => Self::Phone,
        }
    }

    fn name(self) -> &'static str {
        match self {
            Self::Phone => "phone",
            Self::Two => "two",
            Self::Three => "three",
        }
    }
}

/// Where a window was: left, top, width and height, and whether it was as big as the screen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Frame {
    pub at: [i32; 4],
    pub whole: bool,
}

/// A forum in the reader's list, and what they read there.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Place {
    #[serde(flatten)]
    pub server: Server,
    /// Posts you opened and the newest reply there was, the last one opened last.
    pub seen: Vec<(i64, i64)>,
}

/// What the app remembers between two starts.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Kept {
    pub language: Option<String>,
    /// "light" or "dark"; None follows the computer.
    pub theme: Option<String>,
    /// The address of the forum that was open the last time.
    pub forum: Option<String>,
    pub places: Vec<Place>,
    /// The shortcuts of one key are switched off.
    pub no_keys: bool,
    pub frame: Option<Frame>,
}

impl Kept {
    /// The forum to start with.
    pub fn origin(&self) -> Url {
        let last = self.forum.as_deref().and_then(|forum| forum.parse().ok());
        last.unwrap_or_else(|| HOME.parse().expect("our own address"))
    }

    fn place(&self, origin: &str) -> Option<&Place> {
        self.places
            .iter()
            .find(|place| place.server.origin == origin)
    }

    /// Puts a forum in the list, or changes what the list knows about it.
    fn add(&mut self, server: Server) {
        let known = self
            .places
            .iter_mut()
            .find(|place| place.server.origin == server.origin);
        match known {
            Some(place) => place.server = server,
            None => self.places.push(Place {
                server,
                seen: vec![],
            }),
        }
    }
}

/// What only the window knows.
#[derive(Debug, Clone, Copy)]
pub struct Window {
    pub now: Timestamp,
    /// The computer's own look.
    pub dark: bool,
    pub room: Room,
}

/// What's open on top of the list.
enum Page {
    Post(Box<Thread>),
    Search(Search),
}

/// The list of forums while it's open, and the one being added.
#[derive(Default)]
struct Forums {
    /// What's in the text box.
    address: String,
    /// The address that is being looked at.
    checking: Option<String>,
    trouble: Option<String>,
}

pub struct App {
    origin: Url,
    kept: Kept,
    /// The computer's languages, the favorite first.
    languages: Vec<String>,
    words: Words,
    site: Site,
    feed: Feed,
    /// The last one is in front.
    pages: Vec<Page>,
    /// How many searches there were.
    searches: u64,
    /// What's in the search box.
    wanted: String,
    keys: Keys,
    /// The list of shortcuts is open.
    help: bool,
    forums: Option<Forums>,
    /// The list of all replies to jump to is open.
    jumping: bool,
    online: Option<Vec<Value>>,
    unfolded: HashSet<i64>,
    spoilers: HashMap<i64, Vec<usize>>,
    edits: HashMap<i64, Value>,
    /// The one menu that is open.
    menu: Option<String>,
    /// A picture on its own: where it is.
    picture: Option<String>,
    /// An outside address that may imitate another one.
    leaving: Option<Url>,
    /// The post whose link was just copied.
    copied: Option<i64>,
    trouble: Option<String>,
}

impl App {
    pub fn new(origin: Url, mut kept: Kept, languages: Vec<String>) -> Self {
        for forum in [HOME, &origin.origin().ascii_serialization()] {
            if kept.place(forum).is_none() {
                kept.add(Server {
                    origin: forum.to_owned(),
                    ..Server::default()
                });
            }
        }
        kept.places.sort_by_key(|place| place.server.origin != HOME);
        let site = Site::default();
        let words = choose(&kept, &origin, &languages, &site);
        Self {
            origin,
            kept,
            languages,
            words,
            site,
            feed: Feed::default(),
            pages: Vec::new(),
            searches: 0,
            wanted: String::new(),
            keys: Keys::default(),
            help: false,
            forums: None,
            jumping: false,
            online: None,
            unfolded: HashSet::new(),
            spoilers: HashMap::new(),
            edits: HashMap::new(),
            menu: None,
            picture: None,
            leaving: None,
            copied: None,
            trouble: None,
        }
    }

    pub fn start(&mut self) -> Vec<Step> {
        let mut steps = vec![
            Step::Ask(Ask::Site),
            Step::Ask(Ask::Posts(self.feed.reload())),
        ];
        steps.extend(self.minute());
        steps
    }

    /// This forum: its name, and what it can do. A forum nobody asked yet counts
    /// as the newest.
    fn server(&self) -> &Server {
        static UNKNOWN: Server = Server {
            origin: String::new(),
            name: String::new(),
            version: String::new(),
        };
        let place = self.kept.place(&self.origin.origin().ascii_serialization());
        place.map_or(&UNKNOWN, |place| &place.server)
    }

    /// Opens another forum, as if the app only just started.
    fn switch(&mut self, origin: &str) -> Vec<Step> {
        let Ok(url) = origin.parse::<Url>() else {
            return vec![];
        };
        if url.origin() == self.origin.origin() {
            self.forums = None;
            return vec![];
        }
        let mut kept = std::mem::take(&mut self.kept);
        kept.forum = Some(origin.to_owned());
        *self = Self::new(url.clone(), kept, std::mem::take(&mut self.languages));
        let mut steps = vec![Step::Connect(url), Step::Keep];
        steps.extend(self.start());
        steps
    }

    /// Goes to look if there's a forum at the address in the text box.
    fn add_forum(&mut self) -> Vec<Step> {
        let Some(forums) = self.forums.as_mut() else {
            return vec![];
        };
        if forums.address.trim().is_empty() || forums.checking.is_some() {
            return vec![];
        }
        match clean_origin(&forums.address) {
            Ok(origin) if self.kept.place(&origin).is_some() => self.switch(&origin),
            Ok(origin) => {
                forums.trouble = None;
                forums.checking = Some(origin.clone());
                vec![Step::Ask(Ask::Check(origin))]
            }
            Err(error) => {
                forums.trouble = Some(error.message());
                vec![]
            }
        }
    }

    fn remove_forum(&mut self, origin: &str) -> Vec<Step> {
        if origin == HOME {
            return vec![];
        }
        let open = self.server().origin == origin;
        self.kept
            .places
            .retain(|place| place.server.origin != origin);
        if open {
            return self.switch(HOME);
        }
        vec![Step::Keep]
    }

    fn receive_check(&mut self, origin: &str, answer: Result<Server, ForumError>) -> Vec<Step> {
        let wanted = |forums: &&mut Forums| forums.checking.as_deref() == Some(origin);
        if let Some(forums) = self.forums.as_mut().filter(wanted) {
            forums.checking = None;
            match answer {
                Ok(server) => {
                    self.kept.add(server);
                    return self.switch(origin);
                }
                Err(error) => forums.trouble = Some(error.message()),
            }
        } else if let (Ok(server), Some(_)) = (answer, self.kept.place(origin)) {
            self.kept.add(server);
            self.words = choose(&self.kept, &self.origin, &self.languages, &self.site);
            return vec![Step::Keep];
        }
        vec![]
    }

    /// The forum's front page says its name and, from 5.97 on, its version.
    fn receive_site(&mut self, site: Site) -> Vec<Step> {
        self.site = site;
        let before = self.server().clone();
        let mut server = before.clone();
        let name = one_line(self.site.fact("site-name"), 60);
        if !name.is_empty() {
            server.name = name;
        }
        let version = version_in_page(self.site.fact("app-build"));
        let is_silent = version.is_none();
        server.version = version.unwrap_or(server.version);
        let mut steps = vec![];
        if server != before {
            self.kept.add(server);
            steps.push(Step::Keep);
        }
        self.words = choose(&self.kept, &self.origin, &self.languages, &self.site);
        if is_silent {
            steps.push(Step::Ask(Ask::Check(before.origin)));
        }
        steps
    }

    /// Once a minute while the window is in use: who's online now?
    pub fn minute(&self) -> Vec<Step> {
        let has = self.server().has("GET /api/presence");
        has.then_some(Step::Ask(Ask::Online)).into_iter().collect()
    }

    pub fn kept(&self) -> &Kept {
        &self.kept
    }

    /// Where the window is now; it opens there the next time.
    pub fn keep_frame(&mut self, frame: Frame) {
        self.kept.frame = Some(frame);
    }

    /// A post or a search is open.
    pub fn is_reading(&self) -> bool {
        !self.pages.is_empty()
    }

    pub fn right_to_left(&self) -> bool {
        self.words.right_to_left()
    }

    pub fn title(&self) -> String {
        self.words.fill("shell.brand", &[])
    }

    pub fn dark(&self, computer: bool) -> bool {
        self.kept
            .theme
            .as_deref()
            .map_or(computer, |theme| theme == "dark")
    }

    /// What the screen's `act.something(...)` calls do.
    pub fn act(&mut self, name: &str, with: &[Value], window: &Window) -> Vec<Step> {
        let first = with.first().unwrap_or(&Value::Null);
        let text = first.as_str();
        let id = first.as_f64().map(|id| id as i64);
        if name == "typed" {
            self.typed(text, with.get(1).and_then(Value::as_str));
            return vec![];
        }
        self.copied = None;
        self.trouble = None;
        let menu = self.menu.take();
        match (name, text, id) {
            // Where the keyboard opens a menu there is no mouse to close it with.
            ("openMenu", _, Some(id)) => {
                self.menu = Some(format!("held-{id}"));
                vec![]
            }
            ("toggleMenu", Some(wanted), _) => {
                self.menu = (menu.as_deref() != Some(wanted)).then(|| wanted.to_owned());
                vec![]
            }
            ("openBoard", board, _) => self.open(board.map(str::to_owned), false),
            ("openView", Some(view), _) => self.open(self.feed.board.clone(), view == "new"),
            ("openLink", Some(href), _) => self.follow(href),
            ("pick", _, Some(id)) => self.pick(id),
            ("nextPost" | "postBefore", ..) if window.room == Room::Three => {
                self.step(name == "postBefore")
            }
            ("nextPost", ..) => self.scroll(window.room, LINE),
            ("postBefore", ..) => self.scroll(window.room, -LINE),
            ("pageDown", ..) => self.scroll(window.room, PAGE),
            ("pageUp", ..) => self.scroll(window.room, -PAGE),
            ("toEnd", ..) => self.scroll(window.room, f32::INFINITY),
            ("toStart", ..) => self.scroll(window.room, f32::NEG_INFINITY),
            // A key together with Ctrl or Command.
            ("held", Some(key), _) => {
                self.menu = menu;
                match key {
                    "f" | "k" => vec![Step::Focus("search")],
                    "r" => self.refresh(window.room),
                    "w" => {
                        self.pages.pop();
                        vec![]
                    }
                    number => self.numbered(number),
                }
            }
            ("refresh", ..) => self.refresh(window.room),
            ("showForums", ..) => {
                self.forums = Some(Forums::default());
                vec![]
            }
            ("openForum", Some(origin), _) => self.switch(origin),
            ("addForum", ..) => self.add_forum(),
            ("removeForum", Some(origin), _) => self.remove_forum(origin),
            ("goOn", ..) => self.leaving.take().into_iter().map(Step::Browse).collect(),
            ("back", ..) => {
                self.pages.pop();
                vec![]
            }
            ("closePosts", ..) => {
                while matches!(self.pages.last(), Some(Page::Post(_))) {
                    self.pages.pop();
                }
                vec![]
            }
            ("closeSearch", ..) => {
                self.pages.retain(|page| matches!(page, Page::Post(_)));
                self.wanted.clear();
                vec![]
            }
            ("startSearch", ..) => {
                let mut steps = self.look_for("", self.site.is_on("search"), "", "");
                steps.push(Step::Focus("search"));
                steps
            }
            // The Escape key closes what's in front, one thing at a time.
            ("close", ..) => {
                let open = self.leaving.take().is_some()
                    || self.forums.take().is_some()
                    || self.picture.take().is_some()
                    || std::mem::take(&mut self.help)
                    || menu.is_some();
                if !open {
                    self.pages.pop();
                }
                vec![]
            }
            ("goBack", ..) => {
                self.leaving = None;
                self.picture = None;
                self.help = false;
                self.forums = None;
                vec![]
            }
            ("openPicture", Some(address), _) => {
                self.picture = Some(address.to_owned());
                vec![]
            }
            ("toggleFold", _, Some(id)) => {
                if !self.unfolded.remove(&id) {
                    self.unfolded.insert(id);
                }
                vec![]
            }
            ("showSpoiler", _, Some(id)) => {
                let spoiler = with.get(1).and_then(Value::as_f64);
                self.spoilers
                    .entry(id)
                    .or_default()
                    .extend(spoiler.map(|number| number as usize));
                vec![]
            }
            ("toggleHistory", _, Some(id)) => {
                if self.edits.remove(&id).is_some() {
                    vec![]
                } else {
                    vec![Step::Ask(Ask::Edits(id))]
                }
            }
            ("copyLink", _, Some(id)) => {
                self.copied = Some(id);
                let link = self.origin.join(&self.address(id));
                link.into_iter()
                    .map(|link| Step::Copy(link.into()))
                    .collect()
            }
            ("setLanguage", Some(code), _) => {
                self.kept.language = Some(code.to_owned());
                self.words = choose(&self.kept, &self.origin, &self.languages, &self.site);
                vec![Step::Keep]
            }
            ("switchTheme", ..) => {
                let dark = !self.dark(window.dark);
                // Back to what the computer uses means following it again.
                let theme = if dark { "dark" } else { "light" };
                self.kept.theme = (dark != window.dark).then(|| theme.to_owned());
                vec![Step::Keep]
            }
            ("search", ..) => self.follow(&self.search_address()),
            ("key", Some(key), _) => match self.keys.read(key, window.now, !self.kept.no_keys) {
                Some("home") => self.follow("/"),
                Some("search") => vec![Step::Focus("search")],
                Some("help") => {
                    self.help = true;
                    vec![]
                }
                Some(act) => {
                    // Whatever a key closes was open a moment ago.
                    self.menu = menu;
                    self.act(act, &[], window)
                }
                None => {
                    self.menu = menu;
                    vec![]
                }
            },
            ("switchKeys", ..) => {
                self.kept.no_keys = !self.kept.no_keys;
                vec![Step::Keep]
            }
            ("loadMore", ..) => {
                let search = self.pages.iter_mut().rev().find_map(|page| match page {
                    Page::Search(page) => Some(page),
                    Page::Post(_) => None,
                });
                if let Some(page) = search {
                    let more = page.load_more().map(Ask::Search);
                    return more.into_iter().map(Step::Ask).collect();
                }
                let more = self.feed.load_more();
                more.into_iter()
                    .map(|more| Step::Ask(Ask::Posts(more)))
                    .collect()
            }
            ("toTop", ..) => vec![Step::Top(FEED.into())],
            ("reload", Some("post"), _) => self.reload_post(),
            ("reload", ..) => self.reload_list(),
            ("toggleJumps", ..) => {
                self.jumping = !self.jumping;
                vec![]
            }
            // Keys that only mean something on the page of a post.
            ("nextCard" | "cardBefore", ..) if self.post(window.room).is_none() => vec![],
            _ if self.post(window.room).is_some() => self.act_on_page(name, id),
            _ => self.unknown(name),
        }
    }

    /// The posts and searches the reader sees, the one in front first. Only
    /// where three fit is a search beside a post and not under it.
    fn seen(&self, room: Room) -> impl Iterator<Item = &Page> {
        let count = if room == Room::Three {
            self.pages.len()
        } else {
            1
        };
        self.pages.iter().rev().take(count)
    }

    /// The post that is open.
    fn post(&self, room: Room) -> Option<&Thread> {
        self.seen(room).find_map(|page| match page {
            Page::Post(page) => Some(&**page),
            Page::Search(_) => None,
        })
    }

    /// The search that is open.
    fn search(&self, room: Room) -> Option<&Search> {
        self.seen(room).find_map(|page| match page {
            Page::Search(page) => Some(page),
            Page::Post(_) => None,
        })
    }

    /// What the list of posts is, if the reader sees it: nothing covers it.
    fn list(&self, room: Room) -> Option<Vec<&Value>> {
        if let Some(search) = self.search(room) {
            return Some(search.posts().collect());
        }
        (room == Room::Three || self.pages.is_empty()).then(|| self.feed.posts.iter().collect())
    }

    /// Opens a post of the list beside it, instead of the one that was open.
    fn pick(&mut self, id: i64) -> Vec<Step> {
        while matches!(self.pages.last(), Some(Page::Post(_))) {
            self.pages.pop();
        }
        self.open_post(id, None)
    }

    /// The post above or below the open one.
    fn step(&mut self, back: bool) -> Vec<Step> {
        let ids: Vec<i64> = self
            .list(Room::Three)
            .into_iter()
            .flatten()
            .map(id_of)
            .collect();
        let open = self.post(Room::Three).map(|page| page.id);
        let at = ids.iter().position(|id| Some(*id) == open);
        let next = match at {
            None => ids.first(),
            Some(at) if back => at.checked_sub(1).and_then(|at| ids.get(at)),
            Some(at) => ids.get(at + 1),
        };
        let Some(&id) = next else { return vec![] };
        let mut steps = self.pick(id);
        steps.push(Step::Show {
            id: format!("slip-{id}"),
            spot: Spot::Near,
        });
        steps
    }

    /// Scrolls what the reader is reading: the open post, else the list.
    fn scroll(&self, room: Room, by: f32) -> Vec<Step> {
        let post = self.post(room).map(|page| self.post_place(page));
        let place = post.unwrap_or_else(|| self.list_place(room));
        vec![Step::Scroll { place, by }]
    }

    /// Ctrl+1 is everything, Ctrl+2 to Ctrl+9 are the first boards.
    fn numbered(&mut self, number: &str) -> Vec<Step> {
        match number.parse::<usize>() {
            Ok(1) => self.open(None, false),
            Ok(number) => {
                let board = number.checked_sub(2).and_then(|at| self.boards().nth(at));
                let id = board.map(|(id, ..)| (*id).to_owned());
                id.map_or_else(Vec::new, |id| self.open(Some(id), false))
            }
            Err(_) => vec![],
        }
    }

    /// The boards this forum has.
    fn boards(
        &self,
    ) -> impl Iterator<Item = &'static (&'static str, &'static str, &'static str)> + '_ {
        let has = |input: &str| self.server().takes("GET /api/posts", input);
        BOARDS
            .iter()
            .filter(move |(id, ..)| has("board") && has(&format!("board={id}")))
    }

    fn reload_post(&mut self) -> Vec<Step> {
        let Some(page) = self.posts().next() else {
            return vec![];
        };
        *page = Thread::new(page.id, None);
        vec![Step::Ask(Ask::Thread(page.id))]
    }

    fn reload_list(&mut self) -> Vec<Step> {
        for page in self.pages.iter_mut().rev() {
            if let Page::Search(page) = page {
                let asked = page.start().map(Ask::Search);
                return asked.into_iter().map(Step::Ask).collect();
            }
        }
        vec![Step::Ask(Ask::Posts(self.feed.reload()))]
    }

    /// Everything on the screen again.
    fn refresh(&mut self, room: Room) -> Vec<Step> {
        let list = self.list(room).is_some();
        let post = self.post(room).is_some();
        let mut steps = if list { self.reload_list() } else { vec![] };
        if post {
            steps.extend(self.reload_post());
        }
        steps
    }

    /// Somebody typed in a text box: which one, and what's in it now.
    fn typed(&mut self, name: Option<&str>, text: Option<&str>) {
        let text = text.unwrap_or_default().to_owned();
        match (name, self.pages.last_mut()) {
            (Some("search"), _) => self.wanted = text,
            (Some("address"), _) => {
                if let Some(forums) = &mut self.forums {
                    forums.address = text;
                }
            }
            (Some("filter"), Some(Page::Post(page))) => page.filter = text,
            _ => {}
        }
    }

    /// The website's search box goes to the search through every word when the
    /// forum has it.
    fn search_address(&self) -> String {
        let full = self.site.is_on("search");
        let words = self.wanted.trim();
        if words.is_empty() {
            return if full { "/search".into() } else { "/".into() };
        }
        Search::new(words, full, "", "", 0).address()
    }

    fn unknown(&mut self, name: &str) -> Vec<Step> {
        self.trouble = Some(format!("this app can't do \"{name}\" yet"));
        vec![]
    }

    /// What only the page of one post can do.
    fn act_on_page(&mut self, name: &str, id: Option<i64>) -> Vec<Step> {
        let Some(page) = self.posts().next() else {
            return vec![];
        };
        let ask = |ask: Option<Ask>| ask.into_iter().map(Step::Ask).collect();
        let next = match (name, id) {
            ("loadOlder", _) => return ask(page.load_older()),
            ("toggleReplies", Some(id)) => return ask(page.toggle_under(id)),
            ("clearFilter", _) => {
                page.filter.clear();
                return vec![Step::Focus("filter")];
            }
            ("jumpToNew", _) => {
                return vec![Step::Show {
                    id: "new".into(),
                    spot: Spot::Top,
                }]
            }
            ("jumpTo", id) => id,
            ("jumpToLatest", _) => page.replies.last().map(id_of),
            ("jumpToAuthor", _) => page.next_by_starter(),
            ("nextCard", _) => page.step(false),
            ("cardBefore", _) => page.step(true),
            _ => return self.unknown(name),
        };
        page.at = next.or(page.at);
        next.map(|id| show(id, page.id)).into_iter().collect()
    }

    /// Where a post is on the website. On a post's page its replies have an
    /// address of their own.
    fn address(&self, id: i64) -> String {
        let page = self.post(Room::Three).filter(|page| page.id != id);
        let on_page = page.filter(|page| page.replies.iter().any(|reply| id_of(reply) == id));
        on_page.map_or_else(
            || format!("/posts/{id}"),
            |page| format!("/posts/{}#reply-{id}", page.id),
        )
    }

    /// The name of the list for the window, which keeps each part of the
    /// screen scrolled where it was.
    fn list_place(&self, room: Room) -> String {
        let search = self.search(room);
        search.map_or_else(
            || FEED.to_owned(),
            |search| format!("search-{}", search.turn),
        )
    }

    /// The name of an open post. The same one can be open twice, one under the
    /// other.
    fn post_place(&self, post: &Thread) -> String {
        let is_it = |page: &Page| matches!(page, Page::Post(page) if std::ptr::eq(&**page, post));
        let depth = self.pages.iter().position(is_it).unwrap_or_default();
        format!("post-{}-{depth}", post.id)
    }

    fn remember(&mut self, post: i64, newest: i64) -> Option<i64> {
        let origin = self.origin.origin().ascii_serialization();
        let mut places = self.kept.places.iter_mut();
        let seen = &mut places.find(|place| place.server.origin == origin)?.seen;
        let before = seen
            .iter()
            .position(|(id, _)| *id == post)
            .map(|at| seen.remove(at).1);
        seen.push((post, newest.max(before.unwrap_or_default())));
        let extra = seen.len().saturating_sub(MOST_SEEN);
        seen.drain(..extra);
        before
    }

    fn receive_thread(&mut self, id: i64, answer: Result<Value, ForumError>) -> Vec<Step> {
        let Some(page) = self.page(id) else {
            return vec![];
        };
        let shown = page.receive(answer);
        if page.status != Status::Ready {
            return vec![];
        }
        let (newest, is_reply) = (page.newest(), page.is_reply());
        let seen = self.remember(id, newest);
        if let Some(page) = self.page(id) {
            page.seen = seen;
        }
        let mut steps = vec![Step::Keep];
        if !is_reply {
            if self.server().has("GET /api/posts/{post}/tags") {
                steps.push(Step::Ask(Ask::Tags(id)));
            }
            if self.site.opted_in("suggested-topics") {
                steps.push(Step::Ask(Ask::Suggested(id)));
            }
        }
        steps.extend(shown.map(|reply| show(reply, id)));
        steps
    }

    fn page(&mut self, id: i64) -> Option<&mut Thread> {
        self.posts().find(|page| page.id == id)
    }

    /// The posts that are open, the one in front first.
    fn posts(&mut self) -> impl Iterator<Item = &mut Thread> {
        self.pages.iter_mut().rev().filter_map(|page| match page {
            Page::Post(page) => Some(&mut **page),
            Page::Search(_) => None,
        })
    }

    /// Answers what's left to do with it.
    pub fn receive(&mut self, ask: &Ask, answer: Result<Answer, ForumError>) -> Vec<Step> {
        match (ask, answer) {
            (Ask::Thread(id), answer) => {
                let post = answer.and_then(|answer| match answer {
                    Answer::Thread(post) => Ok(post),
                    _ => Err(ForumError::Json("not a post".into())),
                });
                return self.receive_thread(*id, post);
            }
            (Ask::Replies { to, before }, answer) => {
                let replies = answer.and_then(|answer| match answer {
                    Answer::Replies(page) => Ok(page),
                    _ => Err(ForumError::Json("not a list of replies".into())),
                });
                let Some(page) = self
                    .posts()
                    .find(|page| page.id == *to || page.under.contains_key(to))
                else {
                    return vec![];
                };
                match page.receive_replies(*to, *before, replies) {
                    Ok(shown) => {
                        let id = page.id;
                        return shown.map(|reply| show(reply, id)).into_iter().collect();
                    }
                    Err(trouble) => self.trouble = Some(trouble),
                }
            }
            (Ask::Tags(id), Ok(Answer::Tags(Value::Array(tags)))) => {
                if let Some(page) = self.page(*id) {
                    page.tags = tags;
                }
            }
            (Ask::Suggested(id), Ok(Answer::Suggested(Value::Array(posts)))) => {
                if let Some(page) = self.page(*id) {
                    page.suggested = posts;
                }
            }
            (Ask::Search(request), answer) => {
                let found = answer.and_then(|answer| match answer {
                    Answer::Search(found) => Ok(found),
                    _ => Err(ForumError::Json("not what was found".into())),
                });
                let page = self.pages.iter_mut().find_map(|page| match page {
                    Page::Search(page) if page.turn == request.turn => Some(page),
                    _ => None,
                });
                if let Some(trouble) = page.and_then(|page| page.receive(request, found)) {
                    self.trouble = Some(trouble);
                }
            }
            (Ask::Posts(request), answer) => {
                let page = answer.and_then(|answer| match answer {
                    Answer::Posts(page) => Ok(page),
                    _ => Err(ForumError::Json("not a list of posts".into())),
                });
                self.trouble = self.feed.receive(request, page).or(self.trouble.take());
            }
            (_, Ok(Answer::Site(site))) => return self.receive_site(site),
            // Perhaps only its front page is closed.
            (Ask::Site, Err(_)) if self.server().version.is_empty() => {
                return vec![Step::Ask(Ask::Check(self.server().origin.clone()))];
            }
            (Ask::Check(origin), answer) => {
                let server = answer.and_then(|answer| match answer {
                    Answer::Server(server) => Ok(server),
                    _ => Err(ForumError::Json("not a forum".into())),
                });
                return self.receive_check(origin, server);
            }
            (_, Ok(Answer::Online(online))) => self.online = Some(online),
            (Ask::Edits(id), Ok(Answer::Edits(edits))) => {
                self.edits.insert(*id, edits);
            }
            (Ask::Edits(_), Err(error)) => self.trouble = Some(error.message()),
            // Nobody asked for the list of who's here, so it only goes away.
            (Ask::Online, Err(_)) => self.online = None,
            // The forum's name and settings stay at what they usually are.
            // The page is fine without tags and other posts.
            (_, _) => {}
        }
        vec![]
    }

    fn open(&mut self, board: Option<String>, newest: bool) -> Vec<Step> {
        self.pages.clear();
        self.edits.clear();
        self.unfolded.clear();
        self.spoilers.clear();
        vec![
            Step::Top(FEED.into()),
            Step::Ask(Ask::Posts(self.feed.open(board, newest))),
        ]
    }

    /// Pages the app has open here, the others in the browser: no dead ends.
    fn follow(&mut self, href: &str) -> Vec<Step> {
        let Ok(url) = self.origin.join(href) else {
            return vec![];
        };
        if url.origin() != self.origin.origin() {
            // Letters from another alphabet can make an address look like
            // another site's. The browser writes those as "xn--".
            let odd = url
                .host_str()
                .is_some_and(|host| host.split('.').any(|part| part.starts_with("xn--")));
            if odd {
                self.leaving = Some(url);
                return vec![];
            }
            let safe = matches!(url.scheme(), "http" | "https");
            return if safe {
                vec![Step::Browse(url)]
            } else {
                vec![]
            };
        }
        if let Some(id) = post_in(url.path()) {
            let reply = url
                .fragment()
                .and_then(|part| part.strip_prefix("reply-")?.parse().ok());
            return self.open_post(id, reply);
        }
        let asked = |wanted: &str| {
            let mut pairs = url.query_pairs();
            let found = pairs.find(|(name, _)| name == wanted);
            found
                .map(|(_, value)| value.trim().to_owned())
                .unwrap_or_default()
        };
        let newest = asked("view") == "new";
        let words = asked("q");
        match url.path() {
            "/" if !words.is_empty() => {
                self.look_for(&words, false, &asked("since"), &asked("sort"))
            }
            "/search" if self.site.is_on("search") => {
                self.look_for(&words, true, "", &asked("sort"))
            }
            "/" if url.query().is_none() || newest => self.open(None, newest),
            "/suggestions" => self.open(Some(IDEAS.into()), false),
            path => match path.strip_prefix("/c/") {
                Some(slug) if BOARDS.iter().any(|(id, ..)| *id == slug) => {
                    self.open(Some(slug.to_owned()), newest)
                }
                _ => vec![Step::Browse(url)],
            },
        }
    }

    fn open_post(&mut self, id: i64, reply: Option<i64>) -> Vec<Step> {
        let page = Page::Post(Box::new(Thread::new(id, reply)));
        self.pages.push(page);
        let place = self.post(Room::Phone).map(|page| self.post_place(page));
        let top = place.into_iter().map(Step::Top);
        top.chain([Step::Ask(Ask::Thread(id))]).collect()
    }

    fn look_for(&mut self, words: &str, full: bool, since: &str, sort: &str) -> Vec<Step> {
        self.searches += 1;
        let mut page = Search::new(words, full, since, sort, self.searches);
        page.in_replies = self.server().takes("GET /api/search", "in");
        page.has_choices = self.server().takes("GET /api/search", "sort");
        self.wanted.clone_from(&page.query);
        let asked = page.start().map(Ask::Search);
        self.pages.push(Page::Search(page));
        std::iter::once(Step::Top(self.list_place(Room::Phone)))
            .chain(asked.map(Step::Ask))
            .collect()
    }

    fn draw(
        &self,
        post: &Value,
        window: &Window,
        rank: Option<usize>,
        starter: Option<i64>,
    ) -> Value {
        let id = id_of(post);
        let look = Look {
            words: &self.words,
            site: &self.site,
            now: window.now,
            unfolded: self.unfolded.contains(&id),
            opened: self.spoilers.get(&id).map_or(&[], Vec::as_slice),
            rank,
            history: self.edits.get(&id),
            starter,
        };
        card(post, &look)
    }

    /// The page of one post.
    fn thread(&self, page: &Thread, window: &Window) -> Value {
        let (words, starter) = (&self.words, page.starter());
        let (status, message) = page.status.said();
        let first_new = page.replies.iter().find(|reply| page.is_new(reply));
        let replies: Vec<Value> = page
            .shown()
            .map(|reply| {
                let count = reply["subReplyCount"].as_u64().unwrap_or_default();
                let under = page.under.get(&id_of(reply)).filter(|under| under.open);
                let count = under
                    .and_then(|under| Some(under.replies.as_ref()?.len() as u64))
                    .unwrap_or(count);
                let key = if under.is_some() {
                    "post.hideReplies"
                } else {
                    "post.showReplies"
                };
                let cards = under.map(|under| {
                    let replies = under.replies.iter().flatten();
                    replies
                        .map(|reply| self.draw(reply, window, None, starter))
                        .collect::<Vec<_>>()
                });
                json!({
                    "card": self.draw(reply, window, None, starter),
                    "new": page.is_new(reply),
                    "firstNew": first_new.is_some_and(|first| first["id"] == reply["id"]),
                    "toggle": (count > 0 || under.is_some()).then(|| words.count(key, count)),
                    "under": cards,
                    "waiting": under.is_some_and(|under| under.replies.is_none()),
                })
            })
            .collect();
        let name = |post: &Value| {
            let name = post["author"]["username"].as_str();
            name.map_or_else(|| words.fill("glance.aMember", &[]), str::to_owned)
        };
        let top = page.top_reply().map(|reply| {
            let likes = reply["likeCount"].as_u64().unwrap_or_default();
            let label = words
                .count("glance.topReply", likes)
                .replace("{name}", &name(reply));
            json!({ "id": reply["id"], "label": label })
        });
        let listed = page.replies.len() >= ENOUGH_TO_LIST;
        let entries: Vec<Value> = page
            .replies
            .iter()
            .filter(|_| listed && self.jumping)
            .map(|reply| {
                let ago = reply["createdAt"]
                    .as_str()
                    .and_then(|time| time.parse().ok());
                let ago = ago.map(|time| words.ago(time, window.now));
                json!({ "id": reply["id"], "name": name(reply), "ago": ago })
            })
            .collect();
        let news = page
            .replies
            .iter()
            .filter(|reply| page.is_new(reply))
            .count();
        let slow = page.post["slowModeSeconds"]
            .as_u64()
            .and_then(|seconds| words.pause(seconds));
        let suggested: Vec<Value> = page
            .suggested
            .iter()
            .map(|post| {
                let text = post["excerpt"].as_str().map(str::trim).filter(|text| !text.is_empty());
                let by = post["author"].as_str();
                json!({
                    "href": format!("/posts/{}", post["id"]),
                    "text": text.map_or_else(|| words.fill("suggestedTopics.untitled", &[]), str::to_owned),
                    "by": by.map(|name| words.fill("suggestedTopics.by", &[("name", name)])),
                })
            })
            .collect();
        let ready = page.status == Status::Ready;
        let matches = page.is_filtered().then(|| {
            let text = words.count("replyFilter.matches", page.shown().count() as u64);
            text.replace("{total}", &page.replies.len().to_string())
        });
        json!({
            "id": page.id,
            "status": if page.gone { "gone" } else { status },
            "message": message,
            "post": ready.then(|| self.draw(&page.post, window, None, None)),
            "at": page.at,
            "tags": page.tags.iter().filter(|tag| tag["slug"].as_str().is_some_and(usable))
                .map(|tag| json!({ "label": tag["label"], "href": format!("/tag/{}", tag["slug"].as_str().unwrap_or_default()) }))
                .collect::<Vec<_>>(),
            "slow": slow.map(|pause| words.fill("slowMode.note", &[("duration", pause)])),
            "locked": page.post["locked"] == true,
            "people": words.count("glance.people", page.people() as u64),
            "top": top,
            "enough": page.replies.len() >= FEW,
            "byAuthor": page.starter_replied(),
            "listed": listed,
            "jumping": self.jumping,
            "entries": entries,
            "news": (news > 0).then(|| words.count("catchUp.jump", news as u64)),
            "replies": replies,
            "any": !page.replies.is_empty(),
            "filter": page.can_filter().then(|| json!({ "text": page.filter, "matches": matches })),
            "hasOlder": page.has_older(),
            "loadingOlder": page.loading_older,
            "suggested": suggested,
        })
    }

    pub fn view(&self, window: &Window) -> Value {
        let (status, message) = self.feed.status.said();
        let page = self.post(window.room);
        let search = self.search(window.room);
        let found: Vec<Value> = search
            .iter()
            .flat_map(|search| search.posts())
            .map(|post| self.draw(post, window, None, None))
            .collect();
        let board = self.feed.board.as_deref();
        let ideas = board == Some(IDEAS);
        let posts: Vec<Value> = self
            .feed
            .posts
            .iter()
            .filter(|_| search.is_none() && (page.is_none() || window.room == Room::Three))
            .enumerate()
            .map(|(index, post)| self.draw(post, window, ideas.then_some(index + 1), None))
            .collect();
        let empty = match board {
            None => self.words.fill("render.noPosts", &[]),
            Some(IDEAS) => self.words.fill("feed.suggestionsEmpty", &[]),
            Some(slug) => {
                let label = board_label(slug, &self.words).unwrap_or_default();
                self.words.fill("feed.categoryEmpty", &[("board", &label)])
            }
        };
        let server = self.server();
        let boards: Vec<Value> = self
            .boards()
            .map(|(id, label, blurb)| {
                json!({ "id": id, "label": self.words.fill(label, &[]), "blurb": self.words.fill(blurb, &[]) })
            })
            .collect();
        json!({
            "words": self.words.table(),
            "language": self.words.code(),
            "languages": Words::languages(),
            "rightToLeft": self.words.right_to_left(),
            "dark": self.dark(window.dark),
            "wide": window.room != Room::Phone,
            "room": window.room.name(),
            "listPlace": self.list_place(window.room),
            "pagePlace": page.map(|page| self.post_place(page)),
            "deep": self.pages.iter().filter(|page| matches!(page, Page::Post(_))).count() > 1,
            "held": self.held(window.room),
            "lively": self.site.is_on("fun"),
            "announcement": self.site.text("global_notice").trim(),
            "boards": boards,
            "board": board,
            "newest": self.feed.newest,
            "status": status,
            "message": message,
            "trouble": self.trouble,
            "menu": self.menu,
            "picture": self.picture,
            "leaving": self.leaving.as_ref().and_then(Url::host_str),
            "copied": self.copied,
            "online": self.online.as_ref().map(|online| self.roster(online)),
            "empty": empty,
            // Classic can't open the second page of ideas (classic-api.md).
            "hasMore": self.feed.has_more() && !(ideas && server.is_classic()),
            "loadingMore": self.feed.loading_more,
            "ended": self.feed.ended,
            "posts": posts,
            "thread": page.map(|page| self.thread(page, window)),
            "wanted": self.wanted,
            "search": search.map(|search| search.view(&self.words)),
            "foundPosts": found,
            "help": self.help.then(|| SHORTCUTS.map(|key| shortcut(&self.words.fill(key, &[])))),
            "keysOn": !self.kept.no_keys,
            "can": self.can(),
            "forums": self.forums.as_ref().map(|forums| self.list_forums(forums)),
        })
    }

    /// What an older forum may not have.
    fn can(&self) -> Value {
        let server = self.server();
        json!({
            "sort": server.takes("GET /api/posts", "sort"),
            "mine": server.takes("GET /api/posts", "mine"),
            "alerts": server.has("GET /api/me/notifications"),
            "leaderboard": server.has("GET /api/leaderboard"),
            "rules": server.has("GET /api/rules"),
            "tags": server.has("GET /api/tags"),
        })
    }

    fn list_forums(&self, forums: &Forums) -> Value {
        let open = &self.server().origin;
        let all: Vec<Value> = self
            .kept
            .places
            .iter()
            .map(|Place { server, .. }| {
                let host = server.origin.split_once("://").map_or("", |(_, host)| host);
                // Without a name its address is the name.
                let mut about = vec![host, &server.version];
                about.retain(|part| !part.is_empty() && !(server.name.is_empty() && *part == host));
                json!({
                    "origin": server.origin,
                    "name": if server.name.is_empty() { host } else { &server.name },
                    "about": about.join(" \u{b7} "),
                    "open": server.origin == *open,
                    "removable": server.origin != HOME,
                })
            })
            .collect();
        json!({ "all": all, "address": forums.address, "checking": forums.checking.is_some(), "trouble": forums.trouble })
    }

    /// The post whose menu is open, for the right mouse button or a long press.
    fn held(&self, room: Room) -> Value {
        let Some(id) = self
            .menu
            .as_deref()
            .and_then(|menu| menu.strip_prefix("held-")?.parse::<i64>().ok())
        else {
            return Value::Null;
        };
        let open = self.post(room);
        let under = open.into_iter().flat_map(|page| page.under.values());
        let on_page = open
            .into_iter()
            .flat_map(|page| std::iter::once(&page.post).chain(&page.replies));
        let listed = self.list(room).into_iter().flatten();
        let mut all = listed
            .chain(on_page)
            .chain(under.flat_map(|under| under.replies.iter().flatten()));
        let Some(post) = all.find(|post| id_of(post) == id) else {
            return Value::Null;
        };
        let name = post["author"]["username"].as_str();
        json!({
            "id": id,
            "href": format!("/posts/{id}"),
            "reply": !post["parent"].is_null(),
            "open": open.is_some_and(|page| page.id == id),
            "name": name,
            "profile": name.map(|name| format!("/users/{name}")),
        })
    }

    /// Admins, then members, twelve names together.
    fn roster(&self, online: &[Value]) -> Value {
        let people: Vec<&Value> = online
            .iter()
            .filter(|member| {
                member["username"]
                    .as_str()
                    .is_some_and(|name| !name.is_empty())
            })
            .collect();
        let (staff, members): (Vec<&Value>, Vec<&Value>) = people
            .iter()
            .partition(|member| matches!(member["role"].as_str(), Some("owner" | "admin")));
        let group = |key: &str, all: &[&Value], room: usize| {
            let heading = self.words.fill(key, &[("count", &all.len().to_string())]);
            let names: Vec<&Value> = all
                .iter()
                .take(room)
                .map(|member| &member["username"])
                .collect();
            (!all.is_empty()).then(|| json!({ "heading": heading, "names": names }))
        };
        let groups = [
            group("online.staff", &staff, ONLINE_NAMES),
            group(
                "online.members",
                &members,
                ONLINE_NAMES.saturating_sub(staff.len()),
            ),
        ];
        let groups: Vec<Value> = groups.into_iter().flatten().collect();
        let more = people.len().saturating_sub(ONLINE_NAMES);
        let more = (more > 0).then(|| {
            self.words
                .fill("online.more", &[("count", &more.to_string())])
        });
        json!({ "count": people.len(), "groups": groups, "more": more })
    }
}

/// A shortcut with its keys apart. Every script has its own colon.
fn shortcut(line: &str) -> Value {
    let (key, text) = line
        .split_once([':', '：', '፦', '՝'])
        .or_else(|| line.split_once(". "))
        .map_or((None, line), |(key, text)| (Some(key.trim()), text.trim()));
    json!({ "key": key, "text": text })
}

/// The post itself starts at the top of the window, a reply goes in the middle.
fn show(id: i64, page: i64) -> Step {
    Step::Show {
        id: format!("post-{id}"),
        spot: if id == page { Spot::Top } else { Spot::Middle },
    }
}

/// The number in "/posts/12".
fn post_in(path: &str) -> Option<i64> {
    let number = path.strip_prefix("/posts/")?;
    let digits =
        (1..=15).contains(&number.len()) && number.bytes().all(|byte| byte.is_ascii_digit());
    digits.then(|| number.parse().ok())?
}

/// A tag whose address works.
fn usable(slug: &str) -> bool {
    (2..=24).contains(&slug.len())
        && slug
            .bytes()
            .all(|byte| matches!(byte, b'a'..=b'z' | b'0'..=b'9' | b'-'))
}

/// The reader's pick, else the owner's for the whole forum, else the computer's.
fn choose(kept: &Kept, origin: &Url, computer: &[String], site: &Site) -> Words {
    let owners = Some(site.text("default_locale")).filter(|code| !code.is_empty());
    let own = if owners.is_none() { computer } else { &[] };
    let wanted = kept.language.as_deref().into_iter().chain(owners);
    let mut words = Words::new(wanted.chain(own.iter().map(String::as_str)));
    let place = kept.place(&origin.origin().ascii_serialization());
    words.set_site(
        place.map_or("", |place| &place.server.name),
        site.fact("site-tagline"),
        site.fact("site-footer"),
    );
    words
}

#[cfg(test)]
mod tests {
    use super::*;

    const WINDOW: Window = Window {
        now: Timestamp::UNIX_EPOCH,
        dark: false,
        room: Room::Two,
    };

    fn app() -> App {
        let origin = "https://forum.example".parse().expect("a url");
        App::new(origin, Kept::default(), vec!["en-US".into()])
    }

    /// What's in front in a window with room for one thing.
    fn place(app: &App) -> String {
        let view = app.view(&WINDOW);
        let place = view["pagePlace"].as_str().or(view["listPlace"].as_str());
        place.unwrap_or_default().to_owned()
    }

    fn browsed(steps: &[Step]) -> Option<&str> {
        match steps {
            [Step::Browse(url)] => Some(url.as_str()),
            _ => None,
        }
    }

    #[test]
    fn a_link_opens_here_when_the_app_has_the_page() {
        let mut app = app();
        let mut follow = |href: &str| app.act("openLink", &[href.into()], &WINDOW);
        for here in [
            "/c/help",
            "https://forum.example/c/polls?view=new",
            "/",
            "/suggestions",
        ] {
            assert!(
                matches!(follow(here)[..], [Step::Top(_), Step::Ask(Ask::Posts(_))]),
                "{here}"
            );
        }
        assert_eq!(
            follow("/posts/5#reply-9"),
            [Step::Top("post-5-0".into()), Step::Ask(Ask::Thread(5))]
        );
        assert_eq!(
            browsed(&follow("/posts/new")),
            Some("https://forum.example/posts/new")
        );
        assert_eq!(
            browsed(&follow("/c/nope")),
            Some("https://forum.example/c/nope")
        );
        assert_eq!(
            browsed(&follow("https://moss.example/x")),
            Some("https://moss.example/x")
        );
        assert_eq!(follow("file:///etc/passwd"), []);
        assert_eq!(follow("javascript:alert(1)"), []);
    }

    #[test]
    fn an_address_that_may_imitate_another_asks_first() {
        let mut app = app();
        assert_eq!(
            app.act(
                "openLink",
                &["https://\u{430}pple.example/x".into()],
                &WINDOW
            ),
            []
        );
        let shown = app.view(&WINDOW)["leaving"].as_str().map(str::to_owned);
        assert!(shown.is_some_and(|host| host.starts_with("xn--")));
        app.act("goBack", &[], &WINDOW);
        assert_eq!(app.act("goOn", &[], &WINDOW), [], "going back means it");
        app.act(
            "openLink",
            &["https://\u{430}pple.example/x".into()],
            &WINDOW,
        );
        assert!(browsed(&app.act("goOn", &[], &WINDOW)).is_some());
        assert!(app.view(&WINDOW)["leaving"].is_null());
    }

    #[test]
    fn the_theme_follows_the_computer_until_you_choose() {
        let mut app = app();
        assert!(app.dark(true) && !app.dark(false));
        assert_eq!(app.act("switchTheme", &[], &WINDOW), [Step::Keep]);
        assert_eq!(app.kept().theme.as_deref(), Some("dark"));
        app.act("switchTheme", &[], &WINDOW);
        assert_eq!(app.kept().theme, None);
    }

    #[test]
    fn one_menu_at_a_time_and_a_press_closes_it() {
        let mut app = app();
        let menu = |app: &App| app.view(&WINDOW)["menu"].clone();
        app.act("toggleMenu", &["browse".into()], &WINDOW);
        app.act("toggleMenu", &["post-3".into()], &WINDOW);
        assert_eq!(menu(&app), "post-3");
        app.act("copyLink", &[json!(3.0)], &WINDOW);
        assert_eq!(menu(&app), Value::Null);
        assert_eq!(app.view(&WINDOW)["copied"], 3);
    }

    #[test]
    fn a_language_changes_every_text_at_once() {
        let mut app = app();
        let answer = Site::read("<meta name=\"site-name\" content=\"Frogs\">");
        app.receive(&Ask::Site, Ok(Answer::Site(answer)));
        app.act("setLanguage", &["de".into()], &WINDOW);
        let view = app.view(&WINDOW);
        assert_eq!(view["language"], "de");
        assert_ne!(view["words"]["common.signIn"], "sign in");
        assert_eq!(app.title(), "Frogs", "the forum keeps its name");
    }

    #[test]
    fn who_is_online_shows_twelve_names() {
        let mut app = app();
        let member = |name: String, role: &str| json!({ "username": name, "role": role });
        let mut online: Vec<Value> = (0..14)
            .map(|index| member(format!("m{index}"), "member"))
            .collect();
        online.push(member("Wempo".into(), "owner"));
        app.receive(&Ask::Online, Ok(Answer::Online(online)));
        let shown = app.view(&WINDOW)["online"].clone();
        assert_eq!(shown["count"], 15);
        assert_eq!(shown["groups"][0]["names"], json!(["Wempo"]));
        assert_eq!(
            shown["groups"][1]["names"].as_array().map(Vec::len),
            Some(11)
        );
        assert_eq!(shown["more"], "+3 more");
    }

    fn post(id: i64, replies: &[i64]) -> Value {
        let replies: Vec<Value> = replies.iter().map(|id| json!({ "id": id })).collect();
        json!({ "id": id, "parent": null, "replies": replies })
    }

    fn open(app: &mut App, address: &str, post: Value) -> Vec<Step> {
        app.act("openLink", &[address.into()], &WINDOW);
        let id = id_of(&post);
        app.receive(&Ask::Thread(id), Ok(Answer::Thread(post)))
    }

    #[test]
    fn a_post_opens_on_top_of_the_list_and_back_goes_back() {
        let mut app = app();
        let steps = open(&mut app, "/posts/5#reply-9", post(5, &[8, 9]));
        assert_eq!(
            steps,
            [Step::Keep, Step::Ask(Ask::Tags(5)), show(9, 5)],
            "it asks for the tags and shows the reply the link is about"
        );
        assert_eq!(place(&app), "post-5-0");
        app.act("copyLink", &[json!(9)], &WINDOW);
        assert_eq!(app.address(9), "/posts/5#reply-9");
        open(&mut app, "/posts/9", post(9, &[]));
        assert_eq!(place(&app), "post-9-1");
        app.act("close", &[], &WINDOW);
        assert_eq!(place(&app), "post-5-0");
        app.act("back", &[], &WINDOW);
        assert_eq!(place(&app), "feed");
        assert!(app.view(&WINDOW)["thread"].is_null());
        assert_eq!(app.act("nextCard", &[], &WINDOW), []);
        assert!(app.view(&WINDOW)["trouble"].is_null());
    }

    #[test]
    fn the_search_box_searches_the_way_the_forum_does() {
        let mut app = app();
        let page = |off: &str| {
            let page = format!("<meta name=\"site-modules-off\" content=\"{off}\">");
            Ok(Answer::Site(Site::read(&page)))
        };
        app.receive(&Ask::Site, page("polls,search"));
        app.act("typed", &["search".into(), " soup ".into()], &WINDOW);
        assert_eq!(app.view(&WINDOW)["wanted"], " soup ", "it stays as typed");
        let steps = app.act("search", &[], &WINDOW);
        let [Step::Top(_), Step::Ask(ask @ Ask::Search(_))] = &steps[..] else {
            panic!("{steps:?}");
        };
        assert_eq!(place(&app), "search-1");
        assert_eq!(app.view(&WINDOW)["search"]["status"], "loading");
        let found = json!({ "users": [], "replies": [], "posts": [{ "id": 7, "body": "soup" }] });
        app.receive(ask, Ok(Answer::Search(found)));
        let view = app.view(&WINDOW);
        assert_eq!(view["foundPosts"][0]["id"], 7);
        assert_eq!(view["posts"], json!([]), "the list waits behind it");

        // Reading one and going back finds the results again.
        open(&mut app, "/posts/7", post(7, &[]));
        assert!(app.view(&WINDOW)["search"].is_null());
        app.act("back", &[], &WINDOW);
        assert_eq!(app.view(&WINDOW)["foundPosts"][0]["id"], 7);

        app.receive(&Ask::Site, page("polls"));
        app.act("search", &[], &WINDOW);
        assert_eq!(app.view(&WINDOW)["search"]["full"], true);
        app.act("typed", &["search".into(), "".into()], &WINDOW);
        app.act("search", &[], &WINDOW);
        assert_eq!(app.view(&WINDOW)["search"]["asked"], false);
    }

    #[test]
    fn a_late_answer_does_not_land_in_another_search() {
        let mut app = app();
        let first = app.act("openLink", &["/?q=soup".into()], &WINDOW);
        app.act("openLink", &["/?q=bread".into()], &WINDOW);
        let Some(Step::Ask(ask)) = first.last() else {
            panic!("{first:?}");
        };
        app.receive(ask, Err(ForumError::Network("no internet".into())));
        assert_eq!(app.view(&WINDOW)["search"]["status"], "loading");
        app.act("back", &[], &WINDOW);
        assert_eq!(app.view(&WINDOW)["search"]["status"], "failed");
        assert_eq!(app.act("reload", &[], &WINDOW).len(), 1);
    }

    #[test]
    fn the_filter_hides_replies_without_the_words() {
        let mut app = app();
        let reply = |id: i64, body: &str| json!({ "id": id, "body": body });
        let replies = [
            reply(8, "Hot soup"),
            reply(9, "a secret: ||soup||"),
            reply(10, "soup, but cold"),
        ];
        let post = json!({ "id": 5, "parent": null, "replies": replies });
        open(&mut app, "/posts/5", post);
        app.act("typed", &["filter".into(), "SOUP  hot".into()], &WINDOW);
        let shown = |app: &App| app.view(&WINDOW)["thread"].clone();
        assert_eq!(shown(&app)["replies"].as_array().map(Vec::len), Some(1));
        assert_eq!(shown(&app)["filter"]["matches"], "1 of 3 replies matches");
        app.act("typed", &["filter".into(), "soup".into()], &WINDOW);
        assert_eq!(shown(&app)["replies"].as_array().map(Vec::len), Some(2));
        assert_eq!(app.act("key", &["j".into()], &WINDOW), [show(8, 5)]);
        assert_eq!(app.act("key", &["j".into()], &WINDOW), [show(10, 5)]);
        app.act("clearFilter", &[], &WINDOW);
        assert_eq!(shown(&app)["replies"].as_array().map(Vec::len), Some(3));
        assert!(shown(&app)["filter"]["matches"].is_null());
    }

    #[test]
    fn escape_closes_one_thing_at_a_time() {
        let mut app = app();
        open(&mut app, "/posts/5", post(5, &[]));
        app.act("key", &["?".into()], &WINDOW);
        assert_eq!(
            app.view(&WINDOW)["help"][0],
            json!({ "key": "G then H", "text": "go to the home page" })
        );
        app.act("switchKeys", &[], &WINDOW);
        app.act("key", &["escape".into()], &WINDOW);
        assert_eq!(app.view(&WINDOW)["help"], Value::Null);
        app.act("toggleMenu", &["browse".into()], &WINDOW);
        app.act("key", &["x".into()], &WINDOW);
        assert_eq!(app.view(&WINDOW)["menu"], "browse", "x does nothing");
        app.act("key", &["escape".into()], &WINDOW);
        assert_eq!(place(&app), "post-5-0");
        app.act("key", &["escape".into()], &WINDOW);
        assert_eq!(place(&app), "feed");
        assert_eq!(app.act("key", &["/".into()], &WINDOW), [], "switched off");
    }

    const BIG: Window = Window {
        room: Room::Three,
        ..WINDOW
    };

    fn with_posts(ids: &[i64]) -> App {
        let mut app = app();
        let posts = ids
            .iter()
            .map(|id| json!({ "id": id, "author": { "username": "Moss" } }));
        let page = FeedPage {
            posts: posts.collect(),
            next_before: None,
        };
        let Some(Step::Ask(ask)) = app.act("openView", &["latest".into()], &BIG).pop() else {
            panic!("nothing asked");
        };
        app.receive(&ask, Ok(Answer::Posts(page)));
        app
    }

    #[test]
    fn a_big_window_shows_the_list_beside_the_open_post() {
        let mut app = with_posts(&[5, 6, 7]);
        app.act("pick", &[json!(5)], &BIG);
        app.act("pick", &[json!(6)], &BIG);
        let view = app.view(&BIG);
        assert_eq!(view["posts"].as_array().map(Vec::len), Some(3));
        assert_eq!(
            (&view["listPlace"], &view["pagePlace"]),
            (&json!("feed"), &json!("post-6-0")),
            "the next pick takes the place of the last"
        );
        assert_eq!(
            app.view(&WINDOW)["posts"],
            json!([]),
            "in a smaller one it's covered"
        );

        let steps = app.act("key", &["down".into()], &BIG);
        assert_eq!(
            steps.last(),
            Some(&Step::Show {
                id: "slip-7".into(),
                spot: Spot::Near
            })
        );
        assert_eq!(
            app.act("key", &["down".into()], &BIG),
            [],
            "that was the last one"
        );
        app.act("key", &["up".into()], &BIG);
        assert_eq!(app.view(&BIG)["pagePlace"], "post-6-0");
        assert_eq!(
            app.act("key", &["end".into()], &BIG),
            [Step::Scroll {
                place: "post-6-0".into(),
                by: f32::INFINITY
            }]
        );
        assert_eq!(app.act("held", &["r".into()], &BIG).len(), 2, "both again");
        app.act("held", &["w".into()], &BIG);
        assert!(app.view(&BIG)["thread"].is_null());
        assert_eq!(app.act("held", &["0".into()], &BIG), []);
        app.act("held", &["3".into()], &BIG);
        assert_eq!(app.view(&BIG)["board"], "game-dev");
    }

    #[test]
    fn a_search_stays_in_the_list_while_you_read_what_it_found() {
        let mut app = with_posts(&[5]);
        let steps = app.act("openLink", &["/?q=soup".into()], &BIG);
        let Some(Step::Ask(ask)) = steps.last() else {
            panic!("{steps:?}")
        };
        let found = json!({ "users": [], "replies": [], "posts": [{ "id": 8 }, { "id": 9 }] });
        app.receive(ask, Ok(Answer::Search(found)));
        app.act("pick", &[json!(9)], &BIG);
        let view = app.view(&BIG);
        assert_eq!(
            (&view["listPlace"], &view["pagePlace"]),
            (&json!("search-1"), &json!("post-9-1"))
        );
        app.act("key", &["up".into()], &BIG);
        assert_eq!(app.view(&BIG)["pagePlace"], "post-8-1");
    }

    #[test]
    fn the_menu_of_a_post_knows_which_post() {
        let mut app = with_posts(&[5, 6]);
        app.act("openMenu", &[json!(6)], &BIG);
        let held = app.view(&BIG)["held"].clone();
        assert_eq!(
            (&held["href"], &held["profile"]),
            (&json!("/posts/6"), &json!("/users/Moss"))
        );
        app.act("close", &[], &BIG);
        assert!(app.view(&BIG)["held"].is_null());
        app.act("openMenu", &[json!(99)], &BIG);
        assert!(app.view(&BIG)["held"].is_null(), "that one isn't here");
    }

    #[test]
    fn what_you_have_not_read_yet_is_new() {
        let mut app = app();
        open(&mut app, "/posts/5", post(5, &[8]));
        assert!(
            app.view(&WINDOW)["thread"]["news"].is_null(),
            "not the first time"
        );
        app.act("back", &[], &WINDOW);
        open(&mut app, "/posts/5", post(5, &[8, 9]));
        let thread = app.view(&WINDOW)["thread"].clone();
        assert_eq!(thread["news"], "jump to 1 new reply");
        assert_eq!(thread["replies"][1]["firstNew"], true);
        let places = &app.kept().places;
        assert_eq!(places[1].seen, [(5, 9)]);
        assert_eq!(places[0].seen, [], "another forum has a post 5 too");
    }

    fn checked(origin: &str, version: &str) -> Result<Answer, ForumError> {
        Ok(Answer::Server(Server {
            origin: origin.into(),
            name: "Moss".into(),
            version: version.into(),
        }))
    }

    #[test]
    fn another_forum_opens_with_nothing_of_the_one_before() {
        let mut app = app();
        open(&mut app, "/posts/5", json!({ "id": 5, "replies": [] }));
        app.act("showForums", &[], &WINDOW);
        app.act(
            "typed",
            &["address".into(), "moss.example/c/help".into()],
            &WINDOW,
        );
        let check = Ask::Check("https://moss.example".into());
        assert_eq!(
            app.act("addForum", &[], &WINDOW),
            [Step::Ask(check.clone())]
        );
        assert_eq!(
            app.act("addForum", &[], &WINDOW),
            [],
            "asked once, not twice"
        );
        let steps = app.receive(&check, checked("https://moss.example", "1.0.0"));
        let moss: Url = "https://moss.example".parse().expect("a url");
        assert_eq!(steps[..2], [Step::Connect(moss), Step::Keep]);
        assert!(
            !steps.contains(&Step::Ask(Ask::Online)),
            "1.0 doesn't know who's here"
        );
        let view = app.view(&WINDOW);
        assert!(view["thread"].is_null() && view["forums"].is_null());
        assert_eq!(view["boards"], json!([]), "boards came later");
        assert_eq!(
            app.act("held", &["2".into()], &WINDOW),
            [],
            "not with a key either"
        );
        assert_eq!(view["can"]["sort"], false);
        assert_eq!(app.title(), "Moss");
        assert_eq!(app.kept().origin().as_str(), "https://moss.example/");
        app.act("removeForum", &["https://moss.example".into()], &WINDOW);
        assert_eq!(app.kept().origin().as_str(), "https://wempos-forum.com/");
        app.act("removeForum", &[HOME.into()], &WINDOW);
        assert_eq!(app.kept().places.len(), 2, "the first one always stays");
    }

    #[test]
    fn an_address_without_a_forum_says_so_and_stays() {
        let mut app = app();
        app.act("showForums", &[], &WINDOW);
        app.act(
            "typed",
            &["address".into(), "http://moss.example".into()],
            &WINDOW,
        );
        assert_eq!(app.act("addForum", &[], &WINDOW), []);
        assert!(app.view(&WINDOW)["forums"]["trouble"].is_string());
        app.act("typed", &["address".into(), "moss.example".into()], &WINDOW);
        app.act("addForum", &[], &WINDOW);
        let check = Ask::Check("https://moss.example".into());
        app.receive(&check, Err(ForumError::Server("nope".into())));
        assert_eq!(app.view(&WINDOW)["forums"]["trouble"], "nope");
        app.act("addForum", &[], &WINDOW);
        app.act("close", &[], &WINDOW);
        assert_eq!(
            app.receive(&check, checked("https://moss.example", "")),
            [],
            "closed means never mind"
        );
    }

    #[test]
    fn a_forum_that_does_not_say_its_version_gets_asked() {
        let mut app = app();
        let page = |build: &str| {
            Ok(Answer::Site(Site::read(&format!(
                "<meta name=\"app-build\" content=\"{build}\">"
            ))))
        };
        let check = Ask::Check("https://forum.example".into());
        assert_eq!(
            app.receive(&Ask::Site, page("")),
            [Step::Ask(check.clone())]
        );
        assert_eq!(
            app.receive(&check, checked("https://forum.example", "4.0.0")),
            [Step::Keep]
        );
        assert_eq!(app.view(&WINDOW)["can"]["sort"], false);
        assert_eq!(
            app.receive(&Ask::Site, page("5.3XTENDED@1a2b")),
            [Step::Keep]
        );
        assert_eq!(app.view(&WINDOW)["can"]["sort"], true, "it got newer");
    }
}
