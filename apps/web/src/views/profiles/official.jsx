/**
 * Umpires and scorers on Profiles (3 Dec 2026): who stood at the fixtures this
 * reader may read, and each one's record of duties by season, ground and
 * competition. Shaping is lib/personProfile.js.
 *
 * NO NEW READ. `officials` is the Officials screen's own read (match_official
 * under fixture.read, hidden while the Officials module is off), `matches`
 * and `competitions` the fixture list's, `users` People's (used here only to
 * tell an adult scorer's account from a pupil's). No API route was added: the
 * appointments were already this reader's to read. A scorer can be a pupil,
 * so somebody who has only scored is listed only when plainly an adult
 * (officialsDirectory()).
 *
 * The area draws its own list and profile, in the Profiles page's two
 * columns, with the page's category switch at the top of the list.
 */
import { useState } from "react";
import { D } from "../../design/tokens.js";
import { useLive } from "../../lib/live.js";
import { readState } from "../../lib/readState.js";
import { humanDate } from "../../lib/format.js";
import { officialsDirectory, officialRecord, dutyWord } from "../../lib/personProfile.js";
import { Avatar, Badge, Card, ReadState } from "../../ui/primitives.jsx";
import { Section, Plain, Figure, FigureGrid, Bars, Hero, initialsFrom } from "./parts.jsx";

export default function OfficialsArea({ role, staff, catTabs }) {
  const [nonce, setNonce] = useState(0);
  const read = useLive("officials", role, nonce);
  const matches = useLive("matches", role, nonce);
  const comps = useLive("competitions", role, nonce);
  const users = useLive("users", role, nonce);
  const [sel, setSel] = useState(null);
  const people = officialsDirectory(read.rows, { staff, users: users.rows });
  const said = readState({ ...read, rows: people }, { what: "the officials" });
  const person = people.find((p) => p.key === sel) ?? null;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "var(--g-side-l,220px 1fr)", gap: "16px", alignItems: "start" }}>
      <div>
        {catTabs}
        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }} data-testid="officials-list">
          {said.state !== "ok" && (said.state === "empty"
            ? <Plain testId="officials-empty">No umpire or scorer appointed to a fixture you can read yet.</Plain>
            : <ReadState read={said} compact onRetry={() => setNonce((n) => n + 1)} testId="officials-read-state"/>)}
          {people.map((p) => (
            <button key={p.key} type="button" onClick={() => setSel(p.key)} className="pressBtn" data-testid={`roster-official-${p.key}`} aria-pressed={sel === p.key}
              style={{ width: "100%", minHeight: "44px", padding: "7px 10px", borderRadius: D.md, cursor: "pointer", textAlign: "left",
                border: `1px solid ${sel === p.key ? D.cyan + "66" : D.border}`, background: sel === p.key ? D.cyan + "12" : D.surf1 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Avatar name={p.name} size={28} color={D.cyan}/>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontFamily: D.body, fontSize: "12px", fontWeight: sel === p.key ? 600 : 400, color: D.textPrimary, overflowWrap: "anywhere" }}>{p.name}</div>
                  <div style={{ fontFamily: D.mono, fontSize: "12px", color: D.textMuted }}>{p.duties.map(dutyWord).join(" · ")} · {p.appointments}</div>
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
      <div style={{ minHeight: "300px", display: "flex", flexDirection: "column" }}>
        {person ? <OfficialProfile key={person.key} person={person} rows={read.rows} matches={matches.rows} competitions={comps.rows}/>
          : <Card sx={{ padding: "40px 24px", textAlign: "center" }}><Plain>Choose an umpire or a scorer to see the matches they have stood at.</Plain></Card>}
      </div>
    </div>
  );
}

export function OfficialProfile({ person, rows, matches, competitions }) {
  const rec = officialRecord(person.key, rows, matches, competitions);
  const seasons = rec.bySeason;
  return (
    <Card sx={{ padding: 0 }} data-testid="official-profile">
      <Hero name={person.name} initialsOf={initialsFrom(person.name)} color={D.cyan}
        badges={<>{person.duties.map((d) => <Badge key={d} color={d === "scorer" ? D.violet : D.cyan}>{dutyWord(d)}</Badge>)}{person.panel && <Badge color={D.textMuted}>{person.panel}</Badge>}</>}
        line="From the appointments to fixtures you may read."/>
      <div style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "22px" }}>
        <FigureGrid min={120}>
          <Figure label="Appointments" value={rec.appointments.length} color={D.cyan}/>
          {rec.done > 0 && <Figure label="Matches completed" value={rec.done} color={D.emerald}/>}
          {seasons.length > 0 && <Figure label={seasons.length === 1 ? "Season" : "Seasons"} value={seasons.length} sub={seasons.length > 1 ? `${seasons[seasons.length - 1].season} to ${seasons[0].season}` : seasons[0].season} color={D.amber}/>}
          {rec.grounds.length > 0 && <Figure label={rec.grounds.length === 1 ? "Ground" : "Grounds"} value={rec.grounds.length} color={D.violet}/>}
        </FigureGrid>

        <Section title="Season by season" icon="calendar-days" testId="official-seasons">
          {!seasons.length ? <Plain>No season on record for these appointments.</Plain>
            : <Bars color={D.cyan} items={seasons.map((s) => ({ key: s.season, label: s.season, value: s.n,
                note: `${s.n} · ${Object.entries(s.duties).map(([d, n]) => `${dutyWord(d).toLowerCase()} ${n}`).join(", ")}` }))}/>}
        </Section>

        <div style={{ display: "grid", gridTemplateColumns: "var(--g-2,1fr 1fr)", gap: "12px" }}>
          <Section title="Grounds" icon="map-pin" testId="official-grounds">
            {rec.grounds.length ? <Bars color={D.violet} items={rec.grounds.map((g) => ({ key: g.label, label: g.label, value: g.n }))}/>
              : <Plain>No ground on record for these fixtures.</Plain>}
          </Section>
          <Section title="Competitions" icon="trophy" testId="official-competitions">
            {rec.competitions.length ? <Bars color={D.amber} items={rec.competitions.map((g) => ({ key: g.label, label: g.label, value: g.n }))}/>
              : <Plain>No competition on record for these fixtures.</Plain>}
          </Section>
        </div>

        <Section title="Matches" icon="clipboard-list" testId="official-matches" sub={rec.unknown ? `${rec.unknown} not in your fixture list, so undated` : null}>
          <Card sx={{ padding: "4px 14px" }}>
            {rec.appointments.slice(0, 12).map((a, i) => (
              <div key={`${a.matchId}-${a.duty}-${i}`} style={{ display: "flex", gap: "10px", alignItems: "baseline", flexWrap: "wrap", padding: "8px 0", borderTop: i ? `1px solid ${D.border}` : "none" }}>
                <span style={{ fontFamily: D.mono, fontSize: "12px", color: D.textMuted, minWidth: "88px" }}>{a.date ? humanDate(a.date) : "Undated"}</span>
                <span style={{ flex: "1 1 180px", fontFamily: D.body, fontSize: "13px", color: D.textPrimary, overflowWrap: "anywhere" }}>{a.sides ?? "A fixture"}</span>
                <span style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted }}>{[dutyWord(a.duty), a.ground, a.competition].filter(Boolean).join(" · ")}</span>
              </div>
            ))}
            {rec.appointments.length > 12 && <div style={{ padding: "8px 0", fontFamily: D.body, fontSize: "12px", color: D.textMuted }}>And {rec.appointments.length - 12} earlier.</div>}
          </Card>
        </Section>
      </div>
    </Card>
  );
}
