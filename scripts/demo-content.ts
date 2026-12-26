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

// Fills a brand new forum with made-up chatter for a public demo. Prints SQL,
// touches nothing itself:
//
//   node scripts/demo-content.ts > demo.sql
//   pnpx wrangler d1 execute <database> --local --file demo.sql
//
// It can't hurt a real forum. The first statements set one marker row
// (site_settings "demo_seed") to 'running', and only when the forum has an
// owner, has no post at all and none of the made-up names is taken. Every
// other statement selects FROM that marker, so without it they write nothing;
// the last one sets it to 'done'. (Checking "no posts" in each statement
// instead would make the first post switch off all the others.) A marker left
// 'running' by a run that died halfway is closed first, never picked up again.
import { encodeValue, settingByKey, storedKey } from "../api/core/site-settings.ts";

const MINUTE = 60;
const HOUR = 3600;
const DAY = 86400;
const WINDOW_DAYS = 30;
const LIKE_GAP_SECONDS = 17 * MINUTE;

export const MARKER_KEY = "demo_seed";
export const POST_KEY_PREFIX = "demo-seed:";
export const FORUM_NAME = "Demo forum";
// Not 64 hex characters, so verifyPassword (api/core/passwords.ts) refuses it
// before it hashes anything: no password can ever match. The importer's
// placeholder accounts use the same value.
export const NO_PASSWORD = "!";
const REPO_URL = "https://github.com/Wempo-s-Silly-Projects/wempos-forum";

interface DemoMember { readonly name: string; readonly joinedDaysAgo: number; readonly bio: string; readonly flair: string }
export const MEMBERS = [
  { name: "mossgoblin42", joinedDaysAgo: 58, flair: "certified swamp dweller", bio: "i make tiny games about frogs. sometimes the frogs even work." },
  { name: "wobblytoaster", joinedDaysAgo: 55, flair: "", bio: "pixel art, bad puns, worse sleep schedule" },
  { name: "turnipwizard", joinedDaysAgo: 52, flair: "lvl 3 vegetable", bio: "farming sims and board games. ask me about my spreadsheet (please)" },
  { name: "lagmonster", joinedDaysAgo: 49, flair: "404ms", bio: "i play everything on a laptop that sounds like a hairdryer" },
  { name: "snaccoon", joinedDaysAgo: 47, flair: "trash connoisseur", bio: "here for the snacks and the devlogs" },
  { name: "beepboopbean", joinedDaysAgo: 44, flair: "", bio: "chiptunes and little synth noises :3" },
  { name: "sleepy_cactus", joinedDaysAgo: 41, flair: "do not water", bio: "cozy games only. if there's a timer i'm out" },
  { name: "sir_waddles_lot", joinedDaysAgo: 38, flair: "professional duck", bio: "speedrunning, but slowly" },
  { name: "pixelpickle", joinedDaysAgo: 35, flair: "", bio: "learning to code one semicolon at a time" },
  { name: "captain_crumbz", joinedDaysAgo: 32, flair: "crumbs everywhere", bio: "cardboard, glue and big plans" },
] as const satisfies readonly DemoMember[];
type Name = (typeof MEMBERS)[number]["name"];

interface Reply { readonly by: Name; readonly after: number; readonly body: string; readonly likes: readonly Name[]; readonly replies: readonly Reply[] }
interface Thread {
  readonly by: Name; readonly board: string; readonly daysAgo: number; readonly body: string;
  readonly likes: readonly Name[]; readonly replies: readonly Reply[];
}

// after: hours after the post it answers.
const r = (by: Name, after: number, body: string, likes: readonly Name[] = [], replies: readonly Reply[] = []): Reply =>
  ({ by, after, body, likes, replies });

// The pinned post, written by the owner's account (forum news is staff-only).
export const WELCOME_BODY = `welcome! this is a demo forum :3

hi! this whole place is a demo, so you can see what the forum looks like with some life in it.

the people here are made up. every member, post, reply, like and vote was written for the demo, and nobody is behind those accounts.

you can look around as much as you want: open posts, poke at the boards, peek at profiles. you can't join though. sign-ups are closed here, so there's no posting or replying either.

want a real one of your own? the code is free and open source: ${REPO_URL}

have fun looking around!`;

export const POLL = {
  thread: "what should our next mini jam be about?",
  question: "pick the theme for the next mini jam",
  options: [
    { label: "tiny world", votes: ["mossgoblin42", "sleepy_cactus", "wobblytoaster", "pixelpickle"] },
    { label: "everything is soup", votes: ["snaccoon", "captain_crumbz", "turnipwizard"] },
    { label: "one button only", votes: ["lagmonster", "sir_waddles_lot"] },
  ],
} as const satisfies { thread: string; question: string; options: readonly { label: string; votes: readonly Name[] }[] };

export const THREADS: readonly Thread[] = [
  {
    by: "snaccoon", board: "general", daysAgo: 29.4, likes: ["wobblytoaster", "turnipwizard", "lagmonster"],
    body: "what's your go-to gaming snack?\n\nit has to pass the test: no greasy fingers on the controller. i'm on pretzels right now but i'm open to being converted",
    replies: [
      r("turnipwizard", 1.5, "grapes. frozen grapes. you're welcome", ["snaccoon", "sleepy_cactus"], [
        r("snaccoon", 0.6, "ok i just put some in the freezer. if this is a prank i will find your turnips"),
        r("snaccoon", 9, "update: not a prank. these are amazing", ["turnipwizard"]),
      ]),
      r("lagmonster", 4, "chips with chopsticks. looks silly, works perfectly", ["snaccoon", "captain_crumbz", "beepboopbean"]),
      r("captain_crumbz", 20, "toast. yes i know about the crumbs. look at my name"),
    ],
  },
  {
    by: "mossgoblin42", board: "game-dev", daysAgo: 28.2, likes: ["wobblytoaster", "snaccoon", "sleepy_cactus", "pixelpickle", "beepboopbean"],
    body: "devlog 1: a frog who delivers mail\n\nstarted a new thing! you're a frog, you have a bag, you hop between lily pads and deliver letters before they get soggy.\n\nwhat works:\n- hopping\n- the bag\n\nwhat doesn't:\n- landing",
    replies: [
      r("sleepy_cactus", 2, "is there a timer. please say there's no timer", ["mossgoblin42"], [
        r("mossgoblin42", 1, "no timer! letters get soggy if you fall in, that's all. you can sit on a lily pad all day if you want", ["sleepy_cactus", "wobblytoaster"]),
      ]),
      r("pixelpickle", 7, "\"what doesn't: landing\" is so real. my character has been falling through the floor since tuesday"),
      r("wobblytoaster", 26, "if you need a mailbox sprite i would love to draw a very small mailbox", ["mossgoblin42"]),
    ],
  },
  {
    by: "pixelpickle", board: "help", daysAgo: 27.1, likes: ["lagmonster"],
    body: "my character falls through the floor, but only sometimes??\n\nwalking is fine. jumping is fine. but if i fall from high up, about 1 in 5 times i go straight through the platform and into the void. what am i missing?",
    replies: [
      r("mossgoblin42", 0.8, "sounds like you're moving further in one frame than the platform is thick, so the game never sees you touch it. try capping your fall speed first, that's the quick fix", ["pixelpickle", "lagmonster", "sir_waddles_lot"], [
        r("pixelpickle", 3, "capped it and dropped the little guy 50 times. zero voids!! thank you", ["mossgoblin42"]),
      ]),
      r("sir_waddles_lot", 5, "please keep a version with the bug in. that's a speedrun strat now", ["pixelpickle", "lagmonster", "mossgoblin42"]),
    ],
  },
  {
    by: "wobblytoaster", board: "showcase", daysAgo: 26.3, likes: ["mossgoblin42", "snaccoon", "beepboopbean", "sleepy_cactus"],
    body: "i drew a tiny potion shop in 16 colours\n\ntook me three evenings and most of that was the shelf. there are 22 bottles and every one has a different label that you can't read at this size. i know they're there though",
    replies: [
      r("beepboopbean", 3, "this needs a little shop tune. something with a wobbly bell. can i make one?", ["wobblytoaster"], [
        r("wobblytoaster", 1.2, "YES. please. the shopkeeper hums off key if that helps", ["beepboopbean"]),
      ]),
      r("captain_crumbz", 12, "labels nobody can read is the best kind of detail. what's the weirdest potion?", [], [
        r("wobblytoaster", 5, "\"mild confidence\". it's half price", ["captain_crumbz", "snaccoon", "turnipwizard"]),
      ]),
    ],
  },
  {
    by: "turnipwizard", board: "general", daysAgo: 25, likes: ["captain_crumbz", "sleepy_cactus"],
    body: "board game night went off the rails\n\nwe planned one short game. five hours later there was a trade alliance, a betrayal and someone's little brother owned every sheep. nobody knows who won. 10/10",
    replies: [
      r("captain_crumbz", 2.5, "the little brother won. the little brother always wins", ["turnipwizard", "snaccoon"]),
      r("sir_waddles_lot", 8, "every sheep?? at that point it's a sheep game with some humans in it", ["turnipwizard"]),
      r("lagmonster", 30, "\"one short game\" has never once been true"),
    ],
  },
  {
    by: "sleepy_cactus", board: "suggestions", daysAgo: 24.2, likes: ["wobblytoaster", "beepboopbean", "mossgoblin42", "turnipwizard", "snaccoon"],
    body: "could we have a weekly \"what are you playing\" post?\n\nsame post every friday, everyone drops one game and one sentence about it. low effort, very cozy. i'd read it every week",
    replies: [
      r("turnipwizard", 6, "one sentence is going to be hard for me but i support this", ["sleepy_cactus"]),
      r("snaccoon", 11, "+1. and you have to say what you're eating too"),
    ],
  },
  {
    by: "beepboopbean", board: "showcase", daysAgo: 23.1, likes: ["wobblytoaster", "mossgoblin42", "lagmonster"],
    body: "the potion shop tune is done!\n\n40 seconds, loops cleanly, one wobbly bell and a bass that sounds like a sleepy bee. i wrote it on a toy keyboard with a broken G so there's no G in it anywhere",
    replies: [
      r("wobblytoaster", 1, "i've had this looping while drawing for an hour. the shopkeeper approves", ["beepboopbean"]),
      r("pixelpickle", 14, "wait you can just... not use a note? music is so forgiving", [], [
        r("beepboopbean", 2, "you can skip loads of them! five notes is plenty for a whole song", ["pixelpickle"]),
      ]),
    ],
  },
  {
    by: "lagmonster", board: "help", daysAgo: 21.8, likes: [],
    body: "laptop gets super hot after 20 minutes of anything 3d\n\nfans go full hairdryer and then the frame rate falls off a cliff. it's about 5 years old. is there anything to try before i accept my fate?",
    replies: [
      r("captain_crumbz", 1.8, "when did you last clean the fans? mine had a whole sweater in there. switch it off and unplug it first, then go gently", ["lagmonster", "turnipwizard"]),
      r("turnipwizard", 3.5, "cap the frame rate to 30 or 40 too. half the heat comes from drawing frames you never notice", ["lagmonster"], [
        r("lagmonster", 28, "did both. it's quiet now. i can hear birds. i didn't know i had birds", ["turnipwizard", "captain_crumbz", "snaccoon", "sleepy_cactus"]),
      ]),
      r("sir_waddles_lot", 9, "lift the back up a bit so air gets under it. two bottle caps do the job"),
    ],
  },
  {
    by: "sir_waddles_lot", board: "general", daysAgo: 20.6, likes: ["lagmonster", "pixelpickle"],
    body: "i finally beat my own record by 2 seconds\n\nit's a kids' game about a duck. nobody else runs it. i'm first in the world and also last in the world",
    replies: [
      r("lagmonster", 0.7, "congrats to both of you", ["sir_waddles_lot", "snaccoon", "wobblytoaster", "pixelpickle"]),
      r("pixelpickle", 5, "what if i start running it. what then", [], [
        r("sir_waddles_lot", 0.5, "then i finally have a rival and my whole story begins", ["pixelpickle", "lagmonster"]),
      ]),
    ],
  },
  {
    by: "captain_crumbz", board: "showcase", daysAgo: 19.3, likes: ["turnipwizard", "snaccoon", "mossgoblin42"],
    body: "made a dice tower out of cereal boxes\n\nthree ramps, one little door, painted like a castle. the dice come out sounding like a tiny landslide. cost: zero, not counting the cereal",
    replies: [
      r("turnipwizard", 2, "need this. how did you stop the ramps from sagging?", [], [
        r("captain_crumbz", 1.4, "two layers glued with the folds going opposite ways! and patience. mostly the glue", ["turnipwizard"]),
      ]),
      r("sleepy_cactus", 16, "put a little flag on top and it's perfect"),
      r("snaccoon", 21, "i can help with the \"empty the cereal box\" step", ["captain_crumbz"]),
    ],
  },
  {
    by: "mossgoblin42", board: "game-dev", daysAgo: 18, likes: ["sleepy_cactus", "wobblytoaster", "pixelpickle"],
    body: "devlog 2: the frog can land now\n\nbig week! landing works, wobblytoaster's mailbox is in, and the letters have names on them. i also added a snail who gives you directions, but he takes a really long time to finish a sentence.",
    replies: [
      r("wobblytoaster", 1.1, "MY MAILBOX. he looks so proud in there", ["mossgoblin42"]),
      r("sleepy_cactus", 6, "can i be friends with the snail", ["mossgoblin42", "snaccoon"], [
        r("mossgoblin42", 2, "he'll say yes. give him a minute", ["sleepy_cactus", "wobblytoaster", "lagmonster", "captain_crumbz"]),
      ]),
      r("sir_waddles_lot", 19, "calling it now: skipping the snail saves 40 seconds"),
    ],
  },
  {
    by: "pixelpickle", board: "game-dev", daysAgo: 16.9, likes: ["mossgoblin42", "beepboopbean"],
    body: "how do you decide when a game is \"done\"?\n\ni keep adding stuff to a game that was meant to take a weekend. it has fishing now. it's a game about stairs",
    replies: [
      r("mossgoblin42", 3, "i write the ending first. once you can get from start to ending it's done, and everything else is a bonus", ["pixelpickle", "beepboopbean"]),
      r("beepboopbean", 8, "i put new ideas in a file called \"next game\". it's a very long file"),
      r("lagmonster", 13, "keep the fishing though", ["pixelpickle", "snaccoon"]),
    ],
  },
  {
    by: "snaccoon", board: "general", daysAgo: 15.7, likes: ["sleepy_cactus", "turnipwizard"],
    body: "friday thread: what are you playing?\n\none game, one sentence, one snack. i'll start: a game where you tidy a haunted attic, the ghosts keep untidying it, popcorn",
    replies: [
      r("sleepy_cactus", 0.9, "little gardening game. my tomatoes have names. tea and a biscuit", ["snaccoon"]),
      r("turnipwizard", 2.2, "farming sim, year 9, i own the valley now and the valley fears me, frozen grapes", ["snaccoon", "lagmonster"]),
      r("beepboopbean", 4, "a rhythm game that i'm bad at even though i make music, crackers"),
      r("sir_waddles_lot", 7, "duck game. sandwich.", ["pixelpickle", "snaccoon", "lagmonster"]),
    ],
  },
  {
    by: "captain_crumbz", board: "help", daysAgo: 14.5, likes: [],
    body: "what glue works on cardboard AND plastic?\n\nmaking a little spaceship for a board game. the cardboard bits stick fine but the bottle cap engines keep falling off. it's a bad look for a spaceship",
    replies: [
      r("wobblytoaster", 2, "scuff the plastic with sandpaper first! smooth plastic gives the glue nothing to hold on to", ["captain_crumbz"], [
        r("captain_crumbz", 22, "that was it. engines are on. we have liftoff", ["wobblytoaster", "turnipwizard"]),
      ]),
      r("snaccoon", 6, "engines falling off could be a game mechanic. just saying", ["captain_crumbz"]),
    ],
  },
  {
    by: "wobblytoaster", board: "general", daysAgo: 13.4, likes: ["pixelpickle", "sleepy_cactus", "beepboopbean"],
    body: "a game you loved as a kid that nobody else remembers?\n\nmine had a penguin who ran a post office. i've asked everyone i know and they all think i dreamed it",
    replies: [
      r("sleepy_cactus", 3, "one where you were a sock looking for the other sock. it made me cry", ["wobblytoaster", "snaccoon"]),
      r("mossgoblin42", 5, "hang on. a penguin post office? did i accidentally make a sequel with a frog?", ["wobblytoaster", "beepboopbean", "sleepy_cactus"], [
        r("wobblytoaster", 0.4, "this is why i like your frog so much. it all makes sense now", ["mossgoblin42"]),
      ]),
      r("lagmonster", 25, "a racing game with only one track. we played it for a whole summer"),
    ],
  },
  {
    by: "mossgoblin42", board: "general", daysAgo: 12.2, likes: ["wobblytoaster", "snaccoon"],
    body: `${POLL.thread}\n\none weekend, tiny games, no pressure to finish. anyone can join in, drawings and tunes count too. vote below!`,
    replies: [
      r("snaccoon", 1, "soup. SOUP.", ["captain_crumbz", "turnipwizard"]),
      r("sleepy_cactus", 4, "tiny world sounds so cozy. i don't make games but i'd write little signs for one", ["mossgoblin42", "pixelpickle"], [
        r("pixelpickle", 3, "i'd love signs! i can code the sign part. probably", ["sleepy_cactus"]),
      ]),
      r("sir_waddles_lot", 10, "one button so nobody can blame the controls", ["lagmonster"]),
    ],
  },
  {
    by: "sleepy_cactus", board: "showcase", daysAgo: 10.8, likes: ["wobblytoaster", "turnipwizard", "beepboopbean", "mossgoblin42"],
    body: "wrote 12 signs for a town that doesn't exist\n\nfavourites so far:\n- \"please do not feed the bridge\"\n- \"bakery (haunted, but only the back room)\"\n- \"you are here. well done.\"",
    replies: [
      r("pixelpickle", 1.3, "\"you are here. well done.\" is going in my game tonight, with credit!!", ["sleepy_cactus"]),
      r("captain_crumbz", 5, "what happens if you feed the bridge", [], [
        r("sleepy_cactus", 1, "it gets longer", ["captain_crumbz", "wobblytoaster", "snaccoon", "lagmonster", "mossgoblin42"]),
      ]),
    ],
  },
  {
    by: "lagmonster", board: "suggestions", daysAgo: 9.6, likes: ["pixelpickle", "sir_waddles_lot", "sleepy_cactus"],
    body: "idea: a \"looking for a teammate\" day\n\nonce a month, people who draw, code or make noises say what they want to work on. half of us are missing the half the others have",
    replies: [
      r("beepboopbean", 2, "\"makes noises\" is now my official job title. yes to this", ["lagmonster", "wobblytoaster"]),
      r("mossgoblin42", 9, "the potion shop, the tune and the mailbox all came from random replies, so i think it'd work great", ["lagmonster"]),
    ],
  },
  {
    by: "turnipwizard", board: "game-dev", daysAgo: 8.3, likes: ["captain_crumbz"],
    body: "is a spreadsheet a game engine? asking for me\n\ni made a farm in one. crops grow when you change the date, prices wobble with a random number, and there's a cell that just says \"cow\"",
    replies: [
      r("pixelpickle", 1.6, "it has rules, numbers and a cow. that's a game", ["turnipwizard", "snaccoon"]),
      r("lagmonster", 4, "finally something my laptop can run", ["turnipwizard", "sir_waddles_lot", "captain_crumbz"]),
      r("mossgoblin42", 11, "what does the cow do?", [], [
        r("turnipwizard", 2, "=\"moo\"", ["mossgoblin42", "beepboopbean", "lagmonster", "pixelpickle"]),
      ]),
    ],
  },
  {
    by: "beepboopbean", board: "help", daysAgo: 6.9, likes: [],
    body: "tiny click every time my music loops\n\nthe song itself is fine but there's a little tick right where it starts over. it's driving me up the wall. how do i get rid of it?",
    replies: [
      r("wobblytoaster", 2.4, "no idea but i'm sending support"),
      r("captain_crumbz", 6, "had this with a video once: the sound was cut in the middle of a wave. zoom way in and cut where the line crosses zero, or add a super short fade at both ends", ["beepboopbean", "wobblytoaster"], [
        r("beepboopbean", 4, "the fade fixed it! 5 milliseconds and my brain is quiet again. thank you captain", ["captain_crumbz"]),
      ]),
    ],
  },
  {
    by: "pixelpickle", board: "showcase", daysAgo: 5.2, likes: ["sleepy_cactus", "mossgoblin42", "sir_waddles_lot", "wobblytoaster", "beepboopbean"],
    body: "my first finished game!! it's about stairs\n\nyou climb them. there are signs. there is fishing on floor 6. it takes about ten minutes and it has an ending and everything. i can't believe it's done",
    replies: [
      r("mossgoblin42", 0.5, "YOU FINISHED A GAME. most people never get this far, be really proud", ["pixelpickle", "sleepy_cactus", "beepboopbean"]),
      r("sir_waddles_lot", 3, "6 minutes 12. i skipped the fishing. i'm sorry", ["lagmonster"], [
        r("pixelpickle", 0.8, "a world record in MY game?? best day ever", ["sir_waddles_lot"]),
      ]),
      r("sleepy_cactus", 8, "i sat on floor 6 for half an hour. no timer. lovely", ["pixelpickle"]),
    ],
  },
  {
    by: "sir_waddles_lot", board: "suggestions", daysAgo: 3.9, likes: ["pixelpickle"],
    body: "a pinned list of games made by people here?\n\nwe've got a stairs game, a spreadsheet farm and a frog on the way. would be nice to find them all in one spot",
    replies: [
      r("turnipwizard", 3, "honoured that the farm counts", ["sir_waddles_lot"]),
      r("captain_crumbz", 14, "yes please, and a spot for cardboard things too"),
    ],
  },
  {
    by: "snaccoon", board: "general", daysAgo: 1.8, likes: ["wobblytoaster", "lagmonster", "turnipwizard"],
    body: "rainy weekend, what's everyone up to?\n\ni've got soup on, a blanket, and a list of games i'll ignore so i can play the same one again",
    replies: [
      r("sleepy_cactus", 1, "exactly the same but with tea instead of soup", ["snaccoon"]),
      r("wobblytoaster", 3.2, "drawing a second shop! it sells only left gloves", ["snaccoon", "sleepy_cactus"], [
        r("captain_crumbz", 1.1, "i know someone with a sock problem who should visit", ["wobblytoaster", "sleepy_cactus"]),
      ]),
      r("beepboopbean", 18, "recording the rain for a song. it's a very good drummer", ["wobblytoaster"]),
    ],
  },
  {
    by: "mossgoblin42", board: "game-dev", daysAgo: 0.7, likes: ["sleepy_cactus", "wobblytoaster"],
    body: "devlog 3: weather, and a big snail problem\n\nit rains now, and letters get soggy faster unless you hop under the big leaves. also the snail learned to follow you home. i didn't code that on purpose and i'm not fixing it",
    replies: [
      r("sleepy_cactus", 0.9, "he chose us", ["mossgoblin42", "wobblytoaster", "beepboopbean"]),
      r("lagmonster", 4, "that's not a bug, that's a snail", ["mossgoblin42", "pixelpickle"], [
        r("mossgoblin42", 1.5, "putting that on the box", ["lagmonster"]),
      ]),
    ],
  },
];

// The one place text becomes SQL: a quoted literal with quotes doubled.
export function sqlText(value: string): string {
  if (value.includes("\0")) throw new Error("SQL text can't hold a NUL character");
  return "'" + value.replaceAll("'", "''") + "'";
}

// ago: whole seconds before the moment the SQL runs.
interface Row {
  readonly id: string; readonly by: Name; readonly parent: Row | null; readonly board: string; readonly body: string;
  readonly likes: readonly Name[]; readonly ago: number; readonly lastAgo: number;
}

function replyRows(parent: Row, replies: readonly Reply[], path: string): Row[] {
  return replies.flatMap((reply, index) => {
    const ago = Math.round(parent.ago - reply.after * HOUR);
    const id = path + "." + (index + 1);
    if (ago < MINUTE || ago >= parent.ago) throw new Error("demo reply " + id + " doesn't sit between its parent and now");
    const row: Row = { id, by: reply.by, parent, board: parent.board, body: reply.body, likes: reply.likes, ago, lastAgo: ago };
    return [row, ...replyRows(row, reply.replies, id)];
  });
}

// Every post, oldest first: ids then grow with time, which "newest" sorts and
// reply paging rely on, and a parent always lands before its replies.
export function postRows(threads: readonly Thread[] = THREADS): Row[] {
  return threads.flatMap((thread, index) => {
    const ago = Math.round(thread.daysAgo * DAY);
    if (ago > WINDOW_DAYS * DAY) throw new Error("demo thread " + (index + 1) + " is older than " + WINDOW_DAYS + " days");
    const root: Row = { id: String(index + 1), by: thread.by, parent: null, board: thread.board, body: thread.body, likes: thread.likes, ago, lastAgo: ago };
    const replies = replyRows(root, thread.replies, root.id);
    // Any reply, nested ones too, bumps the thread and nothing else.
    return [{ ...root, lastAgo: Math.min(ago, ...replies.map((reply) => reply.ago)) }, ...replies];
  }).sort((a, b) => b.ago - a.ago);
}

const postKey = (id: string): string => sqlText(POST_KEY_PREFIX + id);
// m is the marker: no 'running' marker, no rows. CROSS JOIN keeps it the outer
// loop, so on a forum that isn't being seeded nothing else is even read.
const FROM_MARKER = "FROM site_settings m";
const RUNNING = `WHERE m.key = ${sqlText(MARKER_KEY)} AND m.value = 'running'`;
const CLOSE_MARKER = `UPDATE site_settings SET value = 'done' WHERE key = ${sqlText(MARKER_KEY)} AND value = 'running'`;
const names = (list: readonly string[]): string => list.map(sqlText).join(", ");
const joinPost = (alias: string, row: Row): string =>
  `CROSS JOIN users ${alias}u ON ${alias}u.username_key = ${sqlText(row.by)} ` +
  `CROSS JOIN posts ${alias} ON ${alias}.author_id = ${alias}u.id AND ${alias}.idempotency_key = ${postKey(row.id)}`;

function startStatements(): string[] {
  const key = sqlText(MARKER_KEY);
  return [
    CLOSE_MARKER,
    `INSERT INTO site_settings (key, value, updated_at) SELECT ${key}, 'running', unixepoch() ` +
      "WHERE NOT EXISTS (SELECT 1 FROM posts) AND EXISTS (SELECT 1 FROM users WHERE role = 'admin') " +
      `AND NOT EXISTS (SELECT 1 FROM users WHERE username_key IN (${names(MEMBERS.map((member) => member.name))})) ` +
      "ON CONFLICT(key) DO NOTHING",
  ];
}

function settingStatement(key: string, value: string): string {
  return `INSERT INTO site_settings (key, value, updated_at) SELECT ${sqlText(key)}, ${sqlText(value)}, m.updated_at ` +
    `${FROM_MARKER} ${RUNNING} ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`;
}

function settingStatements(): string[] {
  const inviteOnly = settingByKey("invite_only");
  if (!inviteOnly) throw new Error("the invite_only setting is gone, so sign-ups can't be closed");
  return [
    settingStatement(storedKey(inviteOnly.key), String(encodeValue(inviteOnly, true))),
    settingStatement("site_name", FORUM_NAME), // api/branding.ts
  ];
}

// Born v2, like a sign-up (accounts_v2_at = created_at).
function memberStatement(member: DemoMember): string {
  const joined = `m.updated_at - ${member.joinedDaysAgo * DAY}`;
  return "INSERT INTO users (username, username_key, password_salt, password_hash, role, bio, flair, created_at, account_version, accounts_v2_at) " +
    `SELECT ${sqlText(member.name)}, ${sqlText(member.name.toLowerCase())}, ${sqlText(NO_PASSWORD)}, ${sqlText(NO_PASSWORD)}, ` +
    `'member', ${sqlText(member.bio)}, ${sqlText(member.flair)}, ${joined}, 2, ${joined} ${FROM_MARKER} ${RUNNING}`;
}

// Never dated before the owner's own account.
function welcomeStatement(): string {
  const at = `MAX(o.created_at, m.updated_at - ${WINDOW_DAYS * DAY})`;
  return "INSERT INTO posts (author_id, body, visibility, created_at, last_activity_at, board, pinned_at, idempotency_key) " +
    `SELECT o.id, ${sqlText(WELCOME_BODY)}, 'public', ${at}, ${at}, 'updates', m.updated_at, ${postKey("welcome")} ` +
    `${FROM_MARKER} CROSS JOIN users o ON o.role = 'admin' ${RUNNING}`;
}

// The reply tallies (0151) fill themselves from the insert trigger.
function postStatement(row: Row): string {
  return "INSERT INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at, board, idempotency_key) " +
    `SELECT u.id, ${row.parent ? "p.id" : "NULL"}, ${sqlText(row.body)}, 'public', m.updated_at - ${row.ago}, ` +
    `m.updated_at - ${row.lastAgo}, ${sqlText(row.board)}, ${postKey(row.id)} ` +
    `${FROM_MARKER} CROSS JOIN users u ON u.username_key = ${sqlText(row.by)} ` +
    `${row.parent ? joinPost("p", row.parent) + " " : ""}${RUNNING}`;
}

function likeStatements(row: Row): string[] {
  if (row.likes.includes(row.by)) throw new Error("demo post " + row.id + " likes itself");
  return row.likes.map((name, index) => {
    const ago = Math.max(0, row.ago - (index + 1) * LIKE_GAP_SECONDS);
    return "INSERT INTO reactions (post_id, user_id, value, created_at) " +
      `SELECT p.id, u.id, 'like', m.updated_at - ${ago} ${FROM_MARKER} ` +
      `CROSS JOIN users u ON u.username_key = ${sqlText(name)} ${joinPost("p", row)} ${RUNNING}`;
  });
}

function pollStatements(rows: readonly Row[]): string[] {
  const root = rows.find((row) => row.parent === null && row.body.startsWith(POLL.thread));
  if (!root) throw new Error("the poll has no thread");
  const from = `${FROM_MARKER} ${joinPost("p", root)}`;
  return [
    `INSERT INTO polls (post_id, question, created_at) SELECT p.id, ${sqlText(POLL.question)}, p.created_at ${from} ${RUNNING}`,
    ...POLL.options.flatMap((option, index) => [
      "INSERT INTO poll_options (poll_id, label, position) " +
        `SELECT q.id, ${sqlText(option.label)}, ${index + 1} ${from} CROSS JOIN polls q ON q.post_id = p.id ${RUNNING}`,
      "INSERT INTO poll_votes (poll_id, user_id, option_id, voted_at) " +
        `SELECT q.id, u.id, o.id, p.created_at + ${(index + 1) * HOUR} ${from} CROSS JOIN polls q ON q.post_id = p.id ` +
        `CROSS JOIN poll_options o ON o.poll_id = q.id AND o.position = ${index + 1} ` +
        `CROSS JOIN users u ON u.username_key IN (${names(option.votes)}) ${RUNNING}`,
    ]),
  ];
}

export function demoStatements(): string[] {
  const rows = postRows();
  return [
    ...startStatements(),
    ...settingStatements(), // first, so sign-ups close before anything shows
    ...MEMBERS.map(memberStatement),
    welcomeStatement(),
    ...rows.map(postStatement),
    ...rows.flatMap(likeStatements),
    ...pollStatements(rows),
    CLOSE_MARKER,
  ];
}

export const demoSql = (): string => demoStatements().join(";\n") + ";\n";

if (import.meta.main) process.stdout.write(demoSql());
