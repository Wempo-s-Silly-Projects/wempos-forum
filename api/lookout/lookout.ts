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

// Lookout: the round-the-clock, report-only reader (owner ask 2026-12-26).
// The every-minute cron (worker.ts) calls runLookoutTick: it reads each new
// post and reply once, in id order, and for the ones a signed-out visitor
// can see (the visibility law; staff and the AI bots skipped):
//   1. free rule checks (api/lookout/detectors.ts): personal details, spam,
//      threats; no AI, well under a millisecond;
//   2. the Clef-flash screen, batched (api/lookout/ai.ts);
//   3. the Clef judge for the risky ones only;
// then files ONE AutoMod 'report' row when it's sure enough. It never hides,
// bans, warns or messages anyone: admins decide every time.
//
// Free plan: its own daily neuron cap (LOOKOUT_DAILY_NEURONS, default
// 3,000 of the forum's 6,000 soft budget) on top of the shared guard in
// api/ai/quota.ts. When AI money runs out or the AI rests, rules still run
// on every post and the AI part is marked 'pending' and caught up later, so
// a raid is always READ in full, just with less AI. Copy-paste raids cost
// nothing extra: a text it has already judged reuses that verdict.
import { forumDb, type ForumDb } from "../core/forum-db.ts";
import { nowSeconds } from "../core/crypto.ts";
import { isModuleOn } from "../core/modules.ts";
import { publicChainSql } from "../core/visibility.ts";
import { aiReviewEligible } from "../automod.ts";
import { executionContextFor } from "../search-index.ts";
import { gatewayOptions } from "../ai/gateway.ts";
import { estimateNeurons, guardAiCall, isAiResting, tokensForChars } from "../ai/quota.ts";
import { detect, type Finding } from "./detectors.ts";
import { detectLanguage } from "./lang.ts";
import {
  AI_MAX_CHARS, JUDGE_BATCH_MAX, JUDGE_MODEL, RAID_MAX_CHARS, SCREEN_BATCH_MAX, SCREEN_MODEL,
  buildJudgeInput, buildScreenInput, clipForAi, inputTokens, parseJudge, parseScreen,
  type AiPost, type FlagKind, type JudgeAnswer,
} from "./ai.ts";

export const LOOKOUT_VERSION = "lookout/v1";
export const LOOKOUT_DAILY_NEURONS_DEFAULT = 3000;
export const TICK_MAX_POSTS = 40;
export const QUEUE_MAX_POSTS = 10;
export const CATCH_UP_MAX_POSTS = 24;
// A read whose AI call broke is tried again for this long after the first read,
// then left as failed, so one bad post can't eat the daily cap.
export const FAILED_RETRY_SECONDS = 600;
// No catch-up with less than this left today: enough for a screen and a judge
// call, so posts are never screened again just to find no money for the judge.
export const CATCH_UP_MIN_NEURONS = 100;
// Guessing the language costs about 0.5 ms of CPU a post, ten times the rule
// checks, and the free plan gives a cron run 10 ms. It only feeds the
// per-language counts, so a busy minute guesses this many; the rest say "und".
export const LANG_GUESSES_PER_TICK = 6;
// More unread posts than this and Lookout is in raid mode: shorter AI input,
// one "raid?" heads-up report per hour.
export const RAID_BACKLOG = 120;
export const RAID_ALERT_EVERY_SECONDS = 3600;
export const FIRST_RUN_LOOKBACK_SECONDS = 86400;

// Starting lines, to be retuned on admins' real decisions (every score is
// stored). A rule hit alone reports only when the rule is near-certain
// (a Luhn-valid card, an explicit threat); weaker hits only send the post to
// the judge. The screen only decides who gets judged.
export const LINES = Object.freeze({ ruleReport: 0.85, ruleEscalate: 0.5, screenEscalate: 0.3, judgeReport: 0.6 });

const CURSOR_KEY = "lookout.cursor";
const ATTEMPT_KEY = "lookout.attempt";
const RAID_KEY = "lookout.raid_alert_at";
const SPENT_PREFIX = "lookout.neurons_day.";
const MIN_TEXT_CHARS = 8;

export interface LookoutEnv {
  FORUM_DB: ForumDb;
  AI?: { run(model: string, input: unknown, options?: AiOptions): Promise<unknown> };
  AI_DAILY_NEURON_BUDGET?: string | undefined;
  LOOKOUT_DAILY_NEURONS?: string | undefined;
}

type Row = Readonly<Record<string, unknown>>;
export type Verdict = {
  readonly postId: number;
  readonly authorId: number | null;
  readonly lang: string;
  readonly hash: string;
  readonly rules: readonly Finding[];
  screen: number | null;
  judge: JudgeAnswer | null;
  aiStatus: "done" | "judged" | "pending" | "skipped" | "failed";
  readonly postedAt: number;
  readonly text: string;
  readonly raid: boolean;
};
export type Decision = { readonly kind: FlagKind; readonly score: number; readonly why: string } | null;
export type TickResult = { status: "off" | "ran"; read: number; reported: number; pending: number; raid: boolean; neurons: number };

const POST_COLUMNS =
  "SELECT p.id, p.body, p.author_id, p.created_at, p.staged_at, u.username, u.role, u.created_at AS user_created, " +
  "CASE WHEN " + publicChainSql("p") + " THEN 1 ELSE 0 END AS publicly_visible ";
const FRESH_SQL = POST_COLUMNS + "FROM posts p JOIN users u ON u.id = p.author_id WHERE p.id > ? ORDER BY p.id LIMIT ?";
// CROSS JOIN pins the join order: start from the small table, look each post
// up by id. SQLite otherwise reads every post, every minute.
export const QUEUED_SQL = POST_COLUMNS + "FROM lookout_queue q CROSS JOIN posts p ON p.id = q.post_id " +
  "JOIN users u ON u.id = p.author_id WHERE p.staged_at IS NULL ORDER BY q.queued_at LIMIT ?";
const FROM_VERDICTS = POST_COLUMNS + ", v.screen AS saved_screen, v.text_hash AS saved_hash FROM lookout_verdicts v CROSS JOIN posts p ON p.id = v.post_id " +
  "JOIN users u ON u.id = p.author_id WHERE " + publicChainSql("p") + " AND ";
export const PENDING_SQL = FROM_VERDICTS + "v.ai_status = 'pending' ORDER BY v.post_id LIMIT ?";
export const RETRY_SQL = FROM_VERDICTS + "v.read_at >= ? AND +v.ai_status = 'failed' ORDER BY v.read_at LIMIT ?";
// Raid mode is about posts Lookout reads: public ones, by members.
const BACKLOG_SQL = "SELECT COUNT(*) AS n FROM (SELECT p.id FROM posts p JOIN users u ON u.id = p.author_id " +
  "WHERE p.id > ? AND u.role = 'member' AND " + publicChainSql("p") + " LIMIT ?)";
// One report per post, except when an edit made since then brings a different
// kind of problem than Lookout already flagged.
const REPORT_SQL =
  "INSERT INTO automod_actions (actor, action, target_type, target_id, target_user_id, reason, created_at) " +
  "SELECT 'AutoMod', 'report', 'post', ?, ?, ?, ? WHERE NOT EXISTS (" +
  "SELECT 1 FROM automod_actions WHERE action = 'report' AND target_type = 'post' AND target_id = ? AND NOT (" +
  "created_at < COALESCE((SELECT edited_at FROM posts WHERE id = automod_actions.target_id), 0) AND NOT EXISTS (" +
  "SELECT 1 FROM lookout_verdicts v WHERE v.post_id = automod_actions.target_id AND v.flagged_kind = ?)))";
const HEADS_UP_SQL =
  "INSERT INTO automod_actions (actor, action, target_type, target_id, target_user_id, reason, created_at) " +
  "VALUES ('AutoMod', 'report', 'post', ?, NULL, ?, ?)";
const VERDICT_SQL =
  "INSERT INTO lookout_verdicts (post_id, author_id, lang, text_hash, rules, screen, judge, ai_status, flagged_kind, " +
  "flag_score, reported, raid, version, posted_at, read_at, flagged_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
  "ON CONFLICT(post_id) DO UPDATE SET " +
  "lang = CASE WHEN excluded.lang = 'und' THEN lookout_verdicts.lang ELSE excluded.lang END, text_hash = excluded.text_hash, rules = excluded.rules, " +
  "screen = excluded.screen, judge = excluded.judge, ai_status = excluded.ai_status, " +
  "flagged_kind = COALESCE(excluded.flagged_kind, lookout_verdicts.flagged_kind), " +
  "flag_score = COALESCE(excluded.flag_score, lookout_verdicts.flag_score), " +
  "reported = MAX(excluded.reported, lookout_verdicts.reported), version = excluded.version, " +
  // New text gets its own retry window; a repeat read of the same text doesn't.
  "read_at = CASE WHEN lookout_verdicts.text_hash = excluded.text_hash THEN lookout_verdicts.read_at ELSE excluded.read_at END, " +
  "flagged_at = COALESCE(lookout_verdicts.flagged_at, excluded.flagged_at)";

// ---------------------------------------------------------------- decisions

const percent = (value: number) => Math.round(value * 100) + "%";

// The one report rule, pure so tests pin it. Strongest reason wins.
export function decide(verdict: Pick<Verdict, "rules" | "judge" | "screen">): Decision {
  const candidates: { kind: FlagKind; score: number; why: string }[] = [];
  const judge = verdict.judge;
  if (judge && judge.top !== "ok" && judge.probabilities[judge.top] >= LINES.judgeReport) {
    candidates.push({ kind: judge.top, score: judge.probabilities[judge.top], why: "AI judge " + percent(judge.probabilities[judge.top]) });
  }
  for (const finding of verdict.rules) {
    if (finding.score < LINES.ruleReport) continue;
    // The judge read the post and called it fine: a rule alone can't
    // overrule that, except for numbers that are personal info by their
    // math alone (Luhn-valid card, IBAN, SSN with a context word).
    const hardNumber = finding.rule === "payment-card" || finding.rule === "iban" || finding.rule === "us-ssn";
    if (judge && judge.top === "ok" && judge.probabilities.ok >= LINES.judgeReport && !hardNumber) continue;
    candidates.push({ kind: finding.kind, score: finding.score, why: "rule " + finding.rule });
  }
  if (candidates.length === 0) return null;
  return candidates.reduce((best, next) => (next.score > best.score ? next : best));
}

export function needsJudge(verdict: Pick<Verdict, "rules" | "screen">): boolean {
  return (verdict.screen !== null && verdict.screen >= LINES.screenEscalate) ||
    verdict.rules.some((finding) => finding.score >= LINES.ruleEscalate);
}

const KIND_WORD: Readonly<Record<FlagKind, string>> = Object.freeze({
  spam: "spam", abuse: "abuse", threat: "threat", personal_info: "personal info",
});

export function reportReason(verdict: Verdict, decision: NonNullable<Decision>, at: number): string {
  const minutes = Math.max(0, Math.round((at - verdict.postedAt) / 60));
  const rules = verdict.rules.filter((finding) => finding.score >= LINES.ruleEscalate).slice(0, 3)
    .map((finding) => finding.rule + " (" + finding.evidence + ")").join("; ");
  const parts = [
    "Lookout: " + KIND_WORD[decision.kind] + " " + percent(decision.score) + " via " + decision.why,
    rules ? "rules: " + rules : "",
    verdict.screen !== null ? "screen " + percent(verdict.screen) : "",
    "language " + verdict.lang,
    "read " + minutes + " min after posting",
    verdict.raid ? "raid mode (shortened AI input)" : "",
    "report only, an admin decides",
  ].filter(Boolean);
  const reason = parts.join(" · ");
  return reason.length > 480 ? reason.slice(0, 477) + "..." : reason;
}

// ---------------------------------------------------------------- helpers

async function sha256Hex(text: string): Promise<string> {
  const normalized = text.toLowerCase().replace(/\s+/g, " ").trim();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
  return [...new Uint8Array(digest)].slice(0, 16).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

const utcDay = (at: number) => Math.floor(at / 86400);

export function dailyLookoutNeurons(env: LookoutEnv): number {
  const value = Number(env.LOOKOUT_DAILY_NEURONS);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : LOOKOUT_DAILY_NEURONS_DEFAULT;
}

async function readSetting(db: ForumDb, key: string): Promise<string | null> {
  const row = await db.prepare("SELECT value FROM site_settings WHERE key = ? LIMIT 1").bind(key).first<{ value?: unknown }>();
  return row && row.value !== undefined && row.value !== null ? String(row.value) : null;
}

async function writeSetting(db: ForumDb, key: string, value: string, at: number): Promise<void> {
  await db.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(key, value, at).run();
}

export class Budget {
  spent: number;
  readonly env: LookoutEnv;
  readonly cap: number;
  readonly at: number;
  constructor(env: LookoutEnv, cap: number, spent: number, at: number) {
    this.env = env;
    this.cap = cap;
    this.spent = spent;
    this.at = at;
  }
  static async load(env: LookoutEnv, at: number): Promise<Budget> {
    const spent = Number(await readSetting(forumDb(env), SPENT_PREFIX + utcDay(at))) || 0;
    return new Budget(env, dailyLookoutNeurons(env), spent, at);
  }
  allows(estimate: number) { return this.spent + estimate <= this.cap; }
  async charge(neurons: number) {
    const amount = Math.ceil(neurons);
    if (!(amount > 0)) return;
    this.spent += amount;
    const db = forumDb(this.env);
    const day = utcDay(this.at);
    await db.batch([
      db.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET " +
        "value = CAST(CAST(site_settings.value AS INTEGER) + CAST(excluded.value AS INTEGER) AS TEXT), updated_at = excluded.updated_at")
        .bind(SPENT_PREFIX + day, String(amount), this.at),
      db.prepare("DELETE FROM site_settings WHERE key >= ? AND key < ?").bind(SPENT_PREFIX, SPENT_PREFIX + day),
    ]);
  }
}

// Rough price of a call before making it (tokens ~ chars / 4, plus the policy
// and one question per post), so the cap is checked before the money goes.
function estimateCall(model: string, input: unknown): number {
  return estimateNeurons(model, tokensForChars(JSON.stringify(input).length), 0);
}

type AiRun = NonNullable<LookoutEnv["AI"]>;
async function callModel(env: LookoutEnv & { AI: AiRun }, budget: Budget, model: string, input: unknown): Promise<unknown> {
  const estimate = estimateCall(model, input);
  if (!budget.allows(estimate)) return "budget";
  try {
    let charged = estimate;
    const result = await guardAiCall(env, () => env.AI.run(model, input, gatewayOptions()), (answer) => {
      const tokens = inputTokens(answer);
      charged = tokens === null ? estimate : estimateNeurons(model, tokens, 0);
      return charged;
    });
    await budget.charge(charged);
    return result;
  } catch (error) {
    if (isAiResting(error)) return "resting";
    // A failed call still may have cost something: count the estimate so an
    // outage can't loop spend, and let the caller mark the posts 'failed'.
    await budget.charge(estimate);
    console.error("lookout: model call failed", model, error instanceof Error ? error.message : "unknown");
    return null;
  }
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) out.push(items.slice(index, index + size));
  return out;
}

// Runs screen + judge over verdicts that still need AI. Mutates their AI
// fields; returns whether the AI stopped early (budget or resting).
export async function runAi(env: LookoutEnv, budget: Budget, verdicts: Verdict[]): Promise<"ok" | "budget" | "resting" | "no-ai"> {
  const ai = env.AI;
  if (!ai || typeof ai.run !== "function") return "no-ai";
  const aiEnv = { ...env, AI: ai };
  const maxChars = (verdict: Verdict) => (verdict.raid ? RAID_MAX_CHARS : AI_MAX_CHARS);
  const toAi = (verdict: Verdict): AiPost => ({ key: String(verdict.postId), text: clipForAi(verdict.text, maxChars(verdict)) });
  const wanting = verdicts.filter((verdict) => verdict.aiStatus === "pending");
  let stopped: "ok" | "budget" | "resting" = "ok";
  for (const batch of chunks(wanting, SCREEN_BATCH_MAX)) {
    const posts = batch.map(toAi);
    const result = await callModel(aiEnv, budget, SCREEN_MODEL, buildScreenInput(posts));
    if (result === "budget" || result === "resting") { stopped = result; break; }
    const scores = parseScreen(result, posts);
    for (const verdict of batch) {
      const score = scores.get(String(verdict.postId));
      if (score === undefined) verdict.aiStatus = "failed";
      else { verdict.screen = score; verdict.aiStatus = "done"; }
    }
  }
  // The judge sees every post the screen or a rule found risky, including
  // ones whose screen answer broke (rules alone still escalate them).
  const risky = verdicts.filter((verdict) => verdict.aiStatus !== "pending" && verdict.aiStatus !== "skipped" &&
    verdict.judge === null && needsJudge(verdict));
  for (const batch of chunks(risky, JUDGE_BATCH_MAX)) {
    if (stopped !== "ok") break;
    const posts = batch.map(toAi);
    const result = await callModel(aiEnv, budget, JUDGE_MODEL, buildJudgeInput(posts));
    if (result === "budget" || result === "resting") { stopped = result; break; }
    const answers = parseJudge(result, posts);
    for (const verdict of batch) {
      const answer = answers.get(String(verdict.postId));
      if (answer) { verdict.judge = answer; verdict.aiStatus = "judged"; }
    }
  }
  // Risky but not judged is unfinished, never "done": it waits for the budget
  // or gets the failed retries.
  for (const verdict of risky) {
    if (verdict.judge === null) verdict.aiStatus = stopped === "ok" ? "failed" : "pending";
  }
  return stopped;
}

// ---------------------------------------------------------------- the tick

async function buildVerdict(row: Row, raid: boolean, at: number, guessLanguage: boolean): Promise<Verdict> {
  const text = String(row.body ?? "");
  const userCreated = Number(row.user_created);
  const ageDays = Number.isFinite(userCreated) ? Math.max(0, (at - userCreated) / 86400) : undefined;
  const rules = detect({ text, ...(ageDays === undefined ? {} : { authorAgeDays: ageDays }) })
    .filter((finding) => finding.score >= 0.3);
  const plain = text.replace(/:[a-z0-9_+-]{1,40}:/gi, " ").replace(/\s+/g, " ").trim();
  return {
    postId: Number(row.id), authorId: Number.isSafeInteger(Number(row.author_id)) ? Number(row.author_id) : null,
    lang: guessLanguage ? detectLanguage(text) : "und", hash: await sha256Hex(text), rules, screen: null, judge: null,
    aiStatus: [...plain].length < MIN_TEXT_CHARS && rules.length === 0 ? "skipped" : "pending",
    postedAt: Number(row.created_at) || at, text, raid,
  };
}

async function saveVerdict(db: ForumDb, verdict: Verdict, decision: Decision, reported: boolean, at: number) {
  const rules = JSON.stringify(verdict.rules.slice(0, 8).map((finding) => ({ k: finding.kind, r: finding.rule, s: Math.round(finding.score * 100) / 100, e: finding.evidence.slice(0, 60) })));
  const judge = verdict.judge ? JSON.stringify({ top: verdict.judge.top, p: Object.fromEntries(Object.entries(verdict.judge.probabilities).map(([key, value]) => [key, Math.round(value * 1000) / 1000])) }) : null;
  await db.prepare(VERDICT_SQL).bind(
    verdict.postId, verdict.authorId, verdict.lang, verdict.hash, rules.length <= 2000 ? rules : "[]", verdict.screen, judge,
    verdict.aiStatus, decision?.kind ?? null, decision ? Math.min(1, Math.max(0, decision.score)) : null, reported ? 1 : 0,
    verdict.raid ? 1 : 0, LOOKOUT_VERSION, verdict.postedAt, at, decision ? at : null,
  ).run();
}

async function settle(db: ForumDb, verdicts: readonly Verdict[], at: number): Promise<number> {
  let reported = 0;
  for (const verdict of verdicts) {
    const decision = decide(verdict);
    let filed = false;
    if (decision) {
      const result = await db.prepare(REPORT_SQL)
        .bind(verdict.postId, verdict.authorId, reportReason(verdict, decision, at), at, verdict.postId, decision.kind).run();
      filed = Number(result?.meta?.changes) === 1;
      if (filed) reported += 1;
    }
    await saveVerdict(db, verdict, decision, filed || Boolean(decision), at);
  }
  return reported;
}

// Copy-paste raids: a text already judged reuses its answers, at no cost.
async function reuseKnown(db: ForumDb, verdicts: Verdict[]): Promise<void> {
  const pending = verdicts.filter((verdict) => verdict.aiStatus === "pending");
  if (pending.length === 0) return;
  const hashes = [...new Set(pending.map((verdict) => verdict.hash))];
  const { results } = await db.prepare(
    "SELECT text_hash, screen, judge FROM lookout_verdicts WHERE ai_status IN ('done', 'judged') AND text_hash IN (" +
    hashes.map(() => "?").join(", ") + ") LIMIT " + hashes.length,
  ).bind(...hashes).all<{ text_hash?: unknown; screen?: unknown; judge?: unknown }>();
  const known = new Map((results ?? []).map((row) => [String(row.text_hash), row]));
  for (const verdict of pending) {
    const row = known.get(verdict.hash);
    if (!row) continue;
    const screen = Number(row.screen);
    verdict.screen = Number.isFinite(screen) ? screen : null;
    try {
      const judge = row.judge ? JSON.parse(String(row.judge)) as { top: JudgeAnswer["top"]; p: JudgeAnswer["probabilities"] } : null;
      verdict.judge = judge ? { top: judge.top, probabilities: judge.p } : null;
    } catch { verdict.judge = null; }
    verdict.aiStatus = verdict.judge ? "judged" : "done";
  }
}

async function startCursor(db: ForumDb, at: number): Promise<number> {
  const row = await db.prepare("SELECT COALESCE(MIN(id) - 1, (SELECT COALESCE(MAX(id), 0) FROM posts)) AS start " +
    "FROM posts WHERE created_at >= ?").bind(at - FIRST_RUN_LOOKBACK_SECONDS).first<{ start?: unknown }>();
  return Math.max(0, Number(row?.start) || 0);
}

// The attempt row still naming this cursor means the last run died before it
// finished (out of CPU, most likely): try half as many posts. One post that
// kills a run all by itself is skipped, so it can't stop the reading for good.
async function nextBatch(db: ForumDb, cursor: number): Promise<{ cursor: number; size: number }> {
  const [from, size] = String(await readSetting(db, ATTEMPT_KEY) ?? "").split(":").map(Number);
  if (from !== cursor || !size) return { cursor, size: TICK_MAX_POSTS };
  if (size > 1) return { cursor, size: Math.floor(size / 2) };
  const row = await db.prepare("SELECT MIN(id) AS id FROM posts WHERE id > ?").bind(cursor).first<{ id?: unknown }>();
  console.error("lookout: skipped a post that kept stopping the run", row?.id);
  return { cursor: Number(row?.id) || cursor, size: TICK_MAX_POSTS };
}

// Asked every minute, day and night: while Lookout is off (it starts off, so a
// missing row means off) this reads one row by its key, not every module's.
export async function lookoutOn(env: LookoutEnv): Promise<boolean> {
  const row = await forumDb(env).prepare("SELECT enabled FROM instance_modules WHERE id = 'lookout'").first<{ enabled?: unknown }>();
  return Number(row?.enabled) === 1 && isModuleOn(env, "lookout", null);
}

export async function runLookoutTick(env: LookoutEnv, at: number = nowSeconds()): Promise<TickResult> {
  const result: TickResult = { status: "off", read: 0, reported: 0, pending: 0, raid: false, neurons: 0 };
  if (!(await lookoutOn(env))) return result;
  result.status = "ran";
  const db = forumDb(env);
  const stored = await readSetting(db, CURSOR_KEY);
  let cursor = stored === null ? await startCursor(db, at) : Number(stored) || 0;

  const batch = await nextBatch(db, cursor);
  cursor = batch.cursor;
  const { results: fresh } = await db.prepare(FRESH_SQL).bind(cursor, batch.size).all<Row>();
  if (fresh?.length) await writeSetting(db, ATTEMPT_KEY, cursor + ":" + batch.size, at);
  const { results: queued } = await db.prepare(QUEUED_SQL).bind(QUEUE_MAX_POSTS).all<Row>();

  let backlog = 0;
  if ((fresh ?? []).length >= batch.size) {
    const count = await db.prepare(BACKLOG_SQL).bind(cursor, RAID_BACKLOG * 20).first<{ n?: unknown }>();
    backlog = Number(count?.n) || 0;
  }
  result.raid = backlog > RAID_BACKLOG;

  const verdicts: Verdict[] = [];
  // An edited new post can be in both lists: read it once, as the queue query
  // (the later one) saw it.
  const rows = new Map([...(fresh ?? []), ...(queued ?? [])].map((row) => [Number(row.id), row]));
  for (const row of rows.values()) {
    if (!aiReviewEligible(row)) continue;
    verdicts.push(await buildVerdict(row, result.raid, at, verdicts.length < LANG_GUESSES_PER_TICK));
  }
  for (const row of fresh ?? []) cursor = Math.max(cursor, Number(row.id) || 0);
  await queueStaged(db, (fresh ?? []).filter((row) => row.staged_at !== null).map((row) => Number(row.id)), at);

  await reuseKnown(db, verdicts);
  const budget = await Budget.load(env, at);
  const before = budget.spent;
  await runAi(env, budget, verdicts);

  // Spare budget and a quiet minute: catch up posts whose AI part waited.
  if (env.AI && !result.raid && verdicts.length < TICK_MAX_POSTS / 2 && budget.allows(CATCH_UP_MIN_NEURONS)) {
    const { results: pending } = await db.prepare(PENDING_SQL).bind(CATCH_UP_MAX_POSTS).all<Row>();
    const { results: broken } = await db.prepare(RETRY_SQL).bind(at - FAILED_RETRY_SECONDS, CATCH_UP_MAX_POSTS).all<Row>();
    const waiting = [...(pending ?? []), ...(broken ?? [])].slice(0, CATCH_UP_MAX_POSTS);
    const later: Verdict[] = [];
    const justRead = new Set(verdicts.map((verdict) => verdict.postId));
    for (const row of waiting) {
      if (!aiReviewEligible(row) || justRead.has(Number(row.id))) continue;
      const verdict = await buildVerdict(row, false, at, false);
      // Already screened, only the judge is missing: don't pay for the screen again.
      if (row.saved_screen !== null && row.saved_hash === verdict.hash) {
        verdict.screen = Number(row.saved_screen);
        verdict.aiStatus = "done";
      }
      later.push(verdict);
    }
    if (later.length) {
      await runAi(env, budget, later);
      verdicts.push(...later.filter((verdict) => verdict.aiStatus !== "pending"));
    }
  }

  result.reported = await settle(db, verdicts, at);
  result.read = verdicts.length;
  result.pending = verdicts.filter((verdict) => verdict.aiStatus === "pending").length;
  result.neurons = budget.spent - before;
  // Only rows from before this run: an edit made while the AI was reading
  // the old text stays queued and is read next time.
  if ((queued ?? []).length) {
    await db.prepare("DELETE FROM lookout_queue WHERE queued_at < ? AND post_id IN (" + (queued ?? []).map(() => "?").join(", ") + ")")
      .bind(at, ...(queued ?? []).map((row) => Number(row.id))).run();
  }
  await writeSetting(db, CURSOR_KEY, String(cursor), at);
  if (result.raid) await raidHeadsUp(db, (fresh ?? []).filter((row) => aiReviewEligible(row)), backlog, at);
  return result;
}

// One "raid?" heads-up an hour, on the first post of the flood, so admins
// know before the per-post reports catch up.
async function raidHeadsUp(db: ForumDb, rows: readonly Row[], backlog: number, at: number): Promise<void> {
  const last = Number(await readSetting(db, RAID_KEY)) || 0;
  if (at - last < RAID_ALERT_EVERY_SECONDS) return;
  const first = rows[0];
  if (!first) return;
  await db.prepare(HEADS_UP_SQL).bind(Number(first.id),
    "Lookout: raid? " + backlog + "+ new posts are waiting to be read. Every post still gets the free rule checks; " +
    "AI checks are shortened and may run out today. Report only, an admin decides.", at).run();
  await writeSetting(db, RAID_KEY, String(at), at);
}

// A post with an attachment stays hidden for the moment its upload takes
// (staged_at is set), so the cursor can pass it before anyone could see it.
// It waits in the queue and is read once it is up. Goes by what the fresh read
// saw, since the upload may have finished in the meantime.
async function queueStaged(db: ForumDb, ids: readonly number[], at: number): Promise<void> {
  if (ids.length === 0) return;
  await db.prepare("INSERT INTO lookout_queue (post_id, queued_at) SELECT id, ? FROM posts WHERE id IN (" +
    ids.map(() => "?").join(", ") + ") ON CONFLICT(post_id) DO NOTHING").bind(at, ...ids).run();
}

// Edits call this so Lookout reads the new text. It rides waitUntil, does
// nothing while the module is off, and never throws into the caller.
export function queueLookoutRead(env: LookoutEnv, request: Request | null, postId: number, at: number = nowSeconds()): Promise<void> {
  const task = (async () => {
    if (!(await isModuleOn(env, "lookout", request))) return;
    await forumDb(env).prepare("INSERT INTO lookout_queue (post_id, queued_at) VALUES (?, ?) " +
      "ON CONFLICT(post_id) DO UPDATE SET queued_at = excluded.queued_at").bind(postId, at).run();
  })().catch((error: unknown) => {
    console.error("lookout: queue failed", error instanceof Error ? error.message : "unknown");
  });
  executionContextFor(request)?.waitUntil?.(task);
  return task;
}
