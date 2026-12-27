/**
 * The ground staff's own routine, read as a day (docs/design/GROUND_STAFF.md §2.4; db/247). Pure: what is to do today,
 * counted back from the next match on that strip or ground; what the log says is done; what stops it; and the one
 * question the rain asks.
 *
 * NO FIGURE HERE IS SCRBRD'S: every line is what was logged before the last matches, or what he set. A task nobody did
 * is not told of once its day has gone, and nothing here counts one. No child, no place.
 */
import { onGround, fixturesAt } from "./groundsDay.js";
import { dayAfter, daysBetween, stripName } from "./groundStrips.js";
import { stands, whenWords, workWords } from "./groundLog.js";
import { saDate } from "./saTime.js";

/**
 * @typedef {{ before: number, kind: string, part?: string, method?: string, minutes?: number, weightKg?: number, heightMm?: number, from: "log" | "set" }} Line
 * @typedef {{ id: string, groundId: string, stripId: string | null, lines: Line[], saidBy: string, saidAt: string, unsent?: boolean }} Routine
 * @typedef {{ groundId: string, stripId: string | null, matches: number, lines: Line[] }} Offer
 * @typedef {{ id: string, groundId: string, stripId: string | null, day: string, rainId: string, skip: boolean, saidBy: string, saidAt: string, unsent?: boolean }} Skip
 * @typedef {{ id: string, schoolId?: string | null, groundId: string | null, everywhere?: boolean, kind: string, machine?: string | null, note?: string | null, startsAt: string, endsAt: string | null, saidBy: string, saidAt: string, mine: boolean, endedBy?: string | null, unsent?: boolean }} Limit
 * @typedef {{ routines: Routine[], offers: Offer[], skips: Skip[], limits: Limit[] }} Said
 * @typedef {import("./groundStrips.js").Strip} Strip
 * @typedef {import("./groundLog.js").Work} Work
 * @typedef {{ key: string, ground: any, strip: Strip | null, line: Line, day: string, next: { at: string, side: string }, state: "todo" | "done" | "cant" | "skipped", entry: Work | null, limit: Limit | null, skip: Skip | null }} Task
 */

const same = (/** @type {any} */ a, /** @type {any} */ b) => a.groundId === b.groundId && (a.stripId ?? null) === (b.stripId ?? null);

/** What stops the work, in a word, its picture, and what it stops. */
export const LIMITS = Object.freeze([
  { kind: "pump_off", word: "Pump off", picture: "borehole" },
  { kind: "no_power", word: "No power", picture: "zap" },
  { kind: "water_restriction", word: "Water restriction", picture: "nowater" },
  { kind: "broken", word: "Something broken", picture: "hammer" },
]);
export const MACHINES = Object.freeze([
  { value: "roller", word: "Roller", picture: "heavy" }, { value: "mower", word: "Mower", picture: "mow" }, { value: "sprinkler", word: "Sprinkler", picture: "sprinkler" },
  { value: "covers", word: "Covers", picture: "umbrella" }, { value: "other", word: "Other", picture: "circle-help" },
]);

/** "pump off", "roller broken". @param {Pick<Limit, "kind" | "machine" | "note">} l */
export const limitWords = (l) => (l.kind === "broken" ? (l.machine === "other" ? `${l.note || "something"} broken` : `${l.machine} broken`) : LIMITS.find((x) => x.kind === l.kind)?.word.toLowerCase() ?? "stopped");

/** Does it stop this task? What he does by hand or with a tanker needs no pump; a restriction is on sprinklers. @param {Pick<Limit, "kind" | "machine">} l @param {Pick<Line, "kind" | "method">} t */
export function stopsTask(l, t) {
  if (l.kind === "broken") return ({ roller: "roll", mower: "mow", covers: "covers" })[/** @type {string} */ (l.machine)] === t.kind || (l.machine === "sprinkler" && t.kind === "water" && (t.method ?? "sprinkler") === "sprinkler");
  return t.kind === "water" && t.method !== "tanker" && !(l.kind === "water_restriction" && t.method === "by_hand");
}
/** Those standing on a ground now. @param {Limit[]} limits @param {any} ground @param {number} now */
export const standing = (limits, ground, now) => limits.filter((l) => limitOn(l, ground) && Date.parse(l.startsAt) <= now && (!l.endsAt || Date.parse(l.endsAt) > now));
/** @param {Limit} l @param {any} ground */
export const limitOn = (l, ground) => l.groundId === ground.id || (!l.groundId && (!l.schoolId || !ground.school || l.schoolId === ground.school));

/**
 * What is said, as this phone knows it: the server's, with what is kept here (or has just gone) laid over it in the
 * order it was said. A refused one changes nothing.
 * @param {Said} read @param {Record<string, any>} gone @param {Record<string, any>} kept @param {string} me @param {(groundId: string) => string | null} [schoolOf] @returns {Said}
 */
export function laidRoutine(read, gone, kept, me, schoolOf = () => null) {
  let { routines, offers, skips, limits } = read;
  const said = [...Object.entries(gone).filter(([id]) => !kept[id]).map(([id, e]) => ({ id, e, unsent: false })), ...Object.entries(kept).filter(([, e]) => !e.refused).map(([id, e]) => ({ id, e, unsent: true }))]
    .sort((a, b) => a.e.v - b.e.v);
  for (const { id, e, unsent } of said) {
    const by = { id, saidBy: me, saidAt: new Date(e.at).toISOString(), unsent };
    if (e.routine) {
      const r = { ...by, groundId: e.groundId, stripId: e.routine.stripId ?? null, lines: e.routine.lines };
      routines = [r, ...routines.filter((x) => !same(x, r))]; offers = offers.filter((x) => !same(x, r));
    } else if (e.skip) {
      const k = { ...by, groundId: e.groundId, ...e.skip, stripId: e.skip.stripId ?? null };
      skips = [k, ...skips.filter((x) => !(same(x, k) && x.day === k.day && x.rainId === k.rainId))];
    } else if (e.limit) {
      const { agoMs = 0, everywhere, ...l } = e.limit;
      if (!limits.some((x) => x.id === id)) limits = [{ ...by, ...l, groundId: everywhere ? null : e.groundId, schoolId: schoolOf(e.groundId), startsAt: new Date(e.at - agoMs).toISOString(), endsAt: l.endsAt ?? null, mine: true }, ...limits];
    } else if (e.undo) limits = limits.filter((x) => x.id !== e.undo);
    else if (e.end) limits = limits.map((x) => (x.id === e.end && (!x.endsAt || Date.parse(x.endsAt) > e.at) ? { ...x, endsAt: new Date(e.at).toISOString(), endedBy: me } : x));
  }
  return { routines, offers, skips, limits };
}

/** The next match on a strip, or on a ground, today or after it: what its routine counts back from. @param {any} ground @param {Strip | null} strip @param {any[]} matches @param {string} today */
export function nextFor(ground, strip, matches, today) {
  if (strip) return strip.nextAt ? { at: strip.nextAt, side: strip.nextSide ?? "" } : null;
  const m = fixturesAt(ground, matches).find((x) => (x.sport ?? "cricket") === "cricket" && onGround(ground, x) && /** @type {string} */ (saDate(x.startsAt)) >= today);
  return m ? { at: m.startsAt, side: m.homeTeam ?? "" } : null;
}

/** Was this task done by this entry: the same thing, on that strip or on the whole square? @param {Work} e @param {Line} t @param {string | null} stripId */
const did = (e, t, stripId) => e.kind === t.kind && ((e.stripId ?? null) === stripId || !e.stripId) && (t.kind !== "covers" || e.method === t.method) && (!t.part || !e.part || e.part === t.part);

/**
 * What his routine has for a day, ground by ground in the order given: to do, done (by the log), stopped by something,
 * or left out because he said so after the rain.
 * @param {{ grounds: any[], said: Said, stripsOf: (groundId: string) => Strip[], logOf: (groundId: string) => Work[], matches: any[], today: string, now: number }} ctx @param {string} [day] @returns {Task[]}
 */
export function tasksOn({ grounds, said, stripsOf, logOf, matches, today, now }, day = today) {
  /** @type {Task[]} */ const out = [];
  for (const ground of grounds) for (const r of said.routines.filter((x) => x.groundId === ground.id)) {
    const strip = r.stripId ? stripsOf(ground.id).find((s) => s.id === r.stripId && s.state !== "retired") ?? null : null;
    const next = r.stripId && !strip ? null : nextFor(ground, strip, matches, today);
    if (!next) continue;
    const before = daysBetween(day, /** @type {string} */ (saDate(next.at)));
    const log = logOf(ground.id).filter((e) => stands(e) && saDate(e.doneAt) === day);
    const answer = said.skips.filter((k) => same(k, r) && k.day === day).sort((a, b) => Date.parse(b.saidAt) - Date.parse(a.saidAt))[0];
    r.lines.forEach((line, i) => {
      if (line.before !== before) return;
      const at = log.findIndex((e) => did(e, line, r.stripId));
      const entry = at === -1 ? null : log.splice(at, 1)[0];
      const skip = !entry && line.kind === "water" && answer?.skip ? answer : null;
      const limit = entry || skip ? null : standing(said.limits, ground, now).find((l) => stopsTask(l, line)) ?? null;
      const state = entry ? "done" : skip ? "skipped" : limit ? "cant" : "todo", key = [ground.id, r.stripId ?? "", i].join("/");
      out.push({ entry, key, ground, strip, line, day, next, state, limit, skip });
    });
  }
  return out;
}

/** The first day after today with something on it, and what. @param {Parameters<typeof tasksOn>[0]} ctx */
export function nextTasks(ctx) {
  for (let n = 1; n <= 14; n++) { const day = dayAfter(ctx.today, n), tasks = tasksOn(ctx, day); if (tasks.length) return { day, tasks }; }
  return null;
}

/**
 * The rain he logged today or yesterday, and the first watering of today or tomorrow it might do for. One question at a
 * time, asked until he answers it; it leaves nothing out by itself.
 * @param {Parameters<typeof tasksOn>[0]} ctx @returns {{ rain: Work, task: Task } | null}
 */
export function rainAsks(ctx) {
  const eve = dayAfter(ctx.today, -1), rains = ctx.grounds.flatMap((g) => ctx.logOf(g.id).filter((e) => e.kind === "rain" && stands(e) && e.mm !== 0 && /** @type {string} */ (saDate(e.doneAt)) >= eve));
  if (!rains.length) return null;
  for (const day of [ctx.today, dayAfter(ctx.today, 1)]) for (const task of tasksOn(ctx, day)) {
    if (task.line.kind !== "water" || task.state !== "todo") continue;
    const answered = (/** @type {Work} */ e) => ctx.said.skips.some((k) => k.day === day && k.groundId === task.ground.id && (k.stripId ?? null) === (task.strip?.id ?? null) && (k.rainId === e.id || k.rainId === e.corrects));
    const rain = rains.filter((e) => e.groundId === task.ground.id)[0];
    if (rain && !answered(rain)) return { rain, task };
  }
  return null;
}

/** "Rain, 12 mm, Wed 15:00. Skip tomorrow's water on strip 3?" @param {{ rain: Work, task: Task }} ask @param {string} today @param {number} now */
export const rainWords = ({ rain, task }, today, now) => `${workWords({ kind: "rain", mm: rain.mm })}, ${whenWords(rain.doneAt, now)}. Skip ${task.day === today ? "today" : "tomorrow"}'s water${task.strip ? ` on ${stripName(task.strip).toLowerCase()}` : ""}?`;

/** The entry one tap records: the line, with his usual amount. @param {Line} line @param {Strip | null} strip */
export function entryOf({ before: _before, from: _from, ...line }, strip) {
  return { ...line, ...(strip ? { stripId: strip.id, stripKind: strip.kind, stripNumber: strip.number } : {}) };
}

/** Where a line came from, written on it: to the ground staff, or to whoever reads theirs. @param {Line} line @param {boolean} [his] */
export const fromWords = (line, his = true) => (line.from === "log" ? `From ${his ? "your" : "the"} last matches here` : his ? "You set this" : "They set this");

/** What he is offered, in words. @param {Offer} offer @param {Strip | null} strip */
export const offerWords = (offer, strip) => `This is what you did before the last ${offer.matches === 2 ? "two" : "three"} matches on ${strip ? "this strip" : "this ground"}. Use it as your routine?`;
