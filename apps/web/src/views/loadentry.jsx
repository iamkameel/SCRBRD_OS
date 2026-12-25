/**
 * Record a session's load, on Squad under the side's load: for whoever may
 * write one (player.workload.write, by a staff role that covers the boy), at a
 * school that has switched workload monitoring on. Asked once, then written; what
 * was recorded in the last fortnight is listed, and a wrong one is put right or
 * taken back there: taken back, it stays on the list, marked, and counts in nothing.
 *
 * A boy who is injured has no load on this page (Kameel, 21 Dec), so neither do
 * his entries here, and nobody's are listed until it is known who is injured.
 */
import { useId, useState } from "react";
import { D, T, textOn } from "../design/tokens.js";
import { api, signedIn } from "../lib/api.js";
import { useFeatures } from "../lib/features.js";
import { humanDay } from "../lib/format.js";
import { useLive } from "../lib/live.js";
import { LOAD_BANDS, LOAD_EFFORTS, LOAD_KINDS, loadAsk, loadBody, loadProblem, loadRefusal, loadWords, takeBackAsk } from "../lib/loadEntry.js";
import { loadMarks, mayReadLoad, mayReadStatus } from "../lib/loadChip.js";
import { NEEDED, isCovered } from "../lib/secondStep.js";
import { saDate } from "../lib/saTime.js";
import { profile } from "../lib/session.js";
import { Card } from "../ui/primitives.jsx";
import { DBtn, dField, dHead, dNote } from "./publicname.jsx";

export function RecordLoad({ role, players }) {
  const { features, ready } = useFeatures();
  // Never assumed on: it records something new about a child, so a school switches it on.
  if (!signedIn() || !ready || features.workload_monitoring !== true) return null;
  const boys = players.filter((p) => mayReadLoad(profile()?.assignments, p.school, p.team, "player.workload.write"))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  return boys.length ? <RecordForm role={role} boys={boys}/> : null;
}

const empty = () => ({ playerId: "", kind: "nets", onDate: saDate(Date.now()) ?? "", band: "", units: "", effort: "", minutes: "" });

function RecordForm({ role, boys }) {
  const id = useId();
  const [nonce, setNonce] = useState(0);
  const [f, setF] = useState(null);
  const [fixing, setFixing] = useState(null);   // the entry being put right
  const [asking, setAsking] = useState(false);
  const [taking, setTaking] = useState(null);   // the id of the entry being taken back
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(null);
  const entries = useLive("load_entries", role, nonce);
  const mayKnow = (w) => mayReadStatus(profile()?.assignments, w);
  const side = boys.map((b) => ({ ...b, playerId: b.id }));
  const status = useLive(side.some(mayKnow) ? "injury_status" : null, role, nonce);
  const boyOf = (pid) => boys.find((b) => b.id === pid);
  const known = loadMarks(side, isCovered(status) ? { ...status, rows: [], error: NEEDED } : status, mayKnow);
  const listed = entries.rows.filter((e) => boyOf(e.playerId) && known.get(e.playerId)?.restricted === false);

  const held = entries.rows.some((e) => known.get(e.playerId)?.restricted === true);

  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setAsking(false); };
  const open = (entry) => { setFixing(entry); setTaking(null); setF(entry ? { ...empty(), ...entry } : empty()); setAsking(false); setSaid(null); };
  const close = () => { setF(null); setFixing(null); setAsking(false); };
  const check = () => {
    const problem = loadProblem(f, saDate(Date.now()) ?? "");
    setSaid(problem ? { bad: true, text: problem } : null);
    setAsking(!problem);
  };
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api("/api/load-entry", { method: "POST", body: loadBody(f, fixing?.id ?? null) });
      setSaid({ text: `${fixing ? "Put right" : "Recorded"}: ${loadAsk(boyOf(f.playerId)?.name, f).replace(/\?$/, ".")}` });
      close();
    } catch (e) { setSaid({ bad: true, text: loadRefusal(e) }); setAsking(false); }
    finally { setBusy(false); setNonce((n) => n + 1); }
  };
  const takeBack = async (e) => {
    if (busy) return;
    setBusy(true); setSaid(null);
    try {
      await api(`/api/load-entry/${e.id}/take-back`, { method: "POST", body: {} });
      setSaid({ text: `Taken back from ${boyOf(e.playerId)?.name}: ${loadWords(e)}.` });
    } catch (x) { setSaid({ bad: true, text: loadRefusal(x) }); }
    finally { setTaking(null); setBusy(false); setNonce((n) => n + 1); }
  };
  const pick = (k, label, options, blank) => (
    <div>
      <label htmlFor={`${id}-${k}`} style={dHead()}>{label}</label>
      <select id={`${id}-${k}`} data-testid={`load-${k}`} value={f[k]} onChange={set(k)} disabled={!!fixing && ["playerId", "kind"].includes(k)} style={dField()}>
        {blank && <option value="">{blank}</option>}
        {options.map(([v, w]) => <option key={v} value={v}>{w}</option>)}
      </select>
    </div>
  );
  const type = (k, label, props) => (
    <div>
      <label htmlFor={`${id}-${k}`} style={dHead()}>{label}</label>
      <input id={`${id}-${k}`} data-testid={`load-${k}`} value={f[k]} onChange={set(k)} style={dField()} {...props}/>
    </div>
  );

  return (
    <Card sx={{ padding: "16px", marginBottom: "14px" }} data-testid="load-record">
      <h3 style={{ fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary, margin: 0 }}>Record a session&apos;s load</h3>
      <p style={dNote()}>What a boy bowled in the nets, at training or in a match scored on paper. A match scored on SCRBRD is counted already.</p>
      {!f && <DBtn onClick={() => open(null)} testid="load-record-open">Record a load</DBtn>}
      {f && (
        <>
          {fixing && <p style={dNote()}>The boy, the day and the kind stay as they were recorded.</p>}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: "10px", marginTop: "8px" }}>
            {pick("playerId", "Boy", boys.map((b) => [b.id, b.name]), "Choose a boy…")}
            {pick("kind", "What it was", LOAD_KINDS)}
            {type("onDate", "Day", { type: "date", max: saDate(Date.now()) ?? undefined, disabled: !!fixing })}
            {f.kind === "match_elsewhere" ? type("units", "Balls, from the scorebook", { type: "number", inputMode: "numeric", min: 0, max: 1000 })
              : pick("band", "About how many balls", LOAD_BANDS, "Choose…")}
            {pick("effort", "How hard", LOAD_EFFORTS, "Not said")}
            {type("minutes", "Minutes, if you know", { type: "number", inputMode: "numeric", min: 1, max: 600 })}
          </div>
          {asking && <p data-testid="load-ask" style={{ ...dNote(), color: D.textPrimary }}>{fixing ? `Put this right? It was: ${loadWords(fixing)}. It will be: ` : "Record this? "}{loadAsk(boyOf(f.playerId)?.name, f)}{fixing ? "" : " It can be put right, or taken back, afterwards."}</p>}
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "8px" }}>
            {asking ? <DBtn onClick={save} disabled={busy} testid="load-yes">{busy ? "Saving…" : fixing ? "Yes, put it right" : "Yes, record it"}</DBtn>
              : <DBtn onClick={check} testid="load-check">{fixing ? "Put it right" : "Record it"}</DBtn>}
            <DBtn quiet onClick={asking ? () => setAsking(false) : close} disabled={busy} testid="load-back">{asking ? "Back" : "Close"}</DBtn>
          </div>
        </>
      )}
      {said && <p role={said.bad ? "alert" : "status"} data-testid="load-said" style={{ ...dNote(said.bad), color: said.bad ? textOn(D.rose) : D.textPrimary }}>{said.text}</p>}
      {entries.error && <p role="alert" style={dNote(true)}>What was recorded lately couldn&apos;t be read. That doesn&apos;t mean there is nothing.</p>}
      {held && <p data-testid="load-held" style={dNote()}>An injured boy&apos;s entries are kept, and shown here again when his injury is closed.</p>}
      {listed.length > 0 && (
        <>
          <p style={{ ...dHead(), marginTop: "14px" }}>Recorded in the last fortnight</p>
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {listed.map((e) => (
              <li key={e.id} data-testid={`load-entry-${e.id}`} style={{ borderTop: `1px solid ${D.border}`, padding: "6px 0", display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ flex: "1 1 200px", minWidth: 0, ...T.role.body, color: D.textPrimary }}>
                  <b style={{ fontWeight: 600 }}>{boyOf(e.playerId).name}</b>, {humanDay(e.onDate)}<br/>
                  <span style={{ color: D.textSecondary }}>{loadWords(e)}{e.mine ? "" : " · by somebody else on the staff"}{e.takenBack && <b data-testid={`load-gone-${e.id}`} style={{ display: "block", fontWeight: 600 }}>Taken back. It counts in none of his figures.</b>}</span>
                </span>
                {!e.takenBack && taking !== e.id && (
                  <>
                    <DBtn quiet onClick={() => open(e)} testid={`load-fix-${e.id}`}>Put right</DBtn>
                    <DBtn quiet onClick={() => { close(); setSaid(null); setTaking(e.id); }} testid={`load-take-${e.id}`}>Take back</DBtn>
                  </>
                )}
                {!e.takenBack && taking === e.id && (
                  <div role="group" aria-label="Take this load back?" data-testid="load-take-ask" style={{ flex: "1 1 100%" }}>
                    <p style={{ ...dNote(), color: D.textPrimary }}>{takeBackAsk(boyOf(e.playerId).name, e)}</p>
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      <DBtn onClick={() => takeBack(e)} disabled={busy} testid="load-take-yes">{busy ? "Saving…" : "Yes, take it back"}</DBtn>
                      <DBtn quiet onClick={() => setTaking(null)} disabled={busy} testid="load-take-back">Back</DBtn>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
