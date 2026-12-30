/**
 * WHAT AN ADULT HAS DONE HERE, for his own page (views/me/adult.jsx): worked out from his own assignments and the
 * rows the reads give him already. Pure; apps/web/test/my-work.test.mjs proves it. No verdict, no comparison.
 */

/** The jobs that lead a side, and so have its results and sessions. */
const LEADS = ["coach", "assistantcoach", "teammanager"];
/** The jobs done at a match, by appointment. */
export const STANDS = ["scorer", "official"];
/** Those who look after the grounds. */
export const KEEPS = ["facilities", "groundskeeper"];

/** Every side he leads now, once, with its school. @param {any[]} assignments */
export function sidesLed(assignments) {
  const seen = new Map();
  for (const a of assignments ?? []) if (LEADS.includes(a?.role) && a.school && a.team && a.team !== "*") seen.set(`${a.school}|${a.team}`, { school: a.school, schoolName: a.schoolName ?? null, team: a.team });
  return [...seen.values()].sort((a, b) => a.team.localeCompare(b.team));
}

/** The first day of any role he holds today, as SCRBRD has it; null where none says. `only`: of that one role. @param {any[]} assignments @param {string | null} [only] */
export function hereSince(assignments, only = null) {
  const days = (assignments ?? []).filter((a) => !only || a?.role === only).map((a) => String(a?.from ?? "").slice(0, 10)).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)).sort();
  return days[0] ?? null;
}

/** One paper's state, with its date: what it says is the register's, and what is owed is said plainly. @param {{ status: string, expiresOn: string | null }} c @param {(d: string) => string} day */
export function paperWords(c, day) {
  if (c.status === "revoked") return "Withdrawn. Speak to the office.";
  if (!c.expiresOn) return "On record";
  if (c.status === "expired") return `Ran out on ${day(c.expiresOn)}. Give the office a new one.`;
  if (c.status === "expiring") return `Runs out on ${day(c.expiresOn)}. Renew it now.`;
  return `Good until ${day(c.expiresOn)}`;
}

/** The sides these pupils are in, each once with its school: first teams first, then by age, oldest first. @param {any[]} players */
export function teamOrder(players) {
  const seen = new Map();
  for (const p of players ?? []) if (p?.team && p.school) seen.set(`${p.school}|${p.team}`, { school: p.school, team: p.team });
  const age = (/** @type {string} */ t) => { const u = /^U(\d+)/i.exec(t); return u ? 100 - Number(u[1]) : Number(/^(\d+)/.exec(t)?.[1] ?? 50); };
  return [...seen.values()].sort((a, b) => age(a.team) - age(b.team) || a.team.localeCompare(b.team));
}
