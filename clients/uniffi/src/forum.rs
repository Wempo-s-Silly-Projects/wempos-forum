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

//! The member app: one `Forum` that takes taps and hands back whole screens.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::runtime::{Handle, Runtime};
use wempos_forum_core::app::{self, App, Kept, Room, Step, Window};
use wempos_forum_core::compose::MOST_PICTURES;
use wempos_forum_core::export::Export;
use wempos_forum_core::format;
use wempos_forum_core::math;
use wempos_forum_core::picture::MOST_BYTES;
use wempos_forum_core::session::ForumClient;
use wempos_forum_core::Timestamp;

/// Where a piece goes that comes into the window.
#[derive(uniffi::Enum)]
pub enum Spot {
    Top,
    Middle,
    /// It only moves as far as it takes to see all of it.
    Near,
}

/// What only the phone can do. Any thread may call, so an app takes it to its own first.
#[uniffi::export(with_foreign)]
pub trait MemberPhone: Send + Sync {
    /// A new screen, for clients/screens/posts.js.
    fn draw(&self, screen: String);
    /// An address for the browser.
    fn browse(&self, address: String);
    /// What's `secret` isn't shown while it's copied.
    fn copy(&self, text: String, secret: bool);
    /// Put this away encrypted: whoever has it is signed in.
    fn keep(&self, kept: String);
    /// Put these copies of posts away, encrypted too. Empty: nothing may stay behind.
    fn keep_saved(&self, saved: String);
    /// What scrolls in this place starts at its top again.
    fn top(&self, place: String);
    /// Bring the piece with this id into the window.
    fn show(&self, id: String, spot: Spot);
    /// Put the cursor in the text box with this name.
    fn focus(&self, name: String);
    /// Do what `format_change` says for `kind` to the text box with this name.
    fn format(&self, name: String, kind: String);
    /// Let the reader pick pictures, and give them to `Forum::attach` with this name.
    fn pick(&self, name: String);
    /// Open the phone's own window for sharing.
    fn share(&self, title: String, address: String);
    /// What's behind an address `Forum::picture` asked for.
    fn picture(&self, address: String, picture: Vec<u8>);
    /// The short sound for something new: one channel, two bytes a sample, the
    /// low one first.
    fn chime(&self, sound: Vec<u8>, rate: u32);
    /// Ask where this file goes, `name` for a start, and copy it there. It's gone
    /// after `Forum::saved`.
    fn save(&self, name: String, path: String);
    /// Another forum is open. It can have other pictures at the same addresses.
    fn moved(&self);
}

/// A file somebody picked.
#[derive(uniffi::Record)]
pub struct Picked {
    pub name: String,
    pub bytes: Vec<u8>,
}

/// No picture may be bigger. The app reads one byte more at most, so this side can tell.
#[uniffi::export]
pub fn most_picture_bytes() -> u32 {
    MOST_BYTES as u32
}

/// So many fit on a post. After that many good ones, the rest only needs a name.
#[uniffi::export]
pub fn most_pictures() -> u32 {
    MOST_PICTURES as u32
}

/// Whether it's a kind of picture the forum takes. The first few bytes tell.
#[uniffi::export]
pub fn is_picture(start: Vec<u8>) -> bool {
    wempos_forum_core::picture::kind(&start).is_some()
}

/// What was copied from a web page, as the forum's own markup. None: nothing in
/// it is formatted, so the plain text will do.
#[uniffi::export]
pub fn pasted_page(html: String) -> Option<String> {
    wempos_forum_core::paste::to_markup(&html)
}

/// What a formatting button does: put `text` over `start..end`, then select
/// `from..to`. Phones count in UTF-16.
#[derive(Debug, PartialEq, Eq, uniffi::Record)]
pub struct Rewrite {
    pub start: u32,
    pub end: u32,
    pub text: String,
    pub from: u32,
    pub to: u32,
}

#[uniffi::export]
pub fn format_change(kind: String, value: String, start: u32, end: u32) -> Option<Rewrite> {
    let picked = bytes(&value, start)?..bytes(&value, end)?;
    let change = format::change(&kind, &value, picked)?;
    let mut after = value.clone();
    after.replace_range(change.place.clone(), &change.text);
    Some(Rewrite {
        start: units(&value, change.place.start),
        end: units(&value, change.place.end),
        from: units(&after, change.select.start),
        to: units(&after, change.select.end),
        text: change.text,
    })
}

/// The place in bytes for one in UTF-16; None: that's in the middle of a letter.
fn bytes(text: &str, place: u32) -> Option<usize> {
    let mut passed = 0;
    for (at, letter) in text.char_indices() {
        if passed >= place {
            return (passed == place).then_some(at);
        }
        passed += letter.len_utf16() as u32;
    }
    (passed == place).then_some(text.len())
}

fn units(text: &str, place: usize) -> u32 {
    text[..place].encode_utf16().count() as u32
}

/// Everything that stays between two starts.
#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    app: Kept,
    /// Who's signed in where, by the address of the forum. None ever goes to another one.
    sessions: BTreeMap<String, String>,
}

/// The app and the forum it talks to; they change together.
struct Inside {
    app: App,
    client: Arc<ForumClient>,
    sessions: BTreeMap<String, String>,
    /// On its way to where somebody wants it.
    export: Option<Export>,
    dark: bool,
    /// How wide the screen is.
    width: f32,
}

#[derive(uniffi::Object)]
pub struct Forum {
    inside: Arc<Mutex<Inside>>,
    phone: Arc<dyn MemberPhone>,
    runtime: Runtime,
}

fn lock(inside: &Mutex<Inside>) -> MutexGuard<'_, Inside> {
    inside.lock().unwrap_or_else(PoisonError::into_inner)
}

#[uniffi::export]
impl Forum {
    /// `kept` is what `MemberPhone::keep` got last, `saved` the same for
    /// `MemberPhone::keep_saved`, `languages` the phone's own, the favorite first,
    /// `device` which kind of phone it is.
    #[uniffi::constructor]
    pub fn new(
        kept: Option<String>,
        saved: Option<String>,
        languages: Vec<String>,
        device: String,
        dark: bool,
        width: f32,
        phone: Arc<dyn MemberPhone>,
    ) -> Arc<Self> {
        let Saved { app, sessions } = kept
            .and_then(|kept| serde_json::from_str(&kept).ok())
            .unwrap_or_default();
        let origin = app.origin();
        let client = ForumClient::new(origin.as_str()).expect("an address Kept checked");
        if let Some(session) = sessions.get(origin.as_str()) {
            client.keep_session(session);
        }
        let mut app = App::new(origin, app, languages).on_phone(device);
        app.read_saved(&saved.unwrap_or_default());
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build();
        Arc::new(Self {
            inside: Arc::new(Mutex::new(Inside {
                app,
                client: Arc::new(client),
                sessions,
                export: None,
                dark,
                width,
            })),
            phone,
            runtime: runtime.expect("a phone can start two threads"),
        })
    }

    /// Draws the first screen and asks the forum what's on it.
    pub fn start(&self) {
        self.change(|app, _| app.start());
    }

    /// Something was tapped or typed: `with` is a JSON list.
    pub fn act(&self, name: String, with: String) {
        let with: Vec<Value> = serde_json::from_str(&with).unwrap_or_default();
        self.change(|app, window| app.act(&name, &with, window));
    }

    /// The browser opened the app with this address, or something else did.
    pub fn came_back(&self, address: String) {
        self.change(|app, _| app.came_back(&address));
    }

    /// The pictures somebody picked after `MemberPhone::pick`.
    pub fn attach(&self, name: String, picked: Vec<Picked>) {
        let files = picked.into_iter().map(|file| (file.name, file.bytes));
        let files = files.collect();
        self.change(|app, _| app.attach(&name, files));
    }

    /// Call it once a minute while somebody looks at the app.
    pub fn minute(&self) {
        self.change(|app, _| app.minute());
    }

    /// The phone went dark or light, or was turned around.
    pub fn look(&self, dark: bool, width: f32) {
        let mut inside = lock(&self.inside);
        (inside.dark, inside.width) = (dark, width);
        self.phone.draw(inside.view());
    }

    /// The screen needs this picture. It comes to `MemberPhone::picture`, or never.
    pub fn picture(&self, address: String) {
        if math::is_math(&address) {
            let phone = self.phone.clone();
            self.runtime.spawn_blocking(move || {
                if let Some(drawn) = math::draw(&address) {
                    phone.picture(address, drawn.bytes.to_vec());
                }
            });
            return;
        }
        let (client, own) = {
            let inside = lock(&self.inside);
            (inside.client.clone(), inside.app.own_picture(&address))
        };
        let (shared, phone) = (self.inside.clone(), self.phone.clone());
        self.runtime.spawn(async move {
            if let Some(own) = own {
                return phone.picture(address, own.bytes.to_vec());
            }
            let Ok(picture) = client.picture(&address).await else {
                return;
            };
            let inside = lock(&shared);
            if Arc::ptr_eq(&client, &inside.client) {
                phone.picture(address, picture);
            }
        });
    }

    /// The app goes out of sight, and the phone may end it any time: this puts
    /// away what was typed and not sent yet.
    pub fn leave(&self) {
        let inside = lock(&self.inside);
        self.phone.keep(inside.saved());
    }

    /// The file of `MemberPhone::save` is where it goes, or nobody wants it any
    /// more. `trouble` says why it couldn't be copied.
    pub fn saved(&self, trouble: Option<String>) {
        let mut inside = lock(&self.inside);
        let export = inside.export.take();
        if let Some(why) = trouble {
            let name = export.map(|export| export.name.clone()).unwrap_or_default();
            inside.app.not_saved(&name, why);
            self.phone.draw(inside.view());
        }
    }

    /// The phone couldn't put away what `MemberPhone::keep` got.
    pub fn not_kept(&self) {
        let mut inside = lock(&self.inside);
        if !inside.sessions.is_empty() {
            inside.app.not_kept();
            self.phone.draw(inside.view());
        }
    }

    /// Whether the screen is dark: the reader's own pick comes before the phone's.
    pub fn is_dark(&self) -> bool {
        let inside = lock(&self.inside);
        inside.app.dark(inside.dark)
    }

    /// Whether the back button does something in here, or leaves the app.
    pub fn can_go_back(&self) -> bool {
        lock(&self.inside).app.can_go_back()
    }
}

impl Forum {
    fn change(&self, change: impl FnOnce(&mut App, &Window) -> Vec<Step>) {
        let mut inside = lock(&self.inside);
        let window = inside.window();
        let steps = change(&mut inside.app, &window);
        run(
            &mut inside,
            steps,
            &self.inside,
            &self.phone,
            self.runtime.handle(),
        );
    }
}

impl Inside {
    fn window(&self) -> Window {
        Window {
            now: Timestamp::now(),
            dark: self.dark,
            room: Room::of(self.width),
            shares: true,
        }
    }

    fn view(&self) -> String {
        let mut view = self.app.view(&self.window());
        // Fingers, not keys: no tips about a keyboard, however big the screen is.
        view["touch"] = true.into();
        view.to_string()
    }

    fn saved(&self) -> String {
        let saved = Saved {
            app: self.app.kept().clone(),
            sessions: self.sessions.clone(),
        };
        serde_json::to_string(&saved).expect("plain texts")
    }
}

/// Does the steps and draws the result. The lock stays closed the whole time,
/// so screens arrive in the order they were made.
fn run(
    inside: &mut Inside,
    steps: Vec<Step>,
    shared: &Arc<Mutex<Inside>>,
    phone: &Arc<dyn MemberPhone>,
    runtime: &Handle,
) {
    for step in steps {
        match step {
            Step::Ask(ask) => {
                let client = inside.client.clone();
                let (shared, phone, again) = (shared.clone(), phone.clone(), runtime.clone());
                runtime.spawn(async move {
                    let answer = client.ask(&ask).await;
                    let mut inside = lock(&shared);
                    // It comes from the forum that was open before.
                    if !Arc::ptr_eq(&client, &inside.client) {
                        return;
                    }
                    let steps = inside.app.receive(&ask, answer);
                    run(&mut inside, steps, &shared, &phone, &again);
                });
            }
            Step::Connect(origin) => {
                // An address the app checked can't fail.
                let Ok(client) = ForumClient::new(origin.as_str()) else {
                    continue;
                };
                if let Some(session) = inside.sessions.get(origin.as_str()) {
                    client.keep_session(session);
                }
                inside.client = Arc::new(client);
                phone.moved();
            }
            Step::Forget => {
                let origin = inside.client.origin().to_string();
                if let Ok(client) = ForumClient::new(&origin) {
                    inside.client = Arc::new(client);
                }
            }
            Step::Remove(origin) => {
                inside.sessions.remove(origin.as_str());
            }
            Step::Browse(url) => phone.browse(url.into()),
            // A phone gets woken up instead: `came_back`.
            Step::Listen(_) => {}
            Step::Copy(text) => phone.copy(text, false),
            Step::CopySecret(text) => phone.copy(text, true),
            // Nothing on a phone offers it: `Window::shares`.
            Step::CopyPicture(_) => {}
            Step::Pick(name) => phone.pick(name),
            Step::Share { title, address } => phone.share(title, address.into()),
            Step::Top(place) => phone.top(place),
            Step::Show { id, spot } => {
                let spot = match spot {
                    app::Spot::Top => Spot::Top,
                    app::Spot::Middle => Spot::Middle,
                    app::Spot::Near => Spot::Near,
                };
                phone.show(id, spot);
            }
            // Only keys do that.
            Step::Scroll { .. } => {}
            Step::Focus(name) => phone.focus(name),
            Step::Format { name, kind } => phone.format(name, kind),
            Step::Session(member) => {
                let origin = inside.client.origin().to_string();
                match member.and(inside.client.kept_session()) {
                    Some(session) => inside.sessions.insert(origin, session),
                    None => inside.sessions.remove(&origin),
                };
                phone.keep(inside.saved());
            }
            Step::Chime => {
                const RATE: u32 = 44_100;
                let sound = wempos_forum_core::chime(RATE);
                phone.chime(sound.into_iter().flat_map(i16::to_le_bytes).collect(), RATE);
            }
            Step::Save(export) => {
                let path = export.path().to_string_lossy().into_owned();
                let name = export.name.clone();
                inside.export = Some(export);
                phone.save(name, path);
            }
            Step::Keep => phone.keep(inside.saved()),
            Step::KeepSaved(text) => phone.keep_saved(text),
        }
    }
    phone.draw(inside.view());
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use super::*;
    use serde_json::json;

    /// Nobody answers there: these tests never leave the computer.
    const NOWHERE: &str = "http://localhost:1/";

    /// Writes down what it's told.
    #[derive(Default)]
    struct Paper(Mutex<Vec<(&'static str, String)>>);

    impl Paper {
        fn note(&self, what: &'static str, said: String) {
            self.0.lock().unwrap().push((what, said));
        }

        fn last(&self, what: &str) -> Option<String> {
            let notes = self.0.lock().unwrap();
            let last = notes.iter().rev().find(|(name, _)| *name == what);
            last.map(|(_, said)| said.clone())
        }

        fn screen(&self) -> Value {
            serde_json::from_str(&self.last("draw").expect("a screen")).unwrap()
        }
    }

    impl MemberPhone for Paper {
        fn draw(&self, screen: String) {
            self.note("draw", screen);
        }
        fn browse(&self, address: String) {
            self.note("browse", address);
        }
        fn copy(&self, text: String, _secret: bool) {
            self.note("copy", text);
        }
        fn keep(&self, kept: String) {
            self.note("keep", kept);
        }
        fn keep_saved(&self, saved: String) {
            self.note("keep_saved", saved);
        }
        fn top(&self, place: String) {
            self.note("top", place);
        }
        fn show(&self, id: String, _: Spot) {
            self.note("show", id);
        }
        fn focus(&self, name: String) {
            self.note("focus", name);
        }
        fn format(&self, name: String, kind: String) {
            self.note("format", format!("{name} {kind}"));
        }
        fn pick(&self, name: String) {
            self.note("pick", name);
        }
        fn share(&self, title: String, address: String) {
            self.note("share", format!("{title} {address}"));
        }
        fn picture(&self, address: String, _: Vec<u8>) {
            self.note("picture", address);
        }
        fn chime(&self, sound: Vec<u8>, rate: u32) {
            self.note("chime", format!("{} {rate}", sound.len()));
        }
        fn save(&self, name: String, path: String) {
            self.note("save", format!("{name} {path}"));
        }
        fn moved(&self) {
            self.note("moved", String::new());
        }
    }

    fn open(kept: &Value) -> (Arc<Forum>, Arc<Paper>) {
        let paper = Arc::new(Paper::default());
        let languages = vec!["en-US".to_owned()];
        let forum = Forum::new(
            Some(kept.to_string()),
            None,
            languages,
            "a phone".into(),
            false,
            411.,
            paper.clone(),
        );
        (forum, paper)
    }

    #[test]
    fn a_formatting_button_counts_like_the_phone() {
        let bold = |text: &str, start, end| format_change("bold".into(), text.into(), start, end);
        let change = bold("🐸 ü!", 3, 4).unwrap();
        let whole = ("**ü**", 3, 4, 5, 6);
        assert_eq!(
            whole,
            (
                &*change.text,
                change.start,
                change.end,
                change.from,
                change.to
            )
        );
        assert_eq!(bold("🐸", 1, 2), None, "half a frog");
        assert_eq!(bold("a", 0, 5), None);
        assert_eq!(bold("a", 1, 1).unwrap().from, 3);
    }

    #[test]
    fn a_tap_draws_a_new_screen() {
        let (forum, paper) = open(&json!({ "app": { "forum": NOWHERE } }));
        assert!(!forum.can_go_back());
        forum.act("startPost".into(), "[]".into());
        // First it asks how this forum signs people in, and nobody answers.
        let patience = Instant::now() + Duration::from_secs(10);
        while paper.last("focus").is_none() && Instant::now() < patience {
            std::thread::sleep(Duration::from_millis(5));
        }
        assert_eq!(paper.last("focus").as_deref(), Some("username"));
        assert!(paper.screen()["door"].is_object());
        assert!(forum.can_go_back());
        forum.act("close".into(), "[]".into());
        assert!(paper.screen()["door"].is_null());
        assert!(!forum.can_go_back());
    }

    #[test]
    fn a_tablet_gets_more_next_to_each_other() {
        let (forum, paper) = open(&json!({ "app": { "forum": NOWHERE } }));
        forum.look(true, 411.);
        assert_eq!(paper.screen()["room"], "phone");
        assert_eq!(paper.screen()["dark"], true);
        forum.look(false, 1280.);
        assert_eq!(paper.screen()["room"], "three");
    }

    #[test]
    fn every_forum_keeps_its_own_session() {
        let other = "http://localhost:2";
        let kept = json!({
            "app": { "forum": NOWHERE, "places": [{ "origin": "http://localhost:1" }, { "origin": other }] },
            "sessions": { NOWHERE: "wempo_session=one", "http://localhost:2/": "wempo_session=two" },
        });
        let (forum, paper) = open(&kept);
        assert!(client(&forum).kept_session().unwrap().contains("one"));
        forum.act("openForum".into(), json!([other]).to_string());
        assert!(paper.last("moved").is_some());
        assert!(client(&forum).kept_session().unwrap().contains("two"));
        let saved: Value = serde_json::from_str(&paper.last("keep").unwrap()).unwrap();
        assert_eq!(saved["sessions"], kept["sessions"]);
    }

    #[test]
    fn what_you_typed_is_there_the_next_time() {
        let (forum, paper) = open(&json!({ "app": { "forum": NOWHERE } }));
        forum.act("typed".into(), r#"["new", "soup"]"#.into());
        forum.leave();
        let kept: Value = serde_json::from_str(&paper.last("keep").unwrap()).unwrap();
        let places = kept["app"]["places"].as_array().unwrap();
        assert!(places.iter().any(|place| place["drafts"]["new"] == "soup"));
    }

    fn client(forum: &Forum) -> Arc<ForumClient> {
        lock(&forum.inside).client.clone()
    }

    #[test]
    fn a_phone_shares_and_picks_with_its_own_windows() {
        let (forum, paper) = open(&json!({ "app": { "forum": NOWHERE } }));
        let me = json!({ "id": 7, "username": "Moss" });
        let who = app::Answer::Member(Some(me));
        lock(&forum.inside).app.receive(&app::Ask::Who, Ok(who));
        forum.act("share".into(), "[5]".into());
        assert_eq!(
            paper.last("share").as_deref(),
            Some(" http://localhost:1/posts/5")
        );
        forum.act("startPost".into(), "[]".into());
        forum.act("pickPictures".into(), r#"["new"]"#.into());
        assert_eq!(paper.last("pick").as_deref(), Some("new"));
        let name = "notes.txt".to_owned();
        let bytes = b"not a picture".to_vec();
        forum.attach("new".into(), vec![Picked { name, bytes }]);
        let trouble = paper.screen()["writing"]["attached"]["trouble"].clone();
        assert!(trouble
            .as_str()
            .is_some_and(|why| why.contains("notes.txt")));
    }

    #[test]
    fn a_damaged_file_starts_at_home() {
        let paper = Arc::new(Paper::default());
        let forum = Forum::new(
            Some("{\"app\":7".into()),
            Some("{".into()),
            vec![],
            String::new(),
            false,
            411.,
            paper,
        );
        assert_eq!(
            client(&forum).origin().as_str(),
            "https://wempos-forum.com/"
        );
    }
}
