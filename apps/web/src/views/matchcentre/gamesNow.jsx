import { useEffect, useState } from "react";
import { T } from "../../design/tokens.js";
import { useMatchCards } from "../../lib/matchCards.js";
import { cardModel, resultSaidOf } from "../../lib/matchCard.js";
import { otherLiveGames } from "../../lib/matchCentre.js";

/** How often the strip asks for the other games' scores: a glance, not this match's own board. */
const EVERY_MS = 60_000;

/**
 * THE GAMES ON NOW (Stitch batch 1, Adopt 1), above the Match Centre's header:
 * one chip for each other live fixture that shares a school with this one
 * (lib/matchCentre.js otherLiveGames()), saying both sides, the score and the
 * ground, and opening that match where the page can open one.
 *
 * NOTHING NEW IS READ. The fixtures are the reader's own list read (the
 * `matches` the page already holds) and the scores are the list's match cards
 * (lib/matchCards.js): GET /api/match-cards, every chip in one request, each
 * the result route's answer (its innings' totals by side, and whether the log
 * has decided it), under the reader's own rights. Asked once, then once a
 * minute while the page is in view. `school` (a family's screen): its child's
 * own school, which the strip keeps to (lib/matchCentre.js otherLiveGames()).
 * Team-level only: a chip names sides, never a boy (PUBLIC_DATA L2). What it
 * says is the match card's (lib/matchCard.js cardModel()), so a game reads the
 * same here as in the list: "Provisional" where its log has decided it.
 *
 * Signed in only (the folds are); nothing for a demonstration.
 *
 * Where the page can open no match (a family's screen), the chips are not
 * buttons, and the strip itself takes the focus so a keyboard can scroll it.
 *
 * @param {{matches: any[] | null | undefined, match: any, onOpen?: ((m: any) => void) | null, school?: string | null}} p
 */
export function GamesNow({ matches, match, onOpen = null, school = undefined }) {
  const games = otherLiveGames(matches, match, { school });
  const [nonce, setNonce] = useState(0);
  const any = games.length > 0;
  useEffect(() => {
    if (!any) return undefined;
    const t = setInterval(() => { if (!document.hidden) setNonce((n) => n + 1); }, EVERY_MS);
    return () => clearInterval(t);
  }, [any]);
  const cards = useMatchCards(games.map((m) => m.id), { nonce });
  if (!any) return null;
  return (
    <section data-testid="mc-games-now" aria-labelledby="mc-games-now-title" style={{ display: "grid", gap: T.space.xs, marginBottom: T.space.md, minWidth: 0 }}>
      <h2 id="mc-games-now-title" style={{ ...T.role.label, color: T.content.secondary, margin: 0 }}>Also live</h2>
      {/* A strip of its own: it scrolls sideways inside itself where the games do not fit, and the page never does. */}
      <ul role="list" {...(onOpen ? {} : { tabIndex: 0, "aria-labelledby": "mc-games-now-title" })}
        style={{ listStyle: "none", margin: 0, padding: `0 0 ${T.space.xs}`, display: "flex", gap: T.space.sm, overflowX: "auto",
        scrollSnapType: "x proximity", overscrollBehaviorX: "contain", minWidth: 0 }}>
        {games.map((m) => <GameChip key={m.id} match={m} card={cards[m.id] ?? null} onOpen={onOpen}/>)}
      </ul>
    </section>
  );
}

/** One game: its state, each side and its score, and the ground. A button where the page can open it. */
function GameChip({ match, card, onOpen }) {
  // The result route's answer: each innings' total by side, and its words once the log has decided the match.
  const r = card?.result ?? null;
  const decided = r?.result?.outcome && r.result.outcome !== "in_progress";
  const c = cardModel({ match, innings: Array.isArray(r?.innings) ? r.innings : null, resultSaid: decided ? resultSaidOf(r) : null });
  const said = `${c.state.words}: ${c.sides.map((s) => `${s.name.full}${s.score ? ` ${s.score}` : ""}`).join(", v ")}${match.venue ? `, at ${match.venue}` : ""}`;
  const body = (
    <>
      <span style={{ ...T.role.label, color: c.state.kind === "live" ? T.brand.accentText : T.content.secondary, display: "inline-flex", alignItems: "center", gap: T.space.xs }}>
        {c.state.kind === "live" && <span className="live-dot" aria-hidden="true"/>}{c.state.words}
      </span>
      {c.sides.map((s) => (
        <span key={s.end} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: T.space.sm, minWidth: 0 }}>
          <span style={{ fontFamily: T.type.body, fontSize: "16px", fontWeight: s.batting ? 600 : 500, color: T.content.primary,
            overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>{s.name.short}</span>
          {s.score && <span style={{ ...T.role.figure.sm, color: T.content.primary, whiteSpace: "nowrap" }}>{s.score.replace(/ · ([\d.]+) overs?$/, " ($1)")}</span>}
        </span>
      ))}
      {match.venue && <span style={{ fontFamily: T.type.body, fontSize: "13px", color: T.content.secondary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{match.venue}</span>}
    </>
  );
  const frame = { display: "grid", gap: "2px", width: "220px", minHeight: "44px", padding: `${T.space.sm} ${T.space.md}`, textAlign: "left",
    background: T.surface.raised, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.lg, color: T.content.primary, font: "inherit" };
  return (
    <li data-testid={`mc-game-${match.id}`} style={{ flex: "0 0 auto", scrollSnapAlign: "start" }}>
      {onOpen
        ? <button type="button" onClick={() => onOpen(match)} aria-label={`Open ${said}`} className="pressBtn os-state" style={{ ...frame, cursor: "pointer" }}>{body}</button>
        : <div role="group" aria-label={said} style={frame}>{body}</div>}
    </li>
  );
}
