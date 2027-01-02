/**
 * SCRBRD — what the product OFFERS, and to whom it is offered.
 *
 * This is not authorization and must never be read as any part of it. Every
 * question of who may see a row is answered by capabilities.mjs, roles.mjs and
 * the row-level policies generated from tables.mjs, and nothing in this file
 * can widen any of those answers. What this adds is a second, independent gate
 * that can only ever NARROW them:
 *
 *     visible  =  RBAC says yes  AND  this module is switched on for you
 *
 * An AND, at every level, in that order. A module switched on for somebody who
 * lacks the capability gives them nothing at all — which is the property that
 * makes the whole mechanism safe to hand to a school administrator.
 *
 * THREE LEVELS, AND WHICH WAY EACH CAN MOVE
 * ─────────────────────────────────────────
 * PLATFORM (feature_flag)      the default for everybody, plus `locked`,
 *                              which means nobody may deviate — the DRS case,
 *                              where the feature is built and must not be used
 *                              until there is ball-tracking to feed it.
 * SCHOOL GRANT (feature_grant) written ONLY under platform.feature.manage.
 *                              This is the commercial lever: a module that is
 *                              off by default and on for the schools whose
 *                              plan includes it. It can go either way, because
 *                              it is the platform's own decision.
 * SUPPRESSION (feature_suppression)
 *                              written under school.feature.manage, by a
 *                              school for itself or for one of its people.
 *                              IT HAS NO "ON" STATE TO SET. The row's
 *                              existence is the switch, and the switch has one
 *                              position: off.
 *
 * That last point is the design. A school administrator cannot buy, misclick
 * or exploit their way into a module the platform did not grant them, not
 * because a policy forbids setting a boolean to true, but because there is no
 * boolean. It is the same reasoning as "a cached notification is not
 * permission": the safe property is structural rather than enforced.
 *
 * WHAT A MODULE OWNS
 * ──────────────────
 * `reads` names the read resources that BELONG to a module — the ones the API
 * refuses when it is off. Switching a module off is meant to remove the
 * information, not just the doorway, so a school that turns off Injuries stops
 * receiving injury rows anywhere, including the dashboard card that counts
 * them.
 *
 * Which means the list has to be honest about SHARED reads. `matches`,
 * `players` and `competitions` are infrastructure — a dozen screens read them
 * — so no module claims them, and turning off Competitions closes its
 * destination and its writes without blanking the opponent's name in Match
 * Centre. Where a module owns nothing exclusively, it says so with an empty
 * list rather than claiming a read it would break other screens by refusing.
 */

/**
 * One switchable thing: a module, a feature or a sport.
 * @typedef {object} SwitchDef
 * @property {"module"|"feature"|"sport"} kind
 * @property {string}   label
 * @property {string}   [nav]         the shell destination it gates (modules)
 * @property {string}   [capability]  the capability its destination needs
 * @property {string}   [engine]      how a sport is scored (sports)
 * @property {string[]} reads         read resources it OWNS — refused when off
 */

/**
 * A destination in the shell, and the data behind it.
 * @type {Record<string, SwitchDef>}
 */
export const MODULES = {
  // Destinations that are somebody's own — their dashboard, their alerts,
  // their settings — are deliberately ABSENT from this file. A switch that
  // cannot be thrown is not a switch, and a product that lets a school hide a
  // person's own settings screen from them has stopped being theirs.
  competitions: {
    kind: "module", label: "Competitions", nav: "competitions",
    capability: "competition.read",
    // `competitions` is read by Match Centre, the dashboard, Logistics and the
    // scorecard header. Claiming it would blank an opponent's competition name
    // across the app the moment a school hid the destination.
    reads: [],
  },
  leagues: {
    kind: "module", label: "Leagues", nav: "leagues",
    capability: "competition.read",
    reads: ["league"],
  },
  analytics: {
    kind: "module", label: "Analytics", nav: "analytics",
    capability: "analytics.read",
    reads: ["phases", "matchups", "matchup_coverage", "shot_points",
            "shot_point_coverage", "derby_record", "band_changes", "over_age_sheets"],
  },
  skills: {
    kind: "module", label: "Skills", nav: "skills",
    capability: "player.development.read",
    // skills_history: every score, withdrawn ones struck (GA-I26a, db/104);
    // targets and "since the last look" (db/105); a note a coach shared with
    // the boy and his parents (db/208).
    reads: ["skills", "skills_history", "targets", "development_since", "shared_notes"],
  },
  training: {
    kind: "module", label: "Training", nav: "training",
    // team.read, the capability training_session's own policy asks (GA-I26a
    // AH-D8). It was player.development.read, so a parent or a pupil who may
    // read "training moved to 06:30" could not find the screen. The register
    // inside it is its own read under player.profile.read, and the plan names
    // nobody; what each reader then sees is what row security gives him.
    capability: "team.read",
    reads: ["training", "training_attendance", "training_plan"],
  },
  injuries: {
    kind: "module", label: "Injuries", nav: "injuries",
    capability: "medical.status.read",
    // Owned outright, and the consequence is intended: a school that switches
    // off Injuries stops seeing injury rows on the dashboard and on a player's
    // profile too, not merely on the Injuries screen.
    reads: ["injuries", "injury_status", "injury_reviews", "injury_worklist", "hurt_off"],
  },
  logistics: {
    kind: "module", label: "Logistics", nav: "logistics",
    capability: "transport.read",
    reads: [],
  },
  fields: {
    kind: "module", label: "Fields", nav: "fields",
    capability: "facility.read",
    // Not `grounds`: Match Centre, Logistics and Staff all name a venue.
    reads: ["ground_conditions", "pitch_report"],
  },
  officials: {
    kind: "module", label: "Officials", nav: "officials",
    capability: "fixture.read",
    reads: ["officials"],
  },
  sponsors: {
    kind: "module", label: "Sponsors", nav: "sponsors",
    capability: "sponsorship.read",
    reads: ["sponsors", "sponsor_categories", "sponsorships"],
  },
  staff: {
    kind: "module", label: "Staff", nav: "staff",
    capability: "user.read",
    reads: ["staff"],
  },
  // SCRBRD-120: a match scored on paper, imported from photos of the book
  // (D13). OFF until the platform grants it per school, as Kameel switches
  // the pilot's schools on. Its routes (services/api/write/scorebook-api.mjs)
  // are gated here and every function behind them asks again in the
  // database (db/63). No destination yet: the upload, review and confirm
  // screens come next and name it then. Owns no read resource — its reads
  // are its own routes.
  scorebook_import: {
    kind: "module", label: "Scorebook import",
    capability: "scoring.import.read",
    reads: [],
  },
  // ── SCRBRD-124: parent lift clubs (db/70) ──
  // OFF until the platform grants it per school (D17's first key); live at a
  // school only while its principal's signed lift policy stands (the second,
  // asked in the database: lift_module_live()). Phase 2, the day, is db/76:
  // the platform may now grant it per school, and it stays off by default.
  // No destination of its own: its screens sit on the fixture (the
  // Squad screen), on Settings and on the family's own page. Owns no read
  // resource — no lift table is a read-api resource; the functions are the
  // only doors (§5.4).
  lift_club: {
    kind: "module", label: "Lift club",
    capability: "transport.lift.arrange",
    reads: [],
  },
  // ── end SCRBRD-124 ──
  // BOARDING_HOUSE.md slice 1 (db/233): which boys board, and where. OFF until
  // the platform grants it to a school that boards; a school may hide it again.
  // No destination: the office's screen is a tab of Management, and a family
  // reads a line on their own child. Owns no read resource: the db/233
  // functions are the only doors, and each asks for the switch itself.
  boarding: {
    kind: "module", label: "Boarding",
    capability: "boarding.house.manage",
    reads: [],
  },
};

/**
 * Behaviours rather than destinations.
 *
 * The difference that matters is not size. A module has a doorway a person can
 * be sent to; a feature is something the product does inside one. Both resolve
 * through exactly the same three levels — this split exists so an
 * administrator's screen can group them, and so that "turn off Analytics" and
 * "turn off DRS" are visibly the same kind of act.
 */
/** @type {Record<string, SwitchDef>} */
export const FEATURES = {
  drs_review: {
    kind: "feature", label: "DRS / LBW review",
    // Enforced in the database as well, by a trigger on drs_review. A feature
    // whose only guard is the API is a feature anybody with a queued offline
    // write still has.
    reads: ["drs_reviews"],
  },
  broadcast: {
    kind: "feature", label: "Broadcast overlay",
    reads: ["broadcast_state"],
  },
  // SECOND_SCORER (db/183): the second scorer's check book. OFF until the
  // platform grants it per school; read at the match's host school by the
  // database itself (check_book_may(), the events route's check branch). Owns
  // no read: its routes are its own.
  check_book: {
    kind: "feature", label: "The check book",
    reads: [],
  },
  scouting: {
    kind: "feature", label: "Scouting",
    reads: ["scouting_candidates"],
  },
  // Not scouting — see capabilities.mjs. A FEATURE rather than a module for
  // now because there is no destination yet, only two reads; when the analyst
  // cockpit gets a screen it becomes a module and claims a nav. OFF by default
  // platform-wide: it discloses another school's children to this one, and
  // that is switched on per school by the platform, never assumed.
  opposition: {
    kind: "feature", label: "Opposition intelligence",
    reads: ["opposition_context", "opposition_squad"],
  },
  // SCRBRD-110 §8: fast-bowler workload, individually — the nets band and
  // the load figures (phase 1), later the check-ins and the profile. A
  // FEATURE, off until the platform grants it per school: it collects
  // something new about children, and nothing collects by default. Owns the
  // load reads; NOT `workload` (the age-band directive's screen, which
  // every school has had since db/08) and NOT `consents` (a family's answer
  // is theirs to see and to withdraw whatever the school has switched on).
  // The write is refused in the database as well (load_entry's trigger).
  workload_monitoring: {
    kind: "feature", label: "Workload monitoring",
    reads: ["load", "load_weeks", "load_entries"],
  },
  // SCRBRD-110 phase 4 (db/268): a boy's fitness tests. A FEATURE, off until
  // the platform grants it per school. Owns no read on purpose: a parent may
  // have boys at two schools, and the module gate asks all of a reader's schools
  // at once. The database asks it for the boy's own school instead
  // (fitness_as(), fitness_write_refusal(), the table's trigger), in every door
  // and every row, so a school where it is off gives no row to anybody.
  fitness_tests: {
    kind: "feature", label: "Fitness tests",
    reads: [],
  },
  // SCRBRD-120 phase 4 (db/66, D8): the scorebook reader — photos of a
  // book's pages sent to a vision model to pre-fill the card. A FEATURE inside
  // the scorebook_import module, off, and on for a school only through the
  // platform's grant FOR THAT SCHOOL (the database refuses the platform
  // default: scorebook_reader_on()), after the information officer's
  // sign-off. Owns no read: its one route is the importer's.
  scorebook_reader: {
    kind: "feature", label: "Scorebook reader",
    reads: [],
  },
  // PUBLIC_BY_TERMS slice 3 (db/155): the public match page judges each
  // name for its surface (live while play is on, the scorecard after) by
  // publicName()'s per-surface rule (§5.1). OFF and locked: built switched
  // off (Kameel, 12 Nov 2026), the platform's alone, never a school's. The
  // database asks it (public_name_surface()); slice 4's platform setting
  // replaces it. Owns no read: the public page is its own route.
  public_name_surfaces: {
    kind: "feature", label: "Public names by surface",
    reads: [],
  },
  // SCRBRD-140 honesty model, Q1 (b) (db/174, Kameel 18 Nov 2026): the family
  // list links a parent at once on a full match. A FEATURE, off, and on for a
  // school only through the platform's grant FOR THAT SCHOOL, once the school
  // has said yes (the database ignores the platform default:
  // family_list_links_on()). Off, the list still marks the office's Requests.
  // Owns no read: the claim is POST /api/requests's.
  family_list_links: {
    kind: "feature", label: "Family list links at once",
    reads: [],
  },
  // db/266: does a side's link ask a parent which child she is here for? OFF by
  // default, granted one school at a time. On, a second person at the school
  // lets each parent in, and the family list links nobody by itself
  // (family_list_links_on()). Owns no read: the routes are
  // services/api/write/parent-home-api.mjs's.
  parent_from_home: {
    kind: "feature", label: "Parents ask from home",
    reads: [],
  },
  // db/249: may a pupil under 18 tell his school who he is, and ask for his
  // own sign-in? ON by default. Off, a parent starts it instead: POST
  // /api/pupil/claim refuses and keeps nothing, and his screen shows a code for
  // his parent to scan. Asked for the school he names
  // (services/api/write/pupil-claim-api.mjs). Owns no read: a request already
  // with an office stays there, and the office still answers it.
  pupil_files_himself: {
    kind: "feature", label: "Pupils ask for their own sign-in",
    reads: [],
  },
};

/**
 * The sports, which gate MACHINERY rather than a destination or a behaviour.
 *
 * SCRBRD OS is a school-sport platform and Cricket OS is one sport inside it.
 * A sport is not a tenant — the tenant is the school and stays the school —
 * and it is not a module either, because switching hockey on does not add a
 * doorway: it makes every existing doorway accept a hockey fixture.
 *
 * `engine` is the honest half, and it is in the database too (db/00, on
 * `sport`). Most of this product turned out to be sport-agnostic already:
 * squad selection, availability, readiness, transport, officials, fields,
 * notifications, sponsors and the module system care about a fixture and a
 * roster, not about which game. Only the ball log, the toss, DRS and the
 * analytics that replay them are cricket's. So a sport at 'fixtures' is
 * genuinely useful on the day it is switched on, and saying "live" when only
 * that half exists is the mock-screen failure this project keeps finding in
 * other builds.
 *
 * None of these claims a read. A sport does not own `matches` — a school
 * running cricket and hockey needs both on one fixture list, and a switch that
 * blanked the shared reads would take the other sport's fixtures down with it.
 * The gate is on the WRITE, in the database, where match_sport_is_enabled()
 * refuses a fixture in a sport the school has not been granted. History
 * survives a sport being switched off, deliberately: a school that stops
 * running hockey keeps last season's hockey fixtures.
 */
/** @type {Record<string, SwitchDef>} */
export const SPORTS = {
  sport_cricket:   { kind: "sport", label: "Cricket",   engine: "scoring",  reads: [] },
  sport_rugby:     { kind: "sport", label: "Rugby",     engine: "fixtures", reads: [] },
  sport_hockey:    { kind: "sport", label: "Hockey",    engine: "fixtures", reads: [] },
  sport_netball:   { kind: "sport", label: "Netball",   engine: "fixtures", reads: [] },
  sport_football:  { kind: "sport", label: "Football",  engine: "fixtures", reads: [] },
  sport_athletics: { kind: "sport", label: "Athletics", engine: "none",     reads: [] },
  sport_swimming:  { kind: "sport", label: "Swimming",  engine: "none",     reads: [] },
};

/** A sport's flag key, from its code. Mirrors the generated column in db/00. */
export const sportFlagKey = (/** @type {string} */ code) => `sport_${code}`;

/** Everything switchable — module, feature and sport — keyed the way the flag table is. */
export const SWITCHABLE = { ...MODULES, ...FEATURES, ...SPORTS };

/**
 * resource → the module or feature that owns it.
 *
 * Built once, and it throws on a resource claimed twice. Two owners would mean
 * a read refused when EITHER is off while the administrator's screen shows one
 * switch — a thing that is off for a reason nobody can find.
 */
export const OWNER_OF_READ = (() => {
  /** @type {Record<string, string>} */
  const out = {};
  for (const [key, def] of Object.entries(SWITCHABLE)) {
    for (const r of def.reads ?? []) {
      if (out[r]) throw new Error(`read "${r}" is claimed by both ${out[r]} and ${key}`);
      out[r] = key;
    }
  }
  return out;
})();

/** nav destination → the module that gates it, for the shell's menu. */
export const MODULE_OF_NAV = Object.fromEntries(
  Object.entries(MODULES).filter(([, d]) => d.nav).map(([k, d]) => [d.nav, k]));
