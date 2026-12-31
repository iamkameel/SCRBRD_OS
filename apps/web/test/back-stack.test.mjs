/**
 * Back, named for where the person came from (DESIGN_DIRECTION §2.1; redesign
 * slice 12b, lib/backStack.js): the arithmetic of a step, the name each
 * Back shows, a direct link naming the fixed parent, the Match Centre's
 * address round trip, and nothing of a child kept. Plus the pad's key
 * (scorer/pad.jsx ExitKey) and its result screen's "Back to …", drawn.
 * The steps themselves, over a browser's history: steps.test.mjs.
 *
 * The browser walks show the same on screen: smoke-browser-back.mjs
 * (every page, by the phone and the button), -matchcentre (Today and Matches into one match, a direct link, the pad), -pupil and
 * -read (a notice's fixture), -live-from-pad (the pad's bar), -homes (Today's
 * headline).
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/back-stack.test.mjs
 */
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BackContext, backWord, cameInto, backTo, firstStep, isDeep, nextStep, openedInside, otherStep, pageName, useCameFrom,
} from "../src/lib/backStack.js";
import { NAV_META } from "../src/design/roles.js";
import { appPath, parseAppPath } from "../src/lib/matchTabs.js";
import { ExitKey } from "../src/scorer/pad.jsx";
import { FinishGate } from "../src/scorer/finishMatch.jsx";
import { GLOBAL_CSS } from "../src/design/tokens.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);

/** A run of moves from the first screen: each a page, or a page and what is on it. */
const go = (page, o = {}) => ({ page, ...o });
const run = (page, ...moves) => moves.reduce((s, m) => nextStep(s, m), firstStep(page, "s"));
/** What a screen's Back says and does, given what App would hand it. */
const cameOf = (s, moved = []) => ({ from: s.from ? { key: s.from[0], name: pageName(s.from[0]) } : null, back: () => moved.push("back") });

group("One step after another");
{
  const fresh = firstStep();
  ok("a fresh load: Today, with nothing behind it", fresh.page === "dashboard" && fresh.n === 0 && fresh.i === 0 && fresh.from === null && fresh.by === null && fresh.section === null);
  const s = run("dashboard", go("matches"));
  ok("Today, then Matches: one behind it, and it is Today", s.page === "matches" && s.n === 1 && s.i === 1 && s.by === "dashboard" && s.from.join() === "dashboard,0");
  const three = run("children", go("notices"), go("fixtures"));
  ok("a parent's Home, Notices, then Matches: two behind, Notices the nearer", three.n === 2 && three.by === "notices" && three.from.join() === "notices,1");
  const loop = run("dashboard", go("matches"), go("calendar"), go("matches"));
  ok("a page opened twice is two steps: each Back is one move he made", loop.n === 3 && loop.by === "calendar");
  const sec = run("dashboard", go("logistics", { section: "grounds" }));
  ok("a section a link named goes with its page", sec.section === "grounds" && nextStep(sec, go("logistics")).section === null);
  ok("...one that is not a word does not", nextStep(sec, { page: "squad", section: /** @type {any} */ ({ child: "R Pillay" }) }).section === null);
}

group("A thing open on its page, and its list");
{
  const list = run("dashboard", go("matches"));
  const match = nextStep(list, go("matches", { deep: true }));
  ok("a match from the list: Back is the list, by name", match.by === "matches" && match.up === 1 && match.from.join() === "dashboard,0");
  const tab = nextStep(nextStep(match, go("matches", { deep: true })), go("matches", { deep: true }));
  ok("two tabs on: the step behind is a tab, which has no name; the list is where it was", tab.by === null && tab.up === 1 && tab.n === 4 && tab.from.join() === "dashboard,0");
  const link = { ...run("dashboard", go("matches", { deep: true })), from: null };
  ok("a match arrived at has no list behind it", link.up === null && nextStep(link, go("matches", { deep: true })).up === null);
  const lying = nextStep({ ...list, i: 3, d: 2 }, go("matches", { deep: true }), 3);
  ok("what lay over the list is not the list: the way back is the page itself", lying.up === 1 && lying.i === 3 && lying.d === 0);
  ok("which addresses are one thing's", ["/app/matches/x", "/app/players/x", "/app/teams/x.U15A", "/app/grounds/x", "/app#read-x"].every(isDeep) && !["/app", "/app/matches", "/app/me", "/app/platform", "/app?notice=x"].some(isDeep));
}

group("The name shown: the menu's own word");
{
  ok("Today is Today, Matches is Matches, a parent's and a pupil's Home is Home", pageName("dashboard") === "Today" && pageName("matches") === "Matches"
     && pageName("children") === "Home" && pageName("myhome") === "Home" && pageName("fixtures") === "Matches" && pageName("notices") === "Notices");
  ok("every name is the menu's label (design/roles.js NAV_META)", Object.entries(NAV_META).every(([k, m]) => pageName(k) === m.label));
  ok("a key the menu has no word for has no name", pageName("nowhere") === null && pageName(null) === null && pageName("constructor") === null);
  const fromToday = run("dashboard", go("matches", { deep: true }));
  const moved = [];
  const b = backTo({ here: "matches", arrived: true, came: cameOf(fromToday, moved), close: () => moved.push("close") });
  ok("Today, then a match Today opened: Back reads Today", b.name === "Today" && b.away === true);
  b.go();
  ok("...and goes back to Today, not to the list", moved.join() === "back");
  const fromList = run("dashboard", go("matches"));
  const m2 = [];
  const b2 = backTo({ here: "matches", arrived: false, came: cameOf(fromList, m2), close: () => m2.push("close") });
  ok("Matches, then the same match from its list: Back reads Matches", b2.name === "Matches" && b2.away === false);
  b2.go();
  ok("...and closes to the list", m2.join() === "close");
  const notice = run("children", go("notices"), go("fixtures"));
  ok("a parent's notice, then its fixture: Back reads Notices", backTo({ here: "fixtures", arrived: true, came: cameOf(notice), close: () => {} }).name === "Notices");
  ok("...a fixture from her Home's card names Home", backTo({ here: "children", close: () => {} }).name === "Home");
  ok("the header's button: Back to the page's word, or Back alone", backWord("Matches") === "Back to Matches" && backWord(null) === "Back" && backWord(pageName("nowhere")) === "Back");
  ok("a key with no word still says Back, never nothing", backTo({ here: "nowhere", close: () => {} }).name === "Back");
}

group("A direct link names the fixed parent");
{
  // A link to /app/matches/:id signed in: his first screen is laid under it (lib/steps.js), and nobody came from there.
  const link = { ...run("dashboard", go("matches", { deep: true })), from: null };
  const moved = [];
  const b = backTo({ here: "matches", arrived: true, came: cameOf(link, moved), close: () => moved.push("close") });
  ok("...its fixture's Back reads Matches, the fixed parent", b.name === "Matches" && b.away === false);
  b.go();
  ok("...and closes to the list, as it always did", moved.join() === "close");
  ok("a news post's link names the Newsfeed", backTo({ here: "news", arrived: true, came: { from: null, back: null }, close: () => {} }).name === "Newsfeed");
  const off = otherStep(run("dashboard", go("calendar"), go("news")), { page: "dashboard" });
  ok("a page sent home (switched off) is home in its place: no step, and no way back named for it", off.page === "dashboard" && off.n === 2 && off.from.join() === "calendar,1");
  ok("...nor Back named for the page he is then on", otherStep(run("dashboard", go("news")), { page: "dashboard" }).from === null);
}

group("The Match Centre's address round trip still works");
{
  const id = "77777777-0000-0000-0000-000000000042";
  for (const tab of [null, "scorecard", "commentary", "coach"]) {
    const back = parseAppPath(appPath(id, tab));
    ok(`${tab ?? "the bare address"}: the address reads back to the fixture`, back?.matchId === id && (tab === null || back.tab === tab), back);
  }
  openedInside("matches", null);
  ok("a fixture its address names on mounting, with no note: arrived at", cameInto("matches", parseAppPath(appPath(id, "scorecard"))?.matchId));
  openedInside("matches", id);
  ok("...one the list opened, found again by its address once the pad closes over it: opened here", !cameInto("matches", parseAppPath(appPath(id, "scorecard"))?.matchId));
  ok("...another fixture's address: arrived at", cameInto("matches", "77777777-0000-0000-0000-000000000043"));
  ok("...a note from another page (Today's card, a notice) is an arrival whatever the list opened", cameInto("matches", id, { door: true }));
  ok("...the list itself (no fixture) is no arrival", !cameInto("matches", null));
  openedInside("matches", null);
  ok("...and closing it forgets it", cameInto("matches", id));
  ok("a step reads no address and writes none: plain values", typeof globalThis.window === "undefined"
     && JSON.stringify(run("dashboard", go("matches"))) === JSON.stringify(run("dashboard", go("matches"))));
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  ok("App opens a fixture's address for Watch the score and the search, as a step", /setPage\("matches", null, `\/app\/matches\/\$\{encodeURIComponent\(id\)\}`\)/.test(app)
     && /setPage\("matches", null, "\/app\/matches\/" \+ encodeURIComponent\(id\)\)/.test(app));
  // One history: nothing else in the signed-in app puts a page on it, or listens for the browser's own Back.
  const { execSync } = await import("node:child_process");
  const src = new URL("../src/", import.meta.url).pathname;
  const uses = (/** @type {string} */ re) => execSync(`grep -rlE '${re}' ${src} --include=*.js --include=*.jsx || true`).toString().split("\n").filter(Boolean).map((f) => f.slice(src.length)).filter((f) => !/^(public|home|demo)\//.test(f)).sort().join();
  ok("only the steps, the addresses' navigate() and the pad put an entry on the history", uses("history\\.pushState\\(") === "lib/route.js,lib/steps.js,scorer/backStep.js", uses("history\\.pushState\\("));
  ok("...and only the steps move it, the pad's own and two ways back inside a match aside", uses("history\\.(back|go)\\(") === "lib/steps.js,scorer/backStep.js,views/matchcentre/MatchView.jsx", uses("history\\.(back|go)\\("));
  ok("...and only the Match Centre, for its own list and tabs, writes an address of its own", uses("[^.a-zA-Z]navigate\\(") === "lib/firebase.js,lib/route.js,views/MatchCentreView.jsx", uses("[^.a-zA-Z]navigate\\("));
  ok("App listens for no Back of its own but whether a fixture's page is open", (app.match(/addEventListener\("popstate"/g) ?? []).length === 1 && /onAddress = /.test(app));
  const news = readFileSync(new URL("../src/views/NewsView.jsx", import.meta.url), "utf8");
  ok("NewsView opens and closes a post by the same steps", /stepTo\("news", null, `#read-\$\{id\}`\)/.test(news) && /const closePost = \(\) => stepOut\(\(\) => stepTo\("news"\)\)/.test(news));
}

group("Nothing of a child is kept");
{
  const s0 = run("profiles", go("matches"));
  ok("a step is a page's key, a section's word and counting, and nothing else", Object.keys(s0).sort().join() === "by,d,deep,from,i,n,page,s,section,up", Object.keys(s0));
  const handed = /** @type {any} */ ({ page: "matches", section: null, child: "R Pillay", name: "R Pillay", player: "aaaaaaaa-0000-0000-0000-000000000001" });
  ok("a move that carries a boy's name or id stores neither", JSON.stringify(run("profiles", handed)) === JSON.stringify(s0) && JSON.stringify(otherStep(s0, handed)) === JSON.stringify({ ...s0, up: null }));
  const names = new Set(Object.values(NAV_META).map((m) => m.label));
  let far = firstStep();
  for (const k of Object.keys(NAV_META)) { far = nextStep(far, go(k)); if (!names.has(pageName(far.page))) names.add(null); }
  ok("every name Back ever says is one of the menu's words", !names.has(null) && names.has(pageName(far.by)));
  const src = readFileSync(new URL("../src/lib/backStack.js", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  ok("the module keeps nothing on the device: no storage, no IndexedDB, no cookie, no history state",
     !/localStorage|sessionStorage|indexedDB|document\.cookie|history\.(push|replace)State|saveSession/.test(src));
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  const save = app.slice(app.indexOf("saveSession({"), app.indexOf("}, [appState, role, userName, page"));
  ok("...and the shell's saved session carries the page, never the steps behind it", save.length > 0 && !/step|trail|here\b/i.test(save), save.slice(0, 120));
  const inside = readFileSync(new URL("../src/lib/backStack.js", import.meta.url), "utf8");
  ok("what a page opened inside itself is an id in memory, by page key", /const inside = new Map\(\)/.test(inside) && /inside\.set\(page, String\(id\)\)/.test(inside));
}

group("The screens read it: the context");
{
  function Reads() { const c = useCameFrom(); return h("span", { "data-from": c.from?.name ?? "none" }, c.back ? "can go back" : "no way back"); }
  const bare = renderToStaticMarkup(h(Reads));
  ok("with no shell around it: nowhere, and no way back", /data-from="none"/.test(bare) && /no way back/.test(bare));
  const s = run("dashboard", go("matches"));
  const inShell = renderToStaticMarkup(h(BackContext.Provider, { value: cameOf(s) }, h(Reads)));
  ok("under the shell: Today, and the way back", /data-from="Today"/.test(inShell) && /can go back/.test(inShell));
}

group("The pad's bar: Back, named for where he came from");
{
  const bar = renderToStaticMarkup(h(ExitKey, { onExit: () => {}, inBar: true, to: "Today" }));
  ok("in the bar: ‹ Today, the glyph hidden from a screen reader", /<span aria-hidden="true" class="os-exit-glyph"[^>]*>‹<\/span>Today<\/button>/.test(bar), bar);
  ok("...its accessible name starts with the words it shows", /aria-label="Today: leave the scorer"/.test(bar));
  ok("...44 tall, at least 44 wide, on one line, its words at 15px", /min-width:44px/.test(bar) && /height:44px/.test(bar) && /white-space:nowrap/.test(bar) && /font-size:15px/.test(bar));
  ok("...the test id the walks know it by", /data-testid="exit-scorer"/.test(bar) && /class="os-exit-scorer pressBtn"/.test(bar));
  const m = renderToStaticMarkup(h(ExitKey, { onExit: () => {}, inBar: true, to: "Matches" }));
  ok("from the Match Centre: ‹ Matches", />‹<\/span>Matches<\/button>/.test(m) && /aria-label="Matches: leave the scorer"/.test(m));
  const none = renderToStaticMarkup(h(ExitKey, { onExit: () => {}, inBar: true }));
  ok("with no name handed it: Back, never a bare glyph", />‹<\/span>Back<\/button>/.test(none) && /aria-label="Back: leave the scorer"/.test(none));
  const floating = renderToStaticMarkup(h(ExitKey, { onExit: () => {}, to: "Today" }));
  ok("floating on the setup and result screens: the same words", />‹<\/span>Today<\/button>/.test(floating) && !/SCRBRD OS/.test(floating));
  ok("no way out, no key", renderToStaticMarkup(h(ExitKey, { onExit: null, to: "Today" })) === "");
  ok("where the bar is narrow the glyph goes and the word stays", /@media\(max-width:359px\)\{\.os-exit-scorer \.os-exit-glyph\{display:none\}\}/.test(GLOBAL_CSS)
     && !/\.os-exit-scorer\{[^}]*display:none/.test(GLOBAL_CSS));
  const done = renderToStaticMarkup(h(FinishGate, { offer: "done", onBack: () => {}, backTo: "Matches", balls: 6 }));
  ok("the result screen's one primary names it too: Back to Matches", /data-testid="pad-done-back"[^>]*>Back to Matches<\/button>|>Back to Matches</.test(done), done.slice(0, 300));
  const today = renderToStaticMarkup(h(FinishGate, { offer: "done", onBack: () => {}, balls: 6 }));
  ok("...and Back to Today where nothing named it", />Back to Today</.test(today));
}

console.log(`\nBACK STACK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
