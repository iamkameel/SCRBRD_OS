#!/usr/bin/env node
/**
 * The limits on the AI routes (ai-limits.mjs) and on redeeming a login code
 * (signin-api.mjs redeemLimit()), on a fake clock: each refuses after its
 * burst with the shared 429, and lets the caller back in once the bucket
 * refills. One instance holds its state across calls, as the server's does
 * across requests.
 */
import { aiLimits, AI_RATES } from "./ai-limits.mjs";
import { redeemLimit, REDEEM_RATE, REDEEM_EMAIL_RATE } from "../auth/signin-api.mjs";
import { rateLimited, RATE_LIMITED_DETAIL } from "../public/public-api.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [d] */
const ok = (n, c, d) => { if (c) { pass++; console.log("  ✓", n); } else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };

/** @param {() => void} fn */
const refusal = (fn) => { try { fn(); return null; } catch (/** @type {any} */ e) { return e; } };
/** A request from `ip`, as clientAddress() reads it with no proxy. @param {string} ip */
const from = (ip) => ({ socket: { remoteAddress: ip }, headers: {} });

// ── the shared refusal ──
{
  const e = rateLimited();
  ok("the refusal is 429 rate_limited with a plain sentence",
     e.status === 429 && e.code === "rate_limited" && e.message === "rate_limited" && e.detail === RATE_LIMITED_DETAIL);
}

// ── each AI route, per account ──
for (const route of /** @type {const} */ (["commentary", "statsMagic", "reader"])) {
  let t = 0;
  const lim = aiLimits({ now: () => t });
  const { burst, perMinute } = AI_RATES[route].perUser;
  let served = 0;
  for (let i = 0; i < burst; i++) if (!refusal(() => lim.byUser(route, "u1"))) served++;
  ok(`${route}: an account is served its burst of ${burst}`, served === burst, `${served}`);
  const e = refusal(() => lim.byUser(route, "u1"));
  ok(`${route}: the next is refused with the shared 429`, e?.status === 429 && e?.code === "rate_limited");
  ok(`${route}: another account is not affected`, refusal(() => lim.byUser(route, "u2")) === null);
  t += Math.ceil(60_000 / perMinute);
  ok(`${route}: one refill later, the account is served again`, refusal(() => lim.byUser(route, "u1")) === null);
  ok(`${route}: and only once`, refusal(() => lim.byUser(route, "u1"))?.status === 429);
  t += 60_000;
  let again = 0;
  for (let i = 0; i < burst; i++) if (!refusal(() => lim.byUser(route, "u1"))) again++;
  ok(`${route}: a minute's quiet refills the burst`, again === Math.min(burst, perMinute), `${again}`);
}

// ── each AI route, per address ──
for (const route of /** @type {const} */ (["commentary", "statsMagic", "reader"])) {
  let t = 0;
  const lim = aiLimits({ now: () => t });
  const { burst, perMinute } = AI_RATES[route].perAddress;
  for (let i = 0; i < burst; i++) lim.byAddress(route, from("10.0.0.1"));
  ok(`${route}: an address past its burst of ${burst} is refused`, refusal(() => lim.byAddress(route, from("10.0.0.1")))?.status === 429);
  ok(`${route}: another address is not`, refusal(() => lim.byAddress(route, from("10.0.0.2"))) === null);
  t += Math.ceil(60_000 / perMinute);
  ok(`${route}: the address recovers after a refill`, refusal(() => lim.byAddress(route, from("10.0.0.1"))) === null);
}

// ── the routes do not share buckets ──
{
  const t = 0;
  const lim = aiLimits({ now: () => t });
  for (let i = 0; i < AI_RATES.statsMagic.perUser.burst; i++) lim.byUser("statsMagic", "u1");
  ok("an account out of Stats-Magic still has commentary", refusal(() => lim.byUser("commentary", "u1")) === null);
}

// ── behind a proxy: the address is the forwarded one ──
{
  const t = 0;
  const lim = aiLimits({ now: () => t, trustProxyHops: 1 });
  const via = (/** @type {string} */ ip) => ({ socket: { remoteAddress: "10.9.9.9" }, headers: { "x-forwarded-for": ip } });
  for (let i = 0; i < AI_RATES.commentary.perAddress.burst; i++) lim.byAddress("commentary", via("1.1.1.1"));
  ok("behind one proxy, one client's burst is its own", refusal(() => lim.byAddress("commentary", via("1.1.1.1")))?.status === 429
     && refusal(() => lim.byAddress("commentary", via("2.2.2.2"))) === null);
}

// ── redeeming a code ──
{
  ok("redeem: per address 30 a minute, a burst of 30", REDEEM_RATE.perMinute === 30 && REDEEM_RATE.burst === 30);
  ok("redeem: per email 10 a minute, a burst of 5", REDEEM_EMAIL_RATE.perMinute === 10 && REDEEM_EMAIL_RATE.burst === 5);

  let t = 0;
  const lim = redeemLimit({ now: () => t });
  for (let i = 0; i < REDEEM_EMAIL_RATE.burst; i++) lim(from("10.0.0.1"), "Pupil@Example.invalid");
  const e = refusal(() => lim(from("10.0.0.1"), "pupil@example.invalid "));
  ok("redeem: one email past its burst is refused, whatever its case or spaces",
     e?.status === 429 && e?.code === "rate_limited" && e?.detail === RATE_LIMITED_DETAIL);
  ok("redeem: another email on the same address is served", refusal(() => lim(from("10.0.0.1"), "other@example.invalid")) === null);
  t += Math.ceil(60_000 / REDEEM_EMAIL_RATE.perMinute);
  ok("redeem: the email recovers after a refill", refusal(() => lim(from("10.0.0.1"), "pupil@example.invalid")) === null);

  t = 0;
  const byIp = redeemLimit({ now: () => t });
  let served = 0;
  for (let i = 0; i < REDEEM_RATE.burst; i++) if (!refusal(() => byIp(from("10.0.0.7"), `p${i}@example.invalid`))) served++;
  ok("redeem: a class of 30 on one address is served at once", served === REDEEM_RATE.burst, `${served}`);
  ok("redeem: the 31st on that address is refused", refusal(() => byIp(from("10.0.0.7"), "p99@example.invalid"))?.status === 429);
  ok("redeem: a missing email is still limited by address", refusal(() => byIp(from("10.0.0.7"), undefined))?.status === 429);
  ok("redeem: another address is not", refusal(() => byIp(from("10.0.0.8"), "p99@example.invalid")) === null);
  t += Math.ceil(60_000 / REDEEM_RATE.perMinute);
  ok("redeem: the address recovers after a refill", refusal(() => byIp(from("10.0.0.7"), "p98@example.invalid")) === null);
}

console.log(`\nAI AND REDEEM LIMITS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
