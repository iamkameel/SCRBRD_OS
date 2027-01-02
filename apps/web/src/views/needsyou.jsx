import { Suspense, useCallback, useMemo, useState } from "react";
import { lazyAgain } from "../lib/lazyAgain.jsx";
import { T } from "../design/tokens.js";
import { signedIn } from "../lib/api.js";
import { useNav } from "../lib/features.js";
import { busesOnly, needsYouWords, splitForReader, verbOf } from "../lib/queue.js";
import { namedFact, ownSide } from "../lib/queueNames.js";
import { contactDoorWords, contactTargets } from "../lib/contactParent.js";
import { profile } from "../lib/session.js";
import { BentoCard } from "../ui/surfaces.jsx";
import { useQueue } from "./cockpit/useQueue.js";
import { useLive } from "../lib/live.js";
import { doorsFor } from "./queueDoors.js";
import { fixFor, requestFix } from "../lib/fixNote.js";
import { holdsAsHeld } from "../lib/held.js";
import { shownAssignments, shownRoles } from "../lib/showAs.js";
import { setupLines } from "../lib/setupList.js";
import { officeTiles } from "../lib/officeTiles.js";
import { OfficeTiles } from "./officeTiles.jsx";
import { SayWaiting } from "../lib/sayWaiting.js";

// The sheet is read only when its door is tapped (the bundle ceiling, tools/check-bundle.mjs).
const ContactParentSheet = lazyAgain(() => import("./ContactParentSheet.jsx").then((m) => ({ default: m.ContactParentSheet })));

/** How many rows Today shows before "See all on To resolve". */
export const NEEDS_YOU_SHOWN = 3;

/**
 * The rows Today leads with, in the queue's own order: the office's lists,
 * then results to confirm and Player of the Match to decide, then the
 * fixtures by date and team, then the old matches nobody finished. Open rows only: a weather line is information,
 * not something that needs a person. Pure.
 *
 * The coach's queue (redesign slice 11, question 8): a fixture's rows that only
 * the office can clear (nobody on record for a duty, a called-off fixture's
 * leftovers) are left out for a reader who is not the office at that school;
 * the match-day card says them as the office's. Each fixture row carries the
 * fixture it is about (`where`), so two squads' rows never read alike. The
 * organiser's rows (S10) are left out the same way for a reader who does not
 * hold the organiser's right (Kameel, 25 Nov). On his own side, a row names
 * the boy who has not answered or is marked unavailable (lib/queueNames.js),
 * never a reason; a restricted boy stays a count ("1 restricted boy on the
 * sheet"), named on the side the row opens; every other row stays a count.
 * His own side's S7 row also carries the boys to contact a parent of (`contact`, lib/contactParent.js;
 * PARENT_UNANSWERED §(c)) where his side's role holds player.emergency.read: the door "Contact the parent".
 * @param {ReturnType<typeof useQueue>} q
 * @param {any[] | null} [assignments]  the session's own, to tell who is the office where
 * @returns {(import("../lib/queue.js").Row & {where?: string, named?: boolean, contact?: {id: string, name: string}[]})[]}
 */
export function needsYouRows(q, assignments = null) {
  const open = (/** @type {any[]} */ rows) => rows.filter((r) => r.state === "open");
  return [
    ...q.offices.flatMap((o) => open(o.rows)),
    ...(q.results ? open(q.results.rows) : []),
    ...(q.potm ? open(q.potm.rows) : []),
    ...q.groups.flatMap((g) => {
      // His own side's rows name the boy who has not answered or is marked unavailable (Kameel, 25 Nov), from the
      // readiness read the queue made for it; a restricted boy, any other reader's rows, and any row the names cannot
      // account for, stay counts.
      const own = ownSide(assignments, g);
      const readiness = own ? q.readsOf?.(g.id)?.readiness ?? null : null;
      return splitForReader(g, assignments).mine.map((r) => {
        const named = own ? namedFact(r, readiness, { team: g.team, end: g.end, status: g.mayStatus }) : null;
        const contact = named ? contactTargets(r, readiness, g, assignments) : null;
        return { ...r, where: g.label, ...(named ? { fact: named, named: true } : {}), ...(contact ? { contact } : {}) };
      });
    }),
    ...(q.past ? open(q.past.rows) : []),
  ];
}

/**
 * "NEEDS YOU" (EXPERIENCE_PASS §1.3, §1.9, §1.10): the first block of Today
 * when anything applies. The same rows as To resolve, from the same reads
 * (views/cockpit/useQueue.js), and each opens the same door
 * (views/queueDoors.js), which lands on the fix: this fixture's side or trip,
 * this competition's conditions, the requests, the claims or the register.
 * Drawn only for a reader who is offered To resolve (Q17: someone who can act
 * on a row), and only when a row is open or a read failed: nothing waiting
 * draws nothing, and the day sheet below says the day. A school-wide row is a
 * count, never a child's name (GA-I09 §5), and so is a restricted boy on his
 * own side; the names are a tap deeper.
 *
 * The set-up list (EXPERIENCE_PASS §1.9, §2.7; Slice 6) leads it for a school with no fixtures yet: drawn from the
 * same queue rows and the rows Today already reads (`matchesAnswered`, `players`), and, only while it is up, the
 * grounds and the role assignments (lib/setupList.js).
 *
 * @param {{ role: string, matches: any[], onNav: (page: string, section?: string | null) => void,
 *           matchesAnswered?: boolean, players?: any[], onHolds?: ((waiting: boolean | undefined) => void) | null }} p  onHolds: told whether anything waits
 */
export function NeedsYou({ role, matches, onNav, matchesAnswered = false, players = [], onHolds = null }) {
  const reach = useNav(role);
  const offered = signedIn() && reach.includes("readiness");
  if (!offered) return <SayWaiting waiting={false} to={onHolds}/>;
  return <NeedsYouRead role={role} reach={reach} matches={matches} onNav={onNav} matchesAnswered={matchesAnswered} players={players} onHolds={onHolds}/>;
}

/**
 * The set-up list's card: each line a row with its owner and one door, the door landing on its fix.
 * @param {{ lines: import("../lib/setupList.js").SetupLine[], onNav: (page: string, section?: string | null) => void }} p
 */
function SetupList({ lines, onNav }) {
  const line = { ...T.role.body, color: T.content.secondary, margin: 0 };
  const go = (/** @type {import("../lib/setupList.js").SetupLine} */ l) => () => {
    if (l.door.fix) requestFix({ page: l.door.page, find: [l.door.fix], click: l.door.click, then: l.door.then ? [l.door.then] : undefined });
    onNav(l.door.page, l.door.section ?? null);
  };
  return (
    <BentoCard level="a" title="Setting up" data-testid="setup-list">
      <div style={{ display: "grid", gap: T.space.xs }}>
        <p data-testid="setup-list-header" style={{ ...line, color: T.content.primary, fontWeight: 600 }}>
          No fixtures yet. {lines.length === 1 ? "One thing" : `${lines.length} things`} to set your school up, each gone once it is done.
        </p>
        <ul style={{ margin: 0, padding: 0, display: "grid", gap: T.space.xs }}>
          {lines.map((l) => (
            <li key={l.key} data-testid="setup-row" data-key={l.key} style={{ listStyle: "none" }}>
              <button type="button" className="os-state" data-testid={`setup-open-${l.key}`} onClick={go(l)}
                style={{ display: "block", width: "100%", minHeight: `${T.floor.target}px`, padding: `${T.space.sm} ${T.space.md}`, margin: 0, textAlign: "left", cursor: "pointer",
                  background: "transparent", color: "inherit", font: "inherit", border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md }}>
                <span data-testid="setup-fact" style={{ display: "block", ...T.role.body, fontWeight: 600, color: T.content.primary, overflowWrap: "anywhere" }}>{l.fact}</span>
                <span style={{ display: "block", ...line }}>{l.owner}</span>
                <span style={{ display: "block", ...line, color: T.content.primary }}>{l.door.label} <span aria-hidden="true">›</span></span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </BentoCard>
  );
}

/** @param {{ role: string, reach: string[], matches: any[], onNav: (page: string, section?: string | null) => void, matchesAnswered: boolean, players: any[], onHolds: ((waiting: boolean | undefined) => void) | null }} p */
function NeedsYouRead({ role, reach, matches, onNav, matchesAnswered, players, onHolds }) {
  // The clock moves when the fixtures are read again.
  const now = useMemo(() => Date.now(), [matches]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Of the one role shown, where he chose one; what waits under the others is counted above (shell/ShowingAs.jsx).
  const assignments = shownAssignments();
  // "Contact the parent": the fixture and the boys of the row whose door was tapped, while its sheet is open.
  const [contacting, setContacting] = useState(/** @type {{matchId: string, boys: {id: string, name: string}[]} | null} */ (null));
  // Stable, so the dialog's own effect (focus in, Escape) runs once while the queue's reads re-draw Today behind it.
  const stopContacting = useCallback(() => setContacting(null), []);
  // No-tap mode (review S2): opening Today makes no read the server logs against the people it names. The lifts
  // expected and the clearance register are read on To resolve, when somebody taps for them.
  const q = useQueue({ matches, assignments, now, onOpen: true });
  const byId = useMemo(() => new Map(matches.map((m) => [m.id, m])), [matches]);
  // The set-up list's own two reads: asked only while there is no fixture, and only of one who may act on the line.
  const may = (/** @type {string} */ c) => holdsAsHeld(role, c, shownRoles());
  const settingUp = matchesAnswered && matches.length === 0 && reach.includes("staff");
  const grounds = useLive(settingUp && reach.includes("fields") && may("facility.manage") ? "grounds" : null, role);
  const roles = useLive(settingUp && may("user.role.assign") ? "assignments" : null, role);
  const answered = (/** @type {{ rows: any[], live: boolean, loading: boolean, error: any }} */ r) => (r.live && !r.loading && !r.error ? r.rows : null);
  if (!q.reader) return <SayWaiting waiting={false} to={onHolds}/>;
  const doorOf = doorsFor({ nav: reach, byId, assignments, onNav });
  const rows = needsYouRows(q, assignments);
  const failed = q.header.failed ?? 0;
  // The set-up list (Slice 6): only for a school with no fixtures, and only once the fixtures read has answered.
  const officeRowsOpen = q.offices.flatMap((o) => o.rows ?? []).filter((r) => r.state === "open");
  const setup = setupLines({ reach, mayDo: may, grounds: answered(grounds), assignments: answered(roles),
    matches: { answered: matchesAnswered, count: matches.length }, players,
    parentsWaiting: officeRowsOpen.filter((r) => /:O1P$/.test(r.id)).reduce((n, r) => n + r.count, 0),
    claimsWaiting: officeRowsOpen.filter((r) => r.rule === "O2").reduce((n, r) => n + r.count, 0),
    account: profile()?.user?.id ?? null, schools: q.offices.map((o) => o.school) });
  const setupCard = setup ? <SetupList lines={setup} onNav={onNav}/> : null;
  // The register is read on a tap, so Today offers the tap instead of a count it did not read.
  const register = q.registerOnTap.length > 0 && reach.includes("staff")
    ? { label: "The register", go: () => { const n = fixFor("register"); if (n) requestFix(n); onNav("staff"); } } : null;
  // The office's tiles (Stitch wave 5, XP-6 follow-up): the same office and results rows as counts, zero and a
  // failed read included, for the office, the director and the principal only. No read of their own.
  const tiles = officeTiles({ offices: q.offices, results: q.results });
  /** @param {import("../lib/officeTiles.js").Tile} t */
  const tileDoor = (t) => {
    const a = t.action;
    if (!a) return null;
    if (a.kind === "retry") return { label: a.label, go: t.key === "results" ? q.retryResults : q.retryOffice };
    if (a.kind === "resolve") return reach.includes("readiness") ? { label: a.label, go: () => onNav("readiness") } : null;
    return doorOf(/** @type {any} */ ({ action: a }));
  };
  const tilesCard = tiles ? <OfficeTiles tiles={tiles} doorOf={tileDoor}/> : null;
  if (!rows.length && !failed && !q.header.loading) return <><SayWaiting waiting={!!setupCard} to={onHolds}/>{setupCard}{tilesCard}</>;
  const shown = rows.slice(0, NEEDS_YOU_SHOWN);
  const line = { ...T.role.body, color: T.content.secondary, margin: 0 };
  return (
    <>
    <SayWaiting waiting={rows.length || failed ? true : undefined} to={onHolds}/>
    {setupCard}
    <BentoCard level="a" title="Needs you" data-testid="needs-you">
      <div style={{ display: "grid", gap: T.space.xs }}>
        <p data-testid="needs-you-header" aria-live="polite" style={{ ...line, color: T.content.primary, fontWeight: 600 }}>
          {/* One count (DESIGN_DIRECTION §2.6): the rows below, and the same number each match-day card says. */}
          {q.header.loading && !rows.length ? "Reading what is waiting…" : needsYouWords({ open: rows.length, failed })}
        </p>
        <ul style={{ margin: 0, padding: 0, display: "grid", gap: T.space.xs }}>
          {shown.map((r) => {
            const door = doorOf(r);
            // The one verb (slice 11), where the door lands where it is done; otherwise the door's own words.
            const verb = door && door.label === r.action?.label ? verbOf(r) ?? door.label : door?.label ?? null;
            // A fixture's row names the fixture and its deadline; the office's own rows say whose and how old.
            // A bus that does not fit is not every reader's to change (the side's manager chases it), so it names who does.
            const under = r.where ? [r.where, r.deadline?.words ?? r.age, busesOnly(r) ? `${r.owner} can change it` : null] : [r.owner, r.deadline?.words ?? r.age];
            const inner = (
              <span style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "center", gap: `0 ${T.space.md}` }}>
                <span style={{ minWidth: 0 }}>
                  <span data-testid="needs-you-fact" style={{ display: "block", ...T.role.body, fontWeight: 600, color: T.content.primary, overflowWrap: "anywhere" }}>{r.fact}</span>
                  {under.some(Boolean) && (
                    <span data-testid="needs-you-line" style={{ display: "block", ...line, overflowWrap: "anywhere" }}>{under.filter(Boolean).join(" · ")}</span>
                  )}
                </span>
                {verb && <span data-testid="needs-you-door" style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, whiteSpace: "nowrap" }}>{verb} <span aria-hidden="true">›</span></span>}
              </span>
            );
            return (
              <li key={r.id} data-testid="needs-you-row" data-rule={r.rule} data-kind={r.action?.kind ?? ""} data-match={r.action?.matchId ?? undefined} data-named={r.named ? "true" : undefined} style={{ listStyle: "none" }}>
                {door
                  ? <button type="button" className="os-state" data-testid={`needs-you-open-${r.id}`} onClick={door.go}
                      style={{ display: "block", width: "100%", minHeight: `${T.floor.target}px`, padding: `${T.space.sm} ${T.space.md}`, margin: 0, textAlign: "left", cursor: "pointer",
                        background: "transparent", color: "inherit", font: "inherit", border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md }}>{inner}</button>
                  : <div style={{ padding: `${T.space.sm} ${T.space.md}`, border: `1px solid ${T.line.subtle}`, borderRadius: T.radius.md }}>{inner}</div>}
                {r.contact && r.action?.matchId && (
                  // A second door beside the row's own, never inside it (a button holds no button).
                  <button type="button" className="os-state" data-testid="needs-you-contact" data-match={r.action.matchId}
                    onClick={() => setContacting({ matchId: /** @type {string} */ (r.action?.matchId), boys: /** @type {{id: string, name: string}[]} */ (r.contact) })}
                    style={{ minHeight: `${T.floor.target}px`, padding: `0 ${T.space.lg}`, marginTop: T.space.xs, background: "transparent", color: T.content.primary,
                      border: `1px solid ${T.line.normal}`, borderRadius: T.radius.pill, cursor: "pointer", ...T.role.body, fontWeight: 600 }}>
                    {contactDoorWords(r.contact.length)} <span aria-hidden="true">›</span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {register && (
          <button type="button" className="os-state" data-testid="needs-you-register" onClick={register.go}
            style={{ minHeight: `${T.floor.target}px`, padding: `0 ${T.space.lg}`, justifySelf: "start", background: "transparent", color: T.content.primary,
              border: `1px solid ${T.line.normal}`, borderRadius: T.radius.pill, cursor: "pointer", ...T.role.body }}>
            Check the clearance register <span aria-hidden="true">›</span>
          </button>
        )}
        {(rows.length > shown.length || failed > 0) && (
          <button type="button" className="os-state" data-testid="needs-you-all" onClick={() => onNav("readiness")}
            style={{ minHeight: `${T.floor.target}px`, padding: `0 ${T.space.lg}`, justifySelf: "start", background: "transparent", color: T.content.primary,
              border: `1px solid ${T.line.normal}`, borderRadius: T.radius.pill, cursor: "pointer", ...T.role.body, fontWeight: 600 }}>
            {rows.length > shown.length ? `See all ${rows.length} on To resolve` : "See what could not be read on To resolve"}
          </button>
        )}
      </div>
    </BentoCard>
    {tilesCard}
    {contacting && (
      <Suspense fallback={null}>
        <ContactParentSheet matchId={contacting.matchId} boys={contacting.boys} onClose={stopContacting}/>
      </Suspense>
    )}
    </>
  );
}
