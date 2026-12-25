import { T } from "../design/tokens.js";
import { hasWord, useGroundWords, wordAt } from "../lib/groundWord.js";
import { keepOffOn, tellsKeepOff, useKeepOff } from "../lib/keepOff.js";

const line = () => ({ ...T.role.body, fontWeight: 600, color: T.content.primary, margin: "6px 0 0" });

/** What the ground staff said, on a fixture of today or tomorrow: the server's sentence (db/221), never who said it. @param {{match: any}} p */
function Said({ match }) {
  const w = useGroundWords().find((r) => r.matchId === match.id);
  if (!w) return null;
  const now = wordAt(w, Date.now());
  return <p data-testid="ground-word" data-word={now.word ?? "none"} style={line()}>{now.sentence}</p>;
}
/** "Sprayed Tue 15:00: keep off until Wed 15:00." (db/231), to the ground's own school. @param {{groundId: string | null, sx?: any}} p */
export function KeepOffLine({ groundId, sx }) {
  return keepOffOn(useKeepOff(), groundId, Date.now()).map((k) => <p key={k.workId} data-testid="keep-off" style={{ ...line(), ...sx }}>{k.sentence}</p>);
}
/** @param {{match: any}} p */
export const GroundWordLine = ({ match }) => (
  <>
    {hasWord(match, Date.now()) ? <Said match={match}/> : null}
    {tellsKeepOff(match, Date.now()) ? <KeepOffLine groundId={match.groundId}/> : null}
  </>
);
