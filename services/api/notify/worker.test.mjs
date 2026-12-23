#!/usr/bin/env node
/**
 * The push worker's arithmetic and its switch (NOTIFICATIONS.md D13), with no
 * database. What it does with one is tools/smoke-push.mjs.
 *
 *   node services/api/notify/worker.test.mjs
 */
import { BACKOFF_MS, deliveryOn, pushState, retryAt, startPushWorker } from "./worker.mjs";
import { echoTransport } from "./push-api.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [d] */
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : JSON.stringify(d)); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

group("Backoff (D13 step 7)");
{
  const at = new Date("2026-12-31T21:59:00Z");
  ok("1 min, 5 min, 30 min, 2 h, 8 h", [1, 2, 3, 4, 5].map((n) => (Number(retryAt(n, at)) - Number(at)) / 60_000).join() === "1,5,30,120,480");
  ok("...then no more", retryAt(6, at) === null && retryAt(7, at) === null && BACKOFF_MS.length === 5);
  ok("a phone never tried is not a retry", retryAt(0, at) === null);
  ok("across the year's end", retryAt(1, at)?.toISOString() === "2026-12-31T22:00:00.000Z");
}

group("The setting");
{
  ok("on is the word on", deliveryOn({ PUSH_DELIVERY: "on" }) && deliveryOn({ PUSH_DELIVERY: " ON " }));
  for (const v of [undefined, "", "off", "1", "true", "yes", "one"]) ok(`${JSON.stringify(v)} is off`, !deliveryOn({ PUSH_DELIVERY: v }));
  ok("keys do not switch it on", !deliveryOn({ FCM_SERVICE_ACCOUNT: "{}", FCM_ACCESS_TOKEN: "x", FCM_PROJECT_ID: "p" }));
  const echo = echoTransport();
  ok("health: off, whatever keys there are", pushState(false, echo) === "off" && pushState(false, null) === "off");
  ok("...on, and on without a key", pushState(true, echo) === "on" && pushState(true, null) === "on_without_key");
}

/** A pool that answers nothing and remembers. @param {{ fails?: number }} [o] */
function fakePool({ fails = 0 } = {}) {
  /** @type {string[]} */
  const asked = [];
  return { asked,
    async query(/** @type {string} */ sql, /** @type {any[]} */ params = []) {
      if (fails-- > 0) throw Object.assign(new Error("connection to 10.0.0.1 lost"), { code: "57P01" });
      asked.push(`${sql.match(/push_\w+/)?.[0]}(${params.filter((p) => typeof p === "boolean").join()})`);
      return { rows: [] };
    },
    async connect() { throw new Error("no connection should be taken"); } };
}

group("Off, on, and on without a key");
{
  const echo = echoTransport();
  const off = fakePool();
  const w = startPushWorker({ pool: /** @type {any} */ (off), transport: echo, on: false });
  await w.first; await w.run();
  ok("off: the database is told, once, and nothing is claimed", off.asked.join() === "push_delivery(false)", off.asked);
  ok("...and nothing is sent", echo.sent.length === 0);

  const keyless = fakePool();
  const k = startPushWorker({ pool: /** @type {any} */ (keyless), transport: null, on: true });
  await k.first; k.stop();
  ok("on without a key: told on, and no job is claimed", keyless.asked.join() === "push_delivery(true),push_tokens_retire_stale()", keyless.asked);

  const on = fakePool();
  const o = startPushWorker({ pool: /** @type {any} */ (on), transport: echo, on: true });
  await o.first; o.stop();
  ok("on: both lanes ask", on.asked.slice(0, 2).join() === "push_delivery(true),push_tokens_retire_stale()"
     && on.asked.slice(2).sort().join() === "push_job_claim(false),push_job_claim(true)", on.asked);
  const before = on.asked.length;
  await o.run();
  ok("stopped: nothing more is asked", on.asked.length === before);

  /** @type {string[]} */
  const logged = [];
  const down = fakePool({ fails: 1 });
  const d = startPushWorker({ pool: /** @type {any} */ (down), transport: echo, on: false, log: (m) => logged.push(m) });
  await d.first;
  ok("off, and the database down: it is still to be told", down.asked.length === 0 && logged.length === 1);
  ok("...said by its code, without the driver's words", /57P01/.test(logged[0]) && !/10\.0\.0\.1/.test(logged[0]), logged);
  await d.run();
  ok("...and told at the next turn", down.asked.join() === "push_delivery(false)", down.asked);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
