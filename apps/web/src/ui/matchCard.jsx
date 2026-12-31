import { useEffect, useState } from "react";
import { ReadState } from "./primitives.jsx";
import { readState } from "../lib/readState.js";
import { GroundWordLine } from "./groundWordLine.jsx";
import { ActionButton, MatchCardCore, UpdatedAgo, cardFrame } from "./matchCardCore.jsx";
import { PadGate } from "./padGate.jsx";

export { UpdatedAgo };

/** The cards on screen now, by match: the state each last drew. */
const drawn = new Map();

/**
 * The card's "Today · 14:30" turning over to "Live" while you watch (LITTLE_DETAILS §2, moment 5).
 * The Match Centre lists a live match under another heading, so its card is drawn anew: it turns
 * where the same match was on screen as upcoming the moment before, never on a first load.
 * @param {{ id: string, kind: string, children: import("react").ReactNode }} p
 */
function StateTurn({ id, kind, children }) {
  const goesLive = (/** @type {string | undefined} */ was) => kind === "live" && was === "upcoming";
  const [s, set] = useState(() => ({ kind, on: goesLive(drawn.get(id)?.kind), turned: goesLive(drawn.get(id)?.kind) }));
  if (s.kind !== kind) set({ kind, on: goesLive(s.kind), turned: s.turned || goesLive(s.kind) });
  // Said once it is on the page, so a region drawn anew is still heard.
  const [said, setSaid] = useState("");
  useEffect(() => { if (s.turned) setSaid("The match is live."); }, [s.turned]);
  useEffect(() => {
    const e = drawn.get(id) ?? { n: 0, kind };
    e.n += 1; e.kind = kind; drawn.set(id, e);
    return () => { e.n -= 1; if (!e.n) drawn.delete(id); };
  }, [id, kind]);
  return (
    <>
      <span className={s.on ? "os-board-flip" : undefined} onAnimationEnd={() => set((x) => ({ ...x, on: false }))} style={{ display: "inline-flex" }}>{children}</span>
      <span role="status" className="sr-only">{said}</span>
    </>
  );
}

/** An action that opens a fixture's pad (`a.pad`, the fixture) says, until it does, when it will. @param {any} a @param {boolean} primary */
const padWaits = (a, primary) => (a?.pad ? <PadGate match={a.pad} testid={a.testid}><ActionButton a={a} primary={primary}/></PadGate> : a);

/**
 * THE MATCH CARD (redesign slice 1; DESIGN_DIRECTION §2.2), as every
 * signed-in screen imports it: ./matchCardCore.jsx's drawing, and, in its
 * place while the match is read or when the read failed, slice 7's one state
 * (ui/primitives.jsx ReadState, lib/readState.js): its Skeleton, or
 * "Couldn't load this match." and a Retry. Not a second copy of either, and
 * not a second card: the props are the core's, plus these three.
 *
 * @param {Parameters<typeof MatchCardCore>[0] & {loading?: boolean, error?: boolean, onRetry?: (() => void) | null}} p
 */
export function MatchCard({ loading = false, error = false, onRetry = null, ...card }) {
  if (loading || error) {
    const size = card.size ?? "card";
    const read = readState({ rows: [], loading, error: error ? "unreachable" : null, live: true }, { what: "this match" });
    return (
      <div data-testid={card.testid} data-state={read.state} style={cardFrame(size, card.last ?? false)}>
        <ReadState read={read} onRetry={onRetry ?? undefined} compact={size === "row"} testId="match-card-read"/>
      </div>
    );
  }
  return <MatchCardCore ground={<GroundWordLine match={card.match}/>}
    stateAs={(kind, words) => <StateTurn id={card.match.id} kind={kind}>{words}</StateTurn>} {...card}
    action={padWaits(card.action, card.actionPrimary ?? card.size !== "row")} also={padWaits(card.also, false)}/>;
}
