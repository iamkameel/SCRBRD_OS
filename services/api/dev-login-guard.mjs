/**
 * Dev login never against production's database (17 Dec 2026).
 *
 * POST /api/auth/dev-login mints a token for any address with no code. It is
 * off unless NODE_ENV is not "production" and ALLOW_DEV_LOGIN=1, and those two
 * are settings: a demonstration sets them on purpose (DEPLOYING.md, "A
 * demonstration is not a pilot"), and nothing stopped the same two lines
 * reaching a server pointed at production's database. So the setting alone is
 * never enough: the server also reads where DATABASE_URL points, and refuses
 * to start with dev login on unless that is
 *
 *   - this machine's own Postgres (by host name alone: localhost, 127.0.0.1,
 *     ::1, the compose service `db`, or a unix socket), where every walk runs; or
 *   - the demonstration's Supabase project (DEMO_REF).
 *
 * Anything else is refused, and production's project (PRODUCTION_REF) is
 * refused by name before that, wherever in the string it appears. A Supabase
 * string names its project in the user part on the pooler
 * (`scrbrd_app.<ref>@aws-1-<region>.pooler.supabase.com`) and in the host on a
 * direct connection (`db.<ref>.supabase.co`); both are read. pg also takes
 * the host from a `host` query parameter, over the one before the path, so a
 * `host` parameter naming anything but this machine is refused outright.
 *
 * Not the data: production holds the same fixture owner id the seed writes,
 * so no row tells the two apart. And not the database's name: Supabase calls
 * every project's `postgres`.
 */

/** Production's Supabase project reference. */
export const PRODUCTION_REF = "rcbxzwkrcligsejzvkwy";
/** The demonstration's, where dev login is on by design. */
export const DEMO_REF = "sceepqxayadmbyagepyj";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "db"]);
/** A host name, or a unix socket's directory, that is this machine. */
const isLocalHost = (/** @type {string} */ h) => LOCAL_HOSTS.has(h.toLowerCase()) || h.startsWith("/");

/**
 * Is dev login asked for by these settings?
 * @param {Record<string, string | undefined>} env
 */
export const devLoginAsked = (env) => env.NODE_ENV !== "production" && env.ALLOW_DEV_LOGIN === "1";

/**
 * Where a connection string points: its host, and the Supabase project it
 * names (the pooler user's suffix, or the direct host's label), or null.
 * @param {string} url
 * @returns {{ host: string, hostParams: string[], ref: string | null } | null}  null when it cannot be read
 */
export function whereUrlPoints(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.toLowerCase();
  let user = u.username;
  try { user = decodeURIComponent(user); } catch { /* keep it as written */ }
  const fromUser = /^[^.]+\.([a-z0-9]+)$/i.exec(user)?.[1]?.toLowerCase() ?? null;
  const fromHost = /^db\.([a-z0-9]+)\.supabase\.co$/.exec(host)?.[1] ?? null;
  return { host, hostParams: u.searchParams.getAll("host"), ref: fromHost ?? fromUser };
}

/**
 * Why the server must not start with dev login on, or null when it may.
 * @param {string} databaseUrl  the connection string the server will use
 * @param {Record<string, string | undefined>} env
 * @returns {string | null}
 */
export function devLoginRefusal(databaseUrl, env) {
  if (!devLoginAsked(env)) return null;
  const refuse = (/** @type {string} */ why) =>
    `\nRefusing to start: ALLOW_DEV_LOGIN=1, and ${why}.\n`
    + "  Dev login mints a token for any address with no code. It runs on this\n"
    + "  machine's own database or the demonstration's, never production's.\n"
    + "  Remove ALLOW_DEV_LOGIN, or point DATABASE_URL at the demonstration\n"
    + "  (DEPLOYING.md, \"A demonstration is not a pilot\").\n";
  const url = String(databaseUrl ?? "");
  if (url.toLowerCase().includes(PRODUCTION_REF)) return refuse("DATABASE_URL names production's project");
  const at = whereUrlPoints(url);
  if (!at) return refuse("DATABASE_URL cannot be read");
  if (at.ref === PRODUCTION_REF) return refuse("DATABASE_URL names production's project");
  if (at.hostParams.some((h) => !isLocalHost(h))) return refuse("DATABASE_URL's host parameter is not this machine");
  if ((at.host === "" || isLocalHost(at.host)) && !at.ref) return null;
  if (at.ref === DEMO_REF) return null;
  return refuse(`DATABASE_URL points at ${at.ref ? "a project" : "a host"} that is neither this machine nor the demonstration`);
}
