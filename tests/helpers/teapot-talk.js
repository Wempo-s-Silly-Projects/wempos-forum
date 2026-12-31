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

// A made-up old forum, saved page by page: what the tests and the try page
// rescue. Nobody in here is real. Same shape of page as phpBB 3
// makes, written by hand.
const HOST = "https://teapot-talk.example/forum/";
const GUEST = 1262300000; // saved signed out, 31 Dec 2009
const MEMBER = 1262310000; // saved by a signed-in member a bit later
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const PEOPLE = { 2: "Clementine", 3: "kettle_kid", 4: "Old Brown Betty", 5: "Sir Drips", 6: "mossy", 7: "Tannin" };
const PER_PAGE = 4;

export const BOARDS = [
  { id: 1, name: "Spouts & Handles" },
  { id: 2, name: "Tea Itself" },
  { id: 3, name: "Kiln Keepers (members only)", closed: true },
];
const quote = (id, who, words) => `<blockquote><div><cite><a href="./memberlist.php?mode=viewprofile&amp;u=${who}">${PEOPLE[who]}</a> wrote: <a href="./viewtopic.php?p=${id}#p${id}" data-post-id="${id}">↑</a></cite>${words}</div></blockquote>`;

export const TOPICS = [
  { id: 11, board: 1, title: "My spout dribbles. Every. Single. Time.", posts: [
    [101, 3, "2004-03-02 19:12", `I pour, it runs down the outside, the tablecloth cries. The pot is <strong>white stoneware</strong>, about a litre. Is it me or is it the pot?`],
    [102, 5, "2004-03-02 19:40", `It's the pot. The lip is too round, so the tea clings to it.<br><br>Three fixes, cheapest first:<ul><li>pour faster</li><li>a dab of butter under the spout (really)</li><li>file the lip sharp</li></ul>`],
    [103, 4, "2004-03-02 21:05", `${quote(102, 5, "a dab of butter under the spout (really)")}Can confirm. My gran did this and she had the driest tablecloths in the county.`],
    [104, 3, "2004-03-03 08:31", `BUTTER WORKED. <span style="font-weight: bold">I take back everything I said about butter.</span> If anybody wants the leftover file, mail me: kettle.kid (at) example (dot) com`],
    [105, 6, "2004-03-03 09:02", `This thread is the reason I joined.`],
    [106, 2, "2004-03-04 17:45", `Pinned, because we get this question every week. <em>Thank you, Sir Drips.</em>`],
  ], pinned: true },
  { id: 12, board: 1, title: "Show your chips and cracks", posts: [
    [111, 4, "2006-10-11 14:20", `Mine lost its lid in 1998 and wears a saucer. We don't talk about the saucer.`],
    [112, 7, "2006-10-11 15:01", `Glued the handle twice. How I did it: <dl class="codebox"><dt>Code:</dt><dd><code>1. dry it for two days<br>2. thin layer, both sides<br>3. tape, then hands OFF for a night</code></dd></dl>`],
    [113, 6, "2006-10-12 07:58", `The saucer has feelings, Betty.`],
  ] },
  { id: 21, board: 2, title: "How long do you steep? Be honest", posts: [
    [201, 6, "2008-01-20 18:00", `Four minutes. I use a timer. I'm not sorry.`],
    [202, 5, "2008-01-20 18:22", `Until I remember it. So between 2 and 45 minutes.`],
    [203, 7, "2008-01-20 19:10", `${quote(202, 5, "between 2 and 45 minutes")}That's not tea, that's furniture polish.`],
    [204, 3, "2008-01-21 06:44", `Write to me for my steeping chart, <a href="mailto:kettle.kid@example.com">kettle.kid@example.com</a>, it has colours`],
  ] },
  { id: 22, board: 2, title: "Goodbye thread", posts: [
    [211, 2, "2009-12-28 20:15", `The server bill is due in January and I can't carry it anymore. Six years, you lot. Copy what you want to keep.`],
    [212, 4, "2009-12-28 20:41", `Then somebody had better save the butter thread.`],
    [213, 5, "2009-12-28 21:03", `Seconded. The butter thread must live.`],
  ] },
  { id: 31, board: 3, title: "Clementine's address for the kiln weekend", posts: [
    [301, 2, "2009-06-02 12:00", `Members only please. Come round to 4 Saucer Lane, the key is under the blue pot.`],
    [302, 7, "2009-06-02 12:30", `Got it. I'll bring clay.`],
  ] },
];
/** In the list of its board, but nobody saved the topic itself. */
const NEVER_SAVED = { id: 23, title: "Is mint a tea? (closed after 212 replies)", posts: 213 };

const when = (at) => {
  const [day, time] = at.split(" ");
  const [year, month, date] = day.split("-").map(Number);
  const week = "Sun Mon Tue Wed Thu Fri Sat".split(" ")[new Date(Date.UTC(year, month - 1, date)).getUTCDay()];
  return `${week} ${MONTHS[month - 1]} ${String(date).padStart(2, "0")}, ${year} ${time}`;
};
const STYLE = `body{margin:0;background:#fff;font:11px Verdana,Helvetica,sans-serif;color:#536482}a{color:#105289;text-decoration:none}#page-header{background:linear-gradient(#6aceff,#0076b1);color:#fff;padding:12px 14px;margin:8px;border-radius:7px}#page-header h1{margin:0;font-size:20px}#page-header a{color:#fff}h2{margin:10px 12px 4px;font:20px "Trebuchet MS",sans-serif;color:#28313f}h2 a{color:inherit}.linklist,.navlinks,.copyright,.pagination{margin:6px 12px;list-style:none;padding:0}.post{display:flex;flex-direction:row-reverse;gap:10px;background:#ecf3f7;margin:5px 8px;padding:8px 10px;border-radius:7px}.bg2{background:#e1ebf2}.postbody{flex:1;color:#333}.postbody h3{margin:0;font-size:12px}.author{margin:2px 0 8px}.content{font-size:13px;line-height:1.4}.postprofile{width:104px;border-left:1px solid #fff;padding-left:8px;margin:0}blockquote{background:#ebeadd;border:1px solid #dbdbce;margin:6px 0 10px 10px;padding:5px}cite{font-style:normal;font-weight:bold;display:block}.signature{border-top:1px solid #ccc;margin-top:12px;padding-top:4px;font-size:11px}ul.topiclist{list-style:none;margin:4px 8px;padding:0}ul.topiclist li.row{background:#ecf3f7;margin:2px 0;padding:6px 10px}dl{margin:0}dt{font-weight:bold}dd{margin:0}`;

const page = ({ title, isMember, body, crumbs, canonical }) => `<!DOCTYPE html>
<!-- saved from url=(${String(canonical.length).padStart(4, "0")})${canonical} -->
<html lang="en-gb"><head><meta charset="utf-8"><title>${title}</title><link rel="canonical" href="${canonical}"><style>${STYLE}</style></head>
<body id="phpbb" class="ltr"><div id="wrap"><div id="page-header"><h1>Teapot Talk</h1><p>pots, spouts, opinions</p></div>
<ul class="linklist navlinks"><li class="icon-home"><a href="./index.php">Board index</a>${crumbs.map((b) => ` <strong>‹</strong> <a href="./viewforum.php?f=${b.id}">${b.name}</a>`).join("")}</li></ul>
<ul class="linklist rightside">${isMember ? `<li><a href="./ucp.php">User Control Panel</a> (<a href="./ucp.php?i=pm&amp;folder=inbox"><strong>0</strong> new messages</a>)</li><li><a href="./ucp.php?mode=logout&amp;sid=0a1b2c" title="Logout [ Tannin ]">Logout [ Tannin ]</a></li>` : `<li><a href="./ucp.php?mode=register">Register</a></li><li><a href="./ucp.php?mode=login">Login</a></li>`}</ul>
<div id="page-body">${body}</div>
<div class="navbar"><ul class="linklist"><li>All times are UTC</li></ul></div><div class="copyright">Powered by <a href="http://www.phpbb.com/">phpBB</a></div></div></body></html>`;

function topicPage(topic, start, isMember) {
  const board = BOARDS.find(({ id }) => id === topic.board);
  const pages = Math.ceil(topic.posts.length / PER_PAGE);
  const canonical = `${HOST}viewtopic.php?f=${topic.board}&t=${topic.id}${start ? `&start=${start}` : ""}`;
  const posts = topic.posts.slice(start, start + PER_PAGE).map(([id, who, at, words], i) => `<div id="p${id}" class="post bg${1 + (i % 2)}"><div class="postbody"><h3${i ? "" : ' class="first"'}><a href="#p${id}">${start + i ? "Re: " : ""}${topic.title}</a></h3>
<p class="author"><a href="./viewtopic.php?p=${id}#p${id}">Post</a> by <strong><a href="./memberlist.php?mode=viewprofile&amp;u=${who}">${PEOPLE[who]}</a></strong> » ${when(at)}</p>
<div class="content">${words}</div>${who === 5 ? `<div id="sig${id}" class="signature">drips happen</div>` : ""}</div>
<dl class="postprofile" id="profile${id}"><dt><a href="./memberlist.php?mode=viewprofile&amp;u=${who}">${PEOPLE[who]}</a></dt><dd><strong>Posts:</strong> ${40 + who * 13}</dd><dd><strong>Joined:</strong> Mon Mar 01, 2004 10:0${who}</dd></dl></div>`).join("\n");
  const pager = `<div class="pagination">${topic.posts.length} posts • Page <strong>${start / PER_PAGE + 1}</strong> of <strong>${pages}</strong>${Array.from({ length: pages }, (_, i) => ` <a href="./viewtopic.php?f=${topic.board}&amp;t=${topic.id}${i ? `&amp;start=${i * PER_PAGE}` : ""}">${i + 1}</a>`).join("")}</div>`;
  return { url: canonical, html: page({ title: `Teapot Talk • View topic - ${topic.title}`, isMember, crumbs: [board], canonical, body: `<h2><a href="./viewtopic.php?f=${topic.board}&amp;t=${topic.id}">${topic.title}</a></h2>${pager}${posts}` }) };
}

function boardPage(board, isMember) {
  const canonical = `${HOST}viewforum.php?f=${board.id}`;
  if (board.closed && !isMember) {
    return { url: canonical, html: page({ title: "Teapot Talk • Login", isMember, crumbs: [], canonical, body: `<form action="./ucp.php?mode=login" method="post" id="login"><p>The board requires you to be registered and logged in to view this forum.</p><input type="text" name="username" id="username"><input type="password" name="password" id="password"><input type="submit" name="login" value="Login"></form>` }) };
  }
  const row = ({ id, title, posts, pinned }) => {
    const [, who, at] = Array.isArray(posts) ? posts[0] : [0, 7, "2005-05-05 05:05"];
    return `<li class="row bg1${pinned ? " sticky" : ""}"><dl class="icon"><dt title="No unread posts"><a href="./viewtopic.php?f=${board.id}&amp;t=${id}" class="topictitle">${title}</a><br>by <a href="./memberlist.php?mode=viewprofile&amp;u=${who}">${PEOPLE[who]}</a> » ${when(at)}</dt><dd class="posts">${(posts.length ?? posts) - 1} <dfn>Replies</dfn></dd><dd class="views">900 <dfn>Views</dfn></dd></dl></li>`;
  };
  const list = [...TOPICS.filter((topic) => topic.board === board.id), ...(board.id === 2 ? [NEVER_SAVED] : [])];
  return { url: canonical, html: page({ title: `Teapot Talk • View forum - ${board.name}`, isMember, crumbs: [board], canonical, body: `<h2><a href="./viewforum.php?f=${board.id}">${board.name}</a></h2><div class="forumbg"><ul class="topiclist topics">${list.map(row).join("")}</ul></div>` }) };
}

const topicPages = (topic, isMember) => Array.from({ length: Math.ceil(topic.posts.length / PER_PAGE) }, (_, i) => topicPage(topic, i * PER_PAGE, isMember));

/** The saved pages, as the files a person would drop in. */
export function demoFiles() {
  const saved = [
    ...BOARDS.map((board) => [boardPage(board, false), GUEST]),
    ...TOPICS.filter(({ board }) => board !== 3).flatMap((topic) => topicPages(topic, false).map((one) => [one, GUEST])),
    [boardPage(BOARDS[2], true), MEMBER],
    ...topicPages(TOPICS.at(-1), true).map((one) => [one, MEMBER]),
  ];
  return saved.map(([{ html }, at], i) => new File([html], `saved-page-${i + 1}.html`, { type: "text/html", lastModified: at * 1000 }));
}
