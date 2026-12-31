#!/usr/bin/env node
/** A boy with no email: the words on his phone and his parent's (lib/boysPhone.js, db/264). Invented names. */
import assert from "node:assert/strict";
import { CODE_ENDED, LET_HIM, officeWords, afterAdded, afterYes, codeIn, countdown, herRefusal, herWords, missedWords, phoneStateWords, phoneUrl, pinWords, posterWords, startOver, startWords } from "../src/lib/boysPhone.js";

let pass = 0;
const it = (name, fn) => { try { fn(); pass++; } catch (e) { console.log("  ✗", name, "—", e.message); process.exitCode = 1; } };
const CODE = "A".repeat(91), no = (code, status = 409) => ({ code, status });

it("her code is behind the #, and only a code is read off it", () => {
  const u = new URL(phoneUrl("https://scrbrd.example", CODE));
  assert.deepEqual([u.pathname, u.search, codeIn(u.hash)], ["/phone", "", CODE]);
  for (const h of ["", "#", "#short", `#${CODE}/x`, `#${"A".repeat(201)}`, null]) assert.equal(codeIn(h), null);
});
it("an ended code, no signal, and a wait each say so; only the first takes the button away", () => {
  assert.equal(startWords(no("code_ended")), CODE_ENDED);
  assert.match(startWords({}), /signal/);
  assert.match(startWords(no("rate_limited", 429)), /Wait a minute/);
  assert.deepEqual([startOver(no("code_ended")), startOver({}), startOver(no("rate_limited", 429)), startOver(no("x", 500))], [true, false, false, false]);
});
it("his PIN: the goes left, one of them, the lock and a removed phone", () => {
  assert.deepEqual(pinWords(null), { says: null, type: true, gone: false });
  assert.equal(pinWords({ why: "pin_wrong", tries: 4 }).says, "Not right. 4 goes left.");
  assert.equal(pinWords({ why: "pin_wrong", tries: 1 }).says, "Not right. 1 go left.");
  assert.deepEqual(pinWords({ why: "pin_locked" }), { says: "Too many wrong goes. Ask your parent for a new PIN, or go to the school office.", type: false, gone: false });
  assert.equal(pinWords({ why: "pin_not_set" }).type, false);
  assert.deepEqual([pinWords({ why: "phone_removed" }).type, pinWords({ why: "phone_removed" }).gone], [false, true]);
});
it("a PIN of his own at the office: chosen, refused, waiting for a second person, or too late", () => {
  assert.deepEqual([pinWords({ why: "pin_choose" }).choose, pinWords({ why: "pin_weak" }).choose, pinWords({ why: "pin_second" }).choose], [true, true, undefined]);
  assert.match(pinWords({ why: "pin_weak" }).says, /harder to guess/);
  assert.equal(pinWords({ why: "pin_second" }).type, false);
  assert.match(pinWords({ why: "pin_needed", late: true }).says, /ten minutes ended/);
  assert.deepEqual([pinWords({ why: "pin_needed", late: true }).type, pinWords({ why: "pin_locked", late: true }).type], [true, false]);
  assert.match(LET_HIM(false), /parents have been told/); assert.match(LET_HIM(true), /second person/);
  assert.match(officeWords(no("not_here", 422)), /Tick/); assert.match(officeWords({}), /signal/);
});
it("another phone of his: its two words, or somebody has to say that it is his", () => {
  assert.deepEqual([pinWords({ why: "phone_waits", words: "river lemon" }).words, pinWords({ why: "phone_waits" }).type, pinWords({ why: "phone_waits" }).gone], ["river lemon", false, false]);
  assert.match(pinWords({ why: "phone_waits" }).says, /mum or dad\. Don't send them to anybody\./);
  assert.deepEqual([pinWords({ why: "phone_asked" }).type, pinWords({ why: "phone_asked" }).gone], [false, false]);
  assert.equal(herWords(no("two_phones"), "Sipho"), "He has two phones. Remove one first.");
  assert.match(afterAdded("Sipho", false), /with his PIN\. His other parents and the school office have been told\./); assert.match(afterAdded("Sipho", true), /his new PIN/);
});
it("whom he shows his words to is the one who has not answered", () => {
  const at = (state, phone) => { const w = phoneStateWords({ state, phone, schoolName: "Hilton College" }); return w && `${w.title} ${w.line}`; };
  assert.match(at("with_office", "words"), /mum or dad\. Don't send them to anybody\./);
  assert.match(at("with_office", "pin"), /Your parent has said yes\. .*office/);
  assert.match(at("with_office", "school_first"), /Your school answers this one first\./);
  assert.match(at("recognised", "words"), /Your school has said yes\..*mum or dad/);
  assert.equal(at("open", "pin"), null);
  assert.match(at("with_office", "poster"), /your coach or the school office\. Tonight, show them to your mum or dad too/);
  for (const state of ["recognised", "school_next"]) assert.match(at(state, "second"), /Your school has said yes\. .*a second person at your school/, state);
  assert.equal(at("school_next", "pin"), null);
});
it("hers: every refusal in words, an unknown one as a try again", () => {
  assert.equal(herWords(no("has_a_sign_in"), "Sipho"), "He already has a sign-in.");
  assert.match(herWords(no("no_date_of_birth"), "Sipho"), /no date of birth for Sipho/);
  assert.equal(herWords(no("something_new"), "Sipho"), "That did not go through. Try again.");
  assert.equal(herRefusal("something_new", "Sipho"), null);
  assert.equal(missedWords({ tries: 2 }), "Those aren't the words on his phone. 2 goes left.");
  assert.equal(missedWords({ tries: 0 }), "The office answers now.");
  assert.match(afterYes("Sipho", false), /The school has to see his phone too/);
  assert.match(afterYes("Sipho", true), /page is open/);
});
it("the poster: each refusal in words, and never whether his name is on a list", () => {
  assert.match(posterWords(no("poster_day")), /only on the day printed on it/);
  assert.match(posterWords(no("sent_too_often")), /four times today/);
  assert.equal(posterWords(no("not_on_list")), posterWords(no("anything")));
  assert.match(posterWords({}), /Check your signal/);
});
it("ten minutes, counted down to nothing and not past it", () => {
  assert.deepEqual([600000, 599001, 61000, 900, 0, -5000].map(countdown), ["10:00", "10:00", "1:01", "0:01", "0:00", "0:00"]);
});
console.log(`boys-phone: ${pass} passed${process.exitCode ? ", some failed" : ""}`);
