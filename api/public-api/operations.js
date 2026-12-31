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

// Every address a guest or an API key can reach, and everything it can answer.
// This one list does two jobs: a key is only let in where `key` says so
// (api/core/key-access.js), and /openapi.json is made from it (api/openapi.js).
// tests/helpers/contract.js holds every answer the test forum gives against it.
//
//   key       the scope a key needs; without it no key gets in
//   query     what can go after the "?", and `needs` names the ones that must
//   body      the JSON to send
//   answers   status -> shape, null for no body, or the media type of a file
//   errors    the refusals of its own; every address also has COMMON_ERRORS
import {
  BOARD_NAMES, Schema, always, date, list, map, maybe, note, shape, text, whole, words, yesNo,
} from "./shapes.js";

export const COMMON_ERRORS = Object.freeze([401, 403, 429, 500, 503]);
const BODY_ERRORS = Object.freeze([400, 413, 415]);

/** The scope for editing or deleting your own post: "post" for a post, "reply" for a reply. */
export const OWN_TEXT = "post or reply";

const id = { type: "integer", minimum: 1 };
const board = words(...BOARD_NAMES);
const ids = note("post ids, separated by commas", text);
const picture = "image/*";
const ok = shape({ ok: always(true) });
const listOf = (name, schema) => shape({ [name]: list(schema) });
const tags = listOf("tags", Schema.Tag);

const op = (method, path, name, summary, details) => Object.freeze({ method, path, name, summary, errors: [], ...details });
const get = (path, name, summary, answer, details = {}) => op("GET", path, name, summary, { answers: { 200: answer }, ...details });
const send = (method, path, name, summary, body, answers, details = {}) =>
  op(method, path, name, summary, { body, answers, ...details, errors: [...new Set([...(body ? BODY_ERRORS : details.key ? [415] : []), ...(details.errors ?? [])])] });

const read = { key: "read" };
const gone = { errors: [404] };

const READING = [
  get("/api/posts", "listPosts", "Posts, newest activity first. The suggestions board goes by score.",
    shape({ posts: list(Schema.FeedPost), nextBefore: note("send it back as `before` for the next page", { type: ["string", "integer", "null"] }) }), {
      ...read,
      query: { board, before: text, sort: words("new"), unanswered: words("1"), mine: note("only your own posts", words("1")) },
      errors: [400],
    }),
  get("/api/posts/{id}", "getPost", "One post or reply with its newest replies", Schema.PostDetail, { ...read, ...gone }),
  get("/api/posts/{id}/replies", "listReplies", "Older replies to a post, 100 at a time, or the ones around a reply, a time, a member's reply or a text",
    shape({
      replies: list(Schema.Reply), nextBefore: maybe(whole),
      "nextAfter?": note("send it back as `after` for the replies that follow", maybe(whole)),
      "target?": note("the reply a jump led to; under is the reply it hangs on, null when that's the post itself", maybe(shape({ id: whole, under: maybe(whole) }))),
    }), {
      ...read,
      query: {
        before: id, after: id, around: id, at: note("a time in seconds since 1970", whole), by: note("a username", text), word: note("up to 100 characters", text),
        past: note("with by or word: go on from this reply", id), dir: note("with by or word", words("next", "prev")), limit: note("1 to 100", whole),
      },
      errors: [400, 404],
    }),
  get("/api/posts/{id}/edits", "listEdits", "Every earlier version of a post", listOf("edits", shape({ body: text, editedAt: date })), { ...read, ...gone }),
  get("/api/posts/{id}/fediverse-replies", "listOutsideReplies", "Replies and likes that people on other servers (the fediverse) left on a post",
    shape({ items: list(Schema.OutsidePost), likes: whole }), { ...read, ...gone }),
  get("/api/fediverse/boards/{board}", "listOutsidePosts", "Posts that people on other servers sent to a board", listOf("items", Schema.OutsidePost), { ...read, ...gone }),
  get("/api/fediverse/remote-posts/{id}", "getOutsidePost", "One of those, with its replies", shape({ post: Schema.OutsidePost, replies: list(Schema.OutsidePost) }), { ...read, ...gone }),
  get("/api/posts/{id}/tags", "listPostTags", "The tags on a post", tags, { ...read, ...gone }),
  get("/api/posts/{id}/suggested", "listSuggestedPosts", "Posts that go with this one",
    listOf("posts", shape({ id: whole, board: text, lastActivityAt: maybe(date), author: text, excerpt: text })), { ...read, ...gone }),
  get("/api/posts/{id}/translation", "translatePost", "A post in another language, by a small AI model",
    shape({ translation: maybe(shape({ body: text, from: text, to: text })), "resting?": yesNo, "capped?": yesNo }),
    { query: { from: text, to: text }, errors: [400, 404] }),
  get("/api/search", "search", "Members and posts with these words, and replies when you ask for them",
    shape({ users: list(Schema.User), posts: list(Schema.FeedPost), "replies?": list(Schema.FoundReply) }), {
      ...read,
      query: {
        q: { type: "string", maxLength: 100 }, by: note("only this member's posts", text), in: words("replies"),
        since: words("any", "week", "month", "year"), sort: words("relevant", "new"),
      },
      errors: [400],
    }),
  get("/api/search/full", "searchWords", "Search every word of every post",
    shape({
      terms: list(text),
      posts: list(shape({ id: whole, threadId: whole, parentId: maybe(whole), board: text, createdAt: date, author: text, excerpt: text })),
      nextCursor: maybe(text),
    }), { ...read, query: { q: text, sort: text, cursor: text }, errors: [400, 404] }),
  get("/api/list-filter", "filterPosts", "Posts by a filter, like \"board:help solved:no after:2026-01-01\"",
    shape({ rows: list(Schema.PostRow), hasMore: yesNo, ignored: list(text), page: whole }), { ...read, query: { q: text, page: whole }, errors: [400, 404] }),
  get("/api/top-lists", "listTopPosts", "The most liked posts",
    shape({ rows: list(Schema.PostRow), hasMore: yesNo, period: text, page: whole }), { ...read, query: { period: text, page: whole }, errors: [400, 404] }),
  get("/api/tags", "listTags", "Every tag", tags, read),
  get("/api/tags/{slug}/posts", "listPostsWithTag", "Posts with a tag",
    shape({
      tag: Schema.Tag,
      threads: list(shape({ id: whole, excerpt: text, board: text, authorName: text, replyCount: whole, createdAt: date, lastActivityAt: maybe(date) })),
      nextBefore: maybe(whole),
    }), { ...read, query: { before: id }, errors: [400, 404] }),
  get("/api/post-reactions", "listEmojiReactions", "The emoji reactions on up to 50 posts",
    shape({ reactions: map(list(shape({ emoji: text, "count?": whole, mine: yesNo }))) }), { ...read, query: { posts: ids }, needs: ["posts"], errors: [400, 404] }),
  get("/api/post-votes", "listVotes", "The votes on posts on the help board, and your own",
    shape({ "scores?": map(whole), mine: map(whole), votable: list(whole), own: list(whole), canVote: yesNo }), { ...read, query: { posts: ids }, errors: [400, 404] }),
  get("/api/solved", "getSolved", "Which reply answered a post (`post`), or which of these posts are solved (`posts`). Send one of the two.",
    { anyOf: [
      shape({ eligible: yesNo, canMark: yesNo, "solved?": yesNo, answerId: maybe(whole) }),
      shape({ solved: list(whole) }),
    ] }, { ...read, query: { post: id, posts: ids }, errors: [400, 404] }),
  get("/api/wiki-posts", "listWikiPosts", "Which of these posts anyone may edit",
    shape({ wiki: list(whole), canEdit: list(whole), canToggle: list(whole) }), { ...read, query: { posts: ids }, needs: ["posts"], errors: [400, 404] }),
  get("/api/policy", "getPolicy", "Whether a post is a policy, and how many members accepted it",
    shape({ policy: maybe(shape({ version: whole, acceptedCount: whole, accepted: yesNo })), canManage: yesNo, canAccept: yesNo }),
    { ...read, query: { post: id }, needs: ["post"], errors: [400, 404] }),
  get("/api/post-timers", "listTimers", "When a post opens or closes by itself", listOf("timers", shape({ kind: text, at: date })),
    { ...read, query: { post: id }, needs: ["post"], errors: [400, 404] }),
  get("/api/published-pages", "getPublishedAddress", "The page address of a post, if it has one", shape({ slug: maybe(text), canPublish: yesNo }),
    { ...read, query: { post: id }, needs: ["post"], errors: [400, 404] }),
  get("/api/published-pages/{slug}", "getPublishedPage", "A post that was made into a page",
    shape({ page: shape({ slug: text, postId: whole, title: text, body: text, author: shape({ username: maybe(text) }), createdAt: date, publishedAt: date }) }), { ...read, ...gone }),
  get("/api/traditions/showcase", "listShowcase", "The newest pictures on the showcase board",
    listOf("items", shape({ id: whole, body: text, authorName: text, createdAt: date, image: shape({ id: text, version: text, mime: text }) })), read),
  get("/api/attachments/{file}", "getAttachment", "A picture on a post, or a Polytoria world (application/x-poly-world)", "*/*", { ...read, query: { v: text }, ...gone }),
];

const PEOPLE = [
  get("/api/users/{name}", "getProfile", "A member's profile, by name", Schema.Profile, { ...read, ...gone }),
  get("/api/users/{id}/threads", "listPostsOfMember", "A member's newest posts",
    listOf("threads", shape({ id: whole, body: text, board: text, createdAt: date })), { ...read, ...gone }),
  get("/api/users/{id}/wall", "listWall", "The notes on a member's wall", listOf("wall", Schema.WallNote), { ...read, ...gone }),
  get("/api/users/{id}/profile.css", "getProfileStyle", "A member's own approved styles", "text/css", { ...read, ...gone }),
  get("/api/user-card/{name}", "getUserCard", "A short version of a profile", Schema.UserCard, { ...read, ...gone }),
  get("/api/user-summary/{name}", "getUserSummary", "A member's best posts and numbers", Schema.UserSummary, { ...read, ...gone }),
  get("/api/user-directory", "listMembers", "Every member, 50 at a time",
    shape({
      order: text, period: text, page: whole, name: text, more: yesNo,
      members: list(shape({ id: whole, username: text, posts: whole, replies: whole, "likesReceived?": whole, "likesGiven?": whole, joinedAt: date })),
    }), {
      ...read,
      query: { order: words("likes_received", "likes_given", "posts", "replies", "joined"), period: words("all", "year", "month", "week"), page: whole, name: text },
      errors: [404],
    }),
  get("/api/user-fields", "listProfileFields", "The extra questions on a profile",
    listOf("fields", shape({ id: whole, label: text, kind: text, showOnProfile: yesNo })), { ...read, ...gone }),
  get("/api/user-fields/u/{name}", "getProfileAnswers", "A member's public answers to them",
    shape({ available: yesNo, fields: list(shape({ id: whole, label: text, kind: text, value: text })) }), { ...read, ...gone }),
  get("/api/leaderboard", "getLeaderboard", "The members who do the most", Schema.Leaderboard, { ...read, query: { period: words("month", "year", "all") } }),
  get("/api/presence", "listOnline", "Who is here right now", shape({ now: whole, online: list(shape({ id: whole, username: text, role: text })) }), read),
  get("/api/avatars/{id}", "getAvatar", "A member's picture", picture, { ...read, query: { v: text }, ...gone }),
];

const FORUM = [
  get("/api/about", "getAbout", "What this forum is, who runs it and how big it is",
    shape({
      name: text, description: text, staff: list(shape({ id: whole, username: text, role: text })),
      stats: shape({ topics: whole, topicsWeek: whole, replies: whole, repliesWeek: whole, members: whole }),
    }), { ...read, ...gone }),
  get("/api/rules", "getRules", "The rules", shape({ rules: text, updatedAt: maybe(date) }), read),
  get("/api/banner", "getBanner", "The post staff put at the top of every page",
    shape({ banner: maybe(shape({ postId: whole, author: text, excerpt: text })) }), { ...read, ...gone }),
  get("/api/emoji", "listEmoji", "The forum's own emoji", listOf("emoji", shape({ name: text, url: text })), read),
  get("/api/emoji/i/{file}", "getEmoji", "One of them, as a picture", picture, { ...read, query: { v: text }, ...gone }),
  get("/api/gifs", "listGifs", "The forum's GIFs", listOf("gifs", shape({ id: text, url: text, useCount: whole })), read),
  get("/api/gifs/{file}", "getGif", "One of them, as a picture", picture, { ...read, query: { v: text }, ...gone }),
  get("/api/version", "getVersion", "The version that is running", shape({ version: text, commit: text })),
  get("/api/version/schema", "getSchemaVersion", "The database migrations this forum has", listOf("migrations", text)),
  get("/api/site", "getSiteSettings", "What is switched on, and the settings a page needs", shape({ modules: list(text), settings: map({}) })),
  get("/api/branding", "getBranding", "The forum's name, tagline and footer",
    shape(Object.fromEntries([
      ["name", text], ["tagline", text], ["footer", text],
      ...["saved", "defaults"].map((part) => [part, shape({ name: text, tagline: text, footer: text })]),
      ["limits", shape({ name: whole, tagline: whole, footer: whole })],
    ]))),
  get("/api/site-texts", "getSiteTexts", "The words the owner changed", shape({ locale: text, texts: map(text), fallback: map(text) }), { query: { locale: text }, ...gone }),
  get("/api/sidebar-links", "listSidebarLinks", "The extra links in the menu",
    shape({
      community: list(shape({ id: whole, label: text, href: text })), mine: maybe(list(shape({ id: whole, label: text, href: text }))),
      canManageCommunity: yesNo, max: shape({ community: whole, mine: whole }),
    }), gone),
  get("/api/welcome", "getWelcome", "The welcome message for new members", shape({ banner: maybe(shape({ text, name: maybe(text) })) }), gone),
  get("/api/board-watch", "getWatchedBoards", "The boards you watch or mute; nothing for a guest", shape({ signedIn: yesNo, levels: map(text) }), gone),
  get("/api/experiments", "getExperiments", "Which side of each experiment you're on; nothing for a guest", shape({ arms: map(text) }), gone),
  get("/api/translate-models/index", "listTranslateModels", "The files a browser needs to translate posts by itself", map({}), { errors: [404, 502] }),
  get("/api/translate-models/worker.js", "getTranslateWorker", "The script that runs them", "text/javascript", { errors: [404, 502] }),
  get("/api/translate-models/{pair}/{hash}/{file}", "getTranslateModel", "One of those files", "*/*", { errors: [404, 502] }),
  ...["copyright", "privacy", "take-it-down", "terms"].map((page) =>
    get(`/api/legal/${page}`, `getLegal${page.split("-").map((word) => word[0].toUpperCase() + word.slice(1)).join("")}`, `The ${page.replaceAll("-", " ")} page`, Schema.LegalPage)),
];

const password = { type: "string", minLength: 12, maxLength: 128 };
const tokenBody = shape({ token: note("from the link in the email", text) });
const age = note("the birth date the form asked for", { type: "object" });
const consent = shape({
  "country?": note("two letters. Needed when the server can't tell it from your connection", text),
  "agree?": note("true, needed everywhere but in the countries GET /api/auth/consent lists", yesNo),
  "terms?": note("in those countries: true for this one, privacy and overseas each", yesNo), "privacy?": yesNo, "overseas?": yesNo,
});
const region = note("the state, needed in the US", text);
const signedIn = { 200: Schema.SignedIn };
const csrf = { csrf: true };

// These start from GET /api/session: it gives a guest a cookie and a csrfToken,
// and every write sends both back. A key never gets in here.
const SIGNING_IN = [
  get("/api/session", "getSession", "Who you are. Gives a guest the cookie and the csrfToken that writes need.",
    shape({
      user: maybe(shape({
        id: whole, username: text, role: text, bio: text, avatarStatus: maybe(text), avatarUrl: maybe(text), totpEnabled: yesNo, joinedAt: maybe(date),
        invitedBy: maybe(text),
        accountsV2: shape({ version: whole, deadline: whole, deadlinePassed: yesNo, limited: yesNo }),
        autoTranslate: yesNo, facts: shape({ missing: list(text), held: yesNo }),
        "onboarding?": shape({ postCount: whole, profileDefault: yesNo, startHereId: maybe(whole), "needsRecoveryEmail?": yesNo }),
      })),
      csrfToken: text,
      "unreadNotifications?": whole,
    })),
  send("POST", "/api/auth/login", "signIn", "Sign in. With two-step on you get a challenge for POST /api/auth/totp instead of a session.",
    shape({ username: text, password: text }),
    { 200: { anyOf: [Schema.SignedIn, shape({ totpRequired: always(true), challenge: text })] } }, { ...csrf, errors: [409] }),
  send("POST", "/api/auth/totp", "signInWithCode", "The second step: the code from an authenticator app, or a backup code",
    shape({ challenge: text, code: text }), signedIn, { ...csrf, errors: [409] }),
  send("POST", "/api/auth/passkey/options", "startPasskey", "Start signing in with a passkey", null,
    { 200: shape({ rpId: text, challenge: text, timeout: whole, userVerification: text, "allowCredentials?": list({ type: "object" }), "extensions?": { type: "object" } }) }, csrf),
  send("POST", "/api/auth/passkey", "signInWithPasskey", "Finish signing in with a passkey", shape({ response: { type: "object" } }), signedIn, { ...csrf, errors: [409] }),
  send("POST", "/api/auth/register", "signUp", "Make an account",
    shape({ username: text, password, age, consent, "region?": region, "inviteCode?": text }),
    { 201: Schema.SignedIn, 202: note("an admin looks at new accounts first", shape({ user: { type: "null" }, approval: words("pending"), message: text })) },
    { ...csrf, errors: [409] }),
  get("/api/auth/consent", "getSignupConsent", "Your country as the server sees it, and where sign-up asks one thing at a time",
    shape({ country: text, itemizedCountries: list(text) })),
  get("/api/auth/recovery", "getRecovery", "Whether this forum can send a password link", shape({ available: yesNo })),
  send("POST", "/api/auth/password/forgot", "askForPasswordLink", "Ask for a password link by email. The answer never says whether the account exists.",
    shape({ identity: note("a username or an email address", text) }), { 200: ok }, csrf),
  send("POST", "/api/auth/password/reset", "resetPassword", "Set a new password with that link",
    shape({ token: text, password, "code?": note("a two-step code, when two-step is on", text) }), { 200: shape({ reset: always(true) }) }, { ...csrf, errors: [409] }),
  send("POST", "/api/auth/email/verify", "verifyEmail", "Confirm an email address with the link that was sent to it",
    tokenBody, { 200: shape({ verified: always(true), email: text }) }, { ...csrf, errors: [409] }),
  send("POST", "/api/auth/claim", "claimAccount", "Set a password on an account that was brought over from an old forum",
    shape({ token: text, password }), { 200: shape({ username: text }) }, { ...csrf, errors: [404, 409] }),
  send("POST", "/api/auth/owner-recovery", "recoverOwner", "Get the owner's account back with the recovery key",
    shape({ key: text, username: text, password }), { 200: shape({ recovered: always(true), username: text }) }, { ...csrf, errors: [404, 409] }),
  get("/api/setup/status", "getSetupStatus", "Whether this forum still needs an owner",
    shape({ required: yesNo, secretConfigured: yesNo, passwordSecurityConfigured: yesNo, selfHosted: yesNo })),
  send("POST", "/api/setup", "setUpForum", "Make the owner's account on a new forum",
    shape({ setupKey: text, username: text, password, "siteName?": text, "locale?": text, "region?": region, "age?": age, "consent?": consent }),
    { 201: Schema.SignedIn }, { ...csrf, errors: [409] }),
];

const KIDS = [
  send("POST", "/api/auth/kid-request", "askForKidAccount", "Ask for a kid account",
    shape({ "country?": text, "region?": text, "age?": age, parentEmail: text }), { 202: shape({ code: text, days: whole }) }, { ...csrf, errors: [404, 409, 502] }),
  send("POST", "/api/auth/kid-setup", "setUpKidAccount", "Finish a kid account that was approved",
    shape({ token: text, username: text, password }), { 201: Schema.SignedIn }, { ...csrf, errors: [404, 409, 410] }),
  get("/api/kids/consent", "getConsentForm", "The form behind a consent link",
    shape({ code: text, status: text, inbox: text, publicPostsOk: yesNo, dmsOk: yesNo, expiresAt: maybe(date), notice: text }),
    { query: { token: text }, needs: ["token"], errors: [404, 410] }),
  send("POST", "/api/kids/consent", "saveConsentChoices", "Save the choices on that form",
    shape({ token: text, agree: yesNo, publicPosts: yesNo, "dms?": yesNo }), { 200: shape({ code: text, inbox: text, form: text }) }, { ...csrf, errors: [404, 410] }),
  send("POST", "/api/kids/parent/link", "askForParentLink", "Ask for the parent page's link by email. The answer is always the same.",
    shape({ username: text }), { 200: ok }, csrf),
  get("/api/kids/parent", "getParentPage", "The page behind a parent's link, with the account's own data",
    shape({
      username: text, status: text,
      consents: list(shape({ method: text, publicPostsOk: yesNo, dmsOk: yesNo, consentedAt: maybe(date) })),
      changes: list(shape({ change: text, by: text, at: maybe(date) })),
      data: note("the same file as \"download my data\"", map({})),
    }), { query: { token: text }, needs: ["token"], errors: [410] }),
  send("POST", "/api/kids/parent", "changeKidAccount", "Change the account from that page",
    shape({ token: text, action: words("suspend", "resume", "turned_13", "delete"), "confirm?": yesNo }), { 200: shape({ ok: always(true), done: text }) }, { ...csrf, errors: [409, 410] }),
];

const HELP = [
  send("POST", "/api/appeals", "appeal", "Appeal a ban without signing in",
    shape({ username: text, password: text, body: text, "code?": note("a two-step code, when two-step is on", text) }),
    { 201: shape({ appeal: shape({ id: whole, status: text }) }) }, { ...csrf, errors: [409] }),
  send("POST", "/api/take-it-down", "askToTakeDown", "Ask for a private picture of somebody to be taken down",
    shape({ locations: text, "details?": text, actingFor: text, goodFaith: always(true), signature: text, contact: text }),
    { 201: shape({ id: whole, dueAt: date }) }, csrf),
  send("POST", "/api/vitals", "sendPageSpeed", "How fast a page loaded, without anything about who loaded it",
    shape({ route: text, metrics: map({ type: "number" }) }), { 204: null }, { errors: [404] }),
  send("POST", "/api/client-errors", "sendPageError", "An error a page ran into, without anything about who saw it",
    shape({ route: text, kind: text, message: text, stack: text, build: text }), { 204: null }),
];

const WRITING = [
  send("POST", "/api/posts", "createPost", "Make a post. Send an Idempotency-Key header and a second try never posts twice.",
    shape({ body: text, "board?": board }),
    {
      200: note("this Idempotency-Key was used before; here is the post it made", shape({ id: whole })),
      201: shape({ id: whole }),
      202: note("it waits for a moderator", shape({ id: whole, held: always(true) })),
    }, { key: "post", errors: [409, 410, 422] }),
  send("PATCH", "/api/posts/{id}", "editPost", "Change your own post or reply",
    shape({ body: text }), { 200: shape({ id: whole, editedAt: maybe(date) }) }, { key: OWN_TEXT, errors: [404, 409, 422] }),
  send("DELETE", "/api/posts/{id}", "deletePost", "Delete your own post, with its replies, or your own reply",
    null, { 200: shape({ deleted: always(true) }) }, { key: OWN_TEXT, errors: [404, 409] }),
  send("PUT", "/api/posts/{id}/tags", "tagPost", "Set the tags on your own post", shape({ tagIds: list(whole) }), { 200: tags }, { key: "post", errors: [404] }),
  send("POST", "/api/posts/{id}/poll", "createPoll", "Put a poll on your own post",
    shape({ question: text, options: list(text), "closesIn?": note("seconds from now", maybe(whole)) }), { 201: ok }, { key: "post", errors: [404, 409] }),
  send("PATCH", "/api/posts/{id}/poll", "changePoll", "Close your own poll, or move its closing time",
    { ...shape({ "closed?": yesNo, "closesIn?": maybe(whole) }), minProperties: 1 }, { 200: shape({ ok: always(true), "closed?": yesNo, "closesAt?": maybe(date) }) }, { key: "post", errors: [404, 409] }),
  send("POST", "/api/posts/{id}/replies", "createReply", "Reply to a post or a reply. Takes an Idempotency-Key too.",
    shape({ body: text }),
    {
      200: note("this Idempotency-Key was used before; here is the reply it made", shape({ id: whole })),
      201: shape({ id: whole }),
      202: note("it waits for a moderator", shape({ id: whole, held: always(true) })),
    }, { key: "reply", errors: [404, 409, 410, 422, 423] }),
];

const react = { key: "react", errors: [400, 404, 409] };
const onPost = { ...react, query: { post: id }, needs: ["post"] };
const vote = shape({ ok: always(true), "score?": whole, mine: maybe(whole) });
const REACTING = [
  send("PUT", "/api/posts/{id}/reaction", "likePost", "Like or dislike a post", shape({ value: words("like", "dislike") }), { 200: ok }, react),
  send("DELETE", "/api/posts/{id}/reaction", "unlikePost", "Take that back", null, { 200: ok }, react),
  send("PUT", "/api/post-reactions", "addEmojiReaction", "React to a post with an emoji", shape({ emoji: text }), { 200: shape({ ok: always(true), emoji: text }) }, onPost),
  send("DELETE", "/api/post-reactions", "removeEmojiReaction", "Take your emoji off a post", null, { 200: ok }, onPost),
  send("PUT", "/api/post-votes", "voteOnPost", "Vote a post on the help board up or down", shape({ direction: words("up", "down") }), { 200: vote }, onPost),
  send("DELETE", "/api/post-votes", "removeVote", "Take that vote back", null, { 200: vote }, onPost),
  send("PUT", "/api/posts/{id}/poll", "votePoll", "Vote in a poll", shape({ optionId: whole }), { 200: ok }, react),
  send("DELETE", "/api/posts/{id}/poll", "unvotePoll", "Take that vote back", null, { 200: ok }, react),
];

const alerts = { key: "notifications" };
const NOTICES = [
  get("/api/me/notifications", "listNotifications", "Your newest 50 notifications", listOf("notifications", Schema.Notification), alerts),
  send("POST", "/api/me/notifications/{id}/read", "readNotification", "Mark one as read", null, { 200: ok }, { ...alerts, ...gone }),
  send("POST", "/api/me/notifications/read-all", "readAllNotifications", "Mark all of them as read", null, { 200: ok }, alerts),
  send("POST", "/api/me/notifications/read-thread/{id}", "readPostNotifications", "Mark the ones about one post as read", null, { 200: ok }, { ...alerts, ...gone }),
];

const saves = { key: "saves", ...gone };
const onlyPosts = { ...saves, errors: [400, 404] };
const saved = (field) => ({ 200: shape({ ok: always(true), [field]: yesNo }) });
const SAVING = [
  get("/api/me/bookmarks", "listBookmarks", "The posts you saved", shape({ bookmarks: list(Schema.SavedPost), nextBefore: maybe(text) }),
    { key: "saves", query: { before: text }, errors: [400] }),
  send("PUT", "/api/posts/{id}/bookmark", "savePost", "Save a post", null, saved("bookmarked"), saves),
  send("DELETE", "/api/posts/{id}/bookmark", "unsavePost", "Take it off your saved posts", null, saved("bookmarked"), saves),
  send("POST", "/api/posts/{id}/subscribe", "followPost", "Hear about new replies on a post", null, saved("subscribed"), onlyPosts),
  send("DELETE", "/api/posts/{id}/subscribe", "unfollowPost", "Stop hearing about them", null, saved("subscribed"), onlyPosts),
  send("PUT", "/api/posts/{id}/mute", "mutePost", "No notifications about a post at all", null, saved("muted"), onlyPosts),
  send("DELETE", "/api/posts/{id}/mute", "unmutePost", "Back to normal", null, saved("muted"), onlyPosts),
];

const KEY = [
  get("/api/key/whoami", "whoAmI", "Whose key this is, and what it may do",
    shape({ id: whole, username: text, role: words("member", "admin", "owner"), scopes: list(text) }), { key: "whoami", errors: [404, 405] }),
  get("/api/key/unread", "countUnread", "How many notifications you haven't read", shape({ unread: whole }), { key: "unread", errors: [404, 405] }),
];

/** Groups, in the order the documents show them. */
export const GROUPS = Object.freeze({
  "Your key": KEY,
  Reading: READING,
  Members: PEOPLE,
  "The forum": FORUM,
  Posting: WRITING,
  Reacting: REACTING,
  Notifications: NOTICES,
  "Saved posts": SAVING,
  "Signing in": SIGNING_IN,
  "Kid accounts": KIDS,
  "Getting help": HELP,
});

export const OPERATIONS = Object.freeze(Object.entries(GROUPS).flatMap(([group, operations]) =>
  operations.map((operation) => Object.freeze({ ...operation, group }))));

const postData = shape({
  id: whole, threadId: note("the post at the top", whole), parentId: note("what it answers, or null for a post", maybe(whole)),
  board: text, author: note("a username", text), path: note("the page, on this forum", text),
});
/** What a webhook sends: name -> what happened and the shape of `data` (api/webhook-calls.js). */
export const EVENTS = Object.freeze({
  "post.created": { summary: "Somebody made a post", data: postData },
  "reply.created": { summary: "Somebody replied, anywhere on the forum", data: postData },
  "mention.created": { summary: "Somebody wrote your @name", data: postData },
  "report.created": { summary: "Somebody reported a post or a profile. Only for admins.", data: shape({ id: whole, about: words("post", "profile") }) },
  ping: { summary: "You pressed \"send a test\" in the settings", data: shape({}) },
});

const PARTS = Object.freeze({ id: "[0-9]+" });
const patternOf = (path) => new RegExp("^" + path.replaceAll(".", "\\.").replace(/\{([^}]+)\}/g, (_, name) => PARTS[name] ?? "[^/]+") + "$");
const FINDERS = OPERATIONS.map((operation) => ({ operation, pattern: patternOf(operation.path) }));
// An address without a {part} wins from one with.
const FIXED = new Map(FINDERS.filter(({ operation }) => !operation.path.includes("{")).map(({ operation }) => [`${operation.method} ${operation.path}`, operation]));
const VARYING = FINDERS.filter(({ operation }) => operation.path.includes("{"));

/** The operation behind a request, or null. */
export const operationFor = (method, path) =>
  FIXED.get(`${method} ${path}`) ?? VARYING.find(({ operation, pattern }) => operation.method === method && pattern.test(path))?.operation ?? null;
