import { useEffect, useState } from "react";
import { D, T } from "../design/tokens.js";
import { Btn, Input, Modal, Select } from "../ui/primitives.jsx";
import { api } from "../lib/api.js";
import { schoolsWhere } from "../lib/session.js";
import { rosterMatches } from "../lib/pupilClaim.js";
import { longDate } from "../lib/linkWords.js";
import { KINDS, isWeekend, placeWords, readList, saTime, saToday } from "../lib/boarding.js";

// ══════════════════════════════════════════════════════
//  BOARDING  (Management; docs/design/BOARDING_HOUSE.md slice 1, db/233)
//
//  The school office writes down its houses and which boys board in each, from
//  the school's own boarding list; ends a place, moves a boy, puts a wrong one
//  right; and prints a day sheet for each house. Where a boy sleeps is his
//  private record: only his family and the office read it. The database decides
//  who (boarding_office()) and this only asks.
//
//  The day sheet is the office's own reads: a match, its team sheet and its bus.
//  A seat in another family's car is not the office's to read, so the paper
//  leaves a space for it.
// ══════════════════════════════════════════════════════

const line = () => ({ margin: 0, fontFamily: D.body, fontSize: "14px", lineHeight: 1.5, color: D.textSecondary });
const strong = () => ({ ...line(), fontWeight: 600, color: D.textPrimary });
const panel = () => ({ padding: "16px", borderRadius: D.lg, border: `1px solid ${D.border}`, background: D.surf1, display: "grid", gap: "12px" });
const head = () => ({ margin: 0, fontFamily: D.head, fontSize: "16px", fontWeight: 700, color: D.textPrimary });
const row = () => ({ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center", justifyContent: "space-between" });
const said = (/** @type {any} */ e) => e?.detail || "That could not be saved. Try again.";

/** What went wrong, or what was done, said where it happened. */
function Said({ note, testid = "form-said" }) {
  return <p role="status" data-testid={testid} style={{ ...line(), color: note?.bad ? D.roseText : D.textPrimary, minHeight: note ? undefined : 0 }}>{note?.text ?? ""}</p>;
}

function HouseSheet({ school, house, onClose, onDone }) {
  const [name, setName] = useState(house?.name ?? ""), [breakfast, setBreakfast] = useState(house?.breakfast ?? ""), [supper, setSupper] = useState(house?.supper ?? "");
  const [note, setNote] = useState(null), [busy, setBusy] = useState(false);
  const save = async (path, body, words) => {
    setBusy(true); setNote(null);
    try { await api(path, { method: "POST", body }); onDone(words); }
    catch (e) { setNote({ bad: true, text: said(e) }); setBusy(false); }
  };
  return (
    <Modal title={house ? "Put this house right" : "Add a house"} onClose={onClose}>
      <Input label="Name of the house" value={name} onChange={setName} data-testid="house-name" maxLength={60}/>
      <Input label="Breakfast" type="time" value={breakfast} onChange={setBreakfast} data-testid="house-breakfast"/>
      <Input label="Supper" type="time" value={supper} onChange={setSupper} data-testid="house-supper"/>
      <p style={{ ...line(), marginBottom: "12px" }}>The meal times are used for one thing: the day sheet says who needs an early breakfast or a late supper.</p>
      <Said note={note}/>
      <div style={{ ...row(), justifyContent: "flex-start" }}>
        <Btn disabled={busy} data-testid="house-save" onClick={() => save(house ? `/api/boarding/houses/${house.id}` : "/api/boarding/houses",
          { schoolId: school.id, name, breakfast, supper }, house ? "The house is put right." : `${name.trim()} is added.`)}>Save</Btn>
        {house && <Btn variant="ghost" disabled={busy} data-testid="house-close"
          onClick={() => save(`/api/boarding/houses/${house.id}/close`, {}, `${house.name} is closed.`)}>Close this house</Btn>}
      </div>
    </Modal>
  );
}

function AddSheet({ school, players, houses, onClose, onDone }) {
  const [q, setQ] = useState(""), [playerId, setPlayer] = useState(""), [houseId, setHouse] = useState(houses[0]?.id ?? ""), [kind, setKind] = useState("full"), [from, setFrom] = useState(saToday());
  const [note, setNote] = useState(null), [busy, setBusy] = useState(false);
  const found = rosterMatches(players, school.id, q);
  const save = async () => {
    setBusy(true); setNote(null);
    const p = players.find((x) => x.id === playerId), h = houses.find((x) => x.id === houseId);
    try { await api("/api/boarding/boarders", { method: "POST", body: { playerId, houseId, kind, from } }); onDone(`${p?.name} boards at ${h?.name} from ${longDate(from)}.`); }
    catch (e) { setNote({ bad: true, text: said(e) }); setBusy(false); }
  };
  return (
    <Modal title="Add a boy" onClose={onClose}>
      <Input label="Find him by name" value={q} onChange={(v) => { setQ(v); setPlayer(""); }} data-testid="boarder-find"/>
      <Select label="The boy" value={playerId} onChange={setPlayer} data-testid="boarder-player"
        options={[{ value: "", label: found.length ? "Choose him" : "No boy of that name" }, ...found.map((p) => ({ value: p.id, label: `${p.name}${p.team ? ` (${p.team})` : ""}` }))]}/>
      <Select label="His house" value={houseId} onChange={setHouse} data-testid="boarder-house" options={houses.map((h) => ({ value: h.id, label: h.name }))}/>
      <Select label="How he boards" value={kind} onChange={setKind} data-testid="boarder-kind" options={KINDS}/>
      <Input label="From" type="date" value={from} onChange={setFrom} data-testid="boarder-from"/>
      <Said note={note}/>
      <Btn disabled={busy || !playerId} data-testid="boarder-save" onClick={save}>Save</Btn>
    </Modal>
  );
}

const CHANGES = Object.freeze({
  moves: "He moves house, or changes between full and weekly", end: "He stops boarding",
  right: "It was written down wrong", never: "He never boarded there: the wrong boy",
});

function ChangeSheet({ b, houses, onClose, onDone }) {
  const ended = b.state === "ended";
  const [what, setWhat] = useState(ended ? "right" : "moves"), [houseId, setHouse] = useState(b.houseId), [kind, setKind] = useState(b.kind);
  const [from, setFrom] = useState(saToday()), [until, setUntil] = useState(b.until ?? "");
  const [note, setNote] = useState(null), [busy, setBusy] = useState(false);
  const pick = (w) => { setWhat(w); setNote(null); setHouse(b.houseId); setKind(b.kind); setFrom(w === "right" ? b.from : saToday()); setUntil(b.until ?? ""); };
  const save = async () => {
    setBusy(true); setNote(null);
    const [path, body, words] = what === "moves" ? ["/api/boarding/boarders", { playerId: b.playerId, houseId, kind, from }, `Saved from ${longDate(from)}. Where he was before is kept.`]
      : what === "end" ? [`/api/boarding/boarders/${b.id}/end`, { on: from }, `He stops boarding on ${longDate(from)}.`]
      : what === "right" ? [`/api/boarding/boarders/${b.id}/put-right`, { houseId, kind, from, until: until || null }, "It is put right."]
      : [`/api/boarding/boarders/${b.id}/never`, {}, `${b.name} is taken off ${b.house}.`];
    try { await api(path, { method: "POST", body }); onDone(words); }
    catch (e) { setNote({ bad: true, text: said(e) }); setBusy(false); }
  };
  const closed = !houses.some((h) => h.id === b.houseId);
  return (
    <Modal title={b.name} onClose={onClose}>
      <p style={{ ...line(), marginBottom: "12px" }}>{b.house} · {placeWords(b)}</p>
      <Select label="What changed?" value={what} onChange={pick} data-testid="change-what"
        options={Object.entries(CHANGES).filter(([k]) => !ended || k === "right" || k === "never").map(([value, label]) => ({ value, label }))}/>
      {(what === "moves" || what === "right") && <>
        <Select label="His house" value={houseId} onChange={setHouse} data-testid="change-house"
          options={[...(closed ? [{ value: b.houseId, label: `${b.house} (closed)` }] : []), ...houses.map((h) => ({ value: h.id, label: h.name }))]}/>
        <Select label="How he boards" value={kind} onChange={setKind} data-testid="change-kind" options={KINDS}/>
      </>}
      {what !== "never" && <Input label={what === "end" ? "The day he stops" : "From"} type="date" value={from} onChange={setFrom} data-testid="change-from"/>}
      {what === "end" && <p style={{ ...line(), marginBottom: "12px" }}>He is not in the house on the night of that day.</p>}
      {what === "right" && <Input label="The day he stopped, if he has" type="date" value={until} onChange={setUntil} data-testid="change-until"/>}
      <Said note={note}/>
      <Btn disabled={busy} data-testid="change-save" onClick={save}>Save</Btn>
    </Modal>
  );
}

function ListSheet({ school, players, onClose, onDone }) {
  const [text, setText] = useState(""), [from, setFrom] = useState(saToday());
  const [checked, setChecked] = useState(/** @type {{ rows: any[], bad: number } | null} */ (null)), [note, setNote] = useState(null), [busy, setBusy] = useState(false);
  const edit = (set) => (v) => { set(v); setChecked(null); setNote(null); };
  const send = async (commit) => {
    const mine = readList(text, players.filter((p) => p.school === school.id), from);
    if (!mine.length) return setNote({ bad: true, text: "Paste your list first: one boy on each line." });
    setBusy(true); setNote(null);
    try {
      const known = mine.filter((r) => !r.problem);
      const r = known.length ? await api(`/api/boarding/schools/${school.id}/upload`, { method: "POST",
        body: { rows: known.map(({ line: n, playerId, house, kind, from: f }) => ({ line: n, playerId, house, kind, from: f })), commit } }) : { rows: [] };
      if (r.committed) return onDone(`${known.length === 1 ? "1 boy is" : `${known.length} boys are`} on the list.`);
      const back = new Map(r.rows.map((x) => [x.line, x]));
      const rows = mine.map((m) => ({ ...m, problem: m.problem ?? back.get(m.line)?.problem ?? null, note: back.get(m.line)?.note ?? null }));
      setChecked({ rows, bad: rows.filter((x) => x.problem).length });
    } catch (e) { setNote({ bad: true, text: said(e) }); }
    setBusy(false);
  };
  return (
    <Modal title="Bring in your list" onClose={onClose}>
      <p style={{ ...line(), marginBottom: "12px" }}>Copy it from your own boarding list, one boy on each line: his full name, his house, then full or weekly. Add the houses first.</p>
      <label style={{ display: "grid", gap: "6px", marginBottom: "14px" }}>
        <span style={strong()}>The list</span>
        <textarea rows={7} value={text} onChange={(e) => edit(setText)(e.target.value)} data-testid="list-text" placeholder={"Full name, House, weekly"}
          style={{ width: "100%", boxSizing: "border-box", padding: "10px 12px", borderRadius: D.md, border: `1px solid ${D.border}`, background: D.surf2, color: D.textPrimary, fontFamily: D.body, fontSize: T.role.control.fontSize }}/>
      </label>
      <Input label="They board from" type="date" value={from} onChange={edit(setFrom)} data-testid="list-from"/>
      {checked && (
        <ul data-testid="list-checked" style={{ margin: "0 0 12px", padding: 0, listStyle: "none", display: "grid", gap: "8px" }}>
          {checked.rows.map((r) => (
            <li key={r.line} style={{ ...line(), overflowWrap: "anywhere" }}>
              <span style={strong()}>{r.name || `Line ${r.line}`}</span>{" "}
              <span style={{ color: r.problem ? D.roseText : D.textSecondary }}>{r.problem ?? (r.note === "already_there" ? "Already there. Nothing changes."
                : r.note === "moves" ? `Moves to ${r.house}.` : `${r.house}, ${r.kind}.`)}</span>
            </li>
          ))}
        </ul>
      )}
      {checked && checked.bad > 0 && <p style={{ ...line(), marginBottom: "12px" }}>Nothing is saved until every line is right. Change the list above and check it again.</p>}
      <Said note={note}/>
      <div style={{ ...row(), justifyContent: "flex-start" }}>
        {checked && checked.bad === 0
          ? <Btn disabled={busy} data-testid="list-save" onClick={() => send(true)}>Save the list</Btn>
          : <Btn disabled={busy} data-testid="list-check" onClick={() => send(false)}>Check the list</Btn>}
      </div>
    </Modal>
  );
}

const meal = (r) => [r.early ? "early breakfast" : null, r.late ? "late supper" : null].filter(Boolean).join(", ");
const cell = { border: "1px solid #000", padding: "5px 6px", textAlign: "left", verticalAlign: "top" };

/** One house's page: what section 8's paper asks for, with the two boxes the house fills in. */
function Paper({ house, day, rows }) {
  const weekend = isWeekend(day), weekly = weekend ? rows.filter((r) => r.kind === "weekly") : [], main = weekend ? rows.filter((r) => r.kind !== "weekly") : rows;
  const table = (list, extra) => (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px", marginBottom: "14px" }}>
      <thead><tr>{[...(extra ? ["In this weekend?"] : []), "Boy", "Side", "Against, where", "Leaves", "Due back", "Bus or car", "Meal", "Back: time and initials"].map((h) => <th key={h} scope="col" style={cell}>{h}</th>)}</tr></thead>
      <tbody>{list.map((r) => (
        <tr key={r.playerId + r.matchId}>
          {extra && <td style={cell}/>}
          <td style={cell}>{r.name}</td><td style={cell}>{r.side}</td><td style={cell}>{[r.opponent, r.ground].filter(Boolean).join(", ")}</td>
          <td style={cell}>{r.leavesAt ? saTime(r.leavesAt) : `match ${saTime(r.startsAt)}`}</td><td style={cell}>{saTime(r.backAt)}</td><td style={cell}>{r.bus ? "Bus" : ""}</td>
          <td style={cell}>{meal(r)}</td><td style={{ ...cell, minWidth: "110px" }}/>
        </tr>))}</tbody>
    </table>
  );
  return (
    <section className="bh-house" data-testid="paper-house">
      <h2 style={{ fontSize: "18px", margin: "0 0 4px" }}>{house} · {longDate(day)}</h2>
      <p style={{ fontSize: "12px", margin: "0 0 10px" }}>From the team sheets and bus times as they stood when this was printed. A blank under Bus or car: ask, then write it in. This sheet does not replace the school&apos;s procedure for a missing boy.</p>
      {main.length > 0 && table(main, false)}
      {weekly.length > 0 && <><h3 style={{ fontSize: "14px", margin: "0 0 6px" }}>Weekly boarders playing</h3>{table(weekly, true)}</>}
    </section>
  );
}

function DaySheet({ school }) {
  const [day, setDay] = useState(saToday()), [rows, setRows] = useState(/** @type {any[] | null} */ (null)), [note, setNote] = useState(null);
  const show = async () => {
    setRows(null); setNote(null);
    try { setRows((await api(`/api/boarding/schools/${school.id}/sheet?day=${encodeURIComponent(day)}`)).rows); }
    catch (e) { setNote({ bad: true, text: said(e) }); }
  };
  const houses = [...new Map((rows ?? []).map((r) => [r.houseId, r.house])).entries()];
  return (
    <section style={panel()} aria-labelledby="boarding-day-h" data-testid="boarding-day">
      <style>{"@media screen{.bh-paper{display:none}}@media print{.bh-house{break-after:page}.bh-house:last-child{break-after:auto}}"}</style>
      <h3 id="boarding-day-h" style={head()}>Day sheet for each house</h3>
      <p style={line()}>Which boarders play that day, when they leave and when they are due back. One page a house, to print and hand over.</p>
      <Input label="Day" type="date" value={day} onChange={(v) => { setDay(v); setRows(null); }} data-testid="sheet-day" small/>
      <div style={{ ...row(), justifyContent: "flex-start" }}>
        <Btn variant="secondary" data-testid="sheet-show" onClick={show}>Show the day</Btn>
        {houses.length > 0 && <Btn data-testid="sheet-print" onClick={() => window.print()}>Print</Btn>}
      </div>
      <Said note={note}/>
      {rows && !rows.length && <p data-testid="sheet-none" style={line()}>No boarder is on a team sheet for {longDate(day)}.</p>}
      {houses.map(([id, name]) => (
        <div key={id} data-testid="sheet-house" style={{ display: "grid", gap: "8px" }}>
          <h4 style={{ ...head(), fontSize: "14px" }}>{name}</h4>
          {rows.filter((r) => r.houseId === id).map((r) => (
            <div key={r.playerId + r.matchId} style={{ borderTop: `1px solid ${D.border}`, paddingTop: "8px" }}>
              <p style={strong()}>{r.name}{isWeekend(day) && r.kind === "weekly" ? " · weekly" : ""}</p>
              <p style={line()}>{[`${r.side} v ${r.opponent ?? "to be told"}`, r.ground].filter(Boolean).join(", ")}</p>
              <p style={line()}>{r.leavesAt ? `Leaves ${saTime(r.leavesAt)}` : `Match at ${saTime(r.startsAt)}`}{r.backAt ? ` · due back ${saTime(r.backAt)}` : ""} · {r.bus ? "bus" : "no bus arranged"}{meal(r) ? ` · ${meal(r)}` : ""}</p>
            </div>
          ))}
        </div>
      ))}
      {houses.length > 0 && <div className="os-print-area bh-paper" data-testid="sheet-paper">
        {houses.map(([id, name]) => <Paper key={id} house={name} day={day} rows={rows.filter((r) => r.houseId === id)}/>)}
      </div>}
    </section>
  );
}

function SchoolBoarding({ school, players }) {
  const [data, setData] = useState(/** @type {{ houses: any[], boarders: any[] } | null} */ (null)), [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(/** @type {any} */ (null)), [nonce, setNonce] = useState(0), [note, setNote] = useState(null);
  useEffect(() => {
    let off = false;
    api(`/api/boarding/schools/${school.id}`).then((r) => { if (!off) { setData(r); setFailed(false); } }).catch(() => { if (!off) setFailed(true); });
    return () => { off = true; };
  }, [school.id, nonce]);
  if (failed) return <p role="alert" style={line()}>The boarding houses could not be read. <Btn variant="ghost" onClick={() => setNonce((n) => n + 1)}>Try again</Btn></p>;
  if (!data) return <p role="status" style={line()}>Reading the boarding houses…</p>;
  const done = (text) => { setOpen(null); setNote({ text }); setNonce((n) => n + 1); };
  const shut = () => setOpen(null);
  const live = data.boarders.filter((b) => b.state !== "ended"), ended = data.boarders.filter((b) => b.state === "ended");
  const Boy = (b) => (
    <li key={b.id} data-testid={`boarder-${b.playerId}`} style={{ ...row(), borderTop: `1px solid ${D.border}`, paddingTop: "8px" }}>
      <div style={{ flex: "1 1 160px", minWidth: 0, overflowWrap: "anywhere" }}>
        <p style={strong()}>{b.name}{b.side ? ` · ${b.side}` : ""}</p>
        <p style={line()}>{b.state === "ended" ? `${b.house} · ` : ""}{placeWords(b)}</p>
      </div>
      <Btn variant="secondary" aria-label={`Change ${b.name}`} data-testid={`boarder-change-${b.playerId}`} onClick={() => setOpen({ is: "change", b })}>Change</Btn>
    </li>
  );
  return (
    <div style={{ display: "grid", gap: "16px" }} data-testid="boarding-office">
      <section style={panel()} aria-labelledby="boarding-h">
        <h3 id="boarding-h" style={head()}>Boarding houses</h3>
        <p style={line()}>Which boys board, and where. Only the office and each boy&apos;s own family see it: not his coach, and no other parent. Take it from the school&apos;s own boarding list.</p>
        <Said note={note} testid="boarding-said"/>
        <div style={{ ...row(), justifyContent: "flex-start" }}>
          <Btn variant={data.houses.length ? "secondary" : "primary"} data-testid="house-add" onClick={() => setOpen({ is: "house" })}>Add a house</Btn>
          {data.houses.length > 0 && <Btn data-testid="boarder-add" onClick={() => setOpen({ is: "add" })}>Add a boy</Btn>}
          {data.houses.length > 0 && <Btn variant="secondary" data-testid="list-open" onClick={() => setOpen({ is: "list" })}>Bring in your list</Btn>}
        </div>
        {!data.houses.length && <p style={line()}>No houses yet. Add one, then the boys in it.</p>}
        {data.houses.map((h) => {
          const boys = live.filter((b) => b.houseId === h.id);
          return (
            <div key={h.id} data-testid="house" style={{ display: "grid", gap: "8px" }}>
              <div style={row()}>
                <h4 style={{ ...head(), fontSize: "15px" }}>{h.name} · {boys.length === 1 ? "1 boy" : `${boys.length} boys`}</h4>
                <Btn variant="ghost" aria-label={`Put ${h.name} right`} data-testid="house-edit" onClick={() => setOpen({ is: "house", house: h })}>Put right</Btn>
              </div>
              {boys.length > 0 && <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: "8px" }}>{boys.map(Boy)}</ul>}
            </div>
          );
        })}
        {ended.length > 0 && (
          <details data-testid="boarding-ended">
            <summary style={{ ...strong(), minHeight: "44px", display: "flex", alignItems: "center", cursor: "pointer" }}>Stopped in the last year · {ended.length}</summary>
            <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: "8px" }}>{ended.map(Boy)}</ul>
          </details>
        )}
      </section>
      {live.length > 0 && <DaySheet school={school}/>}
      {open?.is === "house" && <HouseSheet school={school} house={open.house} onClose={shut} onDone={done}/>}
      {open?.is === "add" && <AddSheet school={school} players={players} houses={data.houses} onClose={shut} onDone={done}/>}
      {open?.is === "change" && <ChangeSheet b={open.b} houses={data.houses} onClose={shut} onDone={done}/>}
      {open?.is === "list" && <ListSheet school={school} players={players} onClose={shut} onDone={done}/>}
    </div>
  );
}

export function BoardingOffice({ players }) {
  const schools = schoolsWhere("boarding.house.manage");
  const [schoolId, setSchool] = useState(schools[0]?.id ?? null);
  if (!schools.length) return null;
  const school = schools.find((s) => s.id === schoolId) ?? schools[0];
  return (
    <div style={{ display: "grid", gap: "12px" }}>
      {schools.length > 1 && <Select label="School" value={school.id} onChange={setSchool} options={schools.map((s) => ({ value: s.id, label: s.name }))}/>}
      <SchoolBoarding key={school.id} school={school} players={players}/>
    </div>
  );
}
