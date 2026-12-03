/**
 * Changing a feature switch (PLATFORM_CONTROLS §4.1, D3, D4; db/178):
 * apps/web/src/views/moduleSwitch.js and ModulesView's SwitchSheet.
 *
 *   - Every change asks why, ten characters or more, trimmed; a short one
 *     never reaches the server.
 *   - A grant may end on a date after today (Johannesburg's day), or have
 *     none; a revoke never sends one.
 *   - The request each sheet sends, and the pill each grant reads as.
 *   - A refusal is shown in the route's own words; every refusal the route
 *     can give has words, none of them a raw code.
 *   - Drawn: the grant sheet with its end date and reason; the revoke sheet
 *     with no end date.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/module-switch.test.mjs
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  REASON_MIN, REASON_READERS, SWITCH_WORDS, dayWords, earliestUntil, grantInForce, grantLine, reasonProblem, reasonReaders, saToday,
  sheetAction, sheetIntro, sheetProblem, sheetRequest, sheetTitle, switchRefusal, untilProblem,
} from "../src/views/moduleSwitch.js";
import { SwitchSheet } from "../src/views/ModulesView.jsx";
import { FEATURE_REFUSALS, REASON_MIN as ROUTE_REASON_MIN, reasonLetters, untilOf } from "../../../services/api/write/scouting-api.mjs";
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 240)}` : ""); } };
const group = (t) => console.log("\n" + t);
const throwsCode = (fn) => { try { fn(); return null; } catch (e) { return e.message; } };

group("The reason: ten characters or more, trimmed, as the route and the database ask");
ok("the screen's floor is the route's", REASON_MIN === 10 && ROUTE_REASON_MIN === 10);
ok("none is a problem", reasonProblem("") === SWITCH_WORDS.reason_required && reasonProblem(null) === SWITCH_WORDS.reason_required);
ok("nine characters padded to eleven is a problem", reasonProblem("  123456789  ") === SWITCH_WORDS.reason_required);
ok("ten is not", reasonProblem("1234567890") === null);
ok("...and the words say ten characters", /ten characters or more/.test(SWITCH_WORDS.reason_required));

group("The end date: after today in Johannesburg, or none");
ok("Johannesburg's day, not UTC's: 22:30 UTC on 9 March is the 10th",
   saToday(new Date("2027-03-09T22:30:00Z")) === "2027-03-10");
ok("...and 21:59 UTC is still the 9th", saToday(new Date("2027-03-09T21:59:00Z")) === "2027-03-09");
ok("no end is fine", untilProblem(null, "2027-03-01") === null && untilProblem("", "2027-03-01") === null);
ok("today is a problem", untilProblem("2027-03-01", "2027-03-01") === SWITCH_WORDS.until_in_the_past);
ok("yesterday is a problem", untilProblem("2027-02-28", "2027-03-01") === SWITCH_WORDS.until_in_the_past);
ok("tomorrow is fine", untilProblem("2027-03-02", "2027-03-01") === null);
ok("the earliest end is tomorrow, across a month and a year",
   earliestUntil("2027-02-28") === "2027-03-01" && earliestUntil("2026-12-31") === "2027-01-01"
   && earliestUntil("2028-02-28") === "2028-02-29");
ok("a day reads as the notices write it", dayWords("2027-03-10") === "10 March 2027" && dayWords("2026-12-05") === "5 December 2026");
ok("...and nothing for nothing", dayWords(null) === "" && dayWords("soon") === "");
// The route's half: a real day, or none.
ok("the route reads none as no end", untilOf(null) === null && untilOf("") === null && untilOf(undefined) === null);
ok("...a real day as itself", untilOf("2027-03-10") === "2027-03-10");
ok("...and refuses a day that does not exist", throwsCode(() => untilOf("2027-02-29")) === "until_not_a_date");
ok("...or something that is not a date", throwsCode(() => untilOf("10/03/2027")) === "until_not_a_date"
   && throwsCode(() => untilOf("2027-03-10T00:00")) === "until_not_a_date");

group("What each sheet asks, says and sends");
ok("the grant sheet's title is §4.1's", sheetTitle("grant", "Scouting", "Hilton College") === "Grant Scouting to Hilton College");
ok("...the revoke's", sheetTitle("revoke", "Scouting", "Hilton College") === "Revoke Scouting at Hilton College");
ok("...and the platform default's", sheetTitle("default_off", "Scouting") === "Turn Scouting off for every school"
   && sheetTitle("default_on", "Scouting") === "Turn Scouting on for every school");
ok("every act has a sentence and a button",
   ["default_on", "default_off", "grant", "revoke"].every((a) => sheetIntro(a).length > 20 && sheetAction(a).length > 0));
ok("the grant's sentence says the office is told", /14 days before and on the day/.test(sheetIntro("grant")));
ok("a grant checks the reason first", sheetProblem("grant", { reason: "short", until: "2020-01-01" }, "2027-03-01") === SWITCH_WORDS.reason_required);
ok("...then the date", sheetProblem("grant", { reason: "Included in their plan", until: "2027-03-01" }, "2027-03-01") === SWITCH_WORDS.until_in_the_past);
ok("...a revoke never asks the date", sheetProblem("revoke", { reason: "The plan has ended", until: "2020-01-01" }, "2027-03-01") === null);
{
  const g = sheetRequest("grant", "scouting", { schoolId: "s1", reason: "  Included in their plan  ", until: "2027-03-10" });
  ok("a grant posts its school, yes, the trimmed reason and the date",
     g.path === "/api/admin/modules/scouting/grant"
     && JSON.stringify(g.body) === JSON.stringify({ schoolId: "s1", granted: true, reason: "Included in their plan", until: "2027-03-10" }),
     JSON.stringify(g));
  const n = sheetRequest("grant", "scouting", { schoolId: "s1", reason: "Included in their plan" });
  ok("...no end posts null", n.body.until === null);
  const r = sheetRequest("revoke", "scouting", { schoolId: "s1", reason: "The plan has ended", until: "2027-03-10" });
  ok("a revoke posts no, and never a date", r.body.granted === false && r.body.until === null);
  const d = sheetRequest("default_off", "scouting", { reason: "Moved to the paid tier" });
  ok("the platform default posts to the feature route, with its reason",
     d.path === "/api/admin/features/scouting" && d.body.enabled === false && d.body.reason === "Moved to the paid tier");
}

group("What a school's grant reads as");
ok("no grant row: no pill (no grant and revoked are different facts)", grantLine({ school_granted: null }) === null);
ok("revoked", grantLine({ school_granted: false })?.text === "This school: revoked");
ok("granted with no end", grantLine({ school_granted: true })?.text === "This school: granted, no end");
ok("granted until a day", grantLine({ school_granted: true, grantUntil: "2027-03-10", grantLapsed: false })?.text
   === "This school: granted until 10 March 2027");
ok("lapsed on a day", grantLine({ school_granted: true, grantUntil: "2027-03-10", grantLapsed: true })?.text
   === "This school: lapsed on 10 March 2027");
ok("a lapsed grant is not in force, so the button offers a new grant",
   !grantInForce({ school_granted: true, grantLapsed: true }) && grantInForce({ school_granted: true, grantLapsed: false })
   && !grantInForce({ school_granted: false }));

group("A refusal in words");
ok("the route's own sentence first", switchRefusal({ status: 400, code: "reason_required", detail: "Say why." }) === "Say why.");
ok("a lock without words still says so", /locked/.test(switchRefusal({ status: 409, code: "feature_locked" })));
ok("a 403 says you cannot", switchRefusal({ status: 403, code: "not_permitted" }) === "You cannot change that switch.");
ok("an unknown code still says something", /did not change/.test(switchRefusal({ status: 500, code: "error" })));
ok("no answer at all says so", switchRefusal(undefined) === SWITCH_WORDS.unreachable);
for (const [code, [status, words]] of Object.entries(FEATURE_REFUSALS)) {
  ok(`the route's ${code} has a status and words`, status >= 400 && status < 500 && typeof words === "string"
     && words.length > 10 && !/[a-z]+_[a-z]+/.test(words) && /^[A-Z]/.test(words) && /\.$/.test(words), words);
}

group("Drawn: the sheets");
{
  const row = { key: "scouting", label: "Scouting" };
  const html = renderToStaticMarkup(h(SwitchSheet, { act: "grant", row, schoolId: "s1", schoolName: "Hilton College",
                                                     onClose: () => {}, onDone: () => {} }));
  ok("the grant sheet is titled for the module and the school", html.includes("Grant Scouting to Hilton College"));
  ok("...offers no end and an end date", html.includes("No end") && html.includes("Ends on a date"));
  ok("...asks why in ten characters or more", html.includes("Why (10 characters or more)"));
  ok("...and its button grants", />Grant</.test(html));
  const rv = renderToStaticMarkup(h(SwitchSheet, { act: "revoke", row, schoolId: "s1", schoolName: "Hilton College",
                                                   onClose: () => {}, onDone: () => {} }));
  ok("the revoke sheet asks no end date", !rv.includes("Ends on a date") && rv.includes("Revoke Scouting at Hilton College"));
  ok("...and asks why", rv.includes("Why (10 characters or more)"));
}

group("db/181: a reason counts its letters, says who reads it, and is never the last one's");
{
  ok("ten tabs are no reason", reasonProblem("\t".repeat(12)) === SWITCH_WORDS.reason_required);
  ok("...nor ten zero-width spaces", reasonProblem("\u200B".repeat(12)) === SWITCH_WORDS.reason_required);
  ok("...nor a non-breaking run around nine letters", reasonProblem("\u00A0\u00A0nine let\u00A0\u00A0") === SWITCH_WORDS.reason_required);
  ok("ten letters between tabs will do", reasonProblem("\tTen letters\t") === null);
  ok("the route counts the same way", reasonLetters("\u200B\u200B\u200B0123456789\uFEFF") === 10 && reasonLetters("\t\n \u00A0") === 0);
  ok("a flag's reason is the platform's alone", reasonReaders("default_on") === REASON_READERS.flag
     && reasonReaders("default_off") === REASON_READERS.flag && /Only the platform/.test(REASON_READERS.flag));
  ok("a grant's or a revoke's note is the school's auditor's, never the school's screen",
     reasonReaders("grant") === REASON_READERS.grant && reasonReaders("revoke") === REASON_READERS.grant
     && /school's auditor can read this/.test(REASON_READERS.grant) && /not shown on the school's screen/.test(REASON_READERS.grant));
  ok("the same reason twice has words of its own", /Say why again/.test(FEATURE_REFUSALS.reason_same_as_last?.[1] ?? ""));
  const row = { key: "scouting", label: "Scouting" };
  const g = renderToStaticMarkup(h(SwitchSheet, { act: "grant", row, schoolId: "s1", schoolName: "Hilton College", onClose: () => {}, onDone: () => {} }));
  ok("the grant sheet says who reads its reason", g.includes("The school&#x27;s auditor can read this") || g.includes("The school's auditor can read this"));
  const read = readFileSync(new URL("../../../services/api/read/read-api.mjs", import.meta.url), "utf8");
  const ms = read.slice(read.indexOf("module_settings: {"), read.indexOf("module_settings: {") + 1500);
  ok("the Modules read returns a flag's reason to the platform alone",
     /case when app_holds\('platform\.feature\.manage'\) then f\.reason end as reason/.test(ms) && !/f\.locked, f\.reason/.test(ms));
  ok("...and a grant's note to the platform alone",
     /case when app_holds\('platform\.feature\.manage'\) then g\.note end as grant_note/.test(ms) && !/g\.note as grant_note/.test(ms));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
