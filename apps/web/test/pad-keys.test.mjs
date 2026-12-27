/**
 * The pad's ten key colours (T.key; Kameel, 27 Dec 2026: "don't repeat
 * colors"): none used twice, none two too near to tell apart, in each theme
 * and each colour-vision palette, as the eyes that palette serves see them;
 * and the ink that reads on a key while its colour fills it.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/pad-keys.test.mjs
 */
import { T, THEMES, VISION_NAMES, applyTheme, contrast } from "../src/design/tokens.js";
import { ALL_SHOTS_FLAT, CONTACTS, PAD_SHOTS, SHOT_ROWS } from "../src/scorer/shots.js";
import { hitForNone, NO_CONTACT_SHOTS } from "@scrbrd/scoring";

let pass = 0, fail = 0;
const ok = (n, c, d) => { console.log(`${c ? "✓" : "✗"} ${n}${c || d === undefined ? "" : `\n    ${JSON.stringify(d)}`}`); if (c) pass++; else fail++; };

const FLOOR = 9;
// Machado, Oliveira & Fernandes (2009), full severity, in linear RGB: as design.test.mjs has them.
const SEEN = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
};
const SERVES = { standard: [null], redgreen: [null, "protan", "deutan"], blueyellow: [null, "tritan"] };
const oklab = (hex, mode) => {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  const [r, g, b] = mode ? SEEN[mode].map((m) => Math.min(1, Math.max(0, m[0] * v[0] + m[1] * v[1] + m[2] * v[2]))) : v;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const nearest = (keys, mode) => {
  const k = Object.keys(keys); let least = { d: 999, pair: "" };
  for (let i = 0; i < k.length; i++) for (let j = i + 1; j < k.length; j++) {
    const a = oklab(keys[k[i]], mode), b = oklab(keys[k[j]], mode), d = 100 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    if (d < least.d) least = { d, pair: `${k[i]}/${k[j]}` };
  }
  return least;
};
const RUNS = new Set(["one", "two", "three", "four", "six"]);

for (const theme of Object.keys(THEMES)) for (const vision of VISION_NAMES) {
  applyTheme(theme, vision);
  const { on, ...keys } = T.key;
  ok(`${theme}, ${vision}: ten colours, none twice`, Object.keys(keys).length === 10 && new Set(Object.values(keys)).size === 10);
  for (const mode of SERVES[vision]) {
    const n = nearest(keys, mode);
    ok(`...no two nearer than ${FLOOR}${mode ? ` to a ${mode} eye` : ""} (${n.pair} ${n.d.toFixed(1)})`, n.d >= FLOOR);
  }
  const low = Object.entries(keys).filter(([k, v]) => contrast(on, v) < (RUNS.has(k) ? 3 : 4.5)).map(([k, v]) => `${k} ${contrast(on, v).toFixed(2)}`);
  ok("...the ink on a filled key: 4.5:1, and 3:1 on a run's figure (24px and over)", low.length === 0, low);
}
applyTheme("floodlit", "standard");

ok("sixteen shots, four to a row, each once; a miss and an edge are not among them", SHOT_ROWS.length === 4 && SHOT_ROWS.every((r) => r.length === 4) && new Set(SHOT_ROWS.flat()).size === 16
  && SHOT_ROWS.flat().every((id) => PAD_SHOTS.some((s) => s.id === id)) && !PAD_SHOTS.some((s) => /edge|missed|padded|hit_body/.test(s.id)));
ok("each has its family's colour", PAD_SHOTS.every((s) => typeof T.key[s.family] === "string"));
ok("a ball in the book keeps its word: every old id is still read", ["outside_edge", "inside_edge", "top_edge", "hit_body", "hit_glove", "missed", "padded"].every((id) => ALL_SHOTS_FLAT.some((s) => s.id === id)));
ok("how the bat met it: five the event knows, and none of them claims a clean hit", CONTACTS.map((c) => c.id).join() === "outside_edge,inside_edge,top_edge,beat,body");
ok("a ball left never met the bat", NO_CONTACT_SHOTS.has("leave"));
ok("hitForNone: only a run of nought", !hitForNone({ type: "run", value: 1, contact: "middle" }) && !hitForNone({ type: "B", value: 0, contact: "middle" }) && hitForNone({ value: 0, contact: "middle" }));

console.log(`\nPAD KEYS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
