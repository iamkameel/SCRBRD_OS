import { useCallback, useEffect, useRef, useState } from "react";
import { T } from "../design/tokens.js";
import { resumeHere } from "../lib/session.js";
import { FORGOTTEN, NO_NAME, pinWords } from "../lib/boysPhone.js";
import { asksWho, boysHere } from "../lib/boysHere.js";
import { PinBoxes, TwoPins } from "../ui/pinBoxes.jsx";
import { ShowWords } from "../ui/twoWords.jsx";
import { mainPill, quietPill } from "./ParentCode.jsx";
import { NIGHT_LIME, NightTop, nightHead } from "./NightTop.jsx";

// ══════════════════════════════════════════════════════
//  "YOUR PIN?"  (db/264, BOY_NO_EMAIL.md H4)
//
//  What the phone of a boy with no email shows where the sign-in page would
//  stand, or his own screens. Four boxes and no button: the fourth digit sends
//  it. It names nobody, because whoever holds the phone reads it. The server
//  counts and compares; this only says what it was told. While somebody else has
//  to do something (a PIN to be chosen, or a locked one) it asks again by itself.
//
//  "Choose a PIN only you know" (db/265, H6): the school office let him, with
//  him there, for ten minutes. Twice, and Save.
//
//  Another phone of his (db/265, H1): the two words his parent reads off it,
//  until she has. Nothing else of his is on it.
//
//  The same at eighteen (db/267), where the PIN he has is one a parent chose: he
//  types that one, and then his own twice before his page opens.
//
//  "Who are you?" (db/267, H5) comes first where two boys share the phone: the
//  first names they were added to it under, and nothing else of either. The
//  server asks for the PIN every time there, whoever was in before.
// ══════════════════════════════════════════════════════

/** @param {{ first: any, held?: any, onIn: (profile: any) => void, onGone: () => void, onOther: () => void }} p  `first`: why it was asked, as the server said it; `held`: a match this phone is scoring */
export default function PinScreen({ first, held = null, onIn, onGone, onOther }) {
  const [now, setNow] = useState(first);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef(/** @type {HTMLInputElement | null} */ (null));
  const w = pinWords(now);
  // Which of the boys of this phone he said he is; the page names nobody until he has.
  const [him, setHim] = useState(/** @type {import("../lib/boysHere.js").BoyHere | null} */ (null));
  // The PIN he has just typed, while he is asked for his own beside it. It is kept nowhere else, and not for longer.
  const old = useRef(/** @type {string | null} */ (null));
  const [mine, setMine] = useState(/** @type {string | null} */ (null)), [round, setRound] = useState(0);

  // The phone lets go of his key. Where his brother's is still on it, it starts again with him.
  const gone = useCallback(async () => {
    const left = await import("../lib/deviceKey.js").then((m) => m.letGo(him?.key)).catch(() => 0);
    if (left) location.reload(); else onGone();
  }, [him, onGone]);

  const ask = useCallback(async (/** @type {string | null} */ typed, /** @type {boolean | { own: string }} */ choose = false) => {
    /** @type {any} */ let r;
    try { r = await resumeHere(typed, choose); }
    catch (/** @type {any} */ e) { r = { why: e?.status === 429 ? "rate_limited" : "no_answer" }; if (!typed || choose) return r; }
    if (r.profile) { onIn(r.profile); return; }
    // An account that is no more, or one the school has stopped: nothing here signs him in.
    if (r.how === "ended") { await gone(); return; }
    old.current = typed && ["pin_own", "pin_same", "pin_weak"].includes(r.why ?? "") && choose !== true ? typed : null;
    // Asked again by itself while he may type: only another answer changes what he reads.
    setNow((/** @type {any} */ was) => (!typed && r.why === "pin_needed" && pinWords(was).type ? was : choose === true ? { ...r, late: true } : r));
  }, [onIn, gone]);
  const iAm = async (/** @type {import("../lib/boysHere.js").BoyHere} */ b) => {
    if (busy) return;
    setBusy(true);
    const here = await import("../lib/deviceKey.js").then((m) => m.choose(b.key), () => false);
    setHim(b); setPin(""); setNow({ why: here ? "pin_needed" : "over" });
    setBusy(false);
  };
  // Locked, or a phone that waits: the server says so before he types.
  useEffect(() => { if (him) void ask(null); }, [him]);   // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    if (busy || !mine) return;
    setBusy(true);
    const no = old.current ? await ask(old.current, { own: mine }) : await ask(mine, true);
    if (no) setNow({ why: old.current ? "pin_own" : "pin_choose", again: pinWords(no).says?.replace(" Type it again.", "") });
    else { setMine(null); setRound((n) => n + 1); }
    setBusy(false);
  };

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
    if (w.choose || w.gone || w.who || (w.type && (pin || busy))) return undefined;
    const again = () => { if (document.visibilityState !== "hidden") void ask(null); };
    const every = setInterval(again, w.words ? 5000 : 15_000);
    document.addEventListener("visibilitychange", again); window.addEventListener("online", again);
    return () => { clearInterval(every); document.removeEventListener("visibilitychange", again); window.removeEventListener("online", again); };
  }, [w.type, w.gone, w.choose, w.who, w.words, pin, busy, ask]);

  return (
    <main data-testid="pin-screen" data-why={now?.why} style={{ minHeight: "100dvh", boxSizing: "border-box", background: T.surface.canvas }}>
      <NightTop width={420}><h1 data-testid="pin-title" style={nightHead}>{w.who ? <>Who <span style={{ color: NIGHT_LIME }}>are you?</span></> : w.words ? <>Your phone, <span style={{ color: NIGHT_LIME }}>your words</span></> : w.choose ? <>Choose a PIN <span style={{ color: NIGHT_LIME }}>only you know</span></> : him?.first ? <>{him.first}, your <span style={{ color: NIGHT_LIME }}>PIN?</span></> : <>Your <span style={{ color: NIGHT_LIME }}>PIN?</span></>}</h1></NightTop>
      <div style={{ maxWidth: "420px", margin: "0 auto", padding: "24px 16px 32px", boxSizing: "border-box", display: "grid", gap: "16px" }}>
        {held && <div>{held}</div>}
        {w.who && boysHere().map((b) => (
          <button key={b.key} type="button" className="pressBtn" data-testid="who-boy" disabled={busy} onClick={() => iAm(b)} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", width: "100%", minHeight: "72px", boxSizing: "border-box", padding: "12px 20px", borderRadius: "20px", border: `1px solid ${T.line.strong}`, background: T.surface.raised, color: T.content.primary, fontFamily: T.type.head, fontSize: "22px", fontWeight: 700, textAlign: "left", cursor: "pointer" }}>
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{b.first || NO_NAME}</span><span aria-hidden="true" style={{ color: T.content.secondary }}>›</span>
          </button>))}
        {w.who && <p data-testid="who-how" style={{ margin: 0, fontFamily: "'DM Sans',sans-serif", fontSize: "15px", lineHeight: 1.5, color: T.content.secondary }}>Your own PIN opens your own page. This phone asks for it every time.</p>}
        {w.who && <button type="button" className="pressBtn" data-testid="who-other" onClick={onOther} style={quietPill()}>I sign in with an email address</button>}
        {w.type && <PinBoxes value={pin} onChange={type} label="Your PIN, four digits" hideLabel disabled={busy} bad={now?.why === "pin_wrong"} says="pin-says" testid="pin-input" inputRef={box} size={72}/>}
        {w.words && <ShowWords words={w.words} alone/>}
        {w.choose && <TwoPins key={round} onPin={setMine} disabled={busy} label="Your new PIN"/>}
        {!w.who && <p id="pin-says" role={w.says || now?.again ? "alert" : undefined} data-testid="pin-says" style={{ margin: 0, minHeight: "24px", fontFamily: "'DM Sans',sans-serif", fontSize: "17px", lineHeight: 1.45, fontWeight: 600, color: T.content.primary }}>{now?.again ?? w.says}</p>}
        {w.choose && <button type="button" className="pressBtn" data-testid="pin-save" disabled={busy || !mine} onClick={save} style={{ ...mainPill(), ...(busy || !mine ? { opacity: 0.55, cursor: "default" } : null) }}>{busy ? "Saving…" : "Save"}</button>}
        {w.type && <p data-testid="pin-forgotten" style={{ margin: 0, fontFamily: "'DM Sans',sans-serif", fontSize: "15px", lineHeight: 1.5, color: T.content.secondary }}>{FORGOTTEN}</p>}
        {w.gone && <button type="button" className="pressBtn" data-testid="pin-gone" onClick={gone} style={quietPill()}>{boysHere().length > 1 ? "Take it off this phone" : "Go to the sign-in page"}</button>}
        {him && asksWho() && <button type="button" className="pressBtn" data-testid="pin-not-me" disabled={busy} onClick={() => { setHim(null); setPin(""); setNow({ why: "who" }); }} style={quietPill()}>I am somebody else</button>}
      </div>
    </main>
  );
}
