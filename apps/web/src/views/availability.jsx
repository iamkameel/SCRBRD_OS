/**
 * Who can play in the side's next fixture, and the one tap that answers again
 * (SCRBRD-122). Since redesign slice 20 the Squad screen draws the answers on
 * the boys' own rows (views/squadParts.jsx); this module keeps the read, the
 * one write and the keys, so the route and what it writes are as they were.
 *
 * The rows come from GET /api/read/availability under the caller's own
 * policy: the people picking the side see the side, and a guardian sees his
 * own child and nobody else. Nothing here narrows or widens a row.
 *
 * The status is the server's EFFECTIVE one (db/65): an answer given before the
 * fixture's time, ground, format or overs changed reads "Needs reconfirming",
 * never what it said, with the line saying what it said and about what. Every
 * row can be answered from here by whoever may declare for that boy (the
 * insert policy decides, and a refusal is shown); a row asking again offers
 * the old answer back as one tap.
 */
import { useEffect, useMemo, useState } from "react";
import { D, T, textOn } from "../design/tokens.js";
import { Badge } from "../ui/primitives.jsx";
import { useLive } from "../lib/live.js";
import { api } from "../lib/api.js";
import { humanDateTime, humanDay } from "../lib/format.js";
import { otherSideOf } from "../lib/matchCentre.js";
import { holdsCapability } from "../rbac/index.js";
import { groupOf } from "../lib/squadAnswers.js";

const ANSWERS = [["available", "Available"], ["doubtful", "Doubtful"], ["unavailable", "Unavailable"]];
// Read at render, never at import: the tokens follow the theme (design.test).
export const stateOf = (status) => ({
  available:          { label: "Available",          color: D.emerald },
  doubtful:           { label: "Doubtful",           color: D.amber },
  unavailable:        { label: "Unavailable",        color: D.rose },
  needs_reconfirming: { label: "Needs reconfirming", color: D.amber },
}[status] ?? { label: "No answer", color: D.textMuted });
const word = (s) => (ANSWERS.find(([v]) => v === s)?.[1] ?? s ?? "").toLowerCase();

// The reader's own side's code in a fixture, from his end of it (the matches
// read's my_side): at a fixture the other school hosts, homeTeam is the HOST's
// side, which shares a code ("1XI") with ours and is not ours. Without an end
// said, the home side, as before.
const ourCode = (m) => (m.mySide === "away" ? m.awayTeamCode : m.homeTeam);
/** The other side, named in full, from the reader's end. */
export const vs = (m) => otherSideOf(m) ?? m.awayTeam;

/** The side's coming fixtures, soonest first: the one list the panel and the player's own setter both draw from. */
export function useUpcoming(role, team) {
  const { rows: matches } = useLive("matches", role);
  return useMemo(() => (matches ?? [])
    .filter((m) => ourCode(m) === team && m.status === "upcoming" && m.startsAt && new Date(m.startsAt) > new Date())
    .sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt))), [matches, team]);
}

/** The one write: a player's answer for a fixture. The server decides who may; a refusal comes back as an error. */
const declare = (matchId, playerId, status, reasonKind = null) =>
  api(`/api/matches/${matchId}/availability`, { method: "POST", body: { playerId, status, reasonKind } });

/**
 * Set Availability on the Squad screen's player panel: ONE player, the side's
 * next fixture (or the one picked), the same three answers and the same route
 * as the panel above. The status drawn after a save is the server's, re-read.
 * Refusals are shown in the server's words, never swallowed.
 * @param {{ role: string, team: string, player: { id: string, name: string } }} props
 */
export function PlayerAvailability({ role, team, player }) {
  const [picked, setPicked] = useState("");
  const upcoming = useUpcoming(role, team);
  const match = upcoming.find((m) => m.id === picked) ?? upcoming[0] ?? null;
  if (!match) {
    return <p data-testid="set-availability-none" style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, margin: 0 }}>
      {team} has no coming fixture to answer for.
    </p>;
  }
  return <PlayerAnswer key={match.id + player.id} role={role} match={match} upcoming={upcoming} onPick={setPicked} player={player}/>;
}

function PlayerAnswer({ role, match, upcoming, onPick, player }) {
  const [nonce, setNonce] = useState(0);
  const [said, setSaid] = useState({ text: "", bad: false });
  const [busy, setBusy] = useState(false);
  const mayRead = holdsCapability(role, "availability.read");
  const { rows } = useLive("availability", role, nonce, { matchId: match.id });
  const mine = mayRead ? (rows ?? []).find((r) => r.playerId === player.id) ?? null : null;
  const st = stateOf(mine?.status);
  const answer = async (status) => {
    setBusy(true); setSaid({ text: "", bad: false });
    try {
      await declare(match.id, player.id, status);
      setNonce((n) => n + 1);
      setSaid({ text: `${player.name} is marked ${word(status)}.`, bad: false });
    } catch (e) {
      setSaid({ text: e.message || "Refused.", bad: true });
    } finally { setBusy(false); }
  };
  return (
    <div data-testid="set-availability" style={{ display: "grid", gap: "8px" }}>
      <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textSecondary }}>
        v {vs(match)} · {humanDateTime(match.date, match.time)}
      </div>
      {upcoming.length > 1 && (
        <label style={{ display: "grid", gap: "4px", fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textMuted }}>
          Fixture
          <select aria-label="Which fixture" value={match.id} onChange={(e) => onPick(e.target.value)}
            style={{ minHeight: "44px", padding: "9px 12px", background: D.surf2, border: `1px solid ${D.border}`, borderRadius: D.md,
              color: D.textPrimary, fontFamily: D.body, fontSize:T.role.control.fontSize, boxSizing: "border-box", width: "100%" }}>
            {upcoming.map((m) => <option key={m.id} value={m.id}>{`${humanDateTime(m.date, m.time)} · v ${vs(m)}`}</option>)}
          </select>
        </label>
      )}
      {mayRead && <div><Badge color={st.color} data-testid="set-availability-state">{st.label}</Badge></div>}
      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
        {ANSWERS.map(([v, l]) => (
          <button key={v} type="button" className="pressBtn" disabled={busy} data-testid={`set-availability-${v}`}
            onClick={() => answer(v)} style={{ minHeight: "44px", padding: "8px 14px", borderRadius: D.pill, cursor: busy ? "wait" : "pointer",
              background: "transparent", border: `1px solid ${D.border}`, color: D.textPrimary, fontFamily: D.head, fontSize: "12px", fontWeight: 700 }}>
            {l}
          </button>
        ))}
      </div>
      {said.text && (
        <div role={said.bad ? "alert" : "status"} data-testid="set-availability-said"
          style={{ fontFamily: D.body, fontSize: "12px", color: said.bad ? textOn(D.rose) : D.textSecondary }}>{said.text}</div>
      )}
    </div>
  );
}


/**
 * The fixture as the Squad's lead names it: "Sat 5 Dec v Riverside High U15A".
 * @param {any} m
 */
export const fixtureTitle = (m) => `${humanDay(m.date ?? m.startsAt)} v ${vs(m)}`;

/**
 * One fixture's answers, read for this caller alone, and the one write.
 *
 *  - `rows`: the read's rows; after a read that failed, the last rows that
 *    answered, with `at`, the time they answered (offline: the last read).
 *  - `frozen`: the group each boy was first read in. A tap that changes a row
 *    never moves it (the role reviews' direction §2.3, redesign slice 9): the
 *    list keeps the groups it first read for as long as it is open (the
 *    caller keys it on the fixture), and the next visit reads afresh.
 *  - `answer`: POST /api/matches/:id/availability, as before; what it says
 *    is put on the boy's own row (`said`).
 * @param {string} role  @param {string} matchId
 */
export function useFixtureAnswers(role, matchId) {
  const [nonce, setNonce] = useState(0);
  const [said, setSaid] = useState({ id: /** @type {string | null} */ (null), text: "", ok: false });
  const read = useLive("availability", role, nonce, { matchId });
  const answered = !read.loading && !read.error;
  const [last, setLast] = useState({ rows: /** @type {any[] | null} */ (null), at: /** @type {number | null} */ (null) });
  useEffect(() => { if (answered) setLast({ rows: read.rows, at: Date.now() }); }, [answered, read.rows]);
  const rows = answered ? read.rows : (last.rows ?? read.rows);
  const [frozen, setFrozen] = useState(() => new Map());
  const fresh = rows.filter((r) => !frozen.has(r.playerId));
  if (fresh.length) setFrozen(new Map([...frozen, ...fresh.map((r) => [r.playerId, groupOf(r.status)])]));
  const answer = async (/** @type {string} */ playerId, /** @type {string} */ status, reasonKind = null) => {
    setSaid({ id: playerId, text: "", ok: false });
    try {
      await declare(matchId, playerId, status, reasonKind);
      setNonce((n) => n + 1);
      // Said on the row, where it is (§2.3).
      setSaid({ id: playerId, text: "Saved", ok: true });
    } catch (e) {
      setSaid({ id: playerId, text: e.message || "Refused.", ok: false });
    }
  };
  // Stale only after a read that FAILED (not while one is in flight), with an earlier answer to show.
  return { read, rows, stale: !!read.error && last.rows != null, at: last.at, frozen, said, answer, retry: () => setNonce((n) => n + 1) };
}

/**
 * The keys on one boy's row: Available, Doubtful, Unavailable, the pressed one
 * his answer now; and, while he is asked again, "Still available" first, his
 * old answer back in one tap. Words on every key; 16px type, 44px to tap.
 * The pressed key sends nothing: tapped again it would re-send the same
 * answer in the tapper's name and clear the family's reason and note.
 * @param {{id: string, name?: string | null, answer: any | null, onAnswer: (status: string, reasonKind?: string | null) => void, disabled?: boolean}} p
 */
export function AnswerKeys({ id, name = null, answer, onAnswer, disabled = false }) {
  const key = (/** @type {boolean} */ on) => ({
    minHeight: "44px", padding: `0 ${T.space.sm}`, borderRadius: T.radius.pill, cursor: disabled ? "default" : "pointer",
    background: on ? T.surface.interactive : "transparent", color: T.content.primary,
    border: `1px solid ${on ? T.content.secondary : T.line.strong}`, ...T.role.control, fontWeight: on ? 700 : 500,
    opacity: disabled ? 0.55 : 1, lineHeight: 1.2,
    // As wide as its word at the least: three to a row where they fit, and never a word in two.
    flex: "1 1 auto",
  });
  const again = answer?.needsReconfirming === true && answer?.saidStatus;
  return (
    <div style={{ display: "grid", gap: T.space.sm }}>
      {again && (
        <button type="button" className="pressBtn os-state" disabled={disabled} data-testid={`availability-again-${id}`}
          onClick={() => onAnswer(answer.saidStatus, answer.reasonKind ?? null)} style={key(false)}>
          Still {word(answer.saidStatus)}
        </button>
      )}
      <div role="group" aria-label={name ? `${name}'s answer` : "His answer"} style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
        {ANSWERS.map(([v, l]) => {
          const on = !answer?.needsReconfirming && answer?.status === v;
          return (
            <button key={v} type="button" className="pressBtn os-state" disabled={disabled} aria-pressed={on} aria-disabled={on}
              data-testid={`availability-set-${id}-${v}`} onClick={on ? undefined : () => onAnswer(v)} style={key(on)}>{l}</button>
          );
        })}
      </div>
    </div>
  );
}
