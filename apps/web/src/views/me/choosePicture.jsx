import { useState } from "react";
import { T } from "../../design/tokens.js";
import { Btn, Modal } from "../../ui/primitives.jsx";
import { Icon } from "../../ui/icons.jsx";
import { GROUND_COLOUR, PersonPicture } from "../../ui/personPicture.jsx";
import { CRICKETERS, GROUNDS, keepPicture } from "../../lib/personPicture.js";

const legend = () => ({ ...T.role.body, fontWeight: 600, color: T.content.primary, padding: 0, margin: `0 0 ${T.space.sm}` });
/** The ring round the one that is chosen: lime, with the sheet between it and the picture. */
const ring = (/** @type {boolean} */ on, gap = 3) => (on ? `0 0 0 ${gap}px ${T.surface.raised}, 0 0 0 ${gap + 3}px ${T.chart.target}` : "none");

/**
 * CHOOSE YOUR CRICKETER: one of our own drawings, on one of six colours. The large one above is what it will be; nothing
 * is kept until the button under it is pressed.
 */
export function ChoosePicture({ name, whose, now, adult = false, onChosen, onClose }) {
  const [drawing, setDrawing] = useState(now.drawing ?? "initials"), [ground, setGround] = useState(now.ground ?? "gold");
  const [lost, setLost] = useState(false);
  // An adult's own drawings come first on his sheet, and are not on a pupil's.
  const all = adult ? [...CRICKETERS].sort((a, b) => Number(!!b.adult) - Number(!!a.adult)) : CRICKETERS.filter((c) => !c.adult);
  const choices = [...all.map((c) => ({ id: c.id, words: c.words })), { id: "initials", words: "My initials" }];
  const keep = () => { const p = { drawing, ground }; if (keepPicture(whose, p) || lost) onChosen(p); else setLost(true); };
  return (
    <Modal title="Choose your cricketer" onClose={onClose} width="460px">
      <div data-testid="choose-picture" style={{ display: "grid", gap: T.space.xl }}>
        <div style={{ display: "grid", justifyItems: "center" }}><span style={{ borderRadius: "34px", boxShadow: T.elevation.md }}><PersonPicture name={name} picture={{ drawing, ground }} size={140} mount={5}/></span></div>
        <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
          <legend style={legend()}>Cricketer</legend>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: T.space.md }}>
            {choices.map((c) => {
              const on = c.id === drawing;
              return (
                <button key={c.id} type="button" className="pressBtn" aria-pressed={on} aria-label={c.words} onClick={() => setDrawing(c.id)} data-testid={`picture-${c.id}`}
                  style={{ position: "relative", minWidth: `${T.floor.target}px`, padding: 0, border: 0, background: "none", borderRadius: "18px", cursor: "pointer", boxShadow: ring(on) }}>
                  <PersonPicture name={name} picture={{ drawing: c.id, ground }} size={78} fluid mount={0}/>
                </button>
              );
            })}
          </div>
        </fieldset>
        <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
          <legend style={legend()}>Colour</legend>
          <div style={{ display: "flex", justifyContent: "space-between", margin: "0 -4px" }}>
            {GROUNDS.map((g) => {
              const on = g.id === ground;
              return (
                <button key={g.id} type="button" className="pressBtn" aria-pressed={on} aria-label={g.name} onClick={() => setGround(g.id)} data-testid={`ground-${g.id}`}
                  style={{ width: "44px", height: "44px", padding: "4px", border: 0, background: "none", borderRadius: "50%", cursor: "pointer" }}>
                  <span style={{ display: "grid", placeItems: "center", boxSizing: "border-box", width: "36px", height: "36px", borderRadius: "50%", border: `1px solid ${T.line.strong}`, background: GROUND_COLOUR[g.id], boxShadow: ring(on, 2),
                    color: g.id === "night" || g.id === "pitch" ? "#ffffff" : "#0b0f0a", fontSize: "18px" }}>{on && <Icon name="check"/>}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
        <div style={{ display: "grid", gap: T.space.sm }}>
          {lost && <p role="alert" style={{ ...T.role.body, color: T.content.primary, margin: 0 }}>This phone will not keep it once you leave this page. Press again to use it for now.</p>}
          <Btn onClick={keep} size="lg" data-testid="picture-keep">Use this picture</Btn>
        </div>
      </div>
    </Modal>
  );
}
