/**
 * What the second sign-in step can keep shut on each route that reads
 * (db/209), written down here and not found out from the records read.
 *
 * WHY A LIST. Whether an answer says "locked" must not depend on whether there
 * is a record behind it: a person who has not passed would otherwise learn from
 * the word which child has one. So the answer names what this route covers of
 * what the caller holds (second_step_kept()), and the records are not asked.
 *
 *   covers   what may be missing from this route's answer
 *   byName   opened to one person by name, whatever she holds
 *
 * A route that keeps something else shut is logged by second-step.mjs, and
 * tools/smoke-second-step.mjs, which walks every route, fails on that line.
 */
/** @typedef {{ covers: string[], byName?: true }} Guarded */

/** @type {Record<string, Guarded>} */
export const GUARDED = {
  "/api/auth/users/:id/email": { covers: ["user.invite"] },
  "/api/auth/users/:id/name": { covers: ["user.invite"] },
  "/api/auth/users/:id/preview": { covers: ["user.invite"] },
  "/api/auth/users/:id/sign-ins": { covers: ["user.invite"] },
  "/api/export/players": { covers: ["player.biometric.read", "player.identity.read"] },
  "/api/family-list/:id": { covers: ["guardian.link.manage"] },
  "/api/family-list/:id/redact": { covers: ["guardian.link.manage"] },
  "/api/parent-askings": { covers: ["guardian.link.manage"] },
  "/api/parent-links-second": { covers: ["guardian.link.manage", "safeguarding.concern.read"] },
  "/api/parent-links/:id": { covers: ["guardian.link.manage", "safeguarding.concern.read"] },
  "/api/players/:id/date-of-birth/changes": { covers: ["guardian.link.manage"] },
  "/api/players/:id/identity-number/beside": { covers: ["guardian.link.manage"] },
  "/api/players/:id/record-join": { covers: ["guardian.link.manage"] },
  "/api/players/:id/leave-preview": { covers: ["guardian.link.manage"] },
  "/api/players/:id/own-signin": { covers: ["guardian.link.manage"] },
  "/api/players/:id/phone/office": { covers: ["guardian.link.manage"] },
  "/api/players/:id/public-name": { covers: ["guardian.link.manage", "player.public.withhold"] },
  "/api/players/:id/parent-links-note": { covers: ["guardian.link.manage", "safeguarding.concern.read"] },
  "/api/pupil-claims": { covers: ["guardian.link.manage"] },
  "/api/pupil-seconds": { covers: ["guardian.link.manage", "safeguarding.concern.read"] },
  "/api/read/access_log": { covers: ["safeguarding.concern.read"] },
  "/api/read/accounts": { covers: ["guardian.link.manage"] },
  "/api/read/child_links": { covers: ["guardian.link.manage", "user.role.assign"] },
  "/api/read/competition_discipline": { covers: ["competition.discipline.read"] },
  "/api/read/disciplinary_records": { covers: ["discipline.read"] },
  "/api/read/fitness": { covers: ["wellness.read"] },
  "/api/read/fitness_sheet": { covers: ["fitness.test.write"] },
  "/api/read/guardian_terms_count": { covers: ["guardian.link.manage"] },
  "/api/read/guardian_terms_missing": { covers: ["guardian.link.manage"] },
  "/api/read/injuries": { covers: ["medical.details.read", "medical.nature.read"] },
  "/api/read/injury_reviews": { covers: ["medical.details.read", "medical.nature.read"] },
  "/api/read/injury_status": { covers: ["medical.nature.read"] },
  "/api/read/injury_worklist": { covers: ["medical.write"] },
  "/api/read/hurt_off": { covers: ["medical.write"] },
  "/api/read/hurt_off_past": { covers: ["medical.write"] },
  "/api/read/notes": { covers: ["player.note.read"] },
  "/api/read/notifications": { covers: ["medical.nature.read", "safeguarding.concern.read"] },
  "/api/read/passport": { covers: ["guardian.link.manage"] },
  "/api/read/passport_consents": { covers: ["guardian.link.manage"] },
  "/api/read/passport_name": { covers: ["guardian.link.manage"] },
  "/api/read/players": { covers: ["player.biometric.read", "player.identity.read"] },
  "/api/read/parent_links_waiting": { covers: ["guardian.link.manage", "safeguarding.concern.read"] },
  "/api/read/pupil_accounts_waiting": { covers: ["guardian.link.manage"] },
  "/api/read/ratings": { covers: ["player.note.read"] },
  "/api/read/role_requests": { covers: ["user.role.assign"] },
  "/api/read/scouting_consent": { covers: ["guardian.link.manage"] },
  "/api/read/side_discipline": { covers: ["discipline.side.read"] },
  "/api/read/sign_in_claims": { covers: ["guardian.signin.confirm", "user.invite"] },
  "/api/read/summary": { covers: ["medical.nature.read", "safeguarding.concern.read"] },
  "/api/read/users": { covers: ["guardian.link.manage"] },
  "/api/register/:id": { covers: ["user.role.assign"] },
  "/api/register/:id/redact": { covers: ["user.role.assign"] },
  "/api/safeguarding/concerns/:id": { covers: ["safeguarding.concern.manage", "safeguarding.concern.read"] },
  "/api/safeguarding/concerns/:id/family": { covers: ["safeguarding.concern.read"] },
  "/api/safeguarding/concerns/:id/stops": { covers: ["safeguarding.concern.manage"] },
  "/api/safeguarding/inbox": { covers: ["safeguarding.concern.read"] },
  "/api/safeguarding/shares": { covers: ["safeguarding.concern.read"], byName: true },
  "/api/safeguarding/shares/:id": { covers: ["safeguarding.concern.read"], byName: true },
  "/api/safeguarding/stops": { covers: ["safeguarding.suspend"] },
  "/api/schools/:id/coming-of-age": { covers: ["guardian.link.manage"] },
  "/api/schools/:id/identity-numbers": { covers: ["guardian.link.manage"] },
  "/api/schools/:id/record-joins": { covers: ["guardian.link.manage"] },
  "/api/schools/:id/date-of-birth/followups": { covers: ["guardian.link.manage"] },
  "/api/schools/:id/date-of-birth/links": { covers: ["guardian.link.manage"] },
};

const PATTERNS = Object.keys(GUARDED).filter((r) => r.includes(":id"))
  .map((r) => /** @type {[RegExp, Guarded]} */ ([new RegExp(`^${r.replace(/:id/g, "[^/]+")}$`), GUARDED[r]]));

/** What a GET of this path can keep shut; null for nothing. @param {string} path @returns {Guarded | null} */
export const guardedRoute = (path) => (Object.hasOwn(GUARDED, path) ? GUARDED[path] : PATTERNS.find(([p]) => p.test(path))?.[1] ?? null);
