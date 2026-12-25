/**
 * The ground in doubt, at the top of the decider's Today (GROUND_STAFF.md §2.5): the sentence everybody else reads, who
 * said it and when, and what the school can do. Drawn for whoever holds fixture.update for that match (the server's
 * `decide`), and gone when the ground is ready, the match is off, or it has been tossed.
 *
 * CALL IT OFF is the fixture's own route (POST /api/fixtures/:id), which tells both sides; it is undone on the fixture,
 * "Put this match back on". MOVE opens the fixture, where its date and ground are changed. WAIT lets the match stand
 * until the ground staff's next word. The ground staff never decide it, and this never says the ground is ready.
 */
import { useState } from "react";
import { D, textOn } from "../../design/tokens.js";
import { api } from "../../lib/api.js";
import { refreshGroundWords, toDecide, useGroundWords } from "../../lib/groundWord.js";
import { saClock, saDate } from "../../lib/saTime.js";
import { sidesLine } from "../../lib/matchCentre.js";
import { BentoCard } from "../../ui/surfaces.jsx";
import { dayWords } from "../../lib/league.js";
import { BigButton, sayStyle } from "./big.jsx";

/** Why he said it, for the people deciding. @type {Record<string, string>} */
const WHY = { standing_water: "Standing water. ", soft: "Too soft. ", unsafe: "Unsafe surface. ", no_water: "No water. ", other: "Ask him why. " };

/** @param {{ matches: any[], onOpen: (match: any) => void }} p */
export function GroundDecide({ matches, onOpen }) {
  const rows = toDecide(useGroundWords(), Date.now());
  const [asking, setAsking] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState(/** @type {{ id: string, words: string } | null} */ (null));
  const act = async (/** @type {string} */ id, /** @type {string} */ path, /** @type {any} */ body) => {
    setBusy(true); setTrouble(null);
    try { await api(path, { method: "POST", body }); setAsking(null); }
    catch (/** @type {any} */ e) { setTrouble({ id, words: e?.code === "word_moved" ? "The ground staff have said something since. This is the latest." : e?.detail ?? "It did not go through. Try again, or open the fixture." }); }
    await refreshGroundWords();
    setBusy(false);
  };
  return rows.map((w) => {
    const m = matches.find((x) => x.id === w.matchId);
    if (!m) return null;
    const urgent = w.lapsed || (w.word === "cant" && !w.stoodAt);
    return (
      <BentoCard key={w.matchId} level="a" title="Is the ground ready?" data-testid="ground-decide" data-match-id={w.matchId} data-urgent={urgent}>
        <h3 style={{ fontFamily: D.head, fontSize: "16px", fontWeight: 800, color: D.textPrimary, margin: "0 0 4px" }}>
          {w.day === saDate(Date.now()) ? "Today" : dayWords(w.day)}, {m.time}: {sidesLine(m)}
        </h3>
        <p role="status" data-testid="ground-decide-word" style={sayStyle({ fontSize: "16px", fontWeight: 600, color: w.lapsed ? textOn(D.rose) : D.textPrimary })}>{w.sentence}</p>
        <p style={sayStyle()}>{WHY[w.reason ?? ""] ?? ""}{m.venue}{w.saidAt ? ` · said at ${saClock(w.saidAt)}${w.saidBy ? ` by ${w.saidBy}` : ""}` : ""}{w.stoodAt ? ` · left to stand at ${saClock(w.stoodAt)}${w.stoodBy ? ` by ${w.stoodBy}` : ""}` : ""}</p>
        {trouble?.id === w.matchId && <p role="alert" style={sayStyle({ color: textOn(D.rose) })}>{trouble.words}</p>}
        {asking === w.matchId ? (
          <div role="group" aria-label="Call it off?">
            <p style={sayStyle({ fontWeight: 600 })}>Call this match off? Both sides' parents and pupils are told now.</p>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
              <BigButton autoFocus disabled={busy} onClick={() => setAsking(null)}>Keep it</BigButton>
              <BigButton kind="stop" disabled={busy} data-testid="ground-decide-off-sure" onClick={() => act(w.matchId, `/api/fixtures/${w.matchId}`, { status: "abandoned" })}>Yes, call it off</BigButton>
            </div>
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: w.word === "cant" && !w.stoodAt ? "1fr 1fr 1fr" : "1fr 1fr", gap: "8px" }}>
            <BigButton kind="stop" disabled={busy} data-testid="ground-decide-off" onClick={() => setAsking(w.matchId)}>Call off</BigButton>
            <BigButton disabled={busy} data-testid="ground-decide-move" onClick={() => onOpen(m)}>Move</BigButton>
            {w.word === "cant" && !w.stoodAt && <BigButton disabled={busy} data-testid="ground-decide-wait" onClick={() => act(w.matchId, `/api/matches/${w.matchId}/ground-word/wait`, { wordId: w.wordId })}>Wait</BigButton>}
          </div>
        )}
      </BentoCard>
    );
  });
}
