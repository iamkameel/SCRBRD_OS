/**
 * What the pad reads of a fixture before it opens (scorer/engine.jsx): both sides, the fixture's own row and how it is
 * folded. Apart from the pad, so that the same reads can be kept on a scorer's phone beforehand (keptSides.js).
 */
import { api, signedIn, PAD_TIMEOUT_MS } from "../lib/api.js";
import { checkBookSides } from "../lib/checkBookApi.js";
import { dayKeeperOf, keepersOf, sidesFor } from "./side.js";

/** The players this person may read, or null with no answer. Several fixtures kept at once share one read (keptSides.js). */
export const readPlayers = () => api("/api/read/players", { timeoutMs: PAD_TIMEOUT_MS }).then((r) => r.rows ?? null, () => null);

/**
 * The squads for a fixture, from the server: each end's side as its coach
 * named it (`match_squad`, where the age and registration triggers live),
 * else what that end always had — the home team's roster, the away side
 * nobody. scorer/side.js chooses; this only reads.
 *
 * The named side is the `match_squad` read, governed by player.profile.read:
 * the capability the scorer role holds for exactly this (policy roles.mjs,
 * "a scorer who cannot read the squad cannot name a striker"), and the read
 * leaves withdrawn rows out. An away side's rows anchor at the away school,
 * so they come back only where the scorer may read that school's squad.
 *
 * Returns null rather than throwing when there is no server: a scorer with a
 * fixture and no roster still has to be able to score, naming players as they
 * come in. Refusing to open the pad because a lookup failed would strand them
 * at the moment play starts. Each read fails on its own — a roster with no
 * sheet is still a roster, and the pad says which it got.
 */
export async function liveSides(cfg, schoolPlayers = null) {
  if (!cfg?.matchId || !signedIn()) return null;
  const [players, squad] = await Promise.all([
    schoolPlayers ?? readPlayers(),
    api(`/api/read/match_squad?matchId=${encodeURIComponent(cfg.matchId)}`, { timeoutMs: PAD_TIMEOUT_MS }).then((r) => r.rows ?? null, () => null),
  ]);
  // SCORER_MISSING D1: the away pen reads his own school's players, never the host's: the home team's roster
  // is the host's alone, so another school's boys are never offered as the home side (the host's eleven then
  // comes from the check book's list, below).
  const hosts = cfg.schoolId && players ? players.filter((p) => !p.school_id || p.school_id === cfg.schoolId) : players;
  const sides = sidesFor({ players: hosts?.length || !cfg.schoolId ? hosts : null, squad, teamCode: cfg.teamCode ?? null });
  for (const end of /** @type {const} */ (["home", "away"])) { sides[end].keepers = keepersOf(squad, players, end); sides[end].keeper = dayKeeperOf(squad, end); }
  // SECOND_SCORER §9 A3: an end with no side this pad can read takes the
  // check book's list, where the switch is on for the fixture, so the pen
  // and the check book pick from one list. Refused (the switch off), the pad
  // is as it was.
  if (!sides.away.squad || !sides.home.squad) {
    const cs = await checkSides(cfg);
    if (cs?.away.squad && !sides.away.squad) sides.away = cs.away;
    if (cs?.home.squad && !sides.home.squad) sides.home = cs.home;
  }
  return sides;
}

/**
 * The check book's sides (SECOND_SCORER §2.3, Kameel Q2): both elevens as
 * their coaches named them, from the server's one list for both pads
 * (GET /check-book/sides, logged), in sidesFor()'s shape. An end with no
 * named side is typed as it comes in. Null with no answer.
 */
export async function checkSides(cfg) {
  if (!cfg?.matchId || !signedIn()) return null;
  try {
    const r = await checkBookSides(cfg.matchId);
    const end = (list) => (list?.length ? { squad: list.map((p) => ({ id: p.id, name: p.name, batHand: p.batHand === "L" ? "L" : "R" })),
      source: "named", team: true, twelfth: null } : { squad: null, source: null, team: false });
    return { home: end(r?.home), away: end(r?.away) };
  } catch {
    return null;
  }
}

/**
 * The fixture's own row, read fresh: the toss as the server recorded it
 * (SCRBRD-067; tossFromRow), and what its coach asked for (db/170).
 *
 * Read through the fixture list the Match Centre already reads —
 * GET /api/read/matches, under fixture.read, whose rows carry toss_won_by,
 * toss_decision and the server's own bats_first (read-api.mjs) — rather than
 * a new endpoint: the scorer holds fixture.read over any match it may score,
 * and a second read of the same row would be a second policy to keep in step.
 *
 * No toss in the row (or no row) is not "the home side": the pad then asks
 * (TossSheet): the innings it opens can be undone only until a ball is bowled.
 *
 * The same row carries what its coach asked the pad to declare (db/170's
 * capture_profile; Pro mode is "full"). Null when there is no session, no
 * server, or the read failed or timed out; tossFromRow(null) is no toss.
 *
 * Fresh because the request may change after the scorer's screen loaded its
 * list (review S4, 20 Nov): a coach who turns Pro mode on at 09:30 for a
 * screen opened at 09:00 must reach the toss at 09:45, or the pad declares
 * quick and the fixture's request is then fixed at full beside an innings
 * that never asked it.
 */
export async function liveFixtureRow(cfg, timeoutMs = 10000) {
  if (!cfg?.matchId || !signedIn()) return null;
  try {
    const { rows } = await api("/api/read/matches", { timeoutMs });
    return rows.find((r) => r.id === cfg.matchId) ?? null;
  } catch {
    return null;
  }
}

/**
 * How the server folds this fixture (SCRBRD-113/114): the `fold` of the
 * events read — its start and format, and the match's playing conditions
 * with their hash — without the log (no event after the largest seq there
 * can be). Null with no session or no answer; the pad then folds by what it
 * saved, or by the fixture's format as before.
 */
export async function liveFold(cfg) {
  if (!cfg?.matchId || !signedIn()) return null;
  try {
    const r = await api(`/api/matches/${cfg.matchId}/events?since=2147483647`, { timeoutMs: PAD_TIMEOUT_MS });
    return r?.fold ?? null;
  } catch {
    return null;
  }
}
