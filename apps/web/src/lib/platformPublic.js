/* ── The platform's public switches: the words (PLATFORM_CONTROLS §4.4, §5; db/179) ──
   The public pages switched from inside the app, and a hold on one school's
   listing, as the platform's panel says them (views/platformPublic.jsx).

   Nothing here decides who may. GET/POST /api/platform/public-pages, GET
   /api/platform/listing-holds and POST /api/schools/:id/listing/hold
   (services/api/write/platform-public-api.mjs) answer with db/179's codes;
   these are the sentences, and the one check a form makes before it asks
   (a reason of ten characters or more, D3, db/90's rule).

   §5's rules: role names, never a person's name; the public is owed no
   reason ("Not available right now."); the school is told "Held by SCRBRD;
   ask us." and never why. The platform's own panel shows the reason, since the
   platform reads its own record of its own acts (§6).

   Imports nothing, so the unit tests read it without a DOM.
*/

/** D3: a reason of ten characters or more once trimmed; the database keeps up to a thousand. */
export const REASON_MIN = 10;
export const REASON_MAX = 1000;

/** Whether a reason may be sent: D3's floor and the database's ceiling. @param {string} r */
export const reasonReady = (r) => {
  const t = String(r ?? "").trim();
  return t.length >= REASON_MIN && String(r ?? "").length <= REASON_MAX;
};

/** What the public sees while the pages are switched off in the app (§5). */
export const PUBLIC_OFF_LINE = "Not available right now.";

/** The role words, as the menu says them; never a name (§5). */
const ROLE_WORDS = { superadmin: "Super Admin", platformadmin: "Platform Admin", platform: "a SCRBRD account" };

/** Who made the last change, in §5's words. @param {{mine?: boolean, role?: string | null}} w */
export const changedByWords = ({ mine, role }) => (mine ? "you" : role ? (ROLE_WORDS[role] ?? "a SCRBRD account") : "SCRBRD's set-up");

/**
 * The switch's state in one sentence. `variable` is the deployment's
 * PUBLIC_PAGES; `on` the platform's switch. Both must be on (D16).
 * @param {{variable: boolean, on: boolean}} s
 */
export function publicStateWords({ variable, on }) {
  if (on && variable) return "On. The public pages are being served.";
  if (on) return "On here, but this server does not serve public pages: PUBLIC_PAGES is not set, so nothing is public.";
  return `Off. Every public page answers “${PUBLIC_OFF_LINE}”`;
}

/** The button's words. @param {boolean} on the switch as it stands */
export const publicButtonWords = (on) => (on ? "Switch the public pages off" : "Switch the public pages on");

/** What the change did, said after it. @param {boolean} on what it is now @param {boolean} unchanged */
export const publicDoneWords = (on, unchanged) => (unchanged
  ? `Already ${on ? "on" : "off"}. Nothing was changed.`
  : on ? "Public pages are on from the next request." : `Public pages are off from the next request: each one answers “${PUBLIC_OFF_LINE}”`);

/** What a hold does, said once above the schools. */
export const HOLD_INTRO = "A hold takes a school off the SCRBRD home page at once. Only the school can list itself; lifting the hold gives back what the school chose. The school's screen says “Held by SCRBRD; ask us.” and never why; the school's auditor can read the reason in the control log.";

/**
 * Under the switch's reason box. db/179 writes each change, with its reason,
 * to the control log (§6), which only the platform reads for this switch.
 */
export const SWITCH_REASON_HINT = "At least ten characters. Kept in the control log with the change; never shown to a school or the public.";

/**
 * Under a hold's (or a lift's) reason box. Its row in the control log carries
 * the school, and the school's audit.read holders read it there (Kameel, K3);
 * never on the school's screen, never to the public.
 */
export const HOLD_REASON_HINT = "At least ten characters. Kept in the control log with the change. The school's auditor can read this. The school's screen and the public never show it.";

/**
 * One school's line, as the platform reads it.
 * @param {{listed: boolean, held: boolean}} s
 */
export const schoolListingWords = ({ listed, held }) => (held
  ? "Held off the home page by SCRBRD."
  : listed ? "Listed by the school." : "Not listed: the school has not switched it on.");

/** The hold's button. @param {boolean} held */
export const holdButtonWords = (held) => (held ? "Lift the hold" : "Hold off the home page");

/** After a hold or a lift. @param {boolean} held what it is now @param {boolean} unchanged @param {string} name */
export const holdDoneWords = (held, unchanged, name) => (unchanged
  ? `${name} was already ${held ? "held" : "not held"}. Nothing was changed.`
  : held ? `${name} is held off the SCRBRD home page.` : `${name}'s hold is lifted: the school's own choice stands again.`);

const REFUSAL = {
  not_signed_in: "Your session has ended. Sign in again; nothing was changed.",
  not_permitted: "Only SCRBRD's platform administrators can change this. Nothing was changed.",
  reason_required: `Say why in at least ${REASON_MIN} characters. Nothing was changed.`,
  reason_too_long: `Keep the reason under ${REASON_MAX.toLocaleString("en-ZA")} characters. Nothing was changed.`,
  value_invalid: "Nothing was changed. Try again.",
  no_answer: "Nothing was changed. Try again.",
  no_such_control: "This server does not have that switch yet. Nothing was changed.",
  no_such_school: "That school could not be found. Nothing was changed.",
};

/** A refusal in words. @param {any} e a thrown ApiError */
export const platformPublicRefusal = (e) => REFUSAL[/** @type {keyof typeof REFUSAL} */ (e?.code)]
  ?? (e?.status ? `Nothing was changed. The server said ${e.code || `HTTP ${e.status}`}.` : "Could not reach the server. Nothing was changed.");
