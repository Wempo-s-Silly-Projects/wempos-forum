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

// What the post list says, and that the committed translations are up to date.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import { inJavaScript } from "../wempiler/tests/run-screen.js";
import { madeScreens } from "./build.js";
import { STATES } from "./posts.states.js";

const SCREEN = join(import.meta.dirname, "posts.js");
const words = (piece) => (typeof piece === "string" ? piece : piece.children.map(words).join(" "));

it("the committed screens are up to date (node clients/screens/build.js)", () => {
  for (const { path, code } of madeScreens()) assert.ok(existsSync(path) && readFileSync(path, "utf8") === code, path);
});

const drawn = Object.fromEntries(await Promise.all(Object.entries(STATES).map(async ([name, state]) => [name, await inJavaScript(SCREEN, "posts", state)])));
const said = Object.fromEntries(Object.entries(drawn).map(([name, tree]) => [name, words(tree)]));
const find = (piece, fits) => (typeof piece === "string" ? [] : [...(fits(piece) ? [piece] : []), ...piece.children.flatMap((child) => find(child, fits))]);

it("a card has what the website's card has", () => {
  for (const text of ["Demo forum", "snack night is on friday", "mossgoblin42", "certified swamp dweller", "OWNER", "3 hours ago", "soup or sandwich?", "67%", "3 votes", "closes in 3 hours",
    "that's a snail", "stairs.example", "pixelpickle", "recent activity", "newest"]) assert.ok(said.phone.toLowerCase().includes(text.toLowerCase()), text);
  assert.deepEqual(find(drawn.phone, ({ tag }) => tag === "img").map(({ props }) => props.src), ["art:crown", "/api/attachments/stairs?v=1", "/api/attachments/fish?v=1"]);
  assert.match(said.phone, /review/, "one still waits for a check, and says so");
});

it("a closed spoiler doesn't say what's in it", () => {
  assert.doesNotMatch(JSON.stringify(drawn.phone), /duck shaped|soup all along/);
  assert.match(said.opened, /a duck shaped sandwich/);
});

it("the menus, the other states and the things on top", () => {
  assert.match(said.desk, /general chatter.*leaderboard.*rules.*who's online.*Español/s);
  assert.match(said.arabic, /المتصلون الآن/, "a phone has who's online in its menu");
  assert.equal(drawn.arabic.props.dir, "rtl");
  assert.match(said.failed, /no internet.*try again/s);
  assert.doesNotMatch(said.loading, /try again/);
  assert.match(said.leaving, /xn--stirs-9ta\.example/);
  assert.equal(find(drawn.picture, ({ props }) => props.class === "cover-picture").length, 1);
});

it("a post on its own page has everything around it", () => {
  for (const text of ["conversation", "a duck", "2 hours ago", "4 people talking", "top reply by mossgoblin42 (4 likes)", "back to the post", "next reply from the author", "jump to latest reply",
    "new since you were last here", "jump to 2 new replies", "hide 2 replies", "lettuce", "AUTHOR", "slow mode: one reply every 1 minute", "this post is locked", "load older replies", "food", "keep reading", "by pixelpickle", "a post"]) {
    assert.ok(said.thread.toLowerCase().includes(text.toLowerCase()), text);
  }
  const ids = (tree) => find(tree, ({ props }) => props.id).map(({ props }) => props.id);
  assert.deepEqual(ids(drawn.thread), ["post-2", "post-11", "post-12", "post-19", "post-20", "post-13", "post-14", "post-15", "post-16", "new", "post-17", "post-18"]);
  assert.deepEqual(ids(drawn.older).slice(0, 4), ["post-2", "post-9", "post-10", "post-11"]);
  assert.doesNotMatch(JSON.stringify(drawn.thread), /duck shaped|soup all along/, "not in a reply's first line either");
  assert.equal(find(drawn.thread, ({ props }) => props.class?.includes("card-here")).length, 1);
  assert.match(said.lonely, /no replies yet/);
  assert.match(said.gone, /page not found/);
});

it("every device gets its own layout", () => {
  const has = (tree, name) => find(tree, ({ props }) => props.class?.split(" ").includes(name)).length > 0;
  for (const [name, layout] of Object.entries({ phone: ["bar"], thread: ["bar"], desk: ["side"], older: ["side"], big: ["side", "pile"], bigPost: ["side", "pile"], bigSearch: ["side", "pile"] })) {
    assert.deepEqual(["bar", "side", "pile"].filter((part) => has(drawn[name], part)), layout, name);
  }
  assert.match(said.bigPost, /recent activity.*conversation.*2 hours ago/s, "the list stays beside the post");
  assert.ok(has(drawn.hold, "sheet"), "holding a post on a phone opens a sheet");
  assert.equal(find(drawn.bigPost, ({ props }) => props["data-at"] === "mouse").length, 1, "a right-click opens a menu at the mouse");
  assert.equal(has(drawn.bigPost, "sheet"), false);
});

it("the list of forums, and one that is older", () => {
  for (const text of ["Demo forum", "forum.example · 5.3XTENDED", "wempos-forum.com", "add a forum", "so your password would travel in the open"]) assert.ok(said.forums.includes(text), text);
  const buttons = (tree) => find(tree, ({ tag }) => tag === "button").map(words).join("|");
  assert.equal(buttons(drawn.forums).match(/remove/g).length, 1, "the first forum always stays");
  assert.match(said.oldForum, /Moss Forum/);
  assert.doesNotMatch(buttons(drawn.oldForum) + buttons(drawn.oldPhone), /general chatter|newest|leaderboard|rules|alerts/, "nothing it doesn't have");
  assert.doesNotMatch(said.oldForum, /who's online/);
});

it("signing in, and what a member gets", () => {
  const boxes = (tree) => find(tree, ({ tag }) => tag === "input" || tag === "textarea").map(({ props }) => [props.name, props.type]);
  const looks = (tree, name) => find(tree, ({ props }) => props.class?.split(" ").includes(name));
  assert.deepEqual(boxes(drawn.door), [["username", "text"], ["password", "password"]]);
  assert.ok(boxes(drawn.code).some(([name]) => name === "code") && !boxes(drawn.code).some(([name]) => name === "password"), "one step at a time");
  assert.deepEqual(boxes(drawn.banned), [["username", "text"], ["password", "password"], ["code", "text"], ["appeal", undefined]]);
  assert.match(said.banned, /posted soup in every board.*K7.*2d 3h 4m/s);
  assert.doesNotMatch(said.banned, /come join|forgot/, "not the sign-in as well");
  assert.match(said.member, /my posts.*sign out/s);
  assert.doesNotMatch(said.member, /come join the conversation/);
  assert.equal(looks(drawn.member, "chosen").length, 1, "your like looks different");
  assert.match(said.member, /your vote.*take back my vote/s);
  assert.equal(looks(drawn.phone, "poll-choice").length, 0, "a guest only sees how it's going");
  assert.match(said.writing, /start a conversation.*category.*\/ 50000/s);
  assert.deepEqual(boxes(drawn.answering).at(-1)[0], "reply-12");
  assert.match(said.answering, /cancel/);
  assert.match(said.answered, /reply posted/);
  assert.equal(looks(drawn.thread, "write-box").length, 0, "guests can't answer");
});

it("the bell, and what you can do with a post", () => {
  assert.match(said.bell, /mark all read.*today.*2 new replies on your post\. latest: the stairs are too steep.*yesterday.*picked as the answer.*earlier.*welcome to the forum.* 2 +alerts/s);
  assert.match(said.bigBell, /notifications.*yesterday.*conversation/s, "the post opens beside the list");
  assert.match(said.arabicBell, /اليوم/);
  assert.match(said.own, /save this post.*edit this post.*delete this post/s);
  assert.doesNotMatch(said.own, /report this post/, "nobody reports their own");
  assert.doesNotMatch(said.bigPost, /save this post|edit this post|delete this post|report this post/, "a guest can't");
  assert.match(said.editing, /edit this post.*save.*cancel/s);
  assert.match(said.discarding, /throw away your changes/);
  assert.match(said.deleting, /delete this post\?.*including other people's replies.*delete/s);
  assert.match(said.reporting, /tell the admins what needs a look.*0 \/ 500.*send report.*without their consent/s);
});

it("a link that plays something has a card of its own", () => {
  const cards = find(drawn.marked, ({ props }) => props.class === "player").map(words).join("|");
  assert.match(cards, /YouTube video.*open on YouTube.*the stairs, up close.*load 3D model/s);
});

it("every button has an icon", () => {
  const styled = ["button", "view", "tab", "menu-item", "side-item", "bar-item", "post-tag", "footer-link"];
  for (const [name, tree] of Object.entries(drawn)) {
    const bare = find(tree, ({ tag, props }) => tag === "button" && props.class?.split(" ").some((look) => styled.includes(look)))
      .filter((button) => !find(button, ({ props }) => ["icon", "emoji-face", "swatch"].some((look) => props.class?.split(" ").includes(look))).length);
    // The choices of a search share the icon at the start of their row; the picked one has a check.
    assert.deepEqual(bare.map(words).filter((text) => !/^ ?(any time|all time|past \w+|last \d+ days|most relevant|newest|joined|likes \w+|posts|replies)$/.test(text)), [], name);
  }
});

it("every icon is in the icon font", () => {
  const letters = new Set(Object.values(JSON.parse(readFileSync(join(import.meta.dirname, "../fonts/icons.json"), "utf8"))).map((code) => String.fromCodePoint(Number.parseInt(code, 16))));
  const used = [...readFileSync(SCREEN, "utf8").matchAll(/\\u(e[0-9a-f]{3})/g)].map(([, code]) => String.fromCodePoint(Number.parseInt(code, 16)));
  assert.ok(used.length > 20);
  assert.deepEqual(used.filter((letter) => !letters.has(letter)), []);
});

it("what stands on top of a board", () => {
  assert.match(said.showcase, /gallery.*a tiny house for my duck \(it has a slide\).*mossgoblin42.*soup, but \u2592+/s);
  assert.equal(find(drawn.showcase, ({ props }) => props.class === "tile-picture").length, 2);
  assert.doesNotMatch(said.showcase, /notify me/, "a guest hears nothing");
  assert.match(said.watching, /notify me about this board: new posts.*normal.*new posts.*everything.*muted/s);
});

it("what goes along with a post", () => {
  const does = (tree, name) => find(tree, ({ on }) => on.click?.some((call) => call.do === name)).length;
  const picked = (tree) => find(tree, ({ props }) => props.class === "gif gif-picked").length;
  assert.equal(picked(drawn.gallery), 1);
  assert.match(said.gallery, /recently used.*newest.*most used.*insert selected/s);
  assert.match(said.polling, /poll question.*closing time.*preview.*which snack\?.*soup.*bread.*add poll/s);
  assert.match(said.attached, /mossgoblin42.*which snack\?.*attach images.*gallery/s);
  assert.deepEqual(["dropGif", "dropPoll", "openPoll", "mention"].map((name) => does(drawn.attached, name)), [1, 1, 0, 1]);
  assert.match(said.quoting, /quote card.*light card.*download PNG.*close/s);
  assert.match(said.sharing, /share on Bluesky.*your Mastodon server/s);
  assert.equal(does(drawn.thread, "openGallery"), 0, "a guest has no box to put one in");
  assert.ok(does(drawn.answering, "openGallery") === 1 && does(drawn.answering, "openPoll") === 0, "a poll is for a new post");
});

it("the smaller writing tools", () => {
  const does = (tree, name) => find(tree, ({ on }) => on.click?.some((call) => call.do === name)).length;
  assert.match(said.smileys, /emoji.*skin tone.*close/s);
  assert.match(said.emoji, /emoji found.*\u{1f44b}\u{1f3fd}/su);
  assert.deepEqual(["openEmoji", "openSaved", "startOver"].map((name) => does(drawn.template, name)), [1, 1, 1]);
  assert.deepEqual([does(drawn.loud, "lowerCaps"), does(drawn.lowered, "undoCaps"), does(drawn.hinted, "dismissHint")], [1, 1, 1]);
  assert.equal(find(drawn.lowered, ({ props }) => props.name === "new")[0].props.value, "Why is there so much soup");
  assert.match(said.hinted, /Snacks.*soup, ranked.*from fine to very good/s);
  assert.equal(does(drawn.lonely, "showPreview"), 0, "only for members");
  assert.match(said.saved, /be nice.*wrong board/s);
  assert.equal(does(drawn.part, "quotePart"), 1);
  assert.deepEqual([does(drawn.pollTime, "pollTime"), does(drawn.pollTime, "runPoll"), does(drawn.thread, "runPoll")], [5, 1, 0], "only your own poll");
  assert.equal(find(drawn.part, ({ props }) => props.name === "part")[0].props.readonly, true);
});

it("a member's page", () => {
  const does = (tree, name) => find(tree, ({ on }) => on.click?.some((call) => call.do === name)).length;
  for (const text of ["mossgoblin42", "they/them", "certified swamp dweller", "big forumer", "in the pond until noon", "welcome to my swamp", "i collect moss", "31 posts", "84 replies", "following", "block", "report profile",
    "pinned", "3 links", "summary", "likes received", "favorite soup", "recent posts", "best moss on the whole forum", "the frog talks", "post to wall"]) assert.ok(said.profile.includes(text), text);
  assert.doesNotMatch(JSON.stringify(drawn.bigProfile), /the frog talks/, "still closed");
  assert.match(said.bigProfile, /recent activity.*mossgoblin42/s, "beside the list");
  assert.equal(find(drawn.profile, ({ props }) => props.name === "wall-2")[0].props.value, "@snaccoon ");
  assert.deepEqual(["followMember", "blockMember", "reportMember", "send"].map((name) => does(drawn.guestProfile, name)), [0, 0, 0, 0], "for members");
  assert.deepEqual(["followMember", "blockMember", "reportMember"].map((name) => does(drawn.ownProfile, name)), [0, 0, 0], "not for yourself");
  assert.match(said.ownProfile, /next badge: standard forumer \(15 of 20\).*edit your profile.*unpin.*pin to profile/s);
  assert.match(said.closedProfile, /hidden.*keeps their profile private/s);
  assert.equal(does(drawn.closedProfile, "blockMember"), 0);
  assert.match(said.blocking, /block @mossgoblin42\?/);
  assert.match(said.reportingMember, /report this profile.*0 \/ 500/s);
  assert.match(said.memberCard, /@mossgoblin42.*i collect moss.*31 posts.*view profile/s);
});

it("the lists besides the boards", () => {
  const does = (tree, name) => find(tree, ({ on }) => on.click?.some((call) => call.do === name)).length;
  const sideOf = (tree) => find(tree, ({ props }) => props.class?.includes("side-picked")).map(words).join("|");
  assert.match(said.tagList, /tags.*soup.*stairs.*houseplants/s);
  assert.match(said.tagged, /soup.*mossgoblin42.*▒▒▒/s);
  assert.doesNotMatch(JSON.stringify(drawn.tagged), /soup all along/);
  assert.match(said.leaders, /all time.*each post is worth 5.*#1.*mossgoblin42.*31 posts.*84 replies.*120 reactions.*443.*see all members/s);
  assert.match(said.top, /top.*past month.*soup or sandwich\?.*snail.*conversation/s, "the post opens beside the list");
  assert.match(sideOf(drawn.top), /top/);
  assert.match(said.listFilter, /exactly as written.*board:<slug>.*skipped: colour:red.*mossgoblin42/s);
  assert.match(said.members, /past week.*sort|joined.*snaccoon.*8 likes received.*mossgoblin42/s);
  assert.deepEqual([does(drawn.top, "loadMore"), does(drawn.listFilter, "loadMore"), does(drawn.members, "findInList")], [1, 0, 1]);
  assert.doesNotMatch(said.oldPhone, /leaderboard|filter/, "not on a forum without them");
});

it("the last searches and the folders for saved posts", () => {
  const does = (tree, name) => find(tree, ({ on }) => on.click?.some((call) => call.do === name)).length;
  for (const name of ["recent", "bigRecent"]) {
    assert.match(said[name], /recent searches.*soup.*clear recent searches/s, name);
    assert.equal(does(drawn[name], "searchAgain"), 1, name);
  }
  assert.match(said.savedPosts, /just for you.*all saved.*soup research.*stairs.*new folder/s);
  assert.deepEqual(["renameFolder", "deleteFolder", "newFolder"].map((name) => does(drawn.folder, name)), [1, 1, 1]);
  assert.equal(does(drawn.savedPosts, "deleteFolder"), 0);
  assert.match(said.folder, /remove from folder/);
  assert.match(said.shelving, /add to folder.*soup research.*stairs.*cancel/s);
  assert.match(said.naming, /new folder.*1 to 40 characters.*save.*cancel/s);
  assert.equal(does(drawn.phone, "openShelf"), 0);
});

it("what the owner can switch on for a post", () => {
  const does = (tree, name) => find(tree, ({ on }) => on.click?.some((call) => call.do === name)).length;
  assert.match(said.answers, /solved.*accepted so far: 3.*i accept.*who accepted: snaccoon.*back to oldest first.*the answer.*unmark answer/s);
  assert.deepEqual(find(drawn.answers, ({ props }) => props.class === "vote-score").map(words), ["5", "1", "0"], "the most votes first");
  assert.deepEqual([does(drawn.answers, "voteOn"), does(drawn.answers, "markAnswer")], [6, 8]);
  assert.equal(find(drawn.answers, ({ props }) => props.class?.includes("emoji-mine")).length, 1);
  assert.match(said.bigAnswers, /remind me.*unpin for me.*make it a wiki.*tags.*add a link.*publish page/s);
  assert.match(said.guestAnswers, /see the answer/);
  assert.equal(does(drawn.guestAnswers, "reactWith"), 0, "guests only look");
  assert.match(said.reminding, /later today.*tomorrow morning.*next week.*no reminder.*cancel/s);
  assert.match(said.publishing, /page address.*update address.*unpublish/s);
  assert.equal(find(drawn.publishing, ({ props }) => props.name === "more")[0].props.value, "what-s-for-lunch");
  assert.match(said.linking, /paste the full link.*save.*cancel/s);
  assert.match(said.tagging, /tags \(up to 3\).*soup.*stairs.*houseplants.*save/s);
  assert.equal(does(drawn.thread, "sortByVotes") + does(drawn.thread, "reactWith"), 0, "off until the owner wants it");
});

it("what somebody can write in a post", () => {
  const pressed = (tree, name) => find(tree, ({ on }) => on.click?.some((call) => call.do === name));
  const { marked } = drawn;
  assert.match(said.marked, /trip.* 1 .*on .*2027.*soup.* 2 /s);
  assert.deepEqual(pressed(marked, "tickBox").map(({ on }) => on.click[0].with), [[2, 0, false], [2, 1, true]], "a big X stays");
  assert.equal(find(marked, ({ props }) => props.class === "tick-fixed").length, 1);
  assert.match(said.marked, /the script.*how many snacks.*a surprise.*soup\.txt.*1\..*nobody.*2\..*not .*in a bag/s);
  assert.doesNotMatch(said.marked, /nothing here/, "still closed");
  const math = (tree) => find(tree, ({ props }) => props.src?.startsWith("math:")).map(({ props }) => props.alt);
  assert.deepEqual(math(drawn.marked), ["$x^2 + y^2 = r^2$", "$$\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$$"]);
  assert.match(said.marked, /the.*pond.*is.*\$5.*to.*swim.*\$\\nope\$ +stays/s);
  assert.deepEqual(find(marked, ({ props }) => props.class === "line-number").map(words).slice(0, 5), ["1", "2", "3", "4", "5"]);
  const looks = (tree, look) => find(tree, ({ props }) => props.class === `code-${look}`).map(words);
  assert.deepEqual([looks(marked, "keyword").slice(0, 2), looks(marked, "comment")], [["const", "if"], ["// how many snacks"]]);
  assert.deepEqual(pressed(marked, "copyCode").map(({ on }) => on.click[0].with[0].slice(0, 9)), ["// how ma", "ls snacks", "{\n  \"snac"]);
  assert.match(said.bigMarked, /\(nobody else will\).*nothing here.*tree view.*snacks: {2}Array\[2\].*"more soup".*enough: {2}false/s);
});

it("the rules, the terms and who runs the forum are pages in the app", () => {
  assert.match(said.rules, /forum rules.*last updated.*2026.*the short one.*the soup people.*no spam/s);
  assert.match(said.terms, /heads up: this is a draft.*made-up terms/s);
  assert.match(said.aboutForum, /a forum about stairs and soup.*mossgoblin42.*pixelpickle/s);
  const feeds = (tree) => find(tree, ({ on }) => on.click?.some((call) => call.do === "copyFeed")).map(words);
  assert.equal(feeds(drawn.latest ?? drawn.phone ?? drawn.guest)[0]?.trim().endsWith("RSS"), true);
});

it("the settings have what the website's settings have", () => {
  const pressed = (tree, name) => find(tree, ({ on }) => on.click?.some((call) => call.do === name)).map(({ on }) => on.click.find((call) => call.do === name).with);
  const boxes = (tree) => find(tree, ({ props }) => props.name?.startsWith("set-")).map(({ props }) => props.name.slice(4));
  const groups = ["profile", "account", "security", "twofactor", "appearance", "fun", "notifications", "people", "moderation"].map((key) => [key]);
  for (const name of ["settings", "deskSettings", "bigSettings"]) assert.deepEqual(pressed(drawn[name], "openGroup"), groups, name);
  assert.match(said.bigSettings, /edit your profile/, "with room for it the first one is open");
  assert.deepEqual(pressed(drawn.guestSettings, "openGroup"), [["appearance"], ["fun"]]);
  assert.match(said.foundSettings, /change your password.*security.*passkeys.*two-factor & passkeys/s);
  assert.match(said.setProfile, /bio.*pronouns.*YouTube.*profile color.*profile header.*status.*profile picture.*about me.*favorite soup.*first pet.*getting started.*2 of 3 done.*CSS/s);
  assert.ok(["bio", "pronouns", "status-text", "field-1"].every((name) => boxes(drawn.setProfile).includes(name)), boxes(drawn.setProfile).join());
  assert.ok(!boxes(drawn.setProfile).includes("field-4"), "that one was for once");
  assert.match(said.setAccount, /hide my profile.*your posts on other servers.*delete Wempo Account/s);
  assert.match(said.setSecurity, /update password.*signed in: 2.*my soup bot.*webhooks.*bot\.example.*switched off.*send a test/s);
  assert.match(said.setTwoSteps, /turn off two-factor.*backup codes left: 1.*running low.*my laptop.*add a passkey/s);
  assert.match(said.scanning, /MADEUPMADEUP.*copy code.*6-digit code from your app.*turn on two-factor/s);
  assert.equal(find(drawn.scanning, ({ props }) => props.class?.includes("to-scan"))[0].props.src.startsWith("own:"), true);
  assert.match(said.setLook, /larger.*high contrast.*square corners.*my links.*soup board/s);
  assert.match(said.setFun, /typed headline.*soup_bowl.*waiting for review.*withdraw/s);
  assert.match(said.setPeople, /@wasp.*unblock.*blocked by them.*unfollow.*invisible.*copy invite link/s);
  assert.match(said.setModeration, /warning.*why: spam.*one soup is enough.*SOUP SOUP SOUP.*send appeal/s);
});

it("a password in the settings can't be read over your shoulder", () => {
  for (const name of ["setSecurity", "setAccount"]) {
    const secret = find(drawn[name], ({ props }) => props.name?.includes("password"));
    assert.ok(secret.length > 0 && secret.every(({ props }) => props.type === "password"), name);
  }
});

it("a newcomer gets a card, a tour and what they have to read first", () => {
  assert.match(said.greeted, /pull up a chair.*mossgoblin42.*say hi in general chatter.*take a quick tour.*hide the welcome card/s);
  assert.match(said.deskGreeted, /hide the welcome card/);
  assert.match(said.touring, /your account, notifications and settings live here.*next/s);
  assert.doesNotMatch(said.touring, /search posts and members from this box/);
  assert.match(said.warned, /you got a warning.*SOUP SOUP SOUP.*i understand/s);
  assert.doesNotMatch(said.greeted, /you got a warning/);
});

it("your own page has your year, nobody else's does", () => {
  const own = Object.entries(said).filter(([, text]) => text.includes("your 2026 in review"));
  assert.ok(own.length > 0);
  for (const [name, text] of own) assert.match(text, /days you posted.*busiest month was November.*soup or sandwich/s, name);
  for (const [name] of own) assert.ok(find(drawn[name], ({ props }) => props.class === "view picked" && props["aria-pressed"] === true).length > 0, name);
});

it("a reply that waits says so, and one that was refused says why", () => {
  assert.match(said.waiting, /sent from a tunnel.*waiting for the internet|waiting for the internet.*sent from a tunnel/s);
  assert.match(said.waiting, /this post is locked\./);
  const discards = find(drawn.waiting, ({ on }) => on.click?.[0]?.do === "dropWaiting");
  assert.deepEqual(discards.map(({ on }) => on.click[0].with), [["1"], ["2"]]);
});

it("a part of your post can be written over", () => {
  assert.deepEqual(find(drawn.changing, ({ props }) => props.name === "part-new").map(({ props }) => props.value), ["what's for dinner?"]);
  assert.equal(find(drawn.changing, ({ props }) => props.name === "part").length, 0);
});

it("the secret keys open a box of balls, and a party has confetti over everything", () => {
  assert.equal(find(drawn.toy, ({ props }) => props["data-enter"] === "balls").length, 1);
  const layers = drawn.party.children.filter((child) => child.props);
  assert.equal(layers.at(-1).props["data-enter"], "confetti");
  assert.equal(find(drawn.phone, ({ props }) => props["data-enter"] === "confetti").length, 0);
});
