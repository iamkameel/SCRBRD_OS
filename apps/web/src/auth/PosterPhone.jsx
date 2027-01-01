import { useEffect, useId, useRef, useState } from "react";
import { T } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { deviceId } from "../lib/device.js";
import { dropToken } from "../lib/invites.js";
import { signInWithToken } from "../lib/session.js";
import { boysHere, firstOf } from "../lib/boysHere.js";
import { keyKept, pinPhone } from "../lib/standing.js";
import { CANT_KEEP, HERE_ALREADY, SOMEBODY_HERE, posterWords } from "../lib/boysPhone.js";
import { mainPill, quietPill } from "./ParentCode.jsx";
import { NIGHT_LIME, NightTop, nightHead } from "./NightTop.jsx";

// ══════════════════════════════════════════════════════
//  "NO EMAIL ADDRESS?"  (the side's poster, on its day; db/265, BOY_NO_EMAIL.md H1)
//
//  He says who he is, as a boy with a Google account does at the same poster:
//  his name and the day he was born. Start makes this phone's own key and the
//  account it signs in to, and the app opens on his two words. The answer is the
//  same whoever he says he is; the school and his parent say whether it is him.
//  His parent chooses the PIN with him, on her own phone.
// ══════════════════════════════════════════════════════

const words = (size = 16) => ({ margin: 0, fontFamily: "'DM Sans',sans-serif", fontSize: `${size}px`, lineHeight: 1.5, color: T.content.primary });
const field = () => ({ width: "100%", minHeight: "48px", boxSizing: "border-box", padding: "10px 12px", borderRadius: "10px", background: T.fill.field, border: `1px solid ${T.line.normal}`,
  color: T.content.primary, fontFamily: "'DM Sans',sans-serif", fontSize: "16px" });

/** @param {{ token: string, schoolName: string, teamCode: string, onBack: () => void }} p */
export function PosterPhone({ token, schoolName, teamCode, onBack }) {
  const [name, setName] = useState(""), [born, setBorn] = useState("");
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const got = useRef(/** @type {any} */ (null));   // the server's answer, kept: a signal lost straight after it does not make a second account
  const head = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  const id = useId();
  useEffect(() => { document.title = "SCRBRD: set up this phone"; head.current?.focus({ preventScroll: true }); }, []);
  const ready = name.trim().length > 1 && !!born;
  const start = async (/** @type {any} */ e) => {
    e.preventDefault();
    if (busy || !ready) return;
    if (!got.current && keyKept() && !pinPhone()) { setProblem(SOMEBODY_HERE); return; }
    if (!got.current && boysHere().some((b) => b.first.toLowerCase() === firstOf(name).toLowerCase())) { setProblem(HERE_ALREADY); return; }
    setBusy(true); setProblem("");
    try {
      if (!got.current) {
        const key = await import("../lib/deviceKey.js");
        const made = await key.canKeep() ? await key.newKey() : null;
        if (!made) { setProblem(CANT_KEEP); setBusy(false); return; }
        await key.boys();
        got.current = { made, r: await api("/api/auth/phone/poster", { method: "POST", body: { token, name: name.trim(), born, deviceId: deviceId(), stay: { jwk: made.jwk } } }) };
      }
      const { made, r } = got.current;
      await signInWithToken(r.token, r.stay, { ...made, keep: true, pin: true, first: firstOf(name) });
      dropToken();
      window.location.replace("/app");
    } catch (x) { setProblem(posterWords(x)); setBusy(false); }
  };
  return (
    <main data-testid="poster-phone" style={{ minHeight: "100dvh", boxSizing: "border-box", background: T.surface.canvas }}>
      <NightTop width={420}>
        <h1 ref={head} tabIndex={-1} data-testid="poster-phone-title" style={{ ...nightHead, outline: "none", boxShadow: "none" }}>Who <span style={{ color: NIGHT_LIME }}>are you?</span></h1>
      </NightTop>
      <form onSubmit={start} style={{ maxWidth: "420px", margin: "0 auto", padding: "20px 16px 32px", boxSizing: "border-box", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "16px" }}>
        <p style={{ ...words(15), color: T.content.secondary, overflowWrap: "anywhere" }}>{schoolName}, {teamCode}. This phone and a PIN will open your own page. You need no email address.</p>
        <label htmlFor={`${id}-n`} style={{ ...words(15), fontWeight: 600, display: "grid", gap: "6px" }}>Your first name and surname
          <input id={`${id}-n`} value={name} maxLength={80} autoComplete="name" data-testid="poster-phone-name" onChange={(e) => { setName(e.target.value); setProblem(""); }} style={field()}/></label>
        <label htmlFor={`${id}-b`} style={{ ...words(15), fontWeight: 600, display: "grid", gap: "6px" }}>Your date of birth
          <input id={`${id}-b`} type="date" value={born} autoComplete="off" data-testid="poster-phone-born" onChange={(e) => { setBorn(e.target.value); setProblem(""); }} style={field()}/>
          <span style={{ ...words(14), fontWeight: 400, color: T.content.secondary }}>It is checked against the school's own list and not kept.</span></label>
        <button type="submit" className="pressBtn" data-testid="poster-phone-go" disabled={busy || !ready} style={{ ...mainPill(), ...(busy || !ready ? { opacity: 0.55, cursor: "default" } : null) }}>{busy ? "Setting up…" : "Start"}</button>
        {problem && <p role="alert" data-testid="poster-phone-problem" style={{ ...words(), fontWeight: 600 }}>{problem}</p>}
        <button type="button" className="pressBtn" data-testid="poster-phone-back" onClick={onBack} style={quietPill()}>Back</button>
      </form>
    </main>
  );
}
export default PosterPhone;
