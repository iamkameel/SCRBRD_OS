import { useCallback, useEffect, useId, useRef, useState } from "react";
import { D, T } from "../design/tokens.js";
import { ROLES } from "../design/roles.js";
import { useLive } from "../lib/live.js";
import { api } from "../lib/api.js";
import { profile } from "../lib/session.js";
import { confirmerWord, confirmerWords, onStep, whoIsAsked } from "../lib/secondStep.js";
import { clockWords, confirmsOthers, dayOf, inThrees, isOwner, oneByOne, passWithCode, passWithPhone, saidOf, setUpPhone, step } from "../lib/phoneStep.js";
import { StepAsk, CodeForm, StepButton, StepSaid, stepField } from "../ui/stepAsk.jsx";
import { SECOND_STEP_EXEMPT } from "@scrbrd/policy/roles";
import { OwnerSecret } from "./phoneFirst.jsx";

const P = () => ({ margin: 0, fontFamily: D.body, fontSize: "14px", lineHeight: 1.55, color: D.textPrimary });
const SMALL = () => ({ ...P(), fontSize: "12px", color: D.textSecondary });
const ROW = /** @type {const} */ ({ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" });

function Part({ title, testId, children }) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-testid={testId} style={{ background: D.surf1, border: `1px solid ${D.border}`, borderRadius: D.lg, padding: "16px", display: "grid", gap: "12px", minWidth: 0 }}>
      <h3 id={id} style={{ margin: 0, fontFamily: D.head, fontSize: "15px", color: D.textPrimary }}>{title}</h3>
      {children}
    </section>
  );
}

/**
 * Your phone (Settings): the person's own, for the second sign-in step. Set it
 * up, read six digits out on a call, print eight spare codes, and what to do
 * without it. The digits and the codes live in this screen's state alone and
 * go with it. Under it, for somebody who confirms others, the phones waiting.
 * @param {{ onSignOut?: () => void }} p
 */
export function YourPhone({ onSignOut }) {
  const who = whoIsAsked().assignments, owner = isOwner(/** @type {any} */ (who));
  const [mine, setMine] = useState(/** @type {any} */ (null)), [said, setSaid] = useState(""), [busy, setBusy] = useState("");
  const [shown, setShown] = useState(/** @type {{ digits: string, digitsUntil: string } | null} */ (null));
  const [codes, setCodes] = useState(/** @type {string[] | null} */ (null)), [gone, setGone] = useState(false);
  // Her roles, and whose call confirms each: the server's own answer.
  const roles = /** @type {import("../lib/secondStep.js").StepRole[]} */ (mine?.roles ?? []), waits = roles.filter((r) => !r.confirmed);
  const confirmer = confirmerWords([], roles) ?? "whoever confirms you";
  /** A number is good for one role: used, or ended by wrong tries, it is taken down. */
  const heard = useCallback((/** @type {any} */ k) => { setMine(k); if (!k.digitsUntil) setShown(null); }, []);
  const read = useCallback(() => step("key").then((k) => { heard(k); setSaid(""); }, (e) => setSaid(saidOf(e))), [heard]);
  useEffect(() => { read(); }, [read]);
  // The digits are good for fifteen minutes, and are taken down when they end.
  useEffect(() => {
    if (!shown) return undefined;
    const t = setTimeout(() => { setShown(null); setSaid("Those six numbers have ended. Show new ones when you are on the call."); }, Math.max(0, Date.parse(shown.digitsUntil) - Date.now()));
    return () => clearTimeout(t);
  }, [shown]);
  // While they are up, she is on a call: look every few seconds whether they were used.
  const left = waits.length;
  useEffect(() => {
    if (!shown) return undefined;
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      step("key").then((k) => {
        heard(k);
        if (!k.digitsUntil && k.roles.filter((/** @type {any} */ r) => !r.confirmed).length >= left) setSaid("Those six numbers have ended. Show new ones when you are on the call.");
      }, () => { /* the next look says */ });
    }, 6000);
    return () => clearInterval(t);
  }, [shown, left, heard]);
  const does = (/** @type {string} */ what, /** @type {() => Promise<void>} */ fn) => async () => {
    setBusy(what); setSaid("");
    try { await fn(); } catch (e) { setSaid(saidOf(e)); }
    setBusy("");
  };
  const setUp = does("set-up", async () => {
    const u = profile()?.user;
    const r = await setUpPhone({ id: u?.id ?? "", name: u?.name ?? "SCRBRD", email: u?.email });
    setShown(r); await read();
  });
  /** Something that needs the phone touched first: touched once, in the same press. */
  const touched = async (/** @type {string} */ route) => {
    try { return await step(route, {}); } catch (/** @type {any} */ e) { if (e.code !== "pass_first") throw e; }
    await passWithPhone();
    return step(route, {});
  };
  if (gone) return (
    <Part title="Your phone is switched off" testId="phone-gone">
      <p role="status" style={P()}>You are signed out everywhere, the scoring pad too. Sign in again, then set up your new phone here. {cap(confirmer)} confirms it on a call.</p>
      <span><StepButton first testId="phone-gone-signin" onClick={() => onSignOut?.()}>Sign in again</StepButton></span>
    </Part>
  );
  const state = !mine ? "asking" : !mine.setUp ? "none" : mine.waiting ? "waiting" : "confirmed";
  return (
    <div style={{ display: "grid", gap: "16px" }} data-testid="your-phone" data-state={state}>
      <Part title={state === "confirmed" ? waits.length ? "Confirmed, but not for every role" : "Your phone is set up and confirmed" : state === "waiting" ? "Waiting to be confirmed" : "Set up your phone"} testId="phone-mine">
        {state === "asking" && !said && <p role="status" style={SMALL()}>Asking the server…</p>}
        {state === "none" && <>
          <p style={P()}>You use the same fingerprint, face or PIN that unlocks your phone. SCRBRD never sees it. A touch opens children's private records for 15 minutes.</p>
          <p style={P()}>At the end you are shown six numbers. {owner ? "Another owner confirms them on a call, or you type your phone's secret from paper, here." : roles.length > 1 ? "Read them out when you are rung." : `Read them out when ${confirmer} rings you.`}</p>
          {roles.length > 1 && <Roles roles={roles}/>}
          {owner && <p style={{ ...P(), fontWeight: 700 }}>Have the paper with your phone's secret beside you before you start, and do it in one sitting. If you sign out, refresh or close SCRBRD before the end, you start again.</p>}
          <span><StepButton first busy={busy === "set-up"} testId="phone-set-up" onClick={setUp}>Set up this phone</StepButton></span>
          <p style={SMALL()}>On an office computer, choose its own fingerprint, face or PIN, or choose a phone and scan the square with it.</p>
        </>}
        {state === "confirmed" && <p style={P()}>Touch it to open a child's private records. It lasts 15 minutes, then asks again.</p>}
        {(state === "waiting" || (state === "confirmed" && waits.length > 0)) && <>
          {shown ? (
            <div role="status" data-testid="phone-digits">
              <p style={P()}>Read these six numbers out when they ring you:</p>
              <span className="sr-only" data-testid="phone-digits-spoken">{oneByOne(shown.digits)}</span>
              <span aria-hidden="true" data-testid="phone-digits-shown" style={{ display: "block", margin: "10px 0", fontFamily: D.mono, fontSize: "44px", lineHeight: 1.1, fontWeight: 700, letterSpacing: "0.04em", color: D.textPrimary, whiteSpace: "nowrap" }}>{inThrees(shown.digits)}</span>
              <p style={SMALL()}>Good for 15 minutes, until {clockWords(shown.digitsUntil)}. Read them only to somebody whose voice you know.</p>
            </div>
          ) : state === "waiting" && <p style={P()}>Your phone is set up. It opens nothing until it is confirmed on a call.</p>}
          {roles.length > 1 ? <>
            <Roles roles={roles}/>
            {waits.length > 0 && <p style={SMALL()}>Six numbers are good for one role. Show new digits for each call.</p>}
          </> : <p style={P()} data-testid="phone-who">{waitsWords(roles[0])}</p>}
          {owner && state === "waiting" && <OwnerSecret onDone={read}/>}
          <div style={ROW}>
            <StepButton first={!shown} busy={busy === "digits"} testId="phone-new-digits" onClick={does("digits", async () => { setShown(await touched("digits")); })}>Show new digits</StepButton>
            <StepButton testId="phone-check" onClick={read}>Has it been confirmed?</StepButton>
            {state === "waiting" && <StepButton busy={busy === "set-up"} testId="phone-again" onClick={setUp}>Set up a different phone</StepButton>}
          </div>
        </>}
        <StepSaid testId="phone-said">{said}</StepSaid>
      </Part>
      {state === "confirmed" && (codes ? <Codes codes={codes} onDone={() => setCodes(null)}/> : (
        <Part title="Eight spare codes" testId="phone-codes">
          <p style={P()}>Each opens records once, for 15 minutes, when your phone is not with you. Printing new ones ends the old eight.</p>
          <span><StepButton first busy={busy === "codes"} testId="phone-print" onClick={does("codes", async () => { setCodes((await touched("codes")).codes); })}>Show eight codes to print</StepButton></span>
        </Part>
      ))}
      {state === "confirmed" && <Without confirmer={confirmer} onGone={() => { setCodes(null); setGone(true); }}/>}
      {confirmsOthers(who) && <Waiting/>}
    </div>
  );
}
const cap = (/** @type {string} */ s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Whose call one role waits for. @param {import("../lib/secondStep.js").StepRole | undefined} r */
const waitsWords = (r) => r && isOwner([r]) ? "Another owner confirms it. If there is none, type your phone's secret from paper." : (!r || confirmerWord(r.confirmer) ? `Waiting for ${confirmerWord(r?.confirmer) ?? "whoever confirms you"} to ring you and confirm it.`
  : "Nobody can confirm it today. Tell SCRBRD's owner.");
/** One line for each role the step asks: which, where, and confirmed or whose call it waits for. @param {{ roles: import("../lib/secondStep.js").StepRole[] }} p */
const Roles = ({ roles }) => (
  <ul data-testid="phone-roles" style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: "8px" }}>
    {roles.map((r) => (
      <li key={`${r.role} ${r.schoolId}`} data-testid="phone-role" data-role={r.role} data-confirmed={r.confirmed} style={{ ...P(), borderLeft: `3px solid ${r.confirmed ? T.line.normal : T.line.strong}`, paddingLeft: "10px", overflowWrap: "anywhere" }}>
        <strong>{roleWord(r.role)}{r.school ? `, ${r.school}` : ""}</strong><br/>{r.confirmed ? "Confirmed." : waitsWords(r)}
      </li>
    ))}
  </ul>
);

/** The eight, once: on this page and on paper, and nowhere after. */
function Codes({ codes, onDone }) {
  const head = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  useEffect(() => { head.current?.focus(); }, []);
  return (
    <section className="os-print-area" data-testid="phone-codes-sheet" style={{ background: D.surf1, border: `1px solid ${D.border}`, borderRadius: D.lg, padding: "16px", display: "grid", gap: "12px" }}>
      <h3 ref={head} tabIndex={-1} style={{ margin: 0, fontFamily: D.head, fontSize: "15px", outline: "none" }}>Your eight spare codes for SCRBRD</h3>
      <p style={{ margin: 0, fontFamily: D.body, fontSize: "14px", lineHeight: 1.55 }}>Keep them with you, not in the office safe. Each works once.</p>
      <ol style={{ margin: 0, paddingLeft: "28px", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: "10px 24px", fontFamily: D.mono, fontSize: "18px" }}>
        {codes.map((c) => <li key={c} data-testid="phone-code">{c}</li>)}
      </ol>
      <p className="os-print-hide" style={P()}>They are shown this once.</p>
      <div className="os-print-hide" style={ROW}>
        <StepButton first testId="phone-codes-print" onClick={() => window.print()}>Print</StepButton>
        <StepButton testId="phone-codes-done" onClick={onDone}>I have them</StepButton>
      </div>
    </section>
  );
}

/** At home, or lost: two different things, each with what happens next. */
function Without({ confirmer, onGone }) {
  const [at, setAt] = useState(""), [open, setOpen] = useState(false);
  return (
    <Part title="When your phone is not with you" testId="phone-without">
      <div style={ROW}>
        <StepButton testId="phone-at-home" aria-expanded={at === "home"} onClick={() => { setOpen(false); setAt(at === "home" ? "" : "home"); }}>My phone is at home</StepButton>
        <StepButton testId="phone-lost" aria-expanded={at === "lost"} onClick={() => setAt(at === "lost" ? "" : "lost")}>It is lost</StepButton>
      </div>
      {at === "home" && <>
        <p style={P()}>Use a printed code. It opens records for 15 minutes, and your phone stays set up. It cannot give anybody a role or print more codes.</p>
        {open ? <p role="status" data-testid="phone-code-open" style={P()}>Open for 15 minutes. That code is used up: cross it out.</p>
          : <CodeForm go="Open" testId="phone-home-code" onCode={async (c) => { await passWithCode(c); setOpen(true); }}/>}
      </>}
      {at === "lost" && <>
        <p style={P()}>A printed code switches the lost phone off at once. It signs you out everywhere, the scoring pad too, so do not do it during play. You then set up a new phone, and {confirmer} confirms it on a call.</p>
        <p style={P()}>No codes? Ring {confirmer} on a number you already have. They can switch it off for you.</p>
        <CodeForm go="Switch it off" danger testId="phone-lost-code" onCode={async (c) => { await step("lost", { code: c }); onGone(); }}/>
      </>}
    </Part>
  );
}

/** The phones the caller may confirm, each for one role at one school, and ending a lost one. */
function Waiting() {
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null)), [said, setSaid] = useState(""), [done, setDone] = useState("");
  const read = useCallback(() => step("waiting").then((r) => { setRows(r.rows); setSaid(""); }, (e) => setSaid(saidOf(e))), []);
  useEffect(() => { read(); }, [read]);
  return (
    <Part title="Phones to confirm" testId="phones-waiting">
      <p style={P()}>Ring a number you already have, never one they send you today. Ask for the six numbers on their screen, and type what you hear.</p>
      {rows?.length === 0 && <p style={SMALL()} data-testid="phones-none">Nobody is waiting for you to confirm a phone.</p>}
      {done && <p role="status" data-testid="phones-done" style={P()}>{done}</p>}
      {rows?.map((w) => <One key={`${w.keyId} ${w.role} ${w.schoolId}`} w={w} onDone={(/** @type {string} */ t) => { setDone(t); read(); }}/>)}
      <StepSaid testId="phones-said">{said}</StepSaid>
      <span><StepButton testId="phones-again" onClick={() => { setDone(""); read(); }}>Look again</StepButton></span>
      <LostFor/>
    </Part>
  );
}
/** Why the only owner may not confirm this one: he is shown it, for there may be nobody else. @type {Record<string, string>} */
const RULED_OUT = {
  you_issued_a_code: "You gave them a sign-in code in the last 30 days, so you can't confirm this phone until 30 days have passed.",
  you_confirmed_the_sign_in: "You confirmed their Google sign-in in the last 30 days, so you can't confirm this phone until 30 days have passed.",
};
const roleWord = (/** @type {string} */ r) => ROLES[/** @type {keyof typeof ROLES} */ (r)]?.label ?? r;

function One({ w, onDone }) {
  const id = useId();
  const [digits, setDigits] = useState(""), [said, setSaid] = useState(""), [first, setFirst] = useState(false), [busy, setBusy] = useState(""), [sure, setSure] = useState(false);
  useEffect(() => onStep((n) => { if (n === "passed") { setFirst(false); setSaid(""); } }), []);
  const send = async (/** @type {"confirm" | "refuse"} */ what) => {
    setBusy(what); setSaid("");
    try {
      await step(what, { keyId: w.keyId, role: w.role, schoolId: w.schoolId, ...(what === "confirm" ? { digits: digits.replace(/\D/g, "") } : {}) });
      setDigits("");
      onDone(what === "confirm" ? `${w.name}'s phone is confirmed.` : `${w.name}'s phone was refused and switched off. They are signed out everywhere.`);
      return;
    } catch (/** @type {any} */ e) {
      setFirst(e.code === "pass_first");
      const left = e.data?.triesLeft;
      if (e.code !== "pass_first") setDigits("");
      setSaid(e.code === "pass_first" ? "Touch your own phone first, then press it again." : saidOf(e) + (left > 0 ? ` ${left} ${left === 1 ? "try" : "tries"} left.` : ""));
    }
    setBusy("");
  };
  const whom = <>
    <p style={{ ...P(), fontWeight: 700, overflowWrap: "anywhere" }}>{w.name}, {roleWord(w.role)}{w.school ? `, ${w.school}` : ""}</p>
    <p style={SMALL()}>{w.appointedBy ? `Given this role by ${w.appointedBy}` : "Given this role"}{w.appointedAt ? ` on ${dayOf(w.appointedAt)}` : ""}. Phone set up {dayOf(w.keyMadeAt)} at {clockWords(w.keyMadeAt)}{w.deviceName ? `, ${w.deviceName}` : ""}.</p>
  </>;
  if (w.refusal) return (
    <div data-testid="phone-row-ruled-out" data-person={w.personId} style={{ borderTop: `1px solid ${T.line.normal}`, paddingTop: "12px", display: "grid", gap: "10px", minWidth: 0 }}>
      {whom}<p style={P()}>{RULED_OUT[w.refusal] ?? "You cannot confirm this."}</p>
    </div>
  );
  return (
    <form data-testid="phone-row" data-person={w.personId} onSubmit={(e) => { e.preventDefault(); if (busy) return; if (digits.replace(/\D/g, "").length !== 6) { setSaid("Type all six numbers."); return; } send("confirm"); }}
      style={{ borderTop: `1px solid ${T.line.normal}`, paddingTop: "12px", display: "grid", gap: "10px", minWidth: 0 }}>
      {whom}
      {w.firstOfficer && <p style={P()} data-testid="phone-row-first-officer">You confirm the school's first safeguarding officer only. That officer then confirms the other.</p>}
      {!w.numberLive && <p style={P()} data-testid="phone-row-no-number">They have no numbers to read out now. Ask them to press Show new digits.</p>}
      <label htmlFor={id} style={P()}>The six numbers you hear</label>
      <div style={ROW}>
        <input id={id} value={digits} onChange={(e) => setDigits(e.target.value)} inputMode="numeric" autoComplete="off" maxLength={9} data-testid="phone-row-digits" style={{ ...stepField(), maxWidth: "160px" }}/>
        <StepButton type="submit" first busy={busy === "confirm"} testId="phone-row-confirm">Confirm</StepButton>
        <StepButton testId="phone-row-refuse" onClick={() => setSure(!sure)} aria-expanded={sure}>Refuse</StepButton>
      </div>
      {sure && <div style={ROW}>
        <p style={P()}>If it is not them, or they did not set one up, refuse it. That switches it off and signs them out everywhere, the scoring pad too.</p>
        <StepButton danger busy={busy === "refuse"} testId="phone-row-refuse-yes" onClick={() => send("refuse")}>Refuse this phone</StepButton>
      </div>}
      <StepSaid testId="phone-row-said">{said}</StepSaid>
      {first && <StepAsk testId="phone-row-first"/>}
    </form>
  );
}

/** A lost phone, ended for somebody on a call. Whom she may, the server decides: this only lists the people she can already see. */
function LostFor() {
  const id = useId(), me = profile()?.user?.id;
  const [again, setAgain] = useState(0);
  const { rows: users } = useLive("users", "", again);
  const [officers, setOfficers] = useState(/** @type {any[]} */ ([]));
  const [on, setOn] = useState(false), [whom, setWhom] = useState(""), [said, setSaid] = useState(""), [first, setFirst] = useState(false), [done, setDone] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => onStep((n) => { if (n === "passed") { setAgain((x) => x + 1); setFirst(false); setSaid(""); } }), []);
  useEffect(() => { if (on) api("/api/safeguarding/contacts").then((r) => setOfficers(r?.rows ?? []), () => {}); }, [on]);
  /** @type {Map<string, string>} */
  const people = new Map();
  for (const o of officers) if (o.personId) people.set(o.personId, `${o.name}, ${roleWord("dso")}`);
  for (const u of users) if (!SECOND_STEP_EXEMPT.includes(u.role)) people.set(u.id, `${u.name}, ${roleWord(u.role)}`);
  people.delete(me ?? "");
  const end = async () => {
    if (!whom) { setSaid("Choose who rang you."); return; }
    setBusy(true); setSaid("");
    try { await step("lost-for", { personId: whom }); setDone(`${people.get(whom)}: that phone is switched off, and they are signed out everywhere. Their new one will wait here for you.`); setWhom(""); setOn(false); }
    catch (/** @type {any} */ e) { setFirst(e.code === "pass_first"); setSaid(e.code === "pass_first" ? "Touch your own phone first, then press it again." : saidOf(e)); }
    setBusy(false);
  };
  return (
    <div style={{ borderTop: `1px solid ${T.line.normal}`, paddingTop: "12px", display: "grid", gap: "10px" }} data-testid="lost-for">
      <span><StepButton testId="lost-for-open" aria-expanded={on} onClick={() => { setDone(""); setOn(!on); }}>Somebody rang to say a phone is lost</StepButton></span>
      {done && <p role="status" data-testid="lost-for-done" style={P()}>{done}</p>}
      {on && <>
        <p style={P()}>Ring them back on a number you already have. This switches the phone off and signs them out everywhere, the scoring pad too, so not during play.</p>
        <label htmlFor={id} style={P()}>Whose phone</label>
        <select id={id} value={whom} onChange={(e) => setWhom(e.target.value)} data-testid="lost-for-who" style={{ ...stepField(), fontFamily: D.body, fontSize: "14px", letterSpacing: 0, maxWidth: "360px" }}>
          <option value="">Choose a person</option>
          {[...people].sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
        </select>
        <span><StepButton danger busy={busy} testId="lost-for-end" onClick={end}>Switch this phone off</StepButton></span>
        <StepSaid testId="lost-for-said">{said}</StepSaid>
        {first && <StepAsk testId="lost-for-first"/>}
      </>}
    </div>
  );
}
