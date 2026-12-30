/**
 * Settings → Alerts → "Email" (NOTIFICATIONS.md §5.3; db/214): whether SCRBRD
 * emails this person when she has a notice, and at which address.
 *
 * Drawn only when the server can send and she may have email: until then there
 * is nothing here to do, and nothing is promised. A pupil under eighteen is
 * never answered. It decides nothing; the switch is her own row's.
 *
 * CONFIRMING. With no proven address, her account's own is shown and she may
 * have a link sent to it, which proves it and turns email on. The same ask is
 * made once on a parent's Home (EmailAsk): until she asks for a link, on any
 * device, or taps "Not now" on this one.
 */
import { useCallback, useEffect, useState } from "react";
import { Said } from "../ui/said.jsx";
import { D, T, inkOn } from "../design/tokens.js";
import { api, signedIn } from "../lib/api.js";
import { profile } from "../lib/session.js";
import { Action, Card, Line } from "./family/parts.jsx";

const text = (color = D.textSecondary) => ({ fontFamily: D.body, fontSize: "13px", lineHeight: 1.5, color, margin: "4px 0 0", maxWidth: "62ch", overflowWrap: /** @type {const} */ ("anywhere") });
const LATELY_MS = 3600_000;   // as long as a link works
export const SEND_LINK = "Send me a link to confirm it";
/** Why a link did not go. Never whose three were spent (db/214). */
const linkRefusal = (/** @type {any} */ e) => e?.code === "too_many_links" ? "We can't send another link to this address today. Try again tomorrow."
  : "The email didn't go. Try again in a few minutes.";
const STAYS = "Your notices are still in the app, under Notices.";

const again = (/** @type {string | null} */ own) => own ? `To get emails again, confirm this address: ${own}` : "To get emails again, add Google with another address under Ways to sign in.";
/**
 * Pure: what the card says for each answer.
 * @param {string} state @param {string | null} address @param {string | null} [toConfirm]  her account's own, not proven yet
 * @param {boolean} [lately]  a link went to it within the hour
 */
export function emailWords(state, address, toConfirm = null, lately = false) {
  if (toConfirm && lately) return `We've sent a link to ${toConfirm}. It works once, for an hour. If you can't see it, look in your junk mail.`;
  if (state === "no_address" && toConfirm) return `We can email you when you have a notice. First, confirm that this address is yours: ${toConfirm}`;
  if (state === "on") return `We email ${address} when you have a notice, at most twice a day unless one is urgent or about a match soon. An email never names a child or a match. A kind you switch off below isn't emailed.`;
  if (state === "off") return `You have stopped emails to ${address}. ${STAYS}`;
  if (state === "bounced") return `An email to you came back, so we've stopped using that address. ${STAYS} ${again(toConfirm)}`;
  if (state === "complained") return `An email to you was reported as spam, so we've stopped using that address. ${STAYS} ${again(toConfirm)}`;
  return "To get emails, add Google under Ways to sign in. It proves the address is yours.";
}

/** Her own row, read again when she comes back to the page: she may have confirmed it in her mail app. */
function useEmail() {
  const live = signedIn();
  const [mine, setMine] = useState(/** @type {any} */ (null));
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (!live) return undefined;
    let off = false;
    const read = () => { if (document.visibilityState === "visible") api("/api/notifications/email").then((r) => { if (!off) setMine(r); }).catch(() => {}); };
    read();
    document.addEventListener("visibilitychange", read);
    return () => { off = true; document.removeEventListener("visibilitychange", read); };
  }, [live]);
  const send = useCallback(async () => {
    setBusy(true); setSaid("");
    try { setMine(await api("/api/notifications/email/link", { method: "POST", body: {} })); return true; }
    catch (e) { setSaid(linkRefusal(e)); return false; }
    finally { setBusy(false); }
  }, []);
  return { mine: live && mine?.available ? mine : null, setMine, busy, setBusy, said, setSaid, send };
}
const lately = (/** @type {any} */ mine) => Boolean(mine.askedAt) && Date.now() - Date.parse(mine.askedAt) < LATELY_MS;

const askKey = () => `scrbrd.email.asked.${profile()?.id ?? "me"}`;
const notNow = () => { try { return localStorage.getItem(askKey()) === "1"; } catch { return false; } };

/** Once, on a parent's Home: her address confirmed, so a notice reaches her by email. Hers, not a child's. */
export function EmailAsk() {
  const { mine, busy, said, send } = useEmail();
  const [gone, setGone] = useState(notNow);
  const [sent, setSent] = useState(false);
  if (!mine || gone || mine.state !== "no_address" || !mine.toConfirm || (mine.askedAt && !sent)) return null;
  const later = () => { try { localStorage.setItem(askKey(), "1"); } catch { /* storage blocked: asked again next time */ } setGone(true); };
  return (
    <Card label="Notices by email" testid="email-ask">
      <div role="status"><Line testid="email-ask-words"><span style={{ overflowWrap: "anywhere" }}>{emailWords(mine.state, null, mine.toConfirm, sent)}</span></Line></div>
      {!sent && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
          <Action primary testid="email-ask-send" disabled={busy} onClick={async () => { if (await send()) setSent(true); }}>{SEND_LINK}</Action>
          <Action testid="email-ask-later" disabled={busy} onClick={later}>Not now</Action>
        </div>
      )}
      {said && <p role="alert" data-testid="email-ask-said" style={{ ...T.role.body, margin: 0, color: T.content.primary }}>{said}</p>}
    </Card>
  );
}

export function EmailHere() {
  const { mine, setMine, busy, setBusy, said, setSaid, send } = useEmail();
  if (!mine) return null;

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
      <p id="email-here-words" data-testid="email-here-words" style={text()}>{emailWords(mine.state, mine.address, mine.toConfirm, lately(mine))}</p>
      {mine.toConfirm && (
        <div style={{ marginTop: "12px" }}>
          <Action testid="email-here-send" disabled={busy} onClick={async () => { if (await send()) setSaid("Sent."); }}>{lately(mine) ? "Send another link" : SEND_LINK}</Action>
        </div>
      )}
      <Said keep text={said} mark={said === "Sent." ? undefined : false} still={said !== "Sent."} testid="email-here-said" style={text(T.content.primary)}/>
    </section>
  );
}
