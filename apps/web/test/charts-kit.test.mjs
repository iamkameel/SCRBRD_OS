/**
 * The chart kit (ui/charts/kit.jsx): one look for every chart, held in one place.
 *
 *   - the look is T.chart, whole in both themes, and the kit names no colour of its own
 *   - a gradient is one hue building: from the quieter end to the one that stands out
 *   - the grid's four figures read on their squares, and no square is red
 *   - nothing the kit draws is under 12px; its ids are unique on a page
 *   - one thing is lit; a name is whole; no figure is a column or bar of nought
 *   - every tap is 44px
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/charts-kit.test.mjs
 */
import { createElement as h, Fragment } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { T, THEMES, applyTheme } from "../src/design/tokens.js";
import { BarRow, BarRows, ChartFrame, Columns, Drawing, EmptyFrame, Glow, GridCell, GridKey, Label, Level, Line, stepOf } from "../src/ui/charts/kit.jsx";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d).slice(0, 300)}`); } };
const group = (t) => console.log("\n" + t);
const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const hue = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180 / Math.PI + 360) % 360; };

const items = [{ key: "a", label: "Bartholomew Featherstonehaugh-Smythe", v: 48.2, text: "48.2" }, { key: "b", label: "B Two", v: 12, text: "12" }, { key: "c", label: "C None", v: null, text: "did not bat" }];
const pts = [{ x: 10, y: 60 }, { x: 60, y: 30 }, { x: 110, y: 20 }];
const page = () => renderToStaticMarkup(h(Fragment, null,
  h(ChartFrame, { title: "Averages", figure: "48.2", unit: "B Featherstonehaugh", say: "Best first.", source: "From 9 innings." }, h(BarRows, { items, max: 50, kind: "bat", lit: "a", onLight() {} })),
  h(BarRow, { label: "Against spin", text: "14", value: 14, max: 20, target: 16 }),
  h(Columns, { items, max: 50, kind: "bowl", lit: "b", onLight() {} }),
  h(EmptyFrame, null, "Nothing yet."),
  ...[0, 1].map((k) => h(Drawing, { key: k, width: 320, height: 100 }, h(Level, { y: 90, x1: 30, x2: 300 }, "0"), h(Line, { points: pts, base: 90 }), h(Line, { points: pts, quiet: true }), h(Glow, { x: 110, y: 20 }), h(Label, { x: 4, y: 14, strong: true }, "2026"))),
  h(GridCell, { v: 14.5 }, "14.5"), h(GridCell, { v: null, none: "Not rated" }), h(GridKey, { top: 20 }, "Empty is not rated.")));

group("The look is the tokens', whole in both themes");
ok("the same keys by day and by night", Object.keys(THEMES.daylight.chart).sort().join() === Object.keys(THEMES.floodlit.chart).sort().join());
const src = readFileSync(new URL("../src/ui/charts/kit.jsx", import.meta.url), "utf8");
ok("the kit names no colour of its own", !/#[0-9a-fA-F]{3,8}\b(?=["'`;])|rgba?\(/.test(src));
for (const [name, t] of Object.entries(THEMES)) {
  const c = t.chart;
  for (const k of ["bat", "bowl"]) {
    const d = Math.abs(hue(c[`${k}A`]) - hue(c[`${k}B`]));
    ok(`${name}: ${k} is one hue, building (${Math.min(d, 360 - d).toFixed(0)} degrees apart)`, Math.min(d, 360 - d) <= 30 && contrast(c[`${k}B`], t.surface.raised) > contrast(c[`${k}A`], t.surface.raised));
  }
  ok(`${name}: the ink builds too`, contrast(c.mainB, t.surface.raised) > contrast(c.mainA, t.surface.raised));
  const weak = [1, 2, 3, 4].filter((k) => contrast(c[`cell${k}`], c[`ink${k}`]) < 4.5);
  ok(`${name}: the grid's figures read on all four squares`, weak.length === 0, weak);
  ok(`${name}: no square is red: green leads in each`, [1, 2, 3, 4].every((k) => { const [r, g] = [1, 3].map((i) => parseInt(c[`cell${k}`].slice(i, i + 2), 16)); return g > r; }));
}

group("What is drawn, in both themes");
for (const name of Object.keys(THEMES)) {
  applyTheme(name);
  const html = page();
  const sizes = [...html.matchAll(/font-size[:=]"?([\d.]+)/g)].map((m) => Number(m[1]));
  ok(`${name}: every word is 12px or more (${sizes.length})`, sizes.length > 10 && sizes.every((n) => n >= T.floor.read), Math.min(...sizes));
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  ok(`${name}: every id is its own (${ids.length})`, ids.length === 10 && new Set(ids).size === ids.length, ids);
  ok(`${name}: every gradient asked for is there`, [...html.matchAll(/url\(#([^)]+)\)/g)].every((m) => ids.includes(m[1])));
  ok(`${name}: one is lit in each chart`, (html.match(/aria-pressed="true"/g) ?? []).length === 2);
  ok(`${name}: every tap is 44px`, (html.match(/<button/g) ?? []).length === (html.match(/<button[^>]*min-height:44px/g) ?? []).length);
  ok(`${name}: a long name is whole`, html.includes("Bartholomew Featherstonehaugh-Smythe") && !/ellipsis|nowrap/.test(html));
  ok(`${name}: the target is the lime mark`, new RegExp(`data-testid="target-mark"[^>]*background:${T.chart.target}`).test(html));
}
applyTheme("floodlit");

group("No figure is never a nought");
const none = renderToStaticMarkup(h(BarRows, { items: [items[2]], max: 50, kind: "bat", lit: "c", onLight() {} })) + renderToStaticMarkup(h(Columns, { items: [items[2]], max: 50, kind: "bat", lit: "c", onLight() {} }));
ok("the words, and no bar or column", (none.match(/did not bat/g) ?? []).length === 2 && !/linear-gradient/.test(none));
ok("one point is a stroke, not a line", /<line /.test(renderToStaticMarkup(h("svg", null, h(Line, { points: [pts[0]] })))) && !/polyline/.test(renderToStaticMarkup(h("svg", null, h(Line, { points: [pts[0]] })))));
ok("an empty square says why in words", /Not rated/.test(renderToStaticMarkup(h(GridCell, { v: null, none: "Not rated" }))));
ok("the four steps, low to high", [1, 8.9, 9, 12.9, 13, 15.9, 16, 20].map(stepOf).join() === "1,1,2,2,3,3,4,4");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
