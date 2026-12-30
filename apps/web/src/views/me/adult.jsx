/**
 * MY PROFILE, for an adult (Kameel, 30 Dec 2026: "I wasn't able to find My Profile as a player or other users"): who
 * he is, every role he holds and since when, his cricket (the sides he leads and how they have done, the matches he
 * has scored or stood in, what is next, the grounds he keeps, his own children), his papers with their dates, and his
 * account. Several roles are one page. Every figure is from a read he already makes elsewhere in SCRBRD; each block
 * loads, and fails, alone. Nothing here is about any other adult, and a child appears only to his own parent.
 */
import { useState } from "react";
import { T } from "../../design/tokens.js";
import { signedIn } from "../../lib/api.js";
import { teamLabel } from "@scrbrd/policy/teams";
import { profile } from "../../lib/session.js";
import { useLive } from "../../lib/live.js";
import { humanDay } from "../../lib/format.js";
import { dayMonthYear } from "../../lib/recognitionWords.js";
import { rolesHeld, whatHeIs } from "../../lib/showAs.js";
import { doorTo } from "../../lib/family.js";
import { dutyWord, officialRecord, resultsBySeason, resultsTotal, sessionsLedBy } from "../../lib/personProfile.js";
import { KEEPS, STANDS, callName, pictureFor, hereSince, paperWords, sidesLed } from "../../lib/myWork.js";
import { Card, Line, NoneOr, OpenRow, Page } from "../family/parts.jsx";
import { Jumps, Part, ProfileHead, Shape } from "./career.jsx";
import { Work, hasWork } from "./work.jsx";
import { useNav } from "../../lib/features.js";

const waiting = (/** @type {any} */ r) => r.loading && !r.rows.length;
const count = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A few figures on the board, as a player's are. */
function Figures({ of, testid, label }) {
  return (
    <dl data-testid={testid} aria-label={label} style={{ margin: 0, background: T.board.face, border: `1px solid ${T.board.rule}`, borderRadius: T.radius.lg, padding: T.space.lg,
      display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(76px, 1fr))", gap: T.space.md, textAlign: "center" }}>
      {of.map(([k, v]) => (
        <div key={k} style={{ display: "grid", gap: "2px", minWidth: 0 }}>
          <dd data-figure={k} style={{ ...T.role.figure.lg, color: T.board.figure, margin: 0, order: 1 }}>{v}</dd>
          <dt style={{ ...T.role.label, color: T.board.dim, order: 2, overflowWrap: "anywhere" }}>{k}</dt>
        </div>
      ))}
    </dl>
  );
}

/** A season as a row of squares, one a match, the newest on the right. The words above it say the same. */
function Strip({ rows }) {
  const ink = T.content.primary, fill = { won: ink, lost: "transparent" };
  return (
    <span aria-hidden="true" data-testid="my-side-strip" style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
      {[...rows].sort((a, b) => String(a.startsAt ?? "").localeCompare(String(b.startsAt ?? ""))).map((r, i) => (
        <span key={r.matchId ?? i} style={{ width: "16px", height: "16px", boxSizing: "border-box", borderRadius: T.radius.xs, border: `1.5px solid ${r.result === "won" ? ink : T.content.tertiary}`, background: fill[r.result] ?? `linear-gradient(135deg, ${T.content.tertiary} 50%, transparent 50%)` }}/>
      ))}
    </span>
  );
}

/** One side he leads: its results, season by season, as the side's own page has them. */
function SideBlock({ side, role, several }) {
  const [nonce, setNonce] = useState(0);
  const read = useLive("side_season", role, nonce, { schoolId: side.school, teamCode: side.team });
  const seasons = resultsBySeason(read.rows), all = resultsTotal(seasons);
  return (
    <Card label={several && side.schoolName ? `${teamLabel(side.team)} · ${side.schoolName}` : teamLabel(side.team)} testid="my-side">
      {waiting(read) ? <Shape what={`${teamLabel(side.team)}'s results`} tall={64} rows={2}/> : !seasons.length
        ? <NoneOr read={read} what={`${teamLabel(side.team)}'s results`} none={`No finished match yet. The ${teamLabel(side.team)}'s results show here after the first one.`} onRetry={() => setNonce((n) => n + 1)} testid="my-side-none"/>
        : <>
          <Figures testid="my-side-figures" label={`${teamLabel(side.team)}'s results`} of={[["Matches", all.played], ["Won", all.won], ["Lost", all.lost], ...(all.other ? [["Other", all.other]] : [])]}/>
          {seasons.map((s) => (
            <div key={s.season} data-testid="my-side-season" style={{ display: "grid", gap: "6px", paddingTop: T.space.sm }}>
              <Line><strong style={{ fontWeight: 600 }}>{s.season}</strong> · {count(s.played, "match", "matches")} · won {s.won} · lost {s.lost}{s.other ? ` · other ${s.other}` : ""}</Line>
              <Strip rows={read.rows.filter((r) => r.season === s.season && r.result)}/>
            </div>
          ))}
          <Line quiet>One square a match, the newest on the right: filled is won, open is lost, half is a tie, a draw or no result. Limited-overs matches only.</Line>
        </>}
    </Card>
  );
}

function Sessions({ role, name }) {
  const [nonce, setNonce] = useState(0);
  const read = useLive("training", role, nonce);
  const led = sessionsLedBy(read.rows, { id: "", name, live: true });
  return (
    <Card label="Sessions led" testid="my-sessions">
      {waiting(read) ? <Shape what="your sessions" tall={48}/> : led.length
        ? <><Line strong>{count(led.length, "session")}</Line><Line quiet>{led[0].title ? `Latest: ${led[0].title}, ${humanDay(led[0].date)}` : `Latest: ${humanDay(led[0].date)}`}</Line></>
        : <NoneOr read={read} what="your sessions" none="No sessions in your name yet. Plan one in Training and it counts here." onRetry={() => setNonce((n) => n + 1)} testid="my-sessions-none"/>}
    </Card>
  );
}

/** The matches he has scored or stood in, and what is next. */
function Duties({ role, me, onOpenMatch }) {
  const [nonce, setNonce] = useState(0);
  const again = () => setNonce((n) => n + 1);
  const read = useLive("officials", role, nonce), next = useLive("my_match_duties", role, nonce);
  const { rows: matches } = useLive("matches", role, nonce);
  const rec = officialRecord(`p:${me}`, read.rows.filter((r) => r.personId === me).map((r) => ({ ...r, officialId: null })), matches);
  const done = rec.appointments.filter((a) => a.status === "complete");
  const scored = done.filter((a) => /scorer/.test(a.duty)).length, stood = done.filter((a) => /umpire/.test(a.duty)).length, other = done.length - scored - stood;
  const coming = next.rows.filter((d) => d.status !== "complete" && d.starts_at).sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at))).slice(0, 5);
  return (
    <>
      {waiting(read) ? <Shape what="your matches" tall={96}/> : done.length > 0
        ? <Figures testid="my-duties-figures" label="Matches you have worked" of={[...(scored ? [["Scored", scored]] : []), ...(stood ? [["Umpired", stood]] : []), ...(other ? [["Other duties", other]] : []), ...(rec.grounds.length ? [["Grounds", rec.grounds.length]] : [])]}/>
        : <Card testid="my-duties-new"><NoneOr read={read} what="your matches" none="Your first finished match is counted here, with its season and its ground." onRetry={again} testid="my-duties-none"/></Card>}
      <Card label="Next for you" testid="my-duties-next">
        {waiting(next) ? <Shape what="your next duties" tall={48} rows={2}/> : coming.length
          ? coming.map((d) => (
            <OpenRow key={d.id} tone={T.brand.green} testid="my-duty" onClick={() => onOpenMatch(d.match_id)} aside={dutyWord(d.duty)}>
              <span style={{ fontWeight: 600 }}>{d.home} v {d.opponent}</span>
              <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>{[dayMonthYear(d.starts_at), d.ground].filter(Boolean).join(" · ")}</span>
            </OpenRow>))
          : <NoneOr read={next} what="your next duties" none="Nothing waiting for you. A match you are given shows here." onRetry={again} testid="my-duties-next-none"/>}
      </Card>
      {rec.bySeason.length > 0 && <Card label="By season" testid="my-duties-seasons">{rec.bySeason.map((s) => (
        <Line key={s.season}><strong style={{ fontWeight: 600 }}>{s.season}</strong> · {count(s.n, "match", "matches")} · {Object.entries(s.duties).map(([d, n]) => `${dutyWord(d).toLowerCase()} ${n}`).join(", ")}</Line>))}</Card>}
    </>
  );
}

function Grounds({ role, schools }) {
  const [nonce, setNonce] = useState(0);
  const read = useLive("grounds", role, nonce);
  const mine = read.rows.filter((g) => schools.includes(g.school ?? g.schoolId));
  return (
    <Card label="Your grounds" testid="my-grounds">
      {waiting(read) ? <Shape what="your grounds" tall={48} rows={2}/> : mine.length
        ? mine.map((g) => <Line key={g.id} testid="my-ground">{g.name}</Line>)
        : <NoneOr read={read} what="your grounds" none="No grounds yet. Your school's grounds show here once the office adds them." onRetry={() => setNonce((n) => n + 1)} testid="my-grounds-none"/>}
    </Card>
  );
}

/** Her own children, each leading to his career. */
function Children({ role, onNav }) {
  const [nonce, setNonce] = useState(0);
  const read = useLive("my_children", role, nonce);
  const kids = read.rows.filter((k) => k.standing !== "left" && k.linked !== false);
  if (waiting(read)) return <Shape what="your children" tall={60} rows={2}/>;
  if (!kids.length) return <Card testid="my-children-none-card"><NoneOr read={read} what="your children" none="No child is linked to you yet. The school office links you." onRetry={() => setNonce((n) => n + 1)} testid="my-children-none"/></Card>;
  return <div data-testid="my-children" style={{ display: "grid", gap: T.space.sm }}>{kids.map((k) => (
    <OpenRow key={k.id} tone={T.brand.green} testid="my-child" onClick={() => { doorTo(k.id, "career"); onNav("family"); }}>
      <span style={{ fontWeight: 600 }}>{k.name}</span>
      <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>{[k.schoolName, k.team && teamLabel(k.team)].filter(Boolean).join(" · ")}</span>
      <span style={{ ...T.role.body, fontSize: "14px", fontWeight: 600, color: T.brand.accentText }}>{callName(k.name, k.knownAs)}&apos;s career</span>
    </OpenRow>))}</div>;
}

function Papers({ role }) {
  const [nonce, setNonce] = useState(0);
  const read = useLive("my_clearances", role, nonce);
  if (waiting(read)) return <Shape what="your papers" tall={48} rows={2}/>;
  return (
    <Card testid="my-papers">
      {read.rows.length ? read.rows.map((c) => (
        <div key={c.id} data-testid="my-paper" data-status={c.status} style={{ display: "grid", gap: "2px", padding: `${T.space.xs} 0` }}>
          <Line strong>{String(c.kindLabel ?? "").replace(/^./, (x) => x.toUpperCase())}</Line>
          <Line>{paperWords(c, dayMonthYear)}</Line>
          <Line quiet>{[c.issuedOn ? `Given ${dayMonthYear(c.issuedOn)}` : null, c.schoolName].filter(Boolean).join(" · ")}</Line>
        </div>)) : <NoneOr read={read} what="your papers" none="No clearance or certificate on record yet. The school office adds yours when it has seen them." onRetry={() => setNonce((n) => n + 1)} testid="my-papers-none"/>}
    </Card>
  );
}

/** @param {{ role: string, name: string, onNav: (k: string, section?: string | null) => void, onOpen: (kind: string, id: string) => void }} p */
export function AdultProfile({ role, name, onNav, onOpen }) {
  const who = profile(), live = signedIn(), as = live ? who?.assignments ?? [] : [];
  const roles = [...new Set(as.map((a) => a.role))], sides = sidesLed(as), since = hereSince(as);
  const parent = roles.includes("guardian"), works = roles.some((r) => STANDS.includes(r)), keeps = roles.some((r) => KEEPS.includes(r));
  // The schools he works at; a parent alone is at her child's.
  const at = as.filter((a) => a.school && !["guardian", "player", "selfaccess"].includes(a.role));
  const schools = [...new Map((at.length ? at : as).filter((a) => a.school).map((a) => [a.school, a.schoolName])).entries()];
  const staff = roles.some((r) => !["guardian", "player", "selfaccess", "spectator", "enquiry"].includes(r));
  const reach = useNav(role), follows = roles.length > 0 && roles.every((r) => ["spectator", "enquiry"].includes(r));
  const parts = /** @type {[string, string, string, import("react").ReactNode][]} */ ([]);
  if (sides.length) parts.push(["sides", sides.length === 1 ? "My side" : "My sides", sides.length === 1 ? "My side" : "My sides", (
    <>{sides.map((s) => <SideBlock key={`${s.school}|${s.team}`} side={s} role={role} several={schools.length > 1}/>)}
      <Sessions role={role} name={name}/></>)]);
  if (works) parts.push(["matches", "My matches", "My matches", <Duties key="d" role={role} me={String(who?.user?.id ?? "")} onOpenMatch={(id) => onOpen("matches", id)}/>]);
  if (live && hasWork(roles)) parts.push(["work", follows ? "Following" : "My work", follows ? "Who you follow" : "My work", <Work key="w" role={role} roles={roles} name={name} assignments={as} schools={schools} reach={reach} onNav={onNav} onOpen={onOpen}/>]);
  if (keeps) parts.push(["grounds", "My grounds", "My grounds", <Grounds key="g" role={role} schools={schools.map(([id]) => id)}/>]);
  if (parent) parts.push(["children", "My children", "My children", <Children key="c" role={role} onNav={onNav}/>]);
  // A school's office keeps its adults' papers: nobody without a school is told he has none.
  if (staff && at.length && !roles.some((r) => ["superadmin", "platformadmin"].includes(r))) parts.push(["papers", "My papers", "My papers", <Papers key="p" role={role}/>]);
  parts.push(["account", "My account", "My account", (
    <div key="a" style={{ display: "grid", gap: T.space.sm }}>
      <OpenRow tone={T.line.strong} testid="my-account-notices" onClick={() => onNav(parent && roles.length === 1 ? "notices" : "notifications")}><span style={{ ...T.role.body, fontWeight: 600 }}>Notices</span><span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>What SCRBRD has told you</span></OpenRow>
      <OpenRow tone={T.line.strong} testid="my-account-settings" onClick={() => onNav("settings")}><span style={{ ...T.role.body, fontWeight: 600 }}>Settings</span><span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>How you sign in, what reaches you, light or dark, your devices</span></OpenRow>
    </div>)]);
  return (
    <Page testid="my-profile">
      <ProfileHead whose={profile()?.user?.id ?? null} change={live} adult picture={pictureFor(roles.length ? roles : [role])} name={name || "My profile"} lines={live ? rolesHeld().map((r) => r.words) : [whatHeIs(role)]} facts={schools.map(([, n]) => n).filter((n) => !live || !rolesHeld().some((r) => r.words.includes(String(n))))}
        since={since ? `Here since ${dayMonthYear(since)}` : null}/>
      {!live && <Card testid="my-profile-demo"><Line>Sign in to see your own page. The demo has no real people.</Line></Card>}
      <Jumps to={parts.map(([id, word]) => [id, word])}/>
      {parts.map(([id, , title, body]) => <Part key={id} id={id} title={title}>{body}</Part>)}
    </Page>
  );
}
