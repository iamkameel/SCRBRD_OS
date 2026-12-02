/**
 * The public pages switched from inside the app, and a hold on one school's
 * listing (PLATFORM_CONTROLS §4.4, §5; db/179): the pure halves of the
 * platform's panel, the school's switch and the public pages' one line.
 *
 *   - §5'S WORDS: a role, never a name; the public is owed no reason ("Not
 *     available right now."); the school reads "Held by SCRBRD; ask us." and
 *     never why.
 *   - D16: the state sentence says both switches; health reads both.
 *   - D3: a reason of ten characters or more once trimmed, before the trip.
 *   - REFUSALS IN WORDS: every code the routes and db/179 name has a sentence,
 *     read from the sources so a new refusal fails here first.
 *   - THE SCREENS, AS DRAWN: nothing before the server answers; the pavilion
 *     screen's line; no child's name anywhere in the words.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/platform-public.test.mjs
 */
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as P from "../src/lib/platformPublic.js";
import { LISTING_HELD, LISTING_PLATFORM_WHY, listingLine, listingRefusal, pagesServed } from "../src/lib/listing.js";
import { ListingHolds, PublicPagesPanel, PublicPagesSwitch } from "../src/views/platformPublic.jsx";
import { platformRole } from "../src/views/publication.jsx";
import { offState } from "../src/public/reads.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 240)}` : ""); } };
const group = (t) => console.log("\n" + t);

group("§5: the words people see");
{
  ok("the public's one line", P.PUBLIC_OFF_LINE === "Not available right now.");
  ok("the school's: \"Held by SCRBRD; ask us.\"", LISTING_HELD === "Held by SCRBRD; ask us.");
  ok("who changed it is a role or \"you\", never a name",
     P.changedByWords({ mine: true, role: "superadmin" }) === "you" && P.changedByWords({ role: "superadmin" }) === "Super Admin"
     && P.changedByWords({ role: "platformadmin" }) === "Platform Admin" && P.changedByWords({ role: null }) === "SCRBRD's set-up"
     && P.changedByWords({ role: "something_new" }) === "a SCRBRD account");
  ok("the hold's intro: the school's screen never says why, its auditor reads the reason in the log (K3); only the school lists itself",
     /never why/.test(P.HOLD_INTRO) && /auditor can read the reason in the control log/.test(P.HOLD_INTRO)
     && /Only the school can list itself/.test(P.HOLD_INTRO) && /gives back what the school chose/.test(P.HOLD_INTRO));
  ok("K3: the hold's reason box says the school's auditor can read it, and never that a school is not shown it",
     /The school's auditor can read this\./.test(P.HOLD_REASON_HINT) && !/never shown to a school/.test(P.HOLD_REASON_HINT)
     && /control log/.test(P.HOLD_REASON_HINT));
  ok("F1: the switch's reason box says the change is kept in the log, and no school or public reads it",
     /Kept in the control log/.test(P.SWITCH_REASON_HINT) && /never shown to a school or the public/.test(P.SWITCH_REASON_HINT));
  const view = readFileSync("apps/web/src/views/platformPublic.jsx", "utf8");
  ok("...each box draws its own hint, and no hint is written in the view itself",
     /hint=\{SWITCH_REASON_HINT\}/.test(view) && /hint=\{HOLD_REASON_HINT\}/.test(view) && !/Kept with the change/.test(view));
  const db179 = readFileSync("db/179_public_pages_in_app.sql", "utf8");
  ok("...and the words are true: both doors write the control log, the lift too",
     (db179.match(/^ +INSERT INTO control_change \(/gm) ?? []).length === 2 && /'listing_hold', 'public_listing', p_school/.test(db179));
  ok("a held school's publication line says the hold, and no reason", listingLine({ listed: true, held: true, published: true, pagesOn: true }).startsWith(LISTING_HELD)
     && /will not appear/.test(listingLine({ listed: true, held: true, published: true, pagesOn: true })));
  ok("...an unheld school's line is as before", listingLine({ listed: true, published: true, pagesOn: true }) === "Your school lists its matches on the SCRBRD home page: this fixture will appear there.");
  ok("a platform account is told the school lists itself", /school lists itself/.test(LISTING_PLATFORM_WHY));
}

group("D16: both switches");
{
  ok("on and on: served", /being served/.test(P.publicStateWords({ variable: true, on: true })));
  ok("on in the app, no variable: says nothing is public, and why", /PUBLIC_PAGES is not set/.test(P.publicStateWords({ variable: false, on: true })));
  ok("off: says the public's line", P.publicStateWords({ variable: true, on: false }).includes(P.PUBLIC_OFF_LINE));
  ok("K6: a switch the server could not read serves nothing", pagesServed({ public: "on", public_switch: "unreadable" }) === false);
  ok("health: the variable and the switch must both be on", pagesServed({ public: "on", public_switch: "on" }) === true
     && pagesServed({ public: "on", public_switch: "off" }) === false && pagesServed({ public: "off", public_switch: "on" }) === false
     && pagesServed({ public: "on_without_notifications", public_switch: "on" }) === true);
  ok("...an older API without the switch's field reads as the variable alone; no answer is unknown",
     pagesServed({ public: "on" }) === true && pagesServed(null) === null);
  ok("the button says what it will do", P.publicButtonWords(true) === "Switch the public pages off" && P.publicButtonWords(false) === "Switch the public pages on");
  ok("after: the next request, and an already-so change says nothing was changed",
     /next request/.test(P.publicDoneWords(false, false)) && /Nothing was changed/.test(P.publicDoneWords(true, true)));
}

group("D3: a reason, before the trip");
{
  ok("ten characters is enough", P.reasonReady("abcdefghij"));
  ok("nine is not, nor ten with spaces round nine", !P.reasonReady("abcdefghi") && !P.reasonReady("  abcdefghi  "));
  ok("nothing is not", !P.reasonReady("") && !P.reasonReady(undefined));
  ok("a thousand is the ceiling", P.reasonReady("x".repeat(P.REASON_MAX)) && !P.reasonReady("x".repeat(P.REASON_MAX + 1)));
}

group("Every refusal has its words");
{
  const db = readFileSync("db/179_public_pages_in_app.sql", "utf8");
  const dbCodes = new Set([...db.matchAll(/SELECT false, '([a-z_]+)'/g)].map((m) => m[1]));
  const route = readFileSync("services/api/write/platform-public-api.mjs", "utf8");
  const routeCodes = new Set([...route.matchAll(/error: "([a-z_]+)"/g)].map((m) => m[1]).filter((c) => c !== "not_found"));
  ok("db/179's codes were found", dbCodes.has("reason_required") && dbCodes.has("platform_holds_only") && dbCodes.has("held_by_platform"), [...dbCodes]);
  const generic = (f, code) => f({ code, status: 400 }) === f({ code: "zzz_unknown", status: 400 }).replace("zzz_unknown", code);
  const listingCodes = new Set(["platform_holds_only", "held_by_platform", "not_permitted", "no_such_school", "no_answer"]);
  for (const code of [...dbCodes, ...routeCodes]) {
    const f = listingCodes.has(code) && (code === "platform_holds_only" || code === "held_by_platform") ? listingRefusal : P.platformPublicRefusal;
    ok(`${code} has a sentence`, !generic(f, code), f({ code, status: 400 }));
  }
  ok("held_by_platform, to the school, is the hold's own words", listingRefusal({ code: "held_by_platform", status: 409 }).endsWith(LISTING_HELD));
  ok("no answer at all says nothing was changed", /Nothing was changed/.test(P.platformPublicRefusal(new Error("fetch failed"))));
}

group("K1: the platform never lists or publishes for a school");
{
  ok("the publish panel's platform test: superadmin and platformadmin are platform roles; a school's publishers are not",
     platformRole("superadmin") && platformRole("platformadmin") && !platformRole("directorofsport") && !platformRole("sportsadmin"));
  const pub = readFileSync("apps/web/src/views/publication.jsx", "utf8");
  ok("...the panel is not drawn for one", /holdsCapability\(role, "broadcast\.publish"\) && !platformRole\(role\)/.test(pub));
  ok("...and fixture_publish()'s refusal has its words", /platform_never_publishes: "Nothing was changed\. SCRBRD never publishes for a school/.test(pub));
  const pubRoute = readFileSync("services/api/write/publication-api.mjs", "utf8");
  ok("the publication read says may_publish false to a person acting for the platform; the refusal is 403",
     /and not app_acts_for_platform\(\) as may_publish/.test(pubRoute) && /platform_never_publishes" \? 403/.test(pubRoute));
  const listRoute = readFileSync("services/api/write/listing-api.mjs", "utf8");
  ok("the listing read marks him `platform`, so mayChange is false",
     /app_acts_for_platform\(\) as acts_for_platform/.test(listRoute) && /r\.acts_for_platform === true/.test(listRoute));
  ok("F14: the listing read judges an assignment on Johannesburg's day, never the server's",
     !/current_date/.test(listRoute) && (listRoute.match(/sa_today\(\)/g) ?? []).length === 2);
}

group("F9: switched off, the feed holds no name");
{
  const before = { loading: false, off: false, header: { homeLabel: "Home XI" }, events: [{ seq: 1 }], people: { p1: "J Smith" }, par: { at: 1 }, last: 1 };
  const off = offState(before);
  ok("off: no events, no labels, no par; the header and the line stay", off.off === true && off.events.length === 0
     && Object.keys(off.people).length === 0 && off.par === null && off.last === 0 && off.header === before.header, JSON.stringify(off));
  const reads = readFileSync("apps/web/src/public/reads.js", "utf8");
  ok("...the feed sets it on not_available, and holds it as its own", /held\.current = offState\(held\.current\);\s*setState\(offState\);/.test(reads));
}

group("The screens, as drawn");
{
  ok("the switch draws nothing signed out", renderToStaticMarkup(h(PublicPagesSwitch)) === "");
  ok("the holds draw nothing signed out", renderToStaticMarkup(h(ListingHolds)) === "");
  const panel = renderToStaticMarkup(h(PublicPagesPanel));
  ok("the panel draws its two headings", /Public pages/.test(panel) && /Schools on the home page/.test(panel));
  const display = readFileSync("apps/web/src/display/PublicDisplay.jsx", "utf8");
  ok("the pavilion screen says \"Not available right now.\" and nothing else when off",
     /data\.off\) return <Quiet testid="display-off">Not available right now\.<\/Quiet>/.test(display));
  const words = Object.values(P).filter((v) => typeof v === "string").join(" ");
  ok("no 12px floor is broken in the panel", ![...readFileSync("apps/web/src/views/platformPublic.jsx", "utf8").matchAll(/fontSize:\s*"(\d+)px"/g)].some((m) => Number(m[1]) < 12));
  ok("every tap in the panel is 44px or more", [...readFileSync("apps/web/src/views/platformPublic.jsx", "utf8").matchAll(/minHeight:\s*"(\d+)px"/g)].every((m) => Number(m[1]) >= 44));
  ok("the words name no person", !/Sarah|Pillay|Visser|Erasmus/.test(words));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
