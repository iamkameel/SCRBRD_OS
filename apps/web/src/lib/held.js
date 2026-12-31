/**
 * What the signed-in person holds, for presentation (GA-I07).
 *
 * The shell badges a person with ONE role, and the navigation is drawn from
 * every role they hold (lib/features.js useNav). A view that gated a control
 * on the badge alone therefore hid, from a coach who is also a director of
 * sport, a button the menu had just led them to. These answer from the roles
 * held, so the gate and the menu agree.
 *
 * Presentation only, exactly as rbac holdsCapability is: it decides what to
 * DRAW. Every read and write is authorised again by the server against the
 * same assignments, so a wrong answer here shows or hides a control and
 * cannot grant anything.
 */
import { roleGrants } from "@scrbrd/policy/roles";
import { holdsCapability } from "../rbac/index.js";
import { profile } from "./session.js";

/** The distinct roles of the signed-in person's assignments; empty in the demo. */
export function heldRoles() {
  return [...new Set((profile()?.assignments ?? []).map((a) => a.role).filter(Boolean))];
}

/**
 * An umpire and nothing else: every role he holds is a match official's. His Today is his matches, so a school's
 * training sessions and what its sides posted are not drawn on it. One who also coaches keeps both.
 * @param {string} role  the badge role (the demo's answer)
 * @param {string[]} [held]
 */
export const onlyUmpires = (role, held = heldRoles()) => (held.length ? held.every((r) => r === "official") : role === "official");

/** The teams of the signed-in person's assignments, in the order they hold them; empty in the demo. */
export function heldTeams() {
  return [...new Set((profile()?.assignments ?? []).map((a) => a.team).filter(Boolean))];
}

/**
 * Does the person hold this capability through ANY role they hold? In the
 * demo, which has no assignments, it is rbac's answer for the badge role.
 * @param {string} role  the badge role the shell chose
 * @param {string} capability
 * @param {string[]} [held]  the held roles; read from the session by default (the test passes them)
 */
export function holdsAsHeld(role, capability, held = heldRoles()) {
  return held.length ? held.some((r) => roleGrants(r, capability)) : holdsCapability(role, capability);
}

/*
 * WHOSE CONSENTS THIS PERSON READS (REACH R-B, db/115). Presentation only,
 * like everything above: it decides which boys a consent card lists and what
 * its empty state says, so that a boy whose decision the server will not
 * show this reader is not drawn as "no decision recorded". The rows
 * themselves come from the server under the table's own policy; a wrong
 * answer here mislabels a line and grants nothing.
 */

/**
 * The links that make a person a boy's family: is_family_of() reads these
 * two, verified and live today on a live assignment (db/119; db/08 read no
 * date). The session lists live assignments only, and, in each one's
 * liveSubjects, the boys whose link is verified and live today.
 */
const FAMILY_LINKS = Object.freeze(["guardian", "selfaccess"]);

/**
 * The boys the signed-in person is family of: the ones his guardian or
 * self-access assignments name through a link verified and live today
 * (liveSubjects). A pending link, or one that ended by its date, is not
 * family, so a boy whose decision the server will no longer show is not drawn
 * as "no decision recorded". `subjects` (every link, any state) stands in
 * only for an assignment that carries no liveSubjects (a hand-made one in a
 * test or a mock).
 * @param {any[]} [assignments]  the session's assignments; read from it by default (the test passes them)
 * @returns {Set<string>}
 */
export function familyOf(assignments = profile()?.assignments ?? []) {
  return new Set(assignments.filter((a) => FAMILY_LINKS.includes(a.role))
    .flatMap((a) => (Array.isArray(a.liveSubjects) ? a.liveSubjects : a.subjects) ?? []));
}

/**
 * The boys whose record IS the signed-in person: the ones his own self-access
 * link names, verified and live today. Presentation only: Settings → Passport
 * says in words that, under eighteen, his guardian decides (db/122).
 * @param {any[]} [assignments]
 * @returns {Set<string>}
 */
export function ownRecordsOf(assignments = profile()?.assignments ?? []) {
  return new Set(assignments.filter((a) => a.role === FAMILY_LINKS[1])
    .flatMap((a) => (Array.isArray(a.liveSubjects) ? a.liveSubjects : a.subjects) ?? []));
}

/**
 * Does one assignment reach this boy for this capability, as app_can() scopes
 * it: his school, his side (unless the question is school-wide), and, if it
 * names anybody, him.
 */
function reaches(a, capability, player, wholeSchool) {
  if (FAMILY_LINKS.includes(a.role) || !roleGrants(a.role, capability)) return false;
  if (a.school && a.school !== player.school) return false;
  if (!wholeSchool && a.team && a.team !== player.team) return false;
  const named = a.subjects ?? [];
  return named.length === 0 || named.includes(player.id);
}

/**
 * Does he only LOOK THIS BOY UP (Kameel, 29 Dec 2026; db/250): a coach at the
 * boy's school, of another side? Then the boy's page is his figures and his
 * ratings and nothing else (views/profiles/lookup.jsx). False for his own
 * side's coach, his family, and anyone whose other duty (the director, the
 * office) reads his record already: they open the full page, as before.
 * Presentation only; coach_lookup() decides who is answered.
 * @param {{ id: string, school?: string | null, team?: string | null } | null | undefined} player
 * @param {any[]} [assignments]
 */
export function onlyLooksUp(player, assignments = profile()?.assignments ?? []) {
  if (!player?.id || !player.school || !player.team || familyOf(assignments).has(player.id)) return false;
  if (assignments.some((a) => reaches(a, "player.profile.read", player, false))) return false;
  return assignments.some((a) => a.school === player.school && !a.fixture && reaches(a, "player.lookup.read", player, true));
}

/**
 * Is he told who set how this boy bats and bowls (player_hand(), db/261), other than as family: whoever may put it
 * right, and whoever picks the boy's side? Presentation only: nobody else is asked for, and the server answers nobody else.
 * @param {{ id: string, school?: string | null, team?: string | null }} player  @param {any[]} [assignments]
 */
export function toldOfHand(player, assignments = profile()?.assignments ?? []) {
  return assignments.some((a) => reaches(a, "player.profile.manage", player, false) || reaches(a, "team.select", player, false));
}

/**
 * May this person read this boy's scouting decision? player_scouting_consent_read
 * (db/115): his family, the office at his school (guardian.link.manage), and
 * his own side's coach (player.development.read at his side). In the demo,
 * which has no assignments, every boy on the screen.
 * @param {{ id: string, school?: string | null, team?: string | null }} player
 * @param {any[]} [assignments]
 */
export function readsScoutingOf(player, assignments = profile()?.assignments ?? []) {
  if (!assignments.length) return true;
  if (familyOf(assignments).has(player.id)) return true;
  return assignments.some((a) => reaches(a, "guardian.link.manage", player, true)
                              || reaches(a, "player.development.read", player, false));
}

/**
 * Is it this person's family that decides where the boy's record travels and
 * whether scouts see him (passport_consent's policies, scouting_consent_set())?
 * Nobody on the staff does. In the demo, every boy on the screen.
 * @param {string} playerId
 * @param {any[]} [assignments]
 */
export const decidesFor = (playerId, assignments = profile()?.assignments ?? []) => !assignments.length || familyOf(assignments).has(playerId);

/**
 * Whose passport consents does this person read? passport_consent_read
 * (db/115): a boy's family reads the schools it has named ("family"); the
 * office of a school named (guardian.link.manage there) reads the consents
 * naming that school ("office"); a coach, a pupil, or a parent of another
 * family reads none (null). In the demo, "family", as the screen always drew.
 * @param {any[]} [assignments]
 * @returns {"family" | "office" | null}
 */
export function passportConsentReader(assignments = profile()?.assignments ?? []) {
  if (!assignments.length || familyOf(assignments).size > 0) return "family";
  return assignments.some((a) => !FAMILY_LINKS.includes(a.role) && roleGrants(a.role, "guardian.link.manage")) ? "office" : null;
}

/**
 * Does the person hold this capability through an assignment that could reach
 * THIS player? An assignment about named people (`selfaccess`, `guardian`)
 * reaches only the players it names, so a pupil who holds
 * `player.development.read` for himself does not hold it for the team-mate he
 * taps in a list. Presentation only, as above: it decides whether a screen
 * asks, and the server decides what it answers. In the demo, rbac's answer.
 * @param {string} role  @param {string} capability  @param {string | null | undefined} playerId
 * @param {{ role?: string, subjects?: string[] }[]} [assignments]  the session's by default (the test passes them)
 */
export function holdsForPlayer(role, capability, playerId, assignments = profile()?.assignments ?? []) {
  if (!assignments.length) return holdsCapability(role, capability);
  if (!playerId) return false;
  return assignments.some((a) => !!a.role && roleGrants(a.role, capability)
    && (!(a.subjects?.length) || a.subjects.includes(playerId)));
}

/**
 * Does she hold `capability` for this side: the whole school's, or this very side's? A coach of the U14A looking at the
 * U14B's list is not offered the U14B's link, which the server refuses her (team_invite_may_for(), db/196).
 * @param {string} role  @param {string} capability  @param {string | null | undefined} school  @param {string} team
 * @param {{ role?: string, school?: string | null, team?: string | null }[]} [assignments]  the session's by default
 */
export function holdsAtSide(role, capability, school, team, assignments = profile()?.assignments ?? []) {
  if (!assignments.length) return holdsCapability(role, capability);
  return assignments.some((a) => !!a.role && roleGrants(a.role, capability) && !!school && a.school === school && (!a.team || a.team === team));
}

/**
 * Are this boy's shots held from the person once a match is over (Kameel, 27 Dec 2026; db/262)? They are his, his
 * family's and his own side's staff's. Presentation only: which words an empty wheel says. The server sends none.
 * @param {{ id?: string | null, school?: string | null, team?: string | null } | null | undefined} player  @param {any[]} [assignments]
 */
export function shotsHeldFrom(player, assignments = profile()?.assignments ?? []) {
  if (!assignments.length || !player?.id) return false;
  return !familyOf(assignments).has(player.id) && !assignments.some((a) => !a.fixture && reaches(a, "player.shots.read", player, false));
}

/**
 * Is this boy's record the person's only as his parent: named by her guardian
 * link, and reached by nothing else she holds? A side's list (the bowlers'
 * load on Training) is the staff's screen, and her own son at another side or
 * school is not one of theirs (db/207: a parent reads his load as he does).
 * @param {string} capability  @param {{ id: string, school?: string | null, team?: string | null }} player
 * @param {any[]} [assignments]  the session's by default (the test passes them)
 */
export function onlyAsParentOf(capability, player, assignments = profile()?.assignments ?? []) {
  return assignments.some((a) => a.role === "guardian" && (a.subjects ?? []).includes(player.id))
    && !assignments.some((a) => reaches(a, capability, player, false)
      || (a.role === FAMILY_LINKS[1] && roleGrants(a.role, capability) && (a.subjects ?? []).includes(player.id)));
}
