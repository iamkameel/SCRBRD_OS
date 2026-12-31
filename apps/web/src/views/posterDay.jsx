import { Suspense, useEffect, useRef, useState } from "react";
import { lazyAgain as lazy } from "../lib/lazyAgain.jsx";
import { D, T } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { addDays, saToday } from "../lib/league.js";
import { askedLine, inviteUrl, inviteWords, posterDay } from "../lib/invites.js";
import { Btn, Card } from "../ui/primitives.jsx";

const InvitePoster = lazy(() => import("./invitePoster.jsx").then((m) => ({ default: m.InvitePoster })));

// ══════════════════════════════════════════════════════
//  A SIDE'S POSTER DAY  (db/252; docs/pilot/SIGN_UP_DAY.md)
//
//  The office says which day, and SCRBRD makes that day's own link and draws
//  it as the boys' poster. It works on that day alone and ends by itself that
//  night; the parents' group's link is another one, and is never touched here.
//  Each poster made is listed under it, to open again or take back. The side's
//  coach opens the one the office made, and makes none.
//
//  It counts who asked, and never says who has not.
// ══════════════════════════════════════════════════════

const smallSt = () => ({ fontFamily: D.body, fontSize: "14px", lineHeight: 1.5, color: D.textSecondary, margin: 0 });
const DAYS_AHEAD = 14;   // the server's own limit: team_poster_make()

/** @param {{ on: boolean, onClick: () => void, children: any, testid: string }} p */
const DayPill = ({ on, onClick, children, testid }) => (
  <button type="button" className="pressBtn" aria-pressed={on} data-testid={testid} onClick={onClick}
    style={{ minHeight: "44px", padding: "8px 16px", borderRadius: D.pill, border: `1px solid ${on ? T.brand.accentText : D.borderMed}`, background: on ? D.surf3 : "transparent",
      color: on ? D.textPrimary : D.textSecondary, fontFamily: D.head, fontSize: "13px", fontWeight: 700, cursor: "pointer" }}>{children}</button>
);

/** The state of one poster, in a word. @param {any} p @param {string} today */
const stateWord = (p, today) => (p.state === "paused" ? "Paused" : p.state === "live" ? "Working today" : p.state === "early" ? (p.worksOn === addDays(today, 1) ? "Tomorrow" : "Not yet") : "Ended");

/**
 * @param {{ schoolId: string, schoolName: string, team: string, posters: any[], isOffice: boolean, parentStarts: boolean, onChanged: () => void }} p
 */
export function PosterDay({ schoolId, schoolName, team, posters, isOffice, parentStarts, onChanged }) {
  const today = saToday();
  const [which, setWhich] = useState(/** @type {"today" | "tomorrow" | "other"} */ ("today"));
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false), [said, setSaid] = useState("");
  const [openId, setOpenId] = useState(/** @type {string | null} */ (null));
  const [ask, setAsk] = useState(/** @type {string | null} */ (null));
  const back = useRef(/** @type {string | null} */ (null));
  const day = which === "today" ? today : which === "tomorrow" ? addDays(today, 1) : other;
  const shown = posters.find((p) => p.id === openId && p.token) ?? null;
  const now = posters.filter((p) => p.state !== "ended"), over = posters.filter((p) => p.state === "ended" && p.worksOn < today), stopped = posters.filter((p) => p.state === "ended" && p.worksOn >= today);
  // Closed, he is back on that poster's own button: the one he pressed may have been Make.
  useEffect(() => { if (openId === null && back.current) { document.querySelector(`[data-testid="poster-open-${back.current}"]`)?.focus(); back.current = null; } }, [openId]);

  const act = async (path, body, after) => {
    if (busy) return;
    setBusy(true); setSaid("");
    try { const r = await api(path, { method: "POST", ...(body ? { body } : {}) }); after?.(r); onChanged(); }
    catch (e) { setSaid(inviteWords(e)); }
    setBusy(false); setAsk(null);
  };
  // Today is the server's to say, not this phone's clock.
  const make = () => act("/api/posters", { schoolId, teamCode: team, ...(which === "today" ? {} : { day }) }, (r) => setOpenId(r.id));
  const close = () => { back.current = openId; setOpenId(null); };

  return (
    <Card sx={{ padding: T.space.lg, cursor: "default" }} data-testid="poster-card" data-team={team}>
      <div style={{ display: "grid", gap: T.space.md }}>
        <div style={{ display: "grid", gap: T.space.xs }}>
          <h3 style={{ margin: 0, ...T.role.title.md, color: T.content.primary }}>{team}&apos;s boys&apos; poster</h3>
          <p style={smallSt()}>{isOffice
            ? "For the boys, at school: to print, or to fill a hall's screen. It has a link of its own, which works on one day and ends by itself that night. The parents' link stays as it is."
            : now.length ? "For the boys, at school. The office made it, and it ends by itself that night." : `The school office makes this for a day, for the boys to scan at school. There is none for ${team} now.`}</p>
        </div>
        {isOffice && (
          <div style={{ display: "grid", gap: T.space.sm }}>
            <div role="group" aria-label="Which day is it for?" style={{ display: "grid", gap: T.space.xs }}>
              <span aria-hidden="true" style={{ ...smallSt(), color: D.textPrimary, fontWeight: 600 }}>Which day is it for?</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
                <DayPill testid="poster-day-today" on={which === "today"} onClick={() => setWhich("today")}>Today</DayPill>
                <DayPill testid="poster-day-tomorrow" on={which === "tomorrow"} onClick={() => setWhich("tomorrow")}>Tomorrow</DayPill>
                <DayPill testid="poster-day-other" on={which === "other"} onClick={() => setWhich("other")}>Another day</DayPill>
              </div>
            </div>
            {which === "other" && (
              <label style={{ ...smallSt(), display: "grid", gap: "4px", maxWidth: "260px" }}>The day, in the next two weeks
                <input type="date" value={other} min={today} max={addDays(today, DAYS_AHEAD)} onChange={(e) => setOther(e.target.value)} data-testid="poster-day-date"
                  style={{ minHeight: "44px", width: "100%", boxSizing: "border-box", padding: "8px 12px", background: D.surf2, border: `1px solid ${D.border}`, borderRadius: D.sm, color: D.textPrimary, fontFamily: D.body, fontSize: "16px" }}/>
              </label>
            )}
            <p role="status" data-testid="poster-day-says" style={{ ...smallSt(), color: D.textPrimary }}>{day ? `It works on ${posterDay(day)} only.` : "Choose the day."}</p>
            <div><Btn data-testid="poster-make" disabled={busy || !day} onClick={make}>{busy ? "Working…" : "Make the poster"}</Btn></div>
          </div>
        )}
        {now.map((p) => (
          <div key={p.id} data-testid={`poster-row-${p.worksOn}`} data-state={p.state} style={{ display: "grid", gap: T.space.sm, paddingTop: T.space.md, borderTop: `1px solid ${D.border}` }}>
            <div style={{ display: "flex", gap: T.space.sm, alignItems: "baseline", flexWrap: "wrap" }}>
              <span style={{ fontFamily: D.body, fontSize: "15px", fontWeight: 600, color: D.textPrimary }}>Works on {posterDay(p.worksOn)} only</span>
              <span style={{ fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textPrimary, border: `1px solid ${D.borderMed}`, borderRadius: D.pill, padding: "2px 10px", whiteSpace: "nowrap" }}>{stateWord(p, today)}</span>
            </div>
            {p.state === "paused" && <p role="status" style={{ ...smallSt(), color: D.textPrimary }}>Paused: too many asked in one day. Nobody can use it until it is resumed.</p>}
            {p.state !== "early" && <p data-testid="poster-asked" style={smallSt()}>{askedLine(p.claims)}</p>}
            <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
              {p.token && <Btn size="sm" variant="ghost" data-testid={`poster-open-${p.id}`} onClick={() => setOpenId(p.id)}>Open the poster</Btn>}
              {isOffice && p.state === "paused" && <Btn size="sm" variant="success" data-testid="poster-resume" disabled={busy} onClick={() => act(`/api/invites/${p.id}/resume`)}>Resume</Btn>}
              {isOffice && ask !== p.id && <Btn size="sm" variant="ghost" data-testid="poster-withdraw" disabled={busy} onClick={() => setAsk(p.id)}>Withdraw</Btn>}
            </div>
            {ask === p.id && (
              <div role="group" aria-label="Withdraw the poster" style={{ display: "grid", gap: T.space.sm }}>
                <p style={{ ...smallSt(), color: D.textPrimary }}>Withdraw this poster? Its code stops at once, on paper too. What boys have sent stays with you, and the parents&apos; link stays as it is.</p>
                <div style={{ display: "flex", gap: T.space.sm }}>
                  <Btn size="sm" variant="danger" data-testid="poster-withdraw-yes" disabled={busy} onClick={() => act(`/api/invites/${p.id}/withdraw`)}>Withdraw</Btn>
                  <Btn size="sm" variant="ghost" onClick={() => setAsk(null)}>Keep it</Btn>
                </div>
              </div>
            )}
          </div>
        ))}
        {stopped.map((p) => <p key={p.id} style={{ ...smallSt(), color: D.textPrimary }}>The poster for {posterDay(p.worksOn)} has stopped: whoever made it no longer works in the office. {isOffice ? "Choose that day and make it again." : "Ask the office to make it again."}</p>)}
        {over.length > 0 && (
          <ul data-testid="poster-over" style={{ ...smallSt(), listStyle: "none", padding: `${T.space.md} 0 0`, borderTop: `1px solid ${D.border}`, display: "grid", gap: "4px" }}>
            {over.map((p) => <li key={p.id}>{posterDay(p.worksOn)}: ended. {askedLine(p.claims)}</li>)}
          </ul>
        )}
        {said && <p role="alert" data-testid="poster-problem" style={{ ...smallSt(), color: T.semantic.criticalText }}>{said}</p>}
      </div>
      {openId && !shown && <p role="status" style={smallSt()}>Drawing the poster…</p>}
      {shown && <Suspense fallback={<p role="status" style={smallSt()}>Drawing the poster…</p>}>
        <InvitePoster schoolName={schoolName} team={team} url={inviteUrl(window.location.origin, shown.token)} worksOn={shown.worksOn} parentStarts={parentStarts} onClose={close}/></Suspense>}
    </Card>
  );
}
