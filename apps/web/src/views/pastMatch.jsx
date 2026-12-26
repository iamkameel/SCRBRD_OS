import { T } from "../design/tokens.js";
import { humanDate } from "../lib/format.js";
import { PAST_WORDS, dayOfMatch, pastOf } from "../lib/matchDay.js";
import { sidesLine } from "../lib/matchCentre.js";
import { Btn, Modal } from "../ui/primitives.jsx";
import { BentoCard } from "../ui/surfaces.jsx";

const line = () => ({ ...T.role.body, color: T.content.secondary, margin: 0, overflowWrap: "anywhere" });
const row = /** @type {const} */ ({ display: "flex", flexWrap: "wrap", gap: "8px" });

/**
 * A match whose day has gone by with no result (lib/matchDay.js), on its Match
 * details: what the record says, and what this person can do about it. The new
 * date and the call-off are the panel under it (views/fixtures.jsx), for whoever
 * holds them. Nothing for any other match, or for a reader who can do neither.
 * @param {{match: any, scores: boolean, mayChange: boolean, onOpenPad?: (() => void) | null}} p
 */
export function PastMatchCard({ match, scores, mayChange, onOpenPad = null }) {
  const past = pastOf(match);
  if (!past || (!scores && !mayChange)) return null;
  return (
    <BentoCard level="b" title="Put this match right" data-testid="past-match">
      <div style={{ display: "grid", gap: T.space.sm }}>
        <p style={{ ...line(), color: T.content.primary }}>This match was on {humanDate(dayOfMatch(match))}. {PAST_WORDS[past].text}. It counts for nothing until somebody says what happened.</p>
        {scores && onOpenPad && <div style={row}><Btn data-testid="past-match-finish" onClick={onOpenPad}>{past === "unfinished" ? "Finish it on the pad" : "Score it on the pad"}</Btn></div>}
        <p style={line()}>{mayChange ? "Or give it a new date, or say it was called off, just below." : "The school office can give it a new date, or say it was called off."}</p>
      </div>
    </BentoCard>
  );
}

/**
 * Asked before the pad opens on a match whose day has gone by (Kameel, 26 Dec
 * 2026: he opened one from three months ago by accident). Nothing is recorded
 * until he answers, and a practice match is beside it.
 * @param {{match: any, onScore: () => void, onPractice: () => void, onClose: () => void}} p
 */
export default function OldMatchAsk({ match, onScore, onPractice, onClose }) {
  return (
    <Modal title="An old match" onClose={onClose}>
      <div data-testid="old-match-ask" style={{ display: "grid", gap: T.space.md }}>
        <p style={line()}>{sidesLine(match)}</p>
        <p style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, margin: 0 }}>This match was on {humanDate(dayOfMatch(match))}. Score it anyway?</p>
        <div style={row}>
          <Btn variant="ghost" data-testid="old-match-score" onClick={onScore}>Score it anyway</Btn>
          <Btn data-testid="old-match-practice" onClick={onPractice}>Score a practice match</Btn>
        </div>
      </div>
    </Modal>
  );
}
