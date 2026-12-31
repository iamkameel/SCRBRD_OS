import { createContext, useContext } from "react";
import { NAV_META } from "../design/roles.js";

/**
 * Back, named for where the person came from (DESIGN_DIRECTION §2.1; redesign
 * slice 12b; one history, 31 Dec 2026): "it names where the person came from
 * ('Home', 'Matches'). On a direct link it names the fixed parent."
 *
 * Every move to another page is one step of the browser's own history
 * (lib/steps.js), so the phone's Back, the iPhone's swipe and the header's
 * button are one thing. This is the arithmetic of a step, and touches nothing:
 * what a step holds is the page's key, the section a link named on it, and
 * where it lies. No person, no child, no match, no name: the words are the
 * menu's own (NAV_META in design/roles.js), looked up when they are drawn.
 *
 * Presentation only, like the menu: a page Back opens asks its own reads,
 * which refuse what this person may not see.
 */

/**
 * @typedef {object} Step
 * @property {string} s  whose steps these are: a word made up at sign-in, and told to nobody
 * @property {number} i  where its entry lies in the browser's history, counted from the first one
 * @property {number} n  how many places lie behind it
 * @property {number} d  how many entries of what lies over the place (a menu, a sheet) this one is
 * @property {string} page
 * @property {string | null} section
 * @property {boolean} deep  a match, a boy, a side, a ground or a post is open on the page, by its address
 * @property {string | null} by  the page the place right behind it is, where the menu has a word for it
 * @property {[string, number] | null} from  the last OTHER page, and where it lies
 * @property {string} [again]  what is open on the page where it has no address of its own, for the page to open again: an id, never a name
 * @property {number | null} up  where this page's own list lies, for something opened from it
 */

/** A page's human name: the menu's own word for it, or null for a key the menu has no word for. @param {string | null | undefined} key */
export const pageName = (key) => (key && Object.hasOwn(NAV_META, key) ? NAV_META[/** @type {keyof typeof NAV_META} */ (key)].label : null);

const word = (/** @type {any} */ section) => (typeof section === "string" ? section : null);
/** Does an address name one thing on its page? @param {string} path */
export const isDeep = (path) => /^\/app\/(matches|players|teams|grounds)\/.|#read-/.test(path);

/** The first step: nothing behind it. @param {string} [page] @param {string} [s] @returns {Step} */
export const firstStep = (page = "dashboard", s = "") => ({ s, i: 0, n: 0, d: 0, page, section: null, deep: false, by: null, from: null, up: null });

/**
 * The step after `was`: the person moved on. Of `to` it keeps the page, the section and whether an address named one
 * thing, whatever else it is handed.
 * @param {Step} was  @param {{ page: string, section?: string | null, deep?: boolean }} to  @param {number} [at]  where its entry lies
 * @returns {Step}
 */
export function nextStep(was, { page, section = null, deep = false }, at = was.i + 1) {
  const same = page === was.page, lies = was.i - was.d;
  return { s: was.s, i: at, n: was.n + 1, d: 0, page, section: word(section), deep: !!deep,
    // From one tab of a match to the next, the place behind is no page the menu has a word for.
    by: same && was.deep ? null : was.page,
    from: same ? was.from : [was.page, lies],
    up: same ? (was.deep ? was.up : lies) : null };
}

/** The same step, showing another page or section in its place: a move nobody made. @param {Step} was @param {{ page: string, section?: string | null, deep?: boolean }} to @returns {Step} */
export const otherStep = (was, { page, section = null, deep = false }) => ({ ...was, page, section: word(section), deep: !!deep, again: undefined,
  up: page === was.page ? was.up : null, from: was.from?.[0] === page ? null : was.from });

/** What a Back that goes to the place behind says: "Back to Matches", or "Back" where that place has no name of its own. @param {string | null | undefined} name */
export const backWord = (name) => (name ? `Back to ${name}` : "Back");

/** Where the person came from, as the screens read it: the last other page (null on a direct link or a fresh load), and the move back to it. */
/** @typedef {{ from: { key: string, name: string } | null, back: (() => void) | null }} CameFrom */
export const BackContext = createContext(/** @type {CameFrom} */ ({ from: null, back: null }));

/** The page this one was reached from, and the way back to it. @returns {CameFrom} */
export const useCameFrom = () => useContext(BackContext);

/**
 * The words and the move for a screen's Back.
 *
 * A screen opened inside its own page (a row of the list, a card on Home)
 * names that page, the one the menu calls it by, and closes back to it. A
 * screen a page opened on arriving (a notice's "See the fixture", Today's
 * match, a match's address) names the page the person came from and goes back
 * there; and when nothing came before it (a direct link, a fresh load), it
 * names its own page, the fixed parent, and closes to it.
 * @param {{ here: string, arrived?: boolean, close: () => void, came?: CameFrom | null }} p
 * @returns {{ name: string, go: () => void, away: boolean }}
 */
export function backTo({ here, arrived = false, close, came = null }) {
  if (arrived && came?.from && came.back) return { name: came.from.name, go: came.back, away: true };
  return { name: pageName(here) ?? "Back", go: close, away: false };
}

/**
 * What a page opened inside itself, by page key: its id, and nothing else. The
 * pad is drawn in the shell's place, so closing it mounts the page again; a
 * fixture opened from the Match Centre's own list is found again by its
 * address, and this says it was opened there, not arrived at. In memory only.
 */
const inside = new Map();

/** Note (or, with null, forget) the thing a page opened inside itself. @param {string} page  @param {string | null} id */
export function openedInside(page, id) {
  if (id == null) inside.delete(page); else inside.set(page, String(id));
}

/**
 * Whether a thing a page shows on mounting was arrived at, rather than opened
 * inside the page: a note another page left (a door) always is; one an
 * address names is, unless this page opened that very thing itself.
 * @param {string} page  @param {string | null | undefined} id  @param {{ door?: boolean }} [o]
 */
export function cameInto(page, id, { door = false } = {}) {
  if (door) return true;
  if (id == null) return false;
  return inside.get(page) !== String(id);
}
