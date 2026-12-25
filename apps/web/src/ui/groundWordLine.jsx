import { T } from "../design/tokens.js";
import { hasWord, useGroundWords, wordAt } from "../lib/groundWord.js";

/** What the ground staff said, on a fixture of today or tomorrow: the server's sentence (db/221), never who said it. @param {{match: any}} p */
function Said({ match }) {
  const w = useGroundWords().find((r) => r.matchId === match.id);
  if (!w) return null;
  const now = wordAt(w, Date.now());
  return <p data-testid="ground-word" data-word={now.word ?? "none"} style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, margin: "6px 0 0" }}>{now.sentence}</p>;
}
/** @param {{match: any}} p */
export const GroundWordLine = ({ match }) => (hasWord(match, Date.now()) ? <Said match={match}/> : null);
