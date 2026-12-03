// Every long-lived pg.Pool in the API has an 'error' listener. Without one, an
// idle connection that the database or the network drops raises an unhandled
// 'error' and the whole API process exits (node-postgres' documented
// behaviour). This reads the server's source, because the server is a script,
// not a module; and it proves the behaviour itself on a real Pool with no
// database behind it: the listener keeps the process alive.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { EventEmitter } from "node:events";
import pg from "pg";

const here = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
/** @param {string} name @param {boolean} cond @param {string} [detail] */
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`); }
};

const src = readFileSync(join(here, "server.mjs"), "utf8");
const pools = [...src.matchAll(/const\s+(\w+)\s*=\s*[^;\n]*new\s+pg\.Pool\(/g)].map((m) => m[1]);
ok("server.mjs makes at least one pool", pools.length >= 1, JSON.stringify(pools));
for (const name of pools) {
  const listens = new RegExp(`\\b${name}\\??\\.on\\(\\s*["']error["']`).test(src);
  ok(`the pool "${name}" has an 'error' listener`, listens);
  // …and gives every client its own, for a connection in use when the database
  // goes away (the pool listens to idle clients only).
  const perClient = new RegExp(`\\b${name}\\??\\.on\\(\\s*["']connect["'][\\s\\S]{0,200}?\\.on\\(\\s*["']error["']`).test(src);
  ok(`the pool "${name}" gives each connection an 'error' listener`, perClient);
}

// The behaviour the listener exists for: a Pool is an EventEmitter, and an
// 'error' with a listener does not throw.
const p = new pg.Pool({ connectionString: "postgres://nobody@127.0.0.1:1/none", max: 1 });
ok("pg.Pool is an EventEmitter", p instanceof EventEmitter);
/** @type {any} */
let heard = null;
p.on("error", (/** @type {any} */ e) => { heard = e; });
let threw = false;
try { p.emit("error", Object.assign(new Error("terminating connection due to administrator command"), { code: "57P01" })); }
catch { threw = true; }
ok("an idle client's error with a listener does not throw", !threw && heard?.code === "57P01");
const bare = new pg.Pool({ connectionString: "postgres://nobody@127.0.0.1:1/none", max: 1 });
let bareThrew = false;
try { bare.emit("error", new Error("x")); } catch { bareThrew = true; }
ok("…and without one it would (why the listener is required)", bareThrew);
// A client checked out of the pool and then dropped by the server: with the
// per-client listener the error is heard, not thrown.
const held = new pg.Pool({ connectionString: "postgres://nobody@127.0.0.1:1/none", max: 1 });
/** @type {any} */
let heardInUse = null;
held.on("connect", (/** @type {any} */ c) => c.on("error", (/** @type {any} */ e) => { heardInUse = e; }));
const fake = new EventEmitter();
held.emit("connect", fake);
let inUseThrew = false;
try { fake.emit("error", Object.assign(new Error("terminating connection due to administrator command"), { code: "57P01" })); }
catch { inUseThrew = true; }
ok("a connection in use that fails is heard, not thrown", !inUseThrew && heardInUse?.code === "57P01");
await Promise.allSettled([p.end(), bare.end(), held.end()]);

console.log(`\n${fail ? "✗" : "✓"} pool-errors  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
