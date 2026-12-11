/**
 * ONE WAY TO SET UP A MATCH (redesign slice 21; DESIGN_DIRECTION_SLICES §6,
 * decided 2 Dec 2026, built as designed on Kameel's word of 11 Dec).
 *
 * The same four steps, in the same order, in the same words, wherever a
 * match starts: the demonstration, a Practice or Pilot Match, and a school
 * fixture. A step whose answer is already known is shown as a line to read,
 * not asked. This module is the flow's words and its pure parts; the screens
 * are scorer/matchSetup.jsx, scorer/practice.jsx and scorer/setup.jsx, and
 * the fixture's toss sheet (scorer/toss.jsx).
 *
 * What it never changes: the events a match opens with. Each path still
 * builds the config it always built (setup.jsx's own for the demonstration,
 * lib/practice.js practiceCfg, lib/pilot.js pilotCfg) and the pad still
 * opens it through scorer/opening.js openingEvents, so the same answers give
 * the same events (apps/web/test/match-setup.test.mjs holds it).
 *
 * Pure: no React, no storage, no clock.
 */
import { hasTypedNames, lineUp, positionSquad, practiceTeamName } from "./practice.js";
import { positionWords } from "./pilotWire.js";

/** The four steps, in their order. */
export const SETUP_STEPS = Object.freeze(["The match", "The sides", "The toss", "The openers"]);

/** One primary per step, named for what it does next. The toss's is its read-back (tossReadBack). */
export const NEXT_WORDS = Object.freeze({
  match: "Next: the sides",
  sides: "Next: the toss",
  openers: "Next: the opening bowler",
  start: "Start the match",
});

/** "Step 2 of 4 · The sides". @param {number} i  the step, from 0 */
export const stepLine = (i) => `Step ${i + 1} of ${SETUP_STEPS.length} · ${SETUP_STEPS[i]}`;

/** Back names the step it returns to: "Back to the match". @param {number} i  the step it returns to */
export const backWords = (i) => `Back to ${SETUP_STEPS[i].toLowerCase()}`;

/** The toss read back on its button, before it is pressed: "Northfield bat first". @param {string} side */
export const tossReadBack = (side) => `${side} bat first`;

/** The toss's button before both halves are chosen. Nothing about the toss is ever filled in (Q12). */
export const TOSS_UNANSWERED = "Choose the winner and their choice";

/**
 * The setup's numbers for an answer: `toss` the index of the side that won
 * (0 home, the first side; 1 away), `bat` 0 to bat, 1 to bowl. The shape the
 * demonstration and practiceCfg have always read. Half an answer is nulls.
 * @param {{wonBy?: "home" | "away" | null, decision?: "bat" | "bowl" | null}} a
 * @returns {{toss: 0 | 1 | null, bat: 0 | 1 | null}}
 */
export function tossIndex(a) {
  const toss = a?.wonBy === "home" ? 0 : a?.wonBy === "away" ? 1 : null;
  const bat = a?.decision === "bat" ? 0 : a?.decision === "bowl" ? 1 : null;
  return toss == null || bat == null ? { toss: null, bat: null } : { toss, bat };
}

/**
 * The answer, from the setup's numbers: what the toss step shows as chosen.
 * Either half may be null on its own while the scorer is choosing.
 * @param {{toss?: number | null, bat?: number | null}} d
 */
export function tossAnswer(d) {
  return {
    wonBy: d?.toss === 0 ? "home" : d?.toss === 1 ? "away" : null,
    decision: d?.bat === 0 ? "bat" : d?.bat === 1 ? "bowl" : null,
  };
}

/** Which side (0 or 1) bats first, or null until both halves are chosen. @param {{toss?: number | null, bat?: number | null}} d */
export function firstIndex(d) {
  if ((d?.toss !== 0 && d?.toss !== 1) || (d?.bat !== 0 && d?.bat !== 1)) return null;
  return d.bat === 0 ? d.toss : 1 - d.toss;
}

// ── The demonstration ────────────────────────────────────────────────

/**
 * A demonstration side's list, from its roster: the first eleven in the XI
 * in the roster's order, the twelfth as twelfth man, the rest reserves (the
 * old "Auto-pick XI"). What is known is not asked: the roster is known.
 * @param {{players: {name: string}[]} | undefined} team
 */
export function rosterSquad(team) {
  return (team?.players ?? []).map((p, i) => ({ name: p.name, twelfth: i === 11 }));
}

/**
 * The demonstration's config, exactly as setup.jsx built it before slice 21:
 * squads, twelfth men and team keys ordered by who bats first, `toss` and
 * `bat` as numbers.
 * @param {{team1: string, team2: string, overs: number, toss: number, bat: number, captureProfile: string,
 *          squads: {name: string, twelfth?: boolean}[][], opener1: string, opener2: string, openBowler: string}} a
 */
export function demoCfg(a) {
  const first = a.bat === 0 ? a.toss : 1 - a.toss;
  const lu = a.squads.map(lineUp);
  const order1 = lu[0].xi, order2 = lu[1].xi;
  return {
    team1: a.team1, team2: a.team2, overs: a.overs, toss: a.toss, bat: a.bat, captureProfile: a.captureProfile,
    squad1: first === 0 ? order1 : order2, squad2: first === 0 ? order2 : order1,
    twelfth1: first === 0 ? lu[0].twelfth : lu[1].twelfth,
    twelfth2: first === 0 ? lu[1].twelfth : lu[0].twelfth,
    teamKey1: first === 0 ? a.team1 : a.team2,
    teamKey2: first === 0 ? a.team2 : a.team1,
    opener1: a.opener1, opener2: a.opener2, openBowler: a.openBowler,
  };
}

// ── "Same as last match" (the UI/UX glossary's item 8) ───────────────

const POSITION = /^(Home|Away) No\. \d+$/;

/**
 * The most recent match on this phone that a setup can be filled from: a
 * Practice or a Pilot Match record with two sides. Rows are listPractice()'s
 * and listPilot()'s ({id, meta, savedAt}).
 * @param {any[]} rows
 */
export function lastMatchOf(rows) {
  const ok = (rows ?? []).filter((r) => Array.isArray(r?.meta?.teams) && r.meta.teams.length === 2);
  return ok.sort((a, b) => (b.savedAt ?? b.meta?.updatedAt ?? 0) - (a.savedAt ?? a.meta?.updatedAt ?? 0))[0] ?? null;
}

/**
 * Each side's list as it was last time, from the record (practiceRecord's
 * and pilotRecord's shapes): the players in their list order, the twelfth
 * man marked, and an entry that was a position (or whose name has gone, a
 * Pilot Match past its names' date) as a position.
 * @param {any} rec
 * @returns {{name: string, twelfth: boolean, position?: true}[][]}
 */
export function lastSquads(rec) {
  const sides = ["home", "away"];
  const roster = rec?.pilot?.roster?.slots ?? null;
  const squadOf = new Map((rec?.match_squad ?? []).map((m) => [m.player_id, m]));
  return sides.map((side) => {
    const players = (rec?.players ?? []).filter((p) => p.side === side);
    return players.map((p, i) => {
      const slot = roster?.[p.id];
      const twelfth = squadOf.get(p.id)?.twelfth === true;
      const gone = roster ? !slot || slot.position === true || slot.name == null : false;
      const name = String(p.full_name ?? "");
      if (gone || !name || POSITION.test(name)) return { name: positionWords(side, i + 1), twelfth, position: true };
      return { name, twelfth };
    });
  });
}

/** Does last time's record hold any typed name? @param {any} rec */
export const lastHasNames = (rec) => lastSquads(rec).some((sq) => sq.some((p) => !p.position));

/**
 * One tap fills steps 1 and 2 from the last match on this phone: the sides,
 * the overs, what to record, the ground's name, and the squads. Never the
 * toss and never the openers; never the weather or the phone's position,
 * which are today's.
 *
 * Names (question 4, settled 2 Dec "as recommended"): a Practice Match never
 * leaves the phone, so last time's names come back. A Pilot Match is sent to
 * SCRBRD, so it comes back BY POSITION, and "Add last time's names" is its
 * own tap (withLastNames): a name reaches the server only when a scorer
 * chooses it.
 * @param {any} draft  practice.js blankDraft()'s shape
 * @param {any} rec  the last match's record
 * @param {{pilot?: boolean}} [o]  pilot: the setup will send this match live
 */
export function sameAsLast(draft, rec, { pilot = false } = {}) {
  const teams = (rec?.teams ?? []).slice(0, 2).map((t) => ({ school: t.school ?? "", division: t.age_division ?? "", cls: t.team_class ?? "" }));
  if (teams.length !== 2) return draft;
  const overs = rec?.match?.overs ?? draft.overs;
  const preset = [20, 30, 40, 50].includes(overs);
  const squads = pilot ? [positionSquad("home"), positionSquad("away")] : lastSquads(rec);
  return {
    ...draft,
    teams,
    overs, oversCustom: !preset, oversText: String(overs),
    captureProfile: rec?.capture_profile ?? draft.captureProfile,
    venue: { ...draft.venue, name: String(rec?.match?.venue?.name ?? "") },
    squads,
    // Never the toss, never the openers.
    toss: null, bat: null,
  };
}

/** The squads with last time's names put back: the Pilot Match's own tap. @param {any} draft @param {any} rec */
export function withLastNames(draft, rec) {
  return { ...draft, squads: lastSquads(rec) };
}

// ── A name reaches the server only when a scorer chooses it (2 Dec) ──
//
// `fromLast` is kept per side: [home, away], true while that side holds
// last time's names brought back by "Same as last match" and not chosen by
// "Add last time's names". An edit to a side does not clear it (the names
// it came with are still there); only "Add last time's names" does, or the
// side going back to positions. A draft kept before this had one boolean.

/** Each side's flag, [home, away]. @param {any} draft @returns {[boolean, boolean]} */
export function fromLastOf(draft) {
  const f = draft?.fromLast;
  if (Array.isArray(f)) return [f[0] === true, f[1] === true];
  return [f === true, f === true];
}

/**
 * "Same as last match", tapped: steps 1 and 2 filled (sameAsLast), the
 * match's mode fixed as it was when tapped, and each side flagged that came
 * back with names. Fixing the mode closes the window in which the pilot
 * status is still on its way: a setup drawn as a Practice Match stays one
 * until the scorer himself chooses Send live.
 * @param {any} draft @param {any} rec @param {{live?: boolean}} [o]
 */
export function fillSameAsLast(draft, rec, { live = false } = {}) {
  const next = sameAsLast(draft, rec, { pilot: live });
  if (next === draft) return draft;
  return {
    ...next,
    mode: live ? "pilot" : "practice",
    fromLast: /** @type {[boolean, boolean]} */ (live ? [false, false] : next.squads.map((/** @type {any[]} */ sq) => hasTypedNames(sq))),
  };
}

/** "Add last time's names": the names put back, and chosen. @param {any} draft @param {any} rec */
export function addLastNames(draft, rec) {
  return { ...withLastNames(draft, rec), fromLast: [false, false] };
}

/**
 * The match is going live: every side whose names came back unchosen goes
 * back to positions, and its flag with them. Called whenever the setup is
 * live with a side flagged, however it became live (the scorer's tap, or the
 * pilot status arriving late).
 * @param {any} draft
 */
export function unchosenToPositions(draft) {
  const f = fromLastOf(draft);
  if (!f[0] && !f[1]) return draft;
  return {
    ...draft,
    squads: draft.squads.map((/** @type {any[]} */ sq, /** @type {number} */ k) => (f[k] && hasTypedNames(sq) ? positionSquad(k === 0 ? "home" : "away") : sq)),
    fromLast: [false, false],
  };
}

/**
 * The send path's own check, belt and braces: the roster as it may reach the
 * server. A side still flagged keeps no name (its slots become positions),
 * whatever the screens did. `names` says whether any chosen name is left.
 * @param {{slots: any[], roster: {slots: Record<string, any>, teams: any}}} p  lib/pilot.js pilotSlots(draft)
 * @param {any} draft
 */
export function chosenNamesOnly(p, draft) {
  const f = fromLastOf(draft);
  /** @type {Record<string, any>} */
  const slots = {};
  for (const [id, s] of Object.entries(p.roster.slots)) {
    const refuse = s.name && f[s.side === "away" ? 1 : 0];
    slots[id] = refuse ? { side: s.side, list_no: s.list_no, name: null, position: true } : s;
  }
  return { slots: p.slots, roster: { ...p.roster, slots }, names: Object.values(slots).some((s) => !!s.name) };
}

/** "Hilton U13B v Kearsney U13B · 20 overs": what "Same as last match" brings back. @param {any} rec */
export function lastMatchWords(rec) {
  const names = (rec?.teams ?? []).map((t) => t.display_name || practiceTeamName({ school: t.school, division: t.age_division, cls: t.team_class }));
  const overs = rec?.match?.overs;
  return [names.join(" v "), overs ? `${overs} overs` : null].filter(Boolean).join(" · ");
}

// ── A school fixture: the two steps it reads, not asks ───────────────

/**
 * Step 1 for a fixture, read, not asked: "Northfield College U15A v
 * Riverside High U15A · T20 · Sat 5 Dec, 09:30". `when` is the day and time
 * already said as a person says it (lib/format.js humanWhen).
 * @param {{home: string, away: string, format?: string | null, overs?: number | null, when?: string | null}} f
 */
export function fixtureMatchWords({ home, away, format = null, overs = null, when = null }) {
  const kind = format || (overs ? `${overs} overs` : null);
  return [`${home} v ${away}`, kind, when && when !== "—" ? when : null].filter(Boolean).join(" · ");
}

/**
 * Step 2 for a fixture, read, not asked: where each side's players come
 * from. Ours from the team sheet, by name; theirs as they come in when the
 * pad holds none of their names.
 * @param {{home: string, away: string, homeCount?: number | null, awayCount?: number | null}} f
 */
export function fixtureSidesWords({ home, away, homeCount = null, awayCount = null }) {
  const one = (name, n) => (n ? `${name}: ${n} from the team sheet` : `${name}: names typed as they come in`);
  return `${one(home, homeCount)} · ${one(away, awayCount)}`;
}
