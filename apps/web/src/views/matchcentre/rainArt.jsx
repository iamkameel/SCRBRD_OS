// The rain drawing beside the words that say play stopped, or rain ended the match (lib/rainStory.js). The signed-in
// Match Centre's alone: never imported by the pad, the public page or the ground display. Decoration (alt="").
export function RainArt() {
  return (
    <img data-testid="mc-rain-art" alt="" decoding="async" width="535" height="399"
      src={new URL("../../assets/pictures/weather.webp", import.meta.url).href}
      style={{ width: "min(96px, calc(100% - 210px))", height: "auto", marginLeft: "auto", alignSelf: "center", flexShrink: 0, pointerEvents: "none" }}/>
  );
}
