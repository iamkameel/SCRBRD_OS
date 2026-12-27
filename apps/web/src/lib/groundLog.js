/**
 * The ground staff's log, in words (docs/design/GROUND_STAFF.md §2.2, §2.5; db/231). Pure: the eight things he taps,
 * what one tap records from his last answer, an entry said in words, what is still on the phone laid over what the
 * server has, yesterday's to do again, and the match-day list ticked from what he logged.
 *
 * Nothing here is about a child, says where he was, or counts what was not done: a line nobody answered is only blank.
 */
import { saClock, saDate } from "./saTime.js";
import { dayWords } from "./league.js";

/**
 * @typedef {{ id: string, groundId: string, kind: string, part?: string | null, method?: string | null, minutes?: number | null, mm?: number | null,
 *   weightKg?: number | null, heightMm?: number | null, wet?: boolean | null, answer?: string | null, note?: string | null, keepOffUntil?: string | null,
 *   rainFrom?: string | null, rainTo?: string | null, doneAt: string, saidAt: string, doneBy: string, enteredBy?: string | null, mine: boolean, own: boolean,
 *   stripId?: string | null, stripKind?: string | null, stripNumber?: number | null, corrects?: string | null, correctedBy?: string | null, undoneAt?: string | null, unsent?: boolean, refused?: string, undoRefused?: { id: string, code: string } }} Work
 */

const o = (/** @type {string} */ value, /** @type {string} */ word, /** @type {string} */ picture) => ({ value, word, picture });

/** The eight, in the order they stand on the screen, with the choices each one offers. */
export const KINDS = Object.freeze([
  { kind: "water", word: "Water", picture: "droplet", method: { label: "How", options: [o("by_hand", "By hand", "hand"), o("sprinkler", "Sprinkler", "sprinkler"), o("borehole", "Borehole", "borehole"), o("tanker", "Tanker", "van")] }, minutes: true },
  { kind: "roll", word: "Roll", picture: "heavy", method: { label: "Roller", options: [o("light", "Light", "light"), o("heavy", "Heavy", "heavy")] }, minutes: true, weight: true },
  { kind: "mow", word: "Mow", picture: "mow", part: { label: "What", options: [o("pitch", "Pitch", "strip"), o("outfield", "Outfield", "ground")] }, height: true },
  { kind: "covers", word: "Covers", picture: "umbrella", method: { label: "Covers are", options: [o("on", "On", "umbrella"), o("off", "Off", "sun")] },
    part: { label: "Which", options: [o("pitch", "Pitch", "strip"), o("run_ups", "Run-ups", "footprints"), o("square", "Square", "square")] }, wet: true },
  { kind: "mark", word: "Mark", picture: "mark", part: { label: "What (both, if you don't pick one)", options: [o("creases", "Creases", "mark"), o("boundary", "Boundary", "ground")] } },
  { kind: "repair", word: "Repair", picture: "hammer", part: { label: "What", options: [o("foot_holes", "Foot-holes", "footprints"), o("ends", "Ends", "stumps"), o("outfield", "Outfield", "ground"),
    o("sprinkler", "Sprinkler", "sprinkler"), o("sightscreen", "Sight-screen", "square")] } },
  { kind: "feed_spray", word: "Feed or spray", picture: "sprout", method: { label: "Which", options: [o("fed", "Fed", "sprout"), o("sprayed", "Sprayed", "wind")] }, keepOff: true, note: "What was it?" },
  { kind: "rain", word: "Rain", picture: "cloud-rain", rain: true },
]);
/** @param {string} kind @returns {any} */
export const kindOf = (kind) => KINDS.find((k) => k.kind === kind);

/** What there is of a strip: no outfield, no boundary and no gauge (db/247). */
const ON_A_STRIP = ["pitch", "creases", "foot_holes", "ends"];
/** The things done to one strip, or one lane, and what each may say there. */
export const STRIP_KINDS = Object.freeze(KINDS.filter((k) => !k.rain).map((/** @type {any} */ k) => {
  const options = k.part?.options.filter((/** @type {any} */ x) => ON_A_STRIP.includes(x.value)) ?? [];
  return { ...k, part: options.length > 1 ? { ...k.part, options } : undefined };
}));

const DO = { fed: "Feed", sprayed: "Spray" };
const DID = { water: "Watered", roll: "Rolled", mow: "Mown", mark: "Marked", repair: "Repaired", feed_spray: "Fed or sprayed", rain: "Rain", none: "It wasn't done" };
const PART = { pitch: "pitch", outfield: "outfield", run_ups: "run-ups", square: "square", creases: "creases", boundary: "boundary", foot_holes: "foot-holes", ends: "ends", sprinkler: "sprinkler", sightscreen: "sight-screen" };
const HOW = { by_hand: "by hand", sprinkler: "sprinkler", borehole: "borehole", tanker: "tanker", light: "light roller", heavy: "heavy roller" };
const ANSWER = { ok: "OK", not_ok: "not OK", not_here: "not here" };

/** The twelve lines of the match-day list (§2.5), in the order he would walk them. */
export const LINES = Object.freeze([
  o("pitch", "Pitch", "strip"), o("outfield", "Outfield", "ground"), o("boundary", "Boundary marked", "mark"), o("stumps", "Stumps and bails", "stumps"),
  o("sightscreens", "Sight-screens", "square"), o("covers", "Covers to hand", "umbrella"), o("changing_rooms", "Changing rooms", "shirt"), o("toilets", "Toilets", "house"),
  o("drinking_water", "Drinking water", "droplet"), o("shade", "Shade", "sun"), o("first_aid", "First-aid point", "bandage"), o("ambulance", "Way in for an ambulance", "van"),
]);

/** "strip 3", "lane 2". @param {any} e */
export const stripOf = (e) => (e.stripNumber ? `${e.stripKind === "lane" ? "lane" : "strip"} ${e.stripNumber}` : "");

/** What is to be done, the same way: "Roll, heavy roller, 20 min". Never which strip, which the screen says beside it. @param {any} e @param {boolean} [strip] is it one strip's */
export const todoWords = (e, strip = !!e.stripId) => {
  const first = e.kind === "covers" ? null : (e.kind === "feed_spray" && DO[e.method]) || kindOf(e.kind)?.word;
  const words = workWords({ ...e, stripId: strip, stripNumber: null }).split(", ");
  return [first ?? words[0], ...words.slice(1)].join(", ");
};

/** What was done, in a few words: "Rolled, strip 3, heavy roller, 20 min". Never who or when. @param {any} e */
export function workWords(e) {
  if (e.kind === "check") return `${LINES.find((l) => l.value === e.part)?.word ?? e.part}: ${ANSWER[e.answer] ?? e.answer}`;
  const parts = [e.kind === "covers" ? `Covers ${e.method === "on" ? "on" : "off"}` : e.kind === "feed_spray" && e.method ? (e.method === "fed" ? "Fed" : "Sprayed")
    : e.kind === "rain" && e.mm != null ? `Rain, ${e.mm} mm` : DID[e.kind] ?? e.kind];
  if (stripOf(e)) parts.push(stripOf(e));
  if (e.kind === "mark" && !e.part) parts.push(e.stripId ? "creases" : "creases and boundary");
  if (e.part) parts.push(PART[e.part] ?? e.part);
  if (e.method && HOW[e.method]) parts.push(HOW[e.method]);
  if (e.weightKg) parts.push(`${e.weightKg} kg`);
  if (e.minutes) parts.push(`${e.minutes} min`);
  if (e.heightMm != null) parts.push(`cut at ${e.heightMm} mm`);
  if (e.wet) parts.push("wet underneath");
  if (e.rainFrom) parts.push(`from ${saClock(e.rainFrom)}${e.rainTo ? ` to ${saClock(e.rainTo)}` : ""}`);
  return parts.join(", ");
}

/** "Wed 15:00", or with its date when it is not within the week. @param {string | number} at @param {number} now */
export function whenWords(at, now) {
  const ms = typeof at === "number" ? at : Date.parse(at);
  const day = dayWords(/** @type {string} */ (saDate(ms)));
  return `${Math.abs(ms - now) < 6 * 86400000 ? day.slice(0, 3) : day} ${saClock(ms)}`;
}

/** "Sprayed Tue 15:00: keep off until Wed 15:00.", as everybody else at the school reads it. @param {Work} e @param {number} now */
export const keepOffWords = (e, now) => `${workWords({ kind: e.kind, method: e.method })} ${whenWords(e.doneAt, now)}${e.keepOffUntil ? `: keep off until ${whenWords(e.keepOffUntil, now)}.` : ". Ask the groundsman before using this field."}`;

/** The same to the groundsman himself: he is the one everybody else is told to ask. @param {Work} e @param {number} now */
export const keepOffOwnWords = (e, now) => e.keepOffUntil ? keepOffWords(e, now) : `${workWords({ kind: e.kind, method: e.method })} ${whenWords(e.doneAt, now)}. You gave no time to keep off until.`;

/** Is it read: not undone, and not replaced? @param {Work} e */
export const stands = (e) => !e.undoneAt && !e.correctedBy && !e.refused && e.kind !== "none";

/** The feeds and sprays children still keep off for. @param {Work[]} log @param {number} now */
export const keepingOff = (log, now) => log.filter((e) => e.kind === "feed_spray" && stands(e) && (!e.keepOffUntil || Date.parse(e.keepOffUntil) > now));

const newest = (/** @type {Work} */ a, /** @type {Work} */ b) => Date.parse(b.doneAt) - Date.parse(a.doneAt) || Date.parse(b.saidAt) - Date.parse(a.saidAt);

/**
 * The log as this phone knows it: the server's entries, with what is kept here (or has just gone) laid over them, in
 * the order they were done. An unsent undo strikes its entry through, and an unsent correction stands for the old one.
 * @param {Work[]} read @param {Record<string, import("./groundKept.js").Entry>} kept @param {Record<string, import("./groundKept.js").Entry>} gone @param {string} me his own name
 * @param {(id: string) => string} [nameOf] the ground staff's names, for the office
 * @returns {Work[]}
 */
export function laidLog(read, kept, gone, me, nameOf = () => "") {
  const byId = new Map(read.map((e) => [e.id, { ...e }]));
  const local = [...Object.entries(gone).filter(([id]) => !kept[id]).map(([id, e]) => ({ id, e, unsent: false })), ...Object.entries(kept).map(([id, e]) => ({ id, e, unsent: true }))];
  for (const { id, e, unsent } of local) {
    if (e.undo || !e.entry || byId.has(id)) continue;
    const { agoMs = 0, byId: whoId, byName, safeNow, ...said } = /** @type {any} */ (e.entry);
    const old = said.corrects ? byId.get(said.corrects) : null;
    const forHim = whoId || byName;
    // A correction stays on the strip of what it corrects.
    byId.set(id, { ...(old ? { stripId: old.stripId, stripKind: old.stripKind, stripNumber: old.stripNumber } : {}), ...said, id, groundId: e.groundId, doneAt: old && e.entry.agoMs == null ? old.doneAt : new Date(e.at - agoMs).toISOString(), saidAt: new Date(e.at).toISOString(),
      ...(safeNow ? { keepOffUntil: new Date(e.at).toISOString() } : {}),
      doneBy: byName ?? (whoId ? nameOf(whoId) : old ? old.doneBy : me), enteredBy: forHim || (old && !old.own) ? me : null, mine: true, own: !forHim && (old ? old.own : true),
      unsent, ...(e.refused ? { refused: e.refused } : {}) });
    if (old && !e.refused) old.correctedBy = id;
  }
  for (const { id, e } of local) {
    const w = e.undo ? byId.get(e.undo) : null;
    if (!w || w.undoneAt) continue;
    if (e.refused) w.undoRefused = { id, code: e.refused }; else {
      w.undoneAt = new Date(e.at).toISOString();
      // The correction undone, the first stands again.
      if (w.corrects && byId.get(w.corrects)?.correctedBy === w.id) /** @type {any} */ (byId.get(w.corrects)).correctedBy = null;
    }
  }
  return [...byId.values()].sort(newest);
}

/** What the next tap carries over: how he last did it, never a reading, a time or a note. @type {Record<string, string[]>} */
const CARRIED = { water: ["method", "minutes"], roll: ["method", "minutes", "weightKg"], mow: ["part", "heightMm"], covers: ["part"], mark: ["part"], repair: ["part"], feed_spray: ["method"], rain: [] };

/**
 * One tap: the thing done, as he last did it there, or else anywhere on this ground. Covers go the other way from how
 * they are: over a strip, by its own or the square's, whichever was last.
 * @param {string} kind @param {Work[]} log one ground's @param {(e: Work) => boolean} his whose last answer it is @param {string | null} [strip] one strip's id; none, the whole square
 */
export function oneTap(kind, log, his, strip = null) {
  const all = log.filter((e) => e.kind === kind && stands(e)), there = (/** @type {Work} */ e) => (e.stripId ?? null) === strip;
  const last = all.find((e) => his(e) && there(e)) ?? all.find(his);
  /** @type {Record<string, any>} */ const entry = { kind };
  for (const k of CARRIED[kind] ?? []) if (/** @type {any} */ (last)?.[k] != null) entry[k] = /** @type {any} */ (last)[k];
  if (strip && entry.part && !ON_A_STRIP.includes(entry.part)) delete entry.part;
  if (kind === "covers") entry.method = all.find((e) => there(e) || !e.stripId)?.method === "on" ? "off" : "on";
  return entry;
}

/** What was done to a ground yesterday, oldest first, to do again: not a reading of the rain, nor how the covers lay. @param {Work[]} log @param {string} today */
export function yesterdays(log, today) {
  const y = saDate(Date.parse(`${today}T12:00:00+02:00`) - 86400000);
  return log.filter((e) => stands(e) && saDate(e.doneAt) === y && !["check", "rain", "covers"].includes(e.kind)).reverse();
}
/** The same work, done again now. @param {any} e */
export const sameAgain = (e) => Object.fromEntries(["kind", "part", "method", "minutes", "weightKg", "heightMm", "stripId", "stripKind", "stripNumber"].filter((k) => e[k] != null).map((k) => [k, e[k]]));

/** Which entries of the log answer a line of the match-day list. Work on one strip says nothing of the pitch a match is on, which may be another. @type {Record<string, (e: Work) => boolean>} */
const ANSWERED_BY = {
  pitch: (e) => !e.stripId && (e.kind === "roll" || (e.kind === "mow" && e.part === "pitch")),
  outfield: (e) => e.kind === "mow" && e.part === "outfield",
  boundary: (e) => !e.stripId && e.kind === "mark" && e.part !== "creases",
  sightscreens: (e) => e.kind === "repair" && e.part === "sightscreen",
  covers: (e) => e.kind === "covers",
};

/**
 * The match-day list of a ground for a day: each line with its answer from the day itself or the day before, his own
 * tap or what he logged, whichever is later; and, where there is none, what was last said of it.
 * @param {Work[]} log one ground's @param {string} day the match's
 * @returns {{ line: string, word: string, picture: string, answer: string | null, from: Work | null, last: Work | null }[]}
 */
export function readyLines(log, day) {
  const eve = /** @type {string} */ (saDate(Date.parse(`${day}T12:00:00+02:00`) - 86400000));
  return LINES.map(({ value, word, picture }) => {
    const said = log.filter((e) => stands(e) && ((e.kind === "check" && e.part === value) || ANSWERED_BY[value]?.(e)));
    const now = said.find((e) => /** @type {string} */ (saDate(e.doneAt)) >= eve && /** @type {string} */ (saDate(e.doneAt)) <= day) ?? null;
    const last = now ? null : said.find((e) => e.kind === "check") ?? null;
    return { line: value, word, picture, answer: now ? (now.kind === "check" ? now.answer ?? null : "ok") : null, from: now, last };
  });
}
