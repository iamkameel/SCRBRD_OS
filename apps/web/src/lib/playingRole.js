/**
 * A boy's playing role and a drill's category: one colour and one word each,
 * keyed by the database's own spellings (player.playing_role, db/00;
 * drill.category, db/08). Every screen reads them here.
 */
import { D } from "../design/tokens.js";

const ROLES = Object.freeze({
  batter: { word: "Batter", tone: "sky" }, bowler: { word: "Bowler", tone: "violet" },
  allrounder: { word: "All-rounder", tone: "emerald" }, keeper: { word: "Wicketkeeper", tone: "amber" },
});

const DRILLS = Object.freeze({
  batting: { word: "Batting", tone: "sky" }, bowling: { word: "Bowling", tone: "violet" },
  fielding: { word: "Fielding", tone: "emerald" }, keeping: { word: "Keeping", tone: "cyan" },
  fitness: { word: "Fitness", tone: "amber" }, tactical: { word: "Tactical", tone: "orange" },
});

const meta = (table, key) => (typeof key === "string" && Object.hasOwn(table, key) ? table[/** @type {keyof typeof table} */ (key)] : null);
const colour = (tone) => D[/** @type {keyof typeof D} */ (tone)];

/** @param {string | null | undefined} r */
export const roleColor = (r) => colour(meta(ROLES, r)?.tone ?? "amber");
/** His role in one word, or null when nobody has said. @param {string | null | undefined} r */
export const roleWord = (r) => meta(ROLES, r)?.word ?? null;
/** The same, for a line of text: a role this list does not know is shown as written, without underscores. @param {string | null | undefined} r */
export const roleText = (r) => roleWord(r) ?? (r ? String(r).replaceAll("_", " ") : "");
/** @param {string | null | undefined} c */
export const drillColor = (c) => colour(meta(DRILLS, c)?.tone ?? "orange");
/** @param {string | null | undefined} c */
export const drillWord = (c) => meta(DRILLS, c)?.word ?? c ?? "";
