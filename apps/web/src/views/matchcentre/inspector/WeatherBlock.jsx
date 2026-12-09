import { Icon, isIcon } from "../../../ui/icons.jsx";
import { weatherWords } from "../../../lib/cockpit.js";
import { observedStamp } from "../../../lib/weatherStamp.js";
import { Block, Said } from "./frame.jsx";

/**
 * One weather line, for staff (STITCH_FULL_MAP §2.3, DESIGN_DIRECTION §5):
 * the fixture's own recorded observation (match_weather, the `weather` read),
 * said as Today's staff line says it, with when it was taken. Never
 * /api/weather/hint, which is a provider's current conditions, not this
 * fixture's record. No reading, no line.
 * @param {{ match: any, weather: any }} p
 */
export function WeatherBlock({ match, weather }) {
  const words = weatherWords(weather);
  if (!words) return null;
  const stamp = observedStamp(weather, { status: match.status });
  return (
    <Block label="Weather" testid="mi-weather">
      <Said>
        <Icon name={isIcon(weather.icon) ? weather.icon : "cloud-sun"}/> {words}
        {weather.playable === false && " · not playable"}
        {stamp && <span data-testid="mi-weather-observed" style={{ fontWeight: stamp.stale ? 700 : 400 }}> · {stamp.text}</span>}
      </Said>
    </Block>
  );
}
