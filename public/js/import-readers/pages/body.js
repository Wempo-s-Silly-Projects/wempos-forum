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

// The message of a post on a saved page -> forum markup. The page's element
// becomes the small tree every reader uses (../markup.js), whose renderer
// writes the text. Structure first, class names second: themes rename things,
// but a quote stays a box with a name above it.
//
// The shapes come from the templates of phpBB, MyBB, SMF, punBB, FluxBB and
// Phorum (free software), and for vBulletin, XenForo and Invision from the
// pages every visitor gets.
//
// Pages are hostile input: looks ahead are short (`brief`), boxes nest only so
// deep, and no space or line break is ever written more than twice in a row.
import { visibleHtml } from "../html-text.js";
import { renderTree, textOf } from "../markup.js";
import { parseHtml } from "./html-tree.js";

/** Quotes and lists deeper than this just add their words. */
const MAX_BOXES = 20;
const LOOK = 60; // nodes a look ahead may read

const node = (tag, children = [], value = "", attrs = {}) => ({ tag, value, attrs, children });
const isEl = (kid) => typeof kid !== "string";
const words = (...names) => new Set(names.join(" ").split(" "));
const some = (el, re) => el.attrs.class !== undefined && el.classes.some((name) => re.test(name));

const UNREAD = words("script style template title head noembed noframes select textarea input button svg math link meta datalist");
const PARAGRAPHS = words("p h1 h2 h3 h4 h5 h6 ul ol dl table blockquote pre hr");
const LINES = words("div li dt dd tr center section article aside header footer main nav fieldset figure figcaption address form caption legend summary details td th");
const BOLD = words("b strong");
const ITALIC = words("i em");
const STRUCK = words("s strike del");
const BLOCKS = words("QUOTE CODE LIST TABLE HEADING MEDIA");
/** Line breaks the renderer puts around these itself. */
const OWN_BREAKS = { QUOTE: 2, CODE: 2, LIST: 1, TABLE: 1, HEADING: 1, MEDIA: 1 };

/** Zero-width marks and control characters go; the renderer uses one itself. */
const clean = (s) => s.replace(/[\u200b\u2060\ufeff\u00ad]/g, "").replace(/\p{Cc}/gu, (c) => ("\t\n\r".includes(c) ? c : ""));
const oneLine = (s) => clean(s).replace(/\s+/g, " ").trim();

/** An element's words on one line, or null when there are more than `max`. */
function brief(el, max = 200) {
  let out = "";
  let left = LOOK;
  const stack = [el];
  while (stack.length > 0) {
    const kid = stack.pop();
    if (typeof kid === "string") out += kid.length > max * 4 ? "x".repeat(max * 4) : kid;
    else if (kid.name === "br") out += " ";
    else if (kid === el || (!UNREAD.has(kid.name) && kid.name !== "noscript")) for (let i = kid.kids.length - 1; i >= 0 && stack.length < LOOK * 2; i -= 1) stack.push(kid.kids[i]);
    left -= 1;
    if (left < 0 || out.length > max * 8) return null;
  }
  const text = oneLine(out);
  return text.length > max ? null : text;
}

/** The first element inside (or the one itself) that fits, among the first few. */
function near(el, fits, max = LOOK) {
  let left = max;
  if (fits(el)) return el;
  for (const kid of el.walk()) {
    if (fits(kid)) return kid;
    left -= 1;
    if (left <= 0) return null;
  }
  return null;
}

const SEEN = words("img iframe object embed video audio hr");
const isBlank = (kid) => (isEl(kid) ? !SEEN.has(kid.name) && brief(kid, 1) === "" && !near(kid, (el) => SEEN.has(el.name)) : /^[\s\u200b\ufeff]*$/.test(kid));

// ---- addresses ----

const parseUrl = (href, base) => {
  try {
    return new URL(href, base || undefined);
  } catch {
    return null;
  }
};
const TRACKING = /^(?:utm_\w+|fbclid|gclid|phpsessid)$/i;
const SESSION = /^(?:sid|s)$/i;
const PASSES_ON = /redirect|proxy|away|leav|outbound|outgoing|extern|\bout\b|\bgo\b|goto|jump|exit|link-confirmation|\bl\.php|^\/url$|linkfilter/i;
const PASSED_ON = /^(?:url|u|to|link|target|q|goto|dest(?:ination)?|redirect|r|href|image|img)$/i;

function decodeHex(hex) {
  let out = "";
  for (let i = 0; i + 1 < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
  return out;
}

/** The address a redirect page, archive or picture proxy stands for. */
function behind(url) {
  const whole = url.href;
  const archived = /^https?:\/\/web\.archive\.org\/web\/\d+(?:[a-z]{2}_)?\/(.+)$/i.exec(whole);
  if (archived) return /^https?:/i.test(archived[1]) ? archived[1] : `http://${archived[1]}`;
  // anonym.to/?http://..., and others of its kind
  const bare = /^\?(https?(?::|%3a).+)$/i.exec(url.search);
  if (bare) return /^https?%3a/i.test(bare[1]) ? decodeURIComponentSafe(bare[1]) : bare[1] + url.hash;
  // camo: a signature, then the address in hex
  const camo = /\/[0-9a-f]{40}\/((?:[0-9a-f]{2}){8,})$/i.exec(url.pathname);
  if (camo) return decodeHex(camo[1]);
  if (!PASSES_ON.test(url.pathname) && !/^(?:redirect|go|out|anonym)\w*\./i.test(url.hostname)) return null;
  for (const [name, value] of url.searchParams) {
    if (!PASSED_ON.test(name)) continue;
    const target = /^\/\//.test(value) ? `http:${value}` : value;
    if (/^https?:\/\/./i.test(target) && parseUrl(target)?.host !== url.host) return target;
  }
  return null;
}

function decodeURIComponentSafe(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function withoutSession(url) {
  const kept = url.search.slice(1).split(/([&;])/).reduce((parts, piece, i, all) => {
    if (i % 2 === 1) return parts;
    const [name, value = ""] = piece.split("=");
    const gone = piece === "" || TRACKING.test(name) || (SESSION.test(name) && (value === "" || /^[0-9a-f]{32}$/i.test(value)));
    return gone ? parts : `${parts}${parts === "" ? "" : all[i - 1]}${piece}`;
  }, "");
  const path = url.pathname.replace(/;jsessionid=[^/;]*/i, "");
  return `${url.origin}${path}${kept === "" ? "" : `?${kept}`}${url.hash}`;
}

/** An address in full, unwrapped and without the visitor's session, or "". */
function cleanUrl(href, base) {
  let url = parseUrl(clean(href).trim(), base);
  for (let i = 0; url && i < 4; i += 1) {
    const next = parseUrl(behind(url) ?? "");
    if (!next) break;
    url = next;
  }
  if (!url || !/^https?:$/.test(url.protocol)) return "";
  // A name or password in the address is nobody's business.
  url.username = "";
  url.password = "";
  return url.search === "" && !url.pathname.includes(";") ? url.href : withoutSession(url);
}

const schemeless = (s) => s.replace(/^https?:\/\//i, "").replace(/\/$/, "");

/** Is this link text the address itself, perhaps cut short by the forum? */
function isItsAddress(text, url, typed) {
  if (/\s/.test(text.replace(/ ?(?:\.{3}|…) ?/, ""))) return false;
  return [url, typed].some((full) => {
    const [address, shown] = [schemeless(full), schemeless(text)];
    if (address === shown || schemeless(decodeURIComponentSafe(full)) === shown) return true;
    const cut = /^(.*?) ?(?:\.{3}|…) ?(.*)$/.exec(shown);
    return cut !== null && cut[1].length >= 6 && address.startsWith(cut[1]) && address.endsWith(cut[2]);
  });
}

// ---- who said it ----

const SAID = "wrote|said|writes|says|posted|schrieb|schreibt|sagte|meinte|hat geschrieben|escribió|escribio|dijo|ha scritto|scrisse|ha detto|a écrit|a ecrit|a dit|schreef|zei|skrev|sagde|sade|sa|napisał\\(a\\)|napisała?|pisze|napsala?|napsal\\(a\\)|írta|escreveu|disse|kirjoitti|a scris|scrie|(?:на)?писала?|(?:на)?писал\\(а\\)|сказала?|пише|yazdı|demiş ki|έγραψε|さんが書きました|さんは書きました|写道|寫道";
const SAID_LAST = new RegExp(`^(.+?),?\\s*(?:${SAID})\\s*[:：]?$`, "iu");
const SAID_WHEN = new RegExp(`^(.+?)\\s+(?:${SAID})\\s+(?=.*\\d).*$`, "iu");
const QUOTED_FROM = /^(?:originally (?:posted|written) by|quote from|zitat von|ursprünglich (?:geschrieben|gepostet) von|citation de|posté par|envoyé par|cita de|iniciado por|publicado por|escrito (?:originalmente )?por|mensaje original de|origina(?:lmente|riamente) (?:inviato|scritto) da|citazione da|citaat van|oorspronkelijk geplaatst door|citat (?:från|fra)|ursprungligen postat av|cytat od|originalmente postado por|citação de|сообщение от|цитата (?:от|из)|alıntı sahibi|alkuperäinen kirjoittaja)\s*:?\s+(.+)$/iu;
const BEFORE_DATE = /,?\s+(on|am|le|el|em|op|il|den|dnia|от|в|på|pe|dne)\s+|,?\s+(?:at|um|a|à|@|-)\s+|,\s+/giu;
/** A time, 1-2-2010, or a year with another number: "Moon 2000" is a name. */
const IS_DATE = /\d{1,2}[:.h]\d{2}|\d[./-]\d|\b(?:19|20)\d\d\b.*\d|\d.*\b(?:19|20)\d\d\b/;

/** "Mira on January 03, 2009, 10:00:00 am" -> "Mira" */
function withoutDate(s) {
  let name = s;
  for (let i = 0; i < 6; i += 1) {
    const isDate = i === 0 ? IS_DATE : /\d/;
    const cut = [...name.matchAll(BEFORE_DATE)].filter((m) => m.index > 0 && isDate.test(name.slice(m.index + m[0].length))).at(-1);
    if (!cut) break;
    name = name.slice(0, cut.index);
    if (cut[1]) break; // "on": the date starts here
  }
  return name.replace(/[,\s]+$/, "");
}

/** The name in "Mira wrote:", "Zitat von: Mira am ...", "QUOTE (Mira @ ...)".
 *  `sure`: this line is a quote's label, so its last word is a verb even in a
 *  language that isn't listed. */
function whoSaid(line, sure) {
  const text = line.replace(/^\([^()]*\d[^()]*\)\s*/, "").replace(/[\s↑»«]+$/, "");
  const from = QUOTED_FROM.exec(text);
  if (from) return withoutDate(from[1].replace(/:$/, ""));
  const said = SAID_LAST.exec(text) ?? SAID_WHEN.exec(text);
  if (said) return withoutDate(said[1]);
  const invision = /^[^()\s:]{2,20}(?: [^()\s:]{1,20})? ?\((.+)\)\s*:?$/.exec(text);
  if (invision) return withoutDate(invision[1].replace(/\s*@ [^@]*$/, ""));
  if (!sure) return "";
  const labelled = /^[^:]{2,40}:\s+(\S.*)$/.exec(text);
  if (labelled) return withoutDate(labelled[1].replace(/:$/, ""));
  return /^(\S.*)\s+[^\s:]+\s?:$/.exec(text)?.[1] ?? "";
}

const POST_LINK = [
  /[?&;](?:p|pid|msg|comment|findpost)=(\d{2,}|[1-9])(?=$|[&;#])/, /#(?:p|post-?|pid|msg-?|entry|comment-|findcomment-)(\d+)$/i,
  /\.msg(\d+)/, /findpost__p__(\d+)/, /\/goto\/post\?id=(\d+)/, /\/posts\/(\d+)/,
];

function postIdIn(href) {
  // Invision's findpost=1&pid=12: the last one that fits says more.
  const pid = /[?&;]pid=(\d+)/.exec(href);
  if (pid) return pid[1];
  for (const re of POST_LINK) {
    const id = re.exec(href)?.[1];
    if (id) return id;
  }
  return undefined;
}

const NO_NAME = /date|time|responsive-hide|snapback|quick_jump|AttributionLink|avatar/i;

/** { author, postId } from the elements that label a quote. */
function readLabel(kids, sure) {
  let line = "";
  let strong = "";
  let member = "";
  let postId;
  let left = 200;
  const visit = (el) => {
    for (const kid of el.kids) {
      left -= 1;
      if (left < 0) return;
      if (typeof kid === "string") line += kid.slice(0, 300);
      else if (kid.name === "br") line += " ";
      else if (!UNREAD.has(kid.name) && kid.name !== "img") {
        const href = kid.attr("href");
        postId ??= postIdIn(href) ?? (/^\d+$/.test(kid.attr("data-post-id")) ? kid.attr("data-post-id") : undefined);
        if (some(kid, NO_NAME) || kid.name === "time") continue;
        const own = brief(kid, 100);
        if (own && BOLD.has(kid.name)) strong ||= own;
        if (own && href && postIdIn(href) === undefined && !some(kid, /jump|source/i)) member ||= own;
        // MyBB: the date sits in a bare span in front of the name.
        if (own && kid.name === "span" && /^\([^()]*\d[^()]*\)$/.test(own)) continue;
        visit(kid);
      }
    }
  };
  visit({ kids });
  line = oneLine(line).slice(0, 300);
  strong = oneLine(strong);
  const partOfLine = (name) => name !== "" && name.length < line.length && whoSaid(name, false) === "" && !/:$/.test(name);
  const labelled = /^\s*(?:quote|zitat|citat\w*|citation|cita)\s*:?$/i;
  const name = [member, strong].find((own) => partOfLine(own) && !labelled.test(own) && !/^[^()]*\(.+@.+\)$/.test(line)) ?? "";
  const author = /^[\p{L} ]{2,20}\s*\(.+\)$/u.test(line) && name === strong && strong === strong.toUpperCase() ? whoSaid(line, sure) : name || whoSaid(line, sure);
  return { author, postId, line };
}

/** What the software itself wrote on the box. */
function readBoxAttributes(el) {
  const author = ["data-ipsquote-username", "data-author", "data-quote", "data-cite", "data-username"].map((name) => el.attr(name)).find((name) => name.trim() !== "") ?? "";
  const postId = [el.attr("data-ipsquote-contentcommentid"), el.attr("data-cid"), el.attr("data-post-id"), el.attr("data-postid"), /^post:\s*(\d+)/.exec(el.attr("data-source"))?.[1] ?? ""]
    .find((id) => /^\d+$/.test(id)) ?? postIdIn(el.name === "blockquote" ? el.attr("cite") : "");
  return { author: oneLine(author), postId };
}

// ---- which box is what ----

const QUOTE_GONE = "[quote removed]";
const QUOTE_HEAD = /quote[-_]?(?:head|top|title|author|name|info|meta|caption)|^(?:topslice_quote|citation|attribution|bbcode_postedby|bbCodeBlock-title|ipsQuote_citation|quote_?by)$/i;
const NO_QUOTE_BOX = /head|top|title|foot|bottom|expand|link|jump|button|btn|icon|img|image|author|name|info|meta|symbol|cit|reply|multi|quick|toggle|select/i;
const BOX_TAGS = words("div aside td section fieldset article");
const isQuoteHead = (el) => isEl(el) && (el.name === "cite" || el.name === "legend" || some(el, QUOTE_HEAD));

const isQuoteBox = (el, ctx) => (el.name === "blockquote"
  ? !some(el, /^twitter-|^instagram-/) && !(/^vb/i.test(ctx.engine) && el.attrs.class === undefined)
  : BOX_TAGS.has(el.name) && (el.attrs["data-ipsquote"] !== undefined || el.attrs["data-quote"] !== undefined || el.id === "QUOTE"
    || some(el, /quote$|^quote|quote_container|blockquote|^zitat/i) && el.classes.some((name) => /quote|zitat/i.test(name) && !NO_QUOTE_BOX.test(name))));

const CODE_HEAD = /^(?:codeheader|codetop|codehead(?:er)?|code-?_?title|bbcode_description|codeoperation)$/i;
const CODE_BOX = /^(?:codebox|codeblock|phpcodeblock|codemain|code|code[-_](?:box|block|container|wrapper)|bbc_code|bbcode_code|bbCodeCode|bbCodePHP|bbCodeHTML|bbCodeBlock--code|phpcode|htmlcode|syntaxhighlighter|geshi|dp-highlighter|ipsCode|ipsCode_\w+)$/;
const MAYBE_CODE = /^(?:highlight|highlighter|hljs|codehilite|rouge|chroma|bbcode_container|bbCodeBlock)$/i;
const isCodeEl = (el) => el.name === "pre" || el.name === "code";
const CODE_TAGS = words("div table dl td figure section fieldset");

function isCodeBox(el) {
  if (el.name === "pre") return true;
  if (el.name === "code") return some(el, CODE_BOX) || near(el, (kid) => kid.name === "br" || kid.name === "li") !== null || el.kids.some((kid) => !isEl(kid) && kid.trim().includes("\n"));
  if (!CODE_TAGS.has(el.name)) return false;
  if (el.id === "CODE" || some(el, CODE_BOX)) return true;
  // vBulletin 3's PHP box: only a <code> in it, never wrapped.
  if (el.name === "div" && el.attr("dir") === "ltr" && onlyKid(el)?.name === "code") return true;
  return some(el, MAYBE_CODE) && !some(el, /quote|spoiler/i) && near(el, isCodeEl) !== null && !near(el, (kid) => kid.name === "blockquote" || some(kid, /quote|spoiler/i));
}

const SPOILER_PART = /spoil.*(?:title|head|top|button|btn|toggle|label|link|show|hide)|^sp-head$/i;
const isSpoilerBox = (el) => el.name === "details" || some(el, /^sp-wrap$|^spoil|[-_]spoil(?:er)?s?(?:$|[-_])|spoiler(?:Container)?$|InlineSpoiler|SpoilerTarget/i) && !some(el, SPOILER_PART);
const isToggle = (el) => el.name === "button" || el.name === "summary" || (el.name === "input" && /^(?:button|checkbox|submit)$/i.test(el.attr("type"))) || (el.name === "label" && el.attr("for") !== "")
  || el.attrs.onclick !== undefined || el.attrs["data-toggle"] !== undefined || (el.name === "a" && /^(?:javascript:|#.)/i.test(el.attr("href")));

/** "Spoiler", "Show" and the like say nothing; "Spoiler: chapter 4" does. */
function spoilerTitle(el) {
  const title = brief(el, 150) ?? "";
  const own = /^spoiler\w*\s*[:(-]\s*(.*?)\)?$/i.exec(title)?.[1] ?? title;
  return /^(?:show|hide|reveal|open|click|toggle|zeigen|anzeigen|afficher|mostrar|\+|\[)|sp[oó]i+l|спойлер/i.test(own) ? "" : own;
}

/** Hidden by its own attributes, with the rules the backup readers use. */
function isHidden(el) {
  const { style = "", class: names = "" } = el.attrs;
  if (el.attrs.hidden !== undefined) return true;
  if (!/hid|none|invis|transp|opacity|font-size|collapse|-\d{3}|rect|0/i.test(style) && !/hid|none|invis/i.test(names)) return false;
  const escape = (s) => s.replace(/[&"<>]/g, (c) => `&#${c.charCodeAt(0)};`);
  return visibleHtml(`<i style="${escape(style)}" class="${escape(names)}">x</i>`).hidden.length > 0;
}

const SAME_COLOUR = /(?:^|;)\s*color:\s*([^;]+?)\s*(?:;|$)/i;
const isBlackedOut = (el) => {
  const style = el.attr("style");
  if (!/background/i.test(style)) return false;
  const colour = SAME_COLOUR.exec(style)?.[1]?.toLowerCase();
  return colour !== undefined && /background(?:-color)?:\s*([^;]+?)\s*(?:;|$)/i.exec(style)?.[1]?.toLowerCase() === colour;
};

// "You must log in to see this": the words, and something that shows the
// forum wrote them and not the poster.
const HIDE_BOX = /^(?:bbCodeHide\w*|messageHide\w*(?:-.*)?|hide-?_?(?:box|content|main|tag|bbcode|top|note)|hidden-?_?(?:box|content|text|link)|hidebbcode|mycode_hide|bbcode_hide|showthread_hide|guest-?_?(?:hide|only|notice))$/i;
const PASS = "log(?:ged)?[ -]?in|sign(?:ed)?[ -]?in|regist|zalog|rejestr|reply|members? only|einlog|eingelogg|anmeld|antwort|connect|inscri|répond|iniciar sesi|responder|cadastr|acced|rispond|inlog|reage|войти|войд|регистр|ответ|giriş|üye|kayıt|κάντε|войти";
const LOOKING = "\\b(?:see|view|read|access|download|sehen|lesen|anzuzeigen|voir|lire|ver|leer|vedere|leggere|visualizza\\w*|zien|lezen|bekijken|zobacz\\w*|widzie\\w*)\\b|просм|видеть|увид|скрыт|görü|görmek";
const NOTICE = new RegExp(`(?:${PASS}).{0,90}(?:${LOOKING})|(?:${LOOKING}).{0,90}(?:${PASS})`, "iu");
const LOGIN_LINK = /login|register|signup|mode=(?:login|register)|action=(?:login|register)|act=(?:login|reg)/i;
const isAtHome = (href, base) => !/^(?:https?:)?\/\//i.test(href) || parseUrl(href, base)?.host === parseUrl(base)?.host;
const NOTICE_TAGS = words("div span p b strong i em font a table fieldset center blockquote");

function isNotice(el, base) {
  if (!NOTICE_TAGS.has(el.name)) return false;
  const text = brief(el);
  if (!text || !NOTICE.test(text)) return false;
  // The smallest element that says it: what stands around it may be the post.
  if (el.elements.slice(0, LOOK).some((kid) => NOTICE.test(brief(kid) ?? ""))) return false;
  return /^[[{*<]/.test(text) || some(el, /hid|login|guest|regist|lock|notice|warn|error|alert/i)
    || near(el, (kid) => kid.name === "a" && LOGIN_LINK.test(kid.attr("href")) && isAtHome(kid.attr("href"), base)) !== null;
}

// ---- the page's own words around and inside a message ----

const FURNITURE = /^(?:sr-only|visually-?hidden|screen-?reader(?:-text)?|u-srOnly|quoteExpand|bbCodeBlock-expandLink|quotefooter|snapback|quick_jump|signature|post_?edit(?:ed)?|edited_?post|edited-?by|last-?edit(?:ed)?|message-lastEdit|editDate|modified)$/i;
const BUTTON_LINK = /[?&;](?:do=newreply|mode=quote|mode=reply|action=quotefast)|\bdo=reputation/i;
const SMALL = /^(?:gensmall|smallfont|smalltext|small|edit|editnote)$/i;
const EDITED = /last edited|edited by|has been edited|zuletzt (?:geändert|bearbeitet)|bearbeitet von|modifié (?:par|en dernier)|édité par|editado|última edición|modificato|gewijzigd|bewerkt door|отредактировано|редактировалось|edytowan|senast (?:redigerad|ändrad)|muokattu|düzenle/i;

function isFurniture(el, ctx) {
  if (UNREAD.has(el.name) || some(el, FURNITURE) || some(el, CODE_HEAD)) return true;
  if (/^phpbb/i.test(ctx.engine) && el.hasClass("notice")) return true;
  if (el.name === "a" && BUTTON_LINK.test(el.attr("href"))) return true;
  if (el.name !== "em" && el.name !== "small" && !some(el, SMALL)) return false;
  const text = brief(el);
  return Boolean(text) && EDITED.test(text) && /\d/.test(text);
}

// ---- code ----

const LINE_NUMBERS = /^(?:gutter|line-?_?numbers?(?:-rows)?|linenos?|lineno|lnt?|hljs-ln-n(?:umbers)?|rouge-gutter)$/i;
const isPre = (el) => el.name === "pre" || /white-space:\s*pre/i.test(el.attr("style"));

/** Is this only "1 2 3 4"? */
function isCounting(el) {
  const text = el.lines.trim();
  return /^1(?:\s+\d+)*$/.test(text) && text.split(/\s+/).every((n, i) => Number(n) === i + 1);
}

function codeText(box) {
  const cores = box.name === "pre" ? [box] : box.all("pre");
  const real = cores.length > 1 ? cores.filter((el) => !isCounting(el)) : cores;
  let core = real.length === 1 ? real[0] : box;
  if (real.length === 0) core = box.first((el) => el.name === "td" && el.hasClass("code")) ?? (box.name === "code" ? box : (isSole(box.first("code"), box) ?? box));
  const inPre = core.closest(isPre);
  let out = "";
  let last = "\n"; // asking `out` how it ends would copy it every time
  const add = (s) => { if (s !== "") { out += s; last = s.at(-1); } };
  const line = () => { if (last !== "\n") add("\n"); };
  const visit = (el, pre) => {
    let afterBreak = false;
    for (const kid of el.kids) {
      if (!isEl(kid)) {
        const typed = clean(kid).replace(/\r\n?/g, "\n");
        const text = pre ? typed : typed.replace(/[ \t\n]+/g, (gap, at) => ((at === 0 && (afterBreak || last === "\n")) || gap.includes("\n") ? "" : " "));
        add(text.replaceAll("\u00a0", " "));
        if (text !== "") afterBreak = false;
      } else if (kid.name === "br") {
        add("\n");
        afterBreak = true;
      } else if (!UNREAD.has(kid.name) && kid.name !== "noscript" && !some(kid, LINE_NUMBERS) && !some(kid, CODE_HEAD) && kid.name !== "dt" && kid.name !== "legend" && !(kid.name === "td" && isCounting(kid))) {
        const block = LINES.has(kid.name) || PARAGRAPHS.has(kid.name) || some(kid, /^line$/);
        const from = out.length;
        if (block && kid.name !== "td") line();
        visit(kid, pre || isPre(kid));
        // An empty line of its own is a line of the code.
        if (block && kid.name !== "td") { if (out.length === from && kid.elements.length === 0) add("\n"); else line(); }
      }
    }
  };
  // Lines in a bare <code>, with no <br> to say so: a style sheet kept them apart.
  const code = core.name === "code" ? core : core.first("code");
  const isRaw = code !== null && !core.first("br") && code.kids.some((kid) => !isEl(kid) && /\S[ \t]*\r?\n\s*\S/.test(kid));
  visit(core, isRaw || (inPre !== null && (inPre === core || box.contains(inPre) || inPre.contains(core))));
  const lang = near(box, (el) => langOf(el) !== "");
  return { text: out.replace(/^(?:[ \t]*\n)+/, "").trimEnd(), lang: lang ? langOf(lang) : "" };
}

/** The one <code> of a box, not the first of many. */
const isSole = (el, box) => (el && !box.first((other) => other.name === "code" && !el.contains(other)) ? el : null);
const langOf = (el) => (/(?:^|\s)(?:language|lang)-([\w+-]+)/.exec(el.attr("class"))?.[1] ?? /^[\w+-]+$/.exec(el.attr("data-lang"))?.[0] ?? "").toLowerCase();

// ---- pictures, smilies, players ----

const SMILIE_CLASS = /smil(?:ie|ey|e)|emoticon|emoji/i;
const SMILIE_PATH = /(?:smil(?:ie|ey|e)s?|emoticons?|emojis?|twemoji)\//i;
const looksTyped = (s) => s !== "" && s.length <= 30 && !/\s/.test(s) && /[^\p{L}\p{N}_.-]/u.test(s) && !/^\[.*\]$|\.\w{3,4}$/.test(s);
const isEmoji = (s) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(s) && s.length <= 30;

/** What the poster typed for this little picture, or null when it is a real one. */
function smilieText(el) {
  const [alt, title, short, src] = ["alt", "title", "data-shortname", "src"].map((name) => clean(el.attr(name)).trim());
  const file = (el.attr("data-src") || src).split(/[?#]/)[0];
  const isOne = some(el, SMILIE_CLASS) || el.attrs["data-emoticon"] !== undefined || short !== "" || SMILIE_PATH.test(file) || (looksTyped(alt) && alt.length <= 6);
  if (!isOne) return null;
  if (isEmoji(alt)) return alt;
  const codes = /\/([0-9a-f]{4,6}(?:[-_][0-9a-f]{2,6})*)\.\w+$/i.exec(file)?.[1].split(/[-_]/).map((hex) => parseInt(hex, 16));
  if (codes?.every((code) => code >= 0x23 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)) && isEmoji(String.fromCodePoint(...codes))) return String.fromCodePoint(...codes);
  const last = title.split(/\s{2,}/).at(-1);
  const typed = [alt, short, title, last].find(looksTyped);
  if (typed) return typed;
  const name = /([^/]+)\.\w+$/.exec(file)?.[1].replace(/^icon_(?:e_)?/, "") ?? "";
  const known = /^data:|^(?:clear|blank|spacer|pixel|transparent)$/i;
  return name === "" || known.test(src) || known.test(name) ? alt || title : `:${decodeURIComponentSafe(name).replace(/[\s:]+/g, "_")}:`;
}

const EMPTY_PICTURE = /^data:|(?:^|\/)(?:clear|blank|spacer|pixel|transparent|lazy|1x1|loading)\w*\.(?:gif|png|svg)/i;

/** A picture's address: the one the page would load late comes first. */
function pictureUrl(el, ctx) {
  for (const name of ["data-url", "data-src", "data-original", "data-lazy-src", "data-lazy", "data-full-url", "src"]) {
    const typed = el.attr(name).trim();
    if (typed === "" || EMPTY_PICTURE.test(typed)) continue;
    return cleanUrl(typed, ctx.base) || typed;
  }
  return "";
}

const PLAYER_TAGS = words("iframe embed object video audio lite-youtube lite-vimeo");
const PLAYER_BOX = /^(?:bbMediaWrapper|youtube-player|lite-youtube|yt-lite|fb-(?:post|video))$/;
const AD_HOST = /doubleclick|googlesyndication|adservice|amazon-adsystem|taboola|outbrain/i;
const isPlayer = (el) => PLAYER_TAGS.has(el.name) || el.attrs["data-s9e-mediaembed"] !== undefined || el.attrs["data-media-site-id"] !== undefined || some(el, PLAYER_BOX);
const WATCH = [
  [/^https?:\/\/(?:www\.|m\.)?youtube(?:-nocookie)?\.com\/(?:embed|v|shorts)\/([\w-]{6,})/i, "https://www.youtube.com/watch?v="],
  [/^https?:\/\/player\.vimeo\.com\/video\/(\d+)/i, "https://vimeo.com/"],
  [/^https?:\/\/vimeo\.com\/moogaloop\.swf\?.*clip_id=(\d+)/i, "https://vimeo.com/"],
  [/^https?:\/\/(?:www\.)?dailymotion\.com\/(?:embed\/video|swf(?:\/video)?)\/(\w+)/i, "https://www.dailymotion.com/video/"],
  [/^https?:\/\/s9e\.github\.io\/iframe\/2\/twitter\.min\.html#(\d+)/i, "https://twitter.com/i/status/"],
];

/** The page a player plays from, "" when it doesn't say, null for an ad. */
function playerUrl(el, ctx) {
  const id = [el.attr("data-media-key"), el.attr("videoid"), el.attr("data-id"), el.attr("data-youtube-id")].find((value) => /^[\w-]{6,}$/.test(value));
  const site = el.attr("data-media-site-id") || (/vimeo/i.test(`${el.name} ${el.attr("class")}`) ? "vimeo" : /youtube|yt-/i.test(`${el.name} ${el.attr("class")}`) ? "youtube" : "");
  if (id && site === "youtube") return WATCH[0][1] + id;
  if (id && site === "vimeo") return WATCH[1][1] + id;
  const addresses = (one) => [...["data-src", "data-lazy-src", "data-litespeed-src", "src", "data", "data-href"].map((name) => one.attr(name)), one.name === "param" && /^(?:movie|src)$/i.test(one.attr("name")) ? one.attr("value") : ""];
  let left = LOOK;
  for (const one of [el, ...el.walk()]) {
    left -= 1;
    if (left < 0) break;
    for (const address of addresses(one)) {
      const url = address === "" || /^(?:about|data|javascript):/i.test(address) || !(PLAYER_TAGS.has(one.name) || PLAYER_TAGS.has(one.up?.name) || address === one.attr("data-href")) ? "" : cleanUrl(address, ctx.base);
      if (url === "") continue;
      if (AD_HOST.test(url)) return null;
      const known = WATCH.map(([re, page]) => [re.exec(url)?.[1], page]).find(([found]) => found);
      return known ? known[1] + known[0] : url;
    }
  }
  return "";
}

// ---- writing the tree ----

const MARKS = ["B", "I", "S"];
const withMark = (marks, mark) => (marks.includes(mark) ? marks : marks + mark);

/** Pieces of one line -> nodes. The forum can't read "***": an italic that
 *  ends where its bold ends stays bold only. */
function grouped(pieces, marks) {
  const [mark, ...rest] = marks;
  if (mark === undefined) return pieces.map(({ item }) => item);
  const out = [];
  for (let i = 0; i < pieces.length;) {
    const on = pieces[i].marks.includes(mark);
    let end = i + 1;
    while (end < pieces.length && pieces[end].marks.includes(mark) === on) end += 1;
    const run = pieces.slice(i, end);
    if (on && mark === "B") {
      const last = run.at(-1);
      run[run.length - 1] = { ...last, marks: last.marks.replace("I", "") };
    }
    const inside = grouped(run, rest);
    if (on) out.push(node(mark, inside));
    else for (const one of inside) out.push(one);
    i = end;
  }
  return out;
}

/** Collects lines and blocks; never two spaces or three line breaks in a row. */
class Page {
  nodes = [];
  line = [];
  gap = 0;
  given = 0;
  /** The line's last letter: asking a long string for it copies it whole. */
  tail = " ";

  /** The line breaks still missing before what comes next. */
  breaks(own = 0) {
    const missing = this.nodes.length > 0 ? this.gap - this.given - own : 0;
    if (missing > 0) this.nodes.push("\n".repeat(missing));
    this.gap = 0;
    this.given = 0;
  }

  text(typed, marks) {
    const last = this.line.at(-1);
    let text = clean(typed).replace(/\s+/g, " ");
    if (this.tail === " " && text.startsWith(" ")) text = text.slice(1);
    if (text === "") return;
    this.tail = text.at(-1);
    if (last && typeof last.item === "string" && last.marks === marks) last.item += text;
    else this.line.push({ item: text, marks });
  }

  put(item, marks) {
    this.line.push({ item, marks });
    this.tail = "";
  }

  /** A bare address: it needs air, or it grows into its neighbours. */
  address(item, marks) {
    if (!" ([".includes(this.tail) || this.tail === "") this.text(" ", marks);
    this.put(item, marks);
    this.airy = true;
  }

  flush() {
    this.tail = " ";
    const last = this.line.at(-1);
    if (last && typeof last.item === "string") {
      last.item = last.item.trimEnd();
      if (last.item === "") { this.line.pop(); this.flush(); return; }
    }
    if (this.line.length === 0) return;
    this.breaks();
    for (const one of grouped(this.line, MARKS)) this.nodes.push(one);
    this.line = [];
  }

  newLine() { this.flush(); this.gap = Math.min(2, this.gap + 1); }
  apart(lines) { this.flush(); this.gap = Math.max(this.gap, lines); }

  block(item) {
    this.apart(1);
    this.breaks(OWN_BREAKS[item.tag] ?? 0);
    this.nodes.push(item);
    this.given = OWN_BREAKS[item.tag] ?? 0;
    this.gap = item.tag === "MEDIA" ? 1 : 2;
  }

  /** Finished nodes with blocks among them. */
  splice(nodes) {
    if (nodes.length === 0) return;
    this.apart(1);
    this.breaks(OWN_BREAKS[nodes[0].tag] ?? 0);
    for (const one of nodes) this.nodes.push(one);
    this.given = OWN_BREAKS[nodes.at(-1).tag] ?? 0;
    this.gap = 1;
  }

  done() { this.flush(); return this.nodes; }
}

const hasBlock = (nodes) => nodes.some((one) => typeof one !== "string" && (BLOCKS.has(one.tag) || hasBlock(one.children)));
const hasTag = (nodes, tag) => nodes.some((one) => typeof one !== "string" && (one.tag === tag || hasTag(one.children, tag)));

/** A spoiler with a quote, list or code in it: the forum's cover can't reach
 *  over those, so every line gets its own. */
function covered(nodes) {
  const out = [];
  let line = [];
  const end = () => {
    if (line.length > 0) out.push(node("SPOILER", line));
    line = [];
  };
  for (const one of nodes) {
    if (typeof one === "string") {
      one.split("\n").forEach((part, i) => {
        if (i > 0) { end(); out.push("\n"); }
        if (part !== "") line.push(part);
      });
    } else if (!BLOCKS.has(one.tag) && !["LI", "TR", "TD"].includes(one.tag)) line.push(one);
    else {
      end();
      out.push(one.tag === "CODE" || one.tag === "MEDIA" ? one : { ...one, children: one.tag === "LIST" || one.tag === "TABLE" || one.tag === "TR" ? one.children.flatMap((kid) => (typeof kid === "string" ? [] : covered([kid]))) : covered(one.children) });
    }
  }
  end();
  return out;
}

// ---- reading the page ----

/** The kids that say something, at most `max` of them. */
function telling(el, ctx, max = 3) {
  const out = [];
  let left = 400;
  for (const kid of el.kids) {
    left -= 1;
    if (out.length >= max || left < 0) break;
    if (!isBlank(kid) && !(isEl(kid) && !isQuoteHead(kid) && isFurniture(kid, ctx))) out.push(kid);
  }
  return out;
}

function onlyKid(el) {
  let only = null;
  for (const kid of el.kids) {
    if (!isEl(kid) ? kid.trim() === "" : kid.name === "br") continue;
    if (only || !isEl(kid)) return null;
    only = kid;
  }
  return only;
}

/** The rows of a table that belongs to nobody inside it, at most `max`. */
function rowsOf(table, max = Infinity) {
  const rows = [];
  for (const kid of table.elements) {
    if (rows.length >= max) break;
    if (kid.name === "tr") rows.push(kid);
    else if (kid.name === "tbody" || kid.name === "thead" || kid.name === "tfoot") for (const row of kid.elements) if (row.name === "tr" && rows.length < max) rows.push(row);
  }
  return rows;
}
const cellsOf = (row) => row.elements.filter((cell) => cell.name === "td" || cell.name === "th");

/** Old themes box a quote or code in a table: a label's row, then the words. */
function boxedTable(table, ctx) {
  const rows = rowsOf(table, 4);
  if (rows.length === 0 || rows.length > 3) return null;
  const cells = rows.map(cellsOf);
  if (cells.some((row) => row.length !== 1)) return null;
  const isLabel = (cell, i) => i < cells.length - 1 && /[:：]$/.test(brief(cell, 40) ?? "");
  const at = cells.findIndex(([cell], i) => !(isLabel(cell, i) && near(cells[i + 1][0], isCodeEl)) && (isQuoteBox(cell, ctx) || some(cell, /^code$/i) || cell.id === "CODE" || cell.hasClass("codemessage")));
  if (at >= 0) return { box: cells[at][0], label: at > 0 ? cells[at - 1][0] : null, code: !isQuoteBox(cells[at][0], ctx) };
  const label = brief(cells[0][0], 150);
  return cells.length === 2 && label && /[:：]$/.test(label) && whoSaid(label, false) !== "" ? { box: cells[1][0], label: cells[0][0], code: false } : null;
}

/** vBulletin 3: <div><div>Quote:</div><table>one cell</table></div>, or <pre> for code. */
function labelledBox(el, ctx) {
  if (el.name !== "div" || el.kids.length > 9) return null;
  const [label, box, more] = telling(el, ctx);
  if (more || !box || !isEl(label) || !isEl(box) || label.name !== "div" || !/[:：]$/.test(brief(label, 60) ?? "")) return null;
  if (box.name === "table") {
    const rows = rowsOf(box, 2);
    const cells = rows.length === 1 ? cellsOf(rows[0]) : [];
    return cells.length === 1 ? { box: cells[0], label: null, code: false } : null;
  }
  return isCodeBox(box) ? { box, label: null, code: true } : null;
}

/** The first line of a quote whose theme gave its label no name: where it ends
 *  in `el.kids`, or 0 when that line is part of the words. */
function labelLine(el, ctx) {
  const kids = el.kids;
  let i = 0;
  while (i < kids.length && isBlank(kids[i]) && !(isEl(kids[i]) && kids[i].name === "br")) i += 1;
  const first = kids[i];
  if (first === undefined || !isEl(first) || ctx.gone(first)) return 0;
  const isLine = (kid) => LINES.has(kid.name) || PARAGRAPHS.has(kid.name);
  if (isLine(first)) {
    if (first.name === "blockquote" || first.name === "table") return 0;
    const label = brief(first, 150);
    if (!label || !kids.slice(i + 1, i + 9).some((kid) => !isBlank(kid))) return 0;
    const byHeading = /^h[1-6]$/.test(first.name) && /[:：]$/.test(label);
    const named = whoSaid(label, false) !== "" && (/[:：]$/.test(label) || QUOTED_FROM.test(label));
    const next = kids.slice(i + 1, i + 9).find((kid) => !isBlank(kid));
    // vBulletin 3 sets the quoted words in italics beside the label.
    const vb3 = isEl(next) && /font-style:\s*italic/i.test(next.attr("style")) && near(first, (kid) => BOLD.has(kid.name)) !== null;
    if (vb3) ctx.upright.add(next);
    return byHeading || named || vb3 ? i + 1 : 0;
  }
  // Phorum: <small>Quote<br></small><strong>name</strong><br>
  const phorum = first.name === "small" && isEl(kids[i + 1] ?? "") && BOLD.has(kids[i + 1].name) && isEl(kids[i + 2] ?? "") && kids[i + 2].name === "br";
  if (phorum) return i + 3;
  let end = i;
  while (end < kids.length && end < i + 8 && !(isEl(kids[end]) && (kids[end].name === "br" || isLine(kids[end])))) end += 1;
  if (end >= kids.length || end >= i + 8) return 0;
  const { line } = readLabel(kids.slice(i, end), false);
  return line.length <= 150 && /[:：]$/.test(line) && whoSaid(line, false) !== "" ? end : 0;
}

class Reader {
  constructor({ drop = [], memberOnly = [], engine = "", pageUrl = "", isLeftOut = () => false }) {
    this.isLeftOut = isLeftOut;
    this.drop = new Set(drop);
    this.memberOnly = new Set(memberOnly);
    this.engine = engine;
    this.base = pageUrl;
    this.quotes = [];
    this.hiddenParts = 0;
    this.boxes = 0;
    this.upright = new Set();
    this.covering = false;
    /** Letters left in which a hidden box still belongs to the last button. */
    this.armed = 0;
    this.targets = "";
  }

  gone(el) { return this.drop.has(el) || this.memberOnly.has(el); }

  kids(el, page, marks, from = 0) {
    const { kids } = el;
    for (let i = from; i < kids.length; i += 1) {
      const kid = kids[i];
      if (!isEl(kid)) {
        this.armed -= kid.trim().length;
        page.text(page.airy && !/^[\s.,;:!?)\]]/.test(kid) ? ` ${kid}` : kid, marks);
        page.airy = false;
        continue;
      }
      if (page.airy && kid.name !== "br") { page.text(" ", marks); page.airy = false; }
      if (this.gone(kid)) { this.cut(kid); continue; }
      // A label right before the box it belongs to.
      const next = this.boxAfter(kids, i);
      if (next > 0) {
        this.quote(kids[next], page, marks, [kid]);
        i = next;
        continue;
      }
      this.one(kid, page, marks);
    }
  }

  cut(el) {
    if (this.memberOnly.has(el)) this.hiddenParts += 1;
    this.drop.delete(el);
    this.memberOnly.delete(el);
    this.drop.add(el); // counted once, even when it is met again
  }

  /** Where the quote stands that kids[i] is the label of, or 0. */
  boxAfter(kids, i) {
    const kid = kids[i];
    const label = isQuoteHead(kid);
    if (!label && !BOLD.has(kid.name) && kid.name !== "p" && kid.name !== "div") return 0;
    for (let at = i + 1; at < kids.length && at < i + 4; at += 1) {
      const next = kids[at];
      if (!isEl(next) ? next.trim() === "" : next.name === "br") continue;
      if (!isEl(next) || this.gone(next) || !isQuoteBox(next, this)) return 0;
      if (label) return at;
      const line = brief(kid, 150);
      return line && /[:：]$/.test(line) && whoSaid(line, false) !== "" && !isQuoteHead(telling(next, this, 1)[0] ?? "") ? at : 0;
    }
    return 0;
  }

  one(el, page, marks) {
    const { name } = el;
    if (name === "br") return page.newLine();
    if (name === "hr") return page.apart(2);
    if (name === "noscript") return this.withoutScripts(el, page, marks);
    if (!this.covering) this.watch(el);
    if (name === "img" || (some(el, SMILIE_CLASS) && el.kids.length === 0)) return this.picture(el, page, marks);
    if (isPlayer(el)) return this.player(el, page);
    if (some(el, SPOILER_PART) || name === "summary") return this.title(el, page);
    if (isFurniture(el, this)) return undefined;
    const spoiler = isSpoilerBox(el) || isBlackedOut(el);
    if (some(el, HIDE_BOX) && !near(el, isToggle) || isNotice(el, this.base)) {
      this.hiddenParts += 1;
      return undefined;
    }
    if (!this.covering && !spoiler && isHidden(el)) {
      if (this.armed > 0 || (el.id !== "" && this.targets.includes(el.id))) return this.spoiler(el, page);
      if (!isBlank(el)) this.hiddenParts += 1;
      return undefined;
    }
    if (spoiler) return this.spoiler(el, page);
    const boxed = name === "table" ? boxedTable(el, this) : labelledBox(el, this);
    if (boxed?.code) return this.code(boxed.box, page);
    if (boxed) return this.quote(boxed.box, page, marks, boxed.label ? [boxed.label] : []);
    if (isQuoteBox(el, this)) return this.quote(el, page, marks, []);
    if (isCodeBox(el)) return this.code(el, page);
    if (name === "code" || name === "tt" || some(el, /^bbc_tt$|^bbCodeInline$/)) {
      const code = oneLine(el.text);
      return code === "" ? undefined : page.put(node("ICODE", [code]), "");
    }
    if (name === "a") return this.link(el, page, marks);
    if (name === "ul" || name === "ol" || name === "li") return this.list(el, page, marks);
    if (name === "table") return this.table(el, page, marks);
    if (/^h[1-6]$/.test(name)) return this.heading(el, page);
    if (el.attrs["data-unfurl"] !== undefined && el.attr("data-url")) return page.block(node("URL", [cleanUrl(el.attr("data-url"), this.base)]));
    // phpBB's inline attachment: "(12 KiB) Viewed 3 times" under it.
    if (name === "dd" && el.up?.hasClass("file", "thumbnail") && !near(el, (kid) => kid.name === "em")) return undefined;
    return this.words(el, page, marks);
  }

  words(el, page, marks) {
    const { name } = el;
    const style = el.attr("style");
    let own = marks;
    if (BOLD.has(name) || /font-weight:\s*(?:bold|[6-9]00)/i.test(style)) own = withMark(own, "B");
    if ((ITALIC.has(name) || /font-style:\s*(?:italic|oblique)/i.test(style)) && !this.upright.has(el)) own = withMark(own, "I");
    if (STRUCK.has(name) || /text-decoration[\w-]*:[^;]*line-through/i.test(style)) own = withMark(own, "S");
    const lines = PARAGRAPHS.has(name) ? 2 : LINES.has(name) ? 1 : 0;
    if (lines > 0) page.apart(lines);
    this.kids(el, page, own);
    if (lines > 0) page.apart(lines);
  }

  /** The element's own nodes, on a page of their own. */
  inside(el, marks = "", from = 0) {
    const page = new Page();
    this.kids(el, page, marks, from);
    return page.done();
  }

  /** Runs `make` one box deeper, or says no when that is too deep. */
  deeper(make) {
    if (this.boxes >= MAX_BOXES) return false;
    this.boxes += 1;
    make();
    this.boxes -= 1;
    return true;
  }

  watch(el) {
    if (!isToggle(el)) return;
    this.armed = 80;
    if (this.targets.length < 20000) this.targets += ` ${["onclick", "href", "for", "data-target", "data-toggle", "aria-controls"].map((name) => el.attr(name).slice(0, 300)).join(" ")}`;
  }

  // ---- boxes ----

  /** Goes down through the boxes that are all one quote: around the words
   *  XenForo 1 has five, two of them called "quote". */
  quote(box, page, marks, labels) {
    const said = readBoxAttributes(box);
    const isPair = labels.length > 0;
    let label = labels;
    let el = box;
    let blockquotes = 0;
    const seen = new Set();
    for (let depth = 0; depth < MAX_BOXES; depth += 1) {
      if (el.name === "blockquote") blockquotes += 1;
      seen.add(el.attr("class"));
      let rest = telling(el, this);
      const [first, second] = rest;
      if (label.length === 0 && isQuoteHead(first ?? "") && !this.gone(first)
        && !(said.author !== "" && isEl(second ?? "") && second.name !== "blockquote" && isQuoteBox(second, this) && el === box && some(first, /^citation$/))) {
        label = [first];
        this.drop.add(first);
        rest = rest.slice(1);
      }
      const [only] = rest;
      if (rest.length !== 1 || !isEl(only) || !this.isSameQuote(only, el, { blockquotes, seen, labelled: isPair || label.length > 0 || said.author !== "" })) break;
      el = only;
    }
    let from = 0;
    if (label.length === 0) {
      from = labelLine(el, this);
      label = el.kids.slice(0, from);
    }
    const read = readLabel(label, true);
    const author = said.author || (read.author.length <= 80 ? read.author : "");
    const postId = said.postId ?? read.postId;
    if (this.isLeftOut({ author, postId })) {
      page.apart(2);
      page.text(QUOTE_GONE, marks);
      page.apart(2);
      return;
    }
    this.quotes.push({ ...(author === "" ? {} : { author }), ...(postId === undefined ? {} : { postId }) });
    const added = this.deeper(() => {
      const nodes = this.inside(el, marks, from);
      if (nodes.length > 0) page.block(node("QUOTE", nodes, "", { author }));
    });
    if (added) return;
    page.apart(2);
    this.kids(el, page, marks, from);
    page.apart(2);
  }

  /** Is the only thing in a quote's box still that box, or a quote in it? */
  isSameQuote(kid, box, { blockquotes, seen, labelled }) {
    if (this.gone(kid) || isPlayer(kid) || some(kid, HIDE_BOX) || isSpoilerBox(kid) || isCodeBox(kid) || isHidden(kid) || isFurniture(kid, this)) return false;
    if (kid.name === "blockquote") return blockquotes === 0 && isQuoteBox(kid, this) && !(labelled && isQuoteBox(box, this) && readBoxAttributes(kid).author !== "");
    if (isQuoteBox(kid, this)) return !seen.has(kid.attr("class")) && kid.attrs["data-quote"] === undefined && kid.attrs["data-ipsquote"] === undefined;
    return BOX_TAGS.has(kid.name) && !labelledBox(kid, this);
  }

  code(el, page) {
    const { text, lang } = codeText(el);
    if (text !== "") page.block(node("CODE", [text], "", { lang }));
    else this.words(el, page, ""); // a box called "code" around pictures, say
  }

  title(el, page) {
    const title = spoilerTitle(el);
    if (title === "") return;
    page.apart(1);
    page.text(title, "");
    page.apart(1);
  }

  spoiler(el, page) {
    if (this.covering) return this.words(el, page, "");
    this.armed = 0;
    this.covering = true;
    const box = this.boxes;
    const isLine = el.name !== "span" && el.name !== "font" && el.name !== "a";
    // Its title stands outside the cover, or nobody knows what to open.
    const label = near(el, (kid) => kid !== el && (kid.name === "summary" || some(kid, SPOILER_PART) || some(kid, /title/i)));
    if (label) {
      this.title(near(label, (kid) => kid !== label && some(kid, /title/i)) ?? label, page);
      this.drop.add(label);
    }
    const nodes = this.inside(el);
    this.boxes = box;
    this.covering = false;
    if (nodes.length === 0) return undefined;
    if (hasBlock(nodes) || (this.boxes > 0 && nodes.some((one) => typeof one === "string" && one.includes("\n")))) return page.splice(covered(nodes));
    if (!isLine) return page.put(node("SPOILER", nodes), "");
    page.apart(1);
    page.put(node("SPOILER", nodes), "");
    page.apart(el.name === "details" || /[A-Z]|-/.test(el.attr("class")) ? 2 : 1);
    return undefined;
  }

  list(el, page, marks) {
    const items = [];
    const isItem = el.name === "li"; // one without its list
    const added = this.deeper(() => {
      for (const kid of isItem ? [el] : el.kids) {
        if (!isEl(kid) ? kid.trim() === "" : this.gone(kid)) {
          if (isEl(kid)) this.cut(kid);
        } else if (isEl(kid) && kid.name === "li" && (this.covering || !isHidden(kid))) items.push(node("LI", this.inside(kid, marks)));
        else {
          // Not in an item: it belongs to the one before.
          const loose = this.inside({ kids: [kid] }, marks);
          if (loose.length === 0) continue;
          if (items.length === 0) items.push(node("LI", loose));
          else items.at(-1).children.push(...(OWN_BREAKS[loose[0].tag] ? [] : ["\n"]), ...loose);
        }
      }
    });
    if (!added) return this.words(el, page, marks);
    const full = items.filter((item) => item.children.length > 0);
    const type = /list-style(?:-type)?:\s*([\w-]+)/i.exec(el.attr("style"))?.[1] ?? "";
    const ordered = type === "" ? el.name === "ol" : /decimal|alpha|latin|roman/i.test(type);
    if (full.length > 0) page.block(node("LIST", full, ordered ? "1" : ""));
    return undefined;
  }

  table(el, page, marks) {
    const rows = rowsOf(el).filter((row) => !this.gone(row));
    const added = rows.some((row) => cellsOf(row).length > 1) && this.deeper(() => {
      const read = rows.map((row) => cellsOf(row).map((cell) => {
        if (this.gone(cell)) { this.cut(cell); return []; }
        return this.inside(cell, marks);
      })).filter((cells) => cells.some((cell) => cell.length > 0));
      if (read.some((cells) => cells.some(hasBlock))) {
        // A frame around bigger things, not a table of words.
        for (const cells of read) for (const cell of cells) page.splice(cell);
      } else if (read.length > 0) page.block(node("TABLE", read.map((cells) => node("TR", cells.map((cell) => node("TD", cell))))));
    });
    if (!added) this.words(el, page, marks);
  }

  heading(el, page) {
    const nodes = this.inside(el);
    if (hasBlock(nodes)) page.splice(nodes);
    else if (nodes.length > 0) page.block(node("HEADING", nodes, el.name.slice(1)));
  }

  // ---- things in a line ----

  link(el, page, marks) {
    const typed = clean(el.attr("href")).trim();
    const nodes = this.inside(el);
    const isMention = some(el, /^(?:username|mention|user-mention|mycode_mention|bbc_mention)$/i) || el.attrs["data-mentionid"] !== undefined || el.attrs["data-user-id"] !== undefined;
    const isAd = some(el, /vglnk|skimlink|viglink|^itxt|kontera|adlink|affiliate/i);
    const url = isMention || isAd || typed === "" ? "" : cleanUrl(typed, this.base);
    if (hasTag(nodes, "IMG")) return this.linkedPicture(nodes, url, page, marks);
    if (hasBlock(nodes)) {
      page.splice(nodes);
      if (url !== "") page.block(node("URL", [url]));
      return undefined;
    }
    let inner = nodes;
    let own = marks;
    while (inner.length === 1 && isEl(inner[0]) && MARKS.includes(inner[0].tag)) {
      own = withMark(own, inner[0].tag);
      inner = inner[0].children;
    }
    const text = oneLine(textOf(inner));
    if (url === "") {
      if (text !== "") page.text(/^\s/.test(textOf(el.kids.filter((kid) => !isEl(kid)))) ? ` ${text}` : text, own);
      return undefined;
    }
    if (text === "" && (el.id !== "" || el.attrs.name !== undefined || typed.startsWith("#") || el.kids.length > 0)) return undefined;
    if (text === "" || isItsAddress(text, url, typed)) return page.put(node("URL", [url]), own);
    return page.put(node("URL", [text], "", { url: url.replaceAll("(", "%28").replaceAll(")", "%29") }), own);
  }

  /** A thumbnail that leads to the whole picture is that picture. */
  linkedPicture(nodes, url, page, marks) {
    const pictures = [];
    const find = (list) => list.forEach((one) => { if (isEl(one)) { if (one.tag === "IMG") pictures.push(one); else find(one.children); } });
    find(nodes);
    const isWhole = pictures.length === 1 && (/\.(?:jpe?g|png|gif|webp|bmp|avif)$/i.test(url.split(/[?#]/)[0]) || /attachment|download\/file\.php|dlattach|attach_id|[?&;]aid=/i.test(url));
    if (isWhole) return page.address(node("IMG", [], "", { src: url }), marks);
    if (hasBlock(nodes)) page.splice(nodes);
    else for (const one of nodes) if (isEl(one) && one.tag === "IMG") page.address(one, marks); else if (isEl(one)) page.put(one, marks); else page.text(one, marks);
    if (url !== "" && !pictures.some((one) => one.attrs.src === url)) page.address(node("URL", [url]), marks);
    return undefined;
  }

  picture(el, page, marks) {
    const smilie = smilieText(el);
    if (smilie !== null) return smilie === "" ? undefined : page.text(smilie, marks);
    if (el.name !== "img") return undefined;
    const src = pictureUrl(el, this);
    this.lastPicture = { el, src };
    return src === "" ? undefined : page.address(node("IMG", [], "", { src }), marks);
  }

  /** <noscript> holds the copy of a picture or player that loads late. */
  withoutScripts(el, page, marks) {
    const raw = el.kids.filter((kid) => !isEl(kid)).join("");
    if (raw.length > 5000 || !/<(?:img|iframe)\b/i.test(raw)) return;
    for (const copy of parseHtml(raw).all("img, iframe").slice(0, 20)) {
      if (copy.name === "iframe") { if (!this.lastPlayer) this.player(copy, page); }
      else if (smilieText(copy) === null && !(this.lastPicture?.src && this.lastPicture.el.up === el.up)) this.picture(copy, page, marks);
    }
  }

  player(el, page) {
    const url = playerUrl(el, this);
    if (url === null) return;
    this.lastPlayer = el;
    const site = oneLine(el.attr("data-media-site-id") || el.attr("data-s9e-mediaembed") || el.name).slice(0, 40);
    // With no address there is only a name for the owner's list.
    page.block(node("MEDIA", [], site, url === "" ? {} : { url }));
  }
}

const APART = words("LI TD P CODE HEADING MEDIA LIST TABLE TR SPOILER");

/** The words of the message, what it quotes left out. */
function plainOf(nodes) {
  let out = "";
  const visit = (list) => {
    for (const one of list) {
      if (typeof one === "string") out += one;
      else if (one.tag === "QUOTE" || one.tag === "IMG" || one.tag === "MEDIA") out += " ";
      else {
        const gap = APART.has(one.tag) ? " " : "";
        out += gap;
        visit(one.children);
        out += gap;
      }
    }
  };
  visit(nodes);
  return out.replace(/\s+/g, " ").trim();
}

/**
 * The element whose kids are the message -> { text, plain, quotes,
 * remoteImages, embeds, hiddenParts }. `drop` and `memberOnly` are elements
 * inside it: the first were never part of the message, the second only some
 * members could read; those are cut and counted in hiddenParts. Quotes that
 * `isLeftOut({ author, postId })` says yes to go: their author asked.
 */
export function bodyToMarkup(body, options = {}) {
  const reader = new Reader(options);
  const nodes = reader.gone(body) ? [] : reader.inside(body);
  return { ...renderTree(nodes), plain: plainOf(nodes), quotes: reader.quotes, hiddenParts: reader.hiddenParts };
}
