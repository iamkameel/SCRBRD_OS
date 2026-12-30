import { useEffect, useState } from "react";
import { api } from "../lib/api.js";
import { T, clr } from "../design/tokens.js";

// The demonstration copy's one tap: a match, now, with everybody on the login
// page's buttons in it. Drawn only where the server says this is a demo copy
// (GET /api/demo/match): it is asked for only where development sign-in is on,
// so production never asks, and the server refuses it there anyway.

/** Who to tap, and what each one is there to show. */
const WHO = [
  ["scorer@example.invalid", "Scorer", "has the pen"],
  ["coach@example.invalid", "Head Coach", "his Hilton side"],
  ["umpire@example.invalid", "Umpire", "stands in it"],
  ["pillay@example.invalid", "Player", "R Pillay, playing"],
  ["parent@example.invalid", "Parent", "his father"],
  ["medical@example.invalid", "Medical", "the physio"],
  ["registrar@example.invalid", "Office", "the registrar"],
  ["principal@example.invalid", "Principal", "the head"],
  ["dso@example.invalid", "Safeguarding", "the officer"],
];

// Read when drawn, never at import: the theme may change.
const textStyle = () => ({ fontFamily: "'DM Sans',sans-serif", fontSize: "13px", lineHeight: 1.5, color: T.content.secondary, margin: 0 });
const big = { width: "100%", minHeight: "48px", padding: "12px 16px", borderRadius: "999px", cursor: "pointer", fontFamily: "'Syne',sans-serif", fontSize: "14px", fontWeight: 700 };

export function DemoStart({ onPick }) {
  const [state, setState] = useState(null);     // null = not a demo copy, or not asked yet
  const [busy, setBusy] = useState(0);          // the overs being started
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => { api("/api/demo/match").then(setState).catch(() => setState(null)); }, []);
  if (!state?.available) return null;
  const text = textStyle();
  const match = state.match;
  const link = match ? `${window.location.origin}${match.publicPath}` : "";

  const start = async (overs) => {
    setBusy(overs); setError("");
    try {
      const m = await api("/api/demo/match", { method: "POST", body: { overs } });
      setState({ available: true, match: m });
    } catch (/** @type {any} */ e) {
      setError(e?.detail || "The demo match could not be started. Try again.");
    }
    setBusy(0);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); }
    catch { setError("Copying is blocked here. Press and hold the link to copy it."); }
  };

  return (
    <section data-testid="demo-start" aria-labelledby="demo-start-title"
      style={{ marginBottom: "16px", borderRadius: "18px", border: `1px solid ${T.line.normal}`, borderTop: `3px solid ${T.brand.accentText}`, background: T.surface.base, padding: "18px 16px" }}>
      <h2 id="demo-start-title" style={{ fontFamily: "'Syne',sans-serif", fontSize: "16px", fontWeight: 700, color: T.content.primary, margin: "0 0 4px" }}>
        {match ? "Today's demo match is ready" : "Show a match"}
      </h2>
      <p style={{ ...text, marginBottom: "12px" }}>
        {match ? `Hilton 1XI v Westville 1XI, ${match.overs} overs. Tap who you want to be.` : "Hilton 1XI v Westville 1XI at Hilton, starting now. Invented people."}
      </p>

      {!match && <>
        <button type="button" data-testid="demo-start-20" className="pressBtn" disabled={!!busy} onClick={() => start(20)}
          style={{ ...big, background: T.light.action, color: T.light.actionInk, border: "none", boxShadow: `inset 0 0 0 1px ${T.light.actionEdge}` }}>
          {busy === 20 ? "Starting…" : "Start a demo match now"}
        </button>
        <button type="button" data-testid="demo-start-5" className="pressBtn" disabled={!!busy} onClick={() => start(5)}
          style={{ ...big, marginTop: "8px", background: "transparent", color: T.content.primary, border: `1px solid ${T.line.strong}` }}>
          {busy === 5 ? "Starting…" : "Five overs, about an hour"}
        </button>
      </>}

      {match && <>
        <ul data-testid="demo-who" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(116px,1fr))", gap: "8px" }}>
          {WHO.map(([email, label, note]) => (
            <li key={email} style={{ minWidth: 0 }}>
              <button type="button" data-testid={`demo-as-${email.split("@")[0]}`} className="pressBtn" onClick={() => onPick(email)}
                style={{ width: "100%", minHeight: "52px", padding: "8px 10px", borderRadius: "10px", cursor: "pointer", textAlign: "left", background: T.fill.panel, border: `1px solid ${email.startsWith("scorer") ? T.brand.accentText : T.line.subtle}` }}>
                <span style={{ display: "block", fontFamily: "'Syne',sans-serif", fontSize: "13px", fontWeight: 700, color: T.content.primary }}>{label}</span>
                <span style={{ display: "block", fontFamily: "'DM Sans',sans-serif", fontSize: "12px", color: T.content.tertiary }}>{note}</span>
              </button>
            </li>
          ))}
        </ul>
        <div style={{ marginTop: "14px" }}>
          <p style={{ ...text, marginBottom: "4px" }}>The public page, for anyone watching:</p>
          <a data-testid="demo-public-link" href={match.publicPath} target="_blank" rel="noreferrer"
            style={{ ...text, display: "flex", alignItems: "center", minHeight: "44px", color: T.brand.blueText, wordBreak: "break-all" }}>{link}</a>
          <button type="button" data-testid="demo-copy" className="pressBtn" onClick={copy}
            style={{ ...big, marginTop: "4px", background: "transparent", color: T.content.primary, border: `1px solid ${T.line.strong}` }}>
            {copied ? "Link copied" : "Copy the link"}
          </button>
        </div>
      </>}

      {error && <p role="alert" data-testid="demo-error" style={{ ...text, marginTop: "10px", color: T.semantic.criticalText, background: clr(T.semantic.critical, 0.1), borderRadius: "8px", padding: "8px 12px" }}>{error}</p>}
    </section>
  );
}
