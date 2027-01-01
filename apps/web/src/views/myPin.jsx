import { useEffect, useRef, useState } from "react";
import { T } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { mineWords } from "../lib/boysPhone.js";
import { PinBoxes, TwoPins } from "../ui/pinBoxes.jsx";
import { mainPill, quietPill } from "../auth/ParentCode.jsx";

// ══════════════════════════════════════════════════════
//  CHANGE MY PIN  (db/267, BOY_NO_EMAIL.md 1.6)
//
//  On his own page, on the phone he opened with it: the PIN he has now, then a
//  new one twice. A wrong one is one of the five his phone counts, and it is said
//  before the last of them. His parents are told that it changed, and that is
//  said here before he does it.
// ══════════════════════════════════════════════════════

const line = () => ({ ...T.role.body, margin: 0, color: T.content.primary });

export default function MyPin() {
  const [open, setOpen] = useState(false), [round, setRound] = useState(0);
  const [old, setOld] = useState(""), [pin, setPin] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false), [said, setSaid] = useState(/** @type {{ words: string, wrong?: boolean, bad?: boolean } | null} */ (null));
  const first = useRef(/** @type {HTMLInputElement | null} */ (null)), toggle = useRef(/** @type {HTMLButtonElement | null} */ (null));
  useEffect(() => { if (open) first.current?.focus({ preventScroll: true }); }, [open]);
  const close = () => { setOpen(false); setOld(""); setPin(null); toggle.current?.focus({ preventScroll: true }); };

  const save = async (/** @type {any} */ e) => {
    e.preventDefault();
    if (busy || old.length < 4 || !pin) return;
    setBusy(true); setSaid(null);
    try {
      const r = await api("/api/auth/phone/mine", { method: "POST", body: { pin: old, newPin: pin } });
      if (r.ok) { close(); setSaid({ words: "Your PIN is changed. Your parents are told that you changed it, and not what it is." }); }
      // The fifth: his page is shut on every phone, this one too, and the screen that asks for his PIN says so.
      else if (r.reason === "pin_locked") { location.reload(); return; }
      else { setOld(""); setSaid({ words: mineWords(r), wrong: true, bad: true }); first.current?.focus({ preventScroll: true }); }
    } catch (/** @type {any} */ x) {
      setSaid({ words: mineWords({ status: x?.status, reason: x?.code }), bad: true });
      if (x?.code === "pin_weak" || x?.code === "pin_same") { setPin(null); setRound((n) => n + 1); }
    }
    setBusy(false);
  };
  const ready = !busy && old.length === 4 && !!pin;

  return (
    <div style={{ marginTop: T.space.md, display: "grid", gap: T.space.md }}>
      <button ref={toggle} type="button" className="pressBtn" data-testid="my-pin" aria-expanded={open} disabled={busy} onClick={() => { setSaid(null); if (open) close(); else setOpen(true); }} style={quietPill()}>{open ? "Keep the PIN I have" : "Change my PIN"}</button>
      {open && (
        <form onSubmit={save} data-testid="my-pin-form" style={{ display: "grid", gap: "18px", minWidth: 0 }}>
          <PinBoxes value={old} onChange={(v) => { setOld(v); setSaid(null); }} label="The PIN you have now" disabled={busy} bad={said?.wrong} says="my-pin-said" testid="my-pin-old" inputRef={first} size={52}/>
          <TwoPins key={round} onPin={setPin} disabled={busy} label="Your new PIN"/>
          <p style={{ ...line(), color: T.content.secondary }}>Your parents are told that you changed it, and not what it is.</p>
          <button type="submit" className="pressBtn" data-testid="my-pin-save" disabled={!ready} style={{ ...mainPill(), ...(ready ? null : { opacity: 0.55, cursor: "default" }) }}>{busy ? "Saving…" : "Save"}</button>
        </form>)}
      <div role="status" id="my-pin-said">{said && <p data-testid="my-pin-said" style={{ ...line(), fontWeight: 600, ...(said.bad ? { color: T.semantic.criticalText } : null) }}>{said.words}</p>}</div>
    </div>
  );
}
