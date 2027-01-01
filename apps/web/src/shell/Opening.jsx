import { D, T } from "../design/tokens.js";

// Fetched, and kept on the phone, when its key is (lib/deviceKey.js hold).
/**
 * A phone that is kept signed in, opened again: its key is asking for its owner's
 * screens, so this stands where the sign-in page would. With no answer she is told
 * she is still signed in, because she is (lib/deviceKey.js). `held`: the matches
 * this phone is scoring, and the way back to them, as on the sign-in page.
 * `onOut`: none on a phone that opens with a PIN (db/264), whose key is all that signs him in.
 * @param {{ waiting: "signal" | "slow" | "server", onAgain: () => void, onOut?: () => void, onBack?: () => void, held?: any }} p
 */
export function Opening({ waiting, onAgain, onOut, onBack, held = null }) {
  const second = /** @type {const} */ ({ width: "100%", minHeight: "44px", marginTop: "8px", background: "none", border: "none", cursor: "pointer", fontFamily: D.body, fontSize: "14px", color: T.content.secondary });
  return (
    <main data-testid="opening" data-waiting={waiting} style={{ minHeight: "100vh", boxSizing: "border-box", background: D.bg, display: "flex", alignItems: "center", justifyContent: "center", padding: "24px 16px" }}>
      <div style={{ width: "100%", maxWidth: "360px", textAlign: "center" }}>
        {held && <div style={{ textAlign: "left" }}>{held}</div>}
        <p role="status" style={{ margin: "0 0 16px", fontFamily: D.body, fontSize: "16px", lineHeight: 1.5, color: D.textPrimary }}>
          {!onOut ? (waiting === "signal" ? "No signal. SCRBRD opens on this phone when it is back." : "SCRBRD is not answering just now. It opens on this phone when it is.") : waiting === "signal" ? "No signal. You are still signed in. Your screens open when it is back."
            : waiting === "slow" ? "Your screens are taking longer than usual. You are still signed in."
            : "SCRBRD is not answering just now. You are still signed in. Your screens open when it is."}
        </p>
          <button type="button" className="pressBtn" data-testid="opening-again" onClick={onAgain}
            style={{ width: "100%", minHeight: "48px", borderRadius: "12px", border: `1px solid ${T.line.strong}`, background: "transparent", cursor: "pointer", fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary }}>Try again</button>
          {onBack && <button type="button" className="pressBtn" data-testid="login-back-to-pad" onClick={onBack} style={second}>Back to scoring</button>}
          {onOut && <button type="button" className="pressBtn" data-testid="opening-out" onClick={onOut} style={second}>Sign out</button>}
      </div>
    </main>
  );
}
