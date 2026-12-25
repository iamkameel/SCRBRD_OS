/**
 * Parent links and the office (db/216).
 *
 *   LinkedByOffice   the mark on a boy, beside his family links in Edit
 *                    Profile: GET/POST /api/players/:id/parent-links-note|mark
 *   LinkNote         the same facts beside the boy picked on a parent's request
 *   WeekLinksPanel   the parent links nobody has read, by name, "I have read
 *                    these", and any week to look back on
 *
 * A reader the server does not answer sees nothing at all: no heading and no
 * refusal, so the screen says nothing about a mark she may not know of.
 * Floors: nothing under 12px, every control 44px, no motion.
 */
import { useCallback, useEffect, useState } from "react";
import { D, textOn } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { dayMonthYear } from "../lib/recognitionWords.js";
import { schoolsWhere } from "../lib/session.js";
import { MARK_WORDS, dayPlus, elsewhereWords, linkNoteWords, linkReadWords, linkRowWords, toSign, waitingWords, whichBoy } from "../lib/parentLinks.js";
import { stepNeeded, stepOf } from "../lib/secondStep.js";
import { Covered } from "../ui/covered.jsx";
import { DBtn, dHead, dNote } from "./publicname.jsx";

const strong = () => ({ ...dNote(), color: D.textPrimary });

/** @param {{ player: { id: string, name: string } }} p */
export function LinkedByOffice({ player }) {
  const [note, setNote] = useState(/** @type {any} */ (null));
  const [kept, setKept] = useState(/** @type {any} */ (null));
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(/** @type {null | { ok: boolean, text: string }} */ (null));
  const load = useCallback(() => api(`/api/players/${player.id}/parent-links-note`)
    .then((n) => { setNote(n); setKept(null); }, (e) => { setNote(null); setKept(stepNeeded(e)); }), [player.id]);
  useEffect(() => { setAsk(false); setSaid(null); load(); }, [load]);
  if (kept) return <Covered step={kept} compact onRetry={load} testId="office-only-covered"/>;
  if (!note) return null;
  const on = note.officeOnly, who = whichBoy(player.name, note.team, note.bornYear);
  const send = async () => {
    setBusy(true); setSaid(null);
    try {
      await api(`/api/players/${player.id}/parent-links-mark`, { method: "POST", body: { on: !on } });
      setSaid({ ok: true, text: on ? "Ended. His parents can be linked the usual ways again." : "Marked. The office links his parents from now on." });
      setAsk(false); await load();
    } catch (/** @type {any} */ e) {
      setSaid({ ok: false, text: e?.detail || "That was not saved. Nothing was changed." });
    } finally { setBusy(false); }
  };
  return (
    <div data-testid="office-only" data-on={on ? "yes" : "no"}>
      <p style={dHead()}>Parents linked by the office only</p>
      <p style={strong()} data-testid="office-only-state">
        {on ? `On since ${dayMonthYear(note.setOn)}${note.setBy ? `, set by ${note.setBy}` : ""}.` : "Off."}
      </p>
      <p style={dNote()}>{MARK_WORDS}</p>
      {!ask && <DBtn quiet onClick={() => { setAsk(true); setSaid(null); }} testid="office-only-ask">{on ? "End this" : "Link his parents by the office only"}</DBtn>}
      {ask && (
        <div role="group" aria-label={on ? "End office-only linking" : "Set office-only linking"}>
          <p style={strong()}>{on ? `End this for ${who}? A parent on the family list could then be linked at once.` : `Set this for ${who}? It starts now. Links he already has stay as they are.`}</p>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <DBtn onClick={send} disabled={busy} testid="office-only-yes">{busy ? "Saving…" : on ? "Yes, end it" : "Yes, set it"}</DBtn>
            <DBtn quiet onClick={() => setAsk(false)} disabled={busy} testid="office-only-no">Cancel</DBtn>
          </div>
        </div>
      )}
      {said && <p role={said.ok ? "status" : "alert"} style={said.ok ? strong() : dNote(true)} data-testid="office-only-said">{said.text}</p>}
    </div>
  );
}

/** Beside the boy picked on a parent's request. @param {{ playerId: string }} p */
export function LinkNote({ playerId }) {
  const [note, setNote] = useState(/** @type {any} */ (null));
  useEffect(() => {
    let gone = false;
    setNote(null);
    api(`/api/players/${playerId}/parent-links-note`).then((n) => { if (!gone) setNote(n); }, () => {});
    return () => { gone = true; };
  }, [playerId]);
  const words = linkNoteWords(note?.officeOnly, note?.endedOn);
  return words ? <p role="status" data-testid="link-note" style={{ ...strong(), width: "100%", margin: 0 }}>{words}</p> : null;
}

/** The links, a card each; `said`: whether each has been read, where the list holds both. @param {{ rows: any[], testid?: string, said?: boolean }} p */
function LinkRows({ rows, testid = "week-link", said = false }) {
  return (
    <ul style={{ listStyle: "none", padding: 0, margin: "10px 0 0", display: "grid", gap: "8px" }}>
      {rows.map((r) => (
        <li key={`${r.what}-${r.id}`} data-testid={testid} data-what={r.what} data-read={r.readBy ? "yes" : "no"}
          style={{ padding: "10px 12px", borderRadius: D.md, border: `1px solid ${D.border}`, background: D.surf2, overflowWrap: "anywhere" }}>
          <p style={{ ...strong(), fontSize: "14px", fontWeight: 600, margin: 0 }}>{r.player || "A boy who has moved school"}{r.team ? ` · ${r.team}` : ""}</p>
          {!r.family && <p style={{ ...strong(), margin: "2px 0 0" }}>{r.parent || "An account"}{r.address ? ` · ${r.address}` : ""}</p>}
          <p style={{ ...dNote(), margin: "2px 0 0" }}>{linkRowWords(r)}</p>
          {(said || r.yours || r.family) && <p style={{ ...dNote(), margin: "2px 0 0" }} data-testid="week-link-read">{linkReadWords(r)}</p>}
        </li>
      ))}
    </ul>
  );
}

/** A read of one school's links: the answer, or what stands in its place. @param {string} path */
function useLinks(path) {
  const [got, setGot] = useState(/** @type {any} */ (null));
  const [failed, setFailed] = useState(/** @type {any} */ (null));
  const load = useCallback(() => api(path).then((w) => { setGot(w); setFailed(null); }, (e) => { setGot(null); setFailed(e); }), [path]);
  useEffect(() => { load(); }, [load]);
  const instead = failed && stepNeeded(failed) ? <Covered step={stepOf(failed)} compact onRetry={load} testId="week-links-covered"/>
    : failed ? (
      <div>
        <p role="alert" style={dNote(true)}>These links could not be read.</p>
        <DBtn quiet onClick={load}>Read them again</DBtn>
      </div>
    ) : !got ? <p role="status" style={dNote()}>Reading the links…</p> : null;
  return { got, load, instead };
}

/** Seven days, read or not, to look back on. @param {{ schoolId: string, today: string }} p */
function WeekBack({ schoolId, today }) {
  const [to, setTo] = useState(today);
  const { got: week, instead } = useLinks(`/api/parent-links/${schoolId}?to=${to}`);
  if (instead) return instead;
  return (
    <div data-testid="week-links-back">
      <p style={strong()} data-testid="week-links-dates">{dayMonthYear(week.from)} to {dayMonthYear(week.to)}</p>
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        <DBtn quiet onClick={() => setTo(dayPlus(week.to, -7))} testid="week-links-earlier">The week before</DBtn>
        {to !== today && <DBtn quiet onClick={() => setTo(today)} testid="week-links-now">The last seven days</DBtn>}
      </div>
      {week.rows.length === 0 && <p style={dNote()} data-testid="week-links-none">No parent was linked and no link ended in these seven days.</p>}
      <LinkRows rows={week.rows} testid="week-link-back" said/>
    </div>
  );
}

/** One school's links. @param {{ school: { id: string, name: string }, named: boolean }} p */
function SchoolLinks({ school, named }) {
  const { got, load, instead } = useLinks(`/api/parent-links/${school.id}`);
  const [busy, setBusy] = useState(false);
  const [back, setBack] = useState(false);
  const [said, setSaid] = useState(/** @type {null | { ok: boolean, text: string }} */ (null));
  if (instead) return instead;
  const sign = toSign(got.rows);
  const send = async () => {
    setBusy(true); setSaid(null);
    try {
      await api(`/api/parent-links/${school.id}/read`, { method: "POST", body: { made: sign.made, ended: sign.ended } });
      setSaid({ ok: true, text: `Recorded: you have read ${sign.count === 1 ? "one link" : `${sign.count} links`}, today.` });
      await load();
    } catch (/** @type {any} */ e) {
      setSaid({ ok: false, text: e?.detail || "That was not recorded. Try again." });
    } finally { setBusy(false); }
  };
  const elsewhere = elsewhereWords(got.elsewhere);
  return (
    <div data-testid="week-links-school">
      {named && <p style={dHead()}>{school.name}</p>}
      <p style={strong()} data-testid="week-links-count">{waitingWords(got.waiting, got.rows.length)}</p>
      {elsewhere && <p style={dNote()} data-testid="week-links-elsewhere">{elsewhere}</p>}
      <LinkRows rows={got.rows}/>
      {got.maySign && sign.count > 0 && (
        <>
          <p style={dNote()}>Read each one against the admissions register first. Your name and today&apos;s date are kept.</p>
          <DBtn onClick={send} disabled={busy} testid="week-links-sign">{busy ? "Recording…" : sign.count === 1 ? "I have read this one" : `I have read these ${sign.count}`}</DBtn>
        </>
      )}
      {!got.maySign && got.rows.length > 0 && <p style={dNote()} data-testid="week-links-office">The principal or the safeguarding officer reads these and signs.</p>}
      {said && <p role={said.ok ? "status" : "alert"} style={said.ok ? strong() : { ...dNote(true), color: textOn(D.rose) }} data-testid="week-links-said">{said.text}</p>}
      <div style={{ marginTop: "10px" }}>
        <DBtn quiet onClick={() => setBack((b) => !b)} testid="week-links-look">{back ? "Close the week" : "Look back at a week"}</DBtn>
      </div>
      {back && <WeekBack schoolId={school.id} today={got.today}/>}
    </div>
  );
}

/** The parent links to read, one list per school. @param {{ capability: string }} p */
export function WeekLinksPanel({ capability }) {
  const schools = schoolsWhere(capability);
  if (!schools.length) return null;
  return (
    <section data-testid="week-links" aria-labelledby="week-links-h"
      style={{ marginBottom: "16px", padding: "16px", borderRadius: D.lg, border: `1px solid ${D.border}`, background: D.surf1 }}>
      <h2 id="week-links-h" style={{ margin: 0, fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary }}>Parent links to read</h2>
      <p style={{ ...dNote(), maxWidth: "62ch" }}>Every parent linked to a boy, and every link ended, with who did it. Each stays here until somebody else has read it.</p>
      {schools.map((s) => <SchoolLinks key={s.id} school={s} named={schools.length > 1}/>)}
    </section>
  );
}
