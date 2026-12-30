import { D, T } from "../design/tokens.js";
import { SegmentedControl } from "../ui/data.jsx";

/**
 * How he bats and what he bowls. Nothing is chosen for him: an unchosen one is
 * sent and stored as null ("Not known yet"). Once chosen, "Clear" puts it back.
 * Pace or spin is asked once an arm is chosen.
 *
 * @param {{ value: { battingStyle: string, bowlingArm: string, bowlingStyle: string },
 *           onChange: (next: { battingStyle: string, bowlingArm: string, bowlingStyle: string }) => void, testid: string }} props
 */
export function HandFields({ value, onChange, testid }) {
  const set = (patch) => onChange({ ...value, ...patch });
  return (
    <div data-testid={testid} style={{ display: "grid", gap: "4px", marginBottom: "14px" }}>
      <Ask title="Bats" chosen={!!value.battingStyle} onClear={() => set({ battingStyle: "" })} testid={`${testid}-bats`}>
        <SegmentedControl label="Bats" value={value.battingStyle} onChange={(v) => set({ battingStyle: v })}
          options={[{ value: "R", label: "Right" }, { value: "L", label: "Left" }]}/>
      </Ask>
      <Ask title="Bowls" chosen={!!value.bowlingArm || !!value.bowlingStyle} onClear={() => set({ bowlingArm: "", bowlingStyle: "" })} testid={`${testid}-bowls`}>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <SegmentedControl label="Bowls with" value={value.bowlingArm} onChange={(v) => set({ bowlingArm: v })}
            options={[{ value: "R", label: "Right arm" }, { value: "L", label: "Left arm" }]}/>
          {(value.bowlingArm || value.bowlingStyle) && (
            <SegmentedControl label="Pace, medium or spin" value={value.bowlingStyle} onChange={(v) => set({ bowlingStyle: v })}
              options={[{ value: "F", label: "Pace" }, { value: "M", label: "Medium" }, { value: "S", label: "Spin" }]}/>
          )}
        </div>
      </Ask>
    </div>
  );
}

function Ask({ title, chosen, onClear, testid, children }) {
  return (
    <div data-testid={testid}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", minHeight: "44px" }}>
        <span style={{ fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textMuted, letterSpacing: "0.08em", textTransform: "uppercase" }}>{title}</span>
        {chosen
          ? <button type="button" className="pressBtn" onClick={onClear} aria-label={`Clear: ${title.toLowerCase()} not known yet`} data-testid={`${testid}-clear`}
              style={{ minHeight: "44px", minWidth: "44px", padding: "0 8px", background: "none", border: "none", cursor: "pointer",
                fontFamily: D.body, fontSize: "12px", color: T.content.secondary, textDecoration: "underline" }}>Clear</button>
          : <span style={{ fontFamily: D.body, fontSize: "12px", color: T.content.secondary }}>Not known yet</span>}
      </div>
      {children}
    </div>
  );
}
