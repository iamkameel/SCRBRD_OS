/**
 * SCRBRD — limits on the routes that call a model.
 *
 * Every call to a model costs money, and the provider's spending cap is shared
 * with the scorebook reader: a caller who spends it stops the reader too. So
 * each AI route takes a token per client address (before anything else) and
 * one per account (once the session is known), with the public pages' token
 * bucket (RateLimit). An empty bucket is the shared 429 (rateLimited()).
 *
 * The state is this process's memory: created once at start, kept across
 * requests, emptied by a restart. The address is read through
 * PUBLIC_TRUST_PROXY_HOPS, as every other limit's is; behind a proxy with it
 * unset, every caller shares one address bucket.
 *
 * The rates:
 *   commentary   one line per delivery. A ball is bowled every half minute or
 *                so; twelve a minute with a burst of twelve covers a scorer
 *                catching up after a gap. The address bucket is a ground's:
 *                several scorers on one connection.
 *   statsMagic   a question someone types. Six a minute each.
 *   reader       a scorebook page set to a vision model, an innings at a time,
 *                and already one read per import at once. Six a minute each,
 *                with a burst of ten for an office catching up on a pile of
 *                imports, or retrying after a refusal; twenty an address.
 */
import { RateLimit, clientAddress, rateLimited } from "../public/public-api.mjs";

/** @typedef {{ perMinute: number, burst: number }} Rate */
/** @typedef {"commentary" | "statsMagic" | "reader"} AiRoute */

/** @type {Readonly<Record<AiRoute, { perUser: Rate, perAddress: Rate }>>} */
export const AI_RATES = Object.freeze({
  commentary: Object.freeze({ perUser: Object.freeze({ perMinute: 12, burst: 12 }), perAddress: Object.freeze({ perMinute: 60, burst: 30 }) }),
  statsMagic: Object.freeze({ perUser: Object.freeze({ perMinute: 6, burst: 6 }),   perAddress: Object.freeze({ perMinute: 30, burst: 15 }) }),
  reader:     Object.freeze({ perUser: Object.freeze({ perMinute: 6, burst: 10 }),  perAddress: Object.freeze({ perMinute: 20, burst: 20 }) }),
});

/**
 * @param {{ trustProxyHops?: number, now?: () => number }} [deps]
 */
export function aiLimits({ trustProxyHops = 0, now = Date.now } = {}) {
  /** @type {Record<string, { user: RateLimit, address: RateLimit }>} */
  const buckets = {};
  for (const [route, r] of Object.entries(AI_RATES)) {
    buckets[route] = { user: new RateLimit(now, r.perUser), address: new RateLimit(now, r.perAddress) };
  }
  return {
    /** Before the session is read. @param {AiRoute} route @param {any} req */
    byAddress(route, req) {
      if (buckets[route].address.take(clientAddress(req, trustProxyHops))) throw rateLimited();
    },
    /** Once it is. @param {AiRoute} route @param {string} userId */
    byUser(route, userId) {
      if (buckets[route].user.take(String(userId))) throw rateLimited();
    },
  };
}

/** @typedef {ReturnType<typeof aiLimits>} AiLimits */
