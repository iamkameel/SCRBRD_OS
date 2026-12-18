/**
 * The page's address as analytics may see it: the screen, never the thing on it.
 *
 * The app's addresses carry ids — a pupil's record (/app/players/<id>), a side
 * (/app/teams/<school>.<code>), a ground, a match, a news post (#read-<id>,
 * #news-<id>) — and the query can carry anything a link was given. An id is
 * enough to tie a Google profile to a child's record, so none of it leaves:
 *
 *   - the origin stays;
 *   - after a known prefix (/app/players, /app/teams, /app/grounds,
 *     /app/matches, and /j, a team's invite link) everything becomes one
 *     placeholder, /app/players/:id, /j/:id; an invite token is base64url and
 *     can be all letters, which the plain-word rule below would keep;
 *   - any other path keeps its first two segments, and a kept segment that is
 *     not a plain word (letters and hyphens, at most 32) becomes :id too;
 *   - the query and the hash are dropped whole.
 *
 * Fails closed: an address that does not parse is "".
 * Pure, no imports, so the test and the walk hold the same rule.
 */

const KNOWN = ["players", "teams", "grounds", "matches"];
const WORD = /^[a-z][a-z-]{0,31}$/i;

/** @param {string} seg */
const plain = (seg) => {
  let s;
  try { s = decodeURIComponent(seg); } catch { return ":id"; }
  return WORD.test(s) ? s : ":id";
};

/**
 * @param {string | URL | null | undefined} url
 * @returns {string} origin + scrubbed path, or "" when it is not an address
 */
export function scrubForAnalytics(url) {
  if (url == null || url === "") return "";
  let u;
  try { u = new URL(String(url)); } catch { return ""; }
  if (!/^https?:$/.test(u.protocol)) return "";
  const segs = u.pathname.split("/").filter(Boolean);
  let path;
  if (segs[0] === "app" && KNOWN.includes(segs[1])) {
    path = `/app/${segs[1]}` + (segs.length > 2 ? "/:id" : "");
  } else if (segs[0] === "j") {
    path = "/j" + (segs.length > 1 ? "/:id" : "");
  } else {
    path = "/" + segs.slice(0, 2).map(plain).join("/");
  }
  return u.origin + path;
}

/** The path part of a scrubbed address ("/" for "" too). @param {string} scrubbed */
export function scrubbedPath(scrubbed) {
  try { return new URL(scrubbed).pathname; } catch { return "/"; }
}
