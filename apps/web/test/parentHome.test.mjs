/**
 * A parent asking from home (db/266), the client's pure part: the letter's code, what its square opens, and the words.
 *
 *   node apps/web/test/parentHome.test.mjs
 */
import { readFileSync } from "node:fs";
import { ASKED, NO_LETTER, askProblem, letterUrl, plainCode, scannedCode, dropScanned, showCode, tieLines } from "../src/lib/parentHome.js";
import { forIn, keptFor, keepToken, tokenOf } from "../src/lib/invites.js";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {any} */ c, /** @type {any} */ d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d); } };
const sql = readFileSync(new URL("../../../db/266_parent_from_home.sql", import.meta.url), "utf8");
const TOK = "AbCdEfGhIjKlMnOpQrSt-_";

const letters = /substr\('([0-9A-Z]+)'/.exec(sql)?.[1] ?? "";
ok("the code's letters are the database's own, 32 of them", letters.length === 32 && !/[IO01]/.test(letters));
ok("...and each is taken", askProblem({ name: "Sipho Dlamini", born: "2013-02-03", code: letters.slice(0, 8) }) === null && askProblem({ name: "Sipho Dlamini", born: "2013-02-03", code: letters.slice(24) }) === null);
ok("however it is typed", plainCode(" k7mn-4pqr ") === "K7MN4PQR" && showCode("k7mn4pqr") === "K7MN 4PQR" && showCode("") === "");
ok("what stops her, in words", /name/.test(askProblem({ name: " ", born: "", code: "" }) ?? "") && /date of birth/.test(askProblem({ name: "Sipho D", born: "", code: "" }) ?? "")
  && /8 letters/.test(askProblem({ name: "Sipho D", born: "2013-02-03", code: "K7" }) ?? "") && askProblem({ name: "Sipho D", born: "2013-02-03", code: "" }) === null);

const url = letterUrl(`https://app.example.invalid/j/${TOK}`, "K7MN4PQR"), u = new URL(url);
ok("the letter's square is the side's link, and its code is after the #", tokenOf(u.pathname) === TOK && forIn(u.search) === "parent" && u.hash === "#K7MN4PQR" && !u.search.includes("K7"));
/** @type {Map<string, string>} */ const kept = new Map();
/** @type {any} */ (globalThis).sessionStorage = { getItem: (/** @type {string} */ k) => kept.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { kept.set(k, v); }, removeItem: (/** @type {string} */ k) => { kept.delete(k); } };
keepToken(TOK); kept.set("scrbrd:invite-for", u.search + u.hash);
ok("kept across the sign-in: whom for, and the code", keptFor() === "parent" && scannedCode() === "K7MN4PQR");
dropScanned(); ok("used once: gone, and whom for stays", scannedCode() === "" && keptFor() === "parent");
kept.set("scrbrd:invite-for", "?for=parent#top"); ok("anything else after the # is no code", scannedCode() === "" && keptFor() === "parent");

ok("no state says that a child was or wasn't found", Object.values(ASKED).every((a) => !/found|list|match|wrong/i.test(`${a.title} ${a.text}`)) && !/who|by /i.test(ASKED.no.text) && /ID/.test(ASKED.no.text));
const row = { boy: "Sipho Dlamini", bornRight: true, listedOn: "2026-12-01", listedBy: "T Office", listedToday: false, letter: null, letterOn: null, letterBy: null };
const say = (/** @type {any} */ x) => tieLines({ ...row, ...x }).map((t) => `${t.key}:${t.ok}`).join(" ");
ok("on the list", say({}) === "born:true list:true letter:null" && /since 1 Dec 2026, put there by T Office/.test(tieLines(row)[1].text));
ok("a letter alone", say({ listedOn: null, letter: "right", letterOn: "2026-12-20", letterBy: "T Office" }) === "born:true list:null letter:true");
ok("nothing but the date", say({ listedOn: null }) === "born:true list:null letter:null");
ok("no such boy, and a wrong letter", say({ boy: null, bornRight: null, listedOn: null, letter: "other" }) === "born:null list:null letter:false" && /No boy/.test(tieLines({ ...row, boy: null, bornRight: null })[0].text));
ok("listed today counts tomorrow", /tomorrow/.test(tieLines({ ...row, listedOn: null, listedToday: true })[1].text));
ok("why a boy gets no letter: every reason the database gives", [...sql.matchAll(/THEN '(no_born|adult|in_person)' (?:WHEN|END)/g)].every((m) => NO_LETTER[m[1]]) && Object.keys(NO_LETTER).length === 3);

console.log(fail ? `\n✗ parent from home: ${fail} failed, ${pass} passed` : `✓ parent from home: ${pass} checks`);
process.exit(fail ? 1 : 0);
