import { api } from "./api.js";
import { profile } from "./session.js";

/**
 * "Hurt, off the field", kept on the phone until it is sent (db/226; Kameel, 24 Dec 2026), as the groundsman's word is
 * (lib/groundKept.js). A child is hurt where there is no signal: the tap is kept with the time it happened, and goes
 * when there is signal, from whatever screen he is on by then.
 *
 * In the order they were said, for one person: "off" goes before "back on" and before "a mistake", and a wait at one
 * is a wait at all. `at` is when it happened. Sent with how long ago that was, so the server works out the time from
 * its own clock and not from this phone's. The key makes a resend one record.
 *
 * No child's name is kept here: the fixture's id, his, and one word.
 *
 * What is tapped of what happened (db/239) waits in the same line, so a "back on" never overtakes the knock before it:
 * `aid` goes to the first-aid door, `undo` names the step it takes back, and `duty` marks a first-aider's own: one the
 * server refuses is put before him until he tries it again or leaves it.
 */

/** @typedef {"off" | "back_on" | "mistake" | "head" | "aid_given" | "parent_rung" | "ambulance" | "hospital" | "with_parent" | "not_off" | "not_ambulance" | "not_hospital" | "not_back_on" | "undo"} HurtWord */
/** @typedef {{ key: string, matchId: string, playerId: string, word: HurtWord, at: number, aid?: boolean, duty?: boolean, step?: string, tried?: boolean, refused?: string }} HurtEntry */

const KEY = (/** @type {string} */ who) => `scrbrd:hurt-unsent:${who}`;
/** @type {Map<string, HurtEntry[]>} */
const inHand = new Map();
/** @type {Set<() => void>} */
const listeners = new Set();

/** What this person has said and not sent, in the order he said it. @param {string} who @returns {HurtEntry[]} */
export function hurtKept(who) {
  const held = inHand.get(who);
  if (held) return held;
  /** @type {HurtEntry[]} */ let k = [];
  try { const r = JSON.parse(localStorage.getItem(KEY(who)) ?? "null"); if (Array.isArray(r)) k = r; } catch { /* no store: nothing is kept */ }
  inHand.set(who, k);
  return k;
}

/** @param {string} who @param {HurtEntry[]} next */
function put(who, next) {
  inHand.set(who, next);
  try { if (next.length) localStorage.setItem(KEY(who), JSON.stringify(next)); else localStorage.removeItem(KEY(who)); }
  catch { /* the page still has it; it is lost if the page closes */ }
  for (const f of [...listeners]) f();
}

/** Be told when what is kept changes. @param {() => void} f @returns {() => void} to stop */
export function onHurtKept(f) { listeners.add(f); return () => { listeners.delete(f); }; }

/** For the tests: forget what is in hand, as a closed page does. */
export function forgetHurtInHand() { inHand.clear(); }

const his = (/** @type {{matchId: string, playerId: string}} */ b) => (/** @type {HurtEntry} */ e) => e.matchId === b.matchId && e.playerId === b.playerId;

/**
 * Keep one. A mistake about a boy whose "off" never left this phone takes back what is kept, and nothing is sent:
 * nobody was told. One that was tried may have landed with its answer lost, so the mistake is sent after it.
 * @param {string} who @param {{matchId: string, playerId: string, word: HurtWord, aid?: boolean, duty?: boolean}} w @param {number} at
 */
export function keepHurt(who, w, at) {
  const now = hurtKept(who);
  const mine = now.filter(his(w));
  if (w.word === "mistake" && mine.some((e) => e.word === "off") && mine.every((e) => !e.tried)) { put(who, now.filter((e) => !mine.includes(e))); return; }
  put(who, [...now, { key: crypto.randomUUID(), ...w, at }]);
}

/**
 * Take back one tap. One that never left this phone is dropped, and a "hurt, off" takes with it what was tapped after
 * it: nobody was told. Anything else is asked of the server, after whatever is still waiting.
 * @param {string} who @param {{matchId: string, playerId: string, step: string, duty?: boolean}} w @param {number} at
 */
export function keepUndo(who, w, at) {
  const now = hurtKept(who);
  const it = now.find((e) => e.key === w.step);
  if (it && !it.tried) {
    const gone = it.word === "off" && !now.some((e) => his(w)(e) && e.tried) ? now.filter((e) => his(w)(e) && e.at >= it.at) : [it];
    put(who, now.filter((e) => !gone.includes(e)));
    return;
  }
  put(who, [...now, { key: crypto.randomUUID(), matchId: w.matchId, playerId: w.playerId, word: "undo", aid: true, ...(w.duty ? { duty: true } : {}), step: w.step, at }]);
}

/** Where one goes, and what with. @param {HurtEntry} e @param {number} heldMs @returns {[string, any]} */
export const sentTo = (e, heldMs) => (e.word === "undo" ? [`/api/first-aid/steps/${e.step}/take-back`, { heldMs }]
  : [`/api/matches/${e.matchId}/${e.aid ? "first-aid" : "hurt"}`, { key: e.key, playerId: e.playerId, word: e.word, heldMs }]);

/** Let one go, unsent. @param {string} who @param {string} key */
export function dropHurt(who, key) { put(who, hurtKept(who).filter((e) => e.key !== key)); }

/** Try a refused one again. @param {string} who @param {string} key */
export function unrefuseHurt(who, key) { put(who, hurtKept(who).map((e) => (e.key === key ? { ...e, refused: undefined } : e))); }

// The server's own no. Not a lapsed sign-in, a timeout or "too many".
const isNo = (/** @type {any} */ e) => e?.status >= 400 && e.status < 500 && ![401, 408, 425, 429].includes(e.status);

/** @type {Promise<number> | null} */ let running = null;
let again = false;

/** Send what is kept, one at a time and in order. @param {string} who @param {(path: string, body: any) => Promise<any>} post @returns {Promise<number>} how many went */
export function sendHurt(who, post) {
  if (running) { again = true; return running; }
  running = (async () => {
    let n = 0;
    do {
      again = false;
      for (;;) {
        const e = hurtKept(who).find((x) => !x.refused);
        if (!e) break;
        // Marked before it goes: a page that closes while it is on its way must not think it never left.
        if (!e.tried) put(who, hurtKept(who).map((x) => (x.key === e.key ? { ...x, tried: true } : x)));
        try {
          await post(...sentTo(e, Math.max(0, Date.now() - e.at)));
          dropHurt(who, e.key); n++;
        } catch (/** @type {any} */ err) {
          if (!isNo(err)) return n;     // no signal: the rest would wait as long for the same answer
          // A "no" to a question tells nobody anything: refused, there is nothing to say again.
          if (e.word.startsWith("not_")) { dropHurt(who, e.key); continue; }
          put(who, hurtKept(who).map((x) => (x.key === e.key ? { ...x, refused: err.code || `http_${err.status}` } : x)));
        }
      }
    } while (again);
    return n;
  })().finally(() => { running = null; });
  return running;
}

/** @type {ReturnType<typeof setInterval> | null} */ let timer = null;
/**
 * Send now, and go on trying until it has gone: when the phone says it has signal, and every half minute, because one
 * bar comes and goes without the phone saying so. Not tied to a screen: he puts the phone away and sees to the boy.
 */
export function sendHurtSoon() {
  const who = profile()?.user?.id;
  if (!who) return Promise.resolve(0);
  const go = () => {
    if (profile()?.user?.id !== who || !hurtKept(who).some((e) => !e.refused)) { stop(); return Promise.resolve(0); }
    return sendHurt(who, (path, body) => {
      if (profile()?.user?.id !== who) throw new Error("someone_else");
      return api(path, { method: "POST", body, kept: true });
    }).then((n) => { if (!hurtKept(who).some((e) => !e.refused)) stop(); return n; });
  };
  const stop = () => { if (timer) clearInterval(timer); timer = null; window.removeEventListener("online", onSignal); };
  if (!timer) { timer = setInterval(go, 30000); window.addEventListener("online", onSignal); }
  function onSignal() { go(); }
  return go();
}
