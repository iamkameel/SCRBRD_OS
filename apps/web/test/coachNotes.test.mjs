/**
 * The words around a coach's shared note (lib/coachNotes.js; db/208,
 * docs/design/SHARED_NOTE_AND_TERMS.md). What the server decides is db/99 §189's.
 */
import { NOT_FOR_SHARING, TAKE_BACK_REASONS, WHO_READS_A_NOTE, WHO_READS_A_SHARE, shareState, shareWords, sharedByline, takenBackLine } from "../src/lib/coachNotes.js";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c) => { if (c) pass++; else { fail++; console.log("  ✗", n); } };

ok("the form says who reads a note, in Kameel's words", WHO_READS_A_NOTE.startsWith("The principal, the director of sport and his other coaches can read this."));
ok("the share step counts nobody and names nobody", !/\d(?! ?,)|one parent|two parents|mother|father/.test(WHO_READS_A_SHARE.replace("under 18", "")));
ok("health, conduct and home are not for sharing", ["injury", "conduct", "home"].every((w) => NOT_FOR_SHARING.includes(w)));

ok("a note never shared says nothing", shareState({ shareId: null }) === null);
ok("a shared one says the day", shareState({ shareId: "s", sharedOn: "2026-12-03", body: "a", shareBody: "a" })?.words === "Shared 3 Dec");
ok("...and knows the note has changed since", shareState({ shareId: "s", sharedOn: "2026-12-03", body: "b", shareBody: "a" })?.older === true);
const back = shareState({ shareId: "s", sharedOn: "2026-12-03", takenBackOn: "2026-12-05", takenBackReason: "names_another_child" });
ok("one taken back says the day and why, to staff", back?.live === false && back.words === "Taken back 5 Dec. It names another child.");
ok("the family's line has two dates and no reason", takenBackLine({ sharedOn: "2026-12-03", takenBackOn: "2026-12-05" }) === "A note shared on 3 Dec was taken back on 5 Dec.");

ok("the byline names a coach by his part", sharedByline({ observedOn: "2026-12-03", discipline: "batting" }, true) === "Your coach · 3 Dec · about your batting"
  && sharedByline({ observedOn: "2026-12-03", formerCoach: true }, false) === "A former coach · 3 Dec");
ok("the coach picks from the four reasons the server takes", TAKE_BACK_REASONS.map(([id]) => id).join() === "wrong_words,names_another_child,not_for_family,other");
ok("a refused name is the word, and not whose it is", shareWords({ code: "names_another_boy", detail: "Will" }).startsWith('"Will" is another boy\'s name'));
ok("a refusal nobody wrote words for is still a sentence", /Try again/.test(shareWords({ code: "http_500" })));

console.log(`\nCOACH NOTES: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
