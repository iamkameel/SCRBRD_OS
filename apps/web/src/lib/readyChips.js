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
 * The chips, the ones not done first (EXPERIENCE_PASS §1.9: "Needs you", the chips that are not done), each kind
 * keeping its place among its own. Pure. @param {typeof READY_SLOTS} slots @param {(key: string) => boolean} has
 */
export const chipOrder = (slots, has) => [...slots.filter((s) => !s.on(has)), ...slots.filter((s) => s.on(has))];
