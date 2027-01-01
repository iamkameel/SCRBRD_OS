/**
 * SCRBRD — staying signed in: a phone's own key (db/220, docs/design/STAYING_SIGNED_IN.md).
 *
 * The token lasts thirty minutes, as it always has. A phone may hold a key that
 * gets the next one, and does nothing else:
 *
 *   POST /api/auth/stay/challenge { key }                         → { challenge }
 *   POST /api/auth/stay/renew     { key, challenge, session, sig, pin? } → { token, resumed }
 *
 * The public half arrives INSIDE A SIGN-IN (`stay: { jwk, keep }` on redeem, firebase
 * and dev-login), so a token can never add one. What the phone signs is always the
 * server's fresh challenge, so nothing signed today is any use tomorrow.
 *
 * A refusal the phone acts on is 401 stay_over (the time is up: the page is kept
 * behind the sign-in) or 401 session_revoked (ended on purpose: the page goes).
 * 401 stay_proof is a proof that was not right: it ends nothing, and the phone asks
 * for another challenge. 429 ends nothing either. A phone whose boy has no email (db/264) may be answered
 * pin_needed, pin_wrong and pin_locked (with `tries`), pin_not_set or phone_removed, and
 * pin_choose, pin_second and pin_weak while the office lets him choose a new one (db/265), and phone_waits (with the two `words`
 * his parent reads off it) or phone_asked, where nobody has said yet that this phone is his: his screens say each in words.
 *
 * The pad's own key (pad-resume.mjs) is another thing altogether and is not touched.
 */
import { createHmac, createPublicKey, randomBytes, verify as verifySignature } from "node:crypto";
import { AuthError, TOKEN, signToken } from "./auth.mjs";
import { publicJwkOf } from "./pad-resume.mjs";
import { isPin, pinIsWeak, pinMac } from "./phone-pin.mjs";
import { RateLimit, limitAddress, rateLimited } from "../public/public-api.mjs";
/** @import { Db, Pool, ExactHandler } from "../api-types.mjs" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A school's worth of phones behind one address, each twice an exchange; and one phone's own, its tabs together. */
export const STAY_RATE = Object.freeze({ perMinute: 600, burst: 300 });
export const STAY_KEY_RATE = Object.freeze({ perMinute: 30, burst: 30 });

/** What a phone signs. Written the same in apps/web/src/lib/deviceKey.js. @param {string} key @param {string} challenge @param {string | null} session */
export const stayWords = (key, challenge, session) => `scrbrd-stay-1.${key}.${challenge}.${session ?? "-"}`;

/** A plain name for a phone, from what its browser says it is. Never the words themselves. @param {unknown} agent */
export function phoneName(agent) {
  const a = typeof agent === "string" ? agent : "";
  const what = /iPhone/.test(a) ? "iPhone" : /iPad/.test(a) ? "iPad" : /Android/.test(a) ? (/Mobile/.test(a) ? "Android phone" : "Android tablet")
    : /Windows/.test(a) ? "Windows computer" : /Macintosh/.test(a) ? "Mac" : /CrOS/.test(a) ? "Chromebook" : /Linux/.test(a) ? "Linux computer" : "A device";
  const how = /SamsungBrowser/.test(a) ? "Samsung Internet" : /Edg/.test(a) ? "Edge" : /Firefox|FxiOS/.test(a) ? "Firefox" : /Chrome|CriOS/.test(a) ? "Chrome" : /Safari/.test(a) ? "Safari" : "";
  return how ? `${what}, ${how}` : what;
}

/**
 * The end of every sign-in: a session, the token for it, and the phone's key kept if
 * one was sent and staying signed in is on. A key that cannot be read is left out: the
 * sign-in itself is good.
 * @param {Db} db  the pool: nobody is signed in yet
 * @param {string} secret
 * @param {{ userId: string, deviceId: unknown, byCode?: boolean, stay?: any, agent?: unknown }} who
 * @returns {Promise<{ token: string, stay?: { key: string } }>}
 */
export async function signInToken(db, secret, { userId, deviceId, byCode = false, stay, agent }) {
  if (typeof deviceId !== "string" || !deviceId.trim() || deviceId.length > 200) throw new AuthError("missing_device");
  const jwk = stay ? publicJwkOf(stay.jwk) : null;
  const { rows: [s] } = await db.query(`select * from auth_session_open_by($1, $2, $3, $4, $5, $6, $7)`,
    [userId, deviceId, TOKEN.ttlSec, byCode, jwk && JSON.stringify(jwk), stay?.keep === true, phoneName(agent)]);
  if (!s?.session_id) throw new AuthError("account_inactive");
  const token = signToken({ userId, deviceId, sessionId: s.session_id, epoch: s.epoch }, secret);
  return s.key_id ? { token, stay: { key: s.key_id } } : { token };
}

/**
 * @param {{ pool: Pool, secret: string, trustProxyHops?: number, now?: () => number, production?: boolean }} deps
 * @returns {{ challenge: ExactHandler, renew: ExactHandler }}
 */
export function stayRoutes({ pool, secret, trustProxyHops = 0, now = Date.now, production = process.env.NODE_ENV === "production" }) {
  const byAddress = new RateLimit(now, STAY_RATE), byKey = new RateLimit(now, STAY_KEY_RATE);
  const hashOf = (/** @type {string} */ raw) => createHmac("sha256", secret).update(`stay:${raw}`).digest("hex");
  const keyOf = (/** @type {any} */ body, /** @type {any} */ req) => {
    const address = limitAddress(req, trustProxyHops, production);
    if (address !== null && byAddress.take(address)) throw rateLimited();
    if (typeof body?.key !== "string" || !UUID.test(body.key)) throw new AuthError("stay_over");
    if (byKey.take(body.key.toLowerCase())) throw rateLimited();
    return body.key.toLowerCase();
  };
  return {
    challenge: async (body, req) => {
      const key = keyOf(body, req), raw = randomBytes(32).toString("base64url");
      const { rows: [r] } = await pool.query(`select stay_challenge_start($1, $2) as ok`, [key, hashOf(raw)]);
      if (!r?.ok) throw new AuthError("stay_over");
      return { challenge: raw };
    },
    renew: async (body, req) => {
      const key = keyOf(body, req);
      const { challenge, sig } = body, session = body.session ?? null;
      if (typeof challenge !== "string" || challenge.length > 100 || typeof sig !== "string" || sig.length > 200
          || (session !== null && !(typeof session === "string" && UUID.test(session)))) throw new AuthError("stay_proof");
      const { rows: [k] } = await pool.query(`select stay_key_public($1) as jwk`, [key]);
      if (!k?.jwk) throw new AuthError("stay_over");
      let good = false;
      try {
        good = verifySignature("sha256", Buffer.from(stayWords(key, challenge, session)),
          { key: createPublicKey({ key: k.jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"));
      } catch { /* not a signature */ }
      if (!good) throw new AuthError("stay_proof");
      // A PIN beside the proof (db/264), on a phone of that kind alone. A phone that has to give one is answered 401 pin_needed,
      // and a wrong one says how many goes are left. It goes to the database as its HMAC, never as itself.
      const pin = body.pin ?? null;
      const { rows: [who] } = pin === null ? { rows: [] } : await pool.query(`select phone_key_account($1) as id`, [key]);
      if (pin !== null && !(isPin(pin) && who?.id)) throw new AuthError("stay_proof");
      // The office let him choose a new one (db/265): this is it, and not a go. Once those ten minutes are over the plain renew says what is asked.
      const { rows: [mine] } = pin !== null && body.choose === true ? await pool.query(`select account_id, digits from phone_choose_digits($1)`, [key]) : { rows: [] };
      if (mine && pinIsWeak(pin, mine.digits)) throw new AuthError("pin_weak");
      // He is eighteen and a parent chose the one he has (db/267): that one, as a go, and his own beside it.
      const his = body.own ?? null;
      if (his !== null && !(isPin(his) && pin !== null && body.choose !== true)) throw new AuthError("stay_proof");
      const { rows: [own] } = his !== null ? await pool.query(`select account_id, digits from phone_own_digits($1)`, [key]) : { rows: [] };
      if (own && his !== pin && pinIsWeak(his, own.digits)) throw new AuthError("pin_weak");
      const plain = pin === null || (body.choose === true && !mine);
      const { rows: [r] } = plain ? await pool.query(`select * from stay_renew($1, $2, $3, $4)`, [key, hashOf(challenge), session, TOKEN.ttlSec])
        : own ? await pool.query(`select * from phone_own_pin($1, $2, $3, $4, $5, $6)`, [key, hashOf(challenge), session, TOKEN.ttlSec, pinMac(secret, own.account_id, pin), pinMac(secret, own.account_id, his)])
        : await pool.query(mine ? `select * from phone_choose($1, $2, $3, $4, $5)` : `select * from phone_renew($1, $2, $3, $4, $5)`, [key, hashOf(challenge), session, TOKEN.ttlSec, pinMac(secret, /** @type {any} */ (who).id, pin)]);
      if (!r?.ok) {
        const more = Number.isInteger(r?.tries) ? { tries: r.tries } : {};
        if (r?.reason === "phone_waits") Object.assign(more, { words: (await pool.query(`select phone_waits_words($1) as words`, [key])).rows[0]?.words ?? undefined });
        if (r?.reason === "phone_asked") await pool.query(`select phone_asked_now($1)`, [key]);   // a link that ran out on its day: this is when they are told
        throw Object.assign(new AuthError(r?.reason ?? "stay_proof"), more);
      }
      return { token: signToken({ userId: r.user_id, deviceId: r.device_id, sessionId: r.session_id, epoch: r.epoch }, secret), resumed: r.resumed };
    },
  };
}
