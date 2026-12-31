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

//! The chips above the list, in the owner's own order, and which list the
//! forum opens on (module "top-menu"). `public/js/shared/top-menu.js`.

use serde_json::{json, Value};

use super::{App, Ask, Step};
use crate::feed::Own;

const LATEST: &str = "latest";
const NEW: &str = "new";
/// Name, icon, text, and only for members.
const CHIPS: [(&str, &str, &str, bool); 4] = [
    (LATEST, "activity", "feed.viewActive", false),
    (NEW, "clock", "feed.viewNewest", false),
    ("bookmarks", "bookmarks", "nav.savedPosts", true),
    ("posted", "list", "feed.myPosts", true),
];

fn is_list(name: &str) -> bool {
    matches!(name, LATEST | NEW)
}

/// The ones an app or the website has a page for, each once.
fn known(menu: &str) -> Vec<&'static str> {
    let mut found = vec![];
    for name in menu.to_lowercase().split('|') {
        let chip = CHIPS.iter().find(|(chip, ..)| *chip == name.trim());
        if let Some((chip, ..)) = chip.filter(|(chip, ..)| !found.contains(chip)) {
            found.push(*chip);
        }
    }
    found
}

impl App {
    fn own_menu(&self) -> Option<Vec<&'static str>> {
        let menu = self.site.changed("top_menu").unwrap_or("latest|new");
        self.site.opted_in("top-menu").then(|| known(menu))
    }

    /// The forum opens on the newest posts, not on where something happened.
    pub(super) fn starts_with_newest(&self) -> bool {
        let Some(menu) = self.own_menu() else {
            return false;
        };
        match self.site.text("default_homepage") {
            picked if is_list(picked) => picked == NEW,
            _ => menu.into_iter().find(|name| is_list(name)) == Some(NEW),
        }
    }

    pub(super) fn open_home(&mut self) -> Vec<Step> {
        self.open(None, self.starts_with_newest())
    }

    pub(super) fn started_with_newest(&self) -> bool {
        let place = self.kept.place(&self.server().origin);
        place.is_some_and(|place| place.newest)
    }

    /// The first list is asked for before the forum says how it starts, so it
    /// starts like the last time. Only when that was wrong it's asked for again.
    pub(super) fn start_at_home(&mut self) -> Vec<Step> {
        let (was, newest) = (self.started_with_newest(), self.starts_with_newest());
        if was == newest {
            return vec![];
        }
        let mut steps = vec![];
        if let Some(place) = self.place_mut() {
            place.newest = newest;
            steps.push(Step::Keep);
        }
        let feed = &self.feed;
        if feed.board.is_none() && feed.own.is_none() && feed.newest == was {
            steps.push(Step::Ask(Ask::Posts(self.feed.open(None, newest))));
        }
        steps
    }

    pub(super) fn open_view(&mut self, view: &str) -> Vec<Step> {
        match view {
            "bookmarks" => self.open_own(Own::Saved, None),
            "posted" => self.open_own(Own::Mine, None),
            _ => self.open(self.feed.board.clone(), view == NEW),
        }
    }

    pub(super) fn chips(&self) -> Vec<Value> {
        let mut menu = self.own_menu().unwrap_or_else(|| vec![LATEST, NEW]);
        let is_board = self.feed.board.is_some();
        menu.retain(|name| {
            let is_mine = CHIPS.iter().any(|(chip, .., mine)| chip == name && *mine);
            !is_mine || (self.me.is_some() && !is_board)
        });
        // Never without a list of posts.
        if !menu.iter().any(|name| is_list(name)) {
            menu.splice(..0, [LATEST, NEW]);
        }
        let open = if self.feed.newest { NEW } else { LATEST };
        let chips = menu.iter().filter_map(|name| {
            let (id, icon, word, _) = CHIPS.iter().find(|(chip, ..)| chip == name)?;
            Some(json!({
                "id": id, "icon": icon, "label": self.say(word), "picked": *id == open,
            }))
        });
        chips.collect()
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::super::tests::{act, app, member, WINDOW};
    use super::super::Answer;
    use super::*;
    use crate::site::Site;

    fn with(app: &mut App, settings: &str) -> Vec<Step> {
        let page = format!(
            "<meta name=\"site-modules-on\" content=\"top-menu\"><meta name=\"site-settings\" content=\"{}\">",
            settings.replace('"', "&quot;")
        );
        app.receive(&Ask::Site, Ok(Answer::Site(Site::read(&page))))
    }

    fn shown(app: &App) -> Vec<String> {
        let view = app.view(&WINDOW);
        let chips = view["chips"].as_array().expect("chips").iter();
        let name = |chip: &Value| {
            let mark = if chip["picked"] == true { "*" } else { "" };
            format!("{mark}{}", chip["id"].as_str().expect("a name"))
        };
        chips.map(name).collect()
    }

    fn asks_for_newest(steps: &[Step]) -> bool {
        steps
            .iter()
            .any(|step| matches!(step, Step::Ask(Ask::Posts(asked)) if asked.is_newest()))
    }

    #[test]
    fn without_a_menu_there_are_two() {
        let mut app = app();
        assert_eq!(shown(&app), ["*latest", "new"]);
        assert!(!asks_for_newest(&act(&mut app, "openLink", json!(["/"]))));
    }

    #[test]
    fn the_owner_picks_the_order_and_the_start() {
        let mut app = app();
        let steps = with(
            &mut app,
            r#"{"top_menu":"Posted|new|unread|latest|new|bookmarks"}"#,
        );
        assert!(asks_for_newest(&steps), "the first list in the menu");
        assert!(!asks_for_newest(&with(&mut app, "{}")), "only at the start");
        // The next time it's asked for right away, and only once.
        let mut next = App::new(app.origin.clone(), app.kept.clone(), vec![]);
        assert!(asks_for_newest(&next.start()));
        let menu = r#"{"top_menu":"new|latest"}"#;
        assert!(!asks_for_newest(&with(&mut next, menu)));
        // Not when somebody already picked the other one.
        let mut next = App::new(app.origin.clone(), app.kept.clone(), vec![]);
        next.start();
        act(&mut next, "openView", json!(["latest"]));
        assert!(!asks_for_newest(&with(&mut next, menu)));
        // And back again when the owner changed it.
        let mut next = App::new(app.origin.clone(), app.kept.clone(), vec![]);
        next.start();
        let steps = with(&mut next, "{}");
        let list = steps
            .iter()
            .any(|step| matches!(step, Step::Ask(Ask::Posts(asked)) if !asked.is_newest()));
        assert!(list, "{steps:?}");
        with(
            &mut app,
            r#"{"top_menu":"Posted|new|unread|latest|new|bookmarks"}"#,
        );
        assert_eq!(shown(&app), ["*new", "latest"], "a guest has no posts");
        member(&mut app);
        assert_eq!(shown(&app), ["posted", "*new", "latest", "bookmarks"]);
        act(&mut app, "openView", json!(["latest"]));
        assert_eq!(shown(&app)[2], "*latest");
        assert!(asks_for_newest(&act(&mut app, "openLink", json!(["/"]))));
        let steps = act(&mut app, "openLink", json!(["/?view=latest"]));
        assert!(!asks_for_newest(&steps) && !steps.is_empty());
        act(&mut app, "openBoard", json!(["help"]));
        assert_eq!(shown(&app), ["new", "*latest"], "a board has its own two");
        act(&mut app, "openBoard", json!([]));
        act(&mut app, "openView", json!(["posted"]));
        assert_eq!(app.view(&WINDOW)["mine"], true);
    }

    #[test]
    fn a_menu_without_a_list_gets_both() {
        let mut app = app();
        member(&mut app);
        with(
            &mut app,
            r#"{"top_menu":"bookmarks|hot","default_homepage":"new"}"#,
        );
        assert_eq!(shown(&app), ["latest", "*new", "bookmarks"]);
    }
}
