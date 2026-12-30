import { useCallback, useEffect, useId, useRef, useState } from "react";
import { D, T } from "../design/tokens.js";
import { profile } from "../lib/session.js";
import { onStep } from "../lib/secondStep.js";
import { addressSet, inThrees, isOwner, oneByOne, saidOf, setUpPhone, step } from "../lib/phoneStep.js";
import { StepAsk, StepButton, StepSaid, stepField } from "../ui/stepAsk.jsx";

// ══════════════════════════════════════════════════════
//  THE OWNER'S OWN PHONE, IN ONE PATH
//
//  Whatever he pressed was refused because his phone is not set up, not
//  confirmed or not touched. The way through is drawn there, under the button:
//  set it up, confirm it, touch it, and back to the button, with what he typed
//  still on the screen. The server decides every step, and none of its rules
//  is known here but one, said before he starts: the secret confirms only a
//  phone set up in the same sign-in, so it is done in one sitting.
// ══════════════════════════════════════════════════════
const P = () => ({ margin: 0, fontFamily: D.body, fontSize: "13px", lineHeight: 1.55, color: D.textPrimary });
const ROW = /** @type {const} */ ({ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" });

/** The refusals this path answers. @param {any} e */
export const isPhoneFirst = (e) => e?.code === "pass_first" || e?.code === "not_confirmed";

/**
 * What a screen with such a button holds: whether the path is open, and, once
 * the phone is touched, that the button may be pressed again, with the focus on it.
 * @param {string} button  the test id of the button he pressed
 */
export function usePhoneFirst(button) {
  const [open, setOpen] = useState(false), [ready, setReady] = useState(false);
  const was = useRef(false);
  was.current = open;
  useEffect(() => onStep((n) => {
    if (n === "passed" && was.current) { setOpen(false); setReady(true); }
    if (n === "ended" || n === "locked" || n === "away") setReady(false);
  }), []);
  useEffect(() => { if (ready) /** @type {HTMLElement | null} */ (document.querySelector(`[data-testid="${button}"]`))?.focus(); }, [ready, button]);
  /** At each press, and at each refusal. @param {any} [e] */
  const ask = useCallback((e) => { setReady(false); setOpen(isPhoneFirst(e)); }, []);
  return { open, ready, ask };
}

/** Beside the button, once his phone is touched. @param {{ on: boolean, children: import("react").ReactNode, testId?: string }} p */
export const PhoneReady = ({ on, children, testId = "phone-ready" }) => (on
  ? <p role="status" data-testid={testId} style={{ ...P(), fontWeight: 700 }}>Your phone is ready. Now press {children} again.</p> : null);

/** His secret, typed from paper: sent once, and dropped from the page whatever the answer. @param {{ onDone: () => void, onAgain?: () => void }} p */
export function OwnerSecret({ onDone, onAgain }) {
  const id = useId();
  const [secret, setSecret] = useState(""), [said, setSaid] = useState(""), [busy, setBusy] = useState(false);
  const send = async (/** @type {import("react").FormEvent} */ e) => {
    e.preventDefault();
    if (busy) return;
    if (!secret.trim()) { setSaid("Type the secret from your paper."); return; }
    setBusy(true); setSaid("");
    const typed = secret;
    setSecret("");
    try { await step("owner-confirm", { secret: typed }); onDone(); }
    catch (/** @type {any} */ x) {
      if (x?.code === "set_up_first" && onAgain) onAgain();
      else setSaid(x?.code === "not_permitted" ? "That is not the secret. Type it again from your paper." : saidOf(x));
    }
    setBusy(false);
  };
  return (
    <form onSubmit={send} autoComplete="off" data-testid="owner-secret" style={{ display: "grid", gap: "8px" }}>
      <label htmlFor={id} style={P()}>Your phone is waiting. If another owner can confirm it on a call, ask them. If you are the only one, type your phone's secret from paper. It works once: put a new one on the server after.</label>
      <div style={ROW}>
        <input id={id} type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" maxLength={400} data-testid="owner-secret-box" style={{ ...stepField(), maxWidth: "360px" }}/>
        <StepButton type="submit" first lime busy={busy} testId="owner-secret-go">Confirm my phone</StepButton>
      </div>
      <StepSaid testId="owner-secret-said">{said}</StepSaid>
    </form>
  );
}

const STEPS = ["Set it up", "Confirm it", "Touch it"];
/** Where he is, of three. @param {{ at: number }} p */
const Where = ({ at }) => (
  <ol data-testid="phone-steps" data-at={at} style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px", fontFamily: D.head, fontSize: "12px", fontWeight: 700 }}>
    {STEPS.map((s, i) => (
      <li key={s} aria-current={i === at ? "step" : undefined} style={{ display: "grid", justifyItems: "center", textAlign: "center", gap: "4px", color: i === at ? D.textPrimary : D.textMuted }}>
        <span aria-hidden="true" style={{ width: "22px", height: "22px", borderRadius: "50%", display: "grid", placeItems: "center", boxSizing: "border-box",
          border: `1px solid ${i === at ? T.light.chosenEdge : D.borderMed}`, background: i === at ? T.light.chosen : "transparent" }}>{i < at ? "✓" : i + 1}</span>
        {s}{i < at && <span className="sr-only">, done</span>}
      </li>
    ))}
  </ol>
);

/**
 * The path itself, for an owner. `back` is what he goes back to, in words: the
 * button's own. With `onDone` it stops once the phone is confirmed, and there
 * is nothing to touch it for.
 * @param {{ testId: string, back?: string, onDone?: () => void }} p
 */
export function PhoneFirst({ testId, back = "", onDone }) {
  const [mine, setMine] = useState(/** @type {any} */ (null)), [address, setAddress] = useState(true);
  const [shown, setShown] = useState(/** @type {{ digits: string } | null} */ (null)), [again, setAgain] = useState(false);
  const [busy, setBusy] = useState(false), [said, setSaid] = useState("");
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  const read = useCallback(async () => {
    setSaid("");
    try { const [k, yes] = await Promise.all([step("key"), addressSet()]); setMine(k); setAddress(yes); return k; }
    catch (e) { setSaid(saidOf(e)); return null; }
  }, []);
  useEffect(() => { void read(); }, [read]);
  const confirmed = (/** @type {any} */ k) => (k?.roles ?? []).some((/** @type {any} */ r) => isOwner([{ role: r.role, school: r.schoolId }]) && r.confirmed);
  const at = !mine ? -1 : !mine.setUp || again ? 0 : !confirmed(mine) ? 1 : 2;
  // Each step takes the focus as it comes, and is brought into view: on a phone it opens under the fold.
  useEffect(() => {
    if (at < 0) return;
    const still = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    box.current?.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
    box.current?.focus({ preventScroll: true });
  }, [at]);
  const setUp = async () => {
    setBusy(true); setSaid("");
    try {
      const u = profile()?.user;
      setShown(await setUpPhone({ id: u?.id ?? "", name: u?.name ?? "SCRBRD", email: u?.email }));
      setAgain(false); await read();
    } catch (e) { setSaid(saidOf(e)); }
    setBusy(false);
  };
  const look = async () => {
    const k = await read();
    if (!k) return;
    if (!confirmed(k)) { setSaid("Not confirmed yet."); return; }
    onDone?.();
  };
  return (
    <div ref={box} tabIndex={-1} role="group" aria-label="Your own phone" data-testid={testId} data-at={at}
      style={{ display: "grid", gap: "12px", padding: "14px", border: `1px solid ${T.line.strong}`, borderRadius: D.md, minWidth: 0, outline: "none" }}>
      {!mine && !said && <p role="status" style={P()}>Asking the server…</p>}
      {mine && <Where at={at}/>}
      {at === 0 && !address && <p role="status" data-testid={`${testId}-no-address`} style={P()}>This server has no address set for phones yet, so nothing can be set up here.</p>}
      {at === 0 && address && <>
        {again && <p role="status" data-testid={`${testId}-again`} style={{ ...P(), fontWeight: 700 }}>The secret only confirms a phone set up in this same sign-in, and yours was set up in an earlier one. Set it up again here. The secret was not used.</p>}
        <p style={P()} data-testid={`${testId}-need`}><strong>Have the paper with your phone's secret beside you before you start.</strong> If another owner is going to confirm it on a call, you don't need the paper.</p>
        <p style={P()}>Do it in one sitting. If you sign out, refresh or close SCRBRD before the end, you start again. {back ? `You come back to ${back}, and what you typed stays.` : ""}</p>
        <p style={P()}>You use the same fingerprint, face or PIN that unlocks your phone. SCRBRD never sees it.</p>
        <span><StepButton first busy={busy} lime testId={`${testId}-set-up`} onClick={setUp}>Set up this phone</StepButton></span>
        <p style={{ ...P(), fontSize: "12px", color: D.textSecondary }}>On a computer, choose its own fingerprint, face or PIN, or choose a phone and scan the square with it.</p>
      </>}
      {at === 1 && <>
        <OwnerSecret onDone={() => { void read(); onDone?.(); }} onAgain={() => setAgain(true)}/>
        {shown && <p style={P()} data-testid={`${testId}-digits`}>If another owner rings you, read out <span className="sr-only">{oneByOne(shown.digits)}</span><strong aria-hidden="true" style={{ fontFamily: D.mono, fontSize: "18px", whiteSpace: "nowrap" }}>{inThrees(shown.digits)}</strong>, good for 15 minutes.</p>}
        <span><StepButton testId={`${testId}-check`} onClick={look}>Has it been confirmed?</StepButton></span>
      </>}
      {at === 2 && !onDone && <>
        <p style={P()}>Your phone is confirmed. Touch it, then press {back || "it"} again.</p>
        <StepAsk lime testId={testId}/>
      </>}
      <StepSaid testId={`${testId}-why`}>{said}</StepSaid>
    </div>
  );
}
