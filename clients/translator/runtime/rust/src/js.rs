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

//! One function for each thing a screen's JavaScript can do.

use std::cmp::Ordering;
use std::sync::Arc;

use crate::Value;

pub fn missing() -> Value {
    Value::Missing
}
pub fn nothing() -> Value {
    Value::Null
}
pub fn yes() -> Value {
    Value::Bool(true)
}
pub fn no() -> Value {
    Value::Bool(false)
}
pub fn text(value: impl Into<Arc<str>>) -> Value {
    Value::Text(value.into())
}
pub fn number(value: f64) -> Value {
    Value::Number(value)
}
pub fn list(items: Vec<Value>) -> Value {
    Value::List(Arc::new(items))
}
/// A later field with the same name wins, in the place of the first one.
pub fn object(entries: Vec<(&str, Value)>) -> Value {
    let mut fields: Vec<(String, Value)> = Vec::with_capacity(entries.len());
    for (key, value) in entries {
        put(&mut fields, key, value);
    }
    Value::Object(Arc::new(fields))
}

fn put(fields: &mut Vec<(String, Value)>, key: &str, value: Value) {
    match fields.iter_mut().find(|(known, _)| known == key) {
        Some(field) => field.1 = value,
        None => fields.push((key.to_owned(), value)),
    }
}

fn is_space(char: char) -> bool {
    matches!(char, '\u{9}'..='\u{d}' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}'
        | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}')
}

fn number_text(number: f64) -> String {
    if number.is_nan() {
        return "NaN".into();
    }
    if number.is_infinite() {
        return if number > 0.0 {
            "Infinity"
        } else {
            "-Infinity"
        }
        .into();
    }
    if number == 0.0 {
        return "0".into();
    }
    if (1e-6..1e21).contains(&number.abs()) {
        return number.to_string();
    }
    let short = format!("{number:e}");
    if short.contains("e-") {
        short
    } else {
        short.replace('e', "e+")
    }
}

fn string(value: &Value) -> String {
    match value {
        Value::Missing => "undefined".into(),
        Value::Null => "null".into(),
        Value::Bool(yes) => yes.to_string(),
        Value::Number(number) => number_text(*number),
        Value::Text(text) => text.to_string(),
        Value::List(items) => joined(items, ","),
        Value::Object(_) => "[object Object]".into(),
    }
}

fn joined(items: &[Value], between: &str) -> String {
    items
        .iter()
        .map(|item| match item {
            Value::Missing | Value::Null => String::new(),
            other => string(other),
        })
        .collect::<Vec<_>>()
        .join(between)
}

fn float(value: &Value) -> f64 {
    match value {
        Value::Missing => f64::NAN,
        Value::Null => 0.0,
        Value::Bool(yes) => f64::from(u8::from(*yes)),
        Value::Number(number) => *number,
        Value::Text(_) | Value::List(_) => parsed(&string(value)),
        Value::Object(_) => f64::NAN,
    }
}

fn parsed(text: &str) -> f64 {
    let text = text.trim_matches(is_space);
    match text {
        "" => 0.0,
        "Infinity" | "+Infinity" => f64::INFINITY,
        "-Infinity" => f64::NEG_INFINITY,
        // Rust also reads "inf" and "nan"; JavaScript doesn't.
        _ if text
            .bytes()
            .all(|byte| byte.is_ascii_digit() || b"+-.eE".contains(&byte)) =>
        {
            text.parse().unwrap_or(f64::NAN)
        }
        _ => f64::NAN,
    }
}

fn units(text: &str) -> Vec<u16> {
    text.encode_utf16().collect()
}

pub fn to_text(value: Value) -> Value {
    text(string(&value))
}
pub fn to_number(value: Value) -> Value {
    number(float(&value))
}
pub fn is_truthy(value: Value) -> Value {
    Value::Bool(value.truthy())
}
pub fn is_empty(value: Value) -> Value {
    Value::Bool(matches!(value, Value::Missing | Value::Null))
}
/// A `template ${text}`.
pub fn glue(parts: Value) -> Value {
    text(parts.items().iter().map(string).collect::<String>())
}

pub fn add(left: Value, right: Value) -> Value {
    let wordy = |value: &Value| matches!(value, Value::Text(_) | Value::List(_) | Value::Object(_));
    if wordy(&left) || wordy(&right) {
        return text(string(&left) + &string(&right));
    }
    number(float(&left) + float(&right))
}
pub fn subtract(left: Value, right: Value) -> Value {
    number(float(&left) - float(&right))
}
pub fn multiply(left: Value, right: Value) -> Value {
    number(float(&left) * float(&right))
}
pub fn divide(left: Value, right: Value) -> Value {
    number(float(&left) / float(&right))
}
pub fn remainder(left: Value, right: Value) -> Value {
    number(float(&left) % float(&right))
}
pub fn negative(value: Value) -> Value {
    number(-float(&value))
}

fn order(left: &Value, right: &Value) -> Option<Ordering> {
    let worded = |value: &Value| match value {
        Value::Text(_) | Value::List(_) | Value::Object(_) => Some(string(value)),
        _ => None,
    };
    match (worded(left), worded(right)) {
        (Some(left), Some(right)) => Some(units(&left).cmp(&units(&right))),
        _ => float(left).partial_cmp(&float(right)),
    }
}
pub fn less(left: Value, right: Value) -> Value {
    Value::Bool(order(&left, &right) == Some(Ordering::Less))
}
pub fn less_or_same(left: Value, right: Value) -> Value {
    Value::Bool(matches!(
        order(&left, &right),
        Some(Ordering::Less | Ordering::Equal)
    ))
}
pub fn more(left: Value, right: Value) -> Value {
    Value::Bool(order(&left, &right) == Some(Ordering::Greater))
}
pub fn more_or_same(left: Value, right: Value) -> Value {
    Value::Bool(matches!(
        order(&left, &right),
        Some(Ordering::Greater | Ordering::Equal)
    ))
}

fn identical(left: &Value, right: &Value) -> bool {
    match (left, right) {
        (Value::Missing, Value::Missing) | (Value::Null, Value::Null) => true,
        (Value::Bool(left), Value::Bool(right)) => left == right,
        (Value::Number(left), Value::Number(right)) => left == right,
        (Value::Text(left), Value::Text(right)) => left == right,
        (Value::List(left), Value::List(right)) => Arc::ptr_eq(left, right),
        (Value::Object(left), Value::Object(right)) => Arc::ptr_eq(left, right),
        _ => false,
    }
}
pub fn same(left: Value, right: Value) -> Value {
    Value::Bool(identical(&left, &right))
}
pub fn different(left: Value, right: Value) -> Value {
    Value::Bool(!identical(&left, &right))
}
pub fn not(value: Value) -> Value {
    Value::Bool(!value.truthy())
}
pub fn both(left: Value, right: impl FnOnce() -> Value) -> Value {
    if left.truthy() {
        right()
    } else {
        left
    }
}
pub fn either(left: Value, right: impl FnOnce() -> Value) -> Value {
    if left.truthy() {
        left
    } else {
        right()
    }
}
pub fn fallback(left: Value, right: impl FnOnce() -> Value) -> Value {
    if matches!(left, Value::Missing | Value::Null) {
        right()
    } else {
        left
    }
}

fn position(key: &Value) -> Option<usize> {
    let at = match key {
        Value::Number(number) => *number,
        Value::Text(text) if !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_digit()) => {
            text.parse().ok()?
        }
        _ => return None,
    };
    (at >= 0.0 && at.fract() == 0.0).then_some(at as usize)
}

/// `value.key` and `value[key]`. JavaScript stops when `value` is null or
/// undefined; an app shouldn't, so here the answer is undefined.
pub fn get(value: Value, key: Value) -> Value {
    let length = key.as_text() == Some("length");
    match &value {
        Value::Object(_) => value.field(&string(&key)),
        Value::List(items) if length => number(items.len() as f64),
        Value::List(items) => position(&key)
            .and_then(|at| items.get(at))
            .cloned()
            .unwrap_or(Value::Missing),
        Value::Text(found) if length => number(found.encode_utf16().count() as f64),
        Value::Text(found) => position(&key)
            .and_then(|at| units(found).get(at).copied())
            .map_or(Value::Missing, |unit| {
                text(String::from_utf16_lossy(&[unit]))
            }),
        _ => Value::Missing,
    }
}

/// `{ ...left, ...right }`
pub fn merge(left: Value, right: Value) -> Value {
    let mut fields = match left {
        Value::Object(fields) => fields.as_ref().clone(),
        _ => Vec::new(),
    };
    if let Value::Object(more) = right {
        for (key, value) in more.iter() {
            put(&mut fields, key, value.clone());
        }
    }
    Value::Object(Arc::new(fields))
}

/// `[...left, ...right]`
pub fn spread(left: Value, right: Value) -> Value {
    let more = match &right {
        Value::Text(found) => found.chars().map(|char| text(char.to_string())).collect(),
        other => other.items().to_vec(),
    };
    list(left.items().iter().cloned().chain(more).collect())
}

pub fn concat(left: Value, right: Value) -> Value {
    match (&left, &right) {
        (Value::List(_), Value::List(_)) => spread(left, right),
        (Value::List(items), _) => list(items.iter().cloned().chain([right]).collect()),
        _ => text(string(&left) + &string(&right)),
    }
}

fn numbered(items: &Value) -> impl Iterator<Item = (Value, Value)> + '_ {
    items
        .items()
        .iter()
        .enumerate()
        .map(|(at, item)| (item.clone(), number(at as f64)))
}
pub fn map(items: Value, make: impl Fn(Value, Value) -> Value) -> Value {
    list(numbered(&items).map(|(item, at)| make(item, at)).collect())
}
pub fn filter(items: Value, keep: impl Fn(Value, Value) -> Value) -> Value {
    list(
        numbered(&items)
            .filter(|(item, at)| keep(item.clone(), at.clone()).truthy())
            .map(|(item, _)| item)
            .collect(),
    )
}
pub fn find(items: Value, wanted: impl Fn(Value, Value) -> Value) -> Value {
    let found = numbered(&items).find(|(item, at)| wanted(item.clone(), at.clone()).truthy());
    found.map_or(Value::Missing, |(item, _)| item)
}
pub fn some(items: Value, test: impl Fn(Value, Value) -> Value) -> Value {
    let found = numbered(&items).any(|(item, at)| test(item, at).truthy());
    Value::Bool(found)
}
pub fn every(items: Value, test: impl Fn(Value, Value) -> Value) -> Value {
    let all = numbered(&items).all(|(item, at)| test(item, at).truthy());
    Value::Bool(all)
}

/// Where `slice` starts and ends in something `length` long.
fn range(length: usize, from: &Value, to: &Value) -> std::ops::Range<usize> {
    let spot = |value: &Value, otherwise: usize| match value {
        Value::Missing => otherwise,
        given => {
            let at = float(given);
            let at = if at.is_nan() { 0.0 } else { at.trunc() };
            let at = if at < 0.0 { at + length as f64 } else { at };
            at.clamp(0.0, length as f64) as usize
        }
    };
    let start = spot(from, 0);
    start..spot(to, length).max(start)
}
pub fn slice(value: Value, from: Value, to: Value) -> Value {
    match &value {
        Value::List(items) => list(items[range(items.len(), &from, &to)].to_vec()),
        other => {
            let found = units(&string(other));
            text(String::from_utf16_lossy(
                &found[range(found.len(), &from, &to)],
            ))
        }
    }
}
pub fn join(items: Value, between: Value) -> Value {
    let between = if matches!(between, Value::Missing) {
        ",".into()
    } else {
        string(&between)
    };
    text(joined(items.items(), &between))
}
pub fn includes(value: Value, wanted: Value) -> Value {
    let not_a_number = |value: &Value| matches!(value, Value::Number(number) if number.is_nan());
    Value::Bool(match &value {
        Value::List(items) => items
            .iter()
            .any(|item| identical(item, &wanted) || (not_a_number(item) && not_a_number(&wanted))),
        other => string(other).contains(&string(&wanted)),
    })
}
pub fn index_of(value: Value, wanted: Value) -> Value {
    let at = match &value {
        Value::List(items) => items.iter().position(|item| identical(item, &wanted)),
        other => {
            let whole = string(other);
            whole
                .find(&string(&wanted))
                .map(|byte| whole[..byte].encode_utf16().count())
        }
    };
    number(at.map_or(-1.0, |at| at as f64))
}
pub fn trim(value: Value) -> Value {
    text(string(&value).trim_matches(is_space))
}
pub fn upper(value: Value) -> Value {
    text(string(&value).to_uppercase())
}
pub fn lower(value: Value) -> Value {
    text(string(&value).to_lowercase())
}
pub fn split(value: Value, at: Value) -> Value {
    let whole = string(&value);
    if matches!(at, Value::Missing) {
        return list(vec![text(whole)]);
    }
    let at = string(&at);
    if at.is_empty() {
        return list(whole.chars().map(|char| text(char.to_string())).collect());
    }
    list(whole.split(&at).map(text).collect())
}
pub fn starts_with(value: Value, start: Value) -> Value {
    Value::Bool(string(&value).starts_with(&string(&start)))
}
pub fn ends_with(value: Value, end: Value) -> Value {
    Value::Bool(string(&value).ends_with(&string(&end)))
}
pub fn pad_start(value: Value, length: Value, with: Value) -> Value {
    let whole = units(&string(&value));
    let with = units(&string(&with));
    let wanted = float(&length);
    let short = if wanted > whole.len() as f64 {
        wanted as usize - whole.len()
    } else {
        0
    };
    let padding = with
        .iter()
        .cycle()
        .take(if with.is_empty() { 0 } else { short });
    text(String::from_utf16_lossy(
        &padding.chain(&whole).copied().collect::<Vec<_>>(),
    ))
}

pub fn floor(value: Value) -> Value {
    number(float(&value).floor())
}
pub fn ceil(value: Value) -> Value {
    number(float(&value).ceil())
}
/// Halves go up, also below zero, unlike Rust's own `round`.
pub fn round(value: Value) -> Value {
    let given = float(&value);
    let down = given.floor();
    number(if given - down >= 0.5 {
        down + 1.0
    } else {
        down
    })
}
pub fn abs(value: Value) -> Value {
    number(float(&value).abs())
}
pub fn min(left: Value, right: Value) -> Value {
    let (left, right) = (float(&left), float(&right));
    number(if left.is_nan() || right.is_nan() {
        f64::NAN
    } else {
        left.min(right)
    })
}
pub fn max(left: Value, right: Value) -> Value {
    let (left, right) = (float(&left), float(&right));
    number(if left.is_nan() || right.is_nan() {
        f64::NAN
    } else {
        left.max(right)
    })
}

/// One piece of a screen: what it is, how it looks, what a click does and
/// what's inside. The same shape as web/tree.js.
pub fn el(tag: Value, options: Value, children: Value) -> Value {
    let mut props = Vec::new();
    let mut on = list(vec![]);
    let mut inside = Vec::new();
    if let Value::Object(fields) = &options {
        for (name, value) in fields.iter() {
            match name.as_str() {
                "on" => on = value.clone(),
                "text" => settle(value, &mut inside),
                _ if skipped(value) => {}
                _ => props.push((name.as_str(), value.clone())),
            }
        }
    }
    let on = if matches!(on, Value::Object(_)) {
        on
    } else {
        object(vec![])
    };
    settle(&children, &mut inside);
    object(vec![
        ("tag", tag),
        ("props", object(props)),
        ("on", on),
        ("children", list(inside)),
    ])
}

fn skipped(value: &Value) -> bool {
    matches!(value, Value::Missing | Value::Null | Value::Bool(false))
}
fn settle(child: &Value, into: &mut Vec<Value>) {
    match child {
        Value::List(items) => items.iter().for_each(|item| settle(item, into)),
        Value::Object(_) => into.push(child.clone()),
        other if skipped(other) => {}
        // An empty text is nothing on a web page, but a whole empty line in an app.
        other => match string(other) {
            words if words.is_empty() => {}
            words => into.push(text(words)),
        },
    }
}
