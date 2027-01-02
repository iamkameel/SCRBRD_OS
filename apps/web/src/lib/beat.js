/**
 * A PAGE LEFT OPEN CATCHES UP (the practice match day, 2 Jan 2027: a parent's
 * Home said "in 26 min" from before the match until after it ended).
 *
 * One clock for the whole app: each listener is called about once a minute
 * while the page is showing, and when the phone comes back to it. Nothing is
 * called while the page is hidden. A listener re-reads quietly: what is drawn
 * stays until the new answer comes, and a read that fails leaves it.
 */
export const BEAT_MS = 60_000;
/** Back after less than this, and nothing is read again. */
const AWAY_MS = 20_000;

/** @type {Set<() => void>} */
const listeners = new Set();
/** @type {ReturnType<typeof setInterval> | null} */
let timer = null;
let last = 0;

function beat() { last = Date.now(); for (const f of [...listeners]) f(); }
function tick() { if (!document.hidden) beat(); }
function back() { if (!document.hidden && Date.now() - last >= AWAY_MS) beat(); }

/** @param {() => void} f  @returns {() => void}  to stop */
export function onBeat(f) {
  listeners.add(f);
  if (!timer) {
    last = Date.now();
    timer = setInterval(tick, BEAT_MS);
    document.addEventListener("visibilitychange", back);
  }
  return () => {
    listeners.delete(f);
    if (listeners.size || !timer) return;
    clearInterval(timer); timer = null;
    document.removeEventListener("visibilitychange", back);
  };
}
