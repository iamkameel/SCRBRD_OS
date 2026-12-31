import { Suspense, useEffect, useId, useRef, useState } from "react";
import { lazyAgain as lazy } from "../../lib/lazyAgain.jsx";
import { T } from "../../design/tokens.js";
import { useLive } from "../../lib/live.js";
import { api } from "../../lib/api.js";
import { profile } from "../../lib/session.js";
import { saClock } from "../../lib/saTime.js";
import { holdInView } from "../../lib/holdInView.js";
import { hurtNow, hurtRefusal, todayAt, whenWords } from "../../lib/hurt.js";
import { dropHurt, hurtKept, keepHurt, keepUndo, onHurtKept, sendHurtSoon, unrefuseHurt } from "../../lib/hurtKept.js";
import { heldWords, stepsNow } from "../../lib/firstAid.js";
import { AidTaps } from "../firstaid/AidTaps.jsx";
import { HurtSteps } from "../firstaid/HurtSteps.jsx";
import { HurtPast } from "../firstaid/HurtPast.jsx";

const ContactParentSheet = lazy(() => import("../ContactParentSheet.jsx").then((m) => ({ default: m.ContactParentSheet })));

/**
 * HURT, OFF THE FIELD (db/226; Kameel, 24 Dec 2026): the word of the side's coach, assistant
 * coach (db/235) or team manager from the match. Who, and
 * when; then "back on", or "that was a mistake". Never what is wrong with him: there is nowhere to write it.
 *
 * It is kept on the phone first and sent when there is signal (lib/hurtKept.js), and each line says which it is,
 * because until it has gone his parents have not been told and he must ring them.
 *
 * Where the school's first-aider page stands (db/239), a record that has gone has the first-aider's buttons under it, and
 * who tapped what; and whoever picks the side may take back the first-aider's word as well as his own, but not over
 * another adult's knock to the head, ambulance or hospital: then it says whom to ask. What has ended is under it.
 *
 * Its own chunk: loaded by the Coach tab on the day of the match.
 *
 * @param {{ match: any, role: string, squad: {playerId: string, name: string}[] | null, today: boolean, ask?: string | null, askAt?: number | null, onChanged?: () => void, adult?: boolean }} p
 *   `ask`: the boy a notice sent him here about, chosen for him; `askAt`: when the scorer retired him.
 *   `adult`: the adult off the field (db/254), who may not coach him: the same record and taps, and no number to ring.
 *   `squad`: our end of the sheet, the twelfth with them; null until it is read. `today`: may one still be recorded.
 */
export default function HurtOff({ match, role, squad: read0, today, ask = null, askAt = null, onChanged, adult = false }) {
  // The sheet as last read stands: with no signal a later read of it fails, and that is when he needs it.
  const sheet = useRef(read0);
  if (read0) sheet.current = read0;
  const squad = sheet.current ?? [];
  const who = profile()?.user?.id ?? "";
  const [kept, setKept] = useState(() => hurtKept(who));
  const [nonce, setNonce] = useState(0);
  const read = useLive("hurt_off", role, nonce, { matchId: match.id });
  const past = useLive("hurt_off_past", role, nonce, { matchId: match.id });
  const [form, setForm] = useState(false);
  const [boy, setBoy] = useState("");
  const [time, setTime] = useState("");
  const [bad, setBad] = useState("");
  const [sure, setSure] = useState(/** @type {string | null} */ (null));
  const [ringing, setRinging] = useState(/** @type {{id: string, name: string} | null} */ (null));
  const [said, setSaid] = useState("");
  const ids = { who: useId(), when: useId(), bad: useId() };
  const opener = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const first = useRef(/** @type {HTMLSelectElement | null} */ (null));
  const changed = useRef(onChanged);
  changed.current = onChanged;

  // Something kept has gone, or been refused: what the server holds is read again, and so is the side.
  // One dropped before it was ever tried asks for nothing: there may be no signal to ask with.
  const were = useRef(kept);
  useEffect(() => onHurtKept(() => {
    const now = hurtKept(who);
    if (were.current.some((e) => e.tried && !now.some((x) => x.key === e.key))) { setNonce((n) => n + 1); changed.current?.(); }
    were.current = now;
    setKept(now);
  }), [who]);
  useEffect(() => { sendHurtSoon(); }, []);
  useEffect(() => { if (form) first.current?.focus(); }, [form]);

  const rows = hurtNow(read.rows, kept, match.id);
  const nameOf = (/** @type {{playerId: string, name: string | null}} */ r) => r.name ?? squad.find((s) => s.playerId === r.playerId)?.name ?? "A boy on this side";
  const out = new Set(rows.filter((r) => !r.refused).map((r) => r.playerId));
  const choices = squad.filter((s) => !out.has(s.playerId));

  // Sent here about one boy: the form is open on him, once, when the sheet is read and nobody's word about him stands.
  const asked = useRef(false);
  const held = useRef(() => {});
  const box = useRef(/** @type {HTMLElement | null} */ (null));
  const him = !!ask && today && !read.loading && choices.some((c) => c.playerId === ask);
  useEffect(() => {
    if (!him || asked.current) return;
    asked.current = true;
    setBoy(/** @type {string} */ (ask)); setTime(saClock(askAt && askAt <= Date.now() ? askAt : Date.now()) ?? ""); setForm(true);
    // The rest of the tab is still arriving above it: the form is kept on the screen until he touches it.
    let letGo = () => {};
    const f = requestAnimationFrame(() => { if (box.current) letGo = holdInView(() => box.current, [box.current.parentElement ?? box.current]); });
    held.current = () => { cancelAnimationFrame(f); letGo(); };
  }, [him, ask, askAt]);
  useEffect(() => () => held.current(), []);

  const say = (/** @type {string} */ playerId, /** @type {"off" | "back_on" | "mistake"} */ word, at = Date.now()) => {
    keepHurt(who, { matchId: match.id, playerId, word }, at);
    setSure(null); setSaid("");
    sendHurtSoon();
  };
  const save = (/** @type {{ preventDefault: () => void }} */ e) => {
    e.preventDefault();
    const at = todayAt(time, Date.now());
    if (!boy) { setBad("Choose who it is."); first.current?.focus(); return; }
    if (at == null) { setBad("Give the time it happened today. It can't be later than now."); return; }
    say(boy, "off", at);
    setSaid(`${squad.find((s) => s.playerId === boy)?.name ?? "He"} is recorded as hurt, off the field.`);
    setForm(false); setBoy(""); setBad("");
    requestAnimationFrame(() => opener.current?.focus());
  };

  if (!today && !rows.length && !past.rows.length) return null;
  const p = { ...T.role.body, color: T.content.primary, margin: 0 };
  const quiet = { ...T.role.body, fontSize: "14px", color: T.content.secondary, margin: 0 };
  const btn = { minHeight: "44px", padding: `0 ${T.space.lg}`, background: "transparent", color: T.content.primary, border: `1px solid ${T.line.strong}`,
    borderRadius: T.radius.pill, cursor: "pointer", fontFamily: T.type.body, fontSize: "15px", fontWeight: 600 };
  const main = { ...btn, border: "none", background: T.light.action, color: T.light.actionInk };
  const field = { minHeight: "48px", fontFamily: T.type.body, fontSize: "16px", color: T.content.primary, background: T.surface.base, border: `1px solid ${T.line.strong}`,
    borderRadius: T.radius.md, padding: `0 ${T.space.md}`, width: "100%", boxSizing: /** @type {const} */ ("border-box") };
  const label = { display: "grid", gap: T.space.xs, fontFamily: T.type.body, fontSize: "14px", color: T.content.secondary };
  const row = { display: "flex", gap: T.space.sm, flexWrap: /** @type {const} */ ("wrap") };

  return (
    <section ref={box} data-testid="hurt-off" aria-labelledby={`${ids.who}-h`} style={{ scrollMarginTop: "64px", display: "grid", gap: T.space.md, background: T.surface.raised, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.lg, padding: T.space.lg }}>
      <h2 id={`${ids.who}-h`} style={{ ...T.role.label, color: T.content.secondary, margin: 0 }}>Hurt, off the field</h2>
      {!adult && <AidHere matchId={match.id}/>}
      <p role="status" data-testid="hurt-said" style={{ ...p, display: said ? "block" : "none" }}>{said}</p>
      {read.error && !read.loading && <p style={quiet}>Couldn&apos;t read what is already recorded. You can still record one.</p>}

      {rows.length > 0 && (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: T.space.md }}>
          {rows.map((r) => {
            const name = nameOf(r);
            if (r.refused) {
              const e = r.refused;
              return (
                <li key={e.key} data-testid={`hurt-${r.playerId}`} role="alert" style={{ display: "grid", gap: T.space.sm }}>
                  <span style={{ ...p, fontWeight: 600 }}>{name}</span>
                  <span style={{ ...p, color: T.semantic.criticalText }}>Not recorded. {hurtRefusal(e.refused)}</span>
                  <div style={row}>
                    <button type="button" className="os-state" style={btn} data-testid="hurt-retry" onClick={() => { unrefuseHurt(who, e.key); sendHurtSoon(); }}>Try again</button>
                    <button type="button" className="os-state" style={btn} data-testid="hurt-drop" onClick={() => dropHurt(who, e.key)}>Leave it</button>
                  </div>
                </li>
              );
            }
            const nobody = r.row && !r.row.medicalHere;
            const aid = today && !!r.row?.sentence;
            // Somebody else's word, by whoever picks the side: where the page stands, or a first-aider wrote it. Off, nothing here changes.
            const theirs = !!r.row && !r.row.mayTakeBack && r.row.steps.some((/** @type {any} */ s) => s.id === r.row.id && s.mayUndo && (aid || s.firstAider));
            const held = !!r.row?.held;
            const mayUndo = r.row ? !held && (r.row.mayTakeBack || theirs) : true;
            return (
              <li key={r.playerId} data-testid={`hurt-${r.playerId}`} data-state={r.backAt ? "back" : "off"} data-sent={!r.waiting} style={{ display: "grid", gap: T.space.sm }}>
                <span style={{ ...p, fontWeight: 600, overflowWrap: "anywhere" }}>{name}</span>
                <span data-testid="hurt-when" style={p}>{whenWords(r)}.</span>
                {r.waiting
                  ? <span role="status" data-testid="hurt-kept" style={{ ...p, fontWeight: 600 }}>Kept on this phone. It goes when there&apos;s signal. His parents haven&apos;t been told yet, so ring them if you can.</span>
                  : (
                    <>
                      <span data-testid="hurt-told" style={r.row?.parentsTold ? p : { ...p, fontWeight: 600 }}>{r.row?.parentsTold ? "His parents have a message." : "Nobody at home has been told: no parent of his is linked on SCRBRD. Ring home."}</span>
                      <span data-testid="hurt-next" style={quiet}>{nobody
                        ? `Your school has no medical staff on SCRBRD, so ring his parents${r.row.parentsTold ? " too" : ""}. ${r.row.closes ? `${r.row.closes} closes this` : "The director of sport or the principal closes this"} once they've been spoken to. Until then he can't be picked.`
                        : "The school's medical staff have him on their list. Until they've looked, he can't be picked."}</span>
                    </>
                  )}
                {adult && r.row && (nobody || !r.row.parentsTold) && <p data-testid="hurt-ask-coach" style={{ ...p, fontWeight: 600 }}>His coach or the school&apos;s office has his parents&apos; number.</p>}
                {r.row && <HurtSteps steps={r.row.steps}/>}
                {aid && <AidTaps who={who} matchId={match.id} boy={{ playerId: r.playerId, name }} steps={stepsNow(r.row.steps, kept, match.id, r.playerId)} sentence={r.row.sentence} kept={kept} onOffAndOn={(w) => say(r.playerId, w)}/>}
                {today && held && <p data-testid="hurt-held" style={p}>{heldWords(r.row.steps)}</p>}
                <div style={row}>
                  {!adult && !r.waiting && r.row && (nobody || !r.row.parentsTold) && <button type="button" className="os-state" style={main} data-testid="hurt-ring" onClick={() => setRinging({ id: r.playerId, name })}>Ring his parents</button>}
                  {today && !aid && (r.backAt
                    ? <button type="button" className="os-state" style={btn} data-testid="hurt-off-again" onClick={() => say(r.playerId, "off")}>Off again</button>
                    : <button type="button" className="os-state" style={btn} data-testid="hurt-back-on" onClick={() => say(r.playerId, "back_on")}>He&apos;s back on</button>)}
                  {today && mayUndo && sure !== r.playerId && <button type="button" className="os-state" style={btn} data-testid="hurt-mistake" onClick={() => setSure(r.playerId)}>That was a mistake</button>}
                </div>
                {sure === r.playerId && (
                  <div style={{ display: "grid", gap: T.space.sm }}>
                    <p style={p}>{r.waiting && !r.tried && !r.row ? "Take it back? Nothing has been sent." : r.row && !r.row.parentsTold ? "Take it back?" : `Take it back? His parents will be told that ${name} wasn't hurt.`}</p>
                    <div style={row}>
                      <button type="button" className="os-state" style={main} data-testid="hurt-mistake-yes" onClick={() => { if (theirs) { keepUndo(who, { matchId: match.id, playerId: r.playerId, step: r.row.id }, Date.now()); setSure(null); sendHurtSoon(); } else say(r.playerId, "mistake"); requestAnimationFrame(() => opener.current?.focus()); }}>He wasn&apos;t hurt</button>
                      <button type="button" className="os-state" style={btn} onClick={() => setSure(null)}>Keep it</button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <HurtPast rows={past.rows} names/>
      {today && !form && (squad.length
        ? <div style={rows.length ? { borderTop: `1px solid ${T.line.subtle}`, paddingTop: T.space.md } : undefined}><button type="button" ref={opener} className="os-state" style={btn} data-testid="hurt-open" onClick={() => { setSaid(""); setTime(saClock(Date.now()) ?? ""); setForm(true); }}>{rows.length ? "Another boy is hurt" : "A boy is hurt"}</button></div>
        : <p style={quiet}>{sheet.current ? "Publish the team sheet first, and you can record it here if one of them is hurt." : "Reading the team sheet…"}</p>)}
      {form && (
        <form onSubmit={save} noValidate data-testid="hurt-form" style={{ display: "grid", gap: T.space.md }}>
          <label htmlFor={ids.who} style={label}>Who is hurt
            <select id={ids.who} ref={first} value={boy} onChange={(e) => { setBoy(e.target.value); setBad(""); }} data-testid="hurt-who" aria-describedby={bad ? ids.bad : undefined} style={field}>
              <option value="">Choose…</option>
              {choices.map((c) => <option key={c.playerId} value={c.playerId}>{c.name}</option>)}
            </select>
          </label>
          <label htmlFor={ids.when} style={label}>When he came off
            <input id={ids.when} type="time" value={time} onChange={(e) => { setTime(e.target.value); setBad(""); }} data-testid="hurt-time" aria-describedby={bad ? ids.bad : undefined} style={field}/>
          </label>
          <p style={quiet}>His parents and your school&apos;s medical staff are told as soon as it&apos;s sent. Don&apos;t wait for this to ring for help.</p>
          {bad && <p id={ids.bad} role="alert" data-testid="hurt-bad" style={{ ...p, color: T.semantic.criticalText }}>{bad}</p>}
          <div style={row}>
            <button type="submit" className="os-state" style={main} data-testid="hurt-save">He&apos;s off the field</button>
            <button type="button" className="os-state" style={btn} onClick={() => { setForm(false); setBad(""); requestAnimationFrame(() => opener.current?.focus()); }}>Cancel</button>
          </div>
        </form>
      )}
      {ringing && <Suspense fallback={null}><ContactParentSheet matchId={match.id} boys={[ringing]} hurt onClose={() => setRinging(null)}/></Suspense>}
    </section>
  );
}

/** Who the school's first-aider is at this match (db/254): the name, and nothing at all where there is none. @param {{ matchId: string }} props */
function AidHere({ matchId }) {
  const [rows, setRows] = useState(/** @type {any[]} */ ([]));
  useEffect(() => {
    let off = false;
    api(`/api/matches/${matchId}/first-aider-here`).then((r) => { if (!off) setRows(r?.rows ?? []); }).catch(() => { /* no signal: the coach records it either way */ });
    return () => { off = true; };
  }, [matchId]);
  if (!rows.length) return null;
  return <p data-testid="first-aider-here" style={{ ...T.role.body, color: T.content.primary, margin: 0, overflowWrap: "anywhere" }}>
    First-aider{rows.length > 1 ? "s" : ""}: <strong>{rows.map((r) => `${r.name}${r.wholeDay ? ", for all the school's matches that day" : ""}${r.adult ? `, a pupil, with ${r.adult}` : ""}`).join("; ")}</strong></p>;
}
