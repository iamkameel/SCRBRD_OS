import { useEffect, useState } from "react";
import { api } from "../lib/api.js";
import { leftWords, onStep, passedUntil, stepShut } from "../lib/secondStep.js";
import { Icon } from "./iconCore.jsx";

/**
 * "Lock now", in the account menu and the rail while the second sign-in step
 * is passed, and nothing at all otherwise. The time left is said in words when
 * the menu is drawn, and does not tick.
 * @param {{ style: import("react").CSSProperties, menu?: boolean, short?: boolean, onDone?: () => void }} p
 */
export function LockNow({ style, menu = false, short = false, onDone = () => {} }) {
  const [until, setUntil] = useState(passedUntil);
  const [failed, setFailed] = useState(false);
  useEffect(() => onStep(() => setUntil(passedUntil())), []);
  if (!until) return null;
  const words = failed ? "It could not be locked. Try again." : leftWords(until);
  const lock = async () => {
    setFailed(false);
    try { await api("/api/second-step/lock", { method: "POST", body: {} }); } catch { setFailed(true); return; }
    onDone();
    stepShut("locked");
  };
  return (
    <button type="button" {...(menu ? { role: "menuitem", tabIndex: -1 } : {})} onClick={lock} className="pressBtn os-state" data-testid="lock-now"
      aria-label={`Lock now, ${words}`} style={style}>
      <span aria-hidden="true" style={{ display: "flex", flexShrink: 0 }}><Icon name="lock"/></span>
      {!short && <span style={{ minWidth: 0 }} role={failed ? "alert" : undefined}>Lock now <span style={{ display: "block", fontSize: "12px" }}>{words}</span></span>}
    </button>
  );
}
