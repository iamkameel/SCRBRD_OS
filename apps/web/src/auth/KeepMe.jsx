import { useEffect, useState } from "react";
import { T } from "../design/tokens.js";
import { stayOffered } from "../lib/session.js";

/** A phone is one person's; a tablet in a pavilion and a computer in an office are shared. */
const onPhone = () => { try { return matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 600; } catch { return false; } };

/**
 * The one choice at sign-in (Kameel, 24 Dec 2026): ticked on a phone, not on a
 * tablet or a computer. Drawn only where staying signed in is on (db/220), and
 * nobody is kept who was not shown it.
 * @param {{ keep: boolean, onKeep: (keep: boolean) => void }} p
 */
export function KeepMe({ keep, onKeep }) {
  const [offered, setOffered] = useState(false);
  useEffect(() => {
    let off = false;
    stayOffered().then((on) => { if (!off && on) { setOffered(true); onKeep(onPhone()); } }, () => {});
    return () => { off = true; };
  }, [onKeep]);
  return offered && (
    <label style={{ display: "flex", alignItems: "center", gap: "12px", minHeight: "44px", marginBottom: "16px", cursor: "pointer", fontFamily: "'DM Sans',sans-serif", fontSize: "14px", lineHeight: 1.45, color: T.content.primary }}>
      <input type="checkbox" checked={keep} onChange={(e) => onKeep(e.target.checked)} data-testid="keep-me" style={{ width: "22px", height: "22px", flexShrink: 0, margin: 0, accentColor: T.brand.accentText }}/>
      <span>This is my own device. Keep me signed in.</span>
    </label>
  );
}
