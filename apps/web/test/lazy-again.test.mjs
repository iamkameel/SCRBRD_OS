/**
 * Code that did not arrive (lib/lazyAgain.jsx): asked for once more by itself,
 * then a card whose Try again asks afresh. React's lazy() alone kept the first
 * failure until the app was opened again.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/lazy-again.test.mjs
 */
import { readFileSync } from "node:fs";
import { Writable } from "node:stream";
import { Suspense, createElement as h } from "react";
import { renderToPipeableStream } from "react-dom/server";
import { NotArrived, lazyAgain } from "../src/lib/lazyAgain.jsx";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 240)}` : ""); } };
/** Drawn once everything waited for has settled. */
const drawn = (el) => new Promise((done, no) => {
  let out = "";
  const to = new Writable({ write(c, _e, n) { out += c; n(); }, final(n) { n(); done(out.replace(/&#x27;/g, "'")); } });
  const s = renderToPipeableStream(h(Suspense, { fallback: "waiting" }, el), { onAllReady: () => s.pipe(to), onError: no });
});
const quiet = async (f) => { const real = console.error, said = []; console.error = (...a) => said.push(a.join(" ")); try { return [await f(), said]; } finally { console.error = real; } };
const page = { default: ({ who }) => h("p", null, `page for ${who}`) };
/** Fails so many times, then arrives. */
const after = (n) => { const l = () => { l.asked++; return l.asked > n ? Promise.resolve(page) : Promise.reject(new Error("Failed to fetch")); }; l.asked = 0; return l; };

{
  const load = after(0), V = lazyAgain(load, { wait: 1 });
  ok("nothing is asked for until it is drawn", load.asked === 0);
  ok("a page that arrives is drawn, with what it was given", (await drawn(h(V, { who: "her" }))).includes("page for her"));
  ok("...and asked for once", load.asked === 1);
}
{
  const load = after(1), V = lazyAgain(load, { wait: 1 });
  const [out, said] = await quiet(() => drawn(h(V, { who: "him" })));
  ok("lost once, it is asked for again by itself, and nobody is told", out.includes("page for him") && load.asked === 2 && said.length === 0, out);
}
{
  const load = after(2), V = lazyAgain(load, { wait: 1 });
  const [out, said] = await quiet(() => drawn(h(V, { who: "her" })));
  ok("lost twice, a card stands in its place: nothing is thrown at the screen around it", out.includes("This didn't load.") && out.includes("Try again"), out);
  ok("...and says why once, in the log", said.length === 1 && said[0].includes("Failed to fetch"));
  ok("the first time, it does not offer to open the app again", !out.includes("Open the app again"));
}
ok("from the second time it does, since a release may have taken the old page's code away", (await drawn(h(NotArrived, { often: true, onAgain: () => {} }))).includes("Open the app again"));
{
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  ok("the pad and every page are asked for this way", /ScorerApp\s+= lazyAgain\(/.test(app) && /const view = .*lazyAgain\(/.test(app));
}
console.log(`\nLAZY AGAIN: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
