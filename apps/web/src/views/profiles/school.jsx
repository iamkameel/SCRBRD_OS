/**
 * A school on Profiles (3 Dec 2026): its sides, each side's results this
 * season, its honours board, its record holders and its grounds. Signed in
 * only, inside the app; never the public page, which this does not touch.
 *
 * NO NEW READ, AND NO CHILD NAMED WHO IS NOT ALREADY THE READER'S.
 *   sides        the roster read Profiles already holds: a side and how many
 *                boys the reader reads in it, never a name
 *   results      `side_season`, per side (the Team page's read)
 *   honours      `honours` (the captain's view's read), held to the roster
 *   records      `record_boards` for one side at a time (Records' read), a
 *                holder named only where the roster read holds him
 *   grounds      `grounds`, `ground_conditions`, `matches` (Fields' reads)
 */
import { useEffect, useState } from "react";
import { D, textOn } from "../../design/tokens.js";
import { signedIn } from "../../lib/api.js";
import { useLive, readLive } from "../../lib/live.js";
import { readState } from "../../lib/readState.js";
import { schoolsOf, resultsBySeason, schoolHonours, recordHolders, groundsOf, sideOrder } from "../../lib/personProfile.js";
import { figureOf, metricLabel, whereWords, groupLabel } from "../../lib/records.js";
import { Badge, Card, ReadState } from "../../ui/primitives.jsx";
import { Icon } from "../../ui/icons.jsx";
import { Section, Plain, Figure, FigureGrid, ResultRing, Hero, initialsFrom, useReadIf } from "./parts.jsx";

export default function SchoolsArea({ role, players, catTabs }) {
  const matches = useLive("matches", role);
  const schools = schoolsOf(players, matches.rows);
  const [sel, setSel] = useState(null);
  const school = schools.find((s) => s.id === sel) ?? null;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "var(--g-side-l,220px 1fr)", gap: "16px", alignItems: "start" }}>
      <div>
        {catTabs}
        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }} data-testid="schools-list">
          {!schools.length && <Plain testId="schools-empty">No school on your roster yet.</Plain>}
          {schools.map((s) => (
            <button key={s.id} type="button" onClick={() => setSel(s.id)} className="pressBtn" data-testid={`roster-school-pick-${s.id}`} aria-pressed={sel === s.id}
              style={{ width: "100%", minHeight: "44px", padding: "8px 10px", borderRadius: D.md, cursor: "pointer", textAlign: "left",
                border: `1px solid ${sel === s.id ? D.indigo + "66" : D.border}`, background: sel === s.id ? D.indigo + "12" : D.surf1 }}>
              <div style={{ fontFamily: D.body, fontSize: "13px", fontWeight: 600, color: D.textPrimary, overflowWrap: "anywhere" }}>{s.name ?? "A school"}</div>
              <div style={{ fontFamily: D.mono, fontSize: "12px", color: D.textMuted }}>{s.sides.length} {s.sides.length === 1 ? "side" : "sides"}</div>
            </button>
          ))}
        </div>
      </div>
      <div style={{ minHeight: "300px", display: "flex", flexDirection: "column" }}>
        {school ? <SchoolProfile key={school.id} school={school} role={role} players={players} matches={matches.rows}/>
          : <Card sx={{ padding: "40px 24px", textAlign: "center" }}><Plain>Choose a school to see its sides, results, honours and grounds.</Plain></Card>}
      </div>
    </div>
  );
}

/** Each side's season, read side by side (one `side_season` read per side, as the Team page reads one). */
function useSideSeasons(school, sides, nonce) {
  const key = sides.join("|");
  const [state, setState] = useState({ loading: true, perSide: {} });
  useEffect(() => {
    if (!signedIn() || !school || !key) { setState({ loading: false, perSide: {} }); return; }
    let cancelled = false;
    setState({ loading: true, perSide: {} });
    Promise.all(key.split("|").map(async (side) => [side, await readLive("side_season", { schoolId: school, teamCode: side })]))
      .then((pairs) => { if (!cancelled) setState({ loading: false, perSide: Object.fromEntries(pairs) }); });
    return () => { cancelled = true; };
  }, [school, key, nonce]);
  return state;
}

export function SchoolProfile({ school, role, players, matches }) {
  const sides = school.sides.map((s) => s.side);
  const [nonce, setNonce] = useState(0);
  const retry = () => setNonce((n) => n + 1);
  const seasons = useSideSeasons(school.id, sides, nonce);
  const honoursRead = useLive("honours", role);
  const grounds = useLive("grounds", role);
  const conditions = useLive("ground_conditions", role);
  const [recordSide, setRecordSide] = useState(sides[0] ?? null);
  const records = useReadIf("record_boards", recordSide ? { schoolId: school.id, teamCode: recordSide } : null, nonce);

  const honours = schoolHonours(honoursRead.rows, players, school.id);
  const ground = groundsOf(grounds.rows, conditions.rows, matches, school.id);
  const holders = recordHolders(records.rows, players);
  const boys = school.sides.reduce((a, s) => a + s.boys, 0);

  // This season per side: the server's current season where it has matches, else the latest it has.
  const sideResults = sides.map((side) => {
    const rows = seasons.perSide[side];
    if (rows == null) return { side, read: false, season: null };
    const s = resultsBySeason(rows);
    return { side, read: true, season: s.find((x) => x.current) ?? s[0] ?? null };
  });
  // The ring and the figure are this season's only; a side's card may show its latest season, and says which.
  const played = sideResults.filter((r) => r.season?.current);
  const won = played.reduce((a, r) => a + r.season.won, 0), lost = played.reduce((a, r) => a + r.season.lost, 0), other = played.reduce((a, r) => a + r.season.other, 0);
  const honoursBySeason = [...new Set(honours.map((h) => h.season).filter(Boolean))].sort((a, b) => b.localeCompare(a));

  return (
    <Card sx={{ padding: 0 }} data-testid="school-profile">
      <Hero name={school.name ?? "School"} heroMark={initialsFrom(school.name)} color={D.indigo}
        badges={<Badge color={D.indigo}>{sides.length} {sides.length === 1 ? "side" : "sides"}</Badge>}
        line="Inside the app, from what you may read. The school's public page is separate and unchanged."/>
      <div style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "22px" }}>
        <FigureGrid min={120}>
          <Figure label="Sides" value={sides.length} color={D.indigo}/>
          <Figure label="Players you can open" value={boys} color={D.amber}/>
          {played.length > 0 && <Figure label="Won this season" value={won} sub={`of ${won + lost + other} completed`} color={D.emerald}/>}
          {honours.length > 0 && <Figure label="Honours" value={honours.length} color={D.amber}/>}
          {ground.length > 0 && <Figure label={ground.length === 1 ? "Ground" : "Grounds"} value={ground.length} color={D.sky}/>}
        </FigureGrid>

        <Section title="Side by side" icon="chart-column" testId="school-results" sub="Each side's latest season on SCRBRD; the ring is this season's">
          {seasons.loading ? <ReadState read={{ state: "loading", sentence: "Reading each side's season…" }} compact/>
            : !signedIn() ? <Plain>Results appear once you sign in.</Plain>
            : !sideResults.some((r) => r.season) ? <Plain testId="school-results-empty">No completed match of a side of this school on SCRBRD yet.</Plain>
            : (
              <>
                {played.length > 0 ? <Card sx={{ padding: "14px" }}><ResultRing won={won} lost={lost} other={other} size={80} testId="school-ring"/></Card>
                  : <Plain>No completed match this season yet.</Plain>}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(180px,1fr))", gap: "10px" }}>
                  {sideResults.map((r) => (
                    <Card key={r.side} sx={{ padding: "12px 14px" }} data-testid={`school-side-${r.side}`}>
                      <div style={{ display: "flex", alignItems: "baseline", gap: "8px", flexWrap: "wrap", marginBottom: "8px" }}>
                        <span style={{ fontFamily: D.head, fontSize: "15px", fontWeight: 800, color: D.textPrimary }}>{r.side}</span>
                        {r.season && <span style={{ fontFamily: D.mono, fontSize: "12px", color: D.textMuted }}>{r.season.current ? `${r.season.season}, this season` : r.season.season}</span>}
                      </div>
                      {!r.read ? <ReadState read={{ state: "failed", sentence: "Couldn't load this side's season.", retry: true }} compact onRetry={retry} testId={`school-side-${r.side}-read-state`}/>
                        : r.season ? <ResultRing won={r.season.won} lost={r.season.lost} other={r.season.other} size={56}/>
                        : <Plain>No completed match yet.</Plain>}
                    </Card>
                  ))}
                </div>
              </>
            )}
        </Section>

        <Section title="Honours board" icon="award" testId="school-honours" sub="Players you can open">
          {honoursRead.loading && !honours.length ? <ReadState read={{ state: "loading", sentence: "Reading the honours…" }} compact/>
            : !honours.length ? <Plain testId="school-honours-empty">No honours on the board yet.</Plain>
            : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {honoursBySeason.map((season) => (
                  <Card key={season} sx={{ padding: "12px 14px" }}>
                    <div style={{ fontFamily: D.head, fontSize: "15px", fontWeight: 800, color: D.textPrimary, marginBottom: "6px" }}>{season}</div>
                    {honours.filter((h) => h.season === season).map((h) => (
                      <div key={h.id} style={{ display: "flex", gap: "10px", alignItems: "baseline", flexWrap: "wrap", padding: "5px 0", borderTop: `1px solid ${D.border}` }}>
                        <span aria-hidden="true" style={{ color: textOn(D.amber) }}><Icon name={/captain/.test(h.kind ?? "") ? "crown" : "medal"}/></span>
                        <span style={{ fontFamily: D.body, fontSize: "13px", fontWeight: 600, color: D.textPrimary }}>{h.label}</span>
                        <span style={{ fontFamily: D.body, fontSize: "13px", color: D.textSecondary }}>{h.name}</span>
                        {h.team && <span style={{ fontFamily: D.mono, fontSize: "12px", color: D.textMuted }}>{h.team}</span>}
                      </div>
                    ))}
                  </Card>
                ))}
              </div>
            )}
        </Section>

        <Section title="Records" icon="trophy" testId="school-records">
          <div role="group" aria-label="Side" style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            {[...sides].sort((a, b) => sideOrder(a) - sideOrder(b)).map((s) => (
              <button key={s} type="button" onClick={() => setRecordSide(s)} aria-pressed={recordSide === s} className="pressBtn" data-testid={`school-records-side-${s}`}
                style={{ minHeight: "44px", minWidth: "44px", padding: "0 14px", borderRadius: D.pill, cursor: "pointer", fontFamily: D.body, fontSize: "13px",
                  border: `1px solid ${recordSide === s ? D.indigo + "66" : D.border}`, background: recordSide === s ? D.indigo + "14" : "transparent", color: recordSide === s ? D.indigoText : D.textSecondary }}>{s}</button>
            ))}
          </div>
          {records.loading ? <ReadState read={{ state: "loading", sentence: "Reading the record boards…" }} compact/>
            : records.error ? <ReadState read={readState(records, { what: "the record boards" })} compact onRetry={retry} testId="school-records-read-state"/>
            : !holders.length ? <Plain testId="school-records-empty">No records yet for the {recordSide}. A record appears once a match of this side is verified.</Plain>
            : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))", gap: "10px" }}>
                {holders.map((r, i) => (
                  <Card key={`${r.metric}-${r.group}-${r.format}-${i}`} sx={{ padding: "12px 14px" }} data-testid="school-record">
                    <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted }}>{[metricLabel(r.metric), r.format, groupLabel(r.group)].filter(Boolean).join(" · ")}</div>
                    <div style={{ fontFamily: D.mono, fontSize: "20px", fontWeight: 700, color: D.textPrimary, marginTop: "2px" }}>{figureOf(r)}</div>
                    <div style={{ fontFamily: D.body, fontSize: "13px", color: D.textSecondary, marginTop: "2px" }}>{r.name ?? "A player you cannot open"}{r.equalled ? " (equalled)" : ""}</div>
                    <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted }}>{whereWords(r)}</div>
                  </Card>
                ))}
              </div>
            )}
        </Section>

        <Section title="Grounds" icon="map-pin" testId="school-grounds">
          {!ground.length ? <Plain>No ground of this school on SCRBRD yet.</Plain> : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))", gap: "10px" }}>
              {ground.map((x) => (
                <Card key={x.ground.id} sx={{ padding: "12px 14px" }}>
                  <div style={{ fontFamily: D.body, fontSize: "14px", fontWeight: 700, color: D.textPrimary }}>{x.ground.name}</div>
                  <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, marginTop: "2px" }}>
                    {[x.hosted ? `${x.hosted} ${x.hosted === 1 ? "match" : "matches"} hosted` : "No match hosted yet", x.condition ? "condition reported" : "no condition report"].join(" · ")}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </Section>
      </div>
    </Card>
  );
}
