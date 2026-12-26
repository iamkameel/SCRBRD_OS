/* ── The platform's home (PLATFORM_CONTROLS §7, slice 5) ─────────────────
   One screen for superadmin and platformadmin, in §7's order of urgency, top
   to bottom. This module is its words and its order, and decides nothing: a
   section is drawn only when the reader reaches the destination it names
   (`from`, the same nav keys and capability map the menu uses), and every
   read behind it is the server's, refused or narrowed there as it always was.

   NOT BUILT YET. §7's Frozen now and Clocks running have no data until
   slices 2–4 land. (The control log has, since db/178: its words are
   lib/controlLog.js, its read GET /api/platform/control-log.) §7's own rule is
   that an empty section collapses to one grey line, so each is kept in its
   place as that one line, and the line says plainly that the instrument comes
   later rather than that nothing is wrong: a platform admin who looks for the
   freeze finds where it will be, and is not told that a freeze he could not
   have seen is absent. But a line nobody can act on is not urgent, so while
   they hold nothing they are drawn last, under what is real (26 Dec 2026: the
   owner could not find his own switch below them). The day one holds something
   it loses its `later` and leads again.

   NEVER ON IT (§7): a child's name, a concern or its count, a school's reason
   for a hide, the content of any record. Nothing here reads one, and the only
   names drawn are schools' names (a public fact, public_schools()) and the
   adults' on a school request, as the requests panel always drew them.

   Imports nothing, so the unit tests read it without a DOM and the entry graph
   is not touched.
*/

/**
 * The sections, in order. `later` marks one whose data does not exist yet: it
 * is drawn as its one grey line. `from` is the destination whose capability
 * draws it.
 */
export const PLATFORM_SECTIONS = Object.freeze([
  { key: "frozen",   title: "Frozen now",            from: "platform",
    later: "Nothing is frozen. Freezing comes with a later release." },
  { key: "clocks",   title: "Clocks running",        from: "platform",
    later: "No clock is counted here yet. Suspensions, archives and the access requests SCRBRD must answer come with a later release." },
  { key: "health",   title: "Health",                from: "platform" },
  { key: "support",  title: "Support sessions live", from: "support"  },
  { key: "schools",  title: "Schools",               from: "platform" },
  { key: "features", title: "Features",              from: "platform" },
  { key: "log",      title: "Control log",           from: "platform" },
  { key: "requests", title: "School requests",       from: "requests" },
  { key: "dls",      title: "DLS table",             from: "dls"      },
  { key: "roadmap",  title: "What's built",          from: "roadmap"  },
].map(Object.freeze));

/** The sections this reach draws, in §7's order, and after them the ones not built yet. @param {string[]} reach */
export const platformSections = (reach) => {
  const his = PLATFORM_SECTIONS.filter((s) => reach.includes(s.from));
  return [...his.filter((s) => !s.later), ...his.filter((s) => s.later)];
};

/** What /api/health does not report yet, said once under the health rows. */
export const HEALTH_NOT_YET = "Not reported here yet: the push worker, keep-warm's last check, read-only mode and the expected migrations.";

/**
 * /api/health, row by row, in words. `h` is its JSON, or null when the server
 * did not answer. Each row: { key, label, value, tone } with tone "good",
 * "bad" or "quiet" (a fact that is neither).
 * @param {any} h
 */
export function healthRows(h) {
  if (!h) return [{ key: "api", label: "The API", value: "Did not answer.", tone: "bad" }];
  const rows = [{ key: "api", label: "The API", value: "Answering.", tone: "good" }];
  rows.push(h.db === "ok"
    ? { key: "db", label: "Database", value: "Answering.", tone: "good" }
    : { key: "db", label: "Database", value: "Not answering.", tone: "bad" });
  rows.push(h.public === "on"
    ? { key: "public", label: "Public pages", value: "On.", tone: "good" }
    : h.public === "on_without_notifications"
      ? { key: "public", label: "Public pages", value: "On, but live scores are not being pushed to them.", tone: "bad" }
      : { key: "public", label: "Public pages", value: "Off. PUBLIC_PAGES is not set on this server.", tone: "quiet" });
  if (h.ball_log_pinned === true) rows.push({ key: "balllog", label: "Ball log", value: "Reading the fast way.", tone: "good" });
  else if (h.ball_log_pinned === false) rows.push({ key: "balllog", label: "Ball log", value: "Reading the slow way until the owner runs ball_log_repin().", tone: "bad" });
  const pages = { supabase: "Kept in Supabase storage.", local: "Kept on this server's disk.", unconfigured: "Nowhere is set up to keep them." };
  if (h.pages) rows.push({ key: "pages", label: "Scorebook photos", value: pages[h.pages] ?? String(h.pages), tone: h.pages === "unconfigured" ? "bad" : "quiet" });
  rows.push({ key: "revision", label: "Revision", value: typeof h.revision === "string" && h.revision ? h.revision.slice(0, 7) : "Not given.", tone: "quiet" });
  return rows;
}

/**
 * One live support session, in §7's words: who (by role, never by name), which
 * school, which role borrowed. `roleLabel` turns a role key into its word.
 * @param {{ mine?: boolean, schoolName?: string | null, role: string }} s  @param {(r: string) => string} roleLabel
 */
export const supportWho = (s, roleLabel) => {
  const who = s.mine ? "You" : "Another SCRBRD account";
  const where = s.schoolName ?? "a school";
  return `${who} at ${where}, as ${roleLabel(s.role)}`;
};

/** Only the sessions that are live, soonest to end first. @param {any[]} rows */
export const liveSessions = (rows) =>
  rows.filter((s) => s && s.live).sort((a, b) => String(a.expiresAt).localeCompare(String(b.expiresAt)));

/** "No school", "1 school", "40 schools". @param {number} n */
export const schoolsWords = (n) => (n === 0 ? "No school is on SCRBRD yet." : n === 1 ? "1 school is on SCRBRD." : `${n} schools are on SCRBRD.`);

/** What the schools section cannot show yet, from the one read there is (public_schools: id and name). */
export const SCHOOLS_NOT_YET = "Each school's standing, listing, modules granted and last activity come with a later release. Today the platform reads each school's name only.";

/**
 * The features read (feature_flags: key, enabled, reason) in one sentence.
 * @param {{ enabled?: boolean }[]} rows
 */
export function featuresWords(rows) {
  const n = rows.length;
  if (n === 0) return "No switch is on record.";
  const on = rows.filter((r) => r.enabled === true).length;
  const noun = n === 1 ? "switch" : "switches";
  return `${n} ${noun}: ${on} on by default for every school, ${n - on} off.`;
}

/** What the features section cannot show yet. */
export const FEATURES_NOT_YET = "Kind, locks and how many schools hold each grant come with a later release; Modules shows them school by school.";

/**
 * The DLS tables on the platform (GET /api/admin/dls-tables), in one or two
 * sentences: what is published, and what is waiting.
 * @param {{ status: string, version?: number, title?: string }[]} tables
 */
export function dlsWords(tables) {
  if (!tables.length) return "No DLS table is loaded. The pad asks the umpires for every figure.";
  const pub = tables.filter((t) => t.status === "published");
  const drafts = tables.filter((t) => t.status === "draft").length;
  const head = pub.length
    ? pub.map((t) => `Version ${t.version} is published: ${t.title}.`).join(" ")
    : "No DLS table is published. The pad asks the umpires for every figure.";
  const waiting = drafts === 1 ? "draft is" : "drafts are";
  return drafts ? `${head} ${drafts} ${waiting} waiting to be published.` : head;
}

/**
 * The roadmap's counts in one sentence, in its own words (data/roadmap.js STATUS_LABEL).
 * @param {{ status: string }[]} items  @param {Record<string, string>} labels
 */
export function roadmapWords(items, labels) {
  const n = (s) => items.filter((u) => u.status === s).length;
  return `${labels.shipped} ${n("shipped")}, ${labels.partial.toLowerCase()} ${n("partial")}, ${labels.planned.toLowerCase()} ${n("planned")}.`;
}

/** The address the platform's home answers at, inside the app (as /app/matches is the Match Centre's). */
export const PLATFORM_PATH = "/app/platform";
