/**
 * What the screens the set-up list opens have said, per account and per school
 * (setupList.js says why). Apart from the list itself, because signing out
 * (App.jsx) needs only the forgetting, and the first download carries no more.
 */

/** What the screens a line opens have said this session, as setupKey()s: "staff" (a register row), "public" (a listing choice). */
const learned = new Set();
const STORE = "scrbrd.setup.learned";
let hydrated = false;
/** Read what an earlier load said; a blocked or corrupt store is ignored. */
function hydrate() {
  if (hydrated) return; hydrated = true;
  try { const a = JSON.parse(globalThis.localStorage?.getItem(STORE) ?? "[]"); if (Array.isArray(a)) for (const k of a) if (typeof k === "string") learned.add(k); } catch { /* storage blocked or corrupt */ }
}
function persist() { try { globalThis.localStorage?.setItem(STORE, JSON.stringify([...learned])); } catch { /* storage blocked */ } }

/** One account's word about one school. @param {string | null | undefined} account @param {string | null | undefined} school @param {"staff" | "public"} kind */
export const setupKey = (account, school, kind) => `${account ?? "-"}|${school ?? "-"}|${kind}`;

/**
 * A screen says a line is true for this account at this school (staffRegister.jsx: a row is listed there;
 * listing.jsx: that school has chosen). Nothing is kept without both.
 * @param {"staff" | "public"} kind @param {string | null | undefined} school @param {string | null | undefined} account
 */
export function learnSetup(kind, school, account) { if (school && account) { hydrate(); learned.add(setupKey(account, school, kind)); persist(); } }

/** What has been said, for the list itself. */
export const learnedNow = () => { hydrate(); return learned; };
/** For a test: what has been said. */
export const setupLearned = () => { hydrate(); return new Set(learned); };
/** Forget everything the screens said: on signing out (App.jsx), and in a test. */
export const forgetSetup = () => { hydrated = true; learned.clear(); try { globalThis.localStorage?.removeItem(STORE); } catch { /* storage blocked */ } };
