/**
 * What the ground staff said of the grounds of today and tomorrow (db/221): the server's one sentence per fixture,
 * read once for every card on the page that asks, and again every minute while one is on the screen. The sentence is
 * the server's, word for word, so a parent, a visiting coach, an umpire and the director read the same thing. The one
 * thing decided here is the passing of the time he gave: a page left open says the silence at 07:30, not a minute on.
 */
import { useSyncExternalStore } from "react";
import { signedIn } from "./api.js";
import { profile } from "./session.js";
import { readOnce } from "./live.js";
import { saClock, saDate } from "./saTime.js";

/** @typedef {{matchId: string, groundId: string, day: string, wordId: string | null, word: "ready" | "not_yet" | "cant" | "off" | null, sentence: string,
 *   saidAt: string | null, nextAt: string | null, lapsed: boolean, reason: string | null, saidBy: string | null, stoodAt: string | null, stoodBy: string | null,
 *   decide: boolean, closureId: string | null}} GroundWord */

export const SILENCE = "No word yet from the ground.";
const EVERY_MS = 60000;

/** The sentence at `now`. @param {GroundWord} w @param {number} now */
export function wordAt(w, now) {
  if (w.word !== "not_yet" || !w.nextAt || w.lapsed || Date.parse(w.nextAt) > now) return w;
  const due = saClock(w.nextAt) + (saDate(w.nextAt) === saDate(w.saidAt ?? w.nextAt) ? "" : ` on ${new Date(w.nextAt).toLocaleDateString("en-GB", { weekday: "short", timeZone: "Africa/Johannesburg" })}`);
  return { ...w, lapsed: true, sentence: `${SILENCE} It was due at ${due}.` };
}

/** Does a fixture card have a ground to speak of: today's or tomorrow's. @param {any} match @param {number} now */
export function hasWord(match, now) {
  const day = match?.startsAt ? saDate(match.startsAt) : null;
  return !!day && (day === saDate(now) || day === saDate(now + 86400000)) && match.status !== "live";
}

/** The four times he is offered: in an hour, and 06:00, 07:30 and noon on the day of the match; none that has passed.
 * @param {number} now @param {string} day */
export function lookAgain(now, day) {
  const end = Date.parse(`${day}T00:00:00+02:00`) + 86400000;
  return [{ word: "In 1 hour", at: now + 3600000, key: "hour" }, ...["06:00", "07:30", "12:00"].map((hm) => ({ word: hm === "12:00" ? "Noon" : hm, at: Date.parse(`${day}T${hm}:00+02:00`), key: hm.replace(":", "") }))]
    .filter((t) => t.at > now && t.at <= end);
}

/** Those the decider must see, the undecided "can't" first. Ready and off are nobody's work. @param {GroundWord[]} rows @param {number} now */
export function toDecide(rows, now) {
  const rank = (/** @type {GroundWord} */ w) => (w.word === "cant" && !w.stoodAt ? 0 : w.lapsed ? 1 : w.word === "cant" ? 2 : 3);
  return rows.map((w) => wordAt(w, now)).filter((w) => w.decide && (w.word === "cant" || w.word === "not_yet")).sort((a, b) => rank(a) - rank(b));
}

// ── The one read ──────────────────────────────────────────────────
/** @type {{who: string | null, rows: GroundWord[], at: number}} */
let held = { who: null, rows: [], at: 0 };
const listeners = new Set();
let timer = /** @type {any} */ (null);
let running = /** @type {Promise<void> | null} */ (null);

const who = () => (signedIn() ? profile()?.user?.id ?? null : null);

/** Read again now: after he says a word, or the school decides. */
export function refreshGroundWords() {
  running ??= (async () => {
    const me = who();
    if (!me) return;
    const r = await readOnce("ground_words", "", { fresh: true });
    // A read that failed leaves what was said standing, with its own time on it.
    if (who() !== me || (r.error && held.who === me)) return;
    held = { who: me, rows: r.error ? [] : /** @type {any[]} */ (r.rows), at: Date.now() };
    for (const f of [...listeners]) f();
  })().finally(() => { running = null; });
  return running;
}
function subscribe(/** @type {() => void} */ f) {
  listeners.add(f);
  if (held.who !== who() || Date.now() - held.at > 5000) refreshGroundWords();
  if (!timer) { timer = setInterval(refreshGroundWords, EVERY_MS); document.addEventListener("visibilitychange", woken); }
  return () => { listeners.delete(f); if (!listeners.size) { clearInterval(timer); timer = null; document.removeEventListener("visibilitychange", woken); } };
}
/** A phone taken out of a pocket reads at once: its timers slept with it. */
const woken = () => { if (!document.hidden) refreshGroundWords(); };
/** @returns {GroundWord[]} */
export const useGroundWords = () => { const h = useSyncExternalStore(subscribe, () => held); return h.who && h.who === who() ? h.rows : NONE; };
const NONE = /** @type {GroundWord[]} */ ([]);
