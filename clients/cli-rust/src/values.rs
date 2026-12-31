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

//! Turns typed inputs into what the forum's API wants, and those into a
//! request. The same as clients/cli/src/values.js.

use std::collections::HashMap;
use std::path::PathBuf;

use reqwest::Url;
use serde_json::{json, Map, Value};

use crate::commands::{oops, Arg, Command, Fine, Kind, Oops, Raw};

/// What reading an input needs from the outside.
pub trait Help {
    fn site(&self) -> String;
    fn now(&self) -> i64;
    fn member_id(&self, name: &str) -> Fine<i64>;
    fn tag_ids(&self, slugs: &[String]) -> Fine<Vec<i64>>;
    fn long_text(&self, raw: &str) -> Fine<String>;
}

#[derive(Debug, Clone, PartialEq)]
pub enum Typed {
    Json(Value),
    Files(Vec<PathBuf>),
    Bytes(Vec<u8>),
}

#[derive(Clone, Debug, PartialEq)]
pub enum Body {
    None,
    Json(Value),
    Form {
        files: Vec<(String, PathBuf)>,
        fields: Value,
    },
    Bytes(Vec<u8>),
}

#[derive(Debug, PartialEq)]
pub struct Request {
    pub method: String,
    pub path: String,
    pub body: Body,
}

impl Request {
    pub fn get(path: &str) -> Self {
        Self {
            method: "GET".into(),
            path: path.into(),
            body: Body::None,
        }
    }

    /// The same one, with something more in the body.
    pub fn with(&self, name: &str, value: &str) -> Self {
        let mut body = self.body.clone();
        if let Body::Json(all) | Body::Form { fields: all, .. } = &mut body {
            all[name] = value.into();
        }
        Self {
            method: self.method.clone(),
            path: self.path.clone(),
            body,
        }
    }
}

fn whole(text: &str, name: &str) -> Fine<i64> {
    text.parse()
        .or_else(|_| oops(format!("{name} has to be a whole number, not \"{text}\".")))
}

/// Seconds since 1970 of "2027-01-31T18:00:00.000Z" (always UTC here).
pub fn seconds_of(date: &str) -> Option<i64> {
    let digits = |from: usize, to: usize| date.get(from..to)?.parse::<i64>().ok();
    let (year, month, day) = (digits(0, 4)?, digits(5, 7)?, digits(8, 10)?);
    if date.get(4..5)? != "-"
        || date.get(7..8)? != "-"
        || !(1..=12).contains(&month)
        || !(1..=31).contains(&day)
    {
        return None;
    }
    let (hour, minute) = if date.len() > 10 {
        (digits(11, 13)?, digits(14, 16)?)
    } else {
        (0, 0)
    };
    let second = if date.len() > 18 { digits(17, 19)? } else { 0 };
    // Howard Hinnant's days_from_civil: March starts the year, so leap days come last.
    let shifted = if month <= 2 { year - 1 } else { year };
    let era = shifted.div_euclid(400);
    let year_of_era = shifted.rem_euclid(400);
    let day_of_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let days = era * 146_097 + year_of_era * 365 + year_of_era / 4 - year_of_era / 100
        + day_of_year
        - 719_468;
    Some(days * 86_400 + hour * 3600 + minute * 60 + second)
}

fn read_time(text: &str, now: i64) -> Fine<i64> {
    let wait = text.trim_start_matches('+');
    let unit = match wait.chars().last() {
        Some('m') => 60,
        Some('h') => 3600,
        Some('d') => 86_400,
        Some('w') => 604_800,
        _ => 0,
    };
    if unit > 0 {
        if let Ok(count) = wait[..wait.len() - 1].parse::<u32>() {
            return Ok(now + i64::from(count) * unit);
        }
    }
    text.ends_with('Z')
        .then(|| seconds_of(text))
        .flatten()
        .ok_or_else(|| {
            Oops::new(format!(
                "\"{text}\" isn't a time. try 2h, 3d or 2027-01-31T18:00Z."
            ))
        })
}

pub fn read_post(text: &str, site: &str) -> Fine<i64> {
    let number = text.strip_prefix('#').unwrap_or(text);
    if !number.is_empty() && number.bytes().all(|byte| byte.is_ascii_digit()) {
        return whole(number, "post");
    }
    let linked = Url::parse(text)
        .ok()
        .filter(|url| url.origin().ascii_serialization() == site)
        .and_then(|url| {
            let reply = url.fragment().and_then(|hash| hash.strip_prefix("reply-"));
            let post = || url.path().strip_prefix("/posts/")?.split('/').next();
            reply.or_else(post)?.parse().ok()
        });
    linked.ok_or_else(|| {
        Oops::new(format!(
            "\"{text}\" isn't a post here. use its number or a link to it."
        ))
    })
}

fn split_up(raw: &[String]) -> Vec<String> {
    raw.iter()
        .flat_map(|part| part.split(','))
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .map(String::from)
        .collect()
}

fn read_file(path: &str) -> Fine<PathBuf> {
    let file = PathBuf::from(path);
    if file.is_file() {
        Ok(file)
    } else {
        oops(format!("couldn't read {path}: there's no such file."))
    }
}

fn read_json(raw: &str, name: &str) -> Fine<Value> {
    match serde_json::from_str(raw) {
        Ok(value) => Ok(value),
        Err(_) if raw.starts_with(['[', '{', '"']) => oops(format!("{name} isn't valid JSON.")),
        // "hello" without the quotes JSON wants is still clear.
        Err(_) => Ok(json!(raw)),
    }
}

pub fn read_value(arg: &Arg, raw: &[String], help: &dyn Help) -> Fine<Typed> {
    let name = &arg.name;
    let first = raw.first().map(String::as_str).unwrap_or_default();
    Ok(Typed::Json(match &arg.kind {
        Kind::Plain => json!(first),
        Kind::Text => json!(help.long_text(first)?),
        Kind::Int => json!(whole(first, name)?),
        Kind::Hours => json!(whole(first, name)? * 3600),
        Kind::Ints => json!(split_up(raw)
            .iter()
            .map(|part| whole(part.trim_start_matches('#'), name))
            .collect::<Fine<Vec<_>>>()?),
        Kind::List => json!(if arg.is_option {
            raw.to_vec()
        } else {
            split_up(raw)
        }),
        Kind::Json => read_json(first, name)?,
        Kind::On => match first {
            "on" | "yes" | "true" => json!(true),
            "off" | "no" | "false" => json!(false),
            _ => return oops(format!("{name} is on or off, not \"{first}\".")),
        },
        Kind::Yes => json!(true),
        Kind::Say(said) => json!(said),
        Kind::Time => json!(read_time(first, help.now())?),
        Kind::Post => json!(read_post(first, &help.site())?),
        Kind::Who => match first
            .strip_prefix('#')
            .and_then(|id| id.parse::<i64>().ok())
        {
            Some(id) => json!(id),
            None => json!(help.member_id(first)?),
        },
        Kind::Tags => json!(help.tag_ids(&split_up(raw))?),
        Kind::File => {
            return Ok(Typed::Files(
                raw.iter()
                    .map(|path| read_file(path))
                    .collect::<Fine<_>>()?,
            ))
        }
        Kind::Bytes => {
            let bytes = std::fs::read(read_file(first)?)
                .map_err(|error| Oops::new(format!("couldn't read {first}: {error}.")))?;
            return Ok(Typed::Bytes(bytes));
        }
        Kind::Choice(choices) if choices.iter().any(|choice| choice == first) => json!(first),
        Kind::Choice(choices) => return oops(format!("{name} is one of: {}.", choices.join(", "))),
    }))
}

/// Puts `value` at "a.0.b" in `into`. Numbers make lists.
fn set_field(into: &mut Value, keys: &[&str], value: Value) {
    let Some((key, rest)) = keys.split_first() else {
        *into = value;
        return;
    };
    if let Ok(index) = key.parse::<usize>() {
        if !into.is_array() {
            *into = json!([]);
        }
        let list = into.as_array_mut().expect("a list");
        while list.len() <= index {
            list.push(Value::Null);
        }
        set_field(&mut list[index], rest, value);
    } else {
        if !into.is_object() {
            *into = Value::Object(Map::new());
        }
        set_field(
            into.as_object_mut()
                .expect("an object")
                .entry(*key)
                .or_insert(Value::Null),
            rest,
            value,
        );
    }
}

/// A value as text for an address or a form.
fn plain(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        Value::Array(list) => list.iter().map(plain).collect::<Vec<_>>().join(","),
        other => other.to_string(),
    }
}

pub fn encode(text: &str) -> String {
    text.bytes()
        .map(|byte| {
            if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
                (byte as char).to_string()
            } else {
                format!("%{byte:02X}")
            }
        })
        .collect()
}

/// `template` with every {name} filled in, and which names those were.
pub fn fill(template: &str, values: &HashMap<String, Typed>) -> (String, Vec<String>) {
    let mut names = vec![];
    let mut path = String::new();
    let mut rest = template;
    while let Some((before, after)) = rest.split_once('{') {
        let (name, next) = after
            .split_once('}')
            .expect("commands.txt: a closing brace");
        path.push_str(before);
        if let Some(Typed::Json(value)) = values.get(name) {
            path.push_str(&encode(&plain(value)));
        }
        names.push(name.to_string());
        rest = next;
    }
    (path + rest, names)
}

pub fn build_request(
    command: &Command,
    values: &HashMap<String, Typed>,
    fixed: &[(String, Value)],
) -> Request {
    let (path, in_path) = fill(&command.path, values);
    let sent: Vec<(&Arg, &Typed)> = command
        .args
        .iter()
        .filter(|arg| !in_path.contains(&arg.name))
        .filter_map(|arg| Some((arg, values.get(&arg.name)?)))
        .collect();
    if ["GET", "SAVE"].contains(&command.method.as_str()) {
        let mut query = Url::parse("x:/").expect("an address");
        for (field, value) in fixed {
            query.query_pairs_mut().append_pair(field, &plain(value));
        }
        for (arg, value) in sent.iter().filter(|(arg, _)| arg.name != "out") {
            if let Typed::Json(value) = value {
                query
                    .query_pairs_mut()
                    .append_pair(&arg.field, &plain(value));
            }
        }
        let path = query
            .query()
            .filter(|text| !text.is_empty())
            .map_or(path.clone(), |text| format!("{path}?{text}"));
        return Request {
            method: "GET".into(),
            path,
            body: Body::None,
        };
    }
    let method = command.method.clone();
    let mut fields = json!({});
    let mut files = vec![];
    for (field, value) in fixed {
        set_field(
            &mut fields,
            &field.split('.').collect::<Vec<_>>(),
            value.clone(),
        );
    }
    for (arg, value) in sent {
        match value {
            Typed::Bytes(bytes) => {
                return Request {
                    method,
                    path,
                    body: Body::Bytes(bytes.clone()),
                }
            }
            Typed::Files(paths) => {
                files.extend(paths.iter().map(|file| (arg.field.clone(), file.clone())))
            }
            Typed::Json(value) => set_field(
                &mut fields,
                &arg.field.split('.').collect::<Vec<_>>(),
                value.clone(),
            ),
        }
    }
    let body = if files.is_empty() {
        Body::Json(fields)
    } else {
        Body::Form { files, fields }
    };
    Request { method, path, body }
}

/// Everything typed for a command, read.
pub fn read_all(command: &Command, raw: &Raw, help: &dyn Help) -> Fine<HashMap<String, Typed>> {
    command
        .args
        .iter()
        .filter_map(|arg| raw.get(&arg.name).map(|typed| (arg, typed)))
        .map(|(arg, typed)| Ok((arg.name.clone(), read_value(arg, typed, help)?)))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::{find_command, read_catalogue, sort_inputs, Fixed};

    struct Pretend;
    impl Help for Pretend {
        fn site(&self) -> String {
            "https://forum.test".into()
        }
        fn now(&self) -> i64 {
            1_800_000_000
        }
        fn member_id(&self, name: &str) -> Fine<i64> {
            if name == "Ann" {
                Ok(3)
            } else {
                oops("nobody")
            }
        }
        fn tag_ids(&self, slugs: &[String]) -> Fine<Vec<i64>> {
            Ok((1..=slugs.len() as i64).collect())
        }
        fn long_text(&self, raw: &str) -> Fine<String> {
            Ok(raw.into())
        }
    }

    fn request_for(typed: &[String]) -> Fine<Request> {
        let commands = read_catalogue();
        let command = find_command(&commands, typed).expect("a command");
        let raw = sort_inputs(command, &typed[command.words.len()..])?;
        let fixed: Vec<_> = command
            .fixed
            .iter()
            .filter_map(|one| match one {
                Fixed::Value(field, value) => Some((field.clone(), value.clone())),
                _ => None,
            })
            .collect();
        Ok(build_request(
            command,
            &read_all(command, &raw, &Pretend)?,
            &fixed,
        ))
    }

    #[test]
    fn sends_what_the_node_version_sends() {
        let examples: Vec<Value> =
            serde_json::from_str(include_str!("../../cli/tests/requests.json")).expect("examples");
        for example in examples {
            let typed: Vec<String> =
                serde_json::from_value(example["typed"].clone()).expect("words");
            match (request_for(&typed), example["says"].as_str()) {
                (Err(error), Some(says)) => assert!(
                    error.message.starts_with(says),
                    "{typed:?}: {}",
                    error.message
                ),
                (Ok(sent), None) => {
                    let body = if let Body::Json(value) = sent.body {
                        value
                    } else {
                        Value::Null
                    };
                    assert_eq!(
                        json!({ "method": sent.method, "path": sent.path, "json": body }),
                        json!({ "method": example["sends"]["method"], "path": example["sends"]["path"], "json": example["sends"]["json"] }),
                        "{typed:?}"
                    );
                }
                (result, _) => panic!("{typed:?}: {result:?}"),
            }
        }
    }
}
