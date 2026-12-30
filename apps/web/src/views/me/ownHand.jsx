/**
 * HOW DO YOU BAT? (Kameel, 30 Dec 2026: "a player should set their batting and bowling hand"; db/261)
 *
 * SCRBRD asks. Where nobody has said how he bats or what he bowls, his own page asks him, one question at a time, one tap
 * each, kept at once; answered, the card is gone and the words are on the top of his page, which he taps to change them.
 * A parent is asked the same of a boy with no sign-in of his own, and told why not where he has one. What may be said and
 * by whom is the server's (`may`, `whyNot`); a change made since this screen was read is shown, and asked again.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { T } from "../../design/tokens.js";
import { api, signedIn } from "../../lib/api.js";
import { KEYS, answersOf, keyWords, notSaid, questionWords, saidWords, setByWords, setterOf } from "../../lib/ownHand.js";
import { Icon } from "../../ui/icons.jsx";
import { Modal } from "../../ui/primitives.jsx";
import { Said } from "../../ui/said.jsx";
import { Card, Line } from "../family/parts.jsx";
/** @import { Hand, What } from "../../lib/ownHand.js" */

/**
 * What stands, and the way to say it. `asks`: this reader is told who set it, or may say it himself; anyone else's page never asks.
 * @param {string} id @param {boolean} asks
 */
export function useOwnHand(id, asks) {
  const [got, setGot] = useState(/** @type {{ of: string, hand: Hand } | null} */ (null));
  const [busy, setBusy] = useState(/** @type {string | null} */ (null));
  const [note, setNote] = useState(/** @type {{ kind: "saved" | "moved" | "lost", what: What } | null} */ (null));
  const sending = useRef(false);
  const on = asks && signedIn();
  useEffect(() => {
    setNote(null);
    if (!on) return undefined;
    let off = false;
    // One who may not read it is answered as if the boy were not there: then there is nothing here to say.
    api(`/api/players/${id}/hand`).then((h) => { if (!off) setGot({ of: id, hand: h }); }, () => {});
    return () => { off = true; };
  }, [id, on]);
  const hand = on && got?.of === id ? got.hand : null;
  const say = useCallback(async (/** @type {What} */ what, /** @type {string} */ to) => {
    if (!hand || sending.current) return;
    sending.current = true; setBusy(`${what}:${to}`); setNote(null);
    try {
      const r = await api(`/api/players/${id}/hand`, { method: "POST", body: { what, to, seen: { bat: hand.bat, arm: hand.arm, bowl: hand.bowl } } });
      if (r?.hand) setGot({ of: id, hand: r.hand });
      setNote({ kind: "saved", what });
    } catch (/** @type {any} */ e) {
      // Changed since, or his to say now: what stands comes with the answer, and is drawn before he is asked again.
      if (e?.data?.hand) setGot({ of: id, hand: e.data.hand });
      if (e?.code !== "own_sign_in") setNote({ kind: e?.code === "moved" ? "moved" : "lost", what });
    } finally { sending.current = false; setBusy(null); }
  }, [id, hand]);
  return { hand, say, busy, note, quiet: () => setNote(null) };
}

/** The ball as each is bowled: long lines behind a fast one, short behind a medium one, a turn round a spinner's. */
const TRAIL = { F: "M2 9h14M5 16h11M2 23h14", M: "M9 12h7M9 20h7", S: "M8.5 22.5A11 11 0 0 1 10 8.5M10 8.5l-5 .6M10 8.5l.7 5" };
function Ball({ to }) {
  return (
    <svg viewBox="0 0 36 32" width="40" height="36" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {to === "none" ? <circle cx="18" cy="16" r="9" strokeDasharray="3.2 4.4"/> : <>
        <circle cx={to === "S" ? 20 : 25} cy="16" r="7.5" fill="currentColor" stroke="none"/><path d={TRAIL[/** @type {"F"} */ (to)]}/>
      </>}
    </svg>
  );
}
/** The drawing on a key: his bat and his bowling hand, turned round for a left-hander. */
const drawing = (/** @type {What} */ what, /** @type {string} */ to) => (what === "bowl" ? <Ball to={to}/>
  : <span aria-hidden="true" style={{ display: "flex", fontSize: "36px", transform: to === "L" ? "scaleX(-1)" : "none" }}><Icon name={what === "bat" ? "bat" : "hand"}/></span>);

/** One question's keys: big, two to a row. The one that stands is ringed in lime. @param {{ what: What, hand: Hand, self: boolean, busy: string | null, onSay: (what: What, to: string) => void }} p */
function Keys({ what, hand, self, busy, onSay }) {
  const colour = what === "bat" ? T.sport.batting : T.sport.bowling;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: T.space.md }}>
      {KEYS[what].map((k) => {
        const on = hand[what] === k.to, going = busy === `${what}:${k.to}`;
        return (
          <button key={k.to} type="button" className="pressBtn os-state" aria-pressed={on} aria-disabled={busy != null} aria-busy={going} onClick={() => { if (busy == null) onSay(what, k.to); }} data-testid={`hand-${what}-${k.to}`}
            style={{ minHeight: "104px", minWidth: 0, padding: `${T.space.md} ${T.space.sm}`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: T.space.sm, cursor: "pointer",
              background: T.surface.interactive, border: `1px solid ${on ? "transparent" : T.line.strong}`, borderRadius: T.radius.lg, boxShadow: on || going ? `0 0 0 3px ${T.chart.target}` : "none", color: T.content.primary,
              ...T.role.body, fontSize: "17px", lineHeight: 1.25, fontWeight: 600, textAlign: "center" }}>
            <span style={{ display: "flex", color: k.to === "none" ? T.content.secondary : colour }}>{drawing(what, k.to)}</span>
            {keyWords(k, self)}
          </button>
        );
      })}
    </div>
  );
}

/** What went wrong, where there is something to say of it. */
function Note({ note, hand, self }) {
  if (!note || note.kind === "saved") return null;
  const now = saidWords(hand, note.what, self);
  return (
    <p role="alert" data-testid={`hand-${note.kind}`} style={{ ...T.role.body, color: T.content.primary, margin: 0, padding: T.space.md, borderRadius: T.radius.md, borderLeft: `4px solid ${T.semantic.warning}`, background: T.surface.interactive }}>
      {note.kind === "lost" ? "That didn't save. Tap it again." : `Somebody changed this while you were looking. ${now ? `It says ${now} now.` : "It is empty now."} Tap your answer again if that is wrong.`}
    </p>
  );
}

/** Why a parent is not asked. @param {{ first: string }} p */
const his = ({ first }) => `${first} has his own sign-in, so he says this himself, on his My profile page.`;

/**
 * The card near the top of his page, while there is something nobody has said; nothing once it is.
 * @param {{ own: ReturnType<typeof useOwnHand>, self: boolean, first: string }} p
 */
export function AskHand({ own, self, first }) {
  const { hand, say, busy, note } = own;
  const what = hand?.may ? notSaid(hand)[0] ?? null : null;
  const box = useRef(/** @type {HTMLDivElement | null} */ (null)), before = useRef(what);
  // The key he pressed has gone with its question: the next one, or "Saved", is where he is now.
  useEffect(() => {
    if (before.current && before.current !== what && note) /** @type {HTMLElement | null} */ (box.current?.querySelector("[data-next]"))?.focus({ preventScroll: true });
    before.current = what;
  }, [what, note]);
  if (!hand) return null;
  const saved = note?.kind === "saved";
  return (
    <div ref={box} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.sm }}>
      {what ? (
        <Card weight="lead" testid="ask-hand">
          <h2 data-next tabIndex={-1} style={{ ...T.role.title.md, fontSize: "24px", lineHeight: 1.2, color: T.content.primary, margin: 0, outline: "none", overflowWrap: "anywhere" }}>{questionWords(what, self ? null : first)}</h2>
          <Note note={note} hand={hand} self={self}/>
          <Keys key={what} what={what} hand={hand} self={self} busy={busy} onSay={say}/>
          <Said text={saved ? "Saved" : null} testid="hand-saved" style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, margin: 0 }}/>
          {!saved && <Line quiet>Tap one. You can change it later.</Line>}
        </Card>
      ) : !hand.may && hand.whyNot === "own_sign_in" && notSaid(hand).length > 0 ? (
        <Card testid="hand-his-own" label="Batting and bowling"><Line>{his({ first })}</Line></Card>
      ) : (
        <div data-next tabIndex={-1} style={{ outline: "none" }}>
          <Said text={saved ? "Saved" : null} testid="hand-saved" style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, margin: 0, padding: `${T.space.sm} ${T.space.xs}` }}>Saved. To change it, tap it at the top of this page.</Said>
        </div>
      )}
    </div>
  );
}

/** Opened from the facts at the top of his page: every answer, who set it and when, and its keys. One tap changes one. */
export function ChangeHand({ own, self, first, onClose }) {
  const { hand, say, busy, note } = own;
  if (!hand) return null;
  return (
    <Modal title={self ? "How you bat and bowl" : `How ${first} bats and bowls`} onClose={onClose} width="460px">
      <div data-testid="change-hand" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.xl }}>
        {!hand.may && <Line testid="hand-why-not">{his({ first })}</Line>}
        {answersOf(hand).map((what) => {
          const set = setByWords(...setterOf(hand, what), { self, family: !self });
          return (
            <section key={what} aria-label={questionWords(what, self ? null : first)} data-testid={`change-${what}`} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.sm }}>
              <h3 style={{ ...T.role.title.md, fontSize: "18px", color: T.content.primary, margin: 0, overflowWrap: "anywhere" }}>{questionWords(what, self ? null : first)}</h3>
              {set && <Line quiet testid={`set-by-${what}`}>{set}</Line>}
              {note?.what === what && <Note note={note} hand={hand} self={self}/>}
              {hand.may ? <Keys what={what} hand={hand} self={self} busy={busy} onSay={say}/> : <Line strong>{saidWords(hand, what, self) ?? "Not known yet"}</Line>}
              <Said text={note?.kind === "saved" && note.what === what ? "Saved" : null} testid={`saved-${what}`} style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, margin: 0 }}/>
            </section>
          );
        })}
      </div>
    </Modal>
  );
}
