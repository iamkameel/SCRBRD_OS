/**
 * PLATFORM_CONTROLS §7, slice 5: the platform's home. Its sections in §7's
 * order, each under the destination its panel was drawn for; the three not
 * built yet as one honest grey line each; the health and summary words; the
 * landing rule (the two platform roles land here, nobody else does); the
 * address; the pitch deck under it and its three.js stage kept out of the
 * home's chunk; the floors; and no child's name in what it draws.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/platform-home.test.mjs
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { ROLES as POLICY_ROLES, roleGrants } from "@scrbrd/policy/roles";
import { NAV_CAPABILITY, NAV_META, ROLES, navForRoles, personaFor, ROLE_IDENTITY } from "../src/design/roles.js";
import { HOMES, collapseHomes, homeParts, landingFor } from "../src/design/homes.js";
import {
  PLATFORM_SECTIONS, PLATFORM_PATH, dlsWords, featuresWords, healthRows, liveSessions, platformSections,
  roadmapWords, schoolsWords, supportWho,
} from "../src/lib/platformHome.js";
import { STATUS_LABEL, UPGRADES } from "../src/data/roadmap.js";
import { PLAYERS } from "../src/data/mock.js";
import { PlatformHome } from "../src/views/PlatformHome.jsx";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(typeof d === "string" ? d : JSON.stringify(d)).slice(0, 300)}`); } };
const group = (t) => console.log("\n" + t);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

group("§7's order, top to bottom, with the platform's standing work after it");
{
  ok("Frozen now, Clocks running, Health, Support sessions live, Schools, Features, Control log, then requests, DLS, what's built",
     eq(PLATFORM_SECTIONS.map((s) => s.title), ["Frozen now", "Clocks running", "Health", "Support sessions live", "Schools", "Features",
       "Control log", "School requests", "DLS table", "What's built"]));
  ok("headings are sentence case", PLATFORM_SECTIONS.every((s) => s.title[0] === s.title[0].toUpperCase() && s.title.slice(1) === s.title.slice(1).toLowerCase() || /DLS/.test(s.title)));
  ok("every section is drawn under a destination with a capability", PLATFORM_SECTIONS.every((s) => typeof NAV_CAPABILITY[s.from] === "string"));
}

group("Not built yet: one grey line each, saying so, never that all is well");
{
  const later = PLATFORM_SECTIONS.filter((s) => s.later);
  ok("exactly Frozen now, Clocks running and the Control log", eq(later.map((s) => s.key), ["frozen", "clocks", "log"]));
  ok("each line says the instrument comes with a later release", later.every((s) => /comes? with a later release\./.test(s.later)));
  ok("the freeze's line in §5's voice", PLATFORM_SECTIONS[0].later === "Nothing is frozen. Freezing comes with a later release.");
  ok("no line claims a clock is clear or a log is empty", !later.some((s) => /nothing (is )?(due|running|logged)|all clear|no problems/i.test(s.later)));
}

group("Who sees which section: the menu's own reach, never wider");
{
  const reach = (r) => ROLES[r].nav;
  ok("superadmin and platformadmin see all ten", platformSections(reach("superadmin")).length === 10 && platformSections(reach("platformadmin")).length === 10);
  const staff = POLICY_ROLES.filter((r) => personaFor([r, ...(ROLE_IDENTITY[r]?.also ?? [])]) === null);
  ok("no other role sees any section", staff.filter((r) => platformSections(reach(r)).length > 0).join() === "superadmin,platformadmin",
     staff.filter((r) => platformSections(reach(r)).length > 0).join());
  ok("each section only under its destination's capability", POLICY_ROLES.every((r) => platformSections(reach(r)).every((s) => roleGrants(r, NAV_CAPABILITY[s.from]))));
  ok("a reach without support access loses only that section", eq(platformSections(["platform", "requests", "dls", "roadmap"]).map((s) => s.key),
     ["frozen", "clocks", "health", "schools", "features", "log", "requests", "dls", "roadmap"]));
}

group("The home in the menu: keyed on platform, Overview first, the deck last");
{
  ok("the Platform home is keyed on its own destination", HOMES.platform.key === "platform" && NAV_META.platform.label === "Platform" && NAV_CAPABILITY.platform === "platform.tenant.manage");
  ok("Overview leads and the Pitch deck is last", HOMES.platform.sections[0].key === "platform" && HOMES.platform.sections[0].label === "Overview" && HOMES.platform.sections.at(-1).key === "pitchdeck");
  ok("the superadmin's menu carries Platform once, and no Pitch deck entry of its own", collapseHomes(ROLES.superadmin.nav).filter((k) => k === "platform").length === 1
     && !collapseHomes(ROLES.superadmin.nav).includes("pitchdeck"));
  ok("...the deck is still reachable, as a section of the home", homeParts("platform", ROLES.superadmin.nav).sections.some((s) => s.key === "pitchdeck"));
}

group("Where they land");
{
  ok("a superadmin lands on the platform's home", landingFor(navForRoles(["superadmin"])) === "platform");
  ok("so does a platform admin", landingFor(navForRoles(["platformadmin"])) === "platform");
  ok("a coach, the office and a principal still land on Today", ["coach", "schooladmin", "principal", "directorofsport"].every((r) => landingFor(navForRoles([r])) === "dashboard"));
  ok("a parent still lands on her own Home", landingFor(navForRoles(["guardian"])) === "children");
  ok("an empty menu lands on Today", landingFor([]) === "dashboard");
  ok("it widens nothing: what it returns is in the menu, or Today", POLICY_ROLES.every((r) => { const m = navForRoles([r]); const l = landingFor(m); return m.includes(l) || l === "dashboard"; }));
  const app = src("App.jsx");
  ok("App's sign-in lands by the rule", /replacePage\(landingFor\(menu\)\)/.test(app));
  ok("App's home for a role whose menu holds Platform is Platform", /includes\("platform"\) \? "platform" : "dashboard"/.test(app));
}

group("The address: /app/platform, as /app/matches is the Match Centre's");
{
  const app = src("App.jsx");
  ok("the path", PLATFORM_PATH === "/app/platform");
  ok("arriving on it opens the home for a reader who reaches it, else /app", /onPlatformAddress\(\)\) reaches\("platform"\) \? \(arrive \? replacePage : setPage\)\("platform"\) : toApp\(\)/.test(app));
  ok("open, the address says so; it never writes over another page's own address", /page === "platform" && window\.location\.pathname === "\/app"\) window\.history\.replaceState/.test(app));
  ok("leaving the home leaves the address", /page !== "platform" && onPlatformAddress\(\)\) toApp\(\)/.test(app));
}

group("The pitch deck stays lazy, and out of the home's chunk");
{
  const app = src("App.jsx");
  const home = src("views/PlatformHome.jsx");
  ok("the home is its own lazy chunk", /const PlatformHome\s+= view\(\(\) => import\("\.\/views\/PlatformHome\.jsx"\)/.test(app));
  ok("the deck is still lazy", /const PitchDeckView\s+= view\(\(\) => import\("\.\/views\/PitchDeckView\.jsx"\)/.test(app));
  ok("the home imports nothing of the deck or of three.js", !/PitchDeck|pitchdeck\/|three/.test(home.split("\n").filter((l) => /^import /.test(l)).join("\n")));
  ok("the words module imports nothing", !/^import /m.test(src("lib/platformHome.js")));
}

group("Health, in words");
{
  const live = healthRows({ ok: true, db: "ok", public: "off", ball_log_pinned: true, pages: "supabase", revision: "abcdef1234" });
  ok("all well: the API and the database answering", live.find((r) => r.key === "api").tone === "good" && live.find((r) => r.key === "db").value === "Answering.");
  ok("public pages off is a fact, not a fault, and names the variable", live.find((r) => r.key === "public").tone === "quiet" && /PUBLIC_PAGES/.test(live.find((r) => r.key === "public").value));
  ok("the revision is short", live.find((r) => r.key === "revision").value === "abcdef1");
  const sick = healthRows({ ok: false, db: "unreachable", public: "on_without_notifications", ball_log_pinned: false, pages: "unconfigured", revision: null });
  ok("a database not answering is red", sick.find((r) => r.key === "db").tone === "bad");
  ok("a slow ball log names the owner's fix", /ball_log_repin\(\)/.test(sick.find((r) => r.key === "balllog").value) && sick.find((r) => r.key === "balllog").tone === "bad");
  ok("no answer at all is one red row", eq(healthRows(null).map((r) => [r.key, r.tone]), [["api", "bad"]]));
  ok("a ball log not asked is not drawn", !healthRows({ db: "ok", ball_log_pinned: null }).some((r) => r.key === "balllog"));
}

group("Support sessions, schools, features, DLS and what's built, in words");
{
  const label = (r) => ROLES[r]?.label ?? r;
  ok("who is a role, never a name", supportWho({ mine: false, schoolName: "Westville Boys' High", role: "schooladmin", actorName: "A Person" }, label)
     === "Another SCRBRD account at Westville Boys' High, as School Admin");
  ok("...and you are you", supportWho({ mine: true, schoolName: null, role: "coach" }, label) === "You at a school, as Coach");
  ok("only live sessions, soonest to end first", eq(liveSessions([{ id: "a", live: true, expiresAt: "2026-12-05T10:00:00Z" }, { id: "b", live: false },
     { id: "c", live: true, expiresAt: "2026-12-05T09:00:00Z" }]).map((s) => s.id), ["c", "a"]));
  ok("schools counted", schoolsWords(0) === "No school is on SCRBRD yet." && schoolsWords(1) === "1 school is on SCRBRD." && schoolsWords(40) === "40 schools are on SCRBRD.");
  ok("features counted", featuresWords([{ enabled: true }, { enabled: false }, { enabled: true }]) === "3 switches: 2 on by default for every school, 1 off."
     && featuresWords([]) === "No switch is on record.");
  ok("no DLS table: the pad asks the umpires", /The pad asks the umpires/.test(dlsWords([])));
  ok("a published table and a draft", dlsWords([{ status: "published", version: 2, title: "Standard" }, { status: "draft", version: 3, title: "Next" }])
     === "Version 2 is published: Standard. 1 draft is waiting to be published.");
  ok("what's built in the roadmap's own words", roadmapWords(UPGRADES, STATUS_LABEL).startsWith("Shipped ") && /built, not drawn \d+, planned \d+\.$/.test(roadmapWords(UPGRADES, STATUS_LABEL)));
}

group("Drawn (signed out, the demonstration): its sections, floors, and no child's name");
{
  const html = renderToStaticMarkup(h(PlatformHome, { role: "superadmin", onNav: () => {} }));
  const order = [...html.matchAll(/data-testid="platform-part-([a-z]+)"/g)].map((m) => m[1]);
  ok("the ten sections in order", eq(order, ["frozen", "clocks", "health", "support", "schools", "features", "log", "requests", "dls", "roadmap"]), order);
  ok("the three not built yet are quiet lines", ["frozen", "clocks", "log"].every((k) => html.includes(`data-testid="platform-part-${k}" data-quiet="true"`)));
  ok("signed out, support sessions say why they are not shown", /Sign in to the live platform to see support sessions\./.test(html));
  ok("the pitch deck is offered last, under the home", html.lastIndexOf("platform-go-pitchdeck") > html.indexOf("platform-part-roadmap"));
  ok("each heading is a heading", (html.match(/<h3 /g) ?? []).length === 10);
  const sizes = [...html.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1]));
  ok("nothing under 12px", sizes.length > 0 && sizes.every((n) => n >= 12), sizes.filter((n) => n < 12));
  const buttons = [...html.matchAll(/<button[^>]*style="([^"]*)"/g)].map((m) => m[1]);
  ok("every button is 44px to tap", buttons.length > 0 && buttons.every((s) => /min-height:\s*44px/.test(s)), buttons.length);
  const names = PLAYERS.map((p) => p.name).filter(Boolean);
  ok("no child's name in what it draws", names.length > 0 && !names.some((n) => html.includes(n)), names.filter((n) => html.includes(n)));
  ok("no motion of its own", !/animation|transition/.test(src("views/PlatformHome.jsx").replace(/\/\/.*$/gm, "")));
  ok("drawn for nobody else", renderToStaticMarkup(h(PlatformHome, { role: "coach", onNav: () => {} })) === "");
}

console.log(`\n${"─".repeat(52)}\nPLATFORM HOME: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
