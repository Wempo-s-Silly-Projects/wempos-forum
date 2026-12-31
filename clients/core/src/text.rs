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

//! What members write, taken apart the way the website does it: the same
//! blocks, the same tokens and the same covered spoilers. This is
//! `public/js/shared/markdown-core.js` in Rust, quirks included, and
//! `clients/core/text.native.js` holds the two against each other. Screens get
//! the result as data and never see a marker.

use serde_json::{json, Value};

pub const SPOILER_MASK: &str = "\u{2592}\u{2592}\u{2592}";
const ELLIPSIS: char = '\u{2026}';
const LONG_CHARACTERS: usize = 900;
const LONG_LINES: usize = 14;

/// JavaScript's idea of white space, which also has the byte order mark in it
/// and doesn't have U+0085.
pub(crate) fn is_space(char: char) -> bool {
    char == '\u{feff}' || (char.is_whitespace() && char != '\u{85}')
}
fn trim(text: &str) -> &str {
    text.trim_matches(is_space)
}

/// Known-safe schemes, or a path on the forum itself.
pub fn is_safe_link(raw: &str) -> bool {
    let value = trim(raw);
    if value.is_empty() || value.contains(['\t', '\n', '\r', '\\']) || value.starts_with("//") {
        return false;
    }
    let lower = value.to_lowercase();
    ["http://", "https://", "/"]
        .iter()
        .any(|prefix| lower.starts_with(prefix))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Text,
    Code,
    Strong,
    Del,
    Spoiler,
    Em,
    Link,
    Mention,
    Hashtag,
}

impl Kind {
    pub fn name(self) -> &'static str {
        match self {
            Kind::Text => "text",
            Kind::Code => "code",
            Kind::Strong => "strong",
            Kind::Del => "del",
            Kind::Spoiler => "spoiler",
            Kind::Em => "em",
            Kind::Link => "link",
            Kind::Mention => "mention",
            Kind::Hashtag => "hashtag",
        }
    }
}

/// `start..end` are byte offsets into the run it was found in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Token {
    pub kind: Kind,
    pub text: String,
    /// Where a link, a mention or a hashtag goes.
    pub href: Option<String>,
    pub start: usize,
    pub end: usize,
}

/// The scan only moves forward, so a marker's next place stays right until the
/// scan has passed it. Without this a text full of markers takes ages.
struct Finder<'a> {
    search: Box<dyn Fn(usize) -> Option<usize> + 'a>,
    last: Option<(usize, Option<usize>)>,
    lookbehind: usize,
}

impl<'a> Finder<'a> {
    fn new(lookbehind: usize, search: impl Fn(usize) -> Option<usize> + 'a) -> Self {
        Self {
            search: Box::new(search),
            last: None,
            lookbehind,
        }
    }

    fn from(&mut self, from: usize) -> Option<usize> {
        if let Some((asked, found)) = self.last {
            if from >= asked && found.is_none_or(|at| at >= from + self.lookbehind) {
                return found;
            }
        }
        let found = (self.search)(from);
        self.last = Some((from, found));
        found
    }
}

fn is_word(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_'
}

/// An "@" after the start or something that isn't part of a word. One right
/// where the scan stands doesn't count: the website doesn't see it either.
fn next_mention(value: &str, from: usize) -> Option<usize> {
    let bytes = value.as_bytes();
    let mut at = from;
    loop {
        at += value.get(at..)?.find('@')?;
        let fresh = at == 0 || (at > from && !is_word(bytes[at - 1]));
        if fresh && bytes.get(at + 1).is_some_and(|byte| is_word(*byte)) {
            return Some(at);
        }
        at += 1;
    }
}

fn next_italic(value: &str, from: usize) -> Option<usize> {
    let bytes = value.as_bytes();
    let mut at = from;
    loop {
        at += value.get(at..)?.find('*')?;
        if bytes
            .get(at + 1)
            .is_some_and(|byte| !matches!(byte, b' ' | b'*'))
        {
            return Some(at);
        }
        at += 1;
    }
}

/// The hashtag at a "#": its name as typed, and how long it is with "::tag".
fn hashtag_at(value: &str, at: usize) -> Option<(&str, bool, usize)> {
    let rest = value.get(at..)?.strip_prefix('#')?;
    let run = rest
        .bytes()
        .take_while(|byte| byte.is_ascii_alphanumeric() || *byte == b'-')
        .count();
    let bytes = rest.as_bytes();
    if run < 2
        || !bytes[0].is_ascii_alphanumeric()
        || !bytes[..run].iter().any(u8::is_ascii_alphabetic)
    {
        return None;
    }
    let free = |end: usize| {
        !rest[end..]
            .chars()
            .next()
            .is_some_and(|char| char.is_alphanumeric() || char == '_')
    };
    (2..=run.min(24)).rev().find_map(|end| {
        if !bytes[end - 1].is_ascii_alphanumeric() {
            return None;
        }
        if rest[end..].starts_with("::tag") && free(end + 5) {
            return Some((&rest[..end], true, end + 6));
        }
        free(end).then_some((&rest[..end], false, end + 1))
    })
}

fn next_hashtag(value: &str, from: usize) -> Option<usize> {
    let mut at = from;
    loop {
        at += value.get(at..)?.find('#')?;
        let before = value[..at].bytes().next_back();
        let fresh = before.is_none_or(|byte| !is_word(byte) && !matches!(byte, b'&' | b'/' | b'#'));
        if fresh && hashtag_at(value, at).is_some() {
            return Some(at);
        }
        at += 1;
    }
}

const PAIRED: [(Kind, &str); 4] = [
    (Kind::Code, "`"),
    (Kind::Strong, "**"),
    (Kind::Del, "~~"),
    (Kind::Spoiler, "||"),
];

pub fn tokenize(value: &str, hashtags: bool) -> Vec<Token> {
    fn seek<'a>(value: &'a str, needle: &'static str) -> Finder<'a> {
        Finder::new(0, move |from| Some(from + value.get(from..)?.find(needle)?))
    }
    let mut paired = PAIRED.map(|(kind, mark)| (kind, mark, seek(value, mark)));
    let mut link = seek(value, "[");
    let mut star = seek(value, "*");
    let mut close_bracket = seek(value, "]");
    let mut close_paren = seek(value, ")");
    let mut italic = Finder::new(0, |from| next_italic(value, from));
    let mut mention = Finder::new(1, |from| next_mention(value, from));
    let mut hashtag = Finder::new(0, |from| {
        hashtags.then(|| next_hashtag(value, from)).flatten()
    });

    let mut tokens = Vec::new();
    let (mut start, mut index) = (0, 0);
    let words = |from: usize, to: usize| {
        (to > from).then(|| Token {
            kind: Kind::Text,
            text: value[from..to].to_owned(),
            href: None,
            start: from,
            end: to,
        })
    };
    while index < value.len() {
        let opens: Vec<Option<usize>> = paired
            .iter_mut()
            .map(|(_, _, finder)| finder.from(index))
            .collect();
        let italic_at = italic.from(index);
        let hashtag_open = hashtag.from(index);
        let others = [
            italic_at,
            link.from(index),
            mention.from(index),
            hashtag_open,
        ];
        let Some(next) = opens.iter().chain(&others).flatten().min().copied() else {
            break;
        };
        // What was found, or how far to step over a marker that means nothing.
        let mut found: Result<Token, usize> = Err(1);
        if let Some(which) = opens.iter().position(|at| *at == Some(next)) {
            let (kind, mark, finder) = &mut paired[which];
            let from = next + mark.len();
            found = match finder.from(from) {
                Some(close) if close > from => Ok(Token {
                    kind: *kind,
                    text: value[from..close].to_owned(),
                    href: None,
                    start: next,
                    end: close + mark.len(),
                }),
                _ => Err(mark.len()),
            };
        } else if italic_at == Some(next) {
            if let Some(close) = star.from(next + 1) {
                let body = &value[next + 1..close];
                if !body.is_empty() && !body.starts_with('*') && !body.ends_with('*') {
                    found = Ok(Token {
                        kind: Kind::Em,
                        text: body.to_owned(),
                        href: None,
                        start: next,
                        end: close + 1,
                    });
                }
            }
        } else {
            let tag = (hashtag_open == Some(next))
                .then(|| hashtag_at(value, next))
                .flatten();
            let handle: String = value[next..]
                .strip_prefix('@')
                .map(|rest| {
                    rest.bytes()
                        .take_while(|byte| is_word(*byte))
                        .map(char::from)
                        .collect()
                })
                .unwrap_or_default();
            let made = if let Some((typed, _, length)) = tag {
                Some(Token {
                    kind: Kind::Hashtag,
                    text: value[next..next + length].to_owned(),
                    href: Some(format!("/tag/{}", typed.to_lowercase())),
                    start: next,
                    end: next + length,
                })
            } else if !handle.is_empty() {
                Some(Token {
                    kind: Kind::Mention,
                    text: format!("@{handle}"),
                    href: Some(format!("/users/{handle}")),
                    start: next,
                    end: next + 1 + handle.len(),
                })
            } else {
                link_at(value, next, &mut close_bracket, &mut close_paren)
            };
            match made {
                Some(token) => found = Ok(token),
                None => {
                    // Stays part of the words around it.
                    index = next + 1;
                    continue;
                }
            }
        }
        tokens.extend(words(start, next));
        match found {
            Ok(token) => {
                start = token.end;
                index = token.end;
                tokens.push(token);
            }
            Err(width) => {
                start = next;
                index = next + width;
            }
        }
    }
    tokens.extend(words(start, value.len()));
    tokens
}

fn link_at(value: &str, next: usize, bracket: &mut Finder, paren: &mut Finder) -> Option<Token> {
    // A picture is never a link.
    if value[..next].ends_with('!') {
        return None;
    }
    let close = bracket.from(next + 1)?;
    let end = paren.from(close + 1)?;
    if !value[close + 1..].starts_with('(') {
        return None;
    }
    let (label, url) = (&value[next + 1..close], &value[close + 2..end]);
    if label.is_empty() || !is_safe_link(url) {
        return None;
    }
    Some(Token {
        kind: Kind::Link,
        text: label.to_owned(),
        href: Some(trim(url).to_owned()),
        start: next,
        end: end + 1,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BlockKind {
    Code,
    Heading,
    List,
    Quote,
    Paragraph,
}

/// Lines that belong together, each with where it starts in the whole text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Block {
    pub kind: BlockKind,
    pub lines: Vec<(String, usize)>,
    /// 1 to 6 for a heading.
    pub level: usize,
    /// What stands behind the ``` of a code block.
    pub info: String,
}

fn block(kind: BlockKind, lines: Vec<(String, usize)>) -> Block {
    Block {
        kind,
        lines,
        level: 0,
        info: String::new(),
    }
}

pub fn scan(body: &str) -> Vec<Block> {
    let mut blocks: Vec<Block> = Vec::new();
    let mut fence: Option<Block> = None;
    let mut list: Option<Block> = None;
    let mut line_start = 0;
    for line in body.split('\n') {
        let at = line_start;
        line_start += line.len() + 1;
        let trimmed = trim(line);
        let lead = at + line.len() - line.trim_start_matches(is_space).len();
        if let Some(mut open) = fence.take() {
            if trimmed.starts_with("```") {
                blocks.push(open);
            } else {
                open.lines.push((line.to_owned(), at));
                fence = Some(open);
            }
            continue;
        }
        if let Some(item) = trimmed.strip_prefix("- ") {
            list.get_or_insert_with(|| block(BlockKind::List, Vec::new()))
                .lines
                .push((item.to_owned(), lead + 2));
            continue;
        }
        blocks.extend(list.take());
        if let Some(info) = trimmed.strip_prefix("```") {
            fence = Some(Block {
                info: trim(info).to_owned(),
                ..block(BlockKind::Code, Vec::new())
            });
            continue;
        }
        let level = trimmed.bytes().take_while(|byte| *byte == b'#').count();
        if (1..=6).contains(&level) && trimmed[level..].starts_with(' ') {
            blocks.push(Block {
                level,
                ..block(
                    BlockKind::Heading,
                    vec![(trimmed[level + 1..].to_owned(), lead + level + 1)],
                )
            });
            continue;
        }
        let (kind, line) = match trimmed.strip_prefix("> ") {
            Some(quoted) => (BlockKind::Quote, (quoted.to_owned(), lead + 2)),
            None => (BlockKind::Paragraph, (line.to_owned(), at)),
        };
        match blocks.last_mut() {
            Some(last) if last.kind == kind => last.lines.push(line),
            _ => blocks.push(block(kind, vec![line])),
        }
    }
    blocks.extend(list);
    blocks.extend(fence);
    blocks
}

/// The texts of a block that are read on their own: every line of a list or a
/// quote, and a paragraph as one.
fn runs(block: &Block) -> Vec<&[(String, usize)]> {
    match block.kind {
        BlockKind::Code => Vec::new(),
        BlockKind::List | BlockKind::Quote => block.lines.chunks(1).collect(),
        BlockKind::Heading | BlockKind::Paragraph => vec![&block.lines],
    }
}

fn joined(run: &[(String, usize)]) -> String {
    let lines: Vec<&str> = run.iter().map(|(line, _)| line.as_str()).collect();
    lines.join("\n")
}

/// Everything that is shown covered, as parts of the whole text.
fn spoilers(run: &[(String, usize)]) -> Vec<(usize, usize)> {
    let mut offsets = Vec::new();
    for (index, (line, at)) in run.iter().enumerate() {
        let end = if index + 1 < run.len() {
            line.len() + 1
        } else {
            line.len()
        };
        offsets.extend((0..end).map(|step| at + step));
    }
    tokenize(&joined(run), false)
        .iter()
        .filter(|token| token.kind == Kind::Spoiler)
        .map(|token| (offsets[token.start], offsets[token.end - 1] + 1))
        .collect()
}

/// The text with every spoiler, its marks included, covered.
pub fn mask_spoilers(body: &str) -> String {
    if !body.contains("||") {
        return body.to_owned();
    }
    let blocks = scan(body);
    let mut spans: Vec<_> = blocks.iter().flat_map(runs).flat_map(spoilers).collect();
    spans.sort_unstable();
    let (mut out, mut cursor) = (String::new(), 0);
    for (start, end) in spans {
        if start < cursor {
            continue;
        }
        out.push_str(&body[cursor..start]);
        out.push_str(SPOILER_MASK);
        cursor = end;
    }
    out + &body[cursor..]
}

/// Covered, and cut to `max` of JavaScript's characters.
pub fn masked_excerpt(body: &str, max: usize) -> String {
    let masked = mask_spoilers(body);
    if masked.encode_utf16().count() <= max {
        return masked;
    }
    let mut room = max;
    let mut out: String = masked
        .chars()
        .take_while(|char| {
            let fits = char.len_utf16() <= room;
            room = room.saturating_sub(char.len_utf16());
            fits
        })
        .collect();
    out.push(ELLIPSIS);
    out
}

fn without_marks(run: &[(String, usize)]) -> String {
    let tokens = tokenize(&joined(run), false);
    tokens.into_iter().map(|token| token.text).collect()
}

/// The words the way the card shows them, covered and without the marks, with
/// an empty line between two blocks.
pub fn plain_text(body: &str) -> String {
    let covered = mask_spoilers(body);
    let blocks: Vec<String> = scan(&covered)
        .iter()
        .map(|block| match block.kind {
            BlockKind::Code => joined(&block.lines),
            _ => {
                let lines: Vec<String> = runs(block).into_iter().map(without_marks).collect();
                lines.join("\n").trim_matches('\n').to_owned()
            }
        })
        .filter(|words| !words.is_empty())
        .collect();
    blocks.join("\n\n")
}

/// One line, covered and without the marks: for a preview.
pub fn one_line(body: &str) -> String {
    let covered = mask_spoilers(body);
    let texts: Vec<String> = scan(&covered)
        .iter()
        .flat_map(|block| match block.kind {
            BlockKind::Code => vec![joined(&block.lines)],
            _ => runs(block).into_iter().map(without_marks).collect(),
        })
        .collect();
    let words = texts.join(" ");
    let words: Vec<&str> = words
        .split(is_space)
        .filter(|word| !word.is_empty())
        .collect();
    words.join(" ")
}

/// Long enough to be folded in a list.
pub fn is_long(body: &str) -> bool {
    body.encode_utf16().count() > LONG_CHARACTERS || body.split('\n').count() > LONG_LINES
}

/// As wide as the words under it, without giving any of them away.
fn covered(text: &str) -> String {
    text.chars()
        .map(|char| if is_space(char) { char } else { 'x' })
        .collect()
}

type BoardName<'a> = &'a dyn Fn(&str) -> Option<String>;

/// Who wrote it and what the reader already did decide how a text is shown.
#[derive(Default, Clone, Copy)]
pub struct Reading<'a> {
    /// A new account's links are only words, with the address next to them.
    pub plain_links: bool,
    /// Module "hashtags".
    pub hashtags: bool,
    /// The name of the board behind a slug, if there's one: "#help" shows it.
    pub board: Option<BoardName<'a>>,
    /// The spoilers the reader opened, counted from the top of the text.
    pub opened: &'a [usize],
}

/// The text as data for a screen: `[{ kind, level, info, lines }]`, each line a
/// list of `{ type, text, href, spoiler, open }`.
pub fn read(body: &str, reading: Reading) -> Value {
    let mut spoiler = 0;
    let mut parts = |text: &str| -> Value {
        tokenize(text, reading.hashtags)
            .into_iter()
            .map(|token| match (token.kind, &token.href) {
                (Kind::Spoiler, _) => {
                    let number = spoiler;
                    spoiler += 1;
                    let open = reading.opened.contains(&number);
                    let text = if open {
                        token.text
                    } else {
                        covered(&token.text)
                    };
                    json!({ "type": "spoiler", "text": text, "spoiler": number, "open": open })
                }
                (Kind::Hashtag, Some(href)) => {
                    // "#help" is the board, "#help::tag" and any other name a tag.
                    let slug = href.trim_start_matches("/tag/");
                    let forced = token.text.ends_with("::tag");
                    let board = reading
                        .board
                        .filter(|_| !forced)
                        .and_then(|name| name(slug));
                    let (text, href) = match board {
                        Some(name) => (format!("#{name}"), format!("/c/{slug}")),
                        None => (
                            token.text.trim_end_matches("::tag").to_owned(),
                            href.clone(),
                        ),
                    };
                    json!({ "type": "hashtag", "text": text, "href": href })
                }
                (Kind::Link, Some(href)) if reading.plain_links && !href.starts_with('/') => {
                    let text = if token.text == *href {
                        token.text
                    } else {
                        format!("{} ({href})", token.text)
                    };
                    json!({ "type": "text", "text": text })
                }
                (kind, Some(href)) => {
                    json!({ "type": kind.name(), "text": token.text, "href": href })
                }
                (kind, None) => json!({ "type": kind.name(), "text": token.text }),
            })
            .collect()
    };
    let blocks = scan(body);
    blocks
        .iter()
        .map(|block| {
            let kind = match block.kind {
                BlockKind::Code => {
                    let text = joined(&block.lines);
                    return json!({ "kind": "code", "info": block.info, "text": text });
                }
                BlockKind::Heading => "heading",
                BlockKind::List => "list",
                BlockKind::Quote => "quote",
                BlockKind::Paragraph => "paragraph",
            };
            let lines: Vec<Value> = runs(block)
                .into_iter()
                .map(|run| parts(&joined(run)))
                .collect();
            json!({ "kind": kind, "level": block.level, "lines": lines })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parts(body: &str, reading: Reading) -> Value {
        read(body, reading)[0]["lines"][0].clone()
    }

    #[test]
    fn a_covered_spoiler_never_leaves_the_core() {
        let body = "it's ||a duck|| and ||the end||";
        let shown = parts(
            body,
            Reading {
                opened: &[1],
                ..Reading::default()
            },
        );
        assert_eq!(
            shown[1],
            json!({ "type": "spoiler", "text": "x xxxx", "spoiler": 0, "open": false })
        );
        assert_eq!(
            shown[3],
            json!({ "type": "spoiler", "text": "the end", "spoiler": 1, "open": true })
        );
    }

    #[test]
    fn a_preview_has_no_marks_and_keeps_spoilers_covered() {
        assert_eq!(
            one_line("# hi\n\nit has **bold** words, `code` and [a link](/rules)\n- one\n- two"),
            "hi it has bold words, code and a link one two"
        );
        assert_eq!(one_line("**no** ||way||"), "no \u{2592}\u{2592}\u{2592}");
        assert_eq!(one_line("cut **off"), "cut **off");
        assert_eq!(one_line("```\nlet a = 1;\n```\nthen"), "let a = 1; then");
    }

    #[test]
    fn the_words_alone_keep_their_lines() {
        assert_eq!(
            plain_text("# hi\n\nit has **bold** words\nand ||a secret||\n- one\n- two\n```\nlet a = 1;\n```"),
            "hi\n\nit has bold words\nand \u{2592}\u{2592}\u{2592}\n\none\ntwo\n\nlet a = 1;"
        );
    }

    #[test]
    fn a_new_accounts_links_are_only_words() {
        let reading = Reading {
            plain_links: true,
            ..Reading::default()
        };
        let shown = parts("[free stuff](https://spam.example) [here](/rules)", reading);
        assert_eq!(
            shown[0],
            json!({ "type": "text", "text": "free stuff (https://spam.example)" })
        );
        assert_eq!(
            shown[2],
            json!({ "type": "link", "text": "here", "href": "/rules" })
        );
    }

    #[test]
    fn a_hashtag_is_a_board_when_there_is_one() {
        let board = |slug: &str| (slug == "help").then(|| "help & bugs".to_owned());
        let reading = Reading {
            hashtags: true,
            board: Some(&board),
            ..Reading::default()
        };
        let shown = parts("#Help #help::tag #Moss", reading);
        assert_eq!(
            shown[0],
            json!({ "type": "hashtag", "text": "#help & bugs", "href": "/c/help" })
        );
        assert_eq!(
            shown[2],
            json!({ "type": "hashtag", "text": "#help", "href": "/tag/help" })
        );
        assert_eq!(
            shown[4],
            json!({ "type": "hashtag", "text": "#Moss", "href": "/tag/moss" })
        );
    }
}
