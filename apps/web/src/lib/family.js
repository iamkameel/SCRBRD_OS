/**
 * The family and pupil apps' plain helpers (redesign step 4, phase A;
 * docs/design/STEP4_parent_pupil.md §2–§3).
 *
 * NOTHING HERE DECIDES WHAT ANYBODY MAY SEE. Every row these helpers sort
 * has already been returned by the server under the reader's own policy.
 * What they do is keep a screen about ONE child: every list a card draws is
 * narrowed here to the child the screen is about, because a parent who is
 * also on the staff reads her school's whole side, and "nothing on the screen
 * names another child" (§3.1, DESIGN_DIRECTION §6) has to hold for her too.
 */
import { roleGrants } from "@scrbrd/policy/roles";
import { PERSONA_NAV, ROLES } from "../design/roles.js";
import { profile } from "./session.js";
import { sidesOf } from "./matchCentre.js";
// A day in words, and her own links that are not live in words: their own leaf module, so the
// no-school home reads them without the match centre (lib/linkWords.js); the same functions here.
import { linkWords, longDate } from "./linkWords.js";
import { healthPromptKey } from "./childKeys.js";
export { linkWords, longDate };

/**
 * Does this person hold a capability through ANY assignment they actually
 * have — the courtesy that decides whether to OFFER a control (a declaration,
 * a contact's edit), never whether it succeeds: the write's own policy does
 * that. Signed out, the demo persona and the roles it comes with.
 */
export function holds(role, capability) {
  const held = profile()?.assignments?.map((a) => a.role);
  const roles = held?.length ? held : [role, ...(ROLES[role]?.also ?? [])];
  return roles.some((r) => roleGrants(r, capability));
}

/**
 * The pupil's own player row: the person his own-record assignment names.
 * Read off the session's assignments (layout, not authority — the reads
 * behind it are re-authorised), as the assignment of a pupil-persona role
 * that names somebody. Null in the demonstration.
 */
export function ownRecordId() {
  const roles = PERSONA_NAV.pupil.roles;
  const a = (profile()?.assignments ?? []).find((x) => roles.includes(x.role) && Array.isArray(x.subjects) && x.subjects.length);
  return a?.subjects?.[0] ?? null;
}

/**
 * Does Settings → Me keep his own health-monitoring row and the eighteen card
 * (Q16's one exception)? They moved to the pupil's own Me; a pupil who is not
 * the pupil persona (he also holds a staff role, so he has the staff menu and
 * no pupil's Me) would lose them there. A pupil by db/118's test as the
 * client can see it: any `player` or `selfaccess` assignment.
 * @param {{ role?: string }[] | null | undefined} assignments  @param {string | null} persona
 */
export function keepsConsentInSettings(assignments, persona) {
  const pupilRoles = PERSONA_NAV.pupil.roles;
  return persona !== "pupil" && (assignments ?? []).some((a) => pupilRoles.includes(a?.role ?? ""));
}

/** Is this fixture one of this child's side's — at either end of a shared fixture? */
export function isTheirs(m, child) {
  if (!m || !child) return false;
  // db/187: a child who has left has no side; his are the fixtures whose sheet named him.
  if (hasLeft(child)) return Array.isArray(child.sheets) && child.sheets.includes(m.id);
  return (m.schoolId === child.school && m.homeTeam === child.team)
      || (m.awaySchoolId != null && m.awaySchoolId === child.school && m.awayTeamCode === child.team);
}

/** Which end of the fixture the child's side is at (a child who has left: the end of his school). */
export const endOf = (m, child) => (m.schoolId === child.school && (hasLeft(child) || m.homeTeam === child.team) ? "home" : "away");

// ── A child who has left his school (db/187, docs/design/DEPARTED_FAMILY.md §6) ──

/** Has this child left his school? The server's word on her own link (my_children's `standing`), never a guess. */
export function hasLeft(child) {
  return child?.standing === "left";
}

/** The children still at a school: the ones the switcher, Home and Matches are about (ACCOUNT_LIFECYCLE §3.5). */
export function atSchool(children) {
  return (children ?? []).filter((c) => !hasLeft(c));
}

const SHORT_MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "30 Nov 2026", the closed card's day. */
export function shortDate(iso) {
  if (!iso) return null;
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getUTCDate()} ${SHORT_MONTH[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/**
 * The closed card on Family for a child who has left (§6), in its words:
 * the heading, the line under it, and, once, the school's line when no other
 * child of hers is at that school. Never the kind of leaving, the office's
 * note, the school he went to, who recorded it, or any other child: the read
 * carries none of them, and nothing here would say them.
 * @param {any} child  a my_children row (lib/live.js asChild) whose standing is 'left'
 * @param {any[]} children  all her my_children rows, to know whether another is at the same school
 */
export function closedCardWords(child, children) {
  const name = child.knownAs || child.name;
  const school = child.schoolName || "the school";
  const left = shortDate(child.leftOn);
  const until = shortDate(child.until);
  const line = `${left ? `Left on ${left}. ` : ""}His record there stays yours to read`
    + `${until ? ` until his 18th birthday, ${until}` : ""}. Nothing new is added to it.`;
  const another = (children ?? []).some((c) => c.id !== child.id && !hasLeft(c) && c.school === child.school);
  return {
    title: `${name} · left ${school}`,
    line,
    schoolLine: another ? null : `${school}'s fixtures, news and lifts are no longer shown to you. Its public page still shows its matches.`,
  };
}

/**
 * Home and Matches for a parent with no child at any school on SCRBRD now
 * (§6): one sentence, naming the children whose records are in Family.
 * Null when a child of hers is at a school (the screens draw him instead).
 * @param {any[]} children  her my_children rows
 */
export function noChildAtSchoolWords(children) {
  const kids = children ?? [];
  if (!kids.length || atSchool(kids).length) return null;
  const names = kids.map((c) => `${c.knownAs || c.name || "Your child"}'s`);
  const said = names.length === 1 ? `${names[0]} record is`
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} records are`;
  return `No child of yours is at a school on SCRBRD now. ${said} in Family.`;
}

/** The other side, named: the opponent as the child's family says it. */
export function opponentOf(m, child) {
  const s = sidesOf(m);
  return endOf(m, child) === "home" ? s.away.full : s.home.full;
}

const startKey = (m) => m.startsAt ? String(m.startsAt) : `${m.date ?? ""}T${m.time ?? "00:00"}`;

/**
 * The child's side's fixtures: in play, still to come (soonest first), and
 * played (latest first). `now` is the caller's clock in ms, passed in so the
 * screens and their tests agree on what "still to come" means.
 */
export function fixturesOf(matches, child, now) {
  const mine = (matches ?? []).filter((m) => isTheirs(m, child));
  const t = (m) => Date.parse(m.startsAt ?? `${m.date}T${m.time ?? "00:00"}Z`);
  // A fixture still marked scheduled whose day has gone by is not "coming
  // up": it was played and not yet closed, or not played. It is listed with
  // the played ones, where its scorecard (or the lack of one) says which.
  const gone = (m) => m.status === "upcoming" && t(m) < now - 6 * 3600e3;
  // A postponed fixture (db/133) is listed apart: still to come, whatever day
  // it was set for, but not the next fixture anybody travels to or answers for.
  return {
    live: mine.filter((m) => m.status === "live"),
    postponed: mine.filter((m) => m.status === "postponed").sort((a, b) => startKey(a).localeCompare(startKey(b))),
    upcoming: mine.filter((m) => m.status === "upcoming" && !gone(m))
                  .sort((a, b) => startKey(a).localeCompare(startKey(b))),
    played: mine.filter((m) => m.status === "complete" || gone(m)).sort((a, b) => startKey(b).localeCompare(startKey(a))),
  };
}

/**
 * How a batter was out, as one word or two and NO NAME. The fold's dismissal
 * line ("c Bekker b Naidoo") names two other children, and a line on a
 * family's Home names none (§3.1): the method is the family's, the names are
 * the scorecard's (P4).
 */
export function howOutWord(dismissal) {
  const d = String(dismissal ?? "").trim().toLowerCase();
  if (!d) return "out";
  if (d.startsWith("retired hurt")) return "retired hurt";
  // Retired out is a dismissal; any other retirement says no more than
  // "retired". A reader outside the boy's school reads the reason masked
  // ("retired not out", db/118), and that is never a dismissal.
  if (/^retired\s+out\b/.test(d)) return "retired out";
  if (d.startsWith("retired")) return "retired";
  if (d.startsWith("run out")) return "run out";
  if (/^c(\s*&\s*|\s+and\s+)b\b/.test(d)) return "caught and bowled";
  if (d.startsWith("c ") || d.startsWith("caught")) return "caught";
  if (d.startsWith("lbw")) return "lbw";
  if (d.startsWith("st ") || d.startsWith("stumped")) return "stumped";
  if (d.startsWith("hit wicket")) return "hit wicket";
  if (d.startsWith("b ") || d.startsWith("bowled")) return "bowled";
  if (d.startsWith("obstruct")) return "obstructing the field";
  if (d.startsWith("hit the ball twice") || d.startsWith("hit twice")) return "hit the ball twice";
  if (d.startsWith("timed out")) return "timed out";
  return "out";
}

const oversOf = (balls) => (balls % 6 === 0 ? String(balls / 6) : `${Math.floor(balls / 6)}.${balls % 6}`);

/**
 * One player's line in one match, from the fold: "17 off 12, run out ·
 * 2 for 18 off 4". Null when he neither batted nor bowled. Words about him
 * only — no other name appears in it.
 */
export function lineFor(innings, playerId) {
  if (!playerId) return null;
  const parts = [];
  for (const inn of innings ?? []) {
    const b = inn?.batsmen?.find((x) => x.id === playerId);
    if (b && (b.balls > 0 || b.runs > 0 || b.status === "out" || b.status === "retired")) {
      const off = b.balls != null ? ` off ${b.balls}` : "";
      parts.push(b.status === "out" ? `${b.runs}${off}, ${howOutWord(b.dismissal)}`
        : b.status === "retired" ? `${b.runs}${off}, ${howOutWord(b.dismissal ?? "retired hurt")}`
        : `${b.runs} not out${off ? ` (${b.balls})` : ""}`);
    }
  }
  for (const inn of innings ?? []) {
    const w = inn?.bowlers?.find((x) => x.id === playerId);
    if (w && w.balls > 0) parts.push(`${w.wickets} for ${w.runs} off ${oversOf(w.balls)}`);
  }
  return parts.length ? parts.join(" · ") : null;
}

/** The child the family app opens on: the one remembered on this device, else the nearest fixture's, else the first. */
export function chooseChild(children, matches, remembered, now) {
  if (!children?.length) return null;
  const kept = children.find((c) => c.id === remembered);
  if (kept) return kept;
  let best = null, bestAt = Infinity;
  for (const c of children) {
    const next = fixturesOf(matches, c, now).upcoming[0];
    const at = next ? Date.parse(next.startsAt ?? `${next.date}T00:00Z`) : Infinity;
    if (at < bestAt) { best = c; bestAt = at; }
  }
  return best ?? children[0];
}

const KEY = "scrbrd.family.child";
/** The child chosen on this device, remembered as the theme is. Storage may be refused; that is fine. */
export function recallChild() {
  try { return globalThis.localStorage?.getItem(KEY) ?? null; } catch { return null; }
}
export function rememberChild(id) {
  try { if (id) globalThis.localStorage?.setItem(KEY, id); } catch { /* private window */ }
}

/**
 * Is this child's section closed until she agrees the school's terms on her
 * own link (GA-I20 D7; Kameel, 18 Nov 2026: "Server withholds his data until
 * she agrees")? Read from HER link's own consent_state, as my_children returns
 * it, never from whether a read of him returned rows: a parent who is also
 * staff reads her side whatever her link says, and that reach must never fill
 * his family section.
 *
 * Closed on "never agreed" only. A withdrawn link keeps sight of his record
 * (the approved terms: "you keep sight of his record"), and a link agreed
 * under an older version keeps reading while it is asked to agree again; both
 * decided 20 Nov 2026. Anything that is not one of those two answers is read
 * as not agreed: the column allows only pending, granted and withdrawn.
 * @param {{ consent?: string | null } | null | undefined} child  a my_children row (lib/live.js asChild)
 */
export function termsGated(child) {
  if (!child) return false;
  return child.consent !== "granted" && child.consent !== "withdrawn";
}

/**
 * Forget what this device keeps under a child whose section is closed: the
 * child chosen on Home, health monitoring's "Not now", and a door from the
 * list into his card. The server answers for what it sends; what a phone
 * already holds, only the phone can drop. Storage may be refused; that is fine.
 * @param {string} childId
 * @param {Storage | null} [store]
 */
export function forgetChild(childId, store) {
  if (!childId) return;
  const s = store !== undefined ? store : (() => { try { return globalThis.localStorage ?? null; } catch { return null; } })();
  try { if (s?.getItem(KEY) === childId) s.removeItem(KEY); } catch { /* storage blocked */ }
  try { s?.removeItem(healthPromptKey(childId)); } catch { /* storage blocked */ }
  if (_door?.childId === childId) _door = null;
}


/**
 * The guardianship line on the parent's own Family card (P6, §3.3), from the
 * link's own end date — never from a birthday. Open while the child is at
 * school (db/62); a date otherwise.
 */
export function linkEndWords(child, w) {
  const name = child.knownAs || child.name;
  if (child.until) return `Your link to ${name} on SCRBRD ends on ${longDate(child.until)}.`;
  return `Your link to ${name} on SCRBRD stays open while ${name} is at the ${w?.place ?? "school"}. `
    + "When that ends it closes, on the day or on the eighteenth birthday, whichever is later.";
}

/** Notices for ONE child's Home: about that child, or about nobody in particular at that child's place and side. */
export function noticesFor(notices, child) {
  return (notices ?? []).filter((n) =>
    (n.subjectPerson == null || n.subjectPerson === child.id)
    && (n.school == null || n.school === child.school)
    && (n.team == null || n.team === child.team));
}

/**
 * The family screen's empty state for a parent whose request is with the
 * office (§3.3): her own pending guardian requests, each said as pending, with
 * the school's name from the public list and her own note. Never a child's
 * name from the platform: the player row is not hers to read until the link
 * is verified. "This does not mean it was approved."
 *
 * @param {any[] | null | undefined} requests  the role_requests read
 * @param {number} now
 * @returns {{id: string, words: string, note: string | null}[]}
 */
export function pendingWords(requests, now) {
  return (Array.isArray(requests) ? requests : [])
    .filter((r) => r.mine && r.state === "pending" && r.role === "guardian")
    .map((r) => {
      const asked = Date.parse(r.requestedAt ?? "");
      const days = !Number.isFinite(asked) ? null : Math.max(0, Math.floor((now - asked) / 864e5));
      const ago = days == null ? "" : days === 0 ? " · asked today" : ` · asked ${days} day${days === 1 ? "" : "s"} ago`;
      return {
        id: r.id,
        words: `Your request to be linked to a child at ${r.schoolName || "the school"} is with the office${ago}. `
          + "This does not mean it was approved. When the office verifies the link, your child appears here.",
        note: r.note ? String(r.note) : null,
      };
    });
}


/**
 * A door from the Home's To-do list into one child's card on Family (GA-I20
 * A1): which panel to open there, Consents or Who to ring. Held in memory for
 * the one hop and taken once, never stored on the device.
 */
let _door = /** @type {{childId: string, panel: string} | null} */ (null);
/** @param {string} childId  @param {string} panel */
export function doorTo(childId, panel) { _door = { childId, panel }; }
/** The panel the last door asked for on this child's card, once. @param {string} childId */
export function takeDoor(childId) {
  if (_door?.childId !== childId) return null;
  const p = _door.panel;
  _door = null;
  return p;
}

/**
 * A door from a notice into one fixture on the family's or the pupil's
 * Matches (redesign slice 17, "See the fixture"): which match to open, and,
 * for a parent, which of her children the notice is about, so his Matches is
 * the one shown. In memory for the one hop, never on the device (a child
 * behind the terms is never remembered), and good for a few seconds only: a
 * door the next screen did not take is not taken on some later visit.
 */
let _fixtureDoor = /** @type {{ match: string, child: string | null, at: number } | null} */ (null);
const FIXTURE_DOOR_MS = 15000;
/** @param {string} matchId  @param {string | null} [childId] */
export function fixtureDoorTo(matchId, childId = null) { _fixtureDoor = { match: matchId, child: childId, at: Date.now() }; }
/** The door, if one is waiting: the family's Matches chooses its child by it. */
export function peekFixtureDoor() {
  return _fixtureDoor && Date.now() - _fixtureDoor.at <= FIXTURE_DOOR_MS ? _fixtureDoor : null;
}
/**
 * Take the door, once, against this child's fixtures as his own read returned
 * them: the fixture to open and how (one still to come opens its detail, one
 * live or played its match), or null. A fixture that is not among his is not
 * opened, and the door is spent all the same.
 * @param {any[]} matches  @param {any} child  @param {number} now
 * @returns {{ kind: "fixture" | "match", match: any } | null}
 */
export function takeFixtureDoor(matches, child, now) {
  const door = peekFixtureDoor();
  _fixtureDoor = null;
  if (!door || !child || (door.child && door.child !== child.id)) return null;
  const f = fixturesOf(matches, child, now);
  const ahead = [...f.upcoming, ...f.postponed].find((m) => m.id === door.match);
  if (ahead) return { kind: "fixture", match: ahead };
  const went = [...f.live, ...f.played].find((m) => m.id === door.match);
  return went ? { kind: "match", match: went } : null;
}
