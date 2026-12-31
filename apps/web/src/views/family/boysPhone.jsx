/**
 * HIS OWN SIGN-IN, WITH NO EMAIL  (db/264, docs/design/BOY_NO_EMAIL.md P1-P5).
 *
 * BoysPhone is her part of his panel on Family: "Give Sipho his own sign-in",
 * and, once there is one, the phones that open his page, New PIN and Remove.
 * HisPhone is the screen it opens over the page, one question at a time: has
 * he an email of his own; his camera at her code; the two words on his phone
 * and the PIN they choose; and what the school does next. "Is this him?" on her
 * Home and Family (signinAsk.jsx) opens the same screen at the words.
 *
 * She is beside him: the code lasts ten minutes and works once, and the words
 * are read off his phone. The PIN is sent and never kept: it leaves this page's
 * memory with the answer.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { T } from "../../design/tokens.js";
import { api } from "../../lib/api.js";
import { PIN_TWICE, afterYes, READ_OFF, countdown, herRefusal, herWords, missedWords, phoneUrl } from "../../lib/boysPhone.js";
import { longDate } from "../../lib/family.js";
import { useBackCloses } from "../../lib/steps.js";
import { bothWords } from "../../lib/twoWords.js";
import { PinBoxes } from "../../ui/pinBoxes.jsx";
import { QrCode } from "../../ui/qrCode.jsx";
import { TwoWords } from "../../ui/twoWords.jsx";
import { mainPill, quietPill } from "../../auth/ParentCode.jsx";
import { NIGHT_LIME, NightTop, nightHead } from "../../auth/NightTop.jsx";
import { Action, Line, Unread } from "./parts.jsx";

/** What the panel's own words say already, so it is not said twice. */
const SAID_ABOVE = new Set(["terms_not_agreed", "no_date_of_birth", "player_is_an_adult", "not_permitted"]);
const button = (/** @type {any} */ look, /** @type {boolean} */ off) => ({ ...look, ...(off ? { opacity: 0.55, cursor: "default" } : null) });

/** Four digits twice. `onPin` gets them when both are the same, or null. @param {{ onPin: (pin: string | null) => void, disabled: boolean, label: string }} p */
function TwoPins({ onPin, disabled, label }) {
  const [a, setA] = useState(""), [b, setB] = useState("");
  const second = useRef(/** @type {HTMLInputElement | null} */ (null));
  const differ = b.length === 4 && a.length === 4 && a !== b;
  const put = (/** @type {string} */ x, /** @type {string} */ y) => { setA(x); setB(y); onPin(x.length === 4 && x === y ? x : null); };
  return (
    <div style={{ display: "grid", gap: "14px" }}>
      <PinBoxes value={a} onChange={(v) => { put(v, b); if (v.length === 4) second.current?.focus(); }} label={label} disabled={disabled} testid="his-pin" size={52}/>
      <PinBoxes value={b} onChange={(v) => put(a, v)} label="The same PIN again" disabled={disabled} bad={differ} says="his-pin-differ" testid="his-pin-again" inputRef={second} size={52}/>
      <div role="status" id="his-pin-differ">{differ && <Line testid="his-pin-differ">{PIN_TWICE}</Line>}</div>
    </div>
  );
}

/**
 * The screen over the page.
 * @param {{ player: { id: string }, name: string, from: "ask" | "words", onClose: () => void }} p  `from`: "words" where his phone is set up and waits for her
 */
export function HisPhone({ player, name, from, onClose }) {
  const [step, setStep] = useState(/** @type {"ask" | "google" | "code" | "words" | "done"} */ (from));
  const [code, setCode] = useState(/** @type {{ url: string, ends: number } | null} */ (null));
  const [now, setNow] = useState(() => Date.now());
  const [state, setState] = useState(/** @type {any} */ (null));
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const [two, setTwo] = useState(""), [pin, setPin] = useState(/** @type {string | null} */ (null)), [tries, setTries] = useState(/** @type {number | null} */ (null));
  const [open, setOpen] = useState(false);
  const head = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  const before = useRef(/** @type {string | null} */ (null));   // a phone set up earlier today is not the one she waits for
  const back = () => { if (step === "code" || step === "google") { setProblem(""); setStep("ask"); } else onClose(); };
  useBackCloses(from === "ask" && (step === "code" || step === "google") ? 2 : 1, back, { harmless: step !== "words" });
  useEffect(() => { head.current?.focus({ preventScroll: true }); }, [step]);

  const read = useCallback(async () => { const s = await api(`/api/players/${player.id}/phone`); setState(s); return s; }, [player.id]);
  const show = async () => {
    if (busy) return;
    setBusy(true); setProblem("");
    try {
      before.current = (await read()).claim;
      const r = await api(`/api/players/${player.id}/phone/code`, { method: "POST", body: {} });
      setCode({ url: phoneUrl(window.location.origin, r.code), ends: Date.now() + Number(r.seconds) * 1000 }); setNow(Date.now()); setStep("code");
    } catch (e) { setProblem(herWords(e, name)); }
    setBusy(false);
  };
  // While her code is up: the minutes left, and whether his phone has opened it.
  const live = step === "code" && !!code && code.ends > now;
  useEffect(() => {
    if (step !== "code") return undefined;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [step]);
  useEffect(() => {
    if (step !== "code") return undefined;
    let off = false;
    const ask = () => { if (document.visibilityState !== "hidden") read().then((s) => { if (!off && s.claim && s.claim !== before.current) { setCode(null); setStep("words"); } }, () => { /* asked again */ }); };
    const every = setInterval(ask, 3000);
    document.addEventListener("visibilitychange", ask);
    return () => { off = true; clearInterval(every); document.removeEventListener("visibilitychange", ask); };
  }, [step, read]);
  useEffect(() => {
    if (step !== "words" || state) return undefined;
    let off = false;
    read().catch((e) => { if (!off) setProblem(herWords(e, name)); });
    return () => { off = true; };
  }, [step, state, read, name]);

  const left = tries ?? state?.tries ?? 3;
  const first = state?.officeFirst && !state?.schoolSaid;
  const yes = async () => {
    const words = bothWords(two);
    if (busy || !words || !pin) return;
    setBusy(true); setProblem("");
    try {
      const r = await api(`/api/players/${player.id}/phone/yes`, { method: "POST", body: { words, pin } });
      if (r?.ok === false) { setTwo(""); setTries(r.tries ?? 0); setProblem(missedWords(r)); }
      else { setOpen(r?.open === true); setPin(null); setStep("done"); }
    } catch (e) { setProblem(herWords(e, name)); }
    setBusy(false);
  };

  const words = (/** @type {number} */ size = 16) => ({ ...T.role.body, margin: 0, fontSize: `${size}px`, lineHeight: 1.5, color: T.content.primary });
  const title = step === "ask" ? <>Does {name} have an email address of <span style={{ color: NIGHT_LIME }}>his own?</span></>
    : step === "google" ? <>He signs in <span style={{ color: NIGHT_LIME }}>himself</span></>
    : step === "code" ? (live || !code ? <>Point <span style={{ color: NIGHT_LIME }}>his camera</span> at this</> : <>That code has <span style={{ color: NIGHT_LIME }}>ended</span></>)
    : step === "words" ? <>What two words does <span style={{ color: NIGHT_LIME }}>his phone</span> show?</>
    : <>Your yes is <span style={{ color: NIGHT_LIME }}>in</span></>;
  return createPortal(
    <div data-testid="his-phone" data-step={step} role="dialog" aria-modal="true" aria-labelledby="his-phone-h"
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); back(); } }}
      style={{ position: "fixed", inset: 0, zIndex: 400, overflowY: "auto", overscrollBehavior: "contain", background: T.surface.canvas }}>
      <NightTop width={420}><h1 id="his-phone-h" ref={head} tabIndex={-1} data-testid="his-phone-title" style={{ ...nightHead, outline: "none", boxShadow: "none" }}>{title}</h1></NightTop>
      <div style={{ maxWidth: "420px", margin: "0 auto", padding: "20px 16px 32px", boxSizing: "border-box", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "16px" }}>
        {step === "ask" && <>
          <button type="button" className="pressBtn" disabled={busy} data-testid="his-phone-no-email" onClick={show} style={button(mainPill(), busy)}>No email</button>
          <button type="button" className="pressBtn" disabled={busy} data-testid="his-phone-google" onClick={() => { setProblem(""); setStep("google"); }} style={quietPill()}>Yes, Google</button>
        </>}
        {step === "google" && <p data-testid="his-phone-google-how" style={words()}>On his own phone he opens SCRBRD, taps Sign up, signs in with Google and says he is a pupil at his school. You are asked here, with the two words his page shows.</p>}
        {step === "code" && code && (live ? <>
          <div style={{ background: "#ffffff", borderRadius: "18px", padding: "6px", border: `1px solid ${T.line.normal}`, display: "grid", placeItems: "center" }}>
            <QrCode url={code.url} label="Code for his phone's camera" testId="his-phone-qr" size="min(100%, 340px, 50dvh)"/>
          </div>
          <p data-testid="his-phone-left" style={{ ...words(20), textAlign: "center", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}><span aria-hidden="true">{countdown(code.ends - now)}</span><span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" }}>It works for ten minutes, once.</span></p>
        </> : <button type="button" className="pressBtn" disabled={busy} data-testid="his-phone-new-code" onClick={show} style={button(mainPill(), busy)}>Show a new one</button>)}
        {step === "words" && (!state ? !problem && <p role="status" style={words()}>Reading…</p>
          : !state.claim ? <p data-testid="his-phone-answered" style={words()}>There is nothing to answer any more.</p>
          : first ? <p data-testid="his-phone-office-first" style={words()}>The school answers this one first. Take {name} and his phone to the school office.</p>
          : left <= 0 ? <p data-testid="his-phone-office-now" style={words()}>The office answers now. Take {name} and his phone to the school office.</p>
          : <>
            <TwoWords value={two} onChange={(v) => { setTwo(v); setProblem(""); }} label="His two words" hint={READ_OFF} disabled={busy} invalid={tries !== null && !!problem} testid="his-words"/>
            <TwoPins onPin={(p) => { setPin(p); if (p) setProblem(""); }} disabled={busy} label="Choose his PIN"/>
            <button type="button" className="pressBtn" disabled={busy || !pin || !bothWords(two)} data-testid="his-phone-yes" onClick={yes} style={button(mainPill(), busy || !pin || !bothWords(two))}>Yes, this is his phone</button>
          </>)}
        {step === "done" && <p role="status" data-testid="his-phone-done" style={words(17)}>{afterYes(name, open)}</p>}
        {problem && <p role="alert" data-testid="his-phone-problem" style={{ ...words(), fontWeight: 600 }}>{problem}</p>}
        <button type="button" className="pressBtn" data-testid="his-phone-close" onClick={step === "code" || step === "google" ? back : onClose} style={quietPill()}>
          {step === "done" ? "Done" : step === "code" || step === "google" ? "Back" : "Not now"}</button>
      </div>
    </div>, document.body);
}

/** When a phone last opened his page, or that it never has. @param {any} p */
const opened = (p) => (p.openedAt ? `last opened ${longDate(p.openedAt)}` : "not opened yet");

/** @param {{ child: { id: string }, name: string, onChanged: () => void }} p */
export function BoysPhone({ child, name, onChanged }) {
  const [s, setS] = useState(/** @type {any} */ (undefined)), [nonce, setNonce] = useState(0);
  const [over, setOver] = useState(/** @type {"ask" | "words" | null} */ (null));
  const [choosing, setChoosing] = useState(false), [pin, setPin] = useState(/** @type {string | null} */ (null));
  const [removing, setRemoving] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false), [said, setSaid] = useState(/** @type {{ bad: boolean, words: string } | null} */ (null));
  useEffect(() => {
    let off = false;
    api(`/api/players/${child.id}/phone`).then((r) => { if (!off) setS(r); }, (e) => { if (!off) setS(e?.status === 403 ? null : "failed"); });
    return () => { off = true; };
  }, [child.id, nonce]);
  const again = () => { setNonce((n) => n + 1); onChanged(); };
  const send = async (/** @type {string} */ path, /** @type {any} */ body, /** @type {string} */ done) => {
    if (busy) return;
    setBusy(true); setSaid(null);
    try { await api(path, { method: "POST", body }); setSaid({ bad: false, words: done }); setChoosing(false); setPin(null); setRemoving(null); again(); }
    catch (e) { setSaid({ bad: true, words: herWords(e, name) }); }
    setBusy(false);
  };
  if (s === undefined || s === null) return null;
  if (s === "failed") return <Unread what="his phones" onRetry={() => { setS(undefined); setNonce((n) => n + 1); }}/>;
  const his = s.opened || (s.claim && s.youSaid);   // a PIN has been chosen, so there is one to change
  const waits = s.claim && !his;
  return (
    <div data-testid={`boys-phone-${child.id}`} data-state={his ? "his" : waits ? "waits" : "none"} style={{ display: "grid", gap: T.space.sm }}>
      {!s.claim && (s.refusal
        ? !SAID_ABOVE.has(s.refusal) && <Line quiet testid="boys-phone-no">{herRefusal(s.refusal, name)}</Line>
        : <div><Action primary onClick={() => setOver("ask")} testid="boys-phone-give">Give {name} his own sign-in</Action></div>)}
      {waits && <>
        <Line testid="boys-phone-waits">{s.phones.length === 0 ? "The phone you set up for him was removed."
          : s.officeFirst && !s.schoolSaid ? "The school answers this one first. Take him and his phone to the school office."
          : s.tries === 0 ? "The office answers now. Take him and his phone to the school office." : `${name}'s phone is set up, and waits for the two words it shows.`}</Line>
        <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
          {s.phones.length > 0 && s.tries !== 0 && !(s.officeFirst && !s.schoolSaid) && <Action primary onClick={() => setOver("words")} testid="boys-phone-words">Type his two words</Action>}
          {!s.refusal && <Action onClick={() => setOver("ask")} testid="boys-phone-start-again">Start again with a new code</Action>}
        </div>
      </>}
      {his && <>
        {!s.opened && <Line testid="boys-phone-school-next">{s.schoolSaid ? "You and the school have both said yes. The office has one thing left to do before his page opens." : `You said yes. The school has to see his phone too: ${name} shows his two words at the school office.`}</Line>}
        {s.locked && <Line strong testid="boys-phone-locked">Five wrong PINs were typed, so his phone is locked. Choose a new PIN with him.</Line>}
        {s.phones.length === 0
          ? <Line testid="boys-phone-gone">No phone opens his page now. To put it on another phone, go to the school office with him: it takes this sign-in off his record, and then you start again here.</Line>
          : <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: T.space.sm }}>
            {s.phones.map((/** @type {any} */ p) => (
              <li key={p.key} data-testid="boys-phone-row" style={{ display: "grid", gap: T.space.xs, padding: T.space.md, borderRadius: T.radius.md, border: `1px solid ${T.line.normal}` }}>
                <span style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, overflowWrap: "anywhere" }}>{p.name}</span>
                <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>Added by {p.addedBy ?? "a parent"} on {longDate(p.addedAt)}, {opened(p)}</span>
                {removing === p.key ? <>
                  <Line>{s.opened ? "Remove this phone? His page stops opening on it at once. To put it on another phone, the school office takes this sign-in off his record first." : "Remove this phone? It signs him in no more."}</Line>
                  <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
                    <Action primary disabled={busy} onClick={() => send(`/api/players/${child.id}/phone/remove`, { key: p.key }, "Removed. That phone opens his page no more.")} testid="boys-phone-remove-yes">Remove this phone</Action>
                    <Action disabled={busy} onClick={() => setRemoving(null)} testid="boys-phone-remove-no">Keep it</Action>
                  </div>
                </> : <div><Action disabled={busy} onClick={() => { setSaid(null); setChoosing(false); setRemoving(p.key); }} testid="boys-phone-remove">Remove this phone</Action></div>}
              </li>
            ))}
          </ul>}
        {s.phones.length > 0 && !removing && (choosing ? <div role="group" aria-label="New PIN" style={{ display: "grid", gap: T.space.md }}>
          <TwoPins onPin={setPin} disabled={busy} label="Choose his new PIN"/>
          <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
            <Action primary disabled={busy || !pin} onClick={() => send(`/api/players/${child.id}/phone/pin`, { pin }, "Saved. His phone asks for the new PIN now.")} testid="boys-phone-pin-save">Save</Action>
            <Action disabled={busy} onClick={() => { setChoosing(false); setPin(null); setSaid(null); }} testid="boys-phone-pin-cancel">Cancel</Action>
          </div>
        </div> : <div><Action primary={s.locked} disabled={busy} onClick={() => { setSaid(null); setChoosing(true); }} testid="boys-phone-new-pin">New PIN</Action></div>)}
      </>}
      {said && <div role={said.bad ? "alert" : "status"}><Line testid="boys-phone-said">{said.words}</Line></div>}
      {over && <HisPhone player={child} name={name} from={over} onClose={() => { setOver(null); again(); }}/>}
    </div>
  );
}
