import { useState } from "react";
import { T } from "../design/tokens.js";
import { PageBand } from "../ui/pageBand.jsx";
import { CaptureProfilePicker } from "./ui.jsx";
import { TossChoice, TossConfirm } from "./toss.jsx";
import { NEXT_WORDS, SETUP_STEPS, tossAnswer, tossIndex } from "../lib/matchSetup.js";

/**
 * ONE WAY TO SET UP A MATCH — the steps' shared parts (redesign slice 21).
 *
 * The demonstration (scorer/setup.jsx) and a Practice or Pilot Match
 * (scorer/practice.jsx) draw their four steps from here, on today's tokens,
 * and a school fixture asks its toss in the same words (scorer/toss.jsx).
 * The words are lib/matchSetup.js's.
 *
 *   SetupSteps     the four steps as buttons: one done takes the scorer back
 *                  to it, the one he is on says so, one not reached is off.
 *   WhatToRecord   the one quiet row, "What to record", folded until opened.
 *   SetupToss      step 3: the toss, unanswered, read back on its button.
 *   OpenersStep    step 4: two batters, then the opening bowler.
 *
 * Floors: nothing read under 12px, no control's type under 16px, nothing
 * tapped under 44px, both themes (tokens read while drawing). Motion is the
 * pad's own .pressBtn, which honours reduced motion.
 */

const S = {
  card: () => ({ background: T.surface.raised, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.lg, padding: T.space.lg, display: "grid", gap: T.space.md, minWidth: 0 }),
  h2: () => ({ ...T.role.title.md, margin: 0, color: T.content.primary }),
  body: () => ({ fontFamily: T.type.body, fontSize: "14px", lineHeight: 1.45, color: T.content.secondary, margin: 0 }),
  primary: (ok = true) => ({
    width: "100%", minHeight: "48px", borderRadius: T.radius.md, cursor: ok ? "pointer" : "not-allowed", opacity: ok ? 1 : 0.5,
    border: "none", background: T.light.action, color: T.light.actionInk, fontFamily: T.type.body, fontSize: "16px", fontWeight: 700,
    padding: `0 ${T.space.md}`, whiteSpace: "normal", overflowWrap: "anywhere", lineHeight: 1.3,
  }),
  secondary: () => ({
    minHeight: "44px", padding: `0 ${T.space.md}`, borderRadius: T.radius.md, cursor: "pointer",
    border: `1px solid ${T.line.strong}`, background: T.surface.interactive, color: T.content.primary,
    fontFamily: T.type.body, fontSize: "16px", fontWeight: 600,
  }),
  row: (on, tone) => ({
    display: "flex", alignItems: "center", gap: T.space.sm, width: "100%", minHeight: "48px", textAlign: "left",
    padding: `${T.space.xs} ${T.space.md}`, borderRadius: T.radius.md, cursor: "pointer",
    fontFamily: T.type.body, fontSize: "16px", fontWeight: on ? 700 : 500, color: T.content.primary,
    // Chosen is lime; a caller's own tone (the wicket's red, a new over's amber) keeps its ring.
    background: on ? (tone ? T.surface.overlay : T.light.chosen) : T.surface.interactive,
    border: `${on && tone ? 2 : 1}px solid ${on ? tone ?? T.light.chosenEdge : T.line.strong}`,
  }),
  tag: () => ({ ...T.role.figure.sm, minWidth: "28px", color: T.content.secondary, flexShrink: 0 }),
};

/** The setup's styles, for the screens that draw the steps around these parts. */
export const setupStyles = S;

/**
 * The four steps as buttons on one line at any width, each a 44px target with
 * its number over its word.
 * Going back changes the screen only, never what the pad records.
 * @param {{at: number, onGo: (i: number) => void}} p
 */
export function SetupSteps({ at, onGo }) {
  return (
    <ol data-testid="setup-steps" aria-label="Set-up steps" style={{ display: "grid", gridTemplateColumns: "repeat(4,minmax(0,1fr))", gap: T.space.xs, listStyle: "none", padding: 0, margin: 0 }}>
      {SETUP_STEPS.map((s, i) => (
        <li key={s}>
          <button type="button" data-testid={`setup-step-${i}`} className="pressBtn"
            aria-label={`Step ${i + 1} of ${SETUP_STEPS.length}: ${s}${i < at ? ", done" : ""}`}
            aria-current={i === at ? "step" : undefined} disabled={i > at}
            onClick={() => i < at && onGo(i)}
            style={{ width: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "2px", minHeight: "44px", minWidth: "44px", padding: 0,
              background: "none", border: "none", borderRadius: T.radius.md, cursor: i < at ? "pointer" : "default" }}>
            <span aria-hidden="true" style={{
              width: "24px", height: "24px", borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
              ...T.role.figure.sm, fontSize: "12px",
              background: i === at ? T.light.action : i < at ? T.surface.overlay : "transparent",
              color: i === at ? T.light.actionInk : i < at ? T.content.primary : T.content.secondary,
              border: `1px solid ${i === at ? T.light.actionEdge : i < at ? T.content.primary : T.line.strong}`,
            }}>{i + 1}</span>
            <span style={{ fontFamily: T.type.body, fontSize: "13px", fontWeight: i === at ? 700 : 500, color: i === at ? T.content.primary : T.content.secondary }}>{s}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/**
 * How much to record: one quiet row, folded, that opens on the picker. Its
 * answer is declared on both innings (SCRBRD-039), as it always was.
 * @param {{value: string, onChange: (v: string) => void}} p
 */
export function WhatToRecord({ value, onChange }) {
  const word = { full: "Full", standard: "Standard", quick: "Basic Scoring" }[value] ?? "Not declared";
  // The picker is display:none while the row is folded: a folded <details> still keeps its children's boxes laid
  // out, where at 320 they sat over the step's button below.
  const [open, setOpen] = useState(false);
  return (
    <details data-testid="setup-what-to-record" open={open} onToggle={(e) => setOpen(e.currentTarget.open)} style={{ ...S.card(), padding: `0 ${T.space.lg}` }}>
      <summary style={{ display: "flex", alignItems: "center", minHeight: "48px", cursor: "pointer", fontFamily: T.type.body, fontSize: "16px", color: T.content.primary }}>
        <span style={{ flex: 1 }}>What to record</span>
        <span style={{ ...S.body(), marginRight: T.space.xs }}>{word}</span>
      </summary>
      <div style={{ paddingBottom: T.space.lg, display: open ? "block" : "none" }}>
        <CaptureProfilePicker value={value} onChange={onChange} label="What to record"/>
      </div>
    </details>
  );
}

/**
 * Step 3: the toss, unanswered, its answer read back on the button. The
 * setup keeps the answer as numbers (toss, bat), as it always has.
 * @param {{home: string, away: string, toss: number | null, bat: number | null,
 *          onChange: (v: {toss: number | null, bat: number | null}) => void, onConfirm: () => void}} p
 */
export function SetupToss({ home, away, toss, bat, onChange, onConfirm }) {
  // Either half is kept as it is chosen; tossIndex() reads both or neither,
  // so each half is held here until the other is.
  const [half, setHalf] = useState(() => tossAnswer({ toss, bat }));
  const set = (patch) => {
    const next = { ...half, ...patch };
    setHalf(next);
    onChange(tossIndex(next));
  };
  return (
    <section aria-label="The toss" data-testid="setup-toss">
      <PageBand picture="toss" title="The toss" line="Who won it?"/>
      <div style={S.card()}>
      <TossChoice home={home} away={away} wonBy={half.wonBy} decision={half.decision}
        onWonBy={(wonBy) => set({ wonBy })} onDecision={(decision) => set({ decision })}/>
      <TossConfirm home={home} away={away} wonBy={half.wonBy} decision={half.decision} onConfirm={onConfirm}/>
      </div>
    </section>
  );
}

/**
 * Step 4: the two opening batters (the first tapped faces the first ball),
 * then the opening bowler. One primary at a time: "Next: the opening bowler",
 * then "Start the match".
 * @param {{batName: string, bowlName: string, batters: string[], bowlers: string[],
 *          onStart: (opener1: string, opener2: string, openBowler: string) => void, startWords?: string}} p
 */
export function OpenersStep({ batName, bowlName, batters, bowlers, onStart, startWords = NEXT_WORDS.start }) {
  const [part, setPart] = useState(/** @type {"bat" | "bowl"} */ ("bat"));
  const [striker, setStriker] = useState(/** @type {string | null} */ (null));
  const [nonStriker, setNonStriker] = useState(/** @type {string | null} */ (null));
  const [bowler, setBowler] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  const tapBatter = (name) => {
    if (striker === name) { setStriker(null); return; }
    if (nonStriker === name) { setNonStriker(null); return; }
    if (!striker) { setStriker(name); return; }
    if (!nonStriker) setNonStriker(name);
  };
  const both = !!striker && !!nonStriker;
  if (part === "bat") return (
    <section style={S.card()} aria-labelledby="setup-openers-h" data-testid="setup-openers">
      <h2 id="setup-openers-h" style={S.h2()}>{`Opening batters · ${batName}`}</h2>
      <p role="status" style={S.body()} data-testid="setup-openers-said">
        {!striker ? "Tap the batter facing the first ball." : !nonStriker ? `${striker} faces first. Now the other opener.` : `${striker} faces first, ${nonStriker} at the other end.`}
      </p>
      <div role="group" aria-label={`Opening batters, ${batName}`} style={{ display: "grid", gap: T.space.xs }}>
        {batters.map((name, i) => {
          const tag = striker === name ? "Facing" : nonStriker === name ? "Other end" : String(i + 1);
          const on = striker === name || nonStriker === name;
          return (
            <button key={name} type="button" className="pressBtn" aria-pressed={on} data-testid="setup-batter"
              onClick={() => tapBatter(name)} style={S.row(on)}>
              <span aria-hidden="true" style={{ ...S.tag(), minWidth: on ? "72px" : "28px", fontSize: "12px" }}>{tag}</span>
              <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{name}</span>
            </button>
          );
        })}
      </div>
      <button type="button" className="pressBtn" data-testid="openers-next" disabled={!both}
        onClick={() => both && setPart("bowl")} style={S.primary(both)}>{NEXT_WORDS.openers}</button>
    </section>
  );
  return (
    <section style={S.card()} aria-labelledby="setup-bowler-h" data-testid="setup-bowler">
      <h2 id="setup-bowler-h" style={S.h2()}>{`Opening bowler · ${bowlName}`}</h2>
      <p style={S.body()}>{`${striker} and ${nonStriker} open the batting.`}</p>
      <button type="button" className="pressBtn" data-testid="openers-change" onClick={() => setPart("bat")} style={{ ...S.secondary(), justifySelf: "start" }}>Change the openers</button>
      <div role="radiogroup" aria-label={`Opening bowler, ${bowlName}`} style={{ display: "grid", gap: T.space.xs }}>
        {bowlers.map((name) => (
          <button key={name} type="button" role="radio" aria-checked={bowler === name} className="pressBtn" data-testid="setup-bowler-pick"
            onClick={() => setBowler(name)} style={S.row(bowler === name)}>
            <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{name}</span>
          </button>
        ))}
      </div>
      <button type="button" className="pressBtn" data-testid="setup-start" disabled={!bowler || busy}
        onClick={() => { if (!bowler || busy || !striker || !nonStriker) return; setBusy(true); onStart(striker, nonStriker, bowler); }}
        style={S.primary(!!bowler)}>{startWords}</button>
    </section>
  );
}
