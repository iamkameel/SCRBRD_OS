/**
 * THE FLIP BOARD: the logo as a station board, blank and then turning over to read SCRBRD (Kameel, 28 Dec 2026).
 * Pure strings, no React and no DOM: ui/flipLogo.jsx draws it in the app, and vite.config.js writes the same board
 * into index.html, where it can play before any of the app has arrived.
 *
 * Its time and place: opening the app, arriving to sign in or up, and the ground display before the match and in the
 * innings break. Nowhere else: the header, the pad and a live score keep the still logo (ui/logo.jsx).
 *
 * Each letter is traced from assets/scrbrd-logo.jpg at four times its size, in a tile 254 by 314.
 */
const LETTERS = {
  "S": ["0", "M88 56H160L188 86V118H144V102H102V136H166L188 158V228L160 256H88L58 228V200H102V214H144V180H94L58 152V86Z"],
  "C": ["2", "M88 56H158L186 86V118H144V102H102V214H144V200H186V228L158 256H88L58 228V86Z"],
  "R": ["5", "M58 56H162L190 84V152L164 180L188 256H144L116 180H102V256H58ZM102 102V136H146V102Z"],
  "B": ["14", "M58 56H160L188 86V142L176 158L188 172V228L160 256H58ZM102 102V136H146V102ZM102 180V214H146V180Z"],
  "D": ["10", "M58 56H160L188 86V228L160 256H58ZM102 102V214H144V102Z"],
};
const WORD = "SCRBRD";
/** What each tile shows on its way: two wrong letters, then its own. */
const PAST = ["BD", "RS", "DB", "SC", "BS", "CR"];

/** One turn, the gap between one tile's start and the next's, and how long it stands blank first. */
export const FLIP_MS = Object.freeze({ turn: 150, gap: 95, blank: 350 });
/** From the first paint to the last tile at rest. @param {number} [blank] */
export const flipLasts = (blank = FLIP_MS.blank) => Math.round(blank + 5 * FLIP_MS.gap + 2 * FLIP_MS.turn + FLIP_MS.turn * 0.55 + FLIP_MS.turn * 1.9);

const defs = (/** @type {string} */ id) => `<svg class="fb-defs" width="0" height="0" aria-hidden="true"><defs>`
  + `<linearGradient id="${id}-face" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1f1f1f"/><stop offset=".5" stop-color="#303030"/><stop offset=".505" stop-color="#383836"/><stop offset="1" stop-color="#2c2c2a"/></linearGradient>`
  + `<linearGradient id="${id}-pin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8b8b8b"/><stop offset=".25" stop-color="#4c4c4c"/><stop offset="1" stop-color="#161616"/></linearGradient>`
  + `<symbol id="${id}-0" viewBox="0 0 254 314"><path fill="#050505" d="M0 0H254V314H0Z"/><rect x="6" y="10" width="236" height="296" rx="14" fill="url(#${id}-face)" stroke="#000" stroke-width="4"/><rect x="10" y="14" width="228" height="288" rx="11" fill="none" stroke="#5a5a58" stroke-width="1.5" opacity=".65"/></symbol>`
  + Object.entries(LETTERS).map(([c, [x, d]]) => `<symbol id="${id}-${c}" viewBox="0 0 254 314"><use href="#${id}-0"/><path transform="translate(${x} 0)" fill="#e8e8e5" fill-rule="evenodd" d="${d}"/></symbol>`).join("")
  + `<symbol id="${id}-pins" viewBox="0 0 254 314"><path d="M8 157.5H240" stroke="#0a0a0a" stroke-width="4"/><g fill="url(#${id}-pin)" stroke="#000" stroke-width="3"><path d="M9 126H35V194H9ZM213 126H239V194H213Z"/></g></symbol></defs></svg>`;
const tile = (/** @type {string} */ id, /** @type {string} */ c) => `<svg aria-hidden="true"><use href="#${id}-${c || "0"}"/></svg>`;

/**
 * The board's insides, for an element with the class "fb" that says its own name (role="img").
 * @param {{ still?: boolean, blank?: number, id?: string }} [o]  `still`: at rest, nothing turning. `blank`: how long it
 *   stands blank first. `id`: what its shapes are named by. The opening screen has its own, because it stays in the page
 *   hidden, and a browser may not draw a shape borrowed from something hidden.
 */
export function flipTiles({ still = false, blank = FLIP_MS.blank, id = "fb" } = {}) {
  const { turn, gap } = FLIP_MS;
  return defs(id) + [...WORD].map((letter, i) => {
    const seen = still ? [letter] : ["", ...PAST[i], letter], last = seen.length - 1, start = blank + i * gap;
    let halves = "";
    // The tops lie one on another, the first uppermost: each falls in its turn and shows the next.
    for (let k = last; k >= 0; k--) halves += `<span class="fb-t"${k < last ? ` style="animation:fb-fall ${turn}ms ${start + k * turn}ms cubic-bezier(.55,.06,.9,.5) both"` : ""}>${tile(id, seen[k])}</span>`;
    // The bottoms come down over the one before; the last of them lands, and settles.
    for (let k = 0; k <= last; k++) {
      const how = k === last ? `fb-land ${Math.round(turn * 1.9)}ms` : `fb-down ${turn}ms`;
      halves += `<span class="fb-b"${k ? ` style="animation:${how} ${Math.round(start + (k - 1) * turn + turn * 0.55)}ms ${k === last ? "linear" : "ease-out"} both"` : ""}>${tile(id, seen[k])}</span>`;
    }
    return `<span class="fb-1">${halves}<svg class="fb-p" aria-hidden="true"><use href="#${id}-pins"/></svg></span>`;
  }).join("");
}

// Under "reduce motion", the phone's own setting or the display's, the board is simply there, reading SCRBRD.
const REST = (/** @type {string} */ root) => `${root}.fb-t,${root}.fb-b{animation:none!important}${root}.fb-t~.fb-t{display:none}`;
/** `--fb-w` is the board's width, any CSS length. */
export const FLIP_CSS = `.fb{position:relative;display:flex;width:var(--fb-w,240px);aspect-ratio:1524/314;border-radius:calc(var(--fb-w,240px)*.012);overflow:hidden;background:#050505}
.fb-defs{position:absolute}
.fb-1{position:relative;flex:1;perspective:calc(var(--fb-w,240px)*1.1)}
.fb-t,.fb-b{position:absolute;left:0;right:0;height:50.16%;overflow:hidden;backface-visibility:hidden}
.fb-t{top:0;transform-origin:50% 100%}.fb-b{bottom:0;transform-origin:50% 0}
.fb-t svg,.fb-b svg{position:absolute;left:0;width:100%;height:199.4%}.fb-t svg{top:0}.fb-b svg{bottom:0}
.fb-p{position:absolute;inset:0;width:100%;height:100%}
@keyframes fb-fall{to{transform:rotateX(-90deg);filter:brightness(.55);visibility:hidden}}
@keyframes fb-down{from{transform:rotateX(90deg);filter:brightness(1.5)}}
@keyframes fb-land{0%{transform:rotateX(90deg);filter:brightness(1.5);animation-timing-function:ease-in}52%{transform:rotateX(0);filter:none;animation-timing-function:ease-out}70%{transform:rotateX(13deg);animation-timing-function:ease-in}86%{transform:rotateX(0);animation-timing-function:ease-out}93%{transform:rotateX(4deg)}100%{transform:none}}
@media (prefers-reduced-motion:reduce){${REST("")}}
${REST(":root[data-reduce-motion] ")}`;

/** How long the app may take to open before the opening screen shows at all: quicker than this, nobody sees it. */
export const OPENING_AFTER_MS = 400;
/**
 * The opening screen: index.html's own, after #root, so it shows only while #root is empty and is gone the moment the
 * app draws. Nothing waits for it. The ground is NightTop's dusk, by night and by day.
 */
export const openingScreen = () => `<style>${FLIP_CSS}
#opening{position:fixed;inset:0;display:grid;place-items:center;pointer-events:none;background:radial-gradient(60% 34% at 50% 40%,rgba(255,250,228,.13),transparent),linear-gradient(180deg,#03060d,#0a1a30 62%,#174a2c 62.5%,#0b2f1d);animation:opening 220ms ${OPENING_AFTER_MS}ms ease-out both}
#root:not(:empty)~#opening{display:none}
@keyframes opening{from{opacity:0}}
@media (prefers-reduced-motion:reduce){#opening{animation-duration:1ms}}</style>
<div id="opening"><span class="fb" role="img" aria-label="SCRBRD" style="--fb-w:min(72vw,320px)">${flipTiles({ blank: OPENING_AFTER_MS + 300, id: "fo" })}</span></div>`;
