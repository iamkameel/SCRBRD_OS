import { useEffect, useState } from "react";
import { D, textOn } from "../design/tokens.js";
import { api, apiStatus, signedIn } from "../lib/api.js";
import { PLATFORM_ONLY } from "@scrbrd/policy/capabilities";
import { holdsCapability } from "../rbac/index.js";
import { Btn, Card } from "../ui/primitives.jsx";
import { displayUrl } from "../display/data.js";
import { qrMatrix, qrPath } from "../lib/qr.js";
import { listingLine, pagesServed } from "../lib/listing.js";

/**
 * Putting a side of a fixture on the public pages (SCRBRD-083 phase 1).
 *
 * fixture_publish() (db/47) decides who may: broadcast.publish at THAT side's
 * school and team — the home school publishes its own side, the away school
 * its own (L5, each school speaks for its own children). The `may_publish`
 * the read returns is the same app_can() question, so a side the reader
 * cannot publish shows its state and no button. The check on the role below
 * only decides whether to draw the panel at all; the database is the gate.
 *
 * Off by default, and nothing is public until a deployment switches the pages
 * on (PUBLIC_PAGES=on, after the information officer's confirmation). The
 * panel says which, so a school is never told a page is live when it is not.
 *
 * Never drawn for a platform role (Kameel, K1: "a person with a live platform
 * role never lists or publishes for a school"); fixture_publish() refuses him
 * (db/179), and the read says may_publish false for him, a support session
 * included.
 */

const SIDE = { home: "Home side", away: "Away side" };
const REFUSAL = {
  not_permitted: "You may not publish that side — only its own school's publisher can.",
  side_not_on_platform: "That side's school is not on SCRBRD, so it is never named and cannot be published.",
  no_such_fixture: "That fixture could not be found.",
  platform_never_publishes: "Nothing was changed. SCRBRD never publishes for a school; only the school's own publisher can.",
};

/** A role that carries a platform-only capability: the platform's, not a school's. @param {string} role */
export const platformRole = (role) => PLATFORM_ONLY.some((c) => holdsCapability(role, c));

export function PublishPanel({ matchId, role, schools = null }) {
  const [sides, setSides] = useState(null);
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const [pagesOn, setPagesOn] = useState(null);
  const [nonce, setNonce] = useState(0);
  const [listed, setListed] = useState(/** @type {Record<string, boolean>} */ ({}));
  const show = signedIn() && holdsCapability(role, "broadcast.publish") && !platformRole(role);
  const homeSchool = schools?.home, awaySchool = schools?.away;

  useEffect(() => {
    if (!show) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const r = await api(`/api/matches/${matchId}/publication`);
        if (!cancelled) setSides(r.sides ?? []);
        // Whether each school this reader publishes for lists (SCRBRD-142). A
        // 404 is a reader who may not see the setting: no entry, no line.
        const schoolOf = { home: homeSchool, away: awaySchool };
        const mine = (r.sides ?? []).filter((x) => x.on_platform && x.may_publish && schoolOf[x.side]);
        const got = {};
        for (const id of new Set(mine.map((x) => schoolOf[x.side]))) {
          try { const l = await api(`/api/schools/${id}/listing`); got[id] = { listed: l.listed === true, held: l.held === true }; } catch { /* not readable: nothing said */ }
        }
        if (!cancelled) setListed(got);
      } catch { if (!cancelled) setSides([]); }
      const s = await apiStatus();
      if (!cancelled) setPagesOn(pagesServed(s?.health));
    })();
    return () => { cancelled = true; };
  }, [matchId, nonce, show, homeSchool, awaySchool]);

  if (!show || !sides) return null;
  const set = async (side, published) => {
    setSaid(""); setBusy(true);
    try {
      await api(`/api/matches/${matchId}/publication`, { method: "POST", body: { side, published } });
      setNonce((n) => n + 1);
    } catch (e) { setSaid(REFUSAL[e.code] ?? `Refused (${e.code ?? "unreachable"}).`); }
    finally { setBusy(false); }
  };
  const anyPublished = sides.some((s) => s.published);
  return (
    <Card sx={{ padding: "14px", marginBottom: "12px" }} data-testid="publish-panel">
      <div style={{ fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textPrimary, marginBottom: "6px" }}>Public page</div>
      <p style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, margin: "0 0 10px" }}>
        Each school publishes its own side. A published side's players are named only where their family has consented;
        everyone else is shown by position.
      </p>
      {sides.map((s) => (
        <div key={s.side} data-testid={`publish-${s.side}`} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", padding: "6px 0", borderTop: `1px solid ${D.border}` }}>
          <span style={{ fontFamily: D.body, fontSize: "12px", color: D.textPrimary }}>
            {SIDE[s.side]} · <strong data-testid={`publish-${s.side}-state`}>{!s.on_platform ? "not on SCRBRD" : s.published ? "published" : "not published"}</strong>
          </span>
          {s.on_platform && s.may_publish && (
            <Btn size="sm" variant={s.published ? "ghost" : "primary"} disabled={busy} onClick={() => set(s.side, !s.published)}
              data-testid={`publish-${s.side}-toggle`}>{s.published ? "Withdraw" : "Publish"}</Btn>
          )}
        </div>
      ))}
      {[...new Set(sides.filter((s) => s.on_platform && s.may_publish).map((s) => schools?.[s.side]))].filter((id) => id && listed[id] != null).map((id) => (
        <p key={id} data-testid="publish-listing" style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, margin: "8px 0 0" }}>
          {listingLine({ listed: listed[id].listed, held: listed[id].held, pagesOn, published: sides.some((s) => s.published && schools?.[s.side] === id) })}
        </p>
      ))}
      {anyPublished && (
        <p style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, margin: "8px 0 0" }} data-testid="publish-link">
          {pagesOn === false
            ? "Public pages are switched off on this deployment, so nothing is public yet."
            : <>Link: <a href={`/live/${matchId}`} style={{ color: D.textPrimary }}>/live/{matchId}</a> (not listed by search engines)</>}
        </p>
      )}
      {sides.find((s) => s.side === "home")?.published && pagesOn !== false && (
        <GroundDisplaySetup matchId={matchId} sides={sides}/>
      )}
      {said && <div role="alert" data-testid="publish-refused" style={{ fontFamily: D.body, fontSize: "12px", color: textOn(D.rose), marginTop: "8px" }}>{said}</div>}
    </Card>
  );
}

// ── The ground display (SCRBRD-133 G1, §1.3; redesign slice 23) ──

/** The three switches, each with its one line (slice 23). The settings travel in the link. */
const SWITCHES = [
  ["daylight", "Daylight", "Lifts the quieter text for a screen in the sun."],
  ["long", "Long panels (24 seconds)", "Each panel under the score stays twice as long."],
  ["motion", "Reduce motion", "Every change is a cut, with nothing sliding or turning."],
];

/** Copy text: the clipboard where there is one, else a selected text area. @param {string} text */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* the fallback */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const done = document.execCommand("copy");
    document.body.removeChild(ta);
    return done;
  } catch { return false; }
}

/**
 * Under the switch that publishes the live page: the ground display's set-up,
 * as three plain steps and one primary (slice 23): publish the fixture; open
 * this link on the screen (Copy the display link; Open it here; its QR code);
 * leave it. Then three switches, each with one line, and how many of the side
 * the public surfaces name (D3). On exactly when the home side is published
 * (D2) — the display IS the public page, drawn for a pavilion TV, and signs in
 * as nothing (D1).
 *
 * The settings travel in the link (`?theme=daylight&dwell=long&motion=reduce`):
 * nothing is stored and nothing is counted (§1.3, 083 Q8). The names line is
 * the publication read's count (publication-api.mjs), the public projection's
 * own answer for each boy of a side this reader may publish — a count, never
 * a name. The lever it points at is consent, not a looser screen (D3). Q14:
 * the pace it claims ("every 15 seconds") is never faster than it reads.
 */
function GroundDisplaySetup({ matchId, sides }) {
  const [on, setOn] = useState({ daylight: false, long: false, motion: false });
  const [copied, setCopied] = useState(/** @type {null | boolean} */ (null));
  const url = displayUrl(window.location.origin, matchId, { theme: on.daylight ? "daylight" : "floodlit", dwell: on.long ? "long" : "normal", reduceMotion: on.motion });
  const qr = qrPath(qrMatrix(url));
  const counted = sides.filter((s) => s.names);
  useEffect(() => { setCopied(null); }, [url]);
  const copy = async () => setCopied(await copyText(url));
  const step = { fontFamily: D.body, fontSize: "14px", color: D.textPrimary, lineHeight: 1.45 };
  const quiet = { fontFamily: D.body, fontSize: "13px", color: D.textMuted, margin: 0, lineHeight: 1.45 };
  return (
    <section data-testid="display-setup" aria-label="Ground display" style={{ borderTop: `1px solid ${D.border}`, marginTop: "10px", paddingTop: "10px" }}>
      <div style={{ fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textPrimary, marginBottom: "6px" }}>Ground display</div>
      <ol data-testid="display-setup-steps" style={{ margin: 0, paddingLeft: "22px", display: "grid", gap: "12px" }}>
        <li style={step} data-testid="display-setup-step-1">Publish the fixture. <span style={{ color: D.textMuted }}>Done.</span></li>
        <li style={step} data-testid="display-setup-step-2">
          Open this link on the screen.
          <div style={{ display: "flex", gap: "14px", flexWrap: "wrap", alignItems: "flex-start", marginTop: "8px" }}>
            <div style={{ display: "grid", gap: "8px", minWidth: 0, flex: "1 1 220px" }}>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <Btn variant="primary" onClick={copy} data-testid="display-setup-copy">Copy the display link</Btn>
                <a href={url} data-testid="display-setup-open" target="_blank" rel="noreferrer noopener"
                  style={{ display: "inline-flex", alignItems: "center", minHeight: "44px", padding: "0 8px", fontFamily: D.body, fontSize: "14px", color: D.textPrimary }}>
                  Open it here
                </a>
              </div>
              <span role="status" data-testid="display-setup-copied" style={{ ...quiet, minHeight: "1.45em" }}>
                {copied === true ? "Copied. Paste it into the screen's browser." : copied === false ? "Couldn't copy. Press and hold the link below to copy it." : ""}
              </span>
              <span data-testid="display-setup-link" style={{ fontFamily: D.mono, fontSize: "12px", color: D.textPrimary, overflowWrap: "anywhere" }}>{url}</span>
            </div>
            <svg data-testid="display-setup-qr" viewBox={`0 0 ${qr.size} ${qr.size}`} width="132" height="132" role="img"
              aria-label="QR code for the ground display's link" shapeRendering="crispEdges" style={{ background: "#ffffff", borderRadius: "6px", flexShrink: 0 }}>
              <path d={qr.d} fill="#000000"/>
            </svg>
          </div>
        </li>
        <li style={step} data-testid="display-setup-step-3">Leave it. It runs itself, updates every 15 seconds, and sleeps ten minutes after the result.</li>
      </ol>
      <div style={{ display: "grid", gap: "4px", marginTop: "12px" }}>
        {SWITCHES.map(([key, label, line]) => (
          <label key={key} style={{ display: "flex", alignItems: "flex-start", gap: "10px", minHeight: "44px", padding: "4px 0", cursor: "pointer",
            borderTop: `1px solid ${D.border}` }}>
            <input type="checkbox" role="switch" checked={on[key]} onChange={(e) => setOn((o) => ({ ...o, [key]: e.target.checked }))}
              data-testid={`display-setup-${key}`} style={{ width: "22px", height: "22px", margin: "11px 0 0", flexShrink: 0 }}/>
            <span style={{ display: "grid", gap: "2px", paddingTop: "10px" }}>
              <span style={{ fontFamily: D.body, fontSize: "14px", fontWeight: 600, color: D.textPrimary }}>{label}</span>
              <span style={quiet}>{line}</span>
            </span>
          </label>
        ))}
      </div>
      <p data-testid="display-setup-promise" style={{ ...quiet, color: D.textPrimary, marginTop: "8px" }}>No sign-in. It shows only what the public page shows.</p>
      {counted.map((s) => (
        <p key={s.side} data-testid={`display-setup-names-${s.side}`} style={{ fontFamily: D.body, fontSize: "12px", color: D.textPrimary, margin: "8px 0 0" }}>
          {SIDE[s.side]}: {s.names.total
            ? <><strong>{s.names.named} of {s.names.total}</strong> named on public surfaces · <strong>{s.names.positions}</strong> shown by position</>
            : "nobody of this side is on the team sheet or in the scorebook yet"}
        </p>
      ))}
      {counted.length > 0 && (
        <details data-testid="display-setup-consent" style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, marginTop: "6px" }}>
          <summary style={{ cursor: "pointer", minHeight: "44px", display: "flex", alignItems: "center", color: D.textPrimary }}>Why a boy is shown by position</summary>
          <p style={{ margin: "4px 0 0" }}>
            A boy is named — initial and surname — only where his family&apos;s consent to public naming is recorded with the school
            office, from the admission form, and nothing else stops it (a never-public mark, or names switched off for his age
            group). Everyone else is shown as Batter or Bowler. The display follows the same rule as the live page: recording
            consent is the only way to name a boy on it.
          </p>
        </details>
      )}
    </section>
  );
}
