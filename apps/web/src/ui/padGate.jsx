import { useEffect, useState } from "react";
import { T } from "../design/tokens.js";
import { padWait } from "../lib/padOpens.js";
import { clockNow } from "../lib/serverClock.js";

/** Asked again at the opening itself, when the phone is looked at again, and every ten minutes (a clock put right). */
const LOOK_AGAIN = 10 * 60e3;

/** A fixture's pad, still shut: when it opens, in words; null once it is open, by itself. @param {any} match */
export function usePadWait(match) {
  const [, look] = useState(0);
  const w = padWait(match, clockNow());
  const at = w?.at ?? null;
  useEffect(() => {
    if (at == null) return undefined;
    /** @type {any} */ let t = null;
    const arm = () => { clearTimeout(t); t = setTimeout(again, Math.min(LOOK_AGAIN, Math.max(250, at - clockNow() + 250))); };
    const again = () => { look((n) => n + 1); arm(); };
    arm();
    document.addEventListener("visibilitychange", again);
    return () => { clearTimeout(t); document.removeEventListener("visibilitychange", again); };
  }, [at]);
  return w;
}

/**
 * A way into the pad, or, before it opens, when it does. The words stand where the button will and as tall as it, so
 * nothing moves when they change places.
 * @param {{ match: any, testid?: string, children: import("react").ReactNode }} p
 */
export function PadGate({ match, testid, children }) {
  const w = usePadWait(match);
  if (!w) return <>{children}</>;
  return (
    <p data-testid={testid ? `${testid}-opens` : "pad-opens"} data-opens={new Date(w.at).toISOString()}
      style={{ ...T.role.body, fontWeight: 600, color: T.content.secondary, margin: 0, minHeight: "44px", display: "inline-flex", alignItems: "center" }}>{w.words}</p>
  );
}
