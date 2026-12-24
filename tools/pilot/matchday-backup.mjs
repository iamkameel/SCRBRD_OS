#!/usr/bin/env node
/**
 * The match-day backup of production, in one step, on Kameel's own Mac
 * (docs/pilot/MATCH_DAY_BACKUP.md).
 *
 *   node tools/pilot/matchday-backup.mjs                       take, check, encrypt
 *   node tools/pilot/matchday-backup.mjs --restore-check FILE  prove a kept one opens
 *   node tools/pilot/matchday-backup.mjs --dry-run             the checks only
 *
 * The work is tools/backup-verify.mjs's (dump, restore, verify); this puts it in
 * order. The dump holds children's records, so:
 *   - the password and passphrase are typed hidden, held in memory, and given to
 *     child processes by environment or a pipe, never an argument or a file;
 *   - the plain dump and the throwaway database exist only inside one run, and
 *     are removed on success, failure and Ctrl-C alike (and, after a power cut,
 *     at the start of the next run);
 *   - what is kept is encrypted, mode 600, in ~/scrbrd-backups (700), never
 *     inside this repository or a synced folder, for 30 days at the most.
 * The connection to production is db-tls.mjs's: encrypted, certificate checked.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statfsSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { basename, delimiter, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const VERIFY = join(ROOT, "tools/backup-verify.mjs");
const KEEP_DAYS = 30;
const MIN_FREE = 1024 ** 3;
const MIN_PASSPHRASE = 12;
const CHECK_DB = "scrbrd_matchday_check_";

/** A failure said in plain words; nothing secret is ever put in one. */
export class Stop extends Error {}
export class Interrupted extends Error {}

// ── Pure parts (tools/pilot/matchday-backup.test.mjs) ─────────────

/** @param {string} out  `fdesetup status` */
export const fileVaultIsOn = (out) => /FileVault is On/i.test(out);

/** The path with every existing part resolved, so a link into a synced folder shows. @param {string} p */
function realish(p) {
  let at = resolve(p);
  const rest = [];
  while (!existsSync(at) && dirname(at) !== at) { rest.unshift(basename(at)); at = dirname(at); }
  return join(existsSync(at) ? realpathSync(at) : at, ...rest);
}

/** Why a backup may not be written in `dir`, or null. @param {string} dir @param {string} [root] */
export function badPlace(dir, root = ROOT) {
  const real = realish(dir);
  const inside = relative(realish(root), real);
  if (inside === "" || (!inside.startsWith(`..${sep}`) && inside !== ".." && !inside.startsWith(sep))) return "it is inside the SCRBRD repository";
  const synced = real.split(sep).find((part) => /^(Mobile Documents|CloudStorage|iCloud Drive.*|Dropbox.*|OneDrive.*|Google ?Drive.*|My Drive)$/i.test(part));
  return synced ? `it is in a folder that syncs to the cloud (${synced})` : null;
}

/** When a backup was taken, from its name; null for any other file. @param {string} name */
export function takenOn(name) {
  const m = name.match(/^scrbrd-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(?:-\d+)?\.dump(?:\.gpg|\.enc)?$/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])) : null;
}

/**
 * Which old dumps should go: every one older than 30 days; and, once a new one
 * is checked, every earlier one. Counts files hold no personal data and stay.
 * @param {string[]} names @param {{now: Date, fresh?: string | null, checked: boolean}} o
 * @returns {{name: string, why: string}[]}
 */
export function toDelete(names, { now, fresh = null, checked }) {
  const out = [];
  for (const name of [...names].sort()) {
    const at = takenOn(name);
    if (!at || name === fresh) continue;
    if (now.getTime() - at.getTime() >= KEEP_DAYS * 86_400_000) out.push({ name, why: `older than ${KEEP_DAYS} days` });
    else if (checked) out.push({ name, why: "the new one replaces it" });
  }
  return out;
}

/**
 * Did the check fail only because this code knows of database updates the
 * backup does not have yet? That backup is still whole. The number of them, or 0.
 * @param {string} out  backup-verify verify's output
 */
export function onlyNewerCode(out) {
  if (!/BACKUP VERIFY FAILED: 1 check\(s\) failed/.test(out)) return 0;
  const lines = out.split("\n");
  const at = lines.findIndex((l) => l.startsWith("✗ "));
  if (at < 0 || !lines[at].startsWith("✗ ledger matches db/SHIPPED.sha256")) return 0;
  let n = 0;
  for (let i = at + 1; i < lines.length && lines[i].startsWith("    "); i++) {
    const more = lines[i].match(/… and (\d+) more/);
    if (more) n += Number(more[1]);
    else if (/: in SHIPPED\.sha256, not in the restored ledger$/.test(lines[i])) n += 1;
    else return 0;
  }
  return n;
}

/** The environment a child gets: ours, without any database setting or secret. @param {Record<string, string | undefined>} env */
export const cleanEnv = (env) => Object.fromEntries(Object.entries(env)
  .filter(([k]) => !/^(PG[A-Z_]*|DATABASE_URL|APP_DATABASE_URL|SCRBRD_.*|DB_CERTIFICATE_CHECK)$/.test(k)));

const major = (/** @type {string} */ s) => Number((s.match(/(\d+)(?:\.\d+)?/) ?? [])[1] ?? NaN);
const num = (/** @type {number} */ n) => n.toLocaleString("en-US");

// ── What a test replaces ──────────────────────────────────────────

/** Read one line from the terminal; hidden shows nothing as it is typed. @param {string} question @param {{hidden?: boolean, signal?: AbortSignal}} [o] */
function ask(question, { hidden = false, signal } = {}) {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) return Promise.reject(new Stop("run this in a Terminal window: it has to ask you questions"));
  if (signal?.aborted) return Promise.reject(new Interrupted());
  return new Promise((done, fail) => {
    let typed = "";
    const end = (/** @type {Error | null} */ err) => {
      stdin.off("data", onData); stdin.setRawMode(false); stdin.pause(); signal?.removeEventListener("abort", onAbort);
      stdout.write("\n");
      if (err) fail(err); else done(typed);
    };
    const onAbort = () => end(new Interrupted());
    // Raw mode: Ctrl-C arrives as a character, not as a signal.
    const onData = (/** @type {string} */ chunk) => {
      // Arrow keys and the marks some terminals put around a paste.
      // eslint-disable-next-line no-control-regex -- the escape character is what is being removed
      for (const c of chunk.replace(/\x1b\[[0-9;]*[~A-Za-z]/g, "")) {
        if (c === "\r" || c === "\n") return end(null);
        if (c === "\x03" || c === "\x04") return end(new Interrupted());
        if (c === "\x7f" || c === "\b") { if (typed && !hidden) stdout.write("\b \b"); typed = typed.slice(0, -1); }
        else if (c >= " ") { typed += c; if (!hidden) stdout.write(c); }
      }
    };
    stdout.write(question);
    stdin.setEncoding("utf8"); stdin.setRawMode(true); stdin.resume(); stdin.on("data", onData);
    signal?.addEventListener("abort", onAbort);
  });
}

export const defaults = {
  platform: process.platform,
  env: process.env,
  dir: join(homedir(), "scrbrd-backups"),
  root: ROOT,
  now: () => new Date(),
  say: (/** @type {string} */ line) => console.log(line),
  ask,
  fileVault: () => {
    const r = spawnSync("fdesetup", ["status"], { encoding: "utf8" });
    return r.status === 0 ? r.stdout : "";
  },
  freeBytes: (/** @type {string} */ dir) => { const s = statfsSync(dir); return s.bavail * s.bsize; },
  /** Homebrew keeps a versioned Postgres off the PATH, and Postgres.app always does. */
  toolDirs: () => ["/opt/homebrew/opt", "/usr/local/opt"].flatMap((opt) => existsSync(opt)
    ? readdirSync(opt).filter((d) => /^(postgresql@\d+|libpq)$/.test(d)).map((d) => join(opt, d, "bin")) : [])
    .concat("/Applications/Postgres.app/Contents/Versions/latest/bin"),
  /** Production's addresses for this password, and what backup-verify is told. */
  source: async (/** @type {string} */ password) => {
    const { productionUrls } = await import("../backup-verify.mjs");
    return { urls: productionUrls(password), env: { SCRBRD_PROD_DB_PASSWORD: password } };
  },
  /** Where a throwaway database may be made: this machine, never DATABASE_URL. */
  localUrls: () => [
    `postgresql://${encodeURIComponent(userInfo().username)}@localhost:5432/postgres`,
    "postgresql://scrbrd:scrbrd@127.0.0.1:5432/postgres",
  ],
};

/** @typedef {typeof defaults & {signal: AbortSignal, children: Set<import("node:child_process").ChildProcess>, path: string}} Ctx */

// ── Running other programs ────────────────────────────────────────

/**
 * One program, in its own process group, so Ctrl-C can stop it and whatever it
 * started. `secret` goes down a pipe as file descriptor 3.
 * @param {Ctx} ctx @param {string} cmd @param {string[]} args @param {{env?: Record<string,string>, secret?: string, sink?: (d: Buffer) => void}} [o]
 * @returns {Promise<{code: number, out: string}>}
 */
function run(ctx, cmd, args, { env = {}, secret, sink } = {}) {
  if (ctx.signal.aborted) return Promise.reject(new Interrupted());
  return new Promise((done, fail) => {
    const child = spawn(cmd, args, { detached: true, env: { ...cleanEnv(ctx.env), PATH: ctx.path, ...env },
      stdio: ["ignore", "pipe", "pipe", ...(secret === undefined ? [] : [/** @type {const} */ ("pipe")])] });
    ctx.children.add(child);
    let out = "";
    child.stdout?.on("data", (d) => { if (sink) sink(d); else out += d; });
    child.stderr?.on("data", (d) => { out += d; });
    if (secret !== undefined) {
      const pipe = /** @type {import("node:stream").Writable} */ (child.stdio[3]);
      pipe.on("error", () => {});
      pipe.end(`${secret}\n`);
    }
    child.on("error", (e) => { ctx.children.delete(child); fail(new Stop(`${cmd} could not be started (${/** @type {any} */ (e).code ?? "error"})`)); });
    child.on("close", (code) => {
      ctx.children.delete(child);
      if (ctx.signal.aborted) fail(new Interrupted()); else done({ code: code ?? 1, out });
    });
  });
}

/** @param {Ctx} ctx @param {string} cmd @param {string[]} args */
const version = (ctx, cmd, args = ["--version"]) => spawnSync(cmd, args, { encoding: "utf8", env: { ...cleanEnv(ctx.env), PATH: ctx.path } });

/** The newest pg_dump there is, its folder put first on the PATH. @param {Ctx} ctx */
function findPgDump(ctx) {
  const dirs = String(ctx.env.PATH ?? "").split(delimiter).concat(ctx.toolDirs()).filter(Boolean);
  let best = { dir: "", major: 0 };
  for (const dir of dirs) {
    if (!existsSync(join(dir, "pg_dump")) || !existsSync(join(dir, "pg_restore"))) continue;
    const r = spawnSync(join(dir, "pg_dump"), ["--version"], { encoding: "utf8" });
    const m = r.status === 0 ? major(r.stdout) : 0;
    if (m > best.major) best = { dir, major: m };
  }
  if (best.dir) ctx.path = [best.dir, ctx.path].join(delimiter);
  return best.major;
}

// ── Encryption ────────────────────────────────────────────────────

/** @param {Ctx} ctx @returns {"gpg" | "openssl" | null} */
const cipherTool = (ctx) => (version(ctx, "gpg").status === 0 ? "gpg" : version(ctx, "openssl", ["version"]).status === 0 ? "openssl" : null);

const GPG = ["--batch", "--quiet", "--no-symkey-cache", "--pinentry-mode", "loopback", "--passphrase-fd", "3"];
const SSL = ["enc", "-aes-256-cbc", "-pbkdf2", "-iter", "600000", "-pass", "fd:3"];

/** @param {Ctx} ctx @param {"gpg"|"openssl"} tool @param {string} from @param {string} to @param {string} secret */
const encrypt = (ctx, tool, from, to, secret) => run(ctx, tool,
  tool === "gpg" ? [...GPG, "--symmetric", "--cipher-algo", "AES256", "--output", to, from] : [...SSL, "-salt", "-in", from, "-out", to], { secret });

/** Decrypt to a file, or (to = null) to a hash that leaves nothing on the disk. @param {Ctx} ctx @param {string} from @param {string | null} to @param {string} secret */
async function decrypt(ctx, from, to, secret) {
  const tool = from.endsWith(".gpg") ? "gpg" : "openssl";
  const hash = createHash("sha256");
  const args = tool === "gpg" ? [...GPG, "--output", to ?? "-", "--decrypt", from]
    : [...SSL, "-d", "-in", from, ...(to ? ["-out", to] : [])];
  const r = await run(ctx, tool, args, { secret, sink: to ? undefined : (d) => hash.update(d) });
  return { ok: r.code === 0, sha256: to ? "" : hash.digest("hex") };
}

/** @param {string} file */
const sha256File = (file) => new Promise((done, fail) => {
  const h = createHash("sha256");
  createReadStream(file).on("data", (d) => h.update(d)).on("end", () => done(h.digest("hex"))).on("error", fail);
});

// ── Databases ─────────────────────────────────────────────────────

/**
 * Production's major version, through the first address that lets the owner in.
 * @param {string[]} urls @returns {Promise<{major: number} | {refused: string}>}
 */
async function serverVersion(urls) {
  const { default: pg } = await import("pg");
  const { dbConfig } = await import("../../services/api/db-tls.mjs");
  let refused = "no connection";
  for (const url of urls) {
    // {}: no DB_CERTIFICATE_CHECK=off here. The certificate is always checked.
    const client = new pg.Client({ ...dbConfig(url, {}), connectionTimeoutMillis: 20_000, application_name: "scrbrd-matchday-backup" });
    try {
      await client.connect();
      const { rows: [{ v }] } = await client.query("SELECT current_setting('server_version') AS v");
      return { major: major(v) };
    } catch (e) {
      const code = String(/** @type {any} */ (e).code ?? "");
      if (code === "28P01") return { refused: "the password was refused" };
      if (/CERT|SSL|TLS/.test(code)) refused = "the server's certificate was not Supabase's (do not go on; tell the lead)";
      else refused = `no connection (${code || "no code"}): check the internet, and that the Supabase project is not paused`;
    } finally {
      await client.end().catch(() => {});
    }
  }
  return { refused };
}

/** @param {string} url @param {string} database */
const withDatabase = (url, database) => { const u = new URL(url); u.pathname = `/${database}`; return u.toString(); };

/** A local Postgres that can make a database, or why there is none. @param {Ctx} ctx */
async function localServer(ctx) {
  const { default: pg } = await import("pg");
  const { isLocalUrl } = await import("../backup-verify.mjs");
  for (const url of ctx.localUrls().filter(isLocalUrl)) {
    const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5_000 });
    try {
      await client.connect();
      const { rows: [r] } = await client.query(
        "SELECT current_setting('server_version') AS v, (rolsuper OR (rolcreatedb AND rolcreaterole)) AS can FROM pg_roles WHERE rolname = current_user");
      if (r.can) return { url, major: major(r.v) };
    } catch { /* try the next */ }
    finally { await client.end().catch(() => {}); }
  }
  return null;
}

/** @param {string} adminUrl @param {(c: import("pg").Client) => Promise<unknown>} work */
async function admin(adminUrl, work) {
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: adminUrl, connectionTimeoutMillis: 10_000 });
  await client.connect();
  try { return await work(client); } finally { await client.end().catch(() => {}); }
}

const alive = (/** @type {number} */ pid) => { try { process.kill(pid, 0); return true; } catch (e) { return /** @type {any} */ (e).code === "EPERM"; } };

/** What a run that was cut off dead (power, a forced quit) left behind. @param {Ctx} ctx @param {string | null} adminUrl */
async function sweep(ctx, adminUrl) {
  for (const name of existsSync(ctx.dir) ? readdirSync(ctx.dir) : []) {
    const m = name.match(/^\.working-(\d+)-/);
    if (m && !alive(Number(m[1]))) { rmSync(join(ctx.dir, name), { recursive: true, force: true }); ctx.say("! removed the unencrypted leftovers of a run that was cut off"); }
  }
  if (!adminUrl) return;
  await admin(adminUrl, async (c) => {
    const { rows } = await c.query("SELECT datname FROM pg_database WHERE datname LIKE $1", [`${CHECK_DB.replaceAll("_", "\\_")}%`]);
    for (const { datname } of rows) {
      const pid = Number(datname.slice(CHECK_DB.length).split("_")[0]);
      if (pid && !alive(pid)) { await c.query(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`); ctx.say("! removed the throwaway database of a run that was cut off"); }
    }
  });
}

/**
 * Restore the plain dump into a new local database, compare it with the counts,
 * and drop the database whatever happens.
 * @param {Ctx} ctx @param {{url: string}} local @param {string} dump @param {string} counts
 * @returns {Promise<{ok: boolean, newer: number, out: string}>}
 */
async function restoreAndVerify(ctx, local, dump, counts) {
  const db = `${CHECK_DB}${process.pid}_${randomBytes(3).toString("hex")}`;
  await admin(local.url, (c) => c.query(`CREATE DATABASE "${db}"`));
  try {
    const env = { DATABASE_URL: withDatabase(local.url, db) };
    const r = await run(ctx, process.execPath, [VERIFY, "restore", "--from", dump], { env });
    if (r.code !== 0) return { ok: false, newer: 0, out: r.out };
    const v = await run(ctx, process.execPath, [VERIFY, "verify", "--counts", counts, "--dump", dump], { env });
    const newer = v.code === 0 ? 0 : onlyNewerCode(v.out);
    return { ok: v.code === 0 || newer > 0, newer, out: v.out };
  } finally {
    await admin(local.url, (c) => c.query(`DROP DATABASE IF EXISTS "${db}" WITH (FORCE)`))
      .catch(() => ctx.say(`✗ the throwaway database ${db} could not be removed. It holds real data: run  dropdb ${db}`));
  }
}

// ── The run ───────────────────────────────────────────────────────

/** Every local check, each problem said; throws if any would stop a backup. @param {Ctx} ctx @param {boolean} forBackup */
function checks(ctx, forBackup) {
  const problems = [];
  const ok = (/** @type {string} */ s) => ctx.say(`✓ ${s}`);

  if (ctx.platform !== "darwin") ctx.say("! this is not a Mac, so disk encryption was not checked");
  else if (fileVaultIsOn(ctx.fileVault())) ok("FileVault is on");
  else problems.push("FileVault is not on (System Settings → Privacy & Security → FileVault → Turn On)");

  const pgMajor = findPgDump(ctx);
  if (pgMajor) ok(`pg_dump ${pgMajor} found`);
  else problems.push("pg_dump is not installed (brew install postgresql@17)");

  const tool = cipherTool(ctx);
  if (tool) ok(`encryption: ${tool}`);
  else problems.push("neither gpg nor openssl is installed (brew install gnupg)");

  const place = badPlace(ctx.dir, ctx.root);
  if (place) problems.push(`backups may not be written to ${ctx.dir}: ${place}`);
  else if (forBackup) {
    let at = ctx.dir;
    while (!existsSync(at)) at = dirname(at);
    const free = ctx.freeBytes(at);
    if (free >= MIN_FREE) ok(`free disk: ${(free / 1024 ** 3).toFixed(0)} GB`);
    else problems.push(`less than 1 GB of disk is free (${(free / 1024 ** 2).toFixed(0)} MB)`);
  }

  if (problems.length) {
    for (const p of problems) ctx.say(`✗ ${p}`);
    throw new Stop(`${problems.length} thing(s) to fix first. Nothing was taken.`);
  }
  return { pgMajor, tool: /** @type {"gpg"|"openssl"} */ (tool) };
}

/** Ask for the password until production answers, three times at most. @param {Ctx} ctx @param {number} pgMajor */
async function signIn(ctx, pgMajor) {
  const { cleanPassword } = await import("../backup-verify.mjs");
  for (let i = 1; ; i++) {
    const password = cleanPassword(await ctx.ask("Production database password (nothing shows as you type): ", { hidden: true, signal: ctx.signal }));
    const source = await ctx.source(password);
    const found = password ? await serverVersion(source.urls) : { refused: "nothing was typed" };
    if (ctx.signal.aborted) throw new Interrupted();
    if ("major" in found) {
      ctx.say("✓ signed in to production, encrypted, the certificate checked");
      if (pgMajor < found.major) throw new Stop(`pg_dump is version ${pgMajor} and production is ${found.major}. Run: brew install postgresql@${found.major}`);
      return { source, major: found.major };
    }
    ctx.say(`✗ ${found.refused}`);
    if (found.refused !== "the password was refused" && found.refused !== "nothing was typed") throw new Stop("production could not be reached. Nothing was taken.");
    if (i === 3) throw new Stop("three tries. It is the DATABASE password (Supabase → Project Settings → Database). Nothing was taken.");
  }
}

/** @param {Ctx} ctx */
async function newPassphrase(ctx) {
  for (let i = 1; i <= 3; i++) {
    const a = await ctx.ask("Passphrase for this backup (from your password manager): ", { hidden: true, signal: ctx.signal });
    if (a.length < MIN_PASSPHRASE) { ctx.say(`✗ use at least ${MIN_PASSPHRASE} characters`); continue; }
    const b = await ctx.ask("The same passphrase again: ", { hidden: true, signal: ctx.signal });
    if (a === b) return a;
    ctx.say("✗ the two were not the same");
  }
  throw new Stop("no passphrase was set. Nothing was taken.");
}

/** Name each old dump, ask once, delete. @param {Ctx} ctx @param {{fresh?: string | null, checked: boolean}} o */
async function cleanUp(ctx, o) {
  const old = existsSync(ctx.dir) ? toDelete(readdirSync(ctx.dir), { now: ctx.now(), ...o }) : [];
  if (!old.length) return;
  ctx.say(`\nOld backups to delete:`);
  for (const { name, why } of old) ctx.say(`  ${name}  (${why})`);
  const yes = /^y(es)?$/i.test((await ctx.ask(`Delete these ${old.length}? Type y and press Enter, or just Enter to keep them: `, { signal: ctx.signal })).trim());
  if (!yes) { ctx.say("! kept. Nothing older than 30 days may be held: delete those before long."); return; }
  for (const { name } of old) { rmSync(join(ctx.dir, name), { force: true }); ctx.say(`✓ deleted ${name}`); }
}

const workingDir = (/** @type {Ctx} */ ctx) => mkdtempSync(join(ctx.dir, `.working-${process.pid}-`));

function makeDir(/** @type {Ctx} */ ctx) { mkdirSync(ctx.dir, { recursive: true, mode: 0o700 }); chmodSync(ctx.dir, 0o700); }

/** @param {Ctx} ctx */
async function backup(ctx) {
  const { pgMajor, tool } = checks(ctx, true);
  const local = await localServer(ctx);
  makeDir(ctx);
  await sweep(ctx, local?.url ?? null);
  const { source, major: prod } = await signIn(ctx, pgMajor);
  const passphrase = await newPassphrase(ctx);
  const canCheck = local && local.major >= prod ? local : null;

  const two = (/** @type {number} */ n) => String(n).padStart(2, "0");
  const t = ctx.now();
  const base = `scrbrd-${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())}-${two(t.getHours())}${two(t.getMinutes())}`;
  const ext = tool === "gpg" ? ".dump.gpg" : ".dump.enc";
  let stamp = base;
  for (let i = 2; existsSync(join(ctx.dir, `${stamp}${ext}`)) || existsSync(join(ctx.dir, `${stamp}.counts.json`)); i++) stamp = `${base}-${i}`;

  const work = workingDir(ctx);
  let checked = false, failure = "", newer = 0, facts;
  const kept = join(ctx.dir, `${stamp}${ext}`);
  try {
    const plain = join(work, `${stamp}.dump`), counts = join(work, `${stamp}.counts.json`), sealed = join(work, `${stamp}${ext}`);
    ctx.say("Copying production…");
    const d = await run(ctx, process.execPath, [VERIFY, "dump", "--out", plain, "--counts", counts], { env: source.env });
    if (d.code !== 0) { ctx.say(d.out.trim()); throw new Stop("the copy could not be taken. Nothing was kept."); }
    facts = JSON.parse(readFileSync(counts, "utf8"));
    ctx.say("✓ copied");

    if (canCheck) {
      ctx.say("Checking it by restoring it on this Mac…");
      const v = await restoreAndVerify(ctx, canCheck, plain, counts);
      checked = v.ok; newer = v.newer;
      if (v.ok) ctx.say("✓ restored into a throwaway database, everything matched, the database removed");
      else { failure = v.out.trim(); ctx.say(failure); }
    }

    ctx.say("Encrypting…");
    const e = await encrypt(ctx, tool, plain, sealed, passphrase);
    const back = e.code === 0 ? await decrypt(ctx, sealed, null, passphrase) : null;
    if (!back?.ok || back.sha256 !== await sha256File(plain)) throw new Stop("the encrypted copy could not be made or does not open. Nothing was kept.");
    chmodSync(sealed, 0o600);
    renameSync(counts, join(ctx.dir, `${stamp}.counts.json`));
    renameSync(sealed, kept);
    ctx.say("✓ encrypted, and the encrypted file opens");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

  if (newer) ctx.say(`! production has not had ${newer} of the newest database update(s) in this code. The backup is whole; tell the lead.`);
  try { await cleanUp(ctx, { fresh: basename(kept), checked }); }
  catch (e) { ctx.say(`! the new backup is already kept at ${kept}; no old backup was deleted`); throw e; }

  const sum = Object.values(facts.tables).reduce((a, n) => a + Number(n), 0);
  const what = `${num(Object.keys(facts.tables).length)} tables, ${num(sum)} rows, kept at ${kept}`;
  if (checked) { ctx.say(`\nBackup done and checked: ${what}`); return 0; }
  if (failure) { ctx.say(`\n✗ Backup kept but the check FAILED (send the lines above to the lead; keep the earlier backup): ${what}`); return 1; }
  ctx.say(`\nBackup done but NOT checked (${local ? `the Postgres on this Mac is older than ${prod}` : "no Postgres running on this Mac"}): ${what}`);
  return 0;
}

/** @param {Ctx} ctx @param {string} file */
async function restoreCheck(ctx, file) {
  checks(ctx, false);
  const path = resolve(file);
  if (!existsSync(path)) throw new Stop(`there is no file ${path}`);
  if (!/\.dump\.(gpg|enc)$/.test(path)) throw new Stop("give the encrypted file, ending .dump.gpg or .dump.enc");
  const counts = path.replace(/\.dump\.(gpg|enc)$/, ".counts.json");
  if (!existsSync(counts)) throw new Stop(`its counts file is missing: ${counts}`);
  const expected = JSON.parse(readFileSync(counts, "utf8"));
  const local = await localServer(ctx);
  makeDir(ctx);
  await sweep(ctx, local?.url ?? null);

  const work = workingDir(ctx);
  try {
    const plain = join(work, "check.dump");
    for (let i = 1; ; i++) {
      const passphrase = await ctx.ask("Passphrase of this backup: ", { hidden: true, signal: ctx.signal });
      rmSync(plain, { force: true });
      if (passphrase && (await decrypt(ctx, path, plain, passphrase)).ok && await sha256File(plain) === expected.dump?.sha256) break;
      ctx.say("✗ that passphrase does not open this file");
      if (i === 3) throw new Stop("not opened. If the passphrase is surely right, the file is damaged: tell the lead.");
    }
    chmodSync(plain, 0o600);
    ctx.say("✓ opened, and it is the file the counts were taken with");
    if (!local || local.major < major(expected.serverVersion)) {
      throw new Stop(`it opens, but it could not be restored: ${local ? "the Postgres on this Mac is older than production" : "no Postgres is running on this Mac"}`);
    }
    ctx.say("Restoring it into a throwaway database…");
    const v = await restoreAndVerify(ctx, local, plain, counts);
    if (!v.ok) { ctx.say(v.out.trim()); throw new Stop("this backup did NOT restore correctly. Send the lines above to the lead."); }
    const sum = Object.values(expected.tables).reduce((a, n) => a + Number(n), 0);
    ctx.say(`\nRestore check passed: ${num(Object.keys(expected.tables).length)} tables, ${num(sum)} rows restore from ${path}`);
    return 0;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** @param {Ctx} ctx */
async function dryRun(ctx) {
  const { pgMajor } = checks(ctx, true);
  const local = await localServer(ctx);
  const { major: prod } = await signIn(ctx, pgMajor);
  if (!local) ctx.say("! no Postgres is running on this Mac: a backup would be taken but not checked by restoring");
  else if (local.major < prod) ctx.say(`! the Postgres on this Mac is ${local.major}, older than production's ${prod}: a backup would not be checked`);
  else ctx.say(`✓ Postgres ${local.major} on this Mac can check a backup`);
  const old = existsSync(ctx.dir) ? toDelete(readdirSync(ctx.dir), { now: ctx.now(), checked: false }) : [];
  for (const { name, why } of old) ctx.say(`! ${name} is ${why}: the next backup will ask to delete it`);
  ctx.say("\nDry run passed: nothing was copied, written or deleted.");
  return 0;
}

const USAGE = "usage: node tools/pilot/matchday-backup.mjs [--dry-run | --restore-check FILE]";

/** The whole tool, returning its exit code. @param {string[]} argv @param {Partial<typeof defaults>} [deps] */
export async function main(argv, deps = {}) {
  const abort = new AbortController();
  /** @type {Ctx} */
  const ctx = { ...defaults, ...deps, signal: abort.signal, children: new Set(), path: "" };
  ctx.path = String(ctx.env.PATH ?? "");
  const stop = () => {
    abort.abort();
    for (const c of ctx.children) { try { process.kill(-/** @type {number} */ (c.pid), "SIGTERM"); } catch { /* gone already */ } }
  };
  const signals = /** @type {const} */ (["SIGINT", "SIGTERM", "SIGHUP"]);
  for (const s of signals) process.on(s, stop);
  const mask = process.umask(0o077);
  // The driver reads PG* for itself: none of it may steer a connection here.
  for (const k of Object.keys(process.env)) if (/^PG[A-Z_]*$/.test(k)) delete process.env[k];
  try {
    if (argv.length === 0) return await backup(ctx);
    if (argv[0] === "--dry-run" && argv.length === 1) return await dryRun(ctx);
    if (argv[0] === "--restore-check" && argv.length === 2) return await restoreCheck(ctx, argv[1]);
    ctx.say(USAGE);
    return 2;
  } catch (e) {
    if (e instanceof Interrupted || abort.signal.aborted) {
      try { ctx.say("\n✗ Stopped by you. Nothing unencrypted is left behind."); } catch { /* the window is gone */ }
      return 130;
    }
    // Only our own words are repeated whole: a driver's error can quote a connection.
    const why = e instanceof Stop ? e.message
      : /** @type {any} */ (e)?.code === "ERR_MODULE_NOT_FOUND" ? "the project's packages are not installed: run  pnpm install"
        : String(/** @type {any} */ (e)?.message ?? e).replace(/postgres(ql)?:\/\/\S+/g, "postgres://***");
    ctx.say(`\n✗ ${why}`);
    return 1;
  } finally {
    for (const s of signals) process.off(s, stop);
    process.umask(mask);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  process.exit(await main(process.argv.slice(2)));
}
