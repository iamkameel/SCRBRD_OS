/**
 * Settings → Alerts → "Email" (NOTIFICATIONS.md §5.3; db/214): whether SCRBRD
 * emails this person when she has a notice, and at which address.
 *
 * Drawn only when the server can send and she may have email: until then there
 * is nothing here to do, and nothing is promised. A pupil under eighteen is
 * never answered. It decides nothing; the switch is her own row's.
 */
import { useEffect, useState } from "react";
import { D, T, inkOn } from "../design/tokens.js";
import { api, signedIn } from "../lib/api.js";

const text = (color = D.textSecondary) => ({ fontFamily: D.body, fontSize: "13px", lineHeight: 1.5, color, margin: "4px 0 0", maxWidth: "62ch", overflowWrap: /** @type {const} */ ("anywhere") });
const ADD = "To get emails, add Google under Ways to sign in. It proves the address is yours.";
const STAYS = "Your notices are still in the app, under Notices.";

/** Pure: what the card says for each answer. @param {string} state @param {string | null} address */
export function emailWords(state, address) {
  if (state === "on") return `We email ${address} when you have a notice, at most twice a day unless one is urgent. An email never says what a notice is about. A kind you switch off below isn't emailed.`;
  if (state === "off") return `You have stopped emails to ${address}. ${STAYS}`;
  if (state === "bounced") return `An email to you came back, so we've stopped using that address. ${STAYS} To get emails again, add Google with another address under Ways to sign in.`;
  if (state === "complained") return `An email to you was reported as spam, so we've stopped using that address. ${STAYS} To get emails again, add Google with another address under Ways to sign in.`;
  return ADD;
}

export function EmailHere() {
  const live = signedIn();
  const [mine, setMine] = useState(/** @type {any} */ (null));
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (!live) return undefined;
    let off = false;
    api("/api/notifications/email").then((r) => { if (!off) setMine(r); }).catch(() => {});
    return () => { off = true; };
  }, [live]);
  if (!live || !mine?.available) return null;

  const on = mine.state === "on", tap = on || mine.state === "off";
  const flip = async () => {
    setBusy(true); setSaid("");
    try { setMine(await api("/api/notifications/email", { method: "POST", body: { on: !on } })); }
    catch { setSaid("That didn't save. Nothing has changed. Try again."); }
    finally { setBusy(false); }
  };
  return (
    <section data-testid="email-here" data-state={mine.state} aria-labelledby="email-here-title"
      style={{ background: D.surf1, border: `1px solid ${D.border}`, borderRadius: D.lg, padding: "16px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
        <h3 id="email-here-title" style={{ fontFamily: D.head, fontSize: "15px", fontWeight: 700, color: T.content.primary, margin: 0 }}>Email</h3>
        {tap && (
          <button type="button" role="switch" aria-checked={on} aria-labelledby="email-here-title" aria-describedby="email-here-words"
            disabled={busy} onClick={flip} className="pressBtn" data-testid="email-here-switch"
            style={{ minHeight: "44px", minWidth: "72px", padding: "0 16px", borderRadius: D.pill, boxSizing: "border-box",
                     cursor: busy ? "progress" : "pointer", fontFamily: D.body, fontSize: "13px", fontWeight: 700,
                     border: `1px solid ${on ? T.content.primary : T.line.strong}`, background: on ? T.content.primary : "transparent",
                     color: on ? inkOn(T.content.primary) : T.content.primary }}>
            {on ? "On" : "Off"}
          </button>
        )}
      </div>
      <p id="email-here-words" data-testid="email-here-words" style={text()}>{emailWords(mine.state, mine.address)}</p>
      <p role="status" data-testid="email-here-said" style={text(T.content.primary)}>{said}</p>
    </section>
  );
}
