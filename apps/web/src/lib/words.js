/**
 * The nouns a family or pupil screen uses, from the tenant and the sport —
 * never from the code (step 4 G15, docs/design/STEP4_parent_pupil.md §7).
 *
 * A school's junior section, a club, an academy, a provincial programme and a
 * union are all `school.kind` (db/00); a pupil at a club is a player; a
 * guardian who is not a parent is a guardian. The bar's four labels ("Home ·
 * Matches · Notices · Family", "Home · Matches · Passport · Me") read the same
 * everywhere (§9 Q11) and are not here; the nouns inside the screens are.
 *
 * Presentation only. Nothing here is a fact about a child, and nothing is
 * decided by it.
 */

/** school.kind (db/00's CHECK list) → the word for the place, as a person there says it. */
const PLACE = Object.freeze({
  school:      "school",
  club:        "club",
  academy:     "academy",
  union:       "union",
  federation:  "federation",
  league:      "league",
  association: "association",
});

/** A sport's own word for a fixture and for one appearance in it. */
const SPORT = Object.freeze({
  cricket:   { match: "match", side: "side", record: "cricket record" },
  rugby:     { match: "match", side: "side", record: "rugby record" },
  hockey:    { match: "match", side: "team", record: "hockey record" },
  netball:   { match: "match", side: "team", record: "netball record" },
  football:  { match: "match", side: "team", record: "football record" },
  athletics: { match: "meeting", side: "team", record: "athletics record" },
  swimming:  { match: "gala", side: "team", record: "swimming record" },
});

/**
 * @param {{ kind?: string | null, sport?: string | null, relationship?: string | null }} [of]
 *   `kind` is school.kind, `sport` a sport code, `relationship` the link's own
 *   (assignment_subject.relationship) when the words are about a guardian.
 */
export function tenantWords({ kind = null, sport = null, relationship = null } = {}) {
  const place = PLACE[kind ?? "school"] ?? "school";
  const atSchool = place === "school";
  const s = SPORT[sport ?? "cricket"] ?? { match: "match", side: "team", record: "record" };
  return {
    place,                                           // "school", "club", "academy"…
    Place: place[0].toUpperCase() + place.slice(1),
    member: atSchool ? "pupil" : "player",           // the child, as the place calls him
    Member: atSchool ? "Pupil" : "Player",
    guardian: relationship && relationship !== "parent" ? "guardian" : "parent",
    match: s.match,
    side: s.side,
    record: s.record,
  };
}

/*
 * Stored codes, in words. A person never reads a code: each closed list the
 * database holds has its words here (apps/web/test/words-codes.test.mjs reads
 * the CHECK and fails on a value with none). A code nobody has listed yet is
 * shown with its underscores as spaces, never blank. A boy's playing role has
 * its words in lib/playingRole.js and an injury's phase in lib/injury.js.
 */
export const plainCode = (/** @type {unknown} */ code) => (code == null ? "" : String(code).replaceAll("_", " "));

/** @param {Readonly<Record<string, string | null>>} table */
const say = (table) => (/** @type {string | null | undefined} */ code) =>
  (code != null && Object.hasOwn(table, code) ? table[code] ?? "" : plainCode(code));

/** training_session.session_type (db/08). */
export const SESSION_TYPES = Object.freeze({
  technical: "Technical", skills: "Skills", batting: "Batting", bowling: "Bowling",
  fielding: "Fielding", fitness: "Fitness", "match-prep": "Match preparation",
});
/** competition.comp_type (db/127). */
export const COMPETITION_TYPES = Object.freeze({ league: "League", knockout: "Knockout cup", festival: "Festival" });
/** equipment.kind (db/08). */
export const KIT_KINDS = Object.freeze({
  bat: "Bat", ball: "Ball", pads: "Pads", gloves: "Gloves", helmet: "Helmet", kit: "Kit",
  stumps: "Stumps", net: "Net", bowling_machine: "Bowling machine", other: "Other",
});
/** equipment.condition (db/08). */
export const KIT_CONDITIONS = Object.freeze({ good: "Good", fair: "Fair", poor: "Poor", retired: "Retired" });
/** vehicle.condition (db/08). */
export const VEHICLE_CONDITIONS = Object.freeze({ excellent: "Excellent", good: "Good", fair: "Fair", poor: "Poor", off_road: "Off the road" });
/**
 * notification.kind (db/116), where saying it helps. Null says nothing: a
 * system notice's kind means nothing to a reader, and a notice about a child's
 * injury, welfare or safety gets no label beyond its own title.
 */
export const NOTICE_KINDS = Object.freeze({
  notice: "News", fixture: "Fixture", availability: "Availability", lift: "Lift", recognition: "Recognition",
  system: null, injury: null, welfare: null, safeguarding: null, compromise: null,
});
/** notification.urgency (db/08): one mark, only for what is urgent. */
export const URGENCIES = Object.freeze({ low: null, medium: null, high: "Urgent" });
/** Kinds about a child's safety or health take no urgency mark either. */
const UNMARKED = Object.freeze(["injury", "welfare", "safeguarding", "compromise"]);

export const sessionTypeWord = say(SESSION_TYPES);
export const competitionWord = say(COMPETITION_TYPES);
export const kitKindWord = say(KIT_KINDS);
export const kitConditionWord = say(KIT_CONDITIONS);
export const vehicleConditionWord = say(VEHICLE_CONDITIONS);
export const noticeKindWord = say(NOTICE_KINDS);
/** @param {{ type?: string | null, urgency?: string | null }} n */
export const urgentWord = (n) => (UNMARKED.includes(n.type ?? "") ? "" : say(URGENCIES)(n.urgency));
