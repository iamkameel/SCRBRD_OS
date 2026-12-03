/**
 * A boy's journey through SCRBRD, in one scroll (Profiles → Journey; Kameel,
 * 3 Dec 2026): the sides he came through, his seasons, his marks and his
 * honours. Pure: the tab draws what these return and computes nothing else.
 *
 * TWO READS, BOTH ALREADY ON HIS PAGE'S SIDE OF THE LINE. `career_by_season`
 * (asSeasonCareer rows, the read Analytics and Awards already make, narrowed
 * by the server to the boys whose figures are this reader's, REACH-D2) and
 * `recognition` (the read the Recognition card above the tabs already makes:
 * honours, caps and milestones, under player.profile.read on him). Nothing
 * here asks for more, and nothing fills a gap the reads left.
 *
 * WHERE THE SIDES COME FROM. A cap is a side he has appeared for, from the
 * team sheets (team_cap): its first appearance is the day he joined it. That
 * is the path. The season rows carry his CURRENT side only, so a season is
 * never labelled with a side here unless an honour of that season names one.
 *
 * NO SEASON IS WORKED OUT FROM A DATE. Seasons are the server's labels
 * (school_season_of(), db/44). A milestone has a date and no season, so it is
 * placed by its date, never filed under a season by this file.
 *
 * NOTHING IS A ZERO THAT IS NOT. A season he did not bat in has no runs
 * figure (null), and a chart draws a gap there, never a point at nought.
 */
import { barValue, tookPart } from "./seasonBars.js";
import { isWithdrawn } from "./recognitionWords.js";

const byText = (a, b) => String(a ?? "").localeCompare(String(b ?? ""));

/**
 * His seasons, oldest first, from career_by_season rows (any boys': held to
 * this one). Each with its runs and wickets where he took part, else null.
 * @param {any[]} rows  asSeasonCareer() rows  @param {string} playerId
 */
export function journeySeasons(rows, playerId) {
  return (rows ?? [])
    .filter((r) => r && r.id === playerId && typeof r.season === "string" && r.season)
    .sort((a, b) => byText(a.season, b.season))
    .map((r) => ({
      ...r,
      batted: tookPart(r, "runs"),
      bowled: tookPart(r, "wkts"),
      runsShown: barValue(r, "runs"),
      wktsShown: barValue(r, "wkts"),
      catchesShown: (r.catches ?? 0) + (r.keepingCatches ?? 0),
    }));
}

/** "1XI cap #412 · 23 appearances" → 23; null when the label does not say. @param {string | null | undefined} label */
export function appearancesOf(label) {
  const m = /(\d+)\s+appearances?\b/.exec(String(label ?? ""));
  return m ? Number(m[1]) : null;
}

/**
 * The sides he has appeared for, in the order he joined them: one stop per
 * cap, with the day of his first appearance and the appearances the cap
 * counts. A boy with no cap on record has one stop, his current side, with no
 * date: the path says where he is, and claims nothing about when he got there.
 * @param {any[]} recognition  asRecognition() rows  @param {string | null | undefined} currentSide
 * @returns {{ side: string, debut: string | null, capNo: number | null, appearances: number | null, current: boolean }[]}
 */
export function sidePath(recognition, currentSide) {
  const caps = (recognition ?? []).filter((r) => r?.family === "cap" && r.sideCode);
  const bySide = new Map();
  for (const c of caps) {
    const was = bySide.get(c.sideCode);
    if (!was || byText(c.on, was.on) < 0) bySide.set(c.sideCode, c);
  }
  const stops = [...bySide.values()]
    .sort((a, b) => (a.on && b.on ? byText(a.on, b.on) : a.on ? -1 : b.on ? 1 : byText(a.sideCode, b.sideCode)))
    .map((c) => ({ side: c.sideCode, debut: c.on ?? null, capNo: c.value ?? null, appearances: appearancesOf(c.label), current: c.sideCode === currentSide }));
  if (currentSide && !stops.some((s) => s.side === currentSide)) {
    stops.push({ side: currentSide, debut: null, capNo: null, appearances: null, current: true });
  }
  return stops;
}

const INNINGS_MARKS = new Set(["fifty", "hundred", "five_for", "hat_trick"]);
const FIRST_WORDS = { fifty: "First fifty", hundred: "First hundred", five_for: "First five-for", hat_trick: "First hat-trick" };

/**
 * His marks and his debuts, as one story, oldest first: each milestone (the
 * first of each innings mark flagged `first`), and each side's first
 * appearance. A withdrawn honour is not a moment; the cabinet says it.
 * @param {any[]} recognition
 * @returns {{ key: string, on: string | null, kind: string, title: string, detail: string | null, first: boolean, row: any }[]}
 */
export function journeyMoments(recognition) {
  const rows = (recognition ?? []).filter(Boolean);
  const out = [];
  // Oldest first, so the first of a kind is the first one met. Undated last.
  const dated = (a, b) => (a.on && b.on ? byText(a.on, b.on) : a.on ? -1 : b.on ? 1 : 0);
  const seen = new Set();
  for (const r of rows.filter((x) => x.family === "milestone").sort(dated)) {
    const first = INNINGS_MARKS.has(r.kind) && !seen.has(r.kind);
    if (INNINGS_MARKS.has(r.kind)) seen.add(r.kind);
    const opp = r.opponent && String(r.opponent).trim() ? `v ${String(r.opponent).trim()}` : null;
    out.push({ key: `m-${r.kind}-${r.matchId ?? ""}-${r.innings ?? ""}-${r.value ?? ""}`, on: r.on ?? null, kind: r.kind,
               title: first ? `${FIRST_WORDS[r.kind]}: ${r.label}` : r.label,
               detail: [opp, r.sideCode].filter(Boolean).join(" · ") || null, first, row: r });
  }
  for (const r of rows.filter((x) => x.family === "cap" && x.sideCode && x.on)) {
    out.push({ key: `c-${r.sideCode}`, on: r.on, kind: "debut", title: `First game for the ${r.sideCode}`,
               detail: r.value != null ? `cap #${r.value}` : null, first: false, row: r });
  }
  return out.sort(dated);
}

/**
 * His best figures, from what the two reads hold: the best season for runs
 * and for wickets, his highest innings where a fifty or a hundred records it,
 * the most wickets in an innings where a five-for does. `topScore` from the
 * demo's own career totals when there is no milestone (signed out only: a
 * live career row carries no high score). Absent, never nought.
 * @param {ReturnType<typeof journeySeasons>} seasons  @param {any[]} recognition  @param {any} [player]
 */
export function bestFigures(seasons, recognition, player = null) {
  const pick = (key) => {
    let best = null;
    for (const s of seasons ?? []) if (s[key] != null && s[key] > 0 && (!best || s[key] > best.value)) best = { season: s.season, value: s[key] };
    return best;
  };
  const marks = (recognition ?? []).filter((r) => r?.family === "milestone");
  const top = (kinds) => {
    let best = null;
    for (const r of marks) if (kinds.includes(r.kind) && typeof r.value === "number" && (!best || r.value > best.value)) best = r;
    return best ? { value: best.value, on: best.on ?? null, opponent: best.opponent ?? null } : null;
  };
  const topScore = top(["fifty", "hundred"])
    ?? (player && !player.live && player.careerTotals?.hs ? { value: player.careerTotals.hs, on: null, opponent: null } : null);
  return {
    seasonRuns: pick("runsShown"),
    seasonWickets: pick("wktsShown"),
    topScore,
    inningsWickets: top(["five_for"]),
    hatTricks: marks.filter((r) => r.kind === "hat_trick").length,
  };
}

/**
 * The cabinet: live honours (newest first, as the read orders them), caps,
 * and — only where the server sent them, to their three readers — withdrawn
 * honours, kept apart so they are never drawn as a trophy.
 * @param {any[]} recognition
 */
export function cabinet(recognition) {
  const rows = (recognition ?? []).filter(Boolean);
  return {
    honours: rows.filter((r) => r.family === "honour" && !isWithdrawn(r)),
    withdrawn: rows.filter((r) => isWithdrawn(r)),
    caps: rows.filter((r) => r.family === "cap"),
  };
}

/** Honours of one season, by the server's season label. @param {any[]} recognition @param {string} season */
export const seasonHonours = (recognition, season) =>
  (recognition ?? []).filter((r) => r?.family === "honour" && !isWithdrawn(r) && r.season === season);

/**
 * One line that tells the journey at a glance, from figures already on the
 * page: "3 seasons · 2 sides · 812 runs · 31 wickets · 4 honours". A part he
 * has none of is left out, not said as nought; null when there is nothing.
 * @param {ReturnType<typeof journeySeasons>} seasons  @param {ReturnType<typeof sidePath>} path  @param {ReturnType<typeof cabinet>} cab
 */
export function journeyHeadline(seasons, path, cab) {
  const n = (k, one, many) => (k > 0 ? `${k.toLocaleString("en-ZA")} ${k === 1 ? one : many}` : null);
  const runs = (seasons ?? []).reduce((a, s) => a + (s.runsShown ?? 0), 0);
  const wkts = (seasons ?? []).reduce((a, s) => a + (s.wktsShown ?? 0), 0);
  const sidesWithDate = (path ?? []).filter((s) => s.debut).length;
  const parts = [
    n((seasons ?? []).length, "season", "seasons"),
    sidesWithDate > 1 ? n(sidesWithDate, "side", "sides") : null,
    n(runs, "run", "runs"),
    n(wkts, "wicket", "wickets"),
    n(cab?.honours?.length ?? 0, "honour", "honours"),
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/**
 * Points for a small line chart over the seasons: x evenly spaced, y scaled to
 * the largest value, and null where he did not take part (the line breaks
 * there). `segments` are the runs of consecutive points, for <polyline>s.
 * @param {(number | null)[]} values  @param {{ w: number, h: number, pad?: number }} box
 */
export function sparkGeometry(values, { w, h, pad = 4 }) {
  const vs = (values ?? []).map((v) => (typeof v === "number" && Number.isFinite(v) ? v : null));
  const max = Math.max(1, ...vs.filter((v) => v != null));
  const n = vs.length;
  const x = (i) => (n <= 1 ? w / 2 : pad + (i * (w - 2 * pad)) / (n - 1));
  const y = (v) => h - pad - (v / max) * (h - 2 * pad);
  const points = vs.map((v, i) => (v == null ? null : { i, x: Math.round(x(i) * 10) / 10, y: Math.round(y(v) * 10) / 10, v }));
  const segments = [];
  let cur = [];
  for (const p of points) {
    if (p) cur.push(p);
    else if (cur.length) { segments.push(cur); cur = []; }
  }
  if (cur.length) segments.push(cur);
  return { points, segments, max };
}

/**
 * The chart in words, for a screen reader: "Runs by season: 2024 212, 2025
 * did not bat, 2026 118." @param {string} what @param {{season: string}[]} seasons @param {(number|null)[]} values @param {string} none
 */
export function spokenSeries(what, seasons, values, none) {
  if (!seasons?.length) return `${what}: no seasons on record.`;
  return `${what}: ${seasons.map((s, i) => `${s.season} ${values[i] == null ? none : values[i]}`).join(", ")}.`;
}
