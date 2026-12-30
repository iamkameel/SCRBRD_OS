import { T } from "../../../design/tokens.js";
import { matchOnly } from "@scrbrd/policy/roles";
import { holdsCapability } from "../../../rbac/index.js";
import { isOff, useFeatures } from "../../../lib/features.js";
import { inspectorAction, inspectorBlocks, isFixtureStaff } from "../../../lib/matchInspector.js";
import { couldAtMatch, couldConfirmResult, profile } from "../../../lib/session.js";
import { signedIn } from "../../../lib/api.js";
import { Btn } from "../../../ui/primitives.jsx";
import { ErrorBoundary } from "../../../ui/ErrorBoundary.jsx";
import { ReadinessBlock } from "./ReadinessBlock.jsx";
import { PitchBlock } from "./PitchBlock.jsx";
import { DutyBlock } from "./DutyBlock.jsx";
import { TransportBlock } from "./TransportBlock.jsx";
import { PhoneBlock } from "./PhoneBlock.jsx";
import { ProvisionalBlock } from "./ProvisionalBlock.jsx";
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
 * The list rework (16 Dec 2026): a tap on a fixture in the Matches list opens
 * the match, so the inspector is drawn inside the match page's Match details
 * tab (MatchView `details`), no longer beside the list. The page already has
 * the sides, the day, the way back and the scorer's button, and the tab says
 * the competition, the ground, the officials and the weather from the same
 * reads, so the inspector draws none of those: no header, no close, no "Open match", and no
 * second scorer's button. A called-off fixture's "Arrange a fixture" stays,
 * the one action the page has nowhere else (inspectorAction's "arrange").
 *
 * Slices 26 and 27 add a block by adding it to BLOCKS in lib/matchInspector.js
 * and a file here, then one line in DRAW below.
 *
 * @param {{
 *   match: any, role: any, nonce?: number, scores?: boolean, decided?: boolean,
 *   onArrange: () => void, onReport?: () => void, onDossier?: () => void,
 *   children?: import("react").ReactNode,
 * }} p
 */
/**
 * The blocks the Match details tab already says from the same reads: its Competition, Ground and officials rows
 * (the umpires, the third umpire and the referee, never the scorer: lib/scorerDesk.js officialLines) and its weather.
 */
const SAID_BY_THE_TAB = Object.freeze(["competition", "ground", "weather", "officials"]);

export function Inspector({ match, role, nonce = 0, scores = false, decided = false,
                            onArrange, onReport = () => {}, onDossier = () => {}, children = null }) {
  const { features } = useFeatures();
  // An umpire's own acts are his at a match he is on (db/254); a match he only sees is read as anybody reads it.
  const holds = (/** @type {string} */ cap) => holdsCapability(role, cap) && (!signedIn() || !matchOnly(role, cap) || couldAtMatch(cap, match.id));
  const staff = isFixtureStaff(holds);
  const off = { logistics: isOff(features, "logistics"), fields: isOff(features, "fields"), opposition: isOff(features, "opposition"),
                officials: isOff(features, "officials") };
  // The cockpit's gate over THIS fixture (slice 26): one assignment covering an end of it, with the panels it grants
  // and the switched-off modules' taken out. Null signed out, and for a reader none of whose assignments covers it.
  const gate = signedIn() ? withSwitches(cockpitGate(profile()?.assignments, match), features) : null;
  const blocks = inspectorBlocks({ holds, match, gate, off, scores, decided }).filter((k) => !SAID_BY_THE_TAB.includes(k));
  const { primary } = inspectorAction({ match, holds, scores, decided });
  /** @type {Record<string, () => import("react").ReactNode>} */
  const DRAW = {
    readiness:   () => <ReadinessBlock match={match} role={role} nonce={nonce} logisticsOff={off.logistics}/>,
    pitch:       () => <PitchBlock match={match} role={role} staff={staff} nonce={nonce}/>,
    duties:      () => <DutyBlock match={match} role={role}/>,
    transport:   () => <TransportBlock match={match} role={role} staff={staff} nonce={nonce}/>,
    // Slice 27, the scorer's desk.
    phone:       () => <PhoneBlock match={match} role={role} nonce={nonce} decided={decided}/>,
    // The home side's coach may score his side AND confirms its result: he reads that it waits on him (review, #472).
    provisional: () => <ProvisionalBlock scores={scores} confirms={signedIn() && couldConfirmResult(match.schoolId, match.homeTeam)} officiates={holds("officiating.report")}/>,
    report:      () => <ReportBlock match={match} onReport={onReport}/>,
    // The match page's own Player of the Match panel is above the tabs: no "Decide on the match page" from here.
    potm:        () => <PotmBlock match={match} onOpen={null}/>,
    selection:   () => <SelectionBlock match={match} role={role} gate={gate} nonce={nonce}/>,
    other:       () => <OtherSideBlock match={match} role={role} onDossier={onDossier} nonce={nonce}/>,
  };
  return (
    <div id="match-details" data-testid="match-details" data-match={match.id} data-blocks={blocks.join(" ")}>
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
