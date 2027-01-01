import { useCallback, useEffect, useRef, useState } from "react";
import { T } from "../../design/tokens.js";
import { api } from "../../lib/api.js";
import { profile } from "../../lib/session.js";
import { saClock } from "../../lib/saTime.js";
import { dropSheet, dropUnless, hourWords, hurtOnSheet, keepSheet, keptSheet, notSaved, sweepSheets, unsentCount } from "../../lib/firstAid.js";
import { hurtKept, keepHurt, keepUndo, onHurtKept, sendHurtSoon } from "../../lib/hurtKept.js";
import { AidTaps } from "./AidTaps.jsx";
import { FullPage, bigBtn, mainBtn } from "./FullPage.jsx";
import { AdultDoor, FamilyAid, SideAdults } from "./OffTheField.jsx";
import { NotSaved } from "./NotSaved.jsx";

/**
 * THE FIRST-AIDER, FOR ONE MATCH (db/239; docs/design/FIRST_AIDER.md, slice 1).
 *
 * FirstAidDoor is what he finds when he signs in, above whatever else his account shows, or on the page of an account
 * that belongs to no school: the match, its hours, and one button. Nothing is drawn for anybody who is down for none.
 * FirstAidScreen is the one screen he gets: the names on both sheets, and what happened to a boy who is down.
 *
 * It works with no signal: every tap is kept on the phone with its time and sent when there is one (lib/hurtKept.js), and
 * the sheet as last read is kept until his hours end, he is taken off or he signs out. A tap the server refuses is put
 * before him, wherever he is, until he deals with it (NotSaved.jsx). The server decides every time whether he is the first-aider now.
 */

const p = () => ({ ...T.role.body, color: T.content.primary, margin: 0 });
const quiet = () => ({ ...T.role.body, fontSize: "15px", color: T.content.secondary, margin: 0 });
const big = bigBtn, main = mainBtn;
const h2 = () => ({ ...T.role.label, fontSize: "14px", color: T.content.secondary, margin: 0 });

const ENDED = "Your first-aid duty for this match has ended. Thank you. Anything not yet sent will still be sent, if this phone has signal within a day.";
const NOT_NOW = "You aren't down as first-aider for this match now. If a boy is hurt, tell his coach.";
const ALONE = "No adult is down to be with you now, so you can't be the first-aider. The school has been told. If a boy is hurt, tell his coach.";
const hurtWords = (/** @type {string | null | undefined} */ adult) => `You are hurt, so ${adult ?? "the adult with you"} sees to everything until you are back on. Rest.`;
const CERT = "The school has no first-aid certificate of yours on record that covers this match, so you can't be its first-aider. The school has been told. If a boy is hurt, tell his coach.";

/**
 * With it, from the same read (db/254): what he is the adult off the field for, the sides he is asked about, and his own
 * child who is a first-aider (OffTheField.jsx).
 * @param {{ page?: boolean, role?: string }} props  `page`: with a page's own margins, on a home that draws its own under it.
 */
export function FirstAidDoor({ page = false, role = "" }) {
  const who = profile()?.user?.id ?? "";
  const [rows, setRows] = useState(/** @type {any[]} */ ([]));
  const [also, setAlso] = useState(/** @type {{ adult: any[], sides: any[], family: any[] }} */ ({ adult: [], sides: [], family: [] }));
  const [open, setOpen] = useState(/** @type {string | null} */ (null));
  const load = useCallback(() => api("/api/first-aid/mine").then((r) => {
    const now = /** @type {any[]} */ (r?.rows ?? []);
    dropUnless(who, now.filter((x) => x.state === "open").map((x) => x.matchId));      // taken off: the names go, though he can't open it
    setRows(now); setAlso({ adult: r?.adult ?? [], sides: r?.sides ?? [], family: r?.family ?? [] });
  }).catch(() => { /* no signal: what was read stands */ }), [who]);
  const [kept, setKept] = useState(() => hurtKept(who));
  useEffect(() => { setKept(hurtKept(who)); return onHurtKept(() => setKept(hurtKept(who))); }, [who]);
  // What waits goes from here too: his screen may be shut, and no longer open.
  useEffect(() => { void sendHurtSoon(); }, []);
  useEffect(() => { sweepSheets(); void load(); }, [load]);
  // Its hours open and end while he looks at it.
  useEffect(() => {
    if (!(rows.length || also.adult.length) || open) return undefined;
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [rows.length, also.adult.length, open, load]);
  const lost = notSaved(kept).length > 0;
  const others = also.adult.length + also.sides.length + also.family.length > 0;
  if (!rows.length && !lost && !others) return null;
  const duty = rows.find((r) => r.matchId === open);
  const alone = rows.filter((r) => !r.dayId);
  const days = [...new Set(rows.map((r) => r.dayId).filter(Boolean))].map((d) => rows.filter((r) => r.dayId === d));
  const door = (rows.length > 0 || lost) && (
    <section aria-labelledby="first-aid-h" data-testid="first-aid-door" style={{ display: "grid", gap: T.space.md, marginBottom: T.space.lg, padding: T.space.lg, background: T.surface.raised, border: `2px solid ${T.line.strong}`, borderRadius: T.radius.lg }}>
      <h2 id="first-aid-h" style={{ fontFamily: T.type.body, fontSize: "20px", fontWeight: 700, color: T.content.primary, margin: 0 }}>{rows.some((r) => r.state === "open" || r.state === "before") ? "You are the first-aider" : "First aid"}</h2>
      {!duty && <NotSaved who={who} kept={kept}/>}
      {alone.map((r) => (
        <div key={r.id} data-testid="first-aid-duty" data-state={r.state} style={{ display: "grid", gap: T.space.sm }}>
          <p style={{ ...p(), fontWeight: 700, overflowWrap: "anywhere" }}>{r.sides}</p>
          {r.state === "ended" ? <p style={p()}>{ENDED}</p>
            : r.state === "certificate" ? <p style={p()}>{CERT}</p>
              : r.state === "alone" ? <p style={p()}>{ALONE}</p> : r.state === "hurt" ? <p style={p()}>{hurtWords(r.adult)}</p> : r.state === "off" ? <p style={p()}>{NOT_NOW}</p>
                : <p style={p()}>{hourWords(r.startsAt)}{r.ground ? `, ${r.ground}` : ""}. Your screen {r.state === "open" ? `is open until ${saClock(r.closesAt)}, and longer while the match is being scored` : `opens at ${hourWords(r.opensAt)}. Use the phone you will carry`}.</p>}
          {(r.state === "open" || r.state === "before") && <WithYou r={r}/>}
          {(r.state === "open" || r.state === "certificate") && <button type="button" className="os-state" style={main()} data-testid="first-aid-open" onClick={() => setOpen(r.matchId)}>Open the first-aid screen</button>}
          {r.state === "before" && <Leaving lineId={r.id} onLeft={load} words="I can't do it"/>}
        </div>
      ))}
      {days.map((d) => <Day key={d[0].dayId} rows={d} onOpen={setOpen} onLeft={load}/>)}
      {duty && <FirstAidScreen who={who} duty={duty} onClose={() => { setOpen(null); void load(); }}/>}
    </section>
  );
  const all = <>{door}<AdultDoor rows={also.adult} role={role} onChanged={load}/><SideAdults rows={also.sides} onChanged={load}/><FamilyAid rows={also.family} onChanged={load}/></>;
  return page ? <div className="os-page">{all}</div> : all;
}

/**
 * The school's whole match day (db/254): its matches, each with its field, the one in play nearest now first. A tap is
 * recorded at the match it was opened from.
 * @param {{ rows: any[], onOpen: (matchId: string) => void, onLeft: () => void }} props
 */
function Day({ rows, onOpen, onLeft }) {
  const near = (/** @type {any} */ r) => (r.playing ? 0 : 864e5) + Math.abs(Date.parse(r.startsAt) - Date.now());
  const list = [...rows].sort((a, b) => near(a) - near(b));
  const on = rows.find((r) => r.state === "open"), next = rows.find((r) => r.state === "before"), told = on ?? next ?? rows[0];
  return (
    <div data-testid="first-aid-day" data-state={told.state} style={{ display: "grid", gap: T.space.sm }}>
      <p style={{ ...p(), fontWeight: 700 }}>Every match of the school&apos;s on {new Date(told.startsAt).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Johannesburg" })}</p>
      <p style={p()}>{on ? `Open the match the boy is playing in. Your screen is open until ${saClock(on.closesAt)}, and longer while a match is being scored.`
        : next ? `Your screen opens at ${hourWords(next.opensAt)}. Use the phone you will carry.` : told.state === "certificate" ? CERT : told.state === "alone" ? ALONE : told.state === "hurt" ? hurtWords(told.adult) : told.state === "ended" ? ENDED.replace("this match", "the day") : NOT_NOW}</p>
      {(on || next) && <WithYou r={on ?? next}/>}
      {list.map((r) => {
        const line = <><span style={{ display: "block" }}>{r.sides}</span><span style={{ display: "block", fontSize: "15px", fontWeight: 600, color: T.content.secondary }}>{[r.playing ? "In play" : hourWords(r.startsAt), r.ground ?? "ground to be confirmed"].join(" · ")}</span></>;
        return r.state === "open"
          ? <button key={r.id} type="button" className="os-state" style={{ ...big(), overflowWrap: "anywhere", ...(r.playing ? { borderColor: T.content.primary } : {}) }} data-testid="first-aid-day-match" data-playing={r.playing} onClick={() => onOpen(r.matchId)}>{line}</button>
          : <div key={r.id} data-testid="first-aid-day-match" data-state={r.state} style={{ ...big(), border: `1px solid ${T.line.subtle}`, cursor: "default", overflowWrap: "anywhere" }}>{line}{["off", "alone"].includes(r.state) && on && <span style={{ display: "block", fontSize: "15px", fontWeight: 600 }}>Not yours at this match. If a boy is hurt, tell his coach.</span>}</div>;
      })}
      {!on && next && <Leaving lineId={next.id} onLeft={onLeft} words="I can't do it"/>}
    </div>
  );
}

/** A pupil is never the first-aider alone (db/254): who is with him, by name. @param {{ r: any }} props */
function WithYou({ r }) {
  return r.pupil && r.adult ? <p data-testid="first-aid-with" style={{ ...p(), fontWeight: 600 }}>{r.adult} is with you, off the field, and has the phone while you play.</p> : null;
}

/** "I'm leaving": asked once, and the keeper and the coach are told. @param {{ lineId: string, onLeft: () => void, words?: string }} props */
function Leaving({ lineId, onLeft, words = "I'm leaving" }) {
  const [sure, setSure] = useState(false);
  const [bad, setBad] = useState("");
  const go = () => api(`/api/first-aiders/${lineId}/take-off`, { method: "POST", body: {} }).then(onLeft).catch(() => { setBad("That didn't go. Tell the coach yourself, and try again when there's signal."); });
  if (!sure) return <button type="button" className="os-state" style={big()} data-testid="first-aid-leave" onClick={() => setSure(true)}>{words}</button>;
  return (
    <div role="group" aria-label={words} style={{ display: "grid", gap: T.space.sm }}>
      <p style={p()}>The school and the coach will be told there is no first-aider now. You can&apos;t come back to this screen unless the school puts you on again.</p>
      {bad && <p role="alert" style={{ ...p(), color: T.semantic.criticalText }}>{bad}</p>}
      <button type="button" className="os-state" style={main()} data-testid="first-aid-leave-yes" onClick={go}>Yes, tell them</button>
      <button type="button" className="os-state" style={{ ...big(), textAlign: "center" }} onClick={() => setSure(false)}>Stay</button>
    </div>
  );
}

/** @param {{ who: string, duty: any, onClose: () => void }} props */
function FirstAidScreen({ who, duty, onClose }) {
  const matchId = duty.matchId;
  const [sheet, setSheet] = useState(/** @type {any} */ (() => keptSheet(who, matchId)));
  const [shut, setShut] = useState("");
  const [lost, setLost] = useState(false);
  const [kept, setKept] = useState(() => hurtKept(who));
  const [boy, setBoy] = useState(/** @type {{ id: string, mine: boolean } | null} */ (null));
  // Whose tap it was, for one that was refused: this page alone holds it, never the phone.
  const known = useRef(/** @type {Map<string, { name: string, coach: string | null }>} */ (new Map()));
  const closes = useRef(duty.closesAt);
  if (sheet?.closesAt) closes.current = sheet.closesAt;
  for (const s of sheet?.sides ?? []) if (s.mine) for (const b of s.boys) known.current.set(b.id, { name: b.name, coach: s.coach });

  const load = useCallback(() => api(`/api/matches/${matchId}/first-aid`)
    .then((s) => { setLost(false); setShut(""); setSheet(s); if (s.understood && profile()?.user?.id === who) keepSheet(who, matchId, s); })   // not once he has signed out: it may come back after
    .catch((/** @type {any} */ e) => {
      if (e?.status !== 403) { setLost(true); return; }
      // Not the first-aider now, whatever the reason: the names go from the phone.
      dropSheet(who); setSheet(null); setBoy(null);
      setShut(Date.parse(closes.current) <= Date.now() ? ENDED : duty.state === "certificate" ? CERT : NOT_NOW);
      // Why, where there is a reason of its own: he is hurt himself, or nobody is with him.
      void api("/api/first-aid/mine").then((r) => { const now = r?.rows?.find((/** @type {any} */ x) => x.matchId === matchId); if (now?.state === "hurt") setShut(hurtWords(now.adult)); else if (now?.state === "alone") setShut(ALONE); }).catch(() => { /* what it says already stands */ });
    }), [who, matchId, duty.state]);

  useEffect(() => { void load(); void sendHurtSoon(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  // What waited has gone, or been refused: what the server holds is read again.
  // One that has gone stays on the screen until that is read: for that moment a knock to the head must still be there
  // to ask "He went back on?" of.
  const were = useRef(kept);
  const landed = useRef(/** @type {any[]} */ ([]));
  useEffect(() => onHurtKept(() => {
    const now = hurtKept(who);
    const gone = were.current.filter((e) => e.tried && !now.some((x) => x.key === e.key));
    const read = gone.length > 0 || were.current.some((e) => e.tried && now.some((x) => x.key === e.key && x.refused));
    were.current = now;
    landed.current = [...landed.current, ...gone]; setKept([...landed.current, ...now]);
    if (read) void load().finally(() => { landed.current = landed.current.filter((e) => !gone.includes(e)); setKept([...landed.current, ...hurtKept(who)]); });
  }), [who, load]);
  // His hours end with the phone in his hand and no signal to say so.
  useEffect(() => {
    const at = Date.parse(sheet?.closesAt ?? duty.closesAt) - Date.now();
    const t = setTimeout(() => { dropSheet(who); setSheet(null); setBoy(null); setShut(ENDED); }, Math.min(Math.max(at, 0), 2 ** 31 - 1));
    return () => clearTimeout(t);
  }, [who, sheet?.closesAt, duty.closesAt]);
  const understand = () => api(`/api/first-aiders/${sheet.lineId}/understood`, { method: "POST", body: {} }).then(load).catch(() => setLost(true));
  const hurt = sheet?.understood ? hurtOnSheet(sheet, kept, matchId) : [];
  const waiting = unsentCount(kept, matchId), refused = notSaved(kept).length;
  const side = boy && sheet?.sides?.find((/** @type {any} */ s) => s.boys.some((/** @type {any} */ b) => b.id === boy.id));
  const his = side?.boys.find((/** @type {any} */ b) => b.id === boy?.id);
  const down = boy && hurt.find((x) => x.playerId === boy.id);
  const off = down?.steps.findLast((s) => s.kind === "off");
  const head = { fontFamily: T.type.body, fontSize: "22px", fontWeight: 700, color: T.content.primary, margin: 0, outline: "none", overflowWrap: /** @type {const} */ ("anywhere") };

  return (
    <FullPage titleId="fa-title" testid="first-aid-screen" view={`${boy?.id ?? ""} ${!!sheet} ${shut}`} deep={boy ? 2 : 1} back={boy ? "‹ Both teams" : "‹ Close"} backId="first-aid-back" onBack={() => (boy ? setBoy(null) : onClose())}>
        <NotSaved who={who} kept={kept} boyOf={(id) => known.current.get(id) ?? null} only={boy?.id ?? null}/>

        {shut ? <><h1 id="fa-title" tabIndex={-1} style={head}>First aid</h1><p data-testid="first-aid-shut" style={p()}>{shut}</p></>
          : !sheet ? <><h1 id="fa-title" tabIndex={-1} style={head}>First aid</h1><p role="status" style={p()}>{lost ? "No signal yet, so the team sheet can't be read. It will try again by itself. If a boy is hurt now, tell his coach." : "Reading the team sheet…"}</p></>
            : !sheet.understood ? (
              <>
                <h1 id="fa-title" tabIndex={-1} style={head}>Before you start</h1>
                <ul data-testid="first-aid-rules" style={{ ...p(), fontSize: "18px", paddingLeft: "22px", display: "grid", gap: T.space.md }}>
                  <li>Record what you see and do.</li>
                  <li>There is nowhere to write what you think is wrong. That is for the school&apos;s medical staff.</li>
                  {sheet.pupil && sheet.adult ? <li><strong>{sheet.adult} is with you.</strong> Fetch them first: never be alone with a boy who is hurt. While you bat or field they have the phone, and if you are the one hurt they see to it.</li>
                    : <li>Stay in sight of another adult whenever you are with a boy.</li>}
                  <li>What you see here is private to this match{sheet.pupil ? ": tell none of your friends" : ""}. Don&apos;t wait for this phone to ring for help.</li>
                </ul>
                {lost && <p role="alert" style={{ ...p(), color: T.semantic.criticalText }}>That didn&apos;t go. Try again when there&apos;s signal.</p>}
                <button type="button" className="os-state" style={main()} data-testid="first-aid-understood" onClick={understand}>I understand</button>
              </>
            ) : boy && his ? (
              <>
                <div style={{ display: "grid", gap: T.space.xs }}>
                  <h1 id="fa-title" tabIndex={-1} style={head}>{his.name}</h1>
                  {off && <p data-testid="first-aid-off-at" style={{ ...p(), fontWeight: 600 }}>Hurt, off {saClock(off.at)}{off.waiting ? ". Not sent yet" : ""}</p>}
                </div>
                {sheet.pupil && sheet.adult && <p data-testid="first-aid-fetch" style={{ ...p(), fontSize: "18px", fontWeight: 700 }}>Fetch {sheet.adult} now.</p>}
                {!boy.mine ? <p data-testid="first-aid-visitor" style={{ ...p(), fontSize: "18px", fontWeight: 700 }}>{side.coach ? `Tell his coach: ${side.coach}.` : `Tell ${side.label}'s coach.`} Nothing is recorded here for the other school&apos;s boys.</p>
                  : !down ? <AskOff name={his.name} coach={side.coach} onYes={() => { keepHurt(who, { matchId, playerId: boy.id, word: "off", aid: true, duty: true }, Date.now()); void sendHurtSoon(); }}
                      onNo={() => { keepHurt(who, { matchId, playerId: boy.id, word: "not_off", aid: true, duty: true }, Date.now()); void sendHurtSoon(); setBoy(null); }}/>
                    : (
                      <>
                        {down.parentsTold === false && <p role="alert" data-testid="first-aid-nobody-told" style={{ ...p(), fontWeight: 700, color: T.semantic.criticalText }}>His parents have not been told by SCRBRD. His coach must ring them.</p>}
                        <p data-testid="first-aid-coach" style={p()}>{side.coach ? `His coach has his parents' number: ${side.coach}.` : "His coach has his parents' number."}</p>
                        <p data-testid="first-aid-none-held" style={p()}><strong>This page cannot show you medical details.</strong> That does not mean he has none. Ask him, his coach or his parent.</p>
                        <AidTaps who={who} matchId={matchId} boy={{ playerId: boy.id, name: his.name }} steps={down.steps} sentence={sheet.sentence} kept={kept}/>
                        {off?.mayUndo && down.steps[0].id === off.id && <NotHurt name={his.name} onYes={() => { keepUndo(who, { matchId, playerId: boy.id, step: off.id, duty: true }, Date.now()); void sendHurtSoon(); setBoy(null); }}/>}
                        {down.held && <p data-testid="first-aid-held" style={p()}>Another adult has recorded a knock to the head, an ambulance or a hospital, so &quot;Hurt, off&quot; can&apos;t be taken back here. The school&apos;s medical staff or the director of sport can.</p>}
                      </>
                    )}
              </>
            ) : (
              <>
                <h1 id="fa-title" tabIndex={-1} style={head}>First aid · {duty.sides}</h1>
                {hurt.length > 0 && (
                  <div data-testid="first-aid-hurt" style={{ display: "grid", gap: T.space.sm }}>
                    <h2 style={{ ...h2(), color: T.semantic.criticalText }}>Hurt now</h2>
                    {hurt.map((x) => { const o = x.steps.findLast((s) => s.kind === "off"), b = x.steps.findLast((s) => s.kind === "back_on" && o && Date.parse(s.at) >= Date.parse(o.at));
                      return <button key={x.playerId} type="button" className="os-state" style={big()} onClick={() => setBoy({ id: x.playerId, mine: true })}>{x.name}<span style={{ display: "block", fontSize: "15px", fontWeight: 600 }}>{b ? `Back on ${saClock(b.at)}` : `Off ${saClock(o?.at)}`}</span></button>; })}
                  </div>
                )}
                <p style={p()}>Tap a boy who is hurt.</p>
                {sheet.sides.map((/** @type {any} */ s) => (
                  <div key={s.side} data-testid={`first-aid-side-${s.mine ? "ours" : "theirs"}`} style={{ display: "grid", gap: T.space.sm }}>
                    <h2 style={h2()}>{s.label}{s.mine ? "" : " (tell their coach)"}</h2>
                    {!s.boys.length && <p style={quiet()}>{s.mine ? "The team sheet isn't on SCRBRD yet. It appears here when the coach publishes it." : `No names on SCRBRD. ${s.coach ? `Tell their coach: ${s.coach}.` : "Tell their coach."}`}</p>}
                    {s.boys.map((/** @type {any} */ b) => <button key={b.id} type="button" className="os-state" style={{ ...big(), overflowWrap: "anywhere" }} data-testid="first-aid-boy" onClick={() => setBoy({ id: b.id, mine: s.mine })}>{b.no ? `${b.no}  ` : ""}{b.name}</button>)}
                  </div>
                ))}
                <Leaving lineId={sheet.lineId} onLeft={load}/>
              </>
            )}
        {(waiting > 0 || refused > 0 || (lost && !shut)) && (
          <p role="status" data-testid="first-aid-unsent" style={{ ...p(), fontWeight: 700, position: "sticky", bottom: `calc(-1 * (${T.space.xl} + env(safe-area-inset-bottom)))`, background: T.surface.canvas, padding: `${T.space.sm} 0 calc(${T.space.md} + env(safe-area-inset-bottom))` }}>
            {[refused > 0 && `${refused} not saved`, waiting > 0 && `${waiting} not sent yet`, lost && !shut && "no signal"].filter(Boolean).join(" · ")}{waiting > 0 ? ". It goes by itself when there's signal." : ""}
          </p>
        )}
    </FullPage>
  );
}

/** "Hurt, off", asked first. @param {{ name: string, coach: string | null, onYes: () => void, onNo: () => void }} props */
function AskOff({ name, coach, onYes, onNo }) {
  const [asked, setAsked] = useState(false);
  if (!asked) return <button type="button" className="os-state" style={main()} data-testid="first-aid-off" onClick={() => setAsked(true)}>Hurt, off</button>;
  return (
    <div role="group" aria-label="Hurt, off" style={{ display: "grid", gap: T.space.sm }}>
      <p style={{ ...p(), fontWeight: 700 }}>Tell his parents and coach{coach ? `, ${coach},` : ""} that {name} is hurt?</p>
      <button type="button" className="os-state" style={main()} data-testid="first-aid-off-yes" onClick={onYes}>Yes, he&apos;s hurt</button>
      <button type="button" className="os-state" style={{ ...big(), textAlign: "center" }} data-testid="first-aid-off-no" onClick={onNo}>No</button>
    </div>
  );
}

/** The whole record taken back. @param {{ name: string, onYes: () => void }} props */
function NotHurt({ name, onYes }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <button type="button" className="os-state" style={big()} data-testid="first-aid-mistake" onClick={() => setSure(true)}>That was a mistake: he isn&apos;t hurt</button>;
  return (
    <div role="group" aria-label="That was a mistake" style={{ display: "grid", gap: T.space.sm }}>
      <p style={p()}>Take all of this back? Everybody who was told that {name} was hurt is told it was a mistake.</p>
      <button type="button" className="os-state" style={main()} data-testid="first-aid-mistake-yes" onClick={onYes}>Yes, he isn&apos;t hurt</button>
      <button type="button" className="os-state" style={{ ...big(), textAlign: "center" }} onClick={() => setSure(false)}>Keep it</button>
    </div>
  );
}
