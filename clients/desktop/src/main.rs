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

mod motion;
mod screens;

use std::cell::RefCell;
use std::collections::HashMap;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use gpui::{
    div, point, prelude::*, px, size, App, Bounds, ClipboardItem, Context, FocusHandle, FontWeight,
    Image, ImageFormat, ImageSource, KeyDownEvent, MouseButton, NavigationDirection, ScrollHandle,
    Task, Window, WindowAppearance, WindowBounds, WindowOptions,
};
use tokio::runtime::Runtime;
use wempiler::Value;
use wempiler_gpui::{Entered, Face, Screen, Show, Spot, TextBoxes, Touched};
use wempos_forum_core::format;
use wempos_forum_core::session::ForumClient;
use wempos_forum_core::{Ask, ForumError, Frame, Kept, Room, Step, Timestamp};

const APP_ID: &str = "com.wempos-forum.desktop";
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
const SMALLEST: (f32, f32) = (360., 480.);
const USUAL: (f32, f32) = (1320., 840.);
const FRAMES: u8 = 4;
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
    focus: FocusHandle,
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

/// What kind of picture this is, by its first bytes.
fn picture_kind(bytes: &[u8]) -> Option<ImageFormat> {
    match bytes {
        [0x89, b'P', b'N', b'G', ..] => Some(ImageFormat::Png),
        [0xff, 0xd8, 0xff, ..] => Some(ImageFormat::Jpeg),
        [b'G', b'I', b'F', b'8', ..] => Some(ImageFormat::Gif),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some(ImageFormat::Webp),
        _ => None,
    }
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
        let app = wempos_forum_core::App::new(client.origin().clone(), read_kept(), languages);
        let mut forum = Self {
            app,
            client: Arc::new(client),
            put_away: None,
            keyring: Task::ready(()),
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
            focus: cx.focus_handle(),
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
                Step::Copy(text) => cx.write_to_clipboard(ClipboardItem::new_string(text)),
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
                Step::Keep => self.write_down(),
                Step::Session(member) => self.keep_session(member, cx),
            }
        }
    }

    /// Gets this forum's session back out of the computer's password store, and
    /// goes on with `steps` then: they're for whoever was signed in.
    fn sign_in_again(&mut self, steps: Vec<Step>, window: &Window, cx: &mut Context<Self>) {
        let client = self.client.clone();
        let earlier = std::mem::replace(&mut self.keyring, Task::ready(()));
        self.keyring = cx.spawn_in(window, async move |this, cx| {
            earlier.await;
            let origin = client.origin().as_str();
            let stored = match cx.update(|_, cx| cx.read_credentials(origin)) {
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
            let origin = client.origin().as_str();
            // Linux keeps one for every name, so the old one always goes first.
            let mut done = cx.update(|cx| cx.delete_credentials(origin)).await;
            if let Some((member, session)) = now {
                let write =
                    cx.update(|cx| cx.write_credentials(origin, &member, session.as_bytes()));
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
        for address in self.wanted.take() {
            let client = self.client.clone();
            let from = client.clone();
            let asked = address.clone();
            let answer = self
                .network
                .spawn(async move { client.picture(&asked).await });
            cx.spawn(async move |this, cx| {
                let Ok(Ok(bytes)) = answer.await else {
                    return;
                };
                let Some(kind) = picture_kind(&bytes) else {
                    return;
                };
                // An error here only means the window is gone.
                let _ = this.update(cx, |this, cx| {
                    if !Arc::ptr_eq(&from, &this.client) {
                        return;
                    }
                    let picture = Arc::new(Image::from_bytes(kind, bytes));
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

impl Render for Forum {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let look = self.look(window);
        let dark = self.app.dark(look.dark);
        let fresh = self
            .drawn
            .as_ref()
            .is_some_and(|drawn| drawn.dark == dark && drawn.room == look.room);
        if !fresh {
            window.set_window_title(&self.app.title());
            self.drawn = Some(Drawn {
                dark,
                room: look.room,
                tree: screens::posts::posts(Value::from_json(&self.app.view(&look))),
            });
        }
        let right_to_left = self
            .drawn
            .as_ref()
            .is_some_and(|drawn| drawn.tree.field("props").field("dir").as_text() == Some("rtl"));
        let this = cx.weak_entity();
        let (pictures, wanted) = (self.pictures.clone(), self.wanted.clone());
        let screen = Screen {
            styles: screens::posts::STYLES,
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
                let typing = this
                    .boxes
                    .borrow()
                    .iter()
                    .find(|(_, text_box)| text_box.is_focused(window, cx))
                    .map(|(name, _)| name.clone());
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
                if typing.is_some() {
                    if key.key == "escape" {
                        window.focus(&this.focus, cx);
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
            // The button for "back" on the side of a mouse.
            .on_mouse_down(
                MouseButton::Navigate(NavigationDirection::Back),
                cx.listener(|this, _, window, cx| this.act("back", &[], window, cx)),
            )
            .flex()
            .flex_col()
            .font_family(self.font)
            .font_weight(FontWeight::NORMAL)
            .when(right_to_left, |look| look.text_right())
            .children(made)
    }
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
    let network = Runtime::new()?;
    gpui_platform::application().run(move |cx: &mut App| {
        wempiler_gpui::init(cx);
        cx.set_reduce_motion(motion::less());
        if let Err(error) = cx.text_system().add_fonts(FONTS.map(Into::into).to_vec()) {
            eprintln!("the forum's own font didn't load, using another one: {error}");
        }
        let options = WindowOptions {
            window_bounds: Some(first_place(read_kept().frame, cx)),
            window_min_size: Some(size(px(SMALLEST.0), px(SMALLEST.1))),
            titlebar: Some(gpui::TitlebarOptions {
                title: Some("Wempo's Forum".into()),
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
