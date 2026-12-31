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

//! Wempo's Forum for the desktop. This file is only the window: the screens
//! are written in clients/screens, and what the app knows and does is in
//! clients/core.
//!
//! WEMPO_FORUM=http://localhost:8787 opens that forum first, and
//! WEMPO_THEME=dark or light doesn't ask the computer which one it uses.

#[cfg(target_os = "linux")]
mod emoji;
mod motion;
mod screens;
#[cfg(feature = "phone-test")]
mod sizes;

use std::cell::RefCell;
use std::collections::HashMap;
use std::io::Read;
use std::num::NonZero;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use arboard::Clipboard;
#[cfg(target_os = "linux")]
use gpui::FontFallbacks;
use gpui::{
    div, point, prelude::*, px, size, App, Bounds, ClipboardEntry, ClipboardItem, Context,
    ExternalPaths, FocusHandle, FontWeight, Image, ImageFormat, ImageSource, KeyDownEvent,
    Keystroke, MouseButton, NavigationDirection, PathPromptOptions, ScrollHandle, Subscription,
    Task, Window, WindowAppearance, WindowBounds, WindowOptions,
};
use tokio::runtime::Runtime;
use tokio::task::JoinSet;
use wempiler::{fitted, Rule, Value};
use wempiler_gpui::{
    forget_passwords, Entered, Face, Screen, Show, Spot, TextBox, TextBoxes, Touched,
};
use wempos_forum_core::chime;
use wempos_forum_core::export::{self, Export};
use wempos_forum_core::format;
use wempos_forum_core::listen::Listener;
use wempos_forum_core::math;
use wempos_forum_core::paste;
use wempos_forum_core::picture::{self, MOST_BYTES};
use wempos_forum_core::session::{BrowserTry, ForumClient};
use wempos_forum_core::{Ask, ForumError, Frame, Kept, Room, Step, Timestamp};

/// An app of its own to try the phone's and the tablet's screens on a computer
/// (`--features phone-test`), with its own settings and its own sign-in.
const PHONE_TEST: bool = cfg!(feature = "phone-test");
const APP_ID: &str = if PHONE_TEST {
    "com.wempos-forum.phone-test"
} else {
    "com.wempos-forum.desktop"
};
const NAME: &str = if PHONE_TEST {
    "Phone and Tablet Test"
} else {
    "Wempo's Forum"
};
/// For the member's list of signed-in apps. Not the computer's own name: people
/// put their real one in there.
const COMPUTER: &str = if cfg!(target_os = "macos") {
    "Mac"
} else if cfg!(target_os = "windows") {
    "Windows"
} else {
    "Linux"
};
const SYSTEM_FONT: &str = ".SystemUIFont";
const FONT: &str = "Wempos Forum Text";
const FONTS: [&[u8]; 5] = [
    include_bytes!("../../fonts/text/wempos-forum-text-regular.ttf"),
    include_bytes!("../../fonts/text/wempos-forum-text-bold.ttf"),
    include_bytes!("../../fonts/text/wempos-forum-text-italic.ttf"),
    include_bytes!("../../fonts/text/wempos-forum-text-bold-italic.ttf"),
    include_bytes!("../../fonts/text/wempos-forum-icons.ttf"),
];
const ICON_FONT: &str = "Wempos Forum Icons";
/// The website prefers the reader's own Comic Sans too; ours only stands in for it.
const OWN_FONT: &str = "Comic Sans MS";
/// The owner's crown, already tilted the way the website tilts it.
const CROWN: &str = "art:crown";
const CROWN_ART: &[u8] = include_bytes!("../../screens/art/crown.svg");
const MONO: &str = if cfg!(target_os = "macos") {
    "Menlo"
} else if cfg!(target_os = "windows") {
    "Consolas"
} else {
    "DejaVu Sans Mono"
};
/// As far as the edge a window opens and stops, at least.
const SMALLEST: (f32, f32) = if PHONE_TEST {
    (320., 320.)
} else {
    (360., 480.)
};
const USUAL: (f32, f32) = if PHONE_TEST {
    (412., 892.)
} else {
    (1320., 840.)
};
const FRAMES: u8 = 4;
/// More than fit in a post, so the app can say which ones it left out.
const MOST_FILES: usize = 10;
const MINUTE: Duration = Duration::from_secs(60);

/// A picture that is here, or None while it's on its way or isn't there.
type Gallery = Rc<RefCell<HashMap<String, Option<Arc<Image>>>>>;

/// What the screen was drawn from last. Scrolling draws a window again and
/// again, and none of that changes the post list.
struct Drawn {
    dark: bool,
    room: Room,
    tree: Value,
}

struct Forum {
    app: wempos_forum_core::App,
    client: Arc<ForumClient>,
    /// The session of this forum that's in the computer's own password store,
    /// and whose it is. None while nobody could look.
    put_away: Option<Option<(String, String)>>,
    /// The last thing that was asked of that store. The next one waits for it.
    keyring: Task<()>,
    /// The sign-in that\'s open in the browser.
    listening: Option<Task<()>>,
    /// The core talks to the forum on tokio; GPUI only draws.
    network: Arc<Runtime>,
    theme: Option<String>,
    drawn: Option<Drawn>,
    pictures: Gallery,
    /// Pictures the screen wanted and nobody asked for yet.
    wanted: Rc<RefCell<Vec<String>>>,
    scroll: Rc<RefCell<HashMap<String, ScrollHandle>>>,
    show: Rc<RefCell<Option<Show>>>,
    boxes: TextBoxes,
    touched: Rc<RefCell<Touched>>,
    entered: Rc<RefCell<Entered>>,
    faces: Rc<Vec<Face>>,
    font: &'static str,
    /// The device's own font, for who doesn't want ours.
    plain: &'static str,
    /// How the reader wants it to look, and the styles for that.
    looks: (serde_json::Value, Rc<[Rule]>),
    focus: FocusHandle,
    /// Hears every key before the text boxes do.
    _keys: Subscription,
}

/// The app's own fonts by name, in the order of `FONTS`.
fn faces() -> Vec<Face> {
    let looks = [
        (FONT, false, false),
        (FONT, true, false),
        (FONT, false, true),
        (FONT, true, true),
        (ICON_FONT, false, false),
    ];
    let made = looks.into_iter().zip(FONTS);
    made.map(|((family, bold, italic), bytes)| Face {
        family: family.into(),
        bold,
        italic,
        bytes,
    })
    .collect()
}

/// The name a forum's session has in the computer's password store. The test
/// app has its own: signing out of one app would leave the other with a dead one.
fn key_name(client: &ForumClient) -> String {
    let origin = client.origin().as_str();
    if PHONE_TEST {
        format!("{origin}#phone-test")
    } else {
        origin.to_owned()
    }
}

/// Where the reader's language and theme are kept.
fn kept_file() -> Option<PathBuf> {
    Some(dirs::config_dir()?.join(APP_ID).join("settings.json"))
}

fn read_kept() -> Kept {
    let text = kept_file().and_then(|file| std::fs::read_to_string(file).ok());
    text.and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn write_kept(kept: &Kept) -> std::io::Result<()> {
    let Some(file) = kept_file() else {
        return Ok(());
    };
    if let Some(folder) = file.parent() {
        std::fs::create_dir_all(folder)?;
    }
    std::fs::write(file, serde_json::to_vec_pretty(kept)?)
}

/// The posts to read without a line. Only copies, so they're where no backup
/// takes them along.
fn saved_file() -> Option<PathBuf> {
    Some(dirs::cache_dir()?.join(APP_ID).join("posts.json"))
}

fn read_saved() -> String {
    let text = saved_file().and_then(|file| std::fs::read_to_string(file).ok());
    text.unwrap_or_default()
}

fn write_saved(text: &str) -> std::io::Result<()> {
    let Some(file) = saved_file() else {
        return Ok(());
    };
    if text.is_empty() {
        return match std::fs::remove_file(file) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        };
    }
    if let Some(folder) = file.parent() {
        std::fs::create_dir_all(folder)?;
    }
    std::fs::write(file, text)
}

/// None: it's something else.
fn drawing(bytes: Vec<u8>) -> Option<Arc<Image>> {
    let kind = ImageFormat::from_mime_type(picture::kind(&bytes)?)?;
    Some(Arc::new(Image::from_bytes(kind, bytes)))
}

/// These files with their names, each a bit more than a picture may be at most.
fn read_files(paths: &[PathBuf]) -> Vec<(String, Vec<u8>)> {
    let read = |path: &PathBuf| {
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        let mut bytes = Vec::new();
        let file = std::fs::File::open(path);
        let read = file.and_then(|file| file.take(MOST_BYTES as u64 + 1).read_to_end(&mut bytes));
        if let Err(error) = read {
            // It counts as "not a picture" then, and the app says so.
            eprintln!("couldn't read {name}: {error}");
            bytes.clear();
        }
        (name.into_owned(), bytes)
    };
    paths.iter().take(MOST_FILES).map(read).collect()
}

/// Only the pictures that come with the app.
fn gallery() -> Gallery {
    let crown = Image::from_bytes(ImageFormat::Svg, CROWN_ART.to_vec());
    let own = HashMap::from([(CROWN.to_owned(), Some(Arc::new(crown)))]);
    Rc::new(RefCell::new(own))
}

impl Forum {
    fn new(
        client: ForumClient,
        network: Runtime,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let languages = sys_locale::get_locales().collect();
        let mut app = wempos_forum_core::App::new(client.origin().clone(), read_kept(), languages)
            .on_computer(COMPUTER);
        app.read_saved(&read_saved());
        let this = cx.weak_entity();
        let keys = cx.intercept_keystrokes(move |event, window, cx| {
            // An error here only means the window is gone.
            let took = this.update(cx, |this, cx| this.take_key(&event.keystroke, window, cx));
            if matches!(took, Ok(true)) {
                cx.stop_propagation();
            }
        });
        let mut forum = Self {
            app,
            client: Arc::new(client),
            put_away: None,
            keyring: Task::ready(()),
            listening: None,
            network: Arc::new(network),
            theme: std::env::var("WEMPO_THEME").ok(),
            drawn: None,
            pictures: gallery(),
            wanted: Rc::default(),
            scroll: Rc::default(),
            show: Rc::default(),
            boxes: TextBoxes::default(),
            touched: Rc::default(),
            entered: Rc::default(),
            faces: Rc::new(faces()),
            font: if cx
                .text_system()
                .all_font_names()
                .iter()
                .any(|name| name == OWN_FONT)
            {
                OWN_FONT
            } else {
                FONT
            },
            plain: plain_font(cx),
            looks: (serde_json::Value::Null, screens::posts::STYLES.into()),
            focus: cx.focus_handle(),
            _keys: keys,
        };
        window.focus(&forum.focus, cx);
        // A button that goes away after its click would take the keyboard along.
        cx.on_focus_lost(window, |this, window, cx| window.focus(&this.focus, cx))
            .detach();
        cx.observe_window_bounds(window, |this, window, _| {
            let (at, whole) = match window.window_bounds() {
                WindowBounds::Windowed(at) => (at, false),
                WindowBounds::Maximized(at) | WindowBounds::Fullscreen(at) => (at, true),
            };
            let at = [at.origin.x, at.origin.y, at.size.width, at.size.height];
            let at = at.map(|side| f32::from(side).round() as i32);
            this.app.keep_frame(Frame { at, whole });
        })
        .detach();
        cx.on_release(|this, _| this.write_down()).detach();
        cx.on_app_quit(|this, _| {
            this.write_down();
            async {}
        })
        .detach();
        cx.observe_window_appearance(window, |_, _, cx| cx.notify())
            .detach();
        let first = forum.app.start();
        forum.sign_in_again(first, window, cx);
        // "5 minutes ago" has to move on by itself.
        cx.spawn_in(window, async move |this, cx| loop {
            cx.background_executor().timer(MINUTE).await;
            let gone = this.update_in(cx, |this, window, cx| {
                if window.is_window_active() {
                    let steps = this.app.minute();
                    this.run(steps, window, cx);
                }
                this.changed(cx);
            });
            if gone.is_err() {
                break;
            }
        })
        .detach();
        forum
    }

    fn changed(&mut self, cx: &mut Context<Self>) {
        self.drawn = None;
        cx.notify();
    }

    fn run(&mut self, steps: Vec<Step>, window: &mut Window, cx: &mut Context<Self>) {
        let mut steps = steps.into_iter();
        while let Some(step) = steps.next() {
            match step {
                Step::Ask(ask) => self.ask(ask, window, cx),
                Step::Connect(origin) => match ForumClient::new(origin.as_str()) {
                    Ok(client) => {
                        self.client = Arc::new(client);
                        // Two forums can have a picture with the same address.
                        self.pictures = gallery();
                        self.scroll.borrow_mut().clear();
                        self.put_away = None;
                        return self.sign_in_again(steps.collect(), window, cx);
                    }
                    Err(error) => eprintln!("couldn't open {origin}: {error}"),
                },
                Step::Forget => match ForumClient::new(self.client.origin().as_str()) {
                    Ok(client) => self.client = Arc::new(client),
                    Err(error) => eprintln!("couldn't start over: {error}"),
                },
                Step::Remove(origin) => {
                    let earlier = std::mem::replace(&mut self.keyring, Task::ready(()));
                    self.keyring = cx.spawn(async move |_, cx| {
                        earlier.await;
                        let gone = cx.update(|cx| cx.delete_credentials(origin.as_str()));
                        if let Err(error) = gone.await {
                            eprintln!("couldn't take out your sign-in for {origin}: {error}");
                        }
                    });
                }
                Step::Browse(url) => cx.open_url(url.as_str()),
                Step::Listen(tried) => {
                    self.listening = tried.map(|tried| self.listen(tried, window, cx));
                }
                Step::Pick(name) => self.pick_files(name, window, cx),
                // Only on phones: this window says it has none of its own.
                Step::Share { address, .. } => cx.open_url(address.as_str()),
                Step::Copy(text) | Step::CopySecret(text) => {
                    cx.write_to_clipboard(ClipboardItem::new_string(text))
                }
                Step::CopyPicture(picture) => {
                    let png = Image::from_bytes(ImageFormat::Png, picture.bytes.to_vec());
                    cx.write_to_clipboard(ClipboardItem::new_image(&png));
                }
                Step::Top(place) => {
                    self.scroll.borrow_mut().remove(&place);
                }
                Step::Show { id, spot } => {
                    let spot = match spot {
                        wempos_forum_core::Spot::Top => Spot::Top,
                        wempos_forum_core::Spot::Middle => Spot::Middle,
                        wempos_forum_core::Spot::Near => Spot::Near,
                    };
                    self.show.replace(Some(Show { id, spot }));
                }
                Step::Scroll { place, by } => {
                    if let Some(part) = self.scroll.borrow().get(&place) {
                        let (now, lowest) = (part.offset(), -part.max_offset().y);
                        let y = now.y - part.bounds().size.height * by.clamp(-1e4, 1e4);
                        part.set_offset(point(now.x, y.clamp(lowest.min(px(0.)), px(0.))));
                    }
                }
                Step::Focus(name) => {
                    focus_box(self.boxes.clone(), name, FRAMES, window, cx);
                }
                Step::Format { name, kind } => {
                    if let Some(text_box) = self.boxes.borrow().get(&name) {
                        let how = |text: &str, picked| {
                            let change = format::change(&kind, text, picked)?;
                            Some((change.place, change.text, change.select))
                        };
                        text_box.rewrite(how, window, cx);
                    }
                }
                Step::Chime => play_chime(),
                Step::Keep => self.write_down(),
                Step::Save(export) => self.save_export(export, window, cx),
                Step::KeepSaved(text) => {
                    if let Err(error) = write_saved(&text) {
                        eprintln!("couldn't keep a post to read later: {error}");
                    }
                }
                Step::Session(member) => self.keep_session(member, cx),
            }
        }
    }

    /// The computer's own window for where a new file goes.
    fn save_export(&self, export: Export, window: &Window, cx: &mut Context<Self>) {
        let folder = dirs::download_dir().or_else(dirs::home_dir);
        let picked = cx.prompt_for_new_path(&folder.unwrap_or_default(), Some(&export.name));
        let name = export.name.clone();
        cx.spawn_in(window, async move |this, cx| {
            let done = match picked.await {
                Ok(Ok(Some(path))) => {
                    let copy = async move { export::put(&export, &path) };
                    cx.background_spawn(copy)
                        .await
                        .map_err(|error| error.to_string())
                }
                Ok(Err(error)) => Err(error.to_string()),
                // Closed without picking a place.
                _ => Ok(()),
            };
            if let Err(why) = done {
                // An error here only means the window is gone.
                let _ = this.update(cx, |this, cx| {
                    this.app.not_saved(&name, why);
                    this.changed(cx);
                });
            }
        })
        .detach();
    }

    /// The computer's own window for picking files.
    fn pick_files(&self, name: String, window: &Window, cx: &mut Context<Self>) {
        let picked = cx.prompt_for_paths(PathPromptOptions {
            files: true,
            directories: false,
            multiple: true,
            prompt: None,
        });
        let from = self.client.clone();
        cx.spawn_in(window, async move |this, cx| {
            let picked = match picked.await {
                Ok(Ok(Some(paths))) => Ok(paths),
                Ok(Err(error)) => Err(error.to_string()),
                // Closed without picking one.
                _ => return,
            };
            // An error here only means the window is gone.
            let _ = this.update_in(cx, |this, window, cx| match picked {
                // Another forum or member by now: it wasn't picked for them.
                _ if !Arc::ptr_eq(&from, &this.client) => {}
                Ok(paths) => this.attach_files(name, paths, window, cx),
                Err(why) => {
                    this.app.not_picked(why);
                    this.changed(cx);
                }
            });
        })
        .detach();
    }

    fn attach_files(
        &self,
        name: String,
        paths: Vec<PathBuf>,
        window: &Window,
        cx: &mut Context<Self>,
    ) {
        let read = cx.background_spawn(async move { read_files(&paths) });
        let from = self.client.clone();
        cx.spawn_in(window, async move |this, cx| {
            let files = read.await;
            // An error here only means the window is gone.
            let _ = this.update_in(cx, |this, window, cx| {
                if Arc::ptr_eq(&from, &this.client) {
                    this.attach(&name, files, window, cx);
                }
            });
        })
        .detach();
    }

    fn attach(
        &mut self,
        name: &str,
        files: Vec<(String, Vec<u8>)>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let steps = self.app.attach(name, files);
        self.run(steps, window, cx);
        self.changed(cx);
    }

    /// The text box with the cursor in it.
    fn typing(&self, window: &Window, cx: &App) -> Option<String> {
        let boxes = self.boxes.borrow();
        let mut boxes = boxes.iter();
        let here = boxes.find(|(_, text_box)| text_box.is_focused(window, cx));
        here.map(|(name, _)| name.clone())
    }

    /// A key that isn't for the text box it's pressed in: one for the names
    /// that came up, or a paste with a picture instead of text.
    fn take_key(&mut self, key: &Keystroke, window: &mut Window, cx: &mut Context<Self>) -> bool {
        let held = key.modifiers;
        let name = key.key.as_str();
        let typing = self.typing(window, cx).is_some();
        if typing && !held.modified() && self.app.is_suggesting() {
            let ours = matches!(name, "up" | "down" | "enter" | "tab" | "escape");
            if ours {
                self.act("mentionKey", &[Value::Text(name.into())], window, cx);
            }
            return ours;
        }
        if name != "v" || !held.secondary(cx) || held.shift || held.alt {
            return false;
        }
        let clipboard = cx.read_from_clipboard();
        let page = self.typing(window, cx).filter(|name| {
            let boxes = self.boxes.borrow();
            boxes.get(name).is_some_and(TextBox::takes_pages)
        });
        // Files only have paths, and those aren't for reading.
        let is_text = |entry: &ClipboardEntry| matches!(entry, ClipboardEntry::String(_));
        let item = clipboard.as_ref();
        let item = item.filter(|item| item.entries().iter().any(is_text));
        let text = item.and_then(ClipboardItem::text);
        if let Some((name, text)) = page.zip(text) {
            self.paste(name, text, window, cx);
            return true;
        }
        let Some(place) = self.app.picture_place() else {
            return false;
        };
        let entries = clipboard.map(ClipboardItem::into_entries);
        let entries: Vec<_> = entries.into_iter().flatten().collect();
        // Text copied from a document can come with a picture of itself.
        let paths = entries.iter().find_map(|entry| match entry {
            ClipboardEntry::ExternalPaths(paths) => Some(paths.paths().to_vec()),
            _ => None,
        });
        if let Some(paths) = paths {
            self.attach_files(place, paths, window, cx);
            return true;
        }
        if entries.iter().any(is_text) {
            return false;
        }
        let pictures: Vec<_> = entries
            .into_iter()
            .filter_map(|entry| match entry {
                ClipboardEntry::Image(image) => {
                    let end = image.format.mime_type().rsplit('/').next();
                    Some((format!("picture.{}", end.unwrap_or("png")), image.bytes))
                }
                _ => None,
            })
            .collect();
        let any = !pictures.is_empty();
        if any {
            self.attach(&place, pictures, window, cx);
        }
        any
    }

    /// Waits for the browser to come back with who signed in. Dropping the task
    /// ends it.
    fn listen(&self, tried: BrowserTry, window: &Window, cx: &mut Context<Self>) -> Task<()> {
        let network = self.network.clone();
        let farewell = self.app.farewell();
        cx.spawn_in(window, async move |this, cx| {
            let opened = network.spawn(Listener::open()).await;
            let opened = opened.unwrap_or_else(|error| Err(ForumError::Network(error.to_string())));
            let port = opened.as_ref().map(Listener::port).map_err(Clone::clone);
            // An error here only means the window is gone.
            let _ = this.update_in(cx, |this, window, cx| {
                let steps = this.app.listens(port);
                this.run(steps, window, cx);
                this.changed(cx);
            });
            let Ok(listener) = opened else { return };
            // In a set, because that ends with the task that has it.
            let mut waiting = JoinSet::new();
            let answer = async move { listener.answer(&tried, &farewell).await };
            waiting.spawn_on(answer, network.handle());
            let answer = waiting.join_next().await.and_then(Result::ok).flatten();
            let _ = this.update_in(cx, |this, window, cx| {
                let steps = this.app.browser_said(answer);
                this.run(steps, window, cx);
                this.changed(cx);
                window.activate_window();
            });
        })
    }

    /// What was copied from a web page keeps its bold, links and lists. GPUI
    /// only hands out plain text, so the formatted side comes from `arboard`,
    /// away from the window: whoever has it may take a while to answer.
    fn paste(&self, place: String, text: String, window: &Window, cx: &mut Context<Self>) {
        let markup = cx.background_spawn(async {
            // Without a formatted side this is an error, and the text will do.
            let html = Clipboard::new().and_then(|mut all| all.get().html()).ok()?;
            paste::to_markup(&html)
        });
        cx.spawn_in(window, async move |this, cx| {
            let text = markup.await.unwrap_or(text);
            // An error here only means the window is gone.
            let _ = this.update_in(cx, |this, window, cx| {
                if let Some(text_box) = this.boxes.borrow().get(&place) {
                    let how = |_: &str, picked: std::ops::Range<usize>| {
                        let end = picked.start + text.len();
                        Some((picked, text, end..end))
                    };
                    text_box.rewrite(how, window, cx);
                }
            });
        })
        .detach();
    }

    /// Gets this forum's session back out of the computer's password store, and
    /// goes on with `steps` then: they're for whoever was signed in.
    fn sign_in_again(&mut self, steps: Vec<Step>, window: &Window, cx: &mut Context<Self>) {
        let client = self.client.clone();
        let earlier = std::mem::replace(&mut self.keyring, Task::ready(()));
        self.keyring = cx.spawn_in(window, async move |this, cx| {
            earlier.await;
            let key = key_name(&client);
            let stored = match cx.update(|_, cx| cx.read_credentials(&key)) {
                Ok(stored) => stored.await,
                // The window is gone.
                Err(_) => return,
            };
            // An error here only means the window is gone.
            let _ = this.update_in(cx, |this, window, cx| {
                // Another forum was opened in between.
                if client.origin() != this.client.origin() {
                    return;
                }
                match stored {
                    // The store can ask for its own password first, and that takes
                    // a while: whoever signed in by hand in between stays.
                    Ok(_) if this.app.is_taken() => {}
                    Ok(Some((member, session))) => match String::from_utf8(session) {
                        Ok(session) => {
                            this.client.keep_session(&session);
                            this.put_away = Some(Some((member, session)));
                        }
                        Err(_) => eprintln!("your sign-in can't be read"),
                    },
                    Ok(None) => this.put_away = Some(None),
                    Err(error) => eprintln!("couldn't look for your sign-in: {error}"),
                }
                this.run(steps, window, cx);
                this.changed(cx);
            });
        });
    }

    /// Puts the session where this computer keeps passwords, or takes it out.
    /// It never goes in a file: whoever has it is signed in.
    fn keep_session(&mut self, member: Option<String>, cx: &mut Context<Self>) {
        let now = member.and_then(|member| Some((member, self.client.kept_session()?)));
        if self.put_away.as_ref() == Some(&now) {
            return;
        }
        let client = self.client.clone();
        // Nobody could look, and nobody is signed in: there may be nothing to take out.
        let unsure = self.put_away.is_none() && now.is_none();
        self.put_away = Some(now.clone());
        let earlier = std::mem::replace(&mut self.keyring, Task::ready(()));
        self.keyring = cx.spawn(async move |this, cx| {
            earlier.await;
            let key = key_name(&client);
            // Linux keeps one for every name, so the old one always goes first.
            let mut done = cx.update(|cx| cx.delete_credentials(&key)).await;
            if let Some((member, session)) = now {
                let write = cx.update(|cx| cx.write_credentials(&key, &member, session.as_bytes()));
                done = write.await;
            }
            if let Err(error) = done {
                eprintln!("couldn't keep your sign-in: {error}");
                if unsure {
                    return;
                }
                // An error here only means the window is gone.
                let _ = this.update(cx, |this, cx| {
                    if client.origin() == this.client.origin() {
                        this.app.not_kept();
                        this.changed(cx);
                    }
                });
            }
        });
    }

    fn write_down(&self) {
        if let Err(error) = write_kept(self.app.kept()) {
            eprintln!("couldn't remember your settings: {error}");
        }
    }

    fn ask(&self, ask: Ask, window: &Window, cx: &mut Context<Self>) {
        let client = self.client.clone();
        let from = client.clone();
        let asked = ask.clone();
        let answer = self.network.spawn(async move { client.ask(&asked).await });
        cx.spawn_in(window, async move |this, cx| {
            let answer = answer
                .await
                .unwrap_or_else(|error| Err(ForumError::Network(error.to_string())));
            // An error here only means the window is gone.
            let _ = this.update_in(cx, |this, window, cx| {
                // It comes from the forum that was open before.
                if !Arc::ptr_eq(&from, &this.client) {
                    return;
                }
                let steps = this.app.receive(&ask, answer);
                this.run(steps, window, cx);
                this.changed(cx);
            });
        })
        .detach();
    }

    fn fetch_pictures(&mut self, cx: &mut Context<Self>) {
        // The ones that went with a post, and codes to scan, don't come back.
        self.pictures.borrow_mut().retain(|address, _| {
            !address.starts_with("own:") || self.app.own_picture(address).is_some()
        });
        for address in self.wanted.take() {
            if let Some(own) = self.app.own_picture(&address) {
                let mut pictures = self.pictures.borrow_mut();
                pictures.insert(address, drawing(own.bytes.to_vec()));
                // This runs while the window is drawn, when asking to draw it again does nothing.
                let window = cx.entity();
                cx.defer(move |cx| window.update(cx, |_, cx| cx.notify()));
                continue;
            }
            let client = self.client.clone();
            let from = client.clone();
            let asked = address.clone();
            let answer = if math::is_math(&address) {
                self.network.spawn_blocking(move || {
                    let drawn =
                        math::draw(&asked).ok_or_else(|| ForumError::Network(asked.clone()))?;
                    Ok(drawn.bytes.to_vec())
                })
            } else {
                self.network
                    .spawn(async move { client.picture(&asked).await })
            };
            cx.spawn(async move |this, cx| {
                let Ok(Ok(bytes)) = answer.await else {
                    return;
                };
                let Some(picture) = drawing(bytes) else {
                    return;
                };
                // An error here only means the window is gone.
                let _ = this.update(cx, |this, cx| {
                    if !Arc::ptr_eq(&from, &this.client) {
                        return;
                    }
                    this.pictures.borrow_mut().insert(address, Some(picture));
                    cx.notify();
                });
            })
            .detach();
        }
    }

    fn dark(&self, window: &Window) -> bool {
        match self.theme.as_deref() {
            Some(theme) => theme == "dark",
            None => matches!(
                window.appearance(),
                WindowAppearance::Dark | WindowAppearance::VibrantDark
            ),
        }
    }

    /// What the core wants to know about this window.
    fn look(&self, window: &Window) -> wempos_forum_core::Window {
        wempos_forum_core::Window {
            now: Timestamp::now(),
            dark: self.dark(window),
            room: Room::of(window.viewport_size().width.into()),
            shares: false,
        }
    }

    /// What the screen's `act.something(...)` calls do.
    fn act(&mut self, name: &str, with: &[Value], window: &mut Window, cx: &mut Context<Self>) {
        let with: Vec<serde_json::Value> = with.iter().map(Value::to_json).collect();
        let look = self.look(window);
        let steps = self.app.act(name, &with, &look);
        self.run(steps, window, cx);
        self.changed(cx);
    }
}

/// Beside the window: opening the speakers can take a moment, and a computer
/// without any just stays quiet.
fn play_chime() {
    const RATE: NonZero<u32> = NonZero::new(44_100).unwrap();
    std::thread::spawn(|| {
        let mut speakers = match rodio::DeviceSinkBuilder::open_default_sink() {
            Ok(speakers) => speakers,
            Err(error) => return eprintln!("no sound: {error}"),
        };
        speakers.log_on_drop(false);
        let loud = |sample| f32::from(sample) / f32::from(i16::MAX);
        let sound: Vec<f32> = chime(RATE.get()).into_iter().map(loud).collect();
        let player = rodio::Player::connect_new(speakers.mixer());
        player.append(rodio::buffer::SamplesBuffer::new(
            NonZero::<u16>::MIN,
            RATE,
            sound,
        ));
        player.sleep_until_end();
    });
}

impl Render for Forum {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        forget_passwords(&self.boxes);
        let look = self.look(window);
        let dark = self.app.dark(look.dark);
        let fresh = self
            .drawn
            .as_ref()
            .is_some_and(|drawn| drawn.dark == dark && drawn.room == look.room);
        if !fresh {
            if PHONE_TEST {
                window.set_window_title(&format!("{} (phone and tablet test)", self.app.title()));
            } else {
                window.set_window_title(&self.app.title());
            }
            let mut view = self.app.view(&look);
            if PHONE_TEST {
                // What the phone's own app says too: fingers, not keys.
                view["touch"] = true.into();
            }
            if self.looks.0 != view["look"] {
                let wanted = view["look"].clone();
                // The desktops have no one way to say that somebody needs more contrast.
                let strong = (wanted["contrast"] == "on").then_some(screens::posts::STRONG);
                let styles = fitted(screens::posts::STYLES, strong, &Value::from_json(&wanted));
                self.looks = (wanted, styles.into());
            }
            self.drawn = Some(Drawn {
                dark,
                room: look.room,
                tree: screens::posts::posts(Value::from_json(&view)),
            });
        }
        let right_to_left = self
            .drawn
            .as_ref()
            .is_some_and(|drawn| drawn.tree.field("props").field("dir").as_text() == Some("rtl"));
        let this = cx.weak_entity();
        let (pictures, wanted) = (self.pictures.clone(), self.wanted.clone());
        let screen = Screen {
            styles: self.looks.1.clone(),
            dark,
            right_to_left,
            mono: MONO.into(),
            pictures: Rc::new(move |address| {
                let known = pictures.borrow().get(address).cloned();
                if known.is_none() {
                    pictures.borrow_mut().insert(address.to_owned(), None);
                    wanted.borrow_mut().push(address.to_owned());
                }
                known.flatten().map(ImageSource::Image)
            }),
            scroll: self.scroll.clone(),
            show: self.show.clone(),
            boxes: self.boxes.clone(),
            faces: self.faces.clone(),
            touched: self.touched.clone(),
            entered: self.entered.clone(),
            on_act: Rc::new(move |name, with, window, cx| {
                // An error here only means the window is gone.
                let _ = this.update(cx, |this, cx| this.act(name, with, window, cx));
            }),
        };
        let made = self
            .drawn
            .as_ref()
            .map(|drawn| screen.draw(&drawn.tree, "app"));
        self.fetch_pictures(cx);
        div()
            .size_full()
            .track_focus(&self.focus)
            .on_key_down(cx.listener(|this, event: &KeyDownEvent, window, cx| {
                let key = &event.keystroke;
                let held = key.modifiers;
                if key.key == "tab" && !held.alt && !held.secondary(cx) {
                    return if held.shift {
                        window.focus_prev(cx);
                    } else {
                        window.focus_next(cx);
                    };
                }
                let typing = this.typing(window, cx);
                if held.alt {
                    let back = if this.app.right_to_left() {
                        "right"
                    } else {
                        "left"
                    };
                    if key.key == back && typing.is_none() {
                        this.act("back", &[], window, cx);
                    }
                    return;
                }
                // Ctrl, or Command on a Mac.
                if held.secondary(cx) {
                    match key.key.as_str() {
                        "q" => cx.quit(),
                        #[cfg(feature = "phone-test")]
                        size if sizes::pick(size, window, cx) => {}
                        "w" if !this.app.is_reading() => window.remove_window(),
                        name => {
                            let with = [Some(name.into()), typing].into_iter().flatten();
                            let with: Vec<_> =
                                with.map(|text: String| Value::Text(text.into())).collect();
                            this.act("held", &with, window, cx);
                        }
                    }
                    return;
                }
                let steady = matches!(
                    key.key.as_str(),
                    "up" | "down" | "pageup" | "pagedown" | "space"
                );
                if held.control || held.platform || (event.is_held && !steady) {
                    return;
                }
                if let Some(name) = typing {
                    if key.key == "escape" {
                        // Names that are still on their way don't come any more.
                        this.act("mentionKey", &[Value::Text("escape".into())], window, cx);
                        window.focus(&this.focus, cx);
                        // A small window goes away with its box.
                        if matches!(name.as_str(), "emoji" | "saved" | "part" | "part-new") {
                            this.act("close", &[], window, cx);
                        }
                    }
                    return;
                }
                let name = key.key_char.as_ref().unwrap_or(&key.key);
                let name = if name.trim().is_empty() || key.key == "escape" {
                    &key.key
                } else {
                    name
                };
                this.act("key", &[Value::Text(name.as_str().into())], window, cx);
            }))
            .on_drop(cx.listener(|this, dropped: &ExternalPaths, window, cx| {
                if let Some(name) = this.app.picture_place() {
                    this.attach_files(name, dropped.paths().to_vec(), window, cx);
                }
            }))
            // The button for "back" on the side of a mouse.
            .on_mouse_down(
                MouseButton::Navigate(NavigationDirection::Back),
                cx.listener(|this, _, window, cx| this.act("back", &[], window, cx)),
            )
            .flex()
            .flex_col()
            .font_family(if self.looks.0["plain"] == true {
                self.plain
            } else {
                self.font
            })
            .map(with_emoji)
            .font_weight(FontWeight::NORMAL)
            .when(right_to_left, |look| look.text_right())
            .children(made)
    }
}

/// The device's own font. On Linux it can be one that GPUI has no bold letters for, and then the
/// first common one that has them.
fn plain_font(cx: &gpui::App) -> &'static str {
    let bold = |family: &&str| {
        let fonts = cx.text_system();
        let family = gpui::font(gpui::SharedString::from(family.to_string()));
        fonts.resolve_font(&family) != fonts.resolve_font(&family.clone().bold())
    };
    [SYSTEM_FONT, "Noto Sans", "DejaVu Sans", "Liberation Sans"]
        .into_iter()
        .find(bold)
        .unwrap_or(SYSTEM_FONT)
}

/// Emoji come from the emoji font, also where another one has them without colors.
#[cfg(target_os = "linux")]
fn with_emoji<E: Styled>(mut look: E) -> E {
    let fonts = FontFallbacks::from_fonts(vec![emoji::FAMILY.to_owned()]);
    look.text_style().font_fallbacks = Some(fonts);
    look
}

#[cfg(not(target_os = "linux"))]
fn with_emoji<E: Styled>(look: E) -> E {
    look
}

/// Puts the cursor in a text box. One that only comes with the next drawing
/// isn't there yet, so this waits for it a few frames.
fn focus_box(boxes: TextBoxes, name: String, frames: u8, window: &mut Window, cx: &mut App) {
    if let Some(text_box) = boxes.borrow().get(&name) {
        return text_box.focus(window, cx);
    }
    if frames > 0 {
        window.on_next_frame(move |window, cx| focus_box(boxes, name, frames - 1, window, cx));
    }
}

/// Where the window was the last time, if that is still on a screen.
fn first_place(frame: Option<Frame>, cx: &App) -> WindowBounds {
    let usual = Bounds::centered(None, size(px(USUAL.0), px(USUAL.1)), cx);
    let Some(Frame { at, whole }) = frame else {
        return WindowBounds::Windowed(usual);
    };
    let [left, top, width, height] = at.map(|side| px(side as f32));
    let last = Bounds::new(
        point(left, top),
        size(width.max(px(SMALLEST.0)), height.max(px(SMALLEST.1))),
    );
    let seen = cx
        .displays()
        .iter()
        .any(|screen| screen.bounds().contains(&last.center()));
    let place = if seen { last } else { usual };
    if whole {
        WindowBounds::Maximized(place)
    } else {
        WindowBounds::Windowed(place)
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let forum = std::env::var("WEMPO_FORUM").unwrap_or_else(|_| read_kept().origin().into());
    let client = ForumClient::new(&forum)?;
    if let Err(error) = export::clean_up(&std::env::temp_dir()) {
        eprintln!("couldn't look for old files to remove: {error}");
    }
    let network = Runtime::new()?;
    gpui_platform::application().run(move |cx: &mut App| {
        wempiler_gpui::init(cx);
        #[cfg(feature = "phone-test")]
        sizes::menu(cx);
        cx.set_reduce_motion(motion::less());
        let mut fonts = FONTS.map(Into::into).to_vec();
        #[cfg(target_os = "linux")]
        fonts.extend(emoji::font().map(Into::into));
        if let Err(error) = cx.text_system().add_fonts(fonts) {
            eprintln!("the forum's own font didn't load, using another one: {error}");
        }
        let options = WindowOptions {
            window_bounds: Some(first_place(read_kept().frame, cx)),
            window_min_size: Some(size(px(SMALLEST.0), px(SMALLEST.1))),
            titlebar: Some(gpui::TitlebarOptions {
                title: Some(NAME.into()),
                ..Default::default()
            }),
            app_id: Some(APP_ID.to_owned()),
            ..Default::default()
        };
        let opened = cx.open_window(options, |window, cx| {
            cx.new(|cx| Forum::new(client, network, window, cx))
        });
        cx.spawn(async move |cx| {
            if let Err(error) = opened.await {
                eprintln!("couldn't open a window: {error}");
                cx.update(|cx| cx.quit());
            }
        })
        .detach();
        cx.on_window_closed(|cx, _| {
            if cx.windows().is_empty() {
                cx.quit();
            }
        })
        .detach();
        cx.activate(true);
    });
    Ok(())
}
