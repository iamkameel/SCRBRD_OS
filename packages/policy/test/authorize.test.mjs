/**
 * Proves the scoped-assignment model, with emphasis on the cases the previous
 * single-role/single-school model could not express or got wrong:
 *
 *   A. capability + scope are evaluated together, never unioned
 *   B. a guardian with children at two schools
 *   C. aggregates are scoped by the same assignment that authorised them
 *   D. sensitive splits (availability vs diagnosis) hold per role
 *   E. assignments expire, and the model is default-deny throughout
 */
import {
  authorize, may, covers, isActive, scopeFilter, grantingAssignments, contexts,
} from "../src/authorize.mjs";
import { ROLES, ROLE_CAPABILITIES, roleGrants, SCORING_ROLES, SUPERADMIN_RECOGNITION_CARVE, unknownCapabilities, ungrantedCapabilities,
         mayGrantRole, GRANTABLE_ROLES, TEAM_SCOPED_ROLES, SUBJECT_SCOPED_ROLES } from "../src/roles.mjs";
import { ALL_CAPABILITIES, SENSITIVE, isCapability } from "../src/capabilities.mjs";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c) => { if (c) pass++; else { fail++; console.log("  ✗", n); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

const HIL = "school-hilton", KEA = "school-kearsney";

// Sarah: Director of Sport at Hilton, coach of one Hilton team, guardian of a
// child in a different Hilton team, and guardian of a child at another school.
const SARAH = [
  { role: "directorofsport", school: HIL },
  { role: "coach",           school: HIL, team: "U16A" },
  { role: "guardian",        school: HIL, children: ["child-james"] },
  { role: "guardian",        school: KEA, children: ["child-lucy"] },
];

// ── A. Capability and scope, together ────────────────────
group("A. Capability and scope are one decision");
{
  ok("coach reads performance in their own team",
     may({ assignments: SARAH, capability: "player.performance.read",
           resource: { school: HIL, team: "U16A", person: "p1" } }));

  // The core of §24: the coaching capability must not reach the child's team.
  // A union of Sarah's permissions would allow this. Scoped evaluation denies it.
  const guardianOnly = SARAH.filter((a) => a.role === "guardian");
  ok("coaching capability does NOT reach the child's team",
     !may({ assignments: guardianOnly, capability: "player.performance.write",
            resource: { school: HIL, team: "U14B", person: "child-james" } }));

  ok("a coach cannot write performance outside their team",
     !may({ assignments: [{ role: "coach", school: HIL, team: "U16A" }],
            capability: "player.performance.write",
            resource: { school: HIL, team: "U14B", person: "p9" } }));

  ok("the decision names the granting assignment",
     authorize({ assignments: SARAH, capability: "player.performance.write",
                 resource: { school: HIL, team: "U16A", person: "p1" } }).via?.team === "U16A");

  ok("default deny with no assignments",
     !may({ assignments: [], capability: "fixture.read", resource: { school: HIL } }));
  ok("default deny for an unknown capability",
     !may({ assignments: SARAH, capability: "nonsense.read", resource: { school: HIL } }));
  ok("denial carries a reason",
     authorize({ assignments: [], capability: "fixture.read" }).reason === "no_matching_assignment");
}

// ── B. Cross-school guardian ─────────────────────────────
group("B. A guardian with children at two schools");
{
  ok("sees their own child at school A",
     may({ assignments: SARAH, capability: "player.profile.read",
           resource: { school: HIL, team: "U14B", person: "child-james" } }));
  ok("sees their own child at school B",
     may({ assignments: SARAH, capability: "player.profile.read",
           resource: { school: KEA, team: "U12A", person: "child-lucy" } }));
  // Sarah CAN see another Hilton player — but through Director of Sport, not
  // through guardianship. Which assignment granted it is the difference
  // between a correct decision and a coincidence, and it is what the
  // "why am I seeing this?" affordance reports.
  const other = { school: HIL, team: "U14B", person: "other-child" };
  ok("sees another Hilton player via Director of Sport",
     authorize({ assignments: SARAH, capability: "player.profile.read", resource: other }).via?.role === "directorofsport");
  ok("guardianship alone does NOT reach another child",
     !may({ assignments: SARAH.filter((a) => a.role === "guardian"),
            capability: "player.profile.read", resource: other }));
  ok("drop the staff assignment and the same read is denied",
     !may({ assignments: SARAH.filter((a) => a.role !== "directorofsport"),
            capability: "player.profile.read", resource: other }));
  // The tenant boundary: the Hilton guardian assignment must not reach Kearsney.
  ok("guardianship at A does not reach a child at B",
     !may({ assignments: [{ role: "guardian", school: HIL, children: ["child-james"] }],
            capability: "player.profile.read",
            resource: { school: KEA, person: "child-james" } }));
  ok("a guardian sees their child's invoices",
     may({ assignments: SARAH, capability: "invoice.read",
           resource: { school: KEA, person: "child-lucy" } }));
  ok("a guardian cannot select a side",
     !may({ assignments: SARAH.filter(a => a.role === "guardian"),
            capability: "team.select", resource: { school: HIL, team: "U14B" } }));
}

// ── C. Aggregates ────────────────────────────────────────
group("C. Aggregates are scoped, not filtered afterwards");
{
  const f = scopeFilter({ assignments: [{ role: "coach", school: HIL, team: "U16A" }],
                          capability: "medical.status.read" });
  ok("a team coach gets one team scope",
     !f.unrestricted && f.scopes.length === 1 && f.scopes[0].team === "U16A");

  const wide = scopeFilter({ assignments: SARAH, capability: "fixture.read" });
  ok("multi-assignment yields a disjunction", wide.scopes.length > 1);
  ok("school-wide assignment widens the team to null",
     wide.scopes.some((s) => s.school === HIL && s.team === null));

  const platform = scopeFilter({ assignments: [{ role: "platformadmin", school: null }],
                                 capability: "platform.health.read" });
  ok("platform assignment is unrestricted", platform.unrestricted === true);

  // Was medical.details.read, until a coach was granted it — and Sarah coaches
  // U16B, so she now holds it and the assertion tested nothing. Uses a
  // capability no bundle of hers carries, so it stays about the SHAPE of a
  // refusal: an empty scope set, never an unrestricted one.
  const none = scopeFilter({ assignments: SARAH, capability: "platform.tenant.manage" });
  ok("no grant yields an empty scope set, not a wildcard",
     none.unrestricted === false && none.scopes.length === 0);

  // The §36 trap: a school-wide count shown to a team-scoped coach has already
  // leaked, even though no row was rendered.
  ok("a team coach cannot count over the whole school",
     scopeFilter({ assignments: [{ role: "coach", school: HIL, team: "U16A" }],
                   capability: "player.profile.read" }).scopes.every((s) => s.team !== null));
  ok("granting assignments are reported for provenance",
     grantingAssignments({ assignments: SARAH, capability: "fixture.read" }).length === 4);
}

// ── D. Sensitive splits ──────────────────────────────────
group("D. Medical access is bounded by scope, not by tier");
{
  const coach = [{ role: "coach", school: HIL, team: "U16A" }];
  const physio = [{ role: "medical", school: HIL }];
  const res = { school: HIL, team: "U16A", person: "p5" };
  const otherSide = { school: HIL, team: "1XI", person: "p9" };
  ok("coach sees availability",        may({ assignments: coach, capability: "medical.status.read", resource: res }));
  // ADR 0002: a coach holds the nature tier for the side they coach — what
  // the injury is, not the physio's write-up — and the boundary on THAT is
  // the TEAM, not a further tier: the same capability against another side's
  // player is refused, which is the assertion that has to hold for this to
  // be safe.
  ok("coach sees the injury's nature for their own side",
     may({ assignments: coach, capability: "medical.nature.read", resource: res }));
  ok("coach does NOT see it for another side",
     !may({ assignments: coach, capability: "medical.nature.read", resource: otherSide }));
  // The clinical write-up itself never travels to the touchline — that is
  // the "overview, not the full record" line ADR 0002 drew.
  ok("coach does NOT hold the clinical-details capability at all",
     !may({ assignments: coach, capability: "medical.details.read", resource: res }));
  ok("a pupil never reaches the diagnosis of a team mate",
     !may({ assignments: [{ role: "player", school: HIL, team: "U16A" }],
            capability: "medical.nature.read", resource: res }));
  ok("physio sees diagnosis",          may({ assignments: physio, capability: "medical.details.read", resource: res }));
  ok("physio cannot select a side",    !may({ assignments: physio, capability: "team.select", resource: res }));

  ok("finance never sees a minor's PII",     !roleGrants("finance", "player.pii.read"));
  ok("driver reaches only transport",         ROLE_CAPABILITIES.driver.every((c) => /^(transport|news)\./.test(c)));
  ok("a scorer gets no standing squad access",!roleGrants("scorer", "player.performance.read"));
  ok("platform admin does not read clinical notes", !roleGrants("platformadmin", "medical.details.read"));
  ok("platform admin does not read discipline",     !roleGrants("platformadmin", "discipline.read"));
  ok("platform support access is explicit",         roleGrants("platformadmin", "platform.support.impersonate"));

  // ── The owner's key ──
  //
  // The one role that is deliberately not least-privilege. These assertions
  // exist because the failure mode is silent in both directions: a bundle that
  // stops being "everything" locks the operator out of the thing they most
  // need, and a platform account that may appoint one makes the distinction
  // between the two roles decorative.
  // ONE CARVE-OUT: safeguarding.* (roles.mjs; CSA Safeguarding Policy p63;
  // SAFEGUARDING_DSO §2.2, decided Q9). A key that reads every concern at
  // every school and records nothing is the reader CSA forbids.
  // AND recognition D7 (db/142): the recognition capabilities it lists.
  const outsideSafeguarding = ALL_CAPABILITIES.filter((c) => !c.startsWith("safeguarding.") && !SUPERADMIN_RECOGNITION_CARVE.includes(c));
  ok("the owner's key holds every capability outside safeguarding.* and the recognition carve-out",
     outsideSafeguarding.every((c) => roleGrants("superadmin", c)));
  ok("...and none of the recognition carve-out (D7), which is real capabilities",
     SUPERADMIN_RECOGNITION_CARVE.length > 0 && SUPERADMIN_RECOGNITION_CARVE.every((c) => isCapability(c) && !roleGrants("superadmin", c)));
  ok("...and none inside it",
     ALL_CAPABILITIES.filter((c) => c.startsWith("safeguarding.")).every((c) => !roleGrants("superadmin", c))
     && ALL_CAPABILITIES.some((c) => c.startsWith("safeguarding.")));
  ok("...including the ones platform admin deliberately does not",
     roleGrants("superadmin", "medical.details.read") && roleGrants("superadmin", "discipline.read"));
  ok("...and it is derived, not typed — count matches the catalogue less the carve-out",
     ROLE_CAPABILITIES.superadmin.length === outsideSafeguarding.length);
  ok("no platform account can appoint an owner's key",
     !mayGrantRole("platformadmin", "superadmin"));
  ok("...and no school role can either",
     ["schooladmin", "principal", "directorofsport"].every((r) => !mayGrantRole(r, "superadmin")));
  // db/197 (Kameel, 16 Dec 2026): at a school the platform appoints its
  // principal and its office alone; anything else is a support hour.
  ok("the platform appoints a school's principal and its office",
     mayGrantRole("platformadmin", "principal") && mayGrantRole("platformadmin", "schooladmin"));
  ok("...and no other school role: not the clinical, family, safeguarding or coaching ones",
     ["medical", "guardian", "selfaccess", "enquiry", "dso", "coach", "assistantcoach", "directorofsport", "finance", "scout"]
       .every((r) => !mayGrantRole("platformadmin", r)));
  ok("...its whole list is the two, and the platform's own two that belong to no school",
     [...GRANTABLE_ROLES.platformadmin].sort().join(",") === "competitionadmin,platformadmin,principal,schooladmin");
  ok("the owner's key can appoint anything, including another",
     mayGrantRole("superadmin", "platformadmin") && mayGrantRole("superadmin", "superadmin"));
  // It carries no scope of its own. Reaching every school is a property of the
  // ASSIGNMENT naming none, not of the role — the same rule as everything else.
  ok("it is not team-scoped and not subject-scoped",
     !TEAM_SCOPED_ROLES.includes("superadmin") && !SUBJECT_SCOPED_ROLES.includes("superadmin"));

  // A scorer's assignment is normally pinned to one fixture.
  const pinned = [{ role: "scorer", school: HIL, fixture: "fix-1" }];
  ok("scorer may score the assigned fixture",
     may({ assignments: pinned, capability: "scoring.edit", resource: { school: HIL, fixture: "fix-1" } }));
  ok("scorer may NOT score another fixture",
     !may({ assignments: pinned, capability: "scoring.edit", resource: { school: HIL, fixture: "fix-2" } }));
}

// ── E. Time, integrity, and the model itself ─────────────
group("E. Expiry, integrity, contexts");
{
  const past = { role: "coach", school: HIL, team: "U16A", until: "2020-01-01" };
  const future = { role: "coach", school: HIL, team: "U16A", from: "2999-01-01" };
  ok("an expired assignment grants nothing", !may({ assignments: [past], capability: "team.select", resource: { school: HIL, team: "U16A" } }));
  ok("a future assignment grants nothing",   !may({ assignments: [future], capability: "team.select", resource: { school: HIL, team: "U16A" } }));
  ok("active:false grants nothing",          !isActive({ role: "coach", active: false }));
  ok("a dated assignment is live in window", isActive({ role: "coach", from: "2020-01-01", until: "2999-01-01" }));

  // An unscoped resource must not match a scoped assignment — otherwise a
  // query that forgot its scope silently matches everything.
  ok("unscoped resource does not match a school assignment",
     !covers({ role: "coach", school: HIL }, {}));
  ok("unscoped resource does not match a team assignment",
     !covers({ role: "coach", school: HIL, team: "U16A" }, { school: HIL }));

  ok("every capability named by a role exists", unknownCapabilities().length === 0);
  ok("every capability is granted by some role", ungrantedCapabilities().length === 0);
  ok("all capability ids are well-formed", ALL_CAPABILITIES.every((c) => /^[a-z]+(\.[a-z]+)+$/.test(c)));
  ok("SENSITIVE names real capabilities",  SENSITIVE.every(isCapability));
  ok("scoring roles are derived, not listed",
     SCORING_ROLES.includes("scorer") && SCORING_ROLES.includes("coach") && !SCORING_ROLES.includes("guardian"));
  ok("no role can score without scoring.edit",
     ROLES.every((r) => SCORING_ROLES.includes(r) === roleGrants(r, "scoring.edit")));

  const ctx = contexts({ assignments: SARAH });
  ok("context switcher lists every live assignment", ctx.length === 4);
  ok("contexts carry a readable label", ctx.some((c) => /U16A/.test(c.label)));
  ok("an expired assignment is not offered as a context",
     contexts({ assignments: [past] }).length === 0);
}

group("F. A suspended duty, and the hour hand — the SQL liveness rule, mirrored");
{
  // SCRBRD-034 (db/34, db/35). A scorer's assignment is narrowed to one
  // fixture and linked to the duty. The office suspends the duty: the SQL
  // decision functions stop counting the assignment while `active` stays
  // true, because a revoked assignment is never reactivated and a suspension
  // is lifted. The mirror must say the same thing or the client offers a
  // scoring screen the database will refuse.
  const FX = "77777777-0000-0000-0000-000000000004";
  const scorer = { role: "scorer", school: HIL, fixture: FX, active: true };
  const resource = { school: HIL, team: "1XI", fixture: FX };
  ok("a linked scorer's assignment scores its fixture",
     may({ assignments: [scorer], capability: "scoring.edit", resource }));
  ok("suspended, the same assignment scores nothing",
     !may({ assignments: [{ ...scorer, suspended: true }], capability: "scoring.edit", resource }));
  ok("...and reads nothing",
     !may({ assignments: [{ ...scorer, suspended: true }], capability: "fixture.read", resource }));
  ok("...while active is still true — suspension is not revocation",
     !isActive({ ...scorer, suspended: true }) && scorer.active === true);
  ok("lifted (suspended:false) it is live again",
     isActive({ ...scorer, suspended: false }));
  ok("a suspended assignment is not offered as a context",
     contexts({ assignments: [{ ...scorer, suspended: true }] }).length === 0);
  ok("a suspended assignment is not a scope to count over",
     grantingAssignments({ assignments: [{ ...scorer, suspended: true }], capability: "scoring.edit" }).length === 0);
  // Suspension pauses THAT assignment and no other the person holds.
  const schoolWide = { role: "scorer", school: HIL };
  ok("another assignment of the same person still decides for itself",
     may({ assignments: [{ ...scorer, suspended: true }, schoolWide], capability: "scoring.edit", resource }));

  // db/23's hour hand, which the mirror did not read until now.
  const now = new Date("2026-09-23T10:00:00Z");
  const support = { role: "schooladmin", school: HIL, expiresAt: "2026-09-23T10:30:00Z" };
  ok("a support assignment is live before its hour hand", isActive(support, now));
  ok("...and not at it", !isActive(support, new Date("2026-09-23T10:30:00Z")));
  ok("...nor after it", !may({ assignments: [support], capability: "user.role.assign",
     resource: { school: HIL }, at: new Date("2026-09-23T11:00:00Z") }));
}

// ── db/187: a family whose child has left the school ──
group("F. A child who has left: the school through a child still at it (DEPARTED_FAMILY §3)");
{
  const left = { role: "guardian", school: HIL, children: ["child-rohan"], liveSubjects: ["child-rohan"], leftSubjects: ["child-rohan"] };
  const ground = { school: HIL, team: "*", person: "*" };
  ok("asked about him, his record stays hers",
     may({ assignments: [left], capability: "player.profile.read", resource: { school: HIL, team: null, person: "child-rohan" } }));
  ok("asked about nobody in particular, the school is not hers",
     !may({ assignments: [left], capability: "competition.read", resource: ground }));
  const sibling = { ...left, children: ["child-rohan", "child-asha"], liveSubjects: ["child-rohan", "child-asha"] };
  ok("with a sibling still at the school, the school reads as before",
     may({ assignments: [sibling], capability: "competition.read", resource: ground }));
  ok("a guardian with no departure answers exactly as before",
     may({ assignments: [{ role: "guardian", school: HIL, children: ["child-james"] }], capability: "competition.read", resource: ground })
     && may({ assignments: [{ role: "guardian", school: HIL, children: ["child-james"], liveSubjects: ["child-james"], leftSubjects: [] }],
              capability: "competition.read", resource: ground }));
  const himself = { role: "selfaccess", school: HIL, person: "child-rohan", liveSubjects: ["child-rohan"], leftSubjects: ["child-rohan"] };
  ok("the boy himself: his own record, and not the school",
     may({ assignments: [himself], capability: "player.profile.read", resource: { school: HIL, team: null, person: "child-rohan" } })
     && !may({ assignments: [himself], capability: "competition.read", resource: ground }));
  ok("an unnamed assignment beside it (she is also staff) is untouched",
     may({ assignments: [left, { role: "coach", school: HIL, team: "U15A" }], capability: "competition.read", resource: ground }));
  ok("a staff assignment that names boys who have all left is untouched, as app_can() leaves it",
     may({ assignments: [{ role: "coach", school: HIL, team: "U15A", children: ["child-rohan"], liveSubjects: ["child-rohan"],
                           leftSubjects: ["child-rohan"] }], capability: "competition.read", resource: ground }));
  ok("a named enquiry grant whose boy has left is cut like a guardian's",
     !may({ assignments: [{ ...left, role: "enquiry" }], capability: "player.profile.read", resource: ground }));
}

console.log(`\n${"─".repeat(52)}\nAUTHORIZE SUITE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
