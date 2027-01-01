/**
 * SCRBRD — a boy with no email: his phone and a PIN (db/264, docs/design/BOY_NO_EMAIL.md, slices 1 and 2).
 *
 * His phone, with nobody signed in on it:
 *   POST /api/auth/phone/look  { code, holds? }               → { name }     whose phone his parent's code is for
 *   POST /api/auth/phone/start { code, deviceId, holds?, stay: { jwk } } → { token, stay: { key }, gone }
 *                                             or { stay: { key } } alone, where his page is open already and this is another
 *                                             phone of his: it opens nothing before she has read two words off it (db/265)
 *   POST /api/auth/phone/poster { token, name, born, deviceId, stay: { jwk } } → { token, stay: { key } }
 *                                             from his side's poster, on its day and no other: he says who he is, as a boy with
 *                                             a Google account does there, and is answered the same whoever he says (db/265)
 *   `holds`: the keys a phone two boys share has already (db/267). One that is his own opens his page here now, so nothing is
 *   set up twice; `gone` are the ones of his that no longer do, or that are nobody's, and the phone lets go of them.
 *   POST /api/auth/phone/mine { pin, newPin }         signed in on it: he changes his own PIN, the old one first (db/267)
 *   GET  /api/auth/phone/google                       { google }: the Google account he added, and whether it opens his page yet
 *   POST /api/auth/phone/google { pin, idToken }      he adds one, signed in to Google this minute. Under eighteen it opens
 *                                                     nothing until a parent says yes to its whole address
 * and from then on it is its own key that signs him in, with the PIN beside it (stay.mjs's renew).
 *
 * His parent, signed in:
 *   GET  /api/players/:id/phone               where it stands, and his phones
 *   POST /api/players/:id/phone/code          { code, until }: ten minutes, once, and kept nowhere
 *   POST /api/players/:id/phone/yes  { words, pin }   her yes to his request, and his PIN; to another phone, { words, pin? };
 *                                             to one that came by the poster, { claim, words, pin }
 *   POST /api/players/:id/phone/his  { key }          "This is his phone", where the parent who said so has a link that ended
 *   POST /api/players/:id/phone/pin  { pin }          New PIN, once his page has opened
 *   POST /api/players/:id/phone/remove { key }        this phone signs him in no more
 *   GET  /api/family/google                           { rows }: each Google account a child of hers asked to add
 *   POST /api/family/google/:id/yes · /no             her answer to one
 *
 * The school office, with him there (db/265):
 *   GET  /api/players/:id/phone/office            { phone }: his phones and what they wait for, or null
 *   POST /api/players/:id/phone/office/new-pin { here: true }   for ten minutes his own phone asks him to choose one
 *   POST /api/players/:id/phone/office/his { key, here: true }  it says that a phone is his
 *   POST /api/players/:id/phone/office/code { here: true }      { code, seconds }, for a boy of eighteen alone (db/267): his phone
 *                                             opens it as it opens a parent's, and there he chooses his own PIN
 *
 * THE PIN stays in this process. What Postgres is given is its HMAC under this server's secret with the
 * account in it, so the same four digits are never the same twice, and it is in no bind, log line or error.
 * That is also why a route that takes one keeps no receipt (server.mjs, OWN_DEDUP): a receipt holds a
 * plain hash of what was sent, and there are only ten thousand to try.
 *
 * WHAT THIS FILE DECIDES: only whether a PIN is four digits and hard enough to guess. Everything else is db/264's.
 */
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { AuthError, TOKEN, signToken } from "./auth.mjs";
import { runAsPrincipal } from "./auth-db.mjs";
import { publicJwkOf } from "./pad-resume.mjs";
import { phoneName } from "./stay.mjs";
import { CLAIM_MS } from "../write/pupil-claim-api.mjs";
import { RateLimit, limitAddress, rateLimited } from "../public/public-api.mjs";
import { FRESH_SEC } from "./firebase-verify.mjs";
import { safeErr } from "../log-safe.mjs";
/** @import { RouteDeps, Handler, ExactHandler } from "../api-types.mjs" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const NOBODY = "00000000-0000-0000-0000-000000000000";

/** How long her code works. The screen counts it down. */
export const CODE_SEC = 600;
/** A side's worth of phones behind one ground's address; and one code's own. */
export const PHONE_RATE = Object.freeze({ perMinute: 60, burst: 60 });
export const PHONE_CODE_RATE = Object.freeze({ perMinute: 6, burst: 12 });

// ── Her code ──
const hex = (/** @type {string} */ id) => Buffer.from(id.replaceAll("-", ""), "hex");
const uuidOf = (/** @type {Buffer} */ b) => b.toString("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
const sealOf = (/** @type {string} */ secret, /** @type {Buffer} */ body, office = false) => createHmac("sha256", secret).update(office ? "phone-office-code:" : "phone-code:").update(body).digest().subarray(0, 16);

/** @param {string} secret @param {{ pair: string, player: string, by: string, until: number, office?: boolean }} c  until: seconds; `office`: the school office shows it (db/267) */
export function phoneCode(secret, { pair, player, by, until, office = false }) {
  const end = Buffer.alloc(4); end.writeUInt32BE(until);
  const body = Buffer.concat([hex(pair), hex(player), hex(by), end]);
  return Buffer.concat([body, sealOf(secret, body, office)]).toString("base64url");
}
/** What a code says, or null: not one of ours. Whether it has ended is the database's to say. @param {string} secret @param {unknown} code */
export function readPhoneCode(secret, code) {
  if (typeof code !== "string" || !/^[\w-]{91}$/.test(code)) return null;
  const raw = Buffer.from(code, "base64url");
  if (raw.length !== 68) return null;
  const office = timingSafeEqual(raw.subarray(52), sealOf(secret, raw.subarray(0, 52), true));
  if (!office && !timingSafeEqual(raw.subarray(52), sealOf(secret, raw.subarray(0, 52)))) return null;
  return { office, pair: uuidOf(raw.subarray(0, 16)), player: uuidOf(raw.subarray(16, 32)), by: uuidOf(raw.subarray(32, 48)), until: raw.readUInt32BE(48) };
}

// ── The PIN ──
/** What Postgres holds and compares: never the PIN. @param {string} secret @param {string} account @param {string} pin */
export const pinMac = (secret, account, pin) => createHmac("sha256", secret).update(`pin:${account.toLowerCase()}:${pin}`).digest("hex");
export const isPin = (/** @type {unknown} */ pin) => typeof pin === "string" && /^\d{4}$/.test(pin);
/** Four the same, a run either way (round past nought too), or one of his own: his birth year, his day and month. @param {string} pin @param {readonly string[]} [his] */
export const pinIsWeak = (pin, his = []) => {
  const step = (Number(pin[1]) - Number(pin[0]) + 10) % 10;
  return ([0, 1, 9].includes(step) && [2, 3].every((i) => (Number(pin[i]) - Number(pin[i - 1]) + 10) % 10 === step)) || his.includes(pin);
};

/** Each answer of these doors, with its status. @type {Record<string, number>} */
export const PHONE_STATUS = Object.freeze({
  not_signed_in: 401, not_permitted: 403,
  code_ended: 409, code_used: 409, has_a_sign_in: 409, too_many_today: 429, phones_off: 409, not_at_a_school: 409,
  terms_not_agreed: 409, no_date_of_birth: 409, player_is_an_adult: 409, no_phone_account: 409, no_such_phone: 404,
  pin_required: 422, pin_weak: 422, pin_same: 422, pin_choose: 409, words_required: 422, already_answered: 409,
  poster_day: 409, poster_paused: 409, a_parent_starts: 403, sent_too_often: 429, name_required: 422, born_invalid: 422, request_cooldown: 409, no_such_school: 409,
  own_child: 403, not_here: 422, no_phone: 409, phone_here: 409, phone_asked: 409, two_phones: 409, page_closed: 409, office_first: 409, other_says: 409,
  not_eighteen: 409, team_required: 409,
  google_off: 409, google_again: 422, google_already: 409, already_linked: 409, identity_in_use: 409, no_parent_here: 409,
});
/** A go at the words that is kept by the database, so it goes back as an answer (pupil-claim-api.mjs). */
const KEPT = ["words_wrong", "words_used_up", "pin_wrong", "pin_locked"];

/**
 * @param {RouteDeps & { verifier?: import("./firebase-verify.mjs").FirebaseVerifier | null, trustProxyHops?: number, now?: () => number, production?: boolean, claimMs?: number }} deps
 * @returns {{ look: ExactHandler, start: ExactHandler, poster: ExactHandler, state: Handler, code: Handler, yes: Handler, pin: Handler, mine: Handler, remove: Handler, his: Handler, office: Handler, letHimChoose: Handler, officeHis: Handler, officeCode: Handler, googleState: Handler, googleAdd: Handler, googleAsked: Handler, googleYes: Handler, googleNo: Handler }}
 */
export function phonePinRoutes({ pool, secret, verifier = null, trustProxyHops = 0, now = Date.now, production = process.env.NODE_ENV === "production", claimMs = CLAIM_MS }) {
  const err = (/** @type {string} */ code) => Object.assign(new Error(code), { code, status: PHONE_STATUS[code] ?? 409 });
  const byAddress = new RateLimit(now, PHONE_RATE), byCode = new RateLimit(now, PHONE_CODE_RATE);
  const slowly = (/** @type {any} */ req) => {
    const address = limitAddress(req, trustProxyHops, production);
    if (address !== null && byAddress.take(address)) throw rateLimited();
  };
  const codeOf = (/** @type {any} */ body, /** @type {any} */ req) => {
    slowly(req);
    const c = readPhoneCode(secret, body?.code);
    if (!c) throw err("code_ended");
    if (byCode.take(c.pair)) throw rateLimited();
    return c;
  };

  /** @param {(client: any, player: string, body: any) => Promise<unknown>} fn @returns {Handler} */
  const hers = (fn) => async (req, res) => {
    try {
      const player = String(req.params?.id ?? "");
      if (!UUID.test(player)) throw err("not_permitted");
      res.json(await runAsPrincipal(pool, secret, req.headers?.authorization, (client) => fn(client, player, req.body ?? {})));
    } catch (/** @type {any} */ e) {
      if (e.status && typeof e.code === "string") return res.status(e.status).json({ error: e.code });
      if (e.code === "42501") return res.status(403).json({ error: "not_permitted" });
      console.error("a boy's phone →", safeErr(e));
      res.status(500).json({ error: "error" });
    }
  };
  /** His own, signed in on his phone: nobody is named. @param {(client: any, body: any) => Promise<unknown>} fn @returns {Handler} */
  const own = (fn) => async (req, res) => hers((client, _player, body) => fn(client, body))({ ...req, params: { id: NOBODY } }, res);
  const verdict = (/** @type {any} */ r) => { if (!r?.ok) throw err(r?.reason ?? "not_permitted"); return { ok: true }; };
  // An answer that could not be kept is one all the same: what it settled stays settled, so it is not thrown.
  const said = (/** @type {any} */ x) => (x.rows[0]?.reason === "identity_in_use" ? { ok: false, reason: "identity_in_use" } : verdict(x.rows[0]));
  const stateOf = async (/** @type {any} */ client, /** @type {string} */ player) => {
    const { rows: [s] } = await client.query(`select * from phone_signin_state($1)`, [player]);
    if (!s) throw err("not_permitted");
    return s;
  };
  /** Another phone, once his page is open: why none can be added, the one that waits for her, and the ones somebody has to say are his. */
  const addOf = async (/** @type {any} */ client, /** @type {string} */ player) => (await client.query(`select refusal, waits, waits_name, tries, asked, asked_mine from phone_add_state($1)`, [player])).rows[0] ?? null;
  /** The PIN she chose, as Postgres may hold it. Refused here where it is not one, or is easy to guess. `claim`: with a request from the poster. */
  const macOf = async (/** @type {any} */ client, /** @type {string} */ player, /** @type {unknown} */ pin, /** @type {string | null} */ claim = null) => {
    if (typeof pin !== "string" || !isPin(pin)) throw err("pin_required");
    const { rows: [b] } = claim ? await client.query(`select account_id, digits from phone_request_digits($1)`, [claim]) : await client.query(`select account_id, digits from phone_birth_digits($1)`, [player]);
    if (!b) throw err("not_permitted");
    if (pinIsWeak(pin, b.digits)) throw err("pin_weak");
    return pinMac(secret, b.account_id, pin);
  };

  /** The keys this phone holds, as they stand beside the boy the code is for. @param {any} body @param {string} player */
  const holds = async (body, player) => {
    const keys = Array.isArray(body?.holds) ? body.holds.filter((/** @type {unknown} */ k) => typeof k === "string" && UUID.test(k)).slice(0, 10) : [];
    return keys.length ? (await pool.query(`select key_id, standing from phone_keys_here($1, $2::uuid[])`, [player, keys])).rows : [];
  };

  return {
    look: async (body, req) => {
      const c = codeOf(body, req);
      const said = [c.pair, c.player, c.by, c.until];
      let { rows: [r] } = await pool.query(c.office ? `select * from phone_office_look($1, $2, $3, to_timestamp($4))` : `select * from phone_code_look($1, $2, $3, to_timestamp($4))`, said);
      if (!c.office && r?.reason === "has_a_sign_in") ({ rows: [r] } = await pool.query(`select * from phone_add_look($1, $2, $3, to_timestamp($4))`, said));
      if (!r || r.reason) throw err(r?.reason ?? "code_ended");
      if ((await holds(body, c.player)).some((h) => h.standing === "his")) throw err("phone_here");
      return { name: r.first_name };
    },
    start: async (body, req) => {
      const c = codeOf(body, req), jwk = publicJwkOf(body?.stay?.jwk), device = body?.deviceId;
      if (typeof device !== "string" || !device.trim() || device.length > 200) throw new AuthError("missing_device");
      if (!jwk) throw err("phones_off");   // a browser that can't keep a key: there is nothing here to sign him in with
      if ((await holds(body, c.player)).some((h) => h.standing === "his")) throw err("phone_here");
      const gone = async () => (await holds(body, c.player)).filter((h) => h.standing !== "his").map((h) => h.key_id);
      // The office's, for a boy of eighteen: a key and no sign-in, and the phone asks him to choose his PIN, or for the one he has.
      if (c.office) {
        const { rows: [his] } = await pool.query(`select * from phone_office_start($1, $2, $3, to_timestamp($4), $5, $6, $7)`,
          [c.pair, c.player, c.by, c.until, device, JSON.stringify(jwk), phoneName(req.headers?.["user-agent"])]);
        if (!his?.ok) throw err(his?.reason ?? "code_ended");
        return { stay: { key: his.key_id }, gone: await gone() };
      }
      const { rows: [r] } = await pool.query(`select * from phone_account_start($1, $2, $3, to_timestamp($4), $5, $6, $7, $8)`,
        [c.pair, c.player, c.by, c.until, device, JSON.stringify(jwk), phoneName(req.headers?.["user-agent"]), TOKEN.ttlSec]);
      if (r?.reason === "has_a_sign_in") {
        const { rows: [more] } = await pool.query(`select * from phone_add_start($1, $2, $3, to_timestamp($4), $5, $6, $7)`,
          [c.pair, c.player, c.by, c.until, device, JSON.stringify(jwk), phoneName(req.headers?.["user-agent"])]);
        if (!more?.ok) throw err(more?.reason ?? r.reason);
        return { stay: { key: more.key_id }, gone: await gone() };
      }
      if (!r?.ok) throw err(r?.reason ?? "code_ended");
      return { token: signToken({ userId: r.user_id, deviceId: device, sessionId: r.session_id, epoch: r.epoch }, secret), stay: { key: r.key_id }, gone: await gone() };
    },
    poster: async (body, req) => {
      slowly(req);
      const jwk = publicJwkOf(body?.stay?.jwk), device = body?.deviceId;
      if (typeof device !== "string" || !device.trim() || device.length > 200) throw new AuthError("missing_device");
      if (!jwk) throw err("phones_off");
      // The day he types is compared in the database and dropped, as /api/pupil/claim's is; one that is no day is none.
      const born = typeof body.born === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.born) && !Number.isNaN(Date.parse(body.born)) && new Date(body.born).toISOString().startsWith(body.born) ? body.born : null;
      const until = new Promise((done) => { setTimeout(done, claimMs); });
      const said = pool.query(`select * from phone_poster_start($1, $2, $3, $4::date, $5, $6, $7, $8)`,
        [String(body.token ?? "").slice(0, 100), typeof body.name === "string" ? body.name.slice(0, 200) : "", typeof body.year === "string" ? body.year.slice(0, 100) : null, born,
          device, JSON.stringify(jwk), phoneName(req.headers?.["user-agent"]), TOKEN.ttlSec]);
      // The same time for every answer, whoever he said he is.
      const [{ rows: [r] }] = await Promise.all([said, until]);
      if (!r?.ok) throw err(r?.reason ?? "poster_day");
      return { token: signToken({ userId: r.user_id, deviceId: device, sessionId: r.session_id, epoch: r.epoch }, secret), stay: { key: r.key_id } };
    },

    state: hers(async (client, player) => {
      const s = await stateOf(client, player);
      const { rows } = await client.query(`select key_id, name, added_at, added_by, opened_at from pupil_phones($1)`, [player]);
      const add = s.opened ? await addOf(client, player) : null;
      return { refusal: s.refusal ?? null, claim: s.claim_id ?? null, opened: s.opened, schoolSaid: s.school_said, youSaid: s.you_said, needsPin: s.needs_pin, tries: s.tries ?? null,
        officeFirst: s.office_first, locked: s.locked, sentAt: s.sent_at ?? null,
        add: add && { refusal: add.refusal ?? null, waits: add.waits ? { key: add.waits, name: add.waits_name ?? "A phone", tries: add.tries } : null },
        phones: rows.map((/** @type {any} */ r) => ({ key: r.key_id, name: r.name, addedAt: r.added_at, addedBy: r.added_by, openedAt: r.opened_at ?? null,
          asked: add?.asked?.includes(r.key_id) ? "you" : add?.asked_mine?.includes(r.key_id) ? "others" : null })) };
    }),
    code: hers(async (client, player) => {
      const s = await stateOf(client, player);
      const no = s.refusal === "has_a_sign_in" && s.opened ? (await addOf(client, player) ?? s).refusal : s.refusal;
      if (no) throw err(no);
      const { rows: [me] } = await client.query(`select app_user_id() as id`);
      const until = Math.floor(now() / 1000) + CODE_SEC;
      return { code: phoneCode(secret, { pair: randomUUID(), player, by: me.id, until }), until: new Date(until * 1000).toISOString(), seconds: CODE_SEC };
    }),
    yes: hers(async (client, player, body) => {
      // From the poster: she did not start it, so it is named by her card, and the database says whether it is hers to answer.
      const claim = typeof body.claim === "string" && UUID.test(body.claim) ? body.claim : null;
      const s = claim ? { claim_id: claim, opened: false } : await stateOf(client, player);
      if (!s.claim_id) throw err("not_permitted");
      if (s.opened) {
        // Another phone: his PIN stays as it is, unless she chose a new one with him.
        const { rows: [y] } = await client.query(`select * from pupil_phone_yes($1, $2, $3)`,
          [player, typeof body.words === "string" ? body.words.slice(0, 100) : null, body.pin == null ? null : await macOf(client, player, body.pin)]);
        if (KEPT.includes(y?.reason)) return { ok: false, reason: y.reason, tries: y.tries };
        return { ...verdict(y), open: true, held: null };
      }
      const mac = await macOf(client, player, body.pin, claim);
      const { rows: [r] } = await client.query(`select * from pupil_pin_yes($1, $2, $3)`, [s.claim_id, typeof body.words === "string" ? body.words.slice(0, 100) : null, mac]);
      if (KEPT.includes(r?.reason)) return { ok: false, reason: r.reason, ...(r.tries == null ? {} : { tries: r.tries }) };
      return { ...verdict(r), open: r.is_open === true, held: r.held ?? null };
    }),
    pin: hers(async (client, player, body) => {
      const mac = await macOf(client, player, body.pin);
      const { rows: [r] } = await client.query(`select * from pupil_pin_set($1, $2)`, [player, mac]);
      return verdict(r);
    }),
    mine: own(async (client, body) => {
      const { rows: [b] } = await client.query(`select account_id, digits from my_pin_digits()`);
      if (!b) throw err("no_phone_account");
      if (!isPin(body.pin) || !isPin(body.newPin)) throw err("pin_required");
      if (body.pin !== body.newPin && pinIsWeak(body.newPin, b.digits)) throw err("pin_weak");
      const { rows: [r] } = await client.query(`select * from pupil_pin_change($1, $2)`, [pinMac(secret, b.account_id, body.pin), pinMac(secret, b.account_id, body.newPin)]);
      if (KEPT.includes(r?.reason)) return { ok: false, reason: r.reason, tries: r.tries };
      return verdict(r);
    }),
    googleState: own(async (client) => {
      const { rows: [g] } = await client.query(`select address, asked_on::text, linked from my_google()`);
      return { google: g ? { address: g.address, on: g.asked_on, linked: g.linked === true } : null };
    }),
    googleAdd: own(async (client, body) => {
      const { rows: [b] } = await client.query(`select account_id from my_pin_digits()`);
      if (!b) throw err("no_phone_account");
      if (!isPin(body.pin)) throw err("pin_required");
      if (!verifier) throw err("google_off");
      // Google's own refusals are 401, and his session here has nothing wrong with it.
      const id = await verifier.verify(body.idToken, { freshSec: FRESH_SEC }).catch((/** @type {any} */ e) => { throw e?.status === 401 ? err("google_again") : e; });
      const { rows: [r] } = await client.query(`select * from pupil_google_ask($1, $2, $3, $4)`, [pinMac(secret, b.account_id, body.pin), id.provider, id.uid, id.email]);
      if (KEPT.includes(r?.reason)) return { ok: false, reason: r.reason, tries: r.tries };
      return { ...verdict(r), open: r.is_open === true, address: id.email };
    }),
    googleAsked: own(async (client) => {
      const { rows } = await client.query(`select google_id, player_id, player_name, address, asked_on::text from pupil_google_mine()`);
      return { rows: rows.map((/** @type {any} */ r) => ({ id: r.google_id, playerId: r.player_id, playerName: r.player_name, address: r.address, askedOn: r.asked_on })) };
    }),
    googleYes: hers(async (client, id) => said(await client.query(`select * from pupil_google_say($1, true)`, [id]))),
    googleNo: hers(async (client, id) => said(await client.query(`select * from pupil_google_say($1, false)`, [id]))),
    remove: hers(async (client, player, body) => {
      if (typeof body.key !== "string" || !UUID.test(body.key)) throw err("no_such_phone");
      const { rows: [r] } = await client.query(`select * from pupil_phone_remove($1, $2)`, [player, body.key]);
      return verdict(r);
    }),

    his: hers(async (client, player, body) => {
      if (typeof body.key !== "string" || !UUID.test(body.key)) throw err("no_such_phone");
      const { rows: [r] } = await client.query(`select * from pupil_phone_his($1, $2, null)`, [player, body.key]);
      return verdict(r);
    }),

    office: hers(async (client, player) => {
      const { rows: [r] } = await client.query(`select phones, locked, choosing_until, second_waits, own_child, first, opened from phone_office($1)`, [player]);
      const { rows: asked } = r ? await client.query(`select key_id, name, added_at, added_by from phone_office_asked($1)`, [player]) : { rows: [] };
      const { rows: [of18] } = await client.query(`select refusal, has_account from phone_office_adult($1)`, [player]);
      return { adult: of18 ? { refusal: of18.refusal ?? null, has: of18.has_account === true } : null, phone: r ? { phones: r.phones, locked: r.locked, choosingUntil: r.choosing_until ?? null, secondWaits: r.second_waits === true, ownChild: r.own_child === true, first: r.first === true, opened: r.opened === true,
        asked: asked.map((/** @type {any} */ a) => ({ key: a.key_id, name: a.name, addedAt: a.added_at, addedBy: a.added_by })) } : null };
    }),
    letHimChoose: hers(async (client, player, body) => {
      const { rows: [r] } = await client.query(`select * from pupil_pin_reset_open($1, $2)`, [player, body.here === true]);
      return { ...verdict(r), until: r.until, second: r.second === true };
    }),
    officeCode: hers(async (client, player, body) => {
      const { rows: [r] } = await client.query(`select ok, reason from phone_office_ask($1, $2)`, [player, body.here === true]);
      verdict(r);
      const { rows: [me] } = await client.query(`select app_user_id() as id`);
      return { code: phoneCode(secret, { pair: randomUUID(), player, by: me.id, until: Math.floor(now() / 1000) + CODE_SEC, office: true }), seconds: CODE_SEC };
    }),
    officeHis: hers(async (client, player, body) => {
      if (typeof body.key !== "string" || !UUID.test(body.key)) throw err("no_such_phone");
      const { rows: [r] } = await client.query(`select * from pupil_phone_his($1, $2, $3)`, [player, body.key, body.here === true]);
      return verdict(r);
    }),
  };
}
