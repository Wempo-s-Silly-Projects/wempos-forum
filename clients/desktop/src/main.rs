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
//! are written in clients/screens, and everything that talks to the forum is
//! in clients/core.
//!
//! WEMPO_FORUM=http://localhost:8787 opens another forum, and
//! WEMPO_THEME=dark or light doesn't ask the computer which one it uses.

mod screens;

use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use gpui::{
    div, prelude::*, px, size, App, Bounds, Context, FontWeight, Window, WindowAppearance,
    WindowBounds, WindowOptions,
};
use time::OffsetDateTime;
use tokio::runtime::Runtime;
use web_to_native::Value;
use web_to_native_gpui::Screen;
use wempos_forum_core::session::ForumClient;
use wempos_forum_core::{Feed, FeedRequest, ForumError};

const FORUM: &str = "https://wempos-forum.com";
const FONT: &str = "Wempos Forum Text";
const FONTS: [&[u8]; 2] = [
    include_bytes!("../../fonts/text/wempos-forum-text-regular.ttf"),
    include_bytes!("../../fonts/text/wempos-forum-text-bold.ttf"),
];

struct Posts {
    feed: Feed,
    client: Arc<ForumClient>,
    /// The core talks to the forum on tokio; GPUI only draws.
    network: Arc<Runtime>,
    theme: Option<String>,
}

impl Posts {
    fn new(
        client: ForumClient,
        network: Runtime,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let mut posts = Self {
            feed: Feed::default(),
            client: Arc::new(client),
            network: Arc::new(network),
            theme: std::env::var("WEMPO_THEME").ok(),
        };
        cx.observe_window_appearance(window, |_, _, cx| cx.notify())
            .detach();
        let first = posts.feed.reload();
        posts.ask(first, cx);
        // "5m ago" has to move on by itself.
        cx.spawn(async move |this, cx| loop {
            cx.background_executor()
                .timer(Duration::from_secs(60))
                .await;
            if this.update(cx, |_, cx| cx.notify()).is_err() {
                break;
            }
        })
        .detach();
        posts
    }

    fn ask(&self, request: FeedRequest, cx: &mut Context<Self>) {
        let client = self.client.clone();
        let asked = request.clone();
        let answer = self.network.spawn(async move { client.feed(&asked).await });
        cx.spawn(async move |this, cx| {
            let answer = answer
                .await
                .unwrap_or_else(|error| Err(ForumError::Network(error.to_string())));
            // An error here only means the window is gone.
            let _ = this.update(cx, |this, cx| {
                this.feed.receive(&request, answer);
                cx.notify();
            });
        })
        .detach();
    }

    /// What the screen's `act.something(...)` calls do.
    fn act(&mut self, name: &str, with: &[Value], cx: &mut Context<Self>) {
        let first = with.first().unwrap_or(&Value::Missing);
        let request = match name {
            "openBoard" => Some(self.feed.open_board(first.as_text().map(str::to_owned))),
            "loadMore" => self.feed.load_more(),
            "reload" => Some(self.feed.reload()),
            "togglePost" => {
                if let Value::Number(id) = first {
                    self.feed.toggle_post(*id as i64);
                }
                None
            }
            _ => {
                eprintln!("the screen asked for \"{name}\", which this app doesn't know yet");
                None
            }
        };
        if let Some(request) = request {
            self.ask(request, cx);
        }
        cx.notify();
    }
}

impl Render for Posts {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let dark = match self.theme.as_deref() {
            Some(theme) => theme == "dark",
            None => matches!(
                window.appearance(),
                WindowAppearance::Dark | WindowAppearance::VibrantDark
            ),
        };
        let this = cx.weak_entity();
        let screen = Screen {
            styles: screens::posts::STYLES,
            dark,
            on_act: Rc::new(move |name, with, _, cx| {
                // An error here only means the window is gone.
                let _ = this.update(cx, |this, cx| this.act(name, with, cx));
            }),
        };
        let state = Value::from_json(&self.feed.view(OffsetDateTime::now_utc()));
        div()
            .size_full()
            .flex()
            .flex_col()
            .font_family(FONT)
            .font_weight(FontWeight::NORMAL)
            .child(screen.draw(&screens::posts::posts(state), "posts"))
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let forum = std::env::var("WEMPO_FORUM").unwrap_or_else(|_| FORUM.to_owned());
    let client = ForumClient::new(&forum)?;
    let network = Runtime::new()?;
    gpui_platform::application().run(move |cx: &mut App| {
        if let Err(error) = cx.text_system().add_fonts(FONTS.map(Into::into).to_vec()) {
            eprintln!("the forum's own font didn't load, using another one: {error}");
        }
        let bounds = Bounds::centered(None, size(px(1000.), px(760.)), cx);
        let options = WindowOptions {
            window_bounds: Some(WindowBounds::Windowed(bounds)),
            window_min_size: Some(size(px(360.), px(480.))),
            titlebar: Some(gpui::TitlebarOptions {
                title: Some("Wempo's Forum".into()),
                ..Default::default()
            }),
            app_id: Some("com.wempos-forum.desktop".to_owned()),
            ..Default::default()
        };
        let opened = cx.open_window(options, |window, cx| {
            cx.new(|cx| Posts::new(client, network, window, cx))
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
