/**
 * The boys whose guardian has not agreed to the terms, as the office works
 * them (School, People; Today's "Guardians agreed" tile opens it).
 *
 * The pure half of views/termsMissing.jsx. `guardian_terms_missing` says who
 * they are and which of three things the office does next; this only groups
 * and names them. No guardian is named: she is on his own page.
 */

/** What the office does next, in the order it can be done. */
export const TERMS_STEPS = Object.freeze([
  { id: "link", title: "No guardian linked", next: "Add a parent's email address to the family list, then ask them to sign in with Google.", door: "Add to the family list" },
  { id: "confirm", title: "Guardian linked, not yet confirmed", next: "Check that the link is right, then verify it on his page.", door: "Open his links" },
  { id: "agree", title: "Guardian confirmed, not yet agreed", next: "Ask them to sign in and agree, or record a signed form on his page.", door: "Open his links" },
]);

/** How many of a group are drawn before "Show all". */
export const TERMS_SHOWN = 10;

/**
 * The read's rows as the groups with anybody in them.
 * @param {any[]} rows
 * @returns {{ id: string, title: string, next: string, door: string, boys: { id: string, name: string, team: string | null, tookBack: boolean }[] }[]}
 */
export function termsGroups(rows) {
  return TERMS_STEPS.map((s) => ({ ...s, boys: rows.filter((r) => r.step === s.id)
    .map((r) => ({ id: r.player_id, name: r.full_name, team: r.team_code ?? null, tookBack: r.withdrew === true })) }))
    .filter((g) => g.boys.length > 0);
}
