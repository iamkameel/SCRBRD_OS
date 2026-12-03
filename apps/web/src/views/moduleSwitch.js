/**
 * The words and the checks for changing a feature switch (PLATFORM_CONTROLS
 * §4.1, D3, D4; db/178).
 *
 * Every change says why, in ten characters or more: the platform default on
 * or off, a school's grant, a revoke. A grant may end on a date: it lapses at
 * midnight Johannesburg on that day, and the module is off for that school
 * from then until a new grant is written. Nothing recorded in it is deleted.
 *
 * WHAT THIS DECIDES: nothing but whether to ask. The reason's ten characters
 * and the date's "after today" are checked here only to say so before the
 * round trip; the route asks again (services/api/write/scouting-api.mjs) and
 * the database's trigger asks the reason a third time.
 */

export const REASON_MIN = 10;

/** The client's own words, for what never reached the server. */
export const SWITCH_WORDS = Object.freeze({
  reason_required: "Say why, in ten characters or more. It is kept with the change.",
  until_in_the_past: "Choose an end date after today, or no end.",
  unreachable: "The server did not answer. Read the switches again before trying: it may or may not have changed.",
});

/**
 * Who reads a change's reason (Kameel, 2 Dec 2026, K3), said under the box:
 * a flag's is the platform's alone; a grant's note is in the control log,
 * where the school's auditor reads it, and never on the school's screen.
 */
export const REASON_READERS = Object.freeze({
  flag: "Only the platform reads this.",
  grant: "The school's auditor can read this in the control log. It is not shown on the school's screen.",
});

/** Who reads the reason a sheet asks for: a grant's or a revoke's note, or a flag's. */
export const reasonReaders = (/** @type {string} */ act) =>
  (act === "grant" || act === "revoke" ? REASON_READERS.grant : REASON_READERS.flag);

/** Every kind of space a reason may be padded with (db/181's control_reason_ok()). */
const SPACES = /[\s\u00A0\u1680\u2000-\u200D\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF]/g;

/** null when the reason will do; otherwise why not, in words. Counts letters, not spaces. */
export function reasonProblem(reason) {
  return String(reason ?? "").replace(SPACES, "").length < REASON_MIN ? SWITCH_WORDS.reason_required : null;
}

/**
 * Today in Johannesburg, as YYYY-MM-DD: the day the database calls sa_today().
 * @param {Date} [now]
 */
export function saToday(now = new Date()) {
  // en-CA formats a date as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}

/**
 * null when the end date will do (none, or a day after today); otherwise why
 * not, in words. Dates compare as YYYY-MM-DD strings.
 * @param {string | null | undefined} until @param {string} [today]
 */
export function untilProblem(until, today = saToday()) {
  if (!until) return null;
  return until > today ? null : SWITCH_WORDS.until_in_the_past;
}

/** The day after today, the earliest end a grant may have: the date field's min. */
export function earliestUntil(today = saToday()) {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December"];

/** "5 December 2026" for 2026-12-05: the database's words for the same day. */
export function dayWords(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ""));
  if (!m) return "";
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/**
 * What this school's grant says, for the pill on the row: null when there is
 * no grant row ("no grant" and "revoked" are different facts, ModulesView).
 * @param {{ school_granted?: boolean | null, grantUntil?: string | null, grantLapsed?: boolean }} r
 * @returns {{ text: string, tone: "granted" | "lapsed" | "revoked" } | null}
 */
export function grantLine(r) {
  if (r?.school_granted == null) return null;
  if (r.school_granted === false) return { text: "This school: revoked", tone: "revoked" };
  if (r.grantUntil && r.grantLapsed) return { text: `This school: lapsed on ${dayWords(r.grantUntil)}`, tone: "lapsed" };
  if (r.grantUntil) return { text: `This school: granted until ${dayWords(r.grantUntil)}`, tone: "granted" };
  return { text: "This school: granted, no end", tone: "granted" };
}

/**
 * Is this school's grant in force today? A lapsed grant is not: the button
 * offers a new grant, not a revoke.
 */
export const grantInForce = (r) => r?.school_granted === true && !r?.grantLapsed;

/**
 * The sheet's title (§4.1: "Grant {Module} to {School} · until {date} or
 * 'no end' · why").
 * @param {"default_on" | "default_off" | "grant" | "revoke"} act
 * @param {string} module @param {string} [school]
 */
export function sheetTitle(act, module, school) {
  switch (act) {
    case "default_on":  return `Turn ${module} on for every school`;
    case "default_off": return `Turn ${module} off for every school`;
    case "grant":       return `Grant ${module} to ${school || "this school"}`;
    case "revoke":      return `Revoke ${module} at ${school || "this school"}`;
    default:            return module;
  }
}

/** The sheet's button. */
export function sheetAction(act) {
  return { default_on: "Turn on", default_off: "Turn off", grant: "Grant", revoke: "Revoke" }[act] ?? "Save";
}

/** What the sheet says before the fields, one sentence per act. */
export function sheetIntro(act) {
  switch (act) {
    case "default_on":  return "Every school gets it unless the platform revoked it there, or the school hid it.";
    case "default_off": return "Every school loses it unless the platform granted it there. Nothing recorded in it is deleted.";
    case "grant":       return "It is on for this school until the end date, or until it is revoked. At the end it switches off by itself, and the office is told 14 days before and on the day.";
    case "revoke":      return "It is off for this school from now. Nothing recorded in it is deleted; it is shown again when it is granted again.";
    default:            return "";
  }
}

/**
 * The checks the sheet makes before sending: words for the first problem, or
 * null. `until` is asked about only for a grant.
 */
export function sheetProblem(act, { reason, until } = {}, today = saToday()) {
  return reasonProblem(reason) ?? (act === "grant" ? untilProblem(until, today) : null);
}

/**
 * The request a sheet sends.
 * @returns {{ path: string, body: Record<string, unknown> }}
 */
export function sheetRequest(act, key, { schoolId, reason, until } = {}) {
  const why = String(reason ?? "").trim();
  const k = encodeURIComponent(key);
  if (act === "default_on" || act === "default_off") {
    return { path: `/api/admin/features/${k}`, body: { enabled: act === "default_on", reason: why } };
  }
  return { path: `/api/admin/modules/${k}/grant`,
           body: { schoolId, granted: act === "grant", reason: why, until: act === "grant" && until ? until : null } };
}

/** A refusal in words: the route's own sentence, or what we know without it. */
export function switchRefusal(e) {
  if (e?.detail) return e.detail;
  if (e?.code === "feature_locked") return "That feature is locked by the platform and cannot be granted.";
  if (e?.status === 403) return "You cannot change that switch.";
  if (e?.code && SWITCH_WORDS[e.code]) return SWITCH_WORDS[e.code];
  if (e?.status) return `That switch did not change (${e.code || e.status}).`;
  return SWITCH_WORDS.unreachable;
}
