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

//! What was copied from a web page or a document, as the forum's own markup.
//! `public/js/write/rich-paste.js` does it with Turndown, and `paste.cases.json`
//! has what that makes of a few pages (`node clients/core/paste-cases.js`).
//! Nothing in the HTML runs or loads.

use html5ever::tendril::TendrilSink;
use html5ever::Parser;
use markup5ever_rcdom::{Handle, NodeData, RcDom};

const LONGEST: usize = 200_000;
/// Reading them takes longer and longer when they all lie in each other.
const MOST_TAGS: usize = 10_000;
/// Nobody writes deeper than this; what lies under it is left out.
const DEEPEST: usize = 200;
/// A few tags can make a page of millions: what isn't closed opens again in
/// every paragraph. So the page is looked at while it's read.
const MOST_NODES: usize = 40_000;
const DEEPEST_PAGE: usize = 1_000;
const A_BIT: usize = 128;
/// Bytes. Every quote in a quote makes all of its lines longer.
const LONGEST_MADE: usize = LONGEST * 4;
const DROPPED: [&str; 32] = [
    "script", "style", "noscript", "template", "iframe", "frame", "frameset", "object", "embed",
    "img", "picture", "source", "svg", "math", "canvas", "video", "audio", "track", "map", "form",
    "input", "button", "select", "option", "textarea", "head", "title", "meta", "link", "base",
    "col", "area",
];
/// Worth it only when something in there is formatted.
const FORMATTED: [&str; 26] = [
    "b",
    "strong",
    "i",
    "em",
    "u",
    "s",
    "del",
    "strike",
    "a",
    "ul",
    "ol",
    "li",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "pre",
    "code",
    "blockquote",
    "p",
    "div",
    "br",
    "table",
    "tr",
];
const BLOCKS: [&str; 38] = [
    "address",
    "article",
    "aside",
    "blockquote",
    "body",
    "center",
    "dd",
    "dir",
    "div",
    "dl",
    "dt",
    "fieldset",
    "figcaption",
    "figure",
    "footer",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "hgroup",
    "hr",
    "html",
    "main",
    "menu",
    "nav",
    "p",
    "pre",
    "section",
    "table",
    "tbody",
    "td",
    "tfoot",
    "th",
    "thead",
    "tr",
];

fn tag(node: &Handle) -> Option<&str> {
    match &node.data {
        NodeData::Element { name, .. } => Some(&name.local),
        _ => None,
    }
}

fn attribute(node: &Handle, wanted: &str) -> Option<String> {
    let NodeData::Element { attrs, .. } = &node.data else {
        return None;
    };
    let attrs = attrs.borrow();
    let found = attrs.iter().find(|one| &*one.name.local == wanted)?;
    Some(found.value.to_string())
}

fn is_block(tag: &str) -> bool {
    BLOCKS.contains(&tag) || matches!(tag, "ul" | "ol" | "li")
}

fn is_formatted(node: &Handle, deep: usize) -> bool {
    deep < DEEPEST
        && (tag(node).is_some_and(|tag| FORMATTED.contains(&tag))
            || node
                .children
                .borrow()
                .iter()
                .any(|one| is_formatted(one, deep + 1)))
}

/// An address a post may link to, written so that it fits in `[..](..)`.
fn link_target(href: &str) -> Option<String> {
    let href = href.trim();
    let start = href.to_ascii_lowercase();
    let is_ours = href.starts_with('/') && !href.starts_with("//");
    let may = ["http:", "https:", "mailto:"]
        .iter()
        .any(|kind| start.starts_with(kind));
    if !may && !is_ours {
        return None;
    }
    let safe = |letter: char| match letter {
        '(' => "%28".to_owned(),
        ')' => "%29".to_owned(),
        letter if letter.is_whitespace() => "%20".to_owned(),
        letter => letter.to_string(),
    };
    Some(href.chars().map(safe).collect())
}

/// The letters as they are, for code.
fn plain(node: &Handle, deep: usize, into: &mut String) {
    if let NodeData::Text { contents } = &node.data {
        into.push_str(&contents.borrow());
    }
    if tag(node) == Some("br") {
        into.push('\n');
    }
    if deep < DEEPEST {
        for one in node.children.borrow().iter() {
            plain(one, deep + 1, into);
        }
    }
}

/// Every run of spaces and new lines is one space, like a browser shows it.
fn squeezed(text: &str) -> String {
    let mut made = String::with_capacity(text.len());
    for letter in text.chars() {
        let is_space = matches!(letter, ' ' | '\n' | '\r' | '\t');
        if !is_space {
            made.push(letter);
        } else if !made.ends_with(' ') {
            made.push(' ');
        }
    }
    made
}

/// Puts a part behind the ones before it: at most one empty line and one
/// space between them.
fn join(before: &mut String, part: &str) {
    let ends = before.len() - before.trim_end_matches('\n').len();
    let starts = part.len() - part.trim_start_matches('\n').len();
    let lines = ends.max(starts).min(2);
    let part = &part[starts..];
    if lines == 0 {
        let doubled = before.ends_with(' ') && part.starts_with(' ');
        before.push_str(if doubled { &part[1..] } else { part });
        return;
    }
    before.truncate(before.len() - ends);
    // Two spaces at the end of a line are a <br>, one is left over.
    if !before.ends_with("  ") {
        before.truncate(before.trim_end_matches(' ').len());
    }
    before.push_str(&"\n".repeat(lines));
    before.push_str(part.trim_start_matches(' '));
}

/// A mark around the words, with the spaces outside of it.
fn around(mark: &str, inside: &str) -> String {
    let words = inside.trim_matches(' ');
    // Google Docs puts everything in one <b> that isn't bold. The website writes "**" around all of it.
    if words.trim().is_empty() || words.contains("\n\n") {
        return inside.to_owned();
    }
    let start = &inside[..inside.len() - inside.trim_start_matches(' ').len()];
    let end = &inside[inside.trim_end_matches(' ').len()..];
    format!("{start}{mark}{words}{mark}{end}")
}

fn code(inside: &str) -> String {
    if inside.is_empty() {
        return String::new();
    }
    let text = inside.replace("\r\n", " ").replace(['\r', '\n'], " ");
    let is_padded = text.starts_with(' ') && text.ends_with(' ') && !text.trim().is_empty();
    let touches = text.starts_with('`') || text.ends_with('`');
    let space = if is_padded || touches { " " } else { "" };
    let mut mark = "`".to_owned();
    while text.split(|letter| letter != '`').any(|run| run == mark) {
        mark.push('`');
    }
    format!("{mark}{space}{text}{space}{mark}")
}

fn fence(block: &Handle, inside: &Handle) -> String {
    let mut text = String::new();
    plain(inside, 0, &mut text);
    let class = attribute(inside, "class").or_else(|| attribute(block, "class"));
    let class = class.unwrap_or_default();
    let language = class
        .split_whitespace()
        .find_map(|one| one.strip_prefix("language-"));
    let text = text.strip_suffix('\n').unwrap_or(&text);
    let longest = text.lines().filter_map(|line| {
        let marks = line.len() - line.trim_start_matches('`').len();
        (marks >= 3).then_some(marks + 1)
    });
    let mark = "`".repeat(longest.max().unwrap_or(3));
    format!(
        "\n\n{mark}{}\n{text}\n{mark}\n\n",
        language.unwrap_or_default()
    )
}

fn item(node: &Handle, inside: &str, list: Option<&Handle>) -> String {
    let mut mark = "- ".to_owned();
    if let Some(list) = list.filter(|list| tag(list) == Some("ol")) {
        let first = attribute(list, "start").and_then(|start| start.trim().parse().ok());
        let first = first.filter(|first| *first != 0).unwrap_or(1_i64);
        let children = list.children.borrow();
        let elements = children.iter().filter(|one| tag(one).is_some());
        let at = elements
            .take_while(|one| !std::rc::Rc::ptr_eq(one, node))
            .count();
        mark = format!("{}. ", first.saturating_add(at as i64));
    }
    let inside = inside.trim_matches('\n').replace('\n', "\n  ");
    format!("{mark}{inside}\n")
}

/// None: it gets longer than anybody can use.
fn inside(node: &Handle, deep: usize) -> Option<String> {
    let mut made = String::new();
    if deep < DEEPEST {
        for one in node.children.borrow().iter() {
            join(&mut made, &markup(one, node, deep + 1)?);
            if made.len() > LONGEST_MADE {
                return None;
            }
        }
    }
    Some(made)
}

fn markup(node: &Handle, parent: &Handle, deep: usize) -> Option<String> {
    if let NodeData::Text { contents } = &node.data {
        return Some(squeezed(&contents.borrow()));
    }
    let Some(tag_name) = tag(node) else {
        return Some(String::new());
    };
    if DROPPED.contains(&tag_name) {
        return Some(String::new());
    }
    if tag_name == "pre" {
        let children = node.children.borrow();
        if let Some(code) = children.first().filter(|one| tag(one) == Some("code")) {
            return Some(fence(node, code));
        }
        let mut text = String::new();
        plain(node, 0, &mut text);
        return Some(format!("\n\n{}\n\n", text.trim_matches('\n')));
    }
    if tag_name == "code" {
        let mut text = String::new();
        plain(node, 0, &mut text);
        return Some(code(&text));
    }
    let words = inside(node, deep)?;
    if !is_block(tag_name) {
        return Some(match tag_name {
            "br" => "  \n".into(),
            "b" | "strong" => around("**", &words),
            "i" | "em" => around("*", &words),
            "del" | "s" | "strike" => around("~~", &words),
            "a" => match attribute(node, "href").and_then(|href| link_target(&href)) {
                Some(target) if !words.trim().is_empty() => {
                    let text = words.trim_matches(' ');
                    let at = words.find(text).unwrap_or_default();
                    let (start, end) = (&words[..at], &words[at + text.len()..]);
                    format!("{start}[{text}]({target}){end}")
                }
                _ => words,
            },
            _ => words,
        });
    }
    if tag_name == "hr" {
        return Some("\n\n* * *\n\n".into());
    }
    let words = words.trim_matches(' ');
    if words.trim().is_empty() {
        return Some("\n\n".into());
    }
    Some(match tag_name {
        "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
            let level = tag_name[1..].parse().unwrap_or(1);
            format!("\n\n{} {}\n\n", "#".repeat(level), words.trim_matches('\n'))
        }
        "blockquote" => {
            let lines: Vec<String> = words
                .trim_matches('\n')
                .lines()
                .map(|line| format!("> {line}"))
                .collect();
            format!("\n\n{}\n\n", lines.join("\n"))
        }
        "li" => item(node, words, Some(parent)),
        "ul" | "ol" if tag(parent) == Some("li") => format!("\n{}", words.trim_end_matches('\n')),
        _ => format!("\n\n{words}\n\n"),
    })
}

fn is_too_big(page: &Handle) -> bool {
    let mut left = vec![(page.clone(), 0)];
    let mut nodes = 0;
    while let Some((node, deep)) = left.pop() {
        nodes += 1;
        if nodes > MOST_NODES || deep > DEEPEST_PAGE {
            return true;
        }
        if let NodeData::Element {
            template_contents, ..
        } = &node.data
        {
            let hidden = template_contents.borrow();
            left.extend(hidden.iter().map(|one| (one.clone(), deep + 1)));
        }
        let children = node.children.borrow();
        left.extend(children.iter().map(|one| (one.clone(), deep + 1)));
    }
    false
}

fn read(html: &str) -> Option<RcDom> {
    let mut parser: Parser<RcDom> = html5ever::parse_document(RcDom::default(), Default::default());
    let mut rest = html;
    while !rest.is_empty() {
        let end = (A_BIT..rest.len()).find(|at| rest.is_char_boundary(*at));
        let (bit, after) = rest.split_at(end.unwrap_or(rest.len()));
        parser.process(bit.into());
        rest = after;
        if is_too_big(&parser.tokenizer.sink.sink.document) {
            return None;
        }
    }
    Some(parser.finish())
}

/// None: nothing in it is formatted, so the plain text will do.
pub fn to_markup(html: &str) -> Option<String> {
    let tags = html.bytes().filter(|byte| *byte == b'<').count();
    if tags > MOST_TAGS || html.encode_utf16().count() > LONGEST {
        return None;
    }
    let page = read(html)?;
    if !is_formatted(&page.document, 0) {
        return None;
    }
    let made = inside(&page.document, 0)?;
    let made = made.trim();
    (!made.is_empty()).then(|| made.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_makes_what_the_website_makes() {
        let cases: Vec<(String, String)> =
            serde_json::from_str(include_str!("paste.cases.json")).expect("pairs");
        assert!(cases.len() > 20);
        let mut wrong = vec![];
        for (html, wanted) in &cases {
            let made = to_markup(html).unwrap_or_default();
            if made != *wanted {
                wrong.push(format!("{html}\n  wanted {wanted:?}\n  made   {made:?}"));
            }
        }
        assert!(
            wrong.is_empty(),
            "{} wrong\n{}",
            wrong.len(),
            wrong.join("\n")
        );
    }

    #[test]
    fn a_document_isnt_bold_as_a_whole() {
        let page = "<b style=\"font-weight:normal;\"><p>from a <b>document</b></p><ul><li><p>point</p></li></ul></b>";
        let made = to_markup(page);
        assert_eq!(made.as_deref(), Some("from a **document**\n\n- point"));
    }

    #[test]
    fn what_is_plain_stays_plain() {
        assert_eq!(to_markup("<span>soup</span>"), None);
        assert_eq!(to_markup("soup & bread"), None);
        assert_eq!(to_markup(&format!("<b>{}</b>", "x".repeat(LONGEST))), None);
        assert_eq!(to_markup("<p></p>"), None);
    }

    #[test]
    fn a_page_out_to_break_it_doesnt() {
        for part in [
            "<b>",
            "<div>",
            "<ul><li>",
            "<a href=/x>",
            "<table>",
            "<blockquote>",
        ] {
            let many = MOST_TAGS / part.matches('<').count();
            let deep = part.repeat(many);
            let start = std::time::Instant::now();
            to_markup(&format!("{deep}x"));
            assert!(start.elapsed().as_secs() < 20, "{part}");
        }
        assert_eq!(to_markup(&"<b>x".repeat(MOST_TAGS + 1)), None);
        let start = std::time::Instant::now();
        let open: String = (0..4_990).map(|id| format!("<b id={id}>")).collect();
        let again = "<p>x".repeat(5_000);
        assert_eq!(to_markup(&format!("<p>{open}{again}")), None);
        let quotes = "<blockquote>".repeat(190);
        let lines = "x\n".repeat(90_000);
        assert_eq!(to_markup(&format!("{quotes}<pre>{lines}")), None);
        assert!(start.elapsed().as_secs() < 20);
        let odd = "<a href=\"javascript:alert(1)\">hi</a> <a href=\"//evil.example\">you</a><script>no()</script>";
        assert_eq!(to_markup(odd).as_deref(), Some("hi you"));
    }
}
