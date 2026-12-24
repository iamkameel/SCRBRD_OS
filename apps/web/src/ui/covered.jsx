import { useEffect, useState } from "react";
import { D, T, px } from "../design/tokens.js";
import { Icon } from "./iconCore.jsx";
import { readShared } from "../lib/api.js";
import { coveredWords, getAsk, isCovered, noticesWords, stepIn, whoIsAsked } from "../lib/secondStep.js";

/**
 * KEPT SHUT, UNTIL THE SECOND SIGN-IN STEP IS PASSED.
 *
 * Drawn where a record would be, in a read's own place and look (ReadState).
 * It says how to open it and nothing of what is behind it: not a title, not a
 * name, not how many, and never "none", which is the one thing it cannot know.
 *
 * The one count is a safeguarding officer's own: how many notices wait for
 * her, so a child's concern is not missed because her phone was not touched.
 * It is asked for only here, only for an officer.
 *
 * The button comes from lib/secondStep.js (setAsk) and is not drawn until
 * something fills it. `onRetry` is the screen's own re-read, run once passed.
 *
 * @param {{ step: import("../lib/secondStep.js").SecondStep | null | undefined, onRetry?: () => void, compact?: boolean, onBoard?: boolean, testId?: string }} p
 */
export function Covered({ step, onRetry, compact = false, onBoard = false, testId = "covered" }) {
  const who = whoIsAsked();
  const officer = who.officer;
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    if (!officer) return undefined;
    let off = false;
    readShared("/api/second-step/notices").then(
      (r) => { if (!off) setWaiting(Number(r?.waiting?.safeguarding) || 0); }, () => { /* the words stand without it */ });
    return () => { off = true; };
  }, [officer]);
  if (!step) return null;
  const ask = step.state === "stale" ? getAsk() : null;
  const ink = onBoard ? T.board.figure : D.textPrimary;
  const more = noticesWords(waiting);
  return (
    <div data-testid={testId} data-state="covered" data-step={step.state} role="status" style={{
      padding: compact ? "10px 14px" : "16px", textAlign: "left", fontFamily: D.body, fontSize: "13px", lineHeight: 1.5,
      color: ink, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px" }}>
      <span aria-hidden="true" style={{ fontSize: "18px", display: "inline-flex", color: onBoard ? ink : D.textMuted }}><Icon name="lock"/></span>
      <span style={{ display: "grid", gap: "2px", minWidth: 0 }}>
        <span data-testid={`${testId}-sentence`}>{coveredWords(step, who.assignments)}</span>
        {more && <span data-testid="covered-notices">{more}</span>}
      </span>
      {ask && (
        <button type="button" className="pressBtn" data-testid={`${testId}-ask`} onClick={() => { ask().then((passed) => { if (passed) onRetry?.(); }, () => {}); }} style={{
          minHeight: px(T.floor.target), padding: "0 20px", borderRadius: D.pill, cursor: "pointer",
          border: `1px solid ${D.border}`, background: D.surf3, color: D.textPrimary, fontFamily: D.head, fontSize: "13px", fontWeight: 700 }}>Open</button>
      )}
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
  const step = stepIn(from);
  if (!step) return null;
  return (
    <span data-testid={testId} data-state="covered" style={{ fontFamily: D.body, fontSize: "12px", lineHeight: 1.4, color: D.textMuted, whiteSpace: "normal", overflowWrap: "anywhere" }}>
      {coveredWords(step, whoIsAsked().assignments)}
    </span>
  );
}
