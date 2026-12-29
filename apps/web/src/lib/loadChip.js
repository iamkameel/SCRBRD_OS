/**
 * THE BOWLERS' LOAD CHIP, THE PLAIN PARTS (redesign slice 19,
 * docs/redesign/DESIGN_DIRECTION_SLICES.md §4; SCRBRD-110 §2.2).
 *
 * One chip, one of seven words, never a number that reads as a diagnosis, only
 * for those who may read it. This module decides what a chip SAYS and whether
 * a screen asks for the load at all; ui/loadChip.jsx draws it. The same words
 * on the coach's fixture, the team sheet's picker and Squad.
 *
 *   - The word is the server's (db/60 load_word()), one of seven, and nothing
 *     else: an unknown word draws no chip. Never the ratio behind it, never why
 *     a guideline applies, never whether a boy is monitored.
 *   - "Rising" and "spike" take the warning tone and a mark, so the signal is
 *     never colour alone; the other five are neutral. No chip is red (§11
 *     question 2: red means refused or out, and beside a name it reads as a
 *     diagnosis).
 *   - The limit is a second chip, in the match, from the directive's spell and
 *     the day's limit (the tightest of the directive's and the competition's,
 *     as the S2c signal reads it). At and past the day's limit it takes the
 *     warning tone and the mark (Kameel, 9 Dec). Never a personal guideline
 *     (SCRBRD-110 Q8).
 *   - A boy with an open injury, cleared to play or not, shows his status line
 *     in place of the load chip: the status tier only, never the nature of an
 *     injury (D4).
 *
 * NOTHING HERE DECIDES WHAT ANYBODY MAY READ. The server's reads do that, per
 * boy, under player.workload.read. `mayReadLoad` decides only whether a screen
 * ASKS: a reader the load is not for makes no request and draws no chip.
 *
 * Pure: proved under plain node (apps/web/test/load-chip.test.mjs).
 */
import { SUBJECT_SCOPED_ROLES, roleGrants } from "@scrbrd/policy/roles";
import { backWords } from "./injury.js";

/** SCRBRD-110 §2.2's fixed sentence: once under any list of chips. */
export const LOAD_SENTENCE = "A guide to a conversation, not a diagnosis.";

/** The seven words (db/60 load_word()). Anything else is not drawn. */
export const LOAD_WORDS = Object.freeze(["no load", "rested", "too little to say", "light", "steady", "rising", "spike"]);

/**
 * Each word's label, tone and mark. Five neutral; "rising" and "spike" in the
 * warning tone with a mark. "critical" (red) is not a tone a chip can take.
 * @type {Readonly<Record<string, {label: string, tone: "neutral" | "warning", mark: boolean}>>}
 */
export const LOAD_CHIP = Object.freeze({
  "no load":           Object.freeze({ label: "No load",           tone: "neutral", mark: false }),
  "rested":            Object.freeze({ label: "Rested",            tone: "neutral", mark: false }),
  "too little to say": Object.freeze({ label: "Too little to say", tone: "neutral", mark: false }),
  "light":             Object.freeze({ label: "Light",             tone: "neutral", mark: false }),
  "steady":            Object.freeze({ label: "Steady",            tone: "neutral", mark: false }),
  "rising":            Object.freeze({ label: "Rising",            tone: "warning", mark: true }),
  "spike":             Object.freeze({ label: "Spike",             tone: "warning", mark: true }),
});

const overs = (/** @type {number} */ n) => `${n} over${n === 1 ? "" : "s"}`;

/**
 * The week's count alone, "14 overs this week": a bowler whose word is not one
 * of the seven keeps his count, without a chip. @param {number | null | undefined} n
 */
export const weekCount = (n) => `${overs(Number.isInteger(n) && /** @type {number} */ (n) >= 0 ? /** @type {number} */ (n) : 0)} this week`;

/**
 * The load chip for one boy's week: "Steady · 14 overs this week", with
 * "(estimate)" after the word when a band from training or a scorebook is
 * inside the figure. Null for a word that is not one of the seven.
 * @param {{word?: string | null, overs?: number | null, estimate?: boolean} | null | undefined} r
 * @returns {{word: string, label: string, tone: "neutral" | "warning", mark: boolean, text: string} | null}
 */
export function loadChipOf(r) {
  const word = r?.word;
  if (typeof word !== "string" || !Object.hasOwn(LOAD_CHIP, word)) return null;
  const c = LOAD_CHIP[word];
  const n = Number.isInteger(r?.overs) && /** @type {number} */ (r?.overs) >= 0 ? /** @type {number} */ (r?.overs) : 0;
  return { word, label: c.label, tone: c.tone, mark: c.mark, text: `${c.label}${r?.estimate ? " (estimate)" : ""} · ${overs(n)} this week` };
}

/**
 * The chip from a `workload` row as lib/live.js adapts it, for a pace bowler
 * only (a spinner is under no directive and has no chip). Null otherwise.
 * @param {any} w
 */
export function loadChipOfRow(w) {
  if (!w || w.pace !== true) return null;
  return loadChipOf({ word: w.loadWord ?? null, overs: w.overs7d ?? 0, estimate: w.estimated7d === true });
}

/**
 * The day's limit for a boy, as S2c reads it (Kameel, 14 Oct, #141: tightest
 * wins): the directive's day for a pace bowler against the competition's day
 * for his band where the fixture's conditions name one. Null when neither does.
 * @param {{pace?: boolean, maxDay?: number | null, ageBand?: string | null}} d  a `bowler_day` row, adapted
 * @param {((band: string) => number | null) | null | undefined} docDayFor
 * @returns {{max: number, whose: "directive" | "competition"} | null}
 */
export function dayLimitOf(d, docDayFor) {
  const dir = d?.pace === true && d.maxDay != null ? d.maxDay : null;
  const doc = d?.ageBand && typeof docDayFor === "function" ? docDayFor(d.ageBand) : null;
  const max = dir == null ? doc : doc == null ? dir : Math.min(dir, doc);
  if (max == null) return null;
  return { max, whose: doc != null && (dir == null || doc < dir) ? "competition" : "directive" };
}

/**
 * The limit chips, in the match. The spell: "Spell 4 of 6" (overs in the open
 * spell, of the directive's spell). The day: "2 overs left today"; at the
 * limit, "At his limit for today"; past it, "Past his limit · 13 of 12". A
 * figure the reads did not give draws no chip.
 *
 * Tone (Kameel, 9 Dec: "Yes, warning tone"): at and past the day's limit take
 * the warning tone and the mark, as "rising" and "spike" do, never red; under
 * it, and every spell chip, stay neutral.
 * @param {{spell?: {overs: number, max: number | null} | null, day?: {overs: number, max: number | null} | null}} o
 * @returns {LimitChip[]}
 */
export function limitChips({ spell = null, day = null } = {}) {
  /** @type {LimitChip[]} */
  const out = [];
  if (spell && Number.isInteger(spell.overs) && Number.isInteger(spell.max) && /** @type {number} */ (spell.max) > 0) {
    const max = /** @type {number} */ (spell.max);
    out.push({ kind: "spell", state: spell.overs > max ? "past" : spell.overs === max ? "at" : "under", text: `Spell ${spell.overs} of ${max}`, tone: "neutral", mark: false });
  }
  const d = dayChip(day);
  if (d) out.push(d);
  return out;
}

/**
 * @typedef {{kind: "spell" | "day", state: "under" | "at" | "past", text: string, tone: "neutral" | "warning", mark: boolean}} LimitChip
 */

/**
 * The day's chip alone: the words the Coach tab's chip and the S2c signal
 * both say (Kameel, 9 Dec: "Both now"). Null without a count and a limit.
 * @param {{overs: number, max: number | null} | null | undefined} day
 * @returns {LimitChip | null}
 */
export function dayChip(day) {
  if (!day || !Number.isInteger(day.overs) || !Number.isInteger(day.max) || /** @type {number} */ (day.max) <= 0) return null;
  const max = /** @type {number} */ (day.max);
  const left = max - day.overs;
  return left > 0 ? { kind: "day", state: "under", text: `${overs(left)} left today`, tone: "neutral", mark: false }
    : left === 0 ? { kind: "day", state: "at", text: "At his limit for today", tone: "warning", mark: true }
    : { kind: "day", state: "past", text: `Past his limit · ${day.overs} of ${max}`, tone: "warning", mark: true };
}

/** Said where there is no bowling load to show: he is no pace bowler, or no row came back for him. */
export const NO_BOWLING_LOAD = "No bowling load to show. It is kept for pace bowlers.";

/**
 * His day, to himself and to his parent: "Today: 3 overs. The limit for his
 * age group is 12 in a day." At and past the limit, the day's own chip
 * (dayChip), to him as "your". With no limit on record, the count alone.
 * @param {number} today  @param {number | null | undefined} max  the directive's day
 * @param {boolean} self  is the reader the boy himself
 * @returns {{line: string, chip: LimitChip | null}}
 */
export function ownDayWords(today, max, self) {
  const day = dayChip({ overs: today, max: max ?? null });
  const line = `Today: ${overs(today)}.${day ? ` The limit for ${self ? "your" : "his"} age group is ${max} in a day.` : ""}`;
  if (!day || day.state === "under") return { line, chip: null };
  return { line, chip: self ? { ...day, text: day.text.replace(/\bhis\b/, "your") } : day };
}

/**
 * His status line, in place of his load: "Restricted · back Fri 4 Dec", from
 * the status tier only, never the nature of an injury. `said` is the word: the
 * side's readiness says "Restricted"; an injury still open says "Injured".
 * `dayWords` puts the date in words (lib/format.js humanDay); with no date, the
 * word alone.
 * @param {string | null | undefined} back  @param {(d: string) => string} dayWords
 * @param {"Restricted" | "Injured"} [said]
 */
export function restrictedWords(back, dayWords, said = "Restricted", today = undefined) {
  const when = back ? dayWords(back) : null;
  return back && when && when !== "—" ? `${said} · ${backWords(back, dayWords, today)}` : said;
}

/**
 * @typedef {{restricted: true, back: string | null, said: "Restricted" | "Injured" | "Can't be picked yet"} | {restricted: false, chip: ReturnType<typeof loadChipOfRow>}} LoadMark
 * @typedef {{rows: any[], live?: boolean, loading?: boolean, error?: any, disabled?: any}} StatusRead  the `injury_status` read (lib/live.js useLive)
 */

/** Has the `injury_status` read answered? "no": it failed or it is switched off; "wait": still asking, or not asked yet. @param {StatusRead} s @returns {"yes" | "wait" | "no"} */
export const statusKnown = (s) => (s.loading ? "wait" : s.error || s.disabled ? "no" : s.live === true ? "yes" : "wait");

/** The `injury_status` read as readLive() answers it (null: it failed, or Injuries is off), as a StatusRead. @param {any[] | null | undefined} rows @returns {StatusRead} */
export const statusOfRows = (rows) => (rows ? { rows, live: true } : { rows: [], error: true });

/**
 * THE RULE, once, for every screen that draws a boy's week: Squad, his page and
 * Training (Kameel, 23 Dec: "Hide on both screens until his injury is closed";
 * 9 Dec, 21 Dec before it), and the Coach tab, its feed and the team sheet's
 * picker (Kameel, 23 Dec: "Hide it everywhere until his injury is closed"):
 * an open injury hides a boy's load, whatever his return says. He may be
 * cleared to play and still be in rehab; his load stays hidden.
 *
 *   - An open injury, or a restriction from the side's `readiness`: his status
 *     line and no chip, whatever he bowls.
 *   - Neither: his chip (null for a boy under no directive).
 *   - Not known: NO entry in the map, and the screen draws no load for him.
 *     That is every boy until the `injury_status` read has answered or when it
 *     failed or is switched off, and a boy whose status this reader may not
 *     read, since the server sends no row for him and no row would otherwise
 *     read as "fit".
 * @param {any[] | null | undefined} workload  the `workload` read, adapted
 * @param {StatusRead} status  whose injury is open, and the return date; never the injury
 * @param {(w: any) => boolean} mayKnow  may this reader read this boy's status (mayReadStatus)
 * @param {any[] | null} [readiness]  the side's next fixture's `readiness`, where the screen reads it
 * @returns {Map<string, LoadMark>}
 */
export function loadMarks(workload, status, mayKnow, readiness = null) {
  /** @type {Map<string, LoadMark>} */
  const out = new Map();
  if (statusKnown(status) !== "yes") return out;
  const answers = new Map((readiness ?? []).map((r) => [r.playerId, r]));
  for (const w of workload ?? []) {
    if (!mayKnow(w)) continue;
    const a = answers.get(w.playerId);
    const open = status.rows.filter((i) => i.player === w.playerId && i.open);
    // Back when the last of them ends; an injury with no return date leaves it unsaid.
    const back = open.every((i) => i.rtw) ? open.map((i) => i.rtw).sort().at(-1) ?? null : null;
    // He came off hurt and has not been looked at (db/226): no date is known, and none is said.
    if (open.some((i) => i.hurt)) { out.set(w.playerId, { restricted: true, back: null, said: "Can't be picked yet" }); continue; }
    out.set(w.playerId, a?.clinicallyRestricted === true ? { restricted: true, back: a.returnDate ?? null, said: "Restricted" }
      : open.length ? { restricted: true, back, said: "Injured" } : { restricted: false, chip: loadChipOfRow(w) });
  }
  return out;
}

/**
 * Each pace bowler's mark on a side's list (Squad, and his page), by THE RULE.
 * A boy with no chip to hide has no mark. A restricted boy says what the Coach
 * tab says of him, from the same `readiness`.
 * @param {any[] | null | undefined} workload  @param {any[] | null | undefined} readiness
 * @param {StatusRead} status  @param {(w: any) => boolean} mayKnow
 */
export const sideLoadMarks = (workload, readiness, status, mayKnow) =>
  loadMarks((workload ?? []).filter(loadChipOfRow), status, mayKnow, readiness);

/**
 * What Squad draws for the side's load (Kameel, 9 Dec: "Hide the chips"): the
 * chips only once the side's next-fixture `readiness` and the injury status
 * have both answered, so a chip is never drawn and then taken away. When the
 * reader's grant does not reach the readiness, or it failed: no chip at all,
 * and one quiet line pointing to the Coach tab. When the injury status failed
 * or Injuries is switched off: no chip, and the line that says why. No next
 * fixture: nothing. While either is asked: nothing yet.
 * Home or away alike: the read answers for each side's own boys (the match-day
 * walk, 16 Dec 2026; it answered for the host's team only, and an away week
 * drew the line).
 * @param {{nextEnd: "home" | "away" | null, mayAsk: boolean, readiness: any[] | null, done: boolean, status: StatusRead}} o
 * @returns {"chips" | "coach-tab" | "needs-status" | "wait" | "none"}
 */
export function squadLoadView({ nextEnd, mayAsk, readiness, done, status }) {
  if (!nextEnd) return "none";
  if (!mayAsk) return "coach-tab";
  if (!Array.isArray(readiness)) return done ? "coach-tab" : "wait";
  const known = statusKnown(status);
  return known === "yes" ? "chips" : known === "wait" ? "wait" : "needs-status";
}

/** The quiet line in the chips' place on Squad. */
export const SQUAD_LOAD_ELSEWHERE = "The week's load is on the Coach tab.";

/**
 * Training's rows in order: the boys with a load as the server sent them
 * (breaches and spikes first), then everybody else by name, so an injured
 * boy's place says nothing of his load.
 * @template {{playerId: string, name: string}} W
 * @param {W[]} workload  @param {ReturnType<typeof loadMarks>} known
 */
export function trainingLoadOrder(workload, known) {
  const all = workload.map((r) => ({ r, mark: known.get(r.playerId) ?? null }));
  const shown = all.filter(({ mark }) => mark && !mark.restricted);
  return { shown, marks: [...shown, ...all.filter((m) => !shown.includes(m)).sort((a, b) => a.r.name.localeCompare(b.r.name))] };
}

/** Why no load is drawn, when the injury status did not answer. The same words for every boy. */
export const LOAD_NEEDS_STATUS = "The week's load is shown only once it is known who is injured.";

/**
 * May this person know whether this boy's injury is still open, by one
 * assignment that covers him: his school and side, and him if it names anybody.
 * It takes the status tier and the nature tier: to a reader of the status
 * alone the server sends no row once he may play, though his injury is open.
 * Fails closed: an assignment for a single fixture, or a family role that names
 * nobody, covers no one. So does a boy in no side now: the server hides the
 * injury of a boy who has left (db/116 injury_departed_cut), so no row about him
 * is not "fit". Layout, not authority: the server decides each row.
 * @param {{role: string, school: string | null, team: string | null, fixture?: string | null, subjects?: string[]}[] | null | undefined} assignments
 * @param {{playerId: string, school?: string | null, team?: string | null}} w  a `workload` row, adapted
 */
export function mayReadStatus(assignments, w) {
  if (!w.team) return false;
  return (assignments ?? []).some((a) => !!a?.role && !a.fixture && roleGrants(a.role, "medical.status.read") && roleGrants(a.role, "medical.nature.read")
    && (a.subjects?.length ? a.subjects.includes(w.playerId) : !SUBJECT_SCOPED_ROLES.includes(a.role))
    && (!a.school || a.school === w.school) && (!a.team || a.team === w.team));
}

/**
 * Does one of the person's assignments let a screen ASK for a side's load?
 * The cockpit's own rule (lib/cockpit.js cockpitGate, ADR 0001: one
 * assignment, never a union), for a side rather than a fixture: school- or
 * team-scoped, never one that names a person (a guardian, a pupil's own
 * access, an enquiry), covering the school and the team, and granting
 * player.workload.read. Fails closed: no assignments (a demonstration), no
 * school or no team, no chip and no request. Layout, not authority.
 * @param {{role: string, school: string | null, team: string | null, fixture?: string | null, subjects?: string[]}[] | null | undefined} assignments
 * @param {string | null | undefined} school  @param {string | null | undefined} team
 * @param {string} [capability]  player.workload.write: may he RECORD one, by the same rule
 */
export function mayReadLoad(assignments, school, team, capability = "player.workload.read") {
  if (!school || !team) return false;
  return (assignments ?? []).some((a) => !!a?.role && !SUBJECT_SCOPED_ROLES.includes(a.role) && !(a.subjects?.length > 0) && !a.fixture
    && a.school === school && (a.team == null || a.team === team) && roleGrants(a.role, capability));
}
