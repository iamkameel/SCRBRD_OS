import { D, T } from "../design/tokens.js";
import { calledIt, nextCalledIt } from "./calledIt.js";

/**
 * A name typed that somebody in the innings already has (Kameel, 24 Dec 2026:
 * two boys of one name are two). The scorer says which: one of them, or a
 * different boy, who is then "A Botha (2)" with figures of his own. Asked for
 * a batter, a bowler and the wicket-keeper alike.
 *
 * A boy of that name on the side's own list (`side`) is never answered with "A
 * different boy": one tap there would open a second line for him and split his
 * figures. Somebody else of the name is typed with an initial, on purpose.
 * @param {{ name: string, people: {id: string, name: string}[], side?: {id: string, name: string}[], may?: (p: any) => boolean, onPick: (id: string) => void }} p
 */
export function WhichOfTheName({ name, people, side = [], may = () => true, onPick }) {
  const pick = { minHeight: "44px", padding: "8px 14px", borderRadius: D.md, cursor: "pointer", textAlign: /** @type {const} */ ("left"), border: `1px solid ${T.line.normal}`,
    background: T.surface.interactive, color: T.content.primary, fontFamily: T.type.body, fontSize: "14px", fontWeight: 600 };
  const listed = calledIt(name, side).length > 0;
  return (
    <div role="alert" data-testid="which-of-the-name" style={{ display: "grid", gap: "8px", marginTop: "10px" }}>
      <p style={{ fontFamily: T.type.body, fontSize: "14px", lineHeight: 1.4, color: T.content.primary, margin: 0 }}>{listed ? `${name} is on this side already. Who is this?` : `${name} is already in this innings. Who is this?`}</p>
      {calledIt(name, people).filter(may).map((p) => <button key={p.id} type="button" className="pressBtn" data-testid="the-same-boy" onClick={() => onPick(p.id)} style={pick}>The same {p.name}</button>)}
      {listed && <p data-testid="somebody-else" style={{ fontFamily: T.type.body, fontSize: "14px", lineHeight: 1.4, color: T.content.secondary, margin: 0 }}>Somebody else? Type his name with another initial.</p>}
      {!listed && <button type="button" className="pressBtn" data-testid="a-different-boy" onClick={() => onPick(nextCalledIt(name, people))} style={pick}>A different boy</button>}
    </div>
  );
}
