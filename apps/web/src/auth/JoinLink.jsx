import { Suspense, lazy, useEffect, useState } from "react";
import { T, clr } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { makeKey, signInWithToken, stayOf } from "../lib/session.js";
import { googleAvailable, googleIdToken, GOOGLE_FAILURE_WORDS } from "../lib/google.js";
import { exchangeGoogle, EXCHANGE_WORDS } from "../lib/signin.js";
import { primaryRole } from "../lib/primaryRole.js";
import { keepToken, tokenOf } from "../lib/invites.js";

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
// ══════════════════════════════════════════════════════

const KeepMe = lazy(() => import("./KeepMe.jsx").then((m) => ({ default: m.KeepMe }), () => ({ default: () => null })));
const FONT = { head: "'Syne',sans-serif", body: "'DM Sans',sans-serif" };

/**
 * @param {{ onLogin: (role: string, name: string, profile: any) => void, onLeave: () => void }} p
 *   `onLeave`: the way to the ordinary sign-in page, where the link's own button cannot finish.
 */
export function JoinLink({ onLogin, onLeave }) {
  const token = tokenOf(window.location.pathname);
  /** @type {[any, Function]} */
  const [read, setRead] = useState(null);   // null = asking
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const googleOn = googleAvailable();
  const [keep, setKeep] = useState(false);

  useEffect(() => {
    let off = false;
    api(`/api/join/${token}`).then((r) => {
      if (off) return;
      setRead(r);
      if (r?.state === "live") keepToken(token);
    }).catch(() => { if (!off) setRead({ state: "unreachable", words: "Could not reach SCRBRD. Check your connection and try again." }); });
    return () => { off = true; };
  }, [token]);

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
  const btn = { width: "100%", minHeight: "48px", padding: "12px 16px", borderRadius: "12px", boxSizing: "border-box", cursor: busy ? "wait" : "pointer",
    background: T.fill.field, border: `1px solid ${T.line.strong}`, color: T.content.primary, fontFamily: FONT.head, fontSize: "14px", fontWeight: 700 };
  return (
    <main data-testid="join-link" style={{ minHeight: "100vh", background: T.surface.canvas, display: "flex", alignItems: "center", justifyContent: "center", padding: "24px 16px", boxSizing: "border-box" }}>
      <div style={{ width: "100%", maxWidth: "420px" }}>
        {read === null && <div role="status" style={{ fontFamily: FONT.body, fontSize: "14px", color: T.content.secondary }}>Opening the link…</div>}
        {live && (
          <>
            <p style={{ margin: "0 0 4px", fontFamily: FONT.body, fontSize: "13px", color: T.content.tertiary }}>You are invited to follow a team</p>
            <h1 data-testid="join-link-school" style={{ margin: "0 0 4px", fontFamily: FONT.head, fontSize: "24px", fontWeight: 800, color: T.content.primary, overflowWrap: "anywhere" }}>{read.schoolName}</h1>
            <p data-testid="join-link-side" style={{ margin: "0 0 24px", fontFamily: FONT.head, fontSize: "18px", fontWeight: 700, color: T.content.secondary }}>{read.teamCode}</p>
            {googleOn && <Suspense fallback={null}><KeepMe keep={keep} onKeep={setKeep}/></Suspense>}
            {googleOn
              ? <button type="button" className="pressBtn" data-testid="join-link-google" disabled={busy} onClick={signIn} style={btn}>{busy ? "Opening Google…" : "Sign in with Google"}</button>
              : <button type="button" className="pressBtn" data-testid="join-link-signin" onClick={leave} style={btn}>Sign in</button>}
            {problem && (
              <div role="alert" data-testid="join-link-problem" style={{ marginTop: "12px", padding: "10px 12px", borderRadius: "8px", fontFamily: FONT.body, fontSize: "13px", lineHeight: 1.5,
                color: T.semantic.criticalText, background: clr(T.semantic.critical, 0.1), border: `1px solid ${clr(T.semantic.critical, 0.2)}` }}>
                {problem}
                <div><button type="button" className="pressBtn" onClick={leave} style={{ ...btn, marginTop: "8px", width: "auto", fontSize: "13px" }}>Use the sign-in page</button></div>
              </div>
            )}
          </>
        )}
        {read !== null && !live && (
          <div role="status" data-testid="join-link-words" data-state={read.state}>
            <p style={{ margin: "0 0 16px", fontFamily: FONT.body, fontSize: "16px", lineHeight: 1.5, color: T.content.primary }}>{read.words ?? "This link has ended. Ask your coach for a new one."}</p>
            <button type="button" className="pressBtn" onClick={leave} style={{ ...btn, width: "auto" }}>Go to SCRBRD</button>
          </div>
        )}
      </div>
    </main>
  );
}
