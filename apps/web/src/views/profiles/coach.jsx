/**
 * A coach's profile (Profiles, 3 Dec 2026): the side he coaches and its
 * results by season, the boys who came through it, the sessions he led, his
 * qualifications and how to reach him. Shaping is lib/personProfile.js.
 *
 * READS, each one another screen already makes for this reader:
 *   side_season  his side's completed matches (the Team page's read)
 *   caps         his side's and the 1XI's ledgers (the Honours tab's read)
 *   honours      his side's honours (the captain's view's read)
 * and, handed in by Profiles, the roster, the training list and the coach
 * row itself (masked per column by the server). A boy is named only where the
 * roster read holds him. Signed out (the demo), the sample coach's own figures
 * are drawn and said to be the demo's.
 */
import { useState } from "react";
import { D, textOn } from "../../design/tokens.js";
import { signedIn } from "../../lib/api.js";
import { readState } from "../../lib/readState.js";
import { fitnessColor } from "../../lib/format.js";
import { resultsBySeason, resultsTotal, sessionsLedBy, sessionMix, hoursWords, wentOn, honoursOfSide } from "../../lib/personProfile.js";
import { Avatar, Badge, Card, ReadState } from "../../ui/primitives.jsx";
import { Icon } from "../../ui/icons.jsx";
import { Section, Plain, Figure, FigureGrid, ResultRing, Bars, Hero, initialsFrom, useReadIf } from "./parts.jsx";
import { roleText } from "../../lib/playingRole.js";
import { sessionTypeWord } from "../../lib/words.js";

const NEXT_SIDE = "1XI";

export default function CoachProfile({ c, players, training, seesFitness, onOpenPlayer }) {
  const live = signedIn();
  const [nonce, setNonce] = useState(0);
  const school = c.school ?? null, side = c.team ?? null;
  const seasonRead = useReadIf("side_season", school && side ? { schoolId: school, teamCode: side } : null, nonce);
  const sideCaps = useReadIf("caps", side && side !== NEXT_SIDE ? { teamCode: side } : null);
  const firstCaps = useReadIf("caps", side && side !== NEXT_SIDE ? { teamCode: NEXT_SIDE } : null);
  const honoursRead = useReadIf("honours", side ? { teamCode: side } : null);

  const seasons = live ? resultsBySeason(seasonRead.rows) : [];
  const total = resultsTotal(seasons);
  const resultsSaid = live ? readState(seasonRead, { what: "his side's results" }) : null;
  const led = sessionsLedBy(training, c);
  const mix = sessionMix(led);
  const minutes = mix.reduce((a, m) => a + m.minutes, 0);
  const squad = (players ?? []).filter((p) => p.team === side && (!school || p.school === school));
  const cameThrough = live && side !== NEXT_SIDE ? wentOn(sideCaps.rows, firstCaps.rows, players, school) : [];
  const honours = live ? honoursOfSide(honoursRead.rows, players, school, side) : [];
  const quals = Array.isArray(c.qualifications) ? c.qualifications.filter(Boolean) : [];
  const demoStats = !live && c.stats ? c.stats : null;

  return (
    <div data-testid="coach-profile" style={{ flex: 1, overflowY: "auto" }}>
      <Hero name={c.name} heroMark={initialsFrom(c.name)} color={D.emerald}
        badges={<>{c.role && <Badge color={D.emerald}>{c.role}</Badge>}{side && <Badge color={D.sky}>{side}</Badge>}{c.qual && <Badge color={D.teal}>{c.qual}</Badge>}</>}
        line={c.bio ?? (side ? `Coaches the ${side}.` : null)}/>

      <div style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "22px" }}>
        {/* The figures at a glance: only what a read returned. */}
        <FigureGrid min={120}>
          {live && total.played > 0 && <Figure label={`${side} matches completed`} value={total.played} color={D.sky}/>}
          {live && total.played > 0 && <Figure label="Won" value={total.won} sub={total.won ? `${Math.round((total.won / total.played) * 100)}% of completed` : null} color={D.emerald}/>}
          {demoStats && <Figure label="Matches (demo)" value={demoStats.matchesCoached} color={D.sky}/>}
          {demoStats && <Figure label="Win rate (demo)" value={`${demoStats.winRate}%`} color={D.emerald}/>}
          <Figure label="Sessions led" value={led.length} sub={led.length ? hoursWords(minutes) : null} color={D.violet}/>
          <Figure label={`In the ${side ?? "side"} now`} value={squad.length} sub="players you can open" color={D.amber}/>
          {cameThrough.length > 0 && <Figure label={`Went on to the ${NEXT_SIDE}`} value={cameThrough.length} color={D.amber}/>}
        </FigureGrid>

        <Section title={`The ${side ?? "side"}'s results, season by season`} icon="chart-column" testId="coach-results"
          sub={live ? "The side he coaches now, every completed match you may read" : null}>
          {!live ? (
            demoStats ? <Card sx={{ padding: "14px" }}><ResultRing won={demoStats.wins} lost={demoStats.losses} other={Math.max(0, demoStats.matchesCoached - demoStats.wins - demoStats.losses)}/><Plain>Demo figures, not a school&apos;s.</Plain></Card>
              : <Plain>Results appear once you sign in.</Plain>
          ) : !side || !school ? <Plain>No side is recorded against this coach.</Plain>
            : resultsSaid.state !== "ok" && resultsSaid.state !== "empty" ? <ReadState read={resultsSaid} compact onRetry={() => setNonce((n) => n + 1)} testId="coach-results-read-state"/>
            : !seasons.length ? <Plain testId="coach-results-empty">No completed matches of the {side} on SCRBRD yet.</Plain>
            : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))", gap: "10px" }}>
                {seasons.map((s) => (
                  <Card key={s.season} sx={{ padding: "12px 14px" }} data-testid={`coach-season-${s.season}`}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px", flexWrap: "wrap" }}>
                      <span style={{ fontFamily: D.head, fontSize: "15px", fontWeight: 800, color: D.textPrimary }}>{s.season}</span>
                      {s.current && <Badge color={D.emerald}>This season</Badge>}
                    </div>
                    <ResultRing won={s.won} lost={s.lost} other={s.other}/>
                  </Card>
                ))}
              </div>
            )}
        </Section>

        {side !== NEXT_SIDE && live && (
          <Section title={`Came through the ${side} to the ${NEXT_SIDE}`} icon="trending-up" testId="coach-went-on">
            {sideCaps.loading || firstCaps.loading ? <ReadState read={{ state: "loading", sentence: "Reading the team sheets…" }} compact/>
              : !cameThrough.length ? <Plain>No player you can open has gone on from the {side} to the {NEXT_SIDE} yet.</Plain>
              : <PlayerChips players={cameThrough.map((p) => ({ ...p, sub: p.since ? `${NEXT_SIDE} from ${p.since}` : NEXT_SIDE }))} onOpen={onOpenPlayer}/>}
          </Section>
        )}

        {live && honours.length > 0 && (
          <Section title={`Honours in the ${side}`} icon="award" testId="coach-honours">
            <PlayerChips players={honours.map((h) => ({ id: h.playerId, name: h.name, sub: [h.label, h.season].filter(Boolean).join(" · ") }))} onOpen={onOpenPlayer} tone={D.amber}/>
          </Section>
        )}

        <Section title="Training he led" icon="dumbbell" testId="coach-training">
          {!led.length ? <Plain testId="coach-training-empty">No training sessions led by {c.name} on SCRBRD yet.</Plain> : (
            <div style={{ display: "grid", gridTemplateColumns: "var(--g-2,1fr 1fr)", gap: "12px" }}>
              <Card sx={{ padding: "14px" }}>
                <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, marginBottom: "10px" }}>{led.length} {led.length === 1 ? "session" : "sessions"} · {hoursWords(minutes)}, by type</div>
                <Bars testId="coach-session-mix" color={D.violet} items={mix.map((m) => ({ key: m.type, label: sessionTypeWord(m.type), value: m.n, note: `${m.n} · ${hoursWords(m.minutes)}` }))}/>
              </Card>
              <Card sx={{ padding: "14px" }}>
                <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, marginBottom: "8px" }}>Most recent</div>
                {led.slice(0, 5).map((s) => (
                  <div key={s.id} style={{ padding: "6px 0", borderTop: `1px solid ${D.border}` }}>
                    <div style={{ fontFamily: D.body, fontSize: "13px", fontWeight: 600, color: D.textPrimary, overflowWrap: "anywhere" }}>{s.title}</div>
                    <div style={{ fontFamily: D.mono, fontSize: "12px", color: D.textMuted }}>{[s.date, s.team, s.venue].filter(Boolean).join(" · ")}</div>
                  </div>
                ))}
              </Card>
            </div>
          )}
        </Section>

        <Section title={`The ${side ?? "side"} now`} icon="users" testId="coach-squad">
          {!squad.length ? <Plain>No player of the {side ?? "side"} is one you can open.</Plain>
            : <PlayerChips players={squad.map((p) => ({ id: p.id, name: p.name, sub: roleText(p.role), dot: seesFitness ? fitnessColor(p.fitness) : null }))} onOpen={onOpenPlayer}/>}
        </Section>

        {Array.isArray(c.coachingCareer) && c.coachingCareer.length > 0 && (
          <Section title="Coaching career" icon="footprints" testId="coach-career">
            <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
              {c.coachingCareer.map((r, i) => (
                <li key={`${r.year}-${i}`} style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  {i > 0 && <span aria-hidden="true" style={{ color: D.textMuted }}>→</span>}
                  <div style={{ padding: "8px 12px", borderRadius: D.md, background: D.surf2, border: `1px solid ${D.border}` }}>
                    <div style={{ fontFamily: D.mono, fontSize: "12px", color: D.textMuted }}>{r.year}</div>
                    <div style={{ fontFamily: D.body, fontSize: "13px", fontWeight: 600, color: D.textPrimary }}>{r.role} · {r.team}</div>
                  </div>
                </li>
              ))}
            </ol>
          </Section>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "var(--g-2,1fr 1fr)", gap: "12px" }}>
          <Section title="Qualifications" icon="graduation-cap" testId="coach-quals">
            {quals.length ? (
              <Card sx={{ padding: "12px 14px" }}>
                {quals.map((q) => <div key={q} style={{ display: "flex", gap: "8px", alignItems: "flex-start", padding: "4px 0", fontFamily: D.body, fontSize: "13px", color: D.textSecondary }}><span aria-hidden="true" style={{ color: textOn(D.emerald) }}><Icon name="check"/></span>{q}</div>)}
                {c.specialisation && <div style={{ marginTop: "8px", fontFamily: D.body, fontSize: "12px", color: D.textMuted, lineHeight: 1.5 }}>{c.specialisation}</div>}
              </Card>
            ) : <Plain>No qualifications recorded on SCRBRD yet.</Plain>}
          </Section>
          <Section title="Contact" icon="phone" testId="coach-contact">
            <Card sx={{ padding: "12px 14px" }}>
              {[["phone", "Phone", c.phone, c.phone ? `tel:${c.phone.replace(/\s+/g, "")}` : null], ["mail", "Email", c.email, c.email ? `mailto:${c.email}` : null]].map(([ic, l, v, href]) => (
                <div key={l} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", minHeight: "44px", borderBottom: `1px solid ${D.border}` }}>
                  <span style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, display: "inline-flex", gap: "6px", alignItems: "center" }}><Icon name={ic}/> {l}</span>
                  {href ? <a href={href} style={{ fontFamily: D.body, fontSize: "13px", color: D.indigoText, minHeight: "44px", display: "inline-flex", alignItems: "center", overflowWrap: "anywhere" }}>{v}</a>
                    : <span style={{ fontFamily: D.body, fontSize: "13px", color: D.textMuted }}>Not shown to you</span>}
                </div>
              ))}
            </Card>
          </Section>
        </div>
      </div>
    </div>
  );
}

/** Boys as buttons that open their page: name, a line under it, and his fitness dot where the reader reads it. */
export function PlayerChips({ players, onOpen, tone = D.emerald }) {
  return (
    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
      {players.map((p, i) => (
        <button key={`${p.id}-${i}`} type="button" onClick={() => onOpen?.(p.id)} className="pressBtn" data-testid={`profile-open-${p.id}`}
          style={{ display: "flex", alignItems: "center", gap: "8px", minHeight: "44px", padding: "6px 12px 6px 6px", background: D.surf2, borderRadius: D.md, border: `1px solid ${D.border}`, cursor: "pointer", textAlign: "left", maxWidth: "100%" }}>
          <Avatar name={p.name} size={28} color={p.dot ?? tone}/>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: "block", fontFamily: D.body, fontSize: "13px", fontWeight: 600, color: D.textPrimary, overflowWrap: "anywhere" }}>{p.name}</span>
            {p.sub && <span style={{ display: "block", fontFamily: D.mono, fontSize: "12px", color: D.textMuted, overflowWrap: "anywhere" }}>{p.sub}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}
