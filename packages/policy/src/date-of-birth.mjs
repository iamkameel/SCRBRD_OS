/**
 * SCRBRD — how a pupil's date of birth is established, in one place.
 *
 * "A DOB / ID number is required for all players and officials. Age tracking
 * is vital." That decision has to hold at every door into the player table or
 * it holds at none of them, and there are three: the Add Player form, the bulk
 * CSV import, and whatever comes next. Three copies of the rule is three
 * chances for them to disagree, and the one that drifts is the one nobody
 * tests — the import, which is also the one that creates four hundred rows at
 * a time.
 *
 * WHY THIS MATTERS MORE THAN A FORM VALIDATION. The guardian rules now REFUSE
 * to link a parent to a child whose date of birth is unknown, because a link
 * with no end date is what they exist to prevent. So a boy entered without one
 * is a boy whose family cannot be given access at all — and the office does
 * not find out at the point they made the mistake, they find out weeks later
 * when a parent asks why they cannot see their son. The rule belongs upstream,
 * where the record is created.
 *
 * THE SLASH IN "DOB / ID NUMBER" IS AN OR, AND IT IS THE USEFUL READING. A
 * South African ID number's first six digits ARE the date of birth, so a
 * school that has the ID has the birthday whether or not anybody typed it
 * separately. Requiring both would be asking for the same fact twice; taking
 * either, and checking them against each other when both arrive, is the rule
 * that actually serves an office working from a class list.
 */
import { readSaId, bornFromSaId } from "./sa-id.mjs";

const YYYY_MM_DD = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A date of birth is read back at least as far as when this boy's school
 * career began. A school cannot enrol a newborn and a school sport pupil is
 * not fifty — this catches a fat-fingered year (2101, or 1901) rather than
 * policing an exact age band, which is the selection trigger's job.
 */
export const PLAUSIBLE_YEARS = Object.freeze({ min: 3, max: 25 });

// Officials are adults; the same check with a different window and a
// different reason, so the message a screen shows says "an official", not
// "a school pupil".
export const PLAUSIBLE_YEARS_OFFICIAL = Object.freeze({ min: 16, max: 90 });

/**
 * Establish a date of birth from what the office actually typed.
 *
 * @param {{born?: string|null, idNumber?: string|null}} input
 * @param {Date} [today]
 * @param {{plausible?: {min: number, max: number}, notPlausible?: string}} [window]
 *   the age band and refusal reason; defaults to a school pupil's
 * @returns {{ok: true, born: string, idNumber: string|null, source: "typed"|"id_number",
 *            warning?: string, reason?: undefined, field?: undefined}
 *         | {ok: false, reason: string, field: "born"|"id_number",
 *            born?: undefined, idNumber?: undefined, source?: undefined, warning?: undefined}}
 *
 * `source` says which of the two the date came from, so a caller can tell the
 * office "we took his birthday from the ID number" rather than appearing to
 * invent one.
 */
export function resolveBirthDate({ born, idNumber } = {}, today = new Date(),
                                 { plausible = PLAUSIBLE_YEARS, notPlausible = "born_not_plausible_for_a_school_pupil" } = {}) {
  const typed = born == null || born === "" ? null : String(born).trim();
  const id = idNumber == null || idNumber === "" ? null : String(idNumber).replace(/\s/g, "");

  if (typed === null && id === null) {
    return { ok: false, reason: "date_of_birth_required", field: "born" };
  }

  let warning;
  let fromId = null;
  if (id !== null) {
    const read = readSaId(id, today);
    // Unreadable means unreadable — the wrong length, a non-digit, or six
    // leading digits that are not a date anybody was born on. There is no
    // salvaging that, and storing it would put a number in the most dangerous
    // column in the schema that nothing can ever check again.
    if (!read.ok) {
      return { ok: false, reason: "id_number_unreadable", field: "id_number" };
    }
    // A failed check digit is NOT a refusal, and that is deliberate rather
    // than lax. readSaId() is explicit that such a number "is still a number a
    // person can act on and the caller is the one who decides": the first six
    // digits carry the birthday and do not depend on the checksum, and older
    // and naturalised numbers do fail it. So it is surfaced for the office to
    // look at twice, and the record is not held hostage to it.
    if (read.checkDigitValid === false) warning = "id_number_check_digit_failed";
    fromId = bornFromSaId(id, today);
  }

  if (typed !== null && !YYYY_MM_DD.test(typed)) {
    return { ok: false, reason: "born_must_be_yyyy_mm_dd", field: "born" };
  }

  // Both given: they must agree. Two different birthdays for one child is not
  // a field to pick between — it is a sign that one of them belongs to
  // somebody else, and the office is the only one who can say which.
  if (typed !== null && fromId !== null && typed !== fromId) {
    return { ok: false, reason: "id_number_disagrees_with_date_of_birth", field: "id_number" };
  }

  const resolved = typed ?? fromId;
  const at = Date.parse(`${resolved}T00:00:00Z`);
  if (Number.isNaN(at)) {
    return { ok: false, reason: "born_must_be_yyyy_mm_dd", field: "born" };
  }
  const years = (today.getTime() - at) / (365.2425 * 86400000);
  if (!(years >= plausible.min && years <= plausible.max)) {
    return { ok: false, reason: notPlausible, field: typed ? "born" : "id_number" };
  }

  return {
    ok: true,
    // Not null: both-absent returned above, and a null here would have parsed
    // to NaN and been refused as not YYYY-MM-DD.
    born: /** @type {string} */ (resolved),
    idNumber: id,
    source: typed !== null ? "typed" : "id_number",
    ...(warning ? { warning } : {}),
  };
}

/** The office's words for each refusal, so three screens do not invent three. */
/** @type {Readonly<Record<string, string>>} */
export const BIRTH_DATE_MESSAGE = Object.freeze({
  date_of_birth_required:
    "A date of birth is required — type one, or give the ID number and we will read it from that.",
  born_must_be_yyyy_mm_dd: "A date of birth must be written as 2011-04-07.",
  born_not_plausible_for_a_school_pupil:
    `That date makes this person under ${PLAUSIBLE_YEARS.min} or over ${PLAUSIBLE_YEARS.max}. Check the year.`,
  born_not_plausible_for_an_official:
    `That date makes this official under ${PLAUSIBLE_YEARS_OFFICIAL.min} or over ${PLAUSIBLE_YEARS_OFFICIAL.max}. Check the year.`,
  id_number_unreadable: "That ID number is not thirteen digits starting with a date of birth.",
  id_number_disagrees_with_date_of_birth:
    "The ID number carries a different date of birth to the one typed. One of them belongs to somebody else.",
  id_number_check_digit_failed:
    "Saved, but that ID number fails its own check digit — worth reading back against the document.",
  // db/172's own refusals, which the database makes whoever writes: a date
  // that disagrees with the ID number already on his record, and a recorded
  // date changed by anyone but the school office.
  born_correction_is_the_office:
    "Only the school office may change a date of birth already on his record.",
  id_number_change_is_the_office:
    "Only the school office may change an ID number already on his record.",
  born_in_future: "A date of birth cannot be in the future.",
  // A correction carries its reason (Kameel, 25 Nov 2026).
  reason_required: "Say why you are correcting it, for example \"birth certificate seen\".",
  reason_too_long: "Keep the reason to 200 characters.",
  born_correction_needs_a_reason: "A date of birth on record is corrected on his Edit Profile, with the reason.",
  // Said instead of a disagreement with the ID number on file to a person who
  // may not read ID numbers (review N1): it tells him neither that one is on
  // file nor what date it carries.
  born_needs_the_office: "The school office must record this date of birth.",
  // db/173 (Kameel, 25 Nov 2026): an ID number, first or not, is the office's.
  id_number_needs_the_office: "The school office must record this ID number.",
  // Kameel, 26 Nov 2026 (the re-dating design's Q8): an office person who is
  // the boy's own guardian.
  born_own_child: "Another person at the school office records this date of birth: he is your own child.",
  own_child: "Another person at the school office does this: he is your own child.",
  // db/176 (Kameel, 26 Nov 2026, Q2): "Record it", three refused tries a day for a boy.
  born_tries_used: "Three dates of birth for him were refused today. Try again tomorrow, or ask the school office.",
  // "Coming of age" (db/173).
  confirm_not_permitted: "Only the school office confirms a date of birth.",
  // db/188 (the re-dating design's Q5): what the office saw.
  seen_required: "This date makes him 18 within 60 days. Say what you saw: his ID document, his birth certificate or his passport.",
  seen_unknown: "Choose what you saw: his ID document, his birth certificate or his passport.",
});

/**
 * db/188 (the re-dating design §4.1, Q5): what the office may say it saw for
 * a correction, in its words. The keys are player_born_change.seen's.
 */
/** @type {Readonly<Record<string, string>>} */
export const BORN_SEEN = Object.freeze({
  id_document: "His ID document",
  birth_certificate: "His birth certificate",
  passport: "His passport",
});

/**
 * Does the door ask what was seen (db/188's seen_required, as db/190 asks it)?
 * When the new date makes him 18 today or within 60 days of `today` and is
 * older than the date before it (or there was none). Days are yyyy-mm-dd, `today` the school's day.
 * @param {string | null | undefined} was @param {string} became @param {string} today
 */
export function seenAsked(was, became, today) {
  const by = new Date(Date.parse(`${today}T00:00:00Z`) + 60 * 86400000).toISOString().slice(0, 10);
  // db/190: any date older than the one on record that makes him 18 within
  // 60 days (the server also passes one the office already saw for).
  return isEighteenOn(became, by) && (!was || became < was);
}

/**
 * The refusals db/172 makes in the database itself (its trigger on player,
 * and player_born_correct()), by the names it raises them under. A route
 * that writes born reads a Postgres error's message against this list.
 */
export const BORN_REFUSED_BY_DB = Object.freeze([
  "id_number_disagrees_with_date_of_birth",
  "born_correction_is_the_office",
  "id_number_change_is_the_office",
  "born_correction_needs_a_reason",
  // db/173: a first date that makes him 18 today, and a first ID number,
  // from anyone but the school office.
  "born_needs_the_office",
  "id_number_needs_the_office",
  "born_own_child",
]);

/**
 * The day a boy born on `born` (yyyy-mm-dd) turns 18, as db/08's
 * majority_on() has it: Postgres's date + 18 years, which clamps 29
 * February to 28 February.
 * @param {string} born
 * @returns {string} yyyy-mm-dd
 */
export function majorityOn(born) {
  const [y, m, d] = String(born).split("-").map(Number);
  const last = new Date(Date.UTC(y + 18, m, 0)).getUTCDate();
  return `${String(y + 18).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/**
 * Does a date of birth make him 18 on `today` (yyyy-mm-dd, the school's day,
 * db/08's sa_today())? The test db/173's trigger makes of a first date.
 * @param {string} born @param {string} today
 */
export function isEighteenOn(born, today) {
  return majorityOn(born) <= today;
}

/**
 * After the office corrects a date of birth (db/176; the re-dating design
 * §3.2, Kameel, 25 Nov 2026, Q4): each guardian link whose end date the old
 * date set, in the office's words. Nothing about the link is changed by the
 * correction; the office acts on it. `today` is the school's day, yyyy-mm-dd.
 * @param {{ guardianName?: string | null, endsOn: string, why: string, ofAgeOn: string }} l
 * @param {string} today
 * @param {(d: string) => string} [fmt]  how a day is written (the screen's own)
 */
export function bornLinkWords(l, today, fmt = (d) => d) {
  const who = l.guardianName ? `${l.guardianName}'s link` : "A guardian's link";
  const ended = String(l.endsOn) <= String(today);
  const from = l.why === "left_school"
    ? `the day he left school, when the old date made him 18 already`
    : `his 18th birthday by the old date`;
  return `${who} ${ended ? "ended" : "ends"} on ${fmt(l.endsOn)}: ${from}. By the corrected date he is 18 on ${fmt(l.ofAgeOn)}.`;
}

/**
 * What the office is told under the list, once. db/176's sentence ("Nothing
 * here changes a link…") is replaced (the re-dating design §5.1): since
 * db/188 the correction moves an end it makes earlier at once, and the office
 * reopens a link from the list. A reopened link keeps her agreement and her
 * yes for his own sign-in while her terms are the current ones (§9 Q2).
 */
export const BORN_LINKS_NOTE =
  "A link the corrected date ends sooner has already moved. A link it ends later waits for you: reopen it, or leave it ended with a reason. A reopened link keeps the terms she agreed and her yes for his own sign-in, unless the terms have changed since: then she is asked to agree them again.";

/** The four consents a correction can undo (db/206's `consent`), as the app's own screens call them. */
/** @type {Readonly<Record<string, string>>} */
const CONSENT_WORDS = Object.freeze({
  public_name: "his name on public pages", passport: "his Passport going to another school or union",
  scouting: "being seen by scouts", health: "health monitoring",
});

/** "13:30 on Sat 26 Dec", on the Johannesburg clock (UTC+2, no summer time). @param {string} at an instant */
function clockAndDay(at) {
  const t = new Date(Date.parse(at) + 2 * 3600e3);
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][t.getUTCDay()];
  return `${t.toISOString().slice(11, 16)} on ${weekday} ${shortDay(t.toISOString())}`;
}

/**
 * One row of the office's "After a correction" list (db/188's
 * born_followups()), in its words, with its one next act. Pure.
 *   act: "reopen" (Reopen her link, or Leave it ended), "limits" (His limits
 *   follow the corrected date: db/190's limits_held, settled as seen), or "seen".
 * db/206's three are "seen" too: the parent, or the form on file, settles each,
 * and its row goes with it. The line says who is waited for, and until when.
 * @param {{ what: string, fullName: string, guardianName?: string | null, beforeOn?: string | null,
 *           afterOn?: string | null, fixture?: string | null, fixtureOn?: string | null, fixtureSide?: string | null,
 *           consent?: string | null, meetAt?: string | null }} r
 * @param {string} today  the school's day, yyyy-mm-dd
 * @param {(d: string) => string} [fmt]
 * @param {number} [now]  a seat whose lift meets within a day of this asks for a phone call
 * @returns {{ line: string, act: "reopen" | "limits" | "confirm" | "seen" }}
 */
export function followupWords(r, today, fmt = (d) => d, now = Date.now()) {
  const her = r.guardianName ? `${r.guardianName}'s link` : "A guardian's link";
  const day = (/** @type {string | null | undefined} */ d) => (d ? fmt(d) : "");
  switch (r.what) {
    case "link_moved":
      // db/206: a leaver's link had no end until the office's date gave it one.
      if (!r.beforeOn) return { line: `${her} to ${r.fullName} ends on ${day(r.afterOn)}, by the date the office has confirmed.`, act: "seen" };
      return { line: `${her} to ${r.fullName} now ends on ${day(r.afterOn)}, not ${day(r.beforeOn)}: the corrected date makes him 18 sooner.`,
               act: "seen" };
    case "link_to_reopen":
      return { line: `${her} to ${r.fullName} ended on ${day(r.beforeOn)}. By the corrected date it ${String(r.afterOn ?? "") > today || !r.afterOn ? "should be open" : `ran to ${day(r.afterOn)}`}.`,
               act: "reopen" };
    case "link_ends_later":
      return { line: `${her} to ${r.fullName} ends on ${day(r.beforeOn)} by the old date. By the corrected date it runs ${r.afterOn ? `to ${day(r.afterOn)}` : "while he is at school"}.`,
               act: "reopen" };
    case "sheet_withdrawn":
      return { line: `${r.fullName} was taken off the sheet for ${r.fixture ?? "a fixture"}${r.fixtureOn ? ` on ${day(r.fixtureOn)}` : ""}: by the corrected date he is too old for that side. His coach was told to pick again.`,
               act: "seen" };
    // db/190: at a school that counts 18 only on a confirmed date, an
    // unconfirmed date ends no link; "Confirm his date" ends it.
    case "link_waits_confirm":
      return { line: `${her} to ${r.fullName} would end on ${day(r.afterOn)} by the corrected date, not ${day(r.beforeOn)}. It stays open until you confirm his date.`,
               act: "confirm" };
    // db/190 (§9 Q3): looser limits wait for the office's tap.
    case "limits_held":
      return { line: `${r.fullName}'s bowling limits are still those of his old date. By the corrected date they would be looser: they change when you say.`,
               act: "limits" };
    case "played_over_age":
      return { line: `${r.fullName} played against ${r.fixture ?? "a side"}${r.fixtureOn ? ` on ${day(r.fixtureOn)}` : ""}${r.fixtureSide ? ` for ${r.fixtureSide}` : ""}; by the corrected date he was over that side's age. The match stands as scored.`,
               act: "seen" };
    // db/206: the seat he took himself, his own sign-in, and a yes that fell.
    case "seat_waits": {
      const where = r.fixture && r.fixture !== "a fixture" ? `the fixture v ${r.fixture}` : "a fixture";
      const soon = !!r.meetAt && Date.parse(r.meetAt) - now <= 24 * 3600e3;
      const who = r.guardianName
        ? (soon ? `Phone his parent or guardian now: ${r.guardianName}.` : `Asked: ${r.guardianName}.`)
        : "No parent or guardian linked to him can answer: link one, or tell him the seat will end.";
      return { line: `${r.fullName} took his own seat on a lift to ${where}${r.fixtureOn ? ` on ${day(r.fixtureOn)}` : ""}. By the corrected date it needs a parent's yes`
                 + `${r.meetAt ? ` by ${clockAndDay(r.meetAt)}` : " before the lift meets"}, or the seat ends. ${who}`,
               act: "seen" };
    }
    case "own_stamp_pending":
      return { line: `${r.fullName}'s own sign-in waits for a parent's yes, or for the signed consent form. If the school has the form, tick "The signed consent form is on file" under "His own sign-in", on Edit Profile in Squad.`,
               act: "seen" };
    case "consent_fell":
      return { line: `${r.fullName}: the yes for ${CONSENT_WORDS[r.consent ?? ""] ?? "one of his consents"}${r.beforeOn ? `, given on ${day(r.beforeOn)},` : ""} no longer counts by the corrected date. He or his parent will be asked again.`,
               act: "seen" };
    default:
      return { line: `${r.fullName}: something followed the corrected date.`, act: "seen" };
  }
}

/** The words for the list's two doors' refusals (db/188). */
/** @type {Readonly<Record<string, string>>} */
export const FOLLOWUP_MESSAGE = Object.freeze({
  not_permitted: "Only his school's office does this.",
  own_child: "Another person at the school office does this: he is your own child.",
  superseded: "His date was corrected again since. Act on the newer row.",
  not_reopenable: "This link cannot be reopened: it was ended for another reason, her role here has ended, or she has another open link to him.",
  nothing_to_open: "By the corrected date this link would already have ended, so there is nothing to reopen.",
  act_required: "Reopen her link, or leave it ended with a reason.",
  how_not_allowed: "That is not one of the choices for this row.",
  reason_required: "Say why you are leaving it ended, in ten characters or more.",
  reason_too_long: "Keep the reason to 2,000 characters.",
  last_verified_link: "This is his only verified link and he is under 18: link his other guardian first.",
});

// ── Slice 3 (db/190; the re-dating design §5): the words each person reads ──

/** The office person who is his own guardian, on the correction sheet (§5.1, Q8). */
export const CORRECT_OWN_CHILD = "Another person in the office corrects your own child's record.";

/** The one act on a held item (§9 Q3). */
export const LIMITS_FOLLOW = "His limits follow the corrected date";

/** His own sign-in, closed by a correction (§5.1, Me). Word for word the notice's last sentence. */
export const SIGNIN_WAITS = "Your sign-in waits for a parent's yes. Ask a parent, or the school office.";

/** The duty screen (§5.1): a duty held by a pupil's account whose own sign-in is closed. */
export const DUTY_SIGNIN_CLOSED = "His own sign-in is closed";

/** "2 Dec", as the notices write the day (db/190's to_char 'FMDD Mon'). @param {string | null | undefined} iso yyyy-mm-dd */
export function shortDay(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ""));
  if (!m) return "";
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${Number(m[3])} ${MON[Number(m[2]) - 1]}`;
}

/**
 * The Family and Me sentence (§5.1), the same words as the notice
 * (db/190's born_change_followthrough()): no date of birth, no reason, nobody
 * at the office. `name` is how the family calls him; null for the boy himself.
 * @param {string} on  the school's day of the correction, yyyy-mm-dd
 * @param {string | null} name
 */
export function correctedWords(on, name) {
  return name
    ? `The school office corrected the date of birth on ${name}'s record on ${shortDay(on)}. If the date on his record is wrong, tell the office.`
    : `The school office corrected the date of birth on your record on ${shortDay(on)}. If the date on your record is wrong, tell the office.`;
}

/** The coach's sheet (§5.1): no reason, no date. @param {string} name */
export const takenOffWords = (name) => `${name} was taken off this sheet. Pick again.`;

const count = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many) => `${n} ${n === 1 ? one : many}`;
const listed = (/** @type {string[]} */ xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/**
 * The preview (§5.1), from player_born_correct_preview()'s answer: what the
 * save will do, then what waits for the office, then who is told. Pure.
 *   "This will end Mrs Pillay's link, close his own sign-in and take him off
 *    2 team sheets. 1 link will wait for you."
 * @param {{ unchanged?: boolean, linksEnd?: string[], linksSooner?: number, linksWait?: number, sheetsOff?: number,
 *           playedOver?: number, limitsHeld?: boolean, signinCloses?: boolean, signinOpens?: boolean,
 *           guardiansTold?: number, boyTold?: boolean, sidesTold?: number }} p
 * @returns {{ will: string, waits: string | null, told: string | null }}
 */
export function previewWords(p) {
  if (p.unchanged) return { will: "That is the date already on record.", waits: null, told: null };
  /** @type {string[]} */
  const does = [];
  const ends = p.linksEnd ?? [];
  if (ends.length) does.push(`end ${listed(ends.map((n) => `${n}'s`))} ${ends.length === 1 ? "link" : "links"}`);
  if (p.linksSooner) does.push(`bring the end of ${count(p.linksSooner, "guardian link", "guardian links")} sooner`);
  if (p.signinCloses) does.push("close his own sign-in");
  if (p.signinOpens) does.push("open his own sign-in");
  if (p.sheetsOff) does.push(`take him off ${count(p.sheetsOff, "team sheet", "team sheets")}`);
  const will = does.length ? `This will ${listed(does)}.` : "This changes nothing else on his record.";
  /** @type {string[]} */
  const waits = [];
  if (p.linksWait) waits.push(`${count(p.linksWait, "link", "links")} will wait for you`);
  if (p.limitsHeld) waits.push("his bowling limits stay as they are until you say");
  if (p.playedOver) waits.push(`${count(p.playedOver, "match he played is", "matches he played are")} listed for you`);
  /** @type {string[]} */
  const who = [];
  if (p.guardiansTold) who.push(count(p.guardiansTold, "guardian", "guardians"));
  if (p.boyTold) who.push("him");
  if (p.sidesTold) who.push(`the coaches of ${count(p.sidesTold, "side", "sides")}`);
  const cap = (/** @type {string} */ t) => t.charAt(0).toUpperCase() + t.slice(1);
  return {
    will,
    waits: waits.length ? `${cap(listed(waits))}.` : null,
    told: who.length ? `Told, with no date and no reason: ${listed(who)}.` : null,
  };
}
