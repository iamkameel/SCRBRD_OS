import { useEffect, useId, useState } from "react";
import { D, textOn } from "../design/tokens.js";
import { api, signedIn } from "../lib/api.js";
import { humanDate } from "../lib/format.js";
import { saClock, saDate } from "../lib/saTime.js";
import {
  HOLD_INTRO, HOLD_REASON_HINT, REASON_MAX, SWITCH_REASON_HINT, changedByWords, holdButtonWords, holdDoneWords, platformPublicRefusal, publicButtonWords,
  publicDoneWords, publicStateWords, reasonReady, schoolListingWords,
} from "../lib/platformPublic.js";

// ══════════════════════════════════════════════════════
//  THE PUBLIC PAGES, SWITCHED FROM INSIDE THE APP  (PLATFORM_CONTROLS §4.4, slice 2; db/179)
//
//  Two panels for the platform (platform.tenant.manage):
//    PublicPagesSwitch  the platform-wide switch: its state, who last changed
//                       it (a role, never a name) and why, and the switch
//                       with its reason
//    ListingHolds       every school's listing, and a hold on one, with its
//                       reason
//  PublicPagesPanel draws both. They belong on the Platform home (§7, PR
//  #423's PlatformHome.jsx): the switch as its own section after Health, the
//  holds under Schools.
//
//  They decide nothing. Each read answers 404 to anybody but the platform
//  and then nothing is drawn; each change is db/179's to refuse, and the
//  refusal is shown in words. The reason is asked before the trip (ten
//  characters or more, D3) and checked again by the database.
//
//  No child's data: schools' names, the platform's own rows. Floors: 12px
//  text, 44px targets, no motion.
// ══════════════════════════════════════════════════════

const NOTE = () => ({ fontFamily: D.body, fontSize: "12px", lineHeight: 1.5, color: D.textSecondary, margin: 0 });
const LINE = (ok) => ({ fontFamily: D.body, fontSize: "13px", lineHeight: 1.4, color: textOn(ok ? D.emerald : D.rose), margin: "8px 0 0" });

/** "Wed 2 Dec · 09:14", in South African time. @param {string | null} ts */
const when = (ts) => (ts ? `${humanDate(saDate(ts))}${saClock(ts) ? ` · ${saClock(ts)}` : ""}` : "—");

/** One read, re-read when `nonce` moves. Null data: not the platform's to read (404), or not signed in. */
function useRead(path, nonce) {
  const [st, setSt] = useState({ loading: signedIn(), data: null, error: null });
  useEffect(() => {
    if (!signedIn()) return undefined;
    let gone = false;
    api(path, { timeoutMs: 6000 })
      .then((data) => { if (!gone) setSt({ loading: false, data, error: null }); })
      .catch((e) => { if (!gone) setSt({ loading: false, data: null, error: e?.status === 404 ? null : (e?.code || "unreachable") }); });
    return () => { gone = true; };
  }, [path, nonce]);
  return st;
}

/** A reason box with its label: D3's ten characters, and who reads it, said under it. */
function Reason({ value, onChange, testid, label, hint }) {
  const id = useId();
  return (
    <div style={{ marginTop: "10px" }}>
      <label htmlFor={id} style={{ display: "block", fontFamily: D.body, fontSize: "12px", fontWeight: 600, color: D.textPrimary, marginBottom: "4px" }}>
        {label}
      </label>
      <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} data-testid={testid} rows={2} maxLength={REASON_MAX}
        aria-describedby={`${id}-hint`}
        style={{ width: "100%", boxSizing: "border-box", minHeight: "44px", padding: "8px 10px", borderRadius: D.md, border: `1px solid ${D.border}`,
          background: "transparent", color: D.textPrimary, fontFamily: D.body, fontSize: "14px", resize: "vertical" }}/>
      <p id={`${id}-hint`} data-testid={`${testid}-hint`} style={NOTE()}>{hint}</p>
    </div>
  );
}

/** A pill button, 44px tall. */
function Act({ children, onClick, disabled, testid, strong = false }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} data-testid={testid} className="pressBtn"
      style={{ minHeight: "44px", padding: "0 16px", marginTop: "10px", borderRadius: D.pill, cursor: disabled ? "not-allowed" : "pointer",
        border: strong ? "none" : `1px solid ${D.border}`, background: strong ? `${D.rose}22` : "transparent", opacity: disabled ? 0.6 : 1,
        color: strong ? textOn(D.rose) : D.textPrimary, fontFamily: D.head, fontSize: "13px", fontWeight: 700 }}>
      {children}
    </button>
  );
}

/** The platform-wide switch (§4.4). */
export function PublicPagesSwitch() {
  const [nonce, setNonce] = useState(0);
  const { loading, data, error } = useRead("/api/platform/public-pages", nonce);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(/** @type {{ok: boolean, text: string} | null} */ (null));
  if (loading) return <p role="status" style={NOTE()}>Asking the server for the public pages' switch…</p>;
  if (error) return <p role="alert" style={{ ...NOTE(), color: textOn(D.rose) }}>Couldn't read the public pages' switch ({error}). Nothing has changed.</p>;
  if (!data) return null;
  const flip = async () => {
    if (busy || !reasonReady(reason)) return;
    setBusy(true); setSaid(null);
    const to = !data.on;
    try {
      const r = await api("/api/platform/public-pages", { method: "POST", body: { on: to, reason } });
      setSaid({ ok: true, text: publicDoneWords(to, r?.unchanged === true) });
      setReason("");
    } catch (e) { setSaid({ ok: false, text: platformPublicRefusal(e) }); }
    setBusy(false);
    setNonce((n) => n + 1);
  };
  return (
    <div data-testid="platform-public-pages">
      <p data-testid="platform-public-state" style={{ fontFamily: D.body, fontSize: "14px", fontWeight: 600, color: data.serving ? textOn(D.emerald) : D.textPrimary, margin: 0 }}>
        {publicStateWords(data)}
      </p>
      <p data-testid="platform-public-last" style={{ ...NOTE(), marginTop: "4px", overflowWrap: "anywhere" }}>
        Last changed {when(data.changedAt)} by {changedByWords({ mine: data.mine, role: data.changedByRole })}. Why: {data.reason}
      </p>
      <Reason value={reason} onChange={setReason} testid="platform-public-reason" hint={SWITCH_REASON_HINT}
        label={data.on ? "Why are you switching the public pages off?" : "Why are you switching the public pages on?"}/>
      <Act onClick={flip} disabled={busy || !reasonReady(reason)} testid="platform-public-switch" strong={data.on}>{publicButtonWords(data.on)}</Act>
      {said && <p role={said.ok ? "status" : "alert"} data-testid={said.ok ? "platform-public-done" : "platform-public-refused"} style={LINE(said.ok)}>{said.text}</p>}
    </div>
  );
}

/** One school's row: its line, and the hold with its reason when opened. */
function HoldRow({ s, onDone }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(/** @type {{ok: boolean, text: string} | null} */ (null));
  const act = async () => {
    if (busy || !reasonReady(reason)) return;
    setBusy(true); setSaid(null);
    const to = !s.held;
    try {
      const r = await api(`/api/schools/${s.schoolId}/listing/hold`, { method: "POST", body: { held: to, reason } });
      setSaid({ ok: true, text: holdDoneWords(to, r?.unchanged === true, s.name) });
      setReason(""); setOpen(false);
      onDone();
    } catch (e) { setSaid({ ok: false, text: platformPublicRefusal(e) }); }
    setBusy(false);
  };
  return (
    <div data-testid={`platform-hold-row-${s.schoolId}`} style={{ padding: "10px 0", borderTop: `1px solid ${D.border}` }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 12px" }}>
        <div style={{ flex: "1 1 220px", minWidth: 0 }}>
          <div style={{ fontFamily: D.body, fontSize: "13px", fontWeight: 600, color: D.textPrimary, overflowWrap: "anywhere" }}>{s.name}</div>
          <div data-testid={`platform-hold-state-${s.schoolId}`} style={NOTE()}>{schoolListingWords(s)}</div>
          {s.held && (
            <div style={{ ...NOTE(), overflowWrap: "anywhere" }}>
              Since {when(s.heldAt)}, by {changedByWords({ mine: s.mine, role: s.heldByRole })}. Why: {s.reason}
            </div>
          )}
        </div>
        {!open && <Act onClick={() => { setOpen(true); setSaid(null); }} testid={`platform-hold-open-${s.schoolId}`}>{holdButtonWords(s.held)}</Act>}
      </div>
      {open && (
        <div>
          <Reason value={reason} onChange={setReason} testid={`platform-hold-reason-${s.schoolId}`} hint={HOLD_REASON_HINT}
            label={s.held ? `Why are you lifting ${s.name}'s hold?` : `Why are you holding ${s.name} off the home page?`}/>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            <Act onClick={act} disabled={busy || !reasonReady(reason)} testid={`platform-hold-save-${s.schoolId}`} strong={!s.held}>{holdButtonWords(s.held)}</Act>
            <Act onClick={() => { setOpen(false); setReason(""); }} testid={`platform-hold-cancel-${s.schoolId}`}>Cancel</Act>
          </div>
        </div>
      )}
      {said && <p role={said.ok ? "status" : "alert"} data-testid={said.ok ? `platform-hold-done-${s.schoolId}` : `platform-hold-refused-${s.schoolId}`} style={LINE(said.ok)}>{said.text}</p>}
    </div>
  );
}

/** Every school's listing, and a hold on one (§4.4, D17). */
export function ListingHolds() {
  const [nonce, setNonce] = useState(0);
  const { loading, data, error } = useRead("/api/platform/listing-holds", nonce);
  if (loading) return <p role="status" style={NOTE()}>Asking the server for the schools' listings…</p>;
  if (error) return <p role="alert" style={{ ...NOTE(), color: textOn(D.rose) }}>Couldn't read the schools' listings ({error}). Nothing has changed.</p>;
  if (!data) return null;
  const schools = data.schools ?? [];
  return (
    <div data-testid="platform-listing-holds">
      <p style={{ ...NOTE(), marginBottom: "4px" }}>{HOLD_INTRO}</p>
      {schools.length === 0 && <p style={NOTE()}>No school is on SCRBRD yet.</p>}
      {schools.map((s) => <HoldRow key={s.schoolId} s={s} onDone={() => setNonce((n) => n + 1)}/>)}
    </div>
  );
}

/** Both, as one panel, until the Platform home (§7) gives each its section. */
export function PublicPagesPanel() {
  const a = useId(), b = useId();
  return (
    <div data-testid="platform-public-panel" style={{ display: "grid", gap: "12px" }}>
      <section aria-labelledby={a} style={{ background: D.surf1, border: `1px solid ${D.border}`, borderRadius: D.lg, padding: "14px 16px", minWidth: 0 }}>
        <h3 id={a} style={{ fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary, margin: "0 0 8px" }}>Public pages</h3>
        <PublicPagesSwitch/>
      </section>
      <section aria-labelledby={b} style={{ background: D.surf1, border: `1px solid ${D.border}`, borderRadius: D.lg, padding: "14px 16px", minWidth: 0 }}>
        <h3 id={b} style={{ fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary, margin: "0 0 8px" }}>Schools on the home page</h3>
        <ListingHolds/>
      </section>
    </div>
  );
}
