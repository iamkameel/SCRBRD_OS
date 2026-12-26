import { useEffect, useState } from "react";
import { T } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { useNav } from "../lib/features.js";
import { shownRoles } from "../lib/showAs.js";
import { useLive } from "../lib/live.js";
import { readState } from "../lib/readState.js";
import { dateStr, humanDate } from "../lib/format.js";
import { sidesLine } from "../lib/matchCentre.js";
import { requestResult } from "../lib/cockpitNav.js";
import { requestCompetition } from "../lib/competitionNav.js";
import { requestFix } from "../lib/fixNote.js";
import { boardsOf, doorsOf, finishedToday, leadWords, leagueOf, organises, requestReport } from "../lib/firstDoors.js";
import { ReadState } from "../ui/primitives.jsx";
import { BentoCard } from "../ui/surfaces.jsx";

/**
 * TODAY'S ONE DOOR, for a person whose work is not a side's (lib/firstDoors.js
 * says whose): the words of what waits there, from a read he already holds,
 * and one tap to it. Loaded after the first screen, by those few people only.
 */
const words = () => ({ ...T.role.body, color: T.content.secondary, margin: 0, overflowWrap: /** @type {const} */ ("anywhere") });

/** One row: a fact, what stands under it, and where the tap goes. @param {{ fact: string, under?: string | null, label: string, go: () => void, testid: string }} p */
function Row({ fact, under = null, label, go, testid }) {
  return (
    <button type="button" className="os-state" data-testid={testid} onClick={go}
      style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "center", gap: `0 ${T.space.md}`, width: "100%", minHeight: `${T.floor.target}px`,
        padding: `${T.space.sm} ${T.space.md}`, margin: 0, textAlign: "left", cursor: "pointer", background: "transparent", color: "inherit", font: "inherit",
        border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md }}>
      <span style={{ minWidth: 0 }}>
        <span style={{ ...words(), display: "block", fontWeight: 600, color: T.content.primary }}>{fact}</span>
        {under && <span style={{ ...words(), display: "block" }}>{under}</span>}
      </span>
      <span style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, whiteSpace: "nowrap" }}>{label} <span aria-hidden="true">›</span></span>
    </button>
  );
}
/** @param {{ title: string, testid: string, children: import("react").ReactNode }} p */
const Block = ({ title, testid, children }) => (
  <BentoCard level="a" title={title} data-testid={testid}><div style={{ display: "grid", gap: T.space.sm }}>{children}</div></BentoCard>
);

/**
 * @param {{ role: string, matches: any[], matchesRead: any, day: string, decided?: string | null, onNav: (page: string, section?: string | null) => void, onOpenPlayer?: ((id: string) => void) | null }} p
 */
export function FirstDoors({ role, matches, matchesRead, day, decided = null, onNav, onOpenPlayer = null }) {
  const held = shownRoles().length ? shownRoles() : [role];
  const reach = useNav(role);
  const doors = doorsOf(held);
  const has = (/** @type {string} */ d, /** @type {string} */ page) => doors.includes(/** @type {any} */ (d)) && reach.includes(page);
  return (
    <>
      {organises(held) && reach.includes("competitions") && <League role={role} matches={matches} matchesRead={matchesRead} onNav={onNav}/>}
      {has("report", "news") && <Report role={role} matches={finishedToday(matches, day, decided)} day={day} onNav={onNav}/>}
      {has("boards", "sponsors") && <Boards role={role} onNav={onNav}/>}
      {has("selection", "selection") && <Selectors onNav={onNav}/>}
      {has("enquiry", "profiles") && <OneBoy role={role} onOpen={onOpenPlayer ?? (() => onNav("profiles"))}/>}
      {doors.includes("finance") && (
        <Block title="Your work here" testid="door-finance"><p style={words()}>There is no screen for invoices yet, so nothing is waiting for you here.</p></Block>
      )}
      {doors.includes("scout") && (
        <Block title="Your work here" testid="door-scout"><p style={words()}>There is no screen for scouting yet: the players whose families said yes to scouts can&apos;t be listed here.</p></Block>
      )}
    </>
  );
}

/** Who writes the school's news: the matches that finished today, each opening the notice form on it. */
function Report({ role, matches, day, onNav }) {
  const posts = useLive(matches.length ? "news" : null, role);
  if (!matches.length) return null;
  const mine = posts.rows.filter((n) => n.mine && !n.draft && n.at && dateStr(new Date(n.at)) === day);
  return (
    <Block title="Finished today" testid="door-report">
      {matches.map((m) => (
        <Row key={m.id} testid={`write-report-${m.id}`} fact={sidesLine(m)} label="Write today's report" go={() => { requestReport(m); onNav("news"); }}/>
      ))}
      {mine.map((n) => <p key={n.id} data-testid="report-posted" style={words()}>You posted today: {n.title}</p>)}
    </Block>
  );
}

/** The organiser's leagues: what is still to come in, who leads, and the next round, each a door. */
function League({ role, matches, matchesRead, onNav }) {
  const comps = useLive("competitions", role);
  const ladder = useLive("league", role);
  const [now] = useState(() => Date.now());
  const failed = [readState(comps, { what: "the leagues" }), readState(matchesRead, { what: "the fixtures" })].find((r) => r.state === "failed");
  if (failed) return <Block title="Your leagues" testid="door-league"><ReadState read={failed} compact/></Block>;
  if ((comps.loading && !comps.rows.length) || (matchesRead.loading && !matches.length)) return null;
  const at = (/** @type {string} */ id, /** @type {string} */ find) => () => { requestCompetition(id); requestFix({ page: "competitions", find: [find] }); onNav("competitions", "competitions"); };
  const open = (/** @type {any} */ m) => () => { requestResult(m.id); onNav("matches"); };
  const rows = comps.rows.map((c) => ({ c, l: leagueOf({ matches, ladder: ladder.rows, id: c.id, now }) }));
  // A league with matches says where it stands; one with none yet is a door to finish it.
  const busy = rows.filter((r) => r.l.matches > 0), quiet = rows.length - busy.length;
  return (
    <>
      {busy.map(({ c, l }) => (
        <Block key={c.id} title={c.name} testid={`door-league-${c.id}`}>
          <p data-testid="league-owed" style={{ ...words(), color: T.content.primary, fontWeight: 600 }}>
            {l.owed.length ? `${l.owed.length} result${l.owed.length === 1 ? "" : "s"} still to come in` : "Every match played has its result in"}
          </p>
          {l.owed.slice(0, 5).map((m) => <Row key={m.id} testid={`league-owed-${m.id}`} fact={sidesLine(m)} under={`${humanDate(m.date)}${m.status === "live" ? " · scored, not yet confirmed" : " · no score yet"}`} label="Open" go={open(m)}/>)}
          {l.owed.length > 5 && <p style={words()}>And {l.owed.length - 5} more, on Matches.</p>}
          {ladder.error ? <p style={words()}>The table could not be read just now.</p>
            : c.type !== "knockout" && <Row testid="league-table" fact={leadWords(l.table)} label="The table" go={at(c.id, '[data-testid="standings"]')}/>}
          <Row testid="league-round" fact={l.round.length ? `Next round: ${humanDate(l.round[0].date)}` : "No round to come"}
            under={l.round.length ? `${l.round.length} match${l.round.length === 1 ? "" : "es"}: ${l.round.slice(0, 3).map((m) => sidesLine(m)).join("; ")}${l.round.length > 3 ? "; and more" : ""}` : null}
            label="The fixtures" go={at(c.id, '[data-testid="competition-fixtures"]')}/>
        </Block>
      ))}
      {(quiet > 0 || !rows.length) && (
        <Block title={busy.length ? "Other leagues" : "Your leagues"} testid="door-leagues">
          <Row testid="leagues-open" fact={rows.length ? `${quiet} with no fixtures yet` : "No league yet"} label={rows.length ? "Open them" : "Start one"} go={() => onNav("competitions", "competitions")}/>
        </Block>
      )}
    </>
  );
}

/** Who sells the boards: what is sold, what is open, and the next to end. */
function Boards({ role, onNav }) {
  const deals = useLive("sponsorships", role);
  const read = readState(deals, { what: "the boards" });
  if (read.state === "failed") return <Block title="Sponsors" testid="door-boards"><ReadState read={read} compact/><Row testid="boards-open" fact="The boards you sell" label="Open Sponsors" go={() => onNav("sponsors")}/></Block>;
  if (read.state === "loading") return null;
  const b = boardsOf(deals.rows);
  return (
    <Block title="Sponsors" testid="door-boards">
      <Row testid="boards-open" fact={`${b.sold} of 4 boards sold, ${b.open} open to sell`} under={b.next ? `${b.next.sponsorName} ends ${humanDate(b.next.endsOn)}` : null} label="Open Sponsors" go={() => onNav("sponsors")}/>
    </Block>
  );
}

/** A union's selector: whose boys he may look for. No boy is counted: a list is a read each family is shown. */
function Selectors({ onNav }) {
  const [orgs, setOrgs] = useState(/** @type {any[]} */ ([]));
  useEffect(() => {
    let off = false;
    api("/api/read/passport_union_orgs").then((r) => { if (!off) setOrgs(r?.rows ?? []); }, () => {});
    return () => { off = true; };
  }, []);
  const whose = orgs.map((o) => o.name).filter(Boolean).join(" or ");
  return (
    <Block title="Selection" testid="door-selection">
      <Row testid="selection-open" fact={`Find the players whose families named ${whose || "your union"}`} under="Choose a school or an age group first. Each family sees that you looked." label="Open Selection" go={() => onNav("selection")}/>
    </Block>
  );
}

/** Somebody shown one boy: the boy, by the name his own read gives. */
function OneBoy({ role, onOpen }) {
  const boys = useLive("players", role);
  const read = readState(boys, { what: "the player" });
  if (read.state === "loading") return null;
  if (read.state === "failed") return <Block title="Who you asked about" testid="door-enquiry"><ReadState read={read} compact/></Block>;
  return (
    <Block title="Who you asked about" testid="door-enquiry">
      {boys.rows.length
        ? boys.rows.slice(0, 3).map((p) => <Row key={p.id} testid={`enquiry-open-${p.id}`} fact={p.name} under="You may read his page while the school allows it." label="Open" go={() => onOpen(p.id)}/>)
        : <p style={words()}>Nobody is open to you now. Ask the school&apos;s office if you still need to read a player&apos;s page.</p>}
    </Block>
  );
}
