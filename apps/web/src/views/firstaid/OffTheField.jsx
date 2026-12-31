import { Suspense, useState } from "react";
import { lazyAgain as lazy } from "../../lib/lazyAgain.jsx";
import { T } from "../../design/tokens.js";
import { api } from "../../lib/api.js";
import { saClock } from "../../lib/saTime.js";
import { hourWords } from "../../lib/firstAid.js";
import { FullPage, bigBtn, mainBtn } from "./FullPage.jsx";
import { useAdults } from "../../lib/useAdults.js";

const HurtOff = lazy(() => import("../cockpit/HurtOff.jsx"));

/**
 * THE ADULT OFF THE FIELD (db/254; Kameel, 30 Dec 2026: "Yes, name an adult off the field"), on the Home of whoever it is
 * about, each drawn only where the server sends it:
 *   AdultDoor   the adult himself: what he is down for, and inside its hours one screen where he records a boy who is hurt,
 *               as the side's coach would. The coach is in the middle, or the first-aider is a pupil.
 *   SideAdults  whoever is asked: "Who looks after the U13A?", answered by tapping a name.
 *   FamilyAid   a parent whose child is a first-aider: who is beside them, and "I'd rather not".
 */
const p = () => ({ ...T.role.body, color: T.content.primary, margin: 0, overflowWrap: /** @type {const} */ ("anywhere") });
const plain = () => ({ ...bigBtn(), textAlign: /** @type {const} */ ("center") });
const card = () => ({ display: "grid", gap: T.space.md, marginBottom: T.space.lg, padding: T.space.lg, background: T.surface.raised, border: `2px solid ${T.line.strong}`, borderRadius: T.radius.lg });
const h2 = () => ({ fontFamily: T.type.body, fontSize: "20px", fontWeight: 700, color: T.content.primary, margin: 0, overflowWrap: /** @type {const} */ ("anywhere") });
const small = () => ({ display: "block", fontSize: "15px", fontWeight: 600, color: T.content.secondary });

/** @param {{ rows: any[], role: string, onChanged: () => void }} props */
export function AdultDoor({ rows, role, onChanged }) {
  const [open, setOpen] = useState(/** @type {string | null} */ (null));
  const at = rows.find((r) => r.matchId === open && r.state === "open");
  const today = true;                 // his hours are the match day's
  const duties = [...new Set(rows.map((r) => r.id))].map((id) => rows.filter((r) => r.id === id));
  return (
    <>
      {duties.map((d) => {
        const r = d[0], beside = r.kind === "beside", on = d.filter((x) => x.state === "open"), next = d.find((x) => x.state === "before");
        return (
          <section key={r.id} aria-labelledby={`adult-${r.id}`} data-testid="adult-door" data-kind={r.kind} data-state={on.length ? "open" : next ? "before" : "off"} style={card()}>
            <h2 id={`adult-${r.id}`} style={h2()}>{beside ? `You are with ${r.aider}` : `You look after the ${r.team}`}</h2>
            <p style={p()}>{beside ? `${r.aider} is a pupil, and is the first-aider. Stay off the field, and go to any boy who is hurt. The phone is with you: whatever ${r.aider} is told, you are told, and you can record all of it.` : "Their coach is umpiring or scoring, so you are the adult off the field."}</p>
            <p style={p()}>{on.length ? `If a boy is hurt, say so here until ${saClock(on.at(-1)?.closesAt)}.` : next ? `Your screen opens at ${hourWords(next.opensAt)}. Use the phone you will carry.` : "You are down to umpire or score then, so you can't do this. The school has been asked for somebody else."}</p>
            {d.map((x) => {
              const line = <><span style={{ display: "block" }}>{x.sides}</span><span style={small()}>{[x.playing ? "In play" : hourWords(x.startsAt), x.ground ?? "ground to be confirmed"].join(" · ")}</span></>;
              return x.state === "open"
                ? <button key={x.matchId} type="button" className="os-state" data-testid="adult-open" style={{ ...bigBtn(), overflowWrap: "anywhere", borderColor: T.content.primary }} onClick={() => setOpen(x.matchId)}>{line}</button>
                : <div key={x.matchId} data-testid="adult-match" style={{ ...bigBtn(), border: `1px solid ${T.line.subtle}`, cursor: "default", overflowWrap: "anywhere" }}>{line}{x.state === "off" && on.length + (next ? 1 : 0) > 0 && <span style={{ ...small(), color: T.content.primary }}>You are umpiring or scoring then.</span>}</div>;
            })}
            <CantDoIt id={r.id} onDone={onChanged}/>
          </section>
        );
      })}
      {at && (
        <FullPage titleId="adult-title" testid="adult-screen" view={at.matchId} back="‹ Close" backId="adult-back" onBack={() => { setOpen(null); onChanged(); }}>
          <h1 id="adult-title" tabIndex={-1} style={{ ...h2(), fontSize: "22px", outline: "none" }}>{at.sides}</h1>
          <Suspense fallback={<p role="status" style={p()}>Opening…</p>}><HurtOff match={{ id: at.matchId }} role={role} today={today} squad={at.boys ?? []} adult/></Suspense>
          {at.theirs && <p data-testid="adult-theirs" style={p()}>A boy of the other side is hurt? Tell their coach. {at.theirs}.</p>}
        </FullPage>
      )}
    </>
  );
}

/** @param {{ id: string, onDone: () => void }} props */
function CantDoIt({ id, onDone }) {
  const [sure, setSure] = useState(false);
  const [bad, setBad] = useState(false);
  if (!sure) return <button type="button" className="os-state" style={bigBtn()} data-testid="adult-leave" onClick={() => setSure(true)}>I can&apos;t do it</button>;
  return (
    <div role="group" aria-label="I can't do it" style={{ display: "grid", gap: T.space.sm }}>
      <p style={p()}>The school is told at once, and asked for somebody else.</p>
      {bad && <p role="alert" style={{ ...p(), color: T.semantic.criticalText }}>That didn&apos;t go. Tell the school yourself, and try again when there&apos;s signal.</p>}
      <button type="button" className="os-state" style={mainBtn()} data-testid="adult-leave-yes" onClick={() => api(`/api/match-adults/${id}/leave`, { method: "POST", body: {} }).then(onDone).catch(() => setBad(true))}>Yes, tell them</button>
      <button type="button" className="os-state" style={plain()} onClick={() => setSure(false)}>I can do it</button>
    </div>
  );
}

/** @param {{ rows: any[], onChanged: () => void }} props */
export function SideAdults({ rows, onChanged }) {
  if (!rows.length) return null;
  return <>{rows.map((r) => <SideAdult key={`${r.matchId} ${r.schoolId} ${r.team ?? r.lineId}`} r={r} onChanged={onChanged}/>)}</>;
}

/** How many names are drawn before "Somebody else". */
const SHOWN = 4;

/** @param {{ r: any, onChanged: () => void }} props */
function SideAdult({ r, onChanged }) {
  const done = !!r.adult || r.notHere, beside = r.kind === "beside";
  const [again, setAgain] = useState(false);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState("");
  const asking = !done || again;
  const { adults, failed } = useAdults(asking ? r.matchId : null, r.schoolId, r.wholeDay);
  const say = async (/** @type {string | null} */ personId) => {
    setBusy(true); setBad("");
    try {
      if (beside) await api(`/api/first-aiders/${r.lineId}/adult`, { method: "POST", body: { adultId: personId } });
      else await api(`/api/matches/${r.matchId}/side-adult`, { method: "POST", body: { schoolId: r.schoolId, team: r.team, personId } });
      setAgain(false); onChanged();
    } catch (/** @type {any} */ e) { setBad(e?.code === "adult_cannot" ? "They can't do it then. Choose somebody else." : e?.code === "match_over" ? "The match is over." : "That didn't save. Try again."); }
    finally { setBusy(false); }
  };
  const id = `side-adult-${r.matchId}-${(r.team ?? r.lineId ?? "").replace(/[^\w-]/g, "")}`;
  return (
    <section aria-labelledby={id} data-testid="side-adult" data-kind={r.kind} data-answered={done} style={{ ...card(), gap: T.space.sm, ...(done ? { border: `1px solid ${T.line.normal}` } : {}) }}>
      <h2 id={id} style={h2()}>{beside ? "Who is with the first-aider?" : done ? r.notHere ? `Somebody not on SCRBRD looks after the ${r.team}` : `${r.adult} looks after the ${r.team}` : `Who looks after the ${r.team}?`}</h2>
      <p style={p()}>{r.sides}, {hourWords(r.startsAt)}{r.ground ? `, ${r.ground}` : ""}</p>
      {r.why && <p data-testid="side-adult-why" style={p()}>{r.why}{done ? "" : beside ? " Choose an adult to stay with them, off the field." : " Tap the adult who is with the boys, off the field."}</p>}
      {r.aider && <p data-testid="side-adult-aider" style={p()}>First-aider: {r.aider}.</p>}
      {done && r.notHere && <p style={p()}>If a boy is hurt, they tell the coach, who records it.</p>}
      {!asking ? <button type="button" className="os-state" style={plain()} data-testid="side-adult-change" onClick={() => setAgain(true)}>Change</button> : (
        <>
          {bad && <p role="alert" style={{ ...p(), color: T.semantic.criticalText }}>{bad}</p>}
          {adults === null && <p role="status" style={p()}>{failed ? "Couldn't read who is at the school. Try again when there's signal." : "Reading who is free…"}</p>}
          {adults?.length === 0 && <p style={p()}>Nobody else at the school is on SCRBRD and free then.</p>}
          {(all ? adults : adults?.slice(0, SHOWN))?.map((a) => (
            <button key={a.id} type="button" className="os-state" disabled={busy} data-testid="side-adult-name" style={{ ...bigBtn(), overflowWrap: "anywhere" }} onClick={() => say(a.id)}>{a.name}<span style={small()}>{a.role}</span></button>
          ))}
          {!all && (adults?.length ?? 0) > SHOWN && <button type="button" className="os-state" style={plain()} data-testid="side-adult-all" onClick={() => setAll(true)}>Show all {adults?.length}</button>}
          {(beside ? r.grown : !r.notHere) && <button type="button" className="os-state" disabled={busy} style={bigBtn()} data-testid="side-adult-not-here" onClick={() => say(null)}>Somebody who isn&apos;t on SCRBRD</button>}
          {again && <button type="button" className="os-state" style={plain()} onClick={() => { setAgain(false); setBad(""); }}>Keep it as it is</button>}
        </>
      )}
    </section>
  );
}

/** @param {{ rows: any[], onChanged: () => void }} props */
export function FamilyAid({ rows, onChanged }) {
  const kids = [...new Set(rows.map((r) => r.playerId))].map((id) => rows.filter((r) => r.playerId === id));
  return <>{kids.map((d) => <ChildAid key={d[0].playerId} rows={d} onChanged={onChanged}/>)}</>;
}

/** @param {{ rows: any[], onChanged: () => void }} props */
function ChildAid({ rows, onChanged }) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState(false);
  const { playerId, name } = rows[0], no = rows.find((r) => r.saidNo), down = rows.filter((r) => !r.saidNo);
  const say = async (/** @type {boolean} */ yes) => {
    setBusy(true); setBad(false);
    try { await api("/api/first-aid/family", { method: "POST", body: { playerId, yes } }); setSure(false); onChanged(); } catch { setBad(true); } finally { setBusy(false); }
  };
  const id = `family-aid-${playerId}`;
  return (
    <section aria-labelledby={id} data-testid="family-aid" data-no={!!no} style={card()}>
      <h2 id={id} style={h2()}>{no ? `${name} isn't a first-aider` : `${name} is a first-aider`}</h2>
      {no ? <p style={p()}>{no.mine ? "You said no. Nobody at the school can put them on until you say yes." : "The family said no. Whoever said it can change it."}</p> : (
        <>
          {down.map((r) => <p key={r.what} style={p()}><strong>For {r.what}.</strong><span style={{ display: "block" }}>{r.adult ? `${r.adult} is the adult with ${name}, off the field, and goes to any boy who is hurt.` : `The school is finding an adult to be with ${name}. Until it has, ${name} can't do it.`}</span></p>)}
          <p style={p()}>{name} sees the names on the team sheets and taps what happened. Nothing medical about anybody is shown.</p>
        </>
      )}
      {bad && <p role="alert" style={{ ...p(), color: T.semantic.criticalText }}>That didn&apos;t save. Try again.</p>}
      {no ? no.mine && <button type="button" className="os-state" style={plain()} disabled={busy} data-testid="family-aid-yes" onClick={() => say(true)}>{name} may do it after all</button>
        : !sure ? <button type="button" className="os-state" style={bigBtn()} data-testid="family-aid-no" onClick={() => setSure(true)}>I&apos;d rather {name} didn&apos;t</button> : (
          <div role="group" aria-label="Say no" style={{ display: "grid", gap: T.space.sm }}>
            <p style={p()}>{name} comes off every match now, and stays off until you say yes. The school is told the family said no.</p>
            <button type="button" className="os-state" style={mainBtn()} disabled={busy} data-testid="family-aid-no-yes" onClick={() => say(false)}>Yes, take {name} off</button>
            <button type="button" className="os-state" style={plain()} onClick={() => setSure(false)}>Leave it</button>
          </div>
        )}
    </section>
  );
}
