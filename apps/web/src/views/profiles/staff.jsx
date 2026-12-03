/**
 * A member of staff on Profiles (3 Dec 2026). Everybody gets their duty and
 * how to reach them; a groundsperson gets the grounds of his school, each
 * with its latest condition report and the fixtures it has hosted, by season.
 *
 * NO NEW READ. `grounds` and `ground_conditions` are Fields' own reads,
 * `matches` the fixture list's. SCRBRD keeps one condition report per ground
 * (the latest), so "over time" is the report's own dates (last rolled, last
 * mown, reported) and the fixtures hosted season by season; the page says so
 * rather than drawing a history it does not have. Grounds are not assigned to
 * a person on SCRBRD, so the grounds shown are his school's, and said so.
 */
import { useState } from "react";
import { D, textOn } from "../../design/tokens.js";
import { useLive } from "../../lib/live.js";
import { readState } from "../../lib/readState.js";
import { humanDate } from "../../lib/format.js";
import { dayMonthYear } from "../../lib/recognitionWords.js";
import { groundsOf, conditionLines, keepsGrounds, staffDutyWord } from "../../lib/personProfile.js";
import { Badge, Card, ReadState } from "../../ui/primitives.jsx";
import { Icon } from "../../ui/icons.jsx";
import { Section, Plain, Figure, FigureGrid, Bars, Hero, initialsFrom } from "./parts.jsx";


export default function StaffProfile({ s, role, color = D.cyan }) {
  const grounds = keepsGrounds(s.role);
  return (
    <Card sx={{ padding: 0 }} data-testid={grounds ? "ground-profile" : "staff-profile"}>
      <Hero name={s.name} heroMark={initialsFrom(s.name)} color={color}
        badges={<Badge color={color}>{staffDutyWord(s.role)}</Badge>}
        line={s.experience ?? null}/>
      <div style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "22px" }}>
        {grounds && <Grounds s={s} role={role}/>}
        <Section title="Contact" icon="phone" testId="staff-contact">
          <Card sx={{ padding: "4px 14px" }}>
            {[["phone", "Phone", s.phone, s.phone ? `tel:${String(s.phone).replace(/\s+/g, "")}` : null], ["mail", "Email", s.email, s.email ? `mailto:${s.email}` : null]].map(([ic, l, v, href], i) => (
              <div key={l} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", minHeight: "44px", borderTop: i ? `1px solid ${D.border}` : "none" }}>
                <span style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, display: "inline-flex", gap: "6px", alignItems: "center" }}><Icon name={ic}/> {l}</span>
                {href ? <a href={href} style={{ fontFamily: D.body, fontSize: "13px", color: D.indigoText, minHeight: "44px", display: "inline-flex", alignItems: "center", overflowWrap: "anywhere" }}>{v}</a>
                  : <span style={{ fontFamily: D.body, fontSize: "13px", color: D.textMuted }}>Not shown to you</span>}
              </div>
            ))}
          </Card>
        </Section>
      </div>
    </Card>
  );
}

function Grounds({ s, role }) {
  const [nonce, setNonce] = useState(0);
  const g = useLive("grounds", role, nonce);
  const c = useLive("ground_conditions", role, nonce);
  const m = useLive("matches", role, nonce);
  const list = groundsOf(g.rows, c.rows, m.rows, s.school ?? null);
  const said = readState({ ...g, rows: list }, { what: "the grounds" });
  const hosted = list.reduce((a, x) => a + x.hosted, 0);
  const reported = list.filter((x) => x.condition).length;
  if (said.state !== "ok") {
    return (
      <Section title="Grounds" icon="ground" testId="ground-list">
        {said.state === "empty" ? <Plain testId="ground-empty">No ground of this school on SCRBRD yet.</Plain> : <ReadState read={said} compact onRetry={() => setNonce((n) => n + 1)} testId="ground-read-state"/>}
      </Section>
    );
  }
  return (
    <>
      <FigureGrid min={120}>
        <Figure label={list.length === 1 ? "Ground at his school" : "Grounds at his school"} value={list.length} color={D.emerald}/>
        <Figure label="With a condition report" value={reported} sub={`of ${list.length}`} color={D.sky}/>
        {hosted > 0 && <Figure label="Matches hosted" value={hosted} color={D.amber}/>}
      </FigureGrid>
      <Section title="Grounds" icon="ground" testId="ground-list" sub="His school's grounds; SCRBRD keeps each one's latest report">
        <div style={{ display: "grid", gridTemplateColumns: "var(--g-2,1fr 1fr)", gap: "12px" }}>
          {list.map((x) => {
            const lines = conditionLines(x.condition);
            return (
              <Card key={x.ground.id} sx={{ padding: "14px" }} data-testid={`ground-${x.ground.id}`}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "10px" }}>
                  <span style={{ fontFamily: D.head, fontSize: "15px", fontWeight: 800, color: D.textPrimary, minWidth: 0, overflowWrap: "anywhere" }}>{x.ground.name}</span>
                  {x.ground.type && <Badge color={D.emerald}>{x.ground.type}</Badge>}
                </div>
                {x.condition ? (
                  <>
                    {x.condition.moisturePct != null && (
                      <div style={{ marginBottom: "10px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontFamily: D.body, fontSize: "12px", color: D.textMuted, marginBottom: "3px" }}><span>Moisture</span><span style={{ fontFamily: D.mono }}>{x.condition.moisturePct}%</span></div>
                        <div role="img" aria-label={`Moisture ${x.condition.moisturePct} percent`} style={{ height: "8px", borderRadius: D.pill, background: D.surf2, overflow: "hidden" }}>
                          <div style={{ height: "100%", width: `${x.condition.moisturePct}%`, background: D.sky, borderRadius: D.pill }}/>
                        </div>
                      </div>
                    )}
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(96px,1fr))", gap: "6px 10px" }}>
                      {lines.filter((l) => l.label !== "Moisture").map((l) => (
                        <div key={l.label}><div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted }}>{l.label}</div><div style={{ fontFamily: D.mono, fontSize: "14px", fontWeight: 700, color: D.textPrimary }}>{l.value}</div></div>
                      ))}
                    </div>
                    <div style={{ marginTop: "10px", fontFamily: D.body, fontSize: "12px", color: D.textMuted, lineHeight: 1.6 }}>
                      {[x.condition.lastRolled && `Rolled ${dayMonthYear(x.condition.lastRolled)}`, x.condition.lastMown && `mown ${dayMonthYear(x.condition.lastMown)}`,
                        x.condition.reportedAt && `reported ${dayMonthYear(String(x.condition.reportedAt).slice(0, 10))}`].filter(Boolean).join(" · ")}
                    </div>
                    {x.condition.notes && <div style={{ marginTop: "6px", fontFamily: D.body, fontSize: "12px", color: D.textSecondary, lineHeight: 1.5, overflowWrap: "anywhere" }}>{x.condition.notes}</div>}
                  </>
                ) : <Plain>No condition report for this ground yet.</Plain>}
                <div style={{ marginTop: "12px", paddingTop: "10px", borderTop: `1px solid ${D.border}` }}>
                  {x.bySeason.length ? <Bars color={D.amber} items={x.bySeason.map((b) => ({ key: b.season, label: `${b.season}: matches hosted`, value: b.n }))}/>
                    : <Plain>No completed match hosted here on SCRBRD yet.</Plain>}
                  {x.next && <div style={{ marginTop: "8px", fontFamily: D.body, fontSize: "12px", color: textOn(D.emerald) }}>Next: {[x.next.date && humanDate(x.next.date), x.next.homeLabel ?? x.next.homeTeam, x.next.awayLabel ?? x.next.awayTeam].filter(Boolean).join(" · ")}</div>}
                </div>
              </Card>
            );
          })}
        </div>
      </Section>
    </>
  );
}
