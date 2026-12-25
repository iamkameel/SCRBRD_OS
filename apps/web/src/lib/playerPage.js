/**
 * A PLAYER'S PAGE, IN WORDS (redesign slice 24c, docs/redesign/DESIGN_DIRECTION_SLICES.md §9 "24c · A profile").
 *
 * The page draws, top to bottom: his name, side and role in words; his answer for the next fixture; his figures in
 * the reader's voice with their counts (slice 18, lib/figureWords.js); his form, last innings first, each a link to
 * its match; for those who may read them, his load chip (slice 19) and his skills snapshot; last, the actions.
 *
 * NOTHING HERE DECIDES WHAT ANYBODY MAY READ. Every row it words is one the server already returned to this reader
 * under his own policy (the roster, career, innings_by_season and skills reads); this only says it. No row is
 * widened, joined to another boy's, or totalled: a skills snapshot is the coach's score per skill and nothing
 * summed (Stitch slice 28: "coach scores per skill, with no total").
 *
 * Pure: proved under plain node (apps/web/test/player-page.test.mjs).
 */
import { bareName } from "./nameApart.js";
import { battingFigure, rateWords, seasonLine } from "./figureWords.js";
import { roleWords } from "./squadAnswers.js";
import { teamLabel } from "@scrbrd/policy/teams";

/**
 * "Hilton College · 1st XI · Right-hand bat": his school as the read names it, his side, and his role in words.
 * A part the read does not carry is left out, never guessed.
 * @param {{schoolName?: string | null, team?: string | null, role?: string | null, batHand?: string | null, bowlArm?: string | null, bowlStyle?: string | null}} p
 */
export function sideWords(p) {
  return [p?.schoolName ?? null, p?.team ? teamLabel(p.team) : null, roleWords(p)].filter(Boolean).join(" · ");
}

/**
 * The monogram: his squad number where the roster carries one, else his initials. Never a photograph.
 * @param {{squadNo?: number | string | null, name?: string | null}} p
 * @returns {{text: string, number: boolean}}
 */
export function monogramOf(p) {
  const n = p?.squadNo;
  if (n != null && String(n).trim() !== "" && /^\d{1,3}$/.test(String(n).trim())) return { text: String(n).trim(), number: true };
  const words = bareName(p?.name).trim().split(/\s+/).filter(Boolean);
  const pick = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return { text: pick.map((w) => Array.from(w)[0]).join("").toUpperCase() || "?", number: false };
}

/**
 * His figures across every match on record, in the reader's voice (slice 18): "He has made 412 runs in 30 innings ·
 * average 23.00 · from 400 balls", the strike rate with its balls, "He has taken 12 wickets" and the economy with
 * its balls. The floor is the module's: under thirty balls, the count and "a guide, not a figure".
 * Null when the row carries no figures at all (the demonstration's rows, or a career read that did not answer).
 * @param {Record<string, any> | null | undefined} row  the roster row with its career figures (lib/live.js asCareer)
 * @returns {{bat: string | null, sr: string | null, bowl: string | null, econ: string | null} | null}
 */
export function figureLines(row) {
  if (!row?.live || !("innings" in row)) return null;
  // "has made": a record still being added to. The innings are said in the sentence.
  const said = seasonLine({ ...row, currentSeason: true }, "family");
  const sr = Number(row.innings ?? 0) > 0 ? rateWords("sr", row).words : null;
  return { bat: said.bat, sr, bowl: said.bowl, econ: said.econ };
}

/** The words for a page with nothing to show in its figures. */
export const FIGURE_WORDS = Object.freeze({
  none: "No innings on record yet",
  failed: "His figures did not load",
  form: "No innings on record yet",
  formFailed: "His innings did not load",
  noFixture: "No fixture arranged yet",
  noAnswer: "No answer yet",
});

/**
 * One innings of his form, in words: "17 off 12, out", "34 off 28, not out", "40 (balls not recorded), out".
 * @param {{runs?: number | null, ballsFaced?: number | null, out?: boolean}} r  innings_by_season's row (lib/live.js asInnings)
 */
export function formWords(r) {
  return `${battingFigure(r?.runs ?? 0, r?.ballsFaced ?? null)}, ${r?.out ? "out" : "not out"}`;
}

/**
 * His form, last innings first: the newest `n` innings the read returned, each with its match for the link.
 * Ordered by the match's start, then the innings within it (innings_by_season's own order, reversed).
 * @param {any[] | null | undefined} innings  @param {number} n
 * @returns {{key: string, matchId: string, startsAt: string | null, words: string, scorebook: boolean}[]}
 */
export function formRows(innings, n) {
  return [...(innings ?? [])]
    .filter((r) => r && r.matchId)
    .sort((a, b) => String(b.startsAt ?? "").localeCompare(String(a.startsAt ?? "")) || Number(b.innings ?? 0) - Number(a.innings ?? 0))
    .slice(0, Math.max(0, n))
    .map((r) => ({ key: `${r.matchId}:${r.innings}`, matchId: String(r.matchId), startsAt: r.startsAt ?? null, words: formWords(r), scorebook: r.source === "scorebook" }));
}

/** "shotRange" → "Shot range", "lineAndLength" → "Line and length". @param {string} key */
export function metricWords(key) {
  const spaced = String(key ?? "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
  return spaced ? spaced[0].toUpperCase() + spaced.slice(1) : "";
}

/**
 * His skills as the coach scored them: one group per category, each skill with its score, in the read's order.
 * No total, no mean and no overall: a snapshot is the scores themselves.
 * @param {Record<string, Record<string, number>> | null | undefined} skills  useSkills()'s pivot for one boy
 * @returns {{key: string, label: string, items: {key: string, label: string, score: number}[]}[]}
 */
export function skillGroups(skills) {
  return Object.entries(skills ?? {})
    .map(([cat, vals]) => ({
      key: cat, label: metricWords(cat),
      items: Object.entries(vals ?? {}).filter(([, s]) => Number.isFinite(Number(s))).map(([m, s]) => ({ key: m, label: metricWords(m), score: Number(s) })),
    }))
    .filter((g) => g.items.length > 0);
}
