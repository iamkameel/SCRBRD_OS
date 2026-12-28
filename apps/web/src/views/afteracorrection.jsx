import { NEEDED, isCovered, lockedAct, stepNeeded, stepOf } from "../lib/secondStep.js";
import { Covered } from "../ui/covered.jsx";
import { useEffect, useId, useState } from "react";
import { D, T, inkOn, textOn } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { schoolsWhere } from "../lib/session.js";
import { BORN_LINKS_NOTE, FOLLOWUP_MESSAGE, LIMITS_FOLLOW, followupWords } from "@scrbrd/policy/date-of-birth";

/**
 * "After a correction" (db/188; the re-dating design §3.2, §4.1, §5.1): what
 * followed a corrected date of birth, one row per thing, each with its one
 * next act. A link the corrected date ends later waits for the office:
 * "Reopen her link" or "Leave it ended" (with a reason). Everything else has
 * already happened (a link ended sooner, a sheet he lost, a match he played
 * over age) and is marked "Seen". Bowling limits a correction would loosen
 * wait for "His limits follow the corrected date" (db/190, §9 Q3), which
 * settles the hold.
 *
 *   GET  /api/schools/:id/date-of-birth/followups[?player=]   (the office alone)
 *   POST /api/date-of-birth/followups/:item/reopen
 *   POST /api/date-of-birth/followups/:item/settle  { how, reason? }
 *
 * The school office's alone (the server asks again). Floors: 12px text, 44px
 * taps, both themes through the tokens.
 */

const sub = () => ({ fontFamily: D.body, fontSize: "13px", lineHeight: 1.5, color: D.textSecondary });

/** A day as the office reads it: 4 Dec 2026. @param {string} iso */
const dayOf = (iso) => {
  const d = iso ? new Date(`${String(iso).slice(0, 10)}T12:00:00Z`) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "";
};

/** The school's day (Johannesburg), yyyy-mm-dd. */
const todayIso = () => new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);

/**
 * @param {{ tone: "go" | "plain", disabled?: boolean, onClick: () => void, testid: string, children: any }} p
 */
function Act({ tone, disabled, onClick, testid, children }) {
  const go = tone === "go";
  return (
    <button type="button" className="pressBtn" disabled={disabled} onClick={onClick} data-testid={testid}
      style={{ minHeight: "44px", padding: "10px 16px", borderRadius: D.pill, cursor: disabled ? "not-allowed" : "pointer",
               border: go ? "1px solid transparent" : `1px solid ${D.border}`, background: go ? T.light.action : D.surf1,
               color: go ? T.light.actionInk : D.textPrimary, fontFamily: D.head, fontSize: "13px", fontWeight: 700,
               opacity: disabled ? 0.5 : 1 }}>
      {children}
    </button>
  );
}

/**
 * One row: its words, and its act. "Leave it ended" opens a reason first.
 * @param {{ row: any, busy: boolean, onAct: (row: any, act: "reopen" | "left_ended" | "limits" | "confirm" | "seen", reason?: string) => void }} p
 */
function FollowupRow({ row, busy, onAct }) {
  const [leaving, setLeaving] = useState(false);
  const [why, setWhy] = useState("");
  const idWhy = useId();
  const { line, act } = followupWords(row, todayIso(), dayOf);
  const enough = why.trim().length >= 10;
  return (
    <li data-testid="after-correction-row" data-item={row.itemId} data-what={row.what}
        style={{ padding: "10px 12px", borderRadius: D.md, border: `1px solid ${D.border}`, background: D.surf2 }}>
      <div style={{ fontFamily: D.body, fontSize: "14px", lineHeight: 1.5, color: D.textPrimary, overflowWrap: "anywhere" }}>{line}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "8px" }}>
        {act === "reopen" ? (
          <>
            <Act tone="go" disabled={busy} onClick={() => onAct(row, "reopen")} testid="after-correction-reopen">Reopen her link</Act>
            <Act tone="plain" disabled={busy} onClick={() => setLeaving((v) => !v)} testid="after-correction-leave">Leave it ended</Act>
          </>
        ) : act === "confirm" ? (
          <Act tone="go" disabled={busy} onClick={() => onAct(row, "confirm")} testid="after-correction-confirm">Confirm his date</Act>
        ) : act === "limits" ? (
          <Act tone="go" disabled={busy} onClick={() => onAct(row, "limits")} testid="after-correction-limits">{LIMITS_FOLLOW}</Act>
        ) : (
          <Act tone="plain" disabled={busy} onClick={() => onAct(row, "seen")} testid="after-correction-seen">Seen</Act>
        )}
      </div>
      {leaving && (
        <div style={{ marginTop: "8px" }}>
          <label htmlFor={idWhy} style={{ ...sub(), display: "block" }}>Why is it left ended? Kept with the office, never shown to her.</label>
          <input id={idWhy} value={why} maxLength={2000} onChange={(e) => setWhy(e.target.value)} data-testid="after-correction-reason"
            placeholder="Custody order seen"
            style={{ width: "100%", minHeight: "44px", padding: "9px 12px", boxSizing: "border-box", marginTop: "4px",
                     background: D.surf1, border: `1px solid ${D.border}`, borderRadius: D.md, color: D.textPrimary,
                     fontFamily: D.body, fontSize: "14px" }}/>
          <div style={{ marginTop: "8px" }}>
            <Act tone="go" disabled={busy || !enough} onClick={() => onAct(row, "left_ended", why.trim())} testid="after-correction-leave-save">
              Leave it ended
            </Act>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * The rows of one school (or one boy at it), with the acts. `rows` given:
 * drawn as they are (the correction's own answer) and read again after an
 * act; otherwise read from the school's list.
 * `onCount` hears how many rows the list holds, each time it is read.
 * @param {{ schoolId: string, playerId?: string | null, rows?: any[] | null, onChanged?: () => void, onCount?: (n: number) => void }} p
 */
export function AfterCorrectionRows({ schoolId, playerId = null, rows: given = null, onChanged, onCount }) {
  const [rows, setRows] = useState(/** @type {any[] | null | "refused"} */ (given));
  const [busy, setBusy] = useState(/** @type {string | null} */ (null));
  const [said, setSaid] = useState(/** @type {{ bad: boolean, text: string } | null} */ (null));
  const path = `/api/schools/${encodeURIComponent(schoolId)}/date-of-birth/followups${playerId ? `?player=${encodeURIComponent(playerId)}` : ""}`;
  const [kept, setKept] = useState(/** @type {import("../lib/secondStep.js").SecondStep | null} */ (null));
  const read = () => api(path).then((r) => { setKept(isCovered(r) ? stepOf(r) : null); return r?.rows ?? []; });
  useEffect(() => {
    if (given) { setRows(given); return undefined; }
    let off = false;
    read().then((rs) => { if (!off) setRows(rs); }).catch((e) => { if (!off) { setKept(stepNeeded(e)); setRows("refused"); } });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, given]);
  const onAct = async (/** @type {any} */ row, /** @type {string} */ act, /** @type {string | undefined} */ reason) => {
    setBusy(row.itemId); setSaid(null);
    /** @type {{ bad: boolean, text: string }} */
    let note;
    try {
      if (act === "confirm") {
        // db/190: "Confirm his date" (db/173's door); the link that waited ends with it.
        await api(`/api/players/${encodeURIComponent(row.playerId)}/date-of-birth/confirm`, { method: "POST", body: {} });
        note = { bad: false, text: "His date is confirmed. The link that waited for it has moved." };
      } else if (act === "reopen") {
        const r = await api(`/api/date-of-birth/followups/${encodeURIComponent(row.itemId)}/reopen`, { method: "POST", body: {} });
        note = { bad: false, text: r?.endsOn ? `Reopened: the link now runs to ${dayOf(r.endsOn)}.` : "Reopened: the link is open while he is at school." };
      } else {
        await api(`/api/date-of-birth/followups/${encodeURIComponent(row.itemId)}/settle`,
                  { method: "POST", body: { how: act === "limits" ? "seen" : act, reason } });
        note = { bad: false, text: act === "limits" ? "His bowling limits now follow the corrected date."
                                 : act === "seen" ? "Marked seen." : "Left ended. The reason is kept with the office." };
      }
    } catch (e) {
      const code = /** @type {any} */ (e)?.code;
      note = { bad: true, text: code === NEEDED ? lockedAct() : FOLLOWUP_MESSAGE[code] ?? "That could not be done. Try again." };
    }
    // The list is read again before anything is said, so the words and the
    // list agree.
    try { setRows(await read()); } catch { /* the row stays; the note says what happened */ }
    setSaid(note); setBusy(null);
    if (!note.bad) onChanged?.();
  };
  const n = Array.isArray(rows) ? rows.length : 0;
  useEffect(() => { onCount?.(n); }, [n, onCount]);
  if (kept && !n) return <Covered step={kept} compact onRetry={() => { read().then(setRows, () => {}); }} testId="after-correction-covered"/>;
  if (rows === "refused") return null;
  const list = rows ?? [];
  return (
    <div data-testid="after-correction-school" data-school={schoolId}>
      {rows === null && <div style={sub()}>Reading the list…</div>}
      {rows !== null && list.length === 0 && <div data-testid="after-correction-none" style={sub()}>Nothing waits after a correction.</div>}
      {list.length > 0 && (
        <ul style={{ margin: "8px 0 0", padding: 0, listStyle: "none", display: "grid", gap: "8px" }}>
          {list.map((r) => <FollowupRow key={r.itemId} row={r} busy={busy === r.itemId} onAct={onAct}/>)}
        </ul>
      )}
      {list.some((r) => String(r.what).startsWith("link_")) && (
        <p data-testid="after-correction-note" style={{ ...sub(), margin: "8px 0 0", maxWidth: "62ch" }}>{BORN_LINKS_NOTE}</p>
      )}
      {said && <div role={said.bad ? "alert" : "status"} data-testid="after-correction-said"
                    style={{ ...sub(), marginTop: "8px", color: said.bad ? textOn(D.rose) : D.textPrimary }}>{said.text}</div>}
    </div>
  );
}

/** The panel on Settings: one list per school where this person is the office. */
export function AfterCorrectionPanel() {
  const schools = schoolsWhere("player.identity.read");
  // The count on the queue (§5.2, "the office: every item"): how many wait,
  // across this person's schools, read again after each act.
  const [counts, setCounts] = useState(/** @type {Record<string, number>} */ ({}));
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (schools.length === 0) return null;
  return (
    <section data-testid="after-correction" aria-labelledby="after-correction-h"
      style={{ marginBottom: "16px", padding: "16px", borderRadius: D.lg, border: `1px solid ${D.border}`, background: D.surf1 }}>
      <h2 id="after-correction-h" style={{ margin: 0, fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary,
                                           display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
        After a correction
        {total > 0 && (
          <span data-testid="after-correction-count" aria-label={`${total} waiting`}
            style={{ minWidth: "24px", padding: "2px 8px", borderRadius: D.pill, background: D.indigo, color: inkOn(D.indigo),
                     fontFamily: D.head, fontSize: "12px", fontWeight: 700, textAlign: "center" }}>{total}</span>
        )}
      </h2>
      <div style={{ ...sub(), margin: "3px 0 6px", maxWidth: "62ch" }}>
        What followed a corrected date of birth. What narrows has already happened; what would give a parent back a link waits for you here.
      </div>
      {schools.map((s) => (
        <div key={s.id}>
          {schools.length > 1 && <div style={{ fontFamily: D.head, fontSize: "13px", fontWeight: 700, color: D.textPrimary, marginTop: "10px" }}>{s.name}</div>}
          <AfterCorrectionRows schoolId={s.id} onCount={(n) => setCounts((c) => (c[s.id] === n ? c : { ...c, [s.id]: n }))}/>
        </div>
      ))}
    </section>
  );
}
