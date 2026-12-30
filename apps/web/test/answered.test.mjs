/**
 * The notices that say somebody has been answered (db/161, db/248).
 *
 *   - The titles the no-school screen and a pupil's own view know are the ones
 *     the database writes, word for word, and all of them.
 *   - No words name who decided, or a child, and a parent's still never says
 *     which answer it was.
 *   - Every door has its words, and the screen opens it.
 *
 *   node apps/web/test/answered.test.mjs
 */
import { readFileSync } from "node:fs";
import { ANSWERED, DOOR_WORDS, PUPIL_ANSWERED, isAnswer, isPupilAnswer } from "../src/lib/answered.js";
import { stateWords } from "../src/lib/pupilClaim.js";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {any} */ c, /** @type {any} */ d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 300)}` : ""); } };
const read = (/** @type {string} */ p) => readFileSync(new URL(p, import.meta.url), "utf8");

const sql = read("../../../db/248_people_hear_back.sql");
const words = sql.slice(sql.indexOf("FUNCTION answer_words("), sql.indexOf(") v(k, t, b)"));
const rows = [...words.matchAll(/^\s+\('(\w+)', '((?:[^']|'')+)', (.+?)\),?$/gm)].map((m) => ({ what: m[1], title: m[2].replace(/''/g, "'"), body: m[3].replace(/''/g, "'") }));
const known = [...Object.keys(ANSWERED), ...PUPIL_ANSWERED];

ok("the nine answers are read out of the migration", rows.length === 9, rows.map((r) => r.what).join());
ok("every title the database writes is one a screen knows", rows.every((r) => known.includes(r.title)), rows.filter((r) => !known.includes(r.title)).map((r) => r.title).join());
ok("...and every one a screen knows is written", known.every((t) => rows.some((r) => r.title === t) || t === "The school has answered your request"));
ok("a pupil's are his own view's, and nobody else's", rows.every((r) => r.what.startsWith("pupil_") === PUPIL_ANSWERED.includes(r.title)));
ok("a no to a pupil says what his card says, word for word", rows.find((r) => r.what === "pupil_no")?.body === `'${stateWords({ state: "declined" }).line}'`, rows.find((r) => r.what === "pupil_no")?.body);
ok("none names who decided", rows.every((r) => !/decided by|the principal|the director|safeguarding/i.test(r.body)));
ok("each says what happens next, in words", rows.every((r) => /Today|When|Then|Sign out|speak|ask|Find/.test(r.body)));
const doors = Object.values(ANSWERED).filter(Boolean);
const screen = read("../src/auth/NoSchool.jsx");
ok("every door has its words, and the screen opens it", doors.every((d) => d && Object.hasOwn(DOOR_WORDS, d)) && ["open", "find", "ask"].every((d) => screen.includes(`door === "${d}"`)));
ok("only the system's own notice is an answer", isAnswer({ type: "system", title: "You're in" }) && !isAnswer({ type: "notice", title: "You're in" }) && !isAnswer({ type: "system", title: "toString" }) && !isAnswer(null)
   && isPupilAnswer({ type: "system", title: "Your school knows you" }) && !isPupilAnswer({ type: "system", title: "You're in" }));

console.log(`\nANSWERED: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
