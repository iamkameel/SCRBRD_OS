/**
 * Team invite links, the client's pure part (lib/invites.js; INVITE_LINKS.md §3, §7, §10), in plain Node:
 * the address a link has, the text shared with it, which row a side shows, the token kept across Google's redirect,
 * and the bulk decline's "since". Also the two pages' sources: the join page asks for nothing but the school and
 * the side, and the share screen offers the coach no decline.
 *
 *   node apps/web/test/invites.test.mjs
 */
import { readFileSync } from "node:fs";
import { TOKEN, askedLine, coachSaid, posterDay, countsLine, dropForParent, dropToken, forIn, forParent, keepForParent, mayConfirmAt, endsLine, inviteUrl, inviteWords, keepToken, keptFor, keptToken, linkFor, parentUrl, posterUrl, schoolIn, shareMessage, sinceOf, tokenOf, whatsappUrl } from "../src/lib/invites.js";

let pass = 0, fail = 0;
const ok = (n, c, why = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, why); } };
const group = (t) => console.log("\n" + t);
const TOK = "AbCdEfGhIjKlMnOpQrStUv";

group("the address");
ok("a link's token is 22 base64url characters", TOKEN.test(TOK) && !TOKEN.test(TOK + "x") && !TOKEN.test("short"));
ok("/j/<token> names it, with or without a trailing slash", tokenOf(`/j/${TOK}`) === TOK && tokenOf(`/j/${TOK}/`) === TOK);
ok("anything else names none", tokenOf("/app") === null && tokenOf(`/j/${TOK}/x`) === null && tokenOf("/j/short") === null && tokenOf(undefined) === null);
ok("the URL is origin + /j/ + token, nothing of a school or a side", inviteUrl("https://scrbrd.app/", TOK) === `https://scrbrd.app/j/${TOK}`);

group("the poster's code, and his parent's");
{
  const S1 = "11111111-1111-1111-1111-111111111111", S2 = "22222222-2222-2222-2222-222222222222";
  ok("the day on it, in words, with no nought before the number", posterDay("2027-02-04") === "Thursday 4 February" && posterDay("2027-01-08") === "Friday 8 January" && posterDay(null) === "" && posterDay("4 Feb") === "");
  ok("how many have asked, and never who has not", askedLine(0) === "No boy has asked yet." && askedLine(1) === "1 boy has asked." && askedLine(12) === "12 boys have asked.");
  const said = ["not_matched", "no_date", "has_account"].map(coachSaid);
  ok("the coach's one answer for whatever does not match, and no reason in it", coachSaid("office_answers") === "SCRBRD can't match this one: the office will answer." && new Set(said).size === 1 && !/birth|date|name|account/i.test(coachSaid("office_answers") + said[0]));
  ok("the poster is a link of its own, held up for a boy", posterUrl(inviteUrl("https://scrbrd.app", TOK)) === `https://scrbrd.app/j/${TOK}?for=pupil`);
  ok("only two people are named by it", forIn("?for=pupil") === "pupil" && forIn("?for=parent") === "parent" && forIn("?for=staff") === null && forIn("") === null && forIn(undefined) === null);
  ok("his parent's is the same link, held up for her", parentUrl("https://scrbrd.app/", { schoolId: S1, token: TOK, teamCode: "U14A" }) === `https://scrbrd.app/j/${TOK}?for=parent&school=${S1}`);
  ok("...with the school beside it, for when the link has been stopped", forIn(`?for=parent&school=${S1}`) === "parent" && schoolIn(`?for=parent&school=${S1}`) === S1);
  ok("...and without it where the school isn't known", parentUrl("https://scrbrd.app", { schoolId: null, token: TOK, teamCode: "U14A" }) === `https://scrbrd.app/j/${TOK}?for=parent`
    && parentUrl("https://scrbrd.app", { schoolId: null, token: null, teamCode: null }) === "https://scrbrd.app/app?door=parent");
  ok("...or the school's own sign-up", parentUrl("https://scrbrd.app", { schoolId: S1, token: null, teamCode: null }) === `https://scrbrd.app/app?door=parent&school=${S1}`);
  ok("...and a token that is not one is never put in it", parentUrl("https://scrbrd.app", { schoolId: S1, token: "x?name=Thabo", teamCode: null }) === `https://scrbrd.app/app?door=parent&school=${S1}`);
  ok("the school is read from that address, and nothing else is", schoolIn(`?door=parent&school=${S1}`) === S1 && schoolIn("?school=Hilton") === null && schoolIn("") === null);
  const store = new Map(), was = globalThis.sessionStorage;
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, writable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) } });
  store.set("scrbrd:invite-for", "?for=parent");
  ok("whom it was for counts only beside a token", keptFor() === null && (keepToken(TOK), keptFor() === "parent"));
  keepForParent(/** @type {any} */ ({ schoolId: S1, token: TOK, teamCode: "U14A", name: "Thabo" }));
  ok("the link he came through is kept for her, and nothing of him with it", forParent(S1).token === TOK && !/Thabo/.test([...store.values()].join()));
  ok("...for that school alone", forParent(S2).token === null && forParent(S2).schoolId === S2);
  dropForParent();
  ok("...until he signs out", forParent(S1).token === null);
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, writable: true, value: was });
}

group("what is shared");
const msg = shareMessage("U14A", "Hilton College");
const wa = whatsappUrl(msg, inviteUrl("https://scrbrd.app", TOK));
ok("WhatsApp: wa.me/?text= and the encoded message and URL", wa.startsWith("https://wa.me/?text=") && decodeURIComponent(wa.slice("https://wa.me/?text=".length)) === `${msg} https://scrbrd.app/j/${TOK}`);
ok("the message names the side and the school, and no person", /U14A/.test(msg) && /Hilton College/.test(msg) && !/coach/i.test(msg));

group("a side's link");
const rows = [
  { teamCode: "U14A", state: "ended", madeAt: "2026-12-01" }, { teamCode: "U14A", state: "live" },
  { teamCode: "U15A", state: "withdrawn" }, { teamCode: "U15B", state: "paused" },
];
ok("the live one wins over an older ended one", linkFor(rows, "U14A")?.state === "live");
ok("a paused one is shown", linkFor(rows, "U15B")?.state === "paused");
ok("an ended one is the last, where nothing is live", linkFor(rows, "U15A")?.state === "withdrawn");
ok("no row, no link", linkFor(rows, "U16A") === null && linkFor(null, "U16A") === null);
ok("the counts line names nobody", countsLine({ requests: 3, waiting: 1, claims: 2, follows: 4 }) === "3 requests · 1 waiting · 2 pupil claims · 4 follows");
ok("the end date reads in words", endsLine("2026-12-14") === "14 Dec 2026" && endsLine(null) === null && endsLine("x") === null);

group("who may confirm (D5)");
const asg = (role, team = "U14A", school = "s1") => [{ role, team, school }];
ok("the coach of the side", mayConfirmAt(asg("coach"), "s1", "U14A"));
ok("not the team manager, who makes and shares the link", !mayConfirmAt(asg("teammanager"), "s1", "U14A"));
ok("not an assistant coach, a parent, or a coach of another side or school", !mayConfirmAt(asg("assistantcoach"), "s1", "U14A") && !mayConfirmAt(asg("guardian"), "s1", "U14A")
   && !mayConfirmAt(asg("coach", "U15A"), "s1", "U14A") && !mayConfirmAt(asg("coach", "U14A", "s2"), "s1", "U14A") && !mayConfirmAt(null, "s1", "U14A"));

group("words and the bulk decline");
ok("a route's own sentence is shown", inviteWords({ detail: "Choose a boy who is on your side now." }) === "Choose a boy who is on your side now.");
ok("without one, a plain sentence by status", inviteWords({ status: 403 }) === "You cannot do that for this side." && /could not/.test(inviteWords({})));
ok("since: a day becomes an instant; a bad day is none", /^\d{4}-\d{2}-\d{2}T/.test(sinceOf("2026-12-01")) && sinceOf("") === null && sinceOf("01/12/2026") === null);

group("the token across Google's redirect");
const store = new Map();
globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
keepToken("not a token"); ok("a malformed token is not kept", keptToken() === null);
keepToken(TOK); ok("a token is kept", keptToken() === TOK);
dropToken(); ok("and dropped", keptToken() === null);
globalThis.sessionStorage = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
ok("a browser with storage blocked is not an error", (keepToken(TOK), keptToken() === null) && (dropToken(), true));

group("the screens, from their source");
const join = readFileSync(new URL("../src/auth/JoinLink.jsx", import.meta.url), "utf8");
ok("the join page draws the school, the side and the sign-in", /join-link-school/.test(join) && /join-link-side/.test(join) && /Sign in with Google/.test(join));
ok("...and no child, coach, count or crest", !/childName|player|coach|follows|requests|crest|logo/i.test(join.replace(/Ask your coach for a new one/g, "").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "")));
const share = readFileSync(new URL("../src/views/inviteLinks.jsx", import.meta.url), "utf8");
ok("the share screen draws the QR from lib/qr.js, with Copy and WhatsApp", /<QrCode url=\{url\}/.test(share) && /qrPath\(qrMatrix/.test(readFileSync(new URL("../src/ui/qrCode.jsx", import.meta.url), "utf8")) && /invite-copy/.test(share) && /invite-whatsapp/.test(share));
ok("the coach is offered Confirm, never a decline (D5); the bulk decline is the office's", /invite-confirm-/.test(share) && !/invite-request-decline|request-decline/.test(share) && /isOffice && row\.requests/.test(share));

const { holdsAtSide } = await import("../src/lib/held.js");
const u14a = [{ role: "coach", school: "s1", team: "U14A" }], office = [{ role: "schooladmin", school: "s1", team: null }];
ok("a coach is offered his own side's link, and no other side's or school's", holdsAtSide("coach", "team.invite", "s1", "U14A", u14a) && !holdsAtSide("coach", "team.invite", "s1", "U14B", u14a) && !holdsAtSide("coach", "team.invite", "s2", "U14A", u14a) && !holdsAtSide("coach", "team.invite", null, "U14A", u14a));
ok("the office is offered every side's of its school, and none of another's", holdsAtSide("schooladmin", "team.invite", "s1", "U14B", office) && !holdsAtSide("schooladmin", "team.invite", "s2", "U14B", office));
const { stateWords } = await import("../src/lib/pupilClaim.js");
ok("both have said yes: he is told the school is next, and an unrecognised asker reads nothing of a parent", /The school is next/.test(stateWords({ state: "school_next", schoolName: "X" }).title) && !/parent/i.test(JSON.stringify(stateWords({ state: "with_office", schoolName: "X" }))));

group("his two words (db/252)");
const { READ_THEM, WORDS, bothWords, couldBe, missWords, pickWord } = await import("../src/lib/twoWords.js");
{
  const sql = readFileSync(new URL("../../../db/252_sign_up_day.sql", import.meta.url), "utf8");
  const held = [...(/FUNCTION pupil_words\(\)[\s\S]*?ARRAY\[([\s\S]*?)\]/.exec(sql)?.[1] ?? "").matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
  ok("the list a phone offers is the database's, word for word", held.length >= 60 && JSON.stringify(held) === JSON.stringify(WORDS), `${held.length} ${WORDS.length}`);
  ok("no word is twice there, or starts another", new Set(WORDS).size === WORDS.length && !WORDS.some((a) => WORDS.some((b) => a !== b && b.startsWith(a))));
  ok("both are taken in either order and however they are typed", bothWords(" River -  TIGER ") === "river tiger" && bothWords("river") === null && bothWords("river river") === null && bothWords("river tigress") === null && bothWords("") === null);
  ok("two letters offer a few to tap, and what is tapped goes in", couldBe("ri").join() === "river" && pickWord("ri", "river") === "River " && pickWord("River ti", "tiger") === "River Tiger" && couldBe("River ").length === 0 && couldBe("").length === 0);
  ok("every field that takes them says how", READ_THEM === "Read them off his phone yourself. If he rings you, be sure it's his voice. Never take them by message."
    && ["ui/twoWords.jsx"].every((f) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8").includes("hint = READ_THEM"))
    && ["views/pupilClaims.jsx", "views/boysToConfirm.jsx", "views/family/signinAsk.jsx"].every((f) => !/<TwoWords[^>]*hint=/.test(readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8"))));
  ok("a miss says what is left, and the third whose it is", /One more try/.test(missWords({ reason: "words_wrong", tries: 1 })) && /school office/.test(missWords({ reason: "words_used_up", tries: 0 })) && missWords({ reason: "office_answers" }) === null);
  const { yearChoices } = await import("../src/lib/pupilClaim.js");
  ok("his year is one of a list, his side first where the poster has one", yearChoices("U14A")[0] === "U14A" && yearChoices(null).length === 12 && yearChoices(null)[9] === "Grade 10");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
