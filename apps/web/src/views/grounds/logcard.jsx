/**
 * What was done to a ground, when and by whom, for whoever keeps the grounds: the director of sport and the office
 * (docs/design/GROUND_STAFF.md §3, Kameel's call 5; db/231). On the ground's page, in Fields. It shows the work, the
 * time and the name; never where he was, and never what was not done.
 *
 * ENTERED FOR HIM: the office says who did it and when, then taps the same eight buttons. The row holds both names,
 * and she undoes it until midnight or corrects it after, on the row, as he does his own.
 */
import { useCallback, useEffect, useState } from "react";
import { D, T, textOn } from "../../design/tokens.js";
import { api } from "../../lib/api.js";
import { schoolsWhere } from "../../lib/session.js";
import { saClock, saDate } from "../../lib/saTime.js";
import { sidesLine } from "../../lib/matchCentre.js";
import { downFor, isOff } from "../../lib/groundsDay.js";
import { readyLines, workWords } from "../../lib/groundLog.js";
import { Card } from "../../ui/primitives.jsx";
import { useKept } from "./kept.jsx";
import { Entries, WorkLog, lineWords, useWorkLog } from "./worklog.jsx";
import { BigButton, sayStyle } from "./big.jsx";

const field = () => ({ width: "100%", minHeight: "64px", padding: "10px 12px", background: D.surf2, border: `2px solid ${T.content.tertiary}`, borderRadius: D.md, color: D.textPrimary,
  fontFamily: D.body, fontSize: "16px", boxSizing: "border-box" });
const H = () => ({ fontFamily: D.head, fontSize: "16px", fontWeight: 800, color: D.textPrimary, margin: "0 0 8px" });

/** The ground's log, where this person keeps its school's grounds. @param {{ ground: any, matches: any[] }} p */
export function GroundLogCard({ ground, matches }) {
  if (!ground?.live || !schoolsWhere("facility.manage").some((s) => s.id === ground.school)) return null;
  return <LogCard key={ground.id} ground={ground} matches={matches}/>;
}

/** @param {{ ground: any, matches: any[] }} p */
function LogCard({ ground, matches }) {
  const now = Date.now(), today = /** @type {string} */ (saDate(now));
  const [days, setDays] = useState(14), [entering, setEntering] = useState(false);
  const [staff, setStaff] = useState(/** @type {{ id: string, name: string }[]} */ ([]));
  const nameOf = useCallback((/** @type {string} */ id) => staff.find((s) => s.id === id)?.name ?? "", [staff]);
  const keeping = useKept();
  const work = useWorkLog(keeping, { groundId: ground.id, days, on: true, nameOf });
  const log = work.of(ground.id);
  const soon = [today, /** @type {string} */ (saDate(now + 86400000))].flatMap((day) => downFor(ground, matches, day).filter((m) => !isOff(m)).slice(0, 1).map((m) => ({ day, m })));
  useEffect(() => {
    if (!entering) return undefined;
    let off = false;
    api(`/api/grounds/${ground.id}/ground-staff`).then((r) => { if (!off) setStaff(r.staff); }).catch(() => {});
    return () => { off = true; };
  }, [entering, ground.id]);
  return (
    <Card sx={{ padding: "16px", marginBottom: "14px" }} data-testid="ground-log">
      <h3 style={H()}>What was done here</h3>
      {soon.map(({ day, m }) => {
        const said = readyLines(log, day).filter((l) => l.answer);
        return said.length > 0 && (
          <div key={m.id} data-testid="ground-log-ready" style={{ marginBottom: "14px" }}>
            <p style={sayStyle({ fontWeight: 700, margin: "0 0 4px" })}>Match-day list, {day === today ? "today" : "tomorrow"} {saClock(m.startsAt)}: {sidesLine(m)}</p>
            <ul style={{ margin: 0, padding: 0 }}>
              {said.map((l) => (
                <li key={l.line} data-line={l.line} style={{ listStyle: "none", ...sayStyle({ margin: "0 0 4px", ...(l.answer === "not_ok" ? { fontWeight: 700, color: textOn(D.rose) } : {}) }) }}>
                  {l.word}: {l.answer === "ok" ? "OK" : l.answer === "not_ok" ? "not OK" : "not here"} · {lineWords(l, now)}
                </li>))}
            </ul>
          </div>);
      })}
      {work.loading && <p style={sayStyle()}>Reading the log…</p>}
      {work.error && <p role="alert" style={sayStyle({ color: textOn(D.rose) })}>Could not read the log. Open this page again to try.</p>}
      {!work.loading && !work.error && log.length === 0 && <p style={sayStyle()} data-testid="ground-log-none">Nothing is recorded for this ground.</p>}
      {entering
        ? <Enter ground={ground} work={work} staff={staff} today={today} now={now} onDone={() => setEntering(false)}/>
        : <>
            <Entries rows={log} log={log} work={work} now={now} ground={ground} days label={`What was done to ${ground.name}`}/>
            <div style={{ display: "grid", gap: "8px", marginTop: "8px" }}>
              {days < 400 && log.length > 0 && <BigButton data-testid="ground-log-earlier" onClick={() => setDays(days === 14 ? 90 : 400)}>{days === 14 ? "Show three months" : "Show a year"}</BigButton>}
              <BigButton data-testid="ground-log-enter" onClick={() => setEntering(true)}>Enter it for the ground staff</BigButton>
            </div>
          </>}
    </Card>
  );
}

/** Who did it and when, then the eight buttons. @param {{ ground: any, work: ReturnType<typeof useWorkLog>, staff: { id: string, name: string }[], today: string, now: number, onDone: () => void }} p */
function Enter({ ground, work, staff, today, now, onDone }) {
  const [who, setWho] = useState(/** @type {string | null} */ (null));
  const [name, setName] = useState("");
  const [when, setWhen] = useState("");
  const chosen = who === "other" ? name.trim() : staff.find((s) => s.id === who)?.name ?? "";
  const at = when ? Date.parse(`${when}:00+02:00`) : null;
  const wrong = at != null && (!Number.isFinite(at) || at > now + 60000 || at < now - 30 * 86400000);
  const wall = (/** @type {number} */ ms) => `${saDate(ms)}T${saClock(ms)}`;
  const last = work.of(ground.id).find((e) => e.mine && e.enteredBy);
  return (
    <div data-testid="ground-log-entering">
      <p style={sayStyle({ fontWeight: 700 })}>Who did it?</p>
      <div role="group" aria-label="Who did it?" style={{ display: "grid", gap: "8px", marginBottom: "12px" }}>
        {staff.map((s) => <BigButton key={s.id} aria-pressed={who === s.id} kind={who === s.id ? "main" : "quiet"} data-testid="ground-log-who" onClick={() => setWho(s.id)}>{s.name}</BigButton>)}
        <BigButton aria-pressed={who === "other"} kind={who === "other" ? "main" : "quiet"} data-testid="ground-log-who-other" onClick={() => setWho("other")}>Somebody with no account</BigButton>
      </div>
      {who === "other" && <div style={{ marginBottom: "12px" }}>
        <label htmlFor="ground-log-name" style={{ ...sayStyle({ fontWeight: 700, marginBottom: "6px" }), display: "block" }}>His or her name</label>
        <input id="ground-log-name" data-testid="ground-log-name" value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)} style={field()}/>
      </div>}
      <label htmlFor="ground-log-when" style={{ ...sayStyle({ fontWeight: 700, marginBottom: "6px" }), display: "block" }}>When? Leave it empty for just now</label>
      <input id="ground-log-when" data-testid="ground-log-when" type="datetime-local" value={when} min={wall(now - 30 * 86400000)} max={wall(now)} onChange={(e) => setWhen(e.target.value)} style={{ ...field(), marginBottom: "12px" }}/>
      {wrong && <p role="alert" style={sayStyle({ color: textOn(D.rose) })}>Choose a time that has passed, in the last 30 days.</p>}
      {chosen.length > 1 && !wrong
        ? <WorkLog ground={ground} work={work} today={today} now={now} forWhom={{ name: chosen, more: () => ({ ...(who === "other" ? { byName: chosen } : { byId: who }), ...(at ? { agoMs: Math.max(0, Date.now() - at) } : {}) }) }}/>
        : <p style={sayStyle()}>Say who did it, and the buttons come up.</p>}
      {last && <p role="status" data-testid="ground-log-entered" style={sayStyle({ fontWeight: 600 })}>Last entered: {workWords(last)}, by {last.doneBy}.</p>}
      <BigButton data-testid="ground-log-done" onClick={onDone}>Done</BigButton>
    </div>
  );
}
