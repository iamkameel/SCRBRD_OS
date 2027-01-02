import { useEffect, useState } from "react";
import { T } from "../../design/tokens.js";
import { penMissed, penStands, checkBookRight, readBooks } from "../../lib/checkBookApi.js";
import { agreeWords, booksSummary, differWords, K1_WORDS, SECOND_ACCOUNT_REFUSALS, SETTLED_WORDS } from "../../lib/settleBooks.js";
import { Icon } from "../../ui/icons.jsx";
import { CardHead, Panel } from "./bits.jsx";

/**
 * The umpire settles the scorers' books, on the match page, where the result
 * says "the scorers' books are still to be settled" (docs/design/SECOND_SCORER.md
 * §3.5 and §4; db/183; Kameel, 2–3 Dec 2026: "The umpire settles"; K1–K3 as
 * recommended).
 *
 * Every ball of a check book is held until the umpire appointed to the
 * fixture settles it, and while one is held nobody is offered Confirm. Here,
 * for whoever the server says decides (GET .../second-account answers him;
 * anyone else is refused, and nothing is drawn):
 *
 *   the line      "Scorers' books: two books · all balls agree", or "… 3 balls
 *                 differ · to be decided before you can confirm" (§4)
 *   one tap       "Pen stands for the N that agree" (§3.5)
 *   on a tap      the balls that differ, one card each (K3: nothing opens by
 *                 itself): Pen stands, The pen missed this ball (only where the
 *                 pen has no ball there), The check book was right (an
 *                 amendment another hand approves). The two that put a ball in
 *                 the log say K1: the director then confirms.
 *
 * After each decision the comparison and the official result are read again,
 * so Confirm appears as soon as nothing is held. The server decides every
 * act (check_book_decider(), quarantine_resolve(), db/136, db/183) and
 * answers a refusal on a 200; each is said in words.
 *
 * No motion. Taps are 44px; nothing under 12px.
 *
 * @param {{ match: {id: string}, held: boolean, onSettled?: (() => void) | null }} p
 *   held: the official result answers ball_held (the read is asked only then,
 *   and again after a decision taken here)
 */
export function SettleBooks({ match, held, onSettled = null }) {
  const [data, setData] = useState(/** @type {any} */ (null));
  const [n, setN] = useState(0);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(/** @type {string | null} */ (null));
  const [said, setSaid] = useState(/** @type {Record<string, string | null>} */ ({}));
  const [notes, setNotes] = useState(/** @type {Record<string, string>} */ ({}));
  const [open, setOpen] = useState(false);
  const active = held || touched;

  useEffect(() => {
    if (!active) return undefined;
    let gone = false;
    readBooks(match.id).then((d) => { if (!gone) setData(d ?? null); },
      (/** @type {any} */ e) => { if (!gone) setData(e?.code === "not_permitted" || e?.status === 403 ? { refused: true } : (x) => x); });
    return () => { gone = true; };
  }, [match.id, active, n]);

  if (!active || !data || data.refused) return null;
  const accounts = /** @type {any[]} */ (data.accounts ?? []);
  const s = booksSummary(accounts);
  if (s.open === 0 && !touched) return null;
  const barred = data.viewer?.scoredThisMatch === true || accounts.some((a) => a.open > 0 && a.mine);
  const say = (/** @type {string} */ key, /** @type {string | null} */ v) => setSaid((x) => ({ ...x, [key]: v }));

  /** One decision; `fn` answers the server's word. @param {string} key @param {() => Promise<any>} fn */
  const decide = async (key, fn) => {
    setBusy(key); say(key, null);
    try {
      const r = await fn();
      if (r?.reason === "laws_refused") say(key, `The Laws refuse this ball: ${r.text ?? r.law}. Nothing was written. Pen stands, or leave it held.`);
      else if (!r?.ok) say(key, SECOND_ACCOUNT_REFUSALS[r?.reason] ?? r?.reason ?? "Refused.");
      else { setTouched(true); setN((x) => x + 1); onSettled?.(); }
    } catch (/** @type {any} */ e) {
      say(key, SECOND_ACCOUNT_REFUSALS[e?.code] ?? "Could not reach the server; nothing was decided.");
    } finally { setBusy(null); }
  };

  const off = barred || busy != null;
  return (
    <Panel testid="mc-books">
      <CardHead icon="scorebook">Scorers' books</CardHead>
      <div style={{ padding: T.space.md, display: "grid", gap: T.space.sm }}>
        <p role="status" aria-live="polite" data-testid="mc-books-line" data-open={s.open}
          style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, margin: 0 }}>
          {s.open === 0 ? SETTLED_WORDS : s.line}
        </p>
        {s.open > 0 && (
          <p style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary, margin: 0 }}>
            The second scorer kept a check book of every ball. Its balls are held until you settle them; until then the result cannot be confirmed.
          </p>
        )}
        {s.open > 0 && barred && (
          <p role="note" data-testid="mc-books-barred" style={{ ...T.role.body, fontSize: "14px", color: T.content.primary, margin: 0 }}>
            You scored in this match, hold its pen, or sent these balls, so you are a party to the books and somebody else settles them.
          </p>
        )}
        {s.agreeIds.length > 0 && (
          <div style={{ display: "grid", gap: T.space.xs }}>
            <button type="button" data-testid="mc-books-agree" disabled={off} aria-busy={busy === "agree" ? "true" : undefined}
              onClick={() => decide("agree", () => penStands(match.id, s.agreeIds, "Both accounts agree"))}
              className="pressBtn os-state" style={btn(true, off)}>
              <Icon name="circle-check"/> {busy === "agree" ? "Settling…" : agreeWords(s.agree.length)}
            </button>
            {said.agree && <p role="alert" data-testid="mc-books-agree-said" style={alert()}>{said.agree}</p>}
          </div>
        )}
        {s.differ.length > 0 && !open && (
          <button type="button" data-testid="mc-books-differ-open" aria-expanded="false" onClick={() => setOpen(true)}
            className="pressBtn os-state" style={btn(false, false)}>
            <Icon name="scale"/> {differWords(s.differ.length)}
          </button>
        )}
        {s.differ.length > 0 && open && (
          <div data-testid="mc-books-differ" style={{ display: "grid", gap: T.space.sm }}>
            <p style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary, margin: 0 }}>{K1_WORDS}</p>
            <p data-testid="mc-books-how" style={{ ...T.role.body, fontSize: "14px", color: T.content.primary, margin: 0 }}>
              For each ball, first write why, then tap which book is right. The pen is the scorer's book: the one everybody sees.
            </p>
            <ol style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: T.space.sm }}>
              {s.differ.map((r) => {
                const key = String(r.key);
                const note = notes[key] ?? "";
                const free = (r.other ?? []).filter((/** @type {any} */ x) => x.heldId != null && r.releasable?.[String(x.heldId)]);
                return (
                  <li key={key} data-testid={`mc-books-row-${key}`} data-status={r.status}
                    style={{ borderTop: `1px solid ${T.line.subtle}`, paddingTop: T.space.sm, display: "grid", gap: T.space.xs }}>
                    <div style={{ ...T.role.body, fontSize: "14px", fontWeight: 600, color: T.content.primary }}>
                      Innings {r.innings + 1} · {r.ball === "start" ? "before the first ball" : r.ball}
                      <span style={{ fontWeight: 400, color: T.content.secondary }}>
                        {" · "}{r.status === "missing" ? "the pen has no ball here" : "differs"}{r.differsIn?.length ? `: ${r.differsIn.join(", ")}` : ""}
                        {r.afterDrift ? " · after the books stop lining up" : ""}
                      </span>
                    </div>
                    <dl style={{ ...T.role.body, fontSize: "14px", margin: 0, display: "grid", gridTemplateColumns: "max-content 1fr", columnGap: T.space.sm }}>
                      <dt style={{ color: T.content.secondary }}>Pen</dt>
                      <dd style={{ margin: 0, color: T.content.primary }}>{r.pen?.length ? r.pen.map((/** @type {any} */ x) => x.words).join(" · ") : "No ball"}</dd>
                      <dt style={{ color: T.content.secondary }}>Check book</dt>
                      <dd style={{ margin: 0, color: T.content.primary }}>{r.other?.length ? r.other.map((/** @type {any} */ x) => x.words).join(" · ") : "No ball (a change of bowler or batter only)"}</dd>
                    </dl>
                    <label style={{ ...T.role.body, fontSize: "13px", color: T.content.secondary }}>
                      Why — what the paper book or the scorers say
                      <input type="text" value={note} maxLength={1000} disabled={off} data-testid={`mc-books-row-${key}-note`}
                        onChange={(e) => setNotes((x) => ({ ...x, [key]: e.target.value }))} style={field()}/>
                    </label>
                    {said[key] && <p role="alert" data-testid={`mc-books-row-${key}-said`} style={alert()}>{said[key]}</p>}
                    <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
                      <button type="button" data-testid={`mc-books-row-${key}-pen-stands`} disabled={off || !note.trim()}
                        onClick={() => decide(key, () => penStands(match.id, r.heldIds, note.trim()))}
                        className="pressBtn os-state" style={btn(false, off || !note.trim())}>Pen stands</button>
                      {free.map((/** @type {any} */ x) => (
                        <button key={x.heldId} type="button" data-testid={`mc-books-row-${key}-pen-missed-${x.heldId}`} disabled={off}
                          onClick={() => decide(key, () => penMissed(x.heldId, note.trim()))}
                          className="pressBtn os-state" style={btn(false, off)}>
                          {free.length > 1 ? `The pen missed this ball: ${x.words}` : "The pen missed this ball"}
                        </button>
                      ))}
                      {r.amendTarget && (
                        <button type="button" data-testid={`mc-books-row-${key}-check-right`} disabled={off || !note.trim()}
                          onClick={() => decide(key, () => checkBookRight(match.id, r.heldIds, note.trim()))}
                          className="pressBtn os-state" style={btn(false, off || !note.trim())}>The check book was right</button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      </div>
    </Panel>
  );
}

/** @param {boolean} strong @param {boolean} off */
const btn = (strong, off) => ({
  minHeight: "44px", padding: `0 ${T.space.lg}`, display: "inline-flex", alignItems: "center", gap: T.space.xs, justifySelf: "start",
  cursor: off ? "default" : "pointer", opacity: off ? 0.6 : 1, borderRadius: T.radius.pill, fontFamily: T.type.body, fontSize: "14px", fontWeight: 600,
  background: strong ? T.light.action : "transparent", color: strong ? T.light.actionInk : T.content.primary,
  border: strong ? `1px solid ${T.light.actionEdge}` : `1px solid ${T.line.normal}`,
});
const field = () => ({
  display: "block", width: "100%", minHeight: "44px", marginTop: T.space.xs, padding: `${T.space.sm} ${T.space.md}`, boxSizing: /** @type {const} */ ("border-box"),
  borderRadius: T.radius.md, border: `1px solid ${T.line.normal}`, background: T.surface.raised, color: T.content.primary,
  fontFamily: T.type.body, fontSize: T.role.control.fontSize,
});
const alert = () => ({ ...T.role.body, fontSize: "14px", margin: 0, color: T.semantic.criticalText ?? T.semantic.critical });
