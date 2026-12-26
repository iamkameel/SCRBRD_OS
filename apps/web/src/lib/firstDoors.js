/**
 * WHERE TODAY LEADS, for a person whose work is not a side's: who writes the
 * school's news, who runs a league, who sells the boards, a union's selector,
 * somebody shown one boy, and the two whose screens are not built (finance,
 * scout). Each had a Today with no door to the one thing they came for.
 *
 * It decides nothing about who may see what. A door is drawn from what the
 * roles held already grant, and only from a role that owns no row on To
 * resolve (design/roles.js NAV_ACTS): everybody else is led by Needs you. The
 * league's organiser owns one, a result to confirm, and is led by both.
 *
 * Pure: no React, no clock (the caller passes `now` or the day).
 */
import { SUBJECT_SCOPED_ROLES, roleGrants } from "@scrbrd/policy/roles";
import { navGrants } from "../design/roles.js";
import { sidesLine } from "./matchCentre.js";

/** @typedef {"report" | "boards" | "selection" | "enquiry" | "finance" | "scout"} Door */

/** What the role grants that makes each door its own. @type {[Door, (role: string) => boolean][]} */
const OWNS = [
  ["report", (r) => roleGrants(r, "news.publish.school")],
  ["boards", (r) => roleGrants(r, "sponsorship.manage")],
  ["selection", (r) => roleGrants(r, "passport.union.read")],
  // Shown one boy: a grant about him, and not his family (who read his figures).
  ["enquiry", (r) => SUBJECT_SCOPED_ROLES.includes(r) && roleGrants(r, "player.profile.read") && !roleGrants(r, "player.performance.read")],
  ["finance", (r) => roleGrants(r, "invoice.manage")],
  ["scout", (r) => roleGrants(r, "scouting.read")],
];

/** The doors a set of roles is led to. @param {string[]} roles @returns {Door[]} */
export function doorsOf(roles) {
  const own = roles.filter((r) => !navGrants(r, "readiness"));
  return OWNS.filter(([, owns]) => own.some(owns)).map(([d]) => d);
}

/** Does this role run leagues, and no side? */
const runsLeague = (/** @type {string} */ r) => roleGrants(r, "competition.manage") && !roleGrants(r, "team.select");
/** @param {string[]} roles */
export const organises = (roles) => roles.some(runsLeague);
/** An organiser and nothing else: his Today is the league's matches, not a side's day. @param {string[]} roles */
export const onlyOrganises = (roles) => roles.length > 0 && roles.every(runsLeague);

/**
 * The matches that finished today, latest first: over on the record, or decided on the pad and waiting to be
 * confirmed (`decided`, its id). One called off is not a match to report.
 * @param {any[]} matches  @param {string} day  "YYYY-MM-DD"  @param {string | null} [decided]
 */
export const finishedToday = (matches, day, decided = null) => (matches ?? [])
  .filter((m) => m.date === day && !m.calledOff && (m.status === "complete" || (!!decided && m.id === decided)))
  .sort((a, b) => (b.time ?? "").localeCompare(a.time ?? ""));

/**
 * One league as its organiser needs it: the matches started and with no confirmed result yet (oldest first), who leads the
 * table once anything has counted, and the next round, the next day any of its matches is on.
 * @param {{ matches: any[], ladder: any[], id: string, now: number }} o
 */
export function leagueOf({ matches, ladder, id, now }) {
  const mine = (matches ?? []).filter((m) => m.competitionId === id && m.startsAt && !m.calledOff)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const started = (/** @type {any} */ m) => Date.parse(m.startsAt) <= now;
  const owed = mine.filter((m) => m.status === "live" || (started(m) && m.status === "upcoming"));
  const coming = mine.filter((m) => !started(m) && m.status === "upcoming");
  const table = (ladder ?? []).filter((r) => r.competition === id && r.played > 0)
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
  return { matches: mine.length, owed, table, round: coming.filter((m) => m.date === coming[0].date) };
}

/** Who leads, in words: "Hilton College 1XI leads on 8 points". @param {any[]} table */
export function leadWords(table) {
  if (!table.length) return "No result has counted yet";
  const top = table.filter((r) => r.rank != null && r.rank === table[0].rank);
  if (top.length > 1) return `${top.length} sides are level at the top`;
  const p = table[0].points;
  return `${table[0].name} leads${p == null ? "" : ` on ${p} point${p === 1 ? "" : "s"}`}`;
}

/** The four places a school sells (views/SponsorsView.jsx names them). */
export const BOARDS = Object.freeze(["broadcast_overlay", "scorecard_footer", "fixture_list", "ground_board"]);

/**
 * What is sold and what is open, and the next board to fall free.
 * @param {any[]} deals
 */
export function boardsOf(deals) {
  const running = (deals ?? []).filter((d) => d.running);
  const sold = BOARDS.filter((b) => running.some((d) => d.placement === b)).length;
  const next = running.filter((d) => d.endsOn).sort((a, b) => a.endsOn.localeCompare(b.endsOn))[0] ?? null;
  return { sold, open: BOARDS.length - sold, next };
}

/**
 * The questions Search offers for Stats-Magic: only ones the reader's own rows answer (the service answers from the
 * same reads: services/api/ai/ai-service.mjs statsMagicContext). A boy is named only when this reader reads his
 * batting; who has most wickets is a ranking, so only a reader shown rankings is offered it. None: no tip.
 * @param {{ players: any[], matches: any[], ranks: boolean }} o
 * @returns {string[]}
 */
export function questionsFor({ players, matches, ranks }) {
  const batter = (players ?? []).find((p) => p.name && p.sr != null && Number.isFinite(Number(p.sr)));
  const bowlers = (players ?? []).filter((p) => Number(p.wkts) > 0).length;
  return [
    batter ? `What is ${batter.name}'s strike rate?` : null,
    ranks && bowlers > 1 ? "Who has taken the most wickets?" : null,
    // The service is given the first eight fixtures (contextFrom).
    (matches ?? []).slice(0, 8).some((m) => m.status === "upcoming") ? "Who do we play next?" : null,
  ].filter((x) => x != null).slice(0, 2);
}

/** The headline a report opens with, for its writer to change. @param {any} m */
export const reportHeadline = (m) => sidesLine(m);

/** @typedef {{ schoolId: string | null, teamCode: string, title: string, about: string }} NoticeNote */
/** @type {NoticeNote | null} */
let notice = null;
/** Open the notice form on this match, when News is next drawn (as lib/cockpitNav.js leaves its notes). @param {any} m */
export function requestReport(m) { notice = { schoolId: m.schoolId ?? null, teamCode: m.homeTeam ?? "", title: reportHeadline(m), about: reportHeadline(m) }; }
/** Look without taking: a screen drawn twice opens the same form. */
export const peekReport = () => notice;
export function clearReport() { notice = null; }
