import { D } from "../design/tokens.js";
import { Fragment, useEffect, useMemo, useState } from "react";
import { ROLES } from "../design/roles.js";
import { api, signedIn } from "../lib/api.js";
import { holdsCapability } from "../rbac/index.js";
import { requestCorrections } from "../lib/cockpitNav.js";
import { doorsFor } from "./queueDoors.js";
import { onlyOrganises } from "../lib/firstDoors.js";
import { heldRoles } from "../lib/held.js";
import { useLive } from "../lib/live.js";
import { clockTime, headerWords } from "../lib/queue.js";
import { readState } from "../lib/readState.js";
import { isOff, navOff, useFeatures } from "../lib/features.js";
import { profile } from "../lib/session.js";
import { Card, EmptyState, ReadState, SectionHeader } from "../ui/primitives.jsx";
import { humanDate, humanDay } from "../lib/format.js";
import { useQueue } from "./cockpit/useQueue.js";
import { SLOTS } from "./duties.jsx";
import { KeepOffLine } from "../ui/groundWordLine.jsx";   // the ground was sprayed (db/231)
import { sidesLine } from "../lib/matchCentre.js";

// ══════════════════════════════════════════════════════
//  TO RESOLVE — what is waiting, who owns it, by when. SCRBRD-062, grown into
//  the match-day queue (docs/design/GA-I09-I11_match_day_queue.md §3.2, §3.3).
// ══════════════════════════════════════════════════════
//
// The screen that was "Readiness" (duty chips across eight fixtures) is the
// director's and the office's queue now. A ROW is a fact the data can prove,
// with the read it came from, whose it is, the queue's own clock and ONE door
// into the exact fixture tab or record. Nobody closes a row and nothing is
// marked done: it goes when the fact changes, and there is no "Seen" here
// (D7) — a school-wide blocker is open until its fact changes.
//
//   • The office's list sits above the fixtures: requests, sign-ins, adults
//     without a current clearance (O1–O3), and the lift exceptions on a TAP,
//     because that read is logged against children's names (O6, D6).
//   • Fixtures are grouped by date, then team, seven days of them; later ones
//     fold under "Later" and are read when opened.
//   • A school row is a COUNT — "1 restricted boy on the sheet", "4 have not
//     answered" — never a name; the name is one tap deeper, inside the
//     fixture the reader's own gate admits (§5, D8).
//   • A read that failed is a row that says so, never an empty group; zero
//     blockers and a failed read do not look alike (I08). The header always
//     draws its three numbers, so "0 open · 1 could not be read" is never "all clear".
//
// Every row is a whole-row tap of at least 44px; its words are at least 12px;
// colour is never the only word. Presentation only: the reads are the
// database's, and a row appears only if the reader's own read returned it.
//
// The shell has no deep links, so a door leaves a note in lib/cockpitNav.js
// (the Match Centre takes it when it mounts) or just goes to the screen.

// A function, not constants: the theme's tokens are read when drawn, never at import.
const styles = () => {
  const body = { fontFamily: D.body, fontSize: "12px", lineHeight: 1.45 };
  const rowBtn = { display: "block", width: "100%", minHeight: "44px", padding: "12px 16px", margin: 0, border: 0, borderTop: `1px solid ${D.border}`,
    background: "transparent", textAlign: "left", cursor: "pointer", color: "inherit", font: "inherit", boxSizing: "border-box" };
  const small = (/** @type {boolean} */ muted) => ({ ...body, display: "block", color: muted ? D.textMuted : D.textSecondary });
  const tryBtn = { minHeight: "44px", minWidth: "44px", padding: "0 20px", margin: "0 16px 12px", borderRadius: D.pill, border: `1px solid ${D.border}`, background: D.surf3,
    color: D.textPrimary, fontFamily: D.head, fontSize: "13px", fontWeight: 700, cursor: "pointer" };
  return { body, rowBtn, small, tryBtn };
};

/** @typedef {(row: import("../lib/queue.js").Row) => {label: string, go: () => void} | null} DoorOf */

/** @param {{row: import("../lib/queue.js").Row, door: {label: string, go: () => void} | null, onRetry?: () => void}} p */
function Row({ row, door, onRetry }) {
    const { body, rowBtn, small, tryBtn } = styles();
    if (row.state === "could_not_read") {
      return (
        <li data-testid="queue-unread" data-read={row.read} style={{ borderTop: `1px solid ${D.border}`, listStyle: "none" }}>
          <span role="alert" style={{ ...body, display: "block", padding: "12px 16px 8px", color: D.roseText }}>{row.fact}</span>
          <button type="button" className="os-state" data-testid="queue-retry" data-read={row.read} onClick={onRetry} style={tryBtn}>{row.action?.label ?? "Try again"}</button>
        </li>
      );
    }
    const inner = (
      <>
        <span data-testid="queue-fact" style={{ display: "block", fontFamily: D.body, fontSize: "14px", fontWeight: 600, lineHeight: 1.4, color: D.textPrimary }}>{row.fact}</span>
        {(row.owner || row.deadline || row.age) && (
          <span data-testid="queue-owner" style={small(false)}>
            {[row.owner, row.deadline?.words ?? row.age].filter(Boolean).join(" · ")}
          </span>
        )}
        <span style={{ ...small(true), display: "flex", justifyContent: "space-between", gap: "10px", marginTop: "2px" }}>
          <span data-testid="queue-source">{row.source ? `from ${row.source}` : ""}</span>
          {door && <span data-testid="queue-door">{door.label} <span aria-hidden="true">›</span></span>}
        </span>
      </>
    );
    return (
      <li data-testid="queue-row" data-rule={row.rule} data-state={row.state} data-count={row.count} data-match={row.action?.matchId} style={{ listStyle: "none" }}>
        {door
          ? <button type="button" className="os-state" data-testid={`queue-open-${row.id}`} onClick={door.go} style={rowBtn}>{inner}</button>
          : <div style={{ ...rowBtn, cursor: "default" }}>{inner}</div>}
      </li>
    );
  };

/** One fixture: its header, its rows, its failed reads. @param {{g: import("../lib/queue.js").FixtureGroup, doorOf: DoorOf, retry: (id: string) => void}} p */
function Group({ g, doorOf, retry }) {
    const { body, small } = styles();
    const covered = g.dutyKeys ? SLOTS.filter((s) => g.dutyKeys?.includes(s.key)).length : null;
    const headId = `queue-group-${g.id}-head`;
    return (
      <Card sx={{ padding: 0 }} data-testid={`readiness-fixture-${g.id}`}>
        <section aria-labelledby={headId} data-testid="queue-group" data-match={g.id} data-open={g.open} data-failed={g.failed}>
          <header style={{ padding: "12px 16px", display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
            <h3 id={headId} style={{ margin: 0, fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary }}>
              {g.label}{g.start != null ? ` · ${clockTime(g.start)}` : ""}{g.calledOff ? " · called off" : ""}
            </h3>
            <span data-testid="queue-group-line" style={{ ...body, color: g.failed && !g.open ? D.roseText : D.textSecondary, fontWeight: 600 }}>{g.line}</span>
          </header>
          {!g.calledOff && <KeepOffLine groundId={g.groundId} sx={{ margin: 0, padding: "0 16px 12px" }}/>}
          {g.loading ? <p style={{ ...small(true), padding: "0 16px 12px", margin: 0 }}>Reading the fixture…</p> : (
            <>
              {(g.rows.length > 0 || g.unread.length > 0) && (
                <ul style={{ margin: 0, padding: 0 }}>
                  {g.rows.map((r) => <Row key={r.id} row={r} door={doorOf(r)}/>)}
                  {g.unread.map((r) => <Row key={r.id} row={r} door={null} onRetry={() => retry(g.id)}/>)}
                </ul>
              )}
              {covered != null && !g.calledOff && (
                // The fixture's own duty count, from the same read its roster draws, so the two cannot differ (SCRBRD-062).
                <span data-testid={`readiness-covered-${g.id}`} style={{ ...small(true), padding: "10px 16px 12px", borderTop: g.rows.length || g.unread.length ? `1px solid ${D.border}` : undefined }}>
                  {covered} of {SLOTS.length} on record
                </span>
              )}
            </>
          )}
        </section>
      </Card>
    );
}

/** @param {{days: ReturnType<typeof useQueue>["days"], doorOf: DoorOf, retry: (id: string) => void}} p */
function Days({ days, doorOf, retry }) {
  return days.map((d) => (
    <section key={d.day} aria-labelledby={`queue-day-${d.day}`} data-testid={`queue-day-${d.day}`} style={{ display: "grid", gap: "10px" }}>
      <h2 id={`queue-day-${d.day}`} style={{ margin: "6px 0 0", fontFamily: D.head, fontSize: "12px", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: D.textMuted }}>{d.label}</h2>
      {d.groups.map((g) => <Group key={g.id} g={g} doorOf={doorOf} retry={retry}/>)}
    </section>
  ));
}

/**
 * "2 days ago", "3 hours ago", "just now": how long a correction has waited.
 * @param {string | null | undefined} ts  @param {number} [now]
 */
export function agoWords(ts, now = Date.now()) {
  const ms = now - Date.parse(ts ?? "");
  if (!Number.isFinite(ms) || ms < 60_000) return "just now";
  const m = Math.floor(ms / 60_000), h = Math.floor(m / 60), d = Math.floor(h / 24);
  return d >= 1 ? `${d} ${d === 1 ? "day" : "days"} ago` : h >= 1 ? `${h} ${h === 1 ? "hour" : "hours"} ago` : `${m} ${m === 1 ? "minute" : "minutes"} ago`;
}

/**
 * O7 (GA-I36 D5; GA-I09 §3.2): the corrections waiting on any fixture this
 * reader's policies show him — an amendment to approve, a held ball to
 * release — one row a fixture, a count and its age, and a door into that
 * fixture's Corrections sheet. Counts only: no reason, no requester, no
 * child's name on a school-wide row (GET /api/corrections answers none).
 * Asked only by a reader who holds the approval (a courtesy; the tables'
 * policies decide what comes back, and since db/116 audit.read opens no
 * amendment: READERS_child_data Q2). A read that failed
 * is said as one; nothing open draws nothing.
 */
function CorrectionsWaiting({ role, matches, onOpen }) {
  const asks = signedIn() && holdsCapability(role, "scoring.amend.approve");
  const [nonce, setNonce] = useState(0);
  const [read, setRead] = useState(/** @type {{rows: any[] | null, error: string | null}} */ ({ rows: null, error: null }));
  useEffect(() => {
    if (!asks) return undefined;
    let cancelled = false;
    api("/api/corrections")
      .then((d) => { if (!cancelled) setRead({ rows: d?.matches ?? [], error: null }); })
      .catch((e) => { if (!cancelled) setRead({ rows: null, error: e.code || "unreachable" }); });
    return () => { cancelled = true; };
  }, [asks, nonce]);
  if (!asks) return null;
  if (read.error) {
    return (
      <Card sx={{ padding: "14px 16px", marginBottom: "10px" }} data-testid="o7-error">
        <span style={{ fontFamily: D.body, fontSize: "12px", color: D.roseText }}>Couldn't load the corrections waiting ({read.error}).</span>{" "}
        <button type="button" className="os-state" onClick={() => setNonce((n) => n + 1)}
          style={{ minHeight: "44px", padding: "0 12px", border: `1px solid ${D.border}`, borderRadius: D.pill, background: "transparent",
                   color: D.textPrimary, fontFamily: D.body, fontSize: "12px", cursor: "pointer" }}>Try again</button>
      </Card>
    );
  }
  if (!read.rows?.length) return null;
  return (
    <div style={{ display: "grid", gap: "10px", marginBottom: "10px" }} data-testid="o7">
      {read.rows.map((r) => {
        const m = matches.find((x) => x.id === r.matchId);
        const what = [
          r.amendments ? `${r.amendments} ${r.amendments === 1 ? "correction" : "corrections"} awaiting approval` : null,
          r.held ? `${r.held} held ${r.held === 1 ? "ball" : "balls"} awaiting a decision` : null,
        ].filter(Boolean).join(" · ");
        return (
          <Card key={r.matchId} sx={{ padding: 0 }}>
            <button type="button" className="os-state" data-testid={`o7-open-${r.matchId}`} onClick={() => onOpen(r.matchId)}
                    style={{ display: "block", width: "100%", minHeight: "44px", padding: "14px 16px", margin: 0, border: 0, background: "transparent",
                             textAlign: "left", cursor: "pointer", color: "inherit", font: "inherit" }}>
              <span style={{ display: "block", fontFamily: D.head, fontSize: "13px", fontWeight: 700, color: D.textPrimary }}>
                {m ? sidesLine(m) : "A fixture"}{m?.date ? ` · ${humanDay(m.date)}` : ""}
              </span>
              <span style={{ display: "block", fontFamily: D.body, fontSize: "12px", color: D.textSecondary, marginTop: "6px" }}>
                {what} · asked {agoWords(r.oldest)}
              </span>
              <span style={{ display: "block", fontFamily: D.body, fontSize: "12px", color: D.textSecondary, marginTop: "8px" }}>Open corrections <span aria-hidden="true">›</span></span>
            </button>
          </Card>
        );
      })}
    </div>
  );
}

function ReadinessOverview({ role, onNav }) {
  const { body, rowBtn, small, tryBtn } = styles();
  // The fixtures read keeps its state: "No upcoming fixtures" is said of a read
  // that answered, never of one that failed or has not come back (GA-I08).
  const [nonce, setNonce] = useState(0);
  const matchesRead = useLive("matches", role, nonce);
  const matches = matchesRead.rows;
  const matchesSaid = readState(matchesRead, { what: "the fixtures" });
  const now = useMemo(() => Date.now(), []);
  const assignments = signedIn() ? profile()?.assignments : null;
  const q = useQueue({ matches, assignments, now });
  // A door onto a page whose module is switched off is not offered: the row
  // falls back to the fixture, as for a reader with no screen for it.
  const { features } = useFeatures();
  const nav = (ROLES[role]?.nav ?? []).filter((p) => !navOff(features, p));
  const liftsOff = isOff(features, "lift_club");
  const byId = useMemo(() => new Map(matches.map((m) => [m.id, m])), [matches]);
  const schools = new Set((assignments ?? []).map((a) => a.school).filter(Boolean)).size;

  // The one door of a row: the exact screen it opens, and on it the row's own thing (views/queueDoors.js, shared
  // with Today's "Needs you"). A door the reader has no screen for falls back to the fixture, or to nothing.
  const doorOf = doorsFor({ nav, byId, assignments, onNav });

  const openCorrections = (id) => { requestCorrections(id); onNav("matches"); };
  const header = q.header;
  const none = !signedIn() ? <EmptyState message="Sign in to see what is waiting at your school." icon="shield-check"/>
    : !q.reader && !["ok", "empty"].includes(matchesSaid.state) ? <ReadState read={matchesSaid} icon="shield-check" testId="readiness-read-state" onRetry={() => setNonce((n) => n + 1)}/>
    : !q.reader ? <EmptyState message="Nothing here is yours to resolve: this list is for the people who run a side or the school's office." icon="shield-check"/>
    : null;

  return (
    <div className="os-page" data-testid="queue">
      <SectionHeader title="To resolve" sub="What the records say is waiting: whose it is, by when, and one tap to the place to deal with it" color={D.sky}/>
      {none ?? (
        <>
          <p data-testid="queue-header" aria-live="polite" style={{ margin: "0 0 4px", fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary }}>
            {header.loading ? "Reading the week…" : headerWords(header)}
          </p>
          <p data-testid="queue-clock-note" style={{ ...body, margin: "0 0 16px", color: D.textMuted, maxWidth: "70ch" }}>
            The by-when times are SCRBRD's own, counted back from each match's start: they are not the school's rule. A line goes by itself once it is dealt with; nobody ticks it off.
          </p>
          <CorrectionsWaiting role={role} matches={matches} onOpen={openCorrections}/>
          {q.results && (
            // OFFICIAL_RESULT §3: the organiser's and the director's results to confirm or settle (db/114).
            <Card sx={{ padding: 0, marginBottom: "10px" }} data-testid="queue-results">
              <section aria-labelledby="queue-results-head">
                <header style={{ padding: "12px 16px" }}>
                  <h2 id="queue-results-head" style={{ margin: 0, fontFamily: D.head, fontSize: "12px", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: D.textMuted }}>
                    Results to confirm
                  </h2>
                </header>
                {q.results.loading ? <p style={{ ...small(true), padding: "0 16px 12px", margin: 0 }}>Reading the results…</p> : (
                  <ul style={{ margin: 0, padding: 0 }}>
                    {q.results.rows.map((r) => <Row key={r.id} row={r} door={doorOf(r)}/>)}
                    {q.results.unread.map((r) => <Row key={r.id} row={r} door={null} onRetry={q.retryResults}/>)}
                    {q.results.rows.length === 0 && q.results.unread.length === 0 && (
                      <li data-testid="queue-results-clear" style={{ ...small(false), listStyle: "none", padding: "0 16px 12px" }}>No result waiting for you to confirm</li>
                    )}
                  </ul>
                )}
              </section>
            </Card>
          )}
          {q.past && (
            <Card sx={{ padding: 0, marginBottom: "10px" }} data-testid="queue-past">
              <section aria-labelledby="queue-past-head">
                <header style={{ padding: "12px 16px" }}>
                  <h2 id="queue-past-head" style={{ margin: 0, fontFamily: D.head, fontSize: "12px", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: D.textMuted }}>
                    Old matches with no result
                  </h2>
                </header>
                <ul style={{ margin: 0, padding: 0 }}>{q.past.rows.map((r) => <Row key={r.id} row={r} door={doorOf(r)}/>)}</ul>
              </section>
            </Card>
          )}
          {q.potm && (q.potm.loading || q.potm.rows.length > 0 || q.potm.unread.length > 0) && (
            // RECOGNITION R7 (db/144, D18): the captain's nominations this reader may decide, and R10 (db/148, D19) the
            // awards a scorecard correction moved, to review. Drawn only when there is one, or a read failed: nothing to
            // decide is the usual case and says nothing.
            <Card sx={{ padding: 0, marginBottom: "10px" }} data-testid="queue-potm">
              <section aria-labelledby="queue-potm-head">
                <header style={{ padding: "12px 16px" }}>
                  <h2 id="queue-potm-head" style={{ margin: 0, fontFamily: D.head, fontSize: "12px", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: D.textMuted }}>
                    Player of the Match to decide or review
                  </h2>
                </header>
                {q.potm.loading ? <p style={{ ...small(true), padding: "0 16px 12px", margin: 0 }}>Reading the nominations and reviews…</p> : (
                  <ul style={{ margin: 0, padding: 0 }}>
                    {q.potm.rows.map((r) => <Row key={r.id} row={r} door={doorOf(r)}/>)}
                    {q.potm.unread.map((r) => <Row key={r.id} row={r} door={null} onRetry={q.retryPotm}/>)}
                  </ul>
                )}
              </section>
            </Card>
          )}
          {matchesSaid.state === "failed" && <ReadState read={matchesSaid} compact testId="readiness-read-state" onRetry={() => setNonce((n) => n + 1)}/>}
          <div style={{ display: "grid", gap: "16px", gridTemplateColumns: q.offices.length ? "repeat(auto-fit, minmax(min(100%, 340px), 1fr))" : "1fr", alignItems: "start" }}>
            {q.offices.length > 0 && (
              <div style={{ display: "grid", gap: "12px" }}>
                {q.offices.map((o) => {
                  const state = q.lifts[o.school];
                  const headId = `queue-office-${o.school}-head`;
                  return (
                    <Card key={o.school} sx={{ padding: 0 }} data-testid={`queue-office-${o.school}`}>
                      <section aria-labelledby={headId} data-testid="queue-office" data-school={o.school}>
                        <header style={{ padding: "12px 16px" }}>
                          <h2 id={headId} style={{ margin: 0, fontFamily: D.head, fontSize: "12px", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: D.textMuted }}>
                            Needs office action{schools > 1 && o.schoolName ? ` · ${o.schoolName}` : ""}
                          </h2>
                        </header>
                        {o.loading ? <p style={{ ...small(true), padding: "0 16px 12px", margin: 0 }}>Reading the office’s lists…</p> : (
                          <ul style={{ margin: 0, padding: 0 }}>
                            {o.rows.map((r) => (
                              <Fragment key={r.id}>
                                <Row row={r} door={doorOf(r)}/>
                                {r.items && (
                                  // The register names adults, never children (§3.3): who, in what role, which check, in which state.
                                  <li style={{ listStyle: "none", padding: "0 16px 12px" }}>
                                    <ul data-testid="queue-register-items" style={{ margin: 0, padding: 0 }}>
                                      {r.items.slice(0, 5).map((c) => (
                                        <li key={c.personId ?? c.id} style={{ ...small(false), listStyle: "none" }}>
                                          {c.name} · {ROLES[c.role]?.label ?? c.role} · {c.kindLabel}: {c.status}{c.expiresOn ? ` ${c.expiresOn}` : ""}
                                        </li>
                                      ))}
                                      {r.items.length > 5 && <li style={{ ...small(true), listStyle: "none" }}>and {r.items.length - 5} more in the register</li>}
                                    </ul>
                                  </li>
                                )}
                              </Fragment>
                            ))}
                            {o.unread.map((r) => <Row key={r.id} row={r} door={null} onRetry={q.retryOffice}/>)}
                            {o.rows.length === 0 && o.unread.length === 0 && (
                              <li data-testid="queue-office-clear" style={{ ...small(false), listStyle: "none", padding: "0 16px 12px" }}>Nothing waiting for the office</li>
                            )}
                          </ul>
                        )}
                        {o.may.lifts && (
                          <div style={{ padding: "0 16px 12px" }}>
                            {/* O6: read only on this tap, because every call is logged against the children it names (D6). */}
                            <button type="button" className="os-state" data-testid="queue-lifts-check" disabled={state?.loading}
                                    onClick={() => q.checkLifts(o.school)} style={{ ...tryBtn, margin: 0 }}>
                              {state?.loading ? "Checking…" : "Check today’s lifts"}
                            </button>
                            {state && !state.loading && (
                              <div data-testid="queue-lifts" style={{ marginTop: "8px" }}>
                                {state.error ? <p role="alert" style={{ ...body, margin: 0, color: D.roseText }}>Couldn't load the lift exceptions ({state.error})</p>
                                  : state.rows?.length ? (
                                    <ul style={{ margin: 0, padding: 0 }}>
                                      {state.rows.map((r) => (
                                        <li key={r.id} data-testid="queue-lift" data-rule="O6" style={{ listStyle: "none", padding: "6px 0", borderTop: `1px solid ${D.border}` }}>
                                          <span style={{ display: "block", fontFamily: D.body, fontSize: "14px", fontWeight: 600, color: D.textPrimary }}>{r.fact}</span>
                                          {r.detail && <span style={small(false)}>{r.detail}</span>}
                                          <span style={small(true)}>the office, by resolving it · from the lifts</span>
                                        </li>
                                      ))}
                                    </ul>
                                  ) : <p data-testid="queue-lifts-none" style={{ ...body, margin: 0, color: D.textSecondary }}>No lift exceptions today</p>}
                                {/* A lift already on the road is seen through when lift clubs go off (db/76), so an exception keeps its
                                    door. With none, the lift day screen would be empty: this says why, and who can change it. */}
                                {liftsOff && !state.rows?.length ? (
                                  <p data-testid="queue-lifts-off" style={{ ...body, margin: "6px 0 0", color: D.textSecondary }}>Lift clubs are off at this school. SCRBRD switches them on, and then the principal signs the school's lift policy.</p>
                                ) : nav.includes("squad") && (
                                  <button type="button" className="os-state" data-testid="queue-lifts-open" onClick={() => onNav("squad")} style={{ ...tryBtn, margin: "8px 0 0" }}>Open the lift day screen</button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </section>
                    </Card>
                  );
                })}
              </div>
            )}
            <div style={{ display: "grid", gap: "10px" }}>
              {q.days.length === 0 && q.later.total === 0 && (
                <p data-testid="queue-no-fixtures" style={{ ...body, margin: 0, color: D.textSecondary }}>{onlyOrganises(heldRoles()) ? "Nothing else waits for you. The league itself, its table and its next round, is on Today." : "No fixtures in the coming week for your sides."}</p>
              )}
              <Days days={q.days} doorOf={doorOf} retry={q.retry}/>
              {q.later.total > 0 && (
                <>
                  <Card sx={{ padding: 0 }} data-testid="queue-later">
                    <button type="button" className="os-state" data-testid="queue-later-toggle" aria-expanded={q.later.shown > 0}
                            onClick={() => (q.later.shown > 0 ? q.hideLater() : q.showLater())} style={{ ...rowBtn, borderTop: 0, display: "flex", justifyContent: "space-between", alignItems: "center", fontFamily: D.body, fontSize: "14px", fontWeight: 600, color: D.textPrimary }}>
                      <span>Later · {q.later.total} {q.later.total === 1 ? "fixture" : "fixtures"}{q.later.first ? ` · from ${humanDate(q.later.first.date)}` : ""}</span>
                      <span aria-hidden="true">{q.later.shown > 0 ? "Hide" : "Show"}</span>
                    </button>
                  </Card>
                  {/* Drawn, and read, only once opened. */}
                  <Days days={q.later.days} doorOf={doorOf} retry={q.retry}/>
                  {q.later.shown > 0 && q.later.shown < q.later.total && (
                    <button type="button" className="os-state" data-testid="queue-later-more" onClick={q.showLater} style={{ ...tryBtn, margin: 0 }}>
                      Show the next {Math.min(8, q.later.total - q.later.shown)}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export { ReadinessOverview };
