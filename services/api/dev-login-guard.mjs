/**
 * Dev login only on the pilot seed's database (17 Dec 2026).
 *
 * POST /api/auth/dev-login mints a token for any address with no code. It is
 * off unless NODE_ENV is not "production" and ALLOW_DEV_LOGIN=1, and those two
 * are settings: a demonstration sets them on purpose (DEPLOYING.md, "A
 * demonstration is not a pilot"), and nothing stops the same two lines
 * reaching a server pointed at production's database.
 *
 * So the server also asks the database. Production holds no seed: it is built
 * from the migrations alone and its first person comes from tools/bootstrap.mjs
 * (docs/pilot/PILOT_LOAD.md, P1). Its project reference is not in this public
 * repository and no row or setting marks it, so the check is the other way
 * round: dev login starts only where the pilot seed's fixture owner stands, at
 * the fixed id db/98_seed_pilot.sql gives it. Only the seed writes that id; an
 * account anywhere else gets a random one. Asked through
 * auth_account_for_email(), as the dev-login route itself asks, because the
 * application role reads no app_user row without an identity.
 *
 * With dev login off this asks nothing and answers null.
 */

/** The seed's fixture owner (db/98_seed_pilot.sql): its address and its fixed id. */
export const SEED_OWNER_EMAIL = "owner@example.invalid";
export const SEED_OWNER_ID = "88888888-0000-0000-0000-000000000022";

/**
 * Is dev login asked for by these settings?
 * @param {Record<string, string | undefined>} env
 */
export const devLoginAsked = (env) => env.NODE_ENV !== "production" && env.ALLOW_DEV_LOGIN === "1";

/**
 * Why the server must not start with dev login on, or null when it may.
 * @param {{ query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }> }} pool
 * @param {Record<string, string | undefined>} env
 * @returns {Promise<string | null>}
 */
export async function devLoginRefusal(pool, env) {
  if (!devLoginAsked(env)) return null;
  /** @type {string | null} */
  let id;
  try {
    const { rows } = await pool.query("select auth_account_for_email($1) as id", [SEED_OWNER_EMAIL]);
    id = rows[0]?.id ?? null;
  } catch {
    id = null;   // a lookup that fails is never read as the seed
  }
  if (id === SEED_OWNER_ID) return null;
  return "\nRefusing to start: ALLOW_DEV_LOGIN=1, and this database is not the pilot seed's.\n"
    + "  Dev login mints a token for any address with no code. It runs only on a\n"
    + "  database holding db/98_seed_pilot.sql's invented people, never on one with\n"
    + "  a real child's record. Remove ALLOW_DEV_LOGIN, or point DATABASE_URL at a\n"
    + "  seeded demonstration database (DEPLOYING.md, \"A demonstration is not a pilot\").\n";
}
