/**
 * A pupil leaving the school, and coming back (db/180, ACCOUNT_LIFECYCLE §3,
 * D7), on the Squad screen. The school office's alone: player.profile.manage
 * (the director of sport, the school administrator, the sports
 * administrator). The server asks again, and holds every rule.
 *
 *   RecordLeaving   Edit Profile → "Record that he has left": the day (up to
 *                   30 days back, never ahead), why, the school on SCRBRD he
 *                   moved to, the office's own note, the public pages tick
 *                   for whoever manages parents' links when it can take
 *                   anything off (Q5: off), and "the office will tell his
 *                   parents itself" (off: the app tells them). What
 *                   follows, and every role of his that ends, is said before
 *                   the tap (GET …/leave-preview); while he is scoring a
 *                   live match the leaving waits. POST …/leave.
 *   LeftTheSchool   Squad → "Left the school": every pupil recorded as
 *                   having left and not come back, the day and why, and "He
 *                   has come back": the day and his side. POST …/return.
 *
 * The office's note is shown back to the office only (the server answers it
 * to nobody else). Floors: nothing read under 12px, nothing pressed under
 * 44px.
 */
import { isCovered, stepNeeded, stepOf } from "../lib/secondStep.js";
import { Covered } from "../ui/covered.jsx";
import { useEffect, useId, useState } from "react";
import { D, inkOn, textOn } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { useRows } from "../lib/live.js";
import { holdsCapability } from "../rbac/index.js";
import { officeHolds } from "../lib/session.js";
import { compareTeams, teamLabel, teamsForLevel } from "@scrbrd/policy/teams";
import { BACK_DAYS, LEAVE_KINDS, LEAVE_SAY, NOTE_MAX, dayWords, daysBefore, kindWords, leaveRefusal, leavingSays, returnSays, roleEndWords, schoolToday } from "../lib/playerLeave.js";

const heading = () => ({ fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textMuted, letterSpacing: "0.08em", textTransform: "uppercase", margin: "0 0 6px" });
const field = () => ({ width: "100%", minHeight: "44px", padding: "9px 12px", background: D.surf2, boxSizing: "border-box",
  border: `1px solid ${D.border}`, borderRadius: D.md, color: D.textPrimary, fontFamily: D.body, fontSize: "14px" });
const note = (bad) => ({ fontFamily: D.body, fontSize: "12px", margin: "6px 0 0", color: bad ? textOn(D.rose) : D.textSecondary });
const label = () => ({ ...note(false), display: "block", marginTop: "10px" });
const pill = (main) => ({ minHeight: "44px", padding: "8px 16px", marginTop: "8px", borderRadius: D.pill, cursor: "pointer",
  background: main ? D.sky : "transparent", border: main ? "1px solid transparent" : `1px solid ${D.border}`,
  color: main ? inkOn(D.sky) : D.textPrimary, fontFamily: D.head, fontSize: "12px", fontWeight: 700 });

/** May this person record a leaving or a return? The school's own staff (player_departure_office()), and not SCRBRD's. */
export const mayRecordLeaving = (role) => holdsCapability(role, "player.profile.manage") && officeHolds("player.profile.manage");

/**
 * "Record that he has left", closed until pressed.
 * @param {{ role: string, player: { id: string, name: string }, onLeft?: () => void }} props
 */
export function RecordLeaving({ role, player, onLeft }) {
  const today = schoolToday();
  const ids = { on: useId(), kind: useId(), to: useId(), note: useId(), tick: useId(), quiet: useId() };
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ leftOn: today, kind: "", toSchoolId: "", note: "", publicNameOff: false, officeTells: false });
  // What the server says the leaving will do (GET …/leave-preview).
  const [pre, setPre] = useState(/** @type {any} */ (null));
  const [nonce, setNonce] = useState(0);
  const [schools, setSchools] = useState(/** @type {{ id: string, name: string }[]} */ ([]));
  const [said, setSaid] = useState({ text: "", bad: false });
  const [busy, setBusy] = useState(false);
  // The tick only where it can take something off (the server's word).
  const mayTick = holdsCapability(role, "guardian.link.manage") && pre?.publicNameTick === "ok";
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    setPre(null);
    api(`/api/players/${player.id}/leave-preview`).then((r) => { if (live) setPre(r ? { ...r, kept: isCovered(r, "guardian.link.manage") ? stepOf(r) : null } : null); }).catch((e) => { if (live) setPre({ failed: true, step: stepNeeded(e) }); });
    return () => { live = false; };
  }, [open, player.id, nonce]);
  useEffect(() => {
    if (!open || v.kind !== "transferred" || schools.length) return undefined;
    let live = true;
    api("/api/schools").then((r) => { if (live) setSchools(Array.isArray(r?.rows) ? r.rows : []); }).catch(() => {});
    return () => { live = false; };
  }, [open, v.kind, schools.length]);
  const ready = v.leftOn && v.kind && (v.kind !== "transferred" || v.toSchoolId) && v.note.length <= NOTE_MAX
    && pre && !pre.failed && !pre.scoringNow;
  const save = async () => {
    setBusy(true); setSaid({ text: "", bad: false });
    try {
      await api(`/api/players/${player.id}/leave`, { method: "POST", body: {
        leftOn: v.leftOn, kind: v.kind, toSchoolId: v.kind === "transferred" ? v.toSchoolId : null,
        note: v.note.trim() || null, publicNameOff: mayTick && v.publicNameOff, tellParents: !v.officeTells } });
      setOpen(false);
      setSaid({ text: `Recorded: ${player.name} left the school on ${dayWords(v.leftOn)}.`, bad: false });
      onLeft?.();
    } catch (e) { setSaid({ text: leaveRefusal(e), bad: true }); }
    finally { setBusy(false); }
  };
  if (!mayRecordLeaving(role)) return null;
  return (
    <div data-testid="edit-leave">
      <p style={heading()}>Leaving the school</p>
      {!open && (
        <button type="button" className="pressBtn" data-testid="edit-leave-open" style={pill(false)}
          onClick={() => { setV({ leftOn: today, kind: "", toSchoolId: "", note: "", publicNameOff: false, officeTells: false }); setSaid({ text: "", bad: false }); setOpen(true); }}>
          Record that he has left</button>
      )}
      {open && <>
        <label htmlFor={ids.on} style={label()}>The day he left</label>
        <input id={ids.on} type="date" value={v.leftOn} min={daysBefore(today, BACK_DAYS)} max={today}
          onChange={(e) => setV((x) => ({ ...x, leftOn: e.target.value }))} style={field()} data-testid="edit-leave-on"/>
        <label htmlFor={ids.kind} style={label()}>Why he left</label>
        <select id={ids.kind} value={v.kind} onChange={(e) => setV((x) => ({ ...x, kind: e.target.value }))} style={field()} data-testid="edit-leave-kind">
          <option value="">Choose…</option>
          {LEAVE_KINDS.map(([k, w]) => <option key={k} value={k}>{w}</option>)}
        </select>
        {v.kind === "transferred" && <>
          <label htmlFor={ids.to} style={label()}>The school he moved to</label>
          <select id={ids.to} value={v.toSchoolId} onChange={(e) => setV((x) => ({ ...x, toSchoolId: e.target.value }))} style={field()} data-testid="edit-leave-to">
            <option value="">Choose…</option>
            {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <p style={note(false)}>His record there starts afresh. Only what his family lets travel on his Passport is shown to it.</p>
        </>}
        <label htmlFor={ids.note} style={label()}>A note for the office (optional)</label>
        <textarea id={ids.note} value={v.note} maxLength={NOTE_MAX + 50} rows={3}
          onChange={(e) => setV((x) => ({ ...x, note: e.target.value }))} style={{ ...field(), minHeight: "72px" }} data-testid="edit-leave-note"/>
        <p style={note(v.note.length > NOTE_MAX)}>Seen by the school office only, never by a coach or a parent. {v.note.length}/{NOTE_MAX}</p>
        {mayTick && (
          <label htmlFor={ids.tick} style={{ ...label(), display: "flex", gap: "10px", alignItems: "center", minHeight: "44px", cursor: "pointer" }}>
            <input id={ids.tick} type="checkbox" checked={v.publicNameOff} data-testid="edit-leave-public"
              onChange={(e) => setV((x) => ({ ...x, publicNameOff: e.target.checked }))} style={{ width: "22px", height: "22px" }}/>
            <span>Take his name off public pages now</span>
          </label>
        )}
        {/* The tick is kept shut by the second sign-in step: said, not left out. */}
        {!mayTick && pre?.kept && holdsCapability(role, "guardian.link.manage") && (
          <div data-testid="edit-leave-public-shut">
            <span style={label()}>Take his name off public pages now</span>
            <Covered step={pre.kept} compact onRetry={() => setNonce((n) => n + 1)} testId="edit-leave-public-covered"/>
          </div>
        )}
        <label htmlFor={ids.quiet} style={{ ...label(), display: "flex", gap: "10px", alignItems: "center", minHeight: "44px", cursor: "pointer" }}>
          <input id={ids.quiet} type="checkbox" checked={v.officeTells} data-testid="edit-leave-quiet"
            onChange={(e) => setV((x) => ({ ...x, officeTells: e.target.checked }))} style={{ width: "22px", height: "22px" }}/>
          <span>Don't tell his parents through the app; the office will tell them</span>
        </label>
        <div data-testid="edit-leave-says" style={{ marginTop: "10px", padding: "10px 12px", border: `1px solid ${D.border}`, borderRadius: D.md }}>
          <p style={{ ...note(false), marginTop: 0, fontWeight: 700 }}>When you record this</p>
          <ul style={{ margin: "4px 0 0", paddingLeft: "18px" }}>
            {leavingSays(player.name, { tellParents: !v.officeTells, signinYesEnds: pre?.signinYesEnds === true }).map((s) => <li key={s} style={note(false)}>{s}</li>)}
          </ul>
          {!pre && <p style={note(false)} data-testid="edit-leave-roles">Checking his roles at the school…</p>}
          {pre?.step && <Covered step={pre.step} compact onRetry={() => setNonce((n) => n + 1)} testId="edit-leave-covered"/>}
          {pre?.failed && !pre.step && <p role="alert" style={note(true)} data-testid="edit-leave-roles">His roles could not be checked, so nothing can be recorded yet. Try again.</p>}
          {pre && !pre.failed && (
            <p style={note(false)} data-testid="edit-leave-roles">
              {pre.roles?.length
                ? `These roles of his at the school end: ${pre.roles.map(roleEndWords).join(", ")}. His own record stays his.`
                : "He holds no role at the school that ends. His own record stays his."}
            </p>
          )}
          {pre?.scoringNow && <p role="alert" style={note(true)} data-testid="edit-leave-scoring">{LEAVE_SAY.scoring_now}</p>}
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button type="button" className="pressBtn" disabled={busy || !ready} onClick={save} data-testid="edit-leave-save"
            style={{ ...pill(true), cursor: busy || !ready ? "not-allowed" : "pointer", opacity: busy || !ready ? 0.45 : 1 }}>
            {busy ? "Recording…" : "Record that he has left"}</button>
          <button type="button" className="pressBtn" data-testid="edit-leave-cancel" style={pill(false)}
            onClick={() => { setOpen(false); setSaid({ text: "", bad: false }); }}>Cancel</button>
        </div>
      </>}
      {said.text && <p role={said.bad ? "alert" : "status"} style={note(said.bad)} data-testid="edit-leave-said">{said.text}</p>}
    </div>
  );
}

/**
 * The pupils recorded as having left, each with "He has come back".
 * @param {{ role: string, teams: string[], nonce?: number, onReturned?: () => void }} props
 */
export function LeftTheSchool({ role, teams, nonce = 0, onReturned }) {
  const [mine, setMine] = useState(0);
  const rows = useRows("departures", role, nonce + mine);
  if (!mayRecordLeaving(role) || !rows.length) return null;
  return (
    <section data-testid="left-the-school" aria-labelledby="left-the-school-h"
      style={{ marginTop: "16px", padding: "14px 16px", border: `1px solid ${D.border}`, borderRadius: D.md, background: D.surf1 }}>
      <h3 id="left-the-school-h" style={heading()}>Left the school</h3>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "12px" }}>
        {rows.map((d) => <Departed key={d.id} d={d} teams={teams} onReturned={() => { setMine((n) => n + 1); onReturned?.(); }}/>)}
      </ul>
    </section>
  );
}

function Departed({ d, teams, onReturned }) {
  const today = schoolToday();
  const ids = { on: useId(), team: useId() };
  const name = d.fullName || "This pupil";
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ joinedOn: today, teamCode: "" });
  const [said, setSaid] = useState({ text: "", bad: false });
  const [busy, setBusy] = useState(false);
  const options = [...new Set([...teamsForLevel("school"), ...teams])].filter(Boolean).sort(compareTeams);
  const left = d.leftOn;
  const save = async () => {
    setBusy(true); setSaid({ text: "", bad: false });
    try {
      await api(`/api/players/${d.playerId}/return`, { method: "POST", body: v });
      setOpen(false);
      setSaid({ text: `Recorded: ${name} is back, on the ${teamLabel(v.teamCode)} list.`, bad: false });
      onReturned?.();
    } catch (e) { setSaid({ text: leaveRefusal(e), bad: true }); }
    finally { setBusy(false); }
  };
  const minDay = [left, daysBefore(today, BACK_DAYS)].filter(Boolean).sort().pop();
  return (
    <li data-testid="left-the-school-row">
      <p style={{ fontFamily: D.body, fontSize: "14px", fontWeight: 700, color: D.textPrimary, margin: 0 }}>{name}</p>
      <p style={note(false)}>
        Left on {dayWords(left)}. {kindWords(d.kind)}{d.toSchoolName ? `: ${d.toSchoolName}` : ""}.
        {d.parentsTold === false ? " The app did not tell his parents: the office said it would." : ""}
      </p>
      {d.note && <p style={note(false)} data-testid="left-the-school-note">Office note: {d.note}</p>}
      {!open && (
        <button type="button" className="pressBtn" style={pill(false)} data-testid="left-the-school-return-open"
          onClick={() => { setV({ joinedOn: today, teamCode: "" }); setSaid({ text: "", bad: false }); setOpen(true); }}>He has come back</button>
      )}
      {open && <>
        <label htmlFor={ids.on} style={label()}>The day he came back</label>
        <input id={ids.on} type="date" value={v.joinedOn} min={minDay} max={today}
          onChange={(e) => setV((x) => ({ ...x, joinedOn: e.target.value }))} style={field()} data-testid="left-the-school-return-on"/>
        <label htmlFor={ids.team} style={label()}>His side</label>
        <select id={ids.team} value={v.teamCode} onChange={(e) => setV((x) => ({ ...x, teamCode: e.target.value }))} style={field()} data-testid="left-the-school-return-team">
          <option value="">Choose…</option>
          {options.map((c) => <option key={c} value={c}>{teamLabel(c)}</option>)}
        </select>
        <ul style={{ margin: "6px 0 0", paddingLeft: "18px" }} data-testid="left-the-school-return-says">
          {returnSays.map((s) => <li key={s} style={note(false)}>{s}</li>)}
        </ul>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button type="button" className="pressBtn" disabled={busy || !v.joinedOn || !v.teamCode} onClick={save} data-testid="left-the-school-return-save"
            style={{ ...pill(true), cursor: busy || !v.joinedOn || !v.teamCode ? "not-allowed" : "pointer", opacity: busy || !v.joinedOn || !v.teamCode ? 0.45 : 1 }}>
            {busy ? "Recording…" : "Record that he is back"}</button>
          <button type="button" className="pressBtn" style={pill(false)} onClick={() => setOpen(false)}>Cancel</button>
        </div>
      </>}
      {said.text && <p role={said.bad ? "alert" : "status"} style={note(said.bad)} data-testid="left-the-school-said">{said.text}</p>}
    </li>
  );
}
