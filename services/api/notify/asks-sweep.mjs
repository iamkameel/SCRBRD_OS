/**
 * SCRBRD asks, by itself, and asks again until it is done (db/238, Kameel 26 Dec
 * 2026: "our own system should be prompting for these things").
 *
 * The database works out who is owed which question now, writes one notice each
 * and takes back those whose question is answered (asks_told()); nothing in the
 * database runs on a clock, so the API asks it at boot and every fifteen
 * minutes, in the availability reminders' shape (availability-sweep.mjs).
 *
 * MISSED LIFTS ARE WATCHED EVERY FIVE. lift_missed_told() alerts a child's
 * people once when his lift has not left, or nobody has said he arrived. It
 * waited for a caller from outside, and there was none (POST /api/lifts/watch
 * still answers one). It goes first, and whether or not it failed the rest is
 * asked.
 *
 * AND A MATCH WITH NO FIRST-AIDER NOW, every five too: first_aid_watch() (db/239)
 * tells the school and the side's coach once when somebody who is down for a
 * match under way can no longer be its first-aider, whatever the reason.
 *
 * AND A FIRST-AIDER REMINDED, every five: first_aid_remind() (db/243), the day
 * before the match and that morning, inside SCRBRD where no email can go; or
 * whoever put them on is asked to tell them. The email itself is the email
 * worker's (email-worker.mjs), and off with it.
 *
 * THE SERVER SAYS WHETHER IDENTITY NUMBERS CAN BE KEPT, each time: with no keys
 * nobody is asked for one, and the thirty days start the first time there are.
 *
 * NOT ON A DEV-LOGIN SERVER UNLESS ASKED (SCRBRD_ASKS=on), as the availability
 * reminders are not, and for their reason: the walks count notices.
 * SCRBRD_ASKS=off stops it anywhere.
 *
 * A sweep that fails is logged by its code and tried at the next turn.
 */
import { devLoginAsked } from "../dev-login-guard.mjs";

/** Lifts and first-aiders every five minutes; everything else every third turn. */
export const TURN_MS = 5 * 60 * 1000;
export const ASKS_EVERY_TURNS = 3;

/** Does this server ask? @param {Record<string, string | undefined>} env */
export function asksOn(env) {
  const said = String(env.SCRBRD_ASKS ?? "").trim().toLowerCase();
  if (said === "off") return false;
  return said === "on" || !devLoginAsked(env);
}

/**
 * Start it: once now, then every turn. Returns stop().
 * @param {{ query: (text: string, params?: any[]) => Promise<{ rows: any[] }> }} pool  the application's pool (scrbrd_app)
 * @param {{ numbersKept: boolean, log?: (msg: string) => void,
 *           setInterval?: (fn: () => unknown, ms: number) => any, clearInterval?: (timer: any) => void }} opts
 */
export function startAsksSweep(pool, opts) {
  const log = opts.log ?? ((m) => console.warn(m));
  const every = opts.setInterval ?? globalThis.setInterval;
  const stopEvery = opts.clearInterval ?? globalThis.clearInterval;
  let running = false, turn = 0;

  const ask = async (/** @type {string} */ what, /** @type {string} */ text, /** @type {any[]} */ params = []) => {
    try { return Number((await pool.query(text, params)).rows?.[0]?.n ?? 0); }
    catch (/** @type {any} */ e) { log(`${what}: the sweep failed (${e?.code || "error"}); it runs again shortly`); return null; }
  };
  const sweep = async () => {
    if (running) return null;            // one at a time: a slow database never stacks them
    running = true;
    try {
      const lifts = await ask("missed lifts", "select not_left + not_received as n from lift_missed_told()");
      const aid = await ask("first-aiders", "select first_aid_watch() as n");
      const reminded = await ask("first-aiders' reminders", "select first_aid_remind() as n");
      const asks = turn++ % ASKS_EVERY_TURNS === 0 ? await ask("asks", "select asks_told($1) as n", [opts.numbersKept]) : 0;
      // db/266: a parent who asked from home, told between 06:00 and 21:00 that there is an answer; and an asking removed after 30 days.
      const home = await ask("parents from home", "select parent_home_sweep() as n");
      return { lifts, aid, reminded, asks, home };
    } finally { running = false; }
  };

  const first = sweep();
  const timer = every(sweep, TURN_MS);
  // Never the reason the process stays up.
  if (timer && typeof timer === "object" && typeof timer.unref === "function") timer.unref();
  return { first, sweep, stop: () => stopEvery(timer) };
}
