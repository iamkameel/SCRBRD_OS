/**
 * The rule that a pupil's date of birth is known, proved once so three write
 * paths cannot each believe something slightly different.
 *
 * The cases that matter are the disagreements and the refusals: a form that
 * accepts anything is the state this replaces, and a rule that only ever says
 * yes is indistinguishable from no rule.
 */
import { resolveBirthDate, BIRTH_DATE_MESSAGE, PLAUSIBLE_YEARS, PLAUSIBLE_YEARS_OFFICIAL, majorityOn, isEighteenOn } from "../src/date-of-birth.mjs";

let pass = 0, fail = 0;
// The third argument is accepted and NOT printed — one call below passes a
// detail this helper has always dropped. Left as found; see the typecheck notes.
/** @param {string} n @param {unknown} c @param {string} [_detail] */
const ok = (n, c, _detail) => { if (c) pass++; else { fail++; console.log("  ✗", n); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

// Fixed, so the plausibility window does not drift the suite with the calendar
// the way the seed's birthdates once did.
const TODAY = new Date("2026-09-15T00:00:00Z");
const r = (/** @type {Parameters<typeof resolveBirthDate>[0]} */ i) => resolveBirthDate(i, TODAY);

// Checksum-valid, generated rather than invented: 2011-04-07.
const VALID_ID = "1104075800085";

group("One of the two is required, and neither is guessed");
{
  ok("nothing at all is refused", r({}).ok === false && r({}).reason === "date_of_birth_required");
  ok("...and the refusal names the field a form should highlight", r({}).field === "born");
  ok("empty strings are nothing, not values",
     r({ born: "", idNumber: "" }).reason === "date_of_birth_required");
  ok("a typed date alone is enough", r({ born: "2011-04-07" }).ok === true);
  ok("an ID number alone is enough", r({ idNumber: VALID_ID }).ok === true);
}

group("The ID number carries the birthday, so it is read rather than re-asked");
{
  const out = r({ idNumber: VALID_ID });
  ok("the date comes out of the first six digits", out.born === "2011-04-07");
  ok("...and says so, so the office is not shown a date nobody typed",
     out.source === "id_number");
  ok("a typed date is used as typed", r({ born: "2011-04-07" }).source === "typed");
  ok("the number is kept, whitespace and all removed",
     r({ idNumber: " 1104 0758 00085 " }).idNumber === VALID_ID);
}

group("Two birthdays for one child is not a field to pick between");
{
  const clash = r({ born: "2012-01-01", idNumber: VALID_ID });
  ok("disagreement is refused", clash.ok === false
     && clash.reason === "id_number_disagrees_with_date_of_birth");
  ok("...pointing at the ID number, which is the one that can be checked against a document",
     clash.field === "id_number");
  ok("agreement passes", r({ born: "2011-04-07", idNumber: VALID_ID }).ok === true);
}

group("A number that cannot be read is refused rather than stored");
{
  ok("too short", r({ idNumber: "123" }).reason === "id_number_unreadable");
  ok("not digits", r({ idNumber: "abcdefghijklm" }).reason === "id_number_unreadable");
  ok("six leading digits that are not a date",
     r({ idNumber: "9913325800081" }).reason === "id_number_unreadable");
  // 31 February reads as a date to a careless parser and is not one.
  ok("a date nobody was born on", r({ idNumber: "1102315800087" }).reason === "id_number_unreadable");
}

group("A failed check digit is a warning, not a refusal");
{
  // Deliberate: readSaId() says such a number "is still a number a person can
  // act on", the birthday does not depend on the checksum, and older and
  // naturalised numbers do fail it. Refusing would lock out real children.
  const bad = r({ idNumber: "1104075800089" });
  ok("it is accepted", bad.ok === true);
  ok("...with the birthday still read", bad.born === "2011-04-07");
  ok("...and the office told to look twice", bad.warning === "id_number_check_digit_failed");
  ok("a good number carries no warning", r({ idNumber: VALID_ID }).warning === undefined);
}

group("A fat-fingered year is caught");
{
  ok("the year 1901", r({ born: "1901-01-01" }).reason === "born_not_plausible_for_a_school_pupil");
  ok("a date in the future", r({ born: "2101-01-01" }).reason === "born_not_plausible_for_a_school_pupil");
  ok("a newborn", r({ born: "2026-06-01" }).reason === "born_not_plausible_for_a_school_pupil");
  ok("...and the window is the one the module publishes",
     PLAUSIBLE_YEARS.min === 3 && PLAUSIBLE_YEARS.max === 25);
  // A twelve-year-old is the point of the exercise and must not be caught by it.
  ok("a twelve-year-old is fine", r({ born: "2014-03-02" }).ok === true);
  ok("a school-leaver is fine", r({ born: "2008-03-02" }).ok === true);
}

group("The date must be written the one way the database reads");
{
  ok("day-first is refused", r({ born: "07/04/2011" }).reason === "born_must_be_yyyy_mm_dd");
  ok("...as is a month name", r({ born: "7 April 2011" }).reason === "born_must_be_yyyy_mm_dd");
}

group("Every refusal has words the office can read");
{
  /** @type {Set<string>} */
  const reasons = new Set();
  for (const input of [{}, { born: "07/04/2011" }, { born: "1901-01-01" },
                       { idNumber: "123" }, { born: "2012-01-01", idNumber: VALID_ID }]) {
    const out = r(input);
    if (out.ok === false) reasons.add(out.reason);
  }
  reasons.add("id_number_check_digit_failed");
  const missing = [...reasons].filter((x) => !BIRTH_DATE_MESSAGE[x]);
  ok(`all ${reasons.size} outcomes are spelled out`, missing.length === 0, missing.join(", "));
  // db/176 (Kameel, 26 Nov 2026, Q2): "Record it" after three refused tries
  // today; the same sentence whatever was typed, and no date in it.
  ok("three refused tries a day: said once, with no date and nothing of what is on file",
     /^Three dates of birth for him were refused today\. Try again tomorrow, or ask the school office\.$/.test(BIRTH_DATE_MESSAGE.born_tries_used ?? ""));
}

console.log("\n" + "─".repeat(52));
// An official is an adult: the same check, a wider window, its own reason.
{
  const adult = resolveBirthDate({ born: "1979-03-02" }, new Date("2026-09-16"), { plausible: PLAUSIBLE_YEARS_OFFICIAL, notPlausible: "born_not_plausible_for_an_official" });
  ok("a 47-year-old is a plausible official", adult.ok === true);
  ok("...and not a plausible pupil", resolveBirthDate({ born: "1979-03-02" }, new Date("2026-09-16")).ok === false);
  const child = resolveBirthDate({ born: "2014-03-02" }, new Date("2026-09-16"), { plausible: PLAUSIBLE_YEARS_OFFICIAL, notPlausible: "born_not_plausible_for_an_official" });
  ok("a twelve-year-old is refused as an official, with the official's reason", child.ok === false && child.reason === "born_not_plausible_for_an_official");
}

// db/173: the day he turns 18, as Postgres's majority_on() has it, and the
// import's test of a first date against the school's today.
{
  ok("18 years on", majorityOn("2008-11-25") === "2026-11-25");
  ok("29 February turns 18 on 28 February, as Postgres clamps it", majorityOn("2008-02-29") === "2026-02-28");
  ok("...and on 29 February in a leap year", majorityOn("2010-02-28") === "2028-02-28" && majorityOn("2012-02-29") === "2030-02-28");
  ok("18 today is 18", isEighteenOn("2008-11-25", "2026-11-25"));
  ok("18 tomorrow is not", !isEighteenOn("2008-11-26", "2026-11-25"));
  ok("19 is", isEighteenOn("2007-01-01", "2026-11-25"));
}

group("After a correction: the links the old date set, in the office's words (db/176)");
{
  const { bornLinkWords, BORN_LINKS_NOTE } = await import("../src/date-of-birth.mjs");
  const ahead = bornLinkWords({ guardianName: "Fake Mum", endsOn: "2027-03-02", why: "eighteenth_birthday", ofAgeOn: "2026-03-02" }, "2026-11-26");
  ok("a link ending ahead on the old 18th birthday", ahead === "Fake Mum's link ends on 2027-03-02: his 18th birthday by the old date. By the corrected date he is 18 on 2026-03-02.", ahead);
  const left = bornLinkWords({ guardianName: null, endsOn: "2026-11-16", why: "left_school", ofAgeOn: "2028-05-26" }, "2026-11-26");
  ok("a link that ended when he left school, unnamed", left.startsWith("A guardian's link ended on 2026-11-16: the day he left school") && /18 on 2028-05-26\.$/.test(left), left);
  // db/188 (the re-dating design §5.1): db/176's sentence is replaced; a
  // reopened link keeps her terms and her yes while the terms are current (§9 Q2).
  ok("the note no longer says nothing is changed", !/Nothing here changes a link/.test(BORN_LINKS_NOTE) && !/linking her again on People/.test(BORN_LINKS_NOTE));
  ok("...it says a sooner end has moved, a later one waits for the office",
     /ends sooner has already moved/.test(BORN_LINKS_NOTE) && /reopen it, or leave it ended with a reason/.test(BORN_LINKS_NOTE));
  ok("...and that a reopened link keeps her terms and her yes unless the terms have changed",
     /keeps the terms she agreed and her yes for his own sign-in, unless the terms have changed since/.test(BORN_LINKS_NOTE));
}

group("What the office saw, and the list after a correction (db/188)");
{
  const { seenAsked, BORN_SEEN, followupWords, FOLLOWUP_MESSAGE, BIRTH_DATE_MESSAGE } = await import("../src/date-of-birth.mjs");
  const today = "2026-12-04";
  ok("16 to 18 asks what was seen", seenAsked("2010-06-01", "2008-06-01", today));
  ok("an adult re-dated older within 60 days of 18 is asked too (db/190)", seenAsked("2008-06-01", "2008-01-01", today));
  ok("...and re-dated younger is not", !seenAsked("2008-01-01", "2008-06-01", today));
  ok("...and 18 within 60 days", seenAsked("2010-06-01", "2009-01-20", today) && seenAsked(null, "2009-02-02", today));
  ok("...not 18 in 61 days", !seenAsked("2010-06-01", "2009-02-03", today));
  ok("14 to 15 asks nothing", !seenAsked("2012-06-01", "2011-06-01", today));
  ok("29 February 2008 is 18 on 28 February 2026", seenAsked("2009-03-01", "2008-02-29", "2026-02-28") && seenAsked("2009-03-01", "2008-02-29", "2026-03-01"));
  ok("the three things seen", Object.keys(BORN_SEEN).join(",") === "id_document,birth_certificate,passport");
  ok("the door's two refusals have words", !!BIRTH_DATE_MESSAGE.seen_required && !!BIRTH_DATE_MESSAGE.seen_unknown);
  const base = { fullName: "Fake Pillay", guardianName: "Fake Mum" };
  const moved = followupWords({ ...base, what: "link_moved", beforeOn: "2027-06-01", afterOn: "2026-12-24" }, today);
  ok("a moved link is seen, and says both ends", moved.act === "seen" && /now ends on 2026-12-24, not 2027-06-01/.test(moved.line), moved.line);
  const dated = followupWords({ ...base, what: "link_moved", beforeOn: null, afterOn: "2026-12-14" }, today);
  ok("a leaver's link that had no end says the one it has (db/206)", dated.act === "seen" && /ends on 2026-12-14, by the date the office has confirmed\.$/.test(dated.line), dated.line);
  // db/206's three, in full words.
  const NOW = Date.parse("2026-12-24T08:00:00Z");
  const wordsOf = (/** @type {any} */ r, now = NOW) => followupWords({ ...base, ...r }, today, (d) => d, now);
  const seat = { what: "seat_waits", fixture: "Fake XI", fixtureOn: "2026-12-26", meetAt: "2026-12-26T11:30:00Z" };
  ok("a seat that waits: which seat, until when, and who is asked", wordsOf(seat).line
     === "Fake Pillay took his own seat on a lift to the fixture v Fake XI on 2026-12-26. By the corrected date it needs a parent's yes by 13:30 on Sat 26 Dec, or the seat ends. Asked: Fake Mum.", wordsOf(seat).line);
  ok("...inside a day of meeting, the office is told to phone", / Phone his parent or guardian now: Fake Mum\.$/.test(wordsOf(seat, Date.parse("2026-12-25T11:30:00Z")).line)
     && / Asked: Fake Mum\.$/.test(wordsOf(seat, Date.parse("2026-12-25T11:29:00Z")).line));
  ok("...with nobody linked who can answer, it says so", / No parent or guardian linked to him can answer: link one, or tell him the seat will end\.$/
     .test(wordsOf({ ...seat, guardianName: null }).line));
  ok("...and an evening lift is written on the Johannesburg clock and day", /by 00:15 on Sun 27 Dec,/.test(wordsOf({ ...seat, meetAt: "2026-12-26T22:15:00Z" }).line));
  ok("his own sign-in: what it waits for, and where the form is ticked", wordsOf({ what: "own_stamp_pending" }).line
     === "Fake Pillay's own sign-in waits for a parent's yes, or for the signed consent form. If the school has the form, tick \"The signed consent form is on file\" under \"His own sign-in\", on Edit Profile in Squad.");
  for (const [consent, name] of [["public_name", "his name on public pages"], ["passport", "his Passport going to another school or union"],
                                 ["scouting", "being seen by scouts"], ["health", "health monitoring"]]) {
    const w = wordsOf({ what: "consent_fell", consent, beforeOn: "2026-11-02" });
    ok(`a yes that fell is named: ${consent}`, w.line
       === `Fake Pillay: the yes for ${name}, given on 2026-11-02, no longer counts by the corrected date. He or his parent will be asked again.`, w.line);
  }
  for (const what of ["seat_waits", "own_stamp_pending", "consent_fell"]) {
    const w = followupWords({ ...base, what }, today);
    ok(`${what} is marked seen, and says nothing blank where the row says less`, w.act === "seen" && !/undefined|null|NaN/.test(w.line), w.line);
  }
  const reopen = followupWords({ ...base, what: "link_to_reopen", beforeOn: "2026-11-24", afterOn: "2028-06-01" }, today);
  ok("an ended link waits for a tap", reopen.act === "reopen" && /ended on 2026-11-24\. By the corrected date it should be open/.test(reopen.line), reopen.line);
  const later = followupWords({ ...base, what: "link_ends_later", beforeOn: "2027-06-01", afterOn: "2028-06-01" }, today);
  ok("a link that ends later waits for a tap too", later.act === "reopen" && /runs to 2028-06-01/.test(later.line), later.line);
  const sheet = followupWords({ fullName: "Fake Pillay", what: "sheet_withdrawn", fixture: "Fake XI", fixtureOn: "2026-12-12" }, today);
  ok("a sheet row withdrawn names the fixture, never the date of birth or a reason", sheet.act === "seen"
     && /taken off the sheet for Fake XI on 2026-12-12/.test(sheet.line) && /His coach was told to pick again\./.test(sheet.line)
     && !/born|reason/.test(sheet.line), sheet.line);
  const held = followupWords({ fullName: "Fake Pillay", what: "limits_held", beforeOn: "2012-06-01", afterOn: "2008-06-01" }, today);
  const waits = followupWords({ ...base, what: "link_waits_confirm", beforeOn: "2027-06-01", afterOn: "2026-11-01" }, today);
  ok("a shortening on an unconfirmed date waits for Confirm his date", waits.act === "confirm"
     && /would end on 2026-11-01 by the corrected date, not 2027-06-01\. It stays open until you confirm his date\./.test(waits.line), waits.line);
  ok("held limits wait for the office's own act, and name no date", held.act === "limits" && !/20\d\d/.test(held.line), held.line);
  const played = followupWords({ fullName: "Fake Pillay", what: "played_over_age", fixture: "Fake XI", fixtureOn: "2026-11-14", fixtureSide: "U14A" }, today);
  ok("a match played stands as scored", played.act === "seen" && /for U14A; by the corrected date he was over that side's age\. The match stands as scored\./.test(played.line), played.line);
  ok("every refusal of the two doors has words", ["not_permitted", "own_child", "superseded", "not_reopenable", "nothing_to_open",
     "act_required", "how_not_allowed", "reason_required", "reason_too_long", "last_verified_link"].every((k) => !!FOLLOWUP_MESSAGE[k]));
}

group("Slice 3: the words each person reads (db/190; the re-dating design §5)");
{
  const { previewWords, correctedWords, takenOffWords, shortDay, SIGNIN_WAITS, CORRECT_OWN_CHILD, DUTY_SIGNIN_CLOSED, LIMITS_FOLLOW } =
    await import("../src/date-of-birth.mjs");
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(new URL("../../../db/190_redating_slice3.sql", import.meta.url), "utf8");
  ok("the day as the notices write it", shortDay("2026-12-02") === "2 Dec" && shortDay("2027-01-15") === "15 Jan" && shortDay(null) === "");
  ok("the family's sentence, §5.1's words", correctedWords("2026-12-02", "Rohan")
     === "The school office corrected the date of birth on Rohan's record on 2 Dec. If the date on his record is wrong, tell the office.");
  ok("the boy's, about himself", correctedWords("2026-12-02", null)
     === "The school office corrected the date of birth on your record on 2 Dec. If the date on your record is wrong, tell the office.");
  ok("the coach's sheet: no reason, no date", takenOffWords("Rohan Pillay") === "Rohan Pillay was taken off this sheet. Pick again.");
  // The notices are written by the database: each of these words is there, so a screen and a notice never disagree.
  for (const [what, words] of /** @type {[string, string][]} */ ([
    ["the family's sentence", "' If the date on his record is wrong, tell the office.'"],
    ["the ended link's", "' By the corrected date he is 18, and your link to him has ended. If the date is wrong, tell the office.'"],
    ["the boy's", "'. If the date on your record is wrong, tell the office.'"],
    ["his sign-in waiting", SIGNIN_WAITS.replace("'", "''")],
    ["the side's", "'. Pick again.'"],
    ["the corrected day", "to_char(sa_date(c.at), 'FMDD Mon')"],
  ])) ok(`db/190 writes ${what} in these words`, sql.includes(words), words);
  ok("the screens' fixed words", CORRECT_OWN_CHILD === "Another person in the office corrects your own child's record."
     && DUTY_SIGNIN_CLOSED === "His own sign-in is closed" && LIMITS_FOLLOW === "His limits follow the corrected date");
  const full = previewWords({ linksEnd: ["Mrs Pillay"], signinCloses: true, sheetsOff: 2, linksWait: 1, guardiansTold: 2, boyTold: true, sidesTold: 2 });
  ok("the preview, §5.1's example", full.will === "This will end Mrs Pillay's link, close his own sign-in and take him off 2 team sheets."
     && full.waits === "1 link will wait for you.", JSON.stringify(full));
  ok("...and who is told, with no date and no reason", full.told === "Told, with no date and no reason: 2 guardians, him and the coaches of 2 sides.", String(full.told));
  const held2 = previewWords({ limitsHeld: true, playedOver: 1, signinOpens: true });
  ok("older: his sign-in opens, his limits wait, a match he played is listed",
     held2.will === "This will open his own sign-in." && held2.waits === "His bowling limits stay as they are until you say and 1 match he played is listed for you.",
     JSON.stringify(held2));
  ok("nothing else: said so", previewWords({}).will === "This changes nothing else on his record." && previewWords({}).told === null);
  ok("the same date", previewWords({ unchanged: true }).will === "That is the date already on record.");
  ok("no preview sentence carries a year", !/\d{4}/.test(Object.values(full).join(" ")));
}

console.log(`DATE OF BIRTH: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
