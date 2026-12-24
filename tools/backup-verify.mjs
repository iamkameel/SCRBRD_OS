#!/usr/bin/env node
/**
 * The backup-and-restore drill (docs/pilot/BACKUP_RESTORE.md), as one tool.
 *
 * The database holds minors' personal data, so a backup that has never been
 * restored is a hope, not a backup. This tool takes the dump, restores it into
 * a throwaway LOCAL database, and proves the copy is the database it came from:
 * the same migrations (the ledger against db/SHIPPED.sha256) and the same
 * number of rows in every table as at the moment of the dump.
 *
 *   node tools/backup-verify.mjs dump --out FILE.dump --counts FILE.counts.json
 *       READ ONLY. Opens one read-only, repeatable-read transaction on the
 *       source, counts every table in `public` and reads the ledger, then runs
 *       pg_dump (custom format, schema `public`, which holds schema_migration)
 *       inside that SAME snapshot, so the counts describe exactly what is in
 *       the dump even while scorers are writing. Records the dump's sha256.
 *
 *       In place of DATABASE_URL, SCRBRD_PROD_DB_PASSWORD (production's database
 *       password alone) builds production's address here; a remote connection is
 *       always encrypted and checked against Supabase's certificate.
 *
 *   node tools/backup-verify.mjs counts --out FILE.counts.json
 *       READ ONLY. The counts and ledger alone, with no dump.
 *
 *   node tools/backup-verify.mjs restore --from FILE.dump
 *       WRITES. Restores the dump into the target database, which must be on
 *       this machine and must have no tables in `public` yet. Refused (exit 2)
 *       for any other host: this tool never restores into production.
 *
 *   node tools/backup-verify.mjs verify --counts FILE.counts.json [--dump FILE.dump]
 *       READ ONLY. Compares the target's ledger with db/SHIPPED.sha256 and with
 *       the ledger at dump time, and every table's row count with the counts
 *       file (and, given --dump, the file's sha256 with the one recorded, and
 *       every table, policy, function, trigger and grant with the dump's).
 *       Exit 1 on any mismatch.
 *
 * The database is the repository's usual one (tools/db-url.mjs): DATABASE_URL
 * if set, otherwise SCRBRD_DB on the local cluster. Point a single command at
 * production with `DATABASE_URL="$SCRBRD_PROD_OWNER_URL" node tools/...` and
 * never export it. Nothing here prints a connection string, a remote host
 * name or a row: only table names, counts, migration names and hashes.
 *
 * Exit codes: 0 all good · 1 a mismatch or a failure · 2 refused (a write to a
 * host that is not local, a target that is not empty, a usage error).
 */
import { createHash } from "node:crypto";
import { chmodSync, createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ownerUrl } from "./db-url.mjs";
import { PRODUCTION_REF } from "../services/api/dev-login-guard.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Supabase's own certificate authority, public, from its documentation
 * (sha256 80:70:25:AD…CA:FA, valid to 26 April 2031). A remote connection here
 * is always encrypted AND checked against it: this tool carries a whole
 * database of children's records, so "encrypted to somebody" is not enough.
 */
const SUPABASE_CA = join(ROOT, "tools", "certs", "supabase-ca-2021.crt");

// ── Pure parts (tools/backup-verify.test.mjs) ─────────────────────

/** The hosts tools/migrate.mjs's --reset guard treats as this machine. */
export const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "db"]);

/**
 * Is this connection string a database on this machine? A TCP host from
 * LOCAL_HOSTS, or a Unix socket (no host, or a `host=/path` parameter).
 * Anything unparseable is NOT local.
 * @param {string} url
 */
export function isLocalUrl(url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (!/^postgres(ql)?:$/.test(u.protocol)) return false;
  const param = u.searchParams.get("host");
  if (u.hostname === "") return param == null || param.startsWith("/");
  if (param != null && !param.startsWith("/") && !LOCAL_HOSTS.has(param)) return false;
  return LOCAL_HOSTS.has(u.hostname);
}

/**
 * How a database is named in output: host and database for a local one, and
 * nothing that identifies a remote one (its host carries the project's region
 * and, in a pooler user name, its reference).
 * @param {string} url
 */
export function describeUrl(url) {
  if (!isLocalUrl(url)) return "a remote database";
  try {
    const u = new URL(url);
    return `local database "${decodeURIComponent(u.pathname.replace(/^\//, "")) || "(default)"}"`;
  } catch { return "a local database"; }
}

/**
 * A connection string split for a child process: the string WITHOUT its
 * password, for --dbname, and the password alone, for PGPASSWORD in the
 * child's environment. A process's arguments are readable by every user on
 * the machine (`ps`, /proc/<pid>/cmdline) for as long as it runs — a dump of
 * production runs for minutes — and its environment only by its own user.
 * The password comes out of the userinfo and out of a `password=` parameter
 * alike. A string that is not a postgres URL is passed as it is.
 * @param {string} url
 * @returns {{ dbname: string, env: Record<string, string> }}
 */
export function childConnection(url) {
  let u;
  try { u = new URL(url); } catch { return { dbname: url, env: {} }; }
  if (!/^postgres(ql)?:$/.test(u.protocol)) return { dbname: url, env: {} };
  let password = u.password ? decodeURIComponent(u.password) : "";
  const param = u.searchParams.get("password");
  if (param != null) { password = param; u.searchParams.delete("password"); }
  u.password = "";
  return { dbname: u.toString(), env: password ? { PGPASSWORD: password } : {} };
}

/**
 * A pasted password without what a copy adds and nobody can see: spaces and
 * line breaks at the ends, and zero-width characters anywhere. A whole
 * connection string pasted by habit gives up its password.
 * @param {string} raw
 */
export function cleanPassword(raw) {
  const s = String(raw).replace(/[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, "").trim();
  if (/^postgres(ql)?:\/\//i.test(s)) {
    try { const p = decodeURIComponentSafe(new URL(s).password); if (p) return p; } catch { /* not a string this can split */ }
  }
  return s;
}

/**
 * Production's owner through the session pooler, from the password alone: the
 * rest is no secret, and a long string pasted by hand failed seven times
 * (4 and 5 Nov 2026). GitHub's runners have no IPv6, so the pooler. Which of
 * its two host names a project has is not said by its reference: both are tried.
 * @param {string} password @returns {string[]}
 */
export const productionUrls = (password) => ["aws-1", "aws-0"].map((h) =>
  `postgresql://postgres.${PRODUCTION_REF}:${encodeURIComponent(cleanPassword(password))}@${h}-eu-west-1.pooler.supabase.com:5432/postgres`);

/**
 * A remote connection string without any say over its own encryption: a
 * `sslmode=disable` in the string would win over the rule this tool sets, in
 * the driver and in libpq alike. A local one is left as it is.
 * @param {string} url
 */
export function withoutTlsSettings(url) {
  if (isLocalUrl(url)) return url;
  let u;
  try { u = new URL(url); } catch { return url; }
  for (const k of [...u.searchParams.keys()]) if (/^(ssl|gssenc|uselibpqcompat|channel_binding)/i.test(k)) u.searchParams.delete(k);
  return u.toString();
}

/**
 * What pg_dump or pg_restore said, fit for a public log: its error lines, with
 * every quoted value blanked unless it names an object. A failed row
 * ("Failing row contains (…)", a COPY line, a statement) is a child's record,
 * and is never among them; nor is a host or a user.
 * @param {string | null | undefined} stderr @returns {string}
 */
export function safeStderr(stderr) {
  const lines = String(stderr ?? "").split("\n").filter((l) => /\b(ERROR|FATAL|error|fatal):/.test(l) && !/connection to server|:\/\//.test(l));
  const seen = lines.map((l) => l.replace(/^.*?\b(ERROR|FATAL|error|fatal):\s*/, "")
    .replace(/(\w+ )?"[^"]*"/g, (m, w) => (/^(relation|constraint|table|index|trigger|function|schema|extension|role|type|column|policy|sequence|view) $/i.test(w ?? "") ? m : `${w ?? ""}"…"`))
    .replace(/\(.*\)/g, "(…)").slice(0, 240));
  return seen.length ? seen.map((l) => `  ${l}`).join("\n") : "  (no reason that is safe to print)";
}

/**
 * Where a dump reads from: DATABASE_URL, else production by its password
 * (SCRBRD_PROD_DB_PASSWORD), else the local database.
 * @param {Record<string, string | undefined>} env @returns {string[]}
 */
export const sourceUrls = (env) =>
  !env.DATABASE_URL && env.SCRBRD_PROD_DB_PASSWORD ? productionUrls(env.SCRBRD_PROD_DB_PASSWORD) : [withoutTlsSettings(ownerUrl())];

/**
 * A schema script cut into its objects, "Name; Type" to its statements, with
 * pg_dump's own comments and numbering left out: what two copies of one schema
 * must agree on, in any order.
 * @param {string} script  pg_dump or pg_restore --schema-only output
 */
export function schemaObjects(script) {
  /** @type {Map<string, string>} */
  const m = new Map();
  const parts = script.split(/^--\n-- (?:TOC entry [^\n]*\n-- (?:Dependencies: [^\n]*\n-- )?)?Name: /m).slice(1);
  for (const p of parts) {
    const nl = p.indexOf("\n");
    const head = p.slice(0, nl).replace(/; Owner:.*$/, "").replace(/; Schema: public/, "");
    const body = p.slice(nl).split("\n").filter((l) => !/^--( |$)/.test(l) && !/^(SET |SELECT pg_catalog\.set_config|\\(un)?restrict )/.test(l)).join("\n").trim();
    m.set(head, m.has(head) ? `${m.get(head)}\n${body}` : body);
  }
  return m;
}

/**
 * One statement as Postgres would write it after reading it back: brackets that
 * only repeat an AND inside an AND (or an OR inside an OR), or wrap one bracket
 * in another, are dropped, and so is the name a bare text value is given. Any
 * bracket that decides what is read with what is kept.
 * @param {string} sql
 */
export function readSql(sql) {
  const tokens = sql.replace(/::text AS text\b/g, "::text").match(/'(?:[^']|'')*'|"(?:[^"]|"")*"|[()]|[^\s()'"]+/g) ?? [];
  let i = 0;
  /** @returns {any[]} */
  const group = () => {
    /** @type {any[]} */ const out = [];
    while (i < tokens.length && tokens[i] !== ")") { const t = tokens[i++]; if (t === "(") { out.push(group()); i++; } else out.push(t); }
    return out;
  };
  /** The one connective joining a group's parts, or null. @param {any[]} g */
  const joins = (g) => { const c = new Set(g.filter((x) => x === "AND" || x === "OR")); return c.size === 1 ? [...c][0] : null; };
  /** @param {any[]} g @returns {any[]} */
  const flat = (g) => {
    let parts = g.map((x) => (Array.isArray(x) ? flat(x) : x));
    while (parts.length === 1 && Array.isArray(parts[0])) parts = parts[0];
    const by = joins(parts);
    if (!by) return parts;
    // Only where the bracket is a whole operand: "x AND (a AND b)", never "NOT (a AND b)" or "f (a AND b)".
    return parts.flatMap((x, n) => (Array.isArray(x) && joins(x) === by && (n === 0 || parts[n - 1] === by) && (n === parts.length - 1 || parts[n + 1] === by) ? x : [x]));
  };
  /** @type {any[]} */ const all = [];
  while (i < tokens.length) { all.push(...group()); if (tokens[i] === ")") { all.push(")"); i++; } }
  return JSON.stringify(flat(all));
}

/**
 * Differences between the schema in a dump and the schema of its restored
 * copy: every table, column, function, trigger, policy, constraint and grant.
 * Names only. The public schema's own entry is the target's, not the dump's; the
 * grants on it are compared but for its owner's, who differs by machine.
 * Postgres flattens nested ANDs and ORs and names an unnamed column when it
 * reads its own output back, so both sides are read the same way (readSql): an
 * expression that means something else is still a difference.
 * @param {Map<string,string>} dumped @param {Map<string,string>} restored
 */
export function compareSchemas(dumped, restored) {
  /** @type {string[]} */
  const out = [];
  const own = (/** @type {string} */ k) => /^(public|SCHEMA public); Type: (SCHEMA|COMMENT)/.test(k);
  const schemaAcl = /^SCHEMA public; Type: ACL/;
  // GRANT ... TO a role other than the schema's owner, whatever that machine calls him.
  const grants = (/** @type {string} */ v) => v.split("\n").filter((l) => /^(GRANT|REVOKE)/.test(l) && !/ (TO|FROM) (postgres|pg_database_owner|scrbrd)( WITH GRANT OPTION)?;$/.test(l)).sort().join("\n");
  // What a role's future objects allow is a list: Postgres keeps it in the order its roles were made, which differs by machine.
  const list = (/** @type {string} */ v) => v.split("\n").filter(Boolean).sort().join("\n");
  const same = (/** @type {string} */ k, /** @type {string} */ x, /** @type {string} */ y) =>
    x === y || (/; Type: DEFAULT ACL/.test(k) ? list(x) === list(y) : schemaAcl.test(k) ? grants(x) === grants(y) : !/; Type: (FUNCTION|PROCEDURE|ACL)/.test(k) && readSql(x) === readSql(y));
  for (const [k, v] of dumped) {
    if (own(k)) continue;
    if (schemaAcl.test(k) && !restored.has(k) && grants(v) === "") continue;
    if (!restored.has(k)) out.push(`${k}: in the dump, not in the restored copy`);
    else if (!same(k, v, restored.get(k) ?? "")) out.push(`${k}: differs in the restored copy`);
  }
  for (const k of restored.keys()) if (!own(k) && !dumped.has(k)) out.push(`${k}: in the restored copy, not in the dump`);
  return out.sort();
}

/**
 * What is wrong with the SHAPE of a connection string, in plain words, for a
 * drill that cannot connect. Each message names the problem and never the
 * value: no host, user, password or database name, not even a fragment, so
 * the list can go to a CI log. Nothing here is interpolated from the input.
 * Empty when nothing looks wrong. "may be" marks a likely, not certain, fault.
 * The Supabase checks (host, port, pooler user) apply only to a remote string.
 * @param {string} raw  the string exactly as given, before any trimming
 * @returns {string[]}
 */
export function shapeProblems(raw) {
  /** @type {string[]} */
  const out = [];
  if (typeof raw !== "string" || raw === "") return ["it is empty"];
  // On the raw string: `new URL` silently drops tabs and line breaks anywhere,
  // and spaces at the ends, so these would be invisible after parsing.
  if (/^\s|\s$/.test(raw)) out.push("leading or trailing whitespace or a line break");
  let s = raw.trim();
  if (/\s/.test(s)) out.push("a space, tab or line break inside it (a URL has none; a space in the password is written %20)");
  if (/^["'`]|["'`]$/.test(s)) {
    out.push("wrapped in quotes (paste the string alone)");
    s = s.replace(/^["'`]+|["'`]+$/g, "");
  }
  // An IPv6 host literal is the one place a bracket belongs.
  if (/[[\]]/.test(s.replace(/@\[[0-9a-fA-F:.]+\]/, "@"))) out.push("square brackets left in (a template placeholder such as [YOUR-PASSWORD]?)");
  if (/[<>]/.test(s)) out.push("angle brackets left in (a template placeholder?)");
  if (/YOUR[-_ ]?PASSWORD/i.test(s)) out.push("the words YOUR-PASSWORD left in (the template's placeholder, not the password)");
  // Characters a copy from a web page can carry and nobody can see.
  if (/[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/.test(s)) {
    out.push(/^[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/.test(s)
      ? "an invisible character at the very start (a zero-width space or similar, often copied from a web page): retype the first few letters by hand"
      : "an invisible character inside it (a zero-width space or similar, often copied from a web page)");
  }
  if (/[^\x20-\x7E\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\s]/.test(s)) {
    out.push("a character outside plain keyboard text (a look-alike letter, a smart quote or an accented letter); in the password write it percent-encoded");
  }
  if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(s)) out.push("a name and = in front of it (paste only the value, not NAME=...)");
  else if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^postgres(ql)?:/i.test(s)) out.push("starts with a different scheme (it must begin postgresql://)");
  if (!/^postgres(ql)?:\/\//i.test(s)) out.push("does not start with postgresql:// or postgres://");
  const rest = s.replace(/^[a-z]+:\/\//i, "");
  if ((rest.match(/@/g) ?? []).length > 1) out.push("more than one @ — the password likely has an unencoded @ (write it as %40)");
  if (s.includes("#")) out.push("contains # — everything after it is dropped; in the password write it as %23");
  if (/%(?![0-9a-fA-F]{2})/.test(s)) out.push("a % not followed by two hex digits — in the password write a literal % as %25");

  let u;
  try { u = new URL(s); } catch {
    out.push("does not parse as a URL — often an unencoded @, #, / or ? in the password");
    return out;
  }
  const hostParam = u.searchParams.get("host");
  if (!u.hostname && hostParam == null) out.push("no host");
  if (!u.username) out.push("no user");
  if (!u.password && u.searchParams.get("password") == null) out.push("no password");
  if (!u.pathname.replace(/^\/+/, "")) out.push("no database name (Supabase's is postgres)");
  if (u.hostname && !/^([a-z0-9-]+\.)*[a-z0-9-]+$/i.test(u.hostname) && !/^\[[0-9a-f:.]+\]$/i.test(u.hostname)) {
    out.push("the host has characters a host name cannot have — often part of the password after an unencoded @, / or ?");
  }
  if (isLocalUrl(s)) return out;

  const host = u.hostname.toLowerCase();
  const pooler = /\.pooler\.supabase\.com$/.test(host);
  const direct = /^db\.[a-z0-9]+\.supabase\.co$/.test(host);
  if (host && !pooler && !direct) out.push("host does not end in pooler.supabase.com or supabase.co (may be a typo, or the wrong host copied)");
  if (direct) out.push("the direct host db.<ref>.supabase.co is IPv6-only, and GitHub's runners have no IPv6: use the session pooler (Connect → Session pooler)");
  if (!u.port) out.push("no port (the session pooler is 5432)");
  else if (u.port !== "5432" && u.port !== "6543") out.push("port is not 5432 or 6543");
  else if (pooler && u.port === "6543") out.push("port 6543 is the transaction pooler, which may refuse pg_dump's snapshot: use the session pooler on 5432");
  if (pooler && u.username && !/^[^.]+\.[a-z0-9]+$/i.test(decodeURIComponentSafe(u.username))) {
    out.push("pooler host but the user lacks the .<project-ref> suffix (pooler users look like postgres.<ref>)");
  }
  return out;
}

/** @param {string} s */
const decodeURIComponentSafe = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

/**
 * The lines a connection failure prints under its error code: the shape
 * problems, or, with none, where else to look. Never the string itself.
 * @param {string} url
 */
export function shapeAdvice(url) {
  const p = shapeProblems(url);
  if (!p.length) return ["  the string's shape looks right; check the password and that the project is not paused"];
  return ["  what is wrong with the connection string's shape (its value is never printed):", ...p.map((x) => `    - ${x}`)];
}

/**
 * db/SHIPPED.sha256 → Map of migration file name (no `db/`) → sha256.
 * @param {string} text
 */
export function parseShipped(text) {
  /** @type {Map<string, string>} */
  const m = new Map();
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const [hash, file] = t.split(/\s+/);
    if (!/^[0-9a-f]{64}$/.test(hash ?? "") || !file) throw new Error(`SHIPPED.sha256: unreadable line "${t}"`);
    m.set(file.replace(/^db\//, ""), hash);
  }
  return m;
}

/**
 * Differences between two ledgers (name → sha256), in words. `a` and `b` name
 * the two sides in each line. Empty when they are the same.
 * @param {Map<string,string>} a @param {Map<string,string>} b
 * @param {string} aName @param {string} bName
 */
export function compareLedgers(a, b, aName, bName) {
  /** @type {string[]} */
  const out = [];
  for (const [name, hash] of a) {
    const other = b.get(name);
    if (other == null) out.push(`${name}: in ${aName}, not in ${bName}`);
    else if (other !== hash) out.push(`${name}: hash differs (${aName} ${hash.slice(0, 12)}…, ${bName} ${other.slice(0, 12)}…)`);
  }
  for (const name of b.keys()) if (!a.has(name)) out.push(`${name}: in ${bName}, not in ${aName}`);
  return out.sort();
}

/**
 * Row counts at dump time against row counts now, in words. A table on one
 * side only is a difference too. Empty when every table matches.
 * @param {Record<string, number>} expected @param {Record<string, number>} actual
 */
export function compareCounts(expected, actual) {
  /** @type {string[]} */
  const out = [];
  for (const [t, n] of Object.entries(expected)) {
    if (!(t in actual)) out.push(`${t}: ${n} row(s) at dump time, table missing from the restored copy`);
    else if (actual[t] !== n) out.push(`${t}: ${n} row(s) at dump time, ${actual[t]} in the restored copy`);
  }
  for (const t of Object.keys(actual)) if (!(t in expected)) out.push(`${t}: not in the counts file, ${actual[t]} row(s) in the restored copy`);
  return out.sort();
}

/**
 * Every role a dump's schema script grants to, revokes from, or sets default
 * privileges for — the roles that must exist before the dump's ACLs restore.
 * pg_restore runs each object's GRANTs as one command, so one missing role
 * (Supabase's `anon`, say) would also lose that object's grant to scrbrd_app.
 * PUBLIC is not a role.
 * @param {string} script  `pg_restore --schema-only -f -` output
 */
export function rolesInAcl(script) {
  /** @type {Set<string>} */
  const roles = new Set();
  const name = /"((?:[^"]|"")+)"|([A-Za-z_][A-Za-z0-9_$]*)/g;
  const take = (/** @type {string} */ list) => {
    for (const m of list.matchAll(name)) {
      const r = m[1] != null ? m[1].replace(/""/g, '"') : m[2];
      if (r.toUpperCase() !== "PUBLIC" && !/^(GROUP|WITH|GRANTED|BY|CASCADE|RESTRICT|OPTION|CURRENT_USER|SESSION_USER|CURRENT_ROLE)$/i.test(r)) roles.add(r);
    }
  };
  for (const raw of script.split("\n")) {
    const line = raw.trim();
    if (!/^(GRANT|REVOKE|ALTER DEFAULT PRIVILEGES)\b/i.test(line)) continue;
    const forRole = line.match(/^ALTER DEFAULT PRIVILEGES FOR (?:ROLE|USER) (.+?) (?:IN SCHEMA|GRANT|REVOKE)\b/i);
    if (forRole) take(forRole[1]);
    const to = line.match(/\b(?:TO|FROM) (.+?)(?: WITH .*| GRANTED BY .*| CASCADE| RESTRICT)?;$/i);
    if (to) take(to[1]);
  }
  return [...roles].sort();
}

/**
 * A dump's table of contents (`pg_restore --list`) with the CREATE SCHEMA
 * public entry commented out. A dump of a database whose public schema was
 * dropped and made again (the migrator's --reset) carries that entry; one of a
 * stock public schema (Supabase's) does not. The target always has its own
 * public, so the entry could only fail. The schema's ACL and COMMENT stay.
 * @param {string} toc
 */
export function withoutPublicSchema(toc) {
  return toc.split("\n").map((l) => (/^\d+; \d+ \d+ SCHEMA - public /.test(l) ? `;${l}` : l)).join("\n");
}

/**
 * A counts file, checked for shape. Throws on anything else.
 * @param {string} text
 * @returns {{version: 1, takenAt: string, serverVersion: string, ledger: Record<string,string>, tables: Record<string,number>, dump?: {file: string, sha256: string, bytes: number}}}
 */
export function parseCounts(text) {
  const c = JSON.parse(text);
  if (c?.version !== 1) throw new Error("counts file: not version 1");
  if (typeof c.ledger !== "object" || c.ledger == null) throw new Error("counts file: no ledger");
  if (typeof c.tables !== "object" || c.tables == null || !Object.keys(c.tables).length) throw new Error("counts file: no tables");
  for (const [t, n] of Object.entries(c.tables)) if (!Number.isInteger(n) || n < 0) throw new Error(`counts file: ${t} has no whole count`);
  return c;
}

/** "16.13 (Ubuntu …)" or "pg_dump (PostgreSQL) 17.2" → 16 / 17. @param {string} s */
export const majorOf = (s) => Number((s.match(/(\d+)(?:\.\d+)?/) ?? [])[1] ?? NaN);

// ── The database side ─────────────────────────────────────────────

/** @param {string[]} argv */
function parseArgs(argv) {
  const [mode, ...rest] = argv;
  /** @type {Record<string, string>} */
  const opts = {};
  for (let i = 0; i < rest.length; i++) {
    const k = rest[i];
    if (!k.startsWith("--")) usage(`unexpected argument "${k}"`);
    const v = rest[i + 1];
    if (v == null || v.startsWith("--")) usage(`${k} needs a value`);
    opts[k.slice(2)] = v; i++;
  }
  return { mode, opts };
}

/** @param {string} [why] @returns {never} */
function usage(why) {
  if (why) console.error(`✗ ${why}`);
  console.error(`usage:
  node tools/backup-verify.mjs dump    --out FILE.dump --counts FILE.counts.json   (read only)
  node tools/backup-verify.mjs counts  --out FILE.counts.json                       (read only)
  node tools/backup-verify.mjs restore --from FILE.dump                             (local target only)
  node tools/backup-verify.mjs verify  --counts FILE.counts.json [--dump FILE.dump] (read only)`);
  process.exit(2);
}

/** @param {string} file */
const sha256File = (file) => new Promise((resolve, reject) => {
  const h = createHash("sha256");
  createReadStream(file).on("data", (d) => h.update(d)).on("end", () => resolve(h.digest("hex"))).on("error", reject);
});

/** Set once the shape problems have been printed before connecting. */
let shapeShown = false;

/** libpq's half of the same rule (pg_dump): encrypted, and the certificate checked. @param {string} url */
const childTls = (url) => (isLocalUrl(url) ? {} : { PGSSLMODE: "verify-full", PGSSLROOTCERT: SUPABASE_CA });

/** What a refused sign-in means, in words the owner can act on. @param {string | undefined} code */
const CONNECT_WORDS = (code) => (code === "28P01" ? "the password was refused"
  : code === "XX000" || code === "ENOTFOUND" ? "not this project's pooler"
    : /CERT|SSL|TLS/.test(code ?? "") ? "the certificate was not Supabase's" : "no connection");

/**
 * The first of production's two pooler names that lets the owner in.
 * @param {string[]} urls
 */
async function connectSource(urls) {
  if (urls.length === 1) return { url: urls[0], client: await connect(urls[0]) };
  const { default: pg } = await import("pg");
  const why = [];
  for (const [i, url] of urls.entries()) {
    const client = new pg.Client({ connectionString: url, application_name: "scrbrd-backup-verify", connectionTimeoutMillis: 20_000,
      ssl: { ca: readFileSync(SUPABASE_CA, "utf8"), rejectUnauthorized: true } });
    try { await client.connect(); console.log("✓ connected to production, encrypted, the certificate checked"); return { url, client }; }
    catch (e) {
      const code = /** @type {{code?: string}} */ (e).code;
      why.push(`  address ${i + 1} of ${urls.length}: ${CONNECT_WORDS(code)} (${code ?? "no code"})`);
      await client.end().catch(() => {});
    }
  }
  console.error("✗ could not connect to production");
  for (const l of why) console.error(l);
  console.error("  The password is the DATABASE password (Supabase → Project Settings → Database), never the scrbrd_app one.");
  process.exit(1);
}

/** @param {string} url */
async function connect(url) {
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: url, application_name: "scrbrd-backup-verify",
    ...(isLocalUrl(url) ? {} : { ssl: { ca: readFileSync(SUPABASE_CA, "utf8"), rejectUnauthorized: true } }) });
  try { await client.connect(); }
  catch (e) {
    // The driver's message can carry the host; say only what kind of failure it was.
    const err = /** @type {{code?: string}} */ (e);
    console.error(`✗ could not connect to ${describeUrl(url)} (${err.code ?? "connection failed"})`);
    if (shapeShown) console.error("  (the connection string's shape problems are listed above)");
    else for (const l of shapeAdvice(url)) console.error(l);
    process.exit(1);
  }
  return client;
}

/**
 * The ledger and every table's exact row count, inside the caller's transaction.
 * @param {import("pg").Client} client
 */
async function snapshotFacts(client) {
  const { rows: [{ v }] } = await client.query("SELECT current_setting('server_version') AS v");
  const { rows: tables } = await client.query(`
    SELECT c.relname AS name FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
     ORDER BY c.relname`);
  /** @type {Record<string, number>} */
  const counts = {};
  for (const { name } of tables) {
    const { rows: [{ n }] } = await client.query(`SELECT count(*)::bigint AS n FROM public."${String(name).replace(/"/g, '""')}"`);
    counts[name] = Number(n);
  }
  /** @type {Record<string, string>} */
  const ledger = {};
  if ("schema_migration" in counts) {
    const { rows } = await client.query("SELECT name, sha256 FROM public.schema_migration ORDER BY name");
    for (const r of rows) ledger[r.name] = r.sha256;
  }
  return { serverVersion: String(v), tables: counts, ledger };
}

/** @param {import("pg").Client} client */
async function beginReadOnly(client) {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  // A managed host may set either; a count over a big table, or the pause
  // while pg_dump picks up the snapshot, must not be cut off half-way.
  await client.query("SET LOCAL statement_timeout = 0");
  await client.query("SET LOCAL idle_in_transaction_session_timeout = 0");
}

/** @param {{out?: string, counts?: string}} opts @param {boolean} withDump */
async function takeCounts(opts, withDump) {
  const urls = sourceUrls(process.env);
  const countsPath = withDump ? opts.counts : opts.out;
  if (!countsPath) usage(withDump ? "dump needs --counts FILE" : "counts needs --out FILE");
  if (withDump && !opts.out) usage("dump needs --out FILE");
  for (const p of [countsPath, withDump ? opts.out : null]) {
    if (p && existsSync(p)) { console.error(`✗ ${p} already exists; refusing to overwrite a backup`); process.exit(2); }
  }

  // Every file this writes is the owner's alone from the moment it exists:
  // pg_dump inherits the mask, so the dump is never readable by anybody else,
  // not even while it is being written (the chmod below is the belt).
  process.umask(0o077);
  // The drill reads production through a pasted secret: say what is wrong with
  // its shape before trying it, so a DNS or password failure has its cause.
  if (urls.length === 1 && !isLocalUrl(urls[0])) {
    const problems = shapeProblems(urls[0]);
    if (problems.length) {
      console.error("! before connecting:");
      for (const l of shapeAdvice(urls[0])) console.error(l);
      shapeShown = true;
    }
  }
  const { url, client } = await connectSource(urls);
  try {
    await beginReadOnly(client);
    const facts = await snapshotFacts(client);
    let dump;
    if (withDump && opts.out) {
      const tool = spawnSync("pg_dump", ["--version"], { encoding: "utf8" });
      if (tool.status !== 0) { console.error("✗ pg_dump is not installed (RUNNING.md: postgresql-client)"); process.exit(1); }
      if (majorOf(tool.stdout.replace(/^\D+/, "")) < majorOf(facts.serverVersion)) {
        console.error(`✗ pg_dump is ${tool.stdout.trim()}, older than the server (${majorOf(facts.serverVersion)}). Install a pg_dump of that major version or newer.`);
        process.exit(1);
      }
      const { rows: [{ snap }] } = await client.query("SELECT pg_export_snapshot() AS snap");
      console.log(`Dumping ${describeUrl(url)} (schema public, custom format) in snapshot ${snap}…`);
      // The password goes in the child's environment, never its arguments.
      const conn = childConnection(url);
      const r = spawnSync("pg_dump", ["--format=custom", "--schema=public", `--snapshot=${snap}`,
        "--no-password", "--file", opts.out, "--dbname", conn.dbname],
        { encoding: "utf8", stdio: ["ignore", "inherit", "pipe"], env: { ...process.env, ...childTls(url), ...conn.env } });
      if (r.status !== 0) {
        console.error(`✗ pg_dump failed (exit ${r.status})`);
        console.error(safeStderr(r.stderr));
        // pg_dump parses the string itself (libpq), so a shape Node accepted
        // can still fail there: an unencoded @, say, splits differently.
        if (/connection to server|could not translate host|password authentication|invalid (URI|connection)/i.test(r.stderr ?? "")) {
          for (const l of shapeAdvice(url)) console.error(l);
        }
        process.exit(1);
      }
      chmodSync(opts.out, 0o600);
      dump = { file: basename(opts.out), sha256: String(await sha256File(opts.out)), bytes: statSync(opts.out).size };
    }
    await client.query("COMMIT");
    const doc = { version: 1, takenAt: new Date().toISOString(), serverVersion: facts.serverVersion,
      ledger: facts.ledger, tables: facts.tables, ...(dump ? { dump } : {}) };
    writeFileSync(/** @type {string} */ (countsPath), JSON.stringify(doc, null, 2) + "\n", { mode: 0o600 });
    const rows = Object.values(facts.tables).reduce((a, n) => a + n, 0);
    console.log(`✓ ${Object.keys(facts.tables).length} tables, ${rows} rows, ${Object.keys(facts.ledger).length} migrations in the ledger → ${countsPath}`);
    if (dump) console.log(`✓ ${dump.file}: ${dump.bytes} bytes, sha256 ${dump.sha256}`);
  } finally {
    await client.end();
  }
}

/** @param {{from?: string}} opts */
async function restore(opts) {
  const url = ownerUrl();
  if (!opts.from) usage("restore needs --from FILE.dump");
  if (!isLocalUrl(url)) {
    console.error(`✗ refusing to restore into ${describeUrl(url)}: restore writes, and this tool writes only to a database on this machine.\n` +
      `  The drill restores into a fresh local database (docs/pilot/BACKUP_RESTORE.md). A restore into production is not this command.`);
    process.exit(2);
  }
  if (!existsSync(opts.from)) { console.error(`✗ ${opts.from} does not exist`); process.exit(2); }

  const client = await connect(url);
  try {
    const { rows: [{ n }] } = await client.query(`
      SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
       WHERE ns.nspname = 'public' AND c.relkind IN ('r','p','v','m')
         AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')`);
    if (n > 0) {
      console.error(`✗ refusing to restore into ${describeUrl(url)}: it already has ${n} table(s) or view(s) in public. Restore into a new, empty database.`);
      process.exit(2);
    }

    // The schema alone (no rows) is enough to know which roles the grants name.
    const list = spawnSync("pg_restore", ["--schema-only", "--file", "-", opts.from], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    if (list.status !== 0) { console.error(`✗ pg_restore could not read ${basename(opts.from)}\n${safeStderr(list.stderr)}`); process.exit(1); }
    const { rows: have } = await client.query("SELECT rolname FROM pg_roles");
    const existing = new Set(have.map((r) => r.rolname));
    for (const role of rolesInAcl(list.stdout).filter((r) => !existing.has(r))) {
      // NOLOGIN: a name for the grants to attach to, never an account anyone signs in with.
      await client.query(`CREATE ROLE "${role.replace(/"/g, '""')}" NOLOGIN`);
      console.log(`  + role ${role} (NOLOGIN, so the dump's grants restore whole)`);
    }
    // A schema-only dump of public leaves extensions out; the schema needs pgcrypto.
    await client.query("CREATE EXTENSION IF NOT EXISTS pgcrypto");
  } finally {
    await client.end();
  }

  const toc = spawnSync("pg_restore", ["--list", opts.from], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (toc.status !== 0) { console.error(`✗ pg_restore could not list ${basename(opts.from)}\n${safeStderr(toc.stderr)}`); process.exit(1); }
  const dir = mkdtempSync(join(tmpdir(), "scrbrd-restore-"));
  const listFile = join(dir, "toc.list");
  writeFileSync(listFile, withoutPublicSchema(toc.stdout), { mode: 0o600 });

  console.log(`Restoring ${basename(opts.from)} into ${describeUrl(url)}…`);
  const conn = childConnection(url);
  const r = spawnSync("pg_restore", ["--no-owner", "--exit-on-error", "--single-transaction", "--no-password",
    "--use-list", listFile, "--dbname", conn.dbname, opts.from],
    { encoding: "utf8", stdio: ["ignore", "inherit", "pipe"], env: { ...process.env, ...conn.env } });
  rmSync(dir, { recursive: true, force: true });
  if (r.status !== 0) { console.error(`✗ pg_restore failed (exit ${r.status}); nothing was restored (one transaction)\n${safeStderr(r.stderr)}`); process.exit(1); }
  console.log("✓ restored");
}

/** @param {{counts?: string, dump?: string}} opts */
async function verify(opts) {
  const url = ownerUrl();
  if (!opts.counts) usage("verify needs --counts FILE.counts.json");
  const expected = parseCounts(readFileSync(opts.counts, "utf8"));
  const shipped = parseShipped(readFileSync(join(ROOT, "db", "SHIPPED.sha256"), "utf8"));

  const client = await connect(url);
  let facts;
  try {
    await beginReadOnly(client);
    facts = await snapshotFacts(client);
    await client.query("COMMIT");
  } finally {
    await client.end();
  }

  let fails = 0;
  /** @param {string} label @param {string[]} problems */
  const report = (label, problems) => {
    console.log(`${problems.length ? "✗" : "✓"} ${label}`);
    for (const p of problems.slice(0, 40)) console.log(`    ${p}`);
    if (problems.length > 40) console.log(`    … and ${problems.length - 40} more`);
    if (problems.length) fails++;
  };

  console.log(`Verifying ${describeUrl(url)} against ${basename(opts.counts)} (taken ${expected.takenAt})\n`);
  const ledgerNow = new Map(Object.entries(facts.ledger));
  report(`ledger matches db/SHIPPED.sha256 (${ledgerNow.size} in the ledger, ${shipped.size} shipped)`,
    compareLedgers(ledgerNow, shipped, "the restored ledger", "SHIPPED.sha256"));
  report("ledger matches the ledger at dump time",
    compareLedgers(ledgerNow, new Map(Object.entries(expected.ledger)), "the restored ledger", "the counts file"));
  const rows = Object.values(facts.tables).reduce((a, n) => a + n, 0);
  report(`row counts match the dump-time counts (${Object.keys(facts.tables).length} tables, ${rows} rows)`,
    compareCounts(expected.tables, facts.tables));
  if (opts.dump) {
    const sum = String(await sha256File(opts.dump));
    report("the dump file is the one the counts were taken with",
      !expected.dump ? ["the counts file records no dump (it was written by `counts`, not `dump`)"]
        : sum === expected.dump.sha256 ? [] : [`sha256 ${sum.slice(0, 12)}…, recorded ${expected.dump.sha256.slice(0, 12)}…`]);
    // The rules that guard the rows, not only the rows: a copy whose policies
    // or grants went missing would pass every count.
    const conn = childConnection(url);
    const big = { encoding: /** @type {const} */ ("utf8"), maxBuffer: 256 * 1024 * 1024 };
    const a = spawnSync("pg_restore", ["--schema-only", "--no-owner", "--file", "-", opts.dump], big);
    const b = spawnSync("pg_dump", ["--schema-only", "--no-owner", "--schema=public", "--no-password", "--dbname", conn.dbname],
      { ...big, env: { ...process.env, ...childTls(url), ...conn.env } });
    if (a.status !== 0 || b.status !== 0) report("the schema of the dump and of the copy could be read", ["pg_restore or pg_dump failed"]);
    else {
      const want = schemaObjects(a.stdout), got = schemaObjects(b.stdout);
      const n = (/** @type {string} */ t) => [...want.keys()].filter((k) => k.includes(`; Type: ${t}`)).length;
      report(`the schema matches the dump's (${want.size} objects: ${n("TABLE")} tables, ${n("POLICY")} policies, ${n("FUNCTION")} functions, ${n("TRIGGER")} triggers, ${n("ACL")} grants)`,
        want.size ? compareSchemas(want, got) : ["the dump's schema could not be split into objects"]);
    }
  }
  if (majorOf(facts.serverVersion) !== majorOf(expected.serverVersion)) {
    console.log(`! the source was Postgres ${majorOf(expected.serverVersion)}, this copy is ${majorOf(facts.serverVersion)} (fine for a drill; a production restore should match)`);
  }

  console.log(`\n${fails ? "BACKUP VERIFY FAILED" : "BACKUP VERIFIED"}: ${fails} check(s) failed`);
  process.exit(fails ? 1 : 0);
}

async function main() {
  const { mode, opts } = parseArgs(process.argv.slice(2));
  if (mode === "dump") return takeCounts(opts, true);
  if (mode === "counts") return takeCounts(opts, false);
  if (mode === "restore") return restore(opts);
  if (mode === "verify") return verify(opts);
  usage(mode ? `unknown mode "${mode}"` : undefined);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    // Never echo an error object whole: a driver error can quote the connection.
    console.error(`✗ ${String(e?.message ?? e).replace(/postgres(ql)?:\/\/\S+/g, "postgres://***")}`);
    process.exit(1);
  });
}
