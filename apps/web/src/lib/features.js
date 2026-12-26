/**
 * SCRBRD — which modules this session may see, and what that is NOT.
 *
 * THIS FILE DECIDES NOTHING. The API refuses a switched-off module's reads
 * (readResource in services/api/read/read-api.mjs) and its writes (the route
 * dispatcher in server.mjs), both by asking the database the same question. If
 * every answer here were wrong, a client would draw the wrong menu and receive
 * exactly the same rows it does now.
 *
 * What it is for is laying out a shell. A destination whose reads will all be
 * refused is a destination that should not be in the menu, and a school that
 * has switched off Injuries should not have to explain to its coaches why the
 * screen is there and empty.
 *
 * UNKNOWN MEANS ON, which is the opposite of the database's rule and correct
 * for the opposite reason. In Postgres an unrecognised key is a switch nobody
 * decided about, so it is off — default deny, because the answer gates data.
 * Here the answer gates a MENU: defaulting to off would blank the navigation
 * during the first render of every session, and on a slow connection would
 * blank it for seconds. Nothing is exposed by drawing a destination early; the
 * reads behind it are refused regardless.
 */
import { api, signedIn } from "./api.js";
import { MODULE_OF_NAV } from "@scrbrd/policy/modules";
import { ROLES, navForRoles, personaFor } from "../design/roles.js";
import { profile } from "./session.js";
import { shownAs, useShownAs } from "./showAs.js";
import { useEffect, useState } from "react";

// key → boolean, or null before the first answer. Module-level rather than
// per-component: the shell, the mobile navigation and the role switcher all
// ask, and three components each firing their own read of the same row set
// would be three round trips for one answer.
let _features = null;
let _inflight = null;

/** Forget everything on sign-out. A shared device must not carry a school's switches. */
export function resetFeatures() { _features = null; _inflight = null; }

async function load() {
  if (_features) return _features;
  if (_inflight) return _inflight;
  _inflight = (async () => {
    try {
      const { rows } = await api("/api/read/my_features");
      _features = Object.fromEntries(rows.map((r) => [r.key, r.enabled === true]));
    } catch {
      // A failed read is not a school that switched everything off. Leaving the
      // map empty means featureOn() answers true for everything, the menu draws
      // as it always did, and the reads behind it decide — which is where the
      // decision belongs anyway.
      _features = {};
    } finally {
      _inflight = null;
    }
    return _features;
  })();
  return _inflight;
}

/** Is this module or feature on for this session? Unknown is on — see above. */
export function featureOn(key) {
  if (!_features) return true;
  return _features[key] !== false;
}

/**
 * SWITCHED OFF MEANS HIDDEN (Kameel, 13 Nov 2026): "Anything that's switched
 * off for a user should be hidden for that user but still record data."
 *
 * The one test every screen asks of a feature map: is this key answered OFF?
 * Only an explicit false hides, so unknown stays on (above) and a failed read
 * draws what it always drew. Presentation only: hiding a thing gives nobody a
 * capability, and the server still refuses whatever it refuses.
 * @param {Record<string, boolean> | null | undefined} features
 * @param {string | null | undefined} key
 */
export const isOff = (features, key) => !!key && features?.[key] === false;

/**
 * A nav destination's module, answered off: the shell's own rule (useNav)
 * for a door drawn somewhere other than the menu — a search result, a quick
 * link, a "Open the bus" on a queue row. Module only; the capability half of
 * whether the door is drawn stays with the screen that draws it.
 * @param {Record<string, boolean> | null | undefined} features
 * @param {string} navKey
 */
export const navOff = (features, navKey) => isOff(features, MODULE_OF_NAV[navKey]);

/**
 * The sports to draw: the ones switched on for this session. A sport that is
 * off is not drawn at all (no "SOON" badge); its fixtures are history the
 * school keeps, and they still read where fixtures are read.
 * @param {any[]} sports
 */
export const sportsOn = (sports) => (sports ?? []).filter((s) => s?.enabled === true);

/**
 * The feature map for this session, fetched once.
 *
 * Returns `{ features, ready }`. `ready` is worth having: an administrator's
 * screen that says "Analytics is on" before the answer arrives is stating
 * something it does not know.
 */
export function useFeatures() {
  const [state, setState] = useState(() => ({ features: _features ?? {}, ready: !!_features }));
  useEffect(() => {
    if (!signedIn()) { setState({ features: {}, ready: true }); return; }
    let cancelled = false;
    load().then((f) => { if (!cancelled) setState({ features: f, ready: true }); });
    return () => { cancelled = true; };
  }, []);
  return state;
}

/**
 * The destinations to draw: the role's navigation, narrowed by what is on.
 *
 * AN AND, in that order, and the order is the whole point. `navFor` has
 * already filtered to the capabilities this role holds; this only removes
 * more. There is no path through this function that adds a destination a role
 * did not already have — switching a module on for somebody who cannot hold
 * its capability gives them nothing, which is what makes the settings screen
 * safe to hand to a school administrator.
 */
export function useNav(role) {
  const { features } = useFeatures();
  const as = useShownAs();
  // A signed-in person's menu comes from the assignments they actually hold
  // — a pupil is `player` and `selfaccess`, a coach who is also a parent is
  // both — not from the one role the shell chose to badge them with. The
  // demo has no assignments and falls back to the persona. Presentation
  // either way: a destination drawn here is still refused by the API if the
  // person may not read what is behind it.
  const held = profile()?.assignments?.map((a) => a.role) ?? [];
  const nav = held.length ? navForRoles([...new Set(held)]) : (ROLES[role]?.nav ?? []);
  // Shown as one of his roles (lib/showAs.js), he still opens everything he could: a pupil shown as the scorer he
  // also is reaches the scorer's own screens beside his four.
  const also = as ? navForRoles(as.roles).filter((k) => !nav.includes(k)) : [];
  return [...nav, ...also].filter((k) => !navOff(features, k));
}

/**
 * What the dock, the menu and the rail draw: the destinations of the one role he asked to be shown (lib/showAs.js),
 * or useNav's, which is everything. Never wider than useNav.
 * @param {string} role
 */
export function useShownNav(role) {
  const all = useNav(role);
  const as = useShownAs();
  if (!as) return all;
  const his = navForRoles(as.roles);
  return his.filter((k) => all.includes(k));
}

/** Which app is laid out: personaOf(), for the one role shown where he chose one. @param {string} role */
export function shownPersonaOf(role) {
  const as = shownAs();
  return as ? personaFor(as.roles) : personaOf(role);
}

/**
 * Which persona app the shell lays out — "family", "pupil", or null for the
 * staff application (step 4 §2.0) — from the same roles useNav() reads: the
 * assignments actually held, or, in the demo, the persona and the roles it
 * comes with. Layout only; it decides which bar and header are drawn and
 * nothing about what any read returns.
 */
export function personaOf(role) {
  return personaFor(heldRoles(role));
}

/**
 * The roles this session holds: the assignments actually held, or, in the
 * demo (no assignments), the persona and the roles it comes with — the set
 * personaOf() and useNav() read. Presentation only.
 * @param {string} role  the shell's badge role
 * @returns {string[]}
 */
export function heldRoles(role) {
  const held = profile()?.assignments?.map((a) => a.role) ?? [];
  return held.length ? [...new Set(held)] : [role, ...(ROLES[role]?.also ?? [])];
}

// ── The sports this session's schools run ──
//
// Separate from the feature map above even though a sport IS a feature_flag
// row, because the shell needs more than the boolean: which sports exist, what
// each is called, and how much of the product works for it. my_features
// carries only key and enabled, and a switcher drawn from that could say a
// school has hockey without being able to say whether hockey has a scorer.
let _sports = null;
let _sportsInflight = null;

/** Forget them on sign-out, for the same reason the feature map is forgotten. */
export function resetSports() { _sports = null; _sportsInflight = null; }

async function loadSports() {
  if (_sports) return _sports;
  if (_sportsInflight) return _sportsInflight;
  _sportsInflight = (async () => {
    try {
      const { rows } = await api("/api/read/sports");
      _sports = rows;
    } catch {
      // No list rather than a guessed one. The switcher renders nothing, which
      // is honest — the alternative is the hard-coded array this replaced,
      // which claimed three sports were coming and one was live whatever the
      // school had actually been granted.
      _sports = [];
    } finally {
      _sportsInflight = null;
    }
    return _sports;
  })();
  return _sportsInflight;
}

/**
 * `{ sports, ready }`, fetched once for the whole shell.
 *
 * Each row carries `enabled` and `engine` SEPARATELY, and a caller must keep
 * them apart. A sport can be granted with a fixture engine and no scoring one,
 * and that is a useful state — schedule, squad, availability, transport and
 * officials all work — so rendering it as "live" promises a scorer's screen
 * that does not exist, while rendering it as "soon" hides something the school
 * is already paying for.
 */
export function useSports() {
  const [state, setState] = useState(() => ({ sports: _sports ?? [], ready: !!_sports }));
  useEffect(() => {
    if (!signedIn()) { setState({ sports: [], ready: true }); return; }
    let cancelled = false;
    loadSports().then((s) => { if (!cancelled) setState({ sports: s, ready: true }); });
    return () => { cancelled = true; };
  }, []);
  return state;
}

/**
 * How a sport should read on a badge. Three states, not two.
 *
 * The list this replaced had `live: true | false`, which forced every
 * not-fully-built sport into "SOON" — including the ones whose fixture half is
 * finished and switched on. That is the distinction the whole sport catalogue
 * exists to carry, so it is not going to be flattened here.
 */
export function sportBadge(s) {
  if (!s?.enabled) return { text: "SOON", tone: "amber" };
  if (s.engine === "scoring") return { text: "LIVE", tone: "emerald" };
  return { text: "FIXTURES", tone: "sky" };
}
