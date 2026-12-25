/**
 * CONTACT THE PARENT (docs/design/PARENT_UNANSWERED.md §(c); Kameel, 16 Dec:
 * Q8, and "Call the parent could also be message parent").
 *
 * A boy of his own side has not answered for a fixture. The coach, assistant
 * coach or team manager of that side gets one more door on the queue's S7 row:
 * "Contact the parent". It opens a sheet with the boy's live emergency
 * contacts, read through player.emergency.read, which those three already hold
 * (packages/policy/src/roles.mjs); no new reader. The server asks the same
 * question again and logs every opening and every tap
 * (services/api/write/contacts-api.mjs): this module only decides what to DRAW,
 * and a wrong answer here shows or hides a button and grants nothing.
 *
 * Nothing the parent says on the call is recorded as her answer. Option (a), a
 * phone "yes" for a lift, is a later build. In-app messages (design #173, M1)
 * are parked by the pilot scope freeze: SMS and WhatsApp leave from the
 * coach's own phone, and become an in-app message once M1 is unparked.
 *
 * Pure. No child's name reaches a lock screen or a push from here: the sheet is
 * in the app, and a message is the coach's own, typed into his own phone's app
 * to the boy's own parent, with the boy's first name only.
 */
import { LOCKED_ACT } from "./secondStep.js";
import { roleGrants, TEAM_SCOPED_ROLES } from "@scrbrd/policy/roles";
import { unanswered } from "./cockpit.js";
import { dayWords } from "./queue.js";

/** The capability the sheet's read rests on: the one emergency_contact's own policy asks. */
export const CONTACT_CAPABILITY = "player.emergency.read";

/** The roles that run one side (the pupil, team-scoped too, is no reader of the queue). */
const SIDE_STAFF = TEAM_SCOPED_ROLES.filter((r) => r !== "player");

/**
 * May this reader be offered "Contact the parent" for this side: ONE assignment in a side's staff role, for this
 * school's team, naming no person and no single fixture (queueNames.js ownSide's test), whose role grants
 * player.emergency.read. Another side's coach, a school-wide coach, the director, the office, a parent, a pupil and a
 * spectator are not offered it here.
 * @param {any[] | null | undefined} assignments @param {{school: string | null, team: string | null} | null | undefined} group
 */
export function mayContactParents(assignments, group) {
  if (!group?.school || !group.team) return false;
  return (assignments ?? []).some((a) => !!a && SIDE_STAFF.includes(a.role) && roleGrants(a.role, CONTACT_CAPABILITY)
    && a.school === group.school && a.team === group.team && !a.fixture && (a.subjects?.length ?? 0) === 0);
}

/**
 * The boys the S7 row may offer to contact a parent of: the same set the row counts and names (cockpit.js
 * `unanswered`), for a reader mayContactParents() admits, or null for no door. Only the id and the name are taken.
 * @param {{rule: string, count: number}} row
 * @param {any[] | null | undefined} readiness  the readiness read the queue made for this fixture
 * @param {{school: string | null, team: string | null}} group
 * @param {any[] | null | undefined} assignments
 * @returns {{id: string, name: string}[] | null}
 */
export function contactTargets(row, readiness, group, assignments) {
  if (row?.rule !== "S7" || !readiness || !mayContactParents(assignments, group)) return null;
  const set = unanswered(readiness, group.team);
  if (!set.length || set.length !== row.count) return null;
  const boys = set.map((r) => ({ id: String(r.playerId ?? ""), name: typeof r.name === "string" ? r.name.trim() : "" }));
  return boys.every((b) => b.id && b.name) ? boys : null;
}

/** The door's words: one boy or several. @param {number} n */
export const contactDoorWords = (n) => (n === 1 ? "Contact the parent" : "Contact the parents");

/** How a contact is related to the boy, in words (db/08's vocabulary). */
export const RELATION_WORDS = Object.freeze({
  mother: "Mother", father: "Father", guardian: "Guardian", grandparent: "Grandparent",
  sibling: "Brother or sister", family: "Family", other: "Other",
});

/** "Mother", or the stored word if it is new. @param {string | null | undefined} r */
export const relationWords = (r) => (r && Object.hasOwn(RELATION_WORDS, r) ? RELATION_WORDS[/** @type {keyof typeof RELATION_WORDS} */ (r)] : r ?? "");

/**
 * A number as international digits (for wa.me and tel:), South Africa's +27 where it is written locally: "082 000
 * 0005" is 27820000005, "+27 82 000 0005" is 27820000005, "0027 82…" is 2782…, nine bare digits "820000005" are
 * 27820000005, and the trunk 0 typed after the country code ("+27 082 000 0005") is dropped. Null when there are no
 * digits.
 * @param {string | null | undefined} phone
 */
export function internationalDigits(phone) {
  const raw = String(phone ?? "").trim();
  let digits = raw.replace(/[^0-9]/g, "");
  if (!digits) return null;
  if (!raw.startsWith("+")) {
    if (digits.startsWith("00")) digits = digits.slice(2);
    else if (digits.startsWith("0")) digits = `27${digits.slice(1)}`;
    else if (digits.length === 9) digits = `27${digits}`;
  }
  if (digits.startsWith("270")) digits = `27${digits.slice(3)}`;
  return digits;
}

/** tel:+27820000005, or null. @param {string | null | undefined} phone */
export const telHref = (phone) => { const d = internationalDigits(phone); return d ? `tel:+${d}` : null; };

/** sms:+27…?&body=…, which iOS and Android both read, or null. @param {string | null | undefined} phone @param {string} body */
export const smsHref = (phone, body) => { const d = internationalDigits(phone); return d ? `sms:+${d}?&body=${encodeURIComponent(body)}` : null; };

/** https://wa.me/27…?text=…, digits only, or null. @param {string | null | undefined} phone @param {string} body */
export const whatsappHref = (phone, body) => { const d = internationalDigits(phone); return d ? `https://wa.me/${d}?text=${encodeURIComponent(body)}` : null; };

/** The generic words a school's name ends in, taken off for the short name. */
const GENERIC = new Set(["college", "school", "high", "boys'", "boys", "girls'", "girls", "preparatory", "prep", "academy", "primary", "secondary"]);

/** "Hilton College" is "Hilton", "Westville Boys' High School" is "Westville"; a name that is all generic stays whole. @param {string | null | undefined} name */
export function schoolShort(name) {
  const words = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  while (words.length > 1 && GENERIC.has(words[words.length - 1].toLowerCase())) words.pop();
  return words.join(" ");
}

/**
 * The fixture as the sheet and the message say it: "v Kearsney College, Sat 19 Dec".
 * @param {{opponent?: string | null, startsAt?: string | number | null}} f
 */
export function contactFixtureWords(f) {
  const ms = f?.startsAt == null ? NaN : new Date(f.startsAt).getTime();
  const v = f?.opponent ? `v ${f.opponent}` : "the next fixture";
  return Number.isFinite(ms) ? `${v}, ${dayWords(ms)}` : v;
}

/** The sheet's first line: "Thabo Bekker hasn't answered for v Kearsney College, Sat 19 Dec. Contact a parent:" @param {string} name @param {Parameters<typeof contactFixtureWords>[0]} f */
export const sheetLead = (name, f) => `${name} hasn't answered for ${contactFixtureWords(f)}. Contact a parent:`;

/** Said once under the numbers: what happens to what the parent says. */
export const AFTER_WORDS = "Ask them to answer in SCRBRD so the team sheet is right. What they tell you is not recorded as their answer.";

/**
 * The message an SMS or WhatsApp opens with, editable before it is sent, written as the coach to the boy's own
 * parent (Kameel, 16 Dec): "Hi, it's Sipho (U15A, Hilton). Is Thabo available for v Kearsney College, Sat 19 Dec?
 * Please answer in SCRBRD so the team sheet is right." The names are the server's, used as given and never split
 * here: the name he goes by, else his first name, else (where that is only an initial) the name on record
 * (contacts-api.mjs callName). Never a surname column, never health, never anything else. A piece the server did not
 * give is left out, never guessed.
 * @param {{sender?: string | null, team?: string | null, school?: string | null, boyFirst?: string | null, fixture: Parameters<typeof contactFixtureWords>[0]}} o
 */
export function contactMessage({ sender, team, school, boyFirst, fixture }) {
  const where = [team, schoolShort(school)].filter(Boolean).join(", ");
  const hi = sender ? `Hi, it's ${sender}${where ? ` (${where})` : ""}.` : `Hi${where ? `, from ${where}` : ""}.`;
  const first = String(boyFirst ?? "").trim() || "your son";
  return `${hi} Is ${first} available for ${contactFixtureWords(fixture)}? Please answer in SCRBRD so the team sheet is right.`;
}

/** The sheet's first line for a boy who came off hurt (db/226). @param {string} name @param {Parameters<typeof contactFixtureWords>[0]} f */
export const hurtLead = (name, f) => `${name} came off hurt, ${contactFixtureWords(f)}. Ring a parent:`;

/**
 * The message for his parent: ring me. It doesn't say he is hurt: that is for the call, and not for a screen somebody
 * else may see. @param {Parameters<typeof contactMessage>[0]} o
 */
export function hurtMessage({ sender, team, school, boyFirst, fixture }) {
  const where = [team, schoolShort(school)].filter(Boolean).join(", ");
  const hi = sender ? `Hi, it's ${sender}${where ? ` (${where})` : ""}.` : `Hi${where ? `, from ${where}` : ""}.`;
  return `${hi} Please ring me about ${String(boyFirst ?? "").trim() || "your son"} as soon as you can. We're at the match ${contactFixtureWords(fixture)}.`;
}

/** The server's refusals, as sentences. @type {Readonly<Record<string, string>>} */
export const REFUSAL_WORDS = Object.freeze({
  second_step_needed: LOCKED_ACT,
  not_permitted: "You can't open this boy's contacts. The office keeps them.",
  not_his_fixture: "This fixture isn't his side's, so there is nothing to chase here.",
  already_answered: "He has answered since this list was drawn. Nothing to chase.",
});
