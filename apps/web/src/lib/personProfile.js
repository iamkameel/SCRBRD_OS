/**
 * The adults' and the school's profiles (Profiles, 3 Dec 2026): a coach, an
 * umpire or scorer, a groundsperson, and a school. Pure: the views in
 * views/profiles/ draw what these return and compute nothing else.
 *
 * EVERY FIGURE IS FROM A READ THE READER ALREADY MAKES on another screen,
 * row-secured by the server for him: `side_season` (the Team page),
 * `training` (Training), `caps` and `honours` (the pupil's Honours tab and
 * the captain's view), `officials` and `matches` (Officials, Matches),
 * `grounds` and `ground_conditions` (Fields), `record_boards` (Records).
 * Nothing here asks for more, and nothing fills a gap a read left.
 *
 * A CHILD IS NAMED ONLY WHERE THE READER ALREADY READS HIM. Any boy these
 * shapes name is held to the roster read the Profiles page already holds
 * (`players`): a name a side read returns about a boy the reader cannot
 * open is dropped, never shown. The adults are adults doing a public job.
 *
 * NO SEASON IS WORKED OUT FROM A DATE: the reads carry the server's label.
 */
import { kindOf } from "./matchDay.js";

const byText = (a, b) => String(a ?? "").localeCompare(String(b ?? ""));
const lower = (s) => String(s ?? "").trim().toLowerCase();

// ── A coach ──────────────────────────────────────────────────────────

/**
 * A side's results, season by season (newest first), from `side_season`
 * rows: won, lost and the rest (tied, no result, drawn, abandoned).
 * @param {any[]} rows  asSideSeason() rows
 * @returns {{ season: string, played: number, won: number, lost: number, other: number, current: boolean }[]}
 */
export function resultsBySeason(rows) {
  const by = new Map();
  for (const r of rows ?? []) {
    if (!r?.season || !r.result) continue;
    const s = by.get(r.season) ?? { season: r.season, played: 0, won: 0, lost: 0, other: 0, current: false };
    s.played++;
    if (r.result === "won") s.won++; else if (r.result === "lost") s.lost++; else s.other++;
    if (r.currentSeason) s.current = true;
    by.set(r.season, s);
  }
  return [...by.values()].sort((a, b) => byText(b.season, a.season));
}

/** The seasons' results summed. @param {ReturnType<typeof resultsBySeason>} seasons */
export const resultsTotal = (seasons) => (seasons ?? []).reduce(
  (t, s) => ({ played: t.played + s.played, won: t.won + s.won, lost: t.lost + s.lost, other: t.other + s.other }),
  { played: 0, won: 0, lost: 0, other: 0 });

/**
 * The sessions a coach led: `training` rows name the coach by name (live,
 * `coach_name`) or by id (the demo). Cancelled sessions are not led.
 * Newest first. @param {any[]} sessions @param {{ id: string, name: string, live?: boolean }} coach
 */
export function sessionsLedBy(sessions, coach) {
  if (!coach) return [];
  const name = lower(coach.name);
  return (sessions ?? [])
    .filter((s) => s && !s.cancelled && (coach.live ? lower(s.coach) === name && !!name : s.coach === coach.id))
    .sort((a, b) => byText(`${b.date} ${b.time}`, `${a.date} ${a.time}`));
}

/** Sessions by type, most first, with their minutes. @param {any[]} sessions */
export function sessionMix(sessions) {
  const by = new Map();
  for (const s of sessions ?? []) {
    const k = s.type || "other";
    const m = by.get(k) ?? { type: k, n: 0, minutes: 0 };
    m.n++; m.minutes += Number(s.duration) || 0;
    by.set(k, m);
  }
  return [...by.values()].sort((a, b) => b.n - a.n || byText(a.type, b.type));
}

/** "6 h 30 min", "45 min". @param {number} minutes */
export function hoursWords(minutes) {
  const m = Math.max(0, Math.round(minutes || 0));
  const h = Math.floor(m / 60), r = m % 60;
  return h ? `${h} h${r ? ` ${r} min` : ""}` : `${r} min`;
}

/**
 * Boys who played for a coach's side and went on to another, from the two
 * sides' caps ledgers (`caps`, team_cap: derived from the team sheets): a boy
 * capped for `fromSide` whose first game for `toSide` came after. Held to the
 * reader's roster (`roster`, the `players` read): a boy the reader cannot open
 * is not named, and not counted either, so the list never hints at him.
 * @param {any[]} fromCaps  asCap() rows of the coach's side  @param {any[]} toCaps  of the side gone on to
 * @param {{ id: string, name: string }[]} roster  @param {string | null} school
 */
export function wentOn(fromCaps, toCaps, roster, school) {
  const readable = new Map((roster ?? []).map((p) => [p.id, p]));
  const into = new Map((toCaps ?? []).filter((c) => !school || c.school === school).map((c) => [c.playerId, c]));
  return (fromCaps ?? [])
    .filter((c) => (!school || c.school === school) && into.has(c.playerId) && readable.has(c.playerId)
      && (!c.firstOn || !into.get(c.playerId).firstOn || byText(c.firstOn, into.get(c.playerId).firstOn) <= 0))
    .map((c) => ({ id: c.playerId, name: readable.get(c.playerId).name, since: into.get(c.playerId).firstOn ?? null, capNo: into.get(c.playerId).capNo ?? null }))
    .sort((a, b) => byText(a.since, b.since));
}

/**
 * Live honours of a side's boys, held to the reader's roster, newest first.
 * @param {any[]} honours  asHonour() rows  @param {{ id: string }[]} roster  @param {string | null} school  @param {string | null} side
 */
export function honoursOfSide(honours, roster, school, side) {
  const readable = new Set((roster ?? []).map((p) => p.id));
  return (honours ?? []).filter((h) => h && !h.withdrawnAt && readable.has(h.playerId)
    && (!school || h.school === school) && (!side || h.team === side));
}

// ── An umpire or a scorer ────────────────────────────────────────────

/** Who an appointment names: the register's official, else the account, else the name as typed. */
export const officialKey = (o) => (o.officialId ? `o:${o.officialId}` : o.personId ? `p:${o.personId}` : `n:${lower(o.name)}`);

const DUTY_WORD = { umpire: "Umpire", third_umpire: "Third umpire", scorer: "Scorer", referee: "Match referee" };
export const dutyWord = (d) => DUTY_WORD[d] ?? String(d ?? "").replace(/_/g, " ");

/**
 * The people the reader's `officials` read appoints, one entry each. A
 * scorer can be a pupil, so somebody who has only ever SCORED is listed only
 * when he is plainly an adult: on the officials register (`officialId`), on
 * the school's staff list, or an account the `users` read says is not a
 * pupil's. Anybody who has stood as an umpire or referee is an adult doing a
 * public job, as the scorecard already says.
 * @param {any[]} rows  asOfficial() rows  @param {{ staff?: any[], users?: any[] }} [o]
 */
export function officialsDirectory(rows, { staff = [], users = [] } = {}) {
  const staffNames = new Set((staff ?? []).map((s) => lower(s.name)));
  const userRole = new Map((users ?? []).map((u) => [u.id, u.role]));
  const by = new Map();
  for (const o of rows ?? []) {
    if (!o || o.suspended || !o.name) continue;
    const k = officialKey(o);
    const e = by.get(k) ?? { key: k, name: o.name, panel: o.panel ?? null, duties: new Set(), appointments: 0, officialId: o.officialId ?? null, personId: o.personId ?? null };
    e.duties.add(o.duty); e.appointments++;
    if (!e.panel && o.panel) e.panel = o.panel;
    by.set(k, e);
  }
  const adult = (e) => [...e.duties].some((d) => d !== "scorer") || !!e.officialId || staffNames.has(lower(e.name))
    || (!!e.personId && userRole.has(e.personId) && !["player", "selfaccess"].includes(userRole.get(e.personId)));
  return [...by.values()].filter(adult)
    .map((e) => ({ ...e, duties: [...e.duties].sort() }))
    .sort((a, b) => b.appointments - a.appointments || byText(a.name, b.name));
}

/**
 * One person's appointments, each joined to its fixture as the `matches` read
 * gives it (the same fixture.read both reads stand on), newest first; by
 * season, by ground and by competition. A fixture the matches read does not
 * hold is kept, undated, and said.
 * @param {string} key  @param {any[]} rows  asOfficial() rows  @param {any[]} matches  asMatch() rows  @param {any[]} [competitions]
 */
export function officialRecord(key, rows, matches, competitions = []) {
  const m = new Map((matches ?? []).map((x) => [x.id, x]));
  const comp = new Map((competitions ?? []).map((c) => [c.id, c.name]));
  const mine = (rows ?? []).filter((o) => o && !o.suspended && officialKey(o) === key).map((o) => {
    const f = m.get(o.matchId) ?? null;
    return {
      matchId: o.matchId, duty: o.duty, date: f?.date ?? null, startsAt: f?.startsAt ?? null, season: f?.season ?? null,
      ground: f?.venue ?? null, competition: f?.competitionId ? (comp.get(f.competitionId) ?? null) : null, friendly: !!f && !f.competitionId,
      sides: f ? [f.homeLabel ?? f.homeTeam, f.awayLabel ?? f.awayTeam].filter(Boolean).join(" v ") : null,
      status: f?.status ?? null, known: !!f,
    };
  }).sort((a, b) => byText(b.startsAt, a.startsAt));
  const count = (keyOf) => {
    const c = new Map();
    for (const a of mine) { const k = keyOf(a); if (k) c.set(k, (c.get(k) ?? 0) + 1); }
    return [...c.entries()].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n || byText(a.label, b.label));
  };
  const seasons = new Map();
  for (const a of mine) {
    if (!a.season) continue;
    const s = seasons.get(a.season) ?? { season: a.season, n: 0, duties: {} };
    s.n++; s.duties[a.duty] = (s.duties[a.duty] ?? 0) + 1;
    seasons.set(a.season, s);
  }
  return {
    appointments: mine,
    bySeason: [...seasons.values()].sort((a, b) => byText(b.season, a.season)),
    grounds: count((a) => a.ground),
    competitions: count((a) => (a.competition ?? (a.friendly ? "Friendlies" : null))),
    done: mine.filter((a) => a.status === "complete").length,
    unknown: mine.filter((a) => !a.known).length,
  };
}

// ── A groundsperson ──────────────────────────────────────────────────

const STAFF_DUTY = { groundskeeper: "Groundsperson", facilities: "Groundsperson", medical: "Medical", driver: "Driver", scorer: "Scorer" };
/** A staff duty in words: "Groundsperson" for the seed's "groundskeeper" and the demo's "facilities". @param {string | null | undefined} d */
export const staffDutyWord = (d) => STAFF_DUTY[d ?? ""] ?? (d ? `${d[0].toUpperCase()}${d.slice(1)}` : "Staff");

/** A staff duty that keeps the grounds (the seed's "groundskeeper", the demo's "facilities"). */
export const keepsGrounds = (duty) => /ground|facilit|curator/i.test(String(duty ?? ""));

/**
 * The grounds of a school, each with its latest condition report (SCRBRD keeps
 * one per ground, the most recent) and the fixtures it has hosted and has
 * coming, from the `matches` read, by season.
 * @param {any[]} grounds  asGround() rows  @param {any[]} conditions  asGroundCondition() rows  @param {any[]} matches  @param {string | null} school
 */
export function groundsOf(grounds, conditions, matches, school) {
  const cond = new Map((conditions ?? []).map((c) => [c.groundId, c]));
  return (grounds ?? []).filter((g) => g && (!school || g.school === school) && !g.parentId).map((g) => {
    const here = (matches ?? []).filter((x) => x && x.venue && x.venue === g.name && (!x.schoolId || x.schoolId === g.school));
    const hosted = here.filter((x) => x.status === "complete");
    const seasons = new Map();
    for (const x of hosted) if (x.season) seasons.set(x.season, (seasons.get(x.season) ?? 0) + 1);
    const next = here.filter((x) => x.status !== "postponed" && kindOf(x) !== "completed").sort((a, b) => byText(a.startsAt, b.startsAt))[0] ?? null;
    return { ground: g, condition: cond.get(g.id) ?? null, hosted: hosted.length,
             bySeason: [...seasons.entries()].map(([season, n]) => ({ season, n })).sort((a, b) => byText(b.season, a.season)), next };
  }).sort((a, b) => b.hosted - a.hosted || byText(a.ground.name, b.ground.name));
}

/**
 * The condition report as lines a reader can scan: only what was measured.
 * @param {any} c  asGroundCondition()
 * @returns {{ label: string, value: string }[]}
 */
export function conditionLines(c) {
  if (!c) return [];
  const out = [];
  if (c.moisturePct != null) out.push({ label: "Moisture", value: `${c.moisturePct}%` });
  if (c.grassMm != null) out.push({ label: "Grass", value: `${c.grassMm} mm` });
  if (c.roller) out.push({ label: "Roller", value: c.roller === "none" ? "Not rolled" : `${c.roller[0].toUpperCase()}${c.roller.slice(1)}` });
  if (c.outfield) out.push({ label: "Outfield", value: `${c.outfield[0].toUpperCase()}${c.outfield.slice(1)}` });
  if (c.drainageMin != null) out.push({ label: "Drains in", value: hoursWords(c.drainageMin) });
  return out;
}

// ── A school ─────────────────────────────────────────────────────────

/**
 * The schools the reader's roster and fixtures name, each with its sides
 * (from the roster: a side and how many boys the reader reads in it, never a
 * name). @param {any[]} players  @param {any[]} matches
 */
export function schoolsOf(players, matches) {
  const by = new Map();
  const add = (id, name) => { if (!id) return null; const s = by.get(id) ?? { id, name: name ?? null, sides: new Map() }; if (!s.name && name) s.name = name; by.set(id, s); return s; };
  for (const p of players ?? []) { const s = add(p.school, p.schoolName); if (s && p.team) s.sides.set(p.team, (s.sides.get(p.team) ?? 0) + 1); }
  for (const m of matches ?? []) {
    // A fixture names its home school; its label is "School Side" and the side is the code.
    if (m?.schoolId && by.has(m.schoolId)) { const s = by.get(m.schoolId); if (m.homeTeam && !s.sides.has(m.homeTeam)) s.sides.set(m.homeTeam, 0); }
  }
  return [...by.values()].map((s) => ({ id: s.id, name: s.name, sides: [...s.sides.entries()].map(([side, boys]) => ({ side, boys })).sort((a, b) => sideOrder(a.side) - sideOrder(b.side) || byText(a.side, b.side)) }))
    .sort((a, b) => b.sides.length - a.sides.length || byText(a.name, b.name));
}

/** The 1XI first, then the age groups oldest first, A before B. @param {string} side */
export function sideOrder(side) {
  const s = String(side ?? "").toUpperCase();
  if (/^1(ST)?\s*XI$/.test(s) || s === "1XI") return 0;
  if (/^2(ND)?\s*XI$/.test(s)) return 1;
  const u = /^U(\d{1,2})/.exec(s);
  return u ? 100 - Number(u[1]) : 200;
}

/**
 * A school's honours board: live honours at the school, newest first, held to
 * the reader's roster. @param {any[]} honours  @param {{ id: string }[]} roster  @param {string} school
 */
export const schoolHonours = (honours, roster, school) => honoursOfSide(honours, roster, school, null);

/**
 * The holders on a side's record boards, as `record_boards` returns them to
 * this reader, with a boy's name only where the roster read holds him.
 * @param {any[]} rows  asRecordLine() rows  @param {{ id: string }[]} roster
 */
export function recordHolders(rows, roster) {
  const readable = new Set((roster ?? []).map((p) => p.id));
  return (rows ?? []).filter((r) => r && r.line === "holder" && (r.runs != null || r.wickets != null))
    .map((r) => ({ ...r, name: r.playerId && readable.has(r.playerId) ? r.name : null }));
}
