/**
 * Settings → Alerts → "Alerts on this device" (NOTIFICATIONS.md D15): the
 * switch for the phone in his hand, and signing the others out.
 *
 * IT DECIDES NOTHING, like the rest of the client. Registering a device can
 * only reduce what somebody receives; what they may receive is re-asked
 * server-side, as them, at send time.
 *
 * Every state is a sentence and what to do about it (lib/pushWords.js). The
 * switch is drawn only where it can work: while SCRBRD is not sending, on an
 * iPhone outside its Home Screen app, in a browser with no alerts and where the
 * browser has blocked them, there is nothing to tap and nothing is promised.
 */
import { useEffect, useState } from "react";
import { D, T, inkOn } from "../design/tokens.js";
import { api, signedIn } from "../lib/api.js";
import { alertsHere, browserSays, disablePush, enablePush, onIos, pushKeyed } from "../lib/push.js";
import { alertState, enableRefusal } from "../lib/pushWords.js";

const text = (size = 13, color = D.textSecondary) => ({ fontFamily: D.body, fontSize: `${size}px`, lineHeight: 1.5, color, margin: 0 });
const when = (/** @type {string | null} */ t) => (t ? new Date(t).toLocaleDateString("en-ZA", { day: "numeric", month: "short" }) : "not known");
/** Retired rows are kept and shown: "signed out in March" is the answer to "why did I stop getting alerts". */
const stateOf = (/** @type {any} */ d) => !d.retired_at ? `On, last opened ${when(d.last_seen_at)}`
  : `${({ rejected: "Could not be reached", stale: "Not opened for 90 days", replaced: "Taken over" })[/** @type {"rejected"} */ (d.retired_reason)] ?? "Signed out"}, ${when(d.retired_at)}`;

export function AlertsHere() {
  const live = signedIn();
  const [nudge, setNudge] = useState(0);
  /** my_devices and its `push`; undefined while asking, null when it did not answer. */
  const [read, setRead] = useState(/** @type {any} */ (undefined));
  const [here, setHere] = useState({ on: false, id: /** @type {string | null} */ (null) });
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");

  useEffect(() => {
    if (!live) return undefined;
    let off = false;
    Promise.all([api("/api/read/my_devices").catch(() => null), alertsHere()]).then(([r, h]) => { if (!off) { setRead(r); setHere(h); } });
    return () => { off = true; };
  }, [live, nudge]);
  // Back from the browser's own settings: what it allows may have changed.
  useEffect(() => {
    const again = () => { if (document.visibilityState === "visible") setNudge((n) => n + 1); };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, []);

  const ios = onIos();
  // Signed out from another device while this one was open: off, as the next open makes it.
  const on = here.on && read?.rows?.find((/** @type {any} */ d) => d.id === here.id)?.retired_reason !== "signed_out";
  const s = alertState({ signedIn: live, server: read && (read.push ?? null), keyed: pushKeyed(), browser: browserSays(), ios, on });

  /** @param {() => Promise<string>} act */
  const run = async (act) => { setBusy(true); setSaid(""); setSaid(await act()); setBusy(false); setNudge((n) => n + 1); };
  const flip = () => run(async () => {
    if (on) { await disablePush(); return "Turned off."; }
    const r = await enablePush();
    return r.ok ? "Turned on." : enableRefusal(r.reason);
  });
  // One of the OTHERS, by row id rather than by token: a phone that has been
  // lost is not the phone you are holding.
  const signOut = (/** @type {string} */ id) => run(async () => {
    if (id === here.id) { await disablePush(); return "Turned off."; }
    try { await api("/api/devices/retire", { method: "POST", body: { id } }); return "That device gets no more alerts."; }
    catch { return "That device could not be signed out. Try again."; }
  });

  // The ones that are on, then the last five that are not: each signing out leaves a row.
  const devices = [...(read?.rows ?? []).filter((/** @type {any} */ d) => !d.retired_at), ...(read?.rows ?? []).filter((/** @type {any} */ d) => d.retired_at).slice(0, 5)];
  return (
    <section data-testid="alerts-here" data-state={s.state} aria-labelledby="alerts-here-title"
      style={{ background: D.surf1, border: `1px solid ${D.border}`, borderRadius: D.lg, padding: "16px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
        <h3 id="alerts-here-title" style={{ fontFamily: D.head, fontSize: "15px", fontWeight: 700, color: T.content.primary, margin: 0 }}>
          Alerts on this device: <span data-testid="alerts-here-title-state">{s.title.toLowerCase()}</span>
        </h3>
        {s.tap && (
          <button type="button" role="switch" aria-checked={on} aria-labelledby="alerts-here-title" aria-describedby="alerts-here-words"
            disabled={busy} onClick={flip} className="pressBtn" data-testid="alerts-here-switch"
            style={{ minHeight: "44px", minWidth: "72px", padding: "0 16px", borderRadius: D.pill, boxSizing: "border-box",
                     cursor: busy ? "progress" : "pointer", fontFamily: D.body, fontSize: "13px", fontWeight: 700,
                     border: `1px solid ${on ? T.content.primary : T.line.strong}`,
                     background: on ? T.content.primary : "transparent",
                     color: on ? inkOn(T.content.primary) : T.content.primary }}>
            {on ? "On" : "Off"}
          </button>
        )}
      </div>
      <p id="alerts-here-words" data-testid="alerts-here-words" style={{ ...text(), marginTop: "4px", maxWidth: "62ch" }}>{s.words}</p>
      {s.steps && (
        <ol data-testid="alerts-here-steps" style={{ ...text(13, T.content.primary), margin: "8px 0 0", paddingLeft: "20px" }}>
          {s.steps.map((w) => <li key={w} style={{ padding: "2px 0" }}>{w}</li>)}
        </ol>
      )}
      <p role="status" data-testid="alerts-here-said" style={{ ...text(13, T.content.primary), marginTop: said ? "8px" : 0 }}>{said}</p>

      {devices.length > 0 && <>
        <h4 style={{ fontFamily: D.head, fontSize: "13px", fontWeight: 700, color: T.content.primary, margin: "14px 0 4px" }}>My devices</h4>
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {devices.map((/** @type {any} */ d) => (
            <li key={d.id} data-testid="alerts-device" data-active={d.retired_at ? undefined : "true"}
              style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", minHeight: "44px", padding: "4px 0", borderTop: `1px solid ${T.line.normal}` }}>
              <div style={{ minWidth: 0 }}>
                <div style={text(14, T.content.primary)}>{d.label || "A browser"}{d.id === here.id ? " (this one)" : ""}</div>
                <div style={text(12)}>{stateOf(d)}</div>
              </div>
              {!d.retired_at && (
                <button type="button" className="pressBtn" disabled={busy} onClick={() => signOut(d.id)} aria-label={`Stop alerts to ${d.label || "a browser"}, last opened ${when(d.last_seen_at)}`}
                  style={{ minHeight: "44px", padding: "0 16px", borderRadius: D.pill, border: `1px solid ${T.line.strong}`, background: "transparent",
                           color: T.content.primary, cursor: "pointer", fontFamily: D.body, fontSize: "13px", fontWeight: 700, flexShrink: 0 }}>Stop</button>
              )}
            </li>
          ))}
        </ul>
      </>}
    </section>
  );
}
