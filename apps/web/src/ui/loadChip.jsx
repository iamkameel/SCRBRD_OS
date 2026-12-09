import { T } from "../design/tokens.js";
import { Icon } from "./iconCore.jsx";
import { LOAD_SENTENCE } from "../lib/loadChip.js";

/**
 * THE LOAD CHIP (redesign slice 19, docs/redesign/DESIGN_DIRECTION_SLICES.md
 * §4): one component wherever a pace bowler's load is shown, so it reads the
 * same on the coach's fixture, the team sheet's picker and Squad. What it says
 * is lib/loadChip.js's; this only draws it.
 *
 * A LABEL, NOT A CONTROL: a chip that opens nothing is not a button, and draws
 * nothing tappable. Text always; "rising" and "spike" add the warning tone
 * (T.semantic.warningText, which moves with the colour-vision palettes) and a
 * small mark, so the signal is never colour alone. Never red. 13px, above the
 * 12px floor. Nothing animates. Tokens only.
 *
 * @param {{chip: {text: string, tone?: "neutral" | "warning", mark?: boolean, word?: string, state?: string} | null, testid?: string}} p
 */
export function LoadChip({ chip, testid }) {
  if (!chip) return null;
  const warn = chip.tone === "warning";
  const ink = warn ? T.semantic.warningText : T.content.primary;
  return (
    <span data-testid={testid} data-word={chip.word} data-tone={chip.tone ?? "neutral"} data-state={chip.state} style={{
      display: "inline-flex", alignItems: "center", gap: "4px", maxWidth: "100%", boxSizing: "border-box",
      padding: "2px 10px", borderRadius: T.radius.pill, border: `1px solid ${warn ? T.semantic.warningText : T.line.strong}`,
      background: "transparent", color: ink, fontFamily: T.type.body, fontSize: "13px", lineHeight: 1.4,
      fontWeight: warn ? 700 : 600, overflowWrap: "anywhere",
    }}>
      {chip.mark && <Icon name="trending-up" size="14px"/>}
      <span>{chip.text}</span>
    </span>
  );
}

/**
 * SCRBRD-110 §2.2's decided sentence, once under any list of chips.
 * @param {{testid?: string}} p
 */
export function LoadSentence({ testid }) {
  return <p data-testid={testid} style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary, margin: 0 }}>{LOAD_SENTENCE}</p>;
}
