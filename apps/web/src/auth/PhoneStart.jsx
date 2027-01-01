import { useEffect, useRef, useState } from "react";
import { GLOBAL_CSS, T } from "../design/tokens.js";
import { useTheme } from "../design/theme.js";
import { api } from "../lib/api.js";
import { deviceId } from "../lib/device.js";
import { signInWithToken } from "../lib/session.js";
import { keyKept, pinPhone } from "../lib/standing.js";
import { CANT_KEEP, CODE_ENDED, HERE_ALREADY, SOMEBODY_HERE, codeIn, startOver, startWords } from "../lib/boysPhone.js";
import { mainPill, quietPill } from "./ParentCode.jsx";
import { NIGHT_LIME, NightTop, nightHead } from "./NightTop.jsx";

// ══════════════════════════════════════════════════════
//  AFTER THE CAMERA  (/phone#<code>; db/264, BOY_NO_EMAIL.md H1)
//
//  His parent held a code up and his phone's camera opened it. One question,
//  one button: "Set up SCRBRD on this phone for Sipho?" It names him by his
//  first name and says nothing else. Start makes the phone's own key, and the
//  account it signs in to; from then on the app opens as anybody's does.
//
//  A page of its own, drawn in place of the app (main.jsx): nobody else's
//  screens are behind it, and a phone somebody with an email is signed in on
//  is left as it was. One that opens his brother's page takes his as well
//  (db/267), and from then on it asks "Who are you?".
// ══════════════════════════════════════════════════════

const words = (size = 16) => ({ margin: 0, fontFamily: "'DM Sans',sans-serif", fontSize: `${size}px`, lineHeight: 1.5, color: T.content.primary });

/** The keys of the boys this phone opens. */
const holds = async () => (await (await import("../lib/deviceKey.js")).boys()).map((b) => b.key);

export function PhoneStart() {
  useTheme();
  const [code] = useState(() => codeIn(window.location.hash));
  /** @type {[{ name?: string, no?: string, again?: boolean } | null, Function]} */
  const [read, setRead] = useState(/** @type {any} */ (code ? null : { no: CODE_ENDED }));
  const [asked, setAsked] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  // The server's answer, kept: a code works once, so a signal lost straight after it is not the end of it.
  const got = useRef(/** @type {any} */ (null));
  const head = useRef(/** @type {HTMLHeadingElement | null} */ (null));

  useEffect(() => {
    document.title = "SCRBRD: set up this phone";
    if (!code) return undefined;
    let off = false;
    (async () => {
      if (keyKept() && !pinPhone()) return { no: SOMEBODY_HERE };
      return api("/api/auth/phone/look", { method: "POST", body: { code, holds: await holds() } });
    })().then((r) => { if (!off) setRead(r); }, (e) => { if (!off) setRead({ no: startWords(e), again: !startOver(e) }); });
    return () => { off = true; };
  }, [code, asked]);
  useEffect(() => { if (read) head.current?.focus({ preventScroll: true }); }, [read]);

  const start = async () => {
    if (busy) return;
    setBusy(true); setProblem("");
    try {
      if (!got.current) {
        const key = await import("../lib/deviceKey.js");
        const made = await key.canKeep() ? await key.newKey() : null;
        if (!made) { setProblem(CANT_KEEP); setBusy(false); return; }
        got.current = { made, r: await api("/api/auth/phone/start", { method: "POST", body: { code, deviceId: deviceId(), holds: await holds(), stay: { jwk: made.jwk } } }) };
      }
      const { made, r } = got.current, { hold, letGo } = await import("../lib/deviceKey.js");
      // His own, from before: this is a fresh start.
      for (const k of r.gone ?? []) await letGo(k);
      // Another phone of his (db/265) is given its key and no sign-in: the app opens on the two words his parent reads off it.
      if (r.token) await signInWithToken(r.token, r.stay, { ...made, keep: true, pin: true, first: read?.name });
      else await hold({ key: r.stay.key, privateKey: made.privateKey, kept: true, pin: true, first: read?.name });
      // The app from its beginning, on the key this phone now holds.
      window.location.replace("/app");
    } catch (e) {
      if (!got.current && startOver(e)) setRead({ no: startWords(e) }); else setProblem(startWords(e));
      setBusy(false);
    }
  };

  return (
    <main data-testid="phone-start" data-state={read ? (read.no ? "no" : "ready") : "reading"} style={{ minHeight: "100dvh", boxSizing: "border-box", background: T.surface.canvas }}>
      <style>{GLOBAL_CSS}</style>
      <NightTop width={420}>
        <h1 ref={head} tabIndex={-1} data-testid="phone-start-title" style={{ ...nightHead, outline: "none", boxShadow: "none" }}>
          {read === null ? <span role="status">Opening the code…</span>
            : read.no ? "This phone is not set up"
            : <>Set up SCRBRD on this phone for <span style={{ color: NIGHT_LIME }}>{read.name}?</span></>}
        </h1>
      </NightTop>
      <div style={{ maxWidth: "420px", margin: "0 auto", padding: "20px 16px 32px", boxSizing: "border-box", display: "grid", gap: "14px" }}>
        {read?.no && <p role="alert" data-testid="phone-start-no" style={words()}>{read.no}</p>}
        {read?.no && read.again && <button type="button" className="pressBtn" data-testid="phone-start-again" onClick={() => { setRead(null); setAsked((n) => n + 1); }} style={mainPill()}>Try again</button>}
        {read && !read.no && <button type="button" className="pressBtn" data-testid="phone-start-go" disabled={busy} onClick={start} style={{ ...mainPill(), cursor: busy ? "wait" : "pointer" }}>{busy ? "Setting up…" : "Start"}</button>}
        {(read?.no === SOMEBODY_HERE || read?.no === HERE_ALREADY) && <button type="button" className="pressBtn" data-testid="phone-start-leave" onClick={() => window.location.replace("/app")} style={quietPill()}>Open SCRBRD</button>}
        {problem && <p role="alert" data-testid="phone-start-problem" style={words()}>{problem}</p>}
      </div>
    </main>
  );
}
export default PhoneStart;
