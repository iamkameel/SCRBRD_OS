/**
 * Whom a concern may be shared with, as the officer's list says it (docs/design/SAFEGUARDING_DSO.md §4.4), and the
 * sentence read before Share. Pure; the server decides again (db/57 safeguarding_share()).
 *
 * The list is drawn from who a person IS at the school, and from nothing about the concern but the adult it names
 * (whom the server refuses). It is never told who raised it: `shareList` takes no reporter, so no name can be marked,
 * moved or left out because of one.
 */
import { SUBJECT_SCOPED_ROLES, TEAM_SCOPED_ROLES } from "@scrbrd/policy/roles";
import { teamLabel } from "@scrbrd/policy/teams";
import { ROLES } from "../design/roles.js";

/**
 * Accounts never offered as staff: a pupil's; a parent's (only this child's, below); and a scorer's or a spectator's,
 * which a pupil may hold and the account does not say. SCRBRD's own people are not the school's.
 */
const NOT_STAFF = new Set(["player", "parent", "scorer", "spectator", ...SUBJECT_SCOPED_ROLES, "platformadmin", "superadmin"]);
const ORDER = Object.keys(ROLES);
/** What a verified link says he is to the child (db/00 assignment_subject.relationship). @type {Record<string, string>} */
const TIE = { parent: "Parent", grandparent: "Grandparent", sibling: "Brother or sister" };

/**
 * @typedef {{ key: string, personId: string, linkId: string | null, name: string, is: string }} Choice
 * @param {{ users: any[], school: string, me?: string | null, named?: string | null, guardians?: any[] | null }} o
 *   `named` the adult the concern names; `guardians` the child's verified parents, null until the officer has shown them
 * @returns {{ staff: Choice[], parents: Choice[] }}
 */
export function shareList({ users, school, me = null, named = null, guardians = null }) {
  const may = (/** @type {string} */ id) => id !== me && id !== named;
  const staff = (users ?? [])
    .filter((u) => u.school === school && u.status === "active" && !u.player && may(u.id) && ORDER.includes(u.role) && !NOT_STAFF.has(u.role))
    .sort((a, b) => ORDER.indexOf(a.role) - ORDER.indexOf(b.role) || String(a.name).localeCompare(String(b.name)))
    .map((u) => ({ key: u.id, personId: u.id, linkId: null, name: u.name,
      is: [ROLES[u.role].label, ...(TEAM_SCOPED_ROLES.includes(u.role) ? (u.teams ?? []).map(teamLabel) : [])].join(", ") }));
  // A brother who answers for him may be a pupil himself.
  const pupils = new Set((users ?? []).filter((u) => u.player || u.role === "player" || u.role === "selfaccess").map((u) => u.id));
  const parents = (guardians ?? []).filter((g) => g.linkId && g.personId && may(g.personId) && !pupils.has(g.personId))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)))
    .map((g) => ({ key: `${g.personId} ${g.linkId}`, personId: g.personId, linkId: g.linkId, name: g.name,
      is: TIE[g.relationship] ?? "Guardian" }));
  return { staff, parents };
}

/** What each part lets a person read, inside the sentence. @type {Record<string, string>} */
const PART = {
  summary: "what kind of concern it is and when it happened",
  child: "the child's name",
  account: "the account as it was written",
  actions: "what has been done",
};

/**
 * What Share will do, in one sentence: whom, what, until when. Null until all three are chosen.
 * @param {{ who: Choice | null | undefined, what: string[], until: string }} o  `until` the last day, YYYY-MM-DD
 */
export function shareWords({ who, what, until }) {
  const parts = Object.keys(PART).filter((k) => what.includes(k)).map((k) => PART[k]);
  if (!who || !parts.length || !/^\d{4}-\d{2}-\d{2}$/.test(until)) return null;
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
  const day = new Date(`${until}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).replace(",", "");
  return `${who.name} (${who.is}) is told now that you have shared something, and can read ${list}, until the end of ${day}.`;
}
