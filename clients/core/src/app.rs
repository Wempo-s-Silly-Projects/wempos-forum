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
use crate::site::Site;
use crate::words::Words;

const IDEAS: &str = "suggestions";
const ONLINE_NAMES: usize = 12;

/// Something to ask the forum.
#[derive(Debug, Clone, PartialEq)]
pub enum Ask {
    Site,
    Posts(FeedRequest),
    Online,
    Edits(i64),
}

pub enum Answer {
    Site(Site),
    Posts(FeedPage),
    Online(Vec<Value>),
    Edits(Value),
}

/// Something only the window can do.
#[derive(Debug, Clone, PartialEq)]
pub enum Step {
    Ask(Ask),
    /// In the reader's own browser.
    Browse(Url),
    Copy(String),
    /// Show the start of the list.
    Top,
    /// `kept()` changed: write it down for the next start.
    Keep,
}

/// What the app remembers between two starts.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Kept {
    pub language: Option<String>,
    /// "light" or "dark"; None follows the computer.
    pub theme: Option<String>,
}

/// What only the window knows.
#[derive(Debug, Clone, Copy)]
pub struct Window {
    pub now: Timestamp,
    /// The computer's own look.
    pub dark: bool,
    pub wide: bool,
}

pub struct App {
    origin: Url,
    kept: Kept,
    /// The computer's languages, the favorite first.
    languages: Vec<String>,
    words: Words,
    site: Site,
    feed: Feed,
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
    pub fn new(origin: Url, kept: Kept, languages: Vec<String>) -> Self {
        let words = choose(&kept, &languages, &Site::default());
        Self {
            origin,
            kept,
            languages,
            words,
            site: Site::default(),
            feed: Feed::default(),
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
        vec![
            Step::Ask(Ask::Site),
            Step::Ask(Ask::Posts(self.feed.reload())),
            Step::Ask(Ask::Online),
        ]
    }

    /// Once a minute while the window is in use: who's online now?
    pub fn minute(&self) -> Vec<Step> {
        vec![Step::Ask(Ask::Online)]
    }

    pub fn kept(&self) -> &Kept {
        &self.kept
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
        self.copied = None;
        self.trouble = None;
        let menu = self.menu.take();
        match (name, text, id) {
            ("toggleMenu", Some(wanted), _) => {
                self.menu = (menu.as_deref() != Some(wanted)).then(|| wanted.to_owned());
                vec![]
            }
            ("openBoard", board, _) => self.open(board.map(str::to_owned), false),
            ("openView", Some(view), _) => self.open(self.feed.board.clone(), view == "new"),
            ("openLink", Some(href), _) => self.follow(href),
            ("goOn", ..) => self.leaving.take().into_iter().map(Step::Browse).collect(),
            ("goBack", ..) => {
                self.leaving = None;
                self.picture = None;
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
                let link = self.origin.join(&format!("/posts/{id}"));
                link.into_iter()
                    .map(|link| Step::Copy(link.into()))
                    .collect()
            }
            ("setLanguage", Some(code), _) => {
                self.kept.language = Some(code.to_owned());
                self.words = choose(&self.kept, &self.languages, &self.site);
                vec![Step::Keep]
            }
            ("switchTheme", ..) => {
                let dark = !self.dark(window.dark);
                // Back to what the computer uses means following it again.
                let theme = if dark { "dark" } else { "light" };
                self.kept.theme = (dark != window.dark).then(|| theme.to_owned());
                vec![Step::Keep]
            }
            ("loadMore", ..) => {
                let more = self.feed.load_more();
                more.into_iter()
                    .map(|more| Step::Ask(Ask::Posts(more)))
                    .collect()
            }
            ("toTop", ..) => vec![Step::Top],
            ("reload", ..) => vec![Step::Ask(Ask::Posts(self.feed.reload()))],
            _ => {
                self.trouble = Some(format!("this app can't do \"{name}\" yet"));
                vec![]
            }
        }
    }

    pub fn receive(&mut self, ask: &Ask, answer: Result<Answer, ForumError>) {
        match (ask, answer) {
            (Ask::Posts(request), answer) => {
                let page = answer.and_then(|answer| match answer {
                    Answer::Posts(page) => Ok(page),
                    _ => Err(ForumError::Json("not a list of posts".into())),
                });
                self.trouble = self.feed.receive(request, page).or(self.trouble.take());
            }
            (_, Ok(Answer::Site(site))) => {
                self.site = site;
                self.words = choose(&self.kept, &self.languages, &self.site);
            }
            (_, Ok(Answer::Online(online))) => self.online = Some(online),
            (Ask::Edits(id), Ok(Answer::Edits(edits))) => {
                self.edits.insert(*id, edits);
            }
            (Ask::Edits(_), Err(error)) => self.trouble = Some(error.message()),
            // Nobody asked for the list of who's here, so it only goes away.
            (Ask::Online, Err(_)) => self.online = None,
            // The forum's name and settings stay at what they usually are.
            (Ask::Site | Ask::Edits(_) | Ask::Online, _) => {}
        }
    }

    fn open(&mut self, board: Option<String>, newest: bool) -> Vec<Step> {
        self.edits.clear();
        self.unfolded.clear();
        self.spoilers.clear();
        vec![
            Step::Top,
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
        let newest = url
            .query_pairs()
            .any(|(name, value)| name == "view" && value == "new");
        match url.path() {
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

    pub fn view(&self, window: &Window) -> Value {
        let (status, message) = match &self.feed.status {
            Status::Loading => ("loading", None),
            Status::Ready => ("ready", None),
            Status::Failed(message) => ("failed", Some(message)),
        };
        let board = self.feed.board.as_deref();
        let ideas = board == Some(IDEAS);
        let posts: Vec<Value> = self
            .feed
            .posts
            .iter()
            .enumerate()
            .map(|(index, post)| {
                let id = post["id"].as_i64().unwrap_or_default();
                let look = Look {
                    words: &self.words,
                    site: &self.site,
                    now: window.now,
                    unfolded: self.unfolded.contains(&id),
                    opened: self.spoilers.get(&id).map_or(&[], Vec::as_slice),
                    rank: ideas.then_some(index + 1),
                    history: self.edits.get(&id),
                };
                card(post, &look)
            })
            .collect();
        let empty = match board {
            None => self.words.fill("render.noPosts", &[]),
            Some(IDEAS) => self.words.fill("feed.suggestionsEmpty", &[]),
            Some(slug) => {
                let label = board_label(slug, &self.words).unwrap_or_default();
                self.words.fill("feed.categoryEmpty", &[("board", &label)])
            }
        };
        let boards: Vec<Value> = BOARDS
            .iter()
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
            "wide": window.wide,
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
            "hasMore": self.feed.has_more(),
            "loadingMore": self.feed.loading_more,
            "ended": self.feed.ended,
            "posts": posts,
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

/// The reader's pick, else the owner's for the whole forum, else the computer's.
fn choose(kept: &Kept, computer: &[String], site: &Site) -> Words {
    let owners = Some(site.text("default_locale")).filter(|code| !code.is_empty());
    let own = if owners.is_none() { computer } else { &[] };
    let wanted = kept.language.as_deref().into_iter().chain(owners);
    let mut words = Words::new(wanted.chain(own.iter().map(String::as_str)));
    words.set_site(
        site.fact("site-name"),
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
        wide: true,
    };

    fn app() -> App {
        let origin = "https://forum.example".parse().expect("a url");
        App::new(origin, Kept::default(), vec!["en-US".into()])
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
                matches!(follow(here)[..], [Step::Top, Step::Ask(Ask::Posts(_))]),
                "{here}"
            );
        }
        assert_eq!(
            browsed(&follow("/posts/5")),
            Some("https://forum.example/posts/5")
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
}
