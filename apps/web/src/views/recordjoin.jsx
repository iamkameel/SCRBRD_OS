import { useCallback, useEffect, useState } from "react";
import { D, textOn } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { NO_NUMBER, numberBody } from "../lib/identityNumber.js";
import { boyWords, closingWords, entryWords, joinDay, joinSaid, leftToSort, lookAgainWords, notPutBack, secondWords, standsWords, UNDO_WHY, UNDO_WORDS, waitsForMe } from "../lib/recordJoin.js";
import { isCovered, stepNeeded, stepOf } from "../lib/secondStep.js";
import { Covered } from "../ui/covered.jsx";
import { NUMBER_PARTS, NumberFields, RecordPair } from "./identitynumber.jsx";

/**
 * Two records of one boy, on the office's screens (db/236). One person asks,
 * another decides with his document in her hand, and it can be undone. Where the
 * school has one office person its principal is the other (db/243), from Today and
 * from nowhere else: JoinsForMe. Nothing of
 * his health, his conduct or a mark on his name is drawn, and no typed number is
 * kept past the send. Floors: 12px text, 44px taps.
 */
const { note, label, field, heading, Act } = NUMBER_PARTS;
const enc = encodeURIComponent;
const strong = () => ({ ...note(), fontWeight: 600, color: D.textPrimary });
const box = () => ({ marginTop: "10px", padding: "12px", border: `1px solid ${D.border}`, borderRadius: D.md, background: D.surf1, minWidth: 0 });

function Tick({ children, checked, onChange, testid }) {
  return <label style={{ ...note(), display: "flex", gap: "10px", alignItems: "center", minHeight: "44px", color: D.textPrimary }}>
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={testid} style={{ width: "22px", height: "22px", flex: "none" }}/>{children}</label>;
}
function Line({ words, value, onChange, testid, type = "text", max }) {
  return <label style={label()}>{words}
    <input type={type} value={value} max={max} onChange={(e) => onChange(e.target.value)} style={{ ...field(), marginTop: "4px" }} data-testid={testid} autoComplete="off" maxLength={type === "text" ? 120 : undefined}/></label>;
}

/** The other record, chosen from the roster: a boy is on it twice, or there is nothing to join. */
function PickOther({ school, not, onPick }) {
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null));
  const [q, setQ] = useState("");
  useEffect(() => {
    let off = false;
    api("/api/read/players").then((r) => { if (!off) setRows(r?.rows ?? []); }).catch(() => { if (!off) setRows([]); });
    return () => { off = true; };
  }, []);
  const said = q.trim().toLowerCase();
  const found = said.length < 2 ? [] : (rows ?? []).filter((p) => p.school_id === school && p.id !== not && String(p.full_name).toLowerCase().includes(said)).slice(0, 8);
  return <div data-testid="join-pick">
    <p style={note()}>Which record is his second one? If he is on the roster only once, there is nothing to join: use the record he has.</p>
    <Line words="Type his name as it is on the other record" value={q} onChange={setQ} testid="join-pick-name"/>
    {found.map((p) => <Act key={p.id} plain onClick={() => onPick(p.id)} data-testid="join-pick-one">{boyWords({ fullName: p.full_name, teamCode: p.team_code })}</Act>)}
    {said.length >= 2 && rows && !found.length && <p style={note()}>No other record has that name.</p>}
  </div>;
}

/**
 * Ask to join two records. She picks the one to keep, and names the paper for each.
 * @param {{ a: string, b?: string | null, school?: string | null, onAsked?: () => void }} p
 */
export function JoinAsk({ a, b = null, school = null, onAsked }) {
  const [other, setOther] = useState(b);
  const [keep, setKeep] = useState(a);
  const [sheet, setSheet] = useState(/** @type {any} */ (null));
  const [f, setF] = useState({ keptName: "", keptOn: "", joinedName: "", joinedOn: "" });
  const [said, setSaid] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const shut = keep === a ? other : a;
  useEffect(() => {
    if (!shut) return undefined;
    let off = false;
    setSheet(null);
    api(`/api/players/${enc(keep)}/record-join?other=${enc(shut)}`).then((r) => { if (!off) setSheet(r); }).catch((e) => { if (!off) setSaid(joinSaid(e)); });
    return () => { off = true; };
  }, [keep, shut]);
  if (done) return <p role="status" data-testid="join-asked" style={strong()}>Asked. {secondWords(sheet?.second)} They need his document in front of them. It waits under Identity numbers for 14 days.</p>;
  if (!other) return <PickOther school={school} not={a} onPick={setOther}/>;
  if (!sheet) return said ? <p role="alert" style={note(true)}>{said}</p> : <p style={note()}>Reading the two records…</p>;
  const rec = sheet.records, blocked = sheet.blocked ? joinSaid({ code: sheet.blocked, data: { said: sheet.said } }) : null;
  const here = rec.filter((r) => !r.left);
  const send = async () => {
    setBusy(true); setSaid("");
    try {
      await api(`/api/players/${enc(keep)}/record-join`, { method: "POST", body: { other: shut,
        keptForm: { kind: sheet.parentForm ? "parent" : "admission", name: f.keptName, on: f.keptOn }, joinedForm: { name: f.joinedName, on: f.joinedOn } } });
      setDone(true); onAsked?.();
    } catch (e) { setSaid(joinSaid(e)); }
    finally { setBusy(false); }
  };
  const set = (/** @type {string} */ k) => (/** @type {string} */ v) => setF((x) => ({ ...x, [k]: v }));
  return <div data-testid="join-ask">
    <RecordPair rows={rec} words={["Kept", "Will be closed"]}/>
    {sheet.sameDays?.length > 0 && <p style={{ ...note(), color: textOn(D.amber) }}>Both played on {sheet.sameDays.map(joinDay).join(", ")}, in different matches. Make sure this is one boy.</p>}
    {here.length !== 1 && <Act plain onClick={() => { setKeep(shut); setSaid(""); }} data-testid="join-swap">Keep the other one instead</Act>}
    {blocked ? <p role="alert" data-testid="join-blocked" style={note(true)}>{blocked}</p> : <>
      <p style={note()}>{closingWords(rec[1].fullName)}</p>
      <p data-testid="join-second" style={note(sheet.second === "nobody")}>{secondWords(sheet.second)}</p>
      <p style={{ ...heading(), marginTop: "12px" }}>The paper for each record</p>
      <Line words={sheet.parentForm ? `${rec[0].fullName}: who signed the parent's form` : `${rec[0].fullName}: his admission form`} value={f.keptName} onChange={set("keptName")} testid="join-kept-name"/>
      <Line words="Signed on" type="date" value={f.keptOn} onChange={set("keptOn")} testid="join-kept-on"/>
      <Line words={`${rec[1].fullName}: his admission form`} value={f.joinedName} onChange={set("joinedName")} testid="join-joined-name"/>
      <Line words="Signed on" type="date" value={f.joinedOn} onChange={set("joinedOn")} testid="join-joined-on"/>
      <Act disabled={busy || !f.keptName || !f.keptOn || !f.joinedName || !f.joinedOn} onClick={send} data-testid="join-send">Ask to join</Act>
    </>}
    {said && <p role="alert" data-testid="join-said" style={note(true)}>{said}</p>}
  </div>;
}

/** Decide: his number, from the paper in her hand, against each record. */
function Decide({ j, school, act, busy }) {
  const [k, setK] = useState(/** @type {any} */ ({ ...NO_NUMBER }));
  const [o, setO] = useState(/** @type {any} */ ({ ...NO_NUMBER }));
  const [seen, setSeen] = useState([false, false]);
  const [sheet, setSheet] = useState(/** @type {any} */ (null));
  useEffect(() => {
    let off = false;
    api(`/api/players/${enc(j.kept.playerId)}/record-join?other=${enc(j.joined.playerId)}`).then((r) => { if (!off) setSheet(r); }).catch(() => {});
    return () => { off = true; };
  }, [j.kept.playerId, j.joined.playerId]);
  const typed = (/** @type {any} */ v) => { const b = numberBody(v); return { kind: b.idKind, country: b.idCountry, number: b.idNumber }; };
  const send = async () => {
    await act("decide", { answer: "join", schoolId: school, kept: typed(k), joined: typed(o), seenKept: seen[0], seenJoined: seen[1] });
    setK({ ...NO_NUMBER }); setO({ ...NO_NUMBER });
  };
  return <div data-testid="join-decide">
    {sheet && <RecordPair rows={sheet.records} words={["Kept", "Will be closed"]}/>}
    {sheet?.sameDays?.length > 0 && <p style={{ ...note(), color: textOn(D.amber) }}>Both played on {sheet.sameDays.map(joinDay).join(", ")}, in different matches. Make sure this is one boy.</p>}
    <p style={note()}>Forms: {j.keptForm.name}, {joinDay(j.keptForm.on)}; and {j.joinedForm.name}, {joinDay(j.joinedForm.on)}.</p>
    <p style={note()}>Take his number from the document, not from the screen. Type it once for each record.</p>
    <NumberFields value={k} onChange={setK} words={`For ${boyWords(j.kept)}`} testid="join-number-kept"/>
    <Tick checked={seen[0]} onChange={(v) => setSeen((s) => [v, s[1]])} testid="join-seen-kept">I have the document of the boy on this record: {boyWords(j.kept)}</Tick>
    <NumberFields value={o} onChange={setO} words={`For ${boyWords(j.joined)}`} testid="join-number-joined"/>
    <Tick checked={seen[1]} onChange={(v) => setSeen((s) => [s[0], v])} testid="join-seen-joined">I have the document of the boy on this record: {boyWords(j.joined)}</Tick>
    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
      <Act disabled={busy || !k.idNumber || !o.idNumber || !seen[0] || !seen[1]} onClick={send} data-testid="join-yes">Join</Act>
      <Act plain disabled={busy} onClick={() => act("decide", { answer: "refuse" })} data-testid="join-no">Not the same boy</Act>
    </div>
  </div>;
}

/** After an undo: whose is each entry written while the two were one? */
function Sort({ j, act, busy }) {
  const [who, setWho] = useState("");
  const left = j.entries.filter((/** @type {any} */ e) => !e.whose).length;
  return <div data-testid="join-sort">
    <p style={note()}>{leftToSort(left)}</p>
    {j.mayDecide && <Line words="The physio or coach you asked" value={who} onChange={setWho} testid="join-sort-who"/>}
    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{j.entries.map((/** @type {any} */ e) => {
      const his = e.whose === j.kept.playerId ? j.kept : e.whose === j.joined.playerId ? j.joined : null;
      // One from before the join, ended during it: whose it is, is known. Is that ending right?
      const may = e.endedThen ? [e.on_record === j.kept.playerId ? j.kept : j.joined] : [j.kept, j.joined];
      return <li key={`${e.kind} ${e.id}`} data-testid="join-entry" style={{ padding: "8px 0", borderBottom: `1px solid ${D.border}` }}>
        <span style={{ ...note(), color: D.textPrimary }}>{entryWords(e)}{his ? ` ${his.fullName}'s.` : ""}</span>
        {j.mayDecide && <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          {may.filter((b) => b !== his).map((b) => <Act key={b.playerId} plain disabled={busy || who.trim().length < 2} data-testid="join-entry-his"
            onClick={() => act("sort", { kind: e.kind, "entry": e.id, whose: b.playerId, checkedWith: who })}>{e.endedThen ? "It was right to end it" : `${boyWords(b)}`}</Act>)}
        </div>}
      </li>;
    })}</ul>
  </div>;
}

/** What an undo leaves as it is, said before it is asked, before it is confirmed, and after. */
function NotPutBack({ j }) {
  return <div data-testid="join-not-put-back">
    <p style={strong()}>An undo does not put these back:</p>
    <ul style={{ ...note(), margin: "4px 0", paddingLeft: "18px" }}>{notPutBack(j).map((w) => <li key={w}>{w}</li>)}</ul>
  </div>;
}

/** One pair, wherever it stands, and what this person may do about it. */
function JoinRow({ j, school, onChanged }) {
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [over, setOver] = useState(false);
  const act = async (/** @type {string} */ what, /** @type {object} */ body) => {
    setBusy(true); setSaid("");
    try { await api(`/api/record-joins/${enc(j.id)}/${what}`, { method: "POST", body }); setOpen(false); onChanged(); }
    catch (e) { setSaid(joinSaid(e)); if (["three_wrong", "lapsed", "already_answered"].includes(/** @type {any} */ (e)?.code)) setOver(true); }
    finally { setBusy(false); }
  };
  const pair = `${boyWords(j.kept)}, and ${boyWords(j.joined)}`;
  const standing = j.state === "joined" || j.state === "suspended";
  return <li data-testid="record-join" data-state={j.state} style={box()}>
    <p style={strong()}>{pair}</p>
    {j.state === "asked" && !over && <>
      <p style={note()}>{j.askedBy} asked on {joinDay(j.askedOn)}: are these one boy?</p>
      {j.askedByMe ? <><p data-testid="join-second" style={note(j.second === "nobody")}>{secondWords(j.second)}</p>
        <Act plain disabled={busy} onClick={() => act("decide", { answer: "withdraw" })} data-testid="join-withdraw">Take it back</Act></>
        : j.mayDecide ? !open && <Act onClick={() => setOpen(true)} data-testid="join-open">Decide</Act> : <p style={note()}>Another person must decide this one. {secondWords(j.second)}</p>}
      {open && <Decide j={j} school={school} act={act} busy={busy}/>}
    </>}
    {standing && <>
      <p data-testid="join-stands" style={note()}>{standsWords(j)}</p>
      {j.lookAgain && <p role="alert" data-testid="join-look-again" style={note(true)}>{lookAgainWords(j.lookAgain)}</p>}
      {j.undo ? <>
        <p style={note()}>{j.undo.by} asked to undo it: {String(UNDO_WHY[/** @type {keyof typeof UNDO_WHY} */ (j.undo.why)] ?? "").toLowerCase()}.</p>
        {j.mayDecide && !j.undo.mine && <><p style={note()}>{UNDO_WORDS}</p><NotPutBack j={j}/></>}
        {j.mayDecide && !j.undo.mine && <Act disabled={busy} onClick={() => act("undo", { confirm: true })} data-testid="join-undo-confirm">Undo the join</Act>}
        {j.undo.mine && <p data-testid="join-second" style={note(j.second === "nobody")}>{j.second === "office" || !j.second ? "A second person of the office must confirm it. SCRBRD asks them." : secondWords(j.second)}</p>}
        {j.mayDecide && <> <Act plain disabled={busy} onClick={() => act("undo", { leave: true })} data-testid="join-undo-leave">Leave them joined</Act></>}
      </> : j.mayDecide && (open ? <>
        <label style={label()}>Why undo it?
          <select value={why} onChange={(e) => setWhy(e.target.value)} style={{ ...field(), marginTop: "4px" }} data-testid="join-undo-why">
            <option value="">Choose why</option>{Object.entries(UNDO_WHY).map(([k, w]) => <option key={k} value={k}>{w}</option>)}
          </select></label>
        <p style={note()}>{UNDO_WORDS}</p>
        <NotPutBack j={j}/>
        <Act disabled={busy || !why} onClick={() => act("undo", { why })} data-testid="join-undo-ask">Ask to undo</Act> <Act plain onClick={() => setOpen(false)}>Leave it</Act>
      </> : <Act plain onClick={() => setOpen(true)} data-testid="join-undo">Undo</Act>)}
    </>}
    {j.state === "undone" && <><p style={note()}>Undone on {joinDay(j.undoneOn)}. They are two records again.</p><NotPutBack j={j}/><Sort j={j} act={act} busy={busy}/></>}
    {said && <p role="alert" data-testid="join-row-said" style={note(true)}>{said}</p>}
  </li>;
}

/**
 * The school's joins; with `player`, the ones he is in, on his profile.
 * @param {{ school: string, player?: string | null, nonce?: number, onChanged?: () => void }} p
 */
export function RecordJoins({ school, player = null, nonce = 0, onChanged }) {
  const [data, setData] = useState(/** @type {any} */ (null));
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let off = false;
    api(`/api/schools/${enc(school)}/record-joins`).then((r) => { if (!off) setData(r); }).catch(() => { if (!off) setData(null); });
    return () => { off = true; };
  }, [school, nonce, turn]);
  const changed = useCallback(() => { setTurn((n) => n + 1); onChanged?.(); }, [onChanged]);
  const all = (data?.joins ?? []).filter((/** @type {any} */ j) => (player ? [j.kept.playerId, j.joined.playerId].includes(player) : j.state !== "undone" || j.entries.some((/** @type {any} */ e) => !e.whose)));
  if (!all.length) return null;
  return <div data-testid="record-joins">
    <p style={{ ...strong(), marginTop: "12px" }}>{player ? "His two records" : "Two records, one boy"}</p>
    {!data.kept && <p data-testid="join-not-kept" style={note(true)}>{joinSaid({ code: "numbers_not_kept_yet" })}</p>}
    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{all.map((/** @type {any} */ j) => <JoinRow key={`${j.id} ${j.state}`} j={j} school={school} onChanged={changed}/>)}</ul>
  </div>;
}

/**
 * What waits for the reader as the second person, on Today under "SCRBRD is asking you": of the office, or the principal
 * where one person holds its job (db/243). The request, the two records and the answer, and no other screen of the office's.
 * @param {{ school: string }} p
 */
export function JoinsForMe({ school }) {
  const [state, setState] = useState(/** @type {{ joins?: any[], kept?: boolean, step?: any, bad?: boolean }} */ ({}));
  const [turn, setTurn] = useState(0);
  const [did, setDid] = useState(false);
  useEffect(() => {
    let off = false;
    api(`/api/schools/${enc(school)}/record-joins`)
      .then((r) => { if (!off) setState(isCovered(r) ? { step: stepOf(r) } : { joins: (r?.joins ?? []).filter(waitsForMe), kept: r?.kept }); })
      // Not the reader's any more: somebody else has joined the office since, or it was answered.
      .catch((e) => { if (!off) setState(stepNeeded(e) ? { step: stepNeeded(e) } : e?.status === 403 ? { joins: [] } : { bad: true }); });
    return () => { off = true; };
  }, [school, turn]);
  if (state.step) return <Covered step={state.step} compact onRetry={() => setTurn((n) => n + 1)} testId="joins-for-me-covered"/>;
  if (state.bad) return <p role="alert" style={note(true)}>This could not be read. Try again.</p>;
  if (!state.joins) return <p style={note()}>Reading the request…</p>;
  return <div data-testid="joins-for-me">
    {did && <p role="status" data-testid="joins-for-me-done" style={strong()}>That is answered.</p>}
    {!state.joins.length && <p style={note()}>Nothing waits for you here now.</p>}
    {state.joins.length > 0 && state.kept === false && <p style={note(true)}>{joinSaid({ code: "numbers_not_kept_yet" })}</p>}
    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{state.joins.map((j) => <JoinRow key={`${j.id} ${j.state}`} j={j} school={school} onChanged={() => { setDid(true); setTurn((n) => n + 1); }}/>)}</ul>
  </div>;
}
