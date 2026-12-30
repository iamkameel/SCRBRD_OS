/** The pad opens 30 minutes before the match, never earlier (lib/padOpens.js; db/253), and what a phone keeps for a ground with no signal. */
import { readFileSync } from "node:fs";
import { OPENS_BEFORE_MS, opensWords, padWait } from "../src/lib/padOpens.js";
import { clockNow, heardClock } from "../src/lib/serverClock.js";
import { REFUSAL_WORDS } from "../src/lib/handover.js";
import { SyncEngine, memoryStorage, tryAttach } from "../../../packages/sync/src/index.mjs";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d); } };

const start = Date.parse("2027-01-16T09:30:00+02:00"), M = 60e3;   // a Saturday
const m = { id: "m1", live: true, status: "upcoming", startsAt: new Date(start).toISOString() };
const sql = readFileSync(new URL("../../../db/253_pad_opens.sql", import.meta.url), "utf8");
ok("the 30 minutes on the screen are the database's", OPENS_BEFORE_MS === 30 * M && /m\.starts_at - interval '30 minutes'/.test(sql));

ok("shut at 31 minutes, and says when", padWait(m, start - 31 * M)?.words === "Opens at 09:00", padWait(m, start - 31 * M)?.words);
ok("open at 30 and at 29", padWait(m, start - 30 * M) === null && padWait(m, start - 29 * M) === null);
ok("a match under way is open", padWait({ ...m, status: "live" }, start - 300 * M) === null);
ok("a toss made on the day opens it, and one made for another day does not",
  padWait({ ...m, tossWonBy: "home" }, start - 60 * M) === null && padWait({ ...m, tossWonBy: "home" }, start - 3 * 864e5) !== null);
ok("nothing but a school's fixture waits", padWait({ ...m, live: false }, start - 300 * M) === null && padWait(null, 0) === null && padWait({ ...m, startsAt: null }, 0) === null);

const at = start - 30 * M;
for (const [now, want] of /** @type {[number, string][]} */ ([
  [at - 60 * M, "Opens at 09:00"], [at - 20 * 3600e3, "Opens tomorrow at 09:00"],
  [at - 3 * 864e5, "Opens on Saturday at 09:00"], [at - 10 * 864e5, "Opens on 16 January at 09:00"]]))
  ok(want, opensWords(at, now) === want, opensWords(at, now));
ok("the refusal is never a code", /30 minutes before the match/.test(REFUSAL_WORDS.pad_not_open));

heardClock(new Headers({ date: new Date(Date.now() - 40 * M).toUTCString() }));
ok("a phone 40 minutes fast is told the server's time while there is a signal", Math.abs(clockNow() - (Date.now() - 40 * M)) < 2000);
heardClock(new Headers({ date: new Date().toUTCString() }));
ok("...and a right one keeps its own", Math.abs(clockNow() - Date.now()) < 50);

// The server's refusal reaches the pad with its time, and the queue is untouched.
const engine = new SyncEngine({ matchId: "m1", deviceId: "d", userId: "u", storage: memoryStorage(), send: async () => { throw new Error("nothing is sent"); } });
await engine.init();
await engine.record({ kind: "ball", id: "k1", type: "run", value: 1 });
const r = await tryAttach({ engine, padLog: () => [[{ id: "k1", kind: "ball" }], []], adopt: () => true, restore: () => {},
  server: { probe: async () => ({ ok: false, epoch: null, state: null, reason: "no_session" }), log: async () => [],
    claim: async () => ({ ok: false, reason: "pad_not_open", opensAt: "2027-01-16T07:00:00.000Z", opensInMs: 1234 }) } });
ok("refused before it opens: why, when, and nothing lost", !r.ok && r.reason === "pad_not_open" && r.opensAt === "2027-01-16T07:00:00.000Z" && r.opensInMs === 1234
  && engine.pendingCount === 1 && engine.heldCount === 0, JSON.stringify(r));

console.log(`\npad-opens: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
