/**
 * One small read shared by every card on the page that shows it: asked once, again every minute while something shows
 * it, and at once when a phone comes out of a pocket (its timers slept with it). A read that fails leaves the last
 * answer standing, and one person's answer is never shown to the next who signs in.
 */
import { useSyncExternalStore } from "react";
import { signedIn } from "./api.js";
import { profile } from "./session.js";
import { readOnce } from "./live.js";

const EVERY_MS = 60000;
const who = () => (signedIn() ? profile()?.user?.id ?? null : null);
const NONE = Object.freeze([]);

/** @template T @param {string} resource @returns {{ refresh: () => Promise<void>, use: () => T[] }} */
export function sharedRead(resource) {
  /** @type {{who: string | null, rows: any[], at: number}} */
  let held = { who: null, rows: [], at: 0 };
  const listeners = new Set();
  let timer = /** @type {any} */ (null);
  let running = /** @type {Promise<void> | null} */ (null);

  /** Read again now: after something was said or decided. With nothing on the page showing it, the next that does reads it. @returns {Promise<void>} */
  function refresh() {
    if (!listeners.size) { held = { ...held, at: 0 }; return Promise.resolve(); }
    running ??= (async () => {
      const me = who();
      if (!me) return;
      const r = await readOnce(resource, "", { fresh: true });
      if (who() !== me || (r.error && held.who === me)) return;
      held = { who: me, rows: r.error ? [] : /** @type {any[]} */ (r.rows), at: Date.now() };
      for (const f of [...listeners]) f();
    })().finally(() => { running = null; });
    return running;
  }
  const woken = () => { if (!document.hidden) refresh(); };
  function subscribe(/** @type {() => void} */ f) {
    listeners.add(f);
    if (held.who !== who() || Date.now() - held.at > 5000) refresh();
    if (!timer) { timer = setInterval(refresh, EVERY_MS); document.addEventListener("visibilitychange", woken); }
    return () => { listeners.delete(f); if (!listeners.size) { clearInterval(timer); timer = null; document.removeEventListener("visibilitychange", woken); } };
  }
  const use = () => { const h = useSyncExternalStore(subscribe, () => held); return h.who && h.who === who() ? h.rows : /** @type {any[]} */ (/** @type {unknown} */ (NONE)); };
  return { refresh, use };
}
