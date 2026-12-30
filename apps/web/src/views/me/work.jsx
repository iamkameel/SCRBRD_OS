/**
 * MY WORK, on an adult's own page, for every role that does not lead a side, stand in a match, keep a ground or bring
 * up a child (views/me/adult.jsx has those): what he looks after here, and one tap to each of it (Kameel, 30 Dec 2026).
 *
 * Every count is of rows a read he already makes gives him. No child is named, no health or conduct is told, and no
 * safeguarding concern is counted or hinted at: the officer's part says how families reach him and nothing else.
 */
import { useState } from "react";
import { T } from "../../design/tokens.js";
import { teamLabel } from "@scrbrd/policy/teams";
import { useLive } from "../../lib/live.js";
import { usePlaces } from "../../lib/homeNav.js";
import { readState } from "../../lib/readState.js";
import { resultsBySeason, sessionsLedBy } from "../../lib/personProfile.js";
import { dayMonthYear } from "../../lib/recognitionWords.js";
import { humanDay } from "../../lib/format.js";
import { teamId } from "../../lib/things.js";
import { hereSince, teamOrder } from "../../lib/myWork.js";
import { DsoCard } from "../family/dso.jsx";
import { Card, Line, NoneOr, OpenRow } from "../family/parts.jsx";
import { Shape } from "./career.jsx";

const waiting = (/** @type {any} */ r) => r.loading && !r.rows.length;
const small = () => ({ ...T.role.body, fontSize: "14px", color: T.content.secondary });
const stack = () => ({ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.sm });

/** One thing he looks after: its name, how many, and the way to it. A read that did not answer leaves the way and no number. */
function Look({ word, says, read, n, onOpen, testid }) {
  if (read && waiting(read)) return <Shape what={word.toLowerCase()} tall={56}/>;
  const good = !read || ["ok", "empty"].includes(readState(read, { what: word }).state);
  return (
    <OpenRow tone={T.brand.green} testid={testid} onClick={onOpen} label={good && n != null ? `${word}, ${n}` : word}
      aside={good && n != null ? <span data-testid={`${testid}-n`} style={{ ...T.role.figure.lg, fontSize: "26px", color: T.brand.accentText }}>{n}</span> : null}>
      <span style={{ fontWeight: 600 }}>{word}</span><span style={small()}>{says}</span>
    </OpenRow>
  );
}

/** One of the school's sides, with how it has done this season. */
function SideRow({ role, school, team, onOpen }) {
  const read = useLive("side_season", role, 0, { schoolId: school, teamCode: team });
  const now = resultsBySeason(read.rows).find((s) => s.current);
  if (waiting(read)) return <Shape what={`${team}'s season`} tall={56}/>;
  return (
    <OpenRow tone={now ? T.sport.batting : T.brand.green} testid="work-side" onClick={() => onOpen("teams", teamId(school, team))}>
      <span style={{ fontWeight: 600 }}>{teamLabel(team)}</span>
      <span style={small()}>{now ? `This season: ${now.played} ${now.played === 1 ? "match" : "matches"} · won ${now.won} · lost ${now.lost}${now.other ? ` · other ${now.other}` : ""}` : "No finished match yet this season"}</span>
    </OpenRow>
  );
}
function Sides({ role, schools, onOpen }) {
  const [nonce, setNonce] = useState(0);
  const read = useLive("players", role, nonce);
  const sides = teamOrder(read.rows.filter((p) => schools.includes(p.school)));
  return (
    <Card label="The school's sides" testid="work-sides">
      {waiting(read) ? <Shape what="the sides" tall={56} rows={4}/> : sides.length
        ? <div style={stack()}>{sides.map((s) => <SideRow key={`${s.school}|${s.team}`} role={role} school={s.school} team={s.team} onOpen={onOpen}/>)}</div>
        : <NoneOr read={read} what="the sides" none="No side has a player yet. Add the first pupils in Team." onRetry={() => setNonce((n) => n + 1)} testid="work-sides-none"/>}
    </Card>
  );
}

/** What a principal and an office look after. */
function School({ role, schools, onNav, onOpen, reaches }) {
  const players = useLive("players", role), staff = useLive("staff", role), asks = useLive("role_requests", role);
  const boys = players.rows.filter((p) => schools.includes(p.school)), sides = teamOrder(boys);
  return (
    <>
      <div data-testid="work-school" style={stack()}>
        {reaches("squad") && <Look testid="work-pupils" word="Pupils" says="Everyone on the school's register" read={players} n={boys.length} onOpen={() => onNav("squad")}/>}
        {reaches("staff") && <Look testid="work-staff" word="Staff" says="Coaches, umpires, drivers and the rest" read={staff} n={staff.rows.filter((s) => schools.includes(s.school)).length} onOpen={() => onNav("staff")}/>}
        {reaches("management") && <Look testid="work-asks" word="Waiting to be let in" says="People who have asked to join and need your answer" read={asks}
          n={asks.rows.filter((r) => r.state === "pending" && r.decidable).length} onOpen={() => onNav("management")}/>}
      </div>
      {reaches("squad") && sides.length > 0 && <Sides role={role} schools={schools} onOpen={onOpen}/>}
    </>
  );
}

/** The Safeguarding Officer: that he is, since when, and what families see to reach him. Never whether anything has been raised. */
function Officer({ since, onNav }) {
  return (
    <div data-testid="work-dso" style={stack()}>
      <Card><Line strong>You are the school&apos;s Safeguarding Officer{since ? `, since ${dayMonthYear(since)}` : ""}.</Line>
        <Line quiet>Every pupil, parent and member of staff can reach you from any page. This is what they see:</Line></Card>
      <DsoCard/>
      <OpenRow tone={T.brand.green} testid="work-safeguarding" onClick={() => onNav("safeguarding")}><span style={{ fontWeight: 600 }}>Safeguarding</span><span style={small()}>Your own page, for you alone</span></OpenRow>
    </div>
  );
}

function Physio({ role, onNav, reaches }) {
  const sum = useLive("summary", role), n = sum.rows[0]?.injuriesActive;
  return reaches("injuries") ? <div data-testid="work-physio" style={stack()}><Look testid="work-out" word="Out now" says="Who's out, and when each is due back" read={sum} n={n ?? null} onOpen={() => onNav("injuries")}/></div> : null;
}

function Fitness({ role, name, onNav, reaches }) {
  const read = useLive("training", role), led = sessionsLedBy(read.rows, { id: "", name, live: true }), all = read.rows.filter((s) => !s.cancelled).length;
  if (!led.length && !reaches("training")) return <Pages role={role} onNav={onNav}/>;
  return (
    <div data-testid="work-fitness" style={stack()}>
      {led.length > 0 && <Look testid="work-led" word="Sessions you have led" says={`Latest: ${humanDay(led[0].date)}`} n={led.length} onOpen={() => onNav("training")}/>}
      {reaches("training") && <Look testid="work-sessions" word="Sessions" says="Every training session you can open" read={read} n={all} onOpen={() => onNav("training")}/>}
    </div>
  );
}

/** Trips: what is next, and how many are done. A driver's are his own; whoever runs transport has the school's. */
function Trips({ role, onNav, reaches }) {
  const [nonce, setNonce] = useState(0);
  const read = useLive("trips", role, nonce), { rows: matches } = useLive("matches", role, nonce);
  const byId = new Map(matches.map((m) => [m.id, m])), done = read.rows.filter((t) => t.arrivedAt).length;
  const next = read.rows.filter((t) => !t.arrivedAt && t.state !== "cancelled" && t.departAt).sort((a, b) => String(a.departAt).localeCompare(String(b.departAt))).slice(0, 5);
  const label = (/** @type {any} */ t) => { const m = byId.get(t.matchId); return m ? [m.homeLabel ?? m.homeTeam, m.awayLabel ?? m.awayTeam].filter(Boolean).join(" v ") : "Trip"; };
  return (
    <div data-testid="work-trips" style={stack()}>
      <Card label="Next trips" testid="work-trips-next">
        {waiting(read) ? <Shape what="the next trips" tall={48} rows={2}/> : next.length
          ? next.map((t) => <Line key={t.id} testid="work-trip"><strong style={{ fontWeight: 600 }}>{label(t)}</strong> · {[dayMonthYear(t.departAt), t.pickup ? `from ${t.pickup}` : null, t.reg].filter(Boolean).join(" · ")}</Line>)
          : <NoneOr read={read} what="the next trips" none="No trip waiting. The next one shows here as soon as it is planned." onRetry={() => setNonce((n) => n + 1)} testid="work-trips-none"/>}
        {done > 0 && <Line quiet testid="work-trips-done">{done} {done === 1 ? "trip" : "trips"} done</Line>}
      </Card>
      {reaches("logistics") && <Look testid="work-logistics" word="Logistics" says="Buses, trips and equipment" onOpen={() => onNav("logistics")}/>}
    </div>
  );
}

function Posts({ role, name, onNav, reaches }) {
  const read = useLive("news", role), mine = read.rows.filter((p) => String(p.author ?? "").trim().toLowerCase() === String(name ?? "").trim().toLowerCase());
  return reaches("news") ? <div data-testid="work-news" style={stack()}><Look testid="work-posts" word="Posts you have written" says={mine[0]?.title ? `Latest: ${mine[0].title}` : "Write your first in the Newsfeed"} read={read} n={mine.length} onOpen={() => onNav("news")}/></div> : null;
}
function League({ role, onNav }) {
  const read = useLive("competitions", role);
  return (
    <div data-testid="work-league" style={stack()}><Look testid="work-competitions" word="Competitions" says={read.rows.length ? read.rows.slice(0, 2).map((c) => c.name).join(", ") + (read.rows.length > 2 ? ` and ${read.rows.length - 2} more` : "") : "Set up your first one"}
      read={read} n={read.rows.length} onOpen={() => onNav("competitions")}/></div>
  );
}
function Owner({ role, onNav }) {
  const read = useLive("platform_schools", role);
  return <div data-testid="work-owner" style={stack()}><Look testid="work-schools" word="Schools" says="Every school on SCRBRD, from the Platform page" read={read} n={read.rows.length} onOpen={() => onNav("platform")}/></div>;
}

/** The pages that are his, each with what is in it: for a role whose work is one of them. */
function Pages({ role, onNav }) {
  const places = usePlaces(role).filter((p) => !["dashboard", "me"].includes(p.key));
  if (!places.length) return null;
  return (
    <div data-testid="work-pages" style={stack()}>
      {places.map((p) => <OpenRow key={p.key} tone={T.brand.green} testid="work-page" onClick={() => onNav(p.key)}><span style={{ fontWeight: 600 }}>{p.word}</span>
        {p.under.length > 0 && <span style={small()}>{p.under.map((u) => u.word).join(", ")}</span>}</OpenRow>)}
    </div>
  );
}

function Follower({ schoolName, onNav, reaches }) {
  return (
    <Card testid="work-follower">
      <Line strong>{schoolName ? `You follow ${schoolName}.` : "You follow the cricket here."}</Line>
      <Line quiet>Its matches, live scores and news are open to you. Do more here one day, and it shows on this page.</Line>
      {reaches("matches") && <OpenRow tone={T.brand.green} testid="work-follow-matches" onClick={() => onNav("matches")}><span style={{ fontWeight: 600 }}>Matches</span><span style={small()}>What is on, and how it is going</span></OpenRow>}
    </Card>
  );
}

const OFFICE = ["principal", "schooladmin", "sportsadmin"], FOLLOWS = ["spectator", "enquiry"], OWN = ["coach", "assistantcoach", "teammanager", "scorer", "official", "facilities", "guardian", "player", "selfaccess"];

/** Which roles have a part here at all: everyone but those whose work adult.jsx draws itself. @param {string[]} roles */
export const hasWork = (roles) => roles.some((r) => !OWN.includes(r) && (!FOLLOWS.includes(r) || roles.every((x) => FOLLOWS.includes(x))));

/** @param {{ role: string, roles: string[], name: string, assignments: any[], schools: [string, string][], reach: string[], onNav: (k: string) => void, onOpen: (kind: string, id: string) => void }} p */
export function Work({ role, roles, name, assignments, schools, reach, onNav, onOpen }) {
  const has = (/** @type {string[]} */ of) => roles.some((r) => of.includes(r)), reaches = (/** @type {string} */ k) => reach.includes(k), ids = schools.map(([id]) => id), p = { role, name, onNav, onOpen, reaches, schools: ids };
  const since = hereSince(assignments, "dso");
  const own = [
    has(["superadmin", "platformadmin"]) && <Owner key="owner" {...p}/>,
    has(OFFICE) && <School key="school" {...p}/>,
    has(["directorofsport"]) && !has(OFFICE) && <Sides key="sides" {...p}/>,
    has(["dso"]) && <Officer key="dso" since={since} onNav={onNav}/>,
    has(["medical"]) && <Physio key="physio" {...p}/>,
    has(["fitness"]) && <Fitness key="fitness" {...p}/>,
    has(["driver", "transportcoordinator"]) && <Trips key="trips" {...p}/>,
    has(["media"]) && <Posts key="media" {...p}/>,
    has(["competitionadmin"]) && <League key="league" {...p}/>,
  ].filter(Boolean);
  return (
    <div data-testid="my-work" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.md }}>
      {own}
      {!own.length && (roles.length && roles.every((r) => FOLLOWS.includes(r)) ? <Follower schoolName={schools[0]?.[1] ?? null} {...p}/> : <Pages role={role} onNav={onNav}/>)}
    </div>
  );
}
