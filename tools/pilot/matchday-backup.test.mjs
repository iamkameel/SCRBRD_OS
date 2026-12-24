// tools/pilot/matchday-backup.mjs: what it refuses, what it deletes, and that a
// run which stops takes nothing and leaves nothing. No database and no network:
// the Mac's own checks are replaced, and no run here gets as far as production.
// The whole run (dump, restore, verify, encrypt, Ctrl-C half-way) needs a
// Postgres and a terminal, and was proved by hand (the PR says how).
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { badPlace, cleanEnv, fileVaultIsOn, Interrupted, main, onlyNewerCode, takenOn, toDelete } from "./matchday-backup.mjs";

let passes = 0, fails = 0;
const ok = (/** @type {string} */ label, /** @type {boolean} */ cond, detail = "") => {
  console.log(`${cond ? "✓" : "✗"} ${label}${cond || !detail ? "" : `\n    ${detail}`}`);
  if (cond) passes++; else fails++;
};
const tmp = mkdtempSync(join(tmpdir(), "scrbrd-matchday-"));

// ── FileVault, as fdesetup says it ──
ok("FileVault on is read as on", fileVaultIsOn("FileVault is On.\n"));
ok("off, or no answer at all, is not on", !fileVaultIsOn("FileVault is Off.\n") && !fileVaultIsOn(""));

// ── Where a backup may not be written ──
const root = join(tmp, "repo");
mkdirSync(join(root, "sub"), { recursive: true });
ok("inside the repository is refused", /inside the SCRBRD repository/.test(badPlace(join(root, "sub", "b"), root) ?? "") && badPlace(root, root) !== null);
for (const where of ["Library/Mobile Documents/com~apple~CloudDocs/b", "Dropbox/b", "Dropbox (School)/b", "OneDrive - School/b", "Google Drive/b", "Library/CloudStorage/x/b"]) {
  ok(`a synced folder is refused: ${where}`, /syncs to the cloud/.test(badPlace(join(tmp, where), root) ?? ""));
}
ok("an ordinary folder beside the repository is allowed", badPlace(join(tmp, "scrbrd-backups"), root) === null);
mkdirSync(join(tmp, "Dropbox", "real"), { recursive: true });
symlinkSync(join(tmp, "Dropbox", "real"), join(tmp, "link"));
ok("a link that leads into a synced folder is refused", /Dropbox/.test(badPlace(join(tmp, "link", "b"), root) ?? ""));

// ── What is old ──
const now = new Date(2026, 11, 24, 18, 0);
const names = ["scrbrd-2026-11-24-1800.dump.gpg", "scrbrd-2026-11-25-1800.dump.gpg", "scrbrd-2026-12-23-1900.dump.enc",
  "scrbrd-2026-12-24-1800.dump.gpg", "scrbrd-2026-12-23-1900.counts.json", "scrbrd-2026-10-01-0900.dump", "notes.txt", "scrbrd.dump.enc"];
const fresh = "scrbrd-2026-12-24-1800.dump.gpg";
const after = toDelete(names, { now, fresh, checked: true });
ok("after a checked backup every earlier dump goes, never the new one, a counts file or a stranger's file",
  JSON.stringify(after.map((x) => x.name)) === JSON.stringify(["scrbrd-2026-10-01-0900.dump", "scrbrd-2026-11-24-1800.dump.gpg", "scrbrd-2026-11-25-1800.dump.gpg", "scrbrd-2026-12-23-1900.dump.enc"]),
  JSON.stringify(after));
const before = toDelete(names, { now, fresh, checked: false }).map((x) => x.name);
ok("unchecked, only those 30 days old or more go",
  JSON.stringify(before) === JSON.stringify(["scrbrd-2026-10-01-0900.dump", "scrbrd-2026-11-24-1800.dump.gpg"]), JSON.stringify(before));
ok("each is named with why", after[0].why === "older than 30 days" && after[3].why === "the new one replaces it");
ok("a second backup in one minute is still dated", takenOn("scrbrd-2026-12-24-1800-2.dump.gpg")?.getHours() === 18);

// ── A backup older than the code ──
const older = `✗ ledger matches db/SHIPPED.sha256 (2 in the ledger, 3 shipped)
    203_x.sql: in SHIPPED.sha256, not in the restored ledger
✓ ledger matches the ledger at dump time

BACKUP VERIFY FAILED: 1 check(s) failed`;
ok("a backup that only lacks newer updates is whole", onlyNewerCode(older) === 1);
ok("a changed migration is not excused", onlyNewerCode(older.replace("in SHIPPED.sha256, not in the restored ledger", "hash differs")) === 0);
ok("nor is a second failed check", onlyNewerCode(older.replace("1 check(s)", "2 check(s)")) === 0);
ok("nor a row count", onlyNewerCode("✗ row counts match the dump-time counts (1 tables, 1 rows)\n    a: 1 row(s)\n\nBACKUP VERIFY FAILED: 1 check(s) failed") === 0);

// ── No database setting or secret is passed on ──
const env = cleanEnv({ PATH: "/bin", PGPASSWORD: "x", PGHOSTADDR: "x", DATABASE_URL: "x", SCRBRD_PROD_DB_PASSWORD: "x", DB_CERTIFICATE_CHECK: "off" });
ok("a child gets no database setting of ours", JSON.stringify(env) === '{"PATH":"/bin"}', JSON.stringify(env));

// ── Runs that stop ──
/** @param {string[]} argv @param {Parameters<typeof main>[1]} deps */
async function run(argv, deps = {}) {
  /** @type {string[]} */ const lines = [];
  let asked = 0;
  const code = await main(argv, {
    platform: "darwin", fileVault: () => "FileVault is On.", dir: join(tmp, "out"), root, say: (l) => lines.push(l),
    ask: async () => { asked++; return ""; },
    source: async () => { throw new Error("production must not be reached"); }, localUrls: () => [],
    ...deps,
  });
  return { code, out: lines.join("\n"), asked };
}
const off = await run([], { fileVault: () => "FileVault is Off." });
ok("FileVault off stops the run before any question, and says what to do",
  off.code === 1 && off.asked === 0 && /✗ FileVault is not on \(System Settings/.test(off.out) && !existsSync(join(tmp, "out")), off.out);
const bare = await run([], { env: { PATH: "" }, toolDirs: () => [], fileVault: () => "" });
ok("every missing thing is said at once", bare.code === 1 && /pg_dump is not installed/.test(bare.out) && /neither gpg nor openssl/.test(bare.out) && /FileVault/.test(bare.out), bare.out);
const full = await run(["--dry-run"], { freeBytes: () => 5_000_000 });
ok("a full disk stops it", full.code === 1 && /less than 1 GB of disk is free/.test(full.out), full.out);
const inRepo = await run([], { dir: join(root, "backups") });
ok("a folder in the repository stops it, and is not made", inRepo.code === 1 && /inside the SCRBRD repository/.test(inRepo.out) && !existsSync(join(root, "backups")), inRepo.out);
const usage = await run(["--password", "walk-not-a-key"]);
ok("a password is never an argument: an unknown one is a usage error", usage.code === 2 && /usage:/.test(usage.out) && !/walk-not-a-key/.test(usage.out));
const stopped = await run([], { ask: async () => { throw new Interrupted(); } });
ok("Ctrl-C at the password stops with nothing left",
  stopped.code === 130 && /Nothing unencrypted is left/.test(stopped.out) && readdirSync(join(tmp, "out")).length === 0, stopped.out);
const none = await run(["--restore-check", join(tmp, "nothing.dump.gpg")]);
ok("a restore check of no file says so", none.code === 1 && /there is no file/.test(none.out), none.out);

// The tool never turns the certificate check off.
const source = readFileSync(new URL("./matchday-backup.mjs", import.meta.url), "utf8");
ok("production is reached through dbConfig with no way out of the check", /dbConfig\(url, \{\}\)/.test(source) && !/rejectUnauthorized/.test(source));

rmSync(tmp, { recursive: true, force: true });
console.log(`\nMATCH-DAY BACKUP: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
