/**
 * SCRBRD — what a team is called, and why the name carries meaning.
 *
 * A team code is not a label. It is a SCOPE ANCHOR: `app_can()` compares it for
 * equality on every authorization decision, an assignment is scoped by it, and
 * an injury's readability is derived from the one on the player's row. So the
 * vocabulary has to be closed and the comparisons have to be exact.
 *
 * THE AGE RULE (Kameel, 26 Dec 2026; docs/design/AGE_GROUPS_AND_TEAMS.md)
 * ───────────────────────────────────────────────────────────────────────
 * "Under 14" means not yet 14 when the season began. At a school that is the
 * season's year less his year of birth: a boy born in 2012 is U15 for all of
 * 2027. He may play up; he may not play down. SCRBRD never moves him: it says
 * who is over his side's group, and a person moves him.
 *
 * Schools here run U9 to U16. Above that the sides are open and named by rank
 * (1st XI, 2nd XI), with no limit. Provincial and national cricket does field
 * U17 to U19, selected on age, so the age groups belong to the LEVEL, not to
 * the platform.
 *
 * That is also the hinge for what comes next. SCRBRD is intended to follow a
 * career from school through club to representative cricket, which means a
 * player's teams accumulate across levels rather than replacing one another —
 * so `level` belongs on the team from the start, even while only `school`
 * exists.
 */
import { onSaClock } from "./sa-day.mjs";

/** Where a team sits. Only `school` is populated today; the rest are the path. */
export const LEVELS = Object.freeze(["school", "club", "provincial", "national"]);

/**
 * Age bands, by level.
 *
 * A school stops at U16 and everything above is open. A club runs the same
 * junior bands and its own open sides. Representative cricket adds U17-U19,
 * which is exactly the band schools do NOT have — selected on age, not on
 * which XI a boy happens to be in.
 */
/** @type {Readonly<Record<string, readonly number[]>>} */
export const AGE_GROUPS = Object.freeze({
  school:     Object.freeze([9, 10, 11, 12, 13, 14, 15, 16]),
  club:       Object.freeze([9, 10, 11, 12, 13, 14, 15, 16]),
  provincial: Object.freeze([13, 14, 15, 16, 17, 18, 19]),
  national:   Object.freeze([15, 16, 17, 18, 19]),
});

/** Divisions within an age group: U14A, U14B, U14C… */
const DIVISION = /^[A-F]$/;

/**
 * Codes are terse and space-free; LABELS carry the convention.
 *
 * The convention is "1st XI", with a space. A scope anchor compared for
 * equality across a database, an API, a CSV export and — once SCRBRD reaches
 * club and provincial cricket — someone else's federation feed, is better
 * without one. So the code is `1XI` and `teamLabel()` renders "1st XI".
 *
 * Age-group codes need no such split: U14A is already both.
 */
const OPEN_CODE = /^(\d{1,2})XI$/;
const AGE_CODE = /^U(\d{1,2})([A-F]?)$/;

const ORDINAL = (/** @type {number} */ n) => {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

/**
 * Parse a team code into what it means.
 *
 * @param {unknown} code
 * @returns {ParsedTeam|null} null when the code is not one.
 *
 * @typedef {{kind:"open", age:null, division:null, rank:number, code:string}
 *         | {kind:"age", age:number, division:string|null, rank:null, code:string}} ParsedTeam
 */
export function parseTeam(code) {
  if (typeof code !== "string") return null;
  const trimmed = code.trim();
  if (!trimmed) return null;

  const open = OPEN_CODE.exec(trimmed);
  if (open) {
    const rank = Number(open[1]);
    if (rank < 1 || rank > 20) return null;
    return { kind: "open", age: null, division: null, rank, code: trimmed };
  }

  const age = AGE_CODE.exec(trimmed);
  if (age) {
    const years = Number(age[1]);
    const division = age[2] || null;
    if (division && !DIVISION.test(division)) return null;
    return { kind: "age", age: years, division, rank: null, code: trimmed };
  }
  return null;
}

/**
 * Is this a team code a given level may field?
 * @param {unknown} code
 * @param {string} [level]
 * @returns {boolean}
 */
export function isValidTeam(code, level = "school") {
  const t = parseTeam(code);
  if (!t) return false;
  if (t.kind === "open") return level === "school" || level === "club";
  const bands = AGE_GROUPS[level];
  return Array.isArray(bands) && bands.includes(t.age);
}

/**
 * "U14B" → "U14B";  "1XI" → "1st XI".
 * @param {string|null|undefined} code
 * @returns {string}
 */
export function teamLabel(code) {
  const t = parseTeam(code);
  if (!t) return code ?? "";
  return t.kind === "open" ? `${ORDINAL(t.rank)} XI` : t.code;
}

/**
 * Sort order: seniority first, then division.
 *
 * Open teams are the senior end, so they sort ahead of every age group, with
 * the 1st XI first. Age groups descend — U16 before U9 — because that is the
 * order a team sheet, a fixture list and a squad picker are read in.
 *
 * @param {unknown} a
 * @param {unknown} b
 * @returns {number}
 */
export function compareTeams(a, b) {
  const A = parseTeam(a), B = parseTeam(b);
  if (!A && !B) return String(a).localeCompare(String(b));
  if (!A) return 1;
  if (!B) return -1;
  if (A.kind !== B.kind) return A.kind === "open" ? -1 : 1;
  // Kinds are equal from here; both halves of each test say so to the checker.
  if (A.kind === "open" && B.kind === "open") return A.rank - B.rank;
  if (A.kind === "age" && B.kind === "age" && A.age !== B.age) return B.age - A.age;
  return String(A.division ?? "").localeCompare(String(B.division ?? ""));
}

/**
 * The day an age group is read: 1 JANUARY, once, for the whole season.
 *
 * SCHOOL: the season is the calendar year (cricket in Terms 1 and 4 of the
 * same one), so it is the 1 January of the match's year.
 *
 * CLUB, PROVINCIAL, NATIONAL: the season is the southern summer, July to June,
 * named for two years; it is the 1 January inside it. No union has confirmed
 * that; SEASON_END_OFFSET below is the line to change.
 *
 * db/240's age_group_day() answers the same, and packages/policy/test/teams.test.mjs
 * group F2 pins both. The bowling limits read their own 1 January in db/08 and
 * do not follow this one.
 */
export const CUTOFF_MONTH = 1;
export const CUTOFF_DAY = 1;

/**
 * Whether a level's season crosses the new year, and so is named for two.
 *
 * School cricket does not: it is bounded by a school year that is a calendar
 * year. Everything above it does: the season is the southern summer, spring to
 * autumn, and is spoken as "2025/26".
 */
/** @type {Readonly<Record<string, boolean>>} */
export const SEASON_SPANS_NEW_YEAR = Object.freeze({
  school: false, club: true, provincial: true, national: true,
});

/**
 * The month a straddling season is deemed to begin in.
 *
 * July, which is midwinter here and the one part of the year southern
 * hemisphere cricket is NOT played — the months given over to northern tours
 * and county cricket. A boundary placed in the off-season cannot fall inside a
 * fixture list, so no season is ever split by it.
 */
export const SEASON_START_MONTH = 7;

/** For a season named for two years, the cut-off is in the second. */
const SEASON_END_OFFSET = 1;

/**
 * The year whose 1 January governs a match played on this date at this level.
 *
 * For school, the year of the match: the school year is the calendar year.
 * For every other level, the year the SEASON ENDS — so a fixture in October
 * 2025 and one in February 2026 are the same 2025/26 season and answer to the
 * same 1 January 2026.
 *
 * @param {Date|string|number} onDate
 * @param {string} [level]
 * @returns {number|null}  null for an unreadable date
 */
export function seasonYearFor(onDate, level = "school") {
  const ref = onDate instanceof Date ? onDate : new Date(onDate);
  if (Number.isNaN(ref.getTime())) return null;
  const day = onSaClock(ref);
  const year = day.getUTCFullYear();
  if (!SEASON_SPANS_NEW_YEAR[level]) return year;
  return day.getUTCMonth() + 1 >= SEASON_START_MONTH ? year + SEASON_END_OFFSET : year;
}

/**
 * How a season is written down, which differs by level for the same reason.
 *
 * `season` is a scope anchor on role_assignment, compared for equality, so the
 * two vocabularies must not be invented twice — "2026" for a school and
 * "2025/26" for a club are both correct and are not interchangeable.
 *
 * @param {Date|string|number} onDate
 * @param {string} [level]
 * @returns {string|null}
 */
export function seasonLabel(onDate, level = "school") {
  const end = seasonYearFor(onDate, level);
  if (end == null) return null;
  if (!SEASON_SPANS_NEW_YEAR[level]) return String(end);
  return `${end - SEASON_END_OFFSET}/${String(end % 100).padStart(2, "0")}`;
}

/**
 * The cut-off date for a season, as a Date. Takes the year, not a level.
 * @param {number} seasonYear
 * @returns {Date}
 */
export function cutoffFor(seasonYear) {
  return new Date(Date.UTC(seasonYear, CUTOFF_MONTH - 1, CUTOFF_DAY));
}

/**
 * A player's age on the cut-off date of the season a match falls in, which
 * depends on the LEVEL — see CUTOFF_MONTH above.
 *
 * Returns null when the date of birth is unknown — which is a real state, not
 * an edge case: `born` is masked behind player.age.read on the boy's own side,
 * so a coach of another side receives NULL and must not be handed an
 * eligibility answer computed from nothing. The server sends him the boy's
 * group instead (`age_group`, db/260), and judges the sheet itself.
 *
 * @param {Date|string|number|null|undefined} born
 * @param {Date|string|number} [onDate]
 * @param {string} [level]
 * @returns {number|null}
 */
export function ageAtCutoff(born, onDate = new Date(), level = "school") {
  if (!born) return null;
  const b = born instanceof Date ? born : new Date(born);
  if (Number.isNaN(b.getTime())) return null;
  const ref = onDate instanceof Date ? onDate : new Date(onDate);
  if (Number.isNaN(ref.getTime())) return null;
  const seasonYear = seasonYearFor(ref, level);
  if (seasonYear == null) return null;
  const cut = cutoffFor(seasonYear);
  let age = cut.getUTCFullYear() - b.getUTCFullYear();
  const beforeBirthday =
    cut.getUTCMonth() < b.getUTCMonth() ||
    (cut.getUTCMonth() === b.getUTCMonth() && cut.getUTCDate() < b.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

/**
 * His age group for the season a match falls in, as a number: 15 is "U15".
 * One more than his age the day before the group is read, so a boy born on
 * 1 January stays with his birth year. The same number as db/240's
 * age_group_number(). Null when his date is unknown.
 *
 * It is his private data (AGE_GROUPS_AND_TEAMS §2): never on a public page, a
 * team-mate's screen or a notice.
 *
 * @param {Date|string|number|null|undefined} born
 * @param {Date|string|number} [onDate]
 * @param {string} [level]
 * @returns {number|null}
 */
export function ageGroupOf(born, onDate = new Date(), level = "school") {
  const age = ageAtCutoff(born, onDate, level);
  if (age == null || !born) return null;
  const b = born instanceof Date ? born : new Date(born);
  return b.getUTCMonth() + 1 === CUTOFF_MONTH && b.getUTCDate() === CUTOFF_DAY ? age : age + 1;
}

/**
 * May a boy of this age group play for this side? A U14 side takes nobody whose
 * group is above U14; younger is playing up, and normal. An open side has no
 * limit. Null when his group is unknown, never a guess. Another side's boy has
 * no date here and a group all the same: the server's own (db/260).
 *
 * @param {number|null|undefined} group  ageGroupOf()'s number, not his age
 * @param {unknown} code
 * @returns {boolean|null}
 */
export function isEligible(group, code) {
  const t = parseTeam(code);
  if (!t) return null;
  if (group == null || !Number.isFinite(group)) return null;
  return t.kind === "open" ? true : group <= t.age;
}

/** From this day the season asked about is the one about to begin. */
export const MOVING_UP_FROM = Object.freeze({ month: 12, day: 2 });

/**
 * The season a side is being made up for: this year's, or from 2 December the
 * next. db/240's age_group_season().
 * @param {Date|string|number} [now]
 * @returns {{season: number, ahead: boolean}}
 */
export function seasonInHand(now = new Date()) {
  const day = onSaClock(now instanceof Date ? now : new Date(now));
  const ahead = day.getUTCMonth() + 1 === MOVING_UP_FROM.month && day.getUTCDate() >= MOVING_UP_FROM.day;
  return { season: day.getUTCFullYear() + (ahead ? 1 : 0), ahead };
}

/**
 * The side suggested for a boy of this group who is over `code`'s: his own
 * group, the SAME LETTER, because a boy in the U13A is one of the best of his
 * year and not whoever fills a U14C. Above U16 the sides are open and ranked,
 * and no letter maps to a rank, so every one is named. [] when he is not over it.
 *
 * @param {number|null|undefined} group
 * @param {unknown} code
 * @param {{openSides?: number}} [options]
 * @returns {string[]}
 */
export function sideForGroup(group, code, { openSides = 3 } = {}) {
  const t = parseTeam(code);
  if (!t || t.kind === "open" || isEligible(group, code) !== false || group == null) return [];
  const bands = AGE_GROUPS.school;
  if (group > bands[bands.length - 1]) return Array.from({ length: openSides }, (_, r) => `${r + 1}XI`);
  return [`U${group}${t.division ?? ""}`];
}

/**
 * Every code a level may legitimately field, in reading order.
 * @param {string} [level]
 * @param {{divisions?: string[], openSides?: number}} [options]
 * @returns {string[]}
 */
export function teamsForLevel(level = "school", { divisions = ["A", "B", "C"], openSides = 3 } = {}) {
  /** @type {string[]} */
  const out = [];
  if (level === "school" || level === "club")
    for (let r = 1; r <= openSides; r++) out.push(`${r}XI`);
  for (const age of [...(AGE_GROUPS[level] ?? [])].sort((a, b) => b - a))
    for (const d of divisions) out.push(`U${age}${d}`);
  return out;
}

/**
 * Pull a team code out of a display name — "Hilton 1st XI" → "1XI".
 *
 * The views were written against demo rows that name a side in prose rather
 * than carrying a code, and two of them each had their own regex for it:
 * /U\d{2}[A-Z]?/. That matched U19A and nothing else once schools stopped
 * having one, so a fixture list silently lost its team anchor — and a null
 * anchor NARROWS, which is how a coach ends up seeing no fixtures at all.
 *
 * One function, and it understands both halves of the vocabulary.
 *
 * @param {unknown} name
 * @returns {string|null}
 */
export function teamCodeIn(name) {
  if (typeof name !== "string") return null;
  const open = /\b(\d{1,2})(?:st|nd|rd|th)?\s*XI\b/i.exec(name);
  if (open) {
    const code = `${Number(open[1])}XI`;
    if (parseTeam(code)) return code;
  }
  const age = /\bU(\d{1,2})([A-F])?\b/i.exec(name);
  if (age) {
    const code = `U${Number(age[1])}${(age[2] ?? "").toUpperCase()}`;
    if (parseTeam(code)) return code;
  }
  return null;
}

/**
 * The SQL fragment that keeps a team_code column inside the vocabulary.
 *
 * Emitted into the schema by the RLS generator rather than written by hand, so
 * the database and this module cannot disagree about what a team is. Kept
 * permissive about LEVEL — a single CHECK cannot know whether a row belongs to
 * a school or a province — so it admits any age band any level uses, and the
 * level-specific rule is isValidTeam() above.
 *
 * @param {string} column
 * @returns {string}
 */
export function teamCodeCheck(column) {
  const allAges = [...new Set(Object.values(AGE_GROUPS).flat())].sort((a, b) => a - b);
  return `${column} IS NULL OR ${column} ~ '^(U(${allAges.join("|")})[A-F]?|([1-9]|1[0-9]|20)XI)$'`;
}
