/**
 * The logo turning over (ui/flipBoard.js): blank first, SCRBRD at the end, still for anyone who asked for less motion,
 * and in its three places alone. The opening screen is in the page itself and never holds the app up.
 */
import { readFileSync, readdirSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FLIP_CSS, FLIP_MS, OPENING_AFTER_MS, flipLasts, flipTiles, openingScreen } from "../src/ui/flipBoard.js";
import { FlipLogo } from "../src/ui/flipLogo.jsx";
import { Logo } from "../src/ui/logo.jsx";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ name, /** @type {any} */ cond, /** @type {any} */ got = "") => { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name}`, got); } };
const src = (/** @type {string} */ f) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");

const tiles = (/** @type {string} */ html) => html.split('<span class="fb-1">').slice(1)
  .map((t) => ({ tops: [...t.matchAll(/class="fb-t"[^>]*><svg[^>]*><use href="#fb-(\w)"/g)].map((m) => m[1]), bottoms: [...t.matchAll(/class="fb-b"[^>]*><svg[^>]*><use href="#fb-(\w)"/g)].map((m) => m[1]), html: t }));
const T = tiles(flipTiles());
ok("six tiles, each blank to begin with: the uppermost top and the first bottom", T.length === 6 && T.every((t) => t.tops.at(-1) === "0" && t.bottoms[0] === "0"));
ok("...and reading SCRBRD at the end, top and bottom alike", T.map((t) => t.tops[0]).join("") === "SCRBRD" && T.map((t) => t.bottoms.at(-1)).join("") === "SCRBRD");
ok("...past two letters that are not its own", T.every((t) => t.tops.length === 4 && t.tops.slice(1, 3).every((c) => c !== t.tops[0])));
ok("it is over in under two seconds", flipLasts() < 2000 && FLIP_MS.turn >= 120, flipLasts());
const still = flipTiles({ still: true });
ok("at rest: SCRBRD, and nothing moves", tiles(still).map((t) => t.tops.join("")).join("") === "SCRBRD" && !/animation/.test(still));
ok("less motion, the phone's setting or the display's: no animation, the last letters alone", /prefers-reduced-motion:reduce\)\{\.fb-t,\.fb-b\{animation:none!important\}/.test(FLIP_CSS)
  && /:root\[data-reduce-motion\] \.fb-t,:root\[data-reduce-motion\] \.fb-b\{animation:none!important\}/.test(FLIP_CSS));
ok("its name is said once: SCRBRD", (renderToStaticMarkup(h(FlipLogo, { width: "116px" })).match(/aria-label="SCRBRD"/g) ?? []).length === 1);

const o = openingScreen();
ok("the opening screen waits before it shows, so a quick start never sees it", OPENING_AFTER_MS >= 300 && new RegExp(`opening 220ms ${OPENING_AFTER_MS}ms`).test(o));
ok("...is gone the moment the app draws, and cannot be tapped", /#root:not\(:empty\)~#opening\{display:none\}/.test(o) && /pointer-events:none/.test(o));
ok("...runs no script", !/<script|\son\w+=/i.test(o));
ok("...is light (under 12 KB before it is squeezed)", o.length < 12 * 1024, o.length);
const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
ok("...and its shapes are its own, so nothing in the app borrows one from a hidden screen", /href="#fo-S"/.test(o) && !/#fb-|"fb-(S|C|R|B|D|0|pins|face|pin)"/.test(o));
{
  const mark = renderToStaticMarkup(h(Logo, { height: 24 })), named = renderToStaticMarkup(h(Logo, { height: 40, alt: "SCRBRD" }));
  ok("the still logo is drawn, not a file that can arrive late", !/<img/.test(mark) && tiles(mark).map((x) => x.tops.join("")).join("") === "SCRBRD" && !/animation:fb/.test(mark.replace(/<style>.*?<\/style>/s, "")));
  ok("...silent where the button says the name, and says it where nothing else does", /aria-hidden="true"/.test(mark) && !/aria-label/.test(mark) && /role="img" aria-label="SCRBRD"/.test(named));
}
ok("index.html holds its place after #root, outside it", /<div id="root"><\/div>\s*<!--opening-->/.test(page));
ok("the front page has none of it", !/opening-->|fb-1/.test(readFileSync(new URL("../home.html", import.meta.url), "utf8")));

const files = /** @type {string[]} */ (readdirSync(new URL("../src", import.meta.url), { recursive: true })).filter((f) => /\.jsx?$/.test(f));
const used = files.filter((f) => /<FlipLogo/.test(src(f))).sort();
ok("signing in and the ground display draw it, and nothing else does", used.join() === "auth/NightTop.jsx,display/panels.jsx", used);

console.log(`\nFLIP BOARD: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
