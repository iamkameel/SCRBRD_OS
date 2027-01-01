import { Covered } from "../ui/covered.jsx";
import { isCovered, stepNeeded, stepOf } from "../lib/secondStep.js";
import { useEffect, useId, useState } from "react";
import { D, T, textOn } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { schoolsWhere } from "../lib/session.js";
import { NEW_WORDS, NOT_HIM, OFFICE_INTRO, OFFICE_STATE_WORDS, OPEN_WAITING, clearWords, dayWords, officeMiss, officeWords, rosterMatches } from "../lib/pupilClaim.js";
import { PHONE_ACCOUNT } from "../lib/boysPhone.js";
import { heldWords } from "../lib/ownSignin.js";
import { bothWords } from "../lib/twoWords.js";
import { TwoWords } from "../ui/twoWords.jsx";

// ══════════════════════════════════════════════════════
//  PUPIL CLAIMS  (Settings → People; SCRBRD-140 honesty model, Migration A; db/168)
//
//  A boy under 18 signed in with Google and said "I am a pupil here". The
//  office looks, as it would at a parent's request: is this one of ours, and
//  which one? It gives the two words on his own page, or says that he is there
//  in person (db/252; the record keeps who said it). RECOGNISE matches his account to his roster row and opens
//  NOTHING (his team, his matches and his record stay closed until a
//  parent's or guardian's yes, today the signed consent form, on which the
//  office enrols his account as before). DECLINE when nobody knows him: the
//  school's DSOs are told a claim was declined, never whose (Q11).
//
//  Who sees the list is the database's: pupil_claims() answers only the
//  office and the principal (guardian.link.manage, R4: the people who read
//  a pupil's address), never a support hour or the owner's key; the panel
//  only asks. The roster picker draws from the office's own roster read.
//
//  Q9: an account is kept 30 days from its last claim. Past that, "Remove N
//  accounts past their 30 days" removes them, by a person, here.
// ══════════════════════════════════════════════════════

const sub = () => ({ fontFamily: D.body, fontSize: "13px", lineHeight: 1.5, color: D.textSecondary });

function Act({ children, quiet, disabled, ...rest }) {
  return (
    <button type="button" className="pressBtn" disabled={disabled} {...rest}
      style={{ minHeight: "44px", padding: "10px 16px", borderRadius: D.pill, boxSizing: "border-box",
        border: `1px solid ${quiet ? D.border : D.actEdge}`, background: quiet ? "transparent" : D.gradMain,
        color: quiet ? D.textSecondary : D.actInk, fontFamily: D.head, fontSize: "13px", fontWeight: 700,
        cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.5 : 1 }}>{children}</button>
  );
}

const todayIso = () => {
  const d = new Date(Date.now() + 2 * 3600 * 1000);   // Johannesburg's day, as the database keeps it
  return d.toISOString().slice(0, 10);
};

/** One claim, with the office's two answers. */
export function PupilClaimRow({ c, players, school, busy, onRecognise, onDecline, onNotHim, onOpen, onNewWords = null }) {
  const [q, setQ] = useState("");
  const [pick, setPick] = useState(c.phone?.playerId ?? ""), [two, setTwo] = useState(""), [here, setHere] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [notHim, setNotHim] = useState(false);
  // db/169 (S10): a claim matched to a boy (recognised, opened, or closed again) can be taken back.
  const matched = ["recognised", "yes_waits", "two_ask", "second_person", "words_out", "open", "closed"].includes(c.state) && !!c.playerId;
  const searchId = useId(), pickId = useId();
  const matches = rosterMatches(players, school, q);
  const waiting = c.state === "with_office";
  return (
    <li data-testid="pupil-claim" data-claim={c.id} data-state={c.state}
      style={{ listStyle: "none", padding: "12px 14px", borderRadius: D.md, border: `1px solid ${D.border}`, background: D.surf2 + "66" }}>
      <div style={{ fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary, overflowWrap: "anywhere" }}>
        {c.name}{c.year ? <span style={{ fontWeight: 400, color: D.textSecondary }}> · {c.year}</span> : null}
      </div>
      {/* db/264: his parent started it on his phone, for this one boy, so there is no address and nobody to look for. */}
      {c.phone ? <div style={sub()}><span data-testid="pupil-claim-address" style={{ color: D.textPrimary }}>{PHONE_ACCOUNT}</span>{c.phone.parent ? <span data-testid="pupil-claim-parent">{` · started by ${c.phone.parent}`}</span> : null}</div>
        : c.address === PHONE_ACCOUNT ? <div style={sub()}><span data-testid="pupil-claim-address" style={{ color: D.textPrimary }}>{PHONE_ACCOUNT}</span> · from his side&apos;s poster</div>
        : <div style={sub()}>Signed in with Google as <span data-testid="pupil-claim-address" style={{ color: D.textPrimary, overflowWrap: "anywhere" }}>{c.address ?? "(not shown)"}</span></div>}
      <div style={sub()}><span data-testid="pupil-claim-state">{OFFICE_STATE_WORDS[c.state] ?? c.state}</span>
        {c.playerName ? <> · on your list as <span data-testid="pupil-claim-player" style={{ color: D.textPrimary }}>{c.playerName}</span></> : null}
        {c.knownBy ? <> · by {c.knownBy}</> : null}</div>
      {c.keepUntil && <div style={sub()} data-testid="pupil-claim-keep">Kept until {dayWords(c.keepUntil)}</div>}
      {waiting && (
        <div style={{ display: "grid", gap: "8px", marginTop: "10px" }}>
          {c.phone?.playerId ? <div data-testid="pupil-claim-his" style={{ ...sub(), fontWeight: 700, color: D.textPrimary }}>{`On your list: ${c.phone.playerName}${c.phone.team && !String(c.phone.playerName).includes(c.phone.team) ? ` (${c.phone.team})` : ""}`}</div> : <>
          <label htmlFor={searchId} style={{ ...sub(), fontWeight: 700, color: D.textPrimary }}>Find him on your list</label>
          <input id={searchId} value={q} onChange={(e) => { setQ(e.target.value); setPick(""); }} autoComplete="off" data-testid="pupil-claim-search"
            style={{ minHeight: "44px", padding: "10px 12px", borderRadius: D.md, border: `1px solid ${D.border}`, background: D.surf1, color: D.textPrimary, fontFamily: D.body, fontSize:T.role.control.fontSize, boxSizing: "border-box" }}/>
          <label htmlFor={pickId} style={{ ...sub(), fontWeight: 700, color: D.textPrimary }}>His place on the list</label>
          <select id={pickId} value={pick} onChange={(e) => setPick(e.target.value)} data-testid="pupil-claim-pick"
            style={{ minHeight: "44px", padding: "10px 12px", borderRadius: D.md, border: `1px solid ${D.border}`, background: D.surf1, color: D.textPrimary, fontFamily: D.body, fontSize:T.role.control.fontSize, boxSizing: "border-box" }}>
            <option value="">Choose…</option>
            {matches.map((p) => <option key={p.id} value={p.id}>{p.name}{p.team ? ` (${p.team})` : ""}</option>)}
          </select></>}
          {!here && <TwoWords value={two} onChange={setTwo} disabled={busy} testid="pupil-claim-words"/>}
          <label style={{ ...sub(), display: "flex", alignItems: "center", gap: "10px", minHeight: "44px", color: D.textPrimary, fontWeight: 600 }}>
            <input type="checkbox" checked={here} onChange={(e) => setHere(e.target.checked)} data-testid="pupil-claim-here" style={{ width: "22px", height: "22px", flex: "none", accentColor: T.brand.accentText }}/>
            He is here with me. The record keeps that you said so.
          </label>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <Act disabled={busy || !pick || !(here || bothWords(two))} onClick={() => { onRecognise(pick, here ? null : bothWords(two)); setTwo(""); }} data-testid="pupil-claim-recognise" aria-label={`Recognise ${c.name}`}>{busy ? "Working…" : "Recognise him"}</Act>
            {!declining && <Act quiet disabled={busy} onClick={() => setDeclining(true)} data-testid="pupil-claim-decline" aria-label={`Decline ${c.name}'s claim`}>Decline</Act>}
          </div>
        </div>
      )}
      {(waiting || ["recognised", "words_out"].includes(c.state)) && declining && (
        <div role="group" aria-label="Decline this claim" data-testid="pupil-claim-decline-ask" style={{ marginTop: "10px" }}>
          <div style={{ ...sub(), color: D.textPrimary, marginBottom: "8px" }}>Decline this claim? The school's safeguarding officers are told that a pupil claim was declined, without his name or address.</div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <Act disabled={busy} onClick={onDecline} data-testid="pupil-claim-decline-confirm">{busy ? "Working…" : "Decline it"}</Act>
            <Act quiet disabled={busy} onClick={() => setDeclining(false)}>Keep it</Act>
          </div>
        </div>
      )}
      {c.state === "yes_waits" && !declining && !notHim && onOpen && (
        <div style={{ marginTop: "10px" }}><Act disabled={busy} onClick={onOpen} data-testid="pupil-claim-open">{busy ? "Working…" : OPEN_WAITING.button}</Act></div>
      )}
      {["recognised", "words_out"].includes(c.state) && !declining && !notHim && (
        <div style={{ marginTop: "10px", display: "flex", gap: "8px", flexWrap: "wrap" }}>{c.state === "words_out" && onNewWords && <Act disabled={busy} onClick={onNewWords} data-testid="pupil-claim-new-words">{busy ? "Working…" : NEW_WORDS.button}</Act>}<Act quiet disabled={busy} onClick={() => setDeclining(true)} data-testid="pupil-claim-decline">Decline after all</Act></div>
      )}
      {matched && !declining && !notHim && onNotHim && (
        <div style={{ marginTop: "10px" }}><Act quiet disabled={busy} onClick={() => setNotHim(true)} data-testid="pupil-claim-not-him">{NOT_HIM.button}</Act></div>
      )}
      {matched && notHim && (
        <div role="group" aria-label={NOT_HIM.button} data-testid="pupil-claim-not-him-ask" style={{ marginTop: "10px" }}>
          <div style={{ ...sub(), color: D.textPrimary, marginBottom: "8px" }}>{NOT_HIM.ask}</div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <Act disabled={busy} onClick={onNotHim} data-testid="pupil-claim-not-him-confirm">{busy ? "Working…" : NOT_HIM.confirm}</Act>
            <Act quiet disabled={busy} onClick={() => setNotHim(false)}>Keep it</Act>
          </div>
        </div>
      )}
    </li>
  );
}

/** One school's list. */
function SchoolClaims({ school, players }) {
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null));
  const [step, setStep] = useState(/** @type {import("../lib/secondStep.js").SecondStep | null} */ (null));
  const [nonce, setNonce] = useState(0);
  const [busy, setBusy] = useState(/** @type {string | null} */ (null));
  const [note, setNote] = useState(/** @type {{ tone: "ok" | "error", text: string } | null} */ (null));
  useEffect(() => {
    let off = false;
    api(`/api/pupil-claims?schoolId=${encodeURIComponent(school.id)}`)
      .then((r) => { if (!off) { setRows(r?.rows ?? []); setStep(isCovered(r) ? stepOf(r) : null); } })
      .catch((e) => { if (!off && stepNeeded(e)) { setRows([]); setStep(stepNeeded(e)); } else if (!off) { setRows([]); setNote({ tone: "error", text: officeWords(e) }); } });
    return () => { off = true; };
  }, [school.id, nonce]);
  const act = async (/** @type {any} */ c, /** @type {string} */ what, /** @type {any} */ body) => {
    setBusy(c.id); setNote(null);
    try {
      const r = await api(`/api/pupil-claims/${encodeURIComponent(c.id)}/${what}`, { method: "POST", body });
      const miss = officeMiss(r);
      if (miss) setNote({ tone: "error", text: miss });
      else setNote({ tone: "ok", text: what === "new-words" ? NEW_WORDS.done : what === "recognise" ? `Recognised ${c.name}. Nothing about him is opened by it.`
                              : what === "not-him" ? NOT_HIM.done : `Declined. The safeguarding officers have been told, without his name.` });
    } catch (e) { setNote({ tone: "error", text: officeWords(e) }); }
    setBusy(null); setNonce((n) => n + 1);
  };
  // db/176: a yes is in force and his account waits: the office's retry opens him as its own act.
  const open = async (/** @type {any} */ c) => {
    setBusy(c.id); setNote(null);
    try {
      const r = await api(`/api/players/${encodeURIComponent(c.playerId)}/own-signin/office`, { method: "POST", body: { retry: true } });
      const held = heldWords(r?.held, c.playerName ?? c.name);
      setNote(held ? { tone: "error", text: held } : { tone: "ok", text: OPEN_WAITING.done(c.playerName ?? c.name) });
    } catch (e) { setNote({ tone: "error", text: officeWords(e) }); }
    setBusy(null); setNonce((n) => n + 1);
  };
  const due = (rows ?? []).filter((r) => r.keepUntil && r.keepUntil < todayIso() && r.state !== "open").length;
  const clear = async () => {
    setBusy("clear"); setNote(null);
    try {
      const r = await api("/api/pupil-claims/clear", { method: "POST", body: { schoolId: school.id } });
      const n = Number(r?.removed ?? 0);
      setNote({ tone: "ok", text: n === 1 ? "Removed 1 account." : `Removed ${n} accounts.` });
    } catch (e) { setNote({ tone: "error", text: officeWords(e) }); }
    setBusy(null); setNonce((n) => n + 1);
  };
  const list = rows ?? [];
  const waiting = list.filter((r) => r.state === "with_office").length;
  return (
    <div data-testid="pupil-claims-school" data-school={school.id} style={{ marginTop: "10px" }}>
      {rows === null && <div style={sub()}>Reading the list…</div>}
      {step && <Covered step={step} compact onRetry={() => setNonce((n) => n + 1)} testId="pupil-claims-covered"/>}
      {rows !== null && !step && list.length === 0 && <div data-testid="pupil-claims-none" style={sub()}>No pupil has sent a claim.</div>}
      {list.length > 0 && (
        <>
          <div style={sub()} data-testid="pupil-claims-count">{waiting === 1 ? "1 pupil is waiting to be recognised." : `${waiting} pupils are waiting to be recognised.`}</div>
          <ul style={{ margin: "8px 0 0", padding: 0, display: "grid", gap: "8px" }}>
            {list.map((c) => (
              <PupilClaimRow key={c.id} c={c} players={players} school={school.id} busy={busy === c.id}
                onRecognise={(playerId, words) => act(c, "recognise", words ? { playerId, words } : { playerId, inPerson: true })} onNewWords={() => act(c, "new-words")} onDecline={() => act(c, "decline")}
                onNotHim={() => act(c, "not-him")} onOpen={() => open(c)}/>
            ))}
          </ul>
        </>
      )}
      {due > 0 && (
        <div style={{ marginTop: "10px" }}>
          <div style={sub()}>An account is kept 30 days from its last claim while a parent's or guardian's yes is sought. Removing it removes its sign-in and the schools it follows; it cannot be undone.</div>
          <Act disabled={busy === "clear"} onClick={clear} data-testid="pupil-claims-clear">{busy === "clear" ? "Removing…" : clearWords(due)}</Act>
        </div>
      )}
      {note && (
        <div role={note.tone === "error" ? "alert" : "status"} data-testid={note.tone === "error" ? "pupil-claims-error" : "pupil-claims-done"}
          style={{ ...sub(), marginTop: "10px", color: note.tone === "error" ? textOn(D.rose) : D.textPrimary }}>{note.text}</div>
      )}
    </div>
  );
}

/**
 * The panel: one list per school where this person answers pupil claims.
 * `players` is the office's roster read (Settings' own), for the picker.
 * @param {{ players: any[] }} p
 */
export function PupilClaimsPanel({ players }) {
  const schools = schoolsWhere("guardian.link.manage");
  if (schools.length === 0) return null;
  return (
    <section data-testid="pupil-claims" aria-labelledby="pupil-claims-h"
      style={{ marginBottom: "16px", padding: "16px", borderRadius: D.lg, border: `1px solid ${D.border}`, background: D.surf1 }}>
      <h2 id="pupil-claims-h" style={{ margin: 0, fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary }}>Pupil claims</h2>
      <div style={{ ...sub(), margin: "3px 0 6px", maxWidth: "62ch" }}>{OFFICE_INTRO}</div>
      {schools.map((s) => (
        <div key={s.id}>
          {schools.length > 1 && <div style={{ fontFamily: D.head, fontSize: "13px", fontWeight: 700, color: D.textPrimary, marginTop: "10px" }}>{s.name}</div>}
          <SchoolClaims school={s} players={players}/>
        </div>
      ))}
    </section>
  );
}
