/**
 * How SCRBRD reminds a first-aider, as whoever put them on reads it (db/243; lib/firstAid.js).
 *
 *   node apps/web/test/first-aid-reminder.test.mjs
 */
import { emailedWords, reminderWords } from "../src/lib/firstAid.js";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = undefined) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const W = (/** @type {any} */ reminder) => reminderWords({ name: "A Helper", email: "a@example.invalid", signedIn: true, reminder });

ok("by email: nothing is left to do", W({ way: "email", why: null })?.alert === false && W({ way: "email", why: null })?.text === "SCRBRD emails A Helper the day before, and again that morning.");
const none = W({ way: "keeper", why: "not_yet" }), inside = W({ way: "notice", why: "not_yet", toldWay: "notice", toldAt: "2027-01-08T04:02:00Z" });
ok("no email yet, and no account: tell them yourself", none?.alert && none.text === "SCRBRD can't send email yet. Tell A Helper yourself: the time, the ground and who to report to.", none);
ok("no email yet, with an account: a notice they may not open, so tell them", inside?.alert && /^SCRBRD can't send email yet\. A Helper gets a notice inside SCRBRD .* may not open it\. Tell A Helper yourself: .* Last reminded Fri,? 8 Jan,? .*06:02, inside SCRBRD\.$/.test(inside.text), inside);
ok("it came back: check the address", /came back\. Check the address\. Tell A Helper yourself/.test(W({ way: "keeper", why: "came_back" })?.text ?? ""));
ok("it could not be sent: said, and tell them yourself", /^SCRBRD could not email A Helper\. Tell A Helper yourself/.test(W({ way: "keeper", why: "failed" })?.text ?? ""));
ok("off after an email: whoever put them on is told that it can't be taken back; after a notice, nothing", /had emailed A Helper.*tell A Helper\./.test(emailedWords({ name: "A Helper", reminder: { toldWay: "email" } })) && emailedWords({ name: "A Helper", reminder: { toldWay: "notice" } }) === "" && emailedWords({ name: "A Helper" }) === "");
ok("not read yet: nothing is said", W(null) === null && W(undefined) === null);
ok("nobody is he or she", ![none, inside].some((x) => /\b(he|she|his|her|him)\b/i.test(x?.text ?? "")));

console.log(`\nfirst-aid reminder: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
