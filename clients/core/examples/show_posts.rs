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
//! The post list in every state the tests and the pictures need, made out of
//! clients/screens/posts.made-up.json by the same code the apps run:
//!
//!   cargo run -p wempos-forum-core --example show_posts < screens/posts.made-up.json > screens/posts.example.json

use std::error::Error;
use std::io::{read_to_string, stdin};

use jiff::Timestamp;
use serde_json::{json, Map, Value};
use wempos_forum_core::app::Place;
use wempos_forum_core::feed::FeedPage;
use wempos_forum_core::member::{Change, Secret};
use wempos_forum_core::more::Extra;
use wempos_forum_core::server::Server;
use wempos_forum_core::site::Site;
use wempos_forum_core::{About, Answer, App, Ask, ForumError, Kept, Room, Step, Window};

type Outcome<T> = Result<T, Box<dyn Error>>;

struct Forum {
    made_up: Value,
    page: String,
    window: Window,
    /// Whoever is signed in.
    me: Option<Value>,
}

impl Forum {
    fn posts(&self, more: bool) -> Answer {
        Answer::Posts(FeedPage {
            posts: self.made_up["posts"]
                .as_array()
                .cloned()
                .unwrap_or_default(),
            next_before: more.then(|| "2026-12-20T10:00:00.000Z".to_owned()),
        })
    }

    fn answer(&self, app: &mut App, steps: Vec<Step>) {
        for step in steps {
            let Step::Ask(ask) = step else { continue };
            let list = |name: &str| self.made_up[name].as_array().cloned().unwrap_or_default();
            let answer = match &ask {
                // One from another device, in one of the boxes.
                Ask::Draft(draft) if draft.name == "reply-12" => {
                    let before = Timestamp::now().as_millisecond() - 3 * 60_000;
                    Answer::Draft(json!({ "body": "it had lettuce", "savedAt": before }))
                }
                Ask::Export | Ask::Quote(_) => continue,
                Ask::StillVisible(_) => Answer::StillVisible(Value::Null),
                Ask::Draft(_) => Answer::Draft(Value::Null),
                Ask::Translation(_) => Answer::Translation(self.made_up["translation"].clone()),
                Ask::Site => Answer::Site(Site::read(&self.page)),
                Ask::Posts(_) => self.posts(true),
                Ask::Online => Answer::Online(list("online")),
                Ask::Edits(_) => Answer::Edits(list("edits").into()),
                Ask::Thread(2) => Answer::Thread(self.made_up["thread"].clone()),
                Ask::Thread(id) => {
                    let mut post = self.made_up["posts"][0].clone();
                    post["id"] = json!(id);
                    Answer::Thread(post)
                }
                Ask::Replies { before, .. } => {
                    let name = before.map_or("under", |_| "older");
                    Answer::Replies(self.made_up[name].clone())
                }
                Ask::Folders => Answer::Folders(list("folders")),
                Ask::Watching => Answer::Board(json!({ "levels": { "help": "first" } })),
                Ask::Showcase => Answer::Board(json!({ "items": list("showcase") })),
                Ask::List(_) => {
                    let view = app.view(&self.window);
                    let kind = view["reader"]["kind"].as_str();
                    let kind = kind.or(view["listed"]["kind"].as_str());
                    let kind = kind.unwrap_or_default();
                    Answer::List(self.made_up["lists"][kind].clone())
                }
                Ask::Tags(_) => Answer::Tags(list("tags").into()),
                Ask::TagChoices(_) => Answer::Tags(self.made_up["lists"]["tags"]["tags"].clone()),
                Ask::Extra(asked) => {
                    let name = match asked.extra {
                        Extra::Answer => "answer",
                        Extra::Policy => "policy",
                        Extra::Page => "published",
                        _ => "extras",
                    };
                    Answer::Extra(self.made_up[name].clone())
                }
                Ask::Search(_) => {
                    let mut found = self.made_up["search"].clone();
                    if app.view(&self.window)["search"]["full"] == true {
                        found = self.made_up["fullSearch"].clone();
                    } else {
                        found["posts"] = json!([self.made_up["posts"][0]]);
                    }
                    Answer::Search(found)
                }
                Ask::Prepare { file, .. } => Answer::Prepared(file.cleaned().expect("a picture")),
                Ask::Gallery => Answer::Gallery(list("gallery")),
                Ask::SavedReplies => Answer::SavedReplies(self.made_up["saved"].clone()),
                Ask::Templates => Answer::Templates(self.made_up["templates"].clone()),
                Ask::Hint(_) => Answer::Hint(self.made_up["hint"].clone()),
                Ask::Preview(_) => Answer::Preview(self.made_up["preview"].clone()),
                Ask::Pause(_) | Ask::Settle { .. } | Ask::Tune(_) => Answer::Paused,
                Ask::Live => Answer::Live(Value::Null),
                Ask::Names { .. } => Answer::Names(list("names")),
                Ask::Bell => Answer::Bell(list("notifications")),
                Ask::Check(address) => Answer::Server(server(address, "Moss Forum", "1.0.0")),
                Ask::Suggested(_) => Answer::Suggested(list("suggested").into()),
                Ask::Setting {
                    source: "profile", ..
                } => Answer::Setting(self.made_up["people"]["own"].clone()),
                Ask::Setting { source, .. } => {
                    Answer::Setting(self.made_up["settings"][source].clone())
                }
                Ask::Who => Answer::Member(self.me.clone()),
                Ask::About { name, what } => Answer::About(match what {
                    About::Posts(_) => json!({ "threads": self.made_up["posts"] }),
                    About::Profile if name == "pixelpickle" => {
                        self.made_up["people"]["own"].clone()
                    }
                    About::Profile if name == "hidden" => {
                        json!({ "id": 5, "username": "hidden", "hidden": true })
                    }
                    About::Profile => self.made_up["people"]["profile"].clone(),
                    About::Wall(_) => self.made_up["people"]["wall"].clone(),
                    About::Following => json!({ "following": true }),
                    About::Summary => self.made_up["people"]["summary"].clone(),
                    About::Fields => self.made_up["people"]["fields"].clone(),
                    About::Year(_) => self.made_up["people"]["year"].clone(),
                    About::Card => self.made_up["people"]["card"].clone(),
                }),
                Ask::Door => Answer::Door(false),
                Ask::SignIn { .. } => Answer::Code(Secret("made up".into())),
                Ask::Code { .. } | Ask::Redeem { .. } | Ask::Appeal(_) | Ask::SignOut => continue,
                Ask::Change(change) => Answer::Changed(match change {
                    Change::Write { .. } => json!({ "id": 18 }),
                    Change::Setting(setting) if setting.path == "/api/me/totp/setup" => {
                        self.made_up["settings"]["twoStep"].clone()
                    }
                    _ => json!({ "ok": true }),
                }),
            };
            let steps = app.receive(&ask, Ok(answer));
            self.answer(app, steps);
        }
    }

    fn app(&self, language: &str) -> Outcome<App> {
        let kept = Kept {
            language: Some(language.to_owned()),
            // The last time, this reply was the newest one.
            places: vec![Place {
                server: server("https://forum.example", "Demo forum", "5.3XTENDED"),
                seen: vec![(2, 16)],
                ..Place::default()
            }],
            ..Kept::default()
        };
        Ok(App::new("https://forum.example".parse()?, kept, Vec::new()))
    }

    /// A forum that answered, after the reader did these things.
    fn after(&self, language: &str, acts: &[(&str, Value)], window: &Window) -> Outcome<Value> {
        let mut app = self.app(language)?;
        let first = app.start();
        self.answer(&mut app, first);
        for (name, with) in acts {
            let with = with.as_array().cloned().unwrap_or_default();
            let steps = app.act(name, &with, window);
            self.answer(&mut app, steps);
        }
        Ok(app.view(window))
    }
}

fn server(origin: &str, name: &str, version: &str) -> Server {
    let [origin, name, version] = [origin, name, version].map(str::to_owned);
    Server {
        origin,
        name,
        version,
    }
}

fn main() -> Outcome<()> {
    let made_up: Value = serde_json::from_str(&read_to_string(stdin())?)?;
    let facts = made_up["facts"].as_object().cloned().unwrap_or_default();
    let page = facts
        .iter()
        .map(|(name, fact)| {
            let fact = fact
                .as_str()
                .unwrap_or_default()
                .replace('&', "&amp;")
                .replace('"', "&quot;");
            format!("<meta name=\"{name}\" content=\"{fact}\">")
        })
        .collect();
    let window = Window {
        now: made_up["now"].as_str().unwrap_or_default().parse()?,
        dark: false,
        room: Room::Phone,
        shares: false,
    };
    let forum = Forum {
        made_up,
        page,
        window,
        me: None,
    };
    let phone = &forum.window;
    let desk = &Window {
        room: Room::Two,
        ..*phone
    };

    let big = &Window {
        room: Room::Three,
        ..*phone
    };

    let mut waiting = forum.app("en")?;
    let asked = waiting.start();
    let loading = waiting.view(phone);
    for step in &asked {
        if let Step::Ask(ask @ Ask::Posts(_)) = step {
            waiting.receive(ask, Err(ForumError::Network("no internet".into())));
        }
    }
    let mut states = Map::new();
    states.insert("phone".into(), forum.after("en", &[], phone)?);
    states.insert(
        "desk".into(),
        forum.after("en", &[("toggleMenu", json!(["language"]))], desk)?,
    );
    states.insert("loading".into(), loading);
    states.insert("failed".into(), waiting.view(phone));
    states.insert(
        "opened".into(),
        forum.after(
            "en",
            &[
                ("openBoard", json!(["suggestions"])),
                ("toggleFold", json!([4])),
                ("showSpoiler", json!([2, 0])),
                ("toggleHistory", json!([2])),
                ("copyLink", json!([3])),
                ("openMenu", json!([1])),
            ],
            desk,
        )?,
    );
    let showcase = [("openBoard", json!(["showcase"]))];
    states.insert("showcase".into(), forum.after("en", &showcase, big)?);
    states.insert(
        "picture".into(),
        forum.after(
            "en",
            &[("openPicture", json!(["/api/attachments/stairs?v=1"]))],
            phone,
        )?,
    );
    states.insert(
        "leaving".into(),
        forum.after(
            "en",
            &[("openLink", json!(["https://xn--stirs-9ta.example/play"]))],
            phone,
        )?,
    );
    states.insert(
        "arabic".into(),
        forum.after("ar", &[("toggleMenu", json!(["more"]))], phone)?,
    );

    let open = ("openLink", json!(["/posts/2"]));
    states.insert(
        "thread".into(),
        forum.after(
            "en",
            &[
                open.clone(),
                ("toggleJumps", json!([])),
                ("toggleReplies", json!([12])),
                ("jumpToAuthor", json!([])),
            ],
            phone,
        )?,
    );
    states.insert(
        "older".into(),
        forum.after("en", &[open.clone(), ("loadOlder", json!([]))], desk)?,
    );
    states.insert(
        "lonely".into(),
        forum.after("en", &[("openLink", json!(["/posts/5"]))], phone)?,
    );
    states.insert(
        "arabicThread".into(),
        forum.after("ar", std::slice::from_ref(&open), desk)?,
    );
    states.insert("big".into(), forum.after("en", &[], big)?);
    states.insert(
        "bigPost".into(),
        forum.after("en", &[("pick", json!([2])), ("openMenu", json!([3]))], big)?,
    );
    states.insert(
        "bigArabic".into(),
        forum.after("ar", &[("pick", json!([2]))], big)?,
    );
    states.insert(
        "hold".into(),
        forum.after("en", &[("openMenu", json!([3]))], phone)?,
    );
    let search = ("openLink", json!(["/?q=soup&since=week"]));
    states.insert(
        "search".into(),
        forum.after("en", std::slice::from_ref(&search), phone)?,
    );
    states.insert(
        "fullSearch".into(),
        forum.after("en", &[("openLink", json!(["/search?q=soup"]))], desk)?,
    );
    states.insert(
        "bigSearch".into(),
        forum.after("en", std::slice::from_ref(&search), big)?,
    );
    states.insert(
        "nothingAsked".into(),
        forum.after("en", &[("openLink", json!(["/search"]))], phone)?,
    );
    states.insert(
        "filter".into(),
        forum.after(
            "en",
            &[
                open.clone(),
                ("typed", json!(["filter", "lettuce"])),
                ("key", json!(["?"])),
            ],
            desk,
        )?,
    );
    states.insert(
        "forums".into(),
        forum.after(
            "en",
            &[
                ("showForums", json!([])),
                ("typed", json!(["address", "http://moss.example"])),
                ("addForum", json!([])),
            ],
            phone,
        )?,
    );
    // Its front page says nothing, as before 5.97, and it has no boards yet.
    let first = Forum {
        page: String::new(),
        made_up: forum.made_up.clone(),
        window: forum.window,
        me: None,
    };
    let other = |window| {
        first.after(
            "en",
            &[
                ("showForums", json!([])),
                ("typed", json!(["address", "moss.example"])),
                ("addForum", json!([])),
            ],
            window,
        )
    };
    states.insert("oldForum".into(), other(big)?);
    states.insert("oldPhone".into(), other(phone)?);

    let typed = |name: &str, text: &str| ("typed", json!([name, text]));
    let name = typed("username", "sleepy_cactus");
    states.insert(
        "door".into(),
        forum.after(
            "en",
            &[("openLink", json!(["/signin"])), name.clone()],
            phone,
        )?,
    );
    states.insert(
        "code".into(),
        forum.after(
            "en",
            &[
                ("react", json!([2, "like"])),
                name,
                typed("password", "made up"),
                ("signIn", json!([])),
            ],
            desk,
        )?,
    );
    let mut banned = forum.after(
        "en",
        &[
            ("openLink", json!(["/signin"])),
            typed("username", "sleepy_cactus"),
        ],
        phone,
    )?;
    banned["door"]["ban"] = json!({
        "reason": "posted soup in every board", "case": "case K7. mention it if you appeal!",
        "until": "you're back in 2d 3h 4m", "text": "", "count": "0 / 1000",
        "wantsCode": true, "sent": false, "can": true,
    });
    states.insert("banned".into(), banned);
    let member = Forum {
        page: forum.page.clone(),
        made_up: forum.made_up.clone(),
        window: forum.window,
        me: Some(forum.made_up["me"].clone()),
    };
    let likes = ("react", json!([3, "like"]));
    states.insert(
        "member".into(),
        member.after(
            "en",
            &[
                likes.clone(),
                ("vote", json!([2, 1])),
                ("toggleMenu", json!(["me"])),
            ],
            phone,
        )?,
    );
    // Without a line: what this member opened before.
    let mut there = member.app("en")?;
    let steps = there.start();
    member.answer(&mut there, steps);
    let link = [json!("/posts/2")];
    let mut copies = String::new();
    for step in there.act("openLink", &link, phone) {
        if let Step::Ask(ask @ Ask::Thread(_)) = &step {
            let post = Answer::Thread(member.made_up["thread"].clone());
            for step in there.receive(ask, Ok(post)) {
                if let Step::KeepSaved(text) = step {
                    copies = text;
                }
            }
        }
    }
    let mut away = member.app("en")?;
    away.read_saved(&copies);
    let refuse = |app: &mut App, steps: Vec<Step>| {
        for step in steps {
            if let Step::Ask(ask) = step {
                app.receive(&ask, Err(ForumError::Network("no internet".into())));
            }
        }
    };
    let steps = away.start();
    refuse(&mut away, steps);
    states.insert("away".into(), away.view(phone));
    let steps = away.act("openLink", &link, big);
    refuse(&mut away, steps);
    states.insert("away-post".into(), away.view(big));
    states.insert(
        "writing".into(),
        member.after(
            "en",
            &[
                likes,
                ("startPost", json!([])),
                typed("new", "does anyone else name their houseplants? \u{1f331}"),
            ],
            big,
        )?,
    );
    let new = ("startPost", json!([]));
    let gallery = [
        new.clone(),
        ("openGallery", json!(["new"])),
        ("pickGif", json!(["wave"])),
        ("insertGifs", json!([])),
        ("openGallery", json!(["new"])),
        ("pickGif", json!(["dance"])),
    ];
    let poll = [
        new.clone(),
        ("openPoll", json!([])),
        typed("poll-question", "which snack?"),
        typed("poll-option-1", "soup"),
        typed("poll-option-2", "bread"),
        ("pollCloses", json!([86400])),
        ("addPoll", json!([])),
        ("typed", json!(["new", "ask @moss", "ask @moss"])),
    ];
    let attached = [&gallery[..4], &poll[1..]].concat();
    for (name, acts, window) in [
        ("gallery", &gallery[..], phone),
        ("polling", &poll[..6], desk),
        ("attached", &attached[..], big),
    ] {
        states.insert(name.into(), member.after("en", acts, window)?);
    }
    let share = [open.clone(), ("share", json!([2]))];
    states.insert("sharing".into(), forum.after("en", &share, desk)?);
    let card = [open.clone(), ("openQuoteCard", json!([2]))];
    states.insert("quoting".into(), forum.after("en", &card, desk)?);
    let answers = [
        ("openLink", json!(["/posts/2"])),
        ("answer", json!([12])),
        typed("reply-12", "it had lettuce, so yes"),
    ];
    states.insert("answering".into(), member.after("en", &answers, phone)?);
    states.insert(
        "answered".into(),
        member.after(
            "en",
            &[
                ("pick", json!([2])),
                typed("reply-2", "team soup"),
                ("send", json!(["reply-2"])),
            ],
            big,
        )?,
    );

    let moss = ("openLink", json!(["/users/mossgoblin42"]));
    let myself = ("openLink", json!(["/users/pixelpickle"]));
    let closed = ("openLink", json!(["/users/hidden"]));
    let their = [
        moss.clone(),
        ("showSpoiler", json!([-61, 0])),
        ("wallReply", json!(["snaccoon"])),
    ];
    states.insert(
        "guestProfile".into(),
        forum.after("en", std::slice::from_ref(&moss), desk)?,
    );
    for (name, language, acts, window) in [
        ("profile", "en", &their[..], phone),
        ("bigProfile", "en", &their[..1], big),
        ("ownProfile", "en", &[myself][..], phone),
        ("arabicProfile", "ar", &their[..1], desk),
        ("closedProfile", "en", &[closed][..], big),
        (
            "blocking",
            "en",
            &[moss.clone(), ("blockMember", json!([]))][..],
            phone,
        ),
        (
            "reportingMember",
            "en",
            &[moss.clone(), ("reportMember", json!([]))][..],
            desk,
        ),
        (
            "memberCard",
            "en",
            &[("openMember", json!(["mossgoblin42"]))][..],
            phone,
        ),
    ] {
        states.insert(name.into(), member.after(language, acts, window)?);
    }

    let bell = ("openLink", json!(["/notifications"]));
    let seen = [
        bell.clone(),
        ("openNotice", json!([31])),
        ("back", json!([])),
    ];
    for (name, language, acts, window) in [
        ("bell", "en", &seen[..1], phone),
        ("bigBell", "en", &seen[..2], big),
        ("arabicBell", "ar", &seen[..], desk),
    ] {
        states.insert(name.into(), member.after(language, acts, window)?);
    }
    let go = |href: &str| ("openLink", json!([href]));
    let looked = [
        typed("search", "soup"),
        ("search", json!([])),
        ("startSearch", json!([])),
    ];
    let saved_posts = go("/bookmarks");
    let folder = go("/bookmarks?folder=2");
    let shelve = [
        saved_posts.clone(),
        ("openMenu", json!([2])),
        ("openShelf", json!([2])),
    ];
    let naming = [
        saved_posts.clone(),
        ("newFolder", json!([])),
        typed("folder", "soups"),
    ];
    for (name, language, acts, window) in [
        ("tagList", "en", &[go("/tags")][..], phone),
        ("tagged", "ar", &[go("/tag/soup")][..], big),
        ("leaders", "en", &[go("/leaderboard")][..], phone),
        ("top", "en", &[go("/top"), ("pick", json!([2]))][..], big),
        (
            "listFilter",
            "en",
            &[go("/filter?q=by:moss+colour:red")][..],
            phone,
        ),
        ("members", "en", &[go("/users?order=joined")][..], desk),
        ("rules", "en", &[go("/rules")][..], phone),
        ("terms", "en", &[go("/terms")][..], big),
        ("aboutForum", "ar", &[go("/about")][..], phone),
        ("recent", "en", &looked[..], phone),
        (
            "bigRecent",
            "en",
            &[&looked[..2], &[typed("search", ""), ("key", json!(["/"]))]].concat()[..],
            big,
        ),
        (
            "savedPosts",
            "en",
            &[saved_posts.clone(), typed("in-saved", "stairs")][..],
            desk,
        ),
        (
            "folder",
            "en",
            &[folder, ("openMenu", json!([2]))][..],
            phone,
        ),
        ("shelving", "en", &shelve[..], phone),
        ("naming", "en", &naming[..], big),
    ] {
        states.insert(name.into(), member.after(language, acts, window)?);
    }

    // A forum whose owner switched on everything there is for a post.
    let all = "content=\"discourse-reactions,wiki-posts,bookmark-reminders,discourse-post-voting,discourse-solved,discourse-policy,category-notification-levels,page-publishing,pin-options,banner,discourse-details,footnote,discourse-local-dates,checklist,";
    let name = "name=\"site-modules-on\" ";
    let mut made_up = forum.made_up.clone();
    made_up["thread"]["pinnedAt"] = json!("2026-12-01T00:00:00.000Z");
    made_up["thread"]["viewerBookmarked"] = json!(true);
    made_up["thread"]["replies"][0]["body"] = made_up["abroad"].clone();
    let rich = |me: Option<Value>| Forum {
        page: forum
            .page
            .replace(&format!("{name}content=\""), &format!("{name}{all}")),
        made_up: made_up.clone(),
        window: forum.window,
        me,
    };
    let (guest, helped) = (rich(None), rich(member.me.clone()));
    let on = |act: &'static str, with: Value| [open.clone(), (act, with)];
    let watched = [("openBoard", json!(["help"])), ("openWatching", json!([]))];
    for (name, acts, window) in [
        ("watching", &watched[..], phone),
        ("answers", &on("sortByVotes", json!([]))[..], phone),
        ("bigAnswers", &on("openMenu", json!([2]))[..], big),
        (
            "reminding",
            &on("openMore", json!(["remind", 2]))[..],
            phone,
        ),
        ("publishing", &on("openMore", json!(["slug", 2]))[..], desk),
        ("linking", &on("openMore", json!(["link", 2]))[..], phone),
        ("tagging", &on("openMore", json!(["tags", 2]))[..], big),
    ] {
        states.insert(name.into(), helped.after("en", acts, window)?);
    }
    states.insert(
        "guestAnswers".into(),
        guest.after("en", std::slice::from_ref(&open), desk)?,
    );

    // And everything there is for the settings.
    let mut whole = rich(member.me.clone().map(|mut me| {
        me["totpEnabled"] = json!(true);
        me
    }));
    let more = "discourse-narrative-bot,user-api-keys,webhooks,custom-sidebar-sections,fediverse,";
    whole.page = whole
        .page
        .replace(
            &format!("{name}content=\""),
            &format!("{name}content=\"{more}"),
        )
        .replace(
            "content=\"{",
            "content=\"{&quot;allow_users_to_hide_profile&quot;: true, ",
        );
    let group = |key: &str| ("openSettings", json!([key]));
    let choose = |id: &str, value: &str| ("chooseSetting", json!([id, value]));
    let two_steps = [
        group("twofactor"),
        typed("set-two-step-password", "made up"),
        ("pressSetting", json!(["two-step"])),
    ];
    let strong = [
        group("appearance"),
        choose("size", "larger"),
        choose("contrast", "on"),
    ];
    for (name, acts, window) in [
        ("settings", &[group("")][..], phone),
        ("deskSettings", &[group("")][..], desk),
        ("bigSettings", &[group("")][..], big),
        (
            "foundSettings",
            &[group(""), typed("find-setting", "pass")][..],
            phone,
        ),
        ("setProfile", &[group("profile")][..], phone),
        ("setAccount", &[group("account")][..], big),
        ("setSecurity", &[group("security")][..], phone),
        ("setTwoSteps", &[group("twofactor")][..], big),
        ("setLook", &strong[..], big),
        ("setFun", &[group("fun")][..], phone),
        ("setNotices", &[group("notifications")][..], desk),
        ("setPeople", &[group("people")][..], phone),
        ("setModeration", &[group("moderation")][..], big),
    ] {
        states.insert(name.into(), whole.after("en", acts, window)?);
    }
    states.insert(
        "guestSettings".into(),
        forum.after("en", &[group("")], phone)?,
    );
    whole.me.clone_from(&member.me);
    states.insert("scanning".into(), whole.after("en", &two_steps, phone)?);

    // Somebody new, and somebody with a warning to read.
    let mut newcomer = rich(member.me.clone());
    if let Some(me) = &mut newcomer.me {
        me["joinedAt"] = newcomer.made_up["now"].clone();
        me["invitedBy"] = json!("mossgoblin42");
        me["onboarding"] = json!({ "postCount": 0 });
    }
    let tour = ("startTour", json!([]));
    states.insert("greeted".into(), newcomer.after("en", &[], phone)?);
    states.insert("deskGreeted".into(), newcomer.after("en", &[], desk)?);
    states.insert("touring".into(), newcomer.after("en", &[tour], phone)?);
    let secret = [
        "up", "up", "down", "down", "left", "right", "left", "right", "b", "a",
    ];
    let secret = secret.map(|key| ("key", json!([key])));
    states.insert("toy".into(), newcomer.after("en", &secret, big)?);
    newcomer.made_up["settings"]["cases"]["blockingWarning"] = json!("C12");
    states.insert("warned".into(), newcomer.after("en", &[], big)?);

    let mut marked = rich(member.me.clone());
    marked.made_up["thread"]["body"] = marked.made_up["marked"].clone();
    marked.made_up["thread"]["author"]["id"] = marked
        .me
        .as_ref()
        .map_or(Value::Null, |me| me["id"].clone());
    let press = |name: &str| ("pressIn", json!([2, name]));
    let pressed = [
        open.clone(),
        press("note-0"),
        press("details-1"),
        press("code-2"),
        press("code-2//snacks"),
    ];
    states.insert("marked".into(), marked.after("en", &pressed[..1], phone)?);
    states.insert("bigMarked".into(), marked.after("en", &pressed, big)?);

    let own = ("openMenu", json!([3]));
    states.insert("own".into(), member.after("en", &[own], phone)?);
    let edit = [
        ("edit", json!([3])),
        typed("edit-3", "it is NOT about stairs"),
        ("goBack", json!([])),
    ];
    states.insert("editing".into(), member.after("en", &edit[..2], phone)?);
    states.insert("discarding".into(), member.after("en", &edit, big)?);
    states.insert(
        "deleting".into(),
        member.after("en", &[("delete", json!([3]))], phone)?,
    );
    states.insert(
        "reporting".into(),
        member.after("en", &[("report", json!([2]))], desk)?,
    );

    let link = json!(["https://snacks.example/soup"]);
    let waving = [
        new.clone(),
        ("openEmoji", json!(["new"])),
        ("pickEmoji", json!(["waving_hand"])),
        ("skinTone", json!([3])),
        ("openEmoji", json!(["new"])),
        typed("emoji", "wav"),
    ];
    let loud = typed("new", "WHY IS THERE SO MUCH SOUP");
    let lower = ("lowerCaps", json!(["new"]));
    let hinted = [
        ("openLink", json!(["/posts/5"])),
        ("showPreview", link),
        typed("reply-5", "s"),
    ];
    let saved = [new.clone(), ("openSaved", json!(["new"]))];
    let part = [
        open.clone(),
        ("openPart", json!([2])),
        ("pickedPart", json!(["what's for lunch?"])),
    ];
    let poll_time = [open.clone(), ("openPollTime", json!([2]))];
    let over = [new.clone(), loud.clone(), ("startOver", json!([]))];
    for (name, acts, window) in [
        ("smileys", &waving[..2], phone),
        ("emoji", &waving[..], big),
        ("template", &waving[..1], phone),
        ("loud", &[new.clone(), loud.clone()][..], phone),
        ("lowered", &[new.clone(), loud, lower][..], desk),
        ("hinted", &hinted[..], phone),
        ("saved", &saved[..], phone),
        ("startOver", &over[..], big),
        ("part", &part[..], phone),
        ("pollTime", &poll_time[..], desk),
    ] {
        states.insert(name.into(), member.after("en", acts, window)?);
    }

    // These need a post of your own, a forum that's out of reach, and a moment.
    let mut changing = states["part"].clone();
    changing["part"]["instead"] = json!("what's for dinner?");
    states.insert("changing".into(), changing);
    let mut waiting = states["thread"].clone();
    let one = |key: &str, text: &str, failed: bool, note: &str| json!({ "key": key, "text": text, "failed": failed, "note": note, "going": false });
    waiting["thread"]["waiting"] = json!([
        one("1", "sent from a tunnel", false, "waiting for the internet"),
        one("2", "sent to a locked post", true, "this post is locked."),
    ]);
    states.insert("waiting".into(), waiting);
    let mut party = states["phone"].clone();
    party["fun"]["party"] = json!(true);
    states.insert("party".into(), party);

    let mut gone = first.app("en")?;
    gone.act("openLink", &[json!("/posts/9")], phone);
    let nothing = ForumError::Http(404, "couldn't find that.".into());
    gone.receive(&Ask::Thread(9), Err(nothing));
    states.insert("gone".into(), gone.view(phone));

    // Every state repeats the texts, so they're kept once for each language, and a
    // state only has the ones that are different there.
    let mut words = Map::new();
    for state in states.values_mut() {
        let language = state["language"].as_str().unwrap_or_default().to_owned();
        let own = state["words"].take();
        let all = words.entry(language).or_insert_with(|| own.clone());
        let different = own.as_object().into_iter().flatten();
        let different = different.filter(|(key, text)| all[key.as_str()] != **text);
        state["words"] = different
            .map(|(key, text)| (key.clone(), text.clone()))
            .collect::<Map<_, _>>()
            .into();
    }
    println!(
        "{}",
        serde_json::to_string(&json!({ "words": words, "states": states }))?
    );
    Ok(())
}
