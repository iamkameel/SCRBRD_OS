/**
 * @scrbrd/scoring — the event model and the deterministic replay that derives
 * every score, scorecard and chart from it.
 *
 * Nothing in SCRBRD stores a score. If you find yourself reaching for a
 * mutable counter, add an event kind instead and let `deriveInnings` fold it.
 */
export * from "./events.mjs";
export * from "./replay.mjs";
export * from "./result.mjs";
export * from "./phases.mjs";
export * from "./sessions.mjs";   // a declared or timed innings, by the time on each ball
export * from "./undo.mjs";
export * from "./correction.mjs";   // an approved correction, in the old ball's place
export * from "./placement.mjs";
export * from "./rating.mjs";
export * from "./rubric.mjs";
export * from "./spatial.mjs";
export * from "./readiness.mjs";
export * from "./laws.mjs";
export * from "./causes.mjs";
export * from "./toss.mjs";
export * from "./words.mjs";
export * from "./commentary.mjs";
export * from "./edition.mjs";
export * from "./format.mjs";
export * from "./conditions.mjs";
export * from "./summary.mjs";
export * from "./venue.mjs";   // SCRBRD-130 R3
export * from "./dls.mjs";     // SCRBRD-130 R2
export * from "./pressure.mjs";   // SCRBRD-133 G2: par and pressure at a point
export * from "./scenario.mjs";   // GA-I29 A0: scenario controls, arithmetic on the innings' own record
export * from "./scenario-panel.mjs";   // GA-I29 A1: the scenario panel's sentences (the lazy panel's alone)
export * from "./facts.mjs";      // Recognition R1: milestones and bests from the fold
export * from "./potm.mjs";       // Recognition R6: Player of the Match suggestions from the facts
