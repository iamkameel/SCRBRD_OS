import { missingDuties, nobodyOnRecord } from "./signals.js";

/**
 * The four readiness chips §5 names, grouped from DutyRoster's eight duty
 * slots (duties.jsx SLOTS) into the words a coach actually asks in. Each is a
 * word and a state — never a percentage — from the same match_duties read
 * DutyRoster and ReadinessOverview already run. Today's next fixture draws
 * them (views/DashboardView.jsx), and so does the Matches inspector (slice 25,
 * lib/matchInspector.js): one set of words, not two.
 */
export const READY_SLOTS = [
  { key: "squad",     label: "Team sheet",    on: (has) => has("squad") },
  { key: "transport", label: "Transport",     on: (has) => has("transport") },
  // Every needed duty held, by S8's own rule (the queue's O4); otherwise the chip names what is missing in its words.
  { key: "officials", label: "Officials",     on: (has) => missingDuties(has).length === 0, missing: (has) => missingDuties(has).map(nobodyOnRecord).join(" · ") },
  { key: "ground",    label: "Ground report", on: (has) => has("ground") },
];

/**
 * The duties a reader is sent only with a capability: the sheet is match_squad's (player.profile.read), the bus the
 * trips'. Without it no row comes back whatever is on record, so "nothing on record" would be said of a sheet the
 * coach has saved. @type {Record<string, string>}
 */
const READ_WITH = { squad: "player.profile.read", transport: "transport.read" };

/** What an empty slot says to this reader. @param {string} key @param {(cap: string) => boolean} holds */
export const emptyWords = (key, holds) => (READ_WITH[key] && !holds(READ_WITH[key]) ? "not shown to you" : "nothing on record");

/**
 * One chip's words. @param {typeof READY_SLOTS[number]} s @param {(key: string) => boolean} has
 * @param {(cap: string) => boolean} holds
 */
export const slotWords = (s, has, holds) => `${s.label} · ${s.on(has) ? "on record" : s.missing ? s.missing(has) : emptyWords(s.key, holds)}`;

/**
 * The chips, the ones not done first (EXPERIENCE_PASS §1.9: "Needs you", the chips that are not done), each kind
 * keeping its place among its own. Pure. @param {typeof READY_SLOTS} slots @param {(key: string) => boolean} has
 */
export const chipOrder = (slots, has) => [...slots.filter((s) => !s.on(has)), ...slots.filter((s) => s.on(has))];
