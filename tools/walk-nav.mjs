/**
 * How a walk opens a destination now that the menu is the homes
 * (EXPERIENCE_PASS §1.2, Q4, decided 13 Nov: the folded `nav-` ids go, and
 * each walk moves to `home-<home>-section-<key>`).
 *
 * `destLocator(page, key)` answers the button that opens destination `key`
 * the way a person reaches it: its own menu entry where it still has one;
 * else its home's entry, tapped, and then the section on that home's bar
 * (Training is Team, then Training); else the entry of the home it sits
 * under, tapped, and then its link on that bar (Competitions and the Rulebook
 * on the Matches bar, Fields on the Logistics bar); the bell for the
 * notices. A destination the reader is not offered comes back as a locator
 * with nothing in it, so a walk's own "not offered" branch still says so.
 *
 * The homes come from the app's own design/homes.js (it imports nothing), so
 * a walk and the shell cannot disagree about where a destination lives.
 */
import { HOMES, UNDER, homeOf } from "../apps/web/src/design/homes.js";

/** The menu entry a home is drawn under for this reader: its own key, or the first of its sections he reaches. */
async function entryOf(page, home) {
  return entryAmong(page, [home, ...HOMES[home].sections.map((s) => s.from)]);
}

/**
 * The first of these destinations with a menu entry: on the rail, on the phone's dock, or, for a key the dock leaves
 * out (lib/dock.js dockLeftOut: a SuperAdmin's Team and Logistics, a staff parent's Family and Logistics, the
 * Rulebook of a reader with no Matches), in the header's Menu, which is opened for it.
 * @param {import("playwright-core").Page} page @param {string[]} keys
 */
async function entryAmong(page, keys) {
  for (const k of keys) {
    const l = page.locator(`[data-testid="mnav-${k}"], [data-testid="nav-${k}"]`).first();
    if (await l.count()) return l;
  }
  const name = page.locator('[data-testid="header-account"]').first();
  if (!(await page.locator('[data-testid="mnav"]').count()) || !(await name.count())) return null;
  if ((await name.getAttribute("aria-expanded")) !== "true") await name.click({ timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(250);
  for (const k of keys) {
    const l = page.locator(`[data-testid="header-account-menu"] [data-testid="nav-${k}"]`).first();
    if (await l.count()) return l;
  }
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(150);
  return null;
}

/**
 * @param {import("playwright-core").Page} page @param {string} key  a nav destination
 * @param {number} [wait]  ms after the home's entry is tapped, for its bar to draw
 * @returns {Promise<import("playwright-core").Locator>}
 */
export async function destLocator(page, key, wait = 900) {
  const direct = page.locator(`[data-testid="mnav-${key}"], [data-testid="nav-${key}"]`).first();
  if (await direct.count()) return direct;
  if (key === "notifications") return page.locator('[data-testid="topbar-alerts"]').first();
  // Settings is at the rail's foot on a laptop and Raise a concern in its header (both found above); on a phone both
  // are in the header's Menu (Kameel, 26 Dec 2026), which is opened for them.
  if (key === "settings" || key === "safeguarding") {
    const name = page.locator('[data-testid="header-account"]').first();
    if (await name.count()) {
      if ((await name.getAttribute("aria-expanded")) !== "true") await name.click({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(250);
    }
    return page.locator(`[data-testid="nav-${key}"]`).first();
  }
  // Not a home's section nor under one: its own entry, on the rail, the dock, or under the name on a phone.
  const folded = homeOf(key) !== key;
  if (!folded && !UNDER[key]) return (await (HOMES[key] ? entryOf(page, key) : entryAmong(page, [key]))) ?? direct;
  const step = async (/** @type {import("playwright-core").Locator | null} */ l) => {
    if (!l || !(await l.count())) return false;
    await l.click({ timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(wait);
    return true;
  };
  const h = homeOf(key);
  if (HOMES[h] && h !== key) {
    await step((await entryOf(page, h)) ?? (await destLocator(page, h, wait)));
    // The home's bar is drawn with its screen, which a busy machine takes longer than the wait to load.
    await page.locator(`[data-testid="home-${h}-sections"]`).first().waitFor({ timeout: 4000 }).catch(() => {});
    return page.locator(`[data-testid="home-${h}-section-${key}"]`).first();
  }
  if (UNDER[key]) {
    const up = await entryOf(page, UNDER[key]);
    // The Rulebook of a reader with no Matches, on a phone: under his name (entryAmong opens the sheet for it).
    if (!up && key === "rulebook") return (await entryAmong(page, ["rulebook"])) ?? direct;
    await step(up);
    return page.locator(`[data-testid="home-${UNDER[key]}-link-${key}"]`).first();
  }
  return direct;
}

/**
 * The boy's panel on Squad, whichever this width draws (Stitch slice 28): under his row below 1200 wide, his page's
 * panel beside the list from 1200. One at a time, never both.
 * @param {import("playwright-core").Page} page
 */
export const boyPanel = (page) => page.locator('[data-testid="squad-panel"], [data-testid="squad-desk-panel"] [data-testid="player-page"]');

/**
 * One of that panel's two actions, by either form's id. A walk that says an action is NOT offered checks boyPanel is
 * drawn too, or it proves nothing.
 * @param {import("playwright-core").Page} page @param {"edit-profile" | "set-availability"} what
 */
export const boyAction = (page, what) => boyPanel(page).locator(`[data-testid="player-${what}"], [data-testid="player-page-${what}"]`);

/** The menu's words before the homes, each the destination it opened (EXPERIENCE_PASS §1.5, Q4). */
const OLD_WORDS = [
  ["Dashboard", "dashboard"], ["Newsfeed", "news"], ["Match Centre", "matches"], ["Calendar", "calendar"],
  ["Competitions", "competitions"], ["Leagues", "leagues"], ["Officials", "officials"], ["Squad", "squad"],
  ["Profiles", "profiles"], ["Selection", "selection"], ["Injuries", "injuries"], ["Analytics", "analytics"],
  ["Skills", "skills"], ["Training", "training"], ["Fields", "fields"], ["To resolve", "readiness"],
  ["Alerts", "notifications"], ["Notifications", "notifications"], ["Notices", "notifications"], ["Safeguarding", "safeguarding"],
  ["Settings", "settings"], ["Rulebook", "rulebook"],
  // Slice 6: the office's entries are the School home's sections, the platform's the Platform home's.
  ["Staff", "staff"], ["Management", "management"], ["Modules", "modules"], ["Sponsors", "sponsors"],
  ["Pitch Deck", "pitchdeck"],
];

/**
 * Settings' tabs before Slice 6, each the destination its part lives at now (EXPERIENCE_PASS §1.6): People and
 * Import under School, People; Roles under School, Access; School as School, Record; Roadmap, Support and the DLS
 * table on the Platform home. Me and a pupil's own Passport stay the person's own Settings, under their name.
 */
export const SETTINGS_PART = Object.freeze({
  users: "staff", import: "staff", roles: "management", school: "record",
  upgrades: "roadmap", support: "support", dls: "dls", me: "settings", passport: "settings",
});

/**
 * Open what was Settings' tab `tab`, where it lives now: the section of its home (through destLocator), or the
 * person's own Settings from the header for Me and Passport, and then that tab where there is a strip to choose
 * it from. Resolves false when the reader is not offered it (the walk's own "not offered" branch).
 * @param {import("playwright-core").Page} page @param {string} tab  an old `settings-tab-<tab>` id
 */
export async function openSettingsPart(page, tab, wait = 900) {
  const key = SETTINGS_PART[tab];
  if (!key) return false;
  const l = await destLocator(page, key, wait);
  if (!(await l.count())) return false;
  await l.click({ timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(wait);
  if (key !== "settings") return true;
  const t = page.locator(`#settings-tab-${tab}`);
  if (await t.count()) await t.click({ timeout: 4000 }).catch(() => {});
  else if (tab !== "me") return false;
  await page.waitForTimeout(300);
  return true;
}

/**
 * A walk that finds a destination by its menu word: the menu button with that
 * word if there still is one (the persona bars' words stand, and so do
 * Logistics); else the destination that word
 * named, reached through its home (destLocator).
 * @param {import("playwright-core").Page} page @param {RegExp | string} label
 */
export async function destByWord(page, label) {
  // A boy's page has links to its own parts, "Skills" among them: those are not the way to a screen.
  const l = page.locator('nav:not([data-testid="profile-jumps"]) button', { hasText: label }).first();
  if (await l.count()) return l;
  const re = label instanceof RegExp ? label : new RegExp(String(label));
  const hit = OLD_WORDS.find(([w]) => re.test(w));
  return hit ? destLocator(page, hit[1]) : l;
}

/**
 * Staff Settings → Me is a list of rows, each opening its own page (redesign slice 24d): open row `id`
 * ("clearances", "health", "appearance", "sign-in", "sign-out", "alerts", "access") from the list, Back first if
 * another row's page is open. Resolves false when the row is not drawn for this reader: a pupil's or a parent's Me
 * has no rows, its parts drawn whole as before, so a walk that reaches those calls this and carries on.
 * @param {import("playwright-core").Page} page @param {string} id @param {number} [wait]
 */
export async function openSettingsRow(page, id, wait = 600) {
  const back = page.locator('[data-testid="settings-page-back"]').first();
  if (await back.count()) {
    await back.click({ timeout: 4000 }).catch(() => {});
    await page.locator('[data-testid="settings-rows"]').first().waitFor({ timeout: 6000 }).catch(() => {});
  }
  const row = page.locator(`[data-testid="settings-row-${id}"]`).first();
  if (!(await row.count())) return false;
  await row.click({ timeout: 4000 }).catch(() => {});
  const opened = await page.locator(`[data-testid="settings-page-${id}"]`).first().waitFor({ timeout: 6000 }).then(() => true).catch(() => false);
  await page.waitForTimeout(wait);
  return opened;
}

/** On My profile, open "About me", where a pupil's health, record, conduct and consents are folded. Opened already, it is left open. */
export async function openAbout(page) {
  const b = page.locator('[data-testid="me-about-open"]').first();
  await b.waitFor({ timeout: 12000 }).catch(() => {});
  if (await b.getAttribute("aria-expanded").catch(() => null) === "false") await b.click({ timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(600);
}
