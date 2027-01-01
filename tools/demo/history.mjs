#!/usr/bin/env node
/**
 * Three seasons of history for the DEMO copy: Hilton 1XI and Westville 1XI,
 * ball by ball, so a player's whole career can be shown.
 *
 *   node tools/demo/history.mjs <out-dir>
 *
 * Writes history-1.sql, history-2.sql and history-3.sql (fitness tests, after
 * db/268): paste them into scrbrd-demo's SQL Editor in that order. Each file is one statement, one transaction, and
 * checks its own text by md5 before running. Pasting a file twice adds
 * nothing. The first also adds the invented players and two officials; the
 * second also adds R Pillay's honours.
 *
 * The balls travel as compact strings, one per innings (see encode()), and a
 * plpgsql block in the same file writes them out as ball_event rows.
 *
 * A file refuses a database that holds any account outside @example.invalid
 * (production does), and one without the 330 invented players and R Pillay.
 *
 * Every person and every opposing side is invented; the dates are in the past;
 * results are confirmed by the home school's director of sport (or office).
 *
 * KEPT CAREER FIGURES (db/255): each file ends by filling them for its own
 * matches when career_keep_match() is there. Without db/255 the reads work, and
 * are slow with this much history: paste db/255 first.
 *
 * The balls are built with the pad's own constructors, and the rows are the
 * ones toRow() would have made of them. Triggers that raise notices are switched off
 * for the length of each file (no phone is told about a match of 2024).
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  inningsStart, batters, bowler, ball, keeper, sealInnings, deriveInnings,
  placementFromTap, BALL_TYPE,
} from "@scrbrd/scoring";

export const HIL = "11111111-1111-1111-1111-111111111111";
export const WES = "22222222-2222-2222-2222-222222222222";
const HIL_GROUND = "ffffffff-0000-0000-0000-000000000001";
const WES_GROUND = "ffffffff-0000-0000-0000-000000000002";
const SCORER = "88888888-0000-0000-0000-000000000006";   // scorer@, the login page's Scorer button
const DOS_HIL = "88888888-0000-0000-0000-000000000007";  // sarah@
const OFFICE_WES = "88888888-0000-0000-0000-00000000000d"; // registrar.wes@
export const UMPIRE = "de400000-0000-4000-9000-000000000001";
const SCORER2 = "de400000-0000-4000-9000-000000000002";

export const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";
const seed = (n) => `aaaaaaaa-0000-0000-0000-00000000000${n}`;
const wesSeed = (n) => `bbbbbbbb-0000-0000-0000-00000000000${n}`;
const boy = (n) => `de300000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const added = (n) => `de400000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Invented, and born 2008: an adult by now, so no guardian link stands between him and a team sheet. */
const ADDED = [
  [1, "Ruan Oosthuizen", "keeper", "R", null, "2008-03-11"],
  [2, "Kyle Zondani", "batter", "R", null, "2008-05-02"],
  [3, "Tumi Sefolosha", "allrounder", "L", "M", "2008-06-19"],
  [4, "Daniel Pretorius", "bowler", "R", "F", "2008-07-30"],
  [5, "Aryan Govindsamy", "bowler", "R", "S", "2008-09-14"],
  [6, "Luyanda Mthiyane", "batter", "L", null, "2008-10-05"],
  [7, "Connor Ashworth", "bowler", "R", "F", "2008-04-23"],
  [8, "Sipho Nxumalo", "batter", "R", null, "2008-02-08"],
  [9, "Jared Kleynhans", "allrounder", "R", "M", "2008-11-21"],
];

/** The two sides: batting order, keeper, captain and attack (typed per side). */
const SIDES = {
  HIL: {
    school: HIL, label: "Hilton College 1XI",
    // James Whitfield, Ruan, R Pillay, Bekker, Kyle, Luyanda, Tumi, Jared, S Naidoo, Daniel, Connor, Aryan (M Cele has no consent on file: never picked)
    xi: [seed(1), added(8), PILLAY, seed(2), added(2), added(1), added(3), added(9), seed(3), added(4), added(7)],
    bench: [added(6), added(5)],
    keeper: added(1), captain: seed(2),
    attack: [added(4), added(7), PILLAY, seed(3), added(3), added(9), added(5)],
  },
  WES: {
    school: WES, label: "Westville Boys' High 1XI",
    xi: [boy(1), wesSeed(2), boy(2), boy(3), boy(4), boy(5), boy(6), boy(7), wesSeed(1), boy(8), boy(9)],
    bench: [boy(10), boy(11)],
    keeper: boy(5), captain: wesSeed(2),
    attack: [wesSeed(1), boy(8), boy(9), boy(3), boy(6)],
  },
};
const NAMES = {
  [seed(1)]: "James Whitfield", [seed(2)]: "T Bekker", [seed(3)]: "S Naidoo", [PILLAY]: "R Pillay",
  [wesSeed(1)]: "D Mkhize", [wesSeed(2)]: "K Botha",
  ...Object.fromEntries(ADDED.map(([n, name]) => [added(n), name])),
};
const OPPONENTS = ["Midlands Invitational XI", "Umgeni Valley XI", "Berea Park Colts", "Highway Select XI", "Valley Ridge High 1XI"];
const INITIALS = "ABCDEGHJKLMNPRSTVW";
const SURNAMES = ["Naicker", "Dube", "Fourie", "Mkhwanazi", "Jacobs", "Reddy", "Smit", "Khoza", "Moodley", "Venter", "Sithebe", "Baloyi",
  "Daniels", "Ngubane", "Steyn", "Pather", "Mabena", "Louw", "Chetty", "Hadebe", "Cronje", "Vawda", "Mbeki", "Olivier"];

// ── Chance, the same every run ──
function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (rng, list) => list[Math.floor(rng() * list.length)];
const weighted = (rng, pairs) => { let x = rng() * pairs.reduce((s, p) => s + p[1], 0); for (const [v, w] of pairs) if ((x -= w) < 0) return v; return pairs.at(-1)[0]; };

/** R Pillay's forty innings: [runs, not out]. One hundred; a handful of ducks, fifties and not outs; an average in the thirties. */
export const PILLAY_PLAN = [
  [12, 0], [45, 0], [3, 0], [72, 0], [28, 1], [0, 0], [34, 0], [56, 0], [8, 0], [22, 0], [104, 1], [19, 0], [41, 0], [5, 0],
  [74, 0], [31, 1], [14, 0], [0, 0], [58, 0], [27, 0], [9, 0], [38, 0], [66, 1], [17, 0], [44, 0], [2, 0], [23, 0], [69, 0],
  [11, 0], [35, 0], [55, 1], [6, 0], [29, 0], [63, 0], [16, 0], [39, 0], [0, 0], [57, 0], [21, 0], [33, 0],
];

/** The shots a ball may be played with, by what it brought. */
const SHOTS = { none: ["fwd_def", "leave", "drive"], some: ["drive", "cut", "pull", "flick", "glance", "sweep"], six: ["loft", "slog", "pull"] };
/**
 * Where ball `n` of an innings went, and how it was played: worked out from its
 * number, here and in the SQL alike, so the files need not carry it.
 */
function placeOf(m, innings, n, runs) {
  const h = createHash("md5").update(`${m}:${innings}:${n}`).digest("hex"), at = (i) => parseInt(h.slice(i, i + 6), 16);
  const shots = runs === 0 ? SHOTS.none : runs >= 6 ? SHOTS.six : SHOTS.some;
  return { angle: at(0) % 360, radius: (runs === 0 ? 25 : runs >= 4 ? 95 : 45 + (at(6) % 31)) / 100, shot: shots[at(12) % shots.length] };
}

/** What a batter is going to make, by where he bats. */
function planFor(rng, pos, collapse) {
  if (collapse) return { target: weighted(rng, [[0, 4], [2, 3], [6, 3], [11, 2], [19, 1]]), out: true };
  const top = pos < 3, mid = pos >= 3 && pos < 7;
  const target = top ? weighted(rng, [[0, 1], [5, 2], [14, 3], [27, 3], [38, 3], [54, 2], [71, 1]])
    : mid ? weighted(rng, [[0, 1], [4, 3], [10, 4], [21, 3], [33, 2], [52, 1]])
      : weighted(rng, [[0, 2], [2, 4], [6, 4], [13, 2], [22, 1]]);
  return { target, out: rng() < 0.88 };
}

/**
 * One innings, as a scorer's pad would log it.
 * @param {{ rng: () => number, m: number, innings: number, idp: string, t0: number, overs: number, bat: any, field: any, plans: any[], target: number|null, hot: string|null }} a
 */
function inningsLog({ rng, m, innings, idp, t0, overs, bat, field, plans, target, hot, bowlersDay }) {
  const log = [];
  let n = 0;
  const add = (ev) => { const e = { ...ev, innings, id: `${idp}-${innings}-${++n}`, clientTs: t0 + n * 25000 }; log.push(e); return e; };
  add(inningsStart({
    battingTeam: bat.key, bowlingTeam: field.key, teamKey: bat.key, bowlingTeamKey: field.key,
    squad: bat.order.map((id) => ({ id, name: nameOf(id) })),
    bowlingSquad: field.hosted ? field.order.map((id) => ({ id, name: nameOf(id) })) : [],
    overs, captureProfile: "full", ...(target != null ? { target } : {}),
  }));
  add(keeper({ keeper: field.keeper }));
  add(batters({ striker: bat.order[0], nonStriker: bat.order[1] }));
  const queue = bat.order.slice(2);
  const bowled = new Map();            // bowler → overs
  const cap = Math.ceil(overs / 5);
  let lastBowler = null, afterNoBall = false, oi = 0;
  const score = new Map();
  const planOf = (id) => plans[bat.order.indexOf(id)] ?? { target: 6, out: true };
  for (let guard = 0; guard < 500; guard++) {
    let inn = deriveInnings(log);
    if (inn.complete || inn.wickets >= 10 || inn.balls >= overs * 6 || (target != null && inn.runs >= target)) break;
    if (inn.striker == null || inn.nonStriker == null) {
      if (!queue.length) break;
      add(batters(inn.striker == null ? { striker: queue.shift() } : { nonStriker: queue.shift() }));
      inn = deriveInnings(log);
    }
    if (inn.bowler == null) {
      const can = field.attack.filter((b) => b !== lastBowler && (bowled.get(b) ?? 0) < cap);
      // The first two seamers open; then round the rest.
      const who = can.length ? (oi < 2 && can.includes(field.attack[oi]) ? field.attack[oi] : can[Math.floor(rng() * can.length)])
        : field.attack.find((b) => b !== lastBowler);
      add(bowler({ bowler: who }));
      bowled.set(who, (bowled.get(who) ?? 0) + 1);
      lastBowler = who; oi += 1;
      inn = deriveInnings(log);
    }
    const s = inn.striker, ns = inn.nonStriker, b = inn.bowler;
    const who = { striker: s, nonStriker: ns, bowler: b };
    const plan = planOf(s);
    const got = score.get(s) ?? 0;
    const due = got >= plan.target && plan.out;
    const free = afterNoBall; afterNoBall = false;
    const tap = (runs) => {
      // The draws it once took are still taken: every score in the history stays as it was.
      rng(); rng(); if (runs > 0 && runs < 4) rng();
      const { shot, angle, radius } = placeOf(m, innings, n + 1, runs);
      return { shot, ...placementFromTap({ angle, radius }) };
    };
    const extra = rng();
    if (extra < 0.035) { add(ball({ ...who, type: BALL_TYPE.WIDE, value: rng() < 0.12 ? 1 : 0 })); continue; }
    if (extra < 0.05) {
      const v = weighted(rng, [[0, 5], [1, 3], [4, 1]]);
      add(ball({ ...who, type: BALL_TYPE.NO_BALL, value: v })); score.set(s, got + v); afterNoBall = true; continue;
    }
    if (extra < 0.065) { add(ball({ ...who, type: BALL_TYPE.LEG_BYE, value: 1 })); continue; }
    if (extra < 0.075) { add(ball({ ...who, type: BALL_TYPE.BYE, value: weighted(rng, [[1, 6], [2, 1], [4, 1]]) })); continue; }
    // A run out, now and then.
    if (!free && got > 0 && plan.out && due && rng() < 0.08) {
      add(ball({ ...who, type: BALL_TYPE.WICKET, value: 1, dismissal: "run_out", dismissed: ns, outAt: "bowler_end", fielder: pick(rng, field.order) }));
      score.set(s, got + 1); continue;
    }
    // A bowler's day: every fifth match one of each side's runs through the order (never R Pillay's wicket).
    const onSong = bowlersDay && b === hot && !free && s !== PILLAY && rng() < 0.16;
    if (onSong || (due && !free && rng() < (b === hot ? 0.95 : 0.4))) {
      const spin = field.spinners.includes(b);
      const way = weighted(rng, [["caught", 50], ["bowled", 24], ["lbw", 16], ["stumped", spin ? 10 : 0]]);
      const fielder = way === "caught" ? pick(rng, field.order.filter((x) => x !== b)) : way === "stumped" ? field.keeper : undefined;
      add(ball({ ...who, type: BALL_TYPE.WICKET, value: 0, dismissal: way, ...(fielder ? { fielder } : {}),
        ...(way === "caught" ? tap(2) : {}) }));
      continue;
    }
    // Runs: freely until his target, carefully after it (a not-out innings goes on).
    const room = plan.out ? Math.max(plan.target - got, 0) : 99;
    const quick = plan.target >= 90 ? 1.8 : 1;
    let v = weighted(rng, [[0, 38], [1, 34], [2, 9], [3, 1], [4, 12 * quick], [6, 3 * quick]]);
    if (due) v = rng() < 0.8 ? 0 : 1;
    else if (!plan.out && got >= plan.target) v = rng() < 0.93 ? 0 : 1;      // not out: he sees it through
    else if (v > room) v = room === 5 ? 4 : room;
    score.set(s, got + v);
    add(ball({ ...who, type: BALL_TYPE.RUN, value: v, ...(v > 0 || rng() < 0.3 ? tap(v) : {}) }));
  }
  const folded = deriveInnings(log);
  add(sealInnings(folded, folded.endReason ?? "overs_complete"));
  return { log, runs: folded.runs, wickets: folded.wickets };
}

/** Name of a ref: a seeded or added player's, a Westville boy's (filled from the database), or the typed name itself. */
function nameOf(ref) {
  if (NAMES[ref]) return NAMES[ref];
  if (ref.startsWith("de300000")) return `$${ref}`;
  return ref;
}

// ── The calendar ──
/** Saturdays and Wednesdays of a season's two windows, up to `last` (YYYY-MM-DD). */
function matchDays(year, last) {
  const days = [];
  for (const [from, to] of [[`${year}-01-20`, `${year}-03-28`], [`${year}-10-01`, `${year}-12-19`]]) {
    for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
      const day = d.toISOString().slice(0, 10);
      if ([3, 6].includes(d.getUTCDay()) && day <= last) days.push(day);
    }
  }
  return days;
}
export const LAST_DAY = "2026-12-19";

/** The fixtures: 22 a season, of which six are Hilton v Westville, eight each against invented sides. */
function fixtureList() {
  const list = [];
  let m = 0;
  for (const year of [2024, 2025, 2026]) {
    const days = matchDays(year, LAST_DAY);
    const kinds = [];
    for (let i = 0; i < 6; i++) kinds.push("derby");
    for (let i = 0; i < 8; i++) kinds.push("hil", "wes");
    // Spread evenly over the year's dates, in a fixed order.
    const order = kinds.map((k, i) => [k, (i * 7) % kinds.length]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
    order.forEach((kind, i) => {
      m += 1;
      list.push({ m, year, kind, day: days[Math.floor((i * days.length) / order.length)], overs: i % 9 === 4 ? 50 : 20 });
    });
  }
  return list;
}

/** Every match, played out. Deterministic. */
export function history() {
  let pi = 0, hilNo = 0;
  return fixtureList().map((f) => {
    const rng = mulberry(9000 + f.m);
    const home = f.kind === "derby" ? (f.m % 2 ? "HIL" : "WES") : f.kind === "hil" ? "HIL" : "WES";
    const awayOurs = f.kind === "derby" ? (home === "HIL" ? "WES" : "HIL") : null;
    const oppName = awayOurs ? SIDES[awayOurs].label : OPPONENTS[f.m % OPPONENTS.length];
    const oppNames = () => Array.from({ length: 11 }, (_, i) => `${INITIALS[(f.m * 3 + i * 5) % INITIALS.length]} ${SURNAMES[(f.m + i * 7) % SURNAMES.length]}`);
    const mk = (code) => {
      if (code) {
        const s = SIDES[code];
        const xi = [...s.xi];
        // A bench boy comes in now and then; never for the keeper, the captain or R Pillay.
        if (rng() < 0.3) { const at = [9, 10, 7][Math.floor(rng() * 3)]; xi[at] = s.bench[Math.floor(rng() * s.bench.length)]; }
        const attack = s.attack.filter((b) => xi.includes(b)).slice(0, 6);
        return { code, hosted: true, order: xi, keeper: s.keeper, captain: s.captain, key: code === home ? "1XI" : s.label, attack,
          spinners: [PILLAY, added(5), boy(3)] };
      }
      const names = oppNames();
      return { code: null, hosted: false, order: names, keeper: names[3], key: oppName,
        attack: [names[7], names[8], names[9], names[10], names[5]], spinners: [names[10], names[5]] };
    };
    const homeSide = mk(home), awaySide = mk(awayOurs);
    // Pillay's place in the story: his forty innings in the Hilton matches he plays (all but two).
    let pillayPlan = null;
    const hilPlays = home === "HIL" || awayOurs === "HIL";
    if (hilPlays) { hilNo += 1; if (hilNo !== 17 && hilNo !== 33 && pi < PILLAY_PLAN.length) pillayPlan = PILLAY_PLAN[pi++]; }
    const hilSide = home === "HIL" ? homeSide : awayOurs === "HIL" ? awaySide : null;
    let stoodIn = null;
    if (hilSide && !pillayPlan) { stoodIn = SIDES.HIL.bench.find((x) => !hilSide.order.includes(x)); hilSide.order = hilSide.order.map((x) => (x === PILLAY ? stoodIn : x)); }
    // Who bats first: Hilton where R Pillay is to make a big score.
    let first = rng() < 0.5 ? homeSide : awaySide;
    if (hilSide && pillayPlan && pillayPlan[0] >= 35) first = hilSide;
    const second = first === homeSide ? awaySide : homeSide;
    const collapse = (f.m % 11 === 6) ? (rng() < 0.5 ? first : second) : null;
    const plans = (side) => side.order.map((id, pos) => (id === PILLAY && pillayPlan
      ? { target: pillayPlan[0], out: !pillayPlan[1] }
      : planFor(rng, pos, side === collapse && side !== hilSide)));
    // Top-order partners of a big score are modest, so the innings lasts long enough for it.
    const p1 = plans(first), p2 = plans(second);
    if (pillayPlan && pillayPlan[0] >= 90) {
      (hilSide === first ? p1 : p2).forEach((p, i) => { if (hilSide.order[i] !== PILLAY) { p.target = Math.min(p.target, 24); if (i >= 3) { p.out = false; p.target = Math.max(p.target, 14); } } });
    }
    const overs = pillayPlan && pillayPlan[0] >= 90 ? 50 : f.overs;
    const bowlers = f.m % 5 === 2 && !(pillayPlan && pillayPlan[0] >= 90);
    const t0 = Date.parse(`${f.day}T${overs === 50 ? "07:30" : "12:00"}:00Z`);
    const hot = (side) => (f.m % 5 === 2 ? (side.attack.includes(PILLAY) ? PILLAY : side.attack[1]) : side.attack[0]);
    const one = inningsLog({ rng, m: f.m, innings: 0, idp: `hist-${f.m}`, t0: t0 + 60000, overs, bat: first, field: second, plans: p1, target: null, hot: hot(second), bowlersDay: bowlers });
    const two = inningsLog({ rng, m: f.m, innings: 1, idp: `hist-${f.m}`, t0: t0 + (overs === 50 ? 4 : 2) * 3600000, overs, bat: second, field: first, plans: p2, target: one.runs + 1, hot: hot(first), bowlersDay: bowlers });
    return {
      ...f, overs, home, away: awayOurs, opponent: oppName, homeSide, awaySide, t0,
      toss: first === homeSide ? ["home", "bat"] : ["away", "bat"],
      // Where he is left off the sheet, the overs drawn for R Pillay are bowled by the man in his place: a
      // wicket in a match he did not play would be in his career and not in his caps.
      events: [...one.log, ...two.log].map((e) => (stoodIn && e.bowler === PILLAY ? { ...e, bowler: stoodIn } : e)), first: first === homeSide ? "home" : "away",
      id: `de500000-0000-4000-8000-${String(f.m).padStart(12, "0")}`,
    };
  });
}

// ── The compact form ──
/** 90 characters: printable ASCII without ' \ $ (quoting) and | (kept free). */
export const ALPHABET = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i)).filter((c) => !"'\\$|".includes(c)).join("");
/** A ball's kind is a letter's place in this list: lower case unplaced, upper case placed. */
const CODES = ["r0", "r1", "r2", "r3", "r4", "r5", "r6", "B1", "B2", "B4", "L1", "w0", "w1", "n0", "n1", "n4", "Wb", "Wc", "Wl", "Ws", "Wr"];
const DISMISSALS = { bowled: "Wb", caught: "Wc", lbw: "Wl", stumped: "Ws", run_out: "Wr" };
const TYPE_CODE = { [BALL_TYPE.RUN]: "r", [BALL_TYPE.BYE]: "B", [BALL_TYPE.LEG_BYE]: "L", [BALL_TYPE.WIDE]: "w", [BALL_TYPE.NO_BALL]: "n" };
/** Our own players, each a character in the files: [ref, name]; a blank name is read from the player table. */
const ROSTER = [...new Set(Object.values(SIDES).flatMap((s) => [...s.xi, ...s.bench]))];

const must = (cond, what) => { if (!cond) throw new Error(`the compact form cannot hold ${what}`); };
const chr = (n) => { must(n >= 0 && n < ALPHABET.length, `the number ${n}`); return ALPHABET[n]; };
/**
 * One innings' balls as a string. Tokens:
 *   *ab  both batters come in      +a  a new striker     -a  a new non-striker
 *   .a   a new over, by bowler a (the batters change ends, except at the first)
 *   ~    before a ball: the batters are the other way round from expected
 *   =ab  before a ball: these two are at the crease (no event)
 *   else a ball: its letter; a placed one in upper case (placeOf() says
 *        where); a catch, stumping or run out then its fielder.
 * Batters are places in the batting order, bowlers and fielders in the
 * fielding side's. The batters are expected to cross on an odd value.
 */
export function encode(events, bat, field, m) {
  let out = "", s = null, ns = null, b = null, overs = 0;
  const at = (side, ref) => { const i = side.order.indexOf(ref); must(i >= 0, `${ref}, who is not on the sheet`); return i; };
  for (const e of events) {
    if (e.kind === "batters") {
      if (e.striker != null && e.nonStriker != null) { s = at(bat, e.striker); ns = at(bat, e.nonStriker); out += `*${chr(s)}${chr(ns)}`; }
      else if (e.striker != null) { s = at(bat, e.striker); out += `+${chr(s)}`; }
      else { ns = at(bat, e.nonStriker); out += `-${chr(ns)}`; }
    } else if (e.kind === "bowler") {
      b = at(field, e.bowler); out += `.${chr(b)}`;
      if (overs++) [s, ns] = [ns, s];
    } else {
      must(e.kind === "ball", e.kind);
      const x = at(bat, e.striker), y = at(bat, e.nonStriker);
      if (x !== s || y !== ns) { out += x === ns && y === s ? "~" : `=${chr(x)}${chr(y)}`; s = x; ns = y; }
      must(at(field, e.bowler) === b, "a bowler changed within an over");
      const code = e.type === BALL_TYPE.WICKET ? DISMISSALS[e.dismissal] : `${TYPE_CODE[e.type]}${e.value}`;
      const k = CODES.indexOf(code);
      must(k >= 0, `the ball ${e.type} ${e.value} ${e.dismissal ?? ""}`);
      must(e.value === (code === "Wr" ? 1 : e.type === BALL_TYPE.WICKET ? 0 : Number(code.slice(1))), `the value of ${code}`);
      const placed = e.shot != null;
      let letter = String.fromCharCode(97 + k);
      if (placed) letter = letter.toUpperCase();
      out += letter;
      if (placed) {
        const [, innings, n] = e.id.match(/(\d+)-(\d+)$/) ?? [];
        const p = placeOf(m, Number(innings), Number(n), e.type === BALL_TYPE.WICKET ? 2 : e.value);   // a catch is placed as a two
        must(e.shot === p.shot && e.theta === p.angle && Math.abs(e.radius - p.radius) < 1e-9 && e.closePosition == null && e.placementSource === "point", "that placement");
      }
      if (e.dismissal === "caught" || e.dismissal === "stumped" || e.dismissal === "run_out") out += chr(at(field, e.fielder));
      if (e.dismissal === "run_out") must(e.dismissed === e.nonStriker && e.outAt === "bowler_end", "that run out");
      if (e.value % 2 && e.type !== BALL_TYPE.WICKET) [s, ns] = [ns, s];
    }
  }
  return out;
}

/** A match as seven lines: what it was, the two team sheets, and for each innings its balls and its seal. */
function matchLines(mt) {
  const sheet = (side) => (side.hosted ? side.order.map((id) => chr(ROSTER.indexOf(id))).join("") : side.order.join(","));
  const first = mt.first === "home" ? mt.homeSide : mt.awaySide;
  const second = first === mt.homeSide ? mt.awaySide : mt.homeSide;
  const lines = [
    [mt.m, mt.day, mt.overs, mt.home[0], mt.away ? mt.away[0] : "-", mt.first[0], mt.away ? "" : mt.opponent].join(";"),
    sheet(mt.homeSide), sheet(mt.awaySide),
  ];
  [[first, second], [second, first]].forEach(([bat, field], innings) => {
    const evs = mt.events.filter((e) => e.innings === innings);
    const [start, keep] = evs, end = evs.at(-1);
    must(start.kind === "innings_start" && keep.kind === "keeper" && keep.keeper === field.keeper && end.kind === "innings_end", "that innings");
    lines.push(encode(evs.slice(2, -1), bat, field, mt.m), [end.reason, end.confirmed.runs, end.confirmed.wickets, end.confirmed.balls].join(","));
  });
  return lines;
}

// ── The SQL ──
const lit = (v) => (v == null ? "NULL" : `'${String(v).replace(/'/g, "''")}'`);

/** The demo-only test every file opens with. */
const GUARD = `DO $demo$
BEGIN
  IF EXISTS (SELECT 1 FROM app_user WHERE email NOT LIKE '%@example.invalid') THEN
    RAISE EXCEPTION 'This database holds a real person''s account, so it is not the demo copy. Nothing was changed.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM player WHERE id = '${PILLAY}') OR
     (SELECT count(*) FROM player WHERE id IN (${SIDES.WES.xi.concat(SIDES.WES.bench).filter((x) => x.startsWith("de300000")).map(lit).join(",")})) <> 11 THEN
    RAISE EXCEPTION 'R Pillay or the 330 invented players are not here. Nothing was changed.';
  END IF;
END $demo$;`;

/** The half of it that a file with no match in it needs. */
const GUARD_ACCOUNTS = `DO $demo$
BEGIN
  IF EXISTS (SELECT 1 FROM app_user WHERE email NOT LIKE '%@example.invalid') THEN
    RAISE EXCEPTION 'This database holds a real person''s account, so it is not the demo copy. Nothing was changed.';
  END IF;
END $demo$;`;

/** The added players and the two officials' accounts, before any match. */
const SETUP = `SELECT set_config('app.effective_on', '2024-01-15', true);
INSERT INTO player (id, school_id, team_code, full_name, squad_no, playing_role, batting_style, bowling_style, born) VALUES
  ${ADDED.map(([n, name, role, bat, bowl, born]) => `('${added(n)}','${HIL}','1XI',${lit(name)},${n + 5},${lit(role)},${lit(bat)},${lit(bowl)},${lit(born)})`).join(",\n  ")}
  ON CONFLICT (id) DO NOTHING;
SELECT set_config('app.effective_on', '', true);
UPDATE player SET bowling_style = 'S' WHERE id = '${PILLAY}' AND bowling_style IS NULL;
INSERT INTO app_user (id, school_id, email, name, role) VALUES
  ('${UMPIRE}','${HIL}','umpire@example.invalid','N Pillai (Umpire)','official'),
  ('${SCORER2}','${WES}','scorer2@example.invalid','Second Scorer (demo)','scorer')
  ON CONFLICT DO NOTHING;
INSERT INTO role_assignment (id, person_id, role, school_id, team_code)
SELECT v.a::uuid, u.id, v.r, v.s::uuid, NULL FROM (VALUES
  ('de400000-0000-4000-a000-000000000001','umpire@example.invalid','official','${HIL}'),
  ('de400000-0000-4000-a000-000000000002','scorer2@example.invalid','scorer','${WES}')) AS v(a, e, r, s)
  JOIN app_user u ON u.email = v.e
 WHERE NOT EXISTS (SELECT 1 FROM role_assignment x WHERE x.person_id = u.id AND x.role = v.r);`;

/**
 * R Pillay's honours. His milestones and caps need no rows: they are read from
 * the balls and the team sheets. An honour is somebody's decision, so it is
 * written, dated on the match that earned it. [kind, name, season, date, citation]
 */
export const HONOURS = [
  ["half_colours", null, "2024", "2024-11-09", "A hundred and a hat-trick in one match."],
  ["colours", null, "2025", "2025-11-22", "Twenty-five matches for the 1st XI."],
  ["award", "All-rounder of the season", "2026", "2026-12-16", "Passed one thousand career runs."],
];
const HONOUR_SQL = `INSERT INTO honour (player_id, school_id, kind, name, season_id, citation, awarded_on)
SELECT '${PILLAY}', '${HIL}', v.k, v.n, s.id, v.c, v.d::date FROM (VALUES
  ${HONOURS.map((h) => `(${[h[0], h[1], h[2], h[3], h[4]].map(lit).join(",")})`).join(",\n  ")}) AS v(k, n, y, d, c)
  JOIN season s ON s.level = 'school' AND s.label = v.y
 WHERE NOT EXISTS (SELECT 1 FROM honour h WHERE h.player_id = '${PILLAY}' AND h.kind = v.k AND h.season_id = s.id AND h.name IS NOT DISTINCT FROM v.n);`;

/** Triggers that would raise a notice about a match of years ago, switched off for the length of one file. */
const QUIET = {
  ball_event: ["ball_event_milestone", "ball_event_milestone_seal", "ball_event_record_notice", "ball_event_bowling_breach",
    "ball_event_award_review", "ball_event_hurt_prompt", "ball_event_match_decided"],
  match_official: ["match_official_told_on"],
};
// One statement: a trigger this database does not have is passed over.
const quiet = (how) => `DO $q$ DECLARE r record; BEGIN
  FOR r IN SELECT tgrelid::regclass::text AS t, tgname FROM pg_trigger WHERE ${Object.entries(QUIET).map(([t, list]) =>
    `(tgrelid = '${t}'::regclass AND tgname IN (${list.map(lit).join(",")}))`).join("\n      OR ")}
  LOOP EXECUTE format('ALTER TABLE %s ${how} TRIGGER %I', r.t, r.tgname); END LOOP;
END $q$;`;

/**
 * The block that writes the matches out. Each match is seven lines of `d` (see
 * matchLines() and encode()); ids, clock times, names, the toss, the scorer and
 * the confirmer all follow from the match's number and its two sides.
 */
const expand = (data) => {
  const side = (code) => SIDES[code];
  const place = (code, who) => ROSTER.indexOf(side(code)[who]);
  return `DO $x$
DECLARE
  d text[] := string_to_array($d$${data}$d$, E'\\n');
  abc constant text := '${ALPHABET}';
  codes constant text[] := '{${CODES.join(",")}}';
  roster constant uuid[] := '{${ROSTER.join(",")}}';
  typed constant text[] := ARRAY[${ROSTER.map((id) => lit(NAMES[id] ?? "")).join(",")}];
  h text[]; m int; mid uuid; t0 timestamptz; ov int; g uuid; scorer uuid; school uuid; away uuid; opp text;
  homes text[]; aways text[]; bats text[]; flds text[]; bnames text[]; fnames text[]; bkey text; fkey text; bcode text; fcode text;
  st text; ev jsonb[]; ln int; inn int; base int; n int; i int; L int; c text; k int; code text; placed boolean; runs int; v int; num int; hx text; shots text[];
  s int; ns int; b int; nb int; target int; e jsonb; pl jsonb; fin text[];
BEGIN
  FOR ln IN 0 .. array_length(d, 1) / 7 - 1 LOOP
    h := string_to_array(d[ln * 7 + 1], ';');
    m := h[1]; mid := ('de500000-0000-4000-8000-' || lpad(h[1], 12, '0'))::uuid; ov := h[3];
    IF EXISTS (SELECT 1 FROM match x WHERE x.id = mid) THEN CONTINUE; END IF;
    t0 := (h[2] || CASE WHEN ov = 50 THEN ' 07:30Z' ELSE ' 12:00Z' END)::timestamptz;
    IF t0 >= now() THEN RAISE EXCEPTION 'a history match must be in the past'; END IF;
    school := CASE h[4] WHEN 'H' THEN '${HIL}' ELSE '${WES}' END;
    away := CASE h[5] WHEN 'H' THEN '${HIL}' WHEN 'W' THEN '${WES}' END;
    opp := CASE h[5] WHEN 'H' THEN ${lit(side("HIL").label)} WHEN 'W' THEN ${lit(side("WES").label)} ELSE h[7] END;
    g := CASE h[4] WHEN 'H' THEN '${HIL_GROUND}' ELSE '${WES_GROUND}' END;
    -- db/133: no two on one ground at once. Where it is taken, the fixture has no ground.
    IF EXISTS (SELECT 1 FROM match x WHERE x.ground_id = g AND x.starts_at BETWEEN t0 - interval '10 hours' AND t0 + interval '10 hours') THEN g := NULL; END IF;
    INSERT INTO match (id, school_id, team_code, away_school_id, away_team_code, opponent, ground_id, starts_at, sport, format, overs, status)
    VALUES (mid, school, '1XI', away, CASE WHEN away IS NOT NULL THEN '1XI' END, opp, g, t0, 'cricket', CASE WHEN ov = 50 THEN 'one_day' ELSE 'T20' END, ov, 'complete');
    INSERT INTO match_toss (match_id, school_id, won_by, decision, called_at) VALUES (mid, school, CASE h[6] WHEN 'h' THEN 'home' ELSE 'away' END, 'bat', t0);
    -- The two sheets: our own as characters of the roster, an invented side's as names.
    SELECT array_agg(roster[strpos(abc, q.ch)]::text ORDER BY q.o) INTO homes FROM regexp_split_to_table(d[ln * 7 + 2], '') WITH ORDINALITY q(ch, o);
    IF h[5] = '-' THEN aways := string_to_array(d[ln * 7 + 3], ',');
    ELSE SELECT array_agg(roster[strpos(abc, q.ch)]::text ORDER BY q.o) INTO aways FROM regexp_split_to_table(d[ln * 7 + 3], '') WITH ORDINALITY q(ch, o); END IF;
    INSERT INTO match_squad (match_id, player_id, side, batting_no, captain, keeper, selected_at)
    SELECT mid, v2.p::uuid, v2.sd, v2.o, v2.p::uuid = roster[1 + CASE v2.c WHEN 'H' THEN ${place("HIL", "captain")} ELSE ${place("WES", "captain")} END],
           v2.p::uuid = roster[1 + CASE v2.c WHEN 'H' THEN ${place("HIL", "keeper")} ELSE ${place("WES", "keeper")} END], t0 - interval '2 days'
      FROM (SELECT p, o, 'home' AS sd, h[4] AS c FROM unnest(homes) WITH ORDINALITY u(p, o)
            UNION ALL SELECT p, o, 'away', h[5] FROM unnest(aways) WITH ORDINALITY u(p, o) WHERE h[5] <> '-'
            ORDER BY sd DESC, o) v2;
    -- scorer@ scored all but one in five; the umpire stood in one in six.
    scorer := CASE WHEN m % 5 = 0 THEN '${SCORER2}' ELSE '${SCORER}' END;
    INSERT INTO match_official (match_id, school_id, duty, person_name, person_id, appointed_at)
    SELECT mid, school, q.duty, u.name, u.id, t0 - interval '3 days'
      FROM (VALUES ('scorer', scorer), ('umpire', CASE WHEN m % 6 = 1 THEN '${UMPIRE}'::uuid END)) q(duty, who) JOIN app_user u ON u.id = q.who;

    ev := '{}'; target := NULL;
    FOR inn IN 0 .. 1 LOOP
      IF (inn = 0) = (h[6] = 'h') THEN bats := homes; bcode := h[4]; flds := aways; fcode := h[5]; bkey := '1XI'; fkey := opp;
      ELSE bats := aways; bcode := h[5]; flds := homes; fcode := h[4]; bkey := opp; fkey := '1XI'; END IF;
      -- A sheet's names: ours from the roster (or the player's row), an invented side's are its refs.
      SELECT array_agg(coalesce(nullif(typed[array_position(roster::text[], u.p)], ''), (SELECT full_name FROM player WHERE id::text = u.p), u.p) ORDER BY u.o)
        INTO bnames FROM unnest(bats) WITH ORDINALITY u(p, o);
      SELECT array_agg(coalesce(nullif(typed[array_position(roster::text[], u.p)], ''), (SELECT full_name FROM player WHERE id::text = u.p), u.p) ORDER BY u.o)
        INTO fnames FROM unnest(flds) WITH ORDINALITY u(p, o);
      base := CASE WHEN inn = 0 THEN 60 WHEN ov = 50 THEN 14400 ELSE 7200 END;
      pl := jsonb_build_object('battingTeam', bkey, 'bowlingTeam', fkey, 'teamKey', bkey, 'bowlingTeamKey', fkey, 'overs', ov,
        'squad', (SELECT jsonb_agg(jsonb_build_object('id', bats[q], 'name', bnames[q]) ORDER BY q) FROM generate_subscripts(bats, 1) q),
        'bowlingSquad', CASE WHEN fcode = '-' THEN '[]'::jsonb ELSE
          (SELECT jsonb_agg(jsonb_build_object('id', flds[q], 'name', fnames[q]) ORDER BY q) FROM generate_subscripts(flds, 1) q) END);
      IF target IS NOT NULL THEN pl := pl || jsonb_build_object('target', target); END IF;
      ev := ev || jsonb_build_object('kind', 'innings_start', 'innings', inn, 'ts', base + 25, 'capture_profile', 'full', 'payload', pl);
      ev := ev || jsonb_build_object('kind', 'keeper', 'innings', inn, 'ts', base + 50, 'payload', jsonb_build_object('keeper',
        CASE fcode WHEN 'H' THEN roster[${1 + place("HIL", "keeper")}]::text WHEN 'W' THEN roster[${1 + place("WES", "keeper")}]::text ELSE flds[4] END));
      st := d[ln * 7 + 4 + inn * 2]; L := length(st); i := 1; n := 2; s := NULL; ns := NULL; b := NULL;
      WHILE i <= L LOOP
        c := substr(st, i, 1); i := i + 1;
        IF c = '~' THEN k := s; s := ns; ns := k;
        ELSIF c = '=' THEN s := strpos(abc, substr(st, i, 1)); ns := strpos(abc, substr(st, i + 1, 1)); i := i + 2;
        ELSE
          e := '{}'; pl := '{}';
          IF c IN ('*', '+', '-', '.') THEN
            -- Who comes in: the columns hold ids, a typed name rides in the payload.
            IF c = '.' THEN
              nb := strpos(abc, substr(st, i, 1)); i := i + 1;
              IF b IS NOT NULL THEN k := s; s := ns; ns := k; END IF;
              b := nb;
              IF fcode = '-' THEN pl := jsonb_build_object('bowler', flds[b]); ELSE e := jsonb_build_object('bowler_id', flds[b]); END IF;
              e := e || jsonb_build_object('kind', 'bowler');
            ELSE
              IF c IN ('*', '+') THEN
                s := strpos(abc, substr(st, i, 1)); i := i + 1;
                IF bcode = '-' THEN pl := pl || jsonb_build_object('striker', bats[s]); ELSE e := e || jsonb_build_object('striker_id', bats[s]); END IF;
              END IF;
              IF c IN ('*', '-') THEN
                ns := strpos(abc, substr(st, i, 1)); i := i + 1;
                IF bcode = '-' THEN pl := pl || jsonb_build_object('nonStriker', bats[ns]); ELSE e := e || jsonb_build_object('non_striker_id', bats[ns]); END IF;
              END IF;
              e := e || jsonb_build_object('kind', 'batters');
            END IF;
          ELSE
            k := ascii(lower(c)) - 96; placed := c <> lower(c); code := codes[k];
            runs := CASE WHEN left(code, 1) = 'W' THEN CASE WHEN code = 'Wr' THEN 1 ELSE 0 END ELSE substr(code, 2)::int END;
            e := jsonb_build_object('kind', 'ball', 'value', runs,
              'ball_type', CASE left(code, 1) WHEN 'r' THEN '${BALL_TYPE.RUN}' WHEN 'B' THEN '${BALL_TYPE.BYE}' WHEN 'L' THEN '${BALL_TYPE.LEG_BYE}'
                                             WHEN 'w' THEN '${BALL_TYPE.WIDE}' WHEN 'n' THEN '${BALL_TYPE.NO_BALL}' ELSE '${BALL_TYPE.WICKET}' END);
            IF bcode = '-' THEN pl := jsonb_build_object('striker', bats[s], 'nonStriker', bats[ns]);
            ELSE e := e || jsonb_build_object('striker_id', bats[s], 'non_striker_id', bats[ns]); END IF;
            IF fcode = '-' THEN pl := pl || jsonb_build_object('bowler', flds[b]); ELSE e := e || jsonb_build_object('bowler_id', flds[b]); END IF;
            IF placed THEN
              -- The shot and where it went: theta, and the radius where the runs leave it open.
              v := CASE WHEN left(code, 1) = 'W' THEN 2 ELSE runs END;
              hx := md5(m || ':' || inn || ':' || n + 1);
              shots := CASE WHEN v = 0 THEN '{${SHOTS.none}}' WHEN v >= 6 THEN '{${SHOTS.six}}' ELSE '{${SHOTS.some}}' END;
              e := e || jsonb_build_object('shot', shots[('x' || substr(hx, 13, 6))::bit(24)::int % cardinality(shots) + 1], 'placement_source', 'point', 'capture_profile', 'full');
              num := ('x' || left(hx, 6))::bit(24)::int % 360;
              v := CASE WHEN v = 0 THEN 25 WHEN v >= 4 THEN 95 ELSE 45 + ('x' || substr(hx, 7, 6))::bit(24)::int % 31 END;
              e := e || jsonb_build_object('theta', num, 'radius', round(v / 100.0, 2), 'seg', round(num / 30.0)::int % 12,
                'zone', CASE WHEN v >= 84 THEN 'boundary' WHEN v > 45 THEN 'outer' ELSE 'inner' END);
            END IF;
            IF left(code, 1) = 'W' THEN
              e := e || jsonb_build_object('dismissal', CASE code WHEN 'Wb' THEN 'bowled' WHEN 'Wc' THEN 'caught' WHEN 'Wl' THEN 'lbw' WHEN 'Ws' THEN 'stumped' ELSE 'run_out' END);
              IF code IN ('Wc', 'Ws', 'Wr') THEN pl := pl || jsonb_build_object('fielder', flds[strpos(abc, substr(st, i, 1))]); i := i + 1; END IF;
              IF code = 'Wr' THEN
                pl := pl || jsonb_build_object('outAt', 'bowler_end');
                IF bcode = '-' THEN pl := pl || jsonb_build_object('dismissed', bats[ns]); ELSE e := e || jsonb_build_object('dismissed_id', bats[ns]); END IF;
              END IF;
            END IF;
            IF left(code, 1) <> 'W' AND runs % 2 = 1 THEN k := s; s := ns; ns := k; END IF;
          END IF;
          n := n + 1;
          ev := ev || (e || jsonb_build_object('innings', inn, 'ts', base + 25 * n, 'payload', pl));
        END IF;
      END LOOP;
      fin := string_to_array(d[ln * 7 + 5 + inn * 2], ',');
      ev := ev || jsonb_build_object('kind', 'innings_end', 'innings', inn, 'ts', base + 25 * (n + 1), 'payload',
        jsonb_build_object('reason', fin[1], 'confirmed', jsonb_build_object('runs', fin[2]::int, 'wickets', fin[3]::int, 'balls', fin[4]::int)));
      target := fin[2]::int + 1;
    END LOOP;

    INSERT INTO ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id, idempotency_key, client_seq,
                            client_ts, server_ts, kind, ball_type, value, striker_id, non_striker_id, bowler_id,
                            dismissed_id, dismissal, shot, seg, zone, theta, radius, placement_source, capture_profile, payload)
    SELECT mid, school, q.o, 1, x.innings, scorer, 'history-pad', 'hist-' || m || '-' || q.o, q.o,
           t0 + (q.r->>'ts')::int * interval '1 second', t0 + (q.r->>'ts')::int * interval '1 second',
           x.kind, x.ball_type, x.value, x.striker_id, x.non_striker_id, x.bowler_id,
           x.dismissed_id, x.dismissal, x.shot, x.seg, x.zone, x.theta, x.radius, x.placement_source, x.capture_profile, x.payload
      FROM unnest(ev) WITH ORDINALITY q(r, o), LATERAL jsonb_populate_record(NULL::ball_event, q.r - 'ts') x
     ORDER BY q.o;
    -- The result, confirmed by the home school: never by the hand that scored it.
    INSERT INTO match_result_confirmation (match_id, head_seq, result_hash, confirmed_by, confirmed_at, confirmed_as, window_closes_at)
    SELECT mid, match_head_seq(mid), r.result_hash, CASE h[4] WHEN 'H' THEN '${DOS_HIL}'::uuid ELSE '${OFFICE_WES}'::uuid END,
           t0 + interval '1 day', 'home_school', t0 + interval '8 days'
      FROM match_result_compute(mid) r;
    IF to_regprocedure('career_keep_match(uuid)') IS NOT NULL THEN PERFORM career_keep_match(mid); END IF;
  END LOOP;
END $x$;`;
};

/** A generated block without its comments and indenting: every byte is pasted by hand. The data lines are left as they are. */
const thin = (sql) => sql.split(/(\$d\$[\s\S]*?\$d\$)/).map((part, i) => (i % 2 ? part
  : part.replace(/^\s*--.*\n/gm, "").replace(/^[ \t]+/gm, ""))).join("");

/** One paste: the whole text, checked by md5, run as one statement. */
export function wrap(name, inner) {
  const t = inner.trim();
  if (t.includes("$scrbrd_paste$")) throw new Error("the text holds the paste's own quote");
  const md5 = createHash("md5").update(t).digest("hex");
  return `-- SCRBRD demo copy · ${name}. Every person invented. Paste into scrbrd-demo's SQL Editor; twice adds nothing.
DO $scrbrd_wrap$ DECLARE s text := btrim($scrbrd_paste$
${t}
$scrbrd_paste$, E'\\n ');
BEGIN
  IF md5(s) <> '${md5}' THEN RAISE EXCEPTION 'the text is not ${name} as generated: %', md5(s); END IF;
  EXECUTE s;
END $scrbrd_wrap$;
`;
}

/** The two files, in paste order: [name, sql]. The matches are shared so the files come out about the same size. */
export function historyFiles() {
  const blocks = history().map((mt) => matchLines(mt).join("\n"));
  const half = blocks.reduce((n, b) => n + b.length, 0) / 2;
  let cut = 0;
  for (let n = 0; n < half; cut++) n += blocks[cut].length;
  const data = (list) => list.join("\n");
  const file = (n, ...parts) => [`history-${n}.sql`, wrap(`history-${n}`, thin(parts.join("\n")))];
  const after = `DO $p$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM player WHERE id = '${added(1)}') THEN RAISE EXCEPTION 'Paste history-1 first. Nothing was changed.'; END IF;
END $p$;`;
  return [
    file(1, GUARD, SETUP, quiet("DISABLE"), expand(data(blocks.slice(0, cut))), quiet("ENABLE")),
    file(2, GUARD, after, quiet("DISABLE"), expand(data(blocks.slice(cut))), HONOUR_SQL, quiet("ENABLE")),
  ];
}

/**
 * Fitness tests for the demo (db/268): a year of them, invented, for the Hilton 1st XI boys whose demo parent is linked to
 * them. [test, side, three results from the oldest]. The days follow from the day it is pasted, because a result older
 * than a year is refused. Every second boy has no third sprint, so a page with an older result can be shown too.
 */
export const FITNESS_DAYS = [300, 170, 40];
export const FITNESS = [
  ["sprint_10m", null, [2.02, 1.96, 1.91]],
  ["sprint_20m", null, [3.41, 3.35, 3.31]],
  ["run_three", null, [10.94, 10.71, 10.8]],
  ["beep", null, [8.04, 8.09, 9.02]],
  ["run_2km", null, [558, 540, 531]],
  ["long_jump", null, [196, 201, 207]],
  ["hop", "left", [142, 149, 153]],
  ["hop", "right", [151, 153, 156]],
  ["grip", "right", [31.5, 33, 34.5]],
];
/**
 * history-3.sql, pasted after db/268. It switches fitness tests on for the demo's Hilton, and nowhere else. A boy whose
 * family has said anything about health monitoring is left as they said it: a parent's yes is added only where nobody
 * has answered, and a boy with no live yes gets no result.
 */
export function fitnessFile() {
  const sql = `DO $f$
DECLARE doc uuid := (SELECT a.person_id FROM role_assignment a JOIN app_user u ON u.id = a.person_id WHERE a.role = 'medical' AND a.school_id = '${HIL}' AND a.active ORDER BY u.email LIMIT 1);
  g record; r record; n int := 0;
BEGIN
  IF to_regclass('capacity_test') IS NULL THEN RAISE EXCEPTION 'Paste db/268 first. Nothing was changed.'; END IF;
  IF doc IS NULL THEN RAISE EXCEPTION 'The demo''s physio is not here. Nothing was changed.'; END IF;
  INSERT INTO feature_grant (key, school_id, granted, note) SELECT 'fitness_tests', '${HIL}', true, 'The demo shows them (history-3).'
   WHERE NOT EXISTS (SELECT 1 FROM feature_grant x WHERE x.key = 'fitness_tests' AND x.school_id = '${HIL}');
  FOR g IN SELECT DISTINCT ON (p.id) p.id, s.id AS link, s.assignment_id AS a, ra.person_id AS who FROM player p JOIN assignment_subject s ON s.player_id = p.id
             JOIN role_assignment ra ON ra.id = s.assignment_id AND ra.role = 'guardian'
            WHERE p.school_id = '${HIL}' AND p.team_code = '1XI' AND p.born > sa_today() - interval '18 years' AND health_giver_link_live(s.id) ORDER BY p.id, s.id LOOP
    IF NOT EXISTS (SELECT 1 FROM health_monitoring_consent c WHERE c.player_id = g.id) THEN
      INSERT INTO health_monitoring_consent (player_id, given_by, giver_assignment_id, giver_link_id, version, given_on, recorded_by)
      VALUES (g.id, 'guardian', g.a, g.link, 'health-monitoring-2027-01', sa_today(), g.who);
    END IF;
    CONTINUE WHEN NOT health_consent_live(g.id);
    n := n + 1;
    FOR r IN SELECT v.k, v.s, v.o, v.x[v.o] AS x, (ARRAY[${FITNESS_DAYS.join(",")}])[v.o] AS ago FROM (SELECT k, s, x, generate_subscripts(x, 1) AS o FROM (VALUES
      ${FITNESS.map(([k, s, x]) => `(${lit(k)}, ${s ? lit(s) : "NULL"}, ARRAY[${x.join(",")}]::numeric[])`).join(",\n      ")}) AS t(k, s, x)) v LOOP
      CONTINUE WHEN r.k = 'sprint_10m' AND r.o = 3 AND n % 2 = 0;
      -- A little apart for each boy, in the test's own steps.
      INSERT INTO capacity_test (id, player_id, school_id, kind_code, side, tested_on, value, recorded_by, recorded_at)
      SELECT md5('demo-fitness:' || g.id || r.k || coalesce(r.s, '') || r.o)::uuid, g.id, '${HIL}', r.k, r.s, sa_today() - r.ago, r.x + k.step * ((n * 7) % 5), doc, (sa_today() - r.ago + time '16:00') AT TIME ZONE 'Africa/Johannesburg'
        FROM capacity_test_kind k WHERE k.code = r.k
         AND NOT EXISTS (SELECT 1 FROM capacity_test x WHERE x.id = md5('demo-fitness:' || g.id || r.k || coalesce(r.s, '') || r.o)::uuid);
    END LOOP;
  END LOOP;
END $f$;`;
  return ["history-3.sql", wrap("history-3", thin([GUARD_ACCOUNTS, sql].join("\n")))];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = process.argv[2];
  if (!out || out.startsWith("-")) { console.error("usage: node tools/demo/history.mjs <out-dir>"); process.exit(2); }
  mkdirSync(out, { recursive: true });
  for (const [name, sql] of [...historyFiles(), fitnessFile()]) {
    writeFileSync(`${out}/${name}`, sql);
    console.log(`${out}/${name}  ${(Buffer.byteLength(sql) / 1024).toFixed(1)} KB`);
  }
}
