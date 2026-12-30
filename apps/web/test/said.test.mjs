/**
 * The turn (ui/said.jsx, LITTLE_DETAILS §2 set 3): only a change seen is a change, a first load is
 * still, and the line is one polite live region that is there before it has anything to say.
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Said, nextTurn } from "../src/ui/said.jsx";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ name, /** @type {any} */ cond, /** @type {any} */ got = "") => { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name}`, got); } };
const run = (/** @type {unknown} */ first, /** @type {unknown[]} */ ...then) => then.reduce(nextTurn, { shown: first ?? null, on: false, n: 0 });

ok("a number first counted is not a change", !run(null, 3).on && run(null, 3).n === 0);
ok("...nor a count lost and found again", !run(3, null, 4).on);
ok("the number changing while he watches turns", run(null, 3, 4).on && run(null, 3, 4).n === 1);
ok("...from none to one too", run(null, 0, 1).on);
ok("the same number again does not", run(null, 3, 3).n === 0);
ok("a line appearing where there was none turns", run("", "Saved").on);
ok("...and again after the next save", run("", "Saved", "", "Saved").n === 2);
ok("a line leaving does not", !run("", "Saved", "").on);
ok("Kept on this phone turns over to Sent", run("", "Kept on this phone.", "Sent.").n === 2);

const empty = renderToStaticMarkup(h(Said, { text: "", testid: "x" }));
ok("with nothing to say the region is there, unnamed and out of the flow", /role="status"/.test(empty) && !/data-testid/.test(empty) && /position:absolute/.test(empty), empty);
const drawn = renderToStaticMarkup(h(Said, { text: "Saved", testid: "x" }));
ok("drawn already saying it, it does not turn", /data-testid="x"/.test(drawn) && /Saved/.test(drawn) && !/os-board-flip/.test(drawn), drawn);
ok("the tick is not read out", /aria-hidden="true"/.test(drawn));
ok("no tick where none is asked", !/aria-hidden/.test(renderToStaticMarkup(h(Said, { text: "That didn't save.", mark: false }))));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
