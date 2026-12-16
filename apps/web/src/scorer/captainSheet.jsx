import { useCallback, useEffect, useState } from "react";
import { T, px } from "../design/tokens.js";
import { api, ApiError } from "../lib/api.js";
import { Sheet } from "./ui.jsx";
import { CAPTAIN_WORDS, captainChoices } from "./side.js";

/**
 * WHO CAPTAINS TODAY — the pad's one tap (SEASON_ROLLOVER §6.2, D4; db/194).
 *
 * The scorer, setting the match up, marks who captains each side for this
 * fixture, as he records the toss. One tap on a boy's row marks him; a tap on
 * the marked boy clears the end. The mark is written by the server's one door
 * (POST /api/matches/:id/captain → sheet_captain_set()), the same door the
 * coach's save uses, so the pad and the sheet never hold two captains. It
 * gives that boy the captain's view of THIS match and nothing more; the
 * season's captaincy honour is the director's and is not touched here.
 *
 * Each end lists its named side (the `match_squad` read the pad already
 * makes: live rows, the twelfth man left out — he does not play, so he does
 * not captain). An end the scorer may not mark (another school's, or no
 * named side) says so in words and offers nothing. Floors (DESIGN_DIRECTION
 * §3.2): 56px rows, the word "Captain" beside the mark (never colour alone),
 * nothing under 12px.
 */

const rowStyle = (/** @type {boolean} */ on, /** @type {boolean} */ busy) => ({
  width: "100%", minHeight: "56px", padding: `${T.space.xs} ${T.space.md}`, borderRadius: T.radius.md,
  cursor: busy ? "progress" : "pointer", textAlign: /** @type {const} */ ("left"), display: "flex", alignItems: "center", gap: T.space.sm,
  fontFamily: T.type.body, fontSize: "15px", fontWeight: on ? 600 : 500, color: T.content.primary,
  background: on ? T.surface.raised : T.surface.interactive, border: `${on ? 2 : 1}px solid ${on ? T.content.primary : T.line.normal}`,
});

/**
 * @param {{ matchId: string, home: string, away: string, onClose: () => void }} p
 */
export function CaptainSheet({ matchId, home, away, onClose }) {
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null));
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(/** @type {string | null} */ (null));
  const [said, setSaid] = useState(/** @type {{end: string, text: string} | null} */ (null));

  const load = useCallback(() => api(`/api/read/match_squad?matchId=${encodeURIComponent(matchId)}`)
    .then((r) => { setRows(r?.rows ?? []); setFailed(false); }, () => setFailed(true)), [matchId]);
  useEffect(() => { load(); }, [load]);

  const tap = async (/** @type {"home" | "away"} */ end, /** @type {string | null} */ playerId) => {
    if (busy) return;
    setBusy(`${end}:${playerId ?? "none"}`);
    setSaid(null);
    try {
      await api(`/api/matches/${matchId}/captain`, { method: "POST", body: { side: end, playerId } });
      await load();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : null;
      setSaid({ end, text: (code && CAPTAIN_WORDS[code]) || "Not saved. Check the signal and tap again." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet title="Captains today" onClose={onClose}>
      <div data-testid="captain-sheet" style={{ display: "grid", gap: T.space.lg, paddingBottom: T.space.sm }}>
        <p style={{ fontFamily: T.type.body, fontSize: "14px", lineHeight: 1.45, color: T.content.secondary, margin: 0 }}>
          Who captains each side in this match? One tap marks him; tap him again to clear it. It shows on the team sheet as (c).
        </p>
        {failed && <p role="alert" data-testid="captain-sheet-failed" style={{ fontFamily: T.type.body, fontSize: "14px", color: T.content.primary, margin: 0 }}>
          The sheet couldn't be read. Check the signal and open this again.
        </p>}
        {rows === null && !failed && <p style={{ fontFamily: T.type.body, fontSize: "14px", color: T.content.secondary, margin: 0 }}>Reading the sheet…</p>}
        {rows !== null && /** @type {const} */ (["home", "away"]).map((end) => {
          const { boys, captain } = captainChoices(rows, end);
          const name = end === "home" ? home : away;
          return (
            <section key={end} data-testid={`captain-end-${end}`} aria-label={`${name} captain`} style={{ display: "grid", gap: T.space.xs }}>
              <h3 style={{ ...T.role.label, color: T.content.secondary, margin: 0 }}>{name}</h3>
              {!boys.length
                ? <p style={{ fontFamily: T.type.body, fontSize: "14px", color: T.content.secondary, margin: 0 }}>No side named on SCRBRD for this end.</p>
                : <div role="group" aria-label={`Who captains ${name}?`} style={{ display: "grid", gap: T.space.xs }}>
                    {boys.map((b) => {
                      const on = captain === b.id;
                      return (
                        <button key={b.id} type="button" aria-pressed={on} data-testid="captain-choice" data-id={b.id} data-end={end}
                          className="pressBtn" disabled={busy !== null} onClick={() => tap(end, on ? null : b.id)} style={rowStyle(on, busy !== null)}>
                          <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{b.name}</span>
                          {on && <span data-testid="captain-mark" style={{ ...T.role.label, color: T.content.primary, flexShrink: 0 }}>Captain (c)</span>}
                        </button>
                      );
                    })}
                  </div>}
              {said?.end === end && <p role="alert" data-testid={`captain-said-${end}`} style={{ fontFamily: T.type.body, fontSize: "14px", lineHeight: 1.4, color: T.content.primary, margin: 0 }}>{said.text}</p>}
            </section>
          );
        })}
        <button type="button" className="pressBtn" data-testid="captain-sheet-done" onClick={onClose}
          style={{ minHeight: px(T.floor.target), borderRadius: T.radius.md, border: `1px solid ${T.line.normal}`, background: T.surface.interactive,
                   color: T.content.primary, fontFamily: T.type.body, fontSize: "15px", fontWeight: 600, cursor: "pointer" }}>
          Done
        </button>
      </div>
    </Sheet>
  );
}
