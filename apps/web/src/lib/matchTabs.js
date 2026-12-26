/**
 * CRI-1.3: the match page's tabs on a phone, and one address per tab
 * (docs/design/CRICINFO_GAP_PLAN.md §6). Pure, with no import, so the public
 * pages' bundle (src/public/) and the signed-in Match Centre share it.
 *
 * ON A PHONE the strip is Summary, Scorecard and Commentary, and a More
 * control holding the rest in the order the wide strip has them. A captain's is
 * Summary, Captain and Scorecard (Kameel, 26 Dec 2026), the rest under More.
 * Every tab is two taps away at most. Wider, every tab shows.
 *
 * THE COACH'S PAGE (redesign slice 10; DESIGN_DIRECTION §2.5 and question 7,
 * Kameel, 19 Nov: "All as recommended"). For a reader with the Coach tab it is
 * the first tab, at every width, and on a phone the strip is Coach, Summary
 * and Scorecard, with Commentary first under More: "the tab a role needs most
 * is never under More". It is the page's default until the first ball
 * (homeTab below); after it the Summary is, and Coach stays first.
 *
 * ONE ROUTE PER TAB. The page's default tab is the match's own address; every
 * other tab is a segment after it, the Summary's ("/summary") included when
 * the default is the Coach tab. The signed-in app: /app/matches/:id and
 * /app/matches/:id/commentary, its list /app/matches. The public page keeps
 * the shells it already has, /live/:id (the Summary) and /scorecard/:id, and
 * its other tabs are /live/:id/commentary and the like
 * (services/api/public/public-api.mjs serves the shell for exactly those).
 */

/** The three a phone shows in the strip, in this order. */
export const STRIP_TABS = Object.freeze(["summary", "scorecard", "commentary"]);

/** The three a phone shows for a reader whose first tab is the Coach tab (§2.5: "Coach: Coach, Summary, Scorecard"). */
export const COACH_STRIP_TABS = Object.freeze(["coach", "summary", "scorecard"]);

/** The three for a boy who captains the side: his own tab after the Summary, never under More. */
export const CAPTAIN_STRIP_TABS = Object.freeze(["summary", "captain", "scorecard"]);

/** The match page's own phone breakpoint (MatchView's `phone`, `.mc-short`). */
export const NARROW_PX = 640;

/**
 * The strip and the More menu for this many tabs at this width. Wide, the
 * strip is every tab and More holds nothing.
 * @template {{id: string}} T
 * @param {T[]} tabs  in the wide strip's order
 * @param {boolean} narrow
 * @returns {{strip: T[], more: T[]}}
 */
export function splitTabs(tabs, narrow) {
  if (!narrow) return { strip: [...tabs], more: [] };
  const three = tabs[0]?.id === "coach" ? COACH_STRIP_TABS : tabs[1]?.id === "captain" ? CAPTAIN_STRIP_TABS : STRIP_TABS;
  const strip = three.map((id) => tabs.find((t) => t.id === id)).filter(Boolean);
  // A menu of one is a tab that would fit: never seen with today's tabs, but
  // the rule holds whatever a later reader's tab list is.
  const more = tabs.filter((t) => !three.includes(t.id));
  return more.length > 1 ? { strip: /** @type {T[]} */ (strip), more } : { strip: [...tabs], more: [] };
}

/**
 * The tab to show for an address's tab: the one asked if this reader has it,
 * the page's default otherwise (no tab asked, an old link, a role tab he does
 * not hold): the Summary, unless the page says another (homeTab).
 * @param {{id: string}[]} tabs  @param {string | null | undefined} asked  @param {string} [home]
 */
export const tabOr = (tabs, asked, home = "summary") => (asked && tabs.some((t) => t.id === asked) ? asked
  : tabs.some((t) => t.id === home) ? home : "summary");

/**
 * The page's default tab (question 7): the Coach tab, for a reader who has it,
 * until the first ball; the Summary otherwise, and for everyone once a ball
 * has been bowled. `bowled`: the log holds a delivery, of any kind.
 * @param {{id: string}[]} tabs  @param {boolean} bowled
 */
export const homeTab = (tabs, bowled) => (!bowled && tabs[0]?.id === "coach" ? "coach" : "summary");

const SEGMENT = /^[a-z]+$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The signed-in Match Centre list's address. */
export const APP_MATCHES = "/app/matches";

/**
 * The signed-in Match Centre's address: null for any other, the list as
 * `{matchId: null}`, a fixture with its tab (null is the Summary).
 * @param {string} pathname
 * @returns {{matchId: string | null, tab: string | null} | null}
 */
export function parseAppPath(pathname) {
  const p = String(pathname ?? "").replace(/\/+$/, "");
  if (p === APP_MATCHES) return { matchId: null, tab: null };
  const m = /^\/app\/matches\/([^/]+)(?:\/([^/]+))?$/.exec(p);
  if (!m || !ID.test(m[1]) || (m[2] != null && !SEGMENT.test(m[2]))) return null;
  return { matchId: m[1], tab: m[2] ?? null };
}

/**
 * A fixture's address at a tab. The page's default tab (`home`, the Summary
 * unless homeTab() says the Coach tab) is the bare address; any other tab,
 * the Summary included, is its segment.
 * @param {string} matchId  @param {string | null} [tab]  @param {string} [home]
 */
export const appPath = (matchId, tab = null, home = "summary") =>
  `${APP_MATCHES}/${encodeURIComponent(matchId)}${tab && tab !== home ? `/${tab}` : ""}`;

/** The public page's tabs that live after /live/:id (the Summary is /live/:id, the Scorecard /scorecard/:id). */
export const PUBLIC_LIVE_TABS = Object.freeze(["commentary", "partnerships", "analytics", "details"]);

/**
 * The public page's tab from its address: null for an address that is not a
 * public match page.
 * @param {string} pathname
 * @returns {{matchId: string, tab: string} | null}
 */
export function parsePublicPath(pathname) {
  const p = String(pathname ?? "").replace(/\/+$/, "");
  const m = /^\/(live|scorecard)\/([^/]+)(?:\/([^/]+))?$/.exec(p);
  if (!m) return null;
  if (m[1] === "scorecard") return m[3] == null ? { matchId: m[2], tab: "scorecard" } : null;
  if (m[3] == null) return { matchId: m[2], tab: "summary" };
  return PUBLIC_LIVE_TABS.includes(m[3]) ? { matchId: m[2], tab: m[3] } : null;
}

/** @param {string} matchId  @param {string} tab */
export const publicPath = (matchId, tab) => {
  const id = encodeURIComponent(matchId);
  return tab === "scorecard" ? `/scorecard/${id}` : PUBLIC_LIVE_TABS.includes(tab) ? `/live/${id}/${tab}` : `/live/${id}`;
};
