import { useState } from "react";
import { T, px } from "../design/tokens.js";
import { useTheme } from "../design/theme.js";
import { Icon } from "../ui/icons.jsx";
import { Sheet } from "./ui.jsx";
import { calledIt } from "./calledIt.js";
import { WhichOfTheName } from "./whichName.jsx";

/**
 * THE WICKET-KEEPER — the pad's picker (SCRBRD-126).
 *
 * The keeper is state, as the bowler is: a `keeper` event names him from the
 * next ball on. Two places ask:
 *
 *   - KeeperRow, inside the bowler sheet at the innings start and at each
 *     over's start: "Who is keeping wicket?", one tap to open the squad. It
 *     never blocks the bowler — quick scoring goes on without a keeper, and
 *     the Laws then judge a stumping as they always did.
 *   - KeeperSheet, from the pad's menu ("Change keeper"): the gloves change
 *     hands at any time, mid-over too (a keeper hurt, the bowler bowling on).
 *
 * While a keeper is recorded the wicket sheet credits a stumping to him, and
 * the server refuses one credited to anyone else. The choices are the
 * fielding squad, or a typed name for a side SCRBRD holds no roster for. No
 * Law clause numbers. Floors (DESIGN_DIRECTION §3.2, §3.5): nothing read
 * under 12px, nothing tapped under 44px; tokens read from T while it draws.
 *
 * WALK-SAFE BY DESIGN: the row's choices stay closed until asked for, its
 * typed field's placeholder and its button's words are not the bowler
 * sheet's ("name", "Go"), so a walk that types the bowler or taps him by
 * name finds the bowler, as it always did.
 */

const label = () => ({ ...T.role.label, color: T.content.secondary, margin: 0 });
const body = () => ({ fontFamily: T.type.body, fontSize: "14px", lineHeight: 1.4, color: T.content.secondary, margin: 0 });
const choice = (/** @type {boolean} */ on) => ({
  width: "100%", minHeight: "48px", padding: `${T.space.xs} ${T.space.md}`, borderRadius: T.radius.md,
  cursor: "pointer", textAlign: /** @type {const} */ ("left"), display: "flex", alignItems: "center", gap: T.space.sm,
  fontFamily: T.type.body, fontSize: "15px", fontWeight: on ? 600 : 500, color: T.content.primary,
  background: on ? T.surface.raised : T.surface.interactive, border: `${on ? 2 : 1}px solid ${on ? T.content.primary : T.line.normal}`,
});
const small = () => ({
  minHeight: px(T.floor.target), padding: `0 ${T.space.md}`, borderRadius: T.radius.md, cursor: "pointer",
  border: `1px solid ${T.line.normal}`, background: T.surface.interactive, color: T.content.primary,
  fontFamily: T.type.body, fontSize: "14px", fontWeight: 600, flexShrink: 0,
});

/**
 * The fielding squad to choose from, the keeper now marked †, and a field for
 * a typed name. A name somebody in the innings already has is asked about:
 * `others` are those who are not among the choices (a bowler typed in).
 * @param {{keeper: {id: string, name: string} | null, choices: {id: string, name: string}[], others?: {id: string, name: string}[], onPick: (id: string) => void, on?: string | null, children?: any}} p
 *   `on`: who is bowling this over, so cannot have the gloves whoever types his name. `children`: what else may be answered, under the list. A row's `note`: why he is near the top
 */
export function KeeperChoices({ keeper, choices, others = [], onPick, on = null, children = null }) {
  const [typed, setTyped] = useState("");
  const [asked, setAsked] = useState("");
  const name = typed.trim();
  const people = [...choices, ...others, ...(keeper ? [keeper] : [])];
  const keeps = () => { if (!name) return; if (calledIt(name, people).length) setAsked(name); else onPick(name); };
  return (
    <div data-testid="keeper-choices" style={{ display: "grid", gap: T.space.xs }}>
      <div role="radiogroup" aria-label="Who is keeping wicket?" style={{ display: "grid", gap: T.space.xs, maxHeight: "240px", overflowY: "auto", overscrollBehavior: "contain" }}>
        {choices.map((p) => {
          const on = keeper?.id === p.id;
          return (
            <button key={p.id} type="button" role="radio" aria-checked={on} data-testid="keeper-choice" data-id={p.id}
              onClick={() => onPick(p.id)} className="pressBtn os-state" style={choice(on)}>
              <span style={{ flex: 1, minWidth: 0 }}>{p.name}{on && <span aria-label="keeping wicket"> †</span>}</span>
              {p.note && <span data-testid="keeper-note" style={{ fontSize: "12px", fontWeight: 600, color: T.content.secondary, flexShrink: 0 }}>{p.note}</span>}
              {on && <span aria-hidden="true"><Icon name="circle-check"/></span>}
            </button>
          );
        })}
      </div>
      {children}
      <div style={{ display: "flex", gap: T.space.xs }}>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Keeper not in the squad…"
          aria-label="Keeper not in the squad" data-testid="keeper-typed"
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); keeps(); } }}
          style={{ flex: 1, minWidth: 0, minHeight: px(T.floor.target), boxSizing: "border-box", padding: `0 ${T.space.md}`, borderRadius: T.radius.md,
            border: `1px solid ${T.line.normal}`, background: T.surface.interactive, color: T.content.primary,
            fontFamily: T.type.body, fontSize:T.role.control.fontSize }}/>
        <button type="button" data-testid="keeper-typed-set" disabled={!name} onClick={keeps}
          className="pressBtn os-state" style={{ ...small(), opacity: name ? 1 : 0.6, cursor: name ? "pointer" : "not-allowed" }}>
          Keeps
        </button>
      </div>
      {asked && asked === name && <WhichOfTheName name={name} people={people} side={choices} may={(p) => p.id !== on} onPick={onPick}/>}
    </div>
  );
}

/** @typedef {{kind: "who" | "back", gave: {id: string, name: string}, keeper?: {id: string, name: string}}} Ask */

/**
 * Who has the gloves, as the keeper takes the ball or his spell ends (gloves.js;
 * Kameel, 30 Dec 2026). The same sheet the bowler was picked in, turned to this
 * one question; a tap records both. "Not sure yet" records the bowler and
 * scoring goes on: it is asked again with the next one.
 * @param {{ask: Ask, bowlerName: string, rows: {id: string, name: string, note?: string | null}[], others?: {id: string, name: string}[], on?: string | null,
 *   onKeeper: (id: string | null) => void, onOther?: (() => void) | null}} p
 */
export function GlovesQuestion({ ask, bowlerName, rows, others = [], on = null, onKeeper, onOther = null }) {
  if (ask.kind === "back" && ask.keeper) {
    const { gave, keeper } = ask;
    return (
      <div data-testid="gloves-back" style={{ paddingTop: T.space.md, display: "grid", gap: T.space.sm }}>
        <button type="button" data-testid="gloves-back-yes" onClick={() => onKeeper(gave.id)} className="pressBtn os-state" style={choice(false)}>Yes</button>
        <button type="button" data-testid="gloves-back-no" onClick={() => onKeeper(null)} className="pressBtn os-state" style={choice(false)}>No, {keeper.name} stays</button>
      </div>
    );
  }
  return (
    <div data-testid="gloves-who" style={{ paddingTop: T.space.md, display: "grid", gap: T.space.md }}>
      <p data-testid="gloves-why" style={body()}>
        {ask.gave.name === bowlerName ? `${bowlerName} is bowling, so somebody else has the gloves.` : `${ask.gave.name} gave up the gloves to bowl.`}
      </p>
      <KeeperChoices keeper={null} choices={rows} others={others} on={on} onPick={onKeeper}>
        <button type="button" data-testid="gloves-not-sure" onClick={() => onKeeper(null)} className="pressBtn os-state" style={{ ...small(), width: "100%", minHeight: "48px" }}>Not sure yet</button>
      </KeeperChoices>
      {onOther && (
        <button type="button" data-testid="gloves-other-bowler" onClick={onOther} className="pressBtn"
          style={{ minHeight: px(T.floor.target), background: "none", border: "none", cursor: "pointer", fontFamily: T.type.body, fontSize: "14px",
            fontWeight: 600, color: T.content.secondary, textDecoration: "underline", textUnderlineOffset: "3px" }}>
          {bowlerName} isn't bowling
        </button>
      )}
    </div>
  );
}
/** The question itself, for the sheet's title. @param {Ask} ask */
export const glovesTitle = (ask) => (ask.kind === "back" ? `${ask.gave.name} back behind the stumps?` : "Who's keeping now?");

/** The same question on a sheet of its own: after the umpires' suspension, whose sheet is not the bowler's. @param {any} p */
export function GlovesSheet({ onClose, ...p }) {
  useTheme();
  return <Sheet title={glovesTitle(p.ask)} accent={T.sport.fieldingText} onClose={onClose}><GlovesQuestion {...p}/></Sheet>;
}

/**
 * Inside the bowler sheet (SCRBRD-126): who is keeping, and a way to say.
 * Closed until asked; never in the way of the bowler. `named`: the keeper the coach put on the side, one tap to
 * record him while nobody is (the practice match day, 2 Jan 2027). Only his tap writes it in the book.
 * @param {{keeper: {id: string, name: string} | null, choices: {id: string, name: string}[], others?: {id: string, name: string}[], onKeeper: ((id: string) => void) | null, named?: {id: string, name: string} | null}} p
 */
export function KeeperRow({ keeper, choices, others, onKeeper, named = null }) {
  useTheme();
  const [open, setOpen] = useState(false);
  if (!onKeeper) return null;
  return (
    <section data-testid="keeper-row" aria-label="Wicket-keeper"
      style={{ display: "grid", gap: T.space.sm, padding: T.space.md, marginBottom: T.space.md, borderRadius: T.radius.md,
        border: `1px solid ${T.line.normal}`, background: T.surface.base }}>
      <div style={{ display: "flex", alignItems: "center", gap: T.space.sm }}>
        <span style={{ flex: 1, minWidth: 0, display: "grid", gap: "2px" }}>
          <span style={label()}>Wicket-keeper</span>
          <span data-testid="keeper-current" style={{ fontFamily: T.type.body, fontSize: "15px", fontWeight: 600, color: T.content.primary }}>
            {keeper ? `${keeper.name} †` : "Who is keeping wicket?"}
          </span>
        </span>
        <button type="button" data-testid="keeper-open" aria-expanded={open} onClick={() => setOpen(!open)}
          className="pressBtn os-state" style={small()}>
          {open ? "Close" : keeper ? "Change" : "Choose"}
        </button>
      </div>
      {!keeper && !open && named && (
        <button type="button" data-testid="keeper-named" onClick={() => onKeeper(named.id)} className="pressBtn os-state"
          style={{ ...small(), width: "100%", minHeight: "48px", background: T.light.action, color: T.light.actionInk, border: `1px solid ${T.light.actionEdge}` }}>
          {named.name}, as the coach named him
        </button>
      )}
      {open && <KeeperChoices keeper={keeper} choices={choices} others={others} onPick={(id) => { onKeeper(id); setOpen(false); }}/>}
    </section>
  );
}

/**
 * "Change keeper", from the pad's menu: the gloves change hands from the next
 * ball, at any point of an over.
 * @param {{keeper: {id: string, name: string} | null, choices: {id: string, name: string}[], others?: {id: string, name: string}[], on?: string | null, bowling?: string | null, onKeeper: (id: string) => void, onClose: () => void}} p
 *   `bowling`: who gave up the gloves to bowl, by name, with nobody named since
 */
export function KeeperSheet({ keeper, choices, others, on = null, bowling = null, onKeeper, onClose }) {
  useTheme();
  return (
    <Sheet title="Wicket-keeper" onClose={onClose}>
      <div data-testid="keeper-sheet" style={{ paddingTop: T.space.md, display: "grid", gap: T.space.md }}>
        <p data-testid="keeper-sheet-now" style={body()}>
          {keeper ? `${keeper.name} is keeping wicket.` : bowling ? `${bowling} gave up the gloves to bowl, and nobody has been named since.` : "Nobody has been named as keeping wicket."} The keeper you choose keeps from the next ball. A stumping is the wicket-keeper's alone.
        </p>
        <KeeperChoices keeper={keeper} choices={choices} others={others} on={on} onPick={onKeeper}/>
      </div>
    </Sheet>
  );
}
