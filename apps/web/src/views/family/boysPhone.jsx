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
 * "Add a phone" (db/265) is the same screen for a boy whose page is open: her
 * code, his new phone, its two words, and his PIN as it is or a new one. The
 * school has seen him already and is told, not asked.
 *
 * She is beside him: the code lasts ten minutes and works once, and the words
 * are read off his phone. The PIN is sent and never kept: it leaves this page's
 * memory with the answer.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { T } from "../../design/tokens.js";
import { api } from "../../lib/api.js";
import { afterAdded, afterYes, OTHERS_SAY, READ_OFF, countdown, herRefusal, herWords, missedWords, phoneUrl } from "../../lib/boysPhone.js";
import { longDate } from "../../lib/family.js";
import { useBackCloses } from "../../lib/steps.js";
import { bothWords } from "../../lib/twoWords.js";
import { TwoPins } from "../../ui/pinBoxes.jsx";
import { QrCode } from "../../ui/qrCode.jsx";
import { TwoWords } from "../../ui/twoWords.jsx";
import { mainPill, quietPill } from "../../auth/ParentCode.jsx";
import { NIGHT_LIME, NightTop, nightHead } from "../../auth/NightTop.jsx";
import { Action, Line, Unread } from "./parts.jsx";

/** What the panel's own words say already, so it is not said twice. */
const SAID_ABOVE = new Set(["terms_not_agreed", "no_date_of_birth", "player_is_an_adult", "not_permitted"]);
const button = (/** @type {any} */ look, /** @type {boolean} */ off) => ({ ...look, ...(off ? { opacity: 0.55, cursor: "default" } : null) });

/**
 * The screen over the page.
 * @param {{ player: { id: string }, name: string, from: "ask" | "words", more?: boolean, claim?: any, allow?: (() => Promise<boolean>) | null, onClose: () => void }} p  `from`: "words" where his phone is set up and waits for her; `more`: another phone, his page being open;
 *   `claim`: one he set up himself from the side's poster, which only her card names; `allow`: her yes to his own sign-in, where she has not said it: "Yes, Google" says it
 */
export function HisPhone({ player, name, from, more = false, claim = null, allow = null, onClose }) {
  const [step, setStep] = useState(/** @type {"ask" | "google" | "code" | "words" | "done"} */ (more && from === "ask" ? "code" : from));
  const [keep, setKeep] = useState(true);   // his PIN as it is
  const [code, setCode] = useState(/** @type {{ url: string, ends: number } | null} */ (null));
  const [now, setNow] = useState(() => Date.now());
  const [state, setState] = useState(/** @type {any} */ (claim && { claim: claim.id, tries: claim.tries }));
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const [two, setTwo] = useState(""), [pin, setPin] = useState(/** @type {string | null} */ (null)), [tries, setTries] = useState(/** @type {number | null} */ (null));
  const [open, setOpen] = useState(false), [allowed, setAllowed] = useState(false);
  const head = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  const before = useRef(/** @type {string | null} */ (null));   // a phone set up earlier today is not the one she waits for
  const inside = !more && (step === "code" || step === "google");
  const back = () => { if (inside) { setProblem(""); setStep("ask"); } else onClose(); };
  useBackCloses(from === "ask" && inside ? 2 : 1, back, { harmless: step !== "words" });
  useEffect(() => { head.current?.focus({ preventScroll: true }); }, [step]);

  const read = useCallback(async () => { const s = await api(`/api/players/${player.id}/phone`); setState(s); return s; }, [player.id]);
  /** The phone that waits for her, whichever kind it is. */
  const waiting = useCallback((/** @type {any} */ s) => (more ? s.add?.waits?.key ?? null : s.claim), [more]);
  const show = async () => {
    if (busy) return;
    setBusy(true); setProblem("");
    try {
      before.current = waiting(await read());
      const r = await api(`/api/players/${player.id}/phone/code`, { method: "POST", body: {} });
      setCode({ url: phoneUrl(window.location.origin, r.code), ends: Date.now() + Number(r.seconds) * 1000 }); setNow(Date.now()); setStep("code");
    } catch (e) { setProblem(herWords(e, name)); }
    setBusy(false);
  };
  useEffect(() => { if (more && from === "ask") void show(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps -- once, as it opens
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
    const ask = () => { if (document.visibilityState !== "hidden") read().then((s) => { const w = waiting(s); if (!off && w && w !== before.current) { setCode(null); setStep("words"); } }, () => { /* asked again */ }); };
    const every = setInterval(ask, 3000);
    document.addEventListener("visibilitychange", ask);
    return () => { off = true; clearInterval(every); document.removeEventListener("visibilitychange", ask); };
  }, [step, read, waiting]);
  useEffect(() => {
    if (step !== "words" || state) return undefined;
    let off = false;
    read().catch((e) => { if (!off) setProblem(herWords(e, name)); });
    return () => { off = true; };
  }, [step, state, read, name]);

  const left = tries ?? (more ? state?.add?.waits?.tries : state?.tries) ?? 3;
  const first = state?.officeFirst && !state?.schoolSaid;
  const his = more && keep && !state?.locked, ready = !!bothWords(two) && (his || !!pin);
  const yes = async () => {
    const words = bothWords(two);
    if (busy || !words || !ready) return;
    setBusy(true); setProblem("");
    try {
      const r = await api(`/api/players/${player.id}/phone/yes`, { method: "POST", body: { ...(claim ? { claim: claim.id } : {}), words, ...(his ? {} : { pin }) } });
      if (r?.ok === false) { setTwo(""); setTries(r.tries ?? 0); setProblem(missedWords(r)); }
      else { setOpen(r?.open === true); setKeep(his); setPin(null); setStep("done"); }
    } catch (e) { setProblem(herWords(e, name)); }
    setBusy(false);
  };

  const google = async () => {
    if (busy) return;
    setBusy(true); setProblem("");
    const yes = allow ? await allow() : null;
    if (yes !== false) { setAllowed((was) => was || yes === true); setStep("google"); }
    else setProblem("That was not saved. Try again.");
    setBusy(false);
  };

  const words = (/** @type {number} */ size = 16) => ({ ...T.role.body, margin: 0, fontSize: `${size}px`, lineHeight: 1.5, color: T.content.primary });
  const title = step === "ask" ? <>Does {name} have an email address of <span style={{ color: NIGHT_LIME }}>his own?</span></>
    : step === "google" ? <>He signs in <span style={{ color: NIGHT_LIME }}>himself</span></>
    : step === "code" ? (live || !code ? <>Point <span style={{ color: NIGHT_LIME }}>his camera</span> at this</> : <>That code has <span style={{ color: NIGHT_LIME }}>ended</span></>)
    : step === "words" ? <>What two words does <span style={{ color: NIGHT_LIME }}>his phone</span> show?</>
    : more ? <>His phone is <span style={{ color: NIGHT_LIME }}>added</span></> : <>Your yes is <span style={{ color: NIGHT_LIME }}>in</span></>;
  return createPortal(
    <div data-testid="his-phone" data-step={step} role="dialog" aria-modal="true" aria-labelledby="his-phone-h"
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); back(); } }}
      style={{ position: "fixed", inset: 0, zIndex: 400, overflowY: "auto", overscrollBehavior: "contain", background: T.surface.canvas }}>
      <NightTop width={420}><h1 id="his-phone-h" ref={head} tabIndex={-1} data-testid="his-phone-title" style={{ ...nightHead, outline: "none", boxShadow: "none" }}>{title}</h1></NightTop>
      <div style={{ maxWidth: "420px", margin: "0 auto", padding: "20px 16px 32px", boxSizing: "border-box", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "16px" }}>
        {step === "ask" && <>
          <button type="button" className="pressBtn" disabled={busy} data-testid="his-phone-no-email" onClick={show} style={button(mainPill(), busy)}>No email</button>
          <button type="button" className="pressBtn" disabled={busy} data-testid="his-phone-google" onClick={google} style={quietPill()}>Yes, Google</button>
        </>}
        {step === "google" && allowed && <p role="status" data-testid="his-phone-allowed" style={{ ...words(), fontWeight: 600 }}>You have allowed {name}'s own sign-in. You can stop it on Family at any time.</p>}
        {step === "google" && <p data-testid="his-phone-google-how" style={words()}>On his own phone he opens SCRBRD, taps Sign up, signs in with Google and says he is a pupil at his school. You are asked here, with the two words his page shows.</p>}
        {step === "code" && !code && !problem && <p role="status" style={words()}>Making a code…</p>}
        {step === "code" && !code && problem && <button type="button" className="pressBtn" disabled={busy} data-testid="his-phone-again" onClick={show} style={button(mainPill(), busy)}>Try again</button>}
        {step === "code" && code && (live ? <>
          {more && <p data-testid="his-phone-new" style={words()}>Use {name}'s new phone, with him beside you.</p>}
          <div style={{ background: "#ffffff", borderRadius: "18px", padding: "6px", border: `1px solid ${T.line.normal}`, display: "grid", placeItems: "center" }}>
            <QrCode url={code.url} label="Code for his phone's camera" testId="his-phone-qr" size="min(100%, 340px, 50dvh)"/>
          </div>
          <p data-testid="his-phone-left" style={{ ...words(20), textAlign: "center", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}><span aria-hidden="true">{countdown(code.ends - now)}</span><span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" }}>It works for ten minutes, once.</span></p>
        </> : <button type="button" className="pressBtn" disabled={busy} data-testid="his-phone-new-code" onClick={show} style={button(mainPill(), busy)}>Show a new one</button>)}
        {step === "words" && (!state ? !problem && <p role="status" style={words()}>Reading…</p>
          : !waiting(state) ? <p data-testid="his-phone-answered" style={words()}>There is nothing to answer any more.</p>
          : first && !more ? <p data-testid="his-phone-office-first" style={words()}>The school answers this one first. Take {name} and his phone to the school office.</p>
          : left <= 0 ? <p data-testid="his-phone-office-now" style={words()}>The office answers now. Take {name} and his phone to the school office.</p>
          : <>
            <TwoWords value={two} onChange={(v) => { setTwo(v); setProblem(""); }} label="His two words" hint={READ_OFF} disabled={busy} invalid={tries !== null && !!problem} testid="his-words"/>
            {his ? <div data-testid="his-phone-keeps-pin" style={{ display: "grid", gap: "8px" }}>
              <p style={words()}>It opens with the PIN he has now.</p>
              <button type="button" className="pressBtn" disabled={busy} data-testid="his-phone-new-pin" onClick={() => { setKeep(false); setProblem(""); }} style={quietPill()}>Choose a new PIN</button>
            </div> : <>
              {more && state.locked && <p style={words()}>His PIN is locked, so choose a new one with him.</p>}
              <TwoPins onPin={(p) => { setPin(p); if (p) setProblem(""); }} disabled={busy} label={more ? "Choose his new PIN" : "Choose his PIN"}/>
              {more && !state.locked && <button type="button" className="pressBtn" disabled={busy} data-testid="his-phone-keep-pin" onClick={() => { setKeep(true); setPin(null); setProblem(""); }} style={quietPill()}>Keep the PIN he has</button>}
            </>}
            <button type="button" className="pressBtn" disabled={busy || !ready} data-testid="his-phone-yes" onClick={yes} style={button(mainPill(), busy || !ready)}>Yes, this is his phone</button>
          </>)}
        {step === "done" && <p role="status" data-testid="his-phone-done" style={words(17)}>{more ? afterAdded(name, !keep) : afterYes(name, open)}</p>}
        {problem && <p role="alert" data-testid="his-phone-problem" style={{ ...words(), fontWeight: 600 }}>{problem}</p>}
        <button type="button" className="pressBtn" data-testid="his-phone-close" onClick={inside ? back : onClose} style={quietPill()}>
          {step === "done" ? "Done" : inside ? "Back" : "Not now"}</button>
      </div>
    </div>, document.body);
}

/** When a phone last opened his page, or that it never has. @param {any} p */
const opened = (p) => (p.openedAt ? `last opened ${longDate(p.openedAt)}` : "not opened yet");

/** `onGives`: whether "Give him his own sign-in" shows, so that the panel does not ask the same thing twice. @param {{ child: { id: string }, name: string, onChanged: () => void, onGives: (gives: boolean) => void, allow: (() => Promise<boolean>) | null }} p */
export function BoysPhone({ child, name, onChanged, onGives, allow }) {
  const [s, setS] = useState(/** @type {any} */ (undefined)), [nonce, setNonce] = useState(0);
  const [over, setOver] = useState(/** @type {"ask" | "words" | "more" | "more-words" | null} */ (null));
  const [choosing, setChoosing] = useState(false), [pin, setPin] = useState(/** @type {string | null} */ (null));
  const [removing, setRemoving] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false), [said, setSaid] = useState(/** @type {{ bad: boolean, words: string } | null} */ (null));
  useEffect(() => {
    let off = false;
    api(`/api/players/${child.id}/phone`).then((r) => { if (!off) setS(r); }, (e) => { if (!off) setS(e?.status === 403 ? null : "failed"); });
    return () => { off = true; };
  }, [child.id, nonce]);
  const gives = !!s && s !== "failed" && !s.claim && !s.refusal;
  useEffect(() => { if (s !== undefined) onGives(gives); }, [s, gives, onGives]);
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
        {!s.opened && <Line testid="boys-phone-school-next">{s.schoolSaid ? "You and the school have both said yes. The office has one thing left to do before his page opens." : `You said yes. The school has to see his phone too: ${name} shows his two words to his coach, or at the school office.`}</Line>}
        {s.locked && <Line strong testid="boys-phone-locked">Five wrong PINs were typed, so his phone is locked. Choose a new PIN with him.</Line>}
        {s.phones.length === 0
          ? <Line testid="boys-phone-gone">{s.opened ? "No phone opens his page now. Add one here, with him beside you." : "The phone you set up for him was removed."}</Line>
          : <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: T.space.sm }}>
            {s.phones.map((/** @type {any} */ p) => (
              <li key={p.key} data-testid="boys-phone-row" style={{ display: "grid", gap: T.space.xs, padding: T.space.md, borderRadius: T.radius.md, border: `1px solid ${T.line.normal}` }}>
                <span style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, overflowWrap: "anywhere" }}>{p.name}</span>
                <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>Added by {p.addedBy ?? "a parent"} on {longDate(p.addedAt)}, {opened(p)}</span>
                {p.asked && removing !== p.key && <Line strong testid="boys-phone-asked">{p.asked === "you" ? "Is this his phone? It opens nothing until you say so." : OTHERS_SAY}</Line>}
                {removing === p.key ? <>
                  <Line>{s.opened ? "Remove this phone? His page stops opening on it at once. You can add another one here." : "Remove this phone? It signs him in no more."}</Line>
                  <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
                    <Action primary disabled={busy} onClick={() => send(`/api/players/${child.id}/phone/remove`, { key: p.key }, "Removed. That phone opens his page no more.")} testid="boys-phone-remove-yes">Remove this phone</Action>
                    <Action disabled={busy} onClick={() => setRemoving(null)} testid="boys-phone-remove-no">Keep it</Action>
                  </div>
                </> : <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
                  {p.asked === "you" && <Action primary disabled={busy} onClick={() => send(`/api/players/${child.id}/phone/his`, { key: p.key }, "Saved. That phone opens his page again.")} testid="boys-phone-his">Yes, it is his</Action>}
                  <Action disabled={busy} onClick={() => { setSaid(null); setChoosing(false); setRemoving(p.key); }} testid="boys-phone-remove">Remove this phone</Action>
                </div>}
              </li>
            ))}
          </ul>}
        {s.opened && s.phones.length > 0 && <Line quiet testid="boys-phone-sixty">A phone he doesn't open for 60 days stops, and you add it again here.</Line>}
        {s.phones.length > 0 && !removing && (choosing ? <div role="group" aria-label="New PIN" style={{ display: "grid", gap: T.space.md }}>
          <TwoPins onPin={setPin} disabled={busy} label="Choose his new PIN"/>
          <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
            <Action primary disabled={busy || !pin} onClick={() => send(`/api/players/${child.id}/phone/pin`, { pin }, "Saved. His phone asks for the new PIN now.")} testid="boys-phone-pin-save">Save</Action>
            <Action disabled={busy} onClick={() => { setChoosing(false); setPin(null); setSaid(null); }} testid="boys-phone-pin-cancel">Cancel</Action>
          </div>
        </div> : <div><Action primary={s.locked} disabled={busy} onClick={() => { setSaid(null); setChoosing(true); }} testid="boys-phone-new-pin">New PIN</Action></div>)}
        {!s.opened && s.phones.length === 0 && !s.refusal && <div><Action primary onClick={() => setOver("ask")} testid="boys-phone-start-again">Start again with a new code</Action></div>}
        {s.add?.waits && <>
          <Line testid="boys-phone-new-waits">{name}'s new phone ({s.add.waits.name}) waits for the two words it shows.</Line>
          <div><Action primary onClick={() => setOver("more-words")} testid="boys-phone-new-words">Type its two words</Action></div>
        </>}
        {s.add && !removing && !choosing && (s.add.refusal ? <Line quiet testid="boys-phone-add-no">{herRefusal(s.add.refusal, name)}</Line>
          : <div><Action primary={s.phones.length === 0 && !s.add.waits} disabled={busy} onClick={() => { setSaid(null); setOver("more"); }} testid="boys-phone-add">Add a phone</Action></div>)}
      </>}
      {said && <div role={said.bad ? "alert" : "status"}><Line testid="boys-phone-said">{said.words}</Line></div>}
      {over && <HisPhone player={child} name={name} from={over === "words" || over === "more-words" ? "words" : "ask"} more={over.startsWith("more")} allow={allow} onClose={() => { setOver(null); again(); }}/>}
    </div>
  );
}
