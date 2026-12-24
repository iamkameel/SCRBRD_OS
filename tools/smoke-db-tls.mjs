#!/usr/bin/env node
/**
 * The database connection, encrypted and checked, against real connections
 * (services/api/db-tls.mjs; DEPLOYING.md, "The database connection").
 *
 * Four fronts stand on 127.0.0.2, which is not one of the names the API takes
 * for this machine, so it is treated as remote. Each speaks Postgres's own TLS
 * handshake and passes what it decrypts to the local Postgres:
 *
 *   good       a certificate from an authority the process trusts, for this host
 *   wrongCa    the right host, from an authority it does not trust
 *   wrongName  a trusted authority, another host's certificate
 *   plain      no encryption offered
 *
 *   1. a pool and both LISTEN connections (the public pages', the push
 *      worker's) reach `good` whatever the string says about sslmode, and are
 *      refused by the other three before a user name or password is sent
 *   2. the server starts on `good`, says so in its log and on /api/health; on
 *      the others it stops with one line naming the host and the reason, and
 *      never the string, the user or the password
 *   3. DB_CERTIFICATE_CHECK=off starts it on `wrongCa`, with a warning and
 *      /api/health saying so, and still not on `plain`
 *   4. this machine's own database is reached as it always is
 *
 * The certificates are made here with openssl, in a temporary folder removed
 * at the end. Linux only: elsewhere 127.0.0.2 needs adding by hand.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-db-tls.mjs
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import tls from "node:tls";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { appUrl, port, refuseUnlessLocal } from "./db-url.mjs";
import { dbConfig, lineState, tlsRefusal } from "../services/api/db-tls.mjs";
import { publicPages } from "../services/api/public/public-api.mjs";
import { startPushWorker } from "../services/api/notify/worker.mjs";

refuseUnlessLocal("smoke-db-tls");
const HOST = "127.0.0.2";

// ── The certificates, then this file again with the first authority trusted ──
// Node reads NODE_EXTRA_CA_CERTS once, as a process starts.
if (!process.env.SMOKE_DB_TLS_DIR) {
  const dir = mkdtempSync(join(tmpdir(), "smoke-db-tls-"));
  /** @type {number} */
  let status;
  try {
    const openssl = (/** @type {string[]} */ ...a) => execFileSync("openssl", a, { cwd: dir, stdio: ["ignore", "ignore", "pipe"] });
    for (const ca of ["trusted", "stranger"]) {
      openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", `/CN=walk ${ca}`, "-keyout", `${ca}.key`, "-out", `${ca}.crt`);
    }
    for (const [name, ca, san] of [["good", "trusted", `IP:${HOST}`], ["wrongCa", "stranger", `IP:${HOST}`], ["wrongName", "trusted", "DNS:db.example.invalid,IP:127.0.0.3"]]) {
      writeFileSync(join(dir, `${name}.ext`), `subjectAltName=${san}\n`);
      openssl("req", "-newkey", "rsa:2048", "-nodes", "-subj", `/CN=${name}`, "-keyout", `${name}.key`, "-out", `${name}.csr`);
      openssl("x509", "-req", "-in", `${name}.csr`, "-CA", `${ca}.crt`, "-CAkey", `${ca}.key`, "-CAcreateserial", "-days", "2", "-extfile", `${name}.ext`, "-out", `${name}.crt`);
    }
    status = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { stdio: "inherit",
      env: { ...process.env, SMOKE_DB_TLS_DIR: dir, NODE_EXTRA_CA_CERTS: join(dir, "trusted.crt") } }).status ?? 1;
  } finally { rmSync(dir, { recursive: true, force: true }); }
  process.exit(status);
}
const DIR = process.env.SMOKE_DB_TLS_DIR;

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== undefined ? `— ${JSON.stringify(d).slice(0, 500)}` : ""); } };
const group = (t) => console.log("\n" + t);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await fn()) return true; return false; };

// ── The fronts ──
const LOCAL = new URL(appUrl());
/** One front. `told` counts connections that got as far as naming a user. */
async function front(name) {
  const f = { port: 0, asked: 0, told: 0, close: () => {} };
  const open = new Set();
  const keep = (s) => { open.add(s); s.on("error", () => s.destroy()); s.on("close", () => open.delete(s)); return s; };
  const pass_on = (from) => {
    from.once("data", (first) => {
      f.told++;
      const up = keep(net.connect(Number(LOCAL.port || 5432), LOCAL.hostname));
      up.write(first);
      from.pipe(up).pipe(from);
      from.on("close", () => up.destroy());
      up.on("close", () => from.destroy());
    });
  };
  const srv = net.createServer((raw) => {
    keep(raw);
    raw.once("data", (hello) => {
      // SSLRequest: eight bytes, 80877103. Anything else is a plain start-up.
      if (!(hello.length === 8 && hello.readInt32BE(4) === 80877103)) { raw.unshift(hello); return pass_on(raw); }
      f.asked++;
      if (name === "plain") { raw.write("N"); return pass_on(raw); }
      raw.write("S");
      pass_on(keep(new tls.TLSSocket(raw, { isServer: true,
        key: readFileSync(join(DIR, `${name}.key`)), cert: readFileSync(join(DIR, `${name}.crt`)) })));
    });
  });
  await new Promise((r) => srv.listen(0, HOST, () => r(null)));
  f.port = srv.address().port;
  f.close = () => { srv.close(); for (const s of open) s.destroy(); };
  return f;
}
const fronts = { good: await front("good"), wrongCa: await front("wrongCa"), wrongName: await front("wrongName"), plain: await front("plain") };
const REFUSED = { wrongCa: /not signed by an authority/, wrongName: /different host name/, plain: /does not offer an encrypted/ };
const urlOf = (name, says = "") => {
  const u = new URL(appUrl());
  u.hostname = HOST; u.port = String(fronts[name].port); u.search = says;
  return u.toString();
};
const ownPool = new pg.Pool({ connectionString: appUrl() });

// ── The server ──
const SERVER = fileURLToPath(new URL("../services/api/server.mjs", import.meta.url));
const PORT = port(9127);
/** Start it; resolves when it answers or stops. Run from another folder, so nothing leans on the cwd. */
async function serve(url, env = {}) {
  const child = spawn(process.execPath, [SERVER], { cwd: DIR, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, DATABASE_URL: url, PORT: String(PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "", PUBLIC_PAGES: "on",
           SESSION_SECRET: "smoke-db-tls-secret", PUBLIC_PSEUDONYM_SECRET: "smoke-db-tls-pseudonyms-0123456789", ...env } });
  const s = { out: "", err: "", code: /** @type {number | null | undefined} */ (undefined), health: /** @type {any} */ (null), stop: async () => {} };
  child.stdout.on("data", (d) => { s.out += d; });
  child.stderr.on("data", (d) => { s.err += d; });
  const gone = new Promise((r) => child.on("close", (c) => { s.code = c; r(c); }));
  s.stop = async () => { if (s.code === undefined) { child.kill("SIGKILL"); await gone; } };
  await until(async () => {
    if (s.code !== undefined) return true;
    try { s.health = await (await fetch(`http://127.0.0.1:${PORT}/api/health`)).json(); } catch { return false; }
    return s.health.db === "ok" && s.health.public === "on";
  }, 30_000);
  return s;
}

try {
  group("the fronts serve whoever does not check, so a refusal below is the check's");
  for (const name of Object.keys(fronts)) {
    const u = new URL(urlOf(name));
    const c = new pg.Client({ host: HOST, port: Number(u.port), user: u.username, password: u.password, database: u.pathname.slice(1),
      ssl: name === "plain" ? false : { rejectUnauthorized: false } });
    const r = await c.connect().then(() => c.query("select 1 as one")).catch((e) => e);
    ok(`${name} passes a connection on`, r.rows?.[0]?.one === 1, String(r));
    await c.end().catch(() => {});
    fronts[name].told = 0;
  }

  group("a pool, whatever the string says of its own encryption");
  const SAYS = ["", "sslmode=disable", "sslmode=prefer", "sslmode=require", "sslmode=no-verify", "sslmode=verify-ca", "ssl=0",
    "uselibpqcompat=true&sslmode=require", "uselibpqcompat=true&sslmode=disable", "sslmode=require&sslrootcert=/nowhere/ca.crt"];
  for (const says of SAYS) {
    for (const name of Object.keys(fronts)) {
      const before = fronts[name].told;
      const pool = new pg.Pool({ ...dbConfig(urlOf(name, says), {}), max: 1 });
      try {
        const c = await pool.connect();
        const line = lineState(c);
        const one = (await c.query("select 1 as one")).rows[0].one;
        c.release();
        ok(`"${says}" ${name}: connected, encrypted and checked`, name === "good" && one === 1 && line === "encrypted, certificate checked", line);
      } catch (e) {
        ok(`"${says}" ${name}: refused, and why`, REFUSED[name]?.test(String(tlsRefusal(e))), [e.code, e.message]);
        ok(`"${says}" ${name}: no user name or password was sent`, fronts[name].told === before);
      }
      await pool.end();
    }
  }

  group("LISTEN: the public pages' connection and the push worker's");
  for (const name of Object.keys(fronts)) {
    const listenUrl = urlOf(name, "sslmode=no-verify");
    const { told, asked } = fronts[name];
    const site = publicPages({ pool: ownPool, enabled: true, secret: "smoke-db-tls-pseudonyms-0123456789", listenUrl, inApp: async () => true });
    const worker = startPushWorker({ pool: ownPool, transport: /** @type {any} */ ({ send: async () => ({ ok: true }) }), on: true, pollMs: 3600_000, listenUrl, log: () => {} });
    const up = await until(() => site.listening() && worker.listening(), name === "good" ? 10_000 : 1_500);
    ok(`${name}: ${name === "good" ? "both are listening" : "neither is"}`, name === "good" ? up : !site.listening() && !worker.listening());
    ok(`${name}: both asked for encryption`, fronts[name].asked - asked >= 2, fronts[name].asked - asked);
    if (name !== "good") ok(`${name}: ...and neither named a user`, fronts[name].told === told);
    site.close(); worker.stop();
  }

  group("the server");
  const quiet = (s) => !/scrbrd_app|postgres:\/\/|sslmode/.test(s.out + s.err);
  {
    const s = await serve(urlOf("good", "sslmode=disable"));
    ok("it starts, and its log says encrypted and checked", s.out.includes(`db:   ${HOST}${LOCAL.pathname}, encrypted, certificate checked (row-level security applies)`), s.out + s.err);
    ok("...and /api/health", s.health?.db_connection === "encrypted, certificate checked" && s.health.public === "on", s.health);
    ok("...naming no user, password or string", quiet(s), s.out);
    ok("...with no warning", !/DB_CERTIFICATE_CHECK/.test(s.err), s.err);
    await s.stop();
  }
  for (const [name, env] of [["wrongCa", {}], ["wrongName", {}], ["plain", {}], ["plain", { DB_CERTIFICATE_CHECK: "off" }]]) {
    const s = await serve(urlOf(name, "sslmode=no-verify"), env);
    const lines = s.err.trim().split("\n").filter((l) => !l.startsWith("WARNING: DB_CERTIFICATE_CHECK=off"));
    const what = `${name}${env.DB_CERTIFICATE_CHECK ? ", the check off" : ""}`;
    ok(`${what}: it stops`, s.code === 1, s.code);
    ok(`${what}: one line, the host and the reason`, lines.length === 1 && lines[0].startsWith(`Refusing to start: the database at ${HOST} was not accepted`) && REFUSED[name].test(lines[0]), s.err);
    ok(`${what}: naming no user, password or string`, quiet(s), s.err);
    await s.stop();
  }
  {
    const s = await serve(urlOf("wrongCa"), { DB_CERTIFICATE_CHECK: "off" });
    ok("the check off: it starts with a plain warning", s.health?.db === "ok" && /^WARNING: DB_CERTIFICATE_CHECK=off\. .*NOT checked/m.test(s.err), s.err);
    ok("...and the log and /api/health say so", /encrypted, certificate NOT checked/.test(s.out) && s.health?.db_connection === "encrypted, certificate NOT checked", s.health);
    await s.stop();
  }
  {
    const s = await serve(appUrl());
    ok("this machine's own database: as it always is", s.health?.db === "ok" && s.health.db_connection === "not encrypted"
      && s.out.includes(`db:   ${LOCAL.hostname}${LOCAL.pathname}, not encrypted`), s.out + s.err);
    await s.stop();
  }
} catch (e) {
  fail++; console.error("  ✗ the walk stopped:", e);
} finally {
  for (const f of Object.values(fronts)) f.close();
  await ownPool.end();
}

console.log(`\nDB TLS WALK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
