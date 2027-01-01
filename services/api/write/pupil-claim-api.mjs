/**
 * SCRBRD — "I am a pupil here": the pupil's claim and the office's answer
 * (SCRBRD-140, the honesty model, Migration A; db/168).
 *
 * A boy under 18 who has signed in with Google may say which school he is
 * at and who he is. It asks for nothing and opens nothing (Kameel, 18 Nov,
 * Q3): his account stays the account with no school, reading what a
 * stranger reads (db/99 §141), and the office matches him to the roster by
 * hand, which recognises him and still opens nothing. Recognised, he sees
 * his school's safeguarding card and may raise a concern (Q8). His account
 * is kept 30 days from his last claim (or the school's answer) while the office decides, then removed
 * by a person (Q9); his screen says so from the first day.
 *
 * WHAT THIS FILE DECIDES: nothing. Every route calls one db/168 function
 * under the caller's own identity; the function decides who may and
 * answers a code, which becomes a status here and words on the screen
 * (apps/web/src/lib/pupilClaim.js).
 *
 * THE DATE OF BIRTH (db/174, the family list). Optional. Shape-checked here
 * (YYYY-MM-DD, a real day) and passed to pupil_claim_send(), which compares
 * it with the family list's `pupil` rows for his verified address and drops
 * it: never stored, never logged, never answered. It travels as one bind
 * parameter, so a host whose statement log keeps parameters would keep it:
 * DEPLOYING.md's db/174 section says to keep that log off. Anything else
 * sent as `born` is not forwarded.
 *
 * Routes (all signed in; a pad's resume credential reaches nothing here):
 *   GET  /api/pupil/state                 his own: { claim: null | { state, schoolId, schoolName, name, year,
 *                                           saidOn, sentOn, keepUntil, safeguarding },
 *                                           ownSignIn: { pupil, open } }  (db/169: state 'closed' when a
 *                                           no closed his page again); `words`, his request's own two, on his own page and in no other answer
 *   POST /api/pupil/claim { schoolId, name, year?, born?, invite? }   { ok: true, words, invite } or { error } (db/174: `born` tries
 *                                         the family list; db/196: `invite`, a team link's token, tags the claim).
 *                                         `a_parent_starts` where the school's switch for it is off (db/249): asked
 *                                         first, so nothing he typed is written. Every answer
 *                                         takes CLAIM_MS, so its time says nothing of what was matched.
 *   POST /api/pupil/remove                his own account, now (only an account that is nothing but a claim);
 *                                         an account kept for a safeguarding concern answers not_a_claim,
 *                                         the same as any other account (re-review S3(a): whoever holds his
 *                                         phone learns nothing from it)
 *   GET  /api/pupil-claims?schoolId=      the office's Pupil claims list: { rows }
 *   POST /api/pupil-claims/:id/recognise { playerId, words } or { playerId, inPerson: true }   what his phone says, or he is there with
 *                                         the office. A miss is kept, so it is answered, not thrown
 *   POST /api/pupil-claims/:id/new-words  the office gives him two new words, and his parents three new tries
 *   POST /api/pupil-claims/:id/decline
 *   POST /api/pupil-claims/:id/not-him    db/169 (S10): "This account is not him", for a claim the office
 *                                         recognised (and a yes may have opened): its pupil roles end, its
 *                                         links go, the boy's yeses are closed, the claim is declined
 *   GET  /api/schools/:id/sides/:team/phones   db/265: the boys of his own side whose parent has set up a phone, to their coach alone
 *   POST /api/pupil-claims/:id/coach { words }            db/265: the coach's yes to one of those. Her code said which boy it is
 *   POST /api/pupil-claims/:id/coach { playerId, words }  db/252: the coach of the side whose poster he came through: three tries
 *                                         at the two words, then one go at who he is. Whatever does not match is
 *                                         `office_answers`, one answer for every reason
 *   GET  /api/family/signins              db/252: "Is this him?", of her own children: { rows }, and { opened }, the pages of the last 30 days
 *   POST /api/pupil-claims/:id/family-yes { words }   her yes to that request
 *   POST /api/pupil-claims/:id/family-not-him   her no: it ends, or the page shuts, and the safeguarding officers are told, naming nobody
 *                                         `asked: true` where she shut this account's page before, inside 90 days: the office looks, and nothing shuts
 *   GET  /api/pupil-seconds               db/252: the pages one person at the school did both halves of, for the second person: { rows }
 *   POST /api/pupil-seconds/:id { yes }   that person's yes, or no
 *   POST /api/pupil-claims/clear { schoolId }   the accounts past their 30 days: { removed }
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { safeErr } from "../log-safe.mjs";
import { bornOf } from "./family-register-api.mjs";
import { inviteTagClaim } from "./team-invite-api.mjs";
import { parentStarts } from "./pupil-files.mjs";
/** @import { RouteDeps, Handler } from "../api-types.mjs" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Each answer of the claim's doors, with its status. @type {Record<string, number>} */
export const PUPIL_CLAIM_STATUS = Object.freeze({
  not_signed_in: 401,
  not_permitted: 403,
  ask_your_school_office: 403,
  request_cooldown: 409,
  no_such_school: 404,
  name_required: 422,
  year_too_long: 422,
  // db/174: a date of birth he typed that cannot be a pupil's (five to twenty-five).
  born_invalid: 422,
  already_recognised: 409,
  already_answered: 409,
  player_not_at_that_school: 422,
  player_has_an_account: 409,
  player_is_an_adult: 409,
  player_required: 422,
  not_a_claim: 409,
  not_recognised: 409,
  // db/252: the coach's one answer for whatever does not match, and a boy of another side.
  office_answers: 409,
  not_on_side: 422,
  // db/249: the school's switch for a pupil's own request is off.
  a_parent_starts: 403,
  // db/252: four sends in a day; and the two words on his phone, not given.
  sent_too_often: 429,
  words_required: 422,
  terms_not_agreed: 409,
  no_date_of_birth: 409,
  // db/264: her yes to a boy with no email also chooses his PIN (POST /api/players/:id/phone/yes).
  pin_required: 422,
  phone_account: 409,
});

/** What a go at his two words may answer: kept by the database, so it goes back as an answer. A throw would roll it back. */
const KEPT_GOES = Object.freeze(["words_wrong", "words_used_up", "office_answers"]);
/** The words as typed, no longer than two could be. @param {unknown} v */
const wordsOf = (v) => (typeof v === "string" ? v.slice(0, 100) : null);

/** How long his request takes to be answered, whatever was found: well over the slowest of them. */
export const CLAIM_MS = 700;

/** A my_pupil_state() row, as his screen reads it. @param {any} r */
export const pupilState = (r) => (r ? {
  state: String(r.state),
  schoolId: String(r.school_id),
  schoolName: String(r.school_name),
  name: String(r.typed_name),
  year: r.typed_year == null ? null : String(r.typed_year),
  saidOn: String(r.said_under_18_on ?? ""),
  sentOn: String(r.sent_on ?? ""),
  keepUntil: r.keep_until == null ? null : String(r.keep_until),
  safeguarding: r.safeguarding === true,
} : null);

/** A pupil_claims() row, as the office's list reads it. @param {any} r */
export const officeClaim = (r) => ({
  id: String(r.id),
  accountName: r.account_name == null ? null : String(r.account_name),
  address: r.address == null ? null : String(r.address),
  name: String(r.typed_name),
  year: r.typed_year == null ? null : String(r.typed_year),
  firstAt: r.first_claim_at ? new Date(r.first_claim_at).toISOString() : null,
  lastAt: r.last_claim_at ? new Date(r.last_claim_at).toISOString() : null,
  state: String(r.state),
  keepUntil: r.keep_until == null ? null : String(r.keep_until),
  playerId: r.player_id == null ? null : String(r.player_id),
  playerName: r.player_name == null ? null : String(r.player_name),
  knownBy: r.known_by_name == null ? null : String(r.known_by_name),
  knownAt: r.known_at ? new Date(r.known_at).toISOString() : null,
});

/** @param {RouteDeps & { claimMs?: number }} deps @returns {Record<string, Handler>} */
export function pupilClaimRoutes({ pool, secret, claimMs = CLAIM_MS }) {
  const err = (/** @type {string} */ code, /** @type {number} */ status) => Object.assign(new Error(code), { code, status });
  /** @param {(client: any, req: any) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try {
      res.json(await runAsPrincipal(pool, secret, req.headers?.authorization, (client) => fn(client, req)));
    } catch (/** @type {any} */ e) {
      if (e.code === "22P02" || e.code === "22007" || e.code === "22008") return res.status(400).json({ error: "bad_request" });
      if (e.status && typeof e.code === "string") return res.status(e.status).json({ error: e.code });
      if (e.code === "42501") return res.status(403).json({ error: "not_permitted" });
      // db/264: a parent started it for one boy, from her own link to him, and it is only ever about him.
      if (e.code === "23514" && e.constraint === "phone_other_boy") return res.status(409).json({ error: "phone_other_boy" });
      console.error("pupil claim →", safeErr(e));
      res.status(500).json({ error: "error" });
    }
  };
  /**
   * The same time for every answer: a name on the school's list, one that is
   * not, an address the office listed. Held after the transaction, never in it.
   * @param {Handler} route @returns {Handler}
   */
  const evenly = (route) => async (req, res) => {
    const until = new Promise((done) => { setTimeout(done, claimMs); });
    let status = 200, /** @type {unknown} */ body;
    const held = { status: (/** @type {number} */ s) => { status = s; return held; }, json: (/** @type {unknown} */ b) => { body = b; } };
    await route(req, /** @type {any} */ (held));
    await until;
    res.status(status).json(body);
  };
  /** (ok, reason) → the answer, or a refusal with its status. @param {any} r */
  const verdict = (r) => {
    if (r?.ok) return { ok: true };
    const code = r?.reason || "refused";
    throw err(code, PUPIL_CLAIM_STATUS[code] ?? 422);
  };
  /** A go's answer: a miss with the tries left, or the verdict. @param {any} r */
  const went = (r) => (KEPT_GOES.includes(r?.reason) ? { ok: false, reason: String(r.reason), ...(r.tries == null ? {} : { tries: Number(r.tries) }) } : verdict(r));
  const idOf = (/** @type {any} */ req) => {
    const id = String(req.params?.id ?? "");
    if (!UUID.test(id)) throw err("not_permitted", 403);
    return id;
  };
  const schoolOf = (/** @type {unknown} */ v) => {
    const s = String(v ?? "");
    if (!UUID.test(s)) throw err("no_such_school", 404);
    return s;
  };

  return {
    state: handle(async (client) => {
      // The days as the database writes them (YYYY-MM-DD), never a Date: pg would read a date at local midnight.
      const { rows } = await client.query(`select state, school_id, school_name, typed_name, typed_year, said_under_18_on::text, sent_on::text,
                                                 keep_until::text, safeguarding from my_pupil_state()`);
      // db/169: is this a pupil's account, and is his own sign-in in force? A
      // pupil enrolled by the office, whose page a no has closed, has no claim:
      // his basic view is drawn from this, in the same sentence ('closed').
      const { rows: [o] } = await client.query(`select pupil, open, school_id, school_name from my_own_signin()`);
      const ownSignIn = o ? { pupil: o.pupil === true, open: o.open !== false } : { pupil: false, open: true };
      /** @type {any} */
      let claim = pupilState(rows[0]);
      if (!claim && ownSignIn.pupil && !ownSignIn.open && o?.school_id) {
        claim = { state: "closed", schoolId: String(o.school_id), schoolName: String(o.school_name ?? ""), name: null, year: null,
                  saidOn: "", sentOn: "", keepUntil: null, safeguarding: true };
      }
      const { rows: [w] } = claim ? await client.query(`select my_pupil_words() as words, my_phone_signin() as phone`) : { rows: [] };
      // db/264: his phone and a PIN, with no email: whom he shows his two words to next.
      return { claim: claim && { ...claim, words: w?.words ?? null, ...(w?.phone ? { phone: w.phone } : {}) }, ownSignIn };
    }),

    claim: evenly(handle(async (client, req) => {
      const b = req.body || {};
      const school = schoolOf(b.schoolId);
      const name = typeof b.name === "string" ? b.name.slice(0, 200) : "";
      const year = typeof b.year === "string" ? b.year.slice(0, 100) : null;
      // db/174: his date of birth, if he typed one, tries the family list; it is
      // compared in the database and dropped (never stored, never logged).
      const born = bornOf(b.born);
      if (await parentStarts(client, school)) throw err("a_parent_starts", 403);
      const { rows } = await client.query(`select * from pupil_claim_send($1, $2, $3, $4::date)`, [school, name, year, born]);
      const out = verdict(rows[0]);
      const { rows: [w] } = await client.query(`select my_pupil_words() as words`);
      return { ...out, words: w?.words ?? null, ...(b.invite == null ? {} : { invite: await inviteTagClaim(client, b.invite) }) };
    })),

    removeSelf: handle(async (client) => {
      const { rows } = await client.query(`select * from pupil_claim_remove_self()`);
      // Kept for a safeguarding concern (db/168 B1): answered as any account that is not a claim.
      const r = rows[0]?.reason === "kept" ? { ok: false, reason: "not_a_claim" } : rows[0];
      return { ...verdict(r), removed: true };
    }),

    list: handle(async (client, req) => {
      const school = schoolOf(req.query?.schoolId);
      const { rows } = await client.query(`select id, account_id, account_name, address, typed_name, typed_year, first_claim_at, last_claim_at, state,
                                                 keep_until::text, player_id, player_name, known_by_name, known_at, decided_at from pupil_claims($1)`, [school]);
      // db/264: a request a parent started for a boy with no email, and which boy and which parent that is.
      const { rows: phones } = await client.query(`select claim_id, player_id, player_name, team_code, parent_name from phone_claims($1)`, [school]);
      const of = new Map(phones.map((/** @type {any} */ p) => [p.claim_id, { playerId: p.player_id, playerName: p.player_name, team: p.team_code ?? null, parent: p.parent_name ?? null }]));
      return { rows: rows.map((/** @type {any} */ r) => ({ ...officeClaim(r), ...(of.has(r.id) ? { phone: of.get(r.id) } : {}) })) };
    }),

    recognise: handle(async (client, req) => {
      const id = idOf(req);
      const player = String(req.body?.playerId ?? "");
      if (!UUID.test(player)) throw err("player_required", 422);
      const { rows } = await client.query(`select * from pupil_claim_recognise($1, $2, $3, $4)`, [id, player, wordsOf(req.body?.words), req.body?.inPerson === true]);
      return went(rows[0]);
    }),

    newWords: handle(async (client, req) => {
      const { rows } = await client.query(`select * from pupil_claim_new_words($1)`, [idOf(req)]);
      return verdict(rows[0]);
    }),

    decline: handle(async (client, req) => {
      const { rows } = await client.query(`select * from pupil_claim_decline($1)`, [idOf(req)]);
      return verdict(rows[0]);
    }),

    notHim: handle(async (client, req) => {
      const { rows } = await client.query(`select * from pupil_claim_not_him($1)`, [idOf(req)]);
      return verdict(rows[0]);
    }),

    coach: evenly(handle(async (client, req) => {
      const id = idOf(req);
      if (req.body?.playerId == null) {
        const { rows: [r] } = await client.query(`select * from phone_claim_coach_confirm($1, $2)`, [id, wordsOf(req.body?.words)]);
        return went(r);
      }
      const player = String(req.body.playerId);
      if (!UUID.test(player)) throw err("player_required", 422);
      const { rows } = await client.query(`select * from pupil_claim_coach_confirm($1, $2, $3)`, [id, player, wordsOf(req.body?.words)]);
      return went(rows[0]);
    })),

    coachPhones: handle(async (client, req) => {
      const { rows } = await client.query(`select claim_id, player_name, sent_at, tries from phone_claims_for_coach($1, $2)`, [schoolOf(req.params?.id), String(req.params?.sub ?? "").slice(0, 12)]);
      return { rows: rows.map((/** @type {any} */ r) => ({ id: r.claim_id, name: r.player_name, sentAt: r.sent_at, tries: r.tries })) };
    }),

    asked: handle(async (client) => {
      const { rows } = await client.query(`select claim_id, player_id, player_name, typed_name, typed_year, sent_on::text, school_said, school_how, you_said, tries, turned_away_on::text, address, added_by from pupil_signins_mine()`);
      // db/264: his phone and a PIN, with no email. needsPin: her yes has to choose it.
      const { rows: phones } = await client.query(`select claim_id, needs_pin from phone_requests()`);
      const pins = new Map(phones.map((/** @type {any} */ p) => [p.claim_id, p.needs_pin === true]));
      // db/265: of those, the ones that came by the poster. The others she started herself.
      const poster = new Set((await client.query(`select claim_id from phone_poster_requests()`)).rows.map((/** @type {any} */ p) => p.claim_id));
      const { rows: opened } = await client.query(`select claim_id, player_id, player_name, address, opened_on::text, opened_time, until::text from pupil_signins_opened()`);
      // db/267: a Google account he asked to add to the sign-in he has, and its whole address.
      const { rows: google } = await client.query(`select google_id, player_id, player_name, address, asked_on::text from pupil_google_mine()`);
      return { ...(google.length ? { google: google.map((/** @type {any} */ g) => ({ id: g.google_id, playerId: g.player_id, playerName: g.player_name, address: g.address, askedOn: g.asked_on })) } : {}),
        rows: rows.map((/** @type {any} */ r) => ({ id: r.claim_id, playerId: r.player_id, playerName: r.player_name, typedName: r.typed_name, typedYear: r.typed_year ?? null,
        sentOn: r.sent_on, schoolSaid: r.school_said === true, schoolHow: r.school_how ?? null,
        // Only of an account the school added by hand: which one, whole, and who added it.
        ...(r.address ? { address: r.address, addedBy: r.added_by ?? null } : {}), youSaid: r.you_said === true, ...(pins.has(r.claim_id) ? { phone: true, needsPin: pins.get(r.claim_id), ...(poster.has(r.claim_id) ? { poster: true } : {}) } : {}), tries: r.tries, turnedAwayOn: r.turned_away_on ?? null })),
        opened: opened.map((/** @type {any} */ r) => ({ id: r.claim_id, playerId: r.player_id, playerName: r.player_name, address: r.address, openedOn: r.opened_on, openedTime: r.opened_time, until: r.until })) };
    }),

    familyYes: handle(async (client, req) => {
      const { rows: [r] } = await client.query(`select * from pupil_claim_family_yes($1, $2)`, [idOf(req), wordsOf(req.body?.words)]);
      const out = went(r);
      return r?.ok ? { ok: true, open: r.is_open === true, held: r.held ?? null } : out;
    }),

    familyNotHim: handle(async (client, req) => {
      const { rows } = await client.query(`select * from pupil_claim_family_not_him($1)`, [idOf(req)]);
      return { ...verdict(rows[0]), ...(rows[0]?.reason === "office_asked" ? { asked: true } : {}) };
    }),

    seconds: handle(async (client) => {
      const { rows } = await client.query(`select request, school_id, player_name, team_code, address, first_name, in_person, signed_by, signed_on::text, asked_on::text from pages_second()`);
      // db/265: a new PIN chosen at the office by a boy with no parent on SCRBRD to be told of it.
      const { rows: pins } = await client.query(`select id, school_id, player_name, team_code, first_name, asked_on::text, asked_time from pin_seconds()`);
      return { rows: [...rows.map((/** @type {any} */ r) => ({ id: r.request, schoolId: r.school_id, player: r.player_name, team: r.team_code, address: r.address, firstBy: r.first_name,
        inPerson: r.in_person === true, signedBy: r.signed_by ?? null, signedOn: r.signed_on ?? null, askedOn: r.asked_on })),
      ...pins.map((/** @type {any} */ r) => ({ id: r.id, schoolId: r.school_id, player: r.player_name, team: r.team_code, firstBy: r.first_name, askedOn: r.asked_on, askedTime: r.asked_time, pin: true }))] };
    }),

    secondSay: handle(async (client, req) => {
      if (typeof req.body?.yes !== "boolean") throw err("bad_request", 400);
      const { rows } = await client.query(req.body.pin === true ? `select * from pin_second_say($1, $2)` : `select * from page_second_say($1, $2)`, [idOf(req), req.body.yes]);
      return verdict(rows[0]);
    }),

    clear: handle(async (client, req) => {
      const school = schoolOf(req.body?.schoolId);
      const { rows: [r] } = await client.query(`select pupil_claim_clear($1) as n`, [school]);
      return { removed: Number(r?.n ?? 0) };
    }),
  };
}
