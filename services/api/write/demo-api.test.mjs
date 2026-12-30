// "Start a demo match now" is for the demonstration copy alone: the server
// refuses it wherever dev login is off or a real account exists. The walk
// (tools/smoke-browser-demo-start.mjs) does the same against a real database.
import { demoRoutes } from "./demo-api.mjs";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ name, /** @type {unknown} */ cond, /** @type {unknown} */ extra = "") => { if (cond) pass += 1; else { fail += 1; console.error("FAIL", name, extra ?? ""); } };

/** A pool that answers the gate's questions and records every statement. */
/** @param {{ everyone?: number, real?: number, platform?: string | null, cast?: string | null }} [o] */
function fake({ everyone = 40, real = 0, platform = "p1", cast = "u2" } = {}) {
  /** @type {string[]} */
  const seen = [];
  const client = {
    async query(/** @type {string} */ sql, /** @type {any[]} */ params = []) {
      seen.push(sql);
      if (/auth_account_for_email/.test(sql)) return { rows: [{ id: params[0].startsWith("platform@") ? platform : params[0].startsWith("dos.wes@") ? cast : "u1" }] };
      if (/from app_user$/.test(sql.trim())) return { rows: [{ everyone, real }] };
      return { rows: [] };
    },
    release() {},
  };
  return { seen, pool: { connect: async () => client } };
}
const writes = (/** @type {string[]} */ seen) => seen.filter((s) => /^\s*(insert|update|delete)\b/i.test(s) || /enrol_person|fixture_publish|duty_link|sheet_captain_set/.test(s));
const refused = async (/** @type {() => unknown} */ run) => { try { await run(); return null; } catch (/** @type {any} */ e) { return e; } };

/** @type {[string, boolean, NonNullable<Parameters<typeof fake>[0]>][]} */
const CASES = [
  ["dev login off", false, {}],
  ["one account outside @example.invalid", true, { real: 1 }],
  ["no platform account", true, { platform: null }],
  ["the accounts cannot be seen", true, { everyone: 0 }],
];
for (const [why, devOn, db] of CASES) {
  for (const call of /** @type {const} */ (["read", "start"])) {
    const f = fake(db);
    const routes = demoRoutes({ pool: f.pool, devLoginOn: () => devOn });
    const e = await refused(() => routes[call]({ overs: 20 }));
    ok(`${call} refused: ${why}`, e?.status === 404, e?.message);
    ok(`${call} writes nothing: ${why}`, writes(f.seen).length === 0, writes(f.seen));
    if (!devOn) ok(`${call} with dev login off asks the database nothing`, f.seen.length === 0);
  }
}

// Asked on every press: a real account that appears after one good answer refuses the next.
{
  const state = { real: 0 };
  const f = fake();
  const inner = await f.pool.connect();
  const q = inner.query;
  inner.query = async (sql, params) => (/from app_user$/.test(sql.trim()) ? { rows: [{ everyone: 40, real: state.real }] } : q(sql, params));
  const routes = demoRoutes({ pool: f.pool, devLoginOn: () => true });
  ok("a demo copy answers", (await routes.read()).available === true);
  state.real = 1;
  ok("and refuses the moment a real account is there", (await refused(() => routes.read()))?.status === 404);
}

{
  const f = fake({ cast: null });
  ok("seed only: nothing to draw", (await refused(() => demoRoutes({ pool: f.pool, devLoginOn: () => true }).read()))?.status === 404);
}

console.log(`demo api: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
