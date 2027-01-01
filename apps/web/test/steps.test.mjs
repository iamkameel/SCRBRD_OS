/**
 * One history (Kameel, 31 Dec 2026; lib/steps.js), over a browser's own as it behaves: a push cuts off what lay ahead,
 * Back and go() answer a moment later, a reload keeps the entry and forgets the page. Every way back is one step; what
 * lies over a page closes first; and nothing of one person's is behind the next.
 * The screens: tools/smoke-browser-back.mjs.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/steps.test.mjs
 */
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);

// ── A browser's history ──
const target = new EventTarget();
/** @type {{ state: any, url: string }[]} */ let entries = [{ state: null, url: "/app" }];
let at = 0;
const g = /** @type {any} */ (globalThis);
const url = () => new URL(entries[at].url, "http://x");
const go = (n) => { const to = at + n; if (!n || to < 0 || to >= entries.length) return; setTimeout(() => { at = Math.min(to, entries.length - 1); target.dispatchEvent(new Event("popstate")); }, 1); };
const history = {
  get state() { return entries[at].state; }, get length() { return entries.length; },
  pushState(s, _t, u) { const to = u == null ? entries[at].url : new URL(u, url()).href.slice(8); entries = [...entries.slice(0, at + 1), { state: structuredClone(s), url: to }]; at++; },
  replaceState(s, _t, u) { entries[at] = { state: structuredClone(s), url: u == null ? entries[at].url : new URL(u, url()).href.slice(8) }; },
  go, back: () => go(-1), forward: () => go(1),
};
const kept = new Map();
g.history = history;
g.sessionStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
g.document = { getElementById: () => null, scrollingElement: { scrollTop: 0, scrollHeight: 4000, clientHeight: 800 }, addEventListener() {}, querySelectorAll: () => [] };
g.addEventListener = target.addEventListener.bind(target); g.removeEventListener = target.removeEventListener.bind(target);
g.requestAnimationFrame = (f) => setTimeout(f, 0);
g.window = { history, get location() { return url(); }, addEventListener: g.addEventListener, dispatchEvent: target.dispatchEvent.bind(target) };

const S = await import("../src/lib/steps.js");
const { navigate } = await import("../src/lib/route.js");
const { onForgetReads } = await import("../src/lib/api.js");
let forgot = 0; onForgetReads(() => { forgot++; });
/** Did what `f` does forget the shared reads (lib/api.js readShared)? */
const forgets = async (f) => { const was = forgot; await f(); return forgot > was; };
const rest = (ms = 25) => new Promise((r) => setTimeout(r, ms));
const back = async (f = history.back) => { f(); await rest(); };
const here = () => `${S.stepNow()?.page} ${entries[at].url}`;
/** A page loaded afresh in a tab, at an address. */
const tab = (u) => { S.forgetSteps(); entries = [{ state: null, url: "http-before" }, { state: null, url: u }].map((e, i) => (i ? e : { ...e, url: "/" })); at = 1; kept.clear(); };
const begin = (o = {}) => S.beginSteps({ who: "a", key: "a coach", first: "dashboard", page: "dashboard", ...o });

group("One step a move, and back in order");
{
  tab("/app"); begin();
  ok("the first screen: nowhere to go back to", S.backSays() === null && here() === "dashboard /app");
  S.stepTo("matches"); S.stepTo("calendar"); S.stepTo("squad"); S.stepTo("me"); S.stepTo("settings");
  ok("five pages, five entries", entries.length === 7 && S.stepNow().n === 5, entries.length);
  ok("a page's address is its own, and is left behind", entries.slice(1).map((e) => e.url).join() === "/app,/app/matches,/app,/app,/app/me,/app", entries.map((e) => e.url));
  ok("the button says the page behind", S.backSays() === "Back to My profile" || /^Back to \S/.test(S.backSays()), S.backSays());
  S.stepTo("settings");
  ok("the page he is on is no step", entries.length === 7);
  const seen = [];
  for (let i = 0; i < 5; i++) { await back(); seen.push(here()); }
  ok("back in order", seen.join() === "me /app/me,squad /app,calendar /app,matches /app/matches,dashboard /app", seen);
  ok("home: the button is gone, and what was before the app is untouched", S.backSays() === null && at === 1);
  await back(history.forward);
  ok("Forward is a step on again", here() === "matches /app/matches" && S.backSays() === "Back to Today");
  S.stepTo("news", "x");
  ok("a section is replaced on its own page, not a step", entries.length === 4 && (S.stepTo("news", "y"), entries.length === 4 && S.stepNow().section === "y"));
}

group("A match, its tabs, and its list");
{
  tab("/app"); begin(); S.stepTo("matches");
  navigate("/app/matches/m1"); navigate("/app/matches/m1/scorecard"); navigate("/app/matches/m1/commentary");
  ok("each tab is a step; between tabs the button is Back alone", S.stepNow().n === 4 && S.backSays() === "Back" && S.stepNow().up === 2 - 1, S.stepNow());
  await back();
  ok("a tab back", here() === "matches /app/matches/m1/scorecard");
  S.stepOut(() => ok("the list lies behind it", false)); await rest();
  ok("out of the match in one: the list it was opened from", here() === "matches /app/matches" && S.stepNow().n === 1 && S.backSays() === "Back to Today", here());
  navigate("/app/matches/m1"); S.stepTo("matches");
  ok("the menu's Matches from an open match is a step to the list", here() === "matches /app/matches" && S.stepNow().n === 3);
  await back(); ok("...and Back is the match", here() === "matches /app/matches/m1" && S.backSays() === "Back to Matches");
  S.stepTo("profiles", null, "/app/players/p1"); S.followAddress("/app/players/p2");
  ok("from one boy to the next the address follows in place", here() === "profiles /app/players/p2" && S.stepNow().n === 3);
  ok("the last other page, for a screen's own Back", S.cameFrom().from.key === "matches"); S.cameFrom().back(); await rest();
  ok("...goes there", here() === "matches /app/matches/m1");
}

group("Arriving by a link");
{
  tab("/app/matches/m1/scorecard"); begin({ arrive: { page: "matches", to: "/app/matches/m1/scorecard" } });
  ok("the match, with his first screen behind it", here() === "matches /app/matches/m1/scorecard" && S.backSays() === "Back to Today" && entries.length === 3, entries);
  ok("...and nobody came from anywhere", S.cameFrom().from === null);
  await back(); ok("Back is the first screen, in the app", here() === "dashboard /app" && at === 1);
  tab("/app/me"); begin({ arrive: { page: "me", to: "/app/me" } });
  await back(); ok("a page's own address too", here() === "dashboard /app");
  tab("/app/platform"); begin({ first: "platform", page: "platform", arrive: { page: "platform", to: "/app/platform" } });
  ok("a link to the first screen itself has nothing behind it", here() === "platform /app/platform" && S.backSays() === null && entries.length === 2);
}

group("The platform's home, and My profile, at their own addresses");
{
  tab("/app/platform"); begin({ arrive: { page: "platform", to: "/app/platform" } });
  ok("arriving on it opens it, for a reader who reaches it", here() === "platform /app/platform");
  tab("/app/platform"); begin();
  ok("...and one who does not is at his first screen, at /app", here() === "dashboard /app" && entries.length === 2, here());
  S.stepTo("platform"); ok("open, the address says so", here() === "platform /app/platform");
  S.stepTo("matches", null, "/app/matches/m1"); ok("...and it never writes over another page's own address", entries.slice(1).map((e) => e.url).join() === "/app,/app/platform,/app/matches/m1");
  S.stepTo("me"); ok("My profile's too", here() === "me /app/me");
  S.stepTo("squad"); ok("leaving it leaves the address", here() === "squad /app");
}

group("Every move of the page forgets the shared reads");
{
  tab("/app"); begin();
  ok("to another page", await forgets(() => S.stepTo("matches")));
  ok("Back", await forgets(() => back()));
  ok("Forward", await forgets(() => back(history.forward)));
  ok("sent elsewhere", await forgets(() => S.stepOver("news")));
  ok("the page he is on, tapped again", await forgets(() => S.stepTo("news")));
}

group("A refresh");
{
  tab("/app"); begin(); S.stepTo("calendar"); S.stepTo("matches"); navigate("/app/matches/m1");
  S.forgetSteps(); begin({ page: "matches", arrive: { page: "matches", to: "/app/matches/m1" }, resumed: true });
  ok("carried on where he was", here() === "matches /app/matches/m1" && S.stepNow().n === 3 && S.stepNow().up === 2);
  await back(); await back(); ok("with everything behind it", here() === "calendar /app");
  // Signed in again by hand, the same person: the address he was at, and all that was behind it.
  await back(history.forward); await back(history.forward);
  S.forgetSteps(); begin({ arrive: { page: "matches", to: "/app/matches/m1" } }); await rest();
  ok("signed in again: the match, and what was behind it", here() === "matches /app/matches/m1" && S.stepNow().n === 3 && at === 4, [here(), at]);
  await back(); await back();
  S.forgetSteps(); begin(); await rest();
  ok("signed in again to his first screen, from a page with no address: it is the first step", here() === "dashboard /app" && S.backSays() === null && at === 1, [here(), at]);
  S.stepTo("matches"); navigate("/app/matches/m1"); S.forgetSteps(); begin({ key: "a coach scorer", arrive: { page: "matches", to: "/app/matches/m1" } }); await rest();
  ok("...or with other roles than he had: home alone behind it", here() === "matches /app/matches/m1" && S.stepNow().n === 1 && at === 2, [here(), at]);
}

group("The next person");
{
  tab("/app"); begin(); S.stepTo("profiles", null, "/app/players/p1"); S.stepTo("matches"); navigate("/app/matches/m1");
  S.endSteps(); await rest();
  ok("signed out: the first entry, and an address that names nothing", at === 1 && entries[at].url === "/app" && entries[at].state === null && S.stepNow() === null, entries);
  await back(history.forward); ok("Forward names nothing either", entries[at].url === "/app" && entries[at].state === null, entries[at]);
  await back(history.forward); await back(history.back);
  begin({ who: "b", key: "b guardian", first: "children", page: "children" }); await rest();
  ok("the next one's first screen", S.stepNow().page === "children" && S.backSays() === null);
  S.stepTo("fixtures"); await back(); ok("her steps are hers", here() === "children /app");

  // His time ran out at an address, and somebody else signs in over it.
  tab("/app"); begin(); S.stepTo("matches"); navigate("/app/matches/m1");
  S.forgetSteps(); begin({ who: "b", key: "b guardian", first: "children", page: "children", arrive: { page: "matches", to: "/app/matches/m1" } }); await rest();
  ok("somebody else over his page: her own first screen, not his match", here() === "children /app" && at === 1, here());
  await back(history.forward); ok("...and his entry, reached by Forward, is the page she is on", here() === "children /app", here());

  // Another role shown.
  tab("/app"); begin(); S.stepTo("squad"); S.stepTo("training");
  S.forgetSteps(); begin({ key: "a guardian", first: "children", page: "children" }); await rest();
  ok("another role: nothing behind it", here() === "children /app" && S.backSays() === null && at === 1);
}

group("A page he may no longer open");
{
  tab("/app"); begin(); S.stepTo("training"); S.stepTo("matches");
  S.pagesOpen((k) => k !== "training"); await back();
  await rest(); ok("is stepped over", here() === "dashboard /app", here());
  S.pagesOpen(() => true);
  S.stepTo("training"); S.stepOver("dashboard"); await rest();
  ok("one switched off while he is on it gives way to the first screen behind it, not to a second one", here() === "dashboard /app" && S.stepNow().n === 0);
}

group("The pad's own entries");
{
  tab("/app"); begin(); S.stepTo("matches"); navigate("/app/matches/m1");
  // The pad puts on its own (scorer/backStep.js), and takes them off a moment after it closes.
  for (let n = 1; n <= 2; n++) history.pushState({ ...history.state, padBack: n }, "");
  await back(); ok("a Back among the pad's moves nothing under it", here() === "matches /app/matches/m1" && S.stepNow().n === 2);
  S.stepTo("matches", null, "/app/matches/m2"); history.go(-1); await rest();
  ok("a move made as it closes waits for that", here() === "matches /app/matches/m2" && S.stepNow().n === 3 && !entries.some((e, i) => i > at || (i <= at && e.state?.padBack)), entries);
  await back(); ok("...and Back is the page the pad was over", here() === "matches /app/matches/m1");
}

group("Nothing of a child in what is kept");
{
  tab("/app"); begin(); S.stepTo("profiles", null, "/app/players/aaaaaaaa-0000-0000-0000-000000000005");
  const said = JSON.stringify(history.state) + [...kept.values()].join();
  ok("the step and the tab's note name no boy: his id is in the address alone", !/aaaaaaaa/.test(said), said);
  ok("a pushed notice's id goes no further than its own page", (S.stepTo("notifications", null, "/app?notice=n1"), S.stepTo("squad"), entries[at].url === "/app"), entries[at].url);
}
console.log(`\nSTEPS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
