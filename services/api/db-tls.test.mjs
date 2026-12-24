// The settings pg is given for a database connection (db-tls.mjs). Pure: no
// connection is made here; tools/smoke-db-tls.mjs makes the real ones.
//
// Each case asks pg itself what it would do with the settings, through its own
// Client, so a parameter pg merges over ours would show.
//
//   node services/api/db-tls.test.mjs
import { X509Certificate } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import tls from "node:tls";
import pg from "pg";
import { dbConfig, dbPlace, lineState, tlsRefusal, withoutTlsParams, SUPABASE_CA_FILE } from "./db-tls.mjs";

let passes = 0, fails = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = undefined) => {
  if (c) { passes++; return; }
  fails++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d).slice(0, 300)}`);
};
for (const k of Object.keys(process.env)) if (/^PG/.test(k)) delete process.env[k];

/** What pg will do with these settings. @param {any} config @returns {any} */
const asPg = (config) => /** @type {any} */ (new pg.Client(config)).connectionParameters;
const CA = readFileSync(SUPABASE_CA_FILE, "utf8");
/** Fully checked: a chain rule, no name rule switched off, and no client-side weakening. @param {any} ssl */
const full = (ssl) => ssl && typeof ssl === "object" && ssl.rejectUnauthorized === true && ssl.ca.includes(CA)
  && Object.keys(ssl).sort().join() === "ca,rejectUnauthorized";

const POOLER = "aws-1-xx-test-1.pooler.supabase.com", DIRECT = "db.abcdefabcdef.supabase.co", OTHER = "db.example.invalid";
/** @type {[string, string][]} */
const REMOTE = [
  ["the session pooler", `postgresql://app.ref:p%40ss@${POOLER}:5432/postgres`],
  ["the direct host", `postgresql://app:p%40ss@${DIRECT}:5432/postgres`],
  ["a host in capitals", `postgresql://app:p%40ss@${POOLER.toUpperCase()}:5432/postgres`],
  ["another host", `postgres://app:p%40ss@${OTHER}:5432/postgres`],
  ["another address", "postgres://app:p%40ss@192.0.2.7:5432/postgres"],
  ["an IPv6 address", "postgres://app:p%40ss@[2001:db8::7]:5432/postgres"],
  ["a lookalike of this machine", "postgres://app:p%40ss@localhost.example.invalid:5432/postgres"],
  ["this machine before the path, a remote host parameter", `postgres://app:p%40ss@localhost/postgres?host=${OTHER}`],
];
const SAYS = ["", "sslmode=disable", "sslmode=allow", "sslmode=prefer", "sslmode=require", "sslmode=no-verify", "sslmode=verify-ca",
  "sslmode=verify-full", "ssl=false", "ssl=0", "ssl=true", "ssl=no-verify", "uselibpqcompat=true&sslmode=require",
  "uselibpqcompat=true&sslmode=disable", "sslmode=require&sslrootcert=/nowhere/ca.crt", "sslcert=/nowhere/a&sslkey=/nowhere/b",
  "sslnegotiation=direct", "%73slmode=disable", "ssl\nmode=disable", "sslmode=verify-full&sslmode=disable", "sslmode=disable#x"];
for (const [what, url] of REMOTE) {
  for (const say of SAYS) {
    let got;
    try { got = asPg({ ...dbConfig(url + (say && (url.includes("?") ? "&" : "?") + say), {}), max: 1 }); }
    catch (e) { got = { ssl: String(e) }; }
    ok(`${what}, "${say}": fully checked`, full(got.ssl), got.ssl?.rejectUnauthorized ?? got.ssl);
    ok(`${what}, "${say}": the rest of the string stands`,
       got.user?.startsWith("app") && got.password === "p@ss" && got.port === 5432 && got.database === "postgres", [got.user, got.port]);
  }
}
for (const mode of ["disable", "no-verify", "prefer"]) {
  process.env.PGSSLMODE = mode;
  ok(`PGSSLMODE=${mode} has no say either`, full(asPg(dbConfig(REMOTE[0][1], {})).ssl));
}
delete process.env.PGSSLMODE;

// ── whose authority ──
/** @type {string[]} */
const roots = /** @type {any} */ (tls).getCACertificates?.("default") ?? tls.rootCertificates;
ok("Supabase's hosts are held to Supabase's authority alone",
   REMOTE.slice(0, 3).every(([, u]) => asPg(dbConfig(u, {})).ssl.ca.length === 1));
ok("...another host to Node's roots and Supabase's",
   REMOTE.slice(3).every(([, u]) => { const { ca } = asPg(dbConfig(u, {})).ssl; return ca.length > 50 && roots.every((r) => ca.includes(r)); }));
ok("...and a name that only ends like Supabase's is another host",
   asPg(dbConfig("postgres://a:b@evilsupabase.com/x", {})).ssl.ca.length > 50);
{
  const cert = new X509Certificate(CA);
  ok("the file is Supabase's published root", cert.fingerprint256.startsWith("80:70:25:AD:50:D4") && cert.fingerprint256.endsWith("E6:CA:FA") && cert.ca);
  ok("...with ninety days left on it at least", Date.parse(cert.validTo) - Date.now() > 90 * 864e5, cert.validTo);
}

// ── this machine: the string as written ──
for (const url of ["postgres://a:b@localhost/x", "postgres://a:b@127.0.0.1:5433/x", "postgres://a:b@[::1]/x", "postgres://a:b@db/x",
  "postgres:///x", "postgres://a:b@/x?host=/cloudsql/p:r:i", "postgres:///x?host=/var/run/postgresql", "/var/run/postgresql x",
  "postgres://a:b@127.0.0.1/x?sslmode=disable", "postgres://a:b@127.0.0.1/x?sslmode=no-verify"]) {
  ok(`local, as written: ${url}`, JSON.stringify(dbConfig(url, {})) === JSON.stringify({ connectionString: url }), dbConfig(url, {}));
}
process.env.PGHOST = OTHER;
ok("a string with no host goes where PGHOST says, so it is checked", full(asPg(dbConfig("postgres:///x", {})).ssl));
delete process.env.PGHOST;
ok("a fragment does not make a remote string local", full(asPg(dbConfig(`postgres://a:b@${OTHER}/x?ssl=1#&host=localhost`, {})).ssl));

// ── the emergency way out ──
{
  const off = asPg(dbConfig(REMOTE[0][1] + "?sslmode=disable", { DB_CERTIFICATE_CHECK: "off" })).ssl;
  ok("DB_CERTIFICATE_CHECK=off: not checked, still encrypted", off && typeof off === "object" && off.rejectUnauthorized === false, off?.rejectUnauthorized);
  ok("...and only that word does it", ["", "0", "false", "no", "on"].every((v) => full(asPg(dbConfig(REMOTE[0][1], { DB_CERTIFICATE_CHECK: v })).ssl)));
}

// ── what the log says ──
ok("a place is a host and a database, never a user or password",
   JSON.stringify(dbPlace(REMOTE[0][1])) === JSON.stringify({ host: POOLER, database: "postgres" }));
ok("a line with no TLS socket is not encrypted", lineState({ connection: { stream: {} } }) === "not encrypted" && lineState(null) === "not encrypted");
ok("the caller's other parameters are kept", withoutTlsParams("postgres://h/d?sslmode=x&application_name=y&options=-c%20jit%3Doff") === "postgres://h/d?application_name=y&options=-c%20jit%3Doff");
/** @type {[string, RegExp | null][]} */
const CODES = [["ERR_TLS_CERT_ALTNAME_INVALID", /different host name/], ["CERT_HAS_EXPIRED", /out of date/], ["CERT_NOT_YET_VALID", /out of date/],
  ["SELF_SIGNED_CERT_IN_CHAIN", /not signed by an authority/], ["DEPTH_ZERO_SELF_SIGNED_CERT", /not signed by/], ["UNABLE_TO_VERIFY_LEAF_SIGNATURE", /not signed by/],
  ["UNABLE_TO_GET_ISSUER_CERT_LOCALLY", /not signed by/], ["ERR_SSL_WRONG_VERSION_NUMBER", /could not be made/], ["EPROTO", /could not be made/],
  ["ECONNREFUSED", null], ["ENOTFOUND", null], ["28P01", null]];
for (const [code, says] of CODES) {
  const why = tlsRefusal(Object.assign(new Error("host secret-user"), { code }));
  ok(`${code}: ${says ?? "not a refusal of the certificate"}`, says ? says.test(String(why)) && !/secret/.test(String(why)) : why === null, why);
}
ok("a server with no TLS is named so", /does not offer/.test(String(tlsRefusal(new Error("The server does not support SSL connections")))));

// ── nowhere else ──
{
  const root = fileURLToPath(new URL(".", import.meta.url));
  const made = /** @type {string[]} */ (readdirSync(root, { recursive: true })).filter((f) => f.endsWith(".mjs") && !/node_modules|\.test\.mjs$/.test(f) && f !== "db-tls.mjs")
    .flatMap((f) => readFileSync(join(root, f), "utf8").split("\n").filter((l) => /new (pg\.)?(Pool|Client)\(/.test(l)).map((l) => `${f}: ${l.trim()}`));
  ok("every Pool and Client in services takes its settings from dbConfig()", made.length >= 4 && made.every((l) => /dbConfig\(/.test(l) && !/connectionString/.test(l)), made);
}

console.log(`\nDB TLS: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
