/**
 * Ears for a browser walk (SCRBRD-043): what the talking pad played, in words.
 *
 * Nothing is replaced. The page's own Web Audio plays the recordings; each
 * piece that starts is written down by where it is in the file and how long it
 * is, and read back against the table in the built app. So a walk's "Four.
 * Sixty-two for two." is the recordings that sounded, in order, at their gaps.
 *
 *   await page.addInitScript(earsOn);          before the page opens
 *   await linesHeard(page)                     [{ words, cut, fault }]
 *
 * The page is given no speech of its own: the window inside another app, on
 * the phone this was built for, has none.
 */
import { readFileSync, readdirSync } from "node:fs";

/** Runs in the page. `window.__ears.hold` keeps the browser's sound asleep; `.broken` makes every piece throw. */
export const earsOn = () => {
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: undefined });
  const ears = /** @type {any} */ (window).__ears = { lines: [], hold: false, broken: false, ctx: null };
  const at = new Map();
  const connect = AudioNode.prototype.connect;
  /** @type {any} */ (AudioNode.prototype).connect = function (/** @type {any[]} */ ...a) { /** @type {any} */ (this).__to = a[0]; return /** @type {any} */ (connect).apply(this, a); };
  const P = /** @type {any} */ (AudioBufferSourceNode.prototype), start = P.start, stop = P.stop;
  P.start = function (/** @type {number} */ t, /** @type {number} */ from, /** @type {number} */ long) {
    if (ears.broken) throw new Error("the sound is broken");
    let line = at.get(this.__to);
    if (!line) { line = { pieces: [], cut: false }; at.set(this.__to, line); ears.lines.push(line); }
    const rate = this.buffer.sampleRate, data = this.buffer.getChannelData(0).subarray(Math.round(from * rate), Math.round((from + long) * rate));
    const loud = (/** @type {Float32Array} */ x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length), ms = Math.round(rate / 1000);
    line.pieces.push({ t, from: from * 1000, ms: Math.round(long * 1000), loud: loud(data), edge: Math.max(loud(data.subarray(0, ms)), loud(data.subarray(-ms))) });
    this.__line = line; ears.ctx = this.context;
    return start.call(this, t, from, long);
  };
  P.stop = function (/** @type {number} */ t) { if (this.__line) this.__line.cut = true; return stop.call(this, t); };
  const resume = AudioContext.prototype.resume;
  AudioContext.prototype.resume = function () { return ears.hold ? new Promise(() => {}) : resume.call(this); };
};

const ASSETS = "apps/web/dist/assets";
/** The table of recordings the built app ships. @returns {[string, [number, number]][]} */
const table = () => Object.entries(JSON.parse(readFileSync(`${ASSETS}/${readdirSync(ASSETS).find((f) => /^pad-.*\.json$/.test(f))}`, "utf8")));

/**
 * Every line the page has played. `cut`: stopped by the next one, or by a tap;
 * `fault`: a piece that is silent, clicks at its edge, is none of the
 * recordings, or a gap that is not 20 ms in a sentence and 220 after one.
 * @param {import("playwright-core").Page} page
 * @returns {Promise<{words: string, cut: boolean, fault: string}[]>}
 */
export async function linesHeard(page) {
  const clips = table();
  /** @type {{pieces: {t: number, from: number, ms: number, loud: number, edge: number}[], cut: boolean}[]} */
  const lines = await page.evaluate(() => /** @type {any} */ (window).__ears?.lines ?? []);
  return lines.map(({ pieces, cut }) => {
    const fault = /** @type {string[]} */ ([]);
    const said = pieces.map((p) => {
      // The file opens with a mark 100 ms in, a little later where the decoder kept its own padding.
      const [clip] = clips.find(([, [at, ms]]) => ms === p.ms && p.from - at > 90 && p.from - at < 180) ?? ["?"];
      if (clip === "?" || p.loud < 0.05 || p.edge > 0.03) fault.push(`${clip} ${JSON.stringify(p)}`);
      return clip;
    });
    pieces.slice(1).forEach((p, i) => {
      const gap = Math.round((p.t - pieces[i].t) * 1000) - pieces[i].ms;
      if (Math.abs(gap - (said[i].endsWith(".") ? 220 : 20)) > 1) fault.push(`${gap} ms after ${said[i]}`);
    });
    return { words: said.join(" ").replace(/(^|\. )([a-z])/g, (_, a, b) => a + b.toUpperCase()), cut, fault: fault.join("; ") };
  });
}
