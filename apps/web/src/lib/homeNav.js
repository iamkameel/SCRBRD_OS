/**
 * The menu with its homes drawn (GA-I30; EXPERIENCE_PASS §1.2), and what a
 * home shows a reader.
 *
 * Both are asked of `useNav`, which is the menu as it has always been: the
 * role's destinations narrowed by capability and then by the school's module
 * switches. A home takes that list and folds it (design/homes.js); it never
 * widens it, and it cannot add a destination `useNav` did not hold. Kept apart
 * from lib/features.js, which the public pages' graph reaches.
 */
import { collapseHomes, entryFor, entryLabel, homeParts } from "../design/homes.js";
import { dockActive, dockKeys, dockLeftOut, dockSlots } from "./dock.js";
import { useFeatures, useNav } from "./features.js";

/** The destinations to draw: each home once, a home only if one of its sections is reached. */
export function useMenu(role) {
  return collapseHomes(useNav(role));
}

/**
 * The menu as the shell draws it: each entry's key, its word where a home
 * names it (null: the destination's own, NAV_META), and which entry is lit
 * while `page` is open.
 * @param {string} role @param {string | null} page
 * `ready`: the school's module switches have answered, so the menu drawn is the one it will stay. Until then it is
 * drawn whole (an unknown module is on, lib/features.js) and can only lose an entry a switch turns off, never gain one.
 * @returns {{ keys: string[], label: (k: string) => string | null, active: string | null, ready: boolean }}
 */
export function useMenuItems(role, page) {
  const reach = useNav(role);
  const { ready } = useFeatures();
  const keys = collapseHomes(reach);
  return { keys, label: (k) => entryLabel(k, reach), active: page ? entryFor(page, keys) : null, ready };
}

/** `{ sections, links }` this reader is shown of one home, from the same reach as the menu. */
export function useHome(role, homeKey) {
  const { sections, links } = homeParts(homeKey, useNav(role));
  return { sections, links };
}

/**
 * The phone's dock (slice 31, lib/dock.js): the slots from the same reach as the menu, the slot lit while `page` is
 * open, the one League invitations wait on (Competitions, else Matches), the menu's keys it leaves out (listed under
 * the person's name, shell/AppHeader.jsx), and `ready` as useMenuItems has it.
 * @param {string} role @param {string | null} page
 */
export function useDock(role, page) {
  const reach = useNav(role);
  const { ready } = useFeatures();
  const slots = dockSlots(reach);
  const keys = dockKeys(reach);
  const invitesOn = keys.includes("competitions") ? "competitions" : keys.includes("matches") ? "matches" : null;
  return { slots, active: dockActive(page, keys), invitesOn, leftOut: dockLeftOut(reach), ready };
}
