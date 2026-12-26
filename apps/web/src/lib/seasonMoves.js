/**
 * WHO IS OVER HIS SIDE'S AGE GROUP (AGE_GROUPS_AND_TEAMS §1.4, §6; db/240), as
 * School, Record, Season says it. SCRBRD moves nobody: it names the boys and the
 * side each fits, and a person moves him.
 *
 * Pure: no React, no DOM, no clock.
 */
import { ageAtCutoff, ageGroupOf, compareTeams, isEligible, teamLabel } from "@scrbrd/policy/teams";

/**
 * @typedef {{ id: string, name: string, school: string, team: string, group: number, season: number, ahead: boolean, sides: string[] }} OverAge
 * @typedef {{ matchId: string, playerId: string, name: string, school: string, team: string, group: number, opponent: string | null, startsAt: string }} SheetOver
 */

/** A row of band_changes. @param {any} r @returns {OverAge} */
export const asOverAge = (r) => ({ id: r.player_id, name: r.full_name, school: r.school_id, team: r.current_team, group: Number(r.next_band),
  season: Number(r.season), ahead: r.ahead === true, sides: Array.isArray(r.trial_for) ? r.trial_for : [] });

/** A row of over_age_sheets. @param {any} r @returns {SheetOver} */
export const asSheetOver = (r) => ({ matchId: r.match_id, playerId: r.player_id, name: r.full_name, school: r.school_id, team: r.team_code,
  group: Number(r.own_group), opponent: r.opponent ?? null, startsAt: String(r.starts_at) });

/** By the side they are in, senior first; a boy's own row says his group. @param {OverAge[]} rows */
export function overBySide(rows) {
  const by = /** @type {Map<string, OverAge[]>} */ (new Map());
  for (const r of rows) by.set(r.team, [...(by.get(r.team) ?? []), r]);
  return [...by].sort(([a], [b]) => compareTeams(a, b)).map(([team, boys]) => {
    const { season, ahead } = boys[0], groups = new Set(boys.map((b) => b.group));
    const what = groups.size === 1 ? `${boys.length === 1 ? "is" : "are"} U${boys[0].group}` : "are over it";
    return { team, boys: [...boys].sort((a, b) => a.name.localeCompare(b.name)),
             said: `${boys.length} ${boys.length === 1 ? "boy" : "boys"} in the ${teamLabel(team)} ${what} ${ahead ? "next year" : "this year"} (${season})` };
  });
}

/**
 * What the Squad form says of a side a boy is too old for: "too old: 14 on
 * 1 January, so U15 this year"; null when he may play for it, or his date is not there.
 * @param {string | null | undefined} born  @param {unknown} code  @param {{ season: number, ahead: boolean }} s  seasonInHand()
 */
export function tooOldFor(born, code, { season, ahead }) {
  const on = `${season}-01-01`, group = ageGroupOf(born, on);
  if (group == null || isEligible(group, code) !== false) return null;
  return `too old: ${ageAtCutoff(born, on)} on 1 January, so U${group} ${ahead ? "next year" : "this year"}`;
}
