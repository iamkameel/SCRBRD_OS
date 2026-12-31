import { useCallback, useEffect, useRef, useState } from "react";
import { T } from "../design/tokens.js";
import { resumeHere } from "../lib/session.js";
import { pinWords } from "../lib/boysPhone.js";
import { PinBoxes } from "../ui/pinBoxes.jsx";
import { quietPill } from "./ParentCode.jsx";
import { NIGHT_LIME, NightTop, nightHead } from "./NightTop.jsx";

// ══════════════════════════════════════════════════════
//  "YOUR PIN?"  (db/264, BOY_NO_EMAIL.md H4)
//
//  What the phone of a boy with no email shows where the sign-in page would
//  stand, or his own screens. Four boxes and no button: the fourth digit sends
//  it. It names nobody, because whoever holds the phone reads it. The server
//  counts and compares; this only says what it was told. While his parent has
//  to do something (no PIN yet, or a locked one) it asks again by itself.
// ══════════════════════════════════════════════════════

/** @param {{ first: any, held?: any, onIn: (profile: any) => void, onGone: () => void }} p  `first`: why it was asked, as the server said it; `held`: a match this phone is scoring */
export default function PinScreen({ first, held = null, onIn, onGone }) {
  const [now, setNow] = useState(first);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef(/** @type {HTMLInputElement | null} */ (null));
  const w = pinWords(now);

  const ask = useCallback(async (/** @type {string | null} */ typed) => {
    /** @type {any} */ let r;
    try { r = await resumeHere(typed); }
    catch (/** @type {any} */ e) { r = { why: e?.status === 429 ? "rate_limited" : "no_answer" }; if (!typed) return; }
    if (r.profile) { onIn(r.profile); return; }
    // An account that is no more, or one the school has stopped: nothing here signs him in.
    if (r.how === "ended") { onGone(); return; }
    setNow(r);
  }, [onIn, onGone]);

  const type = async (/** @type {string} */ v) => {
    if (busy) return;
    setPin(v);
    if (now?.why === "pin_wrong" && v) setNow({ why: "pin_needed" });
    if (v.length < 4) return;
    setBusy(true);
    await ask(v);
    setPin(""); setBusy(false);
  };
  useEffect(() => { if (w.type && !busy) box.current?.focus({ preventScroll: true }); }, [w.type, busy]);
  useEffect(() => {
    if (w.type || w.gone) return undefined;
    const again = () => { if (document.visibilityState !== "hidden") void ask(null); };
    const every = setInterval(again, 15_000);
    document.addEventListener("visibilitychange", again); window.addEventListener("online", again);
    return () => { clearInterval(every); document.removeEventListener("visibilitychange", again); window.removeEventListener("online", again); };
  }, [w.type, w.gone, ask]);

  return (
    <main data-testid="pin-screen" data-why={now?.why} style={{ minHeight: "100dvh", boxSizing: "border-box", background: T.surface.canvas }}>
      <NightTop width={420}><h1 data-testid="pin-title" style={nightHead}>Your <span style={{ color: NIGHT_LIME }}>PIN?</span></h1></NightTop>
      <div style={{ maxWidth: "420px", margin: "0 auto", padding: "24px 16px 32px", boxSizing: "border-box", display: "grid", gap: "16px" }}>
        {held && <div>{held}</div>}
        {w.type && <PinBoxes value={pin} onChange={type} label="Your PIN, four digits" hideLabel disabled={busy} bad={now?.why === "pin_wrong"} says="pin-says" testid="pin-input" inputRef={box} size={72}/>}
        <p id="pin-says" role={w.says ? "alert" : undefined} data-testid="pin-says" style={{ margin: 0, minHeight: "24px", fontFamily: "'DM Sans',sans-serif", fontSize: "17px", lineHeight: 1.45, fontWeight: 600, color: T.content.primary }}>{w.says}</p>
        {w.gone && <button type="button" className="pressBtn" data-testid="pin-gone" onClick={onGone} style={quietPill()}>Go to the sign-in page</button>}
      </div>
    </main>
  );
}
