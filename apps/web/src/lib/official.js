/**
 * The official result, in words (docs/design/OFFICIAL_RESULT.md D11, §2).
 *
 * The state is the server's alone — GET /api/matches/:id/official for a
 * reader of the fixture, the public result's `official` for the signed-out
 * page — both read off db/114's match_official_state(): a confirmation pinned
 * to the log's head and the result's hash, so a correction makes the result
 * provisional again by itself. This module only says it: which StateLabel
 * kind, and the short line after it. Nothing here decides a state.
 *
 * Two audiences, and only staff see two of the words:
 *   the public and a family   "Provisional", "Provisional · corrected 18:42",
 *                             "Official result · confirmed 20:15, 11 Oct" —
 *                             the time only, team-level, never who, never a
 *                             reason, never "under review" (Q3)
 *   staff                     the role word ("confirmed by the organiser"),
 *                             the dispute ("disputed by Westville Boys' High
 *                             1XI, 12 Oct · under review"), what a provisional
 *                             result waits on, and "was official … reopened …"
 *
 * Decided 2 Dec 2026 (Kameel; db/182): "Umpires confirm the result and
 * publish." The appointed umpire's confirmation stands but is not yet
 * official: staff read "Provisional · confirmed by the umpire, 20:15 ·
 * awaiting the director of sport"; the director of sport (the organiser for a
 * competition) acknowledges it, and then it is "Official result". 48 hours
 * after the finish, unacknowledged, staff read "Pending · awaiting the
 * director's confirmation"; the public and a family keep "Provisional" (the
 * server reads it to them so). What else the umpire is at the fixture ("also
 * coach of …") is staff words only.
 *
 * Pure, and small: the public bundle carries it.
 */

const HOUR = 3600e3;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const sa = (/** @type {number} */ ms) => new Date(ms + 2 * HOUR);

/**
 * "20:15" on the fixture's clock (SAST) when it is today there, else
 * "20:15, 11 Oct" (§2: "the date once it is not today").
 * @param {string | number | null | undefined} at  @param {number} [now]
 * @returns {string | null}
 */
export function whenWords(at, now = Date.now()) {
  const ms = typeof at === "number" ? at : at ? Date.parse(at) : NaN;
  if (!Number.isFinite(ms)) return null;
  const d = sa(ms), n = sa(now);
  const clock = d.toISOString().slice(11, 16);
  const sameDay = d.toISOString().slice(0, 10) === n.toISOString().slice(0, 10);
  return sameDay ? clock : `${clock}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** The role words D11 gives staff for who confirmed (confirmed_as). */
export const ROLE_WORDS = Object.freeze({
  organiser: "the organiser",
  home_school: "the home school",
  away_school: "the away school",
  platform: "the platform",
  // db/182: the fixture's appointed umpire.
  umpire: "the umpire",
});

/**
 * Whom a result waits on. A friendly: the home school's director of sport. A competition fixture: whom the
 * competition's own rules name, as the server reads them off the fixture's fixed conditions (`confirmedBy`, staff
 * only, results.confirmed_by, D4), else the organiser.
 * @param {{confirmedBy?: string | null} | null | undefined} o  GET /api/matches/:id/official
 * @param {boolean} competition  a competition fixture
 * @returns {"organiser" | "home" | "either" | "director"}
 */
export const waitsOn = (o, competition) => (!competition ? "director"
  : o?.confirmedBy === "home_school" ? "home" : o?.confirmedBy === "either_school" ? "either" : "organiser");

/** Who acknowledges (db/182), by waitsOn(). */
export const ACK_WORDS = Object.freeze({
  organiser: "awaiting the organiser",
  home: "awaiting the home school's director of sport",
  either: "awaiting either school's director of sport",
  director: "awaiting the director of sport",
});

/** The staff's word once 48 hours have passed unacknowledged (Kameel, 2 Dec 2026). */
export const PENDING_WORDS = Object.freeze({
  organiser: "awaiting the organiser's confirmation",
  home: "awaiting confirmation by the home school's director of sport",
  either: "awaiting confirmation by either school's director of sport",
  director: "awaiting the director's confirmation",
});

/** What a provisional result waits on, for staff (D6's blockers). */
export const BLOCK_WORDS = Object.freeze({
  innings_unsealed: "the scorer has not closed an innings yet",
  amendment_pending: "a correction is awaiting approval",
  ball_held: "the scorers' books are still to be settled",
});

/**
 * Who a finished result waits on, for staff (Kameel, 25 Nov: "Reword the line; keep the separation"). The
 * coach's confirm finishes the match; the official result stays with the competition's organiser, or for a
 * friendly the home school's director of sport (OFFICIAL_RESULT D2, D3); a competition whose rules let a school
 * confirm says so (D4). By waitsOn().
 */
export const WAITING_WORDS = Object.freeze({
  organiser: "Official result: waiting for the organiser",
  home: "Official result: waiting for the home school's director of sport",
  either: "Official result: waiting for either school's director of sport",
  director: "Official result: waiting for the director of sport",
  // Kameel, 25 Nov: to whoever may confirm it himself, by the same answer the Confirm button stands on (may.confirm).
  yours: "Official result: yours to confirm",
});

/** Why it was reopened, for staff (D9's reasons, and D14's withdrawal). */
const REOPENED_BY = Object.freeze({
  correction: "reopened by a correction",
  decision: "reopened by a decision on the result",
  status: "reopened when the match's status changed",
});

/**
 * The signed-out page's label for a result: null while the match is not
 * decided, else provisional or official, with the time.
 * @param {{official?: boolean, officialAt?: string | null, outcome?: string} | null | undefined} result  the public result
 * @param {string | null | undefined} status  the fixture's status
 * @param {number} [now]
 * @returns {{kind: "provisional" | "official", why: string | null} | null}
 */
export function publicOfficial(result, status, now = Date.now()) {
  if (!result || result.outcome === "in_progress" || status === "live" || status === "upcoming" || status === "scheduled") return null;
  if (result.official === true) {
    const w = whenWords(result.officialAt ?? null, now);
    return { kind: "official", why: w ? `confirmed ${w}` : null };
  }
  return { kind: "provisional", why: null };
}

/**
 * The Match Centre's label, from GET /api/matches/:id/official.
 * @param {any} o  the route's answer
 * @param {{home?: string | null, away?: string | null}} [names]  the sides' labels, for "disputed by …"
 * @param {number} [now]
 * @param {{finished?: boolean, competition?: boolean}} [fixture]  `finished`: the match has been finished (the
 *   coach's confirm, db/130); `competition`: it is a competition fixture. Only a finished one is reworded.
 * @returns {{kind: "provisional" | "review" | "official" | "pending", why: string | null, words?: string} | null}
 */
export function officialWords(o, names = {}, now = Date.now(), fixture = {}) {
  if (!o || !o.state || o.state === "not_finished") return null;
  const t = (/** @type {any} */ x) => whenWords(x, now);
  const acker = waitsOn(o, fixture.competition === true);
  const umpire = o.umpireAlso ? `the umpire (${o.umpireAlso})` : "the umpire";
  if (o.state === "official") {
    if (!o.staff) return { kind: "official", why: o.confirmedAt ? `confirmed ${t(o.confirmedAt)}` : null };
    if (o.confirmedAs === "umpire") {
      return { kind: "official", why: [`confirmed by ${umpire}`, `acknowledged ${t(o.acknowledgedAt ?? o.confirmedAt)}`].filter(Boolean).join(", ") };
    }
    const who = ROLE_WORDS[/** @type {keyof typeof ROLE_WORDS} */ (o.confirmedAs)] ?? null;
    // db/182 (Kameel, 3 Dec 2026, F7): a director who coaches a side says so too.
    const also = o.umpireAlso ? ` (${o.umpireAlso})` : "";
    return { kind: "official", why: [who ? `confirmed by ${who}${also}` : "confirmed", t(o.confirmedAt)].filter(Boolean).join(", ") };
  }
  // db/182: Pending is staff's alone (the server never gives it to anyone else).
  // A blocker's words, where one stands (F4, Kameel 3 Dec 2026: the server
  // never says Pending then; the words say what it waits on instead).
  const waits = BLOCK_WORDS[/** @type {keyof typeof BLOCK_WORDS} */ (o.blockedBy)];
  if (o.state === "pending" && o.staff) {
    const ump = o.umpireConfirmedAt ? `confirmed by ${umpire}, ${t(o.umpireConfirmedAt)} · ` : "";
    if (waits) return { kind: "provisional", why: `${ump}${waits}` };
    return { kind: "pending", why: `${ump}${PENDING_WORDS[acker]}` };
  }
  if (o.state === "under_review" && o.staff) {
    const by = o.disputedAs === "away_school" ? names.away : o.disputedAs === "home_school" ? names.home
      : ROLE_WORDS[/** @type {keyof typeof ROLE_WORDS} */ (o.disputedAs)] ?? null;
    return { kind: "review", why: [`disputed${by ? ` by ${by}` : ""}`, t(o.disputedAt)].filter(Boolean).join(", ") };
  }
  // Provisional (and, for anybody who is not staff, under review: the server
  // already says it so).
  const reopened = o.lapsedAt ?? o.withdrawnAt ?? null;
  // D11: a family reads "Provisional · corrected 18:42" for a result reopened
  // by a change to it; a withdrawn confirmation is not a correction, and the
  // server gives them no time for one.
  if (!o.staff) return { kind: "provisional", why: o.lapsedAt ? `corrected ${t(o.lapsedAt)}` : null };
  // db/182: the umpire has confirmed it; it waits on the director's acknowledgement.
  if (o.umpireConfirmedAt) {
    return { kind: "provisional", why: `confirmed by ${umpire}, ${t(o.umpireConfirmedAt)} · ${waits ?? ACK_WORDS[acker]}` };
  }
  if (reopened && o.wasOfficialAt) {
    const how = o.lapsedAt ? REOPENED_BY[/** @type {keyof typeof REOPENED_BY} */ (o.lapsedReason)] ?? "reopened" : "the confirmation was withdrawn";
    return { kind: "provisional", why: `was official ${t(o.wasOfficialAt)} · ${how} ${t(reopened)} · needs confirming again` };
  }
  // Finished, nothing in the way, and confirmed by nobody yet: say who it waits on, not "Provisional".
  if (!waits && fixture.finished) {
    return { kind: "provisional", why: null, words: WAITING_WORDS[o.may?.confirm === true ? "yours" : acker] };
  }
  return { kind: "provisional", why: waits ? waits : "awaiting confirmation" };
}
