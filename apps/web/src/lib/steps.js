import { useEffect, useRef, useSyncExternalStore } from "react";
import { forgetReads } from "./api.js";
import { backWord, firstStep, isDeep, nextStep, otherStep, pageName } from "./backStack.js";

/**
 * One history (Kameel, 31 Dec 2026: "There's no option in the app to navigate, to go backwards"). Every move to
 * another page is one entry of the browser's own history, so the phone's Back, the iPhone's swipe and the header's
 * button (shell/AppHeader.jsx) are one thing: `history.back()`.
 *
 * WHAT AN ENTRY HOLDS is its step (lib/backStack.js): a page's key, a section's word and some counting, under `at` in
 * history.state. No name: a boy, a match, a side or a ground is in the address, as it always was, and by its
 * id alone where the page has none (`again`: a match open on a parent's Home).
 *
 * WHAT LIES OVER A PAGE (a menu, a sheet, a form's step, a screen opened inside a page) is a layer: `useBackCloses`.
 * Each puts on one more entry of the same place, and Back closes the last one opened. Closed any other way, its entry
 * is left lying, used again by the next layer or the next page, and stepped over by a Back that lands on it: taking it
 * off at once would race the tap that closed it. The scoring pad keeps its own (scorer/backStep.js, `padBack`), on
 * top of these; a Back among the pad's is none of this file's business.
 *
 * WHOSE STEPS THEY ARE: a word made up at sign-in, kept in this tab beside who he is. Signing out, another person
 * signing in, or another role goes back to the first entry and starts again there, so nothing of the last person's lies
 * behind the next; an entry of anybody else's that is reached all the same (the browser's Forward) shows the page he is on.
 */

/** @typedef {import("./backStack.js").Step} Step */
/** @typedef {{ page: string, section?: string | null, to?: string | null }} Goes */
const KEPT = "scrbrd:steps";
/** @type {Step | null} */ let cur = null;
/** The address of the place on screen. */ let path = "";
let first = "dashboard", ended = false;
/** Is a page one this person may still open? */ let mayOpen = (/** @type {string} */ _page, /** @type {boolean} */ _deep) => true;
/** What an address names for him to open, or null: the shell's own reading of it. */ let names = () => /** @type {Goes | null} */ (null);
/** How far down each place was, by where it lies. @type {Record<number, number>} */ let down = {};
/** @typedef {{ depth: number, close: () => void, name: string | null, again?: string, harmless: boolean, top: number }} Layer */
/** @type {Layer[]} */ const over = [];
/** @type {Set<() => void>} */ const hearers = new Set();
const tell = () => hearers.forEach((f) => f());
/** @param {() => void} f */
export const onSteps = (f) => { hearers.add(f); return () => { hearers.delete(f); }; };

const state = () => /** @type {Step | null} */ (window.history.state?.at ?? null);
const pad = () => /** @type {number} */ (window.history.state?.padBack ?? 0);
/** The address, less a notice's id, which that screen takes out of it itself (lib/notifications.js). */
const address = () => (window.location.pathname + window.location.search + window.location.hash).replace(/\?notice=[^&#]*/, "");
/** The rest of an address, less a notice's id: that is one notice's, not the next page's. */
const query = () => (window.location.search.includes("notice=") ? "" : window.location.search);
/** A page's own address: three have one, and the rest are the app's. @param {string} page */
const own = (page) => (/^(matches|me|platform)$/.test(page) ? `/app/${page}` : "/app") + query();
/** Where a move goes: the address it gives, with what the app's own carries along, or the page's. @param {string} page @param {string | null} to */
const goesTo = (page, to) => (to == null ? own(page) : to[0] === "#" ? own(page) + to : /[?#]/.test(to) ? to : to + query());
/** @param {Step} step @param {string} to @param {boolean} [replace] */
function put(step, to, replace = false) {
  if (replace) window.history.replaceState({ ...window.history.state, at: step }, "", to);
  else { window.history.pushState({ at: step }, "", to); }
  cur = step; path = address();
}
const kept = () => { try { return JSON.parse(sessionStorage.getItem(KEPT) ?? "null"); } catch { return null; } };
const keep = (/** @type {any} */ v) => { try { if (v) sessionStorage.setItem(KEPT, JSON.stringify(v)); else sessionStorage.removeItem(KEPT); } catch { /* nothing kept: a reload starts afresh */ } };
/** The screens that read the address (lib/route.js usePath). */
const moved = () => window.dispatchEvent(new Event("scrbrd:navigate"));

// ── While the browser is on its way ─────────────────────
// A go() answers a moment later, and a pad that closed takes its own entries off a moment later. What is asked
// meanwhile waits for it, in order.
/** @type {(() => void)[] | null} */ let queue = null;
/** Nothing answered: the pad's entries are not coming off, and what waits goes over them. */ let given = false;
const waiting = () => {
  if (!queue && pad() && !given) await_();
  return queue;
};
function await_() {
  queue = [];
  const mine = queue;
  setTimeout(() => { if (queue === mine) { given = true; undoing = false; arrived(); } }, 800);
}
function arrived() {
  const todo = queue ?? []; queue = null;
  for (let f = todo.shift(); f; f = todo.shift()) {
    f();
    if (queue) { /** @type {any} */ (queue).push(...todo); return; }
  }
  arm(); tell(); moved();
}

// ── The place on the page ───────────────────────────────
const box = () => { const m = document.getElementById("os-content"); return m && m.scrollHeight > m.clientHeight + 1 ? m : document.scrollingElement; };
let holding = 0, last = 0, seen = 0;
/** How far down the page on screen is, remembered with its place. */
export function rememberPlace() {
  if (!cur || pad()) return;
  // Under a menu or a sheet, or the screen inside the page that they lie over: that screen's list keeps its own.
  const inner = Math.min(cur.d, over.reduce((n, l) => n + (l.name ? l.depth : 0), 0));
  for (let i = cur.i - cur.d + inner; i <= cur.i; i++) down[i] = Math.round(box()?.scrollTop ?? 0);
}
/** While he is being put back, the browser does not follow what it was showing down a page that is changing. */
let held = /** @type {any} */ (null);
const hold = (/** @type {any} */ b) => { if (held?.style) held.style.overflowAnchor = ""; held = b; if (b?.style) b.style.overflowAnchor = "none"; };
const toTop = () => { holding++; hold(null); seen = 0; const b = box(); if (b) b.scrollTop = 0; };
/** Back where he was, once what the page reads has made it long enough; let go the moment anybody else moves it. */
export function backToPlace(to = cur ? down[cur.i] ?? 0 : 0) {
  const mine = ++holding, until = Date.now() + 8000;
  let set = -1, there = 0;
  const what = ["wheel", "touchstart", "pointerdown", "keydown"];
  const stop = () => { if (mine === holding) holding++; off(); };
  const off = () => { what.forEach((w) => removeEventListener(w, stop, true)); if (mine === last) hold(null); };
  const go = () => {
    const b = box();
    if (mine !== holding || !b || Date.now() > until) { off(); return; }
    if (b !== held) hold(b);
    const most = b.scrollHeight - b.clientHeight;
    if (set >= 0 && Math.abs(b.scrollTop - Math.min(set, most)) > 2) { off(); return; }
    if (Math.abs(b.scrollTop - Math.min(to, most)) > 1) b.scrollTop = Math.min(to, most);
    set = b.scrollTop;
    if (most >= to - 1 && ++there > 4) { off(); return; }
    setTimeout(go, 60);
  };
  what.forEach((w) => addEventListener(w, stop, true));
  last = mine;
  requestAnimationFrame(go);
}

// ── Words not sent ──────────────────────────────────────
/** What he typed in, and what it said before. @type {Map<any, string>} */ const typed = new Map();
let typedAt = 0, tappedAt = 0;
const isWords = (/** @type {any} */ e) => !!e?.matches?.("textarea,input") && !/^(checkbox|radio|range|file|search|password|button|submit|color)$/.test(e.type) && e.getAttribute("role") !== "combobox"
  && !e.closest(".scorer-shell") && !/search|find|filter/i.test(`${e.getAttribute("aria-label")} ${e.placeholder} ${e.labels?.[0]?.textContent}`);
/** Is there anything on the page, or in the sheet over it, that he wrote and did not send? */
function unsent() {
  const sheet = [...document.querySelectorAll('[role="dialog"]')].pop();
  for (const [e, was] of typed) {
    if (!e.isConnected) typed.delete(e);
    else if (e.value.trim() && e.value !== was && e.getClientRects().length && (!sheet || sheet.contains(e))) return true;
  }
  return false;
}
/** What he is asked before Back throws words away: the way on, or null. @type {(() => void) | null} */ let asking = null;
let sure = false, undoing = false;
export const leaveAsked = () => asking;
const ask = (/** @type {(() => void) | null} */ go) => { asking = go; tell(); };
export const keepWriting = () => ask(null);
export function leaveIt() { const go = asking; typed.clear(); sure = true; ask(null); go?.(); }

// ── Moving ──────────────────────────────────────────────
/**
 * The person moves on, to a page or (`to`) to an address on one. The page he is on is no step, except from one thing
 * open on it back to its list.
 * @param {string} page @param {string | null} [section] @param {string | null} [to]
 * @returns {boolean} false while nobody's steps are kept: the shell holds the page itself
 */
export function stepTo(page, section = null, to = null) {
  if (!cur) return false;
  if (waiting()) { queue?.push(() => { stepTo(page, section, to); }); return true; }
  const goes = goesTo(page, to), same = page === cur.page, deep = isDeep(goes);
  forgetReads();
  if (same && (goes === path || (!cur.deep && !deep))) {
    if (section !== cur.section || goes !== path) put({ ...cur, section }, goes, true);
    tell(); return true;
  }
  rememberPlace();
  // What lay over the page goes with it, and its entry is this step's.
  const lying = cur.d > 0, next = nextStep(cur, { page, section, deep }, lying ? cur.i : cur.i + 1);
  const top = !same || deep !== cur.deep;
  delete down[next.i];
  put(next, goes, lying);
  if (top) toTop();
  tell(); moved();
  return true;
}
/** The page changes and nobody moved. From the first screen that is an arrival: the first screen lies behind it. @param {string} page @param {string | null} [section] @param {string | null} [to] */
export function stepOver(page, section = null, to = null) {
  if (!cur) return false;
  if (waiting()) { queue?.push(() => { stepOver(page, section, to); }); return true; }
  const goes = goesTo(page, to), next = { page, section, deep: isDeep(goes) };
  if (page === cur.page && goes === path && section === cur.section) return true;
  forgetReads();
  if (page === first && cur.n > 0 && cur.by === first) { goBack(); return true; }
  if (cur.n === 0 && page !== first) put({ ...nextStep(cur, next), from: null }, goes);
  else put(otherStep(cur, next), goes, true);
  tell(); moved();
  return true;
}
/** The address of what is open follows it, in place: another boy, another ground, on the same screen. @param {string} to */
export function followAddress(to) {
  if (!cur) return;
  if (waiting()) { queue?.push(() => followAddress(to)); return; }
  put({ ...cur, deep: isDeep(to) }, goesTo(cur.page, to), true);
  tell(); moved();
}
/** One step back: what the header's button does, and the phone's. */
export const goBack = () => window.history.back();
const goTo = (/** @type {number} */ i) => { if (cur) window.history.go(i - cur.i - pad()); };
/** Out of the thing a page opened: to the list it was opened from, or by `other` where no list lies behind it. @param {() => void} other */
export const stepOut = (other) => { if (cur?.deep && cur.up != null) goTo(cur.up); else other(); };
/** The last other page, and the way back to it (lib/backStack.js CameFrom). */
export function cameFrom() {
  const f = cur?.from, name = f && pageName(f[0]);
  return f && name ? { from: { key: f[0], name }, back: () => goTo(f[1]) } : { from: null, back: null };
}
/** The place on screen. */
export const stepNow = () => cur;

/** What Back says now, or null where there is nowhere in the app to go back to. @returns {string | null} */
export function backSays() {
  if (!cur) return null;
  const on = over.findLast((l) => l.name);
  return on ? backWord(on.name) : cur.n > 0 ? backWord(pageName(cur.by)) : null;
}
export const useBackSays = () => useSyncExternalStore(onSteps, backSays, () => null);

// ── What lies over the page ─────────────────────────────
/** One entry for each thing that Back has to close, put on by the tap that opened it. */
function arm() {
  if (!cur || queue || pad()) return;
  const want = over.reduce((n, l) => n + l.depth, 0);
  const again = over.findLast((l) => l.again)?.again;
  while (cur.d < want) {
    /** @type {Step} */ const next = { ...cur, i: cur.i + 1, d: cur.d + 1, again };
    window.history.pushState({ ...window.history.state, at: next }, "");
    cur = next;
  }
}
/**
 * Back closes this first. `name`: a screen of its own inside the page, and the word for what closing it goes back to
 * ("Matches"); the header's button is then its way back too, and the page is put back where it was. A menu or a sheet
 * has none.
 * @param {boolean | number} open  how many times Back has something to do here: 0 for nothing open, a form's step
 * @param {(() => void) | null | undefined} close  one step back; what refuses to close stays, and Back does nothing
 * @param {{ name?: string | null, again?: string | null, harmless?: boolean }} [o]
 *   `again`: what is open, for the page to open it again when he comes back to it, by ids alone (`openAgain`);
 *   `harmless`: closing it throws no words away
 */
export function useBackCloses(open, close, { name = null, again = null, harmless = false } = {}) {
  const depth = Number(open), layer = useRef(/** @type {Layer} */ ({ depth: 0, close: () => {}, name: null, harmless: false, top: 0 })).current;
  useEffect(() => { layer.close = () => close?.(); });
  useEffect(() => {
    const at = over.indexOf(layer);
    layer.depth = depth; layer.name = name; layer.harmless = harmless; layer.again = again ?? undefined;
    if (depth && at < 0) {
      over.push(layer);
      // Opened again on the way back to it: the place he left in it is being found already.
      const back = !!again && cur?.again === again;
      if (name) { layer.top = back && cur ? down[cur.i - cur.d] ?? 0 : seen; if (!back) { if (cur) down[cur.i - cur.d] = seen; toTop(); } }
    } else if (!depth && at >= 0) {
      over.splice(at, 1);
      if (name) backToPlace(layer.top);
      if (cur?.again && !pad() && !queue) put({ ...cur, again: undefined }, path, true);
    }
    arm(); tell();
  }, [layer, depth, name, again, harmless]);
  useEffect(() => () => { const at = over.indexOf(layer); layer.depth = 0; if (at >= 0) { over.splice(at, 1); tell(); } }, [layer]);
}

/** What was open on this page when he left it, if he has come back to it. @returns {string | null} */
export const openAgain = () => cur?.again ?? null;

// ── The browser's own Back and Forward ──────────────────
function popped(/** @type {PopStateEvent} */ e) {
  given = false;
  if (undoing) { undoing = false; e.stopImmediatePropagation(); arrived(); return; }
  if (queue) { arrived(); return; }
  const to = state();
  // Signed out: nobody's page is behind the sign-in page, nor ahead of it.
  if (!cur) { if (ended && to) window.history.replaceState(null, "", "/app"); return; }
  // An address put in the bar by something other than the app, that names a page he may open: he goes there.
  if (!to && window.location.pathname !== path.replace(/[?#].*/, "")) {
    const n = names();
    if (n) { rememberPlace(); forgetReads(); put(nextStep(cur, { page: n.page, deep: isDeep(address()) }), address(), true); toTop(); tell(); return; }
  }
  // Not a step of his: a "Skip to content" jump, or somebody else's page. It is the page he is on.
  if (!to || to.s !== cur.s) { put({ ...cur, i: cur.i + 1, d: cur.d + 1 }, to ? path : address(), true); return; }
  const words = !sure && !asking && (to.n < cur.n || (to.n === cur.n && to.d < cur.d)) && unsent();
  const undo = () => { undoing = true; await_(); e.stopImmediatePropagation(); if (cur) window.history.go(cur.i - to.i); };
  if (to.n === cur.n) {
    const less = to.d < cur.d, top = over.at(-1);
    if (less && top && words && !top.harmless) { undo(); ask(() => { sure = false; top.close(); }); return; }
    sure = false;
    // What is on screen is what `cur` says, whatever the entry under a layer was left saying.
    put({ ...cur, i: to.i, d: to.d, again: to.again }, path, true);
    if (!less || pad()) return;
    if (!top) { goBack(); return; }
    top.close();
    setTimeout(arm, 0);
    return;
  }
  const back = to.n < cur.n;
  if (words) { undo(); ask(() => goTo(to.i)); return; }
  sure = false;
  const may = mayOpen(to.page, to.deep);
  if (!may && back && to.n > 0) { e.stopImmediatePropagation(); goBack(); return; }
  rememberPlace(); forgetReads();
  if (may) { cur = to; path = address(); } else put(otherStep(to, { page: first }), own(first), true);
  tell();
  backToPlace();
  // A layer that stays open over the page he is back on still has something for Back to do.
  setTimeout(arm, 0);
}
/** An address the page gave itself (lib/route.js navigate): a tab of a match, a match from its list, a post. */
function addressed() {
  if (!cur || queue || address() === path) return;
  const deep = isDeep(address());
  if (state()) { put({ ...cur, deep }, address(), true); tell(); return; }
  const next = nextStep(cur, { page: cur.page, section: cur.section, deep }), top = deep !== cur.deep;
  rememberPlace();
  delete down[next.i];
  put(next, address(), true);
  if (top) toTop();
  tell();
}
if (typeof window !== "undefined") {
  window.addEventListener("popstate", popped);
  window.addEventListener("scrbrd:navigate", addressed);
  window.addEventListener("scroll", () => { seen = box()?.scrollTop ?? 0; }, { capture: true, passive: true });
  window.addEventListener("pagehide", () => { rememberPlace(); const k = cur && kept(); if (k) keep({ ...k, down }); });
  document.addEventListener("focusin", (e) => { const f = /** @type {any} */ (e.target); if (isWords(f) && !typed.has(f)) typed.set(f, f.value); }, true);
  document.addEventListener("input", (e) => { const f = /** @type {any} */ (e.target); typedAt = Date.now(); if (isWords(f) && !typed.has(f)) typed.set(f, ""); }, true);
  for (const w of ["click", "submit"]) document.addEventListener(w, () => { tappedAt = Date.now(); }, true);
  // Something he pressed was saved (lib/api.js): what he wrote is sent.
  window.addEventListener("scrbrd:saved", () => { if (tappedAt >= typedAt) typed.clear(); });
}

// ── Whose steps ─────────────────────────────────────────
/** @param {(page: string, deep: boolean) => boolean} f */
export const pagesOpen = (f) => { mayOpen = f; };
/** @param {() => Goes | null} f */
export const addressesName = (f) => { names = f; };

/**
 * Somebody is in the app. His steps are carried on where this tab still holds them (a reload), and otherwise begin at
 * his first screen, with the page he arrived at one step on from it, so that Back never leaves the app from there.
 * @param {{ who: string, key: string, first: string, page: string, section?: string | null, arrive?: Goes | null, asked?: boolean, resumed?: boolean }} p
 *   `key`: who, and as what (his roles, the one shown); `page`: where the shell puts him; `arrive`: what an address
 *   names, for him to open; `asked`: he asked for it himself just now; `resumed`: a reload, not a sign-in
 */
export function beginSteps(p) {
  if (cur) return;
  if (waiting()) { queue?.push(() => beginSteps(p)); return; }
  const { who, key, first: home, page, section = null, arrive = null, asked = false, resumed = false } = p;
  const was = kept(), at = state(), his = !!at && was?.s === at.s && was.who === who;
  window.history.scrollRestoration = "manual";
  first = home; ended = false;
  // The same person, as the same roles, on the page he was at: everything behind it is still his, whether he signed in
  // again or never had to.
  if (his && was.key === key && !asked && (resumed || (arrive ? arrive.page === at.page && goesTo(at.page, arrive.to ?? null) === address() : page === at.page && !section))) {
    down = was.down ?? {}; first = was.first ?? home; cur = at; path = address();
    backToPlace(); tell();
    return;
  }
  // An address is honoured where nobody left it here, or where he did himself.
  const goes = arrive && (asked || !at || his) ? arrive : page !== home || section ? { page, section } : null;
  const s = Math.random().toString(36).slice(2), rest = query();
  keep({ who, key, s, first: home }); down = {};
  rewind(() => {
    const to = goes?.to ?? null, base = firstStep(home, s), deep = !!to && isDeep(to);
    window.history.replaceState(null, "", address());
    if (goes && goes.page === home && !deep) { put({ ...base, section: goes.section ?? null }, goesTo(home, to), true); return; }
    put(base, own(home).replace(/\?.*/, "") + rest, true);
    if (goes) put({ ...nextStep(base, { page: goes.page, section: goes.section, deep }), from: null }, goesTo(goes.page, to));
  });
}
/** To the first entry of what is here, then `lay`. @param {() => void} lay */
function rewind(lay) {
  if (waiting()) { queue?.push(() => rewind(lay)); return; }
  const back = (state()?.i ?? 0) + pad();
  if (!back) { lay(); tell(); moved(); return; }
  await_();
  queue?.push(lay);
  window.history.go(-back);
}
/** The steps are nobody's until they begin again: a new sign-in, another role. The entries stay until then. */
export function forgetSteps() { cur = null; typed.clear(); asking = null; tell(); }
/** Signed out: nothing of his is behind the sign-in page, or in the address. */
export function endSteps() {
  if (!cur && !state()) return;
  forgetSteps(); keep(null); down = {}; ended = true;
  rewind(() => window.history.replaceState(null, "", "/app"));
}
