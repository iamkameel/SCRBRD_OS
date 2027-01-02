import { NEEDED, isCovered, keptError } from "../../lib/secondStep.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, readShared, signedIn } from "../../lib/api.js";
import { conditionsState, isMatchDay, withSwitches } from "../../lib/cockpit.js";
import { useFeatures } from "../../lib/features.js";
import { readOnce, readQuery } from "../../lib/live.js";
import { chooseSchoolFixtures, fixtureRows, groupByDay, headerOf, isQueueReader, liftExceptionRows, officeReader, officeRows, pastRows, resultRows, resultsReader } from "../../lib/queue.js";
import { isForbidden, isModuleOff } from "../../lib/readState.js";
import { nominationRows } from "../../lib/nomination.js";
import { reviewRows } from "../../lib/potm.js";
import { roleGrants } from "@scrbrd/policy/roles";
import { onBeat } from "../../lib/beat.js";

/**
 * THE QUEUE'S READS (match-day queue, phase A1; docs/design/GA-I09-I11_match_day_queue.md
 * §5 N2): the reads the cockpit already makes, once for each fixture the
 * school-wide screen draws, and the office's three, with nothing new asked of
 * the server. Each is a read that already exists and is asked only if the
 * reader's single assignment grants the panel that needs it; the database
 * decides again what comes back. Nothing here writes, and nothing here is
 * authority.
 *
 * Leaner than a cockpit per fixture on purpose: the school-wide rows are
 * counts, so the bowlers' week, the opposition, the notices and the lift
 * exceptions (a read the database logs) are not read at all. The lifts are read
 * only on the match day, for a reader who may count them, as the card does.
 *
 * A read that did not answer is `null` with its error beside it, not `[]`: a
 * rule over a failed read does not fire, and the screen says the read failed
 * (I08). A read the database refuses this reader, or a module the school has
 * switched off, is not a failure and says nothing.
 */

/** @param {string} resource @param {Record<string, string> | null} [params] @param {boolean} [fresh]  a Retry: not a shared answer @returns {Promise<{rows: any[] | null, error: string | null}>} */
/** The reads whose whole answer the step keeps back: a 0 in one would be false. Any other read that kept something shut and came back with no row is no answer either. */
const KEPT = new Set(["role_requests", "pupil_accounts_waiting", "guardian_terms_count"]);
async function ask(resource, params = null, fresh = false) {
  const r = await readOnce(resource, readQuery(params), { fresh });
  // Kept shut by the second sign-in step: no answer, never an answer of none.
  if (r.error === NEEDED || (!r.error && isCovered(r) && (KEPT.has(resource) || !r.rows.length))) return { rows: null, error: keptError(r) };
  if (isModuleOff(r) || (r.error && isForbidden(r))) return { rows: [], error: null };
  if (r.error) return { rows: null, error: String(r.error) };
  return { rows: r.rows, error: null };
}

const NOT_ASKED = Promise.resolve({ rows: /** @type {any[] | null} */ (null), error: /** @type {string | null} */ (null) });

/**
 * One fixture's reads.
 * @param {any} match  @param {NonNullable<ReturnType<typeof import("../../lib/queue.js").queueGate>>} gate
 * @param {boolean} lifts  @param {Promise<{rows: any[] | null, error: string | null}>} weather
 * @param {boolean} [fresh]  the fixture's Retry: asked of the server, not shared
 */
async function readFixture(match, gate, lifts, weather, fresh = false) {
  const p = gate.panels;
  const q = { matchId: match.id };
  /** @param {string} r @param {Record<string, string>} [o] */
  const askQ = (r, o = q) => ask(r, o, fresh);
  const off = match.calledOff === true;                  // called off: only what is still on record against it
  const [squad, readiness, trips, duties, weatherRead, conditions, liftRows] = await Promise.all([
    !off && (p.team || p.select) ? askQ("match_squad") : NOT_ASKED,
    !off && p.side ? askQ("readiness") : NOT_ASKED,
    p.bus ? askQ("trips") : NOT_ASKED,
    p.day ? askQ("match_duties") : NOT_ASKED,
    !off && p.day ? weather : NOT_ASKED,
    // The card's own read of the same (useCockpit) is the same question: asked once (api.js readShared).
    !off && p.day
      ? readShared(`/api/matches/${match.id}/playing-conditions`, { fresh }).then((r) => ({ state: conditionsState(r), error: /** @type {string | null} */ (null) }))
          .catch((e) => ({ state: conditionsState(null), error: String(e?.code || "unreachable") }))
      : null,
    !off && lifts && p.lifts
      ? api(`/api/matches/${match.id}/lifts/expected`).then((r) => ({ rows: r.rows ?? [], error: null })).catch((e) => ({ rows: null, error: String(e?.code || "unreachable") }))
      : NOT_ASKED,
  ]);
  return {
    reads: { squad: squad.rows, readiness: readiness.rows, trips: trips.rows, duties: duties.rows, weatherRows: weatherRead.rows,
      conditions: conditions?.state ?? null, lifts: liftRows.rows },
    errors: { squad: squad.error, readiness: readiness.error, trips: trips.error, duties: duties.error, weatherRows: weatherRead.error,
      conditions: conditions?.error ?? null, lifts: liftRows.error },
  };
}

/** How many of the "Later" fixtures one tap reveals (design §2.5: the next eight). */
export const LATER_STEP = 8;
const POOL = 4;

/**
 * The school-wide queue.
 *
 * `onOpen`: the queue as Today draws it, on opening the app, when nobody has tapped for it (EXPERIENCE_PASS Slice 5,
 * review S2). It leaves out the two reads the server logs against the people they name: the lifts expected on a
 * match day (lift_expected() logs each child's name, db/76) and the clearance register (its reference is a
 * restricted field). Their rows are reached by a tap, on To resolve, as before. A lift holder's bus row then says
 * the lifts are not counted (ruleS1), never a count it did not read; `registerOnTap` names the schools whose
 * register would have been read.
 *
 * @param {{matches: any[], assignments: any[] | null | undefined, now: number, onOpen?: boolean}} o
 */
export function useQueue({ matches, assignments, now, onOpen = false }) {
  // A panel whose module is switched off for this person is neither read nor drawn (lib/cockpit.js withSwitches).
  const { features } = useFeatures();
  const picks = useMemo(() => {
    const c = chooseSchoolFixtures(matches, assignments, now);
    const noTap = (/** @type {any} */ g) => (onOpen && g ? { ...g, panels: { ...g.panels, lifts: false, liftOffice: false } } : g);
    const sw = (/** @type {{match: any, gate: any}} */ p) => ({ ...p, gate: noTap(withSwitches(p.gate, features)) });
    return { inWindow: c.inWindow.map(sw), later: c.later.map(sw) };
  }, [matches, assignments, now, features, onOpen]);
  const officesHeld = useMemo(() => officeReader(assignments), [assignments]);
  const offices = useMemo(() => (onOpen ? officesHeld.map((o) => ({ ...o, may: { ...o.may, register: false } })) : officesHeld), [officesHeld, onOpen]);
  const registerOnTap = useMemo(() => (onOpen ? officesHeld.filter((o) => o.may.register).map((o) => o.school) : []), [officesHeld, onOpen]);
  const [laterShown, setLaterShown] = useState(0);
  const wanted = useMemo(() => [...picks.inWindow, ...picks.later.slice(0, laterShown)], [picks, laterShown]);

  const [byId, setById] = useState(/** @type {Record<string, {reads: Record<string, any>, errors: Record<string, string | null>}>} */ ({}));
  const [again, setAgain] = useState(/** @type {Record<string, number>} */ ({}));
  const started = useRef(/** @type {Map<string, string>} */ (new Map()));
  const alive = useRef(true);
  const weatherRead = useRef(/** @type {Promise<{rows: any[] | null, error: string | null}> | null} */ (null));
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    if (!signedIn()) return;
    const todo = wanted.filter((p) => started.current.get(p.match.id) !== String(again[p.match.id] ?? 0));
    if (!todo.length) return;
    for (const p of todo) started.current.set(p.match.id, String(again[p.match.id] ?? 0));
    // One weather read for all of them: it is the school's, not the fixture's.
    if (!weatherRead.current && todo.some((p) => p.gate.panels.day)) weatherRead.current = ask("weather", null, todo.some((p) => (again[p.match.id] ?? 0) > 0));
    const weather = weatherRead.current ?? NOT_ASKED;
    let i = 0;
    const worker = async () => {
      while (i < todo.length) {
        const p = todo[i++];
        // A fixture's Retry asks the server again; its first read shares the screen's answers.
        const out = await readFixture(p.match, p.gate, isMatchDay(p.match, now), weather, (again[p.match.id] ?? 0) > 0);
        if (alive.current) setById((s) => ({ ...s, [p.match.id]: out }));
      }
    };
    for (let w = 0; w < Math.min(POOL, todo.length); w++) worker();
  }, [wanted, again, now]);

  /** Read one fixture's reads again: the same questions, and the weather too. @param {string} matchId */
  const retry = useCallback((matchId) => { weatherRead.current = null; setAgain((a) => ({ ...a, [matchId]: (a[matchId] ?? 0) + 1 })); }, []);

  // ── The office's three reads ──
  const [office, setOffice] = useState(/** @type {{loaded: boolean, requests?: any[] | null, claims?: any[] | null, register: Record<string, any[] | null>, pupils?: Record<string, number | null>, parentLinks?: Record<string, any>, errors: Record<string, string | null>}} */ ({ loaded: false, register: {}, errors: {} }));
  const [officeAgain, setOfficeAgain] = useState(0);
  const needRequests = offices.some((o) => o.may.requests);
  const needClaims = offices.some((o) => o.may.claims);
  const registerKey = offices.filter((o) => o.may.register).map((o) => o.school).join(",");
  const pupilsKey = offices.filter((o) => o.may.pupils).map((o) => o.school).join(",");
  useEffect(() => {
    if (!signedIn() || !offices.length) return undefined;
    let cancelled = false;
    (async () => {
      const regSchools = offices.filter((o) => o.may.register).map((o) => o.school);
      const pupilSchools = offices.filter((o) => o.may.pupils).map((o) => o.school);
      const [requests, claims, ...more] = await Promise.all([
        needRequests ? ask("role_requests", null, officeAgain > 0) : NOT_ASKED,
        needClaims ? ask("sign_in_claims", null, officeAgain > 0) : NOT_ASKED,
        ...regSchools.map((s) => ask("clearance_register", { schoolId: s }, officeAgain > 0)),
        // db/176: a count per school, no name (pupil_accounts_waiting()).
        ...pupilSchools.map((s) => ask("pupil_accounts_waiting", { schoolId: s }, officeAgain > 0)),
        // db/216: is a parent link of the last seven days unread, and is it Friday.
        ...pupilSchools.map((s) => ask("parent_links_waiting", { schoolId: s }, officeAgain > 0)),
      ]);
      if (cancelled) return;
      const registers = more.slice(0, regSchools.length), waits = more.slice(regSchools.length, regSchools.length + pupilSchools.length);
      const links = more.slice(regSchools.length + pupilSchools.length);
      setOffice({ loaded: true, requests: requests.rows, claims: claims.rows,
        register: Object.fromEntries(regSchools.map((s, i) => [s, registers[i].rows])),
        pupils: Object.fromEntries(pupilSchools.map((s, i) => [s, waits[i].rows == null ? null : Number(waits[i].rows[0]?.n ?? 0)])),
        parentLinks: Object.fromEntries(pupilSchools.map((s, i) => [s, links[i].rows == null ? null : links[i].rows[0] ?? {}])),
        errors: { requests: requests.error, claims: claims.error, ...Object.fromEntries(regSchools.map((s, i) => [`register:${s}`, registers[i].error])),
                  ...Object.fromEntries(pupilSchools.map((s, i) => [`pupils:${s}`, waits[i].error])),
                  ...Object.fromEntries(pupilSchools.map((s, i) => [`parentLinks:${s}`, links[i].error])) } });
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needRequests, needClaims, registerKey, pupilsKey, officeAgain]);

  // The guardians' agreement, for Today's tile alone: two numbers a school, no name (guardian_terms_count). Its own
  // read, because it looks at every boy at the school: at a big one the queue would wait seconds for it.
  const [terms, setTerms] = useState(/** @type {Record<string, import("../../lib/officeTiles.js").TermsCount | undefined>} */ ({}));
  useEffect(() => {
    if (!signedIn() || !onOpen || !pupilsKey) return undefined;
    let cancelled = false;
    const schools = pupilsKey.split(",");
    setTerms(Object.fromEntries(schools.map((s) => [s, { reading: true }])));
    for (const s of schools) {
      ask("guardian_terms_count", { schoolId: s }, officeAgain > 0).then((r) => {
        if (!cancelled) setTerms((t) => ({ ...t, [s]: r.rows == null ? { error: r.error ?? "unreachable" } : r.rows[0] ?? undefined }));
      });
    }
    return () => { cancelled = true; };
  }, [pupilsKey, officeAgain, onOpen]);

  // ── OFFICIAL_RESULT (db/114): the results this reader may confirm or settle ──
  const wantsResults = resultsReader(assignments);
  const [resultsRead, setResultsRead] = useState(/** @type {{loaded: boolean, rows: any[] | null, error: string | null}} */ ({ loaded: false, rows: [], error: null }));
  const [resultsAgain, setResultsAgain] = useState(0);
  useEffect(() => {
    if (!signedIn() || !wantsResults) return undefined;
    let cancelled = false;
    // Shared (api.js readShared): Today's Needs you and any other part of the screen asking it ask once.
    readShared("/api/results/to-confirm", { fresh: resultsAgain > 0 })
      .then((d) => { if (!cancelled) setResultsRead({ loaded: true, rows: d?.rows ?? [], error: null }); })
      .catch((e) => { if (!cancelled) setResultsRead({ loaded: true, rows: null, error: String(e?.code || "unreachable") }); });
    return () => { cancelled = true; };
  }, [wantsResults, resultsAgain]);
  // Today left open hears that the umpire confirmed (lib/beat.js); a read that fails leaves the rows.
  useEffect(() => {
    if (!signedIn() || !wantsResults) return undefined;
    let cancelled = false;
    const stop = onBeat(() => {
      readShared("/api/results/to-confirm", { fresh: true })
        .then((d) => { if (!cancelled) setResultsRead({ loaded: true, rows: d?.rows ?? [], error: null }); }).catch(() => {});
    });
    return () => { cancelled = true; stop(); };
  }, [wantsResults, resultsAgain]);
  const results = useMemo(() => (!wantsResults ? null
    : resultsRead.loaded ? { loading: false, ...resultRows({ rows: resultsRead.rows, now, error: resultsRead.error }) }
      : { loading: true, rows: [], unread: [], open: 0, failed: 0 }), [wantsResults, resultsRead, now]);

  // ── RECOGNITION R7 (db/144): the captain's nominations this reader may decide ──
  // Asked of a reader one of whose assignments may decide Player of the Match
  // (layout only: nominations_to_decide() decides again what comes back).
  const wantsPotm = (assignments ?? []).some((/** @type {any} */ a) => !!a?.role && (a.subjects?.length ?? 0) === 0
    && roleGrants(a.role, "recognition.match.award"));
  // R10 (db/148): and the awards a scorecard correction moved, to the same
  // readers (recognition_reviews_open() decides again: the decider alone).
  /** @typedef {{rows: any[] | null, error: string | null}} PotmList */
  const [potmRead, setPotmRead] = useState(/** @type {{loaded: boolean, decide: PotmList, review: PotmList}} */
    ({ loaded: false, decide: { rows: [], error: null }, review: { rows: [], error: null } }));
  const [potmAgain, setPotmAgain] = useState(0);
  useEffect(() => {
    if (!signedIn() || !wantsPotm) return undefined;
    let cancelled = false;
    /** @param {string} path @returns {Promise<PotmList>} */
    const list = (path) => readShared(path, { fresh: potmAgain > 0 }).then((d) => ({ rows: d?.rows ?? [], error: null }))
      .catch((e) => ({ rows: null, error: String(e?.code || "unreachable") }));
    Promise.all([list("/api/player-of-match/to-decide"), list("/api/player-of-match/to-review")])
      .then(([decide, review]) => { if (!cancelled) setPotmRead({ loaded: true, decide, review }); });
    return () => { cancelled = true; };
  }, [wantsPotm, potmAgain]);
  const potm = useMemo(() => {
    if (!wantsPotm) return null;
    if (!potmRead.loaded) return { loading: true, rows: [], unread: [], open: 0, failed: 0 };
    const a = nominationRows({ rows: potmRead.decide.rows, now, error: potmRead.decide.error });
    const b = reviewRows({ rows: potmRead.review.rows, error: potmRead.review.error });
    return { loading: false, rows: [...a.rows, ...b.rows], unread: [...a.unread, ...b.unread], open: a.open + b.open, failed: a.failed + b.failed };
  }, [wantsPotm, potmRead, now]);

  // ── O6, on a tap: logged by the database, so never on opening ──
  const [lifts, setLifts] = useState(/** @type {Record<string, {loading: boolean, rows: ReturnType<typeof liftExceptionRows> | null, error: string | null}>} */ ({}));
  /** @param {string} school */
  const checkLifts = useCallback(async (school) => {
    setLifts((s) => ({ ...s, [school]: { loading: true, rows: null, error: null } }));
    try {
      const r = await api(`/api/lifts/exceptions?schoolId=${encodeURIComponent(school)}`);
      if (alive.current) setLifts((s) => ({ ...s, [school]: { loading: false, rows: liftExceptionRows(r.rows ?? []), error: null } }));
    } catch (/** @type {any} */ e) {
      if (alive.current) setLifts((s) => ({ ...s, [school]: { loading: false, rows: null, error: String(e?.code || "unreachable") } }));
    }
  }, []);

  const groupsOf = (/** @type {typeof picks.inWindow} */ list) => list.map((p) => fixtureRows({
    match: p.match, gate: p.gate, reads: byId[p.match.id]?.reads, errors: byId[p.match.id]?.errors, now }));
  const groups = useMemo(() => groupsOf(picks.inWindow), [picks, byId, now]);        // eslint-disable-line react-hooks/exhaustive-deps
  const laterGroups = useMemo(() => groupsOf(picks.later.slice(0, laterShown)), [picks, laterShown, byId, now]);   // eslint-disable-line react-hooks/exhaustive-deps
  const officeLists = useMemo(() => offices.map((o) => ({
    ...o,
    ...(office.loaded
      ? { loading: false, terms: terms[o.school], ...officeRows({ school: o.school, may: o.may, requests: o.may.requests ? office.requests ?? null : [], claims: o.may.claims ? office.claims ?? null : [],
          register: o.may.register ? office.register[o.school] ?? null : [],
          pupils: o.may.pupils ? office.pupils?.[o.school] ?? null : 0,
          parentLinks: o.may.pupils ? office.parentLinks?.[o.school] ?? null : {}, now,
          errors: { requests: office.errors.requests ?? null, claims: office.errors.claims ?? null, register: office.errors[`register:${o.school}`] ?? null,
                    pupils: office.errors[`pupils:${o.school}`] ?? null, parentLinks: office.errors[`parentLinks:${o.school}`] ?? null } }) }
      : { loading: true, rows: [], unread: [], open: 0, failed: 0 }),
  })), [offices, office, terms, now]);

  // The matches whose day has gone by with no result, for whoever may put them right. From the fixtures already read.
  const past = useMemo(() => {
    const p = pastRows({ matches, assignments, now, shown: new Set((results?.rows ?? []).map((r) => String(r.action?.matchId))) });
    return p.rows.length && !results?.loading ? p : null;
  }, [matches, assignments, now, results]);

  const header = useMemo(() => {
    const lists = [...officeLists, ...(results ? [results] : []), ...(potm ? [potm] : []), ...(past ? [past] : [])];
    const h = headerOf(groups, /** @type {any} */ (lists));
    return { ...h, loading: h.loading + officeLists.filter((o) => o.loading).length + (results?.loading ? 1 : 0) + (potm?.loading ? 1 : 0) };
  }, [groups, officeLists, results, potm, past]);

  return {
    /** Fixtures in the window, grouped by day then team. */
    days: useMemo(() => groupByDay(groups), [groups]),
    groups,
    /** The "Later" fold: how many are in it, which are drawn, and the taps. */
    later: { total: picks.later.length, first: picks.later[0]?.match ?? null, shown: laterShown, groups: laterGroups, days: groupByDay(laterGroups) },
    showLater: () => setLaterShown((n) => Math.min(picks.later.length, n + LATER_STEP)),
    hideLater: () => setLaterShown(0),
    offices: officeLists,
    /** Today's no-tap mode: the schools whose clearance register is read on To resolve, not here. */
    registerOnTap,
    header,
    retry,
    retryOffice: () => setOfficeAgain((n) => n + 1),
    /** OFFICIAL_RESULT: the results to confirm or settle, or null for a reader who stands behind none. */
    results,
    retryResults: () => setResultsAgain((n) => n + 1),
    /** RECOGNITION R7 and R10: the captain's nominations to decide and the corrected awards to review, or null for a reader who decides none. */
    potm,
    /** The matches whose day has gone by with no result, or null for none. */
    past,
    retryPotm: () => setPotmAgain((n) => n + 1),
    lifts,
    checkLifts,
    /** The reads made for one fixture in the window (null until read): Today's Needs you names his own side's boys from them. @param {string} id */
    readsOf: (id) => byId[id]?.reads ?? null,
    /** Is there anything this reader can be shown at all. */
    reader: isQueueReader(assignments),
  };
}
