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

//! Reads commands.txt, and turns what somebody typed into one of its commands.
//! The same as clients/cli/src/commands.js; commands.txt explains the format.

use std::collections::HashMap;

use serde_json::Value;

pub const CATALOGUE: &str = include_str!("../../cli/commands.txt");

/// Something the person can do something about: shown as one line.
#[derive(Debug, Default)]
pub struct Oops {
    pub message: String,
    pub status: u16,
    pub code: String,
    /// An older forum said that address isn't there at all.
    pub is_no_address: bool,
    /// No answer came at all.
    pub is_offline: bool,
}

impl Oops {
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            ..Self::default()
        }
    }
}

pub type Fine<T> = Result<T, Oops>;

pub fn oops<T>(message: impl Into<String>) -> Fine<T> {
    Err(Oops::new(message))
}

#[derive(Debug, Clone, PartialEq)]
pub enum Kind {
    Plain,
    Text,
    Int,
    Hours,
    Ints,
    List,
    Json,
    On,
    Yes,
    Time,
    Post,
    Who,
    Tags,
    File,
    Bytes,
    Say(String),
    Choice(Vec<String>),
}

impl Kind {
    fn read(spec: &str) -> Self {
        if let Some(said) = spec
            .strip_prefix("say(")
            .and_then(|rest| rest.strip_suffix(')'))
        {
            return Kind::Say(said.into());
        }
        if spec.contains('|') {
            return Kind::Choice(spec.split('|').map(String::from).collect());
        }
        match spec {
            "" => Kind::Plain,
            "text" => Kind::Text,
            "int" => Kind::Int,
            "hours" => Kind::Hours,
            "ints" => Kind::Ints,
            "list" => Kind::List,
            "json" => Kind::Json,
            "on" => Kind::On,
            "yes" => Kind::Yes,
            "time" => Kind::Time,
            "post" => Kind::Post,
            "who" => Kind::Who,
            "tags" => Kind::Tags,
            "file" => Kind::File,
            "bytes" => Kind::Bytes,
            other => panic!("commands.txt: no such type {other}"),
        }
    }
    fn is_flag(&self) -> bool {
        matches!(self, Kind::Yes | Kind::Say(_))
    }
    fn is_loose(&self) -> bool {
        matches!(self, Kind::Plain | Kind::Text)
    }
    fn is_many(&self) -> bool {
        matches!(self, Kind::List | Kind::Ints | Kind::File)
    }
}

#[derive(Debug, Clone)]
pub struct Arg {
    pub name: String,
    pub field: String,
    pub kind: Kind,
    pub is_option: bool,
    pub is_required: bool,
}

#[derive(Debug, Clone)]
pub enum Fixed {
    Value(String, Value),
    Secret(String),
    Code { field: String, is_always: bool },
}

#[derive(Debug, Clone, Default)]
pub struct Command {
    pub words: Vec<String>,
    pub args: Vec<Arg>,
    pub usage: String,
    pub help: String,
    pub section: String,
    pub asks_first: bool,
    pub method: String,
    pub path: String,
    pub fixed: Vec<Fixed>,
    pub guest_page: Option<String>,
}

fn read_arg(token: &str) -> Arg {
    let is_option = token.starts_with("--");
    let inner = if is_option {
        &token[2..]
    } else {
        &token[1..token.len() - 1]
    };
    let name_end = inner.find(['!', ':', '=']).unwrap_or(inner.len());
    let (name, mut rest) = inner.split_at(name_end);
    let is_banged = rest.starts_with('!');
    rest = rest.trim_start_matches('!');
    let (spec, field) = match rest.strip_prefix(':') {
        Some(typed) => typed
            .split_once('=')
            .map_or((typed, None), |(spec, field)| (spec, Some(field))),
        None => ("", rest.strip_prefix('=')),
    };
    Arg {
        name: name.into(),
        field: field.unwrap_or(name).into(),
        kind: Kind::read(spec),
        is_option,
        is_required: token.starts_with('<') || is_banged,
    }
}

fn read_fixed(token: &str) -> Fixed {
    let inner = &token[1..token.len() - 1];
    if let Some((field, json)) = inner.split_once('=') {
        return Fixed::Value(
            field.into(),
            serde_json::from_str(json).expect("commands.txt: valid JSON"),
        );
    }
    match inner.split_once(':') {
        Some((field, "secret")) => Fixed::Secret(field.into()),
        Some((field, code)) if code.trim_end_matches('!') == "code" => Fixed::Code {
            field: field.into(),
            is_always: code.ends_with('!'),
        },
        _ => panic!("commands.txt: can't read {token}"),
    }
}

fn read_command(line: &str, section: &str) -> Command {
    let mut parts = line.splitn(3, " | ");
    let (usage, does, help) = (
        parts.next().unwrap(),
        parts.next().unwrap(),
        parts.next().unwrap(),
    );
    let words: Vec<&str> = usage.split(' ').collect();
    let at = words
        .iter()
        .position(|word| word.starts_with(['<', '[']) || word.starts_with("--"))
        .unwrap_or(words.len());
    let mut does = does.split(' ');
    let verb = does.next().unwrap();
    let is_self = verb == "SELF";
    let rest: Vec<&str> = if is_self { vec![] } else { does.collect() };
    let md = rest.iter().position(|part| *part == "md");
    Command {
        words: words[..at].iter().map(|word| word.to_string()).collect(),
        args: words[at..].iter().map(|token| read_arg(token)).collect(),
        usage: usage.into(),
        help: help.into(),
        section: section.into(),
        asks_first: verb.starts_with('!'),
        method: verb.trim_start_matches('!').into(),
        path: rest.first().unwrap_or(&"").to_string(),
        fixed: rest
            .iter()
            .skip(1)
            .filter(|part| part.starts_with('{'))
            .map(|part| read_fixed(part))
            .collect(),
        guest_page: md.map(|index| rest[index + 1].to_string()),
    }
}

pub fn read_catalogue() -> Vec<Command> {
    let mut section = "";
    let mut commands = vec![];
    for line in CATALOGUE.lines() {
        if let Some(title) = line.strip_prefix("## ") {
            section = title;
        } else if !line.is_empty() && !line.starts_with(['#', '~']) {
            commands.push(read_command(line, section));
        }
    }
    commands
}

/// The command with the most words in common with the start of `typed`.
pub fn find_command<'a>(commands: &'a [Command], typed: &[String]) -> Option<&'a Command> {
    commands
        .iter()
        .filter(|command| typed.starts_with(&command.words))
        .max_by_key(|command| command.words.len())
}

/// A command's usage without the parts only the program needs.
pub fn plain_usage(command: &Command) -> String {
    let args = command.args.iter().map(|arg| {
        let choices = match &arg.kind {
            Kind::Choice(choices) => Some(choices.join("|")),
            _ => None,
        };
        let name = &arg.name;
        match (arg.is_option, arg.is_required) {
            (false, true) => format!("<{}>", choices.unwrap_or(name.clone())),
            (false, false) => format!("[{}]", choices.unwrap_or(name.clone())),
            (true, is_required) => {
                let value = if arg.kind.is_flag() {
                    String::new()
                } else {
                    format!(" {}", choices.unwrap_or("...".into()))
                };
                if is_required {
                    format!("--{name}{value}")
                } else {
                    format!("[--{name}{value}]")
                }
            }
        }
    });
    command
        .words
        .iter()
        .cloned()
        .chain(args)
        .collect::<Vec<_>>()
        .join(" ")
}

/// What was typed for each input. Only options that take a list have more than one.
pub type Raw = HashMap<String, Vec<String>>;

pub fn sort_inputs(command: &Command, typed: &[String]) -> Fine<Raw> {
    let how_to = || format!("it goes like this: {}", plain_usage(command));
    let mut raw = Raw::new();
    let mut loose: Vec<&str> = vec![];
    let mut only_loose = false;
    let mut words = typed.iter();
    while let Some(word) = words.next() {
        if word == "--" && !only_loose {
            only_loose = true;
            continue;
        }
        let Some(option) = word.strip_prefix("--").filter(|_| !only_loose) else {
            loose.push(word);
            continue;
        };
        let (name, given) = option
            .split_once('=')
            .map_or((option, None), |(name, value)| {
                (name, Some(value.to_string()))
            });
        let Some(arg) = command
            .args
            .iter()
            .find(|arg| arg.is_option && arg.name == name)
        else {
            return oops(format!("there's no --{name} here. {}", how_to()));
        };
        if arg.kind.is_flag() {
            if given.is_some() {
                return oops(format!("--{name} doesn't take a value."));
            }
            raw.insert(name.into(), vec![String::new()]);
            continue;
        }
        let Some(value) = given.or_else(|| words.next().cloned()) else {
            return oops(format!("--{name} needs a value."));
        };
        let before = raw.entry(name.into()).or_default();
        if !arg.kind.is_many() {
            before.clear();
        }
        before.push(value);
    }
    let places: Vec<&Arg> = command.args.iter().filter(|arg| !arg.is_option).collect();
    let takes_rest = places.last().is_some_and(|last| last.kind.is_loose());
    for (index, arg) in places.iter().enumerate() {
        if index >= loose.len() {
            break;
        }
        let value = if index + 1 == places.len() && takes_rest {
            loose[index..].join(" ")
        } else {
            loose[index].into()
        };
        raw.insert(arg.name.clone(), vec![value]);
    }
    if loose.len() > places.len() && !takes_rest {
        return oops(format!("that's more than it takes. {}", how_to()));
    }
    if let Some(arg) = command
        .args
        .iter()
        .find(|arg| arg.is_required && !raw.contains_key(&arg.name))
    {
        return oops(format!(
            "{}{} is missing. {}",
            if arg.is_option { "--" } else { "" },
            arg.name,
            how_to()
        ));
    }
    Ok(raw)
}
