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
import {
  LOG_EMPTY, LOG_PAGE, changeWords, joinPages, logPath, logRefusedWords, personWords, schoolWords, stateWords, switchName,
  whatWords, whenWords, whoWords,
} from "../src/lib/controlLog.js";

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
  ok("exactly Frozen now and Clocks running (the control log is built)", eq(later.map((s) => s.key), ["frozen", "clocks"]));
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
     ["health", "schools", "features", "log", "requests", "dls", "roadmap", "frozen", "clocks"]));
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
  ok("App's sign-in lands by the rule", /const to = landingFor\(menu\);\s+beginAgain\(to, to\)/.test(app));
  ok("App's home for a role whose menu holds Platform is Platform", /includes\("platform"\) \? "platform" : "dashboard"/.test(app));
}

group("The address: /app/platform, as /app/matches is the Match Centre's");
{
  const app = src("App.jsx");
  ok("the path", PLATFORM_PATH === "/app/platform");
  ok("arriving on it opens the home for a reader who reaches it, else /app", /return own && \(own === "me" \|\| reaches\(own\)\) \? \{ page: own, to: `\/app\/\$\{own\}` \} : null;/.test(app)
     && /arrive: b\.go === undefined \? addressNames\(\) : b\.go/.test(app));
  // Walked through a browser's history in steps.test.mjs ("The platform's home, and My profile, at their own addresses").
  const steps = src("lib/steps.js");
  ok("open, the address says so; leaving it leaves the address", /const own = \(page\) => \(\/\^\(matches\|me\|platform\)\$\/\.test\(page\) \? `\/app\/\$\{page\}` : "\/app"\) \+ query\(\);/.test(steps));
  ok("...and the shell writes no address of its own", !/history\.(push|replace)State\((?!window\.history\.state)/.test(app), app.match(/history\.(push|replace)State\([^\n]*/g)?.join(" | "));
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

group("The control log, in words (§6): when, what, which school, before → after, who, why");
{
  const label = (r) => ROLES[r]?.label ?? r;
  ok("the first page asks for twenty; the next carries the exact cursor", logPath() === `/api/platform/control-log?limit=${LOG_PAGE}` && LOG_PAGE === 20
     && logPath({ before: "2026-12-04T08:18:37.079975Z", beforeId: "bf5694c4-57e4-4834-9695-833ba29cff3b" })
       === "/api/platform/control-log?limit=20&before=2026-12-04T08%3A18%3A37.079975Z&beforeId=bf5694c4-57e4-4834-9695-833ba29cff3b");
  ok("the empty log in Kameel's words", LOG_EMPTY === "Nothing has been switched yet.");
  ok("a failed read says so, and that the rest of the page stands", /^Couldn't read the control log \(unreachable\)\..*rest of this page is unaffected\.$/.test(logRefusedWords("unreachable")));
  ok("a switch by the Modules screen's label, the key where there is none", switchName("analytics") === "Analytics" && switchName("no_such_switch") === "no_such_switch");
  ok("what, by kind", whatWords({ kind: "feature_flag", key: "analytics" }) === "Analytics: the default for every school"
     && whatWords({ kind: "feature_grant", key: "analytics" }) === "Analytics: a school's grant"
     && whatWords({ kind: "public_pages", key: "public_pages" }) === "The public pages"
     && whatWords({ kind: "listing_hold", key: null }) === "A hold off the SCRBRD home page"
     && whatWords({ kind: "freeze", key: "match", fixture: true }) === "A freeze on one fixture");
  ok("which school: its name, else every school", schoolWords({ school: { id: "x", name: "Westville Boys' High" } }) === "Westville Boys' High"
     && schoolWords({ school: null }) === "Every school" && schoolWords({ school: { id: "x", name: null } }) === "A school");
  ok("before → after, per kind", changeWords({ kind: "feature_flag", before: { enabled: false, locked: false }, after: { enabled: true, locked: true } }) === "Off → On, locked"
     && changeWords({ kind: "public_pages", before: { value: "on" }, after: { value: "off" } }) === "On → Off"
     && changeWords({ kind: "listing_hold", before: { held: false, listed: true }, after: { held: true, listed: true } }) === "Not held → Held"
     && changeWords({ kind: "feature_grant", before: null, after: { granted: true, until: "2099-03-31" } }) === "Set: Granted until Tue 31 Mar 2099"
     && changeWords({ kind: "feature_grant", before: { granted: true, until: null }, after: null }) === "Granted → removed"
     && stateWords("feature_grant", { granted: false }) === "Withheld" && changeWords({ kind: "standing", before: null, after: null }) === "Changed");
  ok("who: you, a role, the set-up, or SCRBRD; never a name",
     whoWords({ mine: true, role: "superadmin" }, label) === "you" && whoWords({ mine: false, role: "platformadmin" }, label) === label("platformadmin")
     && whoWords({ mine: false, role: null, setup: true }, label) === "SCRBRD's set-up" && whoWords({ mine: false, role: null, setup: false }, label) === "SCRBRD");
  ok("a person a row is about is a role (§6)", personWords({ role: "player" }, label) === `About one account, a ${label("player")}`
     && personWords({ role: null }, label) === "About one account" && personWords(null, label) === null);
  const now = Date.parse("2026-12-04T10:00:00Z");
  ok("when, on the Johannesburg clock", whenWords("2026-12-04T08:18:37.079975Z", now) === "Today 10:18"
     && whenWords("2026-12-01T21:30:00Z", now) === "Tue 1 Dec, 23:30", [whenWords("2026-12-04T08:18:37.079975Z", now), whenWords("2026-12-01T21:30:00Z", now)]);
  ok("pages joined, a row once", eq(joinPages([{ id: "a" }, { id: "b" }], [{ id: "b" }, { id: "c" }]).map((r) => r.id), ["a", "b", "c"]));
}

group("Drawn (signed out, the demonstration): its sections, floors, and no child's name");
{
  const html = renderToStaticMarkup(h(PlatformHome, { role: "superadmin", onNav: () => {} }));
  const order = [...html.matchAll(/data-testid="platform-part-([a-z]+)"/g)].map((m) => m[1]);
  ok("the ten sections in order, the two not built yet last", eq(order, ["health", "support", "schools", "features", "log", "requests", "dls", "roadmap", "frozen", "clocks"]), order);
  ok("the two not built yet are quiet lines", ["frozen", "clocks"].every((k) => html.includes(`data-testid="platform-part-${k}" data-quiet="true"`)));
  ok("signed out, the control log says why it is not shown", html.includes(`data-testid="platform-part-log" data-quiet="true"`)
     && /Sign in to the live platform to see the control log\./.test(html));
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
