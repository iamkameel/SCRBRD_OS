/**
 * The dock (slice 31; STITCH_FULL_MAP §3): on a phone, a person's homes in one
 * floating bar that never changes with the page.
 *
 * The dock is the menu (lib/homeNav.js useMenuItems, from design/homes.js
 * collapseHomes), drawn as a bar. It decides nothing about who may see what:
 * every slot is a key the menu already holds, so the dock can only ever be the
 * menu or narrower, never wider. What it leaves out is still reached, from the
 * place named beside each rule below, and every key the dock leaves out is listed
 * under the person's name on a phone (dockLeftOut; shell/AppHeader.jsx), so
 * nothing the old bar's More drawer offered is lost. No list of roles is
 * consulted here.
 *
 * The rules, in order (§3.2, §3.3):
 *   1. The Rulebook is reference, not a home: never a slot. It is on the Matches
 *      bar, and under the person's name for a reader with no Matches (§1.5 #34).
 *   2. A reader who reaches the Platform home (SuperAdmin, a "recovery key, not a
 *      daily job") has no Team or Logistics slot on a phone: both are reached from
 *      a match (§1.4) and from the desk's sidebar. This is §3.3's one change to
 *      §1.8, and only on a phone.
 *   3. Never more than five (Q1, decided 9 Dec: a fifth slot for the director,
 *      the office, the sports admin, the DSO and the principal). A menu still
 *      longer, which is only somebody on staff who is also a parent (the family's
 *      Home and Family beside his homes, design/roles.js PERSONA_NAV `alongside`):
 *      the family's Family leaves first, because her Home opens it; then
 *      Logistics, reached from a match's Transport chip (§1.4) and the sidebar.
 *   4. Two or three homes make two or three slots. None is invented to fill it, and one home alone (a role the
 *      shell does not know reaches only Today, everybody's) is no dock: there is nowhere else to go.
 *
 * THIS FILE IMPORTS ONLY DATA. It is tested without a browser
 * (apps/web/test/dock.test.mjs), and the shell's hook is lib/homeNav.js useDock.
 */
import { HOMES, collapseHomes, entryFor, entryLabel, homeOf } from "../design/homes.js";
import { NAV_META } from "../design/roles.js";

/** The most slots a dock holds (Q1). */
export const DOCK_MAX = 5;

/** A word shorter than the home's own title, where the title would not fit a slot at 12px. */
const SHORT = Object.freeze({ fields: "Fields" });

/** The homes a reader reaches from a match (§1.4): the side's Team, and its Transport chip's Logistics. */
const FROM_A_MATCH = Object.freeze(["squad", "logistics"]);

/**
 * The keys on the dock, in the menu's order, from what the reader reaches (the destinations useNav returns:
 * capability- and module-narrowed). Only ever removes: every key returned is one collapseHomes returned.
 * @param {string[]} reach
 * @returns {string[]}
 */
export function dockKeys(reach) {
  let keys = collapseHomes(reach).filter((k) => k !== "rulebook");
  if (keys.includes("platform")) keys = keys.filter((k) => !FROM_A_MATCH.includes(homeOf(k)));
  if (keys.length > DOCK_MAX) keys = keys.filter((k) => !(k === "family" && keys.includes("children")));
  if (keys.length > DOCK_MAX) keys = keys.filter((k) => k !== "logistics");
  return keys.length < 2 ? [] : keys.slice(0, DOCK_MAX);
}

/**
 * A slot's word: the home's title where the slot is the home's own key (Today, Matches, Team, Logistics, School,
 * Platform; Fields for short), else the menu's word for it (a union selector's "Selection"), else the
 * destination's own (the persona apps' Home, Matches, Notices, Family, Passport, Me).
 * @param {string} k  a key dockKeys returned  @param {string[]} reach
 */
export function dockWord(k, reach) {
  if (SHORT[k]) return SHORT[k];
  if (HOMES[k]) return HOMES[k].title;
  return entryLabel(k, reach) ?? NAV_META[k]?.label ?? k;
}

/**
 * The slots to draw: `{ key, word, icon }` each, in order.
 * @param {string[]} reach
 * @returns {{ key: string, word: string, icon: string }[]}
 */
export function dockSlots(reach) {
  return dockKeys(reach).map((key) => ({ key, word: dockWord(key, reach), icon: NAV_META[key]?.icon ?? "circle" }));
}

/**
 * The slot lit while `page` is open: its home's, or the home it sits under's; null when the page's home is not on
 * the dock (a SuperAdmin on Team, on his phone), rather than lighting a slot that is not where he is.
 * @param {string | null} page  @param {string[]} keys  what dockKeys returned
 */
export const dockActive = (page, keys) => (page ? entryFor(page, keys) : null);

/**
 * The menu's keys the dock leaves out, in the menu's order: what the person's name lists on a phone (the Rulebook of
 * a reader with no Matches, SuperAdmin's Team and Logistics, a staff parent's Family and Logistics).
 * @param {string[]} reach
 * @returns {string[]}
 */
export function dockLeftOut(reach) {
  const on = dockKeys(reach);
  return collapseHomes(reach).filter((k) => !on.includes(k));
}
