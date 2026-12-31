import { Suspense, useEffect, useId, useState } from "react";
import { lazyAgain } from "../lib/lazyAgain.jsx";
import { D, T, textOn } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { DOUBT_WORDS, NO_NUMBER, numberBody, numberFrom, numberSaid, readTyped } from "../lib/identityNumber.js";
import { COUNTRIES, countryName, identityLine, IDENTITY_KINDS, IDENTITY_MESSAGE } from "@scrbrd/policy/identity-number";
import { isCovered, stepNeeded, stepOf } from "../lib/secondStep.js";
import { Covered } from "../ui/covered.jsx";
import { schoolsWhere } from "../lib/session.js";
import { humanDob } from "../lib/format.js";

/**
 * A child's identity number on the office's screens (db/232). She types a whole
 * one in; what is read back is six digits of an SA ID, and nothing of a passport.
 * Floors: 12px text, 44px taps.
 */
const note = (bad = false) => ({ fontFamily: D.body, fontSize: "13px", lineHeight: 1.45, margin: "6px 0 0", color: bad ? textOn(D.rose) : D.textSecondary, overflowWrap: /** @type {const} */ ("anywhere") });
const label = () => ({ ...note(), display: "block" });
const field = () => ({ width: "100%", minWidth: 0, minHeight: "44px", padding: "9px 12px", background: D.surf2, boxSizing: /** @type {const} */ ("border-box"),
  border: `1px solid ${D.border}`, borderRadius: D.md, color: D.textPrimary, fontFamily: D.body, fontSize: T.role.control.fontSize });
const heading = () => ({ fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textMuted, letterSpacing: "0.08em", textTransform: /** @type {const} */ ("uppercase"), margin: "0 0 6px" });

// Joining two records of one boy (db/236): the office's, and fetched only when there is one.
const JoinAsk = lazyAgain(() => import("./recordjoin.jsx").then((m) => ({ default: m.JoinAsk })));
const RecordJoins = lazyAgain(() => import("./recordjoin.jsx").then((m) => ({ default: m.RecordJoins })));

function Act({ children, plain = false, ...p }) {
  return <button type="button" className="pressBtn" {...p} style={{ minHeight: "44px", padding: "8px 16px", borderRadius: D.pill, cursor: p.disabled ? "not-allowed" : "pointer",
    background: plain ? "transparent" : D.gradMain, border: `1px solid ${plain ? D.border : D.actEdge}`, color: plain ? D.textPrimary : D.actInk,
    fontFamily: D.head, fontSize: "13px", fontWeight: 700, opacity: p.disabled ? 0.45 : 1, marginTop: "8px" }}>{children}</button>;
}

/** The same parts, for the screens that say two records are one boy (recordjoin.jsx). */
export const NUMBER_PARTS = { note, label, field, heading, Act };

/**
 * Can this school's numbers be kept, and what is on its list? The office's
 * alone: `refused` for anyone else, so a form asks them for no number.
 * @param {string | null | undefined} school @param {number} [nonce]
 */
export function useNumbers(school, nonce = 0) {
  const [state, setState] = useState(/** @type {{ of?: string, data?: any, refused?: boolean, step?: any }} */ ({}));
  useEffect(() => {
    if (!school) return undefined;
    let off = false;
    api(`/api/schools/${encodeURIComponent(school)}/identity-numbers`)
      .then((r) => { if (!off) setState({ of: school, data: r, step: isCovered(r) ? stepOf(r) : null }); })
      .catch((e) => { if (!off) setState({ of: school, refused: e?.status === 403, step: stepNeeded(e) }); });
    return () => { off = true; };
  }, [school, nonce]);
  return state.of === school ? state : {};
}

/**
 * The number on a form: what it is from, its country when it is not a South
 * African ID, and the number. Before the server can keep one, a sentence.
 * @param {{ value: import("../lib/identityNumber.js").TypedNumber, onChange: (v: any) => void, kept?: boolean, words?: string, testid?: string }} p
 */
export function NumberFields({ value, onChange, kept = true, words = "ID number", testid = "id-number" }) {
  const a = useId(), b = useId(), c = useId();
  if (!kept) return <p data-testid={`${testid}-not-kept`} style={{ ...note(), marginBottom: "12px" }}>{IDENTITY_MESSAGE.numbers_not_kept_yet}</p>;
  const kind = value.idKind || "sa_id";
  const set = (/** @type {object} */ x) => onChange({ ...value, ...x });
  return (
    <div data-testid={testid} style={{ display: "grid", gap: "2px", marginBottom: "12px" }}>
      <label htmlFor={a} style={label()}>{words}</label>
      <select id={a} value={kind} onChange={(e) => set({ idKind: e.target.value })} style={field()} data-testid={`${testid}-kind`}>
        {Object.entries(IDENTITY_KINDS).map(([k, w]) => <option key={k} value={k}>{w}</option>)}
      </select>
      {kind !== "sa_id" && <>
        <label htmlFor={b} style={label()}>Country that gave it</label>
        <select id={b} value={value.idCountry ?? ""} onChange={(e) => set({ idCountry: e.target.value })} style={field()} data-testid={`${testid}-country`}>
          <option value="">Choose a country</option>
          {COUNTRIES.map((k) => [k, countryName(k)]).sort((x, y) => x[1].localeCompare(y[1])).map(([k, w]) => <option key={k} value={k}>{w}</option>)}
        </select>
      </>}
      <label htmlFor={c} style={label()}>{kind === "sa_id" ? "13 digits" : "Number on the document"}</label>
      <input id={c} value={value.idNumber ?? ""} onChange={(e) => set({ idNumber: e.target.value })} style={field()} data-testid={`${testid}-value`}
        inputMode={kind === "sa_id" ? "numeric" : "text"} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={kind === "sa_id" ? 17 : 26}/>
    </div>
  );
}

/** Two records side by side, as counts. `words` heads each. @param {{ rows: any[], words?: string[] | null }} p */
export function RecordPair({ rows, words = null }) {
  const lines = (/** @type {any} */ r) => /** @type {[string, any][]} */ ([
    ["Side", r.left ? "Left the school" : r.teamCode ?? "None"], ["Squad no", r.squadNo ?? "None"], ["Born", r.born ? humanDob(r.born) : "Not on record"],
    ["Added", humanDob(r.addedOn)], ["Parents linked", r.guardians], ["Own account", r.account ? "Yes" : "No"], ["Matches", r.matches],
    ["Balls faced", r.ballsFaced], ["Balls bowled", r.ballsBowled], ["Practices", r.practices]]);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: "8px", marginTop: "6px" }}>
      {rows.map((r, i) => (
        <dl key={r.playerId} data-testid="same-number-record" style={{ margin: 0, padding: "10px", minWidth: 0, background: D.surf2, border: `1px solid ${D.border}`, borderRadius: D.md, fontFamily: D.body, fontSize: "13px" }}>
          {words && <dt style={{ fontSize: "12px", color: D.textSecondary }}>{words[i]}</dt>}
          <dt style={{ fontWeight: 600, color: D.textPrimary, overflowWrap: "anywhere" }}>{r.fullName}</dt>
          {lines(r).map(([k, v]) => <dd key={k} style={{ margin: "6px 0 0", color: D.textPrimary }}><span style={{ display: "block", fontSize: "12px", color: D.textSecondary }}>{k}</span>{v}</dd>)}
        </dl>
      ))}
    </div>
  );
}

/** Two records under one number, what each holds, and the way to say they are one boy. */
export function SideBySide({ a, b, onAsked = undefined }) {
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null));
  const [bad, setBad] = useState(/** @type {any} */ (false));
  const [nonce, setNonce] = useState(0);
  const [join, setJoin] = useState(false);
  useEffect(() => {
    let off = false;
    api(`/api/players/${encodeURIComponent(a)}/identity-number/beside?other=${encodeURIComponent(b)}`)
      .then((r) => { if (!off) { setBad(isCovered(r) ? { step: stepOf(r) } : false); setRows(r?.records ?? []); } })
      .catch((e) => { if (!off) setBad({ step: stepNeeded(e) }); });
    return () => { off = true; };
  }, [a, b, nonce]);
  if (bad?.step) return <Covered step={bad.step} compact onRetry={() => setNonce((n) => n + 1)} testId="same-number-covered"/>;
  if (bad) return <p role="alert" style={note(true)}>The two records could not be read. Try again.</p>;
  if (!rows) return <p style={note()}>Reading the two records…</p>;
  return (
    <div data-testid="same-number" style={{ marginTop: "8px" }}>
      <p style={{ ...note(), fontWeight: 600, color: D.textPrimary }}>The same number</p>
      <RecordPair rows={rows}/>
      <p style={note()}>Nothing about either record was changed. If they are two boys, correct the number that is wrong on that boy&apos;s profile.</p>
      {join ? <Suspense fallback={null}><JoinAsk a={a} b={b} onAsked={onAsked}/></Suspense>
        : <Act plain onClick={() => setJoin(true)} data-testid="same-boy">Is this the same boy? Ask to join them.</Act>}
    </div>
  );
}

/** A number's refusal, and the way to see the two records where he is on the roster himself. */
export function NumberSaid({ said, player = null, school = null }) {
  const [open, setOpen] = useState(false);
  if (!said) return null;
  return (
    <div role="alert" data-testid="number-said">
      <p style={note(true)}>{said.text}</p>
      {player && said.other && !open && <Act plain onClick={() => setOpen(true)} data-testid="number-said-beside">See the two records</Act>}
      {!player && school && said.other && !open && <Act plain onClick={() => setOpen(true)} data-testid="same-boy">Is this the same boy? Ask to join them.</Act>}
      {open && (player ? <SideBySide a={player} b={said.other.playerId}/> : <Suspense fallback={null}><JoinAsk a={said.other.playerId} school={school}/></Suspense>)}
    </div>
  );
}

/**
 * His number on Edit Profile, the office's: the one line, who gave it, the tick
 * that the document was seen, and the way to record or correct it.
 */
export function IdentityCard({ player, onChanged }) {
  const [nonce, setNonce] = useState(0);
  const numbers = useNumbers(player.school, nonce);
  const [now, setNow] = useState(/** @type {any} */ (null));
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(/** @type {any} */ ({ ...NO_NUMBER }));
  const [said, setSaid] = useState(/** @type {any} */ (null));
  const [busy, setBusy] = useState(false);
  // What was just saved is drawn from what was typed until the roster is read again.
  const p = now ?? player;
  const typed = readTyped({ ...v, born: player.born ? String(player.born).slice(0, 10) : "" });
  const send = async (/** @type {string} */ path, /** @type {object} */ body, /** @type {any} */ becomes, /** @type {string} */ words) => {
    setBusy(true); setSaid(null);
    try {
      await api(`/api/players/${encodeURIComponent(player.id)}/identity-number${path}`, { method: "POST", body });
      setNow({ ...p, idGivenBy: "office", idGivenAt: new Date().toISOString(), idSeenAt: null, idDoubt: null, ...becomes });
      setOpen(false); setV({ ...NO_NUMBER }); setSaid({ good: true, text: words }); setNonce((n) => n + 1); onChanged?.();
    } catch (e) { setSaid(numberSaid(e) ?? { text: "That was not saved. Try again.", other: null }); }
    finally { setBusy(false); }
  };
  const save = () => {
    const sa = (v.idKind || "sa_id") === "sa_id";
    const b = numberBody(v);
    return send("", { kind: b.idKind, country: b.idCountry, number: b.idNumber, replace: true },
      { idKind: b.idKind, idCountry: sa ? "ZA" : v.idCountry, idNumber: sa ? identityLine({ kind: "sa_id", shown: String(v.idNumber).replace(/\D/g, "").slice(0, 6) }) : null }, "The number is on his record.");
  };
  if (numbers.step) return <div data-testid="edit-number"><p style={heading()}>Identity number</p><Covered step={numbers.step} compact onRetry={() => setNonce((n) => n + 1)} testId="edit-number-covered"/></div>;
  if (!numbers.data) return null;
  const has = p.idKind && p.idKind !== "none";
  return (
    <div data-testid="edit-number">
      <p style={heading()}>Identity number</p>
      <p data-testid="edit-number-line" style={{ ...note(), fontSize: "15px", color: D.textPrimary, fontVariantNumeric: "tabular-nums" }}>
        {p.idKind === "sa_id" ? p.idNumber : identityLine({ kind: p.idKind, country: p.idCountry })}</p>
      {numberFrom(p) && <p data-testid="edit-number-from" style={note()}>{numberFrom(p)}</p>}
      {p.idDoubt && <p style={note(true)}>{DOUBT_WORDS[/** @type {keyof typeof DOUBT_WORDS} */ (p.idDoubt)]} Check it with the family, then type it again here.</p>}
      {has && !p.idSeenAt && !p.idDoubt && <Act plain disabled={busy} data-testid="edit-number-seen"
        onClick={() => send("/seen", {}, { idGivenBy: p.idGivenBy, idGivenAt: p.idGivenAt, idSeenAt: new Date().toISOString() }, "Recorded: you have seen the document.")}>I have seen the document</Act>}
      {!open && <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
        <Act plain disabled={busy} data-testid="edit-number-open" onClick={() => { setOpen(true); setSaid(null); }}>{has ? "Correct the number" : "Record his number"}</Act>
        {!has && p.idKind !== "none" && <Act plain disabled={busy} data-testid="edit-number-none"
          onClick={() => send("", { kind: "none" }, { idKind: "none", idNumber: null, idGivenBy: null }, "Recorded: no number given. He plays as before.")}>No number given</Act>}
      </div>}
      {open && <>
        <NumberFields value={v} onChange={setV} kept={numbers.data.kept === true} words="What it is from" testid="edit-number-form"/>
        {v.idNumber && typed && !typed.ok && <p role="alert" style={note(true)}>{typed.words}</p>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          {numbers.data.kept && <Act disabled={busy || !v.idNumber || !typed?.ok} onClick={save} data-testid="edit-number-save">Save the number</Act>}
          <Act plain disabled={busy} onClick={() => { setOpen(false); setV({ ...NO_NUMBER }); }}>Leave it</Act>
          {has && <Act plain disabled={busy} data-testid="edit-number-remove"
            onClick={() => send("", { kind: "none", replace: true }, { idKind: "none", idNumber: null, idGivenBy: null }, "The number was taken off his record.")}>Take the number off</Act>}
        </div>
      </>}
      {said?.good ? <p role="status" style={note()}>{said.text}</p> : <NumberSaid said={said} player={player.id}/>}
      <Suspense fallback={null}><RecordJoins school={player.school} player={player.id} nonce={nonce} onChanged={onChanged}/></Suspense>
    </div>
  );
}

/** "Identity numbers" for one school's office: how many are on record, and the ones to check with the family. */
export function SchoolNumbers({ school }) {
  const [nonce, setNonce] = useState(0);
  const { data, step } = useNumbers(school.id, nonce);
  const [open, setOpen] = useState(/** @type {string | null} */ (null));
  if (step) return <Covered step={step} compact onRetry={() => setNonce((n) => n + 1)} testId="numbers-covered"/>;
  if (!data) return null;
  const boys = (/** @type {number} */ n) => (n === 1 ? "1 boy" : `${n} boys`);
  return (
    <div data-testid="identity-numbers-school" style={{ marginTop: "8px" }}>
      <p style={{ ...note(), fontWeight: 600, color: D.textPrimary }}>{school.name}</p>
      {!data.kept && <p data-testid="numbers-not-kept" style={note(true)}>Numbers can&apos;t be kept yet: SCRBRD has a setting to finish first. Boys can be added by their date of birth.</p>}
      <p data-testid="numbers-counts" style={note()}>{boys(data.onRecord)} with a number on record, {data.noNumber} with none{data.noneGiven ? `, ${data.noneGiven} with no number given` : ""}. A boy plays with or without one.</p>
      {data.toCheck?.length > 0 && <>
        <p style={{ ...note(), fontWeight: 600, color: D.textPrimary, marginTop: "12px" }}>Numbers to check with the family</p>
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {data.toCheck.map((/** @type {any} */ r) => (
            <li key={r.playerId} data-testid="number-to-check" style={{ padding: "10px 0", borderBottom: `1px solid ${D.border}` }}>
              <span style={{ ...note(), color: D.textPrimary }}><b>{r.fullName}</b>, {r.teamCode ?? (r.left ? "left the school" : "no side")} · {identityLine({ kind: "sa_id", shown: r.shown })}</span>
              <p style={note()}>{DOUBT_WORDS[/** @type {keyof typeof DOUBT_WORDS} */ (r.why)]} Correct it on his profile, under Identity number.</p>
              {r.sameAs.length > 0 && open !== r.playerId && <Act plain onClick={() => setOpen(r.playerId)}>See the two records</Act>}
              {open === r.playerId && r.sameAs.map((/** @type {string} */ o) => <SideBySide key={o} a={r.playerId} b={o} onAsked={() => setNonce((n) => n + 1)}/>)}
            </li>
          ))}
        </ul>
      </>}
      <Suspense fallback={null}><RecordJoins school={school.id} nonce={nonce} onChanged={() => setNonce((n) => n + 1)}/></Suspense>
    </div>
  );
}

/** The office's card on People, beside "Coming of age". */
export function NumbersPanel() {
  const schools = schoolsWhere("player.identity.read");
  if (!schools.length) return null;
  return (
    <section data-testid="identity-numbers" aria-labelledby="identity-numbers-h" style={{ marginBottom: "16px", padding: "16px", borderRadius: D.lg, border: `1px solid ${D.border}`, background: D.surf1 }}>
      <h2 id="identity-numbers-h" style={{ margin: 0, fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary }}>Identity numbers</h2>
      {schools.map((s) => <SchoolNumbers key={s.id} school={s}/>)}
    </section>
  );
}
