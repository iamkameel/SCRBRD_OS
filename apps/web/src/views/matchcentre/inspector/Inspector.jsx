import { T } from "../../../design/tokens.js";
import { holdsCapability } from "../../../rbac/index.js";
import { isOff, useFeatures } from "../../../lib/features.js";
import { humanDate } from "../../../lib/format.js";
import { sidesLine } from "../../../lib/matchCentre.js";
import { inspectorAction, inspectorBlocks, isFixtureStaff } from "../../../lib/matchInspector.js";
import { couldConfirmResult, profile } from "../../../lib/session.js";
import { signedIn } from "../../../lib/api.js";
import { Btn, Card } from "../../../ui/primitives.jsx";
import { ErrorBoundary } from "../../../ui/ErrorBoundary.jsx";
import { CompetitionBlock } from "./CompetitionBlock.jsx";
import { GroundBlock } from "./GroundBlock.jsx";
import { ReadinessBlock } from "./ReadinessBlock.jsx";
import { PitchBlock } from "./PitchBlock.jsx";
import { DutyBlock } from "./DutyBlock.jsx";
import { TransportBlock } from "./TransportBlock.jsx";
import { WeatherBlock } from "./WeatherBlock.jsx";
import { PhoneBlock } from "./PhoneBlock.jsx";
import { ProvisionalBlock } from "./ProvisionalBlock.jsx";
import { OfficialsBlock } from "./OfficialsBlock.jsx";
import { ReportBlock } from "./ReportBlock.jsx";
import { PotmBlock } from "./PotmBlock.jsx";
import { SelectionBlock } from "./SelectionBlock.jsx";
import { OtherSideBlock } from "./OtherSideBlock.jsx";
import { cockpitGate, withSwitches } from "../../../lib/cockpit.js";

/**
 * THE MATCHES INSPECTOR (Stitch slice 25): everything about one fixture, its
 * blocks by reach. Which blocks, for whom and in what order is
 * lib/matchInspector.js; this draws them, one block a file. The fixture's
 * tools that were already in the details panel (the report, the dossier,
 * rescheduling, Pro mode, picking the side, publishing, the quarantine,
 * reviews, incidents, the scorebook) follow the blocks as `children`,
 * unchanged.
 *
 * `embedded` (the list rework, 16 Dec 2026): a tap on a fixture in the list
 * opens the match, so the inspector is drawn inside the match page's Match
 * details tab (MatchView `details`), not beside the list. The page already
 * has the sides, the day, the way back and the scorer's button, and the tab
 * says the competition, the ground and the weather from the same reads, so
 * embedded it draws none of those: no header, no close, no "Open match", and
 * the blocks from the readiness on. A called-off fixture's "Arrange a
 * fixture" stays, the one action the page has nowhere else.
 *
 * Slices 26 and 27 add a block by adding it to BLOCKS in lib/matchInspector.js
 * and a file here, then one line in DRAW below.
 *
 * @param {{
 *   match: any, role: any, competitions: any[], weather: any, nonce?: number,
 *   scores?: boolean, decided?: boolean,
 *   onOpen: () => void, onScore: () => void, onArrange: () => void, onClose: () => void,
 *   onReport?: () => void, onDossier?: () => void,
 *   children?: import("react").ReactNode, embedded?: boolean,
 * }} p
 */
/** The blocks the Match details tab already says from the same reads (its Competition and Ground rows, its weather). */
const SAID_BY_THE_TAB = Object.freeze(["competition", "ground", "weather"]);

export function Inspector({ match, role, competitions, weather, nonce = 0, scores = false, decided = false,
                            onOpen, onScore, onArrange, onClose, onReport = () => {}, onDossier = () => {}, children = null, embedded = false }) {
  const { features } = useFeatures();
  const holds = (/** @type {string} */ cap) => holdsCapability(role, cap);
  const staff = isFixtureStaff(holds);
  const off = { logistics: isOff(features, "logistics"), fields: isOff(features, "fields"), opposition: isOff(features, "opposition"),
                officials: isOff(features, "officials") };
  // The cockpit's gate over THIS fixture (slice 26): one assignment covering an end of it, with the panels it grants
  // and the switched-off modules' taken out. Null signed out, and for a reader none of whose assignments covers it.
  const gate = signedIn() ? withSwitches(cockpitGate(profile()?.assignments, match), features) : null;
  const blocks = inspectorBlocks({ holds, match, gate, off, scores, decided }).filter((k) => !embedded || !SAID_BY_THE_TAB.includes(k));
  const { primary, also } = inspectorAction({ match, holds, scores, decided });
  const run = (/** @type {string} */ kind) => (kind === "score" ? onScore : kind === "arrange" ? onArrange : onOpen);
  /** @type {Record<string, () => import("react").ReactNode>} */
  const DRAW = {
    competition: () => <CompetitionBlock match={match} competitions={competitions}/>,
    ground:      () => <GroundBlock match={match}/>,
    readiness:   () => <ReadinessBlock match={match} role={role} nonce={nonce} logisticsOff={off.logistics}/>,
    pitch:       () => <PitchBlock match={match} role={role} staff={staff} nonce={nonce}/>,
    duties:      () => <DutyBlock match={match} role={role}/>,
    transport:   () => <TransportBlock match={match} role={role} staff={staff} nonce={nonce}/>,
    weather:     () => <WeatherBlock match={match} weather={weather}/>,
    // Slice 27, the scorer's desk.
    phone:       () => <PhoneBlock match={match} role={role} nonce={nonce} decided={decided}/>,
    // The home side's coach may score his side AND confirms its result: he reads that it waits on him (review, #472).
    provisional: () => <ProvisionalBlock scores={scores} confirms={signedIn() && couldConfirmResult(match.schoolId, match.homeTeam)}/>,
    officials:   () => <OfficialsBlock match={match} role={role} nonce={nonce}/>,
    report:      () => <ReportBlock match={match} onReport={onReport}/>,
    // Embedded, the match page's own Player of the Match panel is above the tabs: no "Decide on the match page".
    potm:        () => <PotmBlock match={match} onOpen={embedded ? null : onOpen}/>,
    selection:   () => <SelectionBlock match={match} role={role} gate={gate} nonce={nonce}/>,
    other:       () => <OtherSideBlock match={match} role={role} onDossier={onDossier} nonce={nonce}/>,
  };
  if (embedded) {
    return (
      <div id="match-details" data-testid="match-details" data-match={match.id} data-blocks={blocks.join(" ")} data-embedded="true">
        <div data-testid="mi-body">
          {primary.kind === "arrange" && (
            <div data-testid="mi-actions" style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap", margin: `0 0 ${T.space.md}` }}>
              <Btn onClick={onArrange} data-testid="mi-action" data-kind="arrange">{primary.label}</Btn>
            </div>
          )}
          {blocks.map((k) => <ErrorBoundary key={k} name={`the ${k} block`}>{DRAW[k]?.() ?? null}</ErrorBoundary>)}
        </div>
        {children}
      </div>
    );
  }
  const when = [match.date ? humanDate(match.date) : null, match.time || null].filter(Boolean).join(" · ");
  return (
    <Card id="match-details" data-testid="match-details" data-match={match.id} data-blocks={blocks.join(" ")}
      role="region" aria-labelledby="match-details-title" className="os-inspector" sx={{ padding: T.space.lg }}>
      {/* The inspector's own part (the header, the button, the blocks); the fixture's tools follow it. */}
      <div data-testid="mi-body">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: T.space.sm }}>
        <div style={{ minWidth: 0 }}>
          {/* tabIndex -1: a phone's tap moves focus here, under the list (MatchCentreView). */}
          <h2 id="match-details-title" tabIndex={-1} data-testid="mi-title" style={{ ...T.role.label, color: T.content.secondary, margin: 0, outlineOffset: "2px" }}>Match Details</h2>
          <p data-testid="mi-sides" style={{ ...T.role.title.md, color: T.content.primary, margin: `${T.space.xs} 0 0`, overflowWrap: "anywhere" }}>{sidesLine(match)}</p>
          {when && <p data-testid="mi-when" style={{ ...T.role.body, color: T.content.secondary, margin: 0 }}>{when}</p>}
        </div>
        {/* 44 square, named for what it does (interface review, 11 Nov 2026). */}
        <button type="button" onClick={onClose} aria-label="Close match details" data-testid="match-details-close" className="pressBtn"
          style={{ minWidth: "44px", minHeight: "44px", margin: "-10px 0 0 0", display: "inline-flex", alignItems: "center", justifyContent: "center",
            background: "none", border: "none", borderRadius: T.radius.md, cursor: "pointer", color: T.content.secondary, fontSize: "16px", flex: "none" }}>
          <span aria-hidden="true">✕</span>
        </button>
      </div>
      {/* One filled button, by reach; at most one quieter one beside it. */}
      <div data-testid="mi-actions" style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap", margin: `${T.space.md} 0` }}>
        <Btn onClick={run(primary.kind)} data-testid="mi-action" data-kind={primary.kind}>{primary.label}</Btn>
        {also && <Btn variant="ghost" onClick={run(also.kind)} data-testid="mi-also" data-kind={also.kind}>{also.label}</Btn>}
      </div>
      {blocks.map((k) => <ErrorBoundary key={k} name={`the ${k} block`}>{DRAW[k]?.() ?? null}</ErrorBoundary>)}
      </div>
      {children}
    </Card>
  );
}
