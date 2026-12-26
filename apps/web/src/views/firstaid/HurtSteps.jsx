import { T } from "../../design/tokens.js";
import { stepWords } from "../../lib/firstAid.js";

/**
 * What was tapped about a boy who came off hurt, each with its time and who tapped it (db/239), to whoever already reads
 * the record: his family, the school's medical staff, whoever picks the side, and who closes it. Drawn only where there
 * is more to say than when he came off and went back on, which the line above it says already.
 * @param {{ steps: any[] }} props
 */
export function HurtSteps({ steps }) {
  if (!steps?.some((s) => s.firstAider || s.undoneAt || (s.kind !== "off" && s.kind !== "back_on"))) return null;
  return (
    <ol data-testid="hurt-steps" style={{ ...T.role.body, fontSize: "15px", color: T.content.secondary, margin: 0, padding: 0, listStyle: "none", display: "grid", gap: T.space.xs }}>
      {steps.map((s) => <li key={s.id} style={{ overflowWrap: "anywhere" }}>{stepWords(s)}</li>)}
    </ol>
  );
}
