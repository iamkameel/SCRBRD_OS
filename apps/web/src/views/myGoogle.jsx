import { useEffect, useRef, useState } from "react";
import { T } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { GOOGLE_FAILURE_WORDS, googleAvailable, googleIdToken } from "../lib/google.js";
import { GOOGLE_ADD, googleNo, googleStands } from "../lib/googleLater.js";
import { PinBoxes } from "../ui/pinBoxes.jsx";
import { mainPill, quietPill } from "../auth/ParentCode.jsx";

// ══════════════════════════════════════════════════════
//  ADD A GOOGLE SIGN-IN  (db/267, BOY_NO_EMAIL.md 1.6)
//
//  On his own page, on the phone he opened with his PIN: the PIN again, then
//  Google's own window. Under eighteen it waits for a parent's yes to the whole
//  address, and this says so before he does it and for as long as it waits.
// ══════════════════════════════════════════════════════

const line = () => ({ ...T.role.body, margin: 0, color: T.content.primary });

export default function MyGoogle() {
  const [g, setG] = useState(/** @type {{ google: any, grown: boolean } | null} */ (null)), [nonce, setNonce] = useState(0);
  const [open, setOpen] = useState(false), [pin, setPin] = useState(""), [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(/** @type {{ words: string, wrong?: boolean } | null} */ (null));
  const first = useRef(/** @type {HTMLInputElement | null} */ (null)), toggle = useRef(/** @type {HTMLButtonElement | null} */ (null));
  useEffect(() => {
    let off = false;
    api("/api/auth/phone/google").then((r) => { if (!off) setG({ google: r?.google ?? null, grown: r?.grown === true }); }, () => {});
    return () => { off = true; };
  }, [nonce]);
  useEffect(() => { if (open) first.current?.focus({ preventScroll: true }); }, [open]);
  if (!g || (!g.google && !googleAvailable())) return null;
  const close = () => { setOpen(false); setPin(""); toggle.current?.focus({ preventScroll: true }); };

  const add = async (/** @type {any} */ e) => {
    e.preventDefault();
    if (busy || pin.length < 4) return;
    setBusy(true); setSaid(null);
    // Google's window first: it opens only while his tap is fresh.
    const token = await googleIdToken();
    if (!token.ok) setSaid({ words: GOOGLE_FAILURE_WORDS[token.failure].split(", or use a code")[0].replace(/ Use a code from.*$/, "").replace(/([^.])$/, "$1.") });
    else try {
      const r = await api("/api/auth/phone/google", { method: "POST", body: { pin, idToken: token.idToken } });
      if (r.ok) { close(); setNonce((n) => n + 1); }
      // The fifth: his page is shut on every phone, this one too, and the screen that asks for his PIN says so.
      else if (r.reason === "pin_locked") { location.reload(); return; }
      else { setPin(""); setSaid({ words: googleNo(r), wrong: true }); first.current?.focus({ preventScroll: true }); }
    } catch (/** @type {any} */ x) { setSaid({ words: googleNo({ status: x?.status, reason: x?.code }) }); }
    setBusy(false);
  };
  const s = g.google ? googleStands(g.google) : null, ready = !busy && pin.length === 4;

  return (
    <div data-testid="my-google" data-stands={g.google ? (g.google.linked ? "linked" : "waits") : "none"} style={{ marginTop: T.space.md, display: "grid", gap: T.space.md, minWidth: 0 }}>
      {s && <div role="status" style={{ display: "grid", gap: "4px", minWidth: 0 }}>
        <p data-testid="my-google-title" style={{ ...line(), fontWeight: 600 }}>{s.title}</p>
        <p data-testid="my-google-address" style={{ ...line(), overflowWrap: "anywhere" }}>{g.google.address}</p>
        <p style={{ ...line(), color: T.content.secondary }}>{s.line}</p>
      </div>}
      {!g.google?.linked && googleAvailable() && <button ref={toggle} type="button" className="pressBtn" data-testid="my-google-add" aria-expanded={open} disabled={busy} onClick={() => { setSaid(null); if (open) close(); else setOpen(true); }} style={quietPill()}>{open ? "Not now" : s ? "Add a different one" : "Add a Google sign-in"}</button>}
      {open && (
        <form onSubmit={add} data-testid="my-google-form" style={{ display: "grid", gap: "18px", minWidth: 0 }}>
          <PinBoxes value={pin} onChange={(v) => { setPin(v); setSaid(null); }} label="Your PIN" disabled={busy} bad={said?.wrong} says="my-google-said" testid="my-google-pin" inputRef={first} size={52}/>
          <p style={{ ...line(), color: T.content.secondary }}>{g.grown ? GOOGLE_ADD.grown : GOOGLE_ADD.child}</p>
          <button type="submit" className="pressBtn" data-testid="my-google-go" disabled={!ready} style={{ ...mainPill(), ...(ready ? null : { opacity: 0.55, cursor: "default" }) }}>{busy ? "Opening Google…" : "Continue with Google"}</button>
        </form>)}
      <div role="status" id="my-google-said">{said && <p data-testid="my-google-said" style={{ ...line(), fontWeight: 600, color: T.semantic.criticalText }}>{said.words}</p>}</div>
    </div>
  );
}
