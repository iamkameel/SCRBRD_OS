import { useEffect, useState } from "react";
import { D, textOn } from "../design/tokens.js";
import { Btn, Card, Input, Select } from "../ui/primitives.jsx";
import { api } from "../lib/api.js";
import { AGE_GROUP_CHOICES, EMPTY_SIDE, ageGroupOf, awaySchoolChoices, pickSide, sideComplete, teamsIn } from "../lib/fixtureSides.js";
import { teamLabel } from "@scrbrd/policy/teams";
import { fixtureRefusal } from "./fixtures.jsx";

/**
 * A fixture put right (db/219): the side, the opponent, the format and the
 * overs, until the scorer's pad begins. Before this a wrong one was called off
 * and arranged again, and its families were told it was off.
 *
 * Offered where rescheduling is (fixture.update at the host's school); the
 * database decides, and its refusal is shown in its own words. Nothing is sent
 * until the change has been read back: what it is now, what it was, who is
 * told, and that the boys already picked come off with a side that was wrong.
 */
const FORMATS = { T20: 20, "One-Day": 50, "One-Day Declaration": 100, "Two-Day": 80 };

export function PutRightFixture({ match, onChanged }) {
  const words = { fontFamily: D.body, fontSize: "13px", color: D.textPrimary, margin: 0, overflowWrap: "anywhere" };
  const [open, setOpen] = useState(false);
  const [team, setTeam] = useState(match.homeTeam);
  const [group, setGroup] = useState(ageGroupOf(match.homeTeam));
  const [other, setOther] = useState(false);
  const [away, setAway] = useState(EMPTY_SIDE);
  const [schools, setSchools] = useState([]);
  const [format, setFormat] = useState(match.format ?? "");
  const [overs, setOvers] = useState(match.overs == null ? "" : String(match.overs));
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => { let off = false; (async () => {
    if (!other || schools.length) return;
    const r = await api("/api/schools").catch(() => null);
    if (!off) { if (r?.rows) setSchools(awaySchoolChoices(r.rows, [])); else setSaid("The schools could not be loaded. Try again."); }
  })(); return () => { off = true; }; }, [other, schools.length]);

  const awayName = other && sideComplete(away) ? `${schools.find((s) => s.id === away.schoolId)?.name ?? ""} ${away.teamCode}`.trim() : null;
  const oversNow = match.overs == null ? "" : String(match.overs);
  const body = {
    ...(team && team !== match.homeTeam ? { teamCode: team } : {}),
    ...(awayName && awayName !== match.awayTeam ? { awaySchoolId: away.schoolId, awayTeamCode: away.teamCode } : {}),
    ...(format && format !== match.format ? { format } : {}),
    ...(overs && overs !== oversNow ? { overs: Number(overs) } : {}),
  };
  const lines = [
    body.teamCode && `The side is ${teamLabel(team)}, not ${teamLabel(match.homeTeam)}.`,
    body.awayTeamCode && `The opponent is ${awayName}, not ${match.awayTeam}.`,
    (body.format || body.overs) && `It is ${format}, ${overs} overs, not ${match.format ?? "a format unknown"}, ${oversNow || "no"} overs.`,
  ].filter(Boolean);

  const close = () => { setOpen(false); setAsking(false); setSaid(""); setOther(false); setAway(EMPTY_SIDE);
    setTeam(match.homeTeam); setGroup(ageGroupOf(match.homeTeam)); setFormat(match.format ?? ""); setOvers(oversNow); };
  const send = async () => {
    setBusy(true); setSaid("");
    try {
      const r = await api(`/api/fixtures/${match.id}`, { method: "POST", body });
      const boys = r.squadCleared === 1 ? "One boy" : `${r.squadCleared} boys`;
      setDone("Put right, and everybody who would come is told." + (r.squadCleared > 0 ? ` ${boys} chosen for the wrong side came off: its coach chooses again.` : ""));
      setOpen(false); setAsking(false); setOther(false); setAway(EMPTY_SIDE);
      onChanged();
    } catch (e) {
      setSaid(e?.code === "put_right_before_play" && e.detail ? e.detail : fixtureRefusal(e));
      setAsking(false);
    } finally { setBusy(false); }
  };

  if (!open) return (
    <div style={{ display: "grid", gap: "8px", justifyItems: "start", marginBottom: "12px" }}>
      {done && <p role="status" data-testid="fixture-put-right-done" style={words}>{done}</p>}
      <Btn size="sm" variant="ghost" onClick={() => { setDone(""); setOpen(true); }} data-testid="fixture-put-right-open">Wrong side, opponent or overs?</Btn>
    </div>
  );
  return (
    <Card sx={{ padding: "14px", marginBottom: "12px" }} data-testid="fixture-put-right">
      <div style={{ fontFamily: D.head, fontSize: "13px", fontWeight: 700, color: D.textPrimary, marginBottom: "10px" }}>Put this fixture right</div>
      {asking ? (
        <div role="group" aria-label="Confirm" data-testid="fixture-put-right-ask" style={{ display: "grid", gap: "8px" }}>
          {lines.map((l) => <p key={l} style={words}>{l}</p>)}
          {(body.teamCode || body.awayTeamCode) && <p style={words}>Boys already picked for a side that changes come off it, with any lift offered for it. Its coach picks again.</p>}
          <p style={words}>The families of each side and the officials are told now. A school that is not on SCRBRD is not: ring them.</p>
          <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end", flexWrap: "wrap" }}>
            <Btn size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(false)} autoFocus>Go back</Btn>
            <Btn size="sm" disabled={busy} onClick={send} data-testid="fixture-put-right-confirm">{busy ? "Saving…" : "Yes, put it right"}</Btn>
          </div>
        </div>
      ) : (<>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: "10px" }}>
          <Select label="Age group" value={group} data-testid="put-right-home-age" options={AGE_GROUP_CHOICES}
            onChange={(v) => { setGroup(v); setTeam(ageGroupOf(match.homeTeam) === v ? match.homeTeam : ""); }}/>
          <Select label="Your side" value={team} data-testid="put-right-home-team" onChange={setTeam}
            options={[{ value: "", label: "Which?" }, ...teamsIn(group)]}/>
        </div>
        {!other ? (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap", marginBottom: "12px" }}>
            <p style={words}>Against {match.awayTeam}</p>
            <Btn size="sm" variant="ghost" onClick={() => setOther(true)} data-testid="put-right-away-open">Another opponent</Btn>
          </div>
        ) : (<>
          <Select label="Opponent's school" value={away.schoolId} data-testid="put-right-away-school" onChange={(v) => setAway((a) => pickSide(a, "schoolId", v))}
            options={[{ value: "", label: "Which?" }, ...schools.map((s) => ({ value: s.id, label: s.name }))]}/>
          {away.schoolId && <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: "10px" }}>
            <Select label="Age group" value={away.ageGroup} data-testid="put-right-away-age" onChange={(v) => setAway((a) => pickSide(a, "ageGroup", v))}
              options={[{ value: "", label: "Which?" }, ...AGE_GROUP_CHOICES]}/>
            {away.ageGroup && <Select label="Team" value={away.teamCode} data-testid="put-right-away-team" onChange={(v) => setAway((a) => pickSide(a, "teamCode", v))}
              options={[{ value: "", label: "Which?" }, ...teamsIn(away.ageGroup)]}/>}
          </div>}
        </>)}
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: "10px" }}>
          <Select label="Format" value={format} data-testid="put-right-format" onChange={(f) => { setFormat(f); if (FORMATS[f]) setOvers(String(FORMATS[f])); }}
            options={[...new Set([match.format, ...Object.keys(FORMATS)].filter(Boolean))]}/>
          <Input label="Overs" value={overs} onChange={setOvers} type="number" data-testid="put-right-overs"/>
        </div>
        {said && <div role="alert" data-testid="fixture-put-right-refused" style={{ ...words, color: textOn(D.rose), marginBottom: "8px" }}>{said}</div>}
        <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end" }}>
          <Btn size="sm" variant="ghost" onClick={close}>Cancel</Btn>
          <Btn size="sm" disabled={!lines.length || !team || (other && !awayName)} onClick={() => { setSaid(""); setAsking(true); }} data-testid="fixture-put-right-next">Check and save</Btn>
        </div>
      </>)}
    </Card>
  );
}
