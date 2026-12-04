/**
 * An API for smoke-a11y to put a departed child's closed card, and the Home a
 * parent with no child at a school sees, in front of (db/187,
 * docs/design/DEPARTED_FAMILY.md §6).
 *
 * smoke-a11y runs against the built bundle with no server and no database.
 * The card exists only for a signed-in parent whose child has left his school,
 * so the walk would never see it. This serves, from memory and over
 * Playwright's `page.route`, what the family screens read: a parent's session
 * at one school, her one child who has left (my_children's `standing` and
 * `left_on`), the school's DSO. Every other read answers with no rows.
 *
 * It is NOT an authorization layer and proves nothing about what she may read
 * after he has left: that is db/99 §163's and tools/smoke-roster.mjs's, against
 * the real stack. Every name is invented.
 */
const HIL = "11111111-1111-1111-1111-111111111111";
const CHILD = "aaaaaaaa-0000-0000-0000-0000000000f7";

/** @returns {{ handle: (method: string, pathname: string, search: URLSearchParams, body?: any) => { status: number, body: any } }} */
export function departedApi() {
  const session = {
    user: { id: "88888888-0000-0000-0000-0000000000f7", name: "L Departed", email: "parent.departed@example.invalid" }, deviceId: "dev-a11y-departed",
    assignments: [{ id: "a5510000-0000-0000-0000-0000000000f7", role: "guardian", school: HIL, schoolName: "Hilton College", team: null, season: null, fixture: null,
      from: null, until: null, expiresAt: null, subjects: [CHILD], liveSubjects: [CHILD], leftSubjects: [CHILD], children: [CHILD] }],
  };
  /** @type {Record<string, () => any[]>} */
  const reads = {
    my_children: () => [{ player_id: CHILD, full_name: "R Departed", known_as: "Rohan", team_code: null, school_id: HIL, school_name: "Hilton College",
      school_kind: "school", relationship: "parent", verification_state: "verified", consent_state: "granted", consent_version: "popia-2026-01",
      consent_at: "2026-01-12T10:30:00Z", valid_from: "2026-01-12", valid_until: "2029-03-14", standing: "left", left_on: "2026-11-30" }],
    my_features: () => [{ key: "sport_cricket", kind: "sport", label: "Cricket", enabled: true }],
    sports: () => [{ code: "cricket", label: "Cricket", engine: "scoring", flag_key: "sport_cricket", enabled: true, fixtures: 0 }],
  };
  const handle = (/** @type {string} */ _method, /** @type {string} */ pathname) => {
    if (pathname === "/api/health") return { status: 200, body: { ok: true, db: "ok", ai: "no_credentials", auth: "dev_login_enabled", read: [], write: "mounted", handover: "mounted", public: "off", pages: "local", reader: "none" } };
    if (pathname === "/api/auth/dev-login") return { status: 200, body: { token: "a11y-departed-token" } };
    if (pathname === "/api/session") return { status: 200, body: session };
    if (pathname === "/api/competition-invitations") return { status: 200, body: { invitations: [] } };
    if (pathname === "/api/lifts/mine") return { status: 200, body: { rows: [] } };
    if (pathname === "/api/safeguarding/contacts") {
      return { status: 200, body: { rows: [{ schoolId: HIL, schoolName: "Hilton College", personId: "88888888-0000-0000-0000-0000000000f8", name: "P Departed", heldAt: "school" }], guardianAppUrl: null } };
    }
    const read = /^\/api\/read\/([a-z_]+)$/.exec(pathname);
    if (read) return { status: 200, body: { resource: read[1], rows: reads[read[1]]?.() ?? [] } };
    return { status: 404, body: { error: "not_found" } };
  };
  return { handle };
}

export { CHILD };
