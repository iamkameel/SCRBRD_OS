import { useEffect, useId, useState } from "react";
import { D, T, inkOn, textOn } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { readLive } from "../lib/live.js";
import { shortDate } from "../lib/cockpit.js";
import { overBySide } from "../lib/seasonMoves.js";
import { holdsCapability } from "../rbac/index.js";
import { teamLabel } from "@scrbrd/policy/teams";
import { useSideChoices } from "../lib/useSides.js";

const line = (bad = false) => ({ fontFamily: D.body, fontSize: "13px", margin: 0, color: bad ? textOn(D.rose) : D.textSecondary, overflowWrap: /** @type {const} */ ("anywhere") });
const box = () => ({ minHeight: "44px", padding: "9px 12px", background: D.surf2, border: `1px solid ${D.border}`, borderRadius: D.md, color: D.textPrimary, fontFamily: D.body, fontSize: T.role.control.fontSize });

/** One boy: the side suggested, and the tap that moves him. @param {{ boy: import("../lib/seasonMoves.js").OverAge, sides: string[], onMoved: (said: string) => void }} p */
function Boy({ boy, sides, onMoved }) {
  const id = useId();
  // One side fits, or it is the coaches' to say which of the open ones.
  const [to, setTo] = useState(boy.sides.length === 1 ? boy.sides[0] : "");
  const [busy, setBusy] = useState(false), [said, setSaid] = useState("");
  const move = async () => {
    setBusy(true); setSaid("");
    try {
      await api(`/api/players/${boy.id}/team`, { method: "POST", body: { teamCode: to } });
      onMoved(`${boy.name} is in the ${teamLabel(to)} now.`);
    } catch (/** @type {any} */ e) { setSaid(e?.detail || "He was not moved. Try again."); setBusy(false); }
  };
  return (
    <li data-testid={`season-boy-${boy.id}`} style={{ listStyle: "none", display: "grid", gap: "6px", padding: "10px 0", borderTop: `1px solid ${D.border}` }}>
      <label htmlFor={id} style={{ ...line(), color: D.textPrimary, fontWeight: 600 }}>{boy.name} · U{boy.group}</label>
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        <select id={id} value={to} onChange={(e) => setTo(e.target.value)} data-testid={`season-to-${boy.id}`} style={{ ...box(), flex: "1 1 150px", minWidth: 0 }}>
          <option value="">Choose a side</option>
          {sides.map((c) => <option key={c.code} value={c.code}>{boy.sides.length === 1 && boy.sides[0] === c.code ? `${teamLabel(c.code)} (suggested)` : c.label}</option>)}
        </select>
        <button type="button" className="pressBtn" disabled={busy || !to || to === boy.team} onClick={move} data-testid={`season-move-${boy.id}`}
          style={{ ...box(), padding: "8px 16px", fontWeight: 700, background: D.sky, color: inkOn(D.sky), border: "1px solid transparent", opacity: busy || !to || to === boy.team ? 0.45 : 1 }}>{busy ? "Moving…" : "Move him"}</button>
      </div>
      {said && <p role="alert" style={line(true)}>{said}</p>}
    </li>
  );
}

/**
 * SCHOOL, RECORD, SEASON (AGE_GROUPS_AND_TEAMS §6; db/240): the boys of one
 * school over their side's age group, from 2 December for the season to come,
 * each with a side suggested; then who is on a coming sheet he is too old for.
 * Nobody is moved or taken off without a person's tap.
 * @param {{ schoolId: string, role: string }} p
 */
export function SeasonMoves({ schoolId, role }) {
  const [nonce, setNonce] = useState(0), [said, setSaid] = useState("");
  const [data, setData] = useState(/** @type {{ over: any[] | null, sheets: any[] | null, gaps: any[] | null } | null} */ (null));
  const [open, setOpen] = useState(/** @type {string | null} */ (null));
  useEffect(() => {
    let off = false;
    const at = (/** @type {any[] | null} */ rows) => rows && rows.filter((r) => r.school === schoolId);
    Promise.all([readLive("band_changes", null, { fresh: nonce > 0 }), readLive("over_age_sheets", null, { fresh: nonce > 0 }), readLive("dob_gaps")])
      .then(([over, sheets, gaps]) => { if (!off) setData({ over: at(over), sheets: at(sheets), gaps: at(gaps) }); });
    return () => { off = true; };
  }, [schoolId, nonce]);
  const codes = useSideChoices(schoolId);
  if (!data) return null;
  const sides = overBySide(data.over ?? []), mayMove = holdsCapability(role, "player.profile.manage");
  const noDate = (data.gaps ?? []).filter((g) => g.kind === "no_dob");
  return (
    <section data-testid="season-moves" data-school={schoolId} aria-label="Season" style={{ marginTop: "12px", borderTop: `1px solid ${D.border}`, paddingTop: "12px", display: "grid", gap: "10px" }}>
      <h3 style={{ fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary, margin: 0 }}>Season</h3>
      <p style={line()}>A boy is &quot;under&quot; one more than his age on 1 January, and stays there all year. SCRBRD moves nobody: you do.</p>
      {sides.length > 0 && data.over?.some((r) => r.ahead) && <p style={{ ...line(), color: D.textPrimary }} data-testid="season-ahead">This is about next year. This December each boy may still play as he does now.</p>}
      {data.over === null
        ? <p style={line(true)} data-testid="season-unread">Couldn&apos;t load who is over his side&apos;s age group. Try again in a moment.</p>
        : sides.length === 0 && <p style={line()} data-testid="season-none">Nobody is over his side&apos;s age group.</p>}
      {noDate.length > 0 && <p style={line()} data-testid="season-no-date">{noDate.length === 1 ? "One boy has" : `${noDate.length} boys have`} no date of birth, which every age-group side needs: {noDate.map((g) => g.name).join(", ")}.</p>}
      {sides.map((s) => (
        <div key={s.team} data-testid={`season-side-${s.team}`}>
          <button type="button" className="pressBtn" aria-expanded={open === s.team} onClick={() => setOpen(open === s.team ? null : s.team)}
            style={{ ...box(), width: "100%", textAlign: "left", cursor: "pointer", fontWeight: 600 }}>{s.said}</button>
          {open === s.team && (
            <ul style={{ margin: 0, padding: 0 }}>
              {s.boys.map((b) => mayMove
                ? <Boy key={b.id} boy={b} sides={codes} onMoved={(w) => { setSaid(w); setNonce((n) => n + 1); }}/>
                : <li key={b.id} style={{ ...line(), listStyle: "none", padding: "10px 0" }}>{b.name} · U{b.group} · {b.sides.map(teamLabel).join(" or ")} suggested</li>)}
            </ul>
          )}
        </div>
      ))}
      {said && <p role="status" data-testid="season-said" style={line()}>{said}</p>}
      {(data.sheets ?? []).length > 0 && (
        <div data-testid="season-sheets">
          <p style={{ ...line(), color: D.textPrimary, fontWeight: 600 }}>On a coming sheet, and too old for it</p>
          {(data.sheets ?? []).map((q) => <p key={q.matchId + q.playerId} style={line()}>{q.name}{q.group == null ? "" : ` · U${q.group}`} · {teamLabel(q.team)}{q.opponent ? ` v ${q.opponent}` : ""}, {shortDate(q.startsAt)}. Take him off on the fixture.</p>)}
        </div>
      )}
    </section>
  );
}
