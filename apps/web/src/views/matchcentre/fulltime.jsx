import { useState } from "react";
import { T } from "../../design/tokens.js";
import { api, FINALISE_TIMEOUT_MS } from "../../lib/api.js";
import { humanDateTime } from "../../lib/format.js";
import { holdsCapability } from "../../rbac/index.js";
import { competitionOf, nextFixtureOf } from "../../lib/matchCentre.js";
import { waitsOn } from "../../lib/official.js";
import { Icon } from "../../ui/icons.jsx";
import { AskCorrection } from "./askCorrection.jsx";
import { CardHead, Panel, SideName } from "./bits.jsx";

/**
 * The empty states and full-time screens SCRBRD-100 asks for, that are not
 * one of the six tabs: before the toss, an interrupted innings, the onward
 * links once a match is decided, and the confirm-or-correct prompt. Kept out
 * of tabs.jsx because every one of these sits ABOVE the tabs — they are true
 * of the fixture, not of one tab of it — and out of MatchView.jsx because
 * that file draws the shell, not the words.
 */

import { PreTossCard, RevisionBanner } from "./banners.jsx";
export { PreTossCard, RevisionBanner };

// ── 4. The full-time screen links onward (item 4) ──

// Functions, not constants: a token read at import time would never follow a
// theme switch (design.test).
const linkStyle = () => ({
  minHeight: "44px", padding: `0 ${T.space.lg}`, display: "inline-flex", alignItems: "center", gap: T.space.xs,
  cursor: "pointer", background: "transparent", border: `1px solid ${T.line.normal}`, borderRadius: T.radius.pill,
  color: T.content.primary, fontFamily: T.type.body, fontSize: "14px", fontWeight: 500,
});

/**
 * Next fixture and results, for both sides — the onward links a full-time
 * screen owes a reader (SCRBRD-100 item 4). Each player's own season is
 * already one tap away, from the Scorecard tab's opening row and the "Best
 * performances" cards on the post-match report — both already call
 * `onNavProfile`, so it is not repeated here.
 *
 * "The team's results" opens the Match Centre list already filtered to that
 * side (`onTeamResults`) rather than a screen this product does not have.
 * A side that is not a SCRBRD tenant (an opponent typed in free text) has
 * neither a next fixture nor a results screen to open, and shows neither link
 * — never a link that leads to "not you" (per the task's own rule).
 */
export function OnwardLinks({ match, sides, matches, onOpenFixture, onTeamResults }) {
  const today = new Date().toISOString().slice(0, 10);
  // No way to open it here (a pupil's own match page): no link, and no heading over nothing.
  const nextOf = (/** @type {string} */ label) => (onOpenFixture ? nextFixtureOf(matches ?? [], { label, excludeId: match.id, today }) : null);
  const homeNext = nextOf(sides.home.full);
  const awayNext = nextOf(sides.away.full);
  const homeIsTenant = sides.home.full === match?.homeLabel;
  const awayIsTenant = sides.away.full === match?.awayLabel;
  const anyLink = homeNext || awayNext || (homeIsTenant && onTeamResults) || (awayIsTenant && onTeamResults);
  if (!anyLink) return null;
  return (
    <Panel testid="mc-onward">
      <CardHead icon="arrow-up-right">Next match and results</CardHead>
      <div style={{ padding: T.space.md, display: "grid", gap: T.space.sm }}>
        {[["home", sides.home, homeNext, homeIsTenant], ["away", sides.away, awayNext, awayIsTenant]].map(([key, side, next, tenant]) => (
          (next || (tenant && onTeamResults)) && (
            <div key={key} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: T.space.sm }}>
              <span style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, minWidth: 0 }}><SideName side={side}/></span>
              {next && (
                <button type="button" data-testid={`mc-onward-next-${key}`} onClick={() => onOpenFixture(next)} className="pressBtn os-state" style={linkStyle()}>
                  <Icon name="calendar"/> Next: {next.date ? humanDateTime(next.date, next.time ?? null) : "TBC"}
                </button>
              )}
              {tenant && onTeamResults && (
                <button type="button" data-testid={`mc-onward-results-${key}`} onClick={() => onTeamResults(side.full)} className="pressBtn os-state" style={linkStyle()}>
                  <Icon name="scorebook"/> Results
                </button>
              )}
            </div>
          )
        ))}
      </div>
    </Panel>
  );
}

// ── 5. Coaches and scorers confirm or correct the scorecard (item 5) ──

const confirmKey = (matchId) => `scrbrd:mc-confirm-seen:${matchId}`;
const isDismissed = (matchId) => { try { return localStorage.getItem(confirmKey(matchId)) === "1"; } catch { return false; } };
const dismiss = (matchId) => { try { localStorage.setItem(confirmKey(matchId), "1"); } catch { /* private window or storage blocked:
  the prompt simply shows again next time, which is the safe side to fail on — never worse than a repeated question. */ } };

/** Who makes it official, by lib/official.js waitsOn(). */
const CONFIRMS = { organiser: "the organiser", home: "the home school’s director of sport or principal",
  either: "either school’s director of sport or principal", director: "the home school’s director of sport or principal" };

/**
 * After full time, a scorer or a coach (by the SAME capability the rest of
 * the Match Centre already checks, `scoring.finalise`) is asked to confirm
 * the scorecard or open the amendment flow. Nobody else sees this at all.
 *
 * "Looks right" is the scorer's and the coach's OWN check, and stays a
 * device-only dismiss (`localStorage`): it writes nothing to the server and
 * nobody else's screen changes, and it says so — it does not make the result
 * official (OFFICIAL_RESULT D13). Official is a confirmation by the organiser
 * (a league fixture) or the home school's director of sport or principal (a
 * friendly), through db/114. Where the server says this reader may confirm
 * (`official.may.confirm`: result.confirm, and his hand is not on the log, D5)
 * "Confirm result" stands in its place, and opens the Official result sheet,
 * which writes. The other action is filing a correction through the
 * amendment flow (`POST /matches/:id/amendments`, `scoring.amend.request`,
 * the scorer's, and a coach's who scored it; somebody else decides it).
 */
export function ConfirmScorecardPrompt({ match, role, commentary, innings, mayAsk = false, onFiled = null, official = null, onConfirm = null }) {
  const canFinalise = holdsCapability(role, "scoring.finalise");
  // The server's answer (db/225): the scorer, or a coach whose own hand is on this finished match's log.
  const canRequest = mayAsk && holdsCapability(role, "scoring.amend.request");
  const [hidden, setHidden] = useState(() => isDismissed(match.id));
  const [open, setOpen] = useState(false);

  if (!canFinalise || hidden) return null;

  return (
    <Panel testid="mc-confirm-prompt">
      <CardHead icon="circle-check">Full time</CardHead>
      <div style={{ padding: T.space.md, display: "grid", gap: T.space.sm }}>
        <p style={{ ...T.role.body, color: T.content.primary, margin: 0 }}>Check the final scorecard.</p>
        <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
          {official?.may?.confirm && onConfirm ? (
            <button type="button" data-testid="mc-confirm-result" onClick={onConfirm}
              className="pressBtn os-state" style={{ ...linkStyle(), borderColor: T.semantic.positive, color: T.semantic.positive }}>
              <Icon name="shield-check"/> Confirm result
            </button>
          ) : (
            <button type="button" data-testid="mc-confirm-ok" onClick={() => { dismiss(match.id); setHidden(true); }}
              className="pressBtn os-state" style={{ ...linkStyle(), borderColor: T.semantic.positive, color: T.semantic.positive }}>
              <Icon name="circle-check"/> Looks right
            </button>
          )}
          {canRequest && (
            <button type="button" data-testid="mc-confirm-open" aria-expanded={open} onClick={() => setOpen((o) => !o)}
              className="pressBtn os-state" style={linkStyle()}>
              <Icon name="pencil"/> Something to correct
            </button>
          )}
        </div>
        {!(official?.may?.confirm && onConfirm) && (
          <p data-testid="mc-confirm-device" style={{ ...T.role.body, fontSize: "13px", color: T.content.secondary, margin: 0 }}>
            “Looks right” is checked on this phone only · it does not make the result official; {CONFIRMS[waitsOn(official, competitionOf(match) != null)]} does that.
          </p>
        )}
        {!canRequest && (
          <p style={{ ...T.role.body, fontSize: "13px", color: T.content.secondary, margin: 0 }}>
            Only whoever scored this match can ask for a correction; a director of sport or the principal then decides it.
          </p>
        )}
        {open && canRequest && <AskCorrection match={match} commentary={commentary} innings={innings} onFiled={onFiled} buttonStyle={linkStyle()}/>}
      </div>
    </Panel>
  );
}

// ── Slice 4: the coach confirms the result (DESIGN_DIRECTION Q2) ──

/** Each answer of POST /api/matches/:id/finalise, as the coach reads it (the pad's words, scorer/finishMatch.jsx). */
export const CONFIRM_RESULT_WORDS = Object.freeze({
  finished: "Confirmed. The match is finished.",
  already_complete: "This result is already confirmed.",
  not_permitted: "You may not confirm this result. The home side's coach or director of sport can.",
  not_decided: "The match is not decided yet.",
  super_over_pending: "The match is tied and its conditions provide a super over: it is played, or the organiser decides, first.",
  match_abandoned: "This match was called off, so there is no result to confirm.",
  held_elsewhere: "The scorer's phone still holds the match. It lets go about a minute and a half after the scorer leaves the pad; then confirm again.",
  coach_confirms: "The scorer's part ends at the last ball: the home side's coach, director of sport or sports administrator confirms the result.",
});

/**
 * A live fixture whose log decides it (Kameel, 20 Nov 2026, Q2 (a)): "the
 * coach confirms the result", and until then the score reads provisional to
 * everyone. Drawn for a reader who may confirm (session.js
 * couldConfirmResult(): scoring.finalise at the home side, held other than as
 * the scorer); everybody else sees the Provisional word and nothing to press.
 * The act is db/130's finish (POST /api/matches/:id/finalise), which decides;
 * every answer is said here in words. It is not the official result
 * (OFFICIAL_RESULT D11): that stays the director of sport's or the
 * organiser's, after it.
 * The answer to a confirm that went through is the caller's to hold (`done`): the confirm re-reads the fixture,
 * which comes back complete, and the caller keeps this panel and its words on screen through that.
 * @param {{ match: any, result: string | null, done?: string | null, onConfirmed?: ((text: string) => void) | null }} props
 */
export function ConfirmResultPanel({ match, result, done: doneSaid = null, onConfirmed = null }) {
  const [busy, setBusy] = useState(false);
  const [mine, setSaid] = useState(/** @type {{ok: boolean, text: string} | null} */ (null));
  const said = doneSaid ? { ok: true, text: doneSaid } : mine;
  const done = said?.ok === true;
  const confirm = async () => {
    setBusy(true); setSaid(null);
    try {
      const r = await api(`/api/matches/${match.id}/finalise`, { method: "POST", timeoutMs: FINALISE_TIMEOUT_MS });
      const text = CONFIRM_RESULT_WORDS[/** @type {keyof typeof CONFIRM_RESULT_WORDS} */ (r?.state)] ?? CONFIRM_RESULT_WORDS.finished;
      setSaid({ ok: true, text });
      onConfirmed?.(text);
    } catch (/** @type {any} */ e) {
      setSaid({ ok: false, text: CONFIRM_RESULT_WORDS[/** @type {keyof typeof CONFIRM_RESULT_WORDS} */ (e?.code)] ?? "Couldn't reach SCRBRD; the result is not confirmed. Try again." });
    } finally { setBusy(false); }
  };
  return (
    <Panel testid="mc-confirm-result-panel">
      <CardHead icon="circle-check">{done ? "Result confirmed" : "Result to confirm"}</CardHead>
      <div style={{ padding: T.space.md, display: "grid", gap: T.space.sm }}>
        {result && <p data-testid="mc-confirm-result-said" style={{ ...T.role.title.md, color: T.content.primary, margin: 0, overflowWrap: "anywhere" }}>{result}</p>}
        {!done && (
          <p style={{ ...T.role.body, color: T.content.secondary, margin: 0 }}>
            The scorer's part is done. Check the scorecard, then confirm the result: until you do, it reads provisional to everyone.
          </p>
        )}
        {!done && (
          <button type="button" data-testid="mc-finish" onClick={confirm} disabled={busy} aria-describedby="mc-finish-said"
            className="pressBtn os-state" style={{ ...linkStyle(), justifySelf: "start", background: T.light.action, color: T.light.actionInk,
              border: `1px solid ${T.light.actionEdge}`, fontWeight: 600, opacity: busy ? 0.6 : 1, cursor: busy ? "progress" : "pointer" }}>
            <Icon name="circle-check"/> {busy ? "Confirming…" : "Confirm the result"}
          </button>
        )}
        <p id="mc-finish-said" role="status" aria-live="polite" data-testid="mc-finish-said"
          style={{ ...T.role.body, fontSize: "14px", margin: 0, color: said && !said.ok ? T.semantic.criticalText : T.content.secondary }}>
          {said?.text ?? ""}
        </p>
      </div>
    </Panel>
  );
}
