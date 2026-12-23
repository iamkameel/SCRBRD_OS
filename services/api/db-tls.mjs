/**
 * The database connection: encrypted, and the server at the other end checked.
 *
 * Every pg Pool and Client in services/ takes its settings from dbConfig(url),
 * so there is one rule and nowhere to forget it:
 *
 *   - A REMOTE host: TLS always, with the certificate chain and the host name
 *     both checked. Supabase's hosts against Supabase's own authority
 *     (certs/supabase-ca-2021.crt); any other host against Node's roots and
 *     Supabase's. Nothing in the connection string has a say in it.
 *   - THIS MACHINE (LOCAL_HOSTS, or a unix socket): the string as written.
 *
 * How the string is kept out of it: pg merges the string's own settings OVER
 * the ones passed beside it, so a `sslmode=` in it would win. A remote string
 * is therefore never handed to pg. Its TLS parameters are dropped, pg's own
 * parser reads the rest, and pg is given the parts by name with `ssl` set here.
 *
 * DB_CERTIFICATE_CHECK=off is the emergency way out (DEPLOYING.md, "The
 * database connection"): the certificate is not checked, the line is still
 * encrypted, and the server says so in its log and on /api/health.
 */
import { readFileSync } from "node:fs";
import tls from "node:tls";
import { fileURLToPath } from "node:url";
import pg from "pg";

/**
 * Supabase's own certificate authority, public, from its documentation
 * (sha256 80:70:25:AD…CA:FA, valid to 26 April 2031).
 */
export const SUPABASE_CA_FILE = fileURLToPath(new URL("./certs/supabase-ca-2021.crt", import.meta.url));

/** The host names that are this machine; `db` is the compose service. */
export const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "db"]);

/** The parts of a connection string pg may be given for a remote host. */
const PARTS = /** @type {const} */ (["host", "port", "user", "password", "database", "options", "application_name",
  "fallback_application_name", "client_encoding", "replication", "statement_timeout", "lock_timeout",
  "idle_in_transaction_session_timeout", "query_timeout"]);

/** TLS that accepts only a server Supabase's authority signed, under the name asked for. */
export const supabaseTls = () => ({ ca: [readFileSync(SUPABASE_CA_FILE, "utf8")], rejectUnauthorized: true });

/** Is the emergency way out set? @param {Record<string, string | undefined>} env */
export const checkIsOff = (env) => env.DB_CERTIFICATE_CHECK === "off";

/**
 * A connection string without the parameters that speak about encryption. Cut
 * as text, not through URL: pg accepts strings URL does not (a unix socket's
 * `postgres://user:pw@/db?host=/path`).
 * @param {string} url
 */
export function withoutTlsParams(url) {
  const [s] = url.replace(/[\t\r\n]/g, "").split("#");
  const at = s.indexOf("?");
  if (at < 0) return s;
  const kept = s.slice(at + 1).split("&").filter((p) =>
    !/^(ssl|gssenc|uselibpqcompat|channel_binding)/i.test([...new URLSearchParams(p).keys()][0] ?? ""));
  return s.slice(0, at) + (kept.length ? `?${kept.join("&")}` : "");
}

/**
 * Where pg would connect with this string, as pg itself reads it: a `host`
 * parameter over the one before the path, PGHOST when neither is given.
 * @param {string} url @returns {any}
 */
const readByPg = (url) =>
  /** @type {any} */ (new pg.Client({ connectionString: withoutTlsParams(url), ssl: true })).connectionParameters;

/** @param {string} host */
const isLocal = (host) => host.startsWith("/") || LOCAL_HOSTS.has(host.toLowerCase());

/** Node's root certificates, with any the operator added (NODE_EXTRA_CA_CERTS). @returns {string[]} */
const nodeRoots = () => /** @type {any} */ (tls).getCACertificates?.("default") ?? [...tls.rootCertificates];

/**
 * What to give `new pg.Pool()` or `new pg.Client()` for this string. Spread it
 * and add the caller's own (max, timeouts, keepAlive), never `ssl`.
 * @param {string} url
 * @param {Record<string, string | undefined>} [env]  {} for a tool, which has no way out
 * @returns {import("pg").ClientConfig}
 */
export function dbConfig(url, env = process.env) {
  const at = readByPg(url);
  if (isLocal(at.host)) return { connectionString: url };
  /** @type {Record<string, any>} */
  const config = {};
  for (const k of PARTS) if (at[k]) config[k] = at[k];
  const trusted = supabaseTls();
  if (!/\.supabase\.(com|co)\.?$/i.test(at.host)) trusted.ca.push(...nodeRoots());
  return { ...config, ssl: { ...trusted, rejectUnauthorized: !checkIsOff(env) } };
}

/** The host and database a string names, for a log: never the user or password. @param {string} url */
export function dbPlace(url) {
  const { host, database } = readByPg(url);
  return { host: String(host), database: String(database) };
}

/**
 * What one open connection is, read from its own socket and not from the
 * settings. (pg_stat_ssl would answer for the pooler's connection to Postgres,
 * not for ours to the pooler.)
 * @param {any} client  a connected pg client
 */
export function lineState(client) {
  const socket = client?.connection?.stream;
  if (!(socket instanceof tls.TLSSocket)) return "not encrypted";
  return socket.authorized ? "encrypted, certificate checked" : "encrypted, certificate NOT checked";
}

/**
 * Why a connection was refused for its encryption, in plain words; null for
 * any other failure. The driver's message is not used: it can carry more than
 * a log should.
 * @param {any} err @returns {string | null}
 */
export function tlsRefusal(err) {
  const code = String(err?.code ?? "");
  if (/does not support SSL|establishing an SSL/.test(String(err?.message))) return "the server does not offer an encrypted connection";
  if (/ALTNAME|HOSTNAME_MISMATCH/.test(code)) return `its certificate is for a different host name (${code})`;
  if (/EXPIRED|NOT_YET_VALID/.test(code)) return `its certificate is out of date (${code})`;
  if (/CERT|UNABLE_TO|SIGNATURE|INVALID_CA|PATH_LENGTH/.test(code)) return `its certificate is not signed by an authority this server trusts (${code})`;
  if (/^(ERR_SSL|ERR_TLS|EPROTO)/.test(code)) return `the encrypted connection could not be made (${code})`;
  return null;
}
