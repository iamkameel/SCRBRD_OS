import { createElement, lazy, useEffect, useState } from "react";
import { T } from "../design/tokens.js";

/**
 * React's lazy(), for a phone on a weak signal.
 *
 * lazy() keeps a failure for good: code that did not arrive once, because the
 * signal dropped for a second, could not be asked for again until the whole
 * app was opened afresh, and "Try again" on the card did nothing. The scoring
 * pad stands under no error boundary (ui/ErrorBoundary.jsx says why), so there
 * the whole screen went.
 *
 * Here it is asked for once more by itself; still nothing, and a card stands
 * in its place whose Try again asks afresh. Leaving the page asks afresh too.
 * After a release an old page's code may be gone from the server, and no asking
 * brings it: from the second time, the card offers to open the app again.
 *
 * @param {() => Promise<{ default: any }>} load
 * @param {{ wait?: number }} [o]  how long before it asks again by itself, in ms
 * @returns {any}
 */
export function lazyAgain(load, { wait = 1000 } = {}) {
  let misses = 0;
  const get = () => load().catch(() => new Promise((r) => { setTimeout(r, wait); }).then(load))
    .then((m) => { misses = 0; return m; }, (/** @type {any} */ e) => {
      misses++;
      console.error(`[lazy] not arrived: ${String(e?.message ?? e).slice(0, 200)}`);
      return { default: NotHere };
    });
  let Now = lazy(get);
  const afresh = () => { Now = lazy(get); };
  /** @type {() => void} */ let redraw = () => {};
  function NotHere() {
    useEffect(() => afresh, []);
    return <NotArrived often={misses > 1} onAgain={() => { afresh(); redraw(); }}/>;
  }
  return function Again(/** @type {any} */ props) {
    const [, tick] = useState(0);
    useEffect(() => { redraw = () => tick((n) => n + 1); });
    return createElement(Now, props);
  };
}

/** @param {{ often: boolean, onAgain: () => void }} p */
export function NotArrived({ often, onAgain }) {
  const button = /** @type {const} */ ({ minHeight: "44px", padding: `0 ${T.space.lg}`, borderRadius: T.radius.pill, cursor: "pointer", background: "transparent",
    border: `1px solid ${T.line.strong}`, color: T.content.primary, fontFamily: T.type.body, fontSize: "14px", fontWeight: 600 });
  return (
    <div role="alert" data-testid="not-arrived" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: T.space.md, flexWrap: "wrap",
      padding: `${T.space.md} ${T.space.lg}`, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.lg, background: T.surface.raised }}>
      <p style={{ ...T.role.body, color: T.content.secondary, margin: 0, minWidth: 0 }}>This didn't load. Check your signal, then try again.</p>
      <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
        <button type="button" data-testid="not-arrived-again" className="pressBtn os-state" style={button} onClick={onAgain}>Try again</button>
        {often && <button type="button" data-testid="not-arrived-open" className="pressBtn os-state" style={button} onClick={() => window.location.reload()}>Open the app again</button>}
      </div>
    </div>
  );
}
