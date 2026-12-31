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

// The dates a saved forum page prints, read back into instants.
//
//   const book = new DateBook();
//   for every date:  book.note(rawDate, pageAt, topicId, position)
//   then:            book.read(rawDate, pageAt, zone)
//     -> { at, unit: "second" | "minute" | "day" | "month", exact, unsure? } | null
//
// at:     unix seconds; the start of the day or month when that's all there is.
// exact:  the time zone was known. Without one the date is read as UTC.
// unsure: a guess was needed: nothing settled day against month, the year is
//         missing or vague, or the date lies after the page was saved.
//
// The words come from Intl, in the languages below; the tables only hold what
// forum software and its translations write differently.

const LANGUAGES = [
  "en", "de", "fr", "es", "it", "pt", "nl", "pl", "ru", "uk", "cs", "sv", "da", "nb", "fi", "tr", "hu", "ro", "el",
  "sk", "bg", "ca", "sl", "et", "lv", "id",
];

// By month; [0] is nobody's.
const MORE_MONTHS = [
  "", "ian jänner jän", "febr", "mrt mär", "", "", "iun čer čvn", "iul čvc črc", "", "sept setiembre", "okt", "noi νοέμ", "",
];

const MORE_DAYS = { today: 0, astăzi: 0, dziś: 0, idag: 0, igår: 1, вчора: 1, χτες: 1, εχθές: 1, yest: 1 };

const MINUTE = 60;
const HOUR = 3600;
const DAY = 86400;
const MORE_UNITS = {
  sec: 1, secs: 1, min: MINUTE, mins: MINUTE, h: HOUR, hr: HOUR, hrs: HOUR, std: HOUR, d: DAY, w: 7 * DAY, wk: 7 * DAY, wks: 7 * DAY,
};

// Words that take the place of "0 minutes ago".
const NOW = [
  "just now", "a moment ago", "moments ago", "right now", "gerade eben", "soeben", "à l'instant", "ahora mismo", "proprio ora", "agora mesmo",
  "zojuist", "przed chwilą", "только что", "щойно", "právě teď", "před chvílí", "just nu", "lige nu", "akkurat nå", "juuri nyt", "az önce", "şimdi",
  "éppen most", "chiar acum", "μόλις τώρα",
];

// Written without spaces, so these are cut out of the text by hand.
const EAST = {
  ap: { 上午: "am", 凌晨: "am", 早上: "am", 午前: "am", 오전: "am", 下午: "pm", 晚上: "pm", 中午: "pm", 午後: "pm", 오후: "pm" },
  rel: { 今天: 0, 今日: 0, 오늘: 0, 昨天: 1, 昨日: 1, 어제: 1, 前天: 2, 一昨日: 2, 그저께: 2, 그제: 2 },
  unit: {
    秒: 1, 秒钟: 1, 秒鐘: 1, 초: 1, 分: MINUTE, 分钟: MINUTE, 分鐘: MINUTE, 분: MINUTE, 小时: HOUR, 小時: HOUR, 時間: HOUR, 시간: HOUR,
    天: DAY, 日: DAY, 일: DAY, 周: 7 * DAY, 週: 7 * DAY, 週間: 7 * DAY, 주: 7 * DAY,
    月: "month", 个月: "month", 個月: "month", か月: "month", ヶ月: "month", 개월: "month", 年: "year", 년: "year",
  },
  mark: { 年: "y", 년: "y", 月: "m", 월: "m", 日: "d", 일: "d", 号: "d", 號: "d", 時: "h", 时: "h", 点: "h", 點: "h", 시: "h", 分: "min", 분: "min", 秒: "s", 초: "s" },
  ago: { 前: true, 전: true },
  now: { 刚刚: true, 剛剛: true, たった今: true, 방금: true },
};

const AM_PM = { am: "am", pm: "pm", πμ: "am", μμ: "pm", dop: "am", odp: "pm" };
// May stand between a month and its day or year.
const FILLERS = "st nd rd th er e o a η de del di do of the den г р r в roku rok year года году року".split(" ");
// Announce a time written with a dot, as in "klo 22.41".
const DOT_TIME = "klo kl um at alle ore as om godz".split(" ");
// Too common to mean "ago" by themselves; what stays is enough ("siden", "sedan").
const NOT_AGO = new Set("il y a in de for ".split(" "));

const LONGEST = 300;
const OLDEST = Date.UTC(1990, 0, 1) / 1000;

const isDigit = (c) => c >= 48 && c <= 57;
const isEast = (c) => (c >= 0x3040 && c <= 0x30ff) || (c >= 0x3400 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7af);
const isLetter = (c) =>
  (c >= 97 && c <= 122) || (c >= 0xc0 && c !== 0xd7 && c !== 0xf7 && !(c >= 0x2000 && c <= 0x303f) && !(c >= 0xfe00));

const ALIKE = { ı: "i", ł: "l", ø: "o", đ: "d", ς: "σ", "’": "'", "‘": "'", "´": "'", "`": "'" };

/** Small letters, no accents, one kind of dash and quote. */
function fold(text) {
  if (/^[\x20-\x5f\x61-\x7e]*$/.test(text)) return text.toLowerCase();
  return text
    .normalize("NFKC")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\p{M}\p{Cf}]/gu, "")
    .normalize("NFC")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[ıłøđς’‘´`]/g, (c) => ALIKE[c]);
}

// One shape for all three kinds keeps a million reads quick.
const token = (n, len, w, p, gap) => ({ n, len, w, p, gap, about: undefined, time: false });

/** Folded text -> numbers { n, len }, words { w }, signs { p }; gap: a space came before it. */
function tokens(text, east) {
  const out = [];
  let gap = false;
  for (let i = 0; i < text.length; ) {
    const c = text.charCodeAt(i);
    let end = i + 1;
    if (c <= 32 || c === 160) {
      gap = true;
      i++;
      continue;
    }
    if (isDigit(c)) {
      while (isDigit(text.charCodeAt(end))) end++;
      out.push(token(Number(text.slice(i, end)), end - i, undefined, undefined, gap));
    } else if (isEast(c)) {
      for (let size = Math.min(4, text.length - i); size > 1; size--)
        if (east?.has(text.slice(i, i + size))) {
          end = i + size;
          break;
        }
      out.push(token(undefined, undefined, text.slice(i, end), undefined, gap));
    } else if (isLetter(c)) {
      while (isLetter(text.charCodeAt(end)) && !isEast(text.charCodeAt(end))) end++;
      out.push(token(undefined, undefined, text.slice(i, end), undefined, gap));
    } else out.push(token(undefined, undefined, undefined, text[i], gap));
    gap = false;
    i = end;
  }
  return out;
}

const wordsOf = (text) => tokens(fold(text)).filter((t) => t.w).map((t) => t.w);

/** word -> { month, day (of the week), skip, ap, rel, unit, ago, mark, now } */
function buildWords() {
  const words = new Map();
  // The first language to claim a word keeps it.
  const add = (word, what) => word && words.set(word, { ...what, ...words.get(word) });
  const eastern = new Set();
  for (const [kind, list] of Object.entries(EAST))
    for (const [word, value] of Object.entries(list)) {
      add(fold(word), { [kind]: value });
      eastern.add(fold(word));
    }
  "一月 二月 三月 四月 五月 六月 七月 八月 九月 十月 十一月 十二月".split(" ").forEach((word, i) => {
    add(word, { month: i + 1 });
    eastern.add(word);
  });
  for (const word of ["星期", "周", "週", "礼拜", "禮拜"])
    for (const day of "一二三四五六日天") {
      add(word + day, { skip: true });
      eastern.add(word + day);
    }
  "일월화수목금토".split("").forEach((day) => {
    add(`${day}요일`, { skip: true });
    eastern.add(`${day}요일`);
  });
  for (const word of "日月火水木金土") for (const end of ["曜", "曜日"]) {
    add(word + end, { skip: true });
    eastern.add(word + end);
  }

  for (const [word, ap] of Object.entries(AM_PM)) add(word, { ap });
  for (const word of FILLERS) add(word, { skip: true });
  for (const [word, rel] of Object.entries(MORE_DAYS)) add(fold(word), { rel });
  for (const phrase of NOW) add(wordsOf(phrase).join(" "), { now: true });
  for (const [word, unit] of Object.entries(MORE_UNITS)) add(word, { unit });
  MORE_MONTHS.forEach((list, month) => list && list.split(" ").forEach((word) => add(fold(word), { month })));

  const starts = new Map();
  const weekdays = new Map();
  for (const language of LANGUAGES) {
    const names = (options, type, date) =>
      new Intl.DateTimeFormat(language, { ...options, timeZone: "UTC" }).formatToParts(date).filter((p) => p.type === type).map((p) => wordsOf(p.value).join(" "));
    for (let i = 0; i < 12; i++) {
      const date = Date.UTC(2009, i, 7);
      for (const month of ["long", "short"])
        for (const options of [{ month }, { month, day: "numeric" }])
          for (const name of names(options, "month", date)) {
            add(name, { month: i + 1 });
            // Intl only has "of March" for Greek; forums also write "March".
            if (language === "el" && name.endsWith("ου")) add(`${name.slice(0, -1)}σ`, { month: i + 1 });
            // Forums cut names to three letters, whatever the language does.
            const start = name.slice(0, 3);
            if (start.length === 3) starts.set(start, (starts.get(start) ?? i + 1) === i + 1 ? i + 1 : 0);
          }
    }
    for (let day = 0; day < 7; day++)
      for (const weekday of ["long", "short"])
        for (const name of names({ weekday }, "weekday", Date.UTC(2009, 2, 1 + day))) {
          for (const word of name.split(" ")) {
            add(word, { skip: true });
            add(word.slice(0, 3), { skip: true });
          }
          if (weekday === "long") weekdays.set(name, (weekdays.get(name) ?? day) === day ? day : -1);
        }
    const relative = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
    for (const back of [0, 1, 2]) {
      const phrase = relative.format(-back, "day");
      if (!/\d/.test(phrase)) add(wordsOf(phrase).join(" "), { rel: back });
    }
    for (const style of ["long", "short"]) {
      const counted = new Intl.RelativeTimeFormat(language, { style });
      const phrases = Object.entries({ second: 1, minute: MINUTE, hour: HOUR, day: DAY, week: 7 * DAY, month: "month", year: "year" }).flatMap(([unit, value]) =>
        [1, 2, 3, 5, 22].map((n) => ({ value, words: wordsOf(counted.format(-n, unit)) })),
      );
      for (const { value, words: list } of phrases)
        for (const word of list)
          if (phrases.every((phrase) => phrase.words.includes(word))) NOT_AGO.has(word) || add(word, { ago: true });
          else if (word.length > 1) add(word, { unit: value });
    }
  }
  // "il y a 5 minutes": its words are too common, but not side by side.
  add("y a", { ago: true });
  for (const [name, day] of weekdays) if (day >= 0) add(name.split(" ")[0], { day });
  for (const [start, month] of starts) if (month) add(start, { month });
  return { words, eastern };
}

let vocabulary = null;

const isYear = (t) => t?.len === 4 && t.n >= 1970 && t.n < 2100;
const isDay = (t) => t?.len <= 2 && t.n >= 1 && t.n <= 31;

/** The times of day in the tokens: { from, to, h, mi, s, offset }. They are marked, so no date takes them. */
function findTimes(list) {
  const times = [];
  const colon = list.some((t, i) => t.p === ":" && list[i - 1]?.n !== undefined && list[i + 1]?.len === 2);
  const take = (i) => {
    const h = list[i];
    const next = list[i + 1];
    const mi = list[i + 2];
    if (!(h.len <= 2) || !(mi?.len === 2) || mi.n > 59 || !next) return null;
    const mark = next.about?.mark;
    if (next.p === ":" || next.w === "h" || mark === "h") {
      const sec = list[i + 4];
      const more = list[i + 3];
      if (mark === "h" && more?.about?.mark === "min") {
        const s = sec?.len <= 2 && list[i + 5]?.about?.mark === "s" ? sec.n : null;
        return { to: i + (s === null ? 4 : 6), h: h.n, mi: mi.n, s };
      }
      const s = next.p === ":" && more?.p === ":" && sec?.len === 2 && sec.n < 60 ? sec.n : null;
      return { to: i + (s === null ? 3 : 5), h: h.n, mi: mi.n, s };
    }
    if (colon || next.p !== "." || mi.gap || isYear(list[i + 3])) return null;
    if (list[i + 3]?.p === "." && list[i + 4]?.n !== undefined) return null;
    const before = list[i - 1]?.p === "." && list[i - 2]?.w ? list[i - 2] : list[i - 1];
    if (!before || before.p === "," || before.p === "-" || DOT_TIME.includes(before.w) || before.about?.rel !== undefined || before.len === 4)
      return { to: i + 3, h: h.n, mi: mi.n, s: null };
    return null;
  };
  for (let i = 0; i < list.length; i++) {
    if (list[i].n === undefined) continue;
    const time = take(i);
    if (!time || time.h > 23) continue;
    time.from = i;
    let half = list[i - 1]?.about?.ap;
    if (!half) {
      const [a, b, c, d] = [list[time.to], list[time.to + 1], list[time.to + 2], list[time.to + 3]];
      if (a?.about?.ap) {
        half = a.about.ap;
        time.to += b?.p === "." ? 2 : 1;
      } else if (b?.p === "." && AM_PM[a?.w + c?.w]) {
        half = AM_PM[a.w + c.w];
        time.to += d?.p === "." ? 4 : 3;
      }
    }
    if (half === "am" && time.h === 12) time.h = 0;
    if (half === "pm" && time.h < 12) time.h += 12;
    time.half = Boolean(half);
    findOffset(list, time);
    for (let j = i; j < time.to; j++) list[j].time = true;
    times.push(time);
    i = time.to - 1;
  }
  return times;
}

/** "+0100", "+01:00", "GMT", "UTC -5" straight after a time. */
function findOffset(list, time) {
  let i = time.to;
  const named = /^(?:utc|gmt|z)$/.test(list[i]?.w ?? "");
  if (named) i++;
  const [sign, a, b, c] = [list[i], list[i + 1], list[i + 2], list[i + 3]];
  let minutes = null;
  if ((sign?.p === "+" || sign?.p === "-") && a?.n !== undefined) {
    if (a.len === 4 && !a.gap && a.n % 100 < 60) minutes = Math.floor(a.n / 100) * 60 + (a.n % 100);
    else if (a.len <= 2 && (named || !a.gap) && b?.p === ":" && c?.len === 2) minutes = a.n * 60 + c.n;
    else if (a.len <= 2 && named) minutes = a.n * 60;
    if (minutes > 14 * 60) minutes = null;
    if (minutes !== null) {
      time.to = i + (a.len <= 2 && b?.p === ":" ? 4 : 2);
      time.offset = sign.p === "-" ? -minutes : minutes;
      return;
    }
  }
  if (named) {
    time.offset = 0;
    time.to = i;
  }
}

/** The next number beside a month's name, over dots, commas, "de" and weekdays. */
function numberBeside(list, i, step) {
  let quote = false;
  let over = false;
  for (let j = i + step, skipped = 0; skipped < 5; j += step, skipped++) {
    const t = list[j];
    if (!t || t.time) return null;
    if (t.n !== undefined) return list[j - 1]?.p === "#" ? null : { n: t.n, len: t.len, i: j, over, quote: quote || list[j - 1]?.p === "'" };
    if (t.p === "'") quote = true;
    else if (t.p ? !".,-/()".includes(t.p) : !t.about?.skip) return null;
    else if (t.about?.month) over = true;
  }
  return null;
}

/** The date around the month's name at i. "mar" and "paz" are weekdays elsewhere: what looks past another month counts less. */
function aroundMonth(list, i) {
  const m = list[i].about.month;
  const left = numberBeside(list, i, -1);
  const right = numberBeside(list, i, 1);
  const right2 = right && numberBeside(list, right.i, 1);
  const short = (t) => t?.len === 2 && (t.quote || t.n <= 99);
  const date = (d, y, to, score) => ({ kind: "named", d: d.n, m, y: y.n, short: y.len === 2, from: Math.min(i, d.i), to, score: score - (d.over || y.over ? 0.5 : 0) });
  if (isDay(right) && isYear(right2)) return date(right, right2, right2.i, 4);
  if (isYear(left) && isDay(right)) return date(right, left, right.i, 4);
  if (isDay(left) && isYear(right)) return date(left, right, right.i, 4);
  if (isDay(left) && short(right)) return date(left, right, right.i, 3);
  if (isDay(right) && short(right2)) return date(right, right2, right2.i, 3);
  const y = isYear(right) ? right : isYear(left) ? left : right?.quote && short(right) ? right : null;
  if (y) return { kind: "month", m, y: y.n, short: y.len === 2, from: i, to: Math.max(i, y.i), score: 2 };
  const d = isDay(right) ? right : isDay(left) ? left : null;
  return d && { kind: "yearless", d: d.n, m, from: Math.min(i, d.i), to: Math.max(i, d.i), score: 1 };
}

/** 2009年3月7日, 3月7日 */
function aroundMark(list, i) {
  const mark = (j) => (list[j]?.n !== undefined && !list[j].time ? list[j + 1]?.about?.mark : null);
  if (mark(i) !== "m" || !(list[i].n >= 1 && list[i].n <= 12)) return null;
  const m = list[i].n;
  const y = mark(i - 2) === "y" ? list[i - 2] : null;
  const d = mark(i + 2) === "d" && isDay(list[i + 2]) ? list[i + 2] : null;
  const span = { from: y ? i - 2 : i, to: d ? i + 3 : i + 1 };
  if (y && d) return { kind: "named", d: d.n, m, y: y.n, short: y.len === 2, ...span, score: 4 };
  if (y) return { kind: "month", m, y: y.n, short: y.len === 2, ...span, score: 2 };
  return d && { kind: "yearless", d: d.n, m, ...span, score: 1 };
}

/** 03/04/05, 7. 3. 2009, 2009-03-07 */
function numbersAt(list, i, hasTime) {
  const sep = list[i + 1]?.p;
  if (!sep || !"./-".includes(sep)) return null;
  const run = [];
  let j = i;
  for (; list[j]?.n !== undefined && !list[j].time && run.length < 5; j += 2) {
    run.push(list[j]);
    if (list[j + 1]?.p !== sep) break;
  }
  if (list[i - 1]?.p === sep && list[i - 2]?.n !== undefined && !list[i - 2].time) return null;
  const [a, b, c] = run;
  if (run.length === 2 && hasTime && a.len <= 2 && b.len <= 2) return { kind: "numbers", key: "", a: a.n, b: b.n, from: i, to: i + 2, score: 0 };
  if (run.length !== 3 || b.len > 2) return null;
  const shape = isYear(a) && c.len <= 2 ? "Y" : a.len <= 2 && isYear(c) ? "4" : a.len <= 2 && c.len <= 2 ? "2" : null;
  return shape && { kind: "numbers", key: sep + shape, a: a.n, b: b.n, c: c.n, from: i, to: i + 4, score: shape === "2" ? 3 : 4 };
}

/** The words at i, up to three together: "avant-hier", "just now". */
function phraseAt(list, i, words) {
  let phrase = "";
  let best = null;
  for (let j = i, count = 0; count < 3 && list[j]; j++) {
    if (list[j].p === "'" || list[j].p === "-") continue;
    if (!list[j].w) break;
    phrase += (count++ ? " " : "") + list[j].w;
    const about = words.get(phrase);
    if (about && (about.rel !== undefined || about.now || about.ago)) best = { ...about, to: j };
  }
  return best;
}

function findRelative(list, words, time) {
  let ago = false;
  let day = null;
  let relative = null;
  for (let i = 0; i < list.length; i++) {
    if (!list[i].w) continue;
    const about = phraseAt(list, i, words);
    if (about?.now) return { kind: "ago", steps: [], from: i, to: about.to };
    if (about?.ago) ago = true;
    if (about?.rel !== undefined && !relative) relative = { kind: "back", back: about.rel, from: i, to: about.to };
    if (list[i].about?.day !== undefined && !day) day = { kind: "weekday", day: list[i].about.day, from: i, to: i };
  }
  if (ago) {
    const steps = [];
    let alone = null;
    let last = 0;
    list.forEach((t, i) => {
      if (t.about?.unit === undefined || steps.length > 5) return;
      const before = list[i - 1];
      if (before?.n !== undefined && before.n < 10_000) steps.push([before.n, t.about.unit]);
      else alone = [1, t.about.unit];
      last = i;
    });
    // "an hour ago"
    if (!steps.length && alone) steps.push(alone);
    if (steps.length) return { kind: "ago", steps, from: 0, to: last };
  }
  // A year nobody could place: this is a full date we can't read, not "today".
  if (list.some((t) => !t.time && isYear(t))) return null;
  return relative ?? (time && day);
}

/** What a text says, before the page's zone and save time come in. */
function parse(text) {
  vocabulary ??= buildWords();
  const { words, eastern } = vocabulary;
  const list = tokens(fold(text.slice(0, LONGEST)), eastern);
  for (const t of list) if (t.w) t.about = words.get(t.w);
  const times = findTimes(list);
  let best = null;
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (t.time) continue;
    const found = t.about?.month ? aroundMonth(list, i) : t.n === undefined ? null : (aroundMark(list, i) ?? numbersAt(list, i, times.length > 0));
    if (found && found.score > (best?.score ?? -1) && (found.kind !== "numbers" || ordersFor(found.key).some((order) => plausible(found, order)))) best = found;
  }
  if (!best || best.score < 2) {
    const relative = findRelative(list, words, times.length > 0);
    if (relative && (relative.kind === "ago" || !best || best.score < 1)) best = relative;
  }
  if (!best) return null;
  const time = times.find((t) => t.from > best.to) ?? times.findLast((t) => t.to <= best.from) ?? null;
  // "Sat Mar  7 22:41:05 2009"
  if (best.kind === "yearless" && time && isYear(list[time.to])) best = { ...best, kind: "named", y: list[time.to].n };
  return { ...best, time, half: Boolean(time?.half) };
}

const ordersFor = (key) => (key.endsWith("Y") ? ["ymd", "ydm"] : key.endsWith("2") ? ["dmy", "mdy", "ymd"] : ["dmy", "mdy"]);

function plausible(p, order) {
  const { d, m } = arrange(p, order);
  return m >= 1 && m <= 12 && d >= 1 && d <= 31;
}

function arrange(p, order) {
  const parts = [p.a, p.b, p.c];
  return { y: parts[order.indexOf("y")], m: parts[order.indexOf("m")], d: parts[order.indexOf("d")] };
}

/** Midnight of a day as if in UTC, or null when there's no such day. */
function dayNumber(y, m, d) {
  const ms = Date.UTC(y, m - 1, d);
  const date = new Date(ms);
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? ms / 1000 : null;
}

/** 99 -> 1999, 09 -> 2009: the latest one that isn't after the page. */
function fullYear(yy, limit) {
  const now = new Date(limit * 1000).getUTCFullYear();
  return 2000 + yy > now ? 1900 + yy : 2000 + yy;
}

/** The day a numeric date means in one order, or null when that can't be. */
function dayIn(p, order, limit) {
  const { y, m, d } = arrange(p, order);
  const day = dayNumber(p.key.endsWith("2") ? fullYear(y, limit) : y, m, d);
  return day === null || day < OLDEST || day > limit ? null : day;
}

const secondsOf = (time) => (time ? time.h * HOUR + time.mi * MINUTE + (time.s ?? 0) : 0);
const unitOf = (time) => (!time ? "day" : time.s === null ? "minute" : "second");

// Zones: { minutes } or { name }, an IANA name whose summer time Intl knows.
const clocks = new Map();
function clockOf(name) {
  if (!clocks.has(name)) {
    let format = null;
    try {
      format = new Intl.DateTimeFormat("en-US", {
        timeZone: name, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
      });
    } catch {
      // Not a zone this browser knows.
    }
    if (clocks.size > 1000) clocks.clear();
    clocks.set(name, format && { format, days: new Map() });
  }
  return clocks.get(name);
}

function offsetAt(clock, at) {
  const p = {};
  for (const { type, value } of clock.format.formatToParts(at * 1000)) p[type] = Number(value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000 - at;
}

function offsetOnDay(clock, day) {
  if (!clock.days.has(day)) clock.days.set(day, offsetAt(clock, day * DAY));
  return clock.days.get(day);
}

/** Seconds as the zone's wall shows them -> unix seconds. */
function fromLocal(local, zone) {
  if (!zone) return local;
  if (!zone.clock) return local - zone.minutes * 60;
  const day = Math.floor(local / DAY);
  const before = offsetOnDay(zone.clock, day - 1);
  const after = offsetOnDay(zone.clock, day + 2);
  if (before === after || offsetAt(zone.clock, local - before) === before) return local - before;
  return offsetAt(zone.clock, local - after) === after ? local - after : local - before;
}

function toLocal(at, zone) {
  if (!zone) return at;
  return at + (zone.clock ? offsetAt(zone.clock, at) : zone.minutes * 60);
}

function usable(zone) {
  if (Number.isFinite(zone?.minutes)) return { minutes: zone.minutes };
  const clock = typeof zone?.name === "string" ? clockOf(zone.name) : null;
  return clock && { clock };
}

function readUnix(unix) {
  let at = typeof unix === "number" ? unix : typeof unix === "string" && /^\d{9,14}$/.test(unix) ? Number(unix) : 0;
  if (at > 1e11) at /= 1000;
  return at >= OLDEST && at < 1e11 ? { at: Math.floor(at), unit: "second", exact: true } : null;
}

const ISO = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:[.,]\d{1,9})?)?(?:(Z)|([+-])(\d\d):?(\d\d)?)?)?$/i;

function readIso(iso, zone) {
  const m = typeof iso === "string" && iso.length < 60 ? ISO.exec(iso.trim()) : null;
  const day = m && dayNumber(Number(m[1]), Number(m[2]), Number(m[3]));
  if (!m || day === null || day < OLDEST || m[4] > 23 || m[5] > 59 || m[6] > 59) return null;
  const local = day + Number(m[4] ?? 0) * HOUR + Number(m[5] ?? 0) * MINUTE + Number(m[6] ?? 0);
  const own = m[7] ? { minutes: 0 } : m[8] ? { minutes: (m[8] === "-" ? -1 : 1) * (Number(m[9]) * 60 + Number(m[10] ?? 0)) } : null;
  return { at: fromLocal(local, own ?? zone), unit: m[6] ? "second" : m[4] ? "minute" : "day", exact: Boolean(own ?? zone) };
}

const KEPT_TEXTS = 20_000;
const KEPT_STEPS = 300_000;

export class DateBook {
  #parsed = new Map();
  // key ("/4": slashes, year last in four digits) -> { count, bad: { order: dates it can't be } }
  #votes = new Map();
  // topicId -> [{ position, p, limit }], kept only while its key is open.
  #steps = new Map();
  #stepCount = 0;
  #decided = new Map();

  #parse(text) {
    if (typeof text !== "string" || !text) return null;
    // The whole text of a long string would stay in memory as a key.
    const key = text.length > LONGEST ? text.slice(0, LONGEST) : text;
    let found = this.#parsed.get(key);
    if (found === undefined) {
      found = parse(key);
      if (this.#parsed.size >= KEPT_TEXTS) this.#parsed.clear();
      this.#parsed.set(key, found);
    }
    return found;
  }

  #vote(key) {
    let vote = this.#votes.get(key);
    if (!vote) {
      vote = { count: 0, bad: Object.fromEntries(ordersFor(key).map((order) => [order, 0])) };
      this.#votes.set(key, vote);
    }
    return vote;
  }

  /**
   * See every date once before reading any. position: the post's place in the
   * whole topic; topics may come in any order. Leave topicId out for dates
   * that aren't a post's own (joined, edited).
   */
  note(raw, pageAt, topicId, position) {
    const p = this.#parse(raw?.text);
    if (p?.kind !== "numbers") return;
    const vote = this.#vote(p.key);
    const limit = (pageAt ?? Date.now() / 1000) + DAY;
    const orders = Object.keys(vote.bad);
    const cannot = orders.filter((order) => (p.key ? dayIn(p, order, limit) === null : !plausible(p, order)));
    // Impossible every way: says nothing.
    if (cannot.length === orders.length) return;
    vote.count++;
    for (const order of cannot) vote.bad[order]++;
    this.#decided.clear();
    if (topicId === undefined || topicId === null || !p.key || this.#stepCount >= KEPT_STEPS) return;
    if (orders.filter((order) => !vote.bad[order]).length === 1) return;
    let steps = this.#steps.get(topicId);
    if (!steps) this.#steps.set(topicId, (steps = []));
    steps.push({ position: position ?? steps.length, p, limit });
    this.#stepCount++;
  }

  /** "Current time: 03-07-2009, 10:41 PM" on a page whose save time is known settles its format at once. */
  noteClock(text, pageAt) {
    const p = this.#parse(text);
    if (p?.kind !== "numbers" || !p.key || !Number.isFinite(pageAt)) return;
    const orders = ordersFor(p.key);
    const fits = orders.filter((order) => offsetFrom(dayIn(p, order, pageAt + DAY), p.time, pageAt) !== null);
    if (fits.length !== 1) return;
    const vote = this.#vote(p.key);
    for (const order of orders) if (order !== fits[0]) vote.bad[order] = Infinity;
    this.#decided.clear();
  }

  /** How often each topic would run back when read in these orders. */
  #runsBack(key, orders) {
    const runs = Object.fromEntries(orders.map((order) => [order, 0]));
    for (const steps of this.#steps.values()) {
      const own = steps.filter((step) => step.p.key === key).sort((a, b) => a.position - b.position);
      for (const order of orders) {
        let last = null;
        for (const { p, limit, position } of own) {
          const day = dayIn(p, order, limit);
          if (day === null) continue;
          const at = day + secondsOf(p.time);
          // Two saves of one page can show two zones, a day apart at most.
          if (last && position !== last.position && at < last.at - 26 * HOUR) runs[order]++;
          last = { at, position };
        }
      }
    }
    return runs;
  }

  /** { order, sure } for one written format, null when nothing speaks for either. */
  #decide(key) {
    if (this.#decided.has(key)) return this.#decided.get(key);
    const answer = this.#weigh(key) ?? this.#borrow(key);
    this.#decided.set(key, answer);
    return answer;
  }

  #weigh(key) {
    const vote = this.#votes.get(key);
    const orders = ordersFor(key);
    if (key.endsWith("Y") && !(vote?.bad.ymd > vote?.count / 100)) return { order: "ymd", sure: true };
    if (!vote) return null;
    const { count, bad } = vote;
    const clean = orders.filter((order) => !bad[order]);
    if (clean.length === 1) return { order: clean[0], sure: true };
    // One odd date in a hundred (an imported topic, a member's own format) is no vote.
    const open = orders.filter((order) => bad[order] <= count / 100);
    if (open.length === 1) return { order: open[0], sure: true };
    if (!open.length) return { order: orders.toSorted((a, b) => bad[a] - bad[b])[0], sure: false };
    const runs = this.#runsBack(key, open);
    const [first, second] = open.toSorted((a, b) => runs[a] - runs[b]);
    return runs[first] * 10 < runs[second] ? { order: first, sure: true } : null;
  }

  /** What the forum's other formats settled, when they agree. */
  #borrow(key) {
    let order = null;
    for (const other of this.#votes.keys()) {
      if (other === key || other.endsWith("Y")) continue;
      const found = this.#weigh(other);
      if (!found?.sure || found.order === "ymd") continue;
      if (order && order !== found.order) return null;
      order = found.order;
    }
    return order && { order, sure: true };
  }

  #numbers(p, limit) {
    const can = ordersFor(p.key).map((order) => ({ order, day: dayIn(p, order, limit) })).filter(({ day }) => day !== null);
    if (!can.length) return null;
    const decided = this.#decide(p.key);
    if (can.every(({ day }) => day === can[0].day)) return { day: can[0].day, sure: !decided?.sure || can.some(({ order }) => order === decided.order) };
    const fits = can.find(({ order }) => order === decided?.order);
    if (fits) return { day: fits.day, sure: decided.sure };
    // No forum prints the month first with dots; with "am" and "pm" most do.
    const usual = p.half && !p.key.startsWith(".") ? "mdy" : "dmy";
    return { day: (can.find(({ order }) => order === usual) ?? can[0]).day, sure: false };
  }

  read(raw, pageAt, zone) {
    const saved = Number.isFinite(pageAt) ? pageAt : null;
    const pageZone = usable(zone);
    return readUnix(raw?.unix) ?? readIso(raw?.iso, pageZone) ?? this.#readText(raw?.text, saved, pageZone);
  }

  #readText(text, saved, pageZone) {
    const p = this.#parse(text);
    if (!p) return null;
    const zone = p.time?.offset === undefined ? pageZone : { minutes: p.time.offset };
    const exact = Boolean(zone);
    const limit = (saved ?? Date.now() / 1000) + DAY;
    const answer = (local, unit, sure = true) => {
      if (local === null || local < OLDEST) return null;
      const at = fromLocal(local, zone);
      const late = saved !== null && at > saved + (exact ? HOUR : 15 * HOUR);
      return { at, unit, exact, ...((!sure || late) && { unsure: true }) };
    };
    const on = (day, sure) => (day === null ? null : answer(day + secondsOf(p.time), unitOf(p.time), sure));

    if (p.kind === "named") return on(dayNumber(p.short ? fullYear(p.y, limit) : p.y, p.m, p.d));
    if (p.kind === "month") return answer(dayNumber(p.short ? fullYear(p.y, limit) : p.y, p.m, 1), "month");
    if (p.kind === "numbers" && p.key) {
      const found = this.#numbers(p, limit);
      return found && on(found.day, found.sure);
    }
    if (saved === null) return null;
    const now = toLocal(saved, pageZone);
    const today = Math.floor(now / DAY);
    if (p.kind === "ago") {
      const days = p.time && p.steps.reduce((sum, [count, size]) => sum + (size >= DAY ? (count * size) / DAY : NaN), 0);
      return days ? on((today - days) * DAY) : ago(p.steps, saved, pageZone);
    }
    if (p.kind === "back") return on((today - p.back) * DAY);
    // Forums say "Monday" for the last week only, and "Today" for today.
    if (p.kind === "weekday") return on((today - (((today + 4 - p.day + 6) % 7) + 1)) * DAY);
    return this.#yearless(p, now, on);
  }

  /** "March 7": the last one before the page was saved. */
  #yearless(p, now, on) {
    let { m, d } = p;
    let sure = p.time !== null;
    if (p.kind === "numbers") {
      const can = ordersFor("").filter((order) => plausible(p, order));
      const decided = this.#decide("");
      const order = can.includes(decided?.order) ? decided.order : can[0];
      sure = can.length === 1 || p.a === p.b || (order === decided?.order && decided.sure);
      ({ m, d } = arrange(p, order));
    }
    const year = new Date(now * 1000).getUTCFullYear();
    for (let y = year; y > year - 8; y--) {
      const day = dayNumber(y, m, d);
      if (day !== null && day + secondsOf(p.time) <= now + HOUR) return on(day, sure);
    }
    return null;
  }
}

/** Steps back from the save time. Only as fine as the smallest step; hours count as a day. */
function ago(steps, saved, zone) {
  let at = saved;
  let unit = "minute";
  let sure = true;
  for (const [count, size] of steps) {
    if (typeof size === "number") {
      at -= count * size;
      unit = size < HOUR ? "minute" : "day";
      continue;
    }
    const date = new Date(toLocal(at, zone) * 1000);
    const months = date.getUTCFullYear() * 12 + date.getUTCMonth() - count * (size === "year" ? 12 : 1);
    const [y, m] = [Math.floor(months / 12), months % 12];
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    date.setUTCFullYear(y, m, Math.min(date.getUTCDate(), last));
    at = fromLocal(Math.floor(date / 1000), zone);
    unit = "month";
    if (size === "year") sure = false;
  }
  return at < OLDEST || Number.isNaN(at) ? null : { at, unit, exact: true, ...(!sure && { unsure: true }) };
}

// phpBB 3.0 adds "[ DST ]", in the page's language, when an hour more is in force.
const SUMMER = /dst|summer|daylight|sommer|sommar|ete|estate|legale|verano|verao|zomer|letni|letn|лет|літ|kesa|yaz|nyari|vara|θεριν|夏|서머/;
const LETTER_ZONES = {
  EST: -300, EDT: -240, CST: -360, CDT: -300, MST: -420, MDT: -360, PST: -480, PDT: -420, BST: 60, WET: 0, WEST: 60, CET: 60, CEST: 120, MEZ: 60,
  MESZ: 120, EET: 120, EEST: 180, JST: 540, KST: 540, AEST: 600, AEDT: 660, NZST: 720, NZDT: 780,
};

/** The owner names a real zone, and the page's bare "UTC+1" is that zone on the day of the save. */
export const isSameZone = (named, offset, pageAt) =>
  named?.name !== undefined && offset?.minutes !== undefined && Boolean(pageAt) && (toLocal(pageAt, usable(named)) - pageAt) / 60 === offset.minutes;

/** The zone named in "All times are UTC + 1 hour [ DST ]" and its like: { minutes } | { name } | null. */
export function readZone(text) {
  if (typeof text !== "string") return null;
  const line = text.slice(0, 1000).normalize("NFKC").replace(/[\u2010-\u2015\u2212]/g, "-");

  let tries = 0;
  for (const [found] of line.matchAll(/(?<![\w/])[A-Z][A-Za-z]{1,19}\/[A-Za-z_/+-]{2,40}(?: [A-Z][a-z]{1,15}){0,3}/g)) {
    if (++tries > 5) break;
    // phpBB writes "America/New York"; the words after it may be the sentence's.
    for (let words = found.split(" "); words.length; words = words.slice(0, -1)) {
      const name = words.join("_").replace(/[-/]+$/, "");
      if (clockOf(name)) return { name };
    }
  }

  const utc = /(?<![a-z])(?:utc|gmt|wez)(?:\s{0,3}([+-])\s{0,3}(?:(\d\d)(\d\d)|(\d{1,2})(?:([:.,])(\d{1,2}))?)(?!\d))?/i.exec(line);
  if (utc) {
    const [all, sign, hh, mm, h, sep, rest = "0"] = utc;
    const part = mm ?? (sep === ":" || rest === "30" ? rest : sep ? Number(rest.padEnd(2, "0")) * 0.6 : 0);
    let minutes = Number(hh ?? h ?? 0) * 60 + Number(part);
    if (sign === "-") minutes = -minutes;
    const after = line.slice(utc.index + all.length, utc.index + all.length + 80);
    // A sign with something unreadable behind it isn't "UTC".
    if (!sign && /^\s{0,3}[+-]\s{0,3}\d/.test(after)) return null;
    const open = after.indexOf("[");
    if (open >= 0 && !/[.:!]/.test(after.slice(0, open)) && SUMMER.test(fold(after.slice(open)))) minutes += 60;
    return minutes >= -12 * 60 && minutes <= 15 * 60 ? { minutes } : null;
  }

  if (/(?<!\p{L})(?:MSK|МСК)(?!\p{L})/u.test(line)) return { name: "Europe/Moscow" };
  // "L'HEURE EST ACTUELLEMENT": no zone when a word follows.
  const letters = /(?<!\p{L})([A-Z]{3,4})(?=\s{0,3}(?:[^\p{L}\s]|$))/gu;
  for (const [, name] of line.matchAll(letters)) if (Object.hasOwn(LETTER_ZONES, name)) return { minutes: LETTER_ZONES[name] };
  return null;
}

/** Minutes between a clock's day (null: unknown) and time, and the instant it was read; null when no zone fits. */
function offsetFrom(day, time, pageAt) {
  if (day === null || !time) return null;
  const off = (day + secondsOf(time) - pageAt) / 60;
  const near = [Math.round(off / 30) * 30, 345, 525, 765].find((minutes) => Math.abs(minutes - off) <= 6);
  return near === undefined || near < -720 || near > 840 ? null : near + 0;
}

/**
 * The zone behind "The time now is 10:41 PM" on a page saved at pageAt.
 * It's the offset on that day: a forum with summer time is an hour off for
 * half its dates, so a named zone is better when there is one.
 */
export function zoneFromClock(clockText, pageAt) {
  if (typeof clockText !== "string" || !Number.isFinite(pageAt)) return null;
  const p = parse(clockText) ?? timeOnly(clockText);
  if (!p?.time) return null;
  const limit = pageAt + 2 * DAY;
  let minutes;
  if (p.kind === "named") minutes = offsetFrom(dayNumber(p.short ? fullYear(p.y, limit) : p.y, p.m, p.d), p.time, pageAt);
  else if (p.kind === "numbers" && p.key)
    minutes = ordersFor(p.key).map((order) => offsetFrom(dayIn(p, order, limit), p.time, pageAt)).find((found) => found !== null) ?? null;
  else {
    // Only a time: the day that keeps the zone between -10 and +13.
    const today = Math.floor(pageAt / DAY) * DAY;
    minutes = [0, DAY, -DAY].map((step) => offsetFrom(today + step, p.time, pageAt)).find((found) => found !== null && found > -660 && found <= 780) ?? null;
  }
  return minutes === null ? null : { minutes };
}

function timeOnly(text) {
  const list = tokens(fold(text.slice(0, LONGEST)));
  for (const t of list) if (t.w) t.about = vocabulary.words.get(t.w);
  return { kind: "time", time: findTimes(list).at(-1) };
}
