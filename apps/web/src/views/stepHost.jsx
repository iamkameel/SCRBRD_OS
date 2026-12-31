import { useEffect, useRef, useState } from "react";
import { D, T } from "../design/tokens.js";
import { lockedAct, onStep, setAsk, stepOf } from "../lib/secondStep.js";
import { offerAsk, step } from "../lib/phoneStep.js";
import { refresh } from "../lib/notifications.js";
import { StepAsk, StepButton } from "../ui/stepAsk.jsx";
import { useBackCloses } from "../lib/steps.js";

/**
 * The second sign-in step beside the screens, for somebody whose role it is
 * for. It fills the ask, where the server has an address; offers it when an
 * act was refused, with nothing typed touched and the act left for the person
 * to press again; and covers a page that came back after five minutes hidden.
 * `onLocked` draws the page afresh, so that what was open on it is shut.
 * `covered`: the sign-in
 * is over the page (shell/SignInCover.jsx), and the two never show at once;
 * what was locked before it is locked after it.
 * @param {{ role: string, covered?: boolean, onLocked: () => void }} p
 */
export function StepHost({ role, covered = false, onLocked }) {
  const [act, setAct] = useState(false), [away, setAway] = useState(false), [ready, setReady] = useState(false);
  const from = useRef(/** @type {HTMLElement | null} */ (null)), curtain = useRef(/** @type {HTMLDivElement | null} */ (null));
  // Locked while he was away: the phone's Back takes nobody from under it.
  useBackCloses(away && !covered, null);
  const locked = useRef(onLocked);
  locked.current = onLocked;
  useEffect(() => {
    const off = onStep((news) => {
      if (news === "ready") setReady(true);
      if (news === "refused") { if (document.activeElement !== document.body) from.current = /** @type {HTMLElement} */ (document.activeElement); setAct(true); }
      if (news === "away") { from.current = /** @type {HTMLElement | null} */ (document.activeElement); setAct(false); setAway(true); }
      if (news === "locked") { setAct(false); locked.current(); }
      if (news === "passed") { setAct(false); setAway(false); }
      if (news === "passed" || news === "locked") refresh(role, { force: true })?.catch?.(() => {});
    });
    offerAsk().catch(() => {});
    return () => { off(); setAsk(null); };
  }, [role]);
  // The page under the curtain keeps what was typed on it, and can be neither read nor reached.
  useEffect(() => {
    if (!away || covered) return undefined;
    const others = [...(curtain.current?.parentElement?.children ?? [])].filter((el) => el !== curtain.current);
    for (const el of others) { /** @type {any} */ (el).inert = true; /** @type {HTMLElement} */ (el).style.visibility = "hidden"; }
    curtain.current?.focus();
    return () => {
      for (const el of others) { /** @type {any} */ (el).inert = false; /** @type {HTMLElement} */ (el).style.visibility = ""; }
      if (from.current?.isConnected) from.current.focus();
    };
  }, [away, covered]);
  const back = () => { if (from.current?.isConnected) from.current.focus(); };
  if (covered) return null;
  if (away) return (
    <div ref={curtain} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="step-away" data-testid="step-away"
      style={{ position: "fixed", inset: 0, zIndex: 400, background: D.bg, display: "grid", placeContent: "center", gap: "14px", padding: "16px", outline: "none" }}>
      <h2 id="step-away" style={{ margin: 0, fontFamily: D.head, fontSize: "18px", color: D.textPrimary }}>Locked while you were away</h2>
      <p style={{ margin: 0, maxWidth: "420px", fontFamily: D.body, fontSize: "14px", lineHeight: 1.5, color: D.textPrimary }}>
        This page was hidden for five minutes, or your sign-in ran out. Touch your phone to go on where you were. If you carry on locked, anything typed and not saved is lost.</p>
      <StepAsk testId="step-away"/>
      <span><StepButton testId="step-away-carry-on" onClick={() => { setAway(false); locked.current(); }}>Carry on locked</StepButton></span>
    </div>
  );
  if (!act || !ready) return null;
  return (
    <div role="region" aria-label="Locked" data-testid="step-act"
      style={{ position: "fixed", left: "16px", right: "16px", bottom: "calc(88px + env(safe-area-inset-bottom, 0px))", zIndex: 300, maxWidth: "560px", margin: "0 auto",
        background: T.surface.overlay, border: `1px solid ${T.line.strong}`, borderRadius: T.radius.lg, boxShadow: T.elevation.lg, padding: "12px 14px", display: "grid", gap: "10px" }}>
      <p role="status" style={{ margin: 0, fontFamily: D.body, fontSize: "13px", lineHeight: 1.5, color: D.textPrimary }}>{lockedAct()} What you typed is still there: press it again once it is open.</p>
      <span style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
        <StepAsk testId="step-act" onPassed={back}/>
        <StepButton testId="step-act-close" onClick={() => { setAct(false); back(); }}>Not now</StepButton>
      </span>
    </div>
  );
}

/** The one notice at the top of Home: the step is on for her, and she has no phone set up. The server says both. @param {{ onOpen: () => void }} p */
export function StepNotice({ onOpen }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let off = false;
    step("key").then((k) => { if (!off) setShow(!k.setUp && stepOf(k)?.state === "not_set_up"); }, () => {});
    return () => { off = true; };
  }, []);
  if (!show) return null;
  return (
    <section aria-label="Your phone" data-testid="step-notice" style={{ margin: "16px 16px 12px", padding: "12px 16px", background: D.surf1, border: `1px solid ${T.line.strong}`,
      borderRadius: D.lg, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px" }}>
      <p style={{ margin: 0, flex: "1 1 240px", fontFamily: D.body, fontSize: "13px", lineHeight: 1.5, color: D.textPrimary }}>
        Children's private records are locked until you set up your phone. It takes a few minutes and one call.</p>
      <StepButton first testId="step-notice-open" onClick={onOpen}>Set up your phone</StepButton>
    </section>
  );
}
