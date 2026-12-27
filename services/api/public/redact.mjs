/**
 * SCRBRD — the public projection of a match's event log (SCRBRD-083 phase 1).
 *
 * docs/design/SCRBRD-083_public_pages.md §2.4. public_match_log() (db/59)
 * hands the API the fixture's events with every field named; this turns them
 * into what a signed-out browser may fold, and nothing else leaves:
 *
 *   PSEUDONYMS. Every player reference — the four id columns, a typed name in
 *   the payload, each squad member, the fielder, the retiring batter — becomes
 *   hmac(PUBLIC_PSEUDONYM_SECRET, match ‖ reference), 12 hex characters:
 *   stable within the match (the fold needs one id per boy on every event),
 *   different in every other match, and useless without the secret, which is
 *   an environment variable on the API and nowhere else — not in the code and
 *   not in the database. A typed name gets one the same way from the typed
 *   string, so the fold still tells two typed fielders apart. Every event's id
 *   (its idempotency key, which carries the scoring device's id) and every
 *   void's target get one too, from a separate domain, so a void still finds
 *   what it undoes.
 *
 *   LABELS. A squad member is {id, label, batHand}: the label is publicName()
 *   (packages/policy/src/public.mjs) over the facts public_match_people()
 *   returned, judged on the day served — "D Erasmus", or the position word
 *   for whichever squad he is in. The name columns never go further than the
 *   call. `people` maps a pseudonym to its name for exactly the boys who are
 *   named; nobody else is in it, so a boy without consent, a boy with a
 *   never-public mark, a boy whose school has names off and a typed name are
 *   the same absence (principle 3: "Batter" is one string).
 *
 *   WHERE THE BALL WENT, AS WORDS (SCRBRD-139; PUBLIC_DATA L7 as amended by
 *   Kameel, 2026-10-01). db/78 hands this process each ball's shot and the
 *   material of where it went (`place`: theta, radius, seg, its source). The
 *   log is folded here — packages/scoring's ballAreas(), the commentary's own
 *   walk and areaOf() — and each ball gets `area`, the word its line says
 *   ("cover", "deep mid-wicket", "first slip"). `place` is then gone: no
 *   kind lists it, so it is never copied, cached or sent, and neither is any
 *   coordinate. The page's commentary composes "driven through cover for
 *   four" from `shot` and `area` with the same generator the signed-in Match
 *   Centre uses, so the two say one string for one ball.
 *
 *   THE ALLOWLIST. PUBLIC_EVENT_FIELDS names, per event kind, every field that
 *   may be emitted; a kind not listed is dropped whole (a new kind reaches the
 *   public only when somebody lists it), and every kept field passes its own
 *   check — a dismissal must be a canonical one, a penalty reason a code from
 *   the closed list, a number a number. Reasons that are about a boy's body or
 *   conduct never pass: a bowler change's reason (injured, suspended) is not
 *   on the list, and a retirement that is not a dismissal says "not out",
 *   whatever the scorer recorded ("hurt" is N2).
 *
 * PURE apart from the HMAC. The facts come from the database; the day comes
 * from the database; no clock is read here.
 */
import { createHmac } from "node:crypto";
import { publicName, POSITION_LABELS } from "@scrbrd/policy/public";
import {
  BALL_TYPE, DISMISSALS, INNINGS_END_REASON, NB_RUNS_VALUES, NB_TYPES, RUN_OUT_ENDS,
  FACES_NEXT_VALUES, NOT_IN_OVER, UMPIRES_COUNT, OVER_CALL, PENALTY_REASONS, RETIRE_REASON, CARD_END_REASON, CARD_HOW_OUT,
  superOverNumber,
  STOP_REASONS,
  ballAreas, AREA_WORDS, SHOT_WORDS, hitForNone,
} from "@scrbrd/scoring";

/**
 * Per event kind, every field a public event may carry beyond the common
 * five (kind, innings, seq, id, clientTs). Pinned by
 * services/api/public/public.test.mjs; the design's table (§2.4) is the
 * source, finalised against events.mjs and what the fold reads.
 *
 * A ball's `shot` (an id SHOT_WORDS has words for) and `area` (a word of
 * AREA_WORDS, made here from db/78's `place`) are kept: the commentary names
 * the shot and where it went (L7 as amended, SCRBRD-139). `hit` is only ever
 * true: he hit it and took no run (db/246), so the over shows 0 and not a dot.
 *
 * Dropped by not being here: `place` itself, and every ball's contact,
 * trajectory, seg, zone, bowlerApproach, theta, radius and placement fields
 * (L7 — no coordinate reaches a browser; the team's sectors are
 * public_shot_sectors()); a bowler change's reason; the twelfth man (a team
 * sheet, A7); an innings' declared capture profile; a void's reason;
 * `bowler_suspended` whole (Law 41 against one boy is N3).
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const PUBLIC_EVENT_FIELDS = Object.freeze({
  // superOver: the nth super over (SCRBRD-114 phase 3b, db/71) — a number.
  innings_start: Object.freeze(["battingTeam", "bowlingTeam", "teamKey", "bowlingTeamKey", "squad", "bowlingSquad", "overs", "target",
                                "superOver",
                                // Law 13.4 (db/218): whether the squad is the side its coach named
                                "side"]),
  batters:       Object.freeze(["striker", "nonStriker", "captainConsent"]),
  bowler:        Object.freeze(["bowler"]),
  ball:          Object.freeze(["type", "value", "striker", "nonStriker", "bowler", "dismissal", "fielder", "dismissed",
                                "freeHit", "nbRuns", "nbType", "outAt", "facesNext", "notInOver",
                                // db/121 (the Laws audit F7): runs that did not reach the boundary
                                "boundary",
                                // SCRBRD-139 (db/78): the shot, and where it went as a word
                                "shot", "area",
                                // db/246: only ever true, a ball he hit and took no run from (0, not a dot)
                                "hit"]),
  penalty:       Object.freeze(["runs", "toBattingTeam", "reason"]),
  retire:        Object.freeze(["batter", "reason", "type", "dismissal"]),
  innings_end:   Object.freeze(["reason", "confirmed"]),
  revision:      Object.freeze(["overs", "target", "reason", "par"]),
  // amendment: `true` on a void an approved amendment wrote (made here from its
  // key, "amendment:<id>"), so the page tells it from a scorer's undo. Never the id.
  // replacement, plan: the ball as it should have been, in the old one's place, and
  // what keeps the rest as it was bowled (correction.mjs; db/224), rebuilt field by
  // field below, every boy and every event by his and its pseudonym.
  void:          Object.freeze(["target", "amendment", "replacement", "plan"]),
  // An innings from a paper scorebook (SCRBRD-120, db/63): its card, every
  // figure checked and every ref pseudonymised (publicCard()). The typed
  // names, who checked and who confirmed, and a reviewer's note never reach
  // this projection: db/63 does not select them.
  innings_summary: Object.freeze(["card"]),
  // SCRBRD-130 R1 (db/73): rain. Why play stopped (a code from STOP_REASONS)
  // and when; never the scorer's note, which db/73 does not select.
  play_stopped:  Object.freeze(["reason", "at"]),
  play_resumed:  Object.freeze(["at"]),
  // The umpire's count of an over (Law 17.5), and how many bat (Law 13.4), db/218.
  // Who was absent is not here: db/218 does not select it.
  over_call:     Object.freeze(["call", "bowler"]),
  batting_side:  Object.freeze(["size", "last"]),
});

/** The fields every public event carries. */
export const PUBLIC_EVENT_COMMON = Object.freeze(["kind", "innings", "seq", "id", "clientTs"]);

/** The fields that name a player, and the position a stray one is shown as. */
const PLAYER_FIELDS = Object.freeze({
  striker: POSITION_LABELS.batter, nonStriker: POSITION_LABELS.batter, batter: POSITION_LABELS.batter,
  dismissed: POSITION_LABELS.batter, bowler: POSITION_LABELS.bowler, fielder: POSITION_LABELS.fielder,
});

/** The revision sheet's reasons (sheets.jsx), the only ones a public event keeps. */
const REVISION_REASONS = new Set(["rain", "bad light", "bad_light", "late start", "late_start", "ground unfit", "ground_unfit"]);
const END_REASONS = new Set(Object.values(INNINGS_END_REASON));
const BALL_TYPES = new Set(Object.values(BALL_TYPE));
/** A retirement that is a dismissal keeps its reason; any other says this. */
export const RETIRED_NOT_OUT = "not out";
const DISMISSAL_RETIREMENTS = new Set([RETIRE_REASON.OUT, RETIRE_REASON.TIMED_OUT]);

// ── Pseudonyms ──────────────────────────────────────────────────

/**
 * A player's pseudonym within one match. Twelve hex characters (48 bits):
 * collisions inside one match's thirty-odd references are not a concern.
 * @param {string} secret  PUBLIC_PSEUDONYM_SECRET
 * @param {string} matchId
 * @param {string} ref  a player id, or a name the scorer typed
 */
export function playerPseudonym(secret, matchId, ref) {
  if (!secret) throw new Error("a pseudonym needs the secret");
  return createHmac("sha256", secret).update(`player\u0000${matchId}\u0000${ref}`).digest("hex").slice(0, 12);
}

/**
 * An event's public id, from its idempotency key (which names the device
 * that scored it). A separate domain from a player's, so neither can be
 * mistaken for the other.
 * @param {string} secret @param {string} matchId @param {string} key
 */
export function eventPseudonym(secret, matchId, key) {
  if (!secret) throw new Error("a pseudonym needs the secret");
  return `e${createHmac("sha256", secret).update(`event\u0000${matchId}\u0000${key}`).digest("hex").slice(0, 15)}`;
}

// ── Labels ──────────────────────────────────────────────────────

/**
 * One row of public_match_people() (db/59).
 * @typedef {object} PersonRow
 * @property {string} player_id
 * @property {boolean} school_published
 * @property {{consents?: any[], neverPublic?: boolean, namesOff?: boolean, byTerms?: boolean, ownAdult?: boolean}} facts
 * @property {string | null} full_name
 * @property {string | null} surname
 * @property {string | null} known_as
 * @property {string} [served_on]
 * @property {"card"|"live"|null} [surface]
 *   public_name_surface() (db/155): the surface the page names for, by the
 *   fixture's status, or null while the per-surface rule is switched off.
 *   With it, the facts are public_name_facts()'s for that surface (§5.1)
 */

const NOBODY = "\u0000";

/**
 * What a public page shows for one reference: the name publicName() gives,
 * or null — a position, whichever position the caller shows. A reference
 * with no player row is a typed name (L6), and a player row whose facts are
 * missing names nobody (publicName() fails closed on a missing fact).
 * `initials` (the 18 Nov rule, PUBLIC_DATA after D4): a boy the rule does
 * not name comes back as his initial and the dots ("R ••••••") rather than
 * null, where the deployment has switched it on (server.mjs
 * PUBLIC_NAME_INITIALS). Off, this answers exactly what it did before.
 * @param {PersonRow | undefined} person
 * @param {string} on  YYYY-MM-DD, the day served
 * @param {{initials?: boolean}} [o]
 * @returns {string | null}
 */
export function nameFor(person, on, { initials = false } = {}) {
  if (!person) return null;
  const f = person.facts ?? {};
  // PUBLIC_BY_TERMS §6.2 (db/155): the surface the database named for this
  // read, `card` or `live` by the fixture's status, or none while the switch
  // is off, when the rule is the one it was before that design. No
  // byTermsAllowed: a match page is not opened to line 6 before slice 4.
  const surface = person.surface === "card" || person.surface === "live" ? person.surface : undefined;
  // Any other surface is one this page does not serve: fail closed, never the
  // old rule (whose yes would name him on card and live).
  if (person.surface != null && surface === undefined) return null;
  const shown = publicName({
    ...(surface ? { surface, byTerms: f.byTerms, ownAdult: f.ownAdult } : {}),
    on,
    fullName: person.full_name,
    surname: person.surname,
    knownAs: person.known_as,
    typed: false,
    schoolOnPlatform: true,
    schoolPublished: person.school_published === true,
    neverPublic: f.neverPublic,
    namesOff: f.namesOff,
    consents: f.consents,
    initials: initials === true,
    label: NOBODY,
  });
  return shown === NOBODY ? null : shown;
}

// ── The projection ──────────────────────────────────────────────

/**
 * One row of public_match_log() (db/59).
 * @typedef {object} LogRow
 * @property {number} seq
 * @property {number} innings
 * @property {string} kind
 * @property {string | null} ball_type
 * @property {number | null} value
 * @property {string | null} striker_id
 * @property {string | null} non_striker_id
 * @property {string | null} bowler_id
 * @property {string | null} dismissed_id
 * @property {string | null} dismissal
 * @property {string} event_key
 * @property {Date | string} client_ts
 * @property {Record<string, any> | null} detail
 */

/**
 * The public log.
 * @typedef {object} PublicLog
 * @property {Record<string, any>[]} events   in seq order
 * @property {Record<string, string>} people  pseudonym → name, for the named only
 * @property {number} last                    the last seq, for ?since=
 * @property {Set<string>} playerIds          the real ids behind it — for the cache's
 *                                            invalidation, NEVER sent
 */

/** @param {unknown} v */
const int = (v) => (typeof v === "number" && Number.isInteger(v) ? v : null);
/** @param {unknown} v */
const str = (v) => (typeof v === "string" && v.trim() ? v : null);
/** A team as the pad wrote it on innings_start: a code, a school's name. @param {unknown} v */
const team = (v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 120) : null);
/** @param {unknown} v @param {ReadonlySet<unknown>} set */
const oneOf = (v, set) => (typeof v === "string" && set.has(v) ? v : null);

/**
 * Where each ball went, as the word its commentary line says — or null. The
 * rows are folded as the log they are (real ids, db/78's `place` as the
 * placement fields the fold reads) by ballAreas(), the commentary's own walk,
 * so the word is the signed-in line's: a sector-era ball is read through the
 * hand of the batter the fold has on strike. A log the fold cannot read gives
 * no words, never an error: the page still shows "FOUR".
 * @param {LogRow[]} rows
 * @param {import("@scrbrd/scoring").FoldContext} ctx  the fixture's, as the page folds it
 * @returns {(string | null)[]}  by row
 */
export function areasOf(rows, ctx = {}) {
  const evs = rows.map((row) => {
    const { place, ...d } = /** @type {Record<string, any>} */ (row.detail ?? {});
    const p = place != null && typeof place === "object" ? place : {};
    /** @type {Record<string, any>} */
    const ev = { ...d, kind: row.kind, innings: int(row.innings) ?? 0, seq: Number(row.seq), id: String(row.event_key) };
    if (row.ball_type != null) ev.type = row.ball_type;
    if (row.value != null) ev.value = row.value;
    if (row.dismissal != null) ev.dismissal = row.dismissal;
    for (const [f, col] of /** @type {const} */ ([["striker", "striker_id"], ["nonStriker", "non_striker_id"], ["bowler", "bowler_id"], ["dismissed", "dismissed_id"]])) {
      if (row[col] != null) ev[f] = row[col];
    }
    if (typeof p.theta === "number") ev.theta = p.theta;
    if (typeof p.radius === "number") ev.radius = p.radius;
    if (typeof p.seg === "number") ev.seg = p.seg;
    if (typeof p.source === "string") ev.placementSource = p.source;
    return /** @type {import("@scrbrd/scoring").LogEvent} */ (/** @type {unknown} */ (ev));
  });
  try {
    const words = ballAreas(evs, { ctx });
    return evs.map((ev) => words.get(ev) ?? null);
  } catch {
    return evs.map(() => null);
  }
}

/**
 * Project the log. `rows` from public_match_log(), `people` from
 * public_match_people(), `on` the day the database says it is, `ctx` the
 * fixture's fold context (its start, format and frozen conditions: the
 * header's), so the words for where a ball went come from the same fold the
 * page runs.
 * `initials`: the 18 Nov rule, as nameFor() takes it; a boy it gives "R ••••••"
 * is in `people` under that label, so the page draws it and decides nothing.
 * @param {{rows: LogRow[], people: PersonRow[], secret: string, matchId: string, on: string,
 *          ctx?: import("@scrbrd/scoring").FoldContext, initials?: boolean}} o
 * @returns {PublicLog}
 */
export function projectLog({ rows, people, secret, matchId, on, ctx = {}, initials = false }) {
  /** @type {Map<string, PersonRow>} */
  const byId = new Map(people.map((p) => [String(p.player_id).toLowerCase(), p]));
  /** @type {Record<string, string>} */
  const named = {};
  /** @type {Set<string>} */
  const playerIds = new Set();

  /**
   * A reference → its pseudonym; recorded in `people` when he is named.
   * @param {unknown} ref @returns {string | null}
   */
  const who = (ref) => {
    if (typeof ref !== "string" || !ref.trim()) return null;
    const key = ref.trim();
    const person = byId.get(key.toLowerCase());
    const p = playerPseudonym(secret, matchId, person ? person.player_id : key);
    if (person) {
      playerIds.add(person.player_id);
      const name = nameFor(person, on, { initials });
      if (name) named[p] = name;
    }
    return p;
  };

  /**
   * A squad as innings_start carries it (objects, or bare ids and typed
   * names) → [{id, label, batHand}].
   * @param {unknown} squad @param {string} position
   */
  const squadOf = (squad, position) => (Array.isArray(squad) ? squad : []).flatMap((m) => {
    const ref = m != null && typeof m === "object" ? m.id : m;
    const id = who(ref);
    if (!id) return [];
    const hand = m != null && typeof m === "object" ? (m.batHand ?? m.batting_style ?? m.battingStyle) : null;
    /** @type {Record<string, string>} */
    const out = { id, label: named[id] ?? position };
    // Q7: the batting hand stays (the wheel's orientation; on every broadcast).
    if (typeof hand === "string" && /^[lr]/i.test(hand)) out.batHand = /^l/i.test(hand) ? "L" : "R";
    return [out];
  });

  // The words first; the placement they were made from goes no further.
  const areas = areasOf(rows, ctx);
  /** @type {Record<string, any>[]} */
  const events = [];
  let last = 0;
  for (const [i, row] of rows.entries()) {
    last = Math.max(last, Number(row.seq) || 0);
    const fields = PUBLIC_EVENT_FIELDS[row.kind];
    if (!fields) continue;                            // a kind nobody listed
    const { place: _place, ...d } = /** @type {Record<string, any>} */ (row.detail ?? {});
    /** @type {Record<string, any>} the candidate values, before each field's own check */
    const src = {
      ...d,
      area: areas[i],
      amendment: String(row.event_key).startsWith("amendment:") || undefined,
      type: row.ball_type, value: row.value, dismissal: row.dismissal,
      striker: row.striker_id ?? d.striker, nonStriker: row.non_striker_id ?? d.nonStriker,
      bowler: row.bowler_id ?? d.bowler, dismissed: row.dismissed_id ?? d.dismissed,
    };
    /** @type {Record<string, any>} */
    const ev = {
      kind: row.kind,
      innings: int(row.innings) ?? 0,
      seq: Number(row.seq),
      id: eventPseudonym(secret, matchId, String(row.event_key)),
      clientTs: new Date(row.client_ts).getTime(),
    };
    for (const f of fields) {
      const v = keep(row.kind, f, src, { who, squadOf, secret, matchId });
      if (v !== undefined) ev[f] = v;
    }
    events.push(ev);
  }
  return { events, people: named, last, playerIds };
}

/**
 * One field of one event, checked — or undefined, and it is not emitted.
 * @param {string} kind @param {string} f @param {Record<string, any>} src
 * @param {{who: (ref: unknown) => string | null, squadOf: (s: unknown, position: string) => Record<string, string>[], secret: string, matchId: string}} ctx
 * @returns {any}
 */
function keep(kind, f, src, ctx) {
  const { who, squadOf, secret, matchId } = ctx;
  const v = src[f];
  if (Object.hasOwn(PLAYER_FIELDS, f)) return who(v) ?? undefined;
  switch (f) {
    case "squad":          return squadOf(v, POSITION_LABELS.batter);
    case "bowlingSquad":   return squadOf(v, POSITION_LABELS.bowler);
    case "battingTeam": case "bowlingTeam": case "teamKey": case "bowlingTeamKey":
      return team(v) ?? undefined;
    case "overs": case "runs": case "value": case "size":
      return int(v) ?? undefined;
    case "superOver":      return superOverNumber(v) ?? undefined;
    // SCRBRD-130 R1: the umpires' par; a stop's or resumption's time (epoch ms).
    case "par": case "at":
      return int(v) ?? undefined;
    case "toBattingTeam": case "freeHit":
      return typeof v === "boolean" ? v : undefined;
    // Only ever false: runs that did not reach the rope (boundaryHit()).
    case "boundary":
      return v === false ? false : undefined;
    case "captainConsent": case "last":
      return v === true ? true : undefined;
    case "type":
      if (kind === "retire") return v === BALL_TYPE.WICKET ? v : undefined;
      return oneOf(v, BALL_TYPES) ?? undefined;
    case "dismissal":      return oneOf(v, DISMISSALS) ?? undefined;
    case "nbRuns":         return oneOf(v, NB_RUNS_VALUES) ?? undefined;
    case "nbType":         return oneOf(v, NB_TYPES) ?? undefined;
    case "outAt":          return oneOf(v, RUN_OUT_ENDS) ?? undefined;
    case "facesNext":      return oneOf(v, FACES_NEXT_VALUES) ?? undefined;
    case "notInOver":      return v === UMPIRES_COUNT ? v : oneOf(v, NOT_IN_OVER) ?? undefined;
    case "call":           return v === OVER_CALL.OVER || v === OVER_CALL.ONE_MORE ? v : undefined;
    case "side":           return v === "named" || v === "listed" ? v : undefined;
    case "confirmed": {
      if (v == null || typeof v !== "object") return undefined;
      return { runs: int(v.runs), wickets: int(v.wickets), balls: int(v.balls) };
    }
    case "reason": {
      if (kind === "penalty") return oneOf(v, PENALTY_REASONS) ?? null;
      if (kind === "innings_end") return oneOf(v, END_REASONS) ?? null;
      if (kind === "revision") return typeof v === "string" && REVISION_REASONS.has(v.toLowerCase()) ? v : undefined;
      if (kind === "play_stopped") return oneOf(v, STOP_REASONS) ?? undefined;   // SCRBRD-130 R1
      if (kind === "retire") {
        // A dismissal (retired out, timed out) keeps its reason; anything
        // else is "not out", whatever was recorded — "hurt" is N2.
        return src.type === BALL_TYPE.WICKET && DISMISSAL_RETIREMENTS.has(v) ? v : RETIRED_NOT_OUT;
      }
      return undefined;
    }
    case "target":
      if (kind === "void") return str(v) ? eventPseudonym(secret, matchId, v) : undefined;
      return int(v) ?? undefined;
    case "card":
      return kind === "innings_summary" ? publicCard(v, who) : undefined;
    // SCRBRD-139: a shot the commentary has words for, and where it went as
    // one of the words areaOf() can say. Anything else, nothing.
    // A correction's ball comes with how the bat met it: the word it always was, as
    // db/246 makes a row's (a miss is "missed", never the stroke he missed it with).
    case "shot": {
      const said = Object.hasOwn(MET_AS_SHOT, src.contact ?? "") ? MET_AS_SHOT[src.contact] : v;
      return kind === "ball" && typeof said === "string" && Object.hasOwn(SHOT_WORDS, said) ? said : undefined;
    }
    case "hit":
      return kind === "ball" && hitForNone(src) ? true : undefined;
    case "amendment":
      return kind === "void" && v === true ? true : undefined;
    case "replacement":
      return kind === "void" && v != null && typeof v === "object" ? some("ball", REPLACED, v, ctx) : undefined;
    case "plan": {
      if (kind !== "void" || v == null || typeof v !== "object") return undefined;
      const key = (/** @type {unknown} */ id) => eventPseudonym(secret, matchId, String(id));
      return {
        skip: (Array.isArray(v.skip) ? v.skip : []).map(key),
        patch: Object.fromEntries(Object.entries(v.patch ?? {}).map(([id, p]) => [key(id), {
          ...some("ball", ["notInOver"], p, ctx), ...some("innings_end", p.confirmed ? ["reason", "confirmed"] : [], p, ctx), ...some("innings_start", ["target"], p, ctx),
          ...(p.pair ? { pair: some("batters", ["striker", "nonStriker"], p.pair, ctx) } : {}),
          ...(p.overCall === OVER_CALL.OVER || p.overCall === OVER_CALL.ONE_MORE ? { overCall: p.overCall } : {}),
        }])),
      };
    }
    case "area":
      return kind === "ball" && typeof v === "string" && AREA_WORDS.has(v) ? v : undefined;
    default:
      return undefined;                               // listed but unknown: never emitted
  }
}

/** What a correction may say of a ball that the public page may read. */
/** How the bat met it, said as the shot, where the page is told no more (L7). @type {Readonly<Record<string, string>>} */
const MET_AS_SHOT = Object.freeze({ beat: "missed", body: "hit_body", outside_edge: "outside_edge", inside_edge: "inside_edge", top_edge: "top_edge" });
const REPLACED = ["type", "value", "dismissal", "dismissed", "fielder", "outAt", "nbRuns", "nbType", "boundary", "facesNext", "notInOver", "shot", "hit"];
/** Some fields of an object, each checked as that kind of event's. @param {string} kind @param {readonly string[]} fields @param {any} src @param {any} ctx */
function some(kind, fields, src, ctx) {
  /** @type {Record<string, any>} */ const out = {};
  for (const f of fields) { const v = keep(kind, f, src, ctx); if (v !== undefined) out[f] = v; }
  return out;
}

/** "47.3" as a book writes overs, or null. @param {unknown} v */
const overs = (v) => (typeof v === "string" && /^\d{1,3}(\.[0-5])?$/.test(v) ? v : null);
const SIDES = new Set(["home", "away"]);
const CARD_ENDINGS = new Set(Object.keys(CARD_END_REASON));

/**
 * A scorebook card, rebuilt field by field from the fields a card has
 * (summary.mjs), each checked: every ref — a boy's id or a typed key — as its
 * pseudonym in this match (a typed key names nobody, so the page shows a
 * position), every figure a whole number or null (never nought for a
 * missing one), a recorded difference as its runs alone. A field the card
 * has no place for is not copied, whatever the row carried.
 * @param {unknown} v
 * @param {(ref: unknown) => string | null} who
 * @returns {Record<string, any> | undefined}
 */
function publicCard(v, who) {
  if (v == null || typeof v !== "object" || Array.isArray(v)) return undefined;
  const c = /** @type {Record<string, any>} */ (v);
  /** @param {unknown} a */
  const list = (a) => (Array.isArray(a) ? a.filter((x) => x != null && typeof x === "object") : []);
  const x = c.extras != null && typeof c.extras === "object" ? c.extras : {};
  return {
    v: 1, innings: int(c.innings), battingSide: oneOf(c.battingSide, SIDES),
    batting: list(c.batting).map((b) => ({
      order: int(b.order), ref: who(b.ref), howOut: oneOf(b.howOut, CARD_HOW_OUT),
      fielderRef: who(b.fielderRef), bowlerRef: who(b.bowlerRef),
      runs: int(b.runs), balls: int(b.balls), fours: int(b.fours), sixes: int(b.sixes),
    })),
    didNotBat: (Array.isArray(c.didNotBat) ? c.didNotBat : []).map(who).filter((r) => r != null),
    bowling: list(c.bowling).map((b) => ({
      ref: who(b.ref), overs: overs(b.overs), maidens: int(b.maidens), runs: int(b.runs), wickets: int(b.wickets),
      wides: int(b.wides), noBalls: int(b.noBalls),
    })),
    extras: { byes: int(x.byes), legByes: int(x.legByes), wides: int(x.wides), noBalls: int(x.noBalls), penalty: int(x.penalty) },
    total: int(c.total), wickets: int(c.wickets), overs: overs(c.overs),
    fallOfWickets: list(c.fallOfWickets).map((f) => ({ wicket: int(f.wicket), score: int(f.score), ref: who(f.ref), over: overs(f.over) })),
    endReason: oneOf(c.endReason, CARD_ENDINGS),
    unreconciled: c.unreconciled != null && typeof c.unreconciled === "object" && int(c.unreconciled.runs) != null
      ? { runs: int(c.unreconciled.runs) } : null,
  };
}
