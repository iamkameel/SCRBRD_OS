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
import { HOMES, collapseHomes, entryFor, entryLabel, homeOf, homeParts } from "../design/homes.js";
import { NAV_META } from "../design/roles.js";
import { dockActive, dockKeys, dockLeftOut, dockSlots } from "./dock.js";
import { useFeatures, useNav, useShownNav } from "./features.js";

/** usePlaces(), of a reach. @param {string[]} reach */
export function placesOf(reach) {
  const own = (/** @type {string} */ h) => homeParts(h, reach).sections.map((s) => (s.key === h || HOMES[h].absorbs.includes(s.key)
    ? { key: s.key, word: s.label, to: s.key, section: /** @type {string | null} */ (null) } : { key: s.key, word: s.label, to: h, section: s.key }));
  const parts = (/** @type {string} */ h) => [...own(h), ...homeParts(h, reach).links.flatMap((l) => [
    { key: l.to, word: l.label, to: l.to, section: l.section ?? null }, ...(HOMES[l.to] && !l.section ? own(l.to).filter((p) => p.key !== l.to) : [])])];
  return collapseHomes(reach).map((key) => {
    const h = homeOf(key), word = entryLabel(key, reach) ?? NAV_META[key]?.label ?? key;
    return { key, word, icon: NAV_META[key]?.icon ?? "circle", under: HOMES[h] ? parts(h).filter((p) => p.word !== word) : [] };
  });
}

/** The destinations to draw: each home once, a home only if one of its sections is reached. */
export function useMenu(role) {
  return collapseHomes(useShownNav(role));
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
  const reach = useShownNav(role);
  const { ready } = useFeatures();
  const keys = collapseHomes(reach);
  return { keys, label: (k) => entryLabel(k, reach), active: page ? entryFor(page, keys) : null, ready };
}

/**
 * `{ sections, links }` this reader is shown of one home, from the same reach as the menu. Where he is on a section
 * the role he is shown as does not hold (a link opened it: `open`), the home is drawn whole, as everything he reaches.
 * @param {string} role @param {string} homeKey @param {string | null} [open]
 */
export function useHome(role, homeKey, open = null) {
  const all = homeParts(homeKey, useNav(role)), his = homeParts(homeKey, useShownNav(role));
  const has = his.visible && (!open || his.sections.some((s) => s.key === open) || !all.sections.some((s) => s.key === open));
  const { sections, links } = has ? his : all;
  return { sections, links };
}

/**
 * Everywhere he can go, for the header's Menu: each home the menu holds, with what is beneath it, in the homes'
 * order: its own sections, then what sits under it (Competitions and the Rulebook under Matches), with theirs. A
 * section that is only the home's name again is left out. Each says the destination, and the section named on it
 * where the section is not a destination of its own (Logistics' Equipment).
 * @param {string} role
 * @returns {{ key: string, word: string, icon: string, under: { key: string, word: string, to: string, section: string | null }[] }[]}
 */
export function usePlaces(role) {
  return placesOf(useShownNav(role));
}

/**
 * The phone's dock (slice 31, lib/dock.js): the slots from the same reach as the menu, the slot lit while `page` is
 * open, the one League invitations wait on (Competitions, else Matches), the menu's keys it leaves out (the header's
 * Menu lists every home, shell/HeaderMenu.jsx), and `ready` as useMenuItems has it.
 * @param {string} role @param {string | null} page
 */
export function useDock(role, page) {
  const reach = useShownNav(role);
  const { ready } = useFeatures();
  const slots = dockSlots(reach);
  const keys = dockKeys(reach);
  const invitesOn = keys.includes("competitions") ? "competitions" : keys.includes("matches") ? "matches" : null;
  return { slots, active: dockActive(page, keys), invitesOn, leftOut: dockLeftOut(reach), ready };
}
