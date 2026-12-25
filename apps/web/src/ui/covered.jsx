import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { D, T } from "../design/tokens.js";
import { Icon } from "./iconCore.jsx";
import { readShared } from "../lib/api.js";
import { NOTICES_MAY, coveredWords, getAsk, isCovered, onStep, passedUntil, stepIn, whoIsAsked } from "../lib/secondStep.js";

// Only somebody the step asks ever draws these two, so neither is in the first download.
const StepAsk = lazy(() => import("./stepAsk.jsx").then((m) => ({ default: m.StepAsk })));
const UnionNumberHere = lazy(() => import("./unionNumber.jsx"));

/**
 * Focus stays where this stood while the screen reads again and draws the
 * record in its place: on the nearest part of the page still there.
 * @param {HTMLElement} el
 */
function keepPlace(el) {
  /** @type {HTMLElement[]} */
  const around = [];
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) around.push(p);
  const put = () => {
    if (document.activeElement && document.activeElement !== document.body) return;
    const at = around.find((p) => p.isConnected);
    if (!at) return;
    if (!at.hasAttribute("tabindex")) { at.tabIndex = -1; at.style.outline = "none"; }
    at.focus({ preventScroll: true });
  };
  for (const ms of [0, 100, 400, 1200, 3000]) setTimeout(put, ms);
}

/**
 * The caller's roles and who confirms each, asked of the server only where the
 * words say whose call a phone waits for.
 * @param {import("../lib/secondStep.js").SecondStep | null | undefined} step @returns {import("../lib/secondStep.js").StepRole[]}
 */
function useRoles(step) {
  const waits = step?.state === "waiting";
  const [roles, setRoles] = useState(/** @type {any[]} */ ([]));
  useEffect(() => {
    if (!waits) return undefined;
    let off = false;
    readShared("/api/second-step/key").then((r) => { if (!off) setRoles(r?.roles ?? []); }, () => { /* the words stand without it */ });
    return () => { off = true; };
  }, [waits]);
  return roles;
}

/**
 * KEPT SHUT, UNTIL THE SECOND SIGN-IN STEP IS PASSED.
 *
 * Drawn where a record would be, in a read's own place and look (ReadState).
 * It says how to open it and nothing of what is behind it: not a title, not a
 * name, not how many, and never "none", which is the one thing it cannot know.
 *
 * A safeguarding officer is told that notices may be waiting, always and with
 * no number: how many, and whether any, is behind the lock too.
 *
 * The button comes from lib/secondStep.js (setAsk) and is not drawn until
 * something fills it. `onRetry` is the screen's own re-read, run once passed,
 * whichever of a page's covered faces was pressed; focus then goes to where
 * this one stood. An officer is also given her union's number.
 *
 * @param {{ step: import("../lib/secondStep.js").SecondStep | null | undefined, onRetry?: () => void, compact?: boolean, onBoard?: boolean, testId?: string }} p
 */
export function Covered({ step, onRetry, compact = false, onBoard = false, testId = "covered" }) {
  const who = whoIsAsked();
  const officer = who.officer;
  const roles = useRoles(step);
  const [, drawAgain] = useState(0);
  const [passed, setPassed] = useState(false);
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  const retry = useRef(onRetry);
  retry.current = onRetry;
  useEffect(() => onStep((news) => {
    if (news === "passed") {
      if (box.current?.contains(document.activeElement)) keepPlace(box.current);
      setPassed(true);
      retry.current?.();
    }
    if (news !== "refused") drawAgain((n) => n + 1);
  }), []);
  if (!step) return null;
  // Passed, on a screen with no re-read of its own: say how to see it.
  const opened = !onRetry && (step.state === "stale" ? passedUntil() > 0 : step.state === "code" && passed);
  const ask = ["stale", "code"].includes(step.state) && !opened ? getAsk() : null;
  const ink = onBoard ? T.board.figure : D.textPrimary;
  return (
    <div ref={box} data-testid={testId} data-state="covered" data-step={step.state} role="status" style={{
      padding: compact ? "10px 14px" : "16px", textAlign: "left", fontFamily: D.body, fontSize: "13px", lineHeight: 1.5,
      color: ink, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px" }}>
      <span aria-hidden="true" style={{ fontSize: "18px", display: "inline-flex", color: onBoard ? ink : D.textMuted }}><Icon name="lock"/></span>
      <span style={{ display: "grid", gap: "2px", minWidth: 0 }}>
        <span data-testid={`${testId}-sentence`}>{opened ? "Unlocked. Close this and open it again." : coveredWords(step, roles)}</span>
        {officer && <span data-testid="covered-notices">{NOTICES_MAY}</span>}
      </span>
      {ask && <Suspense fallback={null}><StepAsk testId={testId}/></Suspense>}
      {officer && <Suspense fallback={null}><UnionNumberHere/></Suspense>}
    </div>
  );
}

/** The block, where a read (or an answer, or a refusal) had something kept shut; nothing at all otherwise. @param {{ from: any, only?: string[], onRetry?: () => void, compact?: boolean, testId?: string }} p */
export function CoveredWhere({ from, only = [], ...rest }) {
  if (!isCovered(from, ...only)) return null;
  return <Covered step={stepIn(from)} {...rest}/>;
}

/**
 * One value kept shut in a row that is otherwise readable, said in the value's
 * own place. No button and no announcement: a page may hold several.
 * @param {{ from: any, testId?: string }} p
 */
export function CoveredField({ from, testId = "covered-field" }) {
  const step = stepIn(from), roles = useRoles(step);
  if (!step) return null;
  return (
    <span data-testid={testId} data-state="covered" style={{ fontFamily: D.body, fontSize: "12px", lineHeight: 1.4, color: D.textMuted, whiteSpace: "normal", overflowWrap: "anywhere" }}>
      {coveredWords(step, roles)}
    </span>
  );
}
