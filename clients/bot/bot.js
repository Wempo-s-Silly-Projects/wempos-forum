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

/* global console, setInterval */
// A bot to start from. It answers people who write its @name. Make it yours:
// change `answer`. README.md says how to get the key and start it.
//
//   FORUM_URL=https://... FORUM_KEY=wk_... node bot.js
//
// With only those two it looks for news every five minutes, from any computer.
// With WEBHOOK_SECRET and PORT too, the forum calls it instead.
import { Buffer } from "node:buffer";
import { createServer } from "node:http";
import process from "node:process";
import { Forum, readWebhook } from "./forum.js";

const LOOK_EVERY_MS = 5 * 60_000;
const MOST_REPLIES_PER_HOUR = 10;
const MOST_BODY_BYTES = 10_000;
const MOST_REMEMBERED = 1000;
const HOUR_MS = 60 * 60_000;

/**
 * What the bot says back, or null to stay quiet.
 * @param {import("./forum.js").PostDetail} post the post that has your bot's @name in it
 */
export function answer(post) {
  return `hi @${post.author.username}! i'm a bot, and somebody still has to teach me things :3`;
}

/**
 * The bot itself: `hear(postId)` reads that post and answers it once.
 * @param {Forum} forum
 */
export async function startBot(forum, reply = answer) {
  const me = await forum.whoAmI();
  const myName = new RegExp(`(^|[^\\w@])@${me.username.replace(/[^\w]/g, "\\$&")}(?![\\w-])`, "i");
  const answered = new Set();
  let sent = [];

  const read = async (postId) => {
    const post = await forum.getPost(postId);
    if (post.author.id === me.id || !myName.test(post.body)) return;
    // Two bots that keep answering each other stop here.
    sent = sent.filter((at) => at > Date.now() - HOUR_MS);
    if (sent.length >= MOST_REPLIES_PER_HOUR) return console.warn(`that's ${MOST_REPLIES_PER_HOUR} replies in an hour, so #${postId} gets none`);
    const body = await reply(post);
    if (!body) return;
    sent.push(Date.now());
    await forum.createReply(postId, { body });
    console.log(`answered #${postId}`);
  };

  const hear = async (postId) => {
    if (answered.has(postId)) return;
    answered.add(postId);
    if (answered.size > MOST_REMEMBERED) answered.delete(answered.values().next().value);
    try {
      await read(postId);
    } catch (error) {
      // Gone, locked or not for you: another try won't help. Anything else gets one next time.
      if (error.status >= 400 && error.status < 500 && error.status !== 429) return console.warn(`#${postId}: ${error.message}`);
      answered.delete(postId);
      throw error;
    }
  };

  const look = async () => {
    const { unread } = await forum.countUnread();
    if (!unread) return;
    const { notifications } = await forum.listNotifications();
    for (const { id, replyId } of notifications.filter((one) => !one.read).reverse()) {
      if (replyId) await hear(replyId);
      await forum.readNotification(id);
    }
  };
  return { me, hear, look };
}

/** Takes the forum's calls. It answers at once and works after that, so the forum never waits. */
export function takeCalls(bot, secret) {
  return createServer(async (request, response) => {
    const answerWith = (status) => { response.writeHead(status).end(); };
    try {
      const pieces = [];
      let size = 0;
      for await (const piece of request) {
        size += piece.length;
        if (size > MOST_BODY_BYTES) return answerWith(413);
        pieces.push(piece);
      }
      const call = await readWebhook(secret, (name) => request.headers[name], Buffer.concat(pieces).toString("utf8")).catch(() => null);
      if (!call) return answerWith(401);
      answerWith(204);
      if (call.type === "mention.created") await bot.hear(call.data.id);
    } catch (error) {
      console.error(error.message);
      if (!response.headersSent) answerWith(500);
    }
  });
}

if (import.meta.main) {
  const { FORUM_URL, FORUM_KEY, WEBHOOK_SECRET, PORT } = process.env;
  if (!FORUM_URL || !FORUM_KEY) {
    console.error("set FORUM_URL and FORUM_KEY first. README.md shows how.");
    process.exit(1);
  }
  const bot = await startBot(new Forum({ url: FORUM_URL, key: FORUM_KEY }));
  console.log(`signed in as ${bot.me.username}`);
  if (WEBHOOK_SECRET && PORT) takeCalls(bot, WEBHOOK_SECRET).listen(Number(PORT), () => console.log(`waiting for calls on port ${PORT}`));
  else {
    const look = () => bot.look().catch((error) => console.error(error.message));
    await look();
    setInterval(look, LOOK_EVERY_MS);
  }
}
