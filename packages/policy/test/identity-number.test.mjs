// One identity number (docs/design/IDENTITY_NUMBERS.md §2, §4). Every number invented.
import { readIdentityNumber, identityLine, numberTwiceWords, tidyNumber, COUNTRIES } from "../src/identity-number.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [d] */
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== undefined ? `— ${JSON.stringify(d)}` : ""); } };
const at = new Date("2026-12-25T10:00:00Z");
const read = (/** @type {any} */ x) => readIdentityNumber(x, at);

const sa = read({ number: "110407 5800 085" });
ok("an SA ID, spaces and all", sa?.ok && sa.number === "1104075800085" && sa.kind === "sa_id" && sa.country === "ZA");
ok("...shows six digits and carries his date", sa?.ok && sa.shown === "110407" && sa.carriesBorn === "2011-04-07" && sa.checkState === "passed");
ok("a wrong check digit is refused", read({ number: "1104075800089" })?.reason === "id_number_digit_wrong");
ok("a citizenship digit nobody issues is refused", read({ number: "1104075800382" })?.reason === "id_number_digit_wrong");
ok("a refugee's is not", read({ number: "1104075800283" })?.ok, read({ number: "1104075800283" }));
ok("twelve digits are not a number", read({ number: "110407580008" })?.reason === "id_number_unreadable");
ok("nothing typed is nothing", read({ number: " " }) === null && read({ kind: "passport", number: "" }) === null);
const pp = read({ kind: "passport", country: "zw", number: "ab 123-456" });
ok("a passport is tidied, and can't be checked", pp?.ok && pp.number === "AB123456" && pp.country === "ZW" && pp.checkState === "not_checkable");
ok("...and shows nothing of itself", pp?.ok && pp.shown === null && pp.carriesBorn === null);
ok("a passport needs its country", read({ kind: "passport", number: "AB123456" })?.reason === "id_country_required");
ok("...and 5 to 20 letters and digits", read({ kind: "other", country: "MZ", number: "A1" })?.reason === "id_document_unreadable"
  && read({ kind: "other", country: "MZ", number: "AB/123456" })?.reason === "id_document_unreadable");
ok("a kind nobody offers", read({ kind: "licence", country: "ZA", number: "AB123456" })?.reason === "id_kind_unknown");
ok("dashes of every sort come out", tidyNumber("ab–12—3-4") === "AB1234");
ok("249 countries, each once", COUNTRIES.length === 249 && new Set(COUNTRIES).size === 249, COUNTRIES.length);

ok("the line: six and seven dots", identityLine({ kind: "sa_id", country: "ZA", shown: "110407" }) === "110407•••••••");
ok("the line for a passport: never a digit", identityLine({ kind: "passport", country: "ZW" }) === "Passport · Zimbabwe · on record");
ok("none, and nothing yet", identityLine({ kind: "none" }) === "No number given" && identityLine(null) === "Not on record");
ok("who has it", numberTwiceWords({ fullName: "L. Botha", teamCode: "U15A" }) === "A boy with this number is already on the roster: L. Botha, U15A."
  && /left the school/.test(numberTwiceWords({ fullName: "L. Botha", teamCode: null, left: true })));

console.log(`identity-number: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
