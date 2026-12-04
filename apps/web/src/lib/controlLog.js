/* ── The control log, in words (PLATFORM_CONTROLS §6, §7 item 7) ─────────
   One row of GET /api/platform/control-log (services/api/read/control-log-api.mjs)
   as the platform's home says it: when, what, which school, before → after,
   who, and why.

   Nothing here decides who reads what: the server reads the log as the caller
   under RLS, and these are only its sentences. §5 and §6's rules: the changer
   is a role, never a name; a person a row is about is a role too ("drawn as a
   role on the screen"); no child's name is in any row. The switch's words are
   the Modules screen's own labels (@scrbrd/policy/modules), and the public
   switch and the hold say what platformPublic.js says of them.

   Imports only words and the SA clock, so the unit tests read it without a DOM.
*/
import { SWITCHABLE } from "@scrbrd/policy/modules";
import { humanWhen, humanDay } from "./format.js";

/** How many rows the home asks for at a time. */
export const LOG_PAGE = 20;

/** The empty log, in the words Kameel approved. */
export const LOG_EMPTY = "Nothing has been switched yet.";

/** Said when the log could not be read: plainly, and that nothing else on the home is affected. */
export const logRefusedWords = (code) => `Couldn't read the control log${code ? ` (${code})` : ""}. Nothing on it has changed; the rest of this page is unaffected.`;

/** The read's path. @param {{ before: string, beforeId: string } | null} [next] */
export const logPath = (next = null) => {
  const p = new URLSearchParams({ limit: String(LOG_PAGE) });
  if (next?.before) p.set("before", next.before);
  if (next?.beforeId) p.set("beforeId", next.beforeId);
  return `/api/platform/control-log?${p}`;
};

/** A switch's name, as the Modules screen says it; the key itself where there is no label. @param {string | null} key */
export const switchName = (key) => (key ? (SWITCHABLE[/** @type {keyof typeof SWITCHABLE} */ (key)]?.label ?? key) : "A switch");

/** What changed, by kind and key, in words. @param {{ kind: string, key?: string | null, fixture?: boolean }} r */
export function whatWords(r) {
  switch (r.kind) {
    case "feature_flag":        return `${switchName(r.key ?? null)}: the default for every school`;
    case "feature_grant":       return `${switchName(r.key ?? null)}: a school's grant`;
    case "feature_suppression": return `${switchName(r.key ?? null)}: hidden at a school`;
    case "public_pages":        return "The public pages";
    case "listing_hold":        return "A hold off the SCRBRD home page";
    case "standing":            return "A school's standing";
    case "freeze":              return r.fixture ? "A freeze on one fixture" : "A freeze on scoring";
    default:                    return r.kind;
  }
}

/** Which school, or all of them. @param {{ school?: { name?: string | null } | null }} r */
export const schoolWords = (r) => (r.school ? (r.school.name || "A school") : "Every school");

/**
 * One side of a change, in words. `s` is the plain state the server sent
 * (its known keys only); null is "nothing there".
 * @param {string} kind  @param {Record<string, any> | null} s
 */
export function stateWords(kind, s) {
  if (!s) return null;
  switch (kind) {
    case "feature_flag":
      return `${s.enabled ? "On" : "Off"}${s.locked ? ", locked" : ""}`;
    case "feature_grant":
      if (s.granted === false) return "Withheld";
      return s.until ? `Granted until ${humanDay(s.until)}` : "Granted";
    case "public_pages":
      return s.value === "on" ? "On" : s.value === "off" ? "Off" : String(s.value ?? "—");
    case "listing_hold":
      return s.held ? "Held" : "Not held";
    default:
      return Object.entries(s).map(([k, v]) => `${k} ${v}`).join(", ") || null;
  }
}

/** Before → after. A row with nothing before was made; one with nothing after was removed. @param {any} r */
export function changeWords(r) {
  const before = stateWords(r.kind, r.before), after = stateWords(r.kind, r.after);
  if (!before && !after) return "Changed";
  if (!before) return `Set: ${after}`;
  if (!after) return `${before} → removed`;
  return `${before} → ${after}`;
}

/**
 * Who changed it, after "By": you, a role, SCRBRD's set-up (no person named), or SCRBRD
 * where the reader cannot see which role. Never a name (§5).
 * @param {{ mine?: boolean, role?: string | null, setup?: boolean }} by  @param {(r: string) => string} roleLabel
 */
export const whoWords = (by, roleLabel) => (by?.mine ? "you"
  : by?.role ? roleLabel(by.role)
  : by?.setup ? "SCRBRD's set-up"
  : "SCRBRD");

/** A person a row is about, as a role (§6). @param {{ role?: string | null } | null} p  @param {(r: string) => string} roleLabel */
export const personWords = (p, roleLabel) => (p ? `About one account${p.role ? `, a ${roleLabel(p.role)}` : ""}` : null);

/** When, on the Johannesburg clock: "Today 10:12", "Sat 5 Dec, 09:30". @param {string} at @param {number} [now] */
export const whenWords = (at, now = Date.now()) => humanWhen(at, null, now);

/** Two pages joined, a row once even if the pages overlap. @param {any[]} a @param {any[]} b */
export const joinPages = (a, b) => {
  const seen = new Set(a.map((r) => r.id));
  return [...a, ...b.filter((r) => !seen.has(r.id))];
};
