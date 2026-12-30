/**
 * The Journey tab: a boy's story on SCRBRD in one scroll (Profiles; Kameel,
 * 3 Dec 2026). The sides he came through, his seasons with their lines, his
 * best figures, his marks in the order he made them, and his honours as a
 * cabinet. The shaping is lib/journey.js; this file only draws it.
 *
 * TWO READS, NO MORE. `career_by_season` for this boy (the read Analytics
 * and Awards already make for the same reader, narrowed by the server to the
 * boys whose figures are his, REACH-D2) and `recognition` for this boy (the
 * read the Recognition card above the tabs already makes). Each says its own
 * state: still coming, could not be read, not this reader's to read, or none
 * on record. Signed out (the demo), the seasons are the labelled sample the
 * Analytics bars draw, split from the sample player's own totals.
 */
import { useState } from "react";
import { D, textOn } from "../../design/tokens.js";
import { signedIn } from "../../lib/api.js";
import { useLive } from "../../lib/live.js";
import { readState } from "../../lib/readState.js";
import { demoSeasonRows } from "../../lib/seasonBars.js";
import { rowRate } from "../../lib/compare.js";
import { honourWords, provenanceOf, dayMonthYear, seasonOnce } from "../../lib/recognitionWords.js";
import { journeySeasons, sidePath, journeyMoments, bestFigures, cabinet, seasonHonours, journeyHeadline } from "../../lib/journey.js";
import { Badge, Card, ReadState } from "../../ui/primitives.jsx";
import { Icon } from "../../ui/icons.jsx";
import { SealMark } from "../../ui/sealMark.jsx";
import { Section, Plain, Figure, FigureGrid, SeasonSpark } from "./parts.jsx";


export default function PlayerJourney({ player, role, accent = D.emerald }) {
  const [nonce, setNonce] = useState(0);
  const retry = () => setNonce((n) => n + 1);
  const live = signedIn();
  const seasonRead = useLive("career_by_season", role, nonce, live ? { playerId: player.id } : null);
  const recRead = useLive("recognition", role, nonce, { playerId: player.id });

  const seasonRows = live ? seasonRead.rows : demoSeasonRows([player]);
  const seasons = journeySeasons(seasonRows, player.id);
  const recognition = live ? recRead.rows : [];
  const path = sidePath(recognition, player.team ?? null);
  const moments = journeyMoments(recognition);
  const cab = cabinet(recognition);
  const best = bestFigures(seasons, recognition, player);
  const headline = journeyHeadline(seasons, path, cab);

  const seasonsSaid = live ? readState({ ...seasonRead, rows: seasons }, { what: "his seasons" }) : { state: seasons.length ? "ok" : "empty" };
  const recSaid = live ? readState(recRead, { what: "his honours and milestones" }) : { state: "empty" };
  const seasonsOk = seasonsSaid.state === "ok";
  const recAnswered = recSaid.state === "ok" || recSaid.state === "empty";
  const first = (player.name ?? "").trim().split(/\s+/)[0] || "He";

  return (
    <div data-testid="profile-journey" style={{ display: "flex", flexDirection: "column", gap: "22px" }}>
      {/* The story at a glance, from the figures below and nothing else. */}
      <Card sx={{ padding: "16px", background: `linear-gradient(120deg,${accent}14,${D.surf1} 70%)` }} data-testid="journey-headline">
        <div style={{ fontFamily: D.head, fontSize: "16px", fontWeight: 800, color: D.textPrimary }}>{player.name}&apos;s journey</div>
        <div style={{ fontFamily: D.body, fontSize: "14px", color: D.textSecondary, marginTop: "4px", lineHeight: 1.5 }}>
          {headline ?? "His story starts with his first match on SCRBRD."}
        </div>
        <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, marginTop: "8px", lineHeight: 1.5 }}>
          {live ? "From the match record and the team sheets: the seasons and honours you may read." : "Demo: sample seasons, split from the sample player's totals. Nothing here is a school's."}
        </div>
      </Card>

      {/* The sides he came through, in the order he first played for them. */}
      <Section title="The sides he came through" icon="footprints" testId="journey-path">
        {live && !recAnswered ? <ReadState read={recSaid} compact onRetry={retry} testId="journey-path-read-state"/> : (
          <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexWrap: "wrap", alignItems: "stretch", gap: "6px" }}>
            {path.map((s, i) => (
              <li key={s.side} style={{ display: "flex", alignItems: "center", gap: "6px" }} data-testid={`journey-side-${s.side}`}>
                {i > 0 && <span aria-hidden="true" style={{ color: D.textMuted, fontFamily: D.mono, fontSize: "14px" }}>→</span>}
                <div style={{ padding: "10px 12px", minWidth: "96px", borderRadius: D.md, background: s.current ? accent + "16" : D.surf2,
                              border: `1px solid ${s.current ? accent + "66" : D.border}` }}>
                  <div style={{ fontFamily: D.head, fontSize: "16px", fontWeight: 800, color: s.current ? textOn(accent) : D.textPrimary }}>{s.side}</div>
                  <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, marginTop: "2px" }}>
                    {s.debut ? `First game ${dayMonthYear(s.debut)}` : "No first game on record"}
                  </div>
                  {s.appearances != null && <div style={{ fontFamily: D.mono, fontSize: "12px", color: D.textMuted }}>{s.appearances} {s.appearances === 1 ? "game" : "games"}{s.capNo != null ? ` · cap #${s.capNo}` : ""}</div>}
                  {s.current && <div style={{ fontFamily: D.body, fontSize: "12px", fontWeight: 600, color: textOn(accent), marginTop: "2px" }}>His side now</div>}
                </div>
              </li>
            ))}
            {!path.length && <li><Plain>No side on record yet.</Plain></li>}
          </ol>
        )}
      </Section>

      {/* Season by season: two lines over every season, then each season. */}
      <Section title="Season by season" icon="calendar-days" testId="journey-seasons">
        {!seasonsOk ? (
          seasonsSaid.state === "empty"
            ? <Plain testId="journey-seasons-empty">No seasons on SCRBRD yet: his figures start with his first scored match.</Plain>
            : <ReadState read={seasonsSaid} compact onRetry={retry} testId="journey-seasons-read-state"/>
        ) : (
          <>
            {seasons.length > 1 && (
              <div style={{ display: "grid", gridTemplateColumns: "var(--g-2,1fr 1fr)", gap: "10px" }}>
                {seasons.some((s) => s.batted) && <SeasonSpark testId="journey-spark-runs" seasons={seasons} values={seasons.map((s) => s.runsShown)} color={D.cyan} label="Runs by season" none="did not bat"/>}
                {seasons.some((s) => s.bowled) && <SeasonSpark testId="journey-spark-wickets" seasons={seasons} values={seasons.map((s) => s.wktsShown)} color={D.violet} label="Wickets by season" none="did not bowl"/>}
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {[...seasons].reverse().map((s) => <SeasonRow key={s.season} s={s} max={Math.max(1, ...seasons.map((x) => x.runsShown ?? 0))} honours={seasonHonours(recognition, s.season)} accent={accent}/>)}
            </div>
          </>
        )}
      </Section>

      {/* Best figures: only what the reads hold, each with where it came from. */}
      {(seasonsOk || recAnswered) && (best.topScore || best.seasonRuns || best.seasonWickets || best.inningsWickets || best.hatTricks > 0) && (
        <Section title="Best figures" icon="trophy" testId="journey-best">
          <FigureGrid min={130}>
            {best.topScore && <Figure testId="journey-best-score" label="Highest score on record" value={best.topScore.value}
              sub={[best.topScore.opponent && `v ${best.topScore.opponent}`, best.topScore.on && dayMonthYear(best.topScore.on)].filter(Boolean).join(", ") || null} color={D.amber}/>}
            {best.inningsWickets && <Figure label="Most wickets in an innings" value={best.inningsWickets.value}
              sub={[best.inningsWickets.opponent && `v ${best.inningsWickets.opponent}`, best.inningsWickets.on && dayMonthYear(best.inningsWickets.on)].filter(Boolean).join(", ") || null} color={D.violet}/>}
            {best.seasonRuns && <Figure label="Best season, runs" value={best.seasonRuns.value} sub={best.seasonRuns.season} color={D.cyan}/>}
            {best.seasonWickets && <Figure label="Best season, wickets" value={best.seasonWickets.value} sub={best.seasonWickets.season} color={D.violet}/>}
            {best.hatTricks > 0 && <Figure label={best.hatTricks === 1 ? "Hat-trick" : "Hat-tricks"} value={best.hatTricks} color={D.rose}/>}
          </FigureGrid>
        </Section>
      )}

      {/* His marks and debuts, oldest first: the story in the order it happened. */}
      <Section title="Milestones" icon="flame" testId="journey-moments">
        {live && !recAnswered ? <ReadState read={recSaid} compact onRetry={retry} testId="journey-moments-read-state"/>
          : !moments.length ? <Plain testId="journey-moments-empty">{live ? `No milestones yet. ${first}'s first fifty, five-for or new side will be here.` : "Milestones appear once you sign in: they come from the scored matches."}</Plain>
          : (
            <ol style={{ listStyle: "none", margin: 0, padding: 0, position: "relative" }}>
              <div aria-hidden="true" style={{ position: "absolute", left: "7px", top: "8px", bottom: "8px", width: "2px", background: D.border }}/>
              {moments.map((m) => {
                const tone = m.kind === "debut" ? D.sky : m.kind === "five_for" || m.kind === "hat_trick" || m.kind === "career_wickets" ? D.violet : D.amber;
                const said = provenanceOf(m.row);
                return (
                  <li key={m.key} data-testid={`journey-moment-${m.kind}`} style={{ position: "relative", paddingLeft: "26px", paddingBottom: "12px" }}>
                    <span aria-hidden="true" style={{ position: "absolute", left: m.first ? "0" : "2px", top: "4px", width: m.first ? "16px" : "12px", height: m.first ? "16px" : "12px",
                      borderRadius: "50%", background: m.first ? tone : D.surf1, border: `2px solid ${tone}` }}/>
                    <div style={{ fontFamily: D.mono, fontSize: "12px", color: D.textMuted }}>{m.on ? dayMonthYear(m.on) : "Date not on record"}</div>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", fontFamily: D.body, fontSize: "14px", fontWeight: m.first ? 700 : 600, color: D.textPrimary }}>
                      {m.row.family === "milestone" && <SealMark sealed={!!m.row.sealedOn}/>}{m.title}
                    </div>
                    {(m.detail || said.length > 0) && <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, marginTop: "2px" }}>{[m.detail, ...said].filter(Boolean).join(" · ")}</div>}
                  </li>
                );
              })}
            </ol>
          )}
      </Section>

      {/* The cabinet: honours as trophies, caps as caps, a withdrawn honour apart and plain. */}
      <Section title="Honours cabinet" icon="award" testId="journey-cabinet">
        {live && !recAnswered ? <ReadState read={recSaid} compact onRetry={retry} testId="journey-cabinet-read-state"/>
          : !cab.honours.length && !cab.caps.length && !cab.withdrawn.length
            ? <Plain testId="journey-cabinet-empty">{live ? "No honours yet." : "Honours appear once you sign in."}</Plain>
            : (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(150px,1fr))", gap: "8px" }}>
                  {cab.honours.map((h, i) => (
                    <div key={`h-${h.id ?? i}`} data-testid="journey-honour" title={[h.citation, h.isPublic ? "on the public board" : null].filter(Boolean).join(" · ") || undefined}
                      style={{ padding: "12px", borderRadius: D.md, background: D.amber + "12", border: `1px solid ${D.amber}44`, display: "flex", gap: "10px", alignItems: "flex-start" }}>
                      <span aria-hidden="true" style={{ fontSize: "22px", color: textOn(D.amber), display: "inline-flex", flexShrink: 0 }}><Icon name={/captain/i.test(h.kind ?? "") ? "crown" : /colour/i.test(h.kind ?? "") ? "medal" : "trophy"}/></span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontFamily: D.body, fontSize: "13px", fontWeight: 700, color: D.textPrimary, overflowWrap: "anywhere" }}>{h.label}</div>
                        <div style={{ fontFamily: D.mono, fontSize: "12px", color: D.textMuted }}>{[seasonOnce(h), h.sideCode].filter(Boolean).join(" · ") || (h.on ? dayMonthYear(h.on) : "")}</div>
                        {h.citation && <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textSecondary, marginTop: "4px", lineHeight: 1.4, overflowWrap: "anywhere" }}>{h.citation}</div>}
                        {h.isPublic && <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, marginTop: "4px", display: "flex", alignItems: "center", gap: "4px" }}><Icon name="landmark"/> On the public board</div>}
                      </div>
                    </div>
                  ))}
                  {cab.caps.map((c) => (
                    <div key={`c-${c.sideCode}`} data-testid="journey-cap" style={{ padding: "12px", borderRadius: D.md, background: D.sky + "10", border: `1px solid ${D.sky}40`, display: "flex", gap: "10px", alignItems: "flex-start" }}>
                      <span aria-hidden="true" style={{ fontSize: "22px", color: textOn(D.sky), display: "inline-flex", flexShrink: 0 }}><Icon name="shirt"/></span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontFamily: D.body, fontSize: "13px", fontWeight: 700, color: D.textPrimary }}>{c.sideCode} cap{c.value != null ? ` #${c.value}` : ""}</div>
                        <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, overflowWrap: "anywhere" }}>{c.label}</div>
                      </div>
                    </div>
                  ))}
                </div>
                {cab.withdrawn.length > 0 && (
                  <div data-testid="journey-withdrawn" style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, lineHeight: 1.6 }}>
                    {cab.withdrawn.map((w, i) => <div key={`w-${w.id ?? i}`}>{honourWords(w)}</div>)}
                  </div>
                )}
              </>
            )}
      </Section>
    </div>
  );
}

/** One season: its runs against his best season, its wickets, its rates and its honours. */
function SeasonRow({ s, max, honours, accent }) {
  const avg = rowRate(s, "avg"), econ = rowRate(s, "econ");
  return (
    <Card sx={{ padding: "12px 14px" }} data-testid={`journey-season-${s.season}`}>
      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "8px" }}>
        <span style={{ fontFamily: D.head, fontSize: "15px", fontWeight: 800, color: D.textPrimary }}>{s.season}</span>
        {s.currentSeason && <Badge color={accent}>This season</Badge>}
        {honours.map((h, i) => <Badge key={`${h.id ?? i}`} color={D.amber}>{h.label}</Badge>)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(110px,1fr))", gap: "6px 12px" }}>
        <Cell label="Runs" value={s.batted ? s.runsShown : "did not bat"} sub={s.batted ? `${s.innings} inns · avg ${avg.held ? "—" : avg.text}` : null}/>
        <Cell label="Wickets" value={s.bowled ? s.wktsShown : "did not bowl"} sub={s.bowled ? `econ ${econ.held ? "—" : econ.text}` : null}/>
        {s.catchesShown > 0 && <Cell label="Catches" value={s.catchesShown} sub={s.stumpings ? `${s.stumpings} stumped` : null}/>}
      </div>
      {s.batted && s.runsShown > 0 && (
        <div aria-hidden="true" style={{ marginTop: "8px", height: "6px", borderRadius: D.pill, background: D.surf2, overflow: "hidden" }}>
          <div style={{ height: "100%", width: `${Math.max(3, (s.runsShown / max) * 100)}%`, background: D.sky, borderRadius: D.pill }}/>
        </div>
      )}
    </Card>
  );
}

function Cell({ label, value, sub }) {
  const word = typeof value === "string";
  return (
    <div>
      <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted }}>{label}</div>
      <div style={{ fontFamily: word ? D.body : D.mono, fontSize: word ? "13px" : "18px", fontWeight: word ? 400 : 700, color: word ? D.textMuted : D.textPrimary }}>{value}</div>
      {sub && <div style={{ fontFamily: D.mono, fontSize: "12px", color: D.textMuted }}>{sub}</div>}
    </div>
  );
}
