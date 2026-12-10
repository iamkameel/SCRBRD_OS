import { Icon } from "../../../ui/icons.jsx";
import { Block, Said } from "./frame.jsx";

/**
 * Where it is played: the fixture's own row's ground, as the list read names
 * it for this reader.
 * @param {{ match: any }} p
 */
export function GroundBlock({ match }) {
  if (!match.venue) return null;
  return (
    <Block label="Ground" testid="mi-ground">
      <Said><Icon name="map-pin"/> {match.venue}</Said>
    </Block>
  );
}
