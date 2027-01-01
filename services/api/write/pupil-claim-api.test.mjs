#!/usr/bin/env node
/**
 * "I am a pupil here" (db/168): the claim's routes, with no database.
 *
 *   - a typed date of birth is dropped, never passed on to the database,
 *     until Migration C has something to compare it with (re-review open
 *     point 2): it is in no statement and no parameter, valid or not;
 *   - his own Remove, for an account kept for a safeguarding concern,
 *     answers exactly as any other account that is not a claim does
 *     (re-review S3(a)): whoever holds his phone learns nothing;
 *   - signed out, nothing is reached.
 *
 * What db/168 decides is proved live by db/99 §141.
 *
 *   node services/api/write/pupil-claim-api.test.mjs
 */
import { pupilClaimRoutes, PUPIL_CLAIM_STATUS } from "./pupil-claim-api.mjs";
import { signToken } from "../auth/auth.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [d] */
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, typeof d === "string" ? d : JSON.stringify(d)); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

const SECRET = "pupil-claim-api-test-secret";
const USER = "00000000-0000-4000-8000-0000000001a3";
const BEARER = `Bearer ${signToken({ userId: USER, deviceId: "test-device", sessionId: "00000000-0000-4000-8000-0000000000ab", epoch: 0 }, SECRET)}`;
const HIL = "11111111-1111-1111-1111-111111111111";

/** A pool answering db/168's two doors used here; it remembers every statement and parameter. @param {{ remove?: any, on?: boolean, slow?: number, says?: Record<string, any[]> }} o */
function fakePool({ remove = { ok: true, reason: null }, on = true, slow = 0, says = {} } = {}) {
  /** @type {{ sql: string, params: any[] }[]} */
  const asked = [];
  const client = {
    async query(/** @type {string} */ sql, /** @type {any[]} */ params = []) {
      asked.push({ sql, params });
      if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql.trim()) || /savepoint/i.test(sql)) return { rows: [] };
      if (sql.includes("app_session_begin")) return { rows: [{}] };
      if (/set_config/.test(sql)) return { rows: [] };
      if (sql.includes("feature_enabled(")) return { rows: [{ on }] };
      if (sql.includes("pupil_claim_send(") && slow) await new Promise((r) => { setTimeout(r, slow); });
      if (sql.includes("pupil_claim_send(")) return { rows: [{ ok: true, reason: null }] };
      if (sql.includes("my_pupil_words(")) return { rows: [{ words: "river tiger" }] };
      if (sql.includes("pupil_claim_remove_self(")) return { rows: [remove] };
      for (const [fn, rows] of Object.entries(says)) if (sql.includes(`${fn}(`)) return { rows };
      throw new Error("unexpected statement: " + sql.slice(0, 80));
    },
    release() {},
  };
  return { asked, async connect() { return client; }, async query() { throw new Error("pool.query"); } };
}
async function call(/** @type {any} */ handler, /** @type {any} */ body = {}, headers = {}, params = {}) {
  const out = { status: 200, body: /** @type {any} */ (null) };
  const res = { status(/** @type {number} */ s) { out.status = s; return res; }, json(/** @type {any} */ b) { out.body = b; return res; } };
  await handler({ body, headers, params }, res);
  return out;
}

group("A. A typed date of birth: a real day goes to the family list (db/174) as one date parameter; anything else is dropped");
for (const born of ["2012-07-19", "2012-02-30", "not a date", 20120719, null]) {
  const real = born === "2012-07-19";
  const pool = fakePool();
  const routes = pupilClaimRoutes({ pool: /** @type {any} */ (pool), secret: SECRET, claimMs: 0 });
  const r = await call(routes.claim, { schoolId: HIL, name: "Test Pupil", year: "Grade 9", born }, { authorization: BEARER });
  const sent = pool.asked.find((a) => a.sql.includes("pupil_claim_send("));
  ok(`born ${JSON.stringify(born)}: the claim is sent, the same answer`, r.status === 200 && r.body?.ok === true, r);
  ok(`...with four parameters, the date a real day or null`, !!sent && sent.params.length === 4
     && JSON.stringify(sent.params) === JSON.stringify([HIL, "Test Pupil", "Grade 9", real ? "2012-07-19" : null]), sent);
  ok("...and the date in no statement's text, and nothing that is not a real day anywhere",
     !pool.asked.some((a) => a.sql.includes("2012")) && (real || !JSON.stringify(pool.asked).includes("2012")) && !JSON.stringify(pool.asked).includes("not a date"));
}
ok("a date that cannot be a pupil's is a 422 with words", PUPIL_CLAIM_STATUS.born_invalid === 422);

group("B. Remove, for an account kept for a safeguarding concern, answers as any non-claim does");
{
  const kept = await call(pupilClaimRoutes({ pool: /** @type {any} */ (fakePool({ remove: { ok: false, reason: "kept" } })), secret: SECRET }).removeSelf, {}, { authorization: BEARER });
  const other = await call(pupilClaimRoutes({ pool: /** @type {any} */ (fakePool({ remove: { ok: false, reason: "not_a_claim" } })), secret: SECRET }).removeSelf, {}, { authorization: BEARER });
  ok("kept answers not_a_claim", kept.status === 409 && kept.body?.error === "not_a_claim", kept);
  ok("...exactly as an account that is not a claim does", JSON.stringify(kept) === JSON.stringify(other), [kept, other]);
  ok("...and the word 'kept' never reaches the client", !JSON.stringify(kept).includes("kept") && !("kept" in PUPIL_CLAIM_STATUS));
  const done = await call(pupilClaimRoutes({ pool: /** @type {any} */ (fakePool()), secret: SECRET }).removeSelf, {}, { authorization: BEARER });
  ok("a claim's own account is removed", done.status === 200 && done.body?.removed === true, done);
}

group("D. The switch (db/249): off, he is told a parent starts it, and nothing is written");
{
  const pool = fakePool({ on: false });
  const r = await call(pupilClaimRoutes({ pool: /** @type {any} */ (pool), secret: SECRET, claimMs: 0 }).claim, { schoolId: HIL, name: "Test Pupil", born: "2012-07-19" }, { authorization: BEARER });
  ok("refused, by a word his screen has a sentence for", r.status === 403 && r.body?.error === "a_parent_starts", r);
  ok("...it was asked of the school he named", pool.asked.some((a) => a.sql.includes("feature_enabled(") && a.params.includes(HIL)));
  ok("...and his request was never sent, nor what he typed", !pool.asked.some((a) => a.sql.includes("pupil_claim_send(")) && !/Test Pupil|2012/.test(JSON.stringify(pool.asked)), pool.asked);
}

group("E. The same answer in the same time, however long the database took");
{
  const took = async (/** @type {number} */ slow) => {
    const t = performance.now();
    const r = await call(pupilClaimRoutes({ pool: /** @type {any} */ (fakePool({ slow })), secret: SECRET, claimMs: 200 }).claim, { schoolId: HIL, name: "Test Pupil" }, { authorization: BEARER });
    return { ms: performance.now() - t, said: JSON.stringify(r) };
  };
  const quick = await took(0), slow = await took(90);
  ok("both wait for the same moment", quick.ms >= 195 && slow.ms >= 195 && Math.abs(quick.ms - slow.ms) < 60, [quick.ms, slow.ms]);
  ok("...and say the same", quick.said === slow.said, [quick.said, slow.said]);
}

group("F. The two words: a go is kept, and is in no address (db/252)");
{
  const CLAIM = "00000000-0000-4000-8000-0000000002c1", BOY = "00000000-0000-4000-8000-0000000002b1", auth = { authorization: BEARER };
  const go = async (/** @type {any} */ row, /** @type {any} */ body = { playerId: BOY, words: "river tiger" }) => {
    const pool = fakePool({ says: { phone_claim_coach_confirm: [row], pupil_claim_coach_confirm: [row] } });
    return { pool, r: await call(pupilClaimRoutes({ pool: /** @type {any} */ (pool), secret: SECRET, claimMs: 0 }).coach, body, auth, { id: CLAIM }) };
  };
  const yes = await go({ ok: true, reason: null }), no = await go({ ok: false, reason: "office_answers" }), side = await go({ ok: false, reason: "not_on_side" });
  ok("matched: done", yes.r.status === 200 && yes.r.body?.ok === true, yes.r);
  ok("not matched: one word for every reason, and nothing beside it", no.r.status === 200 && JSON.stringify(no.r.body) === '{"ok":false,"reason":"office_answers"}', no.r);
  ok("...answered and not thrown, so his one go is kept", no.pool.asked.some((a) => /^COMMIT/i.test(a.sql.trim())) && !no.pool.asked.some((a) => /^ROLLBACK/i.test(a.sql.trim())), no.pool.asked.map((a) => a.sql.slice(0, 30)));
  ok("a boy of another side is refused by name, and rolled back", side.r.status === 422 && side.r.body?.error === "not_on_side", side.r);
  ok("his two words go as a parameter, never in the statement", yes.pool.asked.some((a) => a.sql.includes("coach_confirm(") && a.params.length === 3 && a.params[2] === "river tiger") && !yes.pool.asked.some((a) => a.sql.includes("river")), yes.pool.asked);
  const miss = await go({ ok: false, reason: "words_wrong", tries: 2 });
  ok("words that are not his: answered with the goes left, and kept", miss.r.status === 200 && JSON.stringify(miss.r.body) === '{"ok":false,"reason":"words_wrong","tries":2}' && !miss.pool.asked.some((a) => /^ROLLBACK/i.test(a.sql.trim())), miss.r);
  for (const [door, fn, body] of /** @type {const} */ ([["familyYes", "pupil_claim_family_yes", { words: "a b" }], ["recognise", "pupil_claim_recognise", { playerId: BOY, words: "a b" }]])) {
    const p = fakePool({ says: { [fn]: [{ ok: false, reason: "words_used_up", tries: 0 }] } });
    const r = await call(pupilClaimRoutes({ pool: /** @type {any} */ (p), secret: SECRET, claimMs: 0 })[door], body, auth, { id: CLAIM });
    ok(`${door}: the last go is answered and kept`, r.status === 200 && r.body?.reason === "words_used_up" && p.asked.some((a) => /^COMMIT/i.test(a.sql.trim())), r);
  }
  const open = await call(pupilClaimRoutes({ pool: /** @type {any} */ (fakePool({ says: { pupil_claim_family_yes: [{ ok: true, reason: null, tries: null, is_open: true, held: null }] } })), secret: SECRET, claimMs: 0 }).familyYes, { words: "river tiger" }, auth, { id: CLAIM });
  ok("her yes says whether his page is open", JSON.stringify(open.body) === '{"ok":true,"open":true,"held":null}', open);
  const here = fakePool({ says: { pupil_claim_recognise: [{ ok: true, reason: null }] } });
  await call(pupilClaimRoutes({ pool: /** @type {any} */ (here), secret: SECRET, claimMs: 0 }).recognise, { playerId: BOY, inPerson: "yes" }, auth, { id: CLAIM });
  ok("\"He is here with me\" is said plainly or not at all", here.asked.some((a) => a.sql.includes("pupil_claim_recognise(") && a.params[3] === false));
  const named = await go({ ok: true, reason: null }, { words: "river tiger" });
  ok("with no boy chosen it is a phone a parent set up, and never the poster's list", !named.pool.asked.some((a) => a.sql.includes("pupil_claim_coach_confirm(")) && named.pool.asked.some((a) => a.sql.includes("phone_claim_coach_confirm(") && JSON.stringify(a.params) === JSON.stringify([CLAIM, "river tiger"])), named.r);
  const t0 = performance.now();
  await call(pupilClaimRoutes({ pool: /** @type {any} */ (fakePool({ says: { pupil_claim_coach_confirm: [{ ok: false, reason: "office_answers" }] } })), secret: SECRET, claimMs: 200 }).coach, { playerId: BOY }, auth, { id: CLAIM });
  ok("...and no answer comes sooner than another", performance.now() - t0 >= 195);

  const fam = pupilClaimRoutes({ pool: /** @type {any} */ (fakePool({ says: { phone_requests: [], phone_poster_requests: [], pupil_google_mine: [], pupil_signins_mine: [{ claim_id: CLAIM, player_id: BOY, player_name: "Test Pupil", typed_name: "test pupil", typed_year: null, sent_on: "2027-02-04", school_said: false, you_said: true, tries: 3, turned_away_on: null, match_id: BOY, email: "x@example.invalid", code_words: "river tiger" }], pupil_signins_opened: [{ claim_id: CLAIM, player_id: BOY, player_name: "Test Pupil", address: "x...@example.invalid", opened_on: "2027-02-04", opened_time: "19:42", until: "2027-03-06" }] } })), secret: SECRET, claimMs: 0 });
  const mine = await call(fam.asked, {}, auth);
  ok("what she is asked: his name, what was typed, the day, and who has said yes; no address, no match, and not his two words", !JSON.stringify(mine).includes("river") && JSON.stringify(Object.keys(mine.body?.rows?.[0] ?? {}).sort()) === '["id","playerId","playerName","schoolHow","schoolSaid","sentOn","tries","turnedAwayOn","typedName","typedYear","youSaid"]', mine);
  const his = await call(pupilClaimRoutes({ pool: /** @type {any} */ (fakePool({ says: { phone_requests: [{ claim_id: CLAIM, needs_pin: true }], phone_poster_requests: [], pupil_google_mine: [], pupil_signins_mine: [{ claim_id: CLAIM, player_id: BOY, player_name: "Test Pupil", typed_name: "Test Pupil", typed_year: null, sent_on: "2027-02-04", school_said: true, school_how: "office", you_said: false, tries: 3, turned_away_on: null, address: null, added_by: null }], pupil_signins_opened: [] } })), secret: SECRET, claimMs: 0 }).asked, {}, auth);
  ok("a phone she set up says so, that it needs a PIN, and no address (db/264)", his.body?.rows?.[0]?.phone === true && his.body.rows[0].needsPin === true && !("address" in his.body.rows[0]) && !("phone" in (mine.body?.rows?.[0] ?? {})), his);
  ok("a page that has opened: which account, masked, when, and until when", JSON.stringify(mine.body?.opened) === JSON.stringify([{ id: CLAIM, playerId: BOY, playerName: "Test Pupil", address: "x...@example.invalid", openedOn: "2027-02-04", openedTime: "19:42", until: "2027-03-06" }]), mine.body?.opened);
  const not = await call(pupilClaimRoutes({ pool: /** @type {any} */ (fakePool({ says: { pupil_claim_family_not_him: [{ ok: false, reason: "not_permitted" }] } })), secret: SECRET, claimMs: 0 }).familyNotHim, {}, auth, { id: CLAIM });
  ok("a request that is not hers to answer, or is not there, is one refusal", not.status === 403 && not.body?.error === "not_permitted", not);
  const again = await call(pupilClaimRoutes({ pool: /** @type {any} */ (fakePool({ says: { pupil_claim_family_not_him: [{ ok: true, reason: "office_asked" }] } })), secret: SECRET, claimMs: 0 }).familyNotHim, {}, auth, { id: CLAIM });
  ok("said again inside 90 days, she is told that the office looks", JSON.stringify(again.body) === '{"ok":true,"asked":true}', again);
  const added = await call(pupilClaimRoutes({ pool: /** @type {any} */ (fakePool({ says: { phone_requests: [], phone_poster_requests: [], pupil_google_mine: [{ google_id: CLAIM, player_id: BOY, player_name: "Test Pupil", address: "test.boy@example.invalid", asked_on: "2027-02-05" }], pupil_signins_mine: [{ claim_id: CLAIM, player_id: BOY, player_name: "Test Pupil", typed_name: null, typed_year: null, sent_on: "2027-02-04", school_said: true, school_how: "added", you_said: false, tries: null, turned_away_on: null, address: "test.boy@example.invalid", added_by: "T Office" }], pupil_signins_opened: [] } })), secret: SECRET, claimMs: 0 }).asked, {}, auth);
  ok("a Google account he asked to add: its whole address and the day, and nothing said where there is none (db/267)",
     JSON.stringify(added.body?.google) === JSON.stringify([{ id: CLAIM, playerId: BOY, playerName: "Test Pupil", address: "test.boy@example.invalid", askedOn: "2027-02-05" }]) && !("google" in (mine.body ?? {})), added.body?.google);
  ok("an account the school added by hand: its whole address and who added it", added.body?.rows?.[0]?.address === "test.boy@example.invalid" && added.body.rows[0].addedBy === "T Office" && added.body.rows[0].schoolHow === "added", added);
  const two = fakePool({ says: { pages_second: [{ request: CLAIM, school_id: HIL, player_name: "T Pupil", team_code: "U14A", address: "tes...@example.invalid", first_name: "T Office", in_person: true, signed_by: "T Mother", signed_on: "2027-02-01", asked_on: "2027-02-04", user_id: BOY }], page_second_say: [{ ok: false, reason: "not_permitted" }],
    pin_seconds: [{ id: BOY, school_id: HIL, player_name: "T Other", team_code: "U14A", first_name: "T Office", asked_on: "2027-02-04", asked_time: "14:10", pin_mac: "x" }], pin_second_say: [{ ok: true, reason: null }] } });
  const second = pupilClaimRoutes({ pool: /** @type {any} */ (two), secret: SECRET, claimMs: 0 });
  const waits = await call(second.seconds, {}, auth);
  ok("the second person reads the boy, the masked address and who did the first half", JSON.stringify(waits.body?.rows) === JSON.stringify([{ id: CLAIM, schoolId: HIL, player: "T Pupil", team: "U14A", address: "tes...@example.invalid", firstBy: "T Office", inPerson: true, signedBy: "T Mother", signedOn: "2027-02-01", askedOn: "2027-02-04" },
    { id: BOY, schoolId: HIL, player: "T Other", team: "U14A", firstBy: "T Office", askedOn: "2027-02-04", askedTime: "14:10", pin: true }]), waits);
  const mute = await call(second.secondSay, { yes: "yes" }, auth, { id: CLAIM }), refused = await call(second.secondSay, { yes: true }, auth, { id: CLAIM });
  const pinned = await call(second.secondSay, { yes: true, pin: true }, auth, { id: BOY });
  ok("...and a new PIN is confirmed by its own door", pinned.status === 200 && two.asked.at(-2)?.sql.includes("pin_second_say("), pinned);
  ok("...a yes is said plainly, by who may", mute.status === 400 && refused.status === 403, { mute, refused });
}

group("C. Signed out, nothing is reached");
{
  const pool = fakePool();
  const routes = pupilClaimRoutes({ pool: /** @type {any} */ (pool), secret: SECRET });
  for (const [name, h] of /** @type {[string, any][]} */ ([["claim", routes.claim], ["removeSelf", routes.removeSelf], ["state", routes.state], ["asked", routes.asked], ["seconds", routes.seconds]])) {
    const r = await call(h, { schoolId: HIL, name: "Test Pupil" });
    ok(`${name} with no token is 401`, r.status === 401, r);
  }
  ok("...and no statement ran", pool.asked.length === 0);
}

console.log(`\n${"─".repeat(52)}\nPUPIL CLAIM API: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
