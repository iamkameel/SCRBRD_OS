/**
 * SCRBRD — the two sides of a fixture, each School → Age group → Team.
 *
 * Kameel, 8 Dec 2026, for the Arrange a Fixture dialog (views/fixtures.jsx):
 *   1. Both sides are schools on SCRBRD, each picked as School, then Age
 *      group, then Team, each appearing once the one before is chosen.
 *   2. "Always the full list": every school offers every team the school
 *      level allows, whatever teams it has: Open 1st XI onwards, then U16 to
 *      U9, A to F.
 *   3. "Always pick both": the away side starts empty and never mirrors the
 *      home side.
 *   5. The home school follows the list of schools as it loads, and is fixed
 *      when there is only one.
 *
 * The vocabulary is packages/policy/src/teams.mjs's, never a second copy of
 * it: the division letters and the number of open sides are read from its own
 * parser, and the list from teamsForLevel(), so a change there reaches the
 * pickers. The code a side sends is the same team code as before ("1XI",
 * "U14B"); only what is shown is teamLabel()'s.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/fixture-sides.test.mjs
 */
import { AGE_GROUPS, compareTeams, parseTeam, teamLabel, teamsForLevel } from "@scrbrd/policy/teams";

/** The age group above U16: open sides, named by rank. */
export const OPEN = "Open";

const LEVEL = "school";

/** The division letters teams.mjs admits (A–F), read from its own parser. */
const DIVISIONS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"]
  .filter((d) => parseTeam(`U${AGE_GROUPS[LEVEL][0]}${d}`)?.division === d);

/** How many open sides teams.mjs admits (1st XI to 20th XI), read the same way. */
const OPEN_SIDES = (() => { let r = 0; while (parseTeam(`${r + 1}XI`)) r++; return r; })();

/** Every team a school may field, in reading order: 1XI…20XI, U16A…U9F. */
export const SCHOOL_SIDES = Object.freeze(
  [...teamsForLevel(LEVEL, { divisions: DIVISIONS, openSides: OPEN_SIDES })].sort(compareTeams));

/**
 * "1XI" → "Open"; "U14B" → "U14"; anything else → "".
 * @param {unknown} code
 * @returns {string}
 */
export function ageGroupOf(code) {
  const t = parseTeam(code);
  if (!t) return "";
  return t.kind === "open" ? OPEN : `U${t.age}`;
}

/** The age groups in the order they are read: Open, then U16 down to U9. */
export const AGE_GROUP_CHOICES = Object.freeze([...new Set(SCHOOL_SIDES.map(ageGroupOf))]);

/**
 * The teams in one age group, as select options labelled by teamLabel():
 * Open → 1st XI, 2nd XI…; U14 → U14A…U14F.
 * @param {string} group
 * @returns {{value: string, label: string}[]}
 */
export function teamsIn(group) {
  return SCHOOL_SIDES.filter((c) => ageGroupOf(c) === group).map((c) => ({ value: c, label: teamLabel(c) }));
}

/**
 * @typedef {{schoolId: string, ageGroup: string, teamCode: string}} Side
 */

/** A side with nothing chosen: how the away side always starts. @type {Side} */
export const EMPTY_SIDE = Object.freeze({ schoolId: "", ageGroup: "", teamCode: "" });

/**
 * One choice made on a side. Each level clears what hangs on it: no school
 * means no side at all; another age group means its teams are different ones.
 * Another school keeps the age group and team, since every school offers the
 * same list.
 *
 * @param {Side} side
 * @param {"schoolId"|"ageGroup"|"teamCode"} field
 * @param {string} value
 * @returns {Side}
 */
export function pickSide(side, field, value) {
  const v = String(value ?? "");
  if (field === "schoolId") return v ? { ...side, schoolId: v } : { ...EMPTY_SIDE };
  if (field === "ageGroup") return v === side.ageGroup ? side : { ...side, ageGroup: v, teamCode: "" };
  if (field === "teamCode") return { ...side, teamCode: ageGroupOf(v) === side.ageGroup ? v : "" };
  return side;
}

/**
 * Is every level of the side chosen, and the team one its age group offers?
 * @param {Side} side
 * @returns {boolean}
 */
export function sideComplete(side) {
  return !!side.schoolId && !!side.ageGroup && !!side.teamCode && ageGroupOf(side.teamCode) === side.ageGroup;
}

/**
 * The home school the form posts for. The list of schools a person may
 * arrange for arrives with the profile, after the dialog may already be open,
 * so the choice is derived from the list as it stands, never fixed at mount:
 * a choice still in the list stands; with exactly one school, it is that one;
 * otherwise none until one is chosen.
 *
 * @param {string} chosen
 * @param {{id: string}[]} schools
 * @returns {string}
 */
export function homeSchoolIdFor(chosen, schools) {
  if (chosen && schools.some((s) => s.id === chosen)) return chosen;
  return schools.length === 1 ? schools[0].id : "";
}

/**
 * The schools an away side may be: every school on SCRBRD (the public list)
 * and, while that list loads or when it cannot be read, the person's own
 * schools, which are on SCRBRD by definition. One row per school, by name.
 *
 * @param {{id: string, name: string}[]} live
 * @param {{id: string, name: string}[]} own
 * @returns {{id: string, name: string}[]}
 */
export function awaySchoolChoices(live, own) {
  const byId = new Map();
  for (const s of [...(live ?? []), ...(own ?? [])]) if (s?.id && !byId.has(s.id)) byId.set(s.id, s);
  return [...byId.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
}
