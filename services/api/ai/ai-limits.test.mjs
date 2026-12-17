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
import { rateLimited, RATE_LIMITED_DETAIL, isPrivateAddress, limitAddress } from "../public/public-api.mjs";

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
  for (let i = 0; i < burst; i++) lim.byAddress(route, from("203.0.113.1"));
  ok(`${route}: an address past its burst of ${burst} is refused`, refusal(() => lim.byAddress(route, from("203.0.113.1")))?.status === 429);
  ok(`${route}: another address is not`, refusal(() => lim.byAddress(route, from("203.0.113.2"))) === null);
  t += Math.ceil(60_000 / perMinute);
  ok(`${route}: the address recovers after a refill`, refusal(() => lim.byAddress(route, from("203.0.113.1"))) === null);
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
  for (let i = 0; i < AI_RATES.commentary.perAddress.burst; i++) lim.byAddress("commentary", via("198.51.100.1"));
  ok("behind one proxy, one client's burst is its own", refusal(() => lim.byAddress("commentary", via("198.51.100.1")))?.status === 429
     && refusal(() => lim.byAddress("commentary", via("198.51.100.2"))) === null);
}

// ── redeeming a code ──
{
  ok("redeem: per address 30 a minute, a burst of 30", REDEEM_RATE.perMinute === 30 && REDEEM_RATE.burst === 30);
  ok("redeem: per email 10 a minute, a burst of 5", REDEEM_EMAIL_RATE.perMinute === 10 && REDEEM_EMAIL_RATE.burst === 5);

  let t = 0;
  const lim = redeemLimit({ now: () => t });
  for (let i = 0; i < REDEEM_EMAIL_RATE.burst; i++) lim(from("203.0.113.1"), "Pupil@Example.invalid");
  const e = refusal(() => lim(from("203.0.113.1"), "pupil@example.invalid "));
  ok("redeem: one email past its burst is refused, whatever its case or spaces",
     e?.status === 429 && e?.code === "rate_limited" && e?.detail === RATE_LIMITED_DETAIL);
  ok("redeem: another email on the same address is served", refusal(() => lim(from("203.0.113.1"), "other@example.invalid")) === null);
  t += Math.ceil(60_000 / REDEEM_EMAIL_RATE.perMinute);
  ok("redeem: the email recovers after a refill", refusal(() => lim(from("203.0.113.1"), "pupil@example.invalid")) === null);

  t = 0;
  const byIp = redeemLimit({ now: () => t });
  let served = 0;
  for (let i = 0; i < REDEEM_RATE.burst; i++) if (!refusal(() => byIp(from("203.0.113.7"), `p${i}@example.invalid`))) served++;
  ok("redeem: a class of 30 on one address is served at once", served === REDEEM_RATE.burst, `${served}`);
  ok("redeem: the 31st on that address is refused", refusal(() => byIp(from("203.0.113.7"), "p99@example.invalid"))?.status === 429);
  ok("redeem: a missing email is still limited by address", refusal(() => byIp(from("203.0.113.7"), undefined))?.status === 429);
  ok("redeem: another address is not", refusal(() => byIp(from("203.0.113.8"), "p99@example.invalid")) === null);
  t += Math.ceil(60_000 / REDEEM_RATE.perMinute);
  ok("redeem: the address recovers after a refill", refusal(() => byIp(from("203.0.113.7"), "p98@example.invalid")) === null);
}

// ── an address that cannot be trusted is not limited ──
{
  for (const a of ["127.0.0.1", "::1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.1.1",
                   "100.64.0.1", "::ffff:10.0.0.1", "fd00::1", "fe80::1", "unknown", ""]) {
    ok(`${a || "(empty)"} is private or unreadable`, isPrivateAddress(a) === true);
  }
  for (const a of ["203.0.113.5", "172.32.0.1", "100.128.0.1", "::ffff:198.51.100.7", "2001:db8::1"]) {
    ok(`${a} is a client's`, isPrivateAddress(a) === false);
  }
  ok("hops 0 in production: no address", limitAddress(from("203.0.113.5"), 0, true) === null);
  ok("hops 0 in development: the socket's", limitAddress(from("203.0.113.5"), 0, false) === "203.0.113.5");
  ok("one hop in production: the forwarded one",
     limitAddress({ socket: { remoteAddress: "10.9.9.9" }, headers: { "x-forwarded-for": "198.51.100.1" } }, 1, true) === "198.51.100.1");
  ok("a proxy's own private address is never a key", limitAddress(from("10.9.9.9"), 1, true) === null);

  // Hops 0 in production, behind a proxy: every request is the proxy's. The
  // address buckets are skipped; a whole school is not locked out, and the
  // per-email and per-account buckets still hold.
  const t = 0;
  const redeem = redeemLimit({ now: () => t, trustProxyHops: 0, production: true });
  let served = 0;
  for (let i = 0; i < 100; i++) if (!refusal(() => redeem(from("10.9.9.9"), `p${i}@example.invalid`))) served++;
  ok("hops 0 in production: 100 redeems by 100 people through one proxy are all served", served === 100, `${served}`);
  for (let i = 0; i < REDEEM_EMAIL_RATE.burst; i++) redeem(from("10.9.9.9"), "one@example.invalid");
  ok("...and one email past its burst is still refused", refusal(() => redeem(from("10.9.9.9"), "one@example.invalid"))?.status === 429);
  const pub = redeemLimit({ now: () => t, trustProxyHops: 0, production: true });
  let pubServed = 0;
  for (let i = 0; i < 100; i++) if (!refusal(() => pub(from("203.0.113.9"), `q${i}@example.invalid`))) pubServed++;
  ok("hops 0 in production: even a public socket address is not trusted", pubServed === 100, `${pubServed}`);

  const ai = aiLimits({ now: () => t, trustProxyHops: 0, production: true });
  let aiServed = 0;
  for (let i = 0; i < 200; i++) if (!refusal(() => ai.byAddress("commentary", from("10.9.9.9")))) aiServed++;
  ok("hops 0 in production: the AI address bucket is skipped", aiServed === 200, `${aiServed}`);
  for (let i = 0; i < AI_RATES.commentary.perUser.burst; i++) ai.byUser("commentary", "u1");
  ok("...and the account bucket still holds", refusal(() => ai.byUser("commentary", "u1"))?.status === 429);
}

console.log(`\nAI AND REDEEM LIMITS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
