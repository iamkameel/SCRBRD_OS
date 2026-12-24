// Dev login never against production's database (17 Dec 2026). NODE_ENV and
// ALLOW_DEV_LOGIN are settings and never enough alone: the server reads where
// DATABASE_URL points, and refuses to start with dev login on unless it is
// this machine's database or the demonstration's.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { devLoginAsked, devLoginRefusal, whereUrlPoints, PRODUCTION_REF, DEMO_REF } from "./dev-login-guard.mjs";
import { ownerUrl, appUrl } from "../../tools/db-url.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
let passes = 0, fails = 0;
/** @param {string} label @param {unknown} cond */
const ok = (label, cond) => {
  console.log(`${cond ? "✓" : "✗"} ${label}`);
  if (cond) passes++; else fails++;
};

const ON = { NODE_ENV: "development", ALLOW_DEV_LOGIN: "1" };
const refused = (/** @type {string} */ url) => /Refusing to start/.test(devLoginRefusal(url, ON) ?? "");
const starts = (/** @type {string} */ url) => devLoginRefusal(url, ON) === null;

const pooler = (/** @type {string} */ ref) => `postgresql://scrbrd_app.${ref}:secret@aws-1-eu-west-1.pooler.supabase.com:5432/postgres`;
const direct = (/** @type {string} */ ref) => `postgresql://postgres:secret@db.${ref}.supabase.co:5432/postgres`;

ok("asked only outside production, with ALLOW_DEV_LOGIN=1",
   devLoginAsked(ON) && !devLoginAsked({ NODE_ENV: "production", ALLOW_DEV_LOGIN: "1" })
   && !devLoginAsked({ NODE_ENV: "development" }) && !devLoginAsked({ ALLOW_DEV_LOGIN: "true" }));

// Production, however its string is shaped.
ok("production's session pooler (the ref in the user part): refuses", refused(pooler(PRODUCTION_REF)));
ok("production's direct host (the ref in the host): refuses", refused(direct(PRODUCTION_REF)));
ok("production's ref upper-cased, or url-encoded in the user: refuses",
   refused(pooler(PRODUCTION_REF.toUpperCase())) && refused(`postgresql://scrbrd_app%2E${PRODUCTION_REF}:s@aws-1-eu-west-1.pooler.supabase.com:5432/postgres`));
ok("production's ref anywhere in the string, even past a local host: refuses",
   refused(`${ownerUrl()}?application_name=${PRODUCTION_REF}`));
ok("...and the refusal says why and what to do",
   /production's project/.test(devLoginRefusal(pooler(PRODUCTION_REF), ON) ?? "")
   && /ALLOW_DEV_LOGIN/.test(devLoginRefusal(pooler(PRODUCTION_REF), ON) ?? ""));

// The demonstration and this machine start.
ok("the demonstration's pooler: starts", starts(pooler(DEMO_REF)));
ok("the demonstration's direct host: starts", starts(direct(DEMO_REF)));
ok("this machine's Postgres (every walk): starts",
   starts(appUrl()) && starts(ownerUrl()) && starts("postgres://scrbrd_app:x@localhost/scrbrd")
   && starts("postgres://scrbrd_app:x@db/scrbrd") && starts("postgres://scrbrd_app:x@[::1]/scrbrd")
   && starts("postgres:///scrbrd?host=/var/run/postgresql"));

// pg takes the host from a `host` parameter over the one before the path.
ok("a host parameter naming a remote host, behind a local one: refuses",
   refused(`${appUrl()}?host=aws-1-eu-west-1.pooler.supabase.com`) && refused("postgres://u:x@localhost/scrbrd?host=db.example.com"));
ok("a host parameter naming a remote host, behind the demonstration: refuses",
   refused(`${pooler(DEMO_REF)}?host=db.example.com`));
ok("a host parameter naming production's project: refuses",
   refused(`${appUrl()}?host=db.${PRODUCTION_REF}.supabase.co`));

// Anything else is refused: an allowlist, not only production's name.
ok("another Supabase project: refuses", refused(pooler("abcdefghijklmnopqrst")));
ok("another remote host: refuses", refused("postgres://u:p@db.example.com:5432/scrbrd"));
ok("a string that cannot be read: refuses", refused("not a url") && refused(""));

ok("dev login off: starts, wherever it points",
   devLoginRefusal(pooler(PRODUCTION_REF), { NODE_ENV: "development" }) === null
   && devLoginRefusal(pooler(PRODUCTION_REF), { NODE_ENV: "production", ALLOW_DEV_LOGIN: "1" }) === null);
ok("the project is read from the pooler user and the direct host",
   whereUrlPoints(pooler(DEMO_REF))?.ref === DEMO_REF && whereUrlPoints(direct(DEMO_REF))?.ref === DEMO_REF
   && whereUrlPoints(ownerUrl())?.ref === null);

const server = readFileSync(join(ROOT, "services", "api", "server.mjs"), "utf8");
ok("server.mjs reads the URL it connects with, and refuses before it listens",
   server.includes("devLoginRefusal(DATABASE_URL, process.env)")
   && server.includes("assertDevLoginNotProduction();")
   && server.indexOf("assertDevLoginNotProduction();") < server.indexOf("server.listen(PORT"));

console.log(`\nDEV LOGIN GUARD: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
