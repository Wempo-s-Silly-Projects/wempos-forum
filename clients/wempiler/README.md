# Wempiler

Turns a screen written in JavaScript and CSS into source code for a native app:
Rust ([GPUI](https://gpui.rs)), Kotlin (Jetpack Compose) or Swift (SwiftUI).
There is no web page and no JavaScript engine in the result, only code you can
read, compile and step through.

It's young. One real screen went through it so far, with everything on it.

```js
// hello.js, with hello.css next to it
import { act, el } from "wempiler";

export function hello({ name, waves }) {
  return el("div", { class: "card" },
    el("p", { text: `hi ${name}! ${waves} waves so far` }),
    el("button", { class: "button", text: "wave", on: { click: () => act.wave(name) } }));
}
```

    pnpm install
    node bin/translate.js hello.js --to rust --out src/screens

A screen is a function: state in, pieces out. The app keeps the state, draws
the pieces and does what `act.wave(...)` asks for.

## What's in here

| folder | what it does |
|---|---|
| `src/` | the translator |
| `runtime/rust`, `runtime/kotlin`, `runtime/swift` | JavaScript's values and rules in each language, no dependencies on a UI |
| `runtime/gpui`, `runtime/compose`, `runtime/swiftui` | draw the pieces with the real native UI |
| `web/dom.js` | runs the same screen in a browser |
| `web/tree.js` | what JavaScript itself makes of a screen; the tests compare with it |
| `tests/` | builds and runs a program in each language and compares every answer |

`runtime/swiftui` has never been compiled: that needs a Mac.

## What it understands

- **JavaScript:** functions and `const`, `if`, `return`, arrow functions,
  `?:`, `&&`, `||`, `??`, `?.`, template strings, `{ a, b }` in a `const` or a
  parameter, `...` in lists and objects, arithmetic and comparing. Methods:
  `map filter find some every slice join includes indexOf concat split trim
  toUpperCase toLowerCase startsWith endsWith padStart`. Also `String`,
  `Number`, `Boolean` and `Math.floor ceil round abs min max`.
- **CSS:** one class per rule, `:root` variables with a dark version, and the
  properties in `src/css.js` (flex rows and columns, sizes in px or rem,
  colors, borders, corners, hard shadows, text, `position: absolute`).

- **Pieces:** `el("img", { src })` asks the app for the picture, `white-space:
  pre-wrap` makes the spans inside one running text with clicks in it,
  `style: { color, background, borderColor, width: "40%" }` is for what only the
  data knows, and `dir: "rtl"` on the outermost piece turns the screen around.

- **Text boxes:** `el("input", { name: "search", value, on: { input: () =>
  act.typed("search"), enter: () => act.search() } })`, and `textarea` for many
  lines, where enter means Ctrl+Enter or ⌘+Enter. Both events get the text as
  their last value. `type: "password"` hides it, `type: "search"` empties it on
  Escape, and `placeholder` and `maxlength` work like on a page. The `name` is
  how the app finds a box again, so it's the only one with that name. With
  `readonly: true` the text can only be selected, and `select` in `on` gets the
  selected part (not on SwiftUI yet).

- **Moving around:** `overflow-y: auto` scrolls and `overflow-x: auto` is a row
  you push along. Give either a `"data-place": "post-12"`, and each place stays
  where the reader left it. `contextmenu` in `on` is the right mouse button, or
  a long press on a phone, and a piece with `"data-at": "mouse"` opens beside
  the mouse then. `"data-enter": "type"` types a text letter by letter and
  `"rise"` brings a sheet up from below; without movement on a device set to
  that.

Everything else is an error with the file and line. It never guesses and never
skips something quietly. There are no loops, classes, `async`, dates, timers
or network calls in a screen: those belong to the app.

## Where it differs from JavaScript, on purpose

- Reading a field of `null` or `undefined` gives `undefined`. JavaScript
  throws; an app shouldn't close because a field is missing.
- Half an emoji (a string cut in the middle of one) shows as `�` in Rust and
  Swift, and `split("")` gives whole characters.
- `Number("0x10")` is not a number.
- A list or object in a `const` at the top is made again each time, so `===`
  between two reads of it is false.

## Tests

    pnpm test

Needs `cargo`, `kotlinc` and `swiftc` for all three languages. One that isn't
installed is reported as skipped.

AGPL-3.0-or-later.
