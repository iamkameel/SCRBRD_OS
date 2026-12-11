/**
 * THE CAPTAIN'S VIEW — the plain parts (SCRBRD-138 phase A,
 * docs/design/SCRBRD-138_captains_view.md).
 *
 * A captain is a pupil who holds the captaincy honour; he is not a role
 * (ADR 0003), and nothing here is a capability he gains. The view is the pupil
 * app with three things switched on by one row of his own, and every figure on
 * it is one a team-mate may already read. NOTHING HERE DECIDES WHAT ANYBODY MAY
 * SEE: the server's reads do that, and this module only keeps the screen
 * honest about whom it is drawn for (§1.2) and about what it will not say (§4).
 *
 * Pure, so the rules are proved under plain node
 * (apps/web/test/family.test.mjs): no DOM, no database, no clock.
 */
import { commentaryByOver, oversOf, sideOfTeamByName } from "./matchCentre.js";
import { endOf } from "./family.js";

// ── The gate (§1.2) ────────────────────────────────────

/** The kinds that lead a side (D1): both get the view; the label is the honour's. */
export const CAPTAIN_LABEL = Object.freeze({ captain: "Captain", vice_captain: "Vice-captain" });

/**
 * The school season that is current today, by its label ("2026"): the
 * `seasons` read's own `current` flag at the school level, never a year worked
 * out here. Null when the read has not said, and the gate then refuses.
 * @param {{level: string, label: string, current: boolean}[]} seasons
 * @returns {string | null}
 */
export function currentSchoolSeason(seasons) {
  return (seasons ?? []).find((s) => s.level === "school" && s.current === true)?.label ?? null;
}

/**
 * Is he the captain (or vice-captain) of the side he is on, this season, at
 * his school? Five tests, stated once (§1.2), each of which refuses on its own:
 *
 *   the kind      captain or vice_captain (D1)
 *   live          not withdrawn (the `honours` read returns live rows only; a
 *                 row that says otherwise is refused here as well)
 *   this season   the honour's season is the one asked about: the fixture's
 *                 on a fixture or match screen, the current school season on Home
 *   this side     the honour's side is his CURRENT side: "an honour does not
 *                 move sides when he does" (db/08), so a captain moved down is
 *                 not the new side's captain (D2)
 *   his school    the honour's school is the school of his player assignment
 *
 * and it is HIS honour (the player). The client reads his own row and draws
 * (D11); nothing server-side is gated, because nothing he reads widens.
 * Fails closed: no player, no season, no honours — no view. When he holds both
 * kinds in a season the captain's label wins.
 *
 * @param {{playerId: string, school: string | null, team: string | null, kind: string, season: string | null,
 *          withdrawnAt?: string | null}[]} honours  the `honours` read, adapted
 * @param {{id: string, school: string | null, team: string | null} | null} me
 * @param {string | null} season  the season label asked about
 * @returns {{kind: string, label: string} | null}
 */
export function captaincyOf(honours, me, season) {
  if (!me?.id || !season || !me.team || !me.school) return null;
  const mine = (honours ?? []).filter((h) =>
    h.playerId === me.id
    && Object.hasOwn(CAPTAIN_LABEL, h.kind)
    && (h.withdrawnAt ?? null) == null
    && h.season === season
    && h.team === me.team
    && h.school === me.school);
  const h = mine.find((x) => x.kind === "captain") ?? mine[0];
  return h ? { kind: h.kind, label: CAPTAIN_LABEL[h.kind] } : null;
}

/**
 * Is he the captain of THIS match (SEASON_ROLLOVER §6.3, SR-6; db/194)? The
 * fixture's Captain section (C2) and the Match Centre's Captain tab (C3–C5)
 * are drawn for the captain of the day, and the server alone says who that is:
 * GET /api/matches/:id/captaincy answers for him as himself — the marked
 * boy alone where his end's sheet holds a mark, else 138's season gate (the
 * captain or vice-captain of his side this season) — and nothing about
 * anybody else. A mark on one fixture opens
 * that fixture and no other, and not the season: the Home card (C1) stays the
 * honour's (captaincyOf above).
 *
 * Fails closed: an answer that is not his own end of this match, or a kind
 * that does not lead a side, is no view.
 * @param {{side?: string, kind?: string} | null | undefined} answer  the read's `captaincy`
 * @param {"home" | "away" | null} end  his end of the match
 * @returns {{kind: string, label: string} | null}
 */
export function fixtureCaptaincyOf(answer, end) {
  if (!answer || !end || answer.side !== end || !Object.hasOwn(CAPTAIN_LABEL, answer.kind ?? "")) return null;
  return { kind: /** @type {string} */ (answer.kind), label: CAPTAIN_LABEL[/** @type {"captain" | "vice_captain"} */ (answer.kind)] };
}

// ── His side, and the fixture's innings ────────────────

/**
 * The sheet for his end of the fixture, in batting order: the `match_squad`
 * read's rows for the side he is on, the twelfth man set apart, the unnumbered
 * last. The read already returns only what his policy lets him read.
 * @param {{playerId: string, side: string | null, battingNo: number | null, twelfth: boolean, name: string}[]} rows
 * @param {"home" | "away"} end
 */
export function sheetOf(rows, end) {
  return (rows ?? []).filter((r) => r.side === end)
    .sort((a, b) => (a.twelfth ? 1 : 0) - (b.twelfth ? 1 : 0) || (a.battingNo ?? 99) - (b.battingNo ?? 99) || a.name.localeCompare(b.name));
}

/**
 * Next in: the sheet's order minus those the fold says have batted — a pure
 * client reckoning (C3). The twelfth man does not bat.
 * @param {{playerId: string, twelfth: boolean, name: string, battingNo: number | null}[]} sheet  sheetOf()
 * @param {{id: string}[] | null | undefined} batted  the batting innings' batsmen
 */
export function nextIn(sheet, batted) {
  const gone = new Set((batted ?? []).map((b) => b.id));
  return (sheet ?? []).filter((r) => !r.twelfth && !gone.has(r.playerId));
}

/**
 * Which of the match's innings are his side's batting and which his side's
 * bowling. By the side the innings names (sideOfTeam), else by his own
 * players' ids; an innings that neither says is neither — the screen then
 * draws nothing "ours" from it, rather than put another school's children
 * under OUR BOWLERS.
 * @param {any} match
 * @param {{id: string, school: string | null, team: string | null}} me
 * @param {any[]} innings  the fold's, in order
 * @param {Set<string>} ours  the ids of his side's players (the sheet)
 * @returns {{inn: any, i: number, side: "batting" | "bowling" | null}[]}
 */
export function inningsOf(match, me, innings, ours) {
  const end = endOf(match, me);
  const ids = (/** @type {any[]} */ xs) => (xs ?? []).map((p) => p?.id ?? p);
  const has = (/** @type {any[]} */ xs) => ids(xs).some((id) => ours.has(id));
  return (innings ?? []).map((inn, i) => {
    if (!inn || inn.superOver != null) return { inn, i, side: null };
    // By a name that names one side outright; else his players' ids ("1XI" v "1XI" names both); else the name's lean.
    const s = sideOfTeamByName(match, inn);
    const lean = sideOfTeamByName(match, inn, true);
    const side = s ? (s === end ? "batting" : "bowling")
      : has(inn.batsmen) ? "batting" : has(inn.bowlers) ? "bowling"
      : lean ? (lean === end ? "batting" : "bowling") : null;
    return { inn, i, side };
  });
}

// ── Overs left, in the cap's own words (D4) ────────────

/**
 * His bowlers: the fold's figures, and the cap's sentence beside each. The
 * sentence is `capFor(balls)` — the pad's own `bowlerCapWords` over the frozen
 * conditions — and nothing else: no reason, no per-boy limit, no count of a
 * spell against a directive. Null where the document has no cap, or nothing
 * worth saying yet. `words` is drawn only while the innings is in play.
 * @param {any} inn  the innings his side fielded in
 * @param {(balls: number) => string | null} capFor
 * @param {boolean} inPlay
 * @returns {{id: string, name: string, figures: string, words: string | null}[]}
 */
export function bowlerRows(inn, capFor, inPlay) {
  return (inn?.bowlers ?? []).filter((b) => b.balls > 0 || b.runs > 0).map((b) => ({
    id: b.id, name: b.name,
    figures: `${oversOf(b.balls)}-${b.maidens ?? 0}-${b.runs}-${b.wickets}`,
    words: inPlay && typeof capFor === "function" ? capFor(b.balls) : null,
  }));
}

/** The sheet minus those who have bowled: "not yet bowled". @param {{playerId: string, twelfth: boolean, name: string}[]} sheet @param {{id: string}[]} bowlers */
export function notYetBowled(sheet, bowlers) {
  const done = new Set((bowlers ?? []).map((b) => b.id));
  return (sheet ?? []).filter((r) => !r.twelfth && !done.has(r.playerId));
}

// ── The band's one line (D4) ───────────────────────────

/**
 * The age band of a side, from its team code: "U15A" → "U15", a first, second
 * or third XI → "open". Null for a side the bands do not name (U12 and under,
 * a code nobody can read) — and the band line is then not drawn (A7).
 * @param {string | null | undefined} team
 * @returns {"U13" | "U14" | "U15" | "U16" | "open" | null}
 */
export function bandOfTeam(team) {
  const t = String(team ?? "").trim();
  const age = /^U(1[3-6])[A-Z]?$/i.exec(t);
  if (age) return /** @type {any} */ (`U${age[1]}`);
  if (/^\d+\s*XI$/i.test(t) || /^(?:1st|2nd|3rd|\d+th)\s+XI$/i.test(t)) return "open";
  return null;
}

/**
 * One line for the whole side: the competition's rule for the band where its
 * document names one, else the platform's directive for the band, in plain
 * words and the same for every bowler. Never a boy's own figure (D4).
 * @param {{spell: number | null, day: number | null} | null} fromDoc  bowlingLimit(conditions, band)
 * @param {{maxSpell: number | null, maxDay: number | null} | null} directive  the `bowling_directives` row for the band
 * @param {string | null} band
 * @returns {string | null}
 */
export function bandLine(fromDoc, directive, band) {
  if (!band) return null;
  const spell = fromDoc && (fromDoc.spell != null || fromDoc.day != null) ? fromDoc.spell : directive?.maxSpell ?? null;
  const day = fromDoc && (fromDoc.spell != null || fromDoc.day != null) ? fromDoc.day : directive?.maxDay ?? null;
  const bits = [spell != null ? `${spell}-over spells` : null, day != null ? `${day} a day` : null].filter(Boolean);
  return bits.length ? `${band === "open" ? "Open" : band} rule: ${bits.join(", ")}, for every bowler` : null;
}

// ── The day: pitch, in words ───────────────────────────

/**
 * The groundsman's report, in one line a captain reads on the bus: "firm,
 * green, even bounce, quick; helps seam". Null when it says nothing.
 * @param {{surface?: string | null, grass?: string | null, bounce?: string | null, pace?: string | null,
 *          favours?: string | null, notes?: string | null} | null | undefined} p
 */
export function pitchWords(p) {
  if (!p) return null;
  const grass = { bare: "bare", light: "light grass", covered: "good grass cover", green: "green" }[/** @type {string} */ (p.grass)] ?? null;
  const bits = [p.surface ?? null, grass, p.bounce ? `${p.bounce} bounce` : null, p.pace ? `${p.pace} pace` : null,
    p.favours && p.favours !== "even" ? `favours ${p.favours}` : p.favours === "even" ? "an even contest" : null];
  const line = bits.filter(Boolean).join(", ");
  return [line || null, p.notes?.trim() || null].filter(Boolean).join(". ") || null;
}

/** "1st", "2nd", "3rd", "4th" … @param {number} n */
export const ordinal = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

// ── Matchups, by bowling type only (D8) ────────────────

/**
 * Pace or spin, from the bowling style a bowler's record carries ("Right-arm
 * fast-medium", "Left-arm orthodox", "S", "F"). Null where it cannot be said:
 * a row the screen cannot name a type for is a row it does not offer.
 * @param {string | null | undefined} style
 * @returns {"pace" | "spin" | null}
 */
export function bowlingType(style) {
  const s = String(style ?? "").trim().toLowerCase();
  if (!s) return null;
  if (/spin|break|orthodox|googly|chinaman|wrist|finger/.test(s)) return "spin";
  if (/fast|medium|seam|pace|quick|swing/.test(s)) return "pace";
  if (s === "s") return "spin";
  if (s === "f" || s === "m" || s === "p") return "pace";
  return null;
}

/**
 * One batter against bowling like his: the `matchups` read's rows (which name
 * only bowlers the reader may read) folded by pace and spin, and nothing that
 * names a bowler. Types with no ball faced are not drawn.
 * @param {{bowlingStyle?: string | null, balls: number, runs: number, dismissals: number}[]} rows
 * @returns {{type: "pace" | "spin", balls: number, runs: number, out: number}[]}
 */
export function matchupTypes(rows) {
  /** @type {Record<string, {type: "pace" | "spin", balls: number, runs: number, out: number}>} */
  const by = {};
  for (const r of rows ?? []) {
    const type = bowlingType(r.bowlingStyle);
    if (!type || !(r.balls > 0)) continue;
    const t = (by[type] ??= { type, balls: 0, runs: 0, out: 0 });
    t.balls += r.balls; t.runs += r.runs; t.out += r.dismissals ?? 0;
  }
  return ["pace", "spin"].map((k) => by[k]).filter(Boolean);
}

/** "42 off 31 balls, out twice" @param {{balls: number, runs: number, out: number}} t */
export function matchupWords(t) {
  const out = t.out === 0 ? "not out" : t.out === 1 ? "out once" : `out ${t.out} times`;
  return `${t.runs} off ${t.balls} ball${t.balls === 1 ? "" : "s"}, ${out}`;
}

/**
 * The S5 card's first line, "R Pillay v pace · 36 balls · 42 runs · not out":
 * one function, so a coaching point that stood on it is re-derived in the
 * same words (GA-I27 C-D5) and the two can be compared.
 * @param {string} name @param {{type: string, balls: number, runs: number, out: number}} t
 */
export function matchupLine(name, t) {
  const n = (/** @type {number} */ k, /** @type {string} */ one) => `${k} ${one}${k === 1 ? "" : "s"}`;
  return `${name} v ${t.type} · ${n(t.balls, "ball")} · ${n(t.runs, "run")} · ${t.out === 0 ? "not out" : t.out === 1 ? "out once" : `out ${t.out} times`}`;
}

/** The figures back out of matchupLine()'s words, or null. @param {string | null | undefined} line */
export function matchupFigures(line) {
  const m = /\bv (pace|spin) · (\d+) balls? · (\d+) runs? · (not out|out once|out (\d+) times)$/.exec(String(line ?? ""));
  if (!m) return null;
  return { type: m[1], balls: Number(m[2]), runs: Number(m[3]), out: m[4] === "not out" ? 0 : m[4] === "out once" ? 1 : Number(m[5]) };
}

// ── What the tab never says (§4) ───────────────────────

/**
 * The words that would make the tab a leak: an injury, a fitness word, a
 * guideline, an availability, a reason, a win chance. The walk reads every
 * word of the tab against this; so does the unit test, against the screen's
 * own strings. "Couldn't load" is the one error phrase every screen says
 * (redesign slice 7), so the bare word "load" is refused except after it.
 */
export const NEVER_ON_THE_TAB =
  /injur|fitness|\bfit\b|physio|rehab|restrict|return date|guideline|workload|(?<!couldn't )\bload\b|wellness|available|unavailable|doubtful|availability|\breason|because|\bwhy\b|threat|probab|win chance|chance of winning/i;

// ── The match's terms, and the over story ──────────────

/**
 * The play conditions the events read gave the fold, in the shape the pad's
 * own words take (scorer/conditionsLine.jsx): the frozen document's play
 * part, its sources and its version's title. Null where the match has no
 * document (every match before SCRBRD-114) — and no cap line is then drawn.
 * @param {any} fold  the `fold` of GET /api/matches/:id/events
 */
export function termsOf(fold) {
  if (!fold?.conditions || typeof fold.conditions !== "object") return null;
  return { conditions: fold.conditions, sources: fold.conditionsSources ?? null,
           title: fold.conditionsTitle ?? null, version: fold.conditionsVersion ?? null, fixed: fold.conditionsFixed === true };
}

/**
 * The over story: each finished over of one innings in the commentary
 * generator's own words (deterministic; the over's summary line), newest
 * first. `limit` the last N overs, or all of them.
 * @param {{innings: number, over: number, kind: string, key: string, text: string, ball: number}[]} commentary
 * @param {number} innings
 * @param {number | null} [limit]
 * @returns {{key: string, over: number, text: string}[]}
 */
export function overStory(commentary, innings, limit = null) {
  const rows = commentaryByOver(commentary ?? []).filter((g) => g.innings === innings && g.end?.text)
    .map((g) => ({ key: g.key, over: g.over + 1, text: String(g.end.text) }));
  return limit == null ? rows : rows.slice(0, limit);
}

// ── The coach's plan (phase B, docs/design/SCRBRD-138_phaseB.md §5) ──

/** The most a plan may say: the route refuses more, and the composer counts to it (§5.1). */
export const PLAN_MAX = 1000;

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * "Thu" or "Thu 20:10" for an instant, on the SA clock (UTC+2, no summer
 * time), the way a byline reads: never a locale's guess at it.
 * @param {string | null | undefined} iso
 * @param {{ time?: boolean }} [o]
 */
export function planWhen(iso, { time = true } = {}) {
  const t = Date.parse(String(iso ?? ""));
  if (!Number.isFinite(t)) return null;
  const d = new Date(t + 2 * 3600e3);
  const day = DAYS[d.getUTCDay()];
  return time ? `${day} ${d.toISOString().slice(11, 16)}` : day;
}

/**
 * The title the screen makes for a plan, which is not the coach's to edit, so
 * the notice's first line is always the fixture (§5.1): "The plan: v Kearsney,
 * Sat 3 Oct".
 * @param {string} opponent  @param {number | null | undefined} startMs  the fixture's start
 */
export function planTitle(opponent, startMs) {
  const d = Number.isFinite(startMs) ? new Date(/** @type {number} */ (startMs) + 2 * 3600e3) : null;
  const when = d ? `, ${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : "";
  return `The plan: v ${String(opponent ?? "").trim() || "the opposition"}${when}`;
}

/**
 * @typedef {{ id: string, title: string, body: string, author: string | null, publishedAt: string | null, mine: boolean,
 *             noticeId: string | null, schoolId: string | null, teamCode: string | null,
 *             wasSent: boolean, urgency: string }} Plan
 */

/**
 * The `news` read's parameters for one fixture's plans: the read narrows to
 * that fixture (services/api/read/read-api.mjs), so a plan is found however
 * many newer posts the reader has, where the unnarrowed read is the newest
 * 100. Every screen that draws a fixture's plan reads with this.
 * @param {string | null | undefined} fixtureId
 * @returns {{ fixtureId: string } | null}
 */
export const planRead = (fixtureId) => (fixtureId ? { fixtureId } : null);

/**
 * The plans for a fixture among the `news` read's rows, newest first: those
 * with kind 'plan' and this fixture's id, and, where `side` names one, only
 * that side's (a fixture between two of one school's sides has a plan for each;
 * a reader who holds both ends reads both). Nothing here decides who may read
 * a plan: the read did, and a row it did not return is not here.
 * @param {any[] | null | undefined} rows  the adapted `news` rows (lib/live.js)
 * @param {string | null | undefined} fixtureId
 * @param {{ school: string | null, team: string | null } | null} [side]
 * @returns {Plan[]}
 */
function plansFor(rows, fixtureId, side = null) {
  if (!fixtureId) return [];
  return (rows ?? [])
    .filter((r) => r?.kind === "plan" && r.fixtureId === fixtureId
      && (!side || ((side.school == null || r.schoolId === side.school) && (side.team == null || r.teamCode === side.team))))
    .map((r) => ({ id: r.id, title: r.title, body: r.body, author: r.authorName ?? null, publishedAt: r.publishedAt ?? null, mine: r.mine === true,
                   noticeId: r.noticeId ?? null, schoolId: r.schoolId ?? null, teamCode: r.teamCode ?? null,
                   wasSent: r.wasSent === true, urgency: r.urgency ?? "low" }))
    .sort((a, b) => String(b.publishedAt ?? "9").localeCompare(String(a.publishedAt ?? "9")));
}

/**
 * THE live plan for a fixture (and side): sent, not withdrawn (a withdrawn
 * plan is its author's draft again and has no `publishedAt`), and so the one
 * the fixture screen, the captain's card and the Captain tab draw. Null when
 * there is none, and then nothing is drawn and no place held (captain.jsx).
 * @param {any[] | null | undefined} rows @param {string | null | undefined} fixtureId
 * @param {{ school: string | null, team: string | null } | null} [side]
 * @returns {Plan | null}
 */
export function planOf(rows, fixtureId, side = null) {
  return plansFor(rows, fixtureId, side).find((p) => p.publishedAt != null) ?? null;
}

/**
 * The reader's own unsent plan for a fixture (a draft he saved, or a plan he
 * withdrew): his alone, by the read's own policy, and only ever offered back to
 * him to send. There is no edit route, so it is sent as it is.
 * @param {any[] | null | undefined} rows @param {string | null | undefined} fixtureId
 * @param {{ school: string | null, team: string | null } | null} [side]
 * @returns {Plan | null}
 */
export function draftPlanOf(rows, fixtureId, side = null) {
  return plansFor(rows, fixtureId, side).find((p) => p.publishedAt == null && p.mine) ?? null;
}

/**
 * What the routes say when they refuse a plan, in words for the coach's screen
 * (and the refused words, when it is the list that refused). `e` is the
 * ApiError (lib/api.js): `code`, and `data` the refusal's own body. Nothing is
 * kept from the refusal but what is shown, and what the coach typed stays in
 * his field (the screen's, not this function's).
 * @param {any} e
 * @returns {{ code: string, message: string, words: { word: string, cls: string }[] }}
 */
export function planRefusal(e) {
  const code = String(e?.code ?? "failed");
  const d = e?.data ?? {};
  const max = Number.isFinite(d.max) ? d.max : PLAN_MAX;
  const said = {
    plan_exists: d.message || "The side already has a plan for this fixture.",
    body_too_long: `A plan is at most ${String(max).replace(/\B(?=(\d{3})+$)/g, " ")} characters. Nothing has been cut: shorten it and send again.`,
    fixture_not_this_side: "This fixture is not one your side plays in.",
    plan_fixed: "A plan that has been sent cannot be moved to another fixture. Withdraw it and write it again.",
    plan_needs_team_and_fixture: "A plan is for one side and one fixture.",
    fixture_only_for_plan: "Only a plan is tied to a fixture.",
    kind_invalid: "That kind of post is not known.",
    not_permitted: "You do not hold the tier a plan to the side needs.",
    no_such_draft: "That draft is not there any more.",
    plan_sent: d.message || "A plan that is out with the side is not changed. Withdraw it first: it comes back to you to change and send again.",
    plan_kept: d.message || "A plan that was sent is kept, so it cannot be deleted. You can change it and send it again.",
    no_such_notice: "That plan is not there any more.",
    title_required: "A plan needs a title.",
    body_required: "A plan needs something in it.",
  };
  if (code === "refused_words") {
    const words = Array.isArray(d.words) ? d.words.filter((w) => w && typeof w.word === "string") : [];
    return { code, words, message: d.message || "This can't go to the side with those words in it. Change the words and send again." };
  }
  return { code, words: [], message: /** @type {Record<string, string>} */ (said)[code] ?? "That did not go. Your words are still here: try again." };
}

/**
 * "Plan from Mr Dlamini · Thu": the captain's card line (§5.3). The news read
 * names a live plan's author to the plan's readers, pupils and parents
 * included (db/103's plan_author_name(), CSA SG-9). Where it has no name (the
 * author's account is gone), "Plan for the side · Thu": nothing is guessed
 * about who.
 * @param {Plan} p
 */
export const planLine = (p) => [p.author ? `Plan from ${p.author}` : "Plan for the side", planWhen(p.publishedAt, { time: false })].filter(Boolean).join(" · ");

/** "The plan · Mr Dlamini · Thu 20:10": the block's label (§5.2; the label role draws it in capitals). @param {Plan} p */
export const planLabel = (p) => ["The plan", p.author || null, planWhen(p.publishedAt)].filter(Boolean).join(" · ");
