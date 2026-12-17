// Dev login only on the pilot seed's database (17 Dec 2026). NODE_ENV and
// ALLOW_DEV_LOGIN are settings; the server also asks the database whether it
// is the seed's, and refuses to start with dev login on when it is not.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { devLoginAsked, devLoginRefusal, SEED_OWNER_EMAIL, SEED_OWNER_ID } from "./dev-login-guard.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
let passes = 0, fails = 0;
/** @param {string} label @param {unknown} cond */
const ok = (label, cond) => {
  console.log(`${cond ? "✓" : "✗"} ${label}`);
  if (cond) passes++; else fails++;
};

/** A pool that answers the lookup with this id (or throws), and records what it was asked. */
const fake = (/** @type {string | null | Error} */ answer) => {
  /** @type {{ text: string, params?: unknown[] }[]} */
  const log = [];
  return {
    log,
    query: async (/** @type {string} */ text, /** @type {unknown[] | undefined} */ params) => {
      log.push({ text, params });
      if (answer instanceof Error) throw answer;
      return { rows: [{ id: answer }] };
    },
  };
};
const ON = { NODE_ENV: "development", ALLOW_DEV_LOGIN: "1" };

ok("asked only outside production, with ALLOW_DEV_LOGIN=1",
   devLoginAsked(ON) && !devLoginAsked({ NODE_ENV: "production", ALLOW_DEV_LOGIN: "1" })
   && !devLoginAsked({ NODE_ENV: "development" }) && !devLoginAsked({ ALLOW_DEV_LOGIN: "true" }));

let p = fake(SEED_OWNER_ID);
ok("the seed's database, dev login on: starts", (await devLoginRefusal(p, ON)) === null);
ok("...asking auth_account_for_email() for the seed's owner, as the route asks",
   p.log.length === 1 && /auth_account_for_email\(\$1\)/.test(p.log[0].text) && p.log[0].params?.[0] === SEED_OWNER_EMAIL);

p = fake(null);
const msg = await devLoginRefusal(p, ON);
ok("a database with no seed (production's shape), dev login on: refuses", /Refusing to start/.test(msg ?? ""));
ok("...and says what to do", /ALLOW_DEV_LOGIN/.test(msg ?? "") && /seeded demonstration database/.test(msg ?? ""));
ok("the owner's address on another id (a real account): refuses",
   /Refusing to start/.test((await devLoginRefusal(fake("0b7a3e52-1111-4c1d-9a9e-1f2e3d4c5b6a"), ON)) ?? ""));
ok("a lookup that fails: refuses, never read as the seed",
   /Refusing to start/.test((await devLoginRefusal(fake(Object.assign(new Error("x"), { code: "42883" })), ON)) ?? ""));

p = fake(null);
ok("dev login off: starts, and asks nothing",
   (await devLoginRefusal(p, { NODE_ENV: "development" })) === null
   && (await devLoginRefusal(p, { NODE_ENV: "production", ALLOW_DEV_LOGIN: "1" })) === null && p.log.length === 0);

// The id is the seed's, and the server asks before it listens.
const seed = readFileSync(join(ROOT, "db", "98_seed_pilot.sql"), "utf8");
ok("db/98 gives the fixture owner that address at that id",
   seed.replace(/\s+/g, " ").includes(`('${SEED_OWNER_ID}', NULL, '${SEED_OWNER_EMAIL}',`));
const server = readFileSync(join(ROOT, "services", "api", "server.mjs"), "utf8");
ok("server.mjs refuses before it listens",
   server.includes("await assertDevLoginOnSeed();")
   && server.indexOf("await assertDevLoginOnSeed();") < server.indexOf("server.listen(PORT"));

console.log(`\nDEV LOGIN GUARD: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
