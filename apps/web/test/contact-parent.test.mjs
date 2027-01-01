#!/usr/bin/env node
/**
 * "Contact the parent" (docs/design/PARENT_UNANSWERED.md §(c); Kameel, 16 Dec, Q8 and "Call the parent could also
 * be message parent"): who is offered the door, what the server refuses and what it logs, and the sheet's words.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/contact-parent.test.mjs
 */
import { readFileSync } from "node:fs";
import { roleGrants } from "@scrbrd/policy/roles";
import { AFTER_WORDS, CONTACT_CAPABILITY, contactDoorWords, contactMessage, contactTargets, contactFixtureWords, internationalDigits, mayContactParents,
  relationWords, schoolShort, sheetLead, smsHref, telHref, whatsappHref } from "../src/lib/contactParent.js";
import { needsYouRows } from "../src/views/needsyou.jsx";
import { CONTACT_CHANNELS, CONTACT_WHY, SIDE_STAFF_ROLES, callName, contactParentOpen, contactParentTap, sideStaff } from "../../../services/api/write/contacts-api.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [d] */
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

const HIL = "hil", KES = "kes";
const A = (/** @type {string} */ role, /** @type {string} */ school, /** @type {string | null} */ team = null, o = {}) => ({ role, school, team, ...o });
const SIDE = { school: HIL, team: "U15A" };

group("A. Who is offered the door: the side's coach, assistant coach and team manager; nobody else");
{
  ok("the three side roles hold player.emergency.read today (roles.mjs), the read the sheet rests on",
     ["coach", "assistantcoach", "teammanager"].every((r) => roleGrants(r, CONTACT_CAPABILITY)) && CONTACT_CAPABILITY === "player.emergency.read");
  ok("the coach, the assistant coach and the team manager of U15A: yes",
     ["coach", "assistantcoach", "teammanager"].every((r) => mayContactParents([A(r, HIL, "U15A")], SIDE)));
  const no = {
    "another side's coach": [A("coach", HIL, "U14B")],
    "another school's U15A coach": [A("coach", KES, "U15A")],
    "a school-wide coach (his rows stay counts)": [A("coach", HIL)],
    "the director of sport": [A("directorofsport", HIL)],
    "a parent of a boy on the side": [A("guardian", HIL, null, { subjects: ["b1"] })],
    "a pupil on the side": [A("player", HIL, "U15A")],
    "a pupil's own sign-in": [A("selfaccess", HIL, null, { subjects: ["b1"] })],
    "a spectator": [A("spectator", HIL)],
    "a coach for one fixture only": [A("coach", HIL, "U15A", { fixture: "f1" })],
    "a coach whose assignment names people": [A("coach", HIL, "U15A", { subjects: ["b1"] })],
    "nobody signed in": null,
  };
  for (const [who, as] of Object.entries(no)) ok(`${who}: no`, !mayContactParents(as, SIDE));
  ok("a group with no team or school offers nothing", !mayContactParents([A("coach", HIL, "U15A")], { school: HIL, team: null }) && !mayContactParents([A("coach", HIL, "U15A")], null));

  const readiness = [
    { playerId: "b1", name: "Thabo Bekker", team: "U15A", declaredStatus: null, reason: "A family funeral", note: "hamstring" },
    { playerId: "b2", name: "Rohan Pillay", team: "U15A", declaredStatus: null },
    { playerId: "b3", name: "Sam Answered", team: "U15A", declaredStatus: "available" },
    { playerId: "x1", name: "Other Team", team: "U14B", declaredStatus: null }];
  const s7 = { id: "m1:S7", rule: "S7", state: "open", count: 2, fact: "2 have not answered", action: { kind: "side", label: "Open the side", matchId: "m1" } };
  const boys = contactTargets(s7, readiness, SIDE, [A("teammanager", HIL, "U15A")]);
  ok("the boys offered are the S7 set, the side's own with no answer, by id and name only",
     JSON.stringify(boys) === JSON.stringify([{ id: "b1", name: "Thabo Bekker" }, { id: "b2", name: "Rohan Pillay" }]), boys);
  ok("...never a reason or a note", !/funeral|hamstring/.test(JSON.stringify(boys)));
  ok("...no door on another rule's row, a row the set cannot account for, or a reader who is not offered it",
     contactTargets({ ...s7, rule: "S3" }, readiness, SIDE, [A("coach", HIL, "U15A")]) === null
     && contactTargets({ ...s7, count: 3 }, readiness, SIDE, [A("coach", HIL, "U15A")]) === null
     && contactTargets(s7, null, SIDE, [A("coach", HIL, "U15A")]) === null
     && contactTargets(s7, readiness, SIDE, [A("coach", HIL, "U14B")]) === null
     && contactTargets(s7, readiness, SIDE, [A("guardian", HIL, null, { subjects: ["b1"] })]) === null);
  ok("the door's words: 'Contact the parent', 'Contact the parents'", contactDoorWords(1) === "Contact the parent" && contactDoorWords(2) === "Contact the parents");

  // Today's Needs you: the row carries the boys for his own side's coach, and nothing for anybody else.
  const q = { offices: [], results: null, potm: null, readsOf: (/** @type {string} */ id) => (id === "m1" ? { readiness } : null),
    groups: [{ id: "m1", school: HIL, team: "U15A", end: "home", mayStatus: true, label: "U15A v Kearsney", rows: [s7] }] };
  const his = needsYouRows(/** @type {any} */ (q), [A("coach", HIL, "U15A")]);
  ok("Needs you: his own side's S7 row is named and carries the two boys", his[0]?.named === true && his[0]?.contact?.length === 2 && his[0].fact === "Thabo Bekker and Rohan Pillay have not answered", his[0]);
  for (const [who, as] of /** @type {[string, any[]][]} */ ([["the director", [A("directorofsport", HIL)]], ["another side's coach", [A("coach", HIL, "U14B")]],
    ["a parent", [A("guardian", HIL, null, { subjects: ["b1"] })]], ["a spectator", [A("spectator", HIL)]]])) {
    const rows = needsYouRows(/** @type {any} */ (q), as);
    ok(`Needs you: ${who} gets no door (and no names)`, rows.every((r) => !r.contact && !r.named), rows);
  }
  const src = readFileSync(new URL("../src/views/needsyou.jsx", import.meta.url), "utf8");
  ok("the door is a button of its own beside the row's (44px), and the sheet is lazy-loaded",
     /data-testid="needs-you-contact"/.test(src) && /minHeight: `\$\{T\.floor\.target\}px`/.test(src) && /lazyAgain\(\(\) => import\("\.\/ContactParentSheet\.jsx"\)/.test(src)
     && !/^import .*ContactParentSheet/m.test(src));
}

group("B. The server: the read's own gate, on his side and not as his family, and every opening and tap logged");
{
  const P = "11111111-1111-4111-8111-111111111111", M = "22222222-2222-4222-8222-222222222222", S = "33333333-3333-4333-8333-333333333333";
  const boyRow = (o = {}) => ({ player_id: P, full_name: "Thabo Bekker", known_as: null, school_id: S, team_code: "U15A", may: true, cuts_ok: true, match_id: M, starts_at: "2026-12-19T06:00:00Z",
    side_ok: true, opponent: "Kearsney College", school_name: "Hilton College", answered: false, ...o });
  const COACH = [{ role: "coach", school_id: S, team_code: "U15A", fixture_id: null, subjects: 0 }];
  const CONTACTS = [{ priority: 1, name: "Nomsa Bekker", relationship: "mother", phone: "082 000 0005", phone_alt: null },
    { priority: 2, name: "Sipho Bekker", relationship: "father", phone: "+27 83 000 0006", phone_alt: "031 000 0007" }];
  /** A client that answers each query by what it asks, and keeps the log. @param {{boy?: any, mine?: any[], contacts?: any[]}} o */
  const fake = ({ boy = boyRow(), mine = COACH, contacts = CONTACTS } = {}) => {
    /** @type {{sql: string, params: any[]}[]} */ const asked = [];
    return { asked, query: async (/** @type {string} */ sql, /** @type {any[]} */ params = []) => {
      asked.push({ sql, params });
      if (/from player p/.test(sql)) return { rows: boy ? [boy] : [] };
      if (/from role_assignment a/.test(sql)) return { rows: mine };
      if (/from emergency_contact c/.test(sql)) return { rows: contacts };
      if (/from app_user/.test(sql)) return { rows: [{ name: "Sipho Dube" }] };
      return { rows: [] };
    } };
  };
  const logs = (/** @type {ReturnType<typeof fake>} */ c) => c.asked.filter((q) => /log_restricted_read/.test(q.sql));
  const reads = (/** @type {ReturnType<typeof fake>} */ c) => c.asked.filter((q) => /from emergency_contact c/.test(q.sql));
  const refused = async (/** @type {() => Promise<any>} */ f) => { try { await f(); return null; } catch (/** @type {any} */ e) { return { status: e.status, code: e.message }; } };

  const c = fake();
  const out = await contactParentOpen(c, P, M);
  ok("the gate is the read's own question: app_can('player.emergency.read', his school, his team, him)",
     /app_can\('player\.emergency\.read', p\.school_id, p\.team_code, p\.id/.test(c.asked[0].sql) && c.asked[0].params[0] === P && c.asked[0].params[1] === M);
  ok("...and the fixture must be his side's, at either end (db/191)", /m\.away_school_id = p\.school_id and m\.away_team_code is not distinct from p\.team_code/.test(c.asked[0].sql));
  ok("the coach of his side gets his live numbers, in order, with name and relation",
     out.contacts.length === 2 && out.contacts[0].name === "Nomsa Bekker" && out.contacts[0].relationship === "mother" && out.contacts[1].phoneAlt === "031 000 0007");
  ok("...the numbers are read under emergency_contact's own policy, live rows only", reads(c).length === 1 && /c\.active/.test(reads(c)[0].sql));
  ok("...never the email or the note", !/c\.email|c\.note/.test(reads(c)[0].sql) && !("email" in out.contacts[0]) && !("note" in out.contacts[0]));
  const l = logs(c);
  ok("ONE log row for the opening: contact_parent, [the boy, the fixture], the columns that came back and the why, at his school",
     l.length === 1 && l[0].params[0] === "contact_parent" && JSON.stringify(l[0].params[1]) === JSON.stringify([P, M])
     && JSON.stringify(l[0].params[2]) === JSON.stringify(["name", "relationship", "phone", "phone_alt", CONTACT_WHY]) && l[0].params[3] === S, l[0]?.params);
  const noAlt = fake({ contacts: [CONTACTS[0]] });
  await contactParentOpen(noAlt, P, M);
  ok("...phone_alt is logged only when one is stored", JSON.stringify(logs(noAlt)[0].params[2]) === JSON.stringify(["name", "relationship", "phone", CONTACT_WHY]), logs(noAlt)[0]?.params);
  ok("...the why is 'availability_unanswered'", CONTACT_WHY === "availability_unanswered");
  ok("...written through log_restricted_read() (db/08, db/22): who and when are the session's, never sent from here",
     /select log_restricted_read\(\$1, \$2::uuid\[\], \$3::text\[\], \$4::uuid\)/.test(l[0].sql));
  ok("the words a message needs: the boy's first name, the coach's first name, his side and school, the fixture",
     out.boy.firstName === "Thabo" && out.sender.firstName === "Sipho" && out.fixture.team === "U15A" && out.fixture.school === "Hilton College" && out.fixture.opponent === "Kearsney College");

  const none = fake({ contacts: [] });
  await contactParentOpen(none, P, M);
  ok("an opening with no number on record is still logged, with the why alone", logs(none).length === 1 && JSON.stringify(logs(none)[0].params[2]) === JSON.stringify([CONTACT_WHY]));

  /** @type {[string, Parameters<typeof fake>[0], {status: number, code: string}][]} */
  const cases = [
    ["a boy the caller cannot see (no row)", { boy: null }, { status: 403, code: "not_permitted" }],
    ["another side's coach: app_can says no", { boy: boyRow({ may: false }), mine: [{ role: "coach", school_id: S, team_code: "U14B", fixture_id: null, subjects: 0 }] }, { status: 403, code: "not_permitted" }],
    ["his parent: app_can says yes (her own child), but she holds it as family", { mine: [{ role: "guardian", school_id: S, team_code: null, fixture_id: null, subjects: 1 }] }, { status: 403, code: "not_permitted" }],
    ["a pupil: no grant", { boy: boyRow({ may: false }), mine: [{ role: "player", school_id: S, team_code: "U15A", fixture_id: null, subjects: 0 }] }, { status: 403, code: "not_permitted" }],
    ["a spectator: no grant", { boy: boyRow({ may: false }), mine: [{ role: "spectator", school_id: S, team_code: null, fixture_id: null, subjects: 0 }] }, { status: 403, code: "not_permitted" }],
    ["the director of sport: app_can says yes school-wide, but he is not the side's staff", { mine: [{ role: "directorofsport", school_id: S, team_code: null, fixture_id: null, subjects: 0 }] }, { status: 403, code: "not_permitted" }],
    ["the physio (medical): app_can says yes, not the side's staff", { mine: [{ role: "medical", school_id: S, team_code: null, fixture_id: null, subjects: 0 }] }, { status: 403, code: "not_permitted" }],
    ["a superadmin (the owner's key): platform-wide, refused here", { boy: boyRow({ cuts_ok: false }), mine: [{ role: "superadmin", school_id: null, team_code: null, fixture_id: null, subjects: 0 }] }, { status: 403, code: "not_permitted" }],
    ["a support session as the side's coach: refused, as the taken-off list is (db/190)", { boy: boyRow({ cuts_ok: false }) }, { status: 403, code: "not_permitted" }],
    ["a suspended coach: his assignment is left out by the query (assignment_suspended), so none is left", { mine: [] }, { status: 403, code: "not_permitted" }],
    ["a school-wide coach (no team)", { mine: [{ role: "coach", school_id: S, team_code: null, fixture_id: null, subjects: 0 }] }, { status: 403, code: "not_permitted" }],
    ["a coach for one fixture only", { mine: [{ role: "coach", school_id: S, team_code: "U15A", fixture_id: M, subjects: 0 }] }, { status: 403, code: "not_permitted" }],
    ["a coach whose assignment names people", { mine: [{ role: "coach", school_id: S, team_code: "U15A", fixture_id: null, subjects: 2 }] }, { status: 403, code: "not_permitted" }],
    ["a fixture his side does not play", { boy: boyRow({ side_ok: false }) }, { status: 404, code: "not_his_fixture" }],
    ["a fixture the caller cannot see", { boy: boyRow({ match_id: null, side_ok: null }) }, { status: 404, code: "not_his_fixture" }],
    ["he has answered since the row was drawn", { boy: boyRow({ answered: true }) }, { status: 409, code: "already_answered" }],
  ];
  for (const [who, o, want] of cases) {
    const f = fake(o);
    const got = await refused(() => contactParentOpen(f, P, M));
    ok(`${who}: ${want.status} ${want.code}, no number read and nothing logged`, got?.status === want.status && got?.code === want.code && reads(f).length === 0 && logs(f).length === 0, got);
  }
  ok("ids that are not ids are refused before anything is asked", (await refused(() => contactParentOpen(fake(), "x", M)))?.status === 403);
  const at = { school: S, team: "U15A" };
  const as = (/** @type {string} */ role, o = {}) => [{ role, school_id: S, team_code: "U15A", fixture_id: null, subjects: 0, ...o }];
  ok("side staff mirrors the screen: the coach, assistant and team manager of his side, at his school, for his team, and nobody else",
     JSON.stringify(SIDE_STAFF_ROLES) === JSON.stringify(["coach", "assistantcoach", "teammanager"])
     && SIDE_STAFF_ROLES.every((role) => sideStaff(as(role), at))
     && ["directorofsport", "schooladmin", "medical", "superadmin", "guardian", "selfaccess", "player", "spectator"].every((role) => !sideStaff(as(role), at))
     && !sideStaff(as("coach", { team_code: "U14B" }), at) && !sideStaff(as("coach", { team_code: null }), at)
     && !sideStaff(as("coach", { school_id: null }), at) && !sideStaff(as("coach", { school_id: "other" }), at)
     && !sideStaff(as("coach", { fixture_id: M }), at) && !sideStaff(as("coach", { subjects: 1 }), at)
     && !sideStaff(as("coach"), { school: S, team: null }));
  const gate = fake();
  await contactParentOpen(gate, P, M);
  const mineSql = gate.asked.find((x) => /from role_assignment a/.test(x.sql))?.sql ?? "";
  ok("...live on the SA clock, and never a suspended assignment (as app_can asks)", /sa_today\(\)/.test(mineSql) && !/current_date/.test(mineSql) && /not assignment_suspended\(a\.id\)/.test(mineSql));
  ok("...and never the owner's key, a platform-wide reader, a support session or a pad (lift_cuts_ok's test)",
     /app_support_access_id\(p\.school_id\) is null\s+and not app_is_platform_wide\(\) and not coalesce\(app_pad_scoped\(\), false\)\) as cuts_ok/.test(gate.asked[0].sql));

  // The taps.
  ok("the channels are Call, SMS, WhatsApp and copy", JSON.stringify(CONTACT_CHANNELS) === JSON.stringify(["call", "sms", "whatsapp", "copy"]));
  for (const ch of CONTACT_CHANNELS) {
    const t = fake();
    await contactParentTap(t, P, M, ch, ch === "call" ? "phone_alt" : "phone");
    const tl = logs(t);
    ok(`a ${ch} tap: one row, contact_parent.${ch}, [the boy, the fixture], the number tapped and the why`,
       tl.length === 1 && tl[0].params[0] === `contact_parent.${ch}` && JSON.stringify(tl[0].params[1]) === JSON.stringify([P, M])
       && JSON.stringify(tl[0].params[2]) === JSON.stringify([ch === "call" ? "phone_alt" : "phone", CONTACT_WHY]) && reads(t).length === 0, tl[0]?.params);
  }
  const bad = fake();
  ok("an unknown channel is refused, nothing logged", (await refused(() => contactParentTap(bad, P, M, "email")))?.code === "channel_invalid" && logs(bad).length === 0);
  const parentTap = fake({ mine: [{ role: "guardian", school_id: S, team_code: null, fixture_id: null, subjects: 1 }] });
  ok("a tap is gated like the opening: a parent is refused, nothing logged", (await refused(() => contactParentTap(parentTap, P, M, "call")))?.status === 403 && logs(parentTap).length === 0);
  const late = fake({ boy: boyRow({ answered: true }) });
  await contactParentTap(late, P, M, "call");
  ok("...but not refused once he has answered: the call may already be ringing", logs(late).length === 1);

  const server = readFileSync(new URL("../../../services/api/server.mjs", import.meta.url), "utf8");
  ok("the numbers are answered with Cache-Control: no-store", /const NO_STORE_ROUTES = new Set\(\[[^\]]*contactParent\.open/.test(server)
     && server.indexOf("const contactParent = ") < server.indexOf("const NO_STORE_ROUTES"));
  ok("the routes: GET opens, POST logs a tap, both under /api/matches/:id/contact-parent/:boy",
     /contact-parent\\\/\(\[0-9a-f-\]\{36\}\)\$\/, "GET",  contactParent\.open\]/.test(server) && /"POST", contactParent\.tap\]/.test(server));
  const api = readFileSync(new URL("../../../services/api/write/contacts-api.mjs", import.meta.url), "utf8");
  ok("no write but the log: the module's new half inserts and updates nothing", !/insert into|update [a-z_]+ set/i.test(api.slice(api.indexOf("Contact the parent (docs/design"))));
}

group("C. The sheet's words and links");
{
  const fx = { opponent: "Kearsney College", startsAt: "2026-12-19T06:00:00Z", team: "U15A", school: "Hilton College" };
  ok("the fixture: 'v Kearsney College, Sat 19 Dec'", contactFixtureWords(fx) === "v Kearsney College, Sat 19 Dec", contactFixtureWords(fx));
  ok("the lead: '{Name} hasn't answered for {fixture}. Contact a parent:'",
     sheetLead("Thabo Bekker", fx) === "Thabo Bekker hasn't answered for v Kearsney College, Sat 19 Dec. Contact a parent:", sheetLead("Thabo Bekker", fx));
  const msg = contactMessage({ sender: "Sipho", team: "U15A", school: "Hilton College", boyFirst: "Thabo", fixture: fx });
  ok("the message, as Kameel worded it", msg === "Hi, it's Sipho (U15A, Hilton). Is Thabo available for v Kearsney College, Sat 19 Dec? Please answer in SCRBRD so the team sheet is right.", msg);
  ok("the name a message calls him: the name he goes by, else his first name, else (an initial) the name on record",
     callName(null, "Thabo Bekker") === "Thabo" && callName("", "Thabo Bekker") === "Thabo" && callName(null, "R Pillay") === "R Pillay"
     && callName(null, "R. Pillay") === "R. Pillay" && callName("Jan Hendrik", "Jan Hendrik van der Merwe") === "Jan Hendrik"
     && callName(null, "Émile Dube") === "Émile" && callName(null, "") === null && callName(null, null) === null);
  ok("...the coach's own name by the same rule", callName(null, "Sipho Dube") === "Sipho" && callName(null, "S Dube") === "S Dube");
  ok("...and the screen uses the server's name as given, never splitting it again",
     /Is R Pillay available/.test(contactMessage({ sender: "Sipho", team: "U15A", school: "Hilton College", boyFirst: "R Pillay", fixture: fx }))
     && /Is Jan Hendrik available/.test(contactMessage({ sender: "Sipho", team: "U15A", school: "Hilton College", boyFirst: "Jan Hendrik", fixture: fx })));
  const apiSrc = readFileSync(new URL("../../../services/api/write/contacts-api.mjs", import.meta.url), "utf8");
  ok("...and never a surname column", /p\.known_as/.test(apiSrc) && !/\bsurname\b/.test(apiSrc.slice(apiSrc.indexOf("Contact the parent (docs/design")).replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "")));
  ok("...a piece the server did not give is left out, never guessed",
     contactMessage({ sender: null, team: null, school: null, boyFirst: null, fixture: { opponent: "Kearsney" } }) === "Hi. Is your son available for v Kearsney? Please answer in SCRBRD so the team sheet is right.");
  ok("after the call: nothing is recorded as the parent's answer", AFTER_WORDS === "Ask them to answer in SCRBRD so the team sheet is right. What they tell you is not recorded as their answer.");
  ok("the school's short name", schoolShort("Hilton College") === "Hilton" && schoolShort("Westville Boys' High School") === "Westville" && schoolShort("College") === "College" && schoolShort("St John's College") === "St John's");
  ok("international digits: local, +27, 0027", internationalDigits("082 000 0005") === "27820000005" && internationalDigits("+27 83 000 0006") === "27830000006"
     && internationalDigits("0027 83 000 0006") === "27830000006" && internationalDigits("") === null && internationalDigits(null) === null);
  ok("...the trunk 0 after +27 is dropped, and nine bare digits are a South African number",
     internationalDigits("+27 082 000 0005") === "27820000005" && internationalDigits("27 082 000 0005") === "27820000005"
     && internationalDigits("82 000 0005") === "27820000005" && internationalDigits("+44 20 7946 0000") === "442079460000");
  ok("Call is tel: with the international number", telHref("082 000 0005") === "tel:+27820000005");
  ok("SMS opens with the message, which the coach can change", smsHref("082 000 0005", "Hi there?") === "sms:+27820000005?&body=Hi%20there%3F");
  ok("WhatsApp is https://wa.me/<digits only>, with the message", whatsappHref("+27 83 000 0006", msg) === `https://wa.me/27830000006?text=${encodeURIComponent(msg)}`
     && /^https:\/\/wa\.me\/\d+\?/.test(/** @type {string} */ (whatsappHref("082 000 0005", "x"))));
  ok("no number, no link", telHref("") === null && smsHref(null, "x") === null && whatsappHref(undefined, "x") === null);
  ok("relations in words", relationWords("mother") === "Mother" && relationWords("sibling") === "Brother or sister" && relationWords(null) === "");
  const sheet = readFileSync(new URL("../src/views/ContactParentSheet.jsx", import.meta.url), "utf8");
  const sheetCode = sheet.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  ok("each number is text to select and a Copy button too (tel: and sms: may do nothing on a desktop)", /userSelect: "all"/.test(sheet) && /Copy number/.test(sheet) && /clipboard\.writeText/.test(sheet));
  ok("the tap's log is sent with keepalive, so it outlives the page handing off to the dialler or WhatsApp", /method: "POST", body: \{ channel, which \}, keepalive: true/.test(sheet)
     && /keepalive \? \{ keepalive: true \}/.test(readFileSync(new URL("../src/lib/api.js", import.meta.url), "utf8")));
  ok("once a boy is chosen, focus moves to the lead line; 'Copied' is a status", /ref=\{leadRef\} tabIndex=\{-1\}/.test(sheet) && /leadRef\.current\?\.focus\(\)/.test(sheet)
     && /role="status" data-testid="contact-parent-copied"/.test(sheet));
  ok("each Call, SMS, WhatsApp and copy tap is logged with its channel", ["call", "sms", "whatsapp", "copy"].every((ch) => new RegExp(`onTap\\("${ch}", which\\)`).test(sheet)));
  ok("WhatsApp opens apart from the app (noopener)", /target="_blank" rel="noopener noreferrer"/.test(sheet));
  ok("in the app only: no push, no notice, no service worker", !/notif|push|serviceWorker|showNotification/i.test(sheetCode) && !/notif|push\(|showNotification/i.test(readFileSync(new URL("../src/lib/contactParent.js", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")));
  ok("nothing is written about the parent's answer: the sheet posts only the tap log", (sheet.match(/method: "POST"/g) ?? []).length === 1 && !/availability/.test(sheet));
  ok("no motion to honour or forget: nothing animates", !/transition|animation|@keyframes/.test(sheet));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
