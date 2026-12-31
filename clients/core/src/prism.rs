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

//! Colours for code: Prism's way of reading it, in Rust, with every language
//! the website's Prism has (`prism.json`, made by `clients/core/prism.js`).
//! `clients/core/prism.native.js` holds the two against each other. Prism's
//! own extras for a few languages that sit inside another one (its hooks, for
//! PHP in a page or text in JSX) aren't here: that code gets its own
//! language's colours all the way.

use std::collections::HashMap;
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, LazyLock, Mutex, OnceLock, PoisonError};
use std::time::{Duration, Instant};

use regress::Regex;
use serde::Deserialize;

/// As long as a page may wait for its colours. A pattern can take ages on code
/// that was written for it; then the code stays plain.
const PATIENCE: Duration = Duration::from_millis(250);
/// After this long nobody gets the colours any more, so the next code can start.
/// One search can't be stopped half-way: a member's longest post takes under 2 s.
const GIVE_UP: Duration = Duration::from_secs(3);
/// Pieces of code to remember, and their letters together.
const KEPT: usize = 5000;
const KEPT_LETTERS: usize = 4_000_000;
/// A language can sit inside itself, once for every bracket. Deeper than this
/// the code stays plain, or a post could use up all of the thread's memory.
const DEEPEST: usize = 50;
const STACK: usize = 16 * 1024 * 1024;

/// Which of the website's `--code-` colours a token has. Of two for one token
/// the later one counts, like in its stylesheet.
const LOOKS: [(&str, &[&str]); 11] = [
    ("comment", &["comment", "prolog", "doctype", "cdata"]),
    ("punctuation", &["punctuation"]),
    (
        "keyword",
        &["keyword", "atrule", "attr-name", "selector", "tag"],
    ),
    (
        "string",
        &["string", "char", "attr-value", "template-string", "url"],
    ),
    (
        "number",
        &["number", "boolean", "constant", "symbol", "property"],
    ),
    ("function", &["function"]),
    ("class", &["class-name", "builtin"]),
    ("operator", &["operator", "entity", "variable"]),
    ("regex", &["regex", "important"]),
    ("deleted", &["deleted"]),
    ("inserted", &["inserted"]),
];

/// A few characters in one colour. An empty look is the text's own colour.
pub type Part = (&'static str, String);

#[derive(Deserialize)]
struct Made {
    languages: HashMap<String, usize>,
    sources: Vec<String>,
    grammars: Vec<Vec<(String, Vec<MadePattern>)>>,
}

/// Source, flags, lookbehind, greedy, aliases, what's inside.
#[derive(Deserialize)]
struct MadePattern(usize, String, u8, u8, Vec<String>, Option<usize>);

struct Pattern {
    source: usize,
    flags: String,
    lookbehind: bool,
    greedy: bool,
    look: Option<&'static str>,
    inside: Option<usize>,
    regex: OnceLock<Option<Regex>>,
}

struct Library {
    languages: HashMap<String, usize>,
    sources: Vec<String>,
    grammars: Vec<Vec<Pattern>>,
}

fn look_of(name: &str, aliases: &[String]) -> Option<&'static str> {
    let is = |wanted: &&str| *wanted == name || aliases.iter().any(|alias| alias == wanted);
    let found = LOOKS.iter().rfind(|(_, names)| names.iter().any(is));
    found.map(|(look, _)| *look)
}

static LIBRARY: LazyLock<Library> = LazyLock::new(|| {
    let made: Made = serde_json::from_str(include_str!("prism.json")).expect("our own file");
    let pattern =
        |name: &str, MadePattern(source, flags, lookbehind, greedy, aliases, inside)| Pattern {
            source,
            flags,
            lookbehind: lookbehind == 1,
            greedy: greedy == 1,
            look: look_of(name, &aliases),
            inside,
            regex: OnceLock::new(),
        };
    let grammar = |tokens: Vec<(String, Vec<MadePattern>)>| {
        let patterns = tokens
            .into_iter()
            .flat_map(|(name, all)| all.into_iter().map(move |one| pattern(&name, one)));
        patterns.collect()
    };
    Library {
        languages: made.languages,
        sources: made.sources,
        grammars: made.grammars.into_iter().map(grammar).collect(),
    }
});

impl Pattern {
    /// Where it matches first from `from` on, without what only has to stand before it.
    fn find(&self, text: &str, from: usize) -> Option<(usize, usize)> {
        let source = &LIBRARY.sources[self.source];
        let made = || Regex::with_flags(source, self.flags.as_str()).ok();
        let regex = self.regex.get_or_init(made).as_ref()?;
        let found = regex.find_from(text, from).next()?;
        let before = found.group(1).filter(|_| self.lookbehind);
        Some((
            found.start() + before.map_or(0, |part| part.len()),
            found.end(),
        ))
    }
}

/// Text that isn't read yet, or a token with what's inside it.
#[derive(Clone)]
enum Node {
    Words(String),
    Token {
        length: usize,
        look: Option<&'static str>,
        inside: Rc<[Node]>,
    },
}

impl Node {
    fn len(&self) -> usize {
        match self {
            Node::Words(words) => words.len(),
            Node::Token { length, .. } => *length,
        }
    }
}

struct Rematch {
    cause: usize,
    reach: usize,
}

/// How deep it is, and when to stop.
#[derive(Clone, Copy, Default)]
struct Bounds {
    depth: usize,
    until: Option<Instant>,
}

impl Bounds {
    fn is_late(self) -> bool {
        self.until.is_some_and(|until| Instant::now() > until)
    }
}

fn tokenize(text: &str, grammar: usize, bounds: Bounds) -> Vec<Node> {
    let mut nodes = vec![Node::Words(text.to_owned())];
    if bounds.depth < DEEPEST {
        let bounds = Bounds {
            depth: bounds.depth + 1,
            ..bounds
        };
        match_grammar(text, bounds, &mut nodes, grammar, 0, 0, None);
    }
    nodes
}

/// `matchGrammar` in prism.js, with places in a list where that has a linked one.
fn match_grammar(
    text: &str,
    bounds: Bounds,
    nodes: &mut Vec<Node>,
    grammar: usize,
    start: usize,
    start_pos: usize,
    mut rematch: Option<&mut Rematch>,
) {
    let limit = text.encode_utf16().count();
    for (number, pattern) in LIBRARY.grammars[grammar].iter().enumerate() {
        if rematch.as_ref().is_some_and(|again| again.cause == number) {
            return;
        }
        let (mut at, mut pos) = (start, start_pos);
        while at < nodes.len() {
            if rematch.as_ref().is_some_and(|again| pos >= again.reach) {
                break;
            }
            // Something went terribly wrong, as Prism says.
            if nodes.len() > limit || bounds.is_late() {
                return;
            }
            let Node::Words(words) = &nodes[at] else {
                pos += nodes[at].len();
                at += 1;
                continue;
            };
            let mut count = 1;
            // The part that's replaced, and where the match is in it.
            let (part, from, to) = if pattern.greedy {
                let Some((from, to)) = pattern.find(text, pos) else {
                    break;
                };
                if from >= text.len() {
                    break;
                }
                while from >= pos + nodes[at].len() {
                    pos += nodes[at].len();
                    at += 1;
                }
                if matches!(nodes[at], Node::Token { .. }) {
                    pos += nodes[at].len();
                    at += 1;
                    continue;
                }
                let mut end = pos + nodes[at].len();
                while at + count < nodes.len()
                    && (end < to || matches!(nodes[at + count], Node::Words(_)))
                {
                    end += nodes[at + count].len();
                    count += 1;
                }
                (text[pos..end].to_owned(), from - pos, to - pos)
            } else {
                let Some((from, to)) = pattern.find(words, 0) else {
                    pos += words.len();
                    at += 1;
                    continue;
                };
                (words.clone(), from, to)
            };
            let to = to.max(from);
            let reach = pos + part.len();
            if let Some(again) = rematch.as_deref_mut() {
                again.reach = again.reach.max(reach);
            }
            let inside = match pattern.inside {
                Some(inside) => tokenize(&part[from..to], inside, bounds),
                None => vec![Node::Words(part[from..to].to_owned())],
            };
            let token = Node::Token {
                length: to - from,
                look: pattern.look,
                inside: inside.into(),
            };
            let before = (from > 0).then(|| Node::Words(part[..from].to_owned()));
            let after = (to < part.len()).then(|| Node::Words(part[to..].to_owned()));
            let place = at + usize::from(before.is_some());
            pos += from;
            nodes.splice(
                at..at + count,
                before.into_iter().chain([token]).chain(after),
            );
            at = place;
            if count > 1 {
                let mut again = Rematch {
                    cause: number,
                    reach,
                };
                match_grammar(text, bounds, nodes, grammar, at, pos, Some(&mut again));
                if let Some(outer) = rematch.as_deref_mut() {
                    outer.reach = outer.reach.max(again.reach);
                }
            }
            pos += nodes[at].len();
            at += 1;
        }
    }
}

fn paint(nodes: &[Node], look: &'static str, lines: &mut Vec<Vec<Part>>) {
    for node in nodes {
        let words = match node {
            Node::Words(words) => words,
            Node::Token {
                look: own, inside, ..
            } => {
                paint(inside, own.unwrap_or(look), lines);
                continue;
            }
        };
        for (index, piece) in words.split('\n').enumerate() {
            if index > 0 {
                lines.push(Vec::new());
            }
            let Some(line) = lines.last_mut().filter(|_| !piece.is_empty()) else {
                continue;
            };
            match line.last_mut() {
                Some((last, text)) if *last == look => text.push_str(piece),
                _ => line.push((look, piece.to_owned())),
            }
        }
    }
}

/// "diff-js" is a change in some JavaScript: both have to be there.
fn grammar_of(language: &str) -> Option<usize> {
    let known = |name: &str| LIBRARY.languages.get(name).copied();
    match language.strip_prefix("diff-") {
        Some(inside) => known(inside).and(known("diff")),
        None => known(language),
    }
}

/// The lines of a piece of code in colour, or `None` for a language Prism doesn't have.
pub fn lines(language: &str, code: &str) -> Option<Vec<Vec<Part>>> {
    lines_until(language, code, None)
}

fn lines_until(language: &str, code: &str, until: Option<Instant>) -> Option<Vec<Vec<Part>>> {
    let bounds = Bounds { depth: 0, until };
    let nodes = tokenize(code, grammar_of(language)?, bounds);
    if bounds.is_late() {
        return None;
    }
    let mut lines = vec![Vec::new()];
    paint(&nodes, "", &mut lines);
    Some(lines)
}

type Known = HashMap<(String, String), Option<Arc<Vec<Vec<Part>>>>>;
static KNOWN: LazyLock<Mutex<Known>> = LazyLock::new(Mutex::default);
static BUSY: AtomicBool = AtomicBool::new(false);
/// Since when, and how long the page has waited for all of its code since.
static WAITED: LazyLock<Mutex<(Instant, Duration)>> =
    LazyLock::new(|| Mutex::new((Instant::now(), Duration::ZERO)));

/// What's left of the patience for this second, however many pieces there are.
fn patience(spent: Duration) -> Duration {
    let mut waited = WAITED.lock().unwrap_or_else(PoisonError::into_inner);
    if waited.0.elapsed() > Duration::from_secs(1) {
        *waited = (Instant::now(), Duration::ZERO);
    }
    waited.1 += spent;
    PATIENCE.saturating_sub(waited.1)
}

/// The same, for a page that's drawn again and again and can't wait: only new
/// code is read, next to the page. `None` also when that takes too long; the
/// colours are there for the next time then.
pub fn quick_lines(language: &str, code: &str) -> Option<Arc<Vec<Vec<Part>>>> {
    let key = (language.to_owned(), code.to_owned());
    let known = || KNOWN.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(found) = known().get(&key) {
        return found.clone();
    }
    // One at a time, so code that takes ages can't keep more than one thread busy.
    if BUSY.swap(true, Ordering::AcqRel) {
        return None;
    }
    let (tell, told) = mpsc::channel();
    let work = move || {
        let made = std::panic::catch_unwind(|| {
            lines_until(&key.0, &key.1, Some(Instant::now() + GIVE_UP))
        });
        let made = made.unwrap_or_default();
        let made = made.map(Arc::new);
        let mut all = KNOWN.lock().unwrap_or_else(PoisonError::into_inner);
        let letters: usize = all.keys().map(|(_, code)| code.len()).sum();
        if all.len() >= KEPT || letters > KEPT_LETTERS {
            all.clear();
        }
        all.insert(key, made.clone());
        drop(all);
        BUSY.store(false, Ordering::Release);
        // Nobody waits anymore when it took too long.
        let _ = tell.send(made);
    };
    let thread = std::thread::Builder::new().stack_size(STACK);
    if thread.spawn(work).is_err() {
        BUSY.store(false, Ordering::Release);
        return None;
    }
    let since = Instant::now();
    let made = told.recv_timeout(patience(Duration::ZERO)).ok().flatten();
    patience(since.elapsed());
    made
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn code_gets_the_websites_colours() {
        let found = lines("js", "let a = 1; // hi\n`x${b}`").expect("a language");
        let part = |look, text: &str| (look, text.to_owned());
        assert_eq!(
            found[0],
            [
                part("keyword", "let"),
                part("", " a "),
                part("operator", "="),
                part("", " "),
                part("number", "1"),
                part("punctuation", ";"),
                part("", " "),
                part("comment", "// hi"),
            ]
        );
        assert_eq!(found[1][0], part("string", "`x"));
        assert!(lines("made-up", "x").is_none());
        assert!(lines("diff-js", "+let a").is_some());
        assert!(lines("diff-made-up", "+let a").is_none());
    }

    #[test]
    fn code_inside_itself_a_thousand_times_is_only_plain() {
        let code = format!("{})", "a(".repeat(2300));
        let read = move || lines("stylus", &code).map(|lines| lines[0].len());
        let thread = std::thread::Builder::new().stack_size(STACK).spawn(read);
        let parts = thread.expect("a thread").join().expect("no crash");
        assert!(parts.is_some_and(|parts| parts > 1));
        let late = Some(Instant::now() - Duration::from_secs(1));
        assert!(lines_until("js", "let a", late).is_none());
    }

    #[test]
    fn code_that_takes_ages_is_given_up() {
        for (language, code) in [("scss", "\"a\"".repeat(300)), ("stylus", "a(".repeat(2300))] {
            let (tell, told) = mpsc::channel();
            let read = move || {
                let until = Instant::now() + Duration::from_millis(100);
                let _ = tell.send(lines_until(language, &code, Some(until)));
            };
            let thread = std::thread::Builder::new().stack_size(STACK).spawn(read);
            assert!(thread.is_ok());
            let made = told.recv_timeout(Duration::from_secs(20));
            assert_eq!(made, Ok(None), "{language}");
        }
    }

    #[test]
    fn every_pattern_can_be_read() {
        let broken: Vec<&str> = LIBRARY
            .grammars
            .iter()
            .flatten()
            .filter(|one| {
                Regex::with_flags(&LIBRARY.sources[one.source], one.flags.as_str()).is_err()
            })
            .map(|one| LIBRARY.sources[one.source].as_str())
            .collect();
        assert_eq!(broken, Vec::<&str>::new());
    }
}
