/**
 * THE NEWSFEED'S FILTERS: All, My school, My team (Stitch slice 34).
 *
 * WHAT IT DECIDES: which of the posts this reader already holds are on
 * screen. Never which posts he may read: the policy on news_post decided that
 * before the rows arrived (db/12, db/96, db/101), and nothing here can add a
 * row to the feed. Every filter is a narrowing of the rows the read sent.
 *
 * Signed in only, so it lives here and not in lib/newsFeed.js, which the
 * public bundle also draws from.
 *
 * WHERE "MINE" COMES FROM: the session's own assignments (lib/session.js
 * profile()), which the app already holds. No read is added for it.
 *
 *   My school   a post anchored at a school where this person holds an
 *               assignment: that school's posts and its sides' posts. A
 *               league post is anchored at a competition, not a school, so
 *               it is under All only.
 *   My team     a post to a side this person is on: the side named on one
 *               of his assignments (a coach's, a pupil's, a scorer's). And,
 *               at a school where his only reach to the sides is a family
 *               link (a guardian's or a pupil's own selfaccess), any side's
 *               post there: db/101 lets such a reader read a side's posts
 *               only through a boy on that side (or a fixture's sheet), so
 *               every one he holds is his family's side. Where he also holds
 *               a school-wide assignment with no side (a director of sport, a
 *               spectator), the side's posts he holds may be anybody's, so
 *               only the sides named on his assignments count there.
 *
 * Presentation only, like lib/held.js: a wrong answer here hides or shows a
 * card the reader already holds, and cannot grant anything.
 */

/** The family links: a guardian's, and a pupil's own (db/119 is_family_of()). */
const FAMILY = new Set(["guardian", "selfaccess"]);

const sideKey = (/** @type {unknown} */ school, /** @type {unknown} */ team) => `${school}|${String(team ?? "").toUpperCase()}`;

/**
 * What the reader's assignments say is his.
 * @param {any[] | null | undefined} assignments  the session's assignments
 * @returns {{ schools: Set<string>, sides: Set<string>, familyOnly: Set<string> }}
 *   schools: every school he holds an assignment at; sides: "school|TEAM" for
 *   each side named on one; familyOnly: the schools where his only team-less
 *   assignments are family links.
 */
export function readerOf(assignments) {
  const schools = new Set(), sides = new Set(), family = new Set(), wide = new Set();
  let everywhere = false;
  for (const a of Array.isArray(assignments) ? assignments : []) {
    if (!a || !a.role) continue;
    if (a.school == null) { if (!FAMILY.has(a.role)) everywhere = true; continue; }
    schools.add(a.school);
    if (a.team) sides.add(sideKey(a.school, a.team));
    else if (FAMILY.has(a.role)) family.add(a.school);
    else wide.add(a.school);
  }
  const familyOnly = new Set(everywhere ? [] : [...family].filter((s) => !wide.has(s)));
  return { schools, sides, familyOnly };
}

/**
 * Is this post under this filter for this reader?
 * @param {{ scope?: string, schoolId?: string | null, teamCode?: string | null }} post
 * @param {"all" | "school" | "team"} key
 * @param {ReturnType<typeof readerOf>} reader
 */
export function underFilter(post, key, reader) {
  if (key === "school") return !!post.schoolId && reader.schools.has(post.schoolId);
  if (key === "team") {
    if (post.scope !== "team" || !post.schoolId || !post.teamCode) return false;
    return reader.sides.has(sideKey(post.schoolId, post.teamCode)) || reader.familyOnly.has(post.schoolId);
  }
  return true;
}

/**
 * The filters this reader is offered, with what each holds: All always; My
 * school when he holds a school; My team when he is on a side or holds a
 * family link. A filter he can never fill is not drawn.
 * @param {any[]} rows  the posts the read sent
 * @param {ReturnType<typeof readerOf>} reader
 * @returns {{ key: "all" | "school" | "team", label: string, count: number }[]}
 */
export function filtersOf(rows, reader) {
  const list = Array.isArray(rows) ? rows : [];
  /** @type {{ key: "all" | "school" | "team", label: string, count: number }[]} */
  const out = [{ key: "all", label: "All", count: list.length }];
  if (reader.schools.size) out.push({ key: "school", label: "My school", count: list.filter((n) => underFilter(n, "school", reader)).length });
  if (reader.sides.size || reader.familyOnly.size) out.push({ key: "team", label: "My team", count: list.filter((n) => underFilter(n, "team", reader)).length });
  return out;
}

/** What an empty filter says, in the reader's words. */
export const FILTER_EMPTY = Object.freeze({
  all: "Nothing posted yet.",
  school: "Nothing from your school yet. League notices are under All.",
  team: "Nothing for your side yet. Your school's notices are under My school.",
});
