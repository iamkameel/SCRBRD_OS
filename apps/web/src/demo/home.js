/**
 * The home side's name in the demo (/app/demo?home=Westville%201XI), kept on
 * this phone for next time under a key of its own, which no list reads. Pure
 * but for the store it is given, so a test holds the rule.
 */
export const DEFAULT_HOME = "Home 1XI";
export const VISITORS = "Visitors 1XI";
const KEY = "scrbrd-demo-home";

/**
 * A name that may stand on the board, or null: letters, digits, spaces,
 * apostrophes, hyphens and full stops, 30 at most, and not the visitors' own.
 * @param {unknown} v @returns {string | null}
 */
export function homeName(v) {
  const s = String(v ?? "").trim();
  if (!/^[\p{L}\p{M}0-9 '’.-]{1,30}$/u.test(s) || !/[\p{L}0-9]/u.test(s)) return null;
  return s.toLowerCase() === VISITORS.toLowerCase() ? null : s;
}

/**
 * The name to play under: the address's, else the one kept, else the default.
 * @param {string} search  @param {Pick<Storage, "getItem" | "setItem"> | null} store
 */
export function homeFor(search, store) {
  const asked = homeName(new URLSearchParams(search).get("home"));
  try {
    if (asked) { store?.setItem(KEY, asked); return asked; }
    return homeName(store?.getItem(KEY)) ?? DEFAULT_HOME;
  } catch { return asked ?? DEFAULT_HOME; }
}
