/**
 * The phone's Back, on the scorer's screens: it closes the sheet that is open,
 * then goes back a step of the ball being asked about, then leaves the pad as
 * the key in its title bar does. It records nothing and loses nothing.
 *
 * What Back would take back is a list of layers here, one listener for all of
 * them. The browser's history carries as many entries as there are layers
 * (`padBack`, how deep), put on as each opens, by the tap that opened it:
 * Chrome skips an entry a page adds with no tap, so putting one back after
 * each Back would leave on the second. Entries that a scored ball has left
 * over stay until they are wanted again (taking them off is slow, and a quick
 * scorer is already on the next ball), and come off when the pad closes.
 *
 * A layer Back cannot close (a sheet with no way out) stays, and its entry goes
 * back on. If the browser will not hold it, Back leaves: never a trap.
 */
import { useEffect, useRef } from "react";

/** @typedef {{ rank: number, depth: number, back: () => void }} Layer */
/** @type {Layer[]} */
const layers = [];
/** How deep the entry on screen is. */
const here = () => /** @type {number} */ (history.state?.padBack ?? 0);
let was = 0, tidying = false, listening = false;

const wanted = () => layers.reduce((n, l) => n + l.depth, 0);
const arm = () => {
  const want = wanted();
  for (let n = here() + 1; n <= want; n++) history.pushState({ ...history.state, padBack: n }, "");
  was = here();
};
/** Nothing is open: the entries left over come off, so Back is the page's own again. */
const tidy = () => {
  if (tidying || wanted() > 0 || here() === 0) return;
  tidying = true;
  history.go(-here());
};
const popped = () => {
  const from = was; was = here();
  if (tidying) { tidying = false; arm(); return; }
  if (was < from && layers.length) {
    const top = layers.reduce((a, b) => (b.depth > 0 && (a.depth === 0 || b.rank >= a.rank) ? b : a));
    if (top.depth > 0) top.back();
  }
  // Once what it closed is off the screen.
  setTimeout(() => { arm(); tidy(); }, 0);
};

/** What closes first: a sheet or the menu, then the ball's steps, then the pad. */
export const BACK = { PAD: 0, BALL: 1, SHEET: 2 };

/**
 * @param {number} rank  one of BACK
 * @param {number} depth  how many times Back has something to do here; 0 for nothing open
 * @param {(() => void) | null | undefined} back  one step back. None: Back does nothing, and what is open stays
 */
export function useBack(rank, depth, back) {
  const layer = useRef(/** @type {Layer} */ ({ rank, depth: 0, back: () => {} })).current;
  useEffect(() => { layer.back = () => back?.(); });
  useEffect(() => {
    if (!listening) { listening = true; was = here(); addEventListener("popstate", popped); }
    layers.push(layer);
    return () => { layers.splice(layers.indexOf(layer), 1); setTimeout(tidy, 0); };
  }, [layer]);
  useEffect(() => {
    layer.depth = depth;
    if (depth > 0) arm(); else setTimeout(tidy, 0);
    return () => { layer.depth = 0; };
  }, [layer, depth]);
}
