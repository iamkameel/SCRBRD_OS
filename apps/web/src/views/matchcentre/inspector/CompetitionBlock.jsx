import { Block, Said } from "./frame.jsx";

/**
 * The competition the fixture is played under, from the competitions read the
 * list already makes (no second read). A friendly, or a competition this
 * reader's read does not return, draws nothing.
 * @param {{ match: any, competitions: any[] }} p
 */
export function CompetitionBlock({ match, competitions }) {
  const id = match.competitionId ?? match.competition;
  const comp = (competitions ?? []).find((c) => c.id === id);
  if (!comp?.name) return null;
  return (
    <Block label="Competition" testid="mi-competition">
      <Said>{comp.name}</Said>
    </Block>
  );
}
