/**
 * A PLAYER'S WHOLE CAREER ON ONE PAGE (Kameel, 30 Dec 2026: "I couldn't show them a players entire career").
 *
 * One scroll, no hidden tabs: who he is, his figures on the board, the match he is in, every season, every innings he
 * has batted and every one he has bowled in, his best, his honours, how he gets out, his wheel. The row under the
 * header jumps to each part. The same page for the boy himself, his family and the staff who may open him: every
 * block asks a read that already answers that reader, and is left out, or says why, where it does not. No figure here
 * is wider than the read behind it, no block compares him with another boy, and nothing calls a figure good or bad.
 *
 * Speed is part of it: the header is drawn from what the page was handed, each block has its own shape while it
 * loads and arrives alone, and one that fails says so with Try again and takes nothing else down.
 */
import { Suspense, useEffect, useRef, useState } from "react";
import { lazyAgain } from "../../lib/lazyAgain.jsx";
import { T } from "../../design/tokens.js";
import { useBoyRead, useLive } from "../../lib/live.js";
import { isTheirs, opponentOf } from "../../lib/family.js";
import { withOpponents } from "../../lib/matchCentre.js";
import { dayMonthYear, honourWords, isSealed, isWithdrawn, seasonOnce } from "../../lib/recognitionWords.js";
import { readState } from "../../lib/readState.js";
import { oversWords, rateOrCount, seasonLine } from "../../lib/figureWords.js";
import { battingLines, bestWithBall, boardOf, bowlingLines, capOf, careerInFull, figureOf, firstDay, isNew, howOutWords, landmarks, recordWords, sinceWords } from "../../lib/careerPage.js";
import { Bar } from "../../ui/charts/kit.jsx";
import { Icon } from "../../ui/icons.jsx";
import { SealMark } from "../../ui/sealMark.jsx";
import { Action, Card, Line, NoneOr, OpenRow } from "../family/parts.jsx";
import { isCovered } from "../../lib/secondStep.js";
import { CoveredWhere } from "../../ui/covered.jsx";
import { PersonalBests } from "../family/bests.jsx";
import { TopScoresList, titleFor } from "../topscores.jsx";
import { topScores } from "../../lib/stands.js";
import { SeasonTrend } from "../seasontrend.jsx";
import { AgainstKinds, AgainstSchools, SkillsShape, useRadar } from "./charts.jsx";
import { FoldSources } from "../../ui/sourceLine.jsx";
import { ProfileBanner } from "./banner.jsx";
import { AskHand, ChangeHand, useOwnHand } from "./ownHand.jsx";
import { lastSetWords, withHand } from "../../lib/ownHand.js";
import { familyOf, shotsHeldFrom, toldOfHand } from "../../lib/held.js";
import { HELD_LINE } from "../../lib/shotsHeld.js";
import { Scoreboard } from "./scoreboard.jsx";
import { Story } from "./story.jsx";
import { bowlsByTrade, doneOf, handsOf, drawnAs, leadsWith, partsOf } from "../../lib/careerStory.js";
import { pictureByPlay, pictureByScene } from "../../lib/personPicture.js";
import { bowlWords } from "../../lib/squadAnswers.js";
import { teamLabel } from "@scrbrd/policy/teams";
import { callName, pictureOfPlayer } from "../../lib/myWork.js";

const CareerWagonWheel = lazyAgain(() => import("../ProfilesView.jsx").then((m) => ({ default: m.CareerWagonWheel })));
const DismissalMethodCard = lazyAgain(() => import("../ProfilesView.jsx").then((m) => ({ default: m.DismissalMethodCard })));

/** How many innings are drawn before "Show all". */
const FIRST = 10;
/** While his side is playing, his innings are asked for again this often: the read is his whole career's, so not every ball. */
const AGAIN_MS = 45_000;
const hand = (/** @type {string | null | undefined} */ h) => (h === "L" ? "Left-hand bat" : h === "R" ? "Right-hand bat" : null);
/** How he bowls, in the words there are: "Bowls right-arm fast", "Bowls fast" where nobody has said the arm; null where nothing is known. */
export const howHeBowls = (/** @type {any} */ b) => {
  if (b.noBowl) return "Doesn't bowl";
  const pace = { F: "fast", M: "medium", S: "spin" }[/** @type {"F"} */ (b.bowlStyle)];
  return b.bowlArm && pace ? `Bowls ${bowlWords(b.bowlArm, b.bowlStyle).toLowerCase()}` : pace ? `Bowls ${pace}` : b.bowlArm === "R" ? "Bowls right-arm" : b.bowlArm === "L" ? "Bowls left-arm" : null;
};
/** Who he is on the field, in a line or two: his shirt and what he does first, a keeper's gloves and a bowler's bowling before the bat. */
export const factsOf = (/** @type {any} */ b, /** @type {string | null} */ captain) => {
  const shirt = b.squadNo != null && b.squadNo !== "" ? `Shirt ${b.squadNo}` : null, bat = hand(b.batHand), ball = howHeBowls(b);
  const lines = /keep/i.test(b.role ?? "") ? [[captain, shirt, "Wicket-keeper"], [bat, ball]] : /bowl/i.test(b.role ?? "") && ball ? [[captain, shirt, ball], [bat]] : [[captain, shirt, bat], [ball]];
  return lines.map((l) => l.filter(Boolean).join(" · "));
};
const answered = (/** @type {any} */ read) => ["ok", "empty"].includes(readState(read, { what: "" }).state);
const waiting = (/** @type {any} */ read) => read.loading && !read.rows.length;

/** A block's own shape while its read is coming: its size, on its own surface, and nothing written on it but for a reader who listens. */
export function Shape({ tall = 88, rows = 1, what }) {
  return (
    <div role="status" aria-label={`Loading ${what}`} data-testid="profile-shape" style={{ display: "grid", gap: T.space.sm }}>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} aria-hidden="true" style={{ display: "block", height: `${tall}px`, borderRadius: T.radius.md, background: T.surface.interactive, opacity: 1 - i * 0.18 }}/>
      ))}
    </div>
  );
}

/** A figure, what it was made of, and the way to that scorecard. */
function LineRow({ big, sub, title, small, value, max, kind, onOpen, testid, data }) {
  const inner = (
    <span style={{ display: "grid", gridTemplateColumns: "minmax(58px, auto) minmax(0, 1fr) auto", gap: `6px ${T.space.md}`, alignItems: "center", width: "100%", textAlign: "left" }}>
      <span style={{ fontFamily: T.type.body, fontSize: "24px", lineHeight: 1.1, fontWeight: 700, letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums", color: T.content.primary, whiteSpace: "nowrap" }}>{big}{sub}</span>
      <span style={{ display: "grid", gap: "1px", minWidth: 0 }}>
        <span style={{ fontFamily: T.type.body, fontSize: "15px", lineHeight: 1.3, fontWeight: 600, color: T.content.primary, overflowWrap: "anywhere" }}>{title}</span>
        <span style={{ fontFamily: T.type.body, fontSize: "13px", lineHeight: 1.4, color: T.content.secondary, overflowWrap: "anywhere" }}>{small}</span>
      </span>
      {onOpen ? <Icon name="chevron-down" style={{ transform: "rotate(-90deg)", color: T.content.tertiary }}/> : <span/>}
      <span style={{ gridColumn: "1 / -1" }}><Bar value={value} max={max} kind={kind} lit/></span>
    </span>
  );
  const box = { display: "flex", alignItems: "center", width: "100%", minHeight: `${T.floor.target}px`, padding: `${T.space.sm} 0`, background: "transparent", border: "none", color: "inherit" };
  return (
    <li data-testid={testid} {...data}>
      {onOpen ? <button type="button" onClick={onOpen} className="os-state" style={{ ...box, cursor: "pointer" }}>{inner}</button> : <span style={box}>{inner}</span>}
    </li>
  );
}

/** A long list, ten first, then all of it. The count is in the button, so nobody wonders how many there are. */
function Long({ rows, draw, noun, testid }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul data-testid={testid} style={{ listStyle: "none", margin: 0, padding: 0 }}>{(all ? rows : rows.slice(0, FIRST)).map(draw)}</ul>
      {rows.length > FIRST && (
        <div><Action testid={`${testid}-all`} onClick={() => setAll(!all)}>{all ? `Show the last ${FIRST}` : `Show all ${rows.length}${noun ? ` ${noun}` : ""}`}</Action></div>
      )}
    </>
  );
}

/** Each season, newest first: his runs and his wickets as bars on their own scales, and the figures under them. */
function Seasons({ rows, voice, bowledIn }) {
  const runs = Math.max(1, ...rows.map((s) => s.runs ?? 0)), wkts = Math.max(1, ...rows.map((s) => s.wkts ?? 0));
  return rows.map((s) => {
    const said = seasonLine(s, voice, { plain: true });
    return (
      <div key={s.season ?? "?"} data-testid="passport-season" data-season={s.season} style={{ display: "grid", gap: "6px", padding: `${T.space.sm} 0`, borderTop: `1px solid ${T.line.subtle}` }}>
        <h3 style={{ ...T.role.title.md, fontSize: "16px", color: T.content.primary, margin: 0 }}>{s.season}{s.currentSeason && <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}> · this season</span>}</h3>
        {s.innings > 0 && <><Bar value={s.runs} max={runs} kind="bat" lit/>
          <p data-testid="passport-season-bat" style={{ ...T.role.body, fontSize: "15px", color: T.content.primary, margin: 0 }}>{said.bat}</p></>}
        {(s.ballsBowled > 0 || bowledIn.has(String(s.season))) && <><Bar value={s.wkts ?? 0} max={wkts} kind="bowl" lit/>
          <p data-testid="passport-season-bowl" style={{ ...T.role.body, fontSize: "15px", color: T.content.primary, margin: 0 }}>{said.bowl ? [said.bowl, said.econ].filter(Boolean).join(" · ") : "Bowled, and no ball that counts in an over yet"}</p></>}
        {(s.inningsKept > 0 || s.keepingCatches > 0 || s.stumpings > 0) && <p data-testid="passport-season-keep" style={{ ...T.role.body, fontSize: "15px", color: T.content.primary, margin: 0 }}>
          {[`Kept wicket in ${s.inningsKept} innings`, s.keepingCatches > 0 && `${s.keepingCatches} caught behind`, s.stumpings > 0 && `${s.stumpings} ${s.stumpings === 1 ? "stumping" : "stumpings"}`].filter(Boolean).join(" · ")}</p>}
        {(s.catches > 0 || s.runOuts > 0) && <Line quiet>{[s.catches > 0 && `${s.catches} ${s.catches === 1 ? "catch" : "catches"}`, s.runOuts > 0 && `${s.runOuts} ${s.runOuts === 1 ? "run out" : "run outs"}`].filter(Boolean).join(" · ")}</Line>}
      </div>
    );
  });
}

/** One honour or cap: its season, or a cap's first day; then what it was given for, and whether the public board has it. */
export function HonourLine({ h }) {
  if (isWithdrawn(h)) return <Line quiet testid="passport-honour-withdrawn">{honourWords(h)}</Line>;
  const cap = h.family === "cap", when = seasonOnce(h) || (h.season || !h.on ? null : `${cap ? "first " : ""}${dayMonthYear(h.on)}`);
  const more = [h.citation, h.isPublic && !cap ? "On the public board" : null].filter(Boolean).join(" · ");
  return <div data-testid="passport-honour"><Line>{[h.label, when].filter(Boolean).join(" · ")}</Line>{more && <Line quiet>{more}</Line>}</div>;
}

/** Caps, honours and firsts: what he was given, and each milestone with the match it came in. */
function Honours({ boy, role, matches, self, first, bat, bowl, against }) {
  const [nonce, setNonce] = useState(0);
  const read = useLive("recognition", role, nonce, { playerId: boy.id });
  const rec = withOpponents(read.rows, matches), miles = landmarks({ miles: rec.filter((r) => r.family === "milestone"), bat, bowl, sealed: isSealed }), honours = rec.filter((r) => r.family !== "milestone");
  const again = () => setNonce((n) => n + 1), your = self ? "your" : "his", you = self ? "you" : "he";
  if (waiting(read)) return <Shape what={`${your} honours`} tall={72} rows={2}/>;
  return (
    <>
      <Card label="Honours and caps" testid="passport-honours">
        {honours.length ? honours.map((h, i) => (<HonourLine key={`${h.family}-${h.kind}-${i}`} h={h}/>
        )) : <NoneOr read={read} what={`${your} honours`} none={`No honours yet. They show here when ${you} ${self ? "earn" : "earns"} one.`} onRetry={again} testid="passport-honours-none"/>}
      </Card>
      <Card label="Firsts and milestones" testid="passport-milestones">
        {miles.length ? <>{miles.map((m) => (
          <Line key={m.key} testid="passport-milestone">
            {m.sealed != null && <SealMark sealed={m.sealed} testid="passport-milestone-seal"/>}{" "}
            <strong style={{ fontWeight: 600 }}>{m.words}</strong>{m.opponent ? ` · v ${m.opponent}` : m.matchId && against({ matchId: m.matchId }) ? ` · ${against({ matchId: m.matchId })}` : ""}{m.on ? ` · ${dayMonthYear(m.on)}` : ""}
            {m.sealed === false && miles.some((x) => x.sealed) && <span className="sr-only"> · not yet confirmed</span>}
          </Line>))}
          {miles.some((m) => m.sealed === false) && <Line quiet testid="passport-milestone-source">{miles.some((m) => m.sealed) ? "Those with an open star are counted" : "Counted"} from the scorer&apos;s book; not yet confirmed.</Line>}
        </> : <NoneOr read={read} what={`${your} milestones`} none={`No milestones yet. They show here when ${you} ${self ? "reach" : "reaches"} one.`} onRetry={again} testid="passport-milestones-none"/>}
      </Card>
      <PersonalBests role={role} playerId={boy.id} who={self ? "Your" : `${first}'s`} testid="passport-bests"/>
      <RecordLines boy={boy} role={role} self={self}/>
    </>
  );
}

/** Each line of his record with who confirmed it and when: a tap away, because the figures themselves are above. */
function RecordLines({ boy, role, self }) {
  const [nonce, setNonce] = useState(0);
  const [open, setOpen] = useState(false);
  const read = useLive("passport", role, nonce, { playerId: boy.id });
  if (isCovered(read)) return <Card testid="passport-card"><CoveredWhere from={read} compact onRetry={() => setNonce((n) => n + 1)} testId="passport-covered"/></Card>;
  if (!read.rows.length) return null;
  const sure = read.rows.filter((l) => l.confidence === "verified").length;
  return (
    <Card testid="passport-card">
      <OpenRow testid="passport-card-open" onClick={() => setOpen(!open)}>
        <span style={{ fontWeight: 600 }}>Who confirmed {self ? "your" : "his"} record</span>
        <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>{read.rows.length} {read.rows.length === 1 ? "line" : "lines"}{sure ? `, ${sure} confirmed by a person` : ", from the match record"}</span>
      </OpenRow>
      {open && read.rows.map((l, i) => (
        <div key={`${l.family}-${l.label}-${i}`} data-testid={`passport-${l.family}`} style={{ display: "grid", gap: "2px", padding: `${T.space.sm} 0`, borderTop: `1px solid ${T.line.subtle}` }}>
          <Line><strong style={{ fontWeight: 600 }}>{l.label}</strong>{l.value ? ` · ${l.value}` : ""}</Line>
          <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary, overflowWrap: "anywhere" }}>{recordWords(l, dayMonthYear)}</span>
        </div>))}
    </Card>
  );
}

/** Every career figure in one quiet place, batting, bowling, then the field (lib/careerPage.js careerInFull). */
function InFull({ career, seasons, bowls }) {
  return (
    <Card label="Career in full" testid="profile-full" weight="quiet">
      {careerInFull(career, seasons, rateOrCount, bowls).map((g) => (
        <section key={g.title} aria-label={g.title} data-testid={`profile-full-${g.title.toLowerCase().replace(/ /g, "-")}`} style={{ display: "grid", gap: T.space.sm, paddingTop: T.space.xs }}>
          <h3 style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, margin: 0 }}>{g.title}</h3>
          <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(104px, 1fr))", gap: T.space.md }}>
            {g.rows.map(([k, v]) => (
              <div key={k} style={{ display: "grid", gap: "2px", minWidth: 0, alignContent: "start" }}>
                <dd data-figure={k} style={{ ...(/^[\d.]+$/.test(v) ? { fontFamily: T.type.body, fontSize: "22px", lineHeight: 1.2, fontWeight: 700, fontVariantNumeric: "tabular-nums", letterSpacing: "-0.01em", color: T.content.primary } : { ...T.role.body, fontSize: "14px", color: T.content.secondary }), margin: 0, order: 1 }}>{v}</dd>
                <dt style={{ ...T.role.label, color: T.content.secondary, order: 2 }}>{k}</dt>
              </div>))}
          </dl>
        </section>))}
    </Card>
  );
}

/** A boy who has not played on SCRBRD yet: what this page becomes, in words. Never a wall of dashes. */
function NewBoy({ self, first, played = false }) {
  const it = [["bat", "Every innings", self ? "Your score, the balls you faced and how you were out, from your first match on." : `${first}'s score, the balls he faced and how he was out, from his first match on.`],
    ["target", "Every spell", self ? "Your overs, your runs and your wickets." : "His overs, his runs and his wickets."],
    ["award", "Firsts and honours", self ? "Your first cap, your first wicket, your first fifty." : "His first cap, his first wicket, his first fifty."]];
  return (
    <Card weight="lead" testid="profile-new">
      <h2 style={{ ...T.role.title.md, color: T.content.primary, margin: 0 }}>{played ? (self ? "Your figures start with your first innings or over" : `${first}'s figures start with his first innings or over`) : self ? "Your career starts with your first match" : `${first}'s career starts with his first match`}</h2>
      <Line>{played ? `${self ? "You have" : "He has"} been on the team sheet. ` : ""}As soon as a scorer puts {self ? "you" : "him"} in {played ? "to bat or bowl" : "a match"}, it is kept here, for as long as {self ? "you play" : "he plays"}.</Line>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: T.space.md }}>
        {it.map(([icon, head, words]) => (
          <li key={head} style={{ display: "grid", gridTemplateColumns: "24px minmax(0, 1fr)", gap: T.space.md }}>
            <span aria-hidden="true" style={{ fontSize: "20px", color: T.brand.accentText, display: "flex", paddingTop: "2px" }}><Icon name={icon}/></span>
            <span style={{ display: "grid", gap: "2px" }}><strong style={{ ...T.role.body, fontWeight: 600, color: T.content.primary }}>{head}</strong><Line quiet>{words}</Line></span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** A part of the page: its heading, where the jump links land, and what is in it. */
export function Part({ id, title, children }) {
  return (
    <section id={`profile-${id}`} aria-labelledby={`profile-${id}-h`} data-testid={`profile-part-${id}`} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.md, scrollMarginTop: "64px", paddingTop: T.space.md }}>
      <h2 id={`profile-${id}-h`} tabIndex={-1} style={{ ...T.role.title.md, color: T.content.primary, margin: 0, outline: "none" }}>{title}</h2>
      {children}
    </section>
  );
}

/** The jump links: under the header, and kept at the top while the page is read. They scroll sideways where they do not fit. */
export function Jumps({ to }) {
  const go = (/** @type {string} */ id) => {
    const h = document.getElementById(`profile-${id}-h`);
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    h?.closest("section")?.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
    h?.focus({ preventScroll: true });
  };
  if (to.length < 2) return null;
  return (
    <nav aria-label="On this page" data-testid="profile-jumps" style={{ position: "sticky", top: 0, zIndex: 2, background: T.surface.canvas, borderBottom: `1px solid ${T.line.normal}` }}>
      <div style={{ display: "flex", gap: T.space.xs, overflowX: "auto", scrollbarWidth: "none" }}>
        {to.map(([id, word]) => (
          <button key={id} type="button" onClick={() => go(id)} data-testid={`profile-jump-${id}`} className="os-state"
            style={{ flex: "0 0 auto", minHeight: "44px", minWidth: "44px", padding: `0 ${T.space.md}`, background: "transparent", border: "none", cursor: "pointer", color: T.content.secondary, ...T.role.control, fontSize: "15px" }}>{word}</button>
        ))}
      </div>
    </nav>
  );
}

/** Who he is, at once, on the green with a player doing what he does: from the row the page was handed, before any figure has come. */
export function ProfileHead({ name, picture = "matches", lines, facts = [], since = null, own = pictureByScene(picture), whose = null, change = false, board = false, adult = false, onFacts = null, factsSet = null, testid = "profile-head" }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.sm }}>
      <ProfileBanner testid={testid} name={name} scene={picture} lines={lines.filter(Boolean)} facts={facts.filter(Boolean)} own={own} whose={whose} change={change} board={board} adult={adult} onFacts={onFacts} factsSet={factsSet}/>
      {since != null && <span data-testid="profile-since" style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary, minHeight: "21px" }}>{since}</span>}
    </div>
  );
}

/**
 * The page.
 * @param {{ boy: any, role: string, self?: boolean, captain?: string | null, head?: boolean, onOpenMatch?: ((id: string) => void) | null,
 *   now?: import("react").ReactNode, skills?: import("react").ReactNode, more?: [string, string, string, import("react").ReactNode][] }} p
 *   boy      his row in the players read, as this reader has it
 *   captain  "Captain" or "Vice-captain", where this reader is told it
 *   head     false where the screen around it has already said who he is
 *   now      the match he is in, drawn by the caller; `more`: parts of the caller's own: id, jump word, heading, body
 */
export function CareerPage({ boy: row, role, self = false, captain = null, head = true, onOpenMatch = null, now = null, skills = null, more = [] }) {
  const [nonce, setNonce] = useState(0);
  const again = () => setNonce((n) => n + 1);
  // How he bats and bowls, as he or whoever may says it on this page (db/261): what he has just said is what the page says.
  const family = !self && familyOf().has(row.id), own = useOwnHand(row.id, self || family || toldOfHand(row)), boy = withHand(row, own.hand);
  const [changing, setChanging] = useState(false);
  const careerAll = useLive("career", role, nonce, { playerId: boy.id });
  const seasonsAll = useLive("career_by_season", role, nonce, { playerId: boy.id });
  const lineRead = useBoyRead("innings_by_season", role, boy.id, nonce);
  const figRead = useBoyRead("innings_figures", role, boy.id, nonce);
  const fieldRead = useBoyRead("fielding_by_match", role, boy.id, nonce);
  const { rows: matches } = useLive("matches", role, nonce);
  // His caps from the read his honours are drawn from: the ledger of the whole side took a pupil ten seconds over three seasons.
  const honoured = useLive("recognition", role, 0, { playerId: boy.id });
  const breakdown = useLive("dismissal_breakdown", role);
  const radar = useRadar(role, boy.id);
  const shots = useLive("player_shot_points", role, 0, { playerId: boy.id });
  const placed = shots.rows.some((r) => r.theta != null || r.seg != null);
  const career = careerAll.rows.find((r) => r.id === boy.id) ?? null;
  const seasons = seasonsAll.rows.filter((r) => r.id === boy.id).sort((a, b) => String(b.season ?? "").localeCompare(String(a.season ?? "")));
  const cap = capOf(honoured.rows, boy.team);
  // What a read last gave is kept while it is asked again, and while a second try fails.
  const kept = useRef(/** @type {{ of: string, bat: any[] | null, figs: any[] | null }} */ ({ of: boy.id, bat: null, figs: null }));
  if (kept.current.of !== boy.id) kept.current = { of: boy.id, bat: null, figs: null };
  if (answered(lineRead)) kept.current.bat = lineRead.rows;
  if (answered(figRead)) kept.current.figs = figRead.rows;
  const lines = kept.current.bat, figs = kept.current.figs;
  const bat = lines ? battingLines(lines, figs ?? []) : null, bowl = figs ? bowlingLines(figs) : null;
  const live = new Set(matches.filter((m) => m.status === "live").map((m) => m.id));
  // His side is playing, or he is in a match that is: his first over, or the gloves he is handed, comes in without a reload.
  const playing = matches.some((m) => m.status === "live" && isTheirs(m, boy))
    || (live.size > 0 && [...(bat ?? []), ...(bowl ?? []), ...fieldRead.rows].some((r) => live.has(r.matchId)));
  useEffect(() => {
    if (!playing) return undefined;
    const t = setInterval(() => { if (!document.hidden) again(); }, AGAIN_MS);
    return () => clearInterval(t);
  }, [playing]);

  const his = self ? "your" : "his", he = self ? "you" : "he", voice = self ? "self" : "family", first = callName(boy.name, boy.knownAs);
  const done = answered(careerAll) && answered(seasonsAll) && answered(lineRead) && answered(figRead);
  // A reader whose school figures are his to read, and whose innings lines are not (READERS_child_data.md): those parts are not drawn.
  const blocked = done && !bat?.length && !bowl?.length && !!career && (career.innings > 0 || career.ballsBowled > 0);
  const fresh = done && !blocked && isNew({ career, seasons, bat: bat ?? [], bowl: bowl ?? [] });
  const board = boardOf({ career, seasons: answered(seasonsAll) ? seasons : null, bat, bowl });
  const field = handsOf(seasons, "field"), keep = handsOf(seasons, "keep"), settled = !!bat && !!bowl && answered(careerAll) && !waiting(seasonsAll);
  // He has not batted only once every read has said so: until then the board keeps its batting row's place.
  const batted = !settled || bat.length > 0 || Number(career?.innings ?? 0) > 0;
  const opens = leadsWith(boy.role, settled && batted ? [true] : bat ?? [], blocked && !batted ? [{ wickets: career?.wkts ?? 0, balls: career?.ballsBowled ?? 0 }] : bowl ?? [], settled ? { field, keep } : {});
  const drawn = drawnAs(boy.role, opens, batted);
  // Asked once: what he has done with the ball and the gloves, for every part below.
  const { bowls, keeps } = doneOf({ bowl: blocked ? null : bowl ?? [], seasons, career }), turns = partsOf({ role: boy.role, bowls, keeps });
  // Nobody's page says anything of bowling until he has bowled, in a jump link or a heading; a read that failed is still said.
  const withBall = bowls || (!bowl && !waiting(figRead));
  const byId = new Map(matches.map((m) => [m.id, m]));
  const against = (/** @type {any} */ r) => { const m = byId.get(r.matchId); return m ? `v ${opponentOf(m, { school: boy.school, team: boy.team })}` : "Opponent not on your fixtures"; };
  const open = (/** @type {any} */ r) => (onOpenMatch && byId.has(r.matchId) ? () => onOpenMatch(r.matchId) : null);
  const ballsOf = (/** @type {number | null} */ n) => (n == null ? "balls not recorded" : `${n} ${n === 1 ? "ball" : "balls"}`);
  const batRow = (/** @type {any} */ max) => (/** @type {any} */ r) => (
    <LineRow key={`${r.matchId}:${r.innings}`} testid="profile-innings-row" data={{ "data-runs": r.runs }} big={r.runs} sub={!r.out && <><span aria-hidden="true">*</span><span className="sr-only"> not out</span></>}
      title={against(r)} small={[ballsOf(r.ballsFaced), live.has(r.matchId) && !r.out ? "in now" : howOutWords(r), r.startsAt ? dayMonthYear(r.startsAt) : null].filter(Boolean).join(" · ")}
      value={r.runs} max={max} kind="bat" onOpen={open(r)}/>
  );
  const bowlRow = (/** @type {string} */ id) => (/** @type {any} */ r) => (
    <LineRow key={`${r.matchId}:${r.innings}`} testid={id} data={{ "data-wickets": r.wickets ?? 0 }} big={figureOf(r)} sub={null} title={against(r)}
      small={[r.balls == null ? "overs not recorded" : `${oversWords(r.balls)} ${r.balls === 6 ? "over" : "overs"}`, r.startsAt ? dayMonthYear(r.startsAt) : null].filter(Boolean).join(" · ")}
      value={r.wickets ?? 0} max={Math.max(1, ...(bowl ?? []).map((b) => b.wickets ?? 0))} kind="bowl" onOpen={open(r)}/>
  );
  const best = bestWithBall(bowl ?? []), tops = bat?.length ? topScores(bat, live) : null;
  const honoursPart = /** @type {[string, string, string, import("react").ReactNode]} */ (["honours", "Honours", "Caps, honours and firsts", <Honours key="h" boy={boy} role={role} matches={matches} self={self} first={first} bat={bat ?? []} bowl={bowl ?? []} against={(r) => (byId.has(r.matchId) ? against(r) : "")}/>]);
  const parts = /** @type {[string, string, string, import("react").ReactNode][]} */ (fresh ? (honoured.rows.length ? [honoursPart] : []) : [
    ["seasons", "Seasons", "Season by season", (
      <>
        <Card testid="profile-seasons">
          {waiting(seasonsAll) ? <Shape what={`${his} seasons`} tall={64} rows={3}/> : seasons.length ? <Seasons rows={seasons} voice={voice} bowledIn={new Set((bowl ?? []).map((r) => String(r.season)))}/>
            : <NoneOr read={seasonsAll} what={`${his} seasons`} none={`No seasons yet. When ${he} ${self ? "play" : "plays"} a match it shows here.`} onRetry={again} testid="passport-season-none"/>}
        </Card>
        {career && <InFull career={career} seasons={seasons} bowls={bowls}/>}
        {(bat?.length ?? 0) > 0 && <SeasonTrend role={role} playerId={boy.id} who={self ? "You" : first} self={self} bare quietWhenNone counts
          frame={(panel) => <Card label="This season, innings by innings" testid="passport-trend">{panel}</Card>}/>}
      </>)],
    ...(blocked ? [] : [["batting", "Batting", "Every innings", (
      <>
        <Card testid="profile-batting">
          {bat?.length ? <Long testid="profile-innings-list" rows={bat} draw={batRow(Math.max(1, ...bat.map((r) => r.runs)))} noun="innings"/>
            : !bat && waiting(lineRead) ? <Shape what={`${his} innings`} tall={52} rows={5}/>
            : <NoneOr read={lineRead} what={`${his} innings`} none={`${self ? "You have" : "He has"} not batted yet.`} onRetry={again} testid="profile-batting-none"/>}
        </Card>
        {tops && <Card label={titleFor(bat?.length ?? 0)} testid="passport-top-scores-card"><TopScoresList five={tops.five} under={tops.under} fixture={(id) => byId.get(id) ?? null} onOpenMatch={onOpenMatch} testid="passport-top-scores"/></Card>}
        {!!bat?.length && <AgainstKinds boy={boy} role={role} career={career} self={self}/>}
      </>)],
    ...(!withBall ? [] : [["bowling", "Bowling", "Every time with the ball", (
      <>
        <Card testid="profile-bowling">
          {bowl?.length ? <Long testid="profile-bowling-list" rows={bowl} draw={bowlRow("profile-bowling-row")} noun=""/>
            : !bowl && waiting(figRead) ? <Shape what={`${his} bowling`} tall={52} rows={3}/>
            : <NoneOr read={figRead} what={`${his} bowling`} none={`${self ? "You have" : "He has"} not bowled yet.`} onRetry={again} testid="profile-bowling-none"/>}
        </Card>
        {(bowl?.length ?? 0) > 5 && best.length > 0 && <Card label={best.length >= 5 ? "Best five with the ball" : "Best with the ball"} testid="profile-best-bowling"><ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{best.map(bowlRow("profile-best-row"))}</ul></Card>}
      </>)]])]),
    ...(blocked || !((bat?.length ?? 0) + (bowl?.length ?? 0)) ? [] : [["schools", "Schools", "Against each school", <AgainstSchools key="s" bat={bat ?? []} bowl={bowl ?? []} opens={opens} self={self}
      opponent={(r) => (byId.has(r.matchId) ? opponentOf(byId.get(r.matchId), { school: boy.school, team: boy.team }) : null)}
      row={(k) => (k === "bat" ? batRow(Math.max(1, ...(bat ?? []).map((r) => r.runs))) : bowlRow("schools-bowl-row"))}/>]]),
    honoursPart,
    ["out", "How out", `How ${self ? "you get" : "he gets"} out${withBall ? `, and how ${self ? "you get" : "he gets"} wickets` : ""}`, (
      <Suspense fallback={<Shape what="how out" tall={120}/>}>
        <DismissalMethodCard title={self ? "How you're out" : "How he's out"} testId="passport-how-out" color={T.sport.batting} live={breakdown} playerId={boy.id} side="batting" emptyMessage={self ? "You have not been out yet." : "He has not been out yet."}/>
        {withBall && <DismissalMethodCard title={self ? "How you take wickets" : "How he takes wickets"} testId="passport-how-wickets" color={T.sport.bowling} live={breakdown} playerId={boy.id} side="bowling" emptyMessage="No wickets yet."/>}
      </Suspense>)],
    ["wheel", "Wheel", "Wagon wheel", !placed && answered(shots)
      ? <Card key="w" testid="profile-wheel-none"><Line>{!self && shotsHeldFrom(boy) ? HELD_LINE : `No shots placed yet. When a scorer marks where ${self ? "your" : "his"} shots go, they are drawn here.`}</Line></Card>
      : waiting(shots) ? <Shape key="w" what="the wagon wheel" tall={260}/> : <Suspense key="w" fallback={<Shape what="the wagon wheel" tall={260}/>}><CareerWagonWheel player={{ id: boy.id, name: boy.name, batHand: boy.batHand }} role={role} one self={self}/></Suspense>],
  ]);
  if (skills || radar) parts.push(["skills", "Skills", self ? "Your skills" : "Skills", <>{skills}{radar && <SkillsShape skills={radar} self={self}/>}</>]);
  parts.push(...more);
  return (
    <FoldSources.Provider value={true}>
      {head && <ProfileHead picture={pictureOfPlayer(drawn)} name={boy.name} lines={[[boy.schoolName, boy.team && teamLabel(boy.team)].filter(Boolean).join(" · ")]}
        facts={factsOf(boy, captain)}
        own={pictureByPlay(drawn)} whose={boy.id} change={self} board={!fresh}
        onFacts={(self || family) && own.hand && (own.hand.bat || own.hand.bowl || own.hand.arm) ? () => { own.quiet(); setChanging(true); } : null} factsSet={lastSetWords(own.hand, { self, family })}/>}
      {!fresh && <Scoreboard career={career} careerRead={careerAll} board={board} cap={cap} team={boy.team} retry={again} blocked={blocked} self={self} leads={opens} whose={boy.id} field={field} keep={keep} batted={batted} settled={settled || !(waiting(lineRead) || waiting(figRead) || waiting(seasonsAll))} keeper={/keep/i.test(boy.role ?? "")} parts={turns} trade={bowlsByTrade(boy.role)} under={head}
          since={sinceWords(firstDay([bat, bowl], cap?.firstOn ?? null))?.replace(/^Matches /, "") ?? null}
          capDay={!!cap?.firstOn && !(firstDay([bat, bowl]) && firstDay([bat, bowl]).toISOString().slice(0, 10) < cap.firstOn)}/>}
      <AskHand key={`ask-${boy.id}`} own={own} self={self} first={first}/>
      {changing && <ChangeHand own={own} self={self} first={first} onClose={() => setChanging(false)}/>}
      {now}
      {fresh ? <NewBoy self={self} first={first} played={(career?.matches ?? 0) > 0}/> : blocked ? null
        : bat || bowl ? <Story key={boy.id} bat={bat ?? []} bowl={bowl ?? []} shots={shots.rows} coming={waiting(shots)} hand={boy.batHand} opens={opens} self={self} against={against} open={open}
          seasons={seasons} matches={fieldRead.rows} unread={answered(fieldRead) || waiting(fieldRead) ? null : <Card testid="story-hands-unread"><NoneOr read={fieldRead} what={`${his} matches in the field`} none="" onRetry={again} testid="story-hands-none"/></Card>}
          parts={turns}/>
        : waiting(lineRead) || waiting(figRead) ? <Shape what={`${his} innings`} tall={290} rows={2}/> : null}
      <Jumps to={parts.map(([id, word]) => [id, word])}/>
      {parts.map(([id, , title, body]) => <Part key={id} id={id} title={title}>{body}</Part>)}
    </FoldSources.Provider>
  );
}
