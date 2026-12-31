import { useEffect, useRef, useState } from "react";
import { T } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { parentUrl } from "../lib/invites.js";
import { QrCode } from "../ui/qrCode.jsx";
import { ShowWords } from "../ui/twoWords.jsx";
import { NIGHT_LIME, NightTop, nightHead } from "./NightTop.jsx";
import { useBackCloses } from "../lib/steps.js";

// ══════════════════════════════════════════════════════
//  "SHOW THIS TO YOUR PARENT"
//
//  A code on the boy's own phone. His parent scans it with hers, and it opens
//  her sign-up with the school, and the side where there is one, filled in.
//  There is nothing about him in it and nothing about him on this screen: she
//  types his name and date of birth herself.
//
//  The same screen is all a boy sees where a parent starts it (db/249): it
//  asks him nothing, and keeps nothing.
// ══════════════════════════════════════════════════════
const FONT = { head: "'Syne',sans-serif", body: "'DM Sans',sans-serif" };
const words = (size = 15, color = T.content.primary) => ({ margin: 0, fontFamily: FONT.body, fontSize: `${size}px`, lineHeight: 1.5, color });
const pill = { width: "100%", minHeight: "48px", padding: "12px 20px", borderRadius: "999px", boxSizing: /** @type {const} */ ("border-box"), cursor: "pointer", fontFamily: FONT.head, fontSize: "14px", fontWeight: 700 };
export const mainPill = () => ({ ...pill, border: "none", background: T.light.action, color: T.light.actionInk, boxShadow: `inset 0 0 0 1px ${T.light.actionEdge}` });
export const quietPill = () => ({ ...pill, background: "transparent", border: `1px solid ${T.line.strong}`, color: T.content.primary });

/** The button on his page and on his thanks: the code is for a parent who has yet to join. */
export const PARENT_CODE = "Parent not on SCRBRD yet? Show a code";

/**
 * @param {{ schoolName: string, to: import("../lib/invites.js").ParentTo, asks?: boolean, onDone?: (() => void) | null }} p
 *   `asks`: a parent starts it here, so it is said that way. Without `onDone` it is the whole page and has no way back.
 */
export function ParentCode({ schoolName, to, asks = false, onDone = null }) {
  const head = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  // The side's link may have been stopped since he scanned it (the evening of the day): then the school's own sign-up.
  const [link, setLink] = useState(to);
  useEffect(() => {
    let off = false;
    setLink(to);
    if (!to.token) return undefined;
    api(`/api/join/${to.token}`).then((r) => { if (!off && r?.state !== "live" && to.schoolId) setLink({ schoolId: to.schoolId, token: null, teamCode: null }); }, () => { /* no signal: the link as it was */ });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to.token, to.schoolId]);
  useBackCloses(!!onDone, onDone);
  useEffect(() => { if (onDone) head.current?.focus(); }, []);   // opened over a page; as a page of its own it is read from the top
  const lay = onDone ? { position: /** @type {const} */ ("fixed"), inset: 0, zIndex: 400, overflowY: /** @type {const} */ ("auto") } : { minHeight: "100dvh" };
  return (
    <div data-testid="parent-code" {...(onDone ? { role: "dialog", "aria-modal": true, "aria-labelledby": "parent-code-h" } : {})}
      onKeyDown={(e) => { if (e.key === "Escape") onDone?.(); }} style={{ ...lay, background: T.surface.canvas }}>
      <NightTop width={420}>
        <h1 id="parent-code-h" ref={head} tabIndex={-1} data-testid="parent-code-title" style={nightHead}>
          {asks ? <>Ask your <span style={{ color: NIGHT_LIME }}>parent</span> to scan this</> : <>Show this to your <span style={{ color: NIGHT_LIME }}>parent</span></>}</h1>
      </NightTop>
      <div style={{ maxWidth: "420px", margin: "0 auto", padding: "16px 16px 32px", boxSizing: "border-box", display: "grid", gap: "16px" }}>
        <div style={{ background: "#ffffff", borderRadius: "18px", padding: "6px", border: `1px solid ${T.line.normal}`, display: "grid", placeItems: "center" }}>
          <QrCode url={parentUrl(window.location.origin, link)} label="Code for your parent's phone" testId="parent-code-qr" size="min(100%, 340px, 52dvh)"/>
        </div>
        <div>
          {schoolName && <p style={{ margin: 0, fontFamily: FONT.head, fontSize: "20px", lineHeight: 1.25, fontWeight: 800, color: T.content.primary, overflowWrap: "anywhere" }}>{schoolName}</p>}
          {link.teamCode && <p style={{ margin: "2px 0 0", fontFamily: FONT.head, fontSize: "16px", fontWeight: 700, color: T.content.secondary }}>{link.teamCode}</p>}
        </div>
        <p data-testid="parent-code-words" style={words()}>They point their own phone's camera at it, sign in, and type your name and date of birth. The code says nothing about you.</p>
        {asks && <p data-testid="parent-code-asks" style={words(14, T.content.secondary)}>At this school a parent starts your sign-in, so there is nothing for you to type.</p>}
        {onDone && <button type="button" className="pressBtn" data-testid="parent-code-done" onClick={onDone} style={quietPill()}>Done</button>}
      </div>
    </div>
  );
}

/**
 * What a boy reads once his request is sent: the same words whatever he typed,
 * from his answer alone. Nothing is asked of the server for it, so it can say
 * nothing about whether anybody was found.
 * His two words (db/252) are his own request's, so his coach beside the poster can read them now.
 * @param {{ schoolName: string, to: import("../lib/invites.js").ParentTo, words?: string | null, onDone: () => void }} p
 */
export function PupilThanks({ schoolName, to, words: two = null, onDone }) {
  const [showing, setShowing] = useState(false);
  const head = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  useEffect(() => { if (!showing) head.current?.focus(); }, [showing]);
  if (showing) return <ParentCode schoolName={schoolName} to={to} onDone={() => setShowing(false)}/>;
  return (
    <main data-testid="pupil-thanks" style={{ minHeight: "100dvh", background: T.surface.canvas }}>
      <NightTop width={420}><h1 ref={head} tabIndex={-1} style={{ ...nightHead, color: NIGHT_LIME }}>Thanks</h1></NightTop>
      <div style={{ maxWidth: "420px", margin: "0 auto", padding: "20px 16px 32px", boxSizing: "border-box", display: "grid", gap: "16px" }}>
        <p role="status" data-testid="pupil-thanks-words" style={{ ...words(17), fontWeight: 600 }}>Your school and your parent will check. Nothing opens until they do.</p>
        {two && <ShowWords words={two}/>}
        <p style={words(15, T.content.secondary)}>Your parent does their part on their own phone. Your two words, and a code for a parent who is not on SCRBRD yet, stay on your page here.</p>
        <button type="button" className="pressBtn" data-testid="pupil-thanks-parent" onClick={() => setShowing(true)} style={quietPill()}>{PARENT_CODE}</button>
        <button type="button" className="pressBtn" data-testid="pupil-thanks-done" onClick={onDone} style={quietPill()}>Go to my page</button>
      </div>
    </main>
  );
}
