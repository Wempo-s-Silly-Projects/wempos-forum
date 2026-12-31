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

use std::collections::{BTreeMap, HashMap, HashSet};
use std::hash::{BuildHasher, RandomState};

use jiff::Timestamp;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::bell::Bell;
use crate::card::{board_label, card, member, Look, Preview, BOARDS};
use crate::compose::{Attached, Mention, PollForm};
use crate::error::ForumError;
use crate::export::Export;
use crate::feed::{Feed, FeedPage, FeedRequest, Own, Status};
use crate::format;
use crate::keys::Keys;
use crate::lists::{is_tag, List, ListRequest};
use crate::live::Tune;
use crate::markup::tick;
use crate::math::Paper;
use crate::member::{is_staff, length, mark, react, vote, Change, Mark, Secret, Seen, To};
use crate::more::ExtraRequest;
use crate::picture::{Picture, Raw};
use crate::profile::Profile;
use crate::quote::Quote;
use crate::search::{Search, SearchRequest};
use crate::server::{clean_origin, one_line, version_in_page, Server, HOME};
use crate::session::BrowserTry;
use crate::settings::{Looks, Settings};
use crate::site::Site;
use crate::thread::{id_of, Thread, ENOUGH_TO_LIST, FEW};
use crate::words::Words;

mod banned;
mod board;
mod browser;
mod drafts;
mod extras;
mod fun;
mod home;
mod lists;
mod live;
mod menu;
mod more;
mod outbox;
mod panels;
mod profiles;
mod quote_card;
mod saved;
mod settings;
mod tools;
mod translate;

pub use banned::Appeal;
use banned::Ban;
use browser::Browser;
use drafts::Drafts;
pub use drafts::{Copy as DraftCopy, Draft, Written};
use extras::Over;
pub use fun::chime;
use fun::Fun;
use live::Live;
use outbox::{Outbox, Waiting};
use profiles::{WALL, WALL_MOST};
pub use saved::KeptPost;
use saved::Saved;
use tools::Toolbox;
use translate::{Translations, Wanted};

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
/// The text box for a new post. The one for a reply is "reply-" and the number
/// of what it answers.
const NEW: &str = "new";
const REPLY: &str = "reply-";
/// The ones for changing a post and for reporting it, with its number.
const EDIT: &str = "edit-";
const REPORT: &str = "report-";
const REASON_MOST: usize = 500;
/// So many minutes between two looks at the count on the bell.
const BELL_MINUTES: u32 = 5;
/// Boards only the forum's team starts posts on.
const TEAM_BOARDS: [&str; 2] = ["updates", "polls"];
/// How far a key scrolls, in heights of what's scrolled.
const LINE: f32 = 0.12;
const PAGE: f32 = 0.9;

/// What there is to know about a member. Their name is in the address, or
/// their number.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum About {
    Profile,
    Posts(i64),
    Wall(i64),
    /// Does the reader follow them?
    Following,
    Summary,
    /// Their answers to the owner's own questions.
    Fields,
    /// The reader's own year on the forum; None: the newest one.
    Year(Option<u16>),
    Card,
}

impl About {
    /// `name` is written as in the address of their page.
    pub fn address(self, name: &str) -> String {
        match self {
            Self::Profile => format!("/api/users/{name}"),
            Self::Posts(id) => format!("/api/users/{id}/threads"),
            Self::Wall(id) => format!("/api/users/{id}/wall"),
            Self::Following => format!("/api/users/{name}/follow"),
            Self::Summary => format!("/api/user-summary/{name}"),
            Self::Fields => format!("/api/user-fields/u/{name}"),
            Self::Year(None) => "/api/me/rewind".into(),
            Self::Year(Some(year)) => format!("/api/me/rewind?year={year}"),
            Self::Card => format!("/api/user-card/{name}"),
        }
    }
}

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
    /// What the features an owner can switch on say about these posts.
    Extra(ExtraRequest),
    /// The forum's tags, to pick some for this post.
    TagChoices(i64),
    Search(SearchRequest),
    /// Tags, the leaderboard and the others.
    List(ListRequest),
    /// The member's folders for saved posts.
    Folders,
    /// What the member hears about from each board.
    Watching,
    /// The newest pictures on show & tell.
    Showcase,
    /// Is there a forum at this address, and which version? Any forum's
    /// client can ask this.
    Check(String),
    /// Who is signed in?
    Who,
    SignIn {
        username: String,
        password: Secret,
    },
    /// The second step of signing in.
    Code {
        challenge: Secret,
        code: Secret,
    },
    /// Whether people sign in here through their browser.
    Door,
    /// The code the browser came back with.
    Redeem {
        tried: BrowserTry,
        code: Secret,
    },
    /// A banned member wants to come back.
    Appeal(Box<Appeal>),
    SignOut,
    Change(Change),
    /// The member's notifications.
    Bell,
    /// Make a picture for this text box ready to send. Nothing leaves the device.
    Prepare {
        name: String,
        file: Raw,
    },
    /// The GIFs members can use.
    Gallery,
    /// The answers the team saved.
    SavedReplies,
    /// What each board's new posts start with.
    Templates,
    /// Anything to keep in mind while answering this post?
    Hint(i64),
    /// What's behind this link. The forum goes and looks.
    Preview(String),
    /// A post in the language of the reader.
    Translation(Wanted),
    /// The forum's copy of what somebody writes.
    Draft(Draft),
    /// Which of these copies may the member still see?
    StillVisible(Vec<KeptPost>),
    /// Everything this member wrote and set here, in one file.
    Export,
    /// Drawn on this device; only the face comes from the forum.
    Quote(Quote),
    /// Did they stop typing in this box?
    Settle {
        name: String,
        turn: u64,
    },
    /// Only a moment: the number says what for.
    Pause(u64),
    /// What the live connection is about from here on.
    Tune(Tune),
    /// The next thing the live connection says. That can take a while.
    Live,
    /// Members whose name has this in it.
    Names {
        turn: u64,
        wanted: String,
    },
    About {
        name: String,
        what: About,
    },
    /// What a panel of the settings has to know.
    Setting {
        source: &'static str,
        path: String,
        /// Whose settings: `Settings::turn`.
        turn: u64,
    },
}

pub enum Answer {
    Site(Site),
    Door(bool),
    Posts(FeedPage),
    Online(Vec<Value>),
    Edits(Value),
    Thread(Value),
    Replies(Value),
    Tags(Value),
    Suggested(Value),
    Extra(Value),
    Search(Value),
    List(Value),
    Folders(Vec<Value>),
    /// To `Ask::Watching` and `Ask::Showcase`.
    Board(Value),
    /// To `Ask::Appeal`. None: it's sent. Some: it wants a code too, and why.
    Appeal(Option<String>),
    Server(Server),
    /// The member who is signed in.
    Member(Option<Value>),
    /// The password was right; what to send the code with.
    Code(Secret),
    Changed(Value),
    Bell(Vec<Value>),
    Prepared(Picture),
    Gallery(Vec<Value>),
    SavedReplies(Value),
    Templates(Value),
    Hint(Value),
    Preview(Value),
    /// Null: the forum has none.
    Translation(Value),
    /// Null: there is none.
    Draft(Value),
    StillVisible(Value),
    Export(Export),
    Quote(Picture),
    Paused,
    Names(Vec<Value>),
    About(Value),
    Setting(Value),
    /// What the live connection said. Null: it's closed.
    Live(Value),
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
    /// Wait on this computer for the browser to come back with an answer to
    /// this, and hand it to `App::listens` and `App::browser_said` (listen.rs).
    /// None: nobody waits any more.
    Listen(Option<BrowserTry>),
    Copy(String),
    /// The same for a secret: a phone doesn't show it while it's copied.
    CopySecret(String),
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
    Focus(String),
    /// Do to the text box with this name what `format::change` says for `kind`.
    Format {
        name: String,
        kind: String,
    },
    /// Let the reader pick pictures and hand them to `App::attach` with this name.
    Pick(String),
    /// Open the phone's own window for sharing.
    Share {
        title: String,
        address: Url,
    },
    /// Put the session away where the computer or phone keeps passwords, under
    /// this forum's address and this member's name; None: forget it.
    Session(Option<String>),
    /// Go on as a stranger: a new `ForumClient` for the same address, with
    /// nobody signed in. Answers of the one before don't count any more.
    Forget,
    /// The forum at this address left the list: take its session out too.
    Remove(Url),
    /// `kept()` changed: write it down for the next start.
    Keep,
    /// The copies of posts to read without a line: write them down for
    /// `App::read_saved`, away from backups. Empty: there are none, so nothing
    /// may stay behind.
    KeepSaved(String),
    /// Ask where this file goes, with its name as a start, and copy it there.
    Save(Export),
    /// Only for a window that doesn't share (`Window::shares`).
    CopyPicture(Picture),
    /// The sound of `chime`: something new came in.
    Chime,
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
    /// What you wrote and didn't send yet, by the name of its text box.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub drafts: BTreeMap<String, String>,
    /// When they were written, by the same names.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub written: BTreeMap<String, Written>,
    /// The id of the member who wrote them. Nobody else gets to see them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub writer: Option<i64>,
    /// The last try of what was sent and not answered: where to, the text and
    /// its key. The same text again is the same post, even after a new start.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub tries: BTreeMap<String, (To, String, String)>,
    /// It opened on the newest posts the last time.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub newest: bool,
    /// The GIFs the reader used last.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub gifs: Vec<String>,
    /// What the member looked for lately, the last one first.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub searches: Vec<String>,
    /// The cards on the first page the member put away, and when.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub away: BTreeMap<String, i64>,
    /// Replies written without a line, the oldest first.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub outbox: Vec<Waiting>,
    /// The badge the member was last seen with here, counted from the first.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub badge: Option<usize>,
}

impl Place {
    /// Whoever comes next must not find what this member left here.
    fn forget(&mut self) {
        self.drafts.clear();
        self.written.clear();
        self.tries.clear();
        self.gifs.clear();
        self.searches.clear();
        self.away.clear();
        self.outbox.clear();
        self.badge = None;
    }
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
    /// Posts stay in the language they were written in.
    pub untranslated: bool,
    /// Where the reader is on Mastodon.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mastodon: Option<String>,
    pub frame: Option<Frame>,
    /// The emoji the reader used last, and their skin tone.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub emoji: Vec<String>,
    pub tone: usize,
    pub looks: Looks,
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
                ..Place::default()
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
    /// It has a window of its own for sharing (`Step::Share`).
    pub shares: bool,
}

/// What's open on top of the list.
enum Page {
    Post(Box<Thread>),
    Profile(Box<Profile>),
    Search(Search),
    List(Box<List>),
    Bell(Bell),
    /// The groups of the settings.
    Settings,
    /// One of those groups, with its panels.
    Group(&'static str),
}

impl Page {
    /// It opens beside the list, not instead of it.
    fn is_read(&self) -> bool {
        match self {
            Self::Post(_) | Self::Profile(_) | Self::Group(_) => true,
            Self::List(page) => page.kind.is_text(),
            _ => false,
        }
    }
}

/// A question before something that can't be undone.
#[derive(Clone)]
enum Asking {
    Delete {
        post: i64,
        reply: bool,
    },
    /// Throw away what's in this text box.
    Discard(String),
    /// Put the board's starting text over the new post.
    StartOver,
    Block {
        member: i64,
        name: String,
    },
    /// The same for one from before.
    Toss(String),
    DropFolder {
        folder: i64,
        name: String,
    },
    /// Nobody has to agree to this post any more.
    StopPolicy(i64),
    Unblock {
        member: i64,
        name: String,
    },
    /// The member's own account.
    DropAccount,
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

/// The sign-in while it's open.
#[derive(Default)]
struct Door {
    username: String,
    password: String,
    code: String,
    /// The password was right, and this goes along with the code.
    challenge: Option<Secret>,
    busy: bool,
    trouble: Option<String>,
    /// The account behind that name is banned.
    ban: Option<Ban>,
    /// The forum couldn't say which sign-in it has.
    unanswered: bool,
}

/// A text on its way to the forum.
#[derive(Default)]
struct Sending {
    busy: bool,
    trouble: Option<String>,
    /// It's there and waits for somebody to look at it.
    said: Option<String>,
}

/// What was there before a like or a vote the forum didn't answer yet.
#[derive(Clone, Copy)]
enum Before {
    Reaction(Option<&'static str>),
    Vote(Option<i64>),
    Mark(Mark, bool),
}

/// What the forum says about itself: which parts are on, its name, its colours.
#[derive(Clone, Copy, PartialEq, Eq)]
enum AboutSite {
    Asked,
    /// There was no line.
    Failed,
    Here,
}

pub struct App {
    origin: Url,
    kept: Kept,
    /// The computer's languages, the favorite first.
    languages: Vec<String>,
    words: Words,
    site: Site,
    about_site: AboutSite,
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
    /// What to type for bold and the others is open, under the box.
    format_help: bool,
    forums: Option<Forums>,
    /// The list of all replies to jump to is open.
    jumping: bool,
    online: Option<Vec<Value>>,
    unfolded: HashSet<i64>,
    spoilers: HashMap<i64, Vec<usize>>,
    /// What's opened or closed inside a post: boxes, footnotes and trees.
    pressed: HashMap<i64, HashSet<String>>,
    /// The posts of yours a tick is on its way for.
    ticking: HashSet<i64>,
    /// The code that was just copied.
    copied_code: Option<String>,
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
    /// Something went well.
    said: Option<String>,
    me: Option<Value>,
    /// The forum didn't say yet who is signed in.
    unsure: bool,
    door: Option<Door>,
    browser: Browser,
    /// A new post is being written, for this board.
    writing: Option<String>,
    /// What the post says that's being changed.
    body: String,
    /// The text box for changing or reporting a post, while it's open.
    about: Option<String>,
    asking: Option<Asking>,
    minutes: u32,
    sending: HashMap<String, Sending>,
    changing: HashMap<(i64, Option<Mark>), Before>,
    /// What goes along with the text in a box, by its name.
    attached: HashMap<String, Attached>,
    poll_form: PollForm,
    /// A window on top of the text.
    over: Option<Over>,
    /// How many galleries opened, so each one has a place of its own.
    galleries: u64,
    mention: Option<Mention>,
    /// Counts what's typed, so a slow answer never covers a newer one.
    turn: u64,
    /// What's in the text box for the Mastodon server.
    mastodon: String,
    mastodon_wrong: bool,
    tools: Toolbox,
    /// The member's folders for saved posts.
    folders: Vec<Value>,
    board: board::Boards,
    extras: more::Extras,
    settings: Settings,
    outbox: Outbox,
    live: Live,
    translations: Translations,
    drafts: Drafts,
    saved: Saved,
    fun: Fun,
    /// Where the tour is.
    tour: Option<usize>,
    /// How much room there was the last time the reader did something.
    room: Room,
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
            about_site: AboutSite::Asked,
            feed: Feed::default(),
            pages: Vec::new(),
            searches: 0,
            wanted: String::new(),
            keys: Keys::default(),
            help: false,
            format_help: false,
            forums: None,
            jumping: false,
            online: None,
            unfolded: HashSet::new(),
            spoilers: HashMap::new(),
            pressed: HashMap::new(),
            ticking: HashSet::new(),
            copied_code: None,
            edits: HashMap::new(),
            menu: None,
            picture: None,
            leaving: None,
            copied: None,
            trouble: None,
            said: None,
            me: None,
            unsure: true,
            door: None,
            browser: Browser::default(),
            writing: None,
            about: None,
            asking: None,
            minutes: 0,
            sending: HashMap::new(),
            body: String::new(),
            changing: HashMap::new(),
            attached: HashMap::new(),
            poll_form: PollForm::default(),
            over: None,
            galleries: 0,
            mention: None,
            turn: 0,
            mastodon: String::new(),
            mastodon_wrong: false,
            tools: Toolbox::default(),
            folders: vec![],
            board: board::Boards::default(),
            extras: more::Extras::default(),
            settings: Settings::default(),
            outbox: Outbox::default(),
            live: Live::default(),
            translations: Translations::default(),
            drafts: Drafts::default(),
            saved: Saved::default(),
            fun: Fun::default(),
            tour: None,
            room: Room::Phone,
        }
    }

    pub fn start(&mut self) -> Vec<Step> {
        let newest = self.started_with_newest();
        let mut steps = vec![
            Step::Ask(Ask::Site),
            Step::Ask(Ask::Posts(self.feed.open(None, newest))),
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
        let mut steps = self.hang_up();
        let mut kept = std::mem::take(&mut self.kept);
        let saved = self.take_saved();
        kept.forum = Some(origin.to_owned());
        steps.extend(self.stop_trying());
        let browser = std::mem::take(&mut self.browser).moved();
        *self = Self::new(url.clone(), kept, std::mem::take(&mut self.languages));
        self.browser = browser;
        self.give_saved(saved);
        steps.extend([Step::Connect(url), Step::Keep]);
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
        let gone = origin.parse().map(Step::Remove);
        let mut steps: Vec<Step> = gone.into_iter().collect();
        steps.extend(self.drop_copies_from(origin));
        if open {
            steps.extend(self.switch(HOME));
        } else {
            steps.push(Step::Keep);
        }
        steps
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
        steps.extend(self.extras_again());
        if self.about_site != AboutSite::Here {
            self.about_site = AboutSite::Here;
            steps.extend(self.start_at_home());
            steps.extend(self.open_drafts());
        }
        steps
    }

    /// Once a minute while the window is in use: who's online now, and now and
    /// then if there's something new for the member.
    pub fn minute(&mut self) -> Vec<Step> {
        self.minutes += 1;
        // The live connection says both by itself.
        let live = self.live.is_up();
        let bell = !live && self.me.is_some() && self.minutes.is_multiple_of(BELL_MINUTES);
        let has = !live && self.server().has("GET /api/presence");
        // The answers to its questions are given on the website.
        let who = self.unsure || bell || self.owes_answers();
        let asks = [who.then_some(Ask::Who), has.then_some(Ask::Online)];
        self.outbox.wake();
        let waiting = self.send_waiting();
        let asks = asks.into_iter().flatten().map(Step::Ask);
        self.live.someone_is_here();
        asks.chain(waiting).chain(self.tune()).collect()
    }

    /// The forum has a few questions before this member can post. The website
    /// asks them: what they say is a matter for the law, not for an app.
    fn owes_answers(&self) -> bool {
        let missing = self.me.as_ref().map(|me| &me["facts"]["missing"]);
        missing
            .and_then(Value::as_array)
            .is_some_and(|missing| !missing.is_empty())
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

    /// "close" has something to close. Without it, a phone's back button leaves the app.
    pub fn can_go_back(&self) -> bool {
        self.is_covered() || self.menu.is_some() || self.is_reading()
    }

    /// Something lies over the whole window, so the keys for what's behind it
    /// have to wait.
    fn is_covered(&self) -> bool {
        self.leaving.is_some()
            || self.door.is_some()
            || self.asking.is_some()
            || self.about.is_some()
            || self.over.is_some()
            || self.writing.is_some()
            || self.forums.is_some()
            || self.picture.is_some()
            || self.tour.is_some()
            || self.fun.toy
            || self.help
    }

    /// Somebody is signed in, or on their way in.
    pub fn is_taken(&self) -> bool {
        self.me.is_some() || self.is_knocking()
    }

    /// The forum already knows something of the open sign-in.
    fn is_knocking(&self) -> bool {
        let door = self.door.as_ref();
        door.is_some_and(|door| door.ban.is_none() && (door.busy || door.challenge.is_some()))
    }

    /// Closes the sign-in. One that's halfway must not finish behind your back.
    fn shut(&mut self) -> Vec<Step> {
        let halfway = self.is_knocking();
        self.door = None;
        let mut steps: Vec<Step> = self.stop_trying().into_iter().collect();
        if !halfway {
            return steps;
        }
        self.translations.forget_asked();
        steps.push(Step::Forget);
        steps.extend(self.everything());
        steps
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

    /// The color of the words and the room there is, for math.
    pub(crate) fn paper(&self, window: &Window) -> Paper {
        let strong = self.kept.looks.contrast.as_deref() == Some("on");
        let ink = match (self.dark(window.dark), strong) {
            (false, false) => "24364a",
            (true, false) => "e8e4d8",
            (false, true) => "000000",
            (true, true) => "ffffff",
        };
        let room = if window.room == Room::Phone {
            17.0
        } else {
            30.0
        };
        let owner = self.site.text("default_text_size");
        let scale = self.kept.looks.scale(owner);
        // Twice what a computer's screen has comes out smooth.
        let dots = if window.shares { 48 } else { 32 };
        Paper {
            ink,
            room,
            scale,
            dots,
        }
    }

    /// What the screen's `act.something(...)` calls do.
    pub fn act(&mut self, name: &str, with: &[Value], window: &Window) -> Vec<Step> {
        self.end_party();
        let mut steps = self.do_act(name, with, window);
        steps.extend(self.tune());
        steps.extend(self.translate());
        let in_front = match self.pages.last() {
            Some(Page::Group(key)) => Some(*key),
            _ => None,
        };
        self.settings.moved(in_front);
        steps
    }

    fn do_act(&mut self, name: &str, with: &[Value], window: &Window) -> Vec<Step> {
        let first = with.first().unwrap_or(&Value::Null);
        let text = first.as_str();
        let id = first.as_f64().map(|id| id as i64);
        self.room = window.room;
        if name == "typed" {
            let said = |at: usize| with.get(at).and_then(Value::as_str);
            if let Some(name) = text.filter(|name| Self::is_setting(name)) {
                return self.typed_setting(name, said(1).unwrap_or_default());
            }
            self.typed(text, said(1));
            let is_text =
                |name: &&str| *name == NEW || name.starts_with(REPLY) || name.starts_with(EDIT);
            let Some(name) = text.filter(is_text) else {
                return vec![];
            };
            let mut steps = self.look_for_names(name, said(2));
            steps.extend(self.wrote(name));
            steps.extend(self.ask_for_hint(name, said(1).unwrap_or_default()));
            return steps;
        }
        if name == "pickedPart" {
            self.typed_tool("part", text.unwrap_or_default());
            return vec![];
        }
        // Names came up, and this key is about them.
        if name == "mentionKey" {
            return self.mention_key(text.unwrap_or_default());
        }
        self.mention = None;
        self.copied = None;
        self.copied_code = None;
        self.trouble = None;
        self.said = None;
        let menu = self.menu.take();
        if name == "dropWaiting" {
            return self.drop_waiting(text.unwrap_or_default());
        }
        if let Some(steps) = self.act_on_home(name, first, window) {
            return steps;
        }
        if let Some(steps) = self.act_on_translations(name, first) {
            return steps;
        }
        if let Some(steps) = self.act_on_drafts(name, first) {
            return steps;
        }
        if let Some(steps) = self.act_on_quote_card(name, first) {
            return steps;
        }
        if let Some(steps) = self.act_on_extras(name, with, window) {
            return steps;
        }
        if let Some(steps) = self.act_on_tools(name, with, window) {
            return steps;
        }
        if let Some(steps) = self.act_on_profiles(name, with) {
            return steps;
        }
        if let Some(steps) = self.act_on_board(name, first) {
            return steps;
        }
        if let Some(steps) = self.act_on_lists(name, with) {
            return steps;
        }
        if let Some(steps) = self.act_on_more(name, with, window) {
            return steps;
        }
        if let Some(steps) = self.act_on_settings(name, with, window) {
            return steps;
        }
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
            ("openBoard", Some(board), _) => self.open(Some(board.to_owned()), false),
            ("openBoard", ..) => self.open_home(),
            ("openView", Some(view), _) => self.open_view(view),
            ("openLink", Some(href), _) => self.follow(href),
            // A page of this forum the app has no screen for.
            ("openOutside", Some(path), _) => {
                let page = self.origin.join(path).ok();
                let page = page.filter(|page| page.origin() == self.origin.origin());
                page.into_iter().map(Step::Browse).collect()
            }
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
            ("format", Some(name), _) => self.format(name, with.get(1).and_then(Value::as_str)),
            ("formatHelp", ..) => {
                self.format_help = !self.format_help;
                vec![]
            }
            ("held", Some(key), _) => {
                self.menu = menu;
                // In a box to write in, Ctrl and a letter is about the text.
                let writing = with.get(1).and_then(Value::as_str);
                let steps = writing.map(|name| self.format(name, format::for_key(key)));
                if let Some(steps) = steps.filter(|steps| !steps.is_empty()) {
                    return steps;
                }
                if self.is_covered() {
                    return vec![];
                }
                match key {
                    "f" | "k" => self.go_find(),
                    "n" => self.start_post(),
                    "r" => self.refresh(window.room),
                    "w" => {
                        self.close_page();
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
            ("signIn", ..) if self.way_in() == "browser" => self.open_browser(),
            ("signIn", ..) => self.sign_in(),
            ("copySignIn", ..) => self.copy_sign_in(),
            ("sendAppeal", ..) => self.send_appeal(),
            ("signOut", ..) => vec![Step::Ask(Ask::SignOut)],
            ("react", _, Some(id)) => self.react(id, with.get(1).and_then(Value::as_str)),
            ("vote", _, Some(id)) => {
                let option = with.get(1).and_then(Value::as_f64);
                self.vote(id, option.map(|option| option as i64))
            }
            ("mark", _, Some(id)) => {
                let mark = with.get(1).and_then(Value::as_str).and_then(Mark::named);
                let on = with.get(2).and_then(Value::as_bool);
                let mark = mark.zip(on);
                mark.map_or_else(Vec::new, |(mark, on)| self.mark(id, mark, on))
            }
            ("edit", _, Some(id)) => self.edit(id),
            ("report", _, Some(id)) => self.write_about(REPORT, id),
            ("delete", _, Some(post)) => {
                let reply = self.copies(post).any(|post| post["parent"].is_object());
                self.asking = Some(Asking::Delete { post, reply });
                vec![]
            }
            ("yes", ..) => self.go_ahead(),
            ("openNotice", _, Some(id)) => self.open_notice(id),
            ("readAll", ..) => self.read_all(),
            ("switchUnread", ..) => {
                if let Some(bell) = self.bell_mut() {
                    bell.unread_only = !bell.unread_only;
                }
                vec![]
            }
            ("startPost", ..) => self.start_post(),
            ("pickBoard", Some(board), _) => {
                // What you wrote stays; what the last board put there goes.
                if self.is_untouched() {
                    if let Some(place) = self.place_mut() {
                        place.drafts.remove(NEW);
                    }
                }
                self.writing = Some(board.to_owned());
                vec![Step::Focus(NEW.into())]
            }
            ("send", Some(draft), _) => self.send(draft),
            ("goOn", ..) => self.leaving.take().into_iter().map(Step::Browse).collect(),
            ("back", ..) if self.is_covered() => vec![],
            ("back", ..) => {
                self.close_page();
                vec![]
            }
            ("closePosts", ..) => {
                self.close_reading();
                vec![]
            }
            ("closeSearch", ..) => {
                self.pages.retain(|page| !matches!(page, Page::Search(_)));
                self.wanted.clear();
                vec![]
            }
            ("startSearch", ..) => {
                let mut steps = self.look_for("", self.site.is_on("search"), "", "");
                steps.push(Step::Focus("search".into()));
                steps
            }
            // The Escape key closes what's in front, one thing at a time.
            ("close", ..) if self.door.is_some() && self.leaving.is_none() => self.shut(),
            ("close", ..) => {
                let open = self.leaving.take().is_some()
                    || self.tour.take().is_some()
                    || std::mem::take(&mut self.fun.toy)
                    || self.asking.take().is_some()
                    || self.over.take().is_some()
                    || self.put_down()
                    || self.writing.take().is_some()
                    || self.forums.take().is_some()
                    || self.picture.take().is_some()
                    || std::mem::take(&mut self.help)
                    || menu.is_some();
                if !open {
                    self.close_page();
                }
                vec![]
            }
            ("goBack", ..)
                if self.asking.take().is_some()
                    || self.over.take().is_some()
                    || self.put_down() =>
            {
                vec![]
            }
            ("goBack", ..) => {
                self.leaving = None;
                self.tour = None;
                self.fun.toy = false;
                self.picture = None;
                self.help = false;
                self.forums = None;
                self.writing = None;
                self.shut()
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
            ("pressIn", _, Some(id)) => {
                if let Some(name) = with.get(1).and_then(Value::as_str) {
                    let pressed = self.pressed.entry(id).or_default();
                    if !pressed.remove(name) {
                        pressed.insert(name.to_owned());
                    }
                }
                vec![]
            }
            ("tickBox", _, Some(id)) => {
                let number = with.get(1).and_then(Value::as_f64);
                let done = with.get(2) == Some(&Value::Bool(true));
                self.tick_box(id, number, done)
            }
            // For a feed reader: the newest posts, or only the open board's.
            ("copyFeed", ..) => {
                let board = self.feed.board.as_deref().filter(|_| self.pages.is_empty());
                let path = board.map_or("/feed.xml".into(), |id| format!("/c/{id}/feed.xml"));
                self.said = Some(self.words.fill("render.linkCopied", &[]));
                let link = self.origin.join(&path);
                link.into_iter()
                    .map(|link| Step::Copy(link.into()))
                    .collect()
            }
            ("copyCode", Some(code), _) => {
                self.copied_code = Some(code.to_owned());
                vec![Step::Copy(code.to_owned())]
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
            ("search", ..) => self.find(),
            ("key", Some(key), _) if self.secret_key(key) => vec![],
            ("key", Some(key), _) => match self.keys.read(key, window.now, !self.kept.no_keys) {
                Some(act) if act != "close" && self.is_covered() => vec![],
                Some("home") => self.follow("/"),
                Some("search") => self.go_find(),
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
                let aside = self.pages.iter_mut().rev().find(|page| !page.is_read());
                let more = match aside {
                    Some(Page::Search(page)) => Some(page.load_more().map(Ask::Search)),
                    Some(Page::List(page)) => Some(page.load_more().map(Ask::List)),
                    _ => None,
                };
                if let Some(more) = more {
                    return more.into_iter().map(Step::Ask).collect();
                }
                let more = self.feed.load_more();
                more.into_iter()
                    .map(|more| Step::Ask(Ask::Posts(more)))
                    .collect()
            }
            ("toTop", ..) => vec![Step::Top(FEED.into())],
            ("reload", Some("post"), _) => self.reload_reading(),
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

    /// What's open beside the list: a post, somebody's page or the rules.
    fn reading(&self, room: Room) -> Option<&Page> {
        self.seen(room).find(|page| page.is_read())
    }

    /// Closes what's in front. A group beside the list of groups goes with it.
    fn close_page(&mut self) {
        let gone = self.pages.pop();
        let beside = self.room == Room::Three && matches!(gone, Some(Page::Group(_)));
        if beside && matches!(self.pages.last(), Some(Page::Settings)) {
            self.pages.pop();
        }
    }

    fn close_reading(&mut self) {
        while self.pages.last().is_some_and(Page::is_read) {
            self.pages.pop();
        }
    }

    /// The post that is open.
    fn post(&self, room: Room) -> Option<&Thread> {
        match self.reading(room)? {
            Page::Post(page) => Some(page),
            _ => None,
        }
    }

    /// What's there instead of the list of posts.
    fn aside(&self, room: Room) -> Option<&Page> {
        self.seen(room).find(|page| !page.is_read())
    }

    /// The search that is open.
    fn search(&self, room: Room) -> Option<&Search> {
        match self.aside(room)? {
            Page::Search(page) => Some(page),
            _ => None,
        }
    }

    fn bell(&self, room: Room) -> Option<&Bell> {
        match self.aside(room)? {
            Page::Bell(page) => Some(page),
            _ => None,
        }
    }

    fn bell_mut(&mut self) -> Option<&mut Bell> {
        self.pages.iter_mut().rev().find_map(|page| match page {
            Page::Bell(page) => Some(page),
            _ => None,
        })
    }

    /// What the list of posts is, if the reader sees it: nothing covers it.
    fn list(&self, room: Room) -> Option<Vec<&Value>> {
        if let Some(search) = self.search(room) {
            return Some(search.posts().collect());
        }
        if self.aside(room).is_some() {
            return Some(vec![]);
        }
        (room == Room::Three || self.pages.is_empty()).then(|| self.feed.shown().collect())
    }

    /// Opens a post of the list beside it, instead of the one that was open.
    fn pick(&mut self, id: i64) -> Vec<Step> {
        self.close_reading();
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
        let place = self.reading_place(room);
        let place = place.unwrap_or_else(|| self.list_place(room));
        vec![Step::Scroll { place, by }]
    }

    /// Ctrl+1 is everything, Ctrl+2 to Ctrl+8 are the boards.
    fn numbered(&mut self, number: &str) -> Vec<Step> {
        match number.parse::<usize>() {
            Ok(1) => self.open_home(),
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

    fn reload_reading(&mut self) -> Vec<Step> {
        let ask = match self.pages.iter_mut().rev().find(|page| page.is_read()) {
            Some(Page::Post(page)) => {
                **page = Thread::new(page.id, None);
                Ask::Thread(page.id)
            }
            Some(Page::Profile(page)) => {
                **page = Profile::new(&page.name);
                Ask::About {
                    name: page.name.clone(),
                    what: About::Profile,
                }
            }
            Some(Page::List(page)) => Ask::List(page.start()),
            Some(Page::Group(key)) => {
                let key = *key;
                return self.ask_group(key);
            }
            _ => return vec![],
        };
        vec![Step::Ask(ask)]
    }

    fn reload_list(&mut self) -> Vec<Step> {
        for page in self.pages.iter_mut().rev() {
            match page {
                Page::Search(page) => {
                    let asked = page.start().map(Ask::Search);
                    return asked.into_iter().map(Step::Ask).collect();
                }
                Page::List(page) if !page.kind.is_text() => {
                    return vec![Step::Ask(Ask::List(page.start()))]
                }
                Page::Bell(bell) => {
                    if matches!(bell.status, Status::Failed(_)) {
                        bell.status = Status::Loading;
                    }
                    return vec![Step::Ask(Ask::Bell)];
                }
                Page::Settings => return vec![],
                Page::Post(_) | Page::Profile(_) | Page::List(_) | Page::Group(_) => {}
            }
        }
        let mut steps = vec![Step::Ask(Ask::Posts(self.feed.reload()))];
        steps.extend(self.ask_for_folders());
        steps.extend(self.ask_about_board());
        steps
    }

    /// Everything on the screen again.
    fn refresh(&mut self, room: Room) -> Vec<Step> {
        let list = self.list(room).is_some();
        let reading = self.reading(room).is_some();
        let mut steps = if list { self.reload_list() } else { vec![] };
        if reading {
            steps.extend(self.reload_reading());
        }
        steps
    }

    /// A formatting button. Only the window knows what's selected in the box.
    fn format(&self, name: &str, kind: Option<&str>) -> Vec<Step> {
        let is_post = name == NEW || name.starts_with(REPLY) || name.starts_with(EDIT);
        let Some(kind) = kind.filter(|_| is_post) else {
            return vec![];
        };
        vec![Step::Format {
            name: name.to_owned(),
            kind: kind.to_owned(),
        }]
    }

    /// Somebody typed in a text box: which one, and what's in it now.
    fn typed(&mut self, name: Option<&str>, text: Option<&str>) {
        let text = text.unwrap_or_default().to_owned();
        match (name, self.pages.last_mut()) {
            (Some("search"), _) => self.wanted = text,
            (Some("username" | "password" | "code" | "appeal"), _) => {
                if let Some(door) = &mut self.door {
                    match name {
                        Some("username") => door.username = text,
                        Some("password") => door.password = text,
                        Some("code") => door.code = text,
                        _ => door.write_appeal(text),
                    }
                }
            }
            (Some(draft), _)
                if draft == NEW
                    || [REPLY, EDIT, REPORT, WALL]
                        .iter()
                        .any(|kind| draft.starts_with(kind)) =>
            {
                let draft = draft.to_owned();
                // An empty box stays empty, also where there's a text to start with.
                let can_be_empty =
                    draft.starts_with(EDIT) || draft == NEW && self.template().is_some();
                if let Some(place) = self.place_mut() {
                    if text.is_empty() && !can_be_empty {
                        place.drafts.remove(&draft);
                    } else {
                        place.drafts.insert(draft, text);
                    }
                }
            }
            (Some(name), _) if name.starts_with("poll-") => self.typed_poll(name, text),
            (Some(name @ ("emoji" | "saved" | "part-new")), _) => self.typed_tool(name, &text),
            (Some("mastodon"), _) => {
                self.mastodon = text;
                self.mastodon_wrong = false;
            }
            (Some("address"), _) => {
                if let Some(forums) = &mut self.forums {
                    forums.address = text;
                }
            }
            (Some("filter"), Some(Page::Post(page))) => page.filter = text,
            (Some(name @ ("in-list" | "in-saved" | "folder")), _) => self.typed_in_list(name, text),
            (Some("more"), _) => self.typed_more(text),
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
                return vec![Step::Focus("filter".into())];
            }
            ("jumpToNew", _) => {
                return vec![Step::Show {
                    id: "new".into(),
                    spot: Spot::Top,
                }]
            }
            ("answer", Some(id)) => {
                page.answering = Some(id).filter(|id| *id != page.id);
                let name = format!("{REPLY}{id}");
                let draft = self.open_draft(&name);
                return write_steps(name).into_iter().chain(draft).collect();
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
        match self.aside(room) {
            Some(Page::Bell(_)) => "bell".into(),
            Some(Page::Search(page)) => format!("search-{}", page.turn),
            Some(Page::List(page)) => format!("list-{}", page.turn),
            Some(Page::Settings) => "settings".into(),
            _ => FEED.into(),
        }
    }

    /// The name of what's open beside the list.
    fn reading_place(&self, room: Room) -> Option<String> {
        match self.reading(room)? {
            Page::Post(page) => Some(self.post_place(page)),
            Page::Profile(page) => Some(self.profile_place(page)),
            Page::List(page) => Some(format!("list-{}", page.turn)),
            Page::Group(key) => Some(settings::group_place(key)),
            _ => None,
        }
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
        let me = self.me.as_ref().map(id_of);
        let Some(page) = self.page(id) else {
            return vec![];
        };
        let is_copy = page.saved_at.is_some();
        let again = page.status == Status::Ready && !is_copy;
        let is_gone = matches!(answer, Err(ForumError::Http(403 | 404 | 410, _)));
        let offline = matches!(answer, Err(ForumError::Network(_)));
        if let (true, Err(error)) = (again || is_copy && !is_gone, &answer) {
            // What's here is better than nothing.
            page.offline = is_copy && offline;
            if !is_copy {
                self.trouble = Some(error.message());
            }
            return is_gone
                .then(|| self.drop_copy(id))
                .flatten()
                .into_iter()
                .collect();
        }
        let copied = match &answer {
            Ok(post) => self.save_copy_of(id, post),
            Err(_) => is_gone.then(|| self.drop_copy(id)).flatten(),
        };
        let copy = offline.then(|| self.copy_of(id)).flatten();
        let Some(page) = self.page(id) else {
            return vec![];
        };
        page.offline = offline;
        page.saved_at = copy.as_ref().map(|(_, at)| *at);
        let answer = copy.map_or(answer, |(post, _)| Ok(post));
        let shown = page.receive(answer);
        if page.status != Status::Ready || page.saved_at.is_some() {
            return copied.into_iter().collect();
        }
        page.me = me;
        let (newest, is_reply) = (page.newest(), page.is_reply());
        let seen = self.remember(id, newest);
        if let Some(page) = self.page(id).filter(|_| !again) {
            page.seen = seen;
        }
        let mut steps = vec![Step::Keep];
        steps.extend(copied);
        let is_open = |page: &Page| matches!(page, Page::Post(page) if page.id == id && self.may_answer(page));
        if !again && self.pages.iter().any(is_open) {
            steps.extend(self.open_draft(&format!("{REPLY}{id}")));
        }
        if !is_reply {
            if self.server().has("GET /api/posts/{post}/tags") {
                steps.push(Step::Ask(Ask::Tags(id)));
            }
            if self.site.opted_in("suggested-topics") {
                steps.push(Step::Ask(Ask::Suggested(id)));
            }
        }
        steps.extend(self.ask_about_page(id));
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
            _ => None,
        })
    }

    /// Answers what's left to do with it.
    pub fn receive(&mut self, ask: &Ask, answer: Result<Answer, ForumError>) -> Vec<Step> {
        // A pause is over without anybody answering.
        let there_is_a_line = answer.is_ok()
            && !matches!(
                ask,
                Ask::Pause(_)
                    | Ask::Settle { .. }
                    | Ask::Tune(_)
                    | Ask::Prepare { .. }
                    | Ask::Quote(_)
            );
        if matches!((ask, &answer), (Ask::Site, Err(ForumError::Network(_)))) {
            self.about_site = AboutSite::Failed;
        }
        let closed = matches!(&answer, Err(error) if browser::is_captcha(error));
        if let Some(steps) = closed.then(|| self.receive_captcha()).flatten() {
            return steps;
        }
        let answer = answer.map_err(|error| self.say_closed(error));
        let mut steps = self.take_in(ask, answer);
        if closed {
            steps.extend(self.find_way_in());
        }
        steps.extend(self.ring());
        if there_is_a_line {
            steps.extend(self.send_waiting());
            steps.extend(self.line_is_back());
        }
        steps.extend(self.tune());
        steps.extend(self.translate());
        steps
    }

    fn take_in(&mut self, ask: &Ask, answer: Result<Answer, ForumError>) -> Vec<Step> {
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
                let mut new: Vec<i64> = replies
                    .iter()
                    .flat_map(|page| page["replies"].as_array().into_iter().flatten())
                    .map(id_of)
                    .collect();
                let again = before.is_none().then(|| self.asked_for(*to)).flatten();
                let Some(page) = self.posts().find(|page| page.id == *to || page.has(*to)) else {
                    return vec![];
                };
                let is_news = page.id == *to && before.is_none();
                if is_news {
                    new.retain(|reply| !page.has(*reply));
                }
                let received = page.receive_replies(*to, *before, replies);
                if is_news {
                    new.retain(|reply| page.has(*reply));
                }
                let (id, newest) = (page.id, page.newest());
                if is_news {
                    self.remember(id, newest);
                }
                match received {
                    Ok(shown) => {
                        let mut steps = self.ask_about_cards(&new);
                        steps.extend(again.and_then(|reply| self.ask_again(*to, reply)));
                        steps.extend(shown.map(|reply| show(reply, id)));
                        return steps;
                    }
                    Err(trouble) => self.trouble = Some(trouble),
                }
            }
            (Ask::Live, answer) => return self.heard(answer),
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
                return self.ask_for_solved(false);
            }
            (Ask::Extra(asked), answer) => self.receive_extra(asked, answer),
            (Ask::TagChoices(post), answer) => self.receive_tag_choices(*post, answer),
            (Ask::List(request), answer) => return self.receive_list(request, answer),
            (Ask::Folders, Ok(Answer::Folders(folders))) => self.folders = folders,
            (Ask::Watching, answer) => self.receive_watching(answer),
            (Ask::Showcase, answer) => self.receive_showcase(answer),
            (Ask::Posts(request), answer) => {
                let page = answer.and_then(|answer| match answer {
                    Answer::Posts(page) => Ok(page),
                    _ => Err(ForumError::Json("not a list of posts".into())),
                });
                self.trouble = self.feed.receive(request, page).or(self.trouble.take());
                return self.ask_for_solved(request.is_first());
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
            (Ask::SignIn { .. } | Ask::Code { .. } | Ask::Redeem { .. }, answer) => {
                return self.receive_door(answer);
            }
            (Ask::Door, answer) => return self.receive_way_in(answer),
            (Ask::Appeal(appeal), answer) => return self.receive_appeal(appeal, answer),
            // Asked before somebody signed in, and answered after.
            (Ask::Who, Ok(Answer::Member(None))) if self.me.is_some() => {}
            (Ask::Who, Ok(Answer::Member(member))) => {
                self.unsure = false;
                let Some(member) = member else {
                    let mut steps = vec![Step::Session(None)];
                    steps.extend(self.drop_copies(None));
                    steps.extend(self.say_late());
                    return steps;
                };
                if self.me.as_ref().map(id_of) == Some(id_of(&member)) {
                    let news = self.unread() < unread_of(&member);
                    self.me = Some(member);
                    self.follow_account();
                    let bell = self.bell_mut().filter(|_| news);
                    return bell.map(|_| Step::Ask(Ask::Bell)).into_iter().collect();
                }
                let mut steps = self.welcome(member);
                // Opened before anybody knew who's reading.
                steps.extend(self.profiles_again());
                steps.extend(self.extras_again());
                return steps;
            }
            (Ask::SignOut, Ok(_)) => return self.leave(None),
            (Ask::SignOut, Err(error)) => self.trouble = Some(error.message()),
            (Ask::Bell, answer) => {
                let items = answer.and_then(|answer| match answer {
                    Answer::Bell(items) => Ok(items),
                    _ => Err(ForumError::Json("not a list of notifications".into())),
                });
                let unread = items.as_ref().ok().map(|items| {
                    let unread = items.iter().filter(|item| item["read"] != true);
                    unread.count() as u64
                });
                let Some(bell) = self.bell_mut() else {
                    return vec![];
                };
                self.trouble = bell.receive(items).or(self.trouble.take());
                if let Some(unread) = unread {
                    self.set_unread(unread);
                }
            }
            (Ask::Prepare { name, file }, answer) => {
                return self.receive_prepared(name, file, answer);
            }
            (Ask::Gallery, answer) => self.receive_gallery(answer),
            (Ask::SavedReplies, answer) => self.receive_saved(answer),
            (Ask::Templates, Ok(Answer::Templates(all))) => {
                self.tools.templates = serde_json::from_value(all).unwrap_or_default();
            }
            (Ask::Hint(post), Ok(Answer::Hint(found))) => self.receive_hint(*post, &found),
            (Ask::Preview(address), answer) => self.receive_preview(address, answer),
            (Ask::Translation(wanted), answer) => self.receive_translation(wanted, answer),
            (Ask::Export, answer) => return self.receive_export(answer),
            (Ask::Quote(asked), answer) => self.receive_quote_card(asked, answer),
            (Ask::StillVisible(asked), answer) => {
                return self.receive_visible(asked, answer);
            }
            (Ask::Draft(asked), answer) => return self.receive_draft(asked, answer),
            (Ask::Settle { name, turn }, _) => {
                return self.settled(name, *turn).into_iter().collect();
            }
            (Ask::Pause(turn), _) => return self.after_pause(*turn),
            (Ask::Names { turn, .. }, answer) => self.receive_names(*turn, answer),
            (Ask::About { name, what }, answer) => return self.receive_about(name, *what, answer),
            (Ask::Change(change), answer) => return self.receive_change(change, answer),
            (Ask::Setting { source, turn, .. }, answer) => {
                return self.receive_setting(source, *turn, answer);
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
        self.close_all();
        let mut steps = vec![
            Step::Top(FEED.into()),
            Step::Ask(Ask::Posts(self.feed.open(board, newest))),
        ];
        steps.extend(self.ask_about_board());
        steps
    }

    fn close_all(&mut self) {
        self.pages.clear();
        self.edits.clear();
        self.unfolded.clear();
        self.spoilers.clear();
        self.pressed.clear();
        self.translations.forget_failed();
        let previews = &mut self.tools.previews;
        previews.retain(|_, preview| !matches!(preview, Preview::Failed));
    }

    /// Opens the sign-in.
    fn knock(&mut self) -> Vec<Step> {
        self.door = Some(Door::default());
        self.look_at_door()
    }

    /// Sends the password, or the code of the second step.
    fn sign_in(&mut self) -> Vec<Step> {
        // Enter does the same in every box of this window.
        if self.door.as_ref().is_some_and(|door| door.ban.is_some()) {
            return self.send_appeal();
        }
        let Some(door) = self.door.as_mut().filter(|door| !door.busy) else {
            return vec![];
        };
        let username = door.username.trim().to_owned();
        let code = door.code.trim().to_owned();
        let ask = match &door.challenge {
            None if username.is_empty() || door.password.is_empty() => return vec![],
            Some(_) if code.is_empty() => return vec![],
            None => Ask::SignIn {
                username,
                password: Secret(door.password.clone()),
            },
            Some(challenge) => Ask::Code {
                challenge: challenge.clone(),
                code: Secret(code),
            },
        };
        door.busy = true;
        door.trouble = None;
        vec![Step::Ask(ask)]
    }

    /// Somebody is signed in. What another member left unsent goes.
    fn welcome(&mut self, member: Value) -> Vec<Step> {
        let mut steps = vec![Step::Session(name_of(&member))];
        let writer = member["id"].as_i64();
        steps.extend(self.drop_copies(writer));
        self.me = Some(member);
        self.notice_app_session();
        self.follow_account();
        self.extras.forget();
        self.settings.forget();
        self.drafts = Drafts::default();
        if let Some(place) = self.place_mut().filter(|place| place.writer != writer) {
            place.forget();
            // The first one here may have picked theirs on another forum.
            let another = place.writer.is_some();
            place.writer = writer;
            if another {
                (self.kept.emoji, self.kept.tone) = (vec![], 0);
            }
            self.sending.clear();
            self.attached.clear();
            self.poll_form = PollForm::default();
            steps.push(Step::Keep);
        }
        steps.extend(self.open_drafts());
        steps
    }

    fn receive_door(&mut self, answer: Result<Answer, ForumError>) -> Vec<Step> {
        match (answer, &mut self.door) {
            (Ok(Answer::Member(Some(member))), _) => {
                self.door = None;
                self.unsure = false;
                let mut steps = self.welcome(member);
                steps.extend(self.everything());
                steps
            }
            (Ok(Answer::Code(challenge)), Some(door)) => {
                *door = Door {
                    challenge: Some(challenge),
                    ..Door::default()
                };
                vec![Step::Focus("code".into())]
            }
            (Err(ForumError::Banned(answer)), Some(door)) => {
                (door.busy, door.trouble) = (false, None);
                door.ban = Some(Ban::read(&answer));
                vec![]
            }
            (Err(error), Some(door)) => {
                door.busy = false;
                door.trouble = Some(error.message());
                vec![]
            }
            // Closed in between.
            _ => vec![],
        }
    }

    /// Not signed in any more, because the member said so or the forum did.
    fn leave(&mut self, why: Option<String>) -> Vec<Step> {
        self.me = None;
        self.writing = None;
        self.about = None;
        self.asking = None;
        self.over = None;
        self.mention = None;
        self.sending.clear();
        self.changing.clear();
        self.ticking.clear();
        self.tools = Toolbox::default();
        self.wanted.clear();
        self.folders.clear();
        self.board = board::Boards::default();
        self.extras.forget();
        self.settings.forget();
        self.drafts = Drafts::default();
        self.stop_waiting();
        // The next one needs a connection of their own.
        let mut steps = self.hang_up();
        steps.extend(self.drop_copies(None));
        self.close_all();
        self.translations.forget_asked();
        self.door = why.map(|why| Door {
            trouble: Some(why),
            ..Door::default()
        });
        if self.door.is_none() {
            if let Some(place) = self.place_mut() {
                place.forget();
            }
            self.attached.clear();
            self.poll_form = PollForm::default();
            self.kept.mastodon = None;
            (self.kept.emoji, self.kept.tone) = (vec![], 0);
        }
        // What was still being made ready doesn't come any more.
        for attached in self.attached.values_mut() {
            attached.preparing = 0;
        }
        let newest = self.starts_with_newest();
        let list = if self.feed.own.is_some() {
            self.feed.open(None, newest)
        } else {
            self.feed.reload()
        };
        steps.extend([
            Step::Session(None),
            Step::Forget,
            Step::Keep,
            Step::Ask(Ask::Posts(list)),
        ]);
        if self.door.is_some() {
            steps.extend(self.look_at_door());
        }
        steps
    }

    /// The window couldn't put the session away: this is the last time it's here.
    pub fn not_kept(&mut self) {
        self.trouble = Some(self.words.fill("account.notKept", &[]));
    }

    /// Everything that's open again, for somebody else's eyes. It stays on the
    /// screen until the new one is here.
    fn everything(&mut self) -> Vec<Step> {
        let mut steps = vec![Step::Ask(Ask::Posts(self.feed.reload()))];
        steps.extend(self.ask_about_board());
        steps.extend(self.pages.iter_mut().filter_map(|page| {
            let ask = match page {
                Page::Post(page) => Some(Ask::Thread(page.id)),
                Page::Search(page) => page.start().map(Ask::Search),
                Page::List(page) => Some(Ask::List(page.start())),
                Page::Bell(_) => Some(Ask::Bell),
                Page::Profile(page) => Some(Ask::About {
                    name: page.name.clone(),
                    what: About::Profile,
                }),
                Page::Settings | Page::Group(_) => None,
            };
            ask.map(Step::Ask)
        }));
        steps.extend(self.settings_again());
        steps
    }

    /// What the reader's list knows about this forum.
    fn place_mut(&mut self) -> Option<&mut Place> {
        let origin = self.origin.origin().ascii_serialization();
        let mut places = self.kept.places.iter_mut();
        places.find(|place| place.server.origin == origin)
    }

    fn draft(&self, name: &str) -> &str {
        let place = self.kept.place(&self.origin.origin().ascii_serialization());
        let draft = place.and_then(|place| place.drafts.get(name));
        // Nothing typed yet: what the post says now, or what its board starts with.
        let is_open = name.starts_with(EDIT) && self.about.as_deref() == Some(name);
        let start = match name {
            NEW => self.template().unwrap_or_default(),
            _ if is_open => &self.body,
            _ => "",
        };
        draft.map_or(start, String::as_str)
    }

    /// Every copy of this post that's here: in the list, in a search, on a page.
    fn copies(&mut self, id: i64) -> impl Iterator<Item = &mut Value> {
        let open = self.pages.iter_mut().flat_map(|page| match page {
            Page::Post(page) => page.cards_mut().collect::<Vec<_>>(),
            Page::Search(page) => page.posts_mut().collect(),
            Page::Bell(_) | Page::Profile(_) | Page::List(_) | Page::Settings | Page::Group(_) => {
                vec![]
            }
        });
        let all = self.feed.posts.iter_mut().chain(open);
        all.filter(move |post| id_of(post) == id)
    }

    /// What the member thinks of a post. The same button again takes it back.
    fn react(&mut self, id: i64, value: Option<&str>) -> Vec<Step> {
        if self.me.is_none() {
            return self.knock();
        }
        let value = ["like", "dislike"]
            .into_iter()
            .find(|name| value == Some(name));
        let is_on = self
            .copies(id)
            .any(|post| post["viewerReaction"].as_str() == value);
        let wanted = value.filter(|_| !is_on);
        if wanted.is_none() && !self.server().has("DELETE /api/posts/{post}/reaction") {
            return vec![];
        }
        self.change(id, Before::Reaction(wanted))
    }

    fn vote(&mut self, id: i64, option: Option<i64>) -> Vec<Step> {
        if self.me.is_none() {
            return self.knock();
        }
        self.change(id, Before::Vote(option))
    }

    /// Shows it right away and tells the forum. Likes and votes go one at a time
    /// for each post, and so does each mark.
    fn change(&mut self, id: i64, wanted: Before) -> Vec<Step> {
        let mark = match wanted {
            Before::Mark(mark, _) => Some(mark),
            _ => None,
        };
        if self.changing.contains_key(&(id, mark)) {
            return vec![];
        }
        let Some(before) = self.put(id, wanted) else {
            return vec![];
        };
        self.changing.insert((id, mark), before);
        let change = match wanted {
            Before::Reaction(value) => Change::React { post: id, value },
            Before::Vote(option) => Change::Vote { post: id, option },
            Before::Mark(mark, on) => Change::Mark { post: id, mark, on },
        };
        vec![Step::Ask(Ask::Change(change))]
    }

    /// Answers what was there before.
    fn put(&mut self, id: i64, wanted: Before) -> Option<Before> {
        let copies = self.copies(id).map(|post| match wanted {
            Before::Reaction(value) => Before::Reaction(react(post, value)),
            Before::Vote(option) => Before::Vote(vote(post, option)),
            Before::Mark(which, on) => Before::Mark(which, mark(post, which, on)),
        });
        copies.last()
    }

    /// Saves, follows or mutes a post, or takes it back: what the menu said.
    /// Not every copy knows (a search result doesn't say if it's saved).
    fn mark(&mut self, id: i64, which: Mark, on: bool) -> Vec<Step> {
        if self.me.is_none() {
            return self.knock();
        }
        self.change(id, Before::Mark(which, on))
    }

    /// Opens the box to change one of the member's own posts.
    fn edit(&mut self, id: i64) -> Vec<Step> {
        let body = self.body_of(id).filter(|_| !self.ticking.contains(&id));
        let Some(body) = body else {
            return vec![];
        };
        self.body = body;
        self.write_about(EDIT, id)
    }

    fn write_about(&mut self, kind: &str, id: i64) -> Vec<Step> {
        if self.me.is_none() {
            return self.knock();
        }
        let name = format!("{kind}{id}");
        self.about = Some(name.clone());
        vec![Step::Focus(name)]
    }

    fn body_of(&mut self, id: i64) -> Option<String> {
        // The list can be older than the page, or the other way around.
        let newest = self.copies(id).filter(|post| post["body"].is_string());
        let newest = newest.max_by_key(|post| {
            let edited = post["editedAt"].as_str();
            edited.and_then(|time| time.parse::<Timestamp>().ok())
        });
        newest.and_then(|post| post["body"].as_str().map(str::to_owned))
    }

    /// Closes the box for changing or reporting, or asks first when that would
    /// lose what's in it. False: there was none.
    fn put_down(&mut self) -> bool {
        let Some(name) = self.about.clone() else {
            return false;
        };
        if name.starts_with(REPORT) {
            // As on the website, it's still there when you come back.
            self.about = None;
            return true;
        }
        let post = name.strip_prefix(EDIT).and_then(|id| id.parse().ok());
        let before = post.and_then(|id| self.body_of(id));
        let is_busy = self.sending.get(&name).is_some_and(|sending| sending.busy);
        let now = self.draft(&name);
        let is_same =
            now.trim().is_empty() || before.is_some_and(|before| before.trim() == now.trim());
        if is_busy {
            self.about = None;
        } else if is_same {
            self.discard(&name);
        } else {
            self.asking = Some(Asking::Discard(name));
        }
        true
    }

    fn discard(&mut self, name: &str) {
        self.about = None;
        self.sending.remove(name);
        if let Some(place) = self.place_mut() {
            place.drafts.remove(name);
        }
    }

    /// The answer to the question is yes.
    fn go_ahead(&mut self) -> Vec<Step> {
        match self.asking.take() {
            Some(Asking::Delete { post, .. }) => vec![Step::Ask(Ask::Change(Change::Delete(post)))],
            Some(Asking::Discard(name)) => {
                self.discard(&name);
                vec![Step::Keep]
            }
            Some(Asking::Toss(name)) => self.toss_draft(&name),
            Some(Asking::StartOver) => self.empty_new(),
            Some(Asking::Block { member, name }) => {
                vec![Step::Ask(Ask::Change(Change::Block { member, name }))]
            }
            Some(Asking::DropFolder { folder, .. }) => {
                vec![Step::Ask(Ask::Change(Change::DropFolder(folder)))]
            }
            Some(Asking::StopPolicy(post)) => self.stop_policy(post),
            Some(Asking::Unblock { member, name }) => self.unblock(member, &name),
            Some(Asking::DropAccount) => self.drop_account(),
            None => vec![],
        }
    }

    fn unread(&self) -> u64 {
        self.me.as_ref().map(unread_of).unwrap_or_default()
    }

    fn set_unread(&mut self, count: u64) {
        if let Some(me) = &mut self.me {
            me["unreadNotifications"] = json!(count);
        }
    }

    fn open_bell(&mut self) -> Vec<Step> {
        if self.me.is_none() {
            return self.knock();
        }
        self.close_all();
        self.pages.push(Page::Bell(Bell::default()));
        vec![Step::Top("bell".into()), Step::Ask(Ask::Bell)]
    }

    /// Reads a notification and opens the post it's about.
    fn open_notice(&mut self, id: i64) -> Vec<Step> {
        let Some(opened) = self.bell_mut().and_then(|bell| bell.open(id)) else {
            return vec![];
        };
        self.set_unread(self.unread().saturating_sub(opened.unread));
        let seen = opened
            .seen
            .map(|seen| Step::Ask(Ask::Change(Change::Seen(seen))));
        let mut steps: Vec<Step> = seen.into_iter().collect();
        if let Some((post, reply)) = opened.post {
            self.close_reading();
            steps.extend(self.open_post(post, reply));
        }
        steps
    }

    fn read_all(&mut self) -> Vec<Step> {
        if let Some(bell) = self.bell_mut() {
            bell.read_all();
        }
        self.set_unread(0);
        vec![Step::Ask(Ask::Change(Change::Seen(Seen::All)))]
    }

    /// The boards this member may start a post on.
    fn own_boards(&self) -> Vec<(&'static str, &'static str)> {
        let staff = self.me.as_ref().is_some_and(is_staff);
        let all = self
            .boards()
            .filter(|(id, ..)| staff || !TEAM_BOARDS.contains(id));
        all.map(|(id, label, _)| (*id, *label)).collect()
    }

    fn start_post(&mut self) -> Vec<Step> {
        if self.me.is_none() {
            return self.knock();
        }
        let boards = self.own_boards();
        let here = self.feed.board.as_deref();
        let here = boards.iter().find(|(id, _)| Some(*id) == here);
        let board = here.or(boards.first()).map_or("", |(id, _)| id);
        self.writing = Some(board.to_owned());
        // An empty box from the last time may start with something again.
        if self.is_untouched() {
            if let Some(place) = self.place_mut() {
                place.drafts.remove(NEW);
            }
        }
        let mut steps = vec![Step::Focus(NEW.into())];
        steps.extend(self.ask_for_templates());
        steps.extend(self.open_draft(NEW));
        steps
    }

    /// Sends what's in a text box.
    fn send(&mut self, name: &str) -> Vec<Step> {
        let body = self.draft(name).trim().to_owned();
        // The button knows, but a key can send as well.
        let (long, most) = self.room_in(name);
        if body.is_empty() || long > most || self.me.is_none() {
            return vec![];
        }
        if let Some(steps) = self.send_to_member(name, &body) {
            return steps;
        }
        for kind in [EDIT, REPORT] {
            if let Some(Ok(post)) = name.strip_prefix(kind).map(str::parse) {
                return self.send_about(kind, name, post, body);
            }
        }
        let to = match name.strip_prefix(REPLY).map(str::parse) {
            Some(Ok(to)) => {
                let Some(page) = self.posts().next().map(|page| page.id) else {
                    return vec![];
                };
                To::Reply { to, page }
            }
            _ => {
                let Some(board) = self.writing.clone() else {
                    return vec![];
                };
                To::Board(Some(board).filter(|board| !board.is_empty()))
            }
        };
        let attached = self.attached.entry(name.to_owned()).or_default();
        let sending = self.sending.entry(name.to_owned()).or_default();
        if sending.busy || attached.preparing > 0 {
            return vec![];
        }
        *sending = Sending {
            busy: true,
            ..Sending::default()
        };
        (attached.trouble, attached.said) = (None, None);
        let (pictures, gifs) = (attached.pictures.clone(), attached.gifs.clone());
        // Other pictures make it another post.
        let mark = attached.mark();
        let whole = if mark.is_empty() {
            body.clone()
        } else {
            format!("{body}\0{mark}")
        };
        let mut key = once();
        if let Some(place) = self.place_mut() {
            let last = place.tries.get(name);
            if let Some((_, _, before)) = last.filter(|(at, text, _)| *at == to && *text == whole) {
                key.clone_from(before);
            }
            let this = (to.clone(), whole, key.clone());
            place.tries.insert(name.to_owned(), this);
        }
        // Written down first: whatever happens from here on, it's the same post.
        let change = Change::Write {
            to,
            body,
            key,
            pictures,
            gifs,
        };
        vec![Step::Keep, Step::Ask(Ask::Change(change))]
    }

    /// Sends a changed post or a report.
    fn send_about(&mut self, kind: &str, name: &str, post: i64, body: String) -> Vec<Step> {
        let before = self.body_of(post);
        let is_same = before.is_some_and(|before| before.trim() == body);
        if kind == EDIT && is_same {
            self.discard(name);
            return vec![Step::Keep];
        }
        let sending = self.sending.entry(name.to_owned()).or_default();
        if sending.busy {
            return vec![];
        }
        *sending = Sending {
            busy: true,
            ..Sending::default()
        };
        let change = if kind == EDIT {
            Change::Edit { post, body }
        } else {
            Change::Report { post, reason: body }
        };
        vec![Step::Keep, Step::Ask(Ask::Change(change))]
    }

    /// A tick saves the whole text, like an edit does, so the same checks and
    /// history apply.
    fn tick_box(&mut self, post: i64, number: Option<f64>, done: bool) -> Vec<Step> {
        let sending = self.sending.get(&format!("{EDIT}{post}"));
        let is_changing = sending.is_some_and(|sending| sending.busy);
        // The page in front is the last one.
        let shown = self.copies(post).filter(|copy| copy["body"].is_string());
        let Some(shown) = shown.last().map(|copy| copy.clone()) else {
            return vec![];
        };
        if is_changing || !self.is_own(&shown) {
            return vec![];
        }
        let body = self.body_of(post).unwrap_or_default();
        if shown["body"] != body.as_str() {
            // Pressed in an older text: that one must not be saved over the
            // new one, and the box can be another one by now.
            for copy in self.copies(post) {
                copy["body"] = body.as_str().into();
            }
            return vec![];
        }
        let made = number.and_then(|number| tick(&body, number as usize, done));
        let Some(body) = made.filter(|_| self.ticking.insert(post)) else {
            return vec![];
        };
        vec![Step::Ask(Ask::Change(Change::Tick { post, body }))]
    }

    fn is_own(&self, post: &Value) -> bool {
        let me = self.me.as_ref().map(id_of);
        me.is_some() && post["author"]["id"].as_i64() == me
    }

    /// The forum took it: the box closes, unless something new is in it by now.
    fn taken(&mut self, name: &str, body: &str, key: &str) -> Vec<Step> {
        self.sending.remove(name);
        if self.draft(name).trim() == body {
            let is_open = self.about.as_deref() == Some(name);
            let other = self.about.take().filter(|_| !is_open);
            self.discard(name);
            self.about = other;
        }
        self.said = Some(self.words.fill(key, &[]));
        vec![Step::Keep]
    }

    fn not_sent(&mut self, name: String, error: &ForumError) -> Vec<Step> {
        let is_about = name.starts_with(EDIT) || name.starts_with(REPORT);
        let is_closed = is_about && self.about.as_deref() != Some(&name);
        let sending = self.sending.entry(name).or_default();
        sending.busy = false;
        sending.trouble = Some(error.message());
        if is_closed {
            self.trouble = Some(error.message());
        }
        vec![Step::Keep]
    }

    /// A post is gone, with everything that hung on it.
    fn deleted(&mut self, id: i64) -> Vec<Step> {
        self.pages
            .retain(|page| !matches!(page, Page::Post(page) if page.id == id));
        self.feed.posts.retain(|post| id_of(post) != id);
        for page in self.posts() {
            page.remove(id);
        }
        self.said = Some(self.words.fill("profile.postDeleted", &[]));
        let copy = self.drop_copy(id);
        self.everything().into_iter().chain(copy).collect()
    }

    fn receive_change(&mut self, change: &Change, answer: Result<Answer, ForumError>) -> Vec<Step> {
        let answer = answer.and_then(|answer| match answer {
            Answer::Changed(answer) => Ok(answer),
            _ => Err(ForumError::Json("not what it did".into())),
        });
        if let Change::Setting(setting) = change {
            return self.setting_changed(setting, answer);
        }
        if let Err(ForumError::Http(401, why)) = &answer {
            return self.leave(Some(why.clone()));
        }
        if matches!(answer, Err(ForumError::Http(403, _))) {
            // Perhaps there's a warning to read first: then it has to be here.
            let mut steps = self.change_done(change, answer);
            steps.extend(self.ask_for_cases());
            return steps;
        }
        self.change_done(change, answer)
    }

    fn change_done(&mut self, change: &Change, answer: Result<Value, ForumError>) -> Vec<Step> {
        match change {
            Change::React { post, .. } | Change::Vote { post, .. } | Change::Mark { post, .. } => {
                let mark = match change {
                    Change::Mark { mark, .. } => Some(*mark),
                    _ => None,
                };
                let before = self.changing.remove(&(*post, mark));
                match (answer, before, change) {
                    (Err(error), Some(before), _) => {
                        self.put(*post, before);
                        self.trouble = Some(error.message());
                    }
                    (Ok(_), _, Change::Mark { mark, on, .. }) => {
                        if *mark == Mark::Save && !on {
                            self.drop_reminder(*post);
                        }
                        self.said = Some(self.words.fill(mark.done(*on), &[]));
                        if self.feed.own == Some(Own::Saved) && *mark == Mark::Save && !on {
                            self.feed.posts.retain(|saved| id_of(saved) != *post);
                        }
                    }
                    _ => {}
                }
                vec![]
            }
            Change::Edit { post, body } => {
                let name = format!("{EDIT}{post}");
                match answer {
                    Ok(answer) => {
                        self.edits.remove(post);
                        for copy in self.copies(*post) {
                            copy["body"] = json!(body);
                            copy["editedAt"] = answer["editedAt"].clone();
                        }
                        self.taken(&name, body, "post.editSaved")
                    }
                    Err(error) => self.not_sent(name, &error),
                }
            }
            Change::Tick { post, body } => {
                self.ticking.remove(post);
                match answer {
                    Ok(answer) => {
                        self.edits.remove(post);
                        for copy in self.copies(*post) {
                            copy["body"] = json!(body);
                            copy["editedAt"] = answer["editedAt"].clone();
                        }
                    }
                    Err(error) => self.trouble = Some(error.message()),
                }
                vec![]
            }
            Change::Report { post, reason } => {
                let name = format!("{REPORT}{post}");
                match answer {
                    Ok(_) => self.taken(&name, reason, "reports.sent"),
                    Err(error) => self.not_sent(name, &error),
                }
            }
            Change::Delete(post) => match answer {
                Ok(_) => self.deleted(*post),
                Err(error) => {
                    self.trouble = Some(error.message());
                    vec![]
                }
            },
            // The bell tells the truth again.
            Change::Seen(_) => match answer {
                Ok(_) => vec![],
                Err(error) => {
                    self.trouble = Some(error.message());
                    vec![Step::Ask(Ask::Bell)]
                }
            },
            Change::Follow { .. }
            | Change::Block { .. }
            | Change::ReportMember { .. }
            | Change::WriteOnWall { .. }
            | Change::PinNote { .. }
            | Change::PinPost(_) => self.member_changed(change, answer),
            Change::NameFolder { .. } | Change::DropFolder(_) | Change::Shelve { .. } => {
                self.folder_changed(change, answer)
            }
            Change::WatchBoard { board, level } => self.board_watched(board, level, answer.is_ok()),
            Change::More { post, deed } => self.more_changed(*post, deed, answer),
            Change::Poll { post, held, .. } => self.poll_sent(*post, *held, answer.is_ok()),
            Change::RunPoll { post, .. } => self.poll_ran(*post, answer),
            // Nobody waits for that.
            Change::UseReply(_) | Change::Setting(_) => vec![],
            Change::Give { place, .. } => self.receive_given(place, answer),
            Change::Write { to, body, key, .. } => {
                if let Some(steps) = self.waiting_sent(key, &answer) {
                    return steps;
                }
                let name = match to {
                    To::Board(_) => NEW.to_owned(),
                    To::Reply { to, .. } => format!("{REPLY}{to}"),
                };
                match answer {
                    Ok(answer) => self.sent(to, body, &name, &answer),
                    Err(error) => {
                        if let Some(steps) = self.wait_for_line(change, &name, &error) {
                            return steps;
                        }
                        // It went through before and is gone by now, or the forum
                        // knows the key from something else: the next try is a new one.
                        // A 409 without that word is about a try that's still arriving.
                        let is_over = match &error {
                            ForumError::Http(410, _) => true,
                            ForumError::Http(409, why) => why.contains("Idempotency-Key"),
                            _ => false,
                        };
                        if is_over {
                            if let Some(place) = self.place_mut() {
                                place.tries.remove(&name);
                            }
                        }
                        self.not_sent(name, &error)
                    }
                }
            }
        }
    }

    /// The forum has the text now. What was typed since then stays.
    fn sent(&mut self, to: &To, body: &str, name: &str, answer: &Value) -> Vec<Step> {
        self.sending.remove(name);
        let poll = self
            .attached
            .remove(name)
            .and_then(|attached| attached.poll);
        if let Some(place) = self.place_mut() {
            place.tries.remove(name);
        }
        let over = self.draft_sent(name, body);
        let held = answer["held"] == true;
        let id = answer["id"].as_i64().filter(|_| !held);
        let key = match (to, held) {
            (To::Board(_), false) => "composer.postLive",
            (To::Board(_), true) => "composer.postHeld",
            (To::Reply { .. }, false) => "composer.replyAdded",
            (To::Reply { .. }, true) => "composer.replyHeld",
        };
        let said = self.words.fill(key, &[]);
        let mut steps = vec![Step::Keep];
        steps.extend(over);
        match *to {
            To::Board(_) => {
                self.said = Some(said);
                self.writing = None;
                let post = answer["id"].as_i64();
                steps.extend(
                    poll.zip(post).map(|(poll, post)| {
                        Step::Ask(Ask::Change(Change::Poll { post, held, poll }))
                    }),
                );
                steps.push(Step::Ask(Ask::Posts(self.feed.reload())));
                steps.extend(id.into_iter().flat_map(|id| self.pick(id)));
            }
            To::Reply { to, page } => {
                let Some(open) = self.page(page) else {
                    return steps;
                };
                open.answering = None;
                if held {
                    // Next to the box, where the eyes are.
                    let sending = self.sending.entry(format!("{REPLY}{page}"));
                    sending.or_default().said = Some(said);
                    return steps;
                }
                if to == page {
                    open.link(id);
                } else {
                    open.show_under(to);
                    steps.push(Step::Ask(Ask::Replies { to, before: None }));
                }
                steps.push(Step::Ask(Ask::Thread(page)));
                self.said = Some(said);
            }
        }
        steps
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
            "/signin" if self.me.is_none() => self.knock(),
            "/posts/new" => self.start_post(),
            "/mine" => self.open_own(Own::Mine, None),
            "/bookmarks" => self.open_own(Own::Saved, folder_in(&asked("folder"))),
            "/notifications" => self.open_bell(),
            "/" if !words.is_empty() => {
                self.look_for(&words, false, &asked("since"), &asked("sort"))
            }
            "/search" if self.site.is_on("search") => {
                self.look_for(&words, true, "", &asked("sort"))
            }
            "/" if !asked("settings").is_empty() => self.open_settings(&asked("settings")),
            "/" if url.query().is_none() => self.open_home(),
            "/" if newest || asked("view") == "latest" => self.open(None, newest),
            "/suggestions" => self.open(Some(IDEAS.into()), false),
            path => match path.strip_prefix("/c/") {
                Some(slug) if BOARDS.iter().any(|(id, ..)| *id == slug) => {
                    self.open(Some(slug.to_owned()), newest)
                }
                _ => {
                    let opened = self.open_profile(path);
                    let opened = opened.or_else(|| self.open_list(path, asked));
                    opened.unwrap_or_else(|| vec![Step::Browse(url)])
                }
            },
        }
    }

    fn open_own(&mut self, own: Own, folder: Option<i64>) -> Vec<Step> {
        if self.me.is_none() {
            return self.knock();
        }
        self.close_all();
        let list = self.feed.open_own(own, folder);
        let mut steps = vec![Step::Top(FEED.into()), Step::Ask(Ask::Posts(list))];
        steps.extend(self.ask_for_folders());
        steps
    }

    fn open_post(&mut self, id: i64, reply: Option<i64>) -> Vec<Step> {
        self.forget_hint(id);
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
            paper: Some(self.paper(window)),
            words: &self.words,
            site: &self.site,
            now: window.now,
            unfolded: self.unfolded.contains(&id),
            opened: self.spoilers.get(&id).map_or(&[], Vec::as_slice),
            pressed: self.pressed.get(&id),
            copied: self.copied_code.as_deref(),
            ticks: self.is_own(post)
                && !self.ticking.contains(&id)
                && self.server().has("PATCH /api/posts/{post}"),
            rank,
            history: self.edits.get(&id),
            starter,
            member: self.me.is_some(),
            previews: self.has_previews().then_some(&self.tools.previews),
            host: self.origin.host_str().unwrap_or_default(),
            runs_polls: self.server().has("PATCH /api/posts/{post}/poll"),
        };
        let (translated, line) = self.translated(post);
        let mut card = match translated {
            Some(body) => {
                // A box in it isn't at the place of the one in the post.
                let look = Look {
                    ticks: false,
                    ..look
                };
                let mut post = post.clone();
                post["body"] = body.into();
                card(&post, &look)
            }
            None => card(post, &look),
        };
        card["translation"] = line;
        card["solved"] = self.is_solved(id).into();
        card
    }

    /// A card on the page of a post says more than one in a list.
    fn draw_on(&self, page: &Thread, post: &Value, window: &Window) -> Value {
        let is_root = id_of(post) == page.id;
        let starter = page.starter().filter(|_| !is_root);
        let mut card = self.draw(post, window, None, starter);
        card["more"] = self.more_of(post, page);
        card
    }

    /// The page of one post.
    fn thread(&self, page: &Thread, window: &Window) -> Value {
        let words = &self.words;
        let by_votes = self.sorts_by_votes(page);
        let (status, message) = page.status.said();
        let writes = self.may_answer(page);
        // In another order nothing is "new from here on".
        let mut news_from = page.replies.iter().filter(|_| by_votes != Some(true));
        let first_new = news_from.find(|reply| page.is_new(reply));
        let replies: Vec<Value> = self
            .sorted(page)
            .into_iter()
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
                        .map(|reply| self.draw_on(page, reply, window))
                        .collect::<Vec<_>>()
                });
                json!({
                    "answers": writes,
                    "card": self.draw_on(page, reply, window),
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
            "copy": self.copy_note(page.saved_at, window),
            "message": message,
            "post": ready.then(|| self.draw_on(page, &page.post, window)),
            "byVotes": by_votes,
            "at": page.at,
            "tags": page.tags.iter().filter(|tag| tag["slug"].as_str().is_some_and(is_tag))
                .map(|tag| json!({ "label": tag["label"], "href": format!("/tag/{}", tag["slug"].as_str().unwrap_or_default()) }))
                .collect::<Vec<_>>(),
            "share": self.can_share(&page.post),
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
            "waiting": self.show_waiting(page.id),
            "write": writes.then(|| {
                let answering = page.answering;
                let to = answering.and_then(|id| page.replies.iter().find(|reply| id_of(reply) == id));
                let mut write = self.text_box(&format!("{REPLY}{}", answering.unwrap_or(page.id)));
                write["to"] = json!(to.map(name));
                write
            }),
        })
    }

    /// The same rule as the website: not to a reply on a page of its own, and
    /// a locked post is only open for the team.
    fn may_answer(&self, page: &Thread) -> bool {
        let locked = page.post["locked"] == true;
        let open = |me: &Value| !locked || is_staff(me);
        page.status == Status::Ready
            && !page.is_reply()
            && page.post["visibility"] != "hidden"
            && self.me.as_ref().is_some_and(open)
    }

    /// How long the text in a box is, and how long it may be.
    fn room_in(&self, name: &str) -> (usize, usize) {
        let (long, most) = length(self.draft(name), self.me.as_ref().unwrap_or(&Value::Null));
        let most = if name.starts_with(REPORT) {
            REASON_MOST
        } else if name.starts_with(WALL) {
            WALL_MOST
        } else {
            most
        };
        (long, most)
    }

    /// A box to write in: what's in it, how long that is, and how sending it goes.
    fn text_box(&self, name: &str) -> Value {
        let text = self.draft(name);
        let sending = self.sending.get(name);
        let (long, most) = self.room_in(name);
        let mut view = json!({
            "name": name,
            "text": text,
            "count": format!("{long} / {most}"),
            "full": long > most,
            "most": most,
            "empty": text.trim().is_empty(),
            "busy": sending.is_some_and(|sending| sending.busy),
            "trouble": sending.and_then(|sending| sending.trouble.as_deref()),
            "said": sending.and_then(|sending| sending.said.as_deref()),
            "attached": self.show_attached(name),
            "names": self.show_names(name),
            "restored": self.show_brought(name),
        });
        for (part, shown) in self.show_tools(name) {
            view[part] = shown;
        }
        view
    }

    fn new_post(&self, picked: &str) -> Value {
        let mut write = self.text_box(NEW);
        let boards = self.own_boards();
        write["boards"] = boards
            .iter()
            .map(|(id, label)| json!({ "id": id, "label": self.words.fill(label, &[]), "picked": *id == picked }))
            .collect();
        write["idea"] = json!(picked == IDEAS);
        write
    }

    /// The box for changing or reporting a post.
    fn write_box(&self, name: &str) -> Value {
        let mut write = self.text_box(name);
        let id = name.rsplit('-').next().unwrap_or_default();
        write["report"] = json!(name.starts_with(REPORT));
        // Both are answered on the website: they ask for more.
        let of_member = Self::reported(name).is_some();
        write["member"] = json!(of_member);
        write["plain"] = write["report"].clone();
        write["removal"] = json!(if of_member {
            "/take-it-down".to_owned()
        } else {
            format!("/take-it-down?post={id}")
        });
        let illegal = self.site.opted_in("dsa-reporting");
        write["illegal"] = json!((illegal && !of_member).then(|| format!("/posts/{id}")));
        write
    }

    fn question(&self, asking: &Asking) -> Value {
        let (title, body, yes) = match asking {
            Asking::Delete { reply: true, .. } => (
                "profile.deleteReplyTitle",
                Some("profile.deleteReplyBody"),
                "common.delete",
            ),
            Asking::Delete { .. } => (
                "profile.deleteThreadTitle",
                Some("profile.deleteThreadBody"),
                "common.delete",
            ),
            Asking::StartOver => ("boardTemplates.resetConfirm", None, "boardTemplates.reset"),
            Asking::Toss(_) => (
                "drafts.discard",
                Some("drafts.discardConfirm"),
                "drafts.discard",
            ),
            Asking::Discard(_) => ("render.discardEditConfirm", None, "drafts.discard"),
            Asking::Block { .. } => (
                "profile.blockTitle",
                Some("profile.blockBody"),
                "common.block",
            ),
            // A sentence this long would run out of a title.
            Asking::DropFolder { .. } => (
                "folders.delete",
                Some("folders.deleteConfirm"),
                "folders.delete",
            ),
            Asking::StopPolicy(_) => ("policy.stop", None, "policy.stop"),
            Asking::Unblock { .. } => (
                "blocks.unblockTitle",
                Some("blocks.unblockMessage"),
                "common.unblock",
            ),
            Asking::DropAccount => (
                "profile.deleteAccountTitle",
                Some("profile.deleteAccountBody"),
                "feed.deleteAccount",
            ),
        };
        let (kind, name) = match asking {
            Asking::Block { name, .. } => ("block", name.as_str()),
            Asking::Unblock { name, .. } => ("undo", name.as_str()),
            Asking::DropFolder { name, .. } => ("delete", name.as_str()),
            Asking::StartOver => ("undo", ""),
            _ => ("delete", ""),
        };
        let say = |key: &str| self.words.fill(key, &[("name", name), ("username", name)]);
        json!({ "title": say(title), "body": body.map(say), "yes": say(yes), "kind": kind })
    }

    pub fn view(&self, window: &Window) -> Value {
        let (status, message) = self.feed.status.said();
        let page = self.post(window.room);
        let reading = self.reading_place(window.room);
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
            .shown()
            .filter(|_| {
                self.aside(window.room).is_none()
                    && (reading.is_none() || window.room == Room::Three)
            })
            .enumerate()
            .map(|(index, post)| self.draw(post, window, ideas.then_some(index + 1), None))
            .collect();
        let empty = match board {
            _ if self.feed.own == Some(Own::Saved) => self.words.fill(self.nothing_saved(), &[]),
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
        let mut view = json!({
            "words": self.words.table(),
            "language": self.words.code(),
            "languages": Words::languages(),
            "rightToLeft": self.words.right_to_left(),
            "dark": self.dark(window.dark),
            "wide": window.room != Room::Phone,
            "room": window.room.name(),
            "listPlace": self.list_place(window.room),
            "pagePlace": reading,
            "deep": self.pages.iter().filter(|page| page.is_read()).count() > 1,
            "held": self.held(window.room),
            "announcement": self.site.text("global_notice").trim(),
            "boards": boards,
            "board": board,
            "newest": self.feed.newest,
            "chips": self.chips(),
            "status": status,
            "message": message,
            "trouble": self.trouble,
            "said": self.said,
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
            "bell": self.bell(window.room).map(|bell| bell.view(&self.words, window.now)),
            "wanted": self.wanted,
            "search": search.map(|search| search.view(&self.words)),
            "foundPosts": found,
            "help": self.help.then(|| SHORTCUTS.map(|key| shortcut(&self.words.fill(key, &[])))),
            "keysOn": !self.kept.no_keys,
            "formatHelp": self.format_help,
            "can": self.can(),
            "forums": self.forums.as_ref().map(|forums| self.list_forums(forums)),
        });
        for (name, part) in self
            .membership(window.now)
            .into_iter()
            .chain(self.show_over())
            .chain([("quoteCard", self.show_quote_card(window))])
            .chain(self.show_tool_windows())
            .chain(self.show_people(window))
            .chain(self.show_lists(window))
            .chain(self.show_settings(window))
            .chain(self.show_home(window))
            .chain([self.show_board(window)])
            .chain([self.show_fun()])
        {
            view[name] = part;
        }
        view["copies"] = self.show_copies(window);
        view["form"] = self.show_form();
        view
    }

    /// Who's signed in, and what only they can do.
    fn membership(&self, now: Timestamp) -> [(&'static str, Value); 9] {
        let door = self.door.as_ref().map(|door| {
            json!({
                "way": self.way_in(),
                "waiting": self.browser.is_waiting(),
                "code": door.challenge.is_some(),
                "typed": { "username": door.username, "password": door.password, "code": door.code },
                "busy": door.busy,
                "trouble": door.trouble,
                "ban": door.ban.as_ref().map(|ban| self.show_own_ban(door, ban, now)),
            })
        });
        let writing = self.writing.as_deref().map(|board| self.new_post(board));
        let about = self.about.as_deref().map(|name| self.write_box(name));
        let asking = self.asking.as_ref().map(|asking| self.question(asking));
        let unread = Some(self.unread()).filter(|count| *count > 0).map(|count| {
            let count = count.to_string();
            json!({ "count": count, "label": self.words.fill("bell.labelUnread", &[("count", &count)]) })
        });
        [
            (
                "me",
                self.me.as_ref().map(|me| member(me, &self.words)).into(),
            ),
            ("mine", (self.feed.own == Some(Own::Mine)).into()),
            ("saved", (self.feed.own == Some(Own::Saved)).into()),
            ("about", about.into()),
            ("asking", asking.into()),
            ("unread", unread.into()),
            ("asked", self.owes_answers().into()),
            ("door", door.into()),
            ("writing", writing.into()),
        ]
    }

    /// What an older forum may not have.
    fn can(&self) -> Value {
        let server = self.server();
        json!({
            "sort": server.takes("GET /api/posts", "sort"),
            "mine": server.takes("GET /api/posts", "mine"),
            "alerts": server.has("GET /api/me/notifications"),
            "saved": server.has("GET /api/me/bookmarks"),
            "leaderboard": server.has("GET /api/leaderboard"),
            "rules": server.has("GET /api/rules"),
            "tags": server.has("GET /api/tags"),
            "feed": server.has("GET /feed.xml"),
            "top": self.has_list("/top"),
            "filter": self.has_list("/filter"),
            "members": self.has_list("/users"),
            "unvote": server.has("DELETE /api/posts/{post}/poll"),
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
        // The page knows more about a post than the list does.
        let mut all = on_page
            .chain(under.flat_map(|under| under.replies.iter().flatten()))
            .chain(listed);
        let Some(post) = all.find(|post| id_of(post) == id) else {
            return Value::Null;
        };
        let name = post["author"]["username"].as_str();
        let server = self.server();
        let me = self.me.as_ref().map(id_of);
        let own = me.is_some() && post["author"]["id"].as_i64() == me;
        // Only a post's own page knows whether it's muted.
        let mark = |mark: Mark, address: &str| {
            let is_known = mark == Mark::Save || post[mark.field()].is_boolean();
            let root = mark == Mark::Save || !post["parent"].is_object();
            let offered = me.is_some() && is_known && root && server.has(address);
            offered.then(|| post[mark.field()] == true)
        };
        json!({
            "saved": mark(Mark::Save, "PUT /api/posts/{post}/bookmark"),
            "follows": mark(Mark::Follow, "POST /api/posts/{post}/subscribe"),
            "muted": mark(Mark::Mute, "PUT /api/posts/{post}/mute"),
            "edits": own && server.has("PATCH /api/posts/{post}"),
            "deletes": own && server.has("DELETE /api/posts/{post}"),
            "reports": me.is_some() && !own && post["visibility"] != "hidden" && server.has("POST /api/posts/{post}/reports"),
            "share": self.can_share(post),
            "card": self.can_quote_card(post),
            "shelf": self.shelf_of(id),
            "quotes": open.is_some_and(|page| self.may_answer(page)) && post["body"].is_string(),
            "words": post["body"].as_str().is_some_and(|body| !body.trim().is_empty()),
            "id": id,
            "href": format!("/posts/{id}"),
            "reply": !post["parent"].is_null(),
            "open": open.is_some_and(|page| page.id == id),
            "name": name,
            "profile": name.map(|name| format!("/users/{name}")),
            "more": self.held_more(post, room),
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

fn unread_of(member: &Value) -> u64 {
    member["unreadNotifications"].as_u64().unwrap_or_default()
}

fn name_of(member: &Value) -> Option<String> {
    member["username"].as_str().map(str::to_owned)
}

/// Shows the box for a reply, with the cursor in it.
fn write_steps(name: String) -> Vec<Step> {
    let show = Step::Show {
        id: "write".into(),
        spot: Spot::Near,
    };
    vec![show, Step::Focus(name)]
}

/// A key nobody used before, for one post or reply.
fn once() -> String {
    let part = || RandomState::new().hash_one(Timestamp::now().as_nanosecond());
    format!("{:016x}{:016x}", part(), part())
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

/// The number of a folder in an address.
fn folder_in(text: &str) -> Option<i64> {
    let fits = (1..=15).contains(&text.len()) && text.bytes().all(|byte| byte.is_ascii_digit());
    let number = fits.then(|| text.parse().ok())?;
    number.filter(|number| *number > 0)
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

    pub(super) const WINDOW: Window = Window {
        now: Timestamp::UNIX_EPOCH,
        dark: false,
        room: Room::Two,
        shares: false,
    };

    pub(super) fn app() -> App {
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
            browsed(&follow("/take-it-down")),
            Some("https://forum.example/take-it-down")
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

    pub(super) fn post(id: i64, replies: &[i64]) -> Value {
        let replies: Vec<Value> = replies.iter().map(|id| json!({ "id": id })).collect();
        json!({ "id": id, "parent": null, "replies": replies })
    }

    pub(super) fn open(app: &mut App, address: &str, post: Value) -> Vec<Step> {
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

    pub(super) const BIG: Window = Window {
        room: Room::Three,
        ..WINDOW
    };

    pub(super) fn with_posts(ids: &[i64]) -> App {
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
        assert_eq!(app.act("held", &["9".into()], &BIG), []);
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

    pub(super) fn act(app: &mut App, name: &str, with: Value) -> Vec<Step> {
        app.act(name, with.as_array().expect("a list"), &WINDOW)
    }

    pub(super) fn member(app: &mut App) -> Vec<Step> {
        let moss = json!({ "id": 7, "username": "Moss", "role": "member" });
        app.receive(&Ask::Who, Ok(Answer::Member(Some(moss))))
    }

    #[test]
    fn signing_in_takes_a_password_and_then_a_code() {
        let mut app = app();
        assert!(app.minute().contains(&Step::Ask(Ask::Who)));
        open(&mut app, "/posts/5", post(5, &[]));
        assert_eq!(
            act(&mut app, "openLink", json!(["/signin"])),
            [Step::Ask(Ask::Door)]
        );
        assert_eq!(act(&mut app, "signIn", json!([])), [], "nothing typed yet");
        act(&mut app, "typed", json!(["username", " Moss "]));
        act(&mut app, "typed", json!(["password", " swamp "]));
        let steps = act(&mut app, "signIn", json!([]));
        let [Step::Ask(ask)] = &steps[..] else {
            panic!("{steps:?}");
        };
        let password = Secret(" swamp ".into());
        let username = "Moss".to_owned();
        assert_eq!(*ask, Ask::SignIn { username, password });
        assert_eq!(act(&mut app, "signIn", json!([])), [], "not twice");
        app.receive(ask, Err(ForumError::Http(401, "nope".into())));
        let door = app.view(&WINDOW)["door"].clone();
        assert_eq!(
            (&door["trouble"], &door["busy"]),
            (&json!("nope"), &json!(false))
        );

        act(&mut app, "signIn", json!([]));
        app.receive(ask, Ok(Answer::Code(Secret("c1".into()))));
        let door = app.view(&WINDOW)["door"].clone();
        assert_eq!(
            (&door["code"], &door["typed"]["password"]),
            (&json!(true), &json!(""))
        );
        act(&mut app, "typed", json!(["code", "123456"]));
        let steps = act(&mut app, "signIn", json!([]));
        let [Step::Ask(ask @ Ask::Code { .. })] = &steps[..] else {
            panic!("{steps:?}");
        };
        let moss = json!({ "id": 7, "username": "Moss" });
        let steps = app.receive(ask, Ok(Answer::Member(Some(moss))));
        assert_eq!(steps[0], Step::Session(Some("Moss".into())));
        assert!(steps.contains(&Step::Ask(Ask::Thread(5))), "as Moss now");
        let view = app.view(&WINDOW);
        assert!(view["door"].is_null());
        assert_eq!(view["me"]["name"], "Moss");
        assert_eq!(view["thread"]["status"], "ready", "it stays on the screen");
        assert!(!app.minute().contains(&Step::Ask(Ask::Who)));
    }

    #[test]
    fn a_like_shows_right_away_and_goes_back_when_it_did_not_work() {
        let mut app = with_posts(&[5]);
        assert_eq!(
            act(&mut app, "react", json!([5, "like"])),
            [Step::Ask(Ask::Door)],
            "a guest signs in first"
        );
        act(&mut app, "goBack", json!([]));
        member(&mut app);
        let liked = |app: &App| app.view(&WINDOW)["posts"][0]["opinion"].clone();
        let steps = act(&mut app, "react", json!([5, "like"]));
        let [Step::Ask(ask)] = &steps[..] else {
            panic!("{steps:?}");
        };
        assert_eq!(liked(&app), "like");
        assert_eq!(
            act(&mut app, "react", json!([5, "like"])),
            [],
            "one at a time"
        );
        app.receive(ask, Err(ForumError::Http(429, "slow down".into())));
        assert_eq!(liked(&app), Value::Null);
        assert_eq!(app.view(&WINDOW)["trouble"], "slow down");

        act(&mut app, "react", json!([5, "like"]));
        app.receive(ask, Ok(Answer::Changed(json!({ "ok": true }))));
        let post = 5;
        let back = Change::React { post, value: None };
        assert_eq!(
            act(&mut app, "react", json!([5, "like"])),
            [Step::Ask(Ask::Change(back))],
            "again takes it back"
        );
    }

    #[test]
    fn a_reply_is_tried_again_as_the_same_one_and_then_shown() {
        let mut app = app();
        open(&mut app, "/posts/5", post(5, &[8]));
        assert!(
            app.view(&WINDOW)["thread"]["write"].is_null(),
            "guests read"
        );
        member(&mut app);
        assert_eq!(
            act(&mut app, "send", json!(["reply-5"])),
            [],
            "nothing in it"
        );
        act(&mut app, "typed", json!(["reply-5", "soup "]));
        let steps = act(&mut app, "send", json!(["reply-5"]));
        let [Step::Keep, Step::Ask(ask @ Ask::Change(Change::Write { body, .. }))] = &steps[..]
        else {
            panic!("{steps:?}");
        };
        assert_eq!(body, "soup");
        app.receive(ask, Err(ForumError::Http(503, "gone".into())));
        let write = app.view(&WINDOW)["thread"]["write"].clone();
        assert!(write["trouble"].is_string() && write["text"] == "soup ");
        assert_eq!(
            act(&mut app, "send", json!(["reply-5"])),
            steps,
            "the same key"
        );
        let steps = app.receive(ask, Ok(Answer::Changed(json!({ "id": 9 }))));
        assert_eq!(steps, [Step::Keep, Step::Ask(Ask::Thread(5))]);
        assert_eq!(app.view(&WINDOW)["thread"]["write"]["text"], "");
        let steps = app.receive(&Ask::Thread(5), Ok(Answer::Thread(post(5, &[8, 9]))));
        assert!(steps.contains(&show(9, 5)));

        act(&mut app, "typed", json!(["reply-5", "soup"]));
        let steps = act(&mut app, "send", json!(["reply-5"]));
        assert_ne!(steps[1], Step::Ask(ask.clone()), "a new one");
        let held = json!({ "id": 10, "held": true });
        assert_eq!(
            app.receive(ask, Ok(Answer::Changed(held))),
            [Step::Keep],
            "it isn't there yet"
        );
        let said = app.view(&WINDOW)["thread"]["write"]["said"].clone();
        assert!(said.as_str().is_some_and(|said| said.contains("admin")));
    }

    #[test]
    fn answering_a_reply_opens_what_is_under_it() {
        let mut app = app();
        open(&mut app, "/posts/5", post(5, &[8]));
        member(&mut app);
        act(&mut app, "answer", json!([8]));
        assert_eq!(app.view(&WINDOW)["thread"]["write"]["name"], "reply-8");
        act(&mut app, "typed", json!(["reply-8", "yes"]));
        let steps = act(&mut app, "send", json!(["reply-8"]));
        let [Step::Keep, Step::Ask(ask)] = &steps[..] else {
            panic!("{steps:?}");
        };
        let steps = app.receive(ask, Ok(Answer::Changed(json!({ "id": 9 }))));
        let under = Ask::Replies {
            to: 8,
            before: None,
        };
        assert_eq!(steps[1..], [Step::Ask(under), Step::Ask(Ask::Thread(5))]);
        assert_eq!(app.view(&WINDOW)["thread"]["write"]["name"], "reply-5");
    }

    #[test]
    fn the_forums_questions_come_before_the_first_post() {
        let mut app = app();
        let facts = json!({ "missing": ["age"], "held": false });
        let new = json!({ "id": 7, "username": "Moss", "facts": facts });
        app.receive(&Ask::Who, Ok(Answer::Member(Some(new))));
        assert_eq!(app.view(&WINDOW)["asked"], true);
        assert!(
            app.minute().contains(&Step::Ask(Ask::Who)),
            "until they're answered"
        );
        assert!(
            matches!(&act(&mut app, "openOutside", json!(["/"]))[..], [Step::Browse(page)] if page.path() == "/")
        );
        assert_eq!(
            act(&mut app, "openOutside", json!(["https://moss.example"])),
            []
        );
        member(&mut app);
        assert_eq!(app.view(&WINDOW)["asked"], false);
        assert!(!app.minute().contains(&Step::Ask(Ask::Who)));
    }

    #[test]
    fn nobody_answers_a_locked_post_but_the_team() {
        let mut app = app();
        let locked = json!({ "id": 5, "parent": null, "locked": true, "replies": [] });
        open(&mut app, "/posts/5", locked);
        member(&mut app);
        assert!(app.view(&WINDOW)["thread"]["write"].is_null());
        let admin = json!({ "id": 1, "username": "Wempo", "role": "owner" });
        app.receive(&Ask::Who, Ok(Answer::Member(Some(admin))));
        assert!(app.view(&WINDOW)["thread"]["write"].is_object());
    }

    #[test]
    fn a_new_post_opens_and_one_that_waits_says_so() {
        let mut app = with_posts(&[5]);
        member(&mut app);
        act(&mut app, "openBoard", json!(["updates"]));
        act(&mut app, "startPost", json!([]));
        let writing = app.view(&WINDOW)["writing"].clone();
        assert_eq!(writing["boards"].as_array().map(Vec::len), Some(5));
        assert_eq!(
            writing["boards"][0]["picked"], true,
            "the news is the team's"
        );
        act(&mut app, "pickBoard", json!(["help"]));
        act(&mut app, "typed", json!(["new", "soup?"]));
        let steps = act(&mut app, "send", json!(["new"]));
        let [Step::Keep, Step::Ask(ask @ Ask::Change(Change::Write { to, .. }))] = &steps[..]
        else {
            panic!("{steps:?}");
        };
        assert_eq!(*to, To::Board(Some("help".into())));
        let steps = app.receive(ask, Ok(Answer::Changed(json!({ "id": 9 }))));
        assert!(steps.contains(&Step::Ask(Ask::Thread(9))));
        assert!(app.view(&WINDOW)["writing"].is_null());

        act(&mut app, "startPost", json!([]));
        act(&mut app, "typed", json!(["new", "soup!"]));
        let steps = act(&mut app, "send", json!(["new"]));
        let [Step::Keep, Step::Ask(ask)] = &steps[..] else {
            panic!("{steps:?}");
        };
        let held = json!({ "id": 10, "held": true });
        let steps = app.receive(ask, Ok(Answer::Changed(held)));
        assert!(
            !steps.contains(&Step::Ask(Ask::Thread(10))),
            "nobody can open it yet"
        );
        let said = app.view(&WINDOW)["said"].clone();
        assert!(said.as_str().is_some_and(|said| said.contains("admin")));
    }

    #[test]
    fn a_session_that_ended_keeps_what_you_wrote() {
        let mut app = app();
        open(&mut app, "/posts/5", post(5, &[]));
        member(&mut app);
        act(&mut app, "typed", json!(["reply-5", "soup"]));
        let steps = act(&mut app, "send", json!(["reply-5"]));
        let [Step::Keep, Step::Ask(ask)] = &steps[..] else {
            panic!("{steps:?}");
        };
        let steps = app.receive(ask, Err(ForumError::Http(401, "sign in first".into())));
        assert_eq!(steps[..2], [Step::Session(None), Step::Forget]);
        assert_eq!(app.view(&WINDOW)["door"]["trouble"], "sign in first");
        assert_eq!(app.draft("reply-5"), "soup");

        member(&mut app);
        assert_eq!(app.receive(&Ask::Who, Ok(Answer::Member(None))), []);
        assert!(app.view(&WINDOW)["me"].is_object(), "a late answer");
        app.receive(&Ask::SignOut, Ok(Answer::Member(None)));
        assert_eq!(app.draft("reply-5"), "", "signing out takes it along");
        assert!(app.view(&WINDOW)["me"].is_null());
    }

    #[test]
    fn the_next_member_does_not_see_what_the_last_one_wrote() {
        let mut app = app();
        open(&mut app, "/posts/5", post(5, &[]));
        member(&mut app);
        act(&mut app, "typed", json!(["reply-5", "soup"]));
        // The next start, and the session is gone.
        let mut app = App::new(app.origin.clone(), app.kept.clone(), vec![]);
        app.receive(&Ask::Who, Ok(Answer::Member(None)));
        member(&mut app);
        assert_eq!(app.draft("reply-5"), "soup", "still the same member");
        app.receive(&Ask::Who, Ok(Answer::Member(None)));
        let fern = json!({ "id": 8, "username": "Fern" });
        let steps = app.receive(&Ask::Who, Ok(Answer::Member(Some(fern))));
        assert!(steps.contains(&Step::Keep));
        assert_eq!(app.draft("reply-5"), "");
    }

    #[test]
    fn a_post_sent_before_the_app_closed_is_the_same_one_after() {
        let mut app = with_posts(&[5]);
        member(&mut app);
        act(&mut app, "startPost", json!([]));
        act(&mut app, "typed", json!(["new", "soup?"]));
        let steps = act(&mut app, "send", json!(["new"]));
        assert_eq!(steps[0], Step::Keep, "written down before it's sent");
        let kept = serde_json::to_string(&app.kept).expect("plain texts");
        let kept = serde_json::from_str(&kept).expect("the same");
        let mut app = App::new(app.origin.clone(), kept, vec![]);
        member(&mut app);
        act(&mut app, "startPost", json!([]));
        assert_eq!(act(&mut app, "send", json!(["new"])), steps);
    }

    #[test]
    fn what_you_type_while_it_is_being_sent_stays() {
        let mut app = app();
        open(&mut app, "/posts/5", post(5, &[]));
        member(&mut app);
        act(&mut app, "typed", json!(["reply-5", "soup"]));
        let steps = act(&mut app, "send", json!(["reply-5"]));
        act(&mut app, "typed", json!(["reply-5", "soup and bread"]));
        let [_, Step::Ask(ask)] = &steps[..] else {
            panic!("{steps:?}");
        };
        app.receive(ask, Ok(Answer::Changed(json!({ "id": 9 }))));
        assert_eq!(app.draft("reply-5"), "soup and bread");
    }

    #[test]
    fn closing_a_sign_in_that_is_halfway_forgets_it() {
        for close in ["close", "goBack"] {
            let mut app = app();
            act(&mut app, "openLink", json!(["/signin"]));
            assert!(!act(&mut app, close, json!([])).contains(&Step::Forget));
            act(&mut app, "openLink", json!(["/signin"]));
            act(&mut app, "typed", json!(["username", "Moss"]));
            act(&mut app, "typed", json!(["password", "swamp"]));
            assert!(!app.is_taken());
            act(&mut app, "signIn", json!([]));
            assert!(app.is_taken());
            assert_eq!(act(&mut app, close, json!([]))[0], Step::Forget);
            assert!(app.view(&WINDOW)["door"].is_null());
        }
    }

    #[test]
    fn the_bell_opens_reads_and_counts() {
        let mut app = with_posts(&[5]);
        assert_eq!(
            act(&mut app, "openLink", json!(["/notifications"])),
            [Step::Ask(Ask::Door)]
        );
        act(&mut app, "goBack", json!([]));
        let moss = |unread: u64| {
            let moss = json!({ "id": 7, "username": "Moss", "unreadNotifications": unread });
            Ok(Answer::Member(Some(moss)))
        };
        app.receive(&Ask::Who, moss(1));
        assert_eq!(app.view(&WINDOW)["unread"]["count"], "1");
        let steps = act(&mut app, "openLink", json!(["/notifications"]));
        assert!(steps.contains(&Step::Ask(Ask::Bell)));
        let items = vec![
            json!({ "id": 9, "targetPostId": 5, "replyId": 8, "label": null, "read": false, "postPreview": "hi" }),
            json!({ "id": 3, "targetPostId": null, "label": "hello", "read": false }),
        ];
        app.receive(&Ask::Bell, Ok(Answer::Bell(items)));
        let view = app.view(&WINDOW);
        assert_eq!(view["unread"]["count"], "2");
        assert_eq!(
            view["bell"]["rows"][0]["text"],
            "new reply on your post: hi"
        );
        assert_eq!(view["posts"], json!([]), "instead of the list");

        let steps = act(&mut app, "openNotice", json!([9]));
        let seen = Ask::Change(Change::Seen(Seen::One(9)));
        assert_eq!(steps[0], Step::Ask(seen));
        assert!(steps.contains(&Step::Ask(Ask::Thread(5))));
        assert_eq!(app.view(&WINDOW)["unread"]["count"], "1");
        act(&mut app, "back", json!([]));
        act(&mut app, "readAll", json!([]));
        let view = app.view(&WINDOW);
        assert!(view["unread"].is_null());
        assert_eq!(view["bell"]["rows"][1]["unread"], false);

        let steps = app.receive(&Ask::Who, moss(1));
        assert_eq!(
            steps,
            [Step::Ask(Ask::Bell)],
            "something new for the open list"
        );
        assert_eq!(app.receive(&Ask::Who, moss(1)), []);
        let asked = (0..BELL_MINUTES).filter(|_| app.minute().contains(&Step::Ask(Ask::Who)));
        assert_eq!(asked.count(), 1, "not every minute");
    }

    /// Moss is signed in and wrote post 5.
    fn with_own_post() -> App {
        let mut app = with_posts(&[4, 5]);
        member(&mut app);
        let own = &mut app.feed.posts[1];
        own["author"] = json!({ "id": 7, "username": "Moss" });
        own["body"] = json!("so many frogs");
        app
    }

    #[test]
    fn formatting_is_for_a_box_to_write_in() {
        let mut app = with_own_post();
        let bold = |name: &str| Step::Format {
            name: name.into(),
            kind: "bold".into(),
        };
        let mut press = |name, with| act(&mut app, name, with);
        assert_eq!(press("format", json!(["edit-5", "bold"])), [bold("edit-5")]);
        assert_eq!(press("format", json!(["report-4", "bold"])), []);
        assert_eq!(press("held", json!(["b", "new"])), [bold("new")]);
        assert_eq!(press("held", json!(["b"])), []);
        let search = [Step::Focus("search".into())];
        assert_eq!(press("held", json!(["k", "search"])), search);
        assert_ne!(press("held", json!(["k", "reply-4"])), search, "a link");
        press("formatHelp", json!([]));
        assert_eq!(app.view(&WINDOW)["formatHelp"], true);
    }

    #[test]
    fn keys_leave_what_is_behind_a_dialog_alone() {
        let mut app = with_own_post();
        act(&mut app, "edit", json!([5]));
        for key in ["space", "/", "?", "j"] {
            assert_eq!(act(&mut app, "key", json!([key])), [], "{key}");
        }
        for key in ["k", "n", "r", "w", "2"] {
            assert_eq!(act(&mut app, "held", json!([key])), [], "{key}");
        }
        let view = app.view(&WINDOW);
        assert_eq!(
            (&view["help"], &view["writing"]),
            (&json!(null), &json!(null))
        );
        act(&mut app, "key", json!(["escape"]));
        assert!(app.view(&WINDOW)["about"].is_null());
        assert_ne!(act(&mut app, "key", json!(["space"])), []);
    }

    #[test]
    fn only_your_own_post_can_be_changed() {
        let mut app = with_own_post();
        let held = |app: &mut App, id: i64| {
            act(app, "openMenu", json!([id]));
            app.view(&WINDOW)["held"].clone()
        };
        let other = held(&mut app, 4);
        assert_eq!(
            (&other["edits"], &other["deletes"], &other["reports"]),
            (&json!(false), &json!(false), &json!(true))
        );
        assert_eq!(other["saved"], false);
        assert!(other["muted"].is_null(), "the list doesn't know");
        assert_eq!(held(&mut app, 5)["edits"], true);

        assert_eq!(
            act(&mut app, "edit", json!([5])),
            [Step::Focus("edit-5".into())]
        );
        assert_eq!(app.view(&WINDOW)["about"]["text"], "so many frogs");
        act(&mut app, "close", json!([]));
        assert!(
            app.view(&WINDOW)["about"].is_null(),
            "nothing changed, nothing to ask"
        );

        act(&mut app, "edit", json!([5]));
        act(&mut app, "typed", json!(["edit-5", "so many toads"]));
        act(&mut app, "goBack", json!([]));
        assert_eq!(
            app.view(&WINDOW)["asking"]["title"],
            "throw away your changes to this post?"
        );
        act(&mut app, "goBack", json!([]));
        assert_eq!(app.view(&WINDOW)["about"]["text"], "so many toads", "kept");
        let steps = act(&mut app, "send", json!(["edit-5"]));
        let body = "so many toads".to_owned();
        let ask = Ask::Change(Change::Edit { post: 5, body });
        assert_eq!(steps[1], Step::Ask(ask.clone()));
        app.receive(&ask, Err(ForumError::Http(403, "too old".into())));
        assert_eq!(app.view(&WINDOW)["about"]["trouble"], "too old");
        act(&mut app, "send", json!(["edit-5"]));
        let changed = json!({ "id": 5, "editedAt": "2026-12-30T12:00:00Z" });
        app.receive(&ask, Ok(Answer::Changed(changed)));
        let view = app.view(&WINDOW);
        assert!(view["about"].is_null());
        assert_eq!(
            (&view["posts"][1]["gist"], &view["posts"][1]["edited"]),
            (&json!("so many toads"), &json!(true))
        );
        assert_eq!(app.draft("edit-5"), "");

        act(&mut app, "edit", json!([5]));
        act(&mut app, "typed", json!(["edit-5", "newts"]));
        act(&mut app, "close", json!([]));
        act(&mut app, "yes", json!([]));
        assert!(app.view(&WINDOW)["about"].is_null());
        assert_eq!(app.draft("edit-5"), "", "thrown away");
    }

    #[test]
    fn a_change_starts_with_the_newest_text() {
        let mut app = with_own_post();
        let mut newer = post(5, &[]);
        newer["body"] = json!("so many newts");
        newer["editedAt"] = json!("2026-12-30T12:00:00Z");
        open(&mut app, "/posts/5", newer);
        act(&mut app, "edit", json!([5]));
        let text = |app: &App| app.view(&WINDOW)["about"]["text"].clone();
        assert_eq!(text(&app), "so many newts", "the list is older");
        let place = app.kept().places.first().expect("a place");
        assert!(place.drafts.is_empty(), "nothing typed, nothing to keep");
        act(&mut app, "typed", json!(["edit-5", ""]));
        assert_eq!(text(&app), "", "it stays empty");
        // Behind a dialog a mouse's back button waits too.
        act(&mut app, "back", json!([]));
        assert!(app.view(&WINDOW)["thread"].is_object());
    }

    #[test]
    fn a_tick_never_saves_an_older_text() {
        let mut app = with_own_post();
        for copy in app.copies(5) {
            copy["body"] = json!("[ ] old");
        }
        let mut newer = post(5, &[]);
        newer["body"] = json!("a new line\n[ ] new");
        newer["editedAt"] = json!("2026-12-30T12:00:00Z");
        newer["author"] = app.feed.posts[1]["author"].clone();
        open(&mut app, "/posts/5", newer);
        let ticked = Change::Tick {
            post: 5,
            body: "a new line\n[x] new".into(),
        };
        let steps = act(&mut app, "tickBox", json!([5, 0, true]));
        assert_eq!(steps, [Step::Ask(Ask::Change(ticked))]);
        assert_eq!(act(&mut app, "edit", json!([5])), [], "one after the other");
        app.leave(None);
        assert!(app.ticking.is_empty());

        // The list is the newer one.
        let mut app = with_own_post();
        let mut older = post(5, &[]);
        older["body"] = json!("[ ] old");
        older["author"] = app.feed.posts[1]["author"].clone();
        open(&mut app, "/posts/5", older);
        app.feed.posts[1]["body"] = json!("[ ] first [ ] old");
        app.feed.posts[1]["editedAt"] = json!("2026-12-30T12:00:00Z");
        assert_eq!(act(&mut app, "tickBox", json!([5, 0, true])), []);
        let shown = app.copies(5).last().expect("the page")["body"].clone();
        assert_eq!(shown, "[ ] first [ ] old", "it shows what's there now");
    }

    #[test]
    fn a_change_that_fails_behind_your_back_is_said() {
        let mut app = with_own_post();
        act(&mut app, "edit", json!([5]));
        act(&mut app, "typed", json!(["edit-5", "toads"]));
        let steps = act(&mut app, "send", json!(["edit-5"]));
        let Step::Ask(ask) = &steps[1] else {
            panic!("{steps:?}");
        };
        act(&mut app, "goBack", json!([]));
        app.receive(ask, Err(ForumError::Http(403, "too old".into())));
        assert_eq!(app.view(&WINDOW)["trouble"], "too old");
    }

    #[test]
    fn a_mark_does_what_its_button_said() {
        let mut app = with_own_post();
        app.feed.posts[0]["viewerBookmarked"] = json!(true);
        let like = act(&mut app, "react", json!([4, "like"]));
        assert_eq!(like.len(), 1);
        let steps = act(&mut app, "mark", json!([4, "save", true]));
        let change = Change::Mark {
            post: 4,
            mark: Mark::Save,
            on: true,
        };
        assert_eq!(steps, [Step::Ask(Ask::Change(change))]);
        assert_eq!(act(&mut app, "mark", json!([4, "save", false])), []);
    }

    #[test]
    fn deleting_asks_first_and_closes_the_post() {
        let mut app = with_own_post();
        open(&mut app, "/posts/5", post(5, &[]));
        assert_eq!(act(&mut app, "delete", json!([5])), []);
        assert_eq!(app.view(&WINDOW)["asking"]["title"], "delete this post?");
        act(&mut app, "goBack", json!([]));
        assert_eq!(act(&mut app, "yes", json!([])), [], "it said no");
        act(&mut app, "delete", json!([5]));
        let ask = Ask::Change(Change::Delete(5));
        assert_eq!(act(&mut app, "yes", json!([])), [Step::Ask(ask.clone())]);
        app.receive(&ask, Ok(Answer::Changed(json!({ "ok": true }))));
        let view = app.view(&WINDOW);
        assert!(view["thread"].is_null());
        assert_eq!(view["said"], "post deleted.");
        assert!(app.feed.posts.iter().all(|post| id_of(post) != 5));
    }

    #[test]
    fn a_saved_post_leaves_the_saved_list_when_you_take_it_out() {
        let mut app = with_posts(&[]);
        member(&mut app);
        let steps = act(&mut app, "openLink", json!(["/bookmarks"]));
        let Some(Step::Ask(list @ Ask::Posts(_))) = steps.get(1) else {
            panic!("{steps:?}");
        };
        let page =
            json!({ "bookmarks": [{ "id": 5, "viewerBookmarked": true }], "nextBefore": null });
        let page = serde_json::from_value(page).expect("a page");
        app.receive(list, Ok(Answer::Posts(page)));
        assert_eq!(app.view(&WINDOW)["saved"], true);
        let steps = act(&mut app, "mark", json!([5, "save", false]));
        let change = Change::Mark {
            post: 5,
            mark: Mark::Save,
            on: false,
        };
        let ask = Ask::Change(change);
        assert_eq!(steps, [Step::Ask(ask.clone())]);
        app.receive(&ask, Ok(Answer::Changed(json!({ "ok": true }))));
        let view = app.view(&WINDOW);
        assert_eq!(view["posts"], json!([]));
        assert_eq!(view["said"], "removed from your saved posts.");
    }

    #[test]
    fn a_report_goes_to_the_admins_with_a_reason() {
        let mut app = with_own_post();
        act(&mut app, "report", json!([4]));
        act(&mut app, "typed", json!(["report-4", " spam "]));
        let about = app.view(&WINDOW)["about"].clone();
        assert_eq!(
            (&about["report"], &about["count"]),
            (&json!(true), &json!("6 / 500"))
        );
        let steps = act(&mut app, "send", json!(["report-4"]));
        let reason = "spam".to_owned();
        let ask = Ask::Change(Change::Report { post: 4, reason });
        assert_eq!(steps[1], Step::Ask(ask.clone()));
        app.receive(&ask, Ok(Answer::Changed(json!({ "ok": true }))));
        assert!(app.view(&WINDOW)["about"].is_null());
        assert_eq!(app.draft("report-4"), "");
    }

    #[test]
    fn your_own_posts_open_here() {
        let mut app = app();
        act(&mut app, "openLink", json!(["/mine"]));
        assert!(app.view(&WINDOW)["door"].is_object());
        member(&mut app);
        act(&mut app, "goBack", json!([]));
        act(&mut app, "openLink", json!(["/mine"]));
        act(&mut app, "refresh", json!([]));
        assert_eq!(app.view(&WINDOW)["mine"], true);
        act(&mut app, "openBoard", json!(["help"]));
        assert_eq!(app.view(&WINDOW)["mine"], false);
    }

    #[test]
    fn a_box_on_your_own_post_is_ticked_like_an_edit() {
        let mut app = with_posts(&[5]);
        let page = "<meta name=\"site-modules-on\" content=\"checklist,footnote\">";
        app.receive(&Ask::Site, Ok(Answer::Site(Site::read(page))));
        member(&mut app);
        let me = app.me.as_ref().map(id_of);
        let list = json!({ "id": 5, "author": { "id": me, "username": "x" }, "body": "[ ] soup [x] tea", "replyCount": 0 });
        open(&mut app, "/posts/5", post(5, &[]));
        for copy in app.copies(5) {
            *copy = list.clone();
        }
        let ticks = |app: &App| app.view(&WINDOW)["thread"]["post"]["ticks"].clone();
        assert_eq!(ticks(&app), true);
        assert_eq!(
            act(&mut app, "tickBox", json!([5, 1, true])),
            [],
            "it is already"
        );
        let ask = Ask::Change(Change::Tick {
            post: 5,
            body: "[x] soup [x] tea".into(),
        });
        let steps = act(&mut app, "tickBox", json!([5, 0, true]));
        assert_eq!(steps, [Step::Ask(ask.clone())]);
        assert_eq!(ticks(&app), false, "one at a time");
        assert_eq!(act(&mut app, "tickBox", json!([5, 1, false])), []);
        app.receive(&ask, Ok(Answer::Changed(json!({ "id": 5 }))));
        let shown = app.view(&WINDOW)["thread"]["post"].clone();
        assert_eq!(shown["blocks"][0]["lines"][0][0]["done"], true);
        assert_eq!(shown["ticks"], true);
        for copy in app.copies(5) {
            copy["author"]["id"] = json!(999);
        }
        assert_eq!(ticks(&app), false, "somebody else wrote it");
        assert_eq!(act(&mut app, "tickBox", json!([5, 0, false])), []);
        act(&mut app, "copyCode", json!(["let a"]));
        assert_eq!(app.copied_code.as_deref(), Some("let a"));
    }

    #[test]
    fn the_address_for_a_feed_reader_is_the_open_boards() {
        let mut app = with_posts(&[5]);
        let copied = |app: &mut App| match &act(app, "copyFeed", json!([]))[..] {
            [Step::Copy(link)] => link.clone(),
            other => panic!("{other:?}"),
        };
        assert_eq!(copied(&mut app), "https://forum.example/feed.xml");
        assert_eq!(app.view(&WINDOW)["can"]["feed"], true);
        act(&mut app, "openLink", json!(["/c/help"]));
        assert_eq!(copied(&mut app), "https://forum.example/c/help/feed.xml");
    }
}
