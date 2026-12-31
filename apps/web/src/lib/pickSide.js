/**
 * PICK THE SIDE — the plain parts (the screen is views/cockpit/PickSide.jsx;
 * Stitch slice 29).
 *
 * A coach names the side for a fixture: up to eleven boys IN AN ORDER, which
 * is the batting order (the first bats at 1), the day's captain and
 * wicketkeeper from among them, and an optional twelfth man who has no
 * number. It is one call, POST /api/matches/:id/squad
 * (services/api/write/events-api.mjs squadRoutes), and the route is
 * all-or-nothing. Saving is publishing (Kameel, 4 Nov): the sheet saved is
 * the sheet that stands, read by whoever reads it today and nobody new.
 *
 * THE ORDER IS THE LIST. A boy's batting number is his place in it, so two
 * boys can never hold one number; he is moved by drag or by a tap on Up or
 * Down (the single-pointer way, and the keyboard's). A sheet saved before
 * this screen, with a boy at no number, is read with the numbered boys first
 * and the rest after them, and is saved numbered.
 *
 * NOTHING HERE DECIDES WHO MAY BE PICKED. The age and registration rules are
 * the database's, two triggers on `match_squad`, and a refusal comes back
 * naming the boy and the reason. The one-captain, one-keeper, never-the-
 * twelfth rule is the database's too (db/192); this module keeps the draft so
 * it cannot be broken, says the route's refusals in words, and finds which boy
 * a trigger's message is about so the screen can put it beside him.
 *
 * Pure, so it is proved under plain node (apps/web/test/pick-side.test.mjs):
 * no DOM, no network, no clock.
 */
import { bareName } from "./bareName.js";
import { stateOf, stateWords } from "./cockpit.js";

/** The side's size. The route allows batting numbers 1 to 11, and one twelfth man. */
export const SIDE_SIZE = 11;

/**
 * @typedef {{xi: string[], twelfth: string | null, captain: string | null, keeper: string | null}} Draft
 *   `xi` is the boys picked, in batting order; `captain` and `keeper` are each one of them, or null.
 */

/** The state of an empty draft. @returns {Draft} */
export const emptyDraft = () => ({ xi: [], twelfth: null, captain: null, keeper: null });

/**
 * The draft that stands now: the sheet for our end, as the `match_squad` read
 * gave it, in batting order. A boy with no number (a sheet saved before the
 * order was the list) comes after the numbered boys, by name.
 * @param {{playerId: string, side: string | null, battingNo: number | null, twelfth: boolean, captain?: boolean, keeper?: boolean, name?: string}[] | null | undefined} squad
 * @param {"home" | "away"} end
 * @returns {Draft}
 */
export function draftFrom(squad, end) {
  const mine = (squad ?? []).filter((r) => r.side === end);
  const xi = mine.filter((r) => !r.twelfth)
    .sort((a, b) => (a.battingNo ?? 99) - (b.battingNo ?? 99) || String(a.name ?? "").localeCompare(String(b.name ?? "")));
  return {
    xi: xi.map((r) => r.playerId),
    twelfth: mine.find((r) => r.twelfth)?.playerId ?? null,
    captain: xi.find((r) => r.captain === true)?.playerId ?? null,
    keeper: xi.find((r) => r.keeper === true)?.playerId ?? null,
  };
}

/**
 * Who can be picked: the team's boys as the roster read gave them, with this
 * fixture's answer beside each where the readiness read has one. A boy already
 * on the sheet who is not on the roster (picked from another side), and a boy
 * the coach has added from another team (`added`), are kept, so saving never
 * quietly drops him. Each carries `team` (his own team, where the roster read
 * knows it) and `from`: that team's code when it is not this fixture's, so the
 * screen can say "from U13A". Null for the fixture team's own boys.
 *
 * A boy from another school is never added: an `added` id is taken only if the
 * roster read puts him at this school. A sheet row is kept as it stood.
 *
 * Health is the status tier only (D4): the word, and the date he is back where
 * he is restricted and this reader may see the tier. Never a reason.
 * @param {{id: string, name: string, school?: string | null, team?: string | null, role?: string | null, bowlStyle?: string | null}[] | null} players  the `players` read, adapted
 * @param {any[] | null} readiness  the `readiness` read, adapted
 * @param {{playerId: string, name: string, side: string | null}[] | null} squad  the `match_squad` read, adapted
 * @param {{school: string | null, teamCode: string | null, end: "home" | "away", may: {status: boolean}, added?: Iterable<string>}} o
 * `role` and `bowl` (F, M or S) are the roster read's, for the balance; null where it has none.
 * @returns {{id: string, name: string, team: string | null, from: string | null, state: string | null, words: string | null, back: string | null, role: string | null, bowl: string | null}[]}
 */
export function candidates(players, readiness, squad, { school, teamCode, end, may, added = [] }) {
  const answer = new Map((readiness ?? []).map((r) => [r.playerId, r]));
  const known = new Map((players ?? []).map((p) => [p.id, p]));
  const atSchool = (/** @type {{school?: string | null}} */ p) => !school || p.school === school;
  const roster = (players ?? []).filter((p) => atSchool(p) && (!teamCode || p.team === teamCode));
  const rows = roster.map((p) => ({ id: p.id, name: p.name }));
  const have = new Set(rows.map((r) => r.id));
  for (const r of squad ?? []) if (r.side === end && !have.has(r.playerId)) { rows.push({ id: r.playerId, name: r.name }); have.add(r.playerId); }
  for (const id of added) { const p = known.get(id); if (p && atSchool(p) && !have.has(id)) { rows.push({ id, name: p.name }); have.add(id); } }
  return rows.sort((a, b) => a.name.localeCompare(b.name)).map((r) => {
    const a = answer.get(r.id);
    const state = a ? stateOf(a, may) : null;
    const p = known.get(r.id);
    const team = p && atSchool(p) ? p.team ?? null : null;
    return { ...r, team, from: team && teamCode && team !== teamCode ? team : null,
      state, words: state ? stateWords(a, state) : null, back: state === "restricted" && !a.hurt ? (a.returnDate ?? null) : null,
      role: p?.role ?? null, bowl: p?.bowlStyle ?? null };
  });
}

/**
 * Why a boy cannot be picked, in a few words, by the word the check gives
 * (events-api.mjs whyNot). The server still decides at the save. No age, no
 * date, and nothing about which parent or what is missing from his record.
 */
export const CANT_WORDS = Object.freeze({
  terms: "Can't be picked yet: his family hasn't agreed",
  no_birthday: "Can't be picked yet: no date of birth on record",
  too_old: "Can't be picked: too old for this side. The school office moves him",
  left: "Can't be picked: he has left the school",
  joined: "Can't be picked: the office keeps one record of him now. Pick that one",
  other: "Can't be picked for this fixture",
});

/** The most boys one check asks about (events-api.mjs CHECK_LIMIT). */
export const CHECK_LIMIT = 100;

/**
 * The check's answer as each boy's words, by his id. An answer that did not
 * come marks nobody: the save says what is wrong, as it always has.
 * @param {{cannot?: {playerId: string, why: string}[]} | null | undefined} answer
 * @returns {Map<string, string>}
 */
export const cannotPick = (answer) => new Map((answer?.cannot ?? []).map((c) =>
  [c.playerId, /** @type {Record<string, string>} */ (CANT_WORDS)[c.why] ?? CANT_WORDS.other]));

/** How many names the finder lists at once; the rest are reached by typing more. */
export const FIND_LIMIT = 8;

/**
 * The finder for "a boy from another team": the school's boys the `players`
 * read already returns, who are on a team other than this fixture's and are
 * not already in the list, whose name holds every word typed (any case). Only
 * this school's: a boy from another school is never offered, whatever the read
 * returned. Nothing is offered until something is typed, so the screen never
 * lists the whole school. Sorted by team, then name; `more` counts what
 * FIND_LIMIT left out.
 * @param {{id: string, name: string, school?: string | null, team?: string | null}[] | null} players
 * @param {string} query
 * @param {{school: string | null, teamCode: string | null, have: Iterable<string>}} o  `have`: the ids already in the list
 * @returns {{rows: {id: string, name: string, team: string | null}[], more: number}}
 */
export function findOthers(players, query, { school, teamCode, have }) {
  const words = String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!school || !teamCode || !words.length) return { rows: [], more: 0 };
  const skip = new Set(have);
  const hits = (players ?? [])
    .filter((p) => p.school === school && p.team !== teamCode && !skip.has(p.id) && words.every((w) => p.name.toLowerCase().includes(w)))
    .sort((a, b) => (a.team == null) - (b.team == null) || String(a.team).localeCompare(String(b.team)) || a.name.localeCompare(b.name));
  return { rows: hits.slice(0, FIND_LIMIT).map((p) => ({ id: p.id, name: p.name, team: p.team ?? null })), more: Math.max(0, hits.length - FIND_LIMIT) };
}

/** Who the filler may take, by the answer given: yes first, then whoever has not said. Never a no, a doubt or a boy who is restricted. */
const FILL_TIERS = Object.freeze([["available"], ["needs_reconfirming"], ["unanswered", null]]);
const ROLE_ORDER = Object.freeze({ batter: 0, keeper: 1, allrounder: 2, bowler: 3 });
const roleRank = (/** @type {{role?: string | null} | undefined} */ b) => /** @type {Record<string, number>} */ (ROLE_ORDER)[b?.role ?? ""] ?? 1;
const bowls = (/** @type {{role?: string | null}} */ b) => b.role === "bowler" || b.role === "allrounder";

/**
 * The fixtures this side played before this one, newest first, each with the
 * end it was at: where the filler looks for the last side named.
 * @param {any[] | null | undefined} matches  the `matches` read, adapted
 * @param {{id: string, startsAt?: string | null}} match
 * @param {{school: string | null, teamCode: string | null, now: number}} o
 * @returns {{id: string, end: "home" | "away"}[]}
 */
export function earlierMatches(matches, match, { school, teamCode, now }) {
  if (!school || !teamCode) return [];
  const before = Math.min(now, match.startsAt ? Date.parse(match.startsAt) : now);
  return (matches ?? []).flatMap((m) => {
    const at = m.startsAt ? Date.parse(m.startsAt) : NaN;
    if (m.id === match.id || m.calledOff || !(at < before)) return [];
    const end = m.schoolId === school && m.homeTeam === teamCode ? /** @type {const} */ ("home")
      : m.awaySchoolId === school && m.awayTeamCode === teamCode ? /** @type {const} */ ("away") : null;
    return end ? [{ id: m.id, end, at }] : [];
  }).sort((a, b) => b.at - a.at).map(({ id, end }) => ({ id, end }));
}

/**
 * Fills the side for the coach to change. The boys he has picked stay where
 * they are. With a last side, it is that side in that order, and whoever can
 * no longer play gives his place to the next boy; without one, those who said
 * yes come first, with a keeper and five who bowl where the list has them, and
 * the batters bat first. Nothing is saved: it is a draft like any other.
 * The captain and keeper are last match's where they still play. No captain is
 * ever guessed; the keeper is, only where one boy alone of the side keeps.
 * @param {Draft} d
 * @param {{id: string, from?: string | null, state: string | null, role: string | null}[]} boys  the candidates
 * @param {{cannot: {has: (id: string) => boolean}, last?: Draft | null}} o
 * @returns {Draft}
 */
export function fillSide(d, boys, { cannot, last = null }) {
  const byId = new Map(boys.map((b) => [b.id, b]));
  const tierOf = (/** @type {{state: string | null}} */ b) => FILL_TIERS.findIndex((t) => t.includes(b.state === "unknown" ? null : b.state));
  const used = new Set([...d.xi, ...(d.twelfth ? [d.twelfth] : [])]);
  const able = (/** @type {string} */ id) => { const b = byId.get(id); return !!b && !used.has(id) && !cannot.has(id) && tierOf(b) >= 0; };
  const xi = [...d.xi];
  const add = (/** @type {string} */ id) => { xi.push(id); used.add(id); };

  const before = (last?.xi ?? []).filter((id) => !used.has(id));
  const keep = new Set(before.filter(able).slice(0, SIDE_SIZE - xi.length));
  // The rest of the list, best answer first; a boy brought in from another side is only ever the coach's own choice.
  const wanted = SIDE_SIZE - xi.length - keep.size;
  const subs = /** @type {string[]} */ ([]);
  const chosen = () => [...xi, ...keep, ...subs].map((id) => byId.get(id)).filter((b) => b != null);
  for (let t = 0; t < FILL_TIERS.length && subs.length < wanted; t++) {
    const tier = boys.filter((b) => able(b.id) && !b.from && !keep.has(b.id) && tierOf(b) === t);
    const take = (/** @type {(b: any) => boolean} */ is, /** @type {number} */ upTo) => {
      for (const b of tier) if (subs.length < wanted && !subs.includes(b.id) && is(b) && chosen().filter(is).length < upTo) subs.push(b.id);
    };
    take((b) => b.role === "keeper", 1);
    take(bowls, 5);
    take((b) => !bowls(b) && b.role !== "keeper", SIDE_SIZE);
    take(() => true, SIDE_SIZE);
  }
  subs.sort((a, b) => roleRank(byId.get(a)) - roleRank(byId.get(b)));
  // Last match's order, a new boy in the place of the one he is in for; any over go in at the foot.
  for (const id of before) { if (xi.length >= SIDE_SIZE) break; if (keep.has(id)) add(id); else { const s = subs.shift(); if (s) add(s); } }
  for (const s of subs) if (xi.length < SIDE_SIZE) add(s);

  const keepers = xi.filter((id) => byId.get(id)?.role === "keeper");
  const here = (/** @type {string | null | undefined} */ id) => (id && xi.includes(id) ? id : null);
  return { ...d, xi, captain: d.captain ?? here(last?.captain), keeper: d.keeper ?? here(last?.keeper) ?? (keepers.length === 1 ? keepers[0] : null) };
}

/**
 * What the filler did, in a line or two the coach can check.
 * @param {Draft} was @param {Draft} now @param {Draft | null} last
 * @param {Map<string, {name: string, state: string | null}>} boys @param {(id: string) => string} lastName  a boy of last match's side who may not be on the list now
 */
export function filledWords(was, now, last, boys, lastName) {
  const added = now.xi.filter((id) => !was.xi.includes(id));
  if (!added.length) return "Nobody else on the list can be picked: the rest said no, are restricted, or can't play yet.";
  const names = (/** @type {string[]} */ ids) => ids.map((id) => boys.get(id)?.name ?? lastName(id)).join(", ");
  const out = last ? last.xi.filter((id) => !now.xi.includes(id)) : [], fresh = last ? added.filter((id) => !last.xi.includes(id)) : [];
  const silent = added.filter((id) => { const s = boys.get(id)?.state; return s !== "available"; }).length;
  const lines = [last ? (out.length || fresh.length ? "Last match's side and order, with changes." : "The same side and order as last match.") : "Picked from the squad, those who said yes first. No earlier side was found."];
  if (out.length) lines.push(`Out: ${names(out)}.`);
  if (fresh.length) lines.push(`In: ${names(fresh)}.`);
  if (silent) lines.push(`${silent} ${silent === 1 ? "has" : "have"} not said yes yet.`);
  if (now.xi.length < SIDE_SIZE) lines.push(`${SIDE_SIZE - now.xi.length} still to find.`);
  return lines.join(" ");
}

/**
 * Picks a boy for the XI, at the foot of the order. He leaves the twelfth's
 * place if he held it. A twelfth XI is not taken: the side stays at eleven.
 * @param {Draft} d @param {string} id @returns {Draft}
 */
export function pick(d, id) {
  if (d.xi.includes(id) || d.xi.length >= SIDE_SIZE) return d;
  return { ...d, xi: [...d.xi, id], twelfth: d.twelfth === id ? null : d.twelfth };
}

/** Takes a boy out of the XI; he no longer captains or keeps. @param {Draft} d @param {string} id @returns {Draft} */
export function drop(d, id) {
  if (!d.xi.includes(id)) return d;
  return { ...d, xi: d.xi.filter((x) => x !== id), captain: d.captain === id ? null : d.captain, keeper: d.keeper === id ? null : d.keeper };
}

/**
 * Moves a boy to place `to` in the order (0 is number 1), the rest closing up
 * around him. Out of range is clamped; a boy not in the XI changes nothing.
 * @param {Draft} d @param {string} id @param {number} to @returns {Draft}
 */
export function move(d, id, to) {
  const from = d.xi.indexOf(id);
  if (from < 0) return d;
  const at = Math.max(0, Math.min(d.xi.length - 1, Math.trunc(to)));
  if (at === from) return d;
  const xi = d.xi.filter((x) => x !== id);
  xi.splice(at, 0, id);
  return { ...d, xi };
}

/** One place up (-1) or down (+1): the tap that does what a drag does. @param {Draft} d @param {string} id @param {number} by @returns {Draft} */
export const moveBy = (d, id, by) => move(d, id, d.xi.indexOf(id) + by);

/**
 * Makes a boy the twelfth man (he leaves the XI and no longer captains or
 * keeps, and the old twelfth is unnamed), or clears the place if he already
 * holds it, or with null.
 * @param {Draft} d @param {string | null} id @returns {Draft}
 */
export function setTwelfth(d, id) {
  if (id == null || d.twelfth === id) return { ...d, twelfth: null };
  const out = drop(d, id);
  return { ...out, twelfth: id };
}

/** Names the captain, one of the XI, or nobody with null. A boy not in the XI changes nothing. @param {Draft} d @param {string | null} id @returns {Draft} */
export const setCaptain = (d, id) => (id == null || d.xi.includes(id) ? { ...d, captain: id ?? null } : d);

/** Names the wicketkeeper, one of the XI, or nobody with null. The captain may keep. @param {Draft} d @param {string | null} id @returns {Draft} */
export const setKeeper = (d, id) => (id == null || d.xi.includes(id) ? { ...d, keeper: id ?? null } : d);

/**
 * What the route would be sent: the XI in batting order, each at his place,
 * the captain and keeper marked, then the twelfth, who carries no number.
 * @param {Draft} d @returns {{playerId: string, battingNo?: number, twelfth?: true, captain?: true, keeper?: true}[]}
 */
export function payload(d) {
  const xi = d.xi.map((id, i) => ({
    playerId: id, ...(i < SIDE_SIZE ? { battingNo: i + 1 } : {}),
    ...(d.captain === id ? { captain: /** @type {const} */ (true) } : {}), ...(d.keeper === id ? { keeper: /** @type {const} */ (true) } : {}),
  }));
  return d.twelfth ? [...xi, { playerId: d.twelfth, twelfth: /** @type {const} */ (true) }] : xi;
}

/**
 * What stops a save before the round trip, in the route's codes: nobody
 * picked, or more than eleven in the order (a sheet saved before this screen
 * could hold more). The order can hold no duplicate number and the captain and
 * keeper are always among the XI, so nothing else is checked here.
 * @param {Draft} d @returns {{code: string | null}}
 */
export function checkDraft(d) {
  if (!d.xi.length && !d.twelfth) return { code: "players_required" };
  if (d.xi.length > SIDE_SIZE) return { code: "too_many" };
  return { code: null };
}

/** "11 of 11 picked". @param {Draft} d */
export const pickedWords = (d) => `${d.xi.length} of ${SIDE_SIZE} picked`;

/**
 * The XI's bowling, as counts: a bowler or an all-rounder whose style is
 * recorded is pace (F, M) or spin (S); one whose style is not recorded is
 * counted as that. Nothing is guessed from a name or a figure.
 * @param {string[]} xi @param {Map<string, {role: string | null, bowl: string | null}>} boys
 * @returns {{pace: number, spin: number, unknown: number}}
 */
export function bowlingBalance(xi, boys) {
  const out = { pace: 0, spin: 0, unknown: 0 };
  for (const id of xi) {
    const b = boys.get(id);
    if (!b || (b.role !== "bowler" && b.role !== "allrounder")) continue;
    if (b.bowl === "F" || b.bowl === "M") out.pace++;
    else if (b.bowl === "S") out.spin++;
    else out.unknown++;
  }
  return out;
}

/** "4 pace · 2 spin", with "1 bowler's style not recorded" where that is so. @param {{pace: number, spin: number, unknown: number}} b */
export function balanceWords(b) {
  const head = `${b.pace} pace · ${b.spin} spin`;
  return b.unknown ? `${head} · ${b.unknown} bowler${b.unknown === 1 ? "'s" : "s'"} style not recorded` : head;
}

/**
 * The reserves (every boy in neither the XI nor the twelfth's place), grouped
 * by the answer his family or he gave for this fixture: yes first, because
 * the side is picked from those who said yes. Only groups with a boy in them,
 * in this order; within a group, as given (the candidates come sorted by name).
 */
export const RESERVE_GROUPS = Object.freeze([
  Object.freeze({ key: "available", heading: "Said yes" }),
  Object.freeze({ key: "doubtful", heading: "Doubtful" }),
  Object.freeze({ key: "needs_reconfirming", heading: "Asked again" }),
  Object.freeze({ key: "unanswered", heading: "No answer yet" }),
  Object.freeze({ key: "unavailable", heading: "Said no" }),
  Object.freeze({ key: "restricted", heading: "Restricted" }),
  Object.freeze({ key: "unknown", heading: "Availability not shown" }),
]);

/**
 * @template {{id: string, state: string | null}} B
 * @param {B[]} boys @param {Draft} d
 * @returns {{key: string, heading: string, boys: B[]}[]}
 */
export function reserveGroups(boys, d) {
  const out = new Set([...d.xi, ...(d.twelfth ? [d.twelfth] : [])]);
  const keyOf = (/** @type {string | null} */ s) => (s && RESERVE_GROUPS.some((g) => g.key === s) ? s : "unknown");
  return RESERVE_GROUPS.map((g) => ({ key: g.key, heading: g.heading, boys: boys.filter((b) => !out.has(b.id) && keyOf(b.state) === g.key) }))
    .filter((g) => g.boys.length > 0);
}

/** Said once beside the save, so a coach knows a save is the publish. */
export const SAVE_IS_PUBLISH_WORDS = "Saving publishes the sheet: the boys on it, their families and the side's staff see the names and the order.";

/** The route's codes, as sentences a coach can act on. Each says nothing was saved where that is true. */
export const REFUSAL_WORDS = Object.freeze({
  side_must_be_home_or_away: "This screen could not tell which side of the fixture is yours. Close it, open it again from the fixture, and nothing has been saved.",
  players_required: "Pick at least one boy before you save.",
  player_id_required: "A line on the sheet has no boy in it. Close this, open it again, and nothing has been saved.",
  duplicate_player: "A boy is on the sheet twice. Take one of them off. Nothing was saved.",
  batting_no_must_be_1_to_11: "Batting numbers run from 1 to 11. Nothing was saved.",
  duplicate_batting_no: "Two boys have the same batting number. Each number goes to one boy. Nothing was saved.",
  twelfth_man_has_no_batting_no: "The twelfth man does not bat, so he has no batting number. Nothing was saved.",
  too_many: "There are more than eleven in the order. Take a boy out before you save.",
  one_captain: "A side has one captain. Nothing was saved.",
  one_keeper: "A side has one wicketkeeper. Nothing was saved.",
  twelfth_man_cannot_captain_or_keep: "The twelfth man does not play, so he cannot captain or keep. Nothing was saved.",
  captain_must_be_true_or_false: "The server could not read who captains. Nothing was saved. Close this and open it again.",
  keeper_must_be_true_or_false: "The server could not read who keeps wicket. Nothing was saved. Close this and open it again.",
  not_permitted: "You are not allowed to name this side. Nothing was saved.",
});

/**
 * A 409 is a race, whatever index it names: another save of this side landed
 * at the same moment (the route serialises saves of one side, so this is what
 * is left of it). Said as what happened, never as "a side has one captain",
 * which would tell the coach his own sheet was wrong.
 */
export const RACE_WORDS = "Someone else saved this side at the same moment. Nothing of yours was saved; open it again to see what stands.";

/** Capitalised, and ended with a full stop if the database's sentence has none. @param {string} s */
const sentence = (s) => { const t = s.trim(); return t ? `${t.charAt(0).toUpperCase()}${t.slice(1)}${/[.!?]$/.test(t) ? "" : "."}` : t; };

/**
 * Which boy a trigger's message names. The age rule and the registration rule
 * both put his name in the sentence ("B Khumalo is U14 for 2027 and cannot
 * play U13A"; "cannot select B Khumalo: not registered to
 * play"). The longest name found wins, so "T Bekker" is not taken for "T
 * Bekkers". Null when it names nobody (a band the database cannot check).
 * @param {string | null | undefined} detail @param {{id: string, name: string}[]} boys
 * @returns {string | null}
 */
export function boyNamed(detail, boys) {
  const text = String(detail ?? "");
  // The database writes his name as recorded. Two of these boys may share it:
  // then the sentence names neither, and stands on its own.
  let best = "", ids = /** @type {string[]} */ ([]);
  for (const b of boys) {
    const name = bareName(b.name);
    if (!name || !text.includes(name) || name.length < best.length) continue;
    ids = name === best ? [...ids, b.id] : [b.id];
    best = name;
  }
  return ids.length === 1 ? ids[0] : null;
}

/**
 * A refusal or a failure, as what the screen says and where.
 *
 * A trigger refusal (400 not_eligible) is the database's own sentence, put
 * beside the boy it names; the side as it stood is unchanged, because the
 * route is one transaction. A code the route names is the sentence above.
 * No answer at all is NOT "nothing was saved": the request may have got there.
 * @param {{status?: number, code?: string, detail?: string | null} | null | undefined} e  an ApiError
 * @param {{id: string, name: string}[]} boys
 * @returns {{words: string, boyId: string | null}}
 */
export function refusalWords(e, boys) {
  const code = e?.code;
  if (code === "not_eligible") {
    // Who can put it right, in a coach's words: the trigger's own sentence names a state of the record (db/08).
    const waits = /^cannot select (.+): not registered to play/.exec(String(e?.detail ?? ""));
    if (waits) return { words: `${waits[1]} can't be picked yet: no parent or guardian has agreed to the school's terms for him. A parent agrees in SCRBRD, or the office records a signed form. Nothing was saved.`, boyId: boyNamed(e?.detail, boys) };
    const words = sentence(String(e?.detail ?? "")) || "The database would not accept this side.";
    // db/260's words, or db/240's, and who can put it right.
    const way = / is (?:U\d+|over U19) for \d{4} and cannot play | on 31 December \d{4}, so he /.test(words) ? " The school office can move him, or correct his date of birth." : "";
    return { words: `${words} Nothing was saved.${way}`, boyId: boyNamed(e?.detail, boys) };
  }
  if (e?.status === 409) return { words: RACE_WORDS, boyId: null };
  if (code && /** @type {Record<string, string>} */ (REFUSAL_WORDS)[code]) return { words: /** @type {Record<string, string>} */ (REFUSAL_WORDS)[code], boyId: null };
  if (e?.status) return { words: `The side was not saved. The server said ${code || `HTTP ${e.status}`}.`, boyId: null };
  return { words: "Could not reach the server, so the side may not have been saved. Close this and look at the Coach tab to see what stands.", boyId: null };
}
