/**
 * Slice 31: the dock. On a phone, a person's homes in one floating bar that never changes (STITCH_FULL_MAP §3).
 *
 * The slots come from lib/dock.js, from the same reach the menu is folded from (design/roles.js navForRoles, then
 * design/homes.js collapseHomes). This holds every row of §3.3 to its slots and words, the five-slot personas of
 * Q1, SuperAdmin's phone dock, a role with no persona, a staff parent's longer menu, and the rule that the dock is
 * only ever the menu or narrower. Then the drawing (shell/Dock.jsx), signed out as the demonstration draws it, and
 * the sheet's floors: 56px tall, 44px slots, 12px words, the safe-area inset, the page padded by it.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/dock.test.mjs
 */
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ROLE_IDENTITY, ROLES, navForRoles } from "../src/design/roles.js";
import { HEADER, collapseHomes } from "../src/design/homes.js";
import { placesOf } from "../src/lib/homeNav.js";
import { DOCK_MAX, dockActive, dockKeys, dockLeftOut, dockSlots } from "../src/lib/dock.js";
import { T } from "../src/design/tokens.js";
import { Dock } from "../src/shell/Dock.jsx";
import { GLOBAL_CSS } from "../src/design/tokens.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** A persona's roles as the demonstration holds them: the role and those it always comes with. */
const held = (/** @type {string} */ r) => [r, ...(ROLE_IDENTITY[r]?.also ?? [])];
const words = (/** @type {string[]} */ roles) => dockSlots(navForRoles(roles)).map((s) => s.word).join(" · ");
const keys = (/** @type {string[]} */ roles) => dockKeys(navForRoles(roles)).join(" · ");

group("§3.3, row by row: the slots each persona's roles reach");
/** [the row, its roles (each a set, as held), the dock's words] */
const ROWS = [
  ["coach, assistant coach, team manager", ["coach", "assistantcoach", "teammanager"], "Today · Matches · Team · Logistics"],
  ["transport coordinator: no Team, which could hold nobody for him", ["transportcoordinator"], "Today · Matches · Logistics"],
  ["scorer, analyst, medical, media", ["scorer", "analyst", "medical", "media"], "Today · Matches · Team"],
  ["official, competition admin, scout: no Team, which could hold nobody for them", ["official", "competitionadmin", "scout"], "Today · Matches"],
  ["parent", ["guardian"], "Home · Matches · Notices · Family"],
  ["pupil", ["player"], "Home · Matches · Passport · Me"],
  ["spectator, signed in", ["spectator"], "Today · Matches"],
  ["platform admin", ["platformadmin"], "Today · Competitions · School · Platform"],
  ["groundkeeper", ["facilities"], "Today · Matches · Fields"],
  ["fitness", ["fitness"], "Today · Matches · Team · Fields"],
  ["driver", ["driver"], "Today · Logistics"],
  ["finance, sponsorship", ["finance", "sponsorship"], "Today · School"],
  ["union selector", ["unionselector"], "Today · Selection"],
  ["director of sport, office, sports admin, DSO (five; Q1)", ["directorofsport", "schooladmin", "sportsadmin", "dso"], "Today · Matches · Team · Logistics · School"],
  ["principal (five; Q1)", ["principal"], "Today · Matches · Team · Fields · School"],
];
for (const [row, roles, want] of ROWS) {
  for (const r of roles) ok(`${row}: ${r} → ${want}`, words(held(r)) === want, words(held(r)));
}
ok("the parent's slots are her bar's own keys", keys(["guardian"]) === "children · fixtures · notices · family");
ok("the pupil's slots are his bar's own keys", keys(["player", "selfaccess"]) === "myhome · mymatches · passport · me");
ok("a pupil who is captain: captaincy is an honour, not a role, so his dock is the pupil's", words(["player", "selfaccess"]) === "Home · Matches · Passport · Me");
ok("a pupil who scores keeps the pupil's four (Q2, decided 13 Nov)", words(["player", "selfaccess", "scorer"]) === "Home · Matches · Passport · Me");
ok("a parent who scores keeps the parent's four", words(["guardian", "scorer"]) === "Home · Matches · Notices · Family");
ok("the director's five are keyed as the menu's (nav-<key> and mnav-<key> agree)", keys(["directorofsport"]) === "dashboard · matches · squad · logistics · staff");
ok("the principal's fourth is Fields, keyed fields", keys(["principal"]) === "dashboard · matches · squad · fields · staff");
ok("the union selector's second is Selection, keyed selection (§1.2: named by its one section)", keys(["unionselector"]) === "dashboard · selection");

group("Q1: five slots, and never more");
for (const r of ["directorofsport", "schooladmin", "sportsadmin", "dso", "principal"]) ok(`${r} has five slots`, dockKeys(navForRoles(held(r))).length === 5);
ok("no role, alone or with its companions, has more than five", Object.keys(ROLES).every((r) => dockKeys(navForRoles(held(r))).length <= DOCK_MAX));
ok("...nor anyone holding any two roles", Object.keys(ROLES).every((a) => Object.keys(ROLES).every((b) => dockKeys(navForRoles([a, b])).length <= DOCK_MAX)));

group("SuperAdmin's phone dock (§3.3: the one change to §1.8, and only on a phone)");
ok("SuperAdmin reaches six homes on the menu", collapseHomes(navForRoles(["superadmin"])).length === 6);
ok("...and his dock is Today · Matches · School · Platform", words(["superadmin"]) === "Today · Matches · School · Platform", words(["superadmin"]));
ok("...Team and Logistics left to a match and the desk's sidebar", !/squad|logistics/.test(keys(["superadmin"])));

group("A role with no persona, and no home of its own");
ok("enquiry (§1.8: no home of its own) has what its menu holds, less the Rulebook", words(["enquiry"]) === "Today · Team", words(["enquiry"]));
ok("selfaccess alone (never alone in practice) likewise", words(["selfaccess"]) === "Today · Team", words(["selfaccess"]));
ok("an unknown role reaches only Today, everybody's: one home is no dock, and nothing is invented to fill it",
   eq(collapseHomes(navForRoles(["nobody"])), ["dashboard", "rulebook"]) && dockSlots(navForRoles(["nobody"])).length === 0 && dockSlots([]).length === 0);

group("A staff parent: a menu longer than five");
ok("a coach who is a parent: his four, and her Home; Family is reached from Home", words(["coach", "guardian"]) === "Today · Matches · Team · Logistics · Home", words(["coach", "guardian"]));
ok("a director who is a parent: Logistics leaves next, reached from a match's Transport chip", words(["directorofsport", "guardian"]) === "Today · Matches · Team · School · Home", words(["directorofsport", "guardian"]));
ok("a SuperAdmin who is a parent: his four, and Home", words(["superadmin", "guardian"]) === "Today · Matches · School · Platform · Home", words(["superadmin", "guardian"]));

group("The dock is the menu or narrower, in the menu's order");
const pairs = Object.keys(ROLES).flatMap((a) => [held(a), ...Object.keys(ROLES).map((b) => [a, b])]);
ok("every slot is a key the menu holds, for every role and every pair", pairs.every((set) => dockKeys(navForRoles(set)).every((k) => collapseHomes(navForRoles(set)).includes(k))));
ok("...in the menu's order", pairs.every((set) => { const m = collapseHomes(navForRoles(set)); const d = dockKeys(navForRoles(set)); return d.every((k, i) => i === 0 || m.indexOf(k) > m.indexOf(d[i - 1])); }));
ok("the Rulebook is never a slot", pairs.every((set) => !dockKeys(navForRoles(set)).includes("rulebook")));
ok("nor the header's three (the bell, Raise a concern, the name's Settings)", pairs.every((set) => !dockKeys(navForRoles(set)).some((k) => ["notifications", "safeguarding", "settings"].includes(k))));
ok("every slot has a word of its own and an icon", pairs.every((set) => dockSlots(navForRoles(set)).every((s) => s.word && s.word !== s.key && s.icon)));
ok("the slots never change with the page: dockKeys takes no page", dockKeys.length === 1);

group("The lit slot");
const coach = dockKeys(navForRoles(["coach"]));
ok("on Today, Today", dockActive("dashboard", coach) === "dashboard");
ok("on a section of Team (Training), Team", dockActive("training", coach) === "squad");
ok("on Competitions, under Matches, Matches", dockActive("competitions", coach) === "matches");
ok("on Fields, under Logistics, Logistics", dockActive("fields", coach) === "logistics");
ok("on the header's pages, none", dockActive("settings", coach) === null && dockActive("notifications", coach) === null);
ok("a SuperAdmin on Team: none, rather than a slot that is not where he is", dockActive("squad", dockKeys(navForRoles(["superadmin"]))) === null);

group("What the dock leaves out is in the header's Menu on a phone, which lists every home (nothing the More drawer offered is lost)");
const out = (/** @type {string[]} */ roles) => dockLeftOut(navForRoles(roles)).join(" · ");
ok("a staff parent (Sarah): Logistics and Family", out(["directorofsport", "guardian"]) === "logistics · family", out(["directorofsport", "guardian"]));
ok("a coach who is a parent: Family", out(["coach", "guardian"]) === "family");
ok("SuperAdmin: Team and Logistics", out(["superadmin"]) === "squad · logistics");
ok("a driver, finance, a union selector, the platform's admin: the Rulebook", ["driver", "finance", "unionselector", "platformadmin"].every((r) => out(held(r)) === "rulebook"));
ok("a coach, a parent, a pupil, a director: nothing", ["coach", "guardian", "player", "directorofsport"].every((r) => out(held(r)) === ""));
ok("for every role and pair, the dock and what it leaves out together are the whole menu, once each",
   pairs.every((set) => { const m = collapseHomes(navForRoles(set)); const both = [...dockKeys(navForRoles(set)), ...dockLeftOut(navForRoles(set))];
     return m.length === 0 || (both.length === m.length && m.every((k) => both.includes(k))) || dockKeys(navForRoles(set)).length === 0; }));
const sheetSrc = readFileSync(new URL("../src/shell/HeaderMenu.jsx", import.meta.url), "utf8");
const places = (/** @type {string[]} */ roles) => placesOf(navForRoles(roles));
ok("the Menu lists each as nav-<key>", /usePlaces\(role\)/.test(sheetSrc) && /data-testid=\{`nav-\$\{p\.key\}`\}/.test(sheetSrc));
ok("for every role and pair, the Menu's homes are the whole menu, in its order", pairs.every((set) => places(set).map((p) => p.key).join() === collapseHomes(navForRoles(set)).join()));
const beneath = (/** @type {string[]} */ roles, /** @type {string} */ k) => places(roles).find((p) => p.key === k)?.under.map((u) => u.word).join(" · ");
ok("beneath Matches: Calendar, Officials, Competitions with its Leagues, and the Rulebook", beneath(["superadmin"], "matches") === "Calendar · Officials · Competitions · Leagues · Rulebook", beneath(["superadmin"], "matches"));
ok("beneath Logistics: its three parts and the fields", beneath(["superadmin"], "logistics") === "Transport · Equipment · Grounds · Fields & pitch profiles", beneath(["superadmin"], "logistics"));
ok("for every role and pair, each place beneath a home is one the person reaches, and every place he reaches is in the Menu or the header",
   pairs.every((set) => { const reach = navForRoles(set), all = places(set), to = all.flatMap((p) => [p.key, ...p.under.map((u) => u.to)]);
     return to.every((k) => reach.includes(k)) && reach.every((k) => HEADER.includes(k) || to.includes(k)); }),
   pairs.map((set) => { const reach = navForRoles(set), to = places(set).flatMap((p) => [p.key, ...p.under.map((u) => u.to)]); return `${set}: ${reach.filter((k) => !HEADER.includes(k) && !to.includes(k))} ${to.filter((k) => !reach.includes(k))}`; }).find((x) => !/: $/.test(x)) ?? "");

group("Who gets a dock");
const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
ok("everyone in the shell on a phone, the demonstration's spectator too (no role test)", /const dock = isMobile;/.test(app));
ok("the pad returns its own full screen before the shell is drawn, so it never has a dock",
   app.indexOf("return padView({ asRole: role })") > 0 && app.indexOf("return padView({ asRole: role })") < app.indexOf("<Dock "));
ok("the shell marks itself when there is a dock, which pads the page", /data-dock=\{dock \? "true" : undefined\}/.test(app));

group("The drawing (shell/Dock.jsx), signed out as the demonstration draws it");
const draw = (/** @type {string} */ role, active = "dashboard", invites = 0) => renderToStaticMarkup(h(Dock, { role, active, onNav: () => {}, invites }));
const ids = (/** @type {string} */ html) => (html.match(/data-testid="mnav-[a-z]+"/g) ?? []).map((m) => m.slice(18, -1));
const c = draw("coach");
ok("the coach: one nav named Main, test id mnav", /<nav aria-label="Main" class="os-dock" data-testid="mnav"/.test(c), c.slice(0, 200));
ok("...four slots, Today · Matches · Team · Logistics", ids(c).join() === "dashboard,matches,squad,logistics", ids(c).join());
ok("...each a button named by its word", ["Today", "Matches", "Team", "Logistics"].every((w) => c.includes(`aria-label="${w}"`) && c.includes(`>${w}</span>`)));
ok("...Today lit, with aria-current", /data-testid="mnav-dashboard" aria-current="page"/.test(c) && (c.match(/aria-current="page"/g) ?? []).length === 1);
const marks = (/** @type {string} */ html) => html.match(/<span class="os-dock-mark"[^>]*>/g) ?? [];
ok("...one bar for the whole dock, on the lit slot", marks(c).length === 1 && marks(c)[0].includes('data-slot="dashboard"'), marks(c).join());
ok("...and on the slot lit, whichever it is", marks(draw("guardian", "notices")).length === 1 && marks(draw("guardian", "notices"))[0].includes('data-slot="notices"'));
ok("...none where no slot is lit", marks(draw("coach", "settings")).length === 0);
ok("...and none animates on first draw: no slide is asked for and no place is written in", !/data-slides|style=/.test(marks(c)[0] ?? "style="));
ok("...its icon in the primary ink, never the role's colour (which fails contrast in Daylight)", c.includes(`class="os-dock-icon" aria-hidden="true" style="color:${T.content.primary}"`));
ok("...and no More", !c.includes("mnav-more") && !c.includes("drawer"));
ok("the director: five slots", ids(draw("directorofsport")).join() === "dashboard,matches,squad,logistics,staff");
ok("the parent: her four", ids(draw("guardian", "children")).join() === "children,fixtures,notices,family");
ok("the pupil: his four", ids(draw("player", "myhome")).join() === "myhome,mymatches,passport,me");
ok("SuperAdmin: four", ids(draw("superadmin")).join() === "dashboard,matches,staff,platform");
ok("an unknown role: nothing drawn", draw("nobody") === "");
const inv = draw("coach", "matches", 3);
ok("League invitations wait on Matches for a reader with no Competitions entry, said in the name",
   /data-testid="mnav-matches" aria-current="page" aria-label="Matches, 3 league invitations waiting"/.test(inv) && inv.includes('data-testid="mnav-invites-badge"'), inv.match(/data-testid="mnav-matches"[^>]*>/)?.[0]);
ok("...and on Competitions for the platform's admin", /data-testid="mnav-competitions"[^>]*aria-label="Competitions, 2 league/.test(draw("platformadmin", "dashboard", 2)));

group("The sheet's floors (design/tokens.js)");
const rule = (/** @type {string} */ sel) => GLOBAL_CSS.match(new RegExp(`(?:^|\\n|\\})${sel.replace(/[.[\]"=]/g, "\\$&")}\\{([^}]*)\\}`))?.[1] ?? "";
const dock = rule(".os-dock");
ok("56px tall, floating clear of the edges", /height:56px/.test(dock) && /left:8px;right:8px/.test(dock) && /position:fixed/.test(dock), dock);
ok("above the safe-area inset at the bottom", /bottom:calc\(8px \+ env\(safe-area-inset-bottom\)\)/.test(dock));
ok("hidden at a desk, where the sidebar stays; shown at the phone's width", /display:none/.test(dock) && /@media\(max-width:880px\)\{[^@]*\.os-dock\{display:flex\}/.test(GLOBAL_CSS));
const slot = rule(".os-dock-slot");
ok("every slot at least 44px wide and tall: 44px high, and never narrower than its 40px icon and 2px either side, nor its word",
   /min-width:max-content/.test(slot) && /padding:4px 2px 3px/.test(slot) && /min-width:40px/.test(rule(".os-dock-icon")) && /min-height:44px/.test(slot), slot);
ok("...inside a 56px dock with 4px padding: 46px of slot height", /padding:4px/.test(dock) && /box-sizing:border-box/.test(dock));
ok("the word is 12px", /font-size:12px/.test(rule(".os-dock-word")));
ok("the lit slot takes the lime wash and its edge", rule('.os-dock-slot[aria-current="page"]').includes(`background:${T.light.chosen};border-color:${T.light.chosenEdge}`));
ok("the bar's own rule does not move it: only a move from one slot to another does, by transform alone", !/transition/.test(rule(".os-dock-mark"))
   && rule(".os-dock-mark[data-slides]") === `transition:transform ${T.motion.control} ${T.motion.ease}`);
ok("...and under either reduced-motion switch it is simply there", /prefers-reduced-motion: reduce\)\{[\s\S]*?\.os-dock-mark\{transition:none!important\}/.test(GLOBAL_CSS)
   && GLOBAL_CSS.includes(":root[data-reduce-motion] .os-dock-mark{transition:none!important}"));
ok("the lit slot is marked by more than colour: a filled ground, a heavier word and the bar", /background:/.test(rule('.os-dock-slot[aria-current="page"]'))
   && /font-weight:600/.test(rule('.os-dock-slot[aria-current="page"] .os-dock-word')) && /font-weight:500/.test(rule(".os-dock-word")) && /height:3px/.test(rule(".os-dock-mark")));
ok("the page is padded by the dock where there is one", /\.os-shell\[data-dock\] \.os-main\{padding-bottom:calc\(88px \+ env\(safe-area-inset-bottom\)\)!important\}/.test(GLOBAL_CSS));
ok("...and at 200% zoom the slots wrap rather than run off, and the page leaves room", /\.os-dock\{flex-wrap:wrap;height:auto/.test(GLOBAL_CSS) && /\.os-shell\[data-dock\] \.os-main\{padding-bottom:calc\(172px/.test(GLOBAL_CSS));
ok("the slot's wash fades in, a transition that reduced motion cuts", /transition:background-color/.test(slot) && /@media \(prefers-reduced-motion: reduce\)\{\s*\*,\*::before,\*::after\{[^}]*transition-duration:1ms!important/.test(GLOBAL_CSS));
ok("the old bar and its drawer are gone", !/os-bottomnav|os-drawer/.test(GLOBAL_CSS));

console.log(`\nDOCK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
