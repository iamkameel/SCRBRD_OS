/**
 * A ground with no signal (Kameel, 30 Dec 2026): the pad opens 30 minutes before the match, and the phone may have lost
 * its signal by then. So while somebody who may score a match has the app open within a day of it, what the pad would
 * read is kept on the phone: the fixture's own row, both sides, the toss if it is made, and the playing conditions.
 * App.jsx starts it (keepWhileOpen); the pad (engine.jsx) and the sign-in page's card (auth/HeldMatches.jsx) read it.
 *
 * WHAT IS KEPT is what the pad itself shows and saves in its log once it opens: a name, an id, a batting hand and who keeps, no
 * birth date, health or contact. Read by the pad's own reads (fixtureReads.js), so by its own permissions.
 *
 * HOW LONG. Refreshed while there is a signal. Thrown away when the match is over, moved out of the day or no longer
 * his to score, and all of it on sign-out (lib/session.js forgetPerson).
 */
import { asMatch } from "../lib/live.js";
import { api, signedIn } from "../lib/api.js";
import { profile } from "../lib/session.js";
import { dropSide, keepSide, keptIds, keptSide } from "../lib/persist.js";
import { appointmentOf, mayScore, SHOWN, startOf } from "../lib/scorerHome.js";
import { clockNow } from "../lib/serverClock.js";
import { fixtureCfg } from "../lib/padOpen.js";
import { liveFold, liveSides, readPlayers } from "./fixtureReads.js";

const HOUR = 3600e3;
/** From a day before the start to half a day after it: one still not begun by then is not this match any more. */
const BEFORE = 24 * HOUR, AFTER = 12 * HOUR;
const EVERY = 10 * 60e3, FIRST = 10e3;

/** @typedef {{who: string, m: any, row: any, sides: any, fold: any, at: number}} Kept */

/** Is this fixture one to keep, at `now`? Not once it is under way: its log is the server's, and a pad started here beside it would be a second one. @param {any} m @param {number} now */
export function keepsNow(m, now) {
  const t = startOf(m);
  return !!m?.id && m.status === "upcoming" && t != null && t - now <= BEFORE && now - t < AFTER;
}

/**
 * The fixtures to keep on this phone: his to score, within the day, those he is appointed to first and then the soonest.
 * @param {any[]} matches  lib/live.js asMatch rows  @param {any[] | null | undefined} assignments  @param {number} now
 */
export function toKeep(matches, assignments, now) {
  const mine = (/** @type {any} */ m) => (appointmentOf(m, { assignments: assignments ?? [] }) ? 0 : 1);
  return (matches ?? []).filter((m) => keepsNow(m, now) && mayScore(/** @type {any} */ (assignments ?? []), m))
    .sort((a, b) => mine(a) - mine(b) || (startOf(a) ?? 0) - (startOf(b) ?? 0)).slice(0, SHOWN);
}

/** What the pad would read of this fixture, as kept, or null. @param {string | null | undefined} id @returns {Promise<Kept | null>} */
export async function keptFor(id) {
  const k = /** @type {Kept | null} */ (id ? await keptSide(id) : null);
  const me = profile()?.user?.id;
  return k && (!me || me === k.who) && keepsNow(k.m, clockNow()) ? k : null;
}

/** The fixtures kept, the soonest first, and when each was read: never the sides, whose names are the pad's alone. @returns {Promise<{match: any, at: number}[]>} */
export async function keptMatches() {
  const all = /** @type {Kept[]} */ ((await Promise.all((await keptIds()).map(keptFor))).filter(Boolean));
  return all.sort((a, b) => (startOf(a.m) ?? 0) - (startOf(b.m) ?? 0)).map((k) => ({ match: k.m, at: k.at }));
}

/** One round: what is his to score today is read again, and what no longer is is thrown away. */
export async function keepRound() {
  const who = profile()?.user?.id;
  if (!who || !signedIn()) return;
  const { rows } = await api("/api/read/matches");
  const want = toKeep((rows ?? []).map(asMatch), profile()?.assignments, clockNow());
  const keep = new Set(want.map((m) => m.id));
  for (const id of await keptIds()) if (!keep.has(id)) await dropSide(id);
  /** @type {ReturnType<typeof readPlayers> | null} */ let players = null;
  for (const m of want) {
    // Read a moment ago (the app opened twice in ten minutes), and not moved since: it stands.
    const had = await keptFor(m.id);
    if (had && had.who === who && had.m.startsAt === m.startsAt && Math.abs(clockNow() - had.at) < EVERY - 1000) continue;
    const cfg = fixtureCfg(m);
    const [sides, fold] = await Promise.all([liveSides(cfg, players ??= readPlayers()), liveFold(cfg)]);
    // No answer for the sides: what was kept before is better than nothing in its place.
    if (!sides || (!sides.home.squad && !sides.away.squad && !fold)) continue;
    // Signed out, or somebody else signed in, while it was read: it is not kept.
    if (profile()?.user?.id !== who || !signedIn()) return;
    const row = rows.find((/** @type {any} */ r) => r.id === m.id);
    await keepSide(m.id, { who, m, sides, fold, at: clockNow(),
      row: { id: row.id, starts_at: row.starts_at, capture_profile: row.capture_profile ?? null, toss_won_by: row.toss_won_by ?? null, toss_decision: row.toss_decision ?? null, bats_first: row.bats_first ?? null } });
    if (profile()?.user?.id !== who) { await dropSide(m.id); return; }
  }
}

/** While the app is open: ten seconds in, each time the signal or the app comes back, and every ten minutes. @returns {() => void} */
export function keepWhileOpen() {
  let last = 0, busy = false;
  const go = () => {
    if (busy || document.visibilityState === "hidden" || Date.now() - last < EVERY - 1000) return;
    busy = true;
    keepRound().then(() => { last = Date.now(); }).catch(() => { /* no signal: the next time there is one */ }).finally(() => { busy = false; });
  };
  const back = () => { last = 0; go(); };
  // The page he opened comes first: this waits until it has what it asked for.
  const first = setTimeout(go, FIRST);
  const t = setInterval(go, EVERY);
  window.addEventListener("online", back); document.addEventListener("visibilitychange", go);
  return () => { clearTimeout(first); clearInterval(t); window.removeEventListener("online", back); document.removeEventListener("visibilitychange", go); };
}
