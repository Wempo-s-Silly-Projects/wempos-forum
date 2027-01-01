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

//! What an Android or iOS app gets of our Rust: one `Desk` for the moderation
//! app and one `Forum` for the member app. They take taps and hand back whole
//! screens as JSON. All the waiting on the forum happens in here, never on the
//! phone's own thread.

mod forum;

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::runtime::Runtime;
use wempos_forum_admin::{answer, App, Kept, Step, Window};
use wempos_forum_core::error::ForumError;
use wempos_forum_core::session::ForumClient;
use wempos_forum_core::Timestamp;

pub use forum::{Forum, MemberPhone, Spot};

uniffi::setup_scaffolding!();

/// What only the phone can do. Any thread may call, so an app takes it to its own first.
#[uniffi::export(with_foreign)]
pub trait Phone: Send + Sync {
    /// A new screen, for clients/admin/desk.js.
    fn draw(&self, screen: String);
    /// An address for the browser.
    fn browse(&self, address: String);
    /// Put this away encrypted: whoever has it is signed in.
    fn keep(&self, kept: String);
}

/// Everything that stays between two starts. The session belongs to the forum
/// in `app` and never goes to another one.
#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    app: Kept,
    session: Option<String>,
}

/// The app and the forum it talks to; they change together.
struct Inside {
    app: App,
    client: Arc<ForumClient>,
    /// Goes up with every other forum, so a late answer from the last one is dropped.
    forum: u64,
    dark: bool,
}

#[derive(uniffi::Object)]
pub struct Desk {
    inside: Arc<Mutex<Inside>>,
    phone: Arc<dyn Phone>,
    runtime: Runtime,
}

fn client(origin: &str) -> Arc<ForumClient> {
    // Only an address that isn't one can fail, and App hands out checked ones.
    let made: Result<_, ForumError> = ForumClient::new(origin);
    Arc::new(
        made.or_else(|_| ForumClient::new(wempos_forum_admin::HOME))
            .expect("our own address"),
    )
}

fn lock(inside: &Mutex<Inside>) -> MutexGuard<'_, Inside> {
    inside.lock().unwrap_or_else(PoisonError::into_inner)
}

#[uniffi::export]
impl Desk {
    /// `kept` is what `Phone::keep` got last, `languages` the phone's own, the favorite first,
    /// `device` what the phone calls itself.
    #[uniffi::constructor]
    pub fn new(
        kept: Option<String>,
        languages: Vec<String>,
        device: String,
        dark: bool,
        phone: Arc<dyn Phone>,
    ) -> Arc<Self> {
        let saved: Saved = kept
            .and_then(|kept| serde_json::from_str(&kept).ok())
            .unwrap_or_default();
        let app = App::new(saved.app, languages).on_device(device);
        let client = client(app.origin());
        if let Some(session) = &saved.session {
            client.keep_session(session);
        }
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build();
        Arc::new(Self {
            inside: Arc::new(Mutex::new(Inside {
                app,
                client,
                forum: 0,
                dark,
            })),
            phone,
            runtime: runtime.expect("a phone can start two threads"),
        })
    }

    /// Draws the first screen and asks who's signed in.
    pub fn start(&self) {
        self.change(App::start);
    }

    /// Something was tapped or typed: `with` is a JSON list.
    pub fn act(&self, name: String, with: String) {
        let with: Vec<Value> = serde_json::from_str(&with).unwrap_or_default();
        let window = lock(&self.inside).window();
        self.change(|app| app.act(&name, &with, &window));
    }

    /// The phone went dark or light.
    pub fn set_dark(&self, dark: bool) {
        lock(&self.inside).dark = dark;
        self.change(|_| vec![]);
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

impl Desk {
    fn change(&self, change: impl FnOnce(&mut App) -> Vec<Step>) {
        let mut inside = lock(&self.inside);
        let steps = change(&mut inside.app);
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
        }
    }
}

/// Does the steps and draws the result. The lock stays closed the whole time,
/// so screens arrive in the order they were made.
fn run(
    inside: &mut Inside,
    steps: Vec<Step>,
    shared: &Arc<Mutex<Inside>>,
    phone: &Arc<dyn Phone>,
    runtime: &tokio::runtime::Handle,
) {
    for step in steps {
        match step {
            Step::Ask(ask) => {
                let (client, forum) = (inside.client.clone(), inside.forum);
                let (shared, phone, again) = (shared.clone(), phone.clone(), runtime.clone());
                runtime.spawn(async move {
                    let answer = answer(&client, &ask).await;
                    let mut inside = lock(&shared);
                    if inside.forum != forum {
                        return;
                    }
                    let steps = inside.app.receive(&ask, answer, Timestamp::now());
                    run(&mut inside, steps, &shared, &phone, &again);
                });
            }
            Step::Browse(url) => phone.browse(url.into()),
            Step::Keep => {
                let saved = Saved {
                    app: inside.app.kept().clone(),
                    session: inside.client.kept_session(),
                };
                phone.keep(serde_json::to_string(&saved).expect("plain texts"));
            }
            Step::Move(origin) => {
                inside.client = client(&origin);
                inside.forum += 1;
            }
            // Every page keeps its own place on the screen, so a new one starts at its top by itself.
            Step::Top => {}
        }
    }
    phone.draw(inside.app.view(&inside.window()).to_string());
}
