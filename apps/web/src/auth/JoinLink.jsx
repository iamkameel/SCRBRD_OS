import { Suspense, lazy, useEffect, useState } from "react";
import { T, clr } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { makeKey, signInWithToken, stayOf } from "../lib/session.js";
import { googleAvailable, googleIdToken, GOOGLE_FAILURE_WORDS } from "../lib/google.js";
import { exchangeGoogle, EXCHANGE_WORDS } from "../lib/signin.js";
import { primaryRole } from "../lib/primaryRole.js";
import { dropToken, forIn, keepToken, parentUrl, schoolIn, tokenOf } from "../lib/invites.js";
import { ParentCode } from "./ParentCode.jsx";
import { NIGHT_LIME, NightTop, nightHead } from "./NightTop.jsx";

// ══════════════════════════════════════════════════════
//  THE JOIN PAGE  (/j/:token; docs/design/INVITE_LINKS.md §3)
//
//  A coach's link, tapped by a parent who is signed out. It shows three
//  things and nothing else: the school's name, the side's code, and Sign in
//  with Google. No coach's name, no crest, no fixture, no count, and never a
//  child's name or a list of boys. An unknown token and an ended one read the
//  same sentence (the server's words); a paused link reads its own.
//
//  The link grants nothing: signing in brings the person to the ordinary join
//  form (auth/NoSchool.jsx) with the school chosen. The token waits in
//  sessionStorage across the sign-in and is dropped once she has asked.
//  It is the server that says what a token means; this page only draws it.
//
//  From the side's poster (?for=pupil) it is headed for a boy, and says what
//  he does. Where a parent starts it at his school (db/249) there is no way to
//  sign in here at all: only the code his parent scans. From that code
//  (?for=parent) it is headed for her, and a link stopped since is no dead end:
//  she goes on to the sign-up of the school her address names, or to choosing
//  one. The school is the address's own; the server says nothing of a link
//  that has ended.
//
//  A poster works on one day (db/252). Before it, its code says which day, with
//  the school and the side, so whoever checks it sees the right one; after it,
//  the day alone. Either way he can go on: the ordinary sign-in is always open,
//  and his parent's code opens her sign-up.
// ══════════════════════════════════════════════════════

const PosterPhone = lazy(() => import("./PosterPhone.jsx"));
const KeepMe = lazy(() => import("./KeepMe.jsx").then((m) => ({ default: m.KeepMe }), () => ({ default: () => null })));
const FONT = { head: "'Syne',sans-serif", body: "'DM Sans',sans-serif" };

// The door's two buttons (rule B): the one lime pill, and a quiet pill for anything beside it.
const pill = { minHeight: "48px", padding: "12px 20px", borderRadius: "999px", boxSizing: "border-box", cursor: "pointer", fontFamily: FONT.head, fontSize: "14px", fontWeight: 700 };
const mainBtn = () => ({ ...pill, width: "100%", border: "none", background: T.light.action, color: T.light.actionInk, boxShadow: `inset 0 0 0 1px ${T.light.actionEdge}` });
const quietBtn = () => ({ ...pill, marginTop: "10px", background: "transparent", border: `1px solid ${T.line.strong}`, color: T.content.primary });

/** A heading with its last words in lime: one word, or two where the last is short ("for now") or is a day's month. */
function Heading({ text, ...rest }) {
  const words = String(text).split(" ");
  const n = words[words.length - 1].length < 4 || /^\d+$/.test(words[words.length - 2] ?? "") ? 2 : 1;
  const lead = words.slice(0, -n).join(" ");
  return (
    <h1 {...rest} style={{ ...nightHead, maxWidth: "10em" }}>
      {lead}{lead && " "}<span style={{ color: NIGHT_LIME, whiteSpace: "nowrap" }}>{words.slice(-n).join(" ")}</span>
    </h1>
  );
}

/** The server's words as a heading (the first sentence) and the rest under it. @param {string} words */
function firstSentence(words) {
  const m = /^(.+?)[.!?]\s+(.+)$/s.exec(words);
  return m ? [m[1], m[2]] : [words.replace(/\.$/, ""), ""];
}

/**
 * @param {{ onLogin: (role: string, name: string, profile: any) => void, onLeave: () => void }} p
 *   `onLeave`: the way to the ordinary sign-in page, where the link's own button cannot finish.
 */
export function JoinLink({ onLogin, onLeave }) {
  const token = tokenOf(window.location.pathname);
  /** @type {[any, Function]} */
  const [read, setRead] = useState(null);   // null = asking
  const [asked, setAsked] = useState(0);    // Try again asks once more
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [whom] = useState(() => forIn(window.location.search));
  const [forParent, setForParent] = useState(false), [noEmail, setNoEmail] = useState(false);
  const googleOn = googleAvailable();
  const [keep, setKeep] = useState(false);

  // To sign-up as a parent, with the school her address names where it names one. The side's link is let go of.
  const goOn = () => { dropToken(); window.location.replace(parentUrl(window.location.origin, { token: null, teamCode: null, schoolId: schoolIn(window.location.search) })); };

  useEffect(() => {
    let off = false;
    api(`/api/join/${token}`).then((r) => {
      if (off) return;
      if (r?.state !== "live" && whom === "parent" && schoolIn(window.location.search)) { goOn(); return; }
      setRead(r);
      if (r?.state === "live") keepToken(token);
    }).catch(() => { if (!off) setRead({ state: "unreachable", words: "Could not reach SCRBRD. Check your connection and try again." }); });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, asked]);

  const again = () => { setRead(null); setAsked((n) => n + 1); };

  const leave = () => {
    try { window.history.replaceState(window.history.state, "", "/app"); } catch { /* the address stays */ }
    onLeave();
  };

  // Google's token, once, to the exchange (lib/signin.js): the same door the sign-in page uses.
  const signIn = async () => {
    if (busy) return;
    setBusy(true); setProblem("");
    const g = await googleIdToken();
    if (!g.ok) { setProblem(GOOGLE_FAILURE_WORDS[g.failure] ?? GOOGLE_FAILURE_WORDS.google_failed); setBusy(false); return; }
    const made = await makeKey(keep);
    const a = await exchangeGoogle(g.idToken, { stay: stayOf(made) });
    if (a.state === "token") {
      try {
        const p = await signInWithToken(a.token, a.stay, made);
        try { window.history.replaceState(window.history.state, "", "/app"); } catch { /* the address stays */ }
        onLogin(primaryRole(p), p?.user?.name || g.email || "User", p);
        return;
      } catch { setProblem(EXCHANGE_WORDS.not_found); setBusy(false); return; }
    }
    setProblem(a.state === "claim_required" ? EXCHANGE_WORDS.claim_required : (a.words ?? EXCHANGE_WORDS.not_found));
    setBusy(false);
  };

  const live = read?.state === "live";
  const dead = read !== null && !live;
  const [head, rest] = dead ? firstSentence(read.words ?? "This link has ended. Ask your coach for a new one.") : ["", ""];
  const lime = { ...mainBtn(), cursor: busy ? "wait" : "pointer" };
  const asks = live && whom === "pupil" && read.parentStarts === true;
  // A poster's code, before or after its day. On a boy's phone alone: nobody else is held one up.
  const offDay = dead && !!read.day && whom !== "parent";
  if (asks || ((live || offDay) && forParent)) return <ParentCode schoolName={read.schoolName ?? ""} to={{ schoolId: null, token: live ? token : null, teamCode: live ? read.teamCode : null }} asks={asks} onDone={asks ? null : () => setForParent(false)}/>;
  if (noEmail && live) return <Suspense fallback={null}><PosterPhone token={token} schoolName={read.schoolName} teamCode={read.teamCode} onBack={() => setNoEmail(false)}/></Suspense>;
  const card = { borderRadius: "18px", border: `1px solid ${T.line.normal}`, borderTop: `3px solid ${T.brand.accentText}`, background: T.surface.base, padding: "22px 18px" };
  return (
    <main data-testid="join-link" style={{ minHeight: "100dvh", boxSizing: "border-box", background: T.surface.canvas }}>
      {/* A dead link's words are one announcement: the heading on the ground and the line under it. */}
      <div {...(dead ? { role: "status", "data-testid": "join-link-words", "data-state": read.state } : {})}>
        <NightTop width={420}>
          {read === null && <div role="status"><Heading text="Opening the link…"/></div>}
          {live && <Heading text={whom === "pupil" ? "Get your own sign-in" : whom === "parent" ? "Your child plays here" : "You are invited to follow a team"}/>}
          {dead && <Heading text={head}/>}
        </NightTop>
        {read !== null && (
          <div style={{ maxWidth: "420px", margin: "0 auto", padding: "16px 16px 32px", boxSizing: "content-box" }}>
            {live && (
              <div style={card}>
                <p data-testid="join-link-school" style={{ margin: "0 0 4px", fontFamily: FONT.head, fontSize: "clamp(19px, 5.6vw, 24px)", lineHeight: 1.25, fontWeight: 800, color: T.content.primary, overflowWrap: "anywhere", textWrap: "balance" }}>{read.schoolName}</p>
                <p data-testid="join-link-side" style={{ margin: "0 0 20px", fontFamily: FONT.head, fontSize: "18px", fontWeight: 700, color: T.content.secondary }}>{read.teamCode}</p>
                {whom && (
                  <ol data-testid="join-link-steps" style={{ margin: "0 0 18px", padding: "0 0 0 22px", display: "grid", gap: "8px", fontFamily: FONT.body, fontSize: "15px", lineHeight: 1.45, color: T.content.primary }}>
                    {(whom === "pupil" ? ["Sign in with your own Google account.", "Say who you are.", "Show your parent a code. Nothing opens until your school and your parent say yes."]
                      : ["Sign in with your own Google account.", "Type your child's name and date of birth.", "The school checks it, and you read the terms before anything opens."]).map((s) => <li key={s}>{s}</li>)}
                  </ol>
                )}
                {googleOn && <Suspense fallback={null}><KeepMe keep={keep} onKeep={setKeep}/></Suspense>}
                {googleOn
                  ? <button type="button" className="pressBtn" data-testid="join-link-google" disabled={busy} onClick={signIn} style={lime}>{busy ? "Opening Google…" : "Sign in with Google"}</button>
                  : <button type="button" className="pressBtn" data-testid="join-link-signin" onClick={leave} style={mainBtn()}>Sign in</button>}
                {whom === "pupil" && (
                  <div style={{ marginTop: "14px", fontFamily: FONT.body, fontSize: "14px", lineHeight: 1.5, color: T.content.secondary }}>
                    No email address, or under 13? This phone and a PIN are enough.
                    <button type="button" className="pressBtn" data-testid="join-link-no-email" onClick={() => setNoEmail(true)} style={{ ...quietBtn(), width: "100%", marginBottom: "14px" }}>No email address?</button>
                    Or your parent can do it.
                    <button type="button" className="pressBtn" data-testid="join-link-parent" onClick={() => setForParent(true)} style={{ ...quietBtn(), width: "100%" }}>Show a code to my parent</button>
                  </div>
                )}
                {problem && (
                  <div role="alert" data-testid="join-link-problem" style={{ marginTop: "12px", padding: "10px 12px", borderRadius: "10px", fontFamily: FONT.body, fontSize: "14px", lineHeight: 1.5,
                    color: T.semantic.criticalText, background: clr(T.semantic.critical, 0.1), border: `1px solid ${clr(T.semantic.critical, 0.2)}` }}>
                    {problem}
                    <div><button type="button" className="pressBtn" onClick={leave} style={quietBtn()}>Use the sign-in page</button></div>
                  </div>
                )}
              </div>
            )}
            {dead && (
              <>
                {read.schoolName && (
                  <div style={{ ...card, marginBottom: "18px" }}>
                    <p data-testid="join-link-school" style={{ margin: "0 0 4px", fontFamily: FONT.head, fontSize: "clamp(19px, 5.6vw, 24px)", lineHeight: 1.25, fontWeight: 800, color: T.content.primary, overflowWrap: "anywhere", textWrap: "balance" }}>{read.schoolName}</p>
                    <p data-testid="join-link-side" style={{ margin: 0, fontFamily: FONT.head, fontSize: "18px", fontWeight: 700, color: T.content.secondary }}>{read.teamCode}</p>
                  </div>
                )}
                {rest && <p style={{ margin: "0 0 20px", fontFamily: FONT.body, fontSize: "16px", lineHeight: 1.5, color: T.content.primary }}>{rest}{offDay && read.state === "early" ? " If you'll be away, you can sign in now and choose your school." : ""}</p>}
                {read.state === "unreachable" && <button type="button" className="pressBtn" data-testid="join-link-again" onClick={again} style={{ ...mainBtn(), marginBottom: "2px" }}>Try again</button>}
                {whom === "parent" && read.state !== "unreachable" && <button type="button" className="pressBtn" data-testid="join-link-choose" onClick={goOn} style={mainBtn()}>Sign up and choose your school</button>}
                <button type="button" className="pressBtn" onClick={leave} style={read.state === "unreachable" || whom === "parent" ? { ...quietBtn(), width: "100%" } : mainBtn()}>{offDay ? "Sign in and choose your school" : "Go to SCRBRD"}</button>
                {offDay && <button type="button" className="pressBtn" data-testid="join-link-parent" onClick={() => setForParent(true)} style={{ ...quietBtn(), width: "100%" }}>Show a code to my parent</button>}
              </>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
