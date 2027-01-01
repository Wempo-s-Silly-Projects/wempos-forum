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

//! `el("input")` and `el("textarea")`: a box somebody types in. The typing
//! itself (cursor, selection, undo, other alphabets) is gpui-base's.

use std::cell::RefCell;
use std::collections::HashMap;
use std::ops::Range;
use std::rc::Rc;

use gpui::{
    accesskit::Role, prelude::*, AnyElement, App, Div, Entity, FocusHandle, Focusable, Hsla,
    MouseButton, SharedString, Subscription, TextAlign, Window,
};
use gpui_base::input::{
    Input, InputAccessibility, InputBaseState, InputEditorStyle, InputEvent, InputModeKind,
    InputState, Textarea, TextareaState,
};
use wempiler::Value;

use crate::{run, OnAct};

const ROWS: usize = 4;
const MOST_ROWS: usize = 16;
/// How much of the ink is left in a placeholder and behind a selection.
const FAINT: f32 = 0.65;
const SELECTED: f32 = 0.25;

/// Every box that was on the screen so far, by its `name`.
pub type TextBoxes = Rc<RefCell<HashMap<String, TextBox>>>;

#[derive(Clone)]
enum Kind {
    Line(Entity<InputState>),
    Page(Entity<TextareaState>),
}

pub struct TextBox {
    kind: Kind,
    /// The text that the app and this box agree on.
    agreed: Rc<RefCell<String>>,
    does: Rc<RefCell<Does>>,
    is_password: bool,
    takes_pages: bool,
    /// Whether it was on the screen since `forget_passwords` looked.
    is_seen: bool,
    _heard: [Subscription; 2],
}

/// A password that isn't on the screen any more isn't kept. Call it before each time the window is drawn.
pub fn forget_passwords(boxes: &TextBoxes) {
    let still =
        |text_box: &mut TextBox| std::mem::take(&mut text_box.is_seen) || !text_box.is_password;
    boxes.borrow_mut().retain(|_, text_box| still(text_box));
}

/// Another text from the screen. The cursor goes behind it, like on a page.
fn replace<M: InputModeKind>(
    state: &mut InputBaseState<M>,
    text: String,
    window: &mut Window,
    cx: &mut Context<InputBaseState<M>>,
) {
    let end = text.len();
    state.set_value(text, window, cx);
    state.set_selected_range(end..end, cx);
}

/// What happens when somebody types, presses enter or selects a part.
struct Does {
    input: Value,
    enter: Value,
    select: Value,
    on_act: OnAct,
}

impl TextBox {
    fn focus_handle(&self, cx: &App) -> FocusHandle {
        match &self.kind {
            Kind::Line(state) => state.focus_handle(cx),
            Kind::Page(state) => state.focus_handle(cx),
        }
    }

    /// `data-paste: "page"`: what was copied from a web page keeps its looks in here.
    pub fn takes_pages(&self) -> bool {
        self.takes_pages
    }

    pub fn is_focused(&self, window: &Window, cx: &App) -> bool {
        self.focus_handle(cx).is_focused(window)
    }

    /// Writes over a part of the text and selects another, as one step to undo.
    /// `how` gets the text and what's selected (in bytes), and answers what to
    /// write over, with what, and what to select then.
    pub fn rewrite(
        &self,
        how: impl FnOnce(&str, Range<usize>) -> Option<(Range<usize>, String, Range<usize>)>,
        window: &mut Window,
        cx: &mut App,
    ) {
        match &self.kind {
            Kind::Line(state) => rewrite(state, how, window, cx),
            Kind::Page(state) => rewrite(state, how, window, cx),
        }
    }

    /// Puts the cursor in it: with everything selected in a line, and behind
    /// the text where there's more of it.
    pub fn focus(&self, window: &mut Window, cx: &mut App) {
        match &self.kind {
            Kind::Line(state) => state.update(cx, |state, cx| {
                state.focus(window, cx);
                state.select_all(window, cx);
            }),
            Kind::Page(state) => state.update(cx, |state, cx| {
                let end = state.text().len();
                state.set_selected_range(end..end, cx);
                state.focus(window, cx);
            }),
        }
    }

    fn new(does: Does, props: &Value, long: bool, window: &mut Window, cx: &mut App) -> Self {
        let does = Rc::new(RefCell::new(does));
        let agreed = Rc::new(RefCell::new(String::new()));
        let (kind, heard) = if long {
            let state = cx.new(|cx| TextareaState::new(window, cx).auto_grow(ROWS, MOST_ROWS));
            let heard = hear(&state, &agreed, &does, window, cx);
            (Kind::Page(state), heard)
        } else {
            let kind = props.field("type");
            // A browser counts the same way: an emoji is two.
            let most = match props.field("maxlength") {
                Value::Number(most) => Some(most),
                _ => None,
            };
            let state = cx.new(|cx| {
                let mut state =
                    InputState::new(window, cx).masked(kind.as_text() == Some("password"));
                state.set_clean_on_escape(kind.as_text() == Some("search"));
                state.validate(move |text, _| {
                    most.is_none_or(|most| text.encode_utf16().count() as f64 <= most)
                })
            });
            let heard = hear(&state, &agreed, &does, window, cx);
            (Kind::Line(state), heard)
        };
        Self {
            kind,
            agreed,
            does,
            is_password: props.field("type").as_text() == Some("password"),
            takes_pages: props.field("data-paste").as_text() == Some("page"),
            is_seen: true,
            _heard: heard,
        }
    }
}

fn rewrite<M: InputModeKind>(
    state: &Entity<InputBaseState<M>>,
    how: impl FnOnce(&str, Range<usize>) -> Option<(Range<usize>, String, Range<usize>)>,
    window: &mut Window,
    cx: &mut App,
) {
    state.update(cx, |state, cx| {
        let Some((place, text, select)) = how(&state.value(), state.selected_range()) else {
            return;
        };
        state.set_selected_range(place, cx);
        state.replace(text, window, cx);
        state.set_selected_range(select, cx);
        state.focus(window, cx);
    });
}

fn hear<M: InputModeKind>(
    state: &Entity<InputBaseState<M>>,
    agreed: &Rc<RefCell<String>>,
    does: &Rc<RefCell<Does>>,
    window: &mut Window,
    cx: &mut App,
) -> [Subscription; 2] {
    let (heard, last) = (does.clone(), RefCell::new(0..0));
    let selects = window.observe(state, cx, move |state, window, cx| {
        let picked = state.read(cx).selected_range();
        let calls = heard.borrow().select.clone();
        if calls.items().is_empty() || last.replace(picked.clone()) == picked {
            return;
        }
        let on_act = heard.borrow().on_act.clone();
        let text = state.read(cx).value();
        let picked = text.get(picked).unwrap_or_default();
        run(
            &calls,
            vec![Value::Text(picked.into())],
            &on_act,
            window,
            cx,
        );
    });
    let (agreed, does) = (agreed.clone(), does.clone());
    let types = window.subscribe(state, cx, move |state, event: &InputEvent, window, cx| {
        let text = state.read(cx).value().to_string();
        let (calls, on_act) = {
            let does = does.borrow();
            let calls = match event {
                InputEvent::Change => &does.input,
                // In a box with many lines a plain enter is a new line.
                InputEvent::PressEnter { secondary, .. }
                    if *secondary || !state.read(cx).presentation().is_multi_line() =>
                {
                    &does.enter
                }
                _ => return,
            };
            (calls.clone(), does.on_act.clone())
        };
        agreed.replace(text.clone());
        let mut typed = vec![Value::Text(text.as_str().into())];
        if matches!(event, InputEvent::Change) {
            // What's before the cursor, for whoever wants to finish a word.
            let before = text.get(..state.read(cx).selected_range().end);
            typed.extend(before.map(|before| Value::Text(before.into())));
        }
        run(&calls, typed, &on_act, window, cx);
    });
    [types, selects]
}

/// How a box is dressed right now.
fn look<M: InputModeKind>(
    state: &mut InputBaseState<M>,
    props: &Value,
    role: Role,
    ink: Hsla,
    right_to_left: bool,
    window: &mut Window,
    cx: &mut Context<InputBaseState<M>>,
) {
    let own = |name: &str| props.field(name).as_text().map(SharedString::new);
    let placeholder = own("placeholder").unwrap_or_default();
    if *state.presentation().placeholder() != placeholder {
        state.set_placeholder(placeholder.clone(), window, cx);
    }
    let side = if right_to_left {
        TextAlign::Right
    } else {
        TextAlign::Left
    };
    if state.presentation().text_align() != side {
        state.set_text_align(side, cx);
    }
    let disabled = props.field("disabled").truthy();
    if state.presentation().is_disabled() != disabled {
        state.set_disabled(disabled, cx);
    }
    state.set_readonly(props.field("readonly").truthy(), cx);
    state.set_editor_style(InputEditorStyle {
        foreground: ink,
        muted_foreground: ink.opacity(FAINT),
        selection: ink.opacity(SELECTED),
        caret: ink,
        ..InputEditorStyle::default()
    });
    state.set_accessibility(
        InputAccessibility::new(Some(role))
            .with_label(own("aria-label"))
            .with_placeholder(Some(placeholder).filter(|text| !text.is_empty()))
            .with_value_exposed(role != Role::PasswordInput),
    );
}

/// The place of a box on the screen; the box itself outlives it.
#[derive(IntoElement)]
pub(crate) struct TextBoxPiece {
    pub frame: Div,
    pub piece: Value,
    pub boxes: TextBoxes,
    pub on_act: OnAct,
    pub right_to_left: bool,
}

impl RenderOnce for TextBoxPiece {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let props = self.piece.field("props");
        let name = props.field("name").as_text().unwrap_or_default().to_owned();
        let on = self.piece.field("on");
        let does = Does {
            input: on.field("input"),
            enter: on.field("enter"),
            select: on.field("select"),
            on_act: self.on_act,
        };
        let mut boxes = self.boxes.borrow_mut();
        let mut text_box = match boxes.remove(&name) {
            Some(known) => {
                known.does.replace(does);
                known
            }
            None => {
                let long = self.piece.field("tag").as_text() == Some("textarea");
                TextBox::new(does, &props, long, window, cx)
            }
        };
        text_box.is_seen = true;
        let told = props.field("value");
        let told = told
            .as_text()
            .filter(|text| **text != **text_box.agreed.borrow());
        let told = told.map(str::to_owned);
        if let Some(text) = &told {
            text_box.agreed.replace(text.clone());
        }
        let ink = window.text_style().color;
        let role = match props.field("type").as_text() {
            Some("password") => Role::PasswordInput,
            Some("search") => Role::SearchInput,
            _ => Role::TextInput,
        };
        let right = self.right_to_left;
        let inside: AnyElement = match &text_box.kind {
            Kind::Line(state) => {
                state.update(cx, |state, cx| {
                    if let Some(text) = told {
                        replace(state, text, window, cx);
                    }
                    look(state, &props, role, ink, right, window, cx);
                });
                Input::new(state).into_any_element()
            }
            Kind::Page(state) => {
                state.update(cx, |state, cx| {
                    if let Some(text) = told {
                        replace(state, text, window, cx);
                    }
                    look(
                        state,
                        &props,
                        Role::MultilineTextInput,
                        ink,
                        right,
                        window,
                        cx,
                    );
                });
                Textarea::new(state).into_any_element()
            }
        };
        let focus = text_box.focus_handle(cx);
        boxes.insert(name, text_box);
        self.frame
            .cursor_text()
            .when(focus.is_focused(window), |frame| frame.border_color(ink))
            // The frame around the text belongs to the box too.
            .on_mouse_down(MouseButton::Left, move |_, window, cx| {
                if !focus.is_focused(window) {
                    window.focus(&focus, cx);
                }
                window.prevent_default();
            })
            .child(inside)
    }
}
