#!/usr/bin/env node
/**
 * Applies db/NN_*.sql in numeric order against $DATABASE_URL, and keeps a
 * ledger of what it applied.
 *
 * The ledger is the table schema_migration: one row per file, with the hash
 * of the file as it was applied. On every run each file is one of three
 * things —
 *
 *   not in the ledger              → applied, in ONE transaction (psql -1),
 *                                    and recorded; a failure records nothing
 *                                    and leaves the database as it was
 *   in the ledger, hash unchanged  → skipped
 *   in the ledger, hash changed    → REFUSED. A file that already ran is
 *                                    history, not a draft: the change goes
 *                                    in a new file with a higher number.
 *
 * That last rule is the whole point. Before the ledger, every schema change
 * was an edit to a file that had already been applied, and the only way to
 * apply it was --reset — fine for a pilot database, unthinkable for a school's
 * real one. Now a change after go-live is a new db/1N_*.sql that ALTERs, and
 * the same command applies it to a fresh database and to a live one.
 *
 * During the pilot, editing the 0x files is still the way of working, and
 * --reset (drop the schema, so the ledger goes with it) is still how a
 * development database picks the edits up.
 *
 *   node tools/migrate.mjs            apply what the ledger does not have
 *   node tools/migrate.mjs --reset    drop schema public, then apply everything
 *   node tools/migrate.mjs --reset-objects
 *                                     the same effect on a MANAGED host, where
 *                                     dropping the schema would take the
 *                                     platform's own objects with it: drops
 *                                     only the objects db/ creates (by name,
 *                                     tools/reset-objects.mjs), leaving
 *                                     extensions, grants and anybody else's
 *                                     objects. Refused off this machine
 *                                     unless I_UNDERSTAND_THIS_ERASES_EVERY_SCRBRD_RECORD=1
 *   node tools/migrate.mjs --seed     apply, then load 98_seed_pilot.sql
 *   node tools/migrate.mjs --verify   apply, then run 99_rls_verify.sql
 *   node tools/migrate.mjs --verify --part 3/4
 *                                     the same with one part of its sections
 *                                     (tools/verify-parts.mjs), as CI runs it
 *
 * 98_ and 99_ are not migrations and are never recorded: one is fixture data,
 * the other is the live verifier.
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ownerUrl } from "./db-url.mjs";
import { projectObjects, teardownSql } from "./reset-objects.mjs";
import { migrationFiles } from "../services/api/migration-names.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DB_DIR = join(ROOT, "db");
const URL = ownerUrl();
const argv = process.argv.slice(2), args = new Set(argv);

// --part k/n: one part of db/99, cut before anything touches the database so a
// wrong one stops here. Asked for and not understood must never run nothing.
let part = null;
if (argv.some((a) => a.startsWith("--part"))) {
  const { cutPart, partNumber } = await import("./verify-parts.mjs");
  const spec = argv[argv.indexOf("--part") + 1];
  try {
    if (!args.has("--part") || !args.has("--verify")) throw new Error("--part goes with --verify, as `--verify --part k/n`");
    part = { name: ` part ${spec}`, sql: cutPart(readFileSync(join(DB_DIR, "99_rls_verify.sql"), "utf8"), partNumber(spec)) };
  } catch (e) { console.error(`✗ ${e instanceof Error ? e.message : e}`); process.exit(2); }
}

const run = (sqlArgs) => {
  const r = spawnSync("psql", [URL, "-v", "ON_ERROR_STOP=1", "-q", "-X", ...sqlArgs], { encoding: "utf8" });
  return { ok: r.status === 0, out: ((r.stdout || "") + (r.stderr || "")).trim() };
};
const psql = (sqlArgs, label) => {
  const r = run(sqlArgs);
  if (!r.ok) { console.error(`✗ ${label}\n${r.out}`); process.exit(1); }
  if (r.out) console.log(r.out);
  console.log(`✓ ${label}`);
};
const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
// SCRBRD-025. Best-effort: a shallow clone or a stray working copy with no
// git at all still has to be able to migrate, so a failure here is a null
// note, never a reason to stop.
const gitSha = () => {
  const r = spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
};

// --reset drops schema public, and on a managed host that takes the
// platform's own objects with it. DEPLOYING.md has said "never against
// Supabase" since the first deploy; a sentence is not a guard. The URL's host
// decides: anything that is not this machine (or the compose service `db`)
// is refused before psql is ever spawned. The escape hatch names what it does.
const hostOf = (url) => { try { return new globalThis.URL(url).hostname; } catch { return ""; } };
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "db"]);
if (args.has("--reset") && !LOCAL_HOSTS.has(hostOf(URL))
    && process.env.I_UNDERSTAND_THIS_DESTROYS_PRODUCTION !== "1") {
  console.error(`✗ refusing --reset against ${hostOf(URL) || "an unparseable DATABASE_URL"}: not a local database.\n` +
    `  Use --reset-objects on a demonstration database (see DEPLOYING.md), or a new db/NN_*.sql on a real one.\n` +
    `  To override on a database you are certain holds no real record: I_UNDERSTAND_THIS_DESTROYS_PRODUCTION=1`);
  process.exit(2);
}

// The verifier's membership in scrbrd_app, with SET, granted persistently —
// only on this machine. See the --verify step below for why. Anywhere that is
// not local it is refused, never attempted: there is no override, because no
// remote database needs it (db/99 grants it there inside its own transaction).
//
// "Local" here is narrower than --reset's rule: this machine's loopback only
// (not the compose service `db`), and never on CI. CI's database is on
// 127.0.0.1 too (ci.yml's Verifier, backup-drill.yml's restored copy), and it
// must behave exactly as before: db/99's grant inside its own transaction,
// gone at its ROLLBACK. GitHub Actions sets CI and GITHUB_ACTIONS.
const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
function grantVerifierMembership() {
  if (process.env.CI || process.env.GITHUB_ACTIONS) {
    console.log("  not persisting the verifier's role membership on CI: db/99 grants it inside its own transaction, as before.");
    return;
  }
  if (!LOOPBACK.has(hostOf(URL))) {
    console.log(`  refusing to persist the verifier's role membership on ${hostOf(URL) || "an unparseable DATABASE_URL"}: not this machine's database. db/99 grants it inside its own transaction, as on CI and production.`);
    return;
  }
  psql(["-c", `DO $persist$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_auth_members m
                  WHERE m.roleid = (SELECT oid FROM pg_roles WHERE rolname = 'scrbrd_app')
                    AND m.member = (SELECT oid FROM pg_roles WHERE rolname = current_user)
                    AND m.set_option) THEN
    EXECUTE format('GRANT scrbrd_app TO %I WITH SET TRUE', current_user);
  END IF;
END $persist$;`], "verifier's role membership (local cluster, kept)");
}

// --reset-objects is the managed-host path, and a managed host is exactly
// where the real records are. It used to have no guard at all (GA-I02): the
// same host rule now, with its own override, named for what it does — it
// erases every record this project holds on that database, the owner's real
// account and key included.
if (args.has("--reset-objects") && !LOCAL_HOSTS.has(hostOf(URL))
    && process.env.I_UNDERSTAND_THIS_ERASES_EVERY_SCRBRD_RECORD !== "1") {
  console.error(`✗ refusing --reset-objects against ${hostOf(URL) || "an unparseable DATABASE_URL"}: not a local database.\n` +
    `  It erases every record this project holds there. On a real database a schema change is a new db/NN_*.sql\n` +
    `  (node tools/bundle-sql.mjs --apply NN). On a demonstration database you are certain holds no real record:\n` +
    `  I_UNDERSTAND_THIS_ERASES_EVERY_SCRBRD_RECORD=1`);
  process.exit(2);
}

if (args.has("--reset")) {
  console.log(`Resetting schema on ${URL.replace(/:[^:@]*@/, ":***@")}`);
  // A walk's API server can outlive the walk by a moment: its last request
  // (the dashboard summary, in every CI case seen) is still running in an
  // open transaction when the walk exits and the runner resets for the next
  // one. DROP SCHEMA ... CASCADE then takes its locks object by object while
  // that query takes its own, and Postgres kills one of them as a deadlock:
  // "could not reset the database" on whichever walk came next (PR #167's
  // shards 1 and 4). So wait, briefly, for the other sessions on this
  // database to end, and if the drop still meets one, try again.
  const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  const others = () => Number(run(["-At", "-c",
    "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend'"]).out) || 0;
  for (let i = 0; i < 40 && others() > 0; i++) sleep(250);
  for (let attempt = 1; ; attempt++) {
    // Our own schemas beside public (db/151's `pilot`) go too: their tables
    // hold keys into public's, and a schema left standing would refuse its
    // own CREATE SCHEMA on the way back.
    const own = projectObjects(DB_DIR).schemas.map((x) => `DROP SCHEMA IF EXISTS "${x}" CASCADE; `).join("");
    const r = run(["-c", `${own}DROP SCHEMA public CASCADE; CREATE SCHEMA public;`]);
    if (r.ok) { if (r.out) console.log(r.out); console.log("✓ reset schema"); break; }
    if (attempt < 3 && /deadlock detected/.test(r.out)) { console.log(`  reset schema met a deadlock (attempt ${attempt}); trying again`); sleep(1000); continue; }
    console.error(`✗ reset schema\n${r.out}`); process.exit(1);
  }
}

// ── --reset-objects: what --reset cannot be on a managed host ────
//
// `DROP SCHEMA public CASCADE` is the right hammer on a database that is
// only ours. On Supabase it is not: the platform keeps its own grants and
// default privileges on `public`, and extensions are commonly installed INTO
// it, so dropping and recreating the schema takes objects the platform
// expects to still be there and leaves a project that looks fine until
// something reaches for pgcrypto.
//
// So this drops what WE created and nothing else: the tables, views,
// routines, types and sequences this repository's migrations create, BY
// NAME (tools/reset-objects.mjs reads them out of db/), and never anything
// belonging to an extension. It used to take every such object in public,
// ours or not (GA-I02); now an object db/ does not name survives, and one of
// somebody else's that depends on one of ours stops the reset before it
// starts. The ledger goes with it — it is one of our tables — so the next
// run applies every migration from the beginning, which is the point.
if (args.has("--reset-objects")) {
  console.log(`Dropping this project's objects in public on ${URL.replace(/:[^:@]*@/, ":***@")}`);
  psql(["-c", teardownSql(projectObjects(DB_DIR))], "drop this project's objects");
}

// The ledger lives with the schema it describes, so a reset takes it too.
// `note` is added separately with IF NOT EXISTS: CREATE TABLE IF NOT EXISTS
// is a no-op against a ledger this project already provisioned, and that
// database still needs the column to record which commit applied a migration
// from here on.
psql(["-c", `CREATE TABLE IF NOT EXISTS schema_migration (
  name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE schema_migration ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE schema_migration ENABLE ROW LEVEL SECURITY`], "ledger");
// RLS on, no policies: the application role reads nothing of it, which the
// live verifier insists on for every table; the owner, who runs this, reads it regardless.
const ledger = new Map();
{
  const r = run(["-At", "-c", "SELECT name || ' ' || sha256 FROM schema_migration"]);
  if (!r.ok) { console.error(`✗ reading the ledger\n${r.out}`); process.exit(1); }
  for (const line of r.out.split("\n").filter(Boolean)) { const [n, h] = line.split(" "); ledger.set(n, h); }
}

// Which files are migrations, and their order: services/api/migration-names.mjs.
const migrations = migrationFiles(DB_DIR);
if (!migrations.length) { console.error("no migrations found in db/"); process.exit(1); }

const commitSha = gitSha();
let applied = 0, skipped = 0;
for (const f of migrations) {
  const file = join(DB_DIR, f), hash = sha(file), had = ledger.get(f);
  if (had === hash) { skipped++; continue; }
  if (had) {
    console.error(`✗ ${f} was applied to this database and has changed since.\n` +
      `  A file that already ran is history. Put the change in a new db/NN_*.sql with a higher number,\n` +
      `  or, on a development database only, --reset.`);
    process.exit(1);
  }
  // One transaction per file: a failure half-way leaves nothing behind, and
  // the ledger row is written by the same transaction as the schema it records.
  const note = commitSha ? `'${commitSha}'` : "NULL";
  const r = run(["-1", "-f", file, "-c", `INSERT INTO schema_migration (name, sha256, note) VALUES ('${f}', '${hash}', ${note})`]);
  if (!r.ok) { console.error(`✗ ${f}\n${r.out}`); process.exit(1); }
  if (r.out) console.log(r.out);
  console.log(`✓ ${f}`);
  applied++;
}
for (const name of ledger.keys()) if (!migrations.includes(name)) console.log(`! ${name} is in the ledger but not in db/ — it ran once and was removed`);
console.log(`\n${applied} applied, ${skipped} already applied.`);

if (args.has("--seed")) {
  console.log("\nSeeding demonstration data…");
  psql(["-f", join(DB_DIR, "98_seed_pilot.sql")], "98_seed_pilot.sql");
}

if (args.has("--verify")) {
  console.log("\nVerifying RLS against the live database…");
  // ON THIS MACHINE ONLY: the verifier's role membership, granted once and
  // kept. db/99 is one transaction, and a GRANT inside it holds a row of the
  // cluster-wide pg_auth_members until its ROLLBACK, so every other
  // worktree's verify on the same cluster queued behind it for a whole run
  // (21 Oct 2026: 43 minutes waiting before one started). db/99 now grants
  // nothing when the membership is already there. Persisting it is a
  // privilege change, so it is made only on this machine's loopback, never on
  // CI, and refused anywhere else (grantVerifierMembership); on CI and production
  // db/99 grants it inside its own transaction and the ROLLBACK takes it away,
  // as before.
  grantVerifierMembership();
  // JIT off for the session, as readResource() has it for every read. The
  // verifier's statements pass the same RLS policies, so their cost estimates
  // pass jit_above_cost on a few rows and each one compiled before it ran: the
  // whole file took 35 min here with JIT and 19.5 min without (21 Oct 2026).
  // A SET, not a startup option, so a session pooler passes it through.
  //
  // Streamed, not collected (Kameel, 25 Nov 2026): db/99 prints a NOTICE as
  // each section starts and its slowest fifteen at the end, and psql's output
  // goes straight to ours as it arrives. Collected, as psql() does, a run of
  // hours printed nothing until it ended, and on CI nothing at all if the job
  // was cancelled first. A failure still prints psql's own error, then ✗.
  const t0 = Date.now();
  const name = `99_rls_verify.sql${part?.name ?? ""}`;
  const v = spawnSync("psql", [URL, "-v", "ON_ERROR_STOP=1", "-q", "-X", "-c", "SET jit = off", "-f", part ? "-" : join(DB_DIR, "99_rls_verify.sql")],
    part ? { input: part.sql, stdio: ["pipe", "inherit", "inherit"] } : { stdio: ["ignore", "inherit", "inherit"] });
  const took = `${Math.round((Date.now() - t0) / 1000)} s`;
  if (v.status !== 0) { console.error(`✗ ${name} (after ${took})`); process.exit(1); }
  console.log(`✓ ${name} (${took})`);
}
