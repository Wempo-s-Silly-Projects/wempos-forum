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

//! The app's side of the smaller writing tools (`crate::tools`): the emoji
//! picker, lowering capitals, saved replies, a board's starting text, hints,
//! link previews, running a poll and quoting only a part of a post.

use std::collections::{HashMap, HashSet};

use reqwest::Url;
use serde_json::{json, Value};

use super::extras::Over;
use super::{Answer, App, Ask, Asking, Room, Step, Window, EDIT, NEW, REPLY};
use crate::card::Preview;
use crate::error::ForumError;
use crate::feed::Status;
use crate::member::{is_staff, length, Change, PollChange};
use crate::text::plain_text;
use crate::tools::{
    self, find_replies, is_shouting, sentence_case, EmojiPicker, MOST_RECENT, TONE_COUNT,
};

/// What the tools remember while a forum is open.
#[derive(Default)]
pub(super) struct Toolbox {
    /// A text box whose capitals were lowered: what it said before, and since.
    lowered: Option<(String, String, String)>,
    /// The posts whose hint was asked for already.
    hinted: HashSet<i64>,
    hints: HashMap<i64, String>,
    /// What new posts start with, by board.
    pub(super) templates: HashMap<String, String>,
    pub(super) previews: HashMap<String, Preview>,
    /// Polls with a change on its way.
    running: HashSet<i64>,
}

/// The saved replies while they're open.
pub(super) struct Saved {
    /// The text box they're for.
    name: String,
    status: Status,
    replies: Vec<Value>,
    can_manage: bool,
    wanted: String,
}

/// A post's words, to pick some of them.
pub(super) struct Part {
    id: i64,
    text: String,
    picked: String,
    copied: bool,
    /// It's the member's own, and this forum lets them change a few words.
    edits: bool,
    /// What it should say instead, while that's being typed.
    instead: Option<String>,
}

fn insert(name: String, kind: String) -> Step {
    Step::Format { name, kind }
}

impl App {
    /// The buttons and boxes of these tools. None: it isn't one of them.
    pub(super) fn act_on_tools(
        &mut self,
        name: &str,
        with: &[Value],
        window: &Window,
    ) -> Option<Vec<Step>> {
        let first = with.first().unwrap_or(&Value::Null);
        let number = first.as_f64().map(|number| number as i64);
        match (name, first.as_str()) {
            ("openEmoji", Some(place)) if self.has_emoji(place) => {
                let picker = EmojiPicker::new(place.to_owned(), !self.kept.emoji.is_empty());
                self.over = Some(Over::Emoji(picker));
                return Some(cursor_in("emoji", window));
            }
            ("emojiGroup" | "moreEmoji", group) => {
                if let Some(Over::Emoji(picker)) = &mut self.over {
                    match group {
                        Some(group) if name == "emojiGroup" => picker.open(group),
                        _ => picker.more(),
                    }
                }
            }
            ("skinTone", _) => {
                let tone = number.and_then(|tone| usize::try_from(tone).ok());
                if let Some(tone) = tone.filter(|tone| *tone < TONE_COUNT) {
                    self.kept.tone = tone;
                    return Some(vec![Step::Keep]);
                }
            }
            ("pickEmoji", slug) => return Some(self.pick_emoji(slug.unwrap_or_default())),
            ("lowerCaps", Some(place)) if Self::takes_pictures(place) => {
                let before = self.draft(place).to_owned();
                let after = sentence_case(&before);
                self.tools.lowered = Some((place.to_owned(), before, after.clone()));
                return Some(self.rewrite(place, after));
            }
            ("undoCaps", _) => {
                let lowered = self.tools.lowered.take();
                // Something else may be in the box by now.
                let lowered = lowered.filter(|(place, _, after)| self.draft(place) == after);
                if let Some((place, before, _)) = lowered {
                    return Some(self.rewrite(&place, before));
                }
            }
            ("openSaved", Some(place)) if self.has_saved_replies(place) => {
                self.over = Some(Over::Saved(Box::new(Saved {
                    name: place.to_owned(),
                    status: Status::Loading,
                    replies: vec![],
                    can_manage: false,
                    wanted: String::new(),
                })));
                let mut steps = cursor_in("saved", window);
                steps.push(Step::Ask(Ask::SavedReplies));
                return Some(steps);
            }
            ("pickSaved", _) => return Some(self.pick_saved(first.as_str().unwrap_or_default())),
            ("startOver", _) => return Some(self.start_over()),
            ("dismissHint", _) => {
                number.and_then(|post| self.tools.hints.remove(&post));
            }
            ("showPreview", Some(address)) => return Some(self.show_preview(address)),
            ("runPoll", _) => {
                let closed = with.get(1).and_then(Value::as_bool);
                let poll = number.zip(closed);
                return Some(poll.map_or_else(Vec::new, |(post, closed)| {
                    self.run_poll(post, PollChange::Closed(closed))
                }));
            }
            ("openPollTime", _) => self.over = number.map(Over::PollTime),
            ("pollTime", _) => {
                let Some(Over::PollTime(post)) = self.over else {
                    return Some(vec![]);
                };
                self.over = None;
                let seconds = number.and_then(|seconds| u32::try_from(seconds).ok());
                let seconds = seconds.filter(|seconds| *seconds > 0);
                return Some(self.run_poll(post, PollChange::ClosesIn(seconds)));
            }
            ("openPart", _) => {
                let Some(id) = number else {
                    return Some(vec![]);
                };
                let text = self.body_of(id).map(|body| plain_text(&body));
                let edits = self.can_edit_part(id);
                self.over = text.map(|text| {
                    Over::Part(Box::new(Part {
                        id,
                        text,
                        picked: String::new(),
                        copied: false,
                        edits,
                        instead: None,
                    }))
                });
                return Some(
                    self.over
                        .as_ref()
                        // Nobody types in it, and the cursor takes away what was selected last time.
                        .map_or_else(Vec::new, |_| vec![Step::Focus("part".into())]),
                );
            }
            ("copyPart", _) => {
                let Some(Over::Part(part)) = &mut self.over else {
                    return Some(vec![]);
                };
                part.copied = true;
                let all = part.picked.is_empty();
                let text = if all { &part.text } else { &part.picked };
                return Some(vec![Step::Copy(text.clone())]);
            }
            ("editPart", _) => return Some(self.edit_part()),
            ("savePart", _) => return Some(self.save_part()),
            ("quotePart", _) => {
                let Some(Over::Part(part)) = self.over.take() else {
                    return Some(vec![]);
                };
                let picked = Some(part.picked).filter(|picked| !picked.trim().is_empty());
                return Some(self.quote(part.id, picked.as_deref()));
            }
            ("openEmoji" | "openSaved" | "lowerCaps" | "showPreview", _) => {}
            _ => return None,
        }
        Some(vec![])
    }

    /// Somebody typed in one of these windows, or picked words in it.
    pub(super) fn typed_tool(&mut self, name: &str, text: &str) {
        match (&mut self.over, name) {
            (Some(Over::Emoji(picker)), "emoji") => picker.look_for(text.to_owned()),
            (Some(Over::Saved(saved)), "saved") => text.clone_into(&mut saved.wanted),
            // Only what the post says: nobody gets words put in their mouth.
            (Some(Over::Part(part)), "part-new") if part.instead.is_some() => {
                part.instead = Some(text.to_owned());
            }
            (Some(Over::Part(part)), "part") if part.text.contains(text) => {
                text.clone_into(&mut part.picked);
                part.copied = false;
            }
            _ => {}
        }
    }

    /// Only the words that were picked (module fast-edit), where they stand once
    /// in the post as it was typed. Else it takes the whole editor.
    fn edit_part(&mut self) -> Vec<Step> {
        let Some(Over::Part(part)) = &self.over else {
            return vec![];
        };
        let (id, picked) = (part.id, part.picked.trim().to_owned());
        if !part.edits {
            return vec![];
        }
        let body = self.body_of(id).unwrap_or_default();
        if place_of(&body, &picked).is_none() {
            self.over = None;
            if !picked.is_empty() {
                self.said = Some(self.say("fastEdit.useFullEditor"));
            }
            return self.edit(id);
        }
        if let Some(Over::Part(part)) = &mut self.over {
            (part.instead, part.picked) = (Some(picked.clone()), picked);
        }
        vec![Step::Focus("part-new".into())]
    }

    fn save_part(&mut self) -> Vec<Step> {
        let Some(Over::Part(part)) = &self.over else {
            return vec![];
        };
        let (id, picked) = (part.id, part.picked.clone());
        let Some(instead) = part.instead.clone() else {
            return vec![];
        };
        let body = self.body_of(id).unwrap_or_default();
        let Some(at) = place_of(&body, &picked) else {
            // The post changed in the meantime.
            self.over = None;
            self.said = Some(self.say("fastEdit.useFullEditor"));
            if instead != picked {
                // What was typed is there as well, at the end.
                self.keep_draft(&format!("{EDIT}{id}"), format!("{body}\n\n{instead}"));
            }
            return self.edit(id);
        };
        let new = format!("{}{instead}{}", &body[..at], &body[at + picked.len()..]);
        let (long, most) = length(&new, self.me.as_ref().unwrap_or(&Value::Null));
        if new.trim().is_empty() || long > most {
            return vec![];
        }
        self.over = None;
        if instead == picked {
            return vec![];
        }
        let (name, new) = (format!("{EDIT}{id}"), new.trim().to_owned());
        // If the forum doesn't take it, it's still in the whole editor.
        self.keep_draft(&name, new.clone());
        self.send_about(EDIT, &name, id, new)
    }

    fn keep_draft(&mut self, name: &str, text: String) {
        if let Some(place) = self.place_mut() {
            place.drafts.insert(name.to_owned(), text);
        }
    }

    fn can_edit_part(&mut self, id: i64) -> bool {
        let post = self.copies(id).next().map(|post| post.clone());
        self.site.opted_in("fast-edit")
            && !self.ticking.contains(&id)
            && post.is_some_and(|post| self.is_own(&post))
    }

    /// Puts another text in a box and the cursor back in it.
    pub(super) fn rewrite(&mut self, name: &str, text: String) -> Vec<Step> {
        if self.is_sending(name) {
            return vec![];
        }
        self.keep_draft(name, text);
        vec![Step::Keep, Step::Focus(name.to_owned())]
    }

    // ---- Emoji

    fn has_emoji(&self, name: &str) -> bool {
        Self::takes_pictures(name) && self.site.is_on("emoji-picker")
    }

    fn pick_emoji(&mut self, slug: &str) -> Vec<Step> {
        let Some((Over::Emoji(picker), emoji)) = self.over.as_ref().zip(tools::emoji(slug)) else {
            return vec![];
        };
        let step = insert(
            picker.name.clone(),
            format!("+{}", emoji.text(self.kept.tone)),
        );
        self.over = None;
        let lately = &mut self.kept.emoji;
        lately.retain(|other| other != slug);
        lately.insert(0, slug.to_owned());
        lately.truncate(MOST_RECENT);
        vec![step, Step::Keep]
    }

    // ---- Saved replies

    /// The forum checks again.
    fn has_saved_replies(&self, name: &str) -> bool {
        let everybody = self.site.text("canned_replies_groups") == "members";
        let may = |me: &Value| everybody || is_staff(me);
        Self::takes_pictures(name)
            && self.site.opted_in("discourse-templates")
            && self.me.as_ref().is_some_and(may)
            && self.server().has("GET /api/canned-replies")
    }

    pub(super) fn receive_saved(&mut self, answer: Result<Answer, ForumError>) {
        let Some(Over::Saved(saved)) = &mut self.over else {
            return;
        };
        match answer {
            Ok(Answer::SavedReplies(mut found)) => {
                saved.can_manage = found["canManage"] == true;
                if let Value::Array(replies) = found["replies"].take() {
                    saved.replies = replies;
                }
                saved.status = Status::Ready;
            }
            // Nothing else answers it.
            Ok(_) => {}
            Err(error) => saved.status = Status::Failed(error.message()),
        }
    }

    fn pick_saved(&mut self, id: &str) -> Vec<Step> {
        let Some(Over::Saved(saved)) = &self.over else {
            return vec![];
        };
        let reply = saved.replies.iter().find(|reply| reply["id"] == id);
        let Some(body) = reply.and_then(|reply| reply["body"].as_str()) else {
            return vec![];
        };
        // Behind your own words, never over them.
        let step = insert(saved.name.clone(), format!(">{body}"));
        self.over = None;
        // Only a counter for the team. The id goes into an address.
        let counts = id.bytes().all(|byte| byte.is_ascii_alphanumeric());
        let used = Step::Ask(Ask::Change(Change::UseReply(id.to_owned())));
        [Some(step), counts.then_some(used)]
            .into_iter()
            .flatten()
            .collect()
    }

    // ---- What a board's new posts start with

    /// Asks for them again with every new post, as the website does.
    pub(super) fn ask_for_templates(&self) -> Option<Step> {
        let has =
            self.site.opted_in("topic-templates") && self.server().has("GET /api/board-templates");
        has.then_some(Step::Ask(Ask::Templates))
    }

    /// The one for the board of the new post. A box nobody touched says this.
    pub(super) fn template(&self) -> Option<&str> {
        let text = self.tools.templates.get(self.writing.as_deref()?)?;
        Some(text.as_str()).filter(|text| !text.trim().is_empty())
    }

    /// Whether the box for a new post still says what the forum put in it.
    pub(super) fn is_untouched(&self) -> bool {
        let now = self.draft(NEW);
        now.trim().is_empty() || self.template() == Some(now)
    }

    fn start_over(&mut self) -> Vec<Step> {
        if self.template().is_none() || self.is_sending(NEW) {
            return vec![];
        }
        if self.is_untouched() {
            return self.empty_new();
        }
        self.asking = Some(Asking::StartOver);
        vec![]
    }

    /// Then it says what its board starts with.
    pub(super) fn empty_new(&mut self) -> Vec<Step> {
        if let Some(place) = self.place_mut() {
            place.drafts.remove(NEW);
        }
        vec![Step::Keep, Step::Focus(NEW.into())]
    }

    // ---- Hints

    /// The first letter of an answer to a post asks the forum if there's
    /// something to keep in mind.
    pub(super) fn ask_for_hint(&mut self, name: &str, text: &str) -> Option<Step> {
        let post: i64 = name.strip_prefix(REPLY)?.parse().ok()?;
        let wanted = !text.is_empty()
            && self.site.opted_in("composer-messages")
            && self.server().has("GET /api/composer-messages")
            && self.page(post).is_some();
        (wanted && self.tools.hinted.insert(post)).then_some(Step::Ask(Ask::Hint(post)))
    }

    /// The post is opened again, so it may be time for another one.
    pub(super) fn forget_hint(&mut self, post: i64) {
        self.tools.hinted.remove(&post);
        self.tools.hints.remove(&post);
    }

    /// No answer, no hint.
    pub(super) fn receive_hint(&mut self, post: i64, found: &Value) {
        if let Some(id) = found["message"]["id"].as_str() {
            self.tools.hints.insert(post, id.to_owned());
        }
    }

    fn show_hint(&self, name: &str) -> Value {
        let post = name.strip_prefix(REPLY).and_then(|id| id.parse().ok());
        let Some((post, id)) = post.and_then(|post: i64| self.tools.hints.get_key_value(&post))
        else {
            return Value::Null;
        };
        let key = match id.as_str() {
            "dont_feed_the_trolls" => "composerMessages.dontFeedTheTrolls",
            "dominating_topic" => "composerMessages.dominatingTopic",
            _ => return Value::Null,
        };
        json!({ "post": post, "text": self.words.fill(key, &[]), "urgent": id == "dont_feed_the_trolls" })
    }

    // ---- What's behind a link

    /// Whether links on a line of their own get the button.
    pub(super) fn has_previews(&self) -> bool {
        self.me.is_some()
            && self.site.is_on("link-previews")
            && self.server().has("GET /api/link-preview")
    }

    /// The forum looks at that page, so whoever runs it never sees who reads here.
    fn show_preview(&mut self, address: &str) -> Vec<Step> {
        let is_link = address
            .parse::<Url>()
            .is_ok_and(|url| url.scheme() == "https");
        let is_asked = matches!(
            self.tools.previews.get(address),
            Some(Preview::Asked | Preview::Ready(_))
        );
        if !is_link || is_asked || !self.has_previews() {
            return vec![];
        }
        let address = address.to_owned();
        self.tools.previews.insert(address.clone(), Preview::Asked);
        vec![Step::Ask(Ask::Preview(address))]
    }

    pub(super) fn receive_preview(&mut self, address: &str, answer: Result<Answer, ForumError>) {
        let preview = match answer {
            Ok(Answer::Preview(mut found)) if found["ok"] == true => {
                Preview::Ready(found["preview"].take())
            }
            _ => Preview::Failed,
        };
        self.tools.previews.insert(address.to_owned(), preview);
    }

    // ---- Your own poll

    fn run_poll(&mut self, post: i64, to: PollChange) -> Vec<Step> {
        let mine = self
            .copies(post)
            .any(|post| post["poll"]["canManage"] == true);
        if !mine || !self.tools.running.insert(post) {
            return vec![];
        }
        vec![Step::Ask(Ask::Change(Change::RunPoll { post, to }))]
    }

    pub(super) fn poll_ran(&mut self, post: i64, answer: Result<Value, ForumError>) -> Vec<Step> {
        self.tools.running.remove(&post);
        let answer = match answer {
            Ok(answer) => answer,
            Err(error) => {
                self.trouble = Some(error.message());
                return vec![];
            }
        };
        for copy in self.copies(post).filter(|copy| copy["poll"].is_object()) {
            for name in ["closed", "closesAt"] {
                if let Some(now) = answer.get(name) {
                    copy["poll"][name] = now.clone();
                }
            }
        }
        // A poll whose time was up stays closed: the forum knows best.
        let open = self.page(post).is_some();
        open.then_some(Step::Ask(Ask::Thread(post)))
            .into_iter()
            .collect()
    }

    // ---- What the screens show

    pub(super) fn show_tools(&self, name: &str) -> [(&'static str, Value); 5] {
        let text = self.draft(name);
        let writes = Self::takes_pictures(name);
        let is_lowered = self
            .tools
            .lowered
            .as_ref()
            .is_some_and(|(place, _, after)| place == name && after == text);
        let caps = match () {
            () if !writes => None,
            () if is_lowered => Some("lowered"),
            () => is_shouting(text).then_some("loud"),
        };
        [
            ("caps", json!(caps)),
            ("emoji", self.has_emoji(name).into()),
            ("saved", self.has_saved_replies(name).into()),
            ("hint", self.show_hint(name)),
            (
                "template",
                (name == NEW && self.template().is_some()).into(),
            ),
        ]
    }

    /// The windows of these tools: at most one of them is there.
    pub(super) fn show_tool_windows(&self) -> [(&'static str, Value); 4] {
        let mut all =
            ["picker", "savedReplies", "pollTime", "part"].map(|name| (name, Value::Null));
        match &self.over {
            Some(Over::Emoji(picker)) => {
                let mut view = picker.view(&self.kept.emoji, self.kept.tone);
                let count = view["count"].as_u64().unwrap_or_default();
                let found = if count == 0 {
                    self.words.fill("emojiPicker.noResults", &[])
                } else {
                    self.words.count("emojiPicker.resultCount", count)
                };
                view["found"] = json!(found);
                all[0].1 = view;
            }
            Some(Over::Saved(saved)) => {
                let (status, message) = saved.status.said();
                let found: Vec<Value> = find_replies(&saved.replies, &saved.wanted)
                    .into_iter()
                    .map(|reply| {
                        let text = tools::preview(reply["body"].as_str().unwrap_or_default());
                        json!({ "id": reply["id"], "title": reply["title"], "text": text })
                    })
                    .collect();
                let nothing = match (saved.replies.is_empty(), saved.can_manage) {
                    (false, _) => "cannedReplies.noMatches",
                    (true, true) => "cannedReplies.emptyStaff",
                    (true, false) => "cannedReplies.empty",
                };
                all[1].1 = json!({
                    "status": status,
                    "message": message,
                    "wanted": saved.wanted,
                    "replies": found,
                    "nothing": self.words.fill(nothing, &[]),
                });
            }
            Some(Over::PollTime(post)) => all[2].1 = json!({ "id": post }),
            Some(Over::Part(part)) => {
                all[3].1 = json!({
                    "text": part.text,
                    "any": !part.picked.trim().is_empty(),
                    "copied": part.copied,
                    "instead": part.instead,
                    "edits": part.edits,
                    "quotes": self.post(Room::Phone).is_some_and(|page| self.may_answer(page)),
                });
            }
            _ => {}
        }
        all
    }
}

/// Where these words are in the post as it was typed. None: nowhere, or that
/// isn't clear. What a closed spoiler hides can't be picked at all.
fn place_of(body: &str, picked: &str) -> Option<usize> {
    let clear = !picked.is_empty() && !picked.contains('\u{2592}');
    let at = body.find(picked).filter(|_| clear)?;
    (body.rfind(picked) == Some(at)).then_some(at)
}

/// On a phone the keyboard would cover half of what there is to pick from.
fn cursor_in(name: &str, window: &Window) -> Vec<Step> {
    let types = window.room != Room::Phone;
    types
        .then(|| Step::Focus(name.to_owned()))
        .into_iter()
        .collect()
}

#[cfg(test)]
mod tests {
    use super::super::tests::{act, app, member, open, post, with_posts, WINDOW};
    use super::super::Kept;
    use super::*;
    use crate::site::Site;

    const PAGE: &str = concat!(
        "<meta name=\"site-modules-off\" content=\"about\">",
        "<meta name=\"site-modules-on\" content=\"composer-messages,topic-templates,discourse-templates\">",
        "<meta name=\"site-settings\" content=\"{&quot;canned_replies_groups&quot;:&quot;members&quot;}\">",
    );

    /// A member on the page of post 5, on a forum with everything switched on.
    fn reading() -> App {
        let mut app = app();
        app.receive(&Ask::Site, Ok(Answer::Site(Site::read(PAGE))));
        member(&mut app);
        let mut post = post(5, &[]);
        post["body"] = json!("so **many** toads\n\n||a secret||");
        open(&mut app, "/posts/5", post);
        app
    }

    fn box_of(app: &App) -> Value {
        app.view(&WINDOW)["thread"]["write"].clone()
    }

    #[test]
    fn an_emoji_goes_where_the_cursor_is() {
        let mut app = reading();
        assert_eq!(box_of(&app)["emoji"], true);
        assert_eq!(
            act(&mut app, "openEmoji", json!(["reply-5"])),
            [Step::Focus("emoji".into())]
        );
        act(&mut app, "skinTone", json!([5]));
        act(&mut app, "typed", json!(["emoji", "waving"]));
        let view = app.view(&WINDOW);
        assert_eq!(view["picker"]["found"], "1 emoji found");
        assert_eq!(view["picker"]["emoji"][0]["text"], "\u{1f44b}\u{1f3ff}");
        let steps = act(&mut app, "pickEmoji", json!(["waving_hand"]));
        let step = insert("reply-5".into(), "+\u{1f44b}\u{1f3ff}".into());
        assert_eq!(steps, [step, Step::Keep]);
        assert!(app.view(&WINDOW)["picker"].is_null(), "it closes");
        assert_eq!(app.kept.emoji, ["waving_hand"]);
        act(&mut app, "openEmoji", json!(["reply-5"]));
        assert_eq!(app.view(&WINDOW)["picker"]["group"], "recent");
        assert_eq!(act(&mut app, "pickEmoji", json!(["nonsense"])), []);
        app.receive(&Ask::SignOut, Ok(Answer::Member(None)));
        assert_eq!(
            app.kept.emoji,
            Kept::default().emoji,
            "not for the next one"
        );
    }

    #[test]
    fn another_member_after_a_session_that_ended_gets_no_emoji_of_the_last() {
        let mut app = reading();
        for (id, left) in [(8, 1), (8, 1), (9, 0)] {
            let who = json!({"id": id, "username": "moss"});
            app.receive(&Ask::Who, Ok(Answer::Member(Some(who))));
            if app.kept.emoji.is_empty() && id == 8 {
                app.kept.emoji = vec!["waving_hand".into()];
            }
            assert_eq!(app.kept.emoji.len(), left, "{id}");
        }
    }

    #[test]
    fn no_emoji_button_where_the_owner_took_it_away() {
        let mut app = reading();
        let page = "<meta name=\"site-modules-off\" content=\"emoji-picker\">";
        app.receive(&Ask::Site, Ok(Answer::Site(Site::read(page))));
        assert_eq!(box_of(&app)["emoji"], false);
        assert_eq!(act(&mut app, "openEmoji", json!(["reply-5"])), []);
        assert!(app.view(&WINDOW)["picker"].is_null());
    }

    #[test]
    fn capitals_come_down_and_back_up_again() {
        let mut app = reading();
        let loud = "WHY ARE THERE SO MANY TOADS";
        act(&mut app, "typed", json!(["reply-5", loud]));
        assert_eq!(box_of(&app)["caps"], "loud");
        act(&mut app, "lowerCaps", json!(["reply-5"]));
        let now = box_of(&app);
        assert_eq!(
            (&now["caps"], &now["text"]),
            (&json!("lowered"), &json!("Why are there so many toads"))
        );
        act(&mut app, "undoCaps", json!([]));
        assert_eq!(box_of(&app)["text"], loud);
        act(&mut app, "lowerCaps", json!(["reply-5"]));
        act(&mut app, "typed", json!(["reply-5", "calm now"]));
        assert!(box_of(&app)["caps"].is_null());
        act(&mut app, "undoCaps", json!([]));
        assert_eq!(
            box_of(&app)["text"],
            "calm now",
            "what was typed since stays"
        );
    }

    #[test]
    fn a_saved_reply_goes_behind_your_words() {
        let mut app = reading();
        assert_eq!(
            act(&mut app, "openSaved", json!(["reply-5"])),
            [Step::Focus("saved".into()), Step::Ask(Ask::SavedReplies)]
        );
        let found = json!({ "replies": [{ "id": "0a1b2c3d4e5f", "title": "Rules", "body": "read them, ||or else||" }], "canManage": false });
        app.receive(&Ask::SavedReplies, Ok(Answer::SavedReplies(found)));
        let shown = &app.view(&WINDOW)["savedReplies"];
        assert!(!shown.to_string().contains("or else"));
        act(&mut app, "typed", json!(["saved", "frog"]));
        assert_eq!(app.view(&WINDOW)["savedReplies"]["replies"], json!([]));
        let steps = act(&mut app, "pickSaved", json!(["0a1b2c3d4e5f"]));
        let used = Step::Ask(Ask::Change(Change::UseReply("0a1b2c3d4e5f".into())));
        let step = insert("reply-5".into(), ">read them, ||or else||".into());
        assert_eq!(steps, [step, used]);
        // Closed in between: nothing happens.
        app.receive(&Ask::SavedReplies, Err(ForumError::Http(500, "no".into())));
        assert!(app.view(&WINDOW)["trouble"].is_null());
    }

    fn new_text(app: &App) -> String {
        let view = app.view(&WINDOW);
        let text = view["writing"]["text"].as_str();
        text.expect("a box").to_owned()
    }

    fn templates() -> Result<Answer, ForumError> {
        let all = json!({ "general": "what's up:", "help": "what broke:" });
        Ok(Answer::Templates(all))
    }

    #[test]
    fn a_board_starts_your_post_until_you_touch_it() {
        let mut app = reading();
        let steps = act(&mut app, "startPost", json!([]));
        assert_eq!(steps.last(), Some(&Step::Ask(Ask::Templates)));
        app.receive(&Ask::Templates, templates());
        assert_eq!(new_text(&app), "what's up:");
        assert_eq!(app.view(&WINDOW)["writing"]["template"], true);
        act(&mut app, "pickBoard", json!(["help"]));
        assert_eq!(new_text(&app), "what broke:");
        act(&mut app, "pickBoard", json!(["showcase"]));
        assert_eq!(new_text(&app), "");
        act(&mut app, "pickBoard", json!(["help"]));
        act(&mut app, "typed", json!(["new", ""]));
        assert_eq!(new_text(&app), "", "you may want it empty");
        act(&mut app, "typed", json!(["new", "my toad"]));
        act(&mut app, "pickBoard", json!(["general"]));
        assert_eq!(new_text(&app), "my toad", "yours stays");
        act(&mut app, "startOver", json!([]));
        assert_eq!(new_text(&app), "my toad", "it asks first");
        assert_eq!(app.view(&WINDOW)["asking"]["kind"], "undo");
        act(&mut app, "yes", json!([]));
        assert_eq!(new_text(&app), "what's up:");
        assert!(app.kept().places[1].drafts.is_empty(), "that's no draft");
    }

    #[test]
    fn a_draft_from_before_wins_over_the_template() {
        let mut app = reading();
        act(&mut app, "startPost", json!([]));
        act(&mut app, "typed", json!(["new", "my toad"]));
        app.receive(&Ask::Templates, templates());
        assert_eq!(new_text(&app), "my toad");
    }

    #[test]
    fn the_first_letter_brings_a_hint_once() {
        let mut app = reading();
        let steps = act(&mut app, "typed", json!(["reply-5", "h"]));
        assert_eq!(steps, [Step::Ask(Ask::Hint(5))]);
        assert_eq!(act(&mut app, "typed", json!(["reply-5", "hi"])), []);
        let found = json!({ "message": { "id": "dont_feed_the_trolls" } });
        app.receive(&Ask::Hint(5), Ok(Answer::Hint(found)));
        assert_eq!(box_of(&app)["hint"]["urgent"], true);
        act(&mut app, "dismissHint", json!([5]));
        assert!(box_of(&app)["hint"].is_null());
        assert_eq!(
            act(&mut app, "typed", json!(["reply-6", "h"])),
            [],
            "only for the post itself"
        );
    }

    #[test]
    fn a_link_shows_what_is_behind_it_once_you_ask() {
        let mut app = reading();
        let href = "https://stairs.example/up";
        let mut post = post(6, &[]);
        post["body"] = json!(format!(
            "[up]({href})\n# one\nsee [up]({href})\n# two\n[here](https://forum.example/posts/1)"
        ));
        open(&mut app, "/posts/6", post);
        let blocks = |app: &App| app.view(&WINDOW)["thread"]["post"]["blocks"].clone();
        let first = blocks(&app);
        assert_eq!(first[0]["preview"]["status"], "new");
        assert!(first[2]["preview"].is_null() && first[4]["preview"].is_null());
        let ask = Ask::Preview(href.into());
        assert_eq!(
            act(&mut app, "showPreview", json!([href])),
            [Step::Ask(ask.clone())]
        );
        assert_eq!(act(&mut app, "showPreview", json!([href])), [], "once");
        let found = json!({ "ok": true, "preview": { "title": "Stairs", "description": "", "siteName": "", "host": "stairs.example" } });
        app.receive(&ask, Ok(Answer::Preview(found)));
        let shown = blocks(&app)[0]["preview"]["found"].clone();
        assert_eq!(
            shown,
            json!({ "title": "Stairs", "about": null, "site": "stairs.example" })
        );
        app.receive(&ask, Ok(Answer::Preview(json!({ "ok": false }))));
        assert_eq!(blocks(&app)[0]["preview"]["status"], "failed");
        assert_eq!(
            act(&mut app, "showPreview", json!(["http://a.example"])),
            []
        );
    }

    #[test]
    fn your_own_poll_closes_and_opens_again() {
        let mut app = with_posts(&[]);
        member(&mut app);
        let mut post = post(5, &[]);
        post["poll"] = json!({ "question": "soup?", "options": [{ "id": 1, "label": "yes", "count": 0 }],
            "closed": false, "closesAt": null, "canManage": true });
        open(&mut app, "/posts/5", post);
        let poll = |app: &App| app.view(&WINDOW)["thread"]["post"]["poll"].clone();
        assert_eq!(poll(&app)["runs"], true);
        let steps = act(&mut app, "runPoll", json!([5, true]));
        let close = Ask::Change(Change::RunPoll {
            post: 5,
            to: PollChange::Closed(true),
        });
        assert_eq!(steps, [Step::Ask(close.clone())]);
        assert_eq!(
            act(&mut app, "runPoll", json!([5, true])),
            [],
            "one at a time"
        );
        let steps = app.receive(
            &close,
            Ok(Answer::Changed(json!({ "ok": true, "closed": true }))),
        );
        assert_eq!(steps, [Step::Ask(Ask::Thread(5))]);
        assert_eq!(poll(&app)["open"], false);
        act(&mut app, "openPollTime", json!([5]));
        let steps = act(&mut app, "pollTime", json!([0]));
        let to = PollChange::ClosesIn(None);
        let never = Change::RunPoll { post: 5, to };
        assert_eq!(never.request().2, Some(json!({ "closesIn": null })));
        assert_eq!(steps, [Step::Ask(Ask::Change(never))]);
        assert!(app.view(&WINDOW)["pollTime"].is_null());
        assert_eq!(act(&mut app, "runPoll", json!([9, true])), [], "not yours");
    }

    #[test]
    fn a_few_words_of_your_own_post_can_be_changed() {
        let page = PAGE.replace("composer-messages,", "fast-edit,");
        assert_ne!(page, PAGE);
        let mut app = reading();
        app.receive(&Ask::Site, Ok(Answer::Site(Site::read(&page))));
        act(&mut app, "openPart", json!([5]));
        assert_eq!(app.view(&WINDOW)["part"]["edits"], false, "not yours");
        assert_eq!(act(&mut app, "editPart", json!([])), []);
        let mine = app.me.as_ref().map(|me| me["id"].clone());
        for copy in app.copies(5) {
            copy["author"]["id"] = json!(mine);
        }
        act(&mut app, "openPart", json!([5]));
        assert_eq!(app.view(&WINDOW)["part"]["edits"], true);
        act(&mut app, "pickedPart", json!(["toads\n"]));
        let steps = act(&mut app, "editPart", json!([]));
        assert_eq!(steps, [Step::Focus("part-new".into())]);
        assert_eq!(app.view(&WINDOW)["part"]["instead"], "toads");
        act(&mut app, "typed", json!(["part-new", "frogs"]));
        let steps = act(&mut app, "savePart", json!([]));
        let body = "so **many** frogs\n\n||a secret||".to_owned();
        let edit = Change::Edit { post: 5, body };
        assert_eq!(steps, [Step::Keep, Step::Ask(Ask::Change(edit.clone()))]);
        assert!(app.view(&WINDOW)["part"].is_null());
        // What the forum didn't take is in the whole editor.
        let down = Err(ForumError::Http(503, "too busy".into()));
        app.receive(&Ask::Change(edit), down);
        act(&mut app, "edit", json!([5]));
        assert_eq!(app.draft("edit-5"), "so **many** frogs\n\n||a secret||");
        // Marks between the words: that's one for the whole editor.
        act(&mut app, "openPart", json!([5]));
        act(&mut app, "pickedPart", json!(["many toads"]));
        let steps = act(&mut app, "editPart", json!([]));
        assert_eq!(steps, [Step::Focus("edit-5".into())]);
        assert!(app.view(&WINDOW)["said"].is_string());
    }

    #[test]
    fn a_part_of_a_post_can_be_quoted() {
        let mut app = reading();
        assert_eq!(
            act(&mut app, "openPart", json!([5])),
            [Step::Focus("part".into())]
        );
        let part = app.view(&WINDOW)["part"].clone();
        assert_eq!(part["text"], "so many toads\n\n\u{2592}\u{2592}\u{2592}");
        assert_eq!(
            (&part["any"], &part["quotes"]),
            (&json!(false), &json!(true))
        );
        act(&mut app, "pickedPart", json!(["words never said"]));
        assert_eq!(app.view(&WINDOW)["part"]["any"], false);
        act(&mut app, "pickedPart", json!(["many toads\n"]));
        assert_eq!(
            act(&mut app, "copyPart", json!([])),
            [Step::Copy("many toads\n".into())]
        );
        act(&mut app, "quotePart", json!([]));
        assert_eq!(box_of(&app)["text"], "> @a member: many toads\n");
        assert!(app.view(&WINDOW)["part"].is_null());
    }
}
