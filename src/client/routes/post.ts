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

// v4.0 plan 4 Task 4: the post-detail concern — the conversation route, the
// mini reply composers and sub-reply cascades, the quote prefill, the edit
// flow (swap form, submit, history), and the attachment lightbox. Bodies
// moved verbatim out of app.js; bare renderRoute calls inside moved bodies
// re-read the boot state (state.renderRoute). The card actions common to
// several surfaces (reaction/bookmark/subscribe/suggestion status) live in
// composer.js, and the report dialog in routes/reports.js.
import { api } from "../api.ts";
import { addHeading, attachmentLightbox, element, mainContent, setMessage } from "../dom.ts";
import { addText } from "../forms.ts";
import { state } from "../state.ts";
import {
  closeEditForm,
  editHasUnsavedChanges,
  createPostCard,
  createSubReplyContainer,
  openEditForm,
  renderEditHistoryPanel,
} from "../render.ts";
import type { RenderPost } from "../render.ts";
import { createComposer } from "./composer.ts";
import { t, tn } from "../i18n.ts";
import { prefillQuote } from "../quotes.ts";
import { applyCatchUp } from "../catch-up.ts";
import { createThreadGlance, summarizeThread } from "../thread-glance.ts";
import { markThreadStarterReplies, threadStarterId } from "../thread-starter.ts";
import { bindPostKeys, createPostKeysHint } from "../post-keys.ts";
import { createShortcutSheet } from "../shortcut-sheet.ts";
import {
  createFirstPostJump, createLatestReplyJump, createMyReplyJump, createNextAuthorReplyJump,
} from "../latest-reply.ts";
import { createReplyFilter, refreshReplyFilter } from "../reply-filter.ts";
import { selectedQuoteText } from "../quote-selection.ts";
import { openLightbox } from "../lightbox.ts";
import { anchorReplyCard, bindReplyHashChange, highlightReplyFromHash } from "../reply-anchor.ts";
import { startReadingProgress } from "../reading-progress.ts";
import { createShareButton, shareMenuOffersCopyLink } from "../share.ts";
import { createSlowModeForm, createSlowModeNote, slowModePath } from "../slow-mode.ts";
import { createMoveBoardControl } from "../move-board.ts";
import { loadPostTimers } from "../post-timers.ts";
import { attachEmojiReactions } from "../emoji-reactions.ts";
import { attachSolvedControls } from "../solved.ts";
import { attachPolicyControls } from "../policy.ts";
import { attachWhispers } from "../staff-tools.ts";
import { attachWikiControls } from "../wiki-posts.ts";
import { attachBookmarkReminders } from "../bookmark-reminders.ts";
import { attachPostVotes } from "../post-votes.ts";
import { attachPagePublishing } from "../published-pages.ts";
import { attachPostAssign } from "../post-assign.ts";
import { canReplyToThread, createThreadLockNote, createThreadLockReason, stripReplyControls, threadLockPath } from "../thread-lock.ts";
import { createTagChips, createTagEditor, postTagsPath } from "../tags.ts";
import { createThreadOutline } from "../thread-outline.ts";
import { organizeThreadActions, placeInThreadHeader } from "../thread-actions.ts";
import { organizePostActions } from "../post-more.ts";
import { createSuggestedList, suggestedPath, suggestedTopicsOn } from "../suggested-topics.ts";
import { askFastEdit, fastEditOn, planFastEdit } from "../fast-edit.ts";
import { attachComposerMessages, composerMessagesOn } from "../composer-messages.ts";
import { keepForOffline } from "../offline-app.ts";
import { discardReply, pendingReplies } from "../offline-outbox.ts";
import { createPendingReplies } from "../offline-view.ts";

type FieldText = (name: string) => string;

// A thread row is the card shape render.ts draws, plus the slow-mode note.
interface ThreadPost extends RenderPost {
  slowModeSeconds?: unknown;
}

interface PostDetail extends ThreadPost {
  replies: ThreadPost[];
  repliesNextBefore?: unknown;
}

interface RepliesPage {
  replies: ThreadPost[];
  nextBefore?: unknown;
}

interface PostViewer {
  id?: unknown;
  role?: unknown;
}

interface PostRouteContext {
  session: { user: PostViewer | null };
}

interface TagList {
  tags?: { id?: unknown }[];
}

async function renderPostRoute(route: { id: unknown }, context: PostRouteContext, version: number): Promise<void> {
  const main = mainContent();
  const post = await api<PostDetail>(`/api/posts/${String(route.id)}`);
  if (version !== state.renderVersion) return;
  // Kept on this device for reading with no signal (members only).
  keepForOffline(post);
  addHeading(main, t("post.conversationTitle"), 1);
  const rootCard = createPostCard(post, document, context.session.user);
  main.append(rootCard);
  // Slow mode (v5.43): the note for everyone, the setter for staff (roots only).
  const slowNote = createSlowModeNote(document, post.slowModeSeconds);
  if (slowNote) main.append(slowNote);
  const viewer = context.session.user;
  // v5.55: the slow-mode setter rides the root card's Staff menu (below).
  const staffForms: HTMLFormElement[] = [];
  if (!post.parent && (viewer?.role === "owner" || viewer?.role === "admin")) {
    staffForms.push(createSlowModeForm(document, post.id, post.slowModeSeconds));
    // Move to another board (quiet boards): same row style as slow mode, in
    // the Staff menu. Only the board changes; the author gets a friendly bell.
    const moveBoard = createMoveBoardControl(document, post);
    if (moveBoard) staffForms.push(moveBoard);
  }
  // Thread lock (v5.51): the note for everyone; staff also read the reason
  // from the desk route (a failed read just leaves it out).
  const lockNote = createThreadLockNote(document, post.locked);
  if (lockNote) {
    main.append(lockNote);
    if (viewer?.role === "owner" || viewer?.role === "admin") {
      const lock = await api<{ reason?: unknown }>(threadLockPath(post.id)).catch(() => null);
      if (version !== state.renderVersion) return;
      const reasonLine = createThreadLockReason(document, lock?.reason);
      if (reasonLine) main.append(reasonLine);
    }
  }
  // Post timers (A5, module topic-timers): close/reopen notices for
  // everyone, the timers panel for admins (nothing at all while off).
  const timerNodes = await loadPostTimers(document, post, viewer);
  if (version !== state.renderVersion) return;
  if (timerNodes.length) main.append(...timerNodes);
  const lockedForViewer = post.locked === true && !(viewer?.role === "owner" || viewer?.role === "admin");
  // Thread tags (v5.44): chips for everyone on a root; the picker for the
  // author and staff. A failed tag read leaves the page without chips.
  // Perf: the read starts here and never blocks the replies; the chips fill
  // in when it lands, and the picker joins More once the replies are drawn.
  const tagsReady = post.parent
    ? Promise.resolve(null)
    : appendThreadTags(rootCard, post, viewer, version).catch(() => null);
  // The same author-or-staff rule appendThreadTags applies (server re-checks).
  const wantsTagEditor = !post.parent && viewer != null && (viewer.role === "owner" ||
    viewer.role === "admin" || Number(post.author?.id) === Number(viewer.id));
  // Share (v5.34): public root threads only, never for staff viewers.
  const share = createShareButton(document, post, context.session.user);
  // Declutter (v5.55, docs/ia-map.md): root threads keep Like, Dislike, Share
  // and More; the rest of the row moves into More's groups and Staff menu.
  // (canShare already refuses replies, so a reply page never has a Share.)
  // v5.58: one visible Copy link (Share's, when its menu has one) and no
  // Open post link pointing at this very page.
  const organizeActions = (tagEditor: HTMLFormElement | null): void => organizeThreadActions(document, rootCard, {
    postId: post.id, share, tagEditor, staffForms,
    currentPath: location.pathname, shareHasCopyLink: Boolean(share) && shareMenuOffersCopyLink(),
  });
  // A viewer who cannot edit tags never gets a picker: organize now.
  if (!post.parent && !wantsTagEditor) organizeActions(null);
  // v5.95: a reply's own page has no grouped More; it gets the card's ⋯ menu.
  if (post.parent) organizePostActions(document, rootCard);
  // Thread at a glance (wave 2026-11-21): from the posts already loaded.
  if (post.replies.length) {
    main.append(createThreadGlance(document, summarizeThread(post, post.replies), main));
  }
  addHeading(main, t("post.repliesTitle"), 2);
  let replyList: HTMLElement | null = null;
  if (post.replies.length) {
    // J/K post navigation (wave 2026-11-21-8 F3): hint shown only with replies.
    main.append(createPostKeysHint(document));
    // Keyboard shortcuts sheet (wave 2026-11-21-29 F2): closed by default.
    main.append(createShortcutSheet(document));
    replyList = element("div", "post-list replies-list");
    replyList.dataset.repliesFor = String(post.id);
    if (lockedForViewer) replyList.dataset.locked = "true";
    // Link to a reply (wave 5.25 F1): id="reply-<id>" + its own copy link.
    for (const reply of post.replies) {
      const card = createPostCard(reply, document, context.session.user);
      anchorReplyCard(document, card, post.id);
      organizePostActions(document, card);
      replyList.append(card);
    }
    // Thread lock (v5.51): members get no per-card Reply/Quote controls.
    if (lockedForViewer) stripReplyControls(replyList);
    // One "Jump to" control (trim list #1): the latest reply (wave
    // 2026-11-21-9 F3), my reply (wave 2026-11-21-15 F2), the author's next
    // reply (wave 2026-11-21-25 F3) and the first post (wave 2026-11-21-12
    // F3) ride the outline's quick row; each is null when it does not apply.
    const starterId = threadStarterId(post);
    const quickJumps = [
      createLatestReplyJump(document, replyList, post.replies.length),
      createMyReplyJump(document, replyList, post.replies, context.session.user?.id),
      createNextAuthorReplyJump(document, replyList, post.replies, starterId),
      createFirstPostJump(document, rootCard, post.replies.length),
    ];
    // Thread outline (v5.46.0): the reply list on long threads, from the
    // cards just built, under the quick jumps.
    const outline = createThreadOutline(document, post.replies, replyList, {
      accountId: state.currentUser?.id, quickJumps,
    });
    // One toolbar (trim list #14): Jump to and the reply filter (wave 5.5
    // F2; page view only, nothing stored or sent).
    const replyFilter = createReplyFilter(document, replyList, knownReplyTotal(post));
    const tools = [outline, replyFilter].filter(Boolean);
    if (tools.length) {
      const toolbar = element("div", "thread-tools");
      for (const tool of tools) {
        if (tool) toolbar.append(tool);
      }
      main.append(toolbar);
    }
    main.append(replyList);
    // Thread-author chip (wave 2026-11-21-7 F2): the starter's own replies.
    if (starterId) replyList.dataset.starterId = String(starterId);
    markThreadStarterReplies(document, replyList, post.replies, starterId);
  } else {
    addText(document, main, "p", t("post.noReplies"), "empty-state");
  }
  bindPostKeys(main, [rootCard, replyList]);
  // Emoji reactions (C5, module discourse-reactions): one read, not awaited.
  attachEmojiReactions([rootCard, ...(replyList?.children ?? [])], document, viewer).catch(() => {});
  // Solved (C1, module discourse-solved): the answer, its jump and mark buttons.
  attachSolvedControls(rootCard, replyList?.children ?? [], document).catch(() => {});
  // Policy posts (C7, module discourse-policy): the accept box under the post.
  attachPolicyControls(rootCard, document).catch(() => {});
  // Whispers (A7, module whispers): admins only, a note box under the root post.
  attachWhispers(rootCard, viewer, document).catch(() => {});
  // Wiki posts (A6, module wiki-posts): chips, edit and make/stop wiki buttons.
  attachWikiControls([rootCard, ...(replyList?.children ?? [])], document).catch(() => {});
  attachBookmarkReminders([rootCard, ...(replyList?.children ?? [])], document).catch(() => {});
  // Post voting (C3, module discourse-post-voting): vote bars + sort toggle.
  attachPostVotes(rootCard, replyList?.children ?? [], replyList, document).catch(() => {});
  // Published pages (A27, module page-publishing): the page link + staff box.
  attachPagePublishing(rootCard, document, { title: String(post.body ?? "").split("\n").find((line) => line.trim()) ?? "" }).catch(() => {});
  // Assign (discourse-assign, Discourse C2): staff-only "who's on this" box.
  attachPostAssign(rootCard, document, viewer).catch(() => {});
  // "New since your last visit" (wave 2026-11-21): local read marks only.
  applyCatchUp(document, post.id, post.replies, replyList, { accountId: state.currentUser?.id });
  if (post.repliesNextBefore) {
    const olderReplies = element("button", "button button-secondary", t("post.loadOlderReplies"));
    olderReplies.type = "button";
    olderReplies.dataset.action = "load-older-replies";
    olderReplies.dataset.postId = String(post.id);
    olderReplies.dataset.before = String(post.repliesNextBefore);
    main.append(olderReplies);
  }
  // Replies written offline that haven't gone out yet.
  const waiting = createPendingReplies(document, await pendingReplies(post.id), (item) => {
    void discardReply(item.key).then(() => state.renderRoute?.({ name: "post", id: post.id }));
  });
  if (version !== state.renderVersion) return;
  if (waiting) main.append(waiting);
  if (canReplyToThread(post, context.session.user)) {
    const replyPanel = createComposer("reply", t("post.replyPlaceholder"), t("common.reply"), post.id);
    main.append(replyPanel);
    // Composer nudges (Discourse-parity A25, opt-in): one read on first keystroke.
    if (!post.parent && composerMessagesOn(document)) void attachComposerMessages({ panel: replyPanel, postId: post.id });
  }
  // A #reply-<id> hash lands on that reply when it is on this page; else no-op.
  highlightReplyFromHash(main, location.hash);
  bindReplyHashChange(window, () => main);
  // Reading progress bar (wave 5.26 F2): stopped by renderRoute on leave.
  startReadingProgress(document, window, main);
  // Suggested posts (Discourse-parity A14, opt-in): read off the render
  // path; a failed read just leaves the list out.
  const suggestedReady = !post.parent && suggestedTopicsOn(document)
    ? api<{ posts?: unknown }>(suggestedPath(post.id)).catch(() => null)
    : Promise.resolve(null);
  // The tags read finishes here, after the replies are on screen; the author
  // and staff get the picker in More once it lands.
  const tagEditor = await tagsReady;
  if (version !== state.renderVersion) return;
  if (wantsTagEditor) organizeActions(tagEditor);
  // Both reads started before the replies painted; this one lands last.
  const suggested = await suggestedReady;
  if (version !== state.renderVersion) return;
  const suggestedList = createSuggestedList(document, suggested?.posts);
  if (suggestedList) main.append(suggestedList);
}
// Author edit save (v2.4): JSON {body} to PATCH /api/posts/:id (api.js adds the
// CSRF header). The server reapplies the word filter and 1,000-char cap, stores
// the masked body, stamps edited_at, and never bumps last_activity_at — over-
// limit/filter rejections 400 into the shared error bar here, with the form
// left open so the author can fix the draft. On success the route re-render
// refetches the post, so the edited body, the (edited) marker, and the closed
// form all come back from the server — never from trusting the PATCH echo.
async function submitPostEditForm(form: HTMLFormElement, text: FieldText): Promise<void> {
  await api("/api/posts/" + String(form.dataset.postId), {
    method: "PATCH",
    body: { body: text("body") },
  });
  await state.renderRoute?.(state.activeRoute);
  setMessage(t("post.editSaved"));
}
async function toggleReplyComposer(button: HTMLElement): Promise<void> {
  const main = mainContent();
  const postId = button.dataset.postId;
  const article = main.querySelector(`article[data-post-id="${postId}"]`);
  if (!article) return;
  const existing = main.querySelector(`[data-reply-composer-for="${postId}"]`);
  if (existing) {
    existing.remove();
    return;
  }
  // Mini composer under the level-1 reply; replies go to /api/posts/:thatId
  // with the same Anubis pass as every composer.
  const panel = createComposer("reply", t("post.miniReplyPlaceholder"), t("common.reply"), postId, "reply");
  panel.dataset.replyComposerFor = postId;
  // submitReplyForm reads the FORM's dataset (the thread root it should
  // re-render after a successful reply), not the marker panel's — so the
  // thread id must ride on the form itself or the rerender would land on the
  // level-1 reply's own detail page instead of the conversation.
  const replyForm = panel.querySelector("form");
  if (state.activeRoute.name === "post" && replyForm) {
    replyForm.dataset.threadId = String(state.activeRoute.id);
  }
  article.after(panel);
}

async function toggleSubReplies(button: HTMLButtonElement): Promise<void> {
  const main = mainContent();
  // Double-click guard: one fetch per expand; a stale in-flight request never
  // builds a duplicate container (the old one is orphaned by re-render).
  if (button.dataset.loading === "1") return;
  const postId = button.dataset.postId;
  const existing = main.querySelector(`[data-sub-replies-for="${postId}"]`);
  if (existing) {
    const hidden = existing.hasAttribute("hidden");
    if (hidden) existing.removeAttribute("hidden");
    else existing.setAttribute("hidden", "");
    button.setAttribute("aria-expanded", String(hidden));
    button.textContent = hidden
      ? tn("post.hideReplies", Number(button.dataset.replyCount))
      : tn("post.showReplies", Number(button.dataset.replyCount));
    return;
  }
  button.dataset.loading = "1";
  button.disabled = true;
  try {
    const page = await api<RepliesPage>("/api/posts/" + String(postId) + "/replies");
    // Children arrive with publicLevel 2, so createPostCard renders them without
    // further reply buttons (server forbids level-2 targets). The wrapper div
    // (grouping class + cascade treatment) is render.js's createSubReplyContainer.
    const container = createSubReplyContainer(postId, page.replies, document, state.currentUser);
    const article = main.querySelector(`article[data-post-id="${postId}"]`);
    if (article) article.after(container);
    const starterId = Number(main.querySelector<HTMLElement>(".replies-list")?.dataset.starterId);
    markThreadStarterReplies(document, container, page.replies, starterId);
    button.dataset.replyCount = String(page.replies.length);
    button.setAttribute("aria-expanded", "true");
    if (page.replies.length) button.textContent = tn("post.hideReplies", page.replies.length);
  } finally {
    delete button.dataset.loading;
    button.disabled = false;
  }
}
// Edit-form swap/restore (v2.4): the DOM cycle lives in render.js
// (openEditForm/closeEditForm), testable against the mock element suite.
// A second Edit click on an already-open form is a no-op (openEditForm refuses
// a duplicate), and Cancel restores the exact original body nodes — the patch
// itself only happens through the form's submit path.
function editTargetArticle(button: HTMLElement): HTMLElement | null {
  return mainContent().querySelector<HTMLElement>(`article[data-post-id="${String(button.dataset.postId)}"]`);
}

// Quote button (plan v2.3): prefill the CURRENT thread's reply composer. The
// composer is resolved with the same convention toggleReplyComposer's
// submitReplyForm path relies on — the root composer's form carries the thread
// id in data-post-id (its reply target), while an open reply-to-reply mini
// composer carries it in data-thread-id — so both spellings resolve the same
// thread composer on the detail route. On routes without a composer
// (home/search/profile) a Quote click is a silent no-op. The snippet lands
// through quotes.js's prefillQuote: textarea .value property assignment only,
// never HTML.
function quoteIntoComposer(button: HTMLElement): void {
  if (state.activeRoute.name !== "post") return;
  const main = mainContent();
  const rootId = String(state.activeRoute.id);
  const form =
    main.querySelector(`form[data-form="reply"][data-thread-id="${rootId}"]`) ??
    main.querySelector(`form[data-form="reply"][data-post-id="${rootId}"]`);
  if (!form) return;
  const textarea = form.querySelector("textarea");
  if (!textarea) return;
  // Wave 24 F2: a selection inside this reply's body is quoted instead of
  // the snippet (spoilers masked either way).
  const card = button.closest("article.post-card");
  const selected = selectedQuoteText(document.getSelection?.() ?? null, card);
  prefillQuote(textarea, button.dataset.quoteUsername ?? "", selected || button.dataset.quoteSnippet || "");
  // prefillQuote assigns .value programmatically, which fires no `input`
  // event — so the composer's live character counter (wired in forms.js to the
  // input event) would keep showing the stale pre-quote count. Dispatch the
  // event it listens for so the counter reflects the post-prefill value.
  // Over-limit prefills are NOT clamped here (clamping would silently eat the
  // user's draft). Note the actual protection: native tooLong validity only
  // covers values "last changed by a user edit" (WHATWG constraint
  // validation), so a programmatically assigned value past 1000 chars sails
  // through client validity checks and the server 400 is the only gate. The
  // stale counter above is display-only and independent of that limit.
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
  form.scrollIntoView({ block: "nearest" });
}

// Click-to-expand attachments (micro-batch): the strip caps render size with
// CSS, but the stored bytes are full-size — the lightbox swaps in the same
// versioned URL uncapped. Wave 21 moved the viewer into lightbox.js (close
// and previous/next buttons, counter, arrow keys within this post's strip,
// focus back to the last-viewed thumbnail).
function openAttachmentLightbox(button: HTMLElement): void {
  openLightbox(attachmentLightbox, button);
}
// Wave 24: the detail payload carries one page of replies; an unloaded older
// page means at least one more, so long threads gate the reply filter on that bound.
const knownReplyTotal = (post: PostDetail): number => post.replies.length + (post.repliesNextBefore ? 1 : 0);

async function loadOlderReplies(button: HTMLElement): Promise<void> {
  const main = mainContent();
  const postId = String(button.dataset.postId);
  const older = await api<RepliesPage>("/api/posts/" + postId + "/replies?before=" + String(button.dataset.before));
  const replyList = main.querySelector<HTMLElement>('.replies-list[data-replies-for="' + postId + '"]');
  if (!replyList) throw new Error(t("post.replyListGone"));
  const fragment = document.createDocumentFragment();
  const olderCards: ReturnType<typeof createPostCard>[] = [];
  for (const reply of older.replies) {
    const card = createPostCard(reply, document, state.currentUser);
    anchorReplyCard(document, card, postId);
    organizePostActions(document, card);
    olderCards.push(card);
    fragment.append(card);
  }
  attachEmojiReactions(olderCards, document, state.currentUser).catch(() => {});
  attachWikiControls(olderCards, document).catch(() => {});
  attachBookmarkReminders(olderCards, document).catch(() => {});
  replyList.prepend(fragment);
  const rootCard = main.querySelector<HTMLElement>(`article[data-post-id="${postId}"]`);
  if (rootCard) attachSolvedControls(rootCard, replyList.children, document).catch(() => {});
  if (replyList.dataset.locked === "true") stripReplyControls(replyList);
  markThreadStarterReplies(document, replyList, older.replies, Number(replyList.dataset.starterId));
  refreshReplyFilter(replyList);
  if (older.nextBefore) button.dataset.before = String(older.nextBefore);
  else button.remove();
}

// Tag chips join the root card's header area; the picker (author and staff)
// is returned for the card's More menu. Null = no picker.
async function appendThreadTags(rootCard: HTMLElement, post: ThreadPost, viewer: PostViewer | null, version: number): Promise<HTMLFormElement | null> {
  const isStaffViewer = viewer?.role === "owner" || viewer?.role === "admin";
  const canEdit = viewer != null && (isStaffViewer || Number(post.author?.id) === Number(viewer.id));
  const [own, all] = await Promise.all([
    api<TagList>(postTagsPath(post.id)).catch(() => ({ tags: [] })),
    canEdit ? api<TagList>("/api/tags").catch(() => ({ tags: [] })) : Promise.resolve({ tags: [] }),
  ]);
  if (version !== state.renderVersion) return null;
  placeInThreadHeader(rootCard, createTagChips(document, own.tags));
  if (!canEdit) return null;
  return createTagEditor(document, post.id, all.tags, (own.tags || []).map((tag) => tag.id));
}

// The registration seam: post-edit submits through FORM_HANDLERS; the detail
// route's own actions merge into handleButtonAction's dispatch map.
export const FORM_HANDLERS = {
  "post-edit": (form: HTMLFormElement, text: FieldText) => submitPostEditForm(form, text),
  // Slow mode (v5.43): "Off" turns it off, any choice sets it; re-render so
  // the note follows.
  "thread-slowmode": async (form: HTMLFormElement, text: FieldText) => {
    const seconds = Number(text("seconds"));
    const path = slowModePath(form.dataset.postId);
    await api(path, seconds > 0 ? { method: "PUT", body: { seconds } } : { method: "DELETE" });
    await state.renderRoute?.(state.activeRoute);
    setMessage(t(seconds > 0 ? "slowMode.set" : "slowMode.cleared"));
  },
  // Thread tags (v5.44): the checked boxes are the whole new set.
  "thread-tags": async (form: HTMLFormElement, text: FieldText, values: FormData) => {
    const tagIds = values.getAll("tagId").map(Number);
    await api(postTagsPath(form.dataset.postId), { method: "PUT", body: { tagIds } });
    await state.renderRoute?.(state.activeRoute);
    setMessage(t("tags.saved"));
  },
};

export const ACTIONS = {
  "load-older-replies": (button: HTMLElement) => loadOlderReplies(button),
  "reply-to": (button: HTMLElement) => toggleReplyComposer(button),
  "expand-sub-replies": (button: HTMLButtonElement) => toggleSubReplies(button),
  quote: (button: HTMLElement) => quoteIntoComposer(button),
  "expand-attachment": (button: HTMLElement) => openAttachmentLightbox(button),
  // Polls (C3, task 9): the vote PUT (one changeable vote per member) and the
  // re-render refetches the payload's fresh counts.
  "poll-vote": async (button: HTMLElement) => {
    if (state.activeRoute.name !== "post") return;
    const postId = state.activeRoute.id;
    await api("/api/posts/" + String(postId) + "/poll", {
      method: "PUT",
      body: { optionId: Number(button.dataset.optionId) },
    });
    await state.renderRoute?.(state.activeRoute);
  },
  // Wave 5.13: take back my vote (F2) and close/reopen voting (F1).
  "poll-unvote": async () => {
    if (state.activeRoute.name !== "post") return;
    await api("/api/posts/" + state.activeRoute.id + "/poll", { method: "DELETE" });
    await state.renderRoute?.(state.activeRoute);
  },
  "poll-close": async (button: HTMLElement) => {
    if (state.activeRoute.name !== "post") return;
    await api("/api/posts/" + state.activeRoute.id + "/poll", {
      method: "PATCH",
      body: { closed: button.dataset.closed === "true" },
    });
    await state.renderRoute?.(state.activeRoute);
  },
  // v5.38.0 F3: set ("" clears) the poll's closing time — seconds from now.
  "poll-deadline": async (button: HTMLElement) => {
    if (state.activeRoute.name !== "post") return;
    const select = button.closest(".poll-deadline")?.querySelector<HTMLSelectElement>(".poll-deadline-select");
    if (!select) return;
    await api("/api/posts/" + state.activeRoute.id + "/poll", {
      method: "PATCH",
      body: { closesIn: select.value === "" ? null : Number(select.value) },
    });
    await state.renderRoute?.(state.activeRoute);
  },
  "edit-post": async (button: HTMLElement) => {
    const article = editTargetArticle(button);
    if (!article) return;
    // Fast edit (A24, opt-in): a selection in this post's own body edits
    // just that bit; anything else opens the full editor as before.
    const postBody: unknown = Reflect.get(article, "postBody");
    if (fastEditOn(document) && typeof postBody === "string") {
      const selected = selectedQuoteText(document.getSelection?.() ?? null, article);
      if (selected) {
        const plan = planFastEdit(postBody, selected);
        if (plan) {
          const body = askFastEdit(window, postBody, plan);
          if (body === null) return;
          await api("/api/posts/" + String(article.dataset.postId), { method: "PATCH", body: { body } });
          await state.renderRoute?.(state.activeRoute);
          setMessage(t("post.editSaved"));
          return;
        }
        setMessage(t("fastEdit.useFullEditor"));
      }
    }
    openEditForm(article, document);
  },
  "cancel-edit": (button: HTMLElement) => {
    const article = editTargetArticle(button);
    if (!article) return;
    if (editHasUnsavedChanges(article) && !window.confirm(t("render.discardEditConfirm"))) return;
    closeEditForm(article);
  },
  "edit-history": async (button: HTMLElement) => {
    // Toggle: an open panel for this card closes; otherwise the past
    // versions fetch and expand under the body. History is public — no
    // auth needed beyond the same-origin GET.
    const article = editTargetArticle(button);
    if (!article) return;
    const existing = article.querySelector(":scope > .edit-history-panel");
    if (existing) {
      existing.remove();
      return;
    }
    const data = await api<{ edits?: unknown }>(`/api/posts/${encodeURIComponent(String(button.dataset.postId))}/edits`);
    article.append(renderEditHistoryPanel(document, data.edits));
  },
};

export { renderPostRoute };
