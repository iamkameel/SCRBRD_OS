/**
 * A boy's fitness tests in words (db/268): what a typed figure is, how one is said, and how a result stands to the one
 * before it. Plain facts only. Nothing here compares two boys, and nothing says whether a figure is a good one.
 *
 * A level is kept as level and shuttle in one number, level 12 shuttle 10 as 12.10 and level 12 shuttle 1 as 12.01, so
 * that it sorts; a person writes 12.10 and 12.1. A run by the clock is kept in seconds, and written 7.45.
 *
 * Pure: proved under plain node (apps/web/test/fitness.test.mjs).
 *
 * @typedef {{ code?: string, label: string, unit: string, perSide?: boolean, lowerIsOn?: boolean, lowest?: number, highest?: number, step?: number, mostShuttles?: number | null }} Kind
 * @typedef {{ id: string, kind: string, label: string, unit: string, side: string | null, lowerIsOn: boolean, on: string, value: number, putRightOn: string | null }} Result
 */
import { lockedAct } from "./secondStep.js";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const two = (/** @type {number} */ n) => String(n).padStart(2, "0");
/** How many figures after the point a test is measured to. @param {Kind | { unit: string }} k */
const places = (k) => (k.unit === "s" ? 2 : k.unit === "kg" ? 1 : 0);

/** "1.82 s", "Level 9.2", "7 min 45 s", "212 cm", "31.5 kg". @param {{ unit: string }} k @param {number} v */
export function figureWords(k, v) {
  if (k.unit === "level") return `Level ${levelOf(v)}`;
  if (k.unit === "clock") return `${Math.floor(v / 60)} min ${two(Math.round(v % 60))} s`;
  return `${typedAs(k, v)} ${k.unit}`;
}
/** Level and shuttle, as it is written on a field. @param {number} v */
const levelOf = (v) => { const whole = Math.floor(v + 1e-9), s = Math.round((v - whole) * 100); return s ? `${whole}.${s}` : String(whole); };
/** A figure with no unit, as it goes back into the box. @param {{ unit: string }} k @param {number} v */
export function typedAs(k, v) {
  if (k.unit === "level") return levelOf(v);
  if (k.unit === "clock") return `${Math.floor(v / 60)}.${two(Math.round(v % 60))}`;
  const s = v.toFixed(places(k));
  return k.unit === "kg" ? s.replace(/\.0$/, "") : s;
}

/** What goes in the box, under it. @param {Kind} k */
export const howTo = (k) => (k.unit === "s" ? "Seconds, like 1.82" : k.unit === "level" ? "Level and shuttle, like 9.4"
  : k.unit === "clock" ? "Minutes and seconds, like 7.45" : k.unit === "kg" ? "Kilograms" : "Centimetres");

/**
 * What was typed, as the figure to keep, or the sentence that says why it is not one. A comma is a point.
 * @param {Kind} k @param {string} typed @returns {{ value: number } | { problem: string }}
 */
export function readFigure(k, typed) {
  const t = String(typed).trim().replace(",", ".");
  const wrong = { problem: `${howTo(k)}.` };
  /** @type {number} */
  let value;
  if (k.unit === "clock") {
    const m = /^(\d{1,2})[.:](\d{2})$/.exec(t);
    if (!m || Number(m[2]) > 59) return wrong;
    value = Number(m[1]) * 60 + Number(m[2]);
  } else if (k.unit === "level") {
    const m = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(t);
    if (!m || Number(m[2] ?? 0) > (k.mostShuttles ?? 99)) return wrong;
    value = Math.round(Number(m[1]) * 100 + Number(m[2] ?? 0)) / 100;
  } else {
    if (!/^\d+(\.\d+)?$/.test(t)) return wrong;
    if ((t.split(".")[1] ?? "").replace(/0+$/, "").length > places(k)) return { problem: places(k) ? `No more than ${places(k) === 1 ? "one figure" : "two figures"} after the point.` : "A whole number." };
    value = Number(t);
  }
  if ((k.lowest != null && value < k.lowest) || (k.highest != null && value > k.highest)) {
    return { problem: `${figureWords(k, value)} can't be right for this test. Look at the figure again.` };
  }
  return { value };
}

/** The day a result is set against: "in March", "in March 2026", or the day itself in the same month. @param {string} was @param {string} now */
function sinceWords(was, now) {
  const [y, m, d] = was.split("-").map(Number);
  if (was.slice(0, 7) === now.slice(0, 7)) return `on ${d} ${MONTHS[m - 1]}`;
  return `in ${MONTHS[m - 1]}${was.slice(0, 4) === now.slice(0, 4) ? "" : ` ${y}`}`;
}

/** The words for more and for less of each test. @param {{ kind: string, unit: string }} r @returns {[string, string]} */
const moreLess = (r) => (r.unit === "s" || r.unit === "clock" ? ["slower", "quicker"] : r.kind === "vertical_jump" ? ["higher", "lower"]
  : r.unit === "cm" ? ["further", "shorter"] : ["more", "less"]);

/** "0.08 s quicker than in March": one result beside the one before it. @param {Result} now @param {Result} was */
export function changeWords(now, was) {
  const when = sinceWords(was.on, now.on);
  const by = Math.round((now.value - was.value) * 100) / 100;
  if (by === 0) return `The same as ${when}`;
  if (now.unit === "level") return `It was ${levelOf(was.value)} ${when}`;
  const [more, less] = moreLess(now);
  const n = Math.abs(by);
  const gap = now.unit === "clock" && n < 60 ? `${Math.round(n)} s` : figureWords(now, n);
  return `${gap} ${by > 0 ? more : less} than ${when}`;
}

/**
 * How high each of his results stands in his own line, 0 to 1: further on is always up, so a quicker run climbs as a
 * longer jump does (Kameel, 2 Jan 2027). All the same: the middle.
 * @param {Pick<Result, "value" | "lowerIsOn">[]} all
 */
export function lineHeights(all) {
  const v = all.map((r) => (r.lowerIsOn ? -r.value : r.value)), lo = Math.min(...v), hi = Math.max(...v);
  return v.map((x) => (hi === lo ? 0.5 : (x - lo) / (hi - lo)));
}

/** "Single-leg hop, left". @param {{ label: string, side: string | null }} r */
export const testName = (r) => (r.side ? `${r.label}, ${r.side}` : r.label);

/** Each test he has done, in the order the tests are listed, its results oldest first. @param {Result[]} rows */
export function byTest(rows) {
  /** @type {Map<string, Result[]>} */
  const m = new Map();
  for (const r of rows) { const k = `${r.kind}|${r.side ?? ""}`; m.set(k, [...(m.get(k) ?? []), r]); }
  return [...m.entries()].map(([key, all]) => ({ key, name: testName(all[0]), all, last: all[all.length - 1], before: all.length > 1 ? all[all.length - 2] : null }));
}

/** Why a figure was not kept, in a sentence. */
const REFUSAL = Object.freeze({
  not_signed_in: "Your session has ended. Sign in again. Nothing was saved.",
  not_permitted: "You may not record a test for him. Nothing was saved.",
  get second_step_needed() { return lockedAct(); },
  not_under_support: "Not while SCRBRD's support team is looking at your school. Nothing was saved.",
  switched_off: "Your school has switched fitness tests off. Nothing was saved.",
  no_yes: "There is no yes for him now. Nothing was saved.",
  he_is_out: "He is out now. Nothing was saved.",
  record_joined: "This is an old record of his. Open him from the side again. Nothing was saved.",
  already_changed: "Somebody has changed that one already. Open the list again. Nothing was saved.",
  out_of_range: "That can't be right for this test. Nothing was saved.",
  not_yet: "That day hasn't come yet. Nothing was saved.",
  too_long_ago: "That is more than a year ago. Nothing was saved.",
});
/** @param {any} e */
export const fitnessRefusal = (e) => (e?.status == null ? "Could not reach SCRBRD, so this may not be saved. Press Save again: the same figure is never kept twice."
  : e.code && Object.hasOwn(REFUSAL, e.code) ? REFUSAL[/** @type {keyof typeof REFUSAL} */ (e.code)] : e.status === 401 ? REFUSAL.not_signed_in : "That was refused. Nothing was saved.");

/** What stands in the place of a box for a boy who has none, or null. @param {{ yes: boolean, adult: boolean, out: boolean }} b */
export const noBox = (b) => (!b.yes ? (b.adult ? "He hasn't said yes yet" : "His parent hasn't said yes yet") : b.out ? "He's out" : null);

/** Who records them, for a reader who cannot. @param {{ recorderHere: boolean }} h */
export const recorderLine = (h) => (h.recorderHere ? "The physio or the fitness coach records these." : "The physio or the fitness coach records these, and the school doesn't have either on SCRBRD yet.");
/** Nothing recorded yet. @param {boolean} self */
export const NO_RESULTS = (self) => `${self ? "You haven't" : "He hasn't"} done a fitness test yet.`;

// The three reads' rows, here and not in lib/live.js, which every page carries.
/** One row of `fitness`: what his page says around the results, and the result, if there is one. @param {any} r */
export const asFitness = (r) => ({
  playerId: r.player_id, mine: r.mine === true, yes: r.yes === true, adult: r.adult === true, mayRecord: r.may_record === true, recorderHere: r.recorder_here === true,
  result: r.id ? { id: r.id, kind: r.kind, label: r.label, unit: r.unit, side: r.side ?? null, lowerIsOn: r.lower_is_on === true, on: String(r.tested_on).slice(0, 10), value: Number(r.value), putRightOn: r.put_right_on ?? null } : null,
});
/** @param {any} r */
export const asFitnessKind = (r) => ({ code: r.code, label: r.label, unit: r.unit, perSide: r.per_side === true, lowerIsOn: r.lower_is_on === true, lowest: r.lowest, highest: r.highest, step: r.step, mostShuttles: r.most_shuttles ?? null });
/** One boy of the sheet. @param {any} r */
export const asSheetBoy = (r) => ({ id: r.player_id, schoolId: r.school_id, name: r.full_name, yes: r.yes === true, adult: r.adult === true, out: r.is_out === true,
  done: (r.done ?? []).map((/** @type {any} */ d) => ({ id: d.id, side: d.side ?? null, value: Number(d.value) })) });
