#!/usr/bin/env node
/**
 * Accessibility, checked in a real browser — in BOTH themes.
 *
 * design.md's §5.1 audit found zero focus states across 164 buttons, zero
 * labels on 18 inputs, one ARIA attribute in the entire app, and no
 * prefers-reduced-motion support. Those are not polish items. Between them
 * they mean the app cannot be operated without a mouse, cannot be operated by
 * a screen reader, and makes someone with a vestibular disorder unwell on the
 * one screen they cannot look away from.
 *
 * This walk checks the things that would silently come back: a new button with
 * no name, a new input with no label, an outline:none somebody added to make a
 * field look tidier.
 *
 * 2.1 (DESIGN_DIRECTION §3.1, §3.8). The whole walk runs twice — the device
 * set to dark (Floodlit) and to light (Daylight) — and adds:
 *   - the theme in use is the device's, decided before the app's script runs
 *     (no flash of the wrong one), and the browser's theme-color follows it;
 *   - a switch while the app is open applies everywhere: after one, nothing on
 *     screen still wears the previous theme's surfaces (the trap of a colour
 *     copied into a constant at import time);
 *   - the override on the pad's menu wins over the device, and is remembered;
 *   - THE TYPE FLOOR, as a ratchet: rendered text under 12px is counted on
 *     every screen this walk visits, and may not rise above TYPE_FLOOR_CEILING;
 *   - THE TAP FLOOR on the pad (§3.5, step 2): anything tapped under 44px,
 *     against TAP_FLOOR_CEILING — 0;
 *   - RENDERED CONTRAST, as a ratchet: text whose colour does not clear AA
 *     against the background it is actually drawn on, per theme, may not rise
 *     above CONTRAST_CEILING. design.test.mjs proves the TOKENS read; this
 *     proves the SCREENS use them where they read.
 *   - EMOJI IN CONTROLS, as a ratchet (§3.4, step 1b): emoji in the text of a
 *     button, link, tab, label, heading or nav, or in a control's name, per
 *     screen, may not rise above EMOJI_CEILING — which is 0. The static half,
 *     for screens this walk never opens, is apps/web/test/icons.test.mjs.
 *
 *   pnpm build && node tools/smoke-a11y.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { port } from "./db-url.mjs";
import { captainApi, IDS, MATCH } from "./a11y-captain-mock.mjs";
import { cockpitApi, MATCH as COCKPIT } from "./a11y-cockpit-mock.mjs";
import { signupApi } from "./a11y-signup-mock.mjs";
import { importApi } from "./a11y-import-mock.mjs";
import { listingApi, MATCH as LISTING_MATCH } from "./a11y-listing-mock.mjs";
import { selectionApi, OPEN as SEL_OPEN, SHUT as SEL_SHUT, UNION as SEL_UNION } from "./a11y-selection-mock.mjs";
import { termsApi, CHILD as TERMS_CHILD } from "./a11y-terms-mock.mjs";
import { departedApi, CHILD as DEPARTED_CHILD } from "./a11y-departed-mock.mjs";
import { buildWebForWalk, WEB_TEST_ROOT } from "./web-test-build.mjs";
import { narrowAudit, smallFieldType } from "./a11y-narrow.mjs";
import { T as TOKENS } from "../apps/web/src/design/tokens.js";
import { shellHtml } from "../services/api/public/public-api.mjs";
import { inningsStart, batters, bowler, ball, BALL_TYPE } from "@scrbrd/scoring";
import { moreMenuKeys, openDetails, pickTab } from "./walk-tabs.mjs";
import { afterReads } from "./walk-wait.mjs";
import { destLocator, destByWord, openSettingsPart, openSettingsRow } from "./walk-nav.mjs";

const PORT = port(4331);
const SIGNUP_PORT = port(4332);   // the walk's own build for the sign-in screens (tools/web-test-build.mjs)
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

/**
 * Rendered text under 12px, per screen this walk visits — the §3.2 floor
 * ("nothing read is below 12px"), as a RATCHET. Step 1a records where the app
 * is; the screens are resized in later steps and each one lowers its number
 * here. A number may go down and must never go up: a new 9px label is a new
 * failure. The count is the same in both themes (a theme changes colour, not
 * size), and both are checked against it.
 *
 * Measured 2026-09-25 on the demo build, 1280×720, as Head Coach. The pad
 * was 44; step 2 (the pad on the new foundations, 2026-09-26) took it to 0.
 * Step 3 (the day sheet, 2026-09-26) took the dashboard to 18 — the KPI
 * tiles' own 8/9/10/11px labels are gone with them; the 18 that remain are
 * the shell (Sidebar, TopBar) every screen carries, not the day sheet's own
 * markup. Match Centre's own scores, dates and card buttons moved onto the
 * 12px floor the same day, to 31; its remainder is the same shell plus
 * Badge/Pill/WeatherChip, shared components step 3's "light touch" left for
 * their own screens rather than widening this change into every user.
 * Step 3c (the Match Centre rebuilt, 2026-09-26) took it to 18: the card's
 * competition and bus are body text now and WeatherChip is on the floor, so
 * what remains is the shell, as on the day sheet. `matchview` is the
 * fixture's own view (views/matchcentre/), its Scorecard tab, measured from
 * step 3c on: the shell and nothing of its own.
 */
const TYPE_FLOOR_CEILING = {
  // CRI-0.5 (2026-10-28): every text size under 12px in apps/web/src raised to
  // the floor (CRICINFO_GAP_PLAN.md). login, dashboard, Match Centre, the match
  // view, Analytics and Career measured at the counts below; the one left on
  // each is in the shared shell, the same element on every screen.
  // The public home page (home.html): 0 since the cinematic page (2026-10-07).
  landing:     0,
  login:       0,
  dashboard:   1,
  matchcentre: 1,
  matchview:   1,
  pad:         0,
  // Step 3b: the pad again, after an over is recorded, so the chips on the
  // board are on screen and counted. 0, like the pad.
  padOver:     0,
  // SCRBRD-095 item 2: the Pro hub — scoring.jsx's ScoringHub/ScoringPanel
  // and the cards it shows (panels.jsx, charts.jsx' ManhattanChart) — which
  // this walk never opened before. Measured 2026-09-27 at 0, once the hub's
  // own Lbl/Badge eyebrows and pills were brought onto the shared floor.
  pro:         0,
  // SCRBRD-102 (2026-09-28), the first time this walk opened either. Both
  // carried their own sub-12px labels — the Analytics tab's WormChart legend
  // and per-batter/bowler figures (scorer/charts.jsx), the Career tab's
  // headings, roster list and tab strip (ProfilesView.jsx) — brought onto the
  // floor here, same as dashboard's and Match Centre's own labels were.
  // Analytics is left at 18, matching matchcentre/matchview exactly: the
  // shell (Sidebar, TopBar) and nothing of the tab's own. Career was left at
  // 30 — the same 18-item shell, plus 12 the fix above could not plainly
  // reach: eight roster-row avatar initials (ui/primitives.jsx's Avatar,
  // sized off the avatar itself) and four hero badges (that file's own
  // Badge, 9px by default) — both shared by some 28 other screens, so
  // lowering either's own floor was left as the design-system change, not
  // that one.
  //
  // That change: Avatar's initials no longer shrink under 12px — below a
  // ~34px avatar the circle grows to fit the floor instead — and Badge moved
  // its 9px onto the same floor as scorer/ui.jsx's own Badge already drew at
  // (padding grew with it, not a one-off override). Every one of the 28
  // screens these two primitives share inherits it, and Career — the one
  // screen this walk had already found sub-floor instances on — drops
  // straight to the 18-item shell, matching Analytics.
  analytics:   1,
  career:      1,
  // SCRBRD-138 phase A (2026-10-02): the captain's view, on a phone, against
  // the walk's own API (tools/a11y-captain-mock.mjs). The card on a pupil's
  // Home, the section on his fixture, and the Captain tab fielding, batting
  // and after — born at 0, and it stays there: the screens are new, so no
  // shell or shared component is priced in.
  captainhome:    0,
  captainfixture: 0,
  captainfield:   0,
  captainbat:     0,
  captainafter:   0,
  // SCRBRD-138 phase B (2026-10-14): the coach's plan, on a phone. THE PLAN block on a pupil's fixture, the Captain tab's row
  // opened, the coach's composer empty and refused (the refusal read out), and his own block with Withdraw asked. New
  // screens, so born at 0: nothing of the shell is priced in, because each is measured inside its own region.
  planblock: 0, planrow: 0, plancomposer: 0, planrefusal: 0, plancoach: 0,
  // SCRBRD-133 G1: the ground display at its three sizes — 1920×1080,
  // 1024×768, 390×844 — over every panel the rotation shows. Every size is
  // max(12px, vmin), so 0 from the first measurement, and kept there.
  display1080: 0,
  display768:  0,
  display390:  0,
  // SCRBRD-136/137 phase A (2026-10-02): the coach's cockpit, on a phone, against the
  // walk's own API (tools/a11y-cockpit-mock.mjs): the Dashboard's match-day card, the
  // Coach tab before the first ball and live, and the feed's drawer (on the day, and live with
  // phase B's S2c, cockpitlivedrawer). Measured inside the
  // cockpit's own regions (the card, the tab, the drawer) — the staff shell around them
  // is priced into dashboard and matchview above, not here. Born at 0, and kept there.
  cockpithome:   0,
  cockpitday:    0,
  cockpitlive:   0,
  cockpitdrawer: 0, cockpitlivedrawer: 0, cockpittrail: 0,
  // Pick the side (2026-10-03): the coach's dialog naming the side, opened from the Coach
  // tab's side panel, on a phone; measured inside its own region. Born at 0, and kept there.
  pickside:      0,
  // SCRBRD-140 phase 1 (2026-10-02): the sign-in screens, on a phone, against the walk's
  // own API (tools/a11y-signup-mock.mjs): the Google block on the sign-in screen and its
  // "waiting for your school office" state, the no-school screen with the parent's form
  // open, Me's Ways to sign in, and the office's Claims list on People. Measured inside
  // their own regions. Born at 0, and kept there.
  signuplogin:    0,
  signupclaim:    0,
  signupnoschool: 0,
  signupme:       0,
  signupclaims:   0,
  // NOTIFICATIONS S4: Me's What reaches your phone (the same walk). Born at 0.
  alertprefs:     0,
  // Practice Match, phase 1 (2026-10-02): every screen of it, on a phone —
  // the way in and the Resume card on the scorer's start screen, the six
  // steps of the setup, the pad's title bar with its label, the weather
  // sheet, the list and its confirmation. Born at 0, and they stay there.
  practicestart: 0, practiceresume: 0, practicematch: 0, practiceteams: 0, practicesquad: 0, practicetoss: 0,
  practiceopeners: 0, practicebowler: 0, practicepad: 0, practiceweather: 0, practicelist: 0, practiceconfirm: 0,
  // Settings → Import and Staff (the office, on a desktop, against tools/a11y-import-mock.mjs): the panel idle,
  // with a bad line reported, and clean; the Staff list and one person opened. Measured inside their own
  // regions. Born at 0, and kept there.
  importidle: 0, importproblems: 0, importclean: 0, staffcards: 0, staffdetail: 0,
  // The school's listing switch (Settings → School), the fixture panel's listing line and Fields → Add ground
  // (the director of sport, against tools/a11y-listing-mock.mjs), at 1280 wide and, with an m, at 390: the switch
  // off, on and a reader's (disabled, with its reason), the line, the form, the form with a refusal showing.
  // Measured inside their own regions. Born at 0, and kept there.
  listing: 0, listingon: 0, listingro: 0, listingline: 0, addground: 0, addgrounderr: 0, listingm: 0, listingonm: 0, listingrom: 0, listinglinem: 0, addgroundm: 0, addgrounderrm: 0, selection: 0, selectionrows: 0, selectionempty: 0, selectionpassport: 0, selectionclosed: 0, selectionm: 0, selectionrowsm: 0, selectionemptym: 0, selectionpassportm: 0, selectionclosedm: 0, trend: 0, termsgate: 0, termsfamily: 0, termssheet: 0, termsagreed: 0, termsgatem: 0, termsfamilym: 0, termssheetm: 0, termsagreedm: 0, closedcard: 0, departedhome: 0, closedcardm: 0, departedhomem: 0,
  // GA-I13: the scorer's home, on a phone, measured inside its own region — a Resume card with a count, the
  // fixtures with their states, the lines before the toss. Born at 0, and kept there.
  scorerhome: 0,
};                   // 115 in all (SCRBRD-131: the bell's count came onto 12px, one off each shell screen)

/**
 * Things tapped under 44px, on the pad (§3.5, §3.8: "no tappable element
 * under 44px on the pad"): every visible button, link, input and control
 * whose box is under 44 in either dimension. The pad is the screen used
 * one-handed, outdoors, under time pressure; step 2 took it to 0 and it
 * stays there. The same in both themes.
 */
const TAP_FLOOR_CEILING = {
  pad:         0,
  padOver:     0,
  // SCRBRD-095 item 2: the Pro hub's own keys and pills, not only the pad's.
  pro:         0,
  // SCRBRD-102 (2026-09-28) considered the Analytics and Career tabs for
  // this ratchet too, and left them out: every tappable thing under 44px on
  // either is the Sidebar/TopBar shell every screen carries (28 on
  // Analytics, 36 on Career, mostly the same nav rail matchcentre and
  // matchview also draw), not a control of the tab's own — the same reason
  // matchcentre, matchview and dashboard are not in this map either. Tracked
  // instead under the type floor below, which already prices the shell in
  // at 18 per screen.
  //
  // SCRBRD-138 phase A: the captain's view, on a phone. Everything the view
  // adds is 44px or more (its section and tab hold no control at all). What
  // is counted is the shell's, not the view's: the skip link (119x34, on
  // every screen) and, on the fixture, the pupil fixture header's own "map"
  // link (29x17, STEP4 S3, found here and left for its own change).
  captainhome:    0,
  captainfixture: 0,
  captainfield:   0,
  captainbat:     0,
  captainafter:   0,
  planblock: 0, planrow: 0, plancomposer: 0, planrefusal: 0, plancoach: 0,
  // SCRBRD-136/137: the cockpit's card, tab and drawer: every control 44px or more.
  cockpithome:   0,
  cockpitday:    0,
  cockpitlive:   0,
  cockpitdrawer: 0, cockpitlivedrawer: 0, cockpittrail: 0, pickside: 0,
  // GA-I13: the scorer's home, inside its region: every control 44px or more.
  scorerhome: 0,
  // SCRBRD-140: the sign-in screens: every control 44px or more.
  signuplogin:    0,
  signupclaim:    0,
  signupnoschool: 0,
  signupme:       0,
  signupclaims:   0,
  // NOTIFICATIONS S4: Me's What reaches your phone (the same walk). Born at 0.
  alertprefs:     0,
  // Practice Match, phase 1: everything on these screens is tapped one-handed
  // in a field, and none of it is under 44px.
  practicestart: 0, practiceresume: 0, practicematch: 0, practiceteams: 0, practicesquad: 0, practicetoss: 0,
  practiceopeners: 0, practicebowler: 0, practicepad: 0, practiceweather: 0, practicelist: 0, practiceconfirm: 0,
  // Settings → Import and Staff (the office, on a desktop, against tools/a11y-import-mock.mjs): the panel idle,
  // with a bad line reported, and clean; the Staff list and one person opened. Measured inside their own
  // regions. Born at 0, and kept there.
  importidle: 0, importproblems: 0, importclean: 0, staffcards: 0, staffdetail: 0,
  // The school's listing switch (Settings → School), the fixture panel's listing line and Fields → Add ground
  // (the director of sport, against tools/a11y-listing-mock.mjs), at 1280 wide and, with an m, at 390: the switch
  // off, on and a reader's (disabled, with its reason), the line, the form, the form with a refusal showing.
  // Measured inside their own regions. Born at 0, and kept there.
  listing: 0, listingon: 0, listingro: 0, listingline: 0, addground: 0, addgrounderr: 0, listingm: 0, listingonm: 0, listingrom: 0, listinglinem: 0, addgroundm: 0, addgrounderrm: 0, selection: 0, selectionrows: 0, selectionempty: 0, selectionpassport: 0, selectionclosed: 0, selectionm: 0, selectionrowsm: 0, selectionemptym: 0, selectionpassportm: 0, selectionclosedm: 0, trend: 0, termsgate: 0, termsfamily: 0, termssheet: 0, termsagreed: 0, termsgatem: 0, termsfamilym: 0, termssheetm: 0, termsagreedm: 0, closedcard: 0, departedhome: 0, closedcardm: 0, departedhomem: 0,
};

/**
 * Text that does not clear AA (4.5:1; 3:1 at 24px, or 18.66px bold) against
 * the colour actually behind it, per theme and screen. A ratchet for the same
 * reason: under lights these are the 2.0 screens' own misses (white on the
 * cyan end of a gradient, a tint behind a tint), recorded, not fixed here;
 * in daylight they are this step's result. Text on an image or a gradient,
 * or set as a gradient, is not measured — its background is not one colour.
 */
const CONTRAST_CEILING = {
  // The pad's one — a run in "this over", emerald figure on an emerald tint
  // of itself, 9px (4.20:1 under lights, 4.39:1 in daylight) — went with step
  // 2: "this over" is on the board now, board.dim on board.face (6.34:1).
  // padOver (step 3b): the chips' figures, black or white on the chip's own
  // fill, and the day sheet's board with its Tier 2 line, are in these.
  //
  // SCRBRD-102 (2026-09-28) found the Analytics tab's Bowling Economy
  // figures, in daylight only — four amber Badges (an economy of 6–9,
  // scorer/ui.jsx's Badge) at 4.06:1, short of 4.5. The Badge's ink was
  // chosen for the full colour (textOn(color)) but drawn on a ~12%-opacity
  // tint of it (background:${color}1e), the same "figure on a tint of
  // itself" pattern padOver's own entry above names.
  //
  // Fixed at the token level rather than re-tuned per call site: warning now
  // has a readable half, semantic.warningText (design/tokens.js), the same
  // pairing critical and fielding already had, and textOn(D.amber) returns it.
  // Floodlit's is identical to warning itself (already 7.14:1 on the Badge's
  // own tint — nothing there needed to move); Daylight's is one shade darker
  // (5.74:1 on the surfaces, 4.92:1 on the Badge's own tint), still amber and
  // still clearly apart from critical's red and positive's green. Every
  // caller of textOn(D.amber) — Badge in both ui/primitives.jsx and
  // scorer/ui.jsx, and the handful of direct reads elsewhere — inherits it.
  // SCRBRD-138 phase A: the captain's view; SCRBRD-133 G1: the ground display's
  // three sizes, Floodlit on the floodlit pass and its own Daylight setting
  // (board.dim lifted) on the daylight one.
  floodlit: { landing: 0, login: 0, dashboard: 0, matchcentre: 0, matchview: 0, pad: 0, padOver: 0, analytics: 0, career: 0,
              captainhome: 0, captainfixture: 0, captainfield: 0, captainbat: 0, captainafter: 0,
              planblock: 0, planrow: 0, plancomposer: 0, planrefusal: 0, plancoach: 0,
              cockpithome: 0, cockpitday: 0, cockpitlive: 0, cockpitdrawer: 0, cockpitlivedrawer: 0, cockpittrail: 0, pickside: 0,
              signuplogin: 0, signupclaim: 0, signupnoschool: 0, signupme: 0, signupclaims: 0, alertprefs: 0,
              display1080: 0, display768: 0, display390: 0,
              practicestart: 0, practiceresume: 0, practicematch: 0, practiceteams: 0, practicesquad: 0, practicetoss: 0,
              practiceopeners: 0, practicebowler: 0, practicepad: 0, practiceweather: 0, practicelist: 0, practiceconfirm: 0,
              importidle: 0, importproblems: 0, importclean: 0, staffcards: 0, staffdetail: 0,
              listing: 0, listingon: 0, listingro: 0, listingline: 0, addground: 0, addgrounderr: 0, listingm: 0, listingonm: 0, listingrom: 0, listinglinem: 0, addgroundm: 0, addgrounderrm: 0, selection: 0, selectionrows: 0, selectionempty: 0, selectionpassport: 0, selectionclosed: 0, selectionm: 0, selectionrowsm: 0, selectionemptym: 0, selectionpassportm: 0, selectionclosedm: 0, trend: 0, termsgate: 0, termsfamily: 0, termssheet: 0, termsagreed: 0, termsgatem: 0, termsfamilym: 0, termssheetm: 0, termsagreedm: 0, closedcard: 0, departedhome: 0, closedcardm: 0, departedhomem: 0,
              scorerhome: 0 },
  daylight: { landing: 0, login: 0, dashboard: 0, matchcentre: 0, matchview: 0, pad: 0, padOver: 0, analytics: 0, career: 0,
              captainhome: 0, captainfixture: 0, captainfield: 0, captainbat: 0, captainafter: 0,
              planblock: 0, planrow: 0, plancomposer: 0, planrefusal: 0, plancoach: 0,
              cockpithome: 0, cockpitday: 0, cockpitlive: 0, cockpitdrawer: 0, cockpitlivedrawer: 0, cockpittrail: 0, pickside: 0,
              signuplogin: 0, signupclaim: 0, signupnoschool: 0, signupme: 0, signupclaims: 0, alertprefs: 0,
              display1080: 0, display768: 0, display390: 0,
              practicestart: 0, practiceresume: 0, practicematch: 0, practiceteams: 0, practicesquad: 0, practicetoss: 0,
              practiceopeners: 0, practicebowler: 0, practicepad: 0, practiceweather: 0, practicelist: 0, practiceconfirm: 0,
              importidle: 0, importproblems: 0, importclean: 0, staffcards: 0, staffdetail: 0,
              listing: 0, listingon: 0, listingro: 0, listingline: 0, addground: 0, addgrounderr: 0, listingm: 0, listingonm: 0, listingrom: 0, listinglinem: 0, addgroundm: 0, addgrounderrm: 0, selection: 0, selectionrows: 0, selectionempty: 0, selectionpassport: 0, selectionclosed: 0, selectionm: 0, selectionrowsm: 0, selectionemptym: 0, selectionpassportm: 0, selectionclosedm: 0, trend: 0, termsgate: 0, termsfamily: 0, termssheet: 0, termsagreed: 0, termsgatem: 0, termsfamilym: 0, termssheetm: 0, termsagreedm: 0, closedcard: 0, departedhome: 0, closedcardm: 0, departedhomem: 0,
              scorerhome: 0 },
};

/**
 * Emoji in the text of CONTROLS AND LABELS — buttons, links, tabs, menu
 * items, radios, options, form labels, headings, and everything inside a
 * <nav> — per screen, and in any control's aria-label (DESIGN_DIRECTION §3.4,
 * §3.8). Step 1b took every one out and put icons in their place; the ceiling
 * is where it left them, and like the type floor it may only go down. It is
 * the same in both themes. Content somebody wrote (a notice's body, a note)
 * is not a label and is not counted.
 *
 * Measured 2026-09-25 on the demo build, 1280×720, as Head Coach: 0 on every
 * screen. The same walk over the build before step 1b counted landing 1,
 * login 5, dashboard 24, match centre 24, pad 30 — in both themes.
 */
const EMOJI_CEILING = {
  landing:     0,
  login:       0,
  dashboard:   0,
  matchcentre: 0,
  matchview:   0,
  pad:         0,
  padOver:     0,
  // SCRBRD-095 item 2: the Pro hub was never opened by this walk before.
  pro:         0,
  // SCRBRD-102: neither was the Analytics tab or the Career tab.
  analytics:   0,
  career:      0,
  // SCRBRD-138 phase A: the captain's view.
  captainhome:    0,
  captainfixture: 0,
  captainfield:   0,
  captainbat:     0,
  captainafter:   0,
  planblock: 0, planrow: 0, plancomposer: 0, planrefusal: 0, plancoach: 0,
  // SCRBRD-136/137: the coach's cockpit.
  cockpithome:   0,
  cockpitday:    0,
  cockpitlive:   0,
  cockpitdrawer: 0, cockpitlivedrawer: 0, cockpittrail: 0, pickside: 0,
  // SCRBRD-140: the sign-in screens.
  signuplogin:    0,
  signupclaim:    0,
  signupnoschool: 0,
  signupme:       0,
  signupclaims:   0,
  // NOTIFICATIONS S4: Me's What reaches your phone (the same walk). Born at 0.
  alertprefs:     0,
  // SCRBRD-133 G1: the ground display (it has no controls at all).
  display1080: 0,
  display768:  0,
  display390:  0,
  // Practice Match, phase 1.
  practicestart: 0, practiceresume: 0, practicematch: 0, practiceteams: 0, practicesquad: 0, practicetoss: 0,
  practiceopeners: 0, practicebowler: 0, practicepad: 0, practiceweather: 0, practicelist: 0, practiceconfirm: 0,
  // Settings → Import and Staff (the office, on a desktop, against tools/a11y-import-mock.mjs): the panel idle,
  // with a bad line reported, and clean; the Staff list and one person opened. Measured inside their own
  // regions. Born at 0, and kept there.
  importidle: 0, importproblems: 0, importclean: 0, staffcards: 0, staffdetail: 0,
  // The school's listing switch (Settings → School), the fixture panel's listing line and Fields → Add ground
  // (the director of sport, against tools/a11y-listing-mock.mjs), at 1280 wide and, with an m, at 390: the switch
  // off, on and a reader's (disabled, with its reason), the line, the form, the form with a refusal showing.
  // Measured inside their own regions. Born at 0, and kept there.
  listing: 0, listingon: 0, listingro: 0, listingline: 0, addground: 0, addgrounderr: 0, listingm: 0, listingonm: 0, listingrom: 0, listinglinem: 0, addgroundm: 0, addgrounderrm: 0, selection: 0, selectionrows: 0, selectionempty: 0, selectionpassport: 0, selectionclosed: 0, selectionm: 0, selectionrowsm: 0, selectionemptym: 0, selectionpassportm: 0, selectionclosedm: 0, trend: 0, termsgate: 0, termsfamily: 0, termssheet: 0, termsagreed: 0, termsgatem: 0, termsfamilym: 0, termssheetm: 0, termsagreedm: 0, closedcard: 0, departedhome: 0, closedcardm: 0, departedhomem: 0,
  // GA-I13: the scorer's home.
  scorerhome: 0,
};

// Each theme's own surfaces and inks — values the other theme never uses — so
// finding one on screen after a switch means something kept the old theme.
// (Floodlit's primary and tertiary inks are also the always-black board's
// figure and dim, and Daylight's white is also every raised card's, so those
// are not evidence of anything and are left out.)
const FLOODLIT_ONLY = ["#05070a", "#0a0d13", "#11151d", "#1a1f29", "#242a36", "#a3adbb"];
const DAYLIGHT_ONLY = ["#eef0ea", "#f7f8f4", "#e3e7dd", "#10140f", "#4a5347", "#5e6857"];
const DAYLIGHT_CANVAS = "#eef0ea", FLOODLIT_CANVAS = "#05070a";

/** The page's theme, its canvas, and every visible element still drawn in one of `stale`. */
const staleOn = (page, stale) => page.evaluate((stale) => {
  const hex = (c) => {
    const m = c.match(/\d+(\.\d+)?/g);
    if (!m || (m[3] != null && Number(m[3]) === 0)) return null;   // transparent is no colour
    return "#" + m.slice(0, 3).map((x) => Number(x).toString(16).padStart(2, "0")).join("");
  };
  const hits = [];
  for (const el of document.querySelectorAll("body *")) {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || cs.visibility === "hidden" || cs.display === "none") continue;
    for (const p of ["backgroundColor", "color", "borderTopColor"]) {
      if (p === "color" && !el.textContent.trim()) continue;       // an ink with nothing written in it
      if (p === "borderTopColor" && parseFloat(cs.borderTopWidth) === 0) continue;
      const h = hex(cs[p]);
      if (h && stale.includes(h)) { hits.push(`<${el.tagName.toLowerCase()}> ${p}=${h} "${(el.textContent || "").trim().slice(0, 24)}"`); break; }
    }
  }
  return { theme: document.documentElement.dataset.theme, meta: document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
           body: getComputedStyle(document.body).backgroundColor, hits };
}, stale);

let pass = 0, fail = 0;
/**
 * I32 (the narrow-screen pass): while this is set, the walks that drive a phone run AGAIN at this width (320, the
 * narrowest phone), and `measure()` records no ratchet but holds the screen to narrowAudit's lists, every one of
 * which must be empty: nothing sideways, off the screen, clipped or overlapped; nothing under 12px or 44px; no text,
 * field edge or icon under its contrast. A11Y_ONLY=cockpit,pad,... runs just those walks, A11Y_NARROW_DEBUG=1 prints
 * every list, and A11Y_SHOTS=<dir> keeps a picture of each screen.
 * @type {{ width: number } | null}
 */
let NARROW = null;
const vw = (w = 390) => NARROW?.width ?? w;
const ONLY = process.env.A11Y_ONLY ? new Set(process.env.A11Y_ONLY.split(",")) : null;
const want = (k) => !ONLY || ONLY.has(k);
const ok = (n, c, detail) => { if (c) pass++; else { fail++; console.log("  ✗", n, detail ? `— ${detail}` : ""); } };
const group = (t) => console.log("\n" + t);
const rgbOf = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

// ── The ground display (SCRBRD-133 G1), served here without an API ──
// The shell the public router serves, and a public header and log as the
// router sends them — labels already decided, pseudonyms for ids — built
// with @scrbrd/scoring's own constructors: a chase, a pair in, two overs and
// a bit, so every panel of the cycle has something. The names are the
// design's own illustrative ones (SCRBRD-133's sketches), nobody real.
const DISPLAY_ID = "77777777-0000-0000-0000-0000000a11d0";
const DISPLAY_HEADER = { match: { id: DISPLAY_ID, homeLabel: "Hilton College 1XI", homeTeam: "1XI", homeCode: "HIL", awayLabel: "Kearsney College 1XI",
  awayTeam: "Kearsney College 1XI", awayOnPlatform: false, sport: "cricket", format: "T20", overs: 20, startsAt: "2026-09-26T08:00:00.000Z",
  ground: "Gordon Sherwood Oval", status: "live", tossWonBy: "home", tossDecision: "bat", published: { home: true, away: false },
  scores: [{ innings: 0, runs: 9, wickets: 0, balls: 8 }], result: null }, fold: { startsAt: "2026-09-26T08:00:00.000Z", format: "T20" } };
const DISPLAY_LOG = (() => {
  const P = (/** @type {number} */ n) => `a11d${String(n).padStart(8, "0")}`;
  const squad = [["D Erasmus", 1], ["R Pillay", 2], ["Batter", 3], ["Batter", 4], ["Batter", 5], ["Batter", 6], ["Batter", 7], ["Batter", 8],
    ["Batter", 9], ["Batter", 10], ["Batter", 11]].map(([label, n]) => ({ id: P(/** @type {number} */ (n)), label }));
  const theirs = [["K Naidoo", 21], ["Bowler", 22], ...Array.from({ length: 9 }, (_, i) => ["Bowler", 23 + i])].map(([label, n]) => ({ id: P(/** @type {number} */ (n)), label }));
  let seq = 0;
  const at = (/** @type {any} */ ev) => ({ ...ev, innings: 0, seq: ++seq, id: `e${String(seq).padStart(15, "0")}`, clientTs: Date.parse("2026-09-26T08:00:00Z") + seq * 30_000 });
  const events = [
    at(inningsStart({ battingTeam: "1XI", bowlingTeam: "Kearsney College 1XI", teamKey: "1XI", bowlingTeamKey: "Kearsney College 1XI", squad, bowlingSquad: theirs, overs: 20 })),
    at(batters({ striker: squad[0].id, nonStriker: squad[1].id })), at(bowler({ bowler: theirs[0].id })),
    ...[1, 0, 4, 0, 2, 1].map((v) => at(ball({ value: v }))), at(bowler({ bowler: theirs[1].id })),
    at(ball({ type: BALL_TYPE.WIDE, value: 0 })), at(ball({ value: 1 })), at(ball({ value: 0 })),
  ];
  return { matchId: DISPLAY_ID, servedOn: "2026-09-26", last: seq, events, people: { [P(1)]: "D Erasmus", [P(2)]: "R Pillay", [P(21)]: "K Naidoo" } };
})();

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  if (url === `/display/${DISPLAY_ID}`) {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(shellHtml({ view: "display", matchId: DISPLAY_ID, header: { homeLabel: "Hilton College 1XI", awayLabel: "Kearsney College 1XI", scores: [] } }));
    return;
  }
  if (url === `/api/public/matches/${DISPLAY_ID}` || url === `/api/public/matches/${DISPLAY_ID}/log`) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(url.endsWith("/log") ? DISPLAY_LOG : DISPLAY_HEADER));
    return;
  }
  let body, type;
  try {
    const f = join("apps/web/dist", url === "/" ? "index.html" : url);
    body = await readFile(f);
    type = TYPES[extname(f)] ?? "application/octet-stream";
  } catch {
    body = await readFile("apps/web/dist/index.html");
    type = "text/html";
  }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => server.listen(PORT, r));

// The sign-in screens need a build that has the project's web config and the walk's
// hook (SCRBRD-140, tools/web-test-build.mjs), so they are served from their own
// copy, apps/web/dist-test, on their own port, and built only when the walk is reached.
let signupBuilt = null;
const signupServer = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try { const f = join(WEB_TEST_ROOT, url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile(join(WEB_TEST_ROOT, "index.html")); type = "text/html"; }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => signupServer.listen(SIGNUP_PORT, r));

const browser = await chromium.launch({ ...launchOptions() });
const measured = { floodlit: { type: {}, contrast: {}, emoji: {}, tap: {}, field: {}, filled: {}, iso: {} }, daylight: { type: {}, contrast: {}, emoji: {}, tap: {}, field: {}, filled: {}, iso: {} } };


/**
 * SLICE 16b: A SCREEN HAS ONE FILLED BUTTON. The filled buttons on a screen,
 * and in each open dialog, counted: a button, or a thing with a button's role,
 * whose own background is a solid colour with chroma or a gradient. The state of
 * a control (a tab, a chip, a switch, a radio, anything aria-pressed, -checked,
 * -selected or -current) is not a button's fill. A dialog is counted by itself,
 * and the screen behind it by itself; the number kept is the greatest of them.
 */
const filledButtons = (page, root = null) => page.evaluate((root) => {
  const base = root ? document.querySelector(root) : document.body;
  if (!base) return { n: 0, names: [] };
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r, g, b, a }; };
  const BTN = "button, [role=button], a[href], input[type=submit], input[type=button]";
  const STATE = "[aria-pressed], [aria-checked], [aria-selected], [aria-current], [role=tab], [role=radio], [role=switch], [role=checkbox], [role=menuitem], [role=menuitemradio], [role=option]";
  const filled = (el) => {
    if (el.closest("[aria-hidden=true]") || el.matches(".skip-link") || el.matches(STATE) || el.disabled || el.getAttribute("aria-disabled") === "true") return false;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (r.width < 1 || r.height < 1 || cs.visibility === "hidden" || cs.display === "none") return false;
    if (/gradient/.test(cs.backgroundImage)) return true;
    const c = parse(cs.backgroundColor);
    if (!c || c.a < 0.6) return false;
    if (Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) >= 48) return true;
    if (c.a < 0.9) return false;   // a tint over a picture is not an ink fill
    // An ink fill (the family screens' primary is the text colour itself): a solid that stands off what is behind it.
    const lin = (x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
    const lum = ({ r, g, b }) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    let behind = { r: 255, g: 255, b: 255, a: 1 };
    for (let p = el.parentElement; p; p = p.parentElement) {
      const pc = parse(getComputedStyle(p).backgroundColor);
      if (pc && pc.a >= 0.9) { behind = pc; break; }
    }
    const [hi, lo] = [lum(c), lum(behind)].sort((a, b) => b - a);
    return (hi + 0.05) / (lo + 0.05) >= 6;
  };
  const groups = [...base.querySelectorAll("[role=dialog], [aria-modal=true]")];
  const inDialog = (el) => el.closest("[role=dialog], [aria-modal=true]");
  const all = [...base.querySelectorAll(BTN)].filter(filled);
  const counts = [all.filter((el) => !inDialog(el)), ...groups.map((d) => all.filter((el) => inDialog(el) === d))];
  const worst = counts.reduce((a, b) => (b.length > a.length ? b : a), []);
  return { n: worst.length, names: worst.map((el) => (el.getAttribute("aria-label") || el.value || el.textContent || "").trim().slice(0, 30)) };
}, root);

/** A date as the machine writes it, in text a person reads: 2026-12-05 or 2026-12-05T09:30. */
const isoDatesShown = (page, root = null) => page.evaluate((root) => {
  const base = root ? document.querySelector(root) : document.body;
  if (!base) return [];
  const ISO = /\b(19|20)\d{2}-\d{2}-\d{2}(T\d{2}:\d{2}\S*)?\b/;
  const hits = [];
  const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || el.closest("script, style, noscript, input, textarea, select, [aria-hidden=true]")) continue;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (r.width < 1 || r.height < 1 || cs.visibility === "hidden" || cs.display === "none") continue;
    const m = ISO.exec(n.nodeValue);
    if (m) hits.push(m[0]);
  }
  // A select's options are drawn by the browser and have no box of their own: their labels are read here, for a visible select.
  for (const sel of base.querySelectorAll("select")) {
    const r = sel.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || sel.closest("[aria-hidden=true]") || getComputedStyle(sel).visibility === "hidden") continue;
    for (const o of sel.options) { const m = ISO.exec(o.textContent); if (m) hits.push(`option ${m[0]}`); }
  }
  return hits;
}, root);

/** Filled buttons per screen: one, unless a screen's walk says otherwise (and may only go down). */
/** The pad's practice set-up (scorer/practice.jsx) is slice 21's: it keeps the two it has until that slice sets it up. */
/** The home page's two (Kameel, 28 Dec 2026): the film's lead door, as it was, and Sign up in the header, which stays there as the page scrolls. */
const FILLED_CEILING = { practiceteams: 2, landing: 2 };
const FILLED_DEFAULT = 1;
/** ISO dates drawn as text, per screen: none. */
const ISO_CEILING = 0;
/** The importer's own error says the format a file must use ("a date like 2011-04-07"): an example, not a date shown. */
// The import's own hint shows the date to type ("like 2011-04-07"), on each of
// its three screens: the file is read year first, so the words must say it so.
const ISO_EXEMPT = { importidle: 1, importclean: 1, importproblems: 2 };

/** Every visible piece of text on the page: its element, size, and whether it reads. */
const survey = (page, root = null) => page.evaluate((root) => {
  const base = root ? document.querySelector(root) : document.body;
  if (!base) return [];
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r, g, b, a }; };
  const lin = (x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  const lum = ({ r, g, b }) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  // The colour behind an element: its own and its ancestors' backgrounds,
  // composited, down to the first opaque one. Null where a gradient or an
  // image is in the way — that background is not one colour.
  const behind = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.backgroundImage && cs.backgroundImage !== "none") return null;
      const bg = parse(cs.backgroundColor);
      if (bg && bg.a > 0) { layers.push(bg); if (bg.a >= 1) break; }
    }
    let c = { r: 255, g: 255, b: 255, a: 1 };
    const root = parse(getComputedStyle(document.documentElement).backgroundColor);
    if (root && root.a > 0) c = over(root, c);
    for (let i = layers.length - 1; i >= 0; i--) c = over(layers[i], c);
    return c;
  };
  const out = [];
  const seen = new Set();
  const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.nodeValue.trim()) continue;
    const el = n.parentElement;
    if (!el || seen.has(el)) continue;
    seen.add(el);
    // Visually hidden text is for screen readers, and SVG text is drawn in
    // the drawing's own units; neither is type on the page.
    if (el.closest(".sr-only, svg, script, style, noscript")) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const size = parseFloat(cs.fontSize), bold = Number(cs.fontWeight) >= 700;
    const text = n.nodeValue.trim().slice(0, 30);
    // Emoji carry their own colours; a string that is only pictographs has
    // no ink to measure.
    const inked = /[\p{L}\p{N}]/u.test(n.nodeValue);
    const fg = parse(cs.color);
    const gradientText = cs.webkitTextFillColor && /rgba\(0, 0, 0, 0\)|transparent/.test(cs.webkitTextFillColor);
    let ratio = null;
    const bg = behind(el);
    if (inked && fg && bg && !gradientText) {
      const f = over(fg, bg);
      const [a, b] = [lum(f), lum(bg)];
      ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    }
    const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    out.push({ size, text, ratio, need, tag: el.tagName.toLowerCase() });
  }
  return out;
}, root);

/**
 * Every emoji in a control's or a label's rendered text, or in a control's
 * accessible name. The same definition as apps/web/test/icons.test.mjs:
 * Unicode's pictographs, flags' regional indicators and the keycap mark;
 * not ©, ® or ™, which are typography.
 */
const emojiInControls = (page, root = null) => page.evaluate((root) => {
  const base = root ? document.querySelector(root) : document.body;
  if (!base) return [];
  const EMOJI = /(?![©®™])\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/gu;
  const CONTROL = "button, a[href], label, legend, summary, option, nav, h1, h2, h3, h4, h5, h6, th, " +
    "[role=button], [role=tab], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], [role=radio], [role=option], [role=link]";
  const hits = [];
  const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || el.closest("script, style, noscript")) continue;
    const host = el.closest(CONTROL);
    if (!host) continue;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.width < 1 || r.height < 1 || cs.visibility === "hidden" || cs.display === "none") continue;
    for (const m of n.nodeValue.match(EMOJI) ?? []) hits.push(`<${host.tagName.toLowerCase()}> "${host.textContent.trim().slice(0, 30)}" ${m}`);
  }
  for (const el of base.querySelectorAll(`${CONTROL}, input, select, textarea`)) {
    for (const m of (el.getAttribute("aria-label") ?? "").match(EMOJI) ?? []) hits.push(`aria-label "${el.getAttribute("aria-label").slice(0, 30)}" ${m}`);
  }
  return hits;
}, root);

/**
 * Every visible thing a person taps whose box is under 44px either way
 * (§3.5; the number is the tokens' T.floor.target): buttons, links, inputs, and
 * anything with a control's role. What is hidden from everyone (aria-hidden,
 * display:none, a zero box) is not a target.
 */
const smallTargets = (page, root = null) => page.evaluate(({ root, tap }) => {
  const base = root ? document.querySelector(root) : document;
  if (!base) return [];
  const TAPPED = "button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=radio], [role=switch], [role=checkbox]";
  const out = [];
  for (const el of base.querySelectorAll(TAPPED)) {
    if (el.closest("[aria-hidden=true]")) continue;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (r.width < 1 || r.height < 1 || cs.visibility === "hidden") continue;
    if (r.width < tap || r.height < tap) out.push(`${Math.round(r.width)}x${Math.round(r.height)} "${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 24)}"`);
  }
  return out;
}, { root, tap: TOKENS.floor.target });

/** What each of narrowAudit's lists means, for the failure line. */
const NARROW_WORDS = {
  sideways: "no sideways scroll", offscreen: "nothing off the screen", clipped: "no text cut off", overlap: "nothing drawn over anything else",
  small: "no text under 12px", tiny: "nothing tapped under 44px", weak: "every text, field edge and icon clears its contrast",
};
/** One screen at a narrow width: every list of narrowAudit must be empty. */
const narrowCheck = async (page, theme, screen, root = null) => {
  const T_ = theme === "daylight" ? "Daylight" : "Floodlit";
  const r = await narrowAudit(page, { root });
  ok(`${T_} ${screen} @${NARROW.width}: the region is on the page`, r.found);
  for (const k of /** @type {const} */ (Object.keys(NARROW_WORDS))) {
    ok(`${T_} ${screen} @${NARROW.width}: ${NARROW_WORDS[k]}`, r[k].length === 0, `${r[k].length}: ${r[k].slice(0, 4).join(" · ")}`);
    if (process.env.A11Y_NARROW_DEBUG && r[k].length) for (const x of r[k].slice(0, 14)) console.log(`   [${screen}@${NARROW.width}] ${k}: ${x}`);
  }
  const fieldType = await smallFieldType(page, { root });
  ok(`${T_} ${screen} @${NARROW.width}: the type in every field is ${TOKENS.floor.control}px or more`, fieldType.length <= CONTROL_TYPE_CEILING, `${fieldType.length}: ${fieldType.slice(0, 4).join(" · ")}`);
  if (process.env.A11Y_SHOTS) await page.screenshot({ path: join(process.env.A11Y_SHOTS, `${theme}-${screen}-${NARROW.width}.png`) }).catch(() => {});
};

/**
 * The type inside a field, per screen, at least T.floor.control (16px; a phone zooms into a smaller one).
 * Every screen this walk measures is asked, and none is allowed one: the ceiling is 0 everywhere.
 */
const CONTROL_TYPE_CEILING = 0;

/** Record the floor, contrast and emoji counts for one screen, and the tap floor where it is ratcheted. */
const measure = async (page, theme, screen, root = null) => {
  if (NARROW) return narrowCheck(page, theme, screen, root);
  const items = await survey(page, root);
  const small = items.filter((i) => i.size < 12);
  const weak = items.filter((i) => i.ratio != null && i.ratio < i.need);
  const emoji = await emojiInControls(page, root);
  const tiny = screen in TAP_FLOOR_CEILING ? await smallTargets(page, root) : [];
  const fieldType = await smallFieldType(page, { root });
  measured[theme].field[screen] = fieldType.length;
  measured[theme].type[screen] = small.length;
  measured[theme].contrast[screen] = weak.length;
  measured[theme].emoji[screen] = emoji.length;
  const fill = await filledButtons(page, root);
  const iso = await isoDatesShown(page, root);
  measured[theme].filled[screen] = fill.n;
  measured[theme].iso[screen] = iso.length;
  if (process.env.A11Y_DEBUG && (fill.n > FILLED_DEFAULT || iso.length)) console.log(`[debug] ${theme}/${screen}: filled ${fill.n} [${fill.names.join(" | ")}] iso ${iso.slice(0, 3).join(",")}`);
  if (screen in TAP_FLOOR_CEILING) measured[theme].tap[screen] = tiny.length;
  if (process.env.A11Y_DEBUG) {
    console.log(`[debug] ${theme}/${screen}: ${items.length} texts, ${small.length} under 12px, ${weak.length} below AA, ${emoji.length} emoji in controls${screen in TAP_FLOOR_CEILING ? `, ${tiny.length} targets under 44px` : ""}`);
    for (const t of tiny.slice(0, 8)) console.log(`   small target ${t}`);
    for (const f of fieldType.slice(0, 8)) console.log(`   field type under ${TOKENS.floor.control}px ${f}`);
    for (const w of weak.slice(0, 8)) console.log(`   weak ${w.ratio.toFixed(2)} <${w.tag}> ${w.size}px "${w.text}"`);
    for (const e of emoji.slice(0, 8)) console.log(`   emoji ${e}`);
  }
};

/** Every control on screen, with whatever name assistive tech would compute. */
const unnamedControlsOf = (page) => page.evaluate(() => {
  const name = (el) =>
    (el.getAttribute("aria-label") ||
     (el.getAttribute("aria-labelledby") &&
       document.getElementById(el.getAttribute("aria-labelledby"))?.textContent) ||
     (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent) ||
     el.closest("label")?.textContent ||
     el.textContent || "").replace(/\s+/g, " ").trim();
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  };
  return [...document.querySelectorAll("button, input, select, textarea, a[href]")]
    .filter(visible)
    .filter((el) => el.getAttribute("aria-hidden") !== "true")
    .filter((el) => !name(el))
    .map((el) => {
      const r = el.getBoundingClientRect();
      return `${el.tagName.toLowerCase()}${el.className ? "." + String(el.className).split(" ")[0] : ""}` +
             `@${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)} ` +
             `html=${el.outerHTML.slice(0, 90).replace(/\s+/g, " ")}`;
    });
});

/**
 * THE CAPTAIN'S VIEW (SCRBRD-138 phase A): a signed-in pupil holding the
 * captaincy honour, on a phone, against tools/a11y-captain-mock.mjs — no
 * server, no database. The card on Home, the section on his fixture, and the
 * Captain tab of a match with his side fielding, batting, and over. Each
 * screen goes through the same ratchets as the rest (12px, 44px, AA, emoji)
 * and has every control named. Who may see what is the pupil walk's, against
 * the real stack; this walk only counts what is drawn.
 */
async function captainWalk(theme) {
  const scheme = theme === "daylight" ? "light" : "dark";
  const T_ = theme === "daylight" ? "Daylight" : "Floodlit";
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: vw(), height: 844 }, isMobile: true, hasTouch: true });
  await offline(ctx);
  const handle = captainApi();
  await ctx.route((url) => url.hostname === "localhost" && url.pathname.startsWith("/api/"), (route) => {
    const u = new URL(route.request().url());
    const r = handle(route.request().method(), u.pathname, u.searchParams);
    return route.fulfill({ status: r.status, contentType: "application/json", body: JSON.stringify(r.body) });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = "http://localhost:${PORT}";`);
  const tid = (id) => page.locator(`[data-testid="${id}"]`);
  const tap = async (id, ms = 800) => { await tid(id).click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(ms); };
  /** Measure a screen, and have every control on it named. */
  const check = async (screen, region = null) => {
    await measure(page, theme, screen, region);
    const unnamed = await unnamedControlsOf(page);
    ok(`${T_} ${screen}: every control has a name`, unnamed.length === 0, unnamed.slice(0, 4).join(", "));
  };
  try {
    group(`${T_} — the captain's view`);
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: "networkidle" });
    for (const re of [/Get Started|Log In/]) {
      const l = page.locator("button:not([disabled])", { hasText: re }).first();
      if (await l.count()) { await l.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(500); }
    }
    await page.locator("#login-email").fill("pillay@example.invalid");
    await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(2200);
    ok("the pupil signs in, to his own app", await tid("persona-bar").count() === 1);
    ok("Home carries the Captain card", await tid("captain-card").count() === 1);
    ok("...with the plan's line, which says nothing of who where the reader may not read the name", /^Plan for the side · \w{3}$/.test((await tid("captain-card-plan").innerText({ timeout: 2000 }).catch(() => "")).trim()));
    await check("captainhome");

    await tap("mnav-mymatches", 1500);
    await tap(`fixture-row-${MATCH.day}`, 1800);
    ok("the fixture carries the Captain section", await tid("captain-section").count() === 1);
    // THE PLAN (SCRBRD-138 phase B): one block, a heading a screen reader can walk to, the whole body, a Report with a name,
    // above the Captain section, and no control that writes anything.
    const onPage = await page.$$eval('[data-testid]', (els) => els.map((e) => e.getAttribute("data-testid")));
    ok("...and THE PLAN above it: a headed region with the whole body", onPage.indexOf("plan-block") > -1 && onPage.indexOf("plan-block") < onPage.indexOf("captain-section")
       && await tid("plan-block").locator("h2").count() === 1 && /bus leaves/i.test(await tid("plan-body").innerText({ timeout: 2000 }).catch(() => "")));
    ok("...named for what it is, with one Report button and nothing to type into", (await tid("plan-block").getAttribute("aria-label")) === "The plan · Thu 20:10"
       && await tid("plan-report").getAttribute("aria-label") === "Report this plan" && await tid("plan-block").locator("textarea, input, select").count() === 0);
    await check("planblock", '[data-testid="plan-block"]');
    await check("captainfixture");
    await tap("family-back", 600);

    for (const [screen, id, what] of [["captainfield", MATCH.field, "his side fielding"], ["captainbat", MATCH.bat, "his side batting"]]) {
      await tap(`live-row-${id}`, 1800);
      await pickTab(page, "captain").catch(() => {});   // under More on a phone (CRI-1.3)
      await afterReads(page, 1200);
      ok(`the Captain tab is drawn, ${what}`, await tid("mc-captain").count() === 1);
      if (screen === "captainfield") {
        ok("...with overs left in the cap's own words beside the bowler on four", (await tid(`mc-captain-cap-${IDS.naidoo}`).innerText({ timeout: 2000 }).catch(() => "")).trim() === "Has bowled his 4 overs");
      } else {
        ok("...with the next in, from the sheet", /Pillay/.test(await tid("mc-captain-next-in").innerText({ timeout: 2000 }).catch(() => "")));
      }
      await check(screen);
      // The plan's row: closed after the Board, an expanded state a screen reader announces, the words behind it when opened.
      ok(`...and THE PLAN's row after the Board, closed (aria-expanded false, the words not in the page)`, await tid("mc-captain-plan-row").getAttribute("aria-expanded") === "false" && await tid("mc-captain-plan-body").count() === 0);
      if (screen === "captainfield") {
        await tap("mc-captain-plan-row", 500);
        ok("...opened: aria-expanded true, controlling the body, the whole plan", await tid("mc-captain-plan-row").getAttribute("aria-expanded") === "true"
           && await tid("mc-captain-plan-row").getAttribute("aria-controls") === "mc-captain-plan-body" && /Keep the field up/.test(await tid("mc-captain-plan-body").innerText({ timeout: 2000 }).catch(() => "")));
        await check("planrow", '[data-testid="mc-captain-plan"]');
      }
      await tap("mc-back", 700);
    }
    await tap(`played-row-${MATCH.played}`, 1800);
    await pickTab(page, "captain").catch(() => {});
    await afterReads(page, 1500);
    ok("the Captain tab is drawn, after the match", await tid("mc-captain").count() === 1);
    await check("captainafter");
    // GA-I23 B2: his Passport's innings-by-innings panel, the line drawn and
    // its table open, measured inside its own card by the same ratchets.
    await tap("mnav-passport", 1800);
    await page.waitForSelector('[data-testid="passport-trend"] [data-testid="season-trend"][data-line="drawn"]', { timeout: 8000 }).catch(() => {});
    ok("the Passport's innings-by-innings panel draws, with its line", await page.locator('[data-testid="passport-trend"] [data-testid="season-trend-line"]').count() === 1);
    await tap("season-trend-table-toggle", 400);
    ok("...and its table opens", await tid("season-trend-table").count() === 1);
    ok("...and its chart is described by the spoken summary", await page.locator('[data-testid="season-trend-chart"][role="img"][aria-describedby]').count() === 1
       && /7 innings/.test(await tid("season-trend-summary").textContent({ timeout: 2000 }).catch(() => "") ?? ""));
    await check("trend", '[data-testid="passport-trend"]');
    ok(`no page errors on the captain's screens`, errors.length === 0, errors.join(" | "));
  } catch (e) {
    ok(`the ${T_} captain walk threw: ${e.message?.slice(0, 160)}`, false);
  } finally {
    await ctx.close();
  }
}

/**
 * THE COACH'S COCKPIT (SCRBRD-136/137 phase A): a signed-in coach of the 1XI, on
 * a phone, against tools/a11y-cockpit-mock.mjs — no server, no database. The
 * match-day card on his Dashboard, the Coach tab before the first ball and with
 * the match live, and the feed's drawer, closed and with every card's evidence
 * trail open (GA-I27, cockpittrail). Each is measured inside its own region
 * (the card, the tab, the drawer) by the same ratchets as the rest (12px, 44px,
 * AA, emoji), every control is named, and the drawer is reached by keyboard:
 * focus moves into it, Tab stays inside, Escape closes it and focus comes back.
 * Who may see what is the cockpit walk's, against the real stack.
 * @param {"floodlit" | "daylight"} theme
 */
async function cockpitWalk(theme) {
  const scheme = theme === "daylight" ? "light" : "dark";
  const T_ = theme === "daylight" ? "Daylight" : "Floodlit";
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: vw(), height: 844 }, isMobile: true, hasTouch: true });
  await offline(ctx);
  const handle = cockpitApi();
  await ctx.route((url) => url.hostname === "localhost" && url.pathname.startsWith("/api/"), (route) => {
    const u = new URL(route.request().url());
    const r = handle(route.request().method(), u.pathname, u.searchParams, route.request().postData());
    return route.fulfill({ status: r.status, contentType: "application/json", body: JSON.stringify(r.body) });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = "http://localhost:${PORT}";`);
  const tid = (id) => page.locator(`[data-testid="${id}"]`);
  const tap = async (id, ms = 800) => { await tid(id).click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(ms); };
  /** Measure a screen inside its region, and have every control in it named. */
  const check = async (screen, region) => {
    ok(`${T_} ${screen}: the region is on the page`, await page.locator(region).count() === 1);
    await measure(page, theme, screen, region);
    const unnamed = (await unnamedControlsOf(page)).filter((c) => c);
    const inRegion = await page.evaluate((region) => [...document.querySelectorAll(`${region} button, ${region} a[href], ${region} input, ${region} select`)]
      .filter((el) => !(el.getAttribute("aria-label") || el.textContent || "").trim()).length, region);
    ok(`${T_} ${screen}: every control in it has a name`, inRegion === 0, unnamed.slice(0, 3).join(", "));
  };
  try {
    group(`${T_} — the coach's cockpit`);
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: "networkidle" });
    const lg = page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first();
    if (await lg.count()) { await lg.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(500); }
    await page.locator("#login-email").fill("coach@example.invalid");
    await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(2400);
    ok("the coach signs in", await tid("os-main").count() === 1);
    await page.waitForSelector('[data-testid="matchday-count"]', { timeout: 8000 }).catch(() => {});
    ok("his Dashboard carries the match-day card", await tid("day-matchday").count() === 1);
    await check("cockpithome", '[data-testid="day-matchday"]');

    await tap("matchday-open", 3000);
    ok("one tap opens the Coach tab of the fixture", await tid("mc-coach").count() === 1);
    await page.waitForFunction(() => !document.querySelector('[data-testid="mc-coach-loading"]'), null, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(500);
    ok("...with the day, the side and the week drawn", await tid("coach-day").count() === 1 && await tid("coach-side").count() === 1 && await tid("coach-week").count() === 1);
    await check("cockpitday", '[data-testid="mc-coach"]');

    // THE PLAN (SCRBRD-138 phase B), by keyboard: the composer opens with the field focused, a refusal is read out
    // (a polite live region the field is described by) with the refused word named, a clean plan goes and shows as his
    // own block, Withdraw asks once and Keep it closes the question.
    await tid("plan-write").focus();
    await page.keyboard.press("Enter");
    await page.waitForSelector('[data-testid="plan-composer"]', { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(300);
    ok("Enter on Write the plan opens the composer, and focus is in the field", await tid("plan-composer").count() === 1 && await page.evaluate(() => document.activeElement?.id) === "plan-body");
    ok("...the field has a label, and the honesty line is read with it", await page.locator('label[for="plan-body"]').count() === 1
       && /plan-honesty/.test(await page.locator("#plan-body").getAttribute("aria-describedby") ?? "") && /Read by every boy in the side and their parents/.test(await tid("plan-honesty").innerText()));
    ok("...the title is made for him and is not a field", /^The plan: v Verify Cockpit XI/.test((await tid("plan-title").innerText()).trim()) && await page.locator('#plan-body ~ input, [data-testid="plan-title"] input').count() === 0);
    await check("plancomposer", '[data-testid="plan-composer"]');
    if (NARROW) {
      // I32: Cancel by keyboard closes the composer and hands focus back to the button that opened it; open it again to go on.
      await tid("plan-cancel").focus();
      await page.keyboard.press("Enter");
      await page.waitForTimeout(300);
      ok(`${T_} @${NARROW.width}: Cancel closes the composer, and focus returns to Write the plan`,
        await tid("plan-composer").count() === 0 && await page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "plan-write");
      await page.keyboard.press("Enter");
      await page.waitForSelector('[data-testid="plan-composer"]', { timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(300);
    }
    await page.keyboard.type("Naidoo is on four overs, physio says no more.");
    await page.waitForFunction(() => /physio/.test(document.querySelector('[data-testid="plan-refusal-message"]')?.innerText ?? ""), null, { timeout: 4000 }).catch(() => {});
    ok("a refusal is read out: a polite live region, the field described by it and marked invalid, the word named",
       await tid("plan-refusal").getAttribute("aria-live") === "polite" && /plan-refusal/.test(await page.locator("#plan-body").getAttribute("aria-describedby") ?? "")
       && await page.locator("#plan-body").getAttribute("aria-invalid") === "true" && /This can't go to the side with physio in it\./.test(await tid("plan-refusal").innerText())
       && /Words to change: physio/.test(await tid("plan-refused-words").innerText()));
    ok("...Send and Save are disabled while it stands, and nothing he typed is lost", await tid("plan-send").isDisabled() && await tid("plan-save").isDisabled()
       && (await page.locator("#plan-body").inputValue()).includes("physio says no more"));
    await check("planrefusal", '[data-testid="plan-composer"]');
    await page.locator("#plan-body").fill("Bat first if we win the toss. Open with Whitfield and Naidoo.");
    await page.waitForFunction(() => !(document.querySelector('[data-testid="plan-refusal"]')?.innerText ?? "").trim(), null, { timeout: 4000 }).catch(() => {});
    ok("the refusal clears when the words change, and the field is no longer marked invalid", (await tid("plan-refusal").innerText()).trim() === ""
       && await page.locator("#plan-body").getAttribute("aria-invalid") === null && !(await tid("plan-send").isDisabled()));
    // Saved, not sent (db/110, Kameel 15 Oct): a draft never sent is his to change, send or delete.
    await tid("plan-save").focus();
    await page.keyboard.press("Enter");
    await page.waitForSelector('[data-testid="plan-draft"]', { timeout: 5000 }).catch(() => {});
    ok("Save by keyboard: his draft, never sent, offers Send, Change it and Delete, each a button of 44px or more",
       await tid("plan-draft").count() === 1 && await tid("plan-draft-send").count() === 1 && await tid("plan-draft-edit").count() === 1 && await tid("plan-draft-delete").count() === 1
       && await page.evaluate(() => ["plan-draft-send", "plan-draft-edit", "plan-draft-delete"].every((t) => {
         const e = document.querySelector(`[data-testid="${t}"]`); return e?.tagName === "BUTTON" && e.getBoundingClientRect().height >= 43.99; })));
    await check("plandraft", '[data-testid="plan-draft"]');
    await tid("plan-draft-delete").focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    ok("Delete asks once, in words: never sent, nobody else has read it", /never sent, so nobody else has read it/.test(await tid("plan-delete-ask").innerText().catch(() => "")));
    await check("plandelete", '[data-testid="plan-draft"]');
    await tap("plan-delete-no", 300);
    ok("Keep it closes the question and the draft stays", await tid("plan-delete-ask").count() === 0 && await tid("plan-draft").count() === 1);
    await tid("plan-draft-edit").focus();
    await page.keyboard.press("Enter");
    await page.waitForSelector('[data-testid="plan-composer"]', { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(300);
    ok("Change it opens the composer on his words, focus in the field, with Save changes",
       await page.evaluate(() => document.activeElement?.id) === "plan-body" && (await page.locator("#plan-body").inputValue()).startsWith("Bat first if we win the toss.")
       && /^Save changes$/.test((await tid("plan-save").innerText()).trim()));
    await tid("plan-cancel").focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
    ok("...Cancel closes it, and focus is back on Change it", await tid("plan-composer").count() === 0
       && await page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "plan-draft-edit");
    await tid("plan-draft-send").focus();
    await page.keyboard.press("Enter");
    await page.waitForSelector('[data-testid="plan-block"]', { timeout: 5000 }).catch(() => {});
    ok("Send by keyboard: the plan is out, and the block is his own, with Withdraw and nothing to Edit", await tid("plan-block").count() === 1 && await tid("plan-withdraw").count() === 1
       && await page.locator("button", { hasText: /^Edit$/ }).count() === 0 && await tid("plan-report").count() === 0);
    await tap("plan-withdraw", 400);
    ok("Withdraw asks once, in words, and says the side will be told", /The side will be told it was withdrawn/.test(await tid("plan-withdraw-ask").innerText().catch(() => "")));
    await check("plancoach", '[data-testid="plan-block"]');
    await tap("plan-withdraw-no", 300);
    ok("Keep it closes the question and the plan stays out", await tid("plan-withdraw-ask").count() === 0 && await tid("plan-block").count() === 1);

    // Pick the side, by keyboard: the dialog opens with focus inside, Tab stays inside, Escape closes it and focus comes back.
    await tid("pick-side-open").focus();
    await page.keyboard.press("Enter");
    await page.waitForSelector('[data-testid="pick-side"] [data-testid^="pick-xi-"]', { timeout: 6000 }).catch(() => {});
    ok("Enter on Change the side opens the dialog, and focus moves into it", await tid("pick-side").count() === 1 && await page.evaluate(() => !!document.activeElement?.closest('[data-testid="pick-side"]')));
    // A boy in the XI is one line under his name's own button, which opens his moves; the rest keep Pick and Twelfth man in the row.
    ok("...every boy is a row with his name: in the XI a button that opens his moves, otherwise Pick and Twelfth man", await page.evaluate(() => {
      const r = [...document.querySelectorAll('[data-testid="pick-side"] li[data-picked]')];
      return r.length > 0 && r.every((x) => x.innerText.trim().length > 5 && (x.dataset.picked === "xi"
        ? /: move him or take him out$/.test(x.querySelector('button[aria-expanded="false"]')?.getAttribute("aria-label") ?? "") : x.querySelectorAll("button").length >= 2)); }));
    await check("pickside", '[data-testid="pick-side"]');
    if (await page.locator('[data-testid="pick-side"] li[data-picked="xi"]').count()) {
      const first = page.locator('[data-testid="pick-side"] li[data-picked="xi"]').first();
      await first.locator('button[aria-expanded]').focus();
      await page.keyboard.press("Enter");
      await page.waitForTimeout(200);
      ok("...and Enter on his name opens them: Twelfth man and Take out", await first.locator('button[aria-expanded="true"]').count() === 1
         && await first.locator('[data-testid^="pick-twelfth-"]').count() === 1 && await first.locator('[data-testid^="pick-xi-"]').count() === 1);
    }
    await check("pickside", '[data-testid="pick-side"]');
    for (let i = 0; i < 60; i++) await page.keyboard.press("Tab");
    ok("Tab stays inside the open dialog", await page.evaluate(() => !!document.activeElement?.closest('[data-testid="pick-side"]')));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    ok("Escape closes it and focus returns to the button that opened it", await tid("pick-side").count() === 0 && await page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "pick-side-open");

    // The drawer, by keyboard.
    await tid("coach-signals-open").focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(500);
    ok("Enter on the Signals button opens the drawer, and focus moves into it", await tid("signals").count() === 1 && await page.evaluate(() => !!document.activeElement?.closest('[data-testid="signals"]')));
    ok("the cards are articles, each with its evidence as text", await page.evaluate(() => { const a = [...document.querySelectorAll('[data-testid="signals"] article')]; return a.length > 0 && a.every((x) => x.innerText.trim().length > 10 && x.getAttribute("aria-labelledby")); }));
    await check("cockpitdrawer", '[data-testid="signals"]');
    for (let i = 0; i < 40; i++) await page.keyboard.press("Tab");
    ok("Tab stays inside the open drawer", await page.evaluate(() => !!document.activeElement?.closest('[data-testid="signals"]')));
    // GA-I27: "Where this comes from", by keyboard. Enter on the first card's
    // disclosure opens its trail (aria-expanded, the trail named by
    // aria-controls) with focus left on the button; Tab reaches the trail's
    // link; then every card's trail open is measured inside the drawer.
    const trailBtn = page.locator('[data-testid="signals"] article [data-testid^="signal-trail-"]').first();
    await trailBtn.focus();
    ok("each card has the disclosure, collapsed, by its name", await trailBtn.getAttribute("aria-expanded") === "false" && /^Where this comes from$/.test((await trailBtn.innerText()).trim()));
    await page.keyboard.press("Enter");
    await page.waitForSelector('[data-testid="evidence-trail"]', { timeout: 6000 }).catch(() => {});
    ok("Enter opens the trail: aria-expanded, the trail it controls, and focus stays on the button",
       await trailBtn.getAttribute("aria-expanded") === "true"
       && await page.evaluate(() => { const b = document.activeElement; return !!b?.getAttribute("data-testid")?.startsWith("signal-trail-") && document.getElementById(b.getAttribute("aria-controls") ?? "")?.getAttribute("data-testid") === "evidence-trail"; }));
    ok("...the trail says its read and its time, and lists its figures as terms and values",
       await page.evaluate(() => { const t = document.querySelector('[data-testid="evidence-trail"]'); return !!t && /as at \d\d:\d\d/.test(t.querySelector('[data-testid="evidence-trail-line"]')?.textContent ?? "")
         && t.querySelectorAll("dl dt").length > 0 && t.querySelectorAll("dl dt").length === t.querySelectorAll("dl dd").length; }));
    if (await page.locator('[data-testid="evidence-trail"] [data-testid="evidence-trail-link"]').count()) {
      let reached = false;
      for (let i = 0; i < 6 && !reached; i++) { await page.keyboard.press("Tab"); reached = await page.evaluate(() => document.activeElement?.getAttribute("data-testid") === "evidence-trail-link"); }
      ok("...Tab reaches its link, a link by role", reached && await page.evaluate(() => document.activeElement?.tagName === "A" && !!document.activeElement.getAttribute("href")));
    }
    await trailBtn.focus();
    await page.keyboard.press("Space");
    await page.waitForTimeout(200);
    ok("Space closes it again, and the trail goes", await trailBtn.getAttribute("aria-expanded") === "false" && await page.locator('[data-testid="evidence-trail"]').count() === 0);
    const all = page.locator('[data-testid="signals"] article [data-testid^="signal-trail-"]');
    for (let i = 0, k = await all.count(); i < k; i++) await all.nth(i).click({ timeout: 3000 }).catch(() => {});
    await page.waitForFunction((k) => document.querySelectorAll('[data-testid="evidence-trail"]').length >= k, await all.count(), { timeout: 6000 }).catch(() => {});
    await check("cockpittrail", '[data-testid="signals"]');
    for (let i = 0; i < 60; i++) await page.keyboard.press("Tab");
    ok("with every trail open, Tab stays inside the drawer", await page.evaluate(() => !!document.activeElement?.closest('[data-testid="signals"]')));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    ok("Escape closes it and focus returns to the button that opened it", await tid("signals").count() === 0 && await page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "coach-signals-open");

    // Slice 12b: the match-day card opened this fixture, so its Back names where he came from, Today, and goes there.
    ok("Back on the fixture the match-day card opened names Today", (await tid("mc-back").innerText().catch(() => "")).trim() === "Today");
    await tap("mc-back", 800);
    ok("...and goes back to Today", await tid("os-main").getAttribute("data-page").catch(() => null) === "dashboard" && await tid("day-matchday").count() === 1);
    await page.locator('[data-testid="nav-matches"], [data-testid="mnav-matches"]').first().click({ timeout: 6000 }).catch(() => {});
    await page.locator(`[data-testid="mc-open-${COCKPIT.live}"]`).waitFor({ timeout: 8000 }).catch(() => {});
    await tap(`mc-open-${COCKPIT.live}`, 1800);
    await pickTab(page, "coach").catch(() => {});
    await afterReads(page, 2500);
    ok("the live match has the Coach tab, with the Board and the bowlers' overs left", await tid("coach-board").count() === 1 && await tid("coach-bowlers").count() === 1);
    await check("cockpitlive", '[data-testid="mc-coach"]');
    // Phase B's S2c: the live tab's drawer, with a bowler at the directive's day.
    await tid("coach-signals-open").focus();
    await page.keyboard.press("Enter");
    await page.waitForSelector('[data-testid="signal-S2c"]', { timeout: 4000 }).catch(() => {});
    ok("the live tab's drawer carries S2c: the bowler's day across two matches, the figure and its source",
       /1 over left today, two matches \(U15 directive\)/.test(await tid("signal-S2c").first().innerText().catch(() => "")));
    await check("cockpitlivedrawer", '[data-testid="signals"]');
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    ok("no page errors on the cockpit's screens", errors.length === 0, errors.join(" | "));
  } catch (e) {
    ok(`the ${T_} cockpit walk threw: ${e.message?.slice(0, 160)}`, false);
  } finally {
    await ctx.close();
  }
}

/**
 * SETTINGS → IMPORT AND STAFF: the school office on a desktop, against
 * tools/a11y-import-mock.mjs — no server, no database. The import panel idle,
 * after a Check that reports one bad line, and after a clean Check; then the
 * Staff list and one person opened. Measured inside their own regions. What the
 * server lets an office import, and who counts as staff, are
 * tools/smoke-browser-import.mjs's, against the real stack.
 */
async function importWalk(theme) {
  const scheme = theme === "daylight" ? "light" : "dark";
  const T_ = theme === "daylight" ? "Daylight" : "Floodlit";
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 1280, height: 900 } });
  await offline(ctx);
  const handle = importApi();
  await ctx.route((url) => url.hostname === "localhost" && url.pathname.startsWith("/api/"), (route) => {
    const u = new URL(route.request().url());
    const r = handle(route.request().method(), u.pathname, u.searchParams, route.request().method() === "POST" ? route.request().postDataJSON() : undefined);
    return route.fulfill({ status: r.status, contentType: "application/json", body: JSON.stringify(r.body) });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = "http://localhost:${PORT}";`);
  const tid = (id) => page.locator(`[data-testid="${id}"]`);
  const check = async (screen, region) => {
    // The press state scales a button to 0.96 for .12s (.pressBtn:active); a box measured inside it reads 43px.
    await page.waitForTimeout(500);
    ok(`${T_} ${screen}: the region is on the page`, await page.locator(region).count() === 1);
    await measure(page, theme, screen, region);
    const inRegion = await page.evaluate((region) => [...document.querySelectorAll(`${region} button, ${region} a[href], ${region} input, ${region} select`)]
      .filter((el) => !(el.getAttribute("aria-label") || el.textContent || (el.id && document.querySelector(`label[for="${el.id}"]`)?.textContent) || "").trim()).length, region);
    ok(`${T_} ${screen}: every control in it has a name`, inRegion === 0);
  };
  const csv = (body) => ({ name: "boys.csv", mimeType: "text/csv", buffer: Buffer.from(body, "utf8") });
  try {
    group(`${T_} — Settings → Import and Staff`);
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: "networkidle" });
    const lg = page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first();
    if (await lg.count()) { await lg.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(500); }
    await page.locator("#login-email").fill("registrar@example.invalid");
    await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(2400);
    ok("the office signs in", await tid("os-main").count() === 1);
    await openSettingsPart(page, "import").catch(() => false);
    await page.waitForSelector('[data-testid="import-panel"]', { timeout: 8000 }).catch(() => {});
    ok("the office has School, People → Import", await tid("import-panel").count() === 1);
    await check("importidle", '[data-testid="import-panel"]');

    await tid("import-file").setInputFiles(csv("full_name,born\r\nA,2012-05-05\r\nB,09/08/2012\r\nC,2012-11-23\r\n"));
    await tid("import-check").click({ timeout: 4000 }).catch(() => {});
    await page.waitForSelector('[data-testid="import-report"]', { timeout: 8000 }).catch(() => {});
    ok("a Check with a bad line lists it and keeps Import disabled", await tid("import-error").count() === 1 && await tid("import-run").isDisabled());
    await check("importproblems", '[data-testid="import-panel"]');

    await tid("import-file").setInputFiles(csv("full_name,born\r\nA,2012-05-05\r\nB,2012-08-09\r\nC,2012-11-23\r\n"));
    await tid("import-check").click({ timeout: 4000 }).catch(() => {});
    await page.waitForSelector('[data-testid="import-clean"]', { timeout: 8000 }).catch(() => {});
    ok("a clean Check enables Import", await tid("import-clean").count() === 1 && !(await tid("import-run").isDisabled()));
    await tid("import-run").click({ timeout: 4000 }).catch(() => {});
    await page.waitForSelector('[data-testid="import-result"]', { timeout: 8000 }).catch(() => {});
    ok("Import says what it did", await tid("import-result").count() === 1);
    await check("importclean", '[data-testid="import-panel"]');

    await tid("nav-staff").click({ timeout: 5000 }).catch(() => {});
    await page.waitForSelector('[data-testid="staff-card"]', { timeout: 8000 }).catch(() => {});
    ok("Staff lists the people who hold a staff role, and not the parent", await tid("staff-card").count() === 4 && await page.locator('[data-testid="staff-card"]', { hasText: "D Pillay" }).count() === 0);
    await check("staffcards", '[data-testid="staff-view"]');
    await page.locator('[data-testid="staff-card"]').first().click({ timeout: 4000 }).catch(() => {});
    await page.waitForSelector('[data-testid="staff-detail"]', { timeout: 5000 }).catch(() => {});
    ok("a card opens its detail", await tid("staff-detail").count() === 1);
    await check("staffdetail", '[data-testid="staff-view"]');
    ok("no page errors on the import and staff screens", errors.length === 0, errors.join(" | "));
  } catch (e) {
    ok(`the ${T_} import walk threw: ${e.message?.slice(0, 160)}`, false);
  } finally {
    await ctx.close();
  }
}

/**
 * THE LISTING SWITCH, ITS LINE AND ADD GROUND (SCRBRD-142 phase 2; PILOT_LOAD
 * gap 4): the director of sport, against tools/a11y-listing-mock.mjs — no
 * server, no database — at 1280 wide and at 390 (screens named with an m). The
 * fixture panel's listing line; Settings → School's switch off, on, and a
 * reader's (disabled, with its reason); Fields → Add ground, and with a refusal
 * showing. Measured inside their own regions, every control named. Who may list
 * and who may add a ground are tools/smoke-browser-listing.mjs's, against the
 * real stack.
 */
async function listingWalk(theme, width) {
  const scheme = theme === "daylight" ? "light" : "dark";
  const T_ = theme === "daylight" ? "Daylight" : "Floodlit";
  const m = width < 500 ? "m" : "";
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width, height: width < 500 ? 844 : 900 }, ...(m ? { isMobile: true, hasTouch: true } : {}) });
  await offline(ctx);
  const { handle, state } = listingApi();
  await ctx.route((url) => url.hostname === "localhost" && url.pathname.startsWith("/api/"), (route) => {
    const u = new URL(route.request().url());
    const r = handle(route.request().method(), u.pathname, u.searchParams, route.request().method() === "POST" ? route.request().postDataJSON() : undefined);
    return route.fulfill({ status: r.status, contentType: "application/json", body: JSON.stringify(r.body) });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = "http://localhost:${PORT}";`);
  const tid = (id) => page.locator(`[data-testid="${id}"]`);
  const goTo = async (nav) => {
    const bar = (await destLocator(page, nav));
    // The rail, the dock, or under the name on a phone (tools/walk-nav.mjs); the More drawer went with slice 31.
    await bar.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(1200);
  };
  const check = async (screen, region) => {
    await page.waitForTimeout(500);
    ok(`${T_} ${width} ${screen}: the region is on the page`, await page.locator(region).count() === 1);
    await measure(page, theme, `${screen}${m}`, region);
    const inRegion = await page.evaluate((region) => [...document.querySelectorAll(`${region} button, ${region} a[href], ${region} input, ${region} select`)]
      .filter((el) => !(el.getAttribute("aria-label") || el.textContent || (el.id && document.querySelector(`label[for="${el.id}"]`)?.textContent) || "").trim()).length, region);
    ok(`${T_} ${width} ${screen}: every control in it has a name`, inRegion === 0);
  };
  const HIL = "11111111-1111-1111-1111-111111111111";
  try {
    group(`${T_} ${width} — the listing switch, its line and Add ground`);
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: "networkidle" });
    const lg = page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first();
    if (await lg.count()) { await lg.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(500); }
    await page.locator("#login-email").fill("sarah@example.invalid");
    await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(2400);
    ok("the director of sport signs in", await tid("os-main").count() === 1 || await tid("persona-bar").count() === 1);

    await goTo("matches");
    await tid(`match-card-${LISTING_MATCH}`).waitFor({ timeout: 5000 }).catch(() => {});
    await openDetails(page, LISTING_MATCH);
    await page.waitForSelector('[data-testid="publish-listing"]', { timeout: 6000 }).catch(() => {});
    ok("the fixture's panel carries the listing line, the does-not-list form", /does not list/.test(await tid("publish-listing").innerText().catch(() => "")));
    await check("listingline", '[data-testid="publish-listing"]');

    await openSettingsPart(page, "school").catch(() => false);
    await page.waitForSelector(`[data-testid="listing-${HIL}"]`, { timeout: 6000 }).catch(() => {});
    ok("School, Record has the listing switch, off", await tid("listing-switch").getAttribute("aria-checked") === "false");
    await check("listing", `[data-testid="listing-${HIL}"]`);
    await tid("listing-switch").click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(800);
    ok("the switch turns on", await tid("listing-switch").getAttribute("aria-checked") === "true");
    await check("listingon", `[data-testid="listing-${HIL}"]`);

    state.mayChange = false;
    await tid("home-staff-section-staff").click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(500);
    await tid("home-staff-section-record").click({ timeout: 5000 }).catch(() => {});
    await page.waitForSelector('[data-testid="listing-why"]', { timeout: 6000 }).catch(() => {});
    ok("a reader who may not change it: the switch is disabled, with the reason", await tid("listing-switch").isDisabled() && await tid("listing-why").count() === 1);
    await check("listingro", `[data-testid="listing-${HIL}"]`);

    await goTo("fields");
    await tid("add-ground-open").click({ timeout: 5000 }).catch(() => {});
    await page.waitForSelector('[data-testid="add-ground-form"]', { timeout: 5000 }).catch(() => {});
    ok("Fields has Add ground, opening the form", await tid("add-ground-form").count() === 1);
    await check("addground", '[data-testid="add-ground-form"]');
    await tid("add-ground-name").fill("verify   OVAL");
    await tid("add-ground-save").click({ timeout: 4000 }).catch(() => {});
    await page.waitForSelector('[data-testid="add-ground-refused"]', { timeout: 5000 }).catch(() => {});
    ok("a name the school has is refused in words", /already exists at this school/.test(await tid("add-ground-refused").innerText().catch(() => "")));
    await check("addgrounderr", '[data-testid="add-ground-form"]');
    ok("no page errors on the listing and Add ground screens", errors.length === 0, errors.join(" | "));
  } catch (e) {
    ok(`the ${T_} ${width} listing walk threw: ${e.message?.slice(0, 160)}`, false);
  } finally {
    await ctx.close();
  }
}

/**
 * SELECTION (UNION_SELECTOR_FIND S3): a union selector at two institutions,
 * against tools/a11y-selection-mock.mjs — no server, no database — at 1280
 * wide and at 390 (screens named with an m). The filters with the chip, the
 * rows, the empty answer, an open passport and a shut one ("No longer open"),
 * each measured inside its own region, every control named. Who is listed is
 * tools/smoke-browser-passport-union.mjs's, against the real stack.
 */
async function selectionWalk(theme, width) {
  const scheme = theme === "daylight" ? "light" : "dark";
  const T_ = theme === "daylight" ? "Daylight" : "Floodlit";
  const m = width < 500 ? "m" : "";
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width, height: width < 500 ? 844 : 900 }, ...(m ? { isMobile: true, hasTouch: true } : {}) });
  await offline(ctx);
  const { handle } = selectionApi();
  await ctx.route((url) => url.hostname === "localhost" && url.pathname.startsWith("/api/"), (route) => {
    const u = new URL(route.request().url());
    const r = handle(route.request().method(), u.pathname, u.searchParams);
    return route.fulfill({ status: r.status, contentType: "application/json", body: JSON.stringify(r.body) });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = "http://localhost:${PORT}";`);
  const tid = (id) => page.locator(`[data-testid="${id}"]`);
  const goTo = async (nav) => {
    const bar = (await destLocator(page, nav));
    // The rail, the dock, or under the name on a phone (tools/walk-nav.mjs); the More drawer went with slice 31.
    await bar.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(1200);
  };
  const check = async (screen, region) => {
    await page.waitForTimeout(400);
    ok(`${T_} ${width} ${screen}: the region is on the page`, await page.locator(region).count() === 1);
    await measure(page, theme, `${screen}${m}`, region);
    const inRegion = await page.evaluate((region) => [...document.querySelectorAll(`${region} button, ${region} a[href], ${region} input, ${region} select`)]
      .filter((el) => !(el.getAttribute("aria-label") || el.textContent || (el.id && document.querySelector(`label[for="${el.id}"]`)?.textContent) || "").trim()).length, region);
    ok(`${T_} ${width} ${screen}: every control in it has a name`, inRegion === 0);
  };
  try {
    group(`${T_} ${width} — Selection`);
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: "networkidle" });
    const lg = page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first();
    if (await lg.count()) { await lg.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(500); }
    await page.locator("#login-email").fill("selector@example.invalid");
    await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(2400);
    ok("the union selector signs in", await tid("os-main").count() === 1);
    await goTo("selection");
    await page.waitForSelector('[data-testid="selection-filters"]', { timeout: 6000 }).catch(() => {});
    ok("Selection opens, with the institution chip (two institutions)", await tid(`selection-org-${SEL_UNION}`).count() === 1);
    await check("selection", '[data-testid="selection"]');
    await tid(`selection-org-${SEL_UNION}`).click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(400);
    await tid("selection-age").selectOption("U15").catch(() => {});
    await tid("selection-list").click({ timeout: 4000 }).catch(() => {});
    await page.waitForSelector('[data-testid="selection-rows"]', { timeout: 6000 }).catch(() => {});
    ok("the rows are drawn", await page.locator('[data-testid^="selection-row-"]').count() === 3);
    await check("selectionrows", '[data-testid="selection"]');
    await tid("selection-name").fill("nobody");
    await tid("selection-list").click({ timeout: 4000 }).catch(() => {});
    await page.waitForSelector('[data-testid="selection-empty"]', { timeout: 6000 }).catch(() => {});
    ok("the empty answer is drawn", await tid("selection-empty").count() === 1);
    await check("selectionempty", '[data-testid="selection"]');
    await tid("selection-name").fill("");
    await tid("selection-list").click({ timeout: 4000 }).catch(() => {});
    await page.waitForSelector(`[data-testid="selection-row-${SEL_OPEN}"]`, { timeout: 6000 }).catch(() => {});
    await tid(`selection-row-${SEL_OPEN}`).click({ timeout: 4000 }).catch(() => {});
    await page.waitForSelector('[data-testid="selection-passport"][data-state="ok"]', { timeout: 6000 }).catch(() => {});
    ok("a passport opens from a row", await tid("selection-passport-name").count() === 1);
    await check("selectionpassport", '[data-testid="selection-passport"]');
    await tid("selection-back").click({ timeout: 4000 }).catch(() => {});
    await page.waitForSelector(`[data-testid="selection-row-${SEL_SHUT}"]`, { timeout: 6000 }).catch(() => {});
    await tid(`selection-row-${SEL_SHUT}`).click({ timeout: 4000 }).catch(() => {});
    await page.waitForSelector('[data-testid="selection-passport"][data-state="closed"]', { timeout: 6000 }).catch(() => {});
    ok("a shut door says 'No longer open'", /^No longer open to Verify Union$/.test((await tid("selection-closed").innerText().catch(() => "")).trim()));
    await check("selectionclosed", '[data-testid="selection-passport"]');
    ok("no page errors on Selection", errors.length === 0, errors.join(" | "));
  } catch (e) {
    ok(`the ${T_} ${width} Selection walk threw: ${e.message?.slice(0, 160)}`, false);
  } finally {
    await ctx.close();
  }
}

/**
 * THE PARENT'S TERMS CARD (GA-I20 D7): a parent whose own verified link has
 * not agreed the school's terms, against tools/a11y-terms-mock.mjs — no
 * server, no database — at 1366 wide and at 390 (screens named with an m).
 * The card in place of her child's section on Home and on Family, the whole
 * text opened from it (focus moved into the text, "I agree" waiting for the
 * end, "Connect to agree" with no signal), and the record's words on Home once
 * she has agreed. Measured inside their own regions, every control named. What
 * she may read before and after is tools/smoke-browser-read.mjs's, against the
 * real stack.
 */
async function termsWalk(theme, width) {
  const scheme = theme === "daylight" ? "light" : "dark";
  const T_ = theme === "daylight" ? "Daylight" : "Floodlit";
  const m = width < 500 ? "m" : "";
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width, height: width < 500 ? 844 : 900 }, ...(m ? { isMobile: true, hasTouch: true } : {}) });
  await offline(ctx);
  const { handle, state } = termsApi();
  await ctx.route((url) => url.hostname === "localhost" && url.pathname.startsWith("/api/"), (route) => {
    const u = new URL(route.request().url());
    const r = handle(route.request().method(), u.pathname, u.searchParams, route.request().method() === "POST" ? route.request().postDataJSON() : undefined);
    return route.fulfill({ status: r.status, contentType: "application/json", body: JSON.stringify(r.body) });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = "http://localhost:${PORT}";`);
  const tid = (id) => page.locator(`[data-testid="${id}"]`);
  const goTo = async (nav) => {
    const bar = (await destLocator(page, nav));
    if (await bar.count()) await bar.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(1200);
  };
  const check = async (screen, region) => {
    await page.waitForTimeout(400);
    ok(`${T_} ${width} ${screen}: the region is on the page`, await page.locator(region).count() === 1);
    await measure(page, theme, `${screen}${m}`, region);
    const inRegion = await page.evaluate((region) => [...document.querySelectorAll(`${region} button, ${region} a[href], ${region} input, ${region} select`)]
      .filter((el) => !(el.getAttribute("aria-label") || el.textContent || (el.id && document.querySelector(`label[for="${el.id}"]`)?.textContent) || "").trim()).length, region);
    ok(`${T_} ${width} ${screen}: every control in it has a name`, inRegion === 0);
    ok(`${T_} ${width} ${screen}: no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  };
  const card = `[data-testid="family-gate-${TERMS_CHILD}"]`;
  try {
    group(`${T_} ${width} — the parent's terms card, the sheet and the record's words`);
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: "networkidle" });
    const lg = page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first();
    if (await lg.count()) { await lg.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(500); }
    await page.locator("#login-email").fill("parent.verify@example.invalid");
    await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 }).catch(() => {});
    await page.waitForSelector(card, { timeout: 8000 }).catch(() => {});
    ok("the parent signs in, to her own app, and Home is the card", await tid("persona-bar").count() === 1 && await page.locator(card).count() === 1);
    ok("...with nothing else of his: no section, no list", await tid("family-home-body").count() === 0 && await tid("todo-card").count() === 0);
    ok("...and the DSO card under it", await tid("dso-card").count() === 1);
    await check("termsgate", card);

    await goTo("family");
    await page.waitForSelector(card, { timeout: 6000 }).catch(() => {});
    ok("Family draws the same card in his place", await page.locator(card).count() === 1 && await page.locator(`[data-testid="family-child-${TERMS_CHILD}"]`).count() === 0);
    await check("termsfamily", card);

    await goTo("children");
    await page.waitForSelector(card, { timeout: 6000 }).catch(() => {});
    await tid("family-gate-read").click({ timeout: 4000 }).catch(() => {});
    await page.waitForSelector('[data-testid="family-terms-text"]', { timeout: 6000 }).catch(() => {});
    ok("'Read the terms' opens the whole text in place, and focus goes into it",
       await page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "family-terms-text");
    ok("...'I agree' waits for the end", await tid("family-terms-agree").isDisabled());
    await check("termssheet", card);
    await tid("family-terms-text").evaluate((el) => { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event("scroll")); });
    await page.waitForFunction(() => !document.querySelector('[data-testid="family-terms-agree"]')?.hasAttribute("disabled"), null, { timeout: 4000 }).catch(() => {});
    await ctx.setOffline(true);
    await page.waitForFunction(() => /Connect to agree/.test(document.querySelector('[data-testid="family-terms-agree"]')?.textContent ?? ""), null, { timeout: 4000 }).catch(() => {});
    ok("...with no signal it says 'Connect to agree' and cannot be pressed", (await tid("family-terms-agree").innerText().catch(() => "")).trim() === "Connect to agree"
       && await tid("family-terms-agree").isDisabled());
    await ctx.setOffline(false);
    await page.waitForFunction(() => /I agree/.test(document.querySelector('[data-testid="family-terms-agree"]')?.textContent ?? ""), null, { timeout: 4000 }).catch(() => {});
    await tid("family-terms-agree").click({ timeout: 4000 }).catch(() => {});
    await page.waitForSelector('[data-testid="family-terms-agreed"]', { timeout: 6000 }).catch(() => {});
    ok("agreed: his section opens under the record's words", state.consent === "granted" && await tid("family-home-body").count() === 1
       && /^Agreed · \d{1,2} [A-Z][a-z]{2} \d{4}, \d\d:\d\d · popia-2026-01$/.test((await tid("family-terms-agreed").innerText().catch(() => "")).trim()));
    await check("termsagreed", '[data-testid="family-terms-agreed"]');
    ok("no page errors on the terms screens", errors.length === 0, errors.join(" | "));
  } catch (e) {
    ok(`the ${T_} ${width} terms walk threw: ${e.message?.slice(0, 160)}`, false);
  } finally {
    await ctx.close();
  }
}

/**
 * A CHILD WHO HAS LEFT HIS SCHOOL (db/187, DEPARTED_FAMILY §6): his mother's
 * Family is his closed card, and her Home says no child of hers is at a
 * school now, against tools/a11y-departed-mock.mjs — no server, no database —
 * at 1366 wide and at 390 (screens named with an m), in both themes. Measured
 * inside their own regions, every control named. What she may read after he
 * has left is db/99 §163's and the walks', against the real stack.
 */
async function departedWalk(theme, width) {
  const scheme = theme === "daylight" ? "light" : "dark";
  const T_ = theme === "daylight" ? "Daylight" : "Floodlit";
  const m = width < 500 ? "m" : "";
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width, height: width < 500 ? 844 : 900 }, ...(m ? { isMobile: true, hasTouch: true } : {}) });
  await offline(ctx);
  const { handle } = departedApi();
  await ctx.route((url) => url.hostname === "localhost" && url.pathname.startsWith("/api/"), (route) => {
    const u = new URL(route.request().url());
    const r = handle(route.request().method(), u.pathname, u.searchParams, route.request().method() === "POST" ? route.request().postDataJSON() : undefined);
    return route.fulfill({ status: r.status, contentType: "application/json", body: JSON.stringify(r.body) });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = "http://localhost:${PORT}";`);
  const tid = (id) => page.locator(`[data-testid="${id}"]`);
  const goTo = async (nav) => {
    const bar = (await destLocator(page, nav));
    if (await bar.count()) await bar.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(1200);
  };
  const check = async (screen, region) => {
    await page.waitForTimeout(400);
    ok(`${T_} ${width} ${screen}: the region is on the page`, await page.locator(region).count() === 1);
    await measure(page, theme, `${screen}${m}`, region);
    const inRegion = await page.evaluate((region) => [...document.querySelectorAll(`${region} button, ${region} a[href], ${region} input, ${region} select`)]
      .filter((el) => !(el.getAttribute("aria-label") || el.textContent || (el.id && document.querySelector(`label[for="${el.id}"]`)?.textContent) || "").trim()).length, region);
    ok(`${T_} ${width} ${screen}: every control in it has a name`, inRegion === 0);
    ok(`${T_} ${width} ${screen}: no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  };
  try {
    group(`${T_} ${width} — a child who has left: the closed card, and the Home with no child at a school`);
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: "networkidle" });
    const lg = page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first();
    if (await lg.count()) { await lg.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(500); }
    await page.locator("#login-email").fill("parent.departed@example.invalid");
    await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 }).catch(() => {});
    await page.waitForSelector('[data-testid="family-departed"]', { timeout: 8000 }).catch(() => {});
    ok("Home says no child of hers is at a school now", (await tid("family-departed").innerText().catch(() => "")).trim()
       === "No child of yours is at a school on SCRBRD now. Rohan's record is in Family.");
    await check("departedhome", '[data-testid="family-home"]');
    await goTo("family");
    const card = `[data-testid="family-closed-${DEPARTED_CHILD}"]`;
    await page.waitForSelector(card, { timeout: 6000 }).catch(() => {});
    ok("Family is his closed card", /Rohan · left Hilton College/i.test(await page.locator(card).innerText().catch(() => "")));
    await check("closedcard", card);
    ok("no page errors on the departed family's screens", errors.length === 0, errors.join(" | "));
  } catch (e) {
    ok(`the ${T_} ${width} departed walk threw: ${e.message?.slice(0, 160)}`, false);
  } finally {
    await ctx.close();
  }
}

/**
 * THE SIGN-IN SCREENS (SCRBRD-140 phase 1): on a phone, against
 * tools/a11y-signup-mock.mjs — no server, no database — in a build that has the
 * project's web config (tools/web-test-build.mjs). The Google block and its
 * "waiting for your school office" state, the no-school screen with the
 * parent's form open, Me's Ways to sign in, and the office's Claims list.
 * Each is measured inside its own region by the same ratchets as the rest
 * (12px, 44px, AA, emoji) and has every control named. Who may see what is
 * tools/smoke-browser-signup.mjs's, against the real stack.
 * @param {"floodlit" | "daylight"} theme
 */
async function signupWalk(theme) {
  const scheme = theme === "daylight" ? "light" : "dark";
  const T_ = theme === "daylight" ? "Daylight" : "Floodlit";
  if (!signupBuilt) signupBuilt = buildWebForWalk();
  group(`${T_} — the sign-in screens`);
  ok("the walk's own build (test hook, web config for the walk's project) is made", signupBuilt.ok, signupBuilt.out);
  const handle = signupApi();
  const errors = [];
  /** A fresh context, so a fresh session, signed in as `who`. */
  const fresh = async (who) => {
    const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await offline(ctx);
    await ctx.route((url) => url.hostname === "localhost" && url.pathname.startsWith("/api/"), (route) => {
      const u = new URL(route.request().url());
      handle.who = who;
      const r = handle(route.request().method(), u.pathname, u.searchParams);
      return route.fulfill({ status: r.status, contentType: "application/json", body: JSON.stringify(r.body) });
    });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    await page.addInitScript(`window.__SCRBRD_API_BASE__ = "http://localhost:${SIGNUP_PORT}"; window.__SCRBRD_TEST_GOOGLE__ = async () => ({ idToken: "a11y.fake.token", email: "walk.newcomer@example.invalid" });`);
    await page.goto(`http://localhost:${SIGNUP_PORT}/`, { waitUntil: "networkidle" });
    const lg = page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first();
    if (await lg.count()) { await lg.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(500); }
    return { ctx, page };
  };
  /** Measure a screen inside its region, and have every control in it named. */
  const check = async (page, screen, region) => {
    ok(`${T_} ${screen}: the region is on the page`, await page.locator(region).count() === 1);
    await measure(page, theme, screen, region);
    const unnamed = await page.evaluate((region) => [...document.querySelectorAll(`${region} button, ${region} a[href], ${region} input, ${region} select`)]
      .filter((el) => !(el.getAttribute("aria-label") || el.textContent || (el.id && document.querySelector(`label[for="${el.id}"]`)?.textContent) || "").trim()).length, region);
    ok(`${T_} ${screen}: every control in it has a name`, unnamed === 0, String(unnamed));
  };
  const staffIn = async (page, email) => {
    await page.locator("#login-email").fill(email);
    await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(2400);
  };
  // What was Settings' tab `tab`, where it lives now (Slice 6): Me under the person's name, People on School.
  const toSettings = async (page, tab) => {
    await openSettingsPart(page, tab, 1200).catch(() => false);
    await page.waitForTimeout(1200);
  };
  try {
    // The sign-in screen, and the claim state.
    let { ctx, page } = await fresh("newcomer");
    await page.waitForSelector('[data-testid="google-button"]', { timeout: 6000 }).catch(() => {});
    await check(page, "signuplogin", '[data-testid="google-signin"]');
    handle.exchange = "claim";
    await page.locator('[data-testid="google-button"]').click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(1500);
    ok("the claim state is drawn", await page.locator('[data-testid="google-claim-required"]').count() === 1);
    await check(page, "signupclaim", '[data-testid="google-signin"]');
    // A new account, and the no-school screen with the parent's form open.
    handle.exchange = "new";
    await page.locator('[data-testid="google-button"]').click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(2200);
    ok("a new account lands on the no-school screen", await page.locator('[data-testid="pending-requests"]').count() === 1);
    await page.locator('[data-testid^="join-school-1111"]').first().click({ timeout: 4000 }).catch(() => {});
    await page.locator('[data-testid="join-kind-parent"]').click({ timeout: 4000 }).catch(() => {});
    await page.locator('[data-testid="join-child"]').fill("Test Child").catch(() => {});
    await page.locator('[data-testid="join-relationship"]').selectOption("Mother").catch(() => {});
    await page.locator('[data-testid="join-send"]').click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await page.locator('[data-testid="join-another"]').click({ timeout: 4000 }).catch(() => {});
    await page.locator('[data-testid="join-kind-parent"]').click({ timeout: 4000 }).catch(() => {});
    ok("the parent's form and the request it sent are on the screen", await page.locator('[data-testid="join-form-parent"]').count() === 1 && await page.locator('[data-testid="request-pending"]').count() === 1);
    await check(page, "signupnoschool", '[data-testid="pending-requests"]');
    // The umpire's (db/248), ticked.
    await page.locator('[data-testid="join-kind-umpire"]').click({ timeout: 4000 }).catch(() => {});
    await page.locator('[data-testid="join-umpire-adult"]').check({ timeout: 4000 }).catch(() => {});
    ok("the umpire's form is on the screen, and ready to send", await page.locator('[data-testid="join-form-umpire"]').count() === 1 && await page.locator('[data-testid="join-send"]').isEnabled().catch(() => false));
    await check(page, "signupumpire", '[data-testid="join-school"]');
    await ctx.close();

    // Me, as a coach.
    ({ ctx, page } = await fresh("coach"));
    await staffIn(page, "coach@example.invalid");
    await toSettings(page, "me");
    // Slice 24d: a coach's Me is a list of rows, each opening its own page.
    ok("his Me is a list of rows: Ways to sign in opens its own page", await openSettingsRow(page, "sign-in"));
    await page.waitForSelector('[data-testid="sign-ins"]', { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(600);
    await page.locator('[data-testid="sign-in-remove"]').first().click({ timeout: 4000 }).catch(() => {});
    ok("Me carries Ways to sign in, with the remove question open", await page.locator('[data-testid="sign-ins"]').count() === 1 && await page.locator('[data-testid="sign-in-remove-confirm"]').count() === 1);
    await check(page, "signupme", '[data-testid="sign-ins"]');
    // NOTIFICATIONS S4: What reaches your phone, on the same Me (its Alerts row, slice 24d) — all his
    // notices and his son's, each a switch with its name, the locked kinds in words.
    ok("...and Alerts opens its own page", await openSettingsRow(page, "alerts"));
    await page.waitForSelector('[data-testid="alert-prefs"] [role="switch"]', { timeout: 6000 }).catch(() => {});
    ok("Me carries What reaches your phone: six switches, grouped, and the kinds always on in words",
       await page.locator('[data-testid="alert-prefs"] [role="switch"]').count() === 6
       && await page.locator('[data-testid="alert-prefs"] h4').count() === 2
       && /Always on: safety and welfare notices\./.test(await page.locator('[data-testid="alert-prefs-always"]').innerText({ timeout: 2000 }).catch(() => "")));
    await check(page, "alertprefs", '[data-testid="alert-prefs"]');
    await ctx.close();

    // The Claims list, as the office.
    ({ ctx, page } = await fresh("office"));
    await staffIn(page, "registrar@example.invalid");
    await toSettings(page, "users");
    await page.waitForSelector('[data-testid="claims"]', { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(600);
    ok("People carries the Claims list, with a claim on it", await page.locator('[data-testid="claim"]').count() === 1);
    await check(page, "signupclaims", '[data-testid="claims"]');
    await ctx.close();
    ok("no page errors on the sign-in screens", errors.length === 0, errors.join(" | "));
  } catch (e) {
    ok(`the ${T_} sign-in walk threw: ${e.message?.slice(0, 160)}`, false);
  }
}

/**
 * PRACTICE MATCH, PHASE 1 (2026-10-02): every screen of it, on a phone, in the
 * demo (no server — a practice match never needs one) signed in as the Head Coach, who may score.
 * The way in on the scorer's start screen; the six steps of the setup, with
 * the location refused, a squad pasted with a repeated name and a reserve; the
 * pad's title bar with its label; the weather sheet; the Resume card after
 * leaving and coming back; the list, and its delete confirmation. Each goes
 * through the same ratchets as the rest (12px, 44px, AA, emoji — all 0) and
 * has every control named. The label is on each of them.
 * @param {"floodlit" | "daylight"} theme
 */
async function practiceWalk(theme) {
  const scheme = theme === "daylight" ? "light" : "dark";
  const T_ = theme === "daylight" ? "Daylight" : "Floodlit";
  const LABEL = "Practice match · kept on this phone";
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 1280, height: 800 } });
  await offline(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  const tid = (id) => page.locator(`[data-testid="${id}"]`);
  const tap = async (id, ms = 500) => { await tid(id).first().click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(ms); };
  const click = async (re, ms = 4000) => {
    const l = page.locator("button:not([disabled])", { hasText: re }).first();
    if (!(await l.count())) return false;
    try { await l.click({ timeout: ms }); } catch { return false; }
    await page.waitForTimeout(300);
    return true;
  };
  const check = async (screen, { label = true, root = null } = {}) => {
    await measure(page, theme, screen, root);
    const unnamed = await unnamedControlsOf(page);
    ok(`${T_} ${screen}: every control has a name`, unnamed.length === 0, unnamed.slice(0, 4).join(", "));
    if (label) ok(`${T_} ${screen}: it says "${LABEL}"`, (await page.locator('[data-testid="practice-label"]').first().innerText().catch(() => "")).replace(/\s+/g, " ").startsWith(LABEL));
    ok(`${T_} ${screen}: no sideways scroll at 390`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  };
  const names = (p, n) => Array.from({ length: n }, (_, i) => `${i + 1}. ${p} ${String.fromCharCode(65 + i)}`).join("\n");
  try {
    group(`${T_} — Practice Match`);
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: "networkidle" });
    await click(/Get Started|Log In/, 5000);
    await page.waitForTimeout(600);
    await click("Head Coach", 4000);
    await click(/^Sign In$/, 5000);
    await page.waitForTimeout(1600);
    await page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 });
    await page.waitForTimeout(1000);
    await page.locator("button", { hasText: /Practice match/ }).first().click({ timeout: 6000 });
    await page.waitForTimeout(1500);
    await page.setViewportSize({ width: vw(), height: 844 });
    await page.waitForTimeout(300);
    ok("the scorer's start screen offers Start Practice Match", (await tid("start-practice").count()) === 1);
    await check("practicestart", { label: false });

    await tap("start-practice");
    await tap("practice-overs-custom");
    await tap("practice-locate", 1200);
    await tap("practice-weather-rain");
    await check("practicematch");

    // The two sides are on the match's own step (redesign slice 21).
    for (const i of [0, 1]) {
      await tid(`practice-school-${i}`).fill(i === 0 ? "Hilton" : "Kearsney");
      await tid(`practice-division-${i}`).selectOption("U15");
      await tap(`practice-class-${i}-A`, 150);
    }
    await check("practiceteams");
    await tap("practice-next");

    // A squad with a repeat, a twelfth man and reserves: the rows, the flag, the words.
    await tid("practice-paste-0").fill(`${names("Alpha", 14)}\n15. Alpha B`);
    await tap("practice-add-0");
    await page.locator('button[aria-label="Alpha C is the 12th man"]').click({ timeout: 3000 }).catch(() => {});
    await check("practicesquad");
    await tap("practice-dedupe-0");
    await tid("practice-paste-1").fill(names("Bravo", 11));
    await tap("practice-add-1");
    await tap("practice-next");

    await page.locator("button[role=radio]", { hasText: "Hilton U15A" }).first().click({ timeout: 3000 }).catch(() => {});
    await page.locator("button[role=radio]", { hasText: /^Bat$/ }).first().click({ timeout: 3000 }).catch(() => {});
    await check("practicetoss");
    await tap("toss-confirm");
    await check("practiceopeners");
    await page.locator("button", { hasText: "Alpha A" }).first().click({ timeout: 3000 }).catch(() => {});
    await page.locator("button", { hasText: "Alpha B" }).first().click({ timeout: 3000 }).catch(() => {});
    await tap("openers-next");
    await page.locator("button", { hasText: "Bravo A" }).first().click({ timeout: 3000 }).catch(() => {});
    await check("practicebowler");
    await tap("setup-start");
    await page.waitForTimeout(1200);

    await check("practicepad");
    if (NARROW) {
      // I32: the pad as it is played — a ball scored (the over's chips on the board), a wicket's sheet, the pad's menu and
      // the views on its bar — each held to the same lists, and each sheet closed by Escape with focus back on its key.
      const back = async (name, key) => ok(`${T_} @${NARROW.width}: Escape closes ${name}, and focus is back on ${key}`,
        await page.evaluate((k) => document.activeElement?.getAttribute("data-testid") === k || document.activeElement?.getAttribute("aria-label") === k, key));
      // The pad's menu, by keyboard: its items, then Basic Scoring, which puts the one-tap keys and the Wicket key on the pad.
      await tid("pad-menu").focus();
      await page.keyboard.press("Enter");
      await page.waitForSelector('[data-testid="pad-menu-panel"]', { timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(300);
      await check("padmenu", { label: false, root: '[data-testid="pad-menu-panel"]' });
      await tid("pad-basic-scoring").click({ timeout: 3000 }).catch(() => {});
      await page.keyboard.press("Escape");
      await page.waitForTimeout(400);
      ok(`${T_} @${NARROW.width}: Escape closes the pad's menu`, await page.locator('[data-testid="pad-menu-panel"]').count() === 0);
      await back("the pad's menu", "pad-menu");
      // Slice 22: Display and feel, the menu's one sheet, held to the same lists at 390, and left by Escape to "⋯".
      await tid("pad-menu").click({ timeout: 3000 }).catch(() => {});
      await tid("pad-display").click({ timeout: 3000 }).catch(() => {});
      await page.waitForSelector('[data-testid="pad-display-sheet"]', { timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(300);
      await check("paddisplay", { label: false, root: '[role="dialog"]' });
      await page.keyboard.press("Escape");
      await page.waitForTimeout(400);
      ok(`${T_} @${NARROW.width}: Escape closes Display and feel`, await page.locator('[role="dialog"]').count() === 0);
      await back("Display and feel", "pad-menu");
      // Slice 22 (b): the reshaped sheets at 320, each with its answers given so the read-back and the
      // enabled button are measured too, then left by Escape with focus back on "⋯". Nothing is recorded.
      for (const [item, id, answer] of [["pad-penalty", "padpenalty", ["penalty-side-batting", "penalty-reason-helmet_struck"]],
                                        ["pad-not-boundary", "padnotboundary", ["not-boundary-5"]],
                                        ["pad-retire-hurt", "padretire", ["retire-pick-striker"]],
                                        ["pad-suspend", "padsuspend", ["suspend-reason-deliberate_no_ball"]]]) {
        await tid("pad-menu").click({ timeout: 3000 }).catch(() => {});
        await tid(item).first().scrollIntoViewIfNeeded().catch(() => {});
        await tid(item).click({ timeout: 3000 }).catch(() => {});
        await page.waitForSelector('[data-testid="sheet-foot"]', { timeout: 4000 }).catch(() => {});
        for (const a of answer) await tid(a).click({ timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(400);
        ok(`${T_} @${NARROW.width}: ${id} has its foot, one button in it`, await page.locator('[data-testid="sheet-foot"] button').count() === 1);
        await check(id, { label: false, root: '[role="dialog"]' });
        await page.keyboard.press("Escape");
        await page.waitForTimeout(400);
        await back(id, "pad-menu");
      }
      await tap("run-1", 1900);
      await tap("run-4", 1900);
      await check("padover", { label: false });
      await page.locator('button[aria-label="Wicket"]').first().focus().catch(() => {});
      await page.keyboard.press("Enter");
      await page.waitForSelector('[role="dialog"]', { timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(400);
      await check("padwicket", { label: false, root: '[role="dialog"]' });
      await page.keyboard.press("Escape");
      await page.waitForTimeout(400);
      ok(`${T_} @${NARROW.width}: Escape closes the dismissal sheet`, await page.locator('[role="dialog"]').count() === 0);
      await back("the dismissal sheet", "Wicket");
      for (const [view, id] of [["Cards", "padcards"], ["Analysis", "padanalysis"]]) {
        await page.locator('[data-testid="pad-tabs"] button', { hasText: new RegExp(view) }).click({ timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(600);
        await check(id, { label: false });
      }
      for (const [sub, id] of [["Signals", "padsignals"], ["Intelligence", "padintelligence"]]) {
        await page.locator("button", { hasText: new RegExp(`^\\s*${sub}\\s*$`) }).first().click({ timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(500);
        await check(id, { label: false });
      }
      await page.locator('[data-testid="pad-tabs"] button', { hasText: /Score/ }).click({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(400);
    }
    await page.locator('[data-testid="pad-menu"]').click({ timeout: 3000 }).catch(() => {});
    await tap("pad-practice-weather", 600);
    await tap("pw-overcast", 150);
    await check("practiceweather", { root: NARROW ? '[role="dialog"]' : null });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);

    await tap("exit-scorer", 800);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(600);
    await page.locator("button", { hasText: /Practice match/ }).first().click({ timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await page.setViewportSize({ width: vw(), height: 844 });
    await page.waitForTimeout(300);
    ok("back on the start screen, the practice match is offered first", (await tid("practice-resume-card").count()) === 1);
    await check("practiceresume", { label: false });

    await tap("practice-list-open", 800);
    await check("practicelist");
    await page.locator('[data-testid="practice-delete"]').first().click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(300);
    await check("practiceconfirm");
    ok("...asked on the page, not with the browser's confirm()", (await tid("practice-confirm").count()) === 1);
    ok(`no page errors on the practice screens`, errors.length === 0, errors.join(" | "));
  } catch (e) {
    ok(`the ${T_} practice walk threw: ${e.message?.slice(0, 160)}`, false);
  } finally {
    await ctx.close();
  }
}

/**
 * THE SCORER'S HOME (GA-I13): the demonstration's scorer, on a phone, with a
 * live fixture's log and two unsent events put on this device first, so the
 * Resume card is drawn with its count beside the fixture list and the lines
 * before the toss. Measured inside its own region, through the same ratchets
 * (12px, 44px, AA, emoji), with every control named. What it reads and in what
 * order is tools/smoke-browser-scorer-home.mjs's, against the real stack.
 */
async function scorerHomeWalk(theme) {
  const scheme = theme === "daylight" ? "light" : "dark";
  const T_ = theme === "daylight" ? "Daylight" : "Floodlit";
  const REGION = '[data-testid="scorer-home"]';
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: vw(), height: 844 }, isMobile: true, hasTouch: true });
  await offline(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  try {
    group(`${T_} — the scorer's home`);
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: "networkidle" });
    await page.evaluate(() => new Promise((resolve) => {
      localStorage.setItem("scrbrd:device-id", "dev-a11y");
      const put = (name, store, key, value) => new Promise((done) => {
        const req = indexedDB.open(name, 1);
        req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(store)) req.result.createObjectStore(store); };
        req.onerror = () => done(null);
        req.onsuccess = () => { const db = req.result; const t = db.transaction(store, "readwrite"); t.objectStore(store).put(value, key); t.oncomplete = () => { db.close(); done(null); }; };
      });
      const id = "a11y-live-match";
      Promise.all([
        put("scrbrd", "kv", `match:${id}`, { matchId: id, savedAt: Date.now(), curIn: 0, events: [[{ id: "e1" }, { id: "e2" }], []],
          cfg: { matchId: id, team1: "Hilton 1st XI", team2: "Kearsney College 1st XI", overs: 20, live: true } }),
        put("scrbrd-outbox", "queue", `${id}:dev-a11y:evt:000000001`, "{}"),
        put("scrbrd-outbox", "queue", `${id}:dev-a11y:evt:000000002`, "{}"),
      ]).then(resolve);
    }));
    const lg = page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first();
    if (await lg.count()) { await lg.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(500); }
    // The demonstration's sign-in has no scorer; its role list does, in the Menu on a phone.
    await page.locator("button:not([disabled])", { hasText: "Head Coach" }).first().click({ timeout: 4000 }).catch(() => {});
    await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 }).catch(() => {});
    await page.waitForSelector('[data-testid="header-account"]', { timeout: 8000 }).catch(() => {});
    await page.locator('[data-testid="header-account"]').first().click({ timeout: 4000 }).catch(() => {});
    await page.locator('[data-testid="role-option-scorer"]').first().click({ timeout: 4000 }).catch(() => {});
    await page.waitForSelector(REGION, { timeout: 8000 }).catch(() => {});
    await page.waitForSelector('[data-testid="resume-a11y-live-match"]', { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(600);
    ok(`${T_} scorerhome: the scorer lands on it`, await page.locator(REGION).count() === 1);
    ok(`${T_} scorerhome: the Resume card is drawn with its count`,
      /^2 to send/.test(await page.locator('[data-testid="resume-a11y-live-match-pending"]').innerText().catch(() => "")));
    ok(`${T_} scorerhome: the fixtures and the lines before the toss are drawn`,
      await page.locator('[data-testid="scorer-fixture-list"] > li').count() > 0 && await page.locator('[data-testid="scorer-prep"]').count() === 1);
    await measure(page, theme, "scorerhome", REGION);
    const unnamed = await page.evaluate((region) => [...document.querySelectorAll(`${region} button, ${region} a[href], ${region} input, ${region} select`)]
      .filter((el) => !(el.getAttribute("aria-label") || el.textContent || "").trim()).length, REGION);
    ok(`${T_} scorerhome: every control in it has a name`, unnamed === 0);
    ok(`${T_} scorerhome: no sideways scroll at 390`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    ok(`${T_} scorerhome: no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  } catch (e) {
    ok(`the ${theme} scorer's home walk threw: ${/** @type {any} */ (e).message?.slice(0, 100)}`, false);
  } finally {
    await ctx.close();
  }
}

/**
 * I32: THE STAFF SHELL ON A NARROW PHONE — what a coach or a scorer holds on match day, at the width in NARROW. The
 * demonstration's Head Coach, on the whole page (the bar at the top and the bar at the bottom included, which the
 * region-scoped walks leave out): the Dashboard, the More drawer, the Menu with the demonstration's roles, and the search sheet, each opened by
 * keyboard and closed by Escape with focus back on what opened it, then the Match Centre list and a fixture's own
 * view. Held to narrowAudit's lists by measure().
 */
async function narrowStaffWalk(theme) {
  const scheme = theme === "daylight" ? "light" : "dark";
  const T_ = theme === "daylight" ? "Daylight" : "Floodlit";
  const W = vw();
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: W, height: 640 }, isMobile: true, hasTouch: true });
  await offline(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  const tid = (id) => page.locator(`[data-testid="${id}"]`);
  const activeId = () => page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? document.activeElement?.tagName);
  /** Open an overlay from its trigger by keyboard, measure it, close it with Escape, and have focus come back. */
  const overlay = async (trigger, opened, screen, name) => {
    await tid(trigger).focus();
    await page.keyboard.press("Enter");
    await page.waitForSelector(opened, { timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(350);
    ok(`${T_} @${W}: Enter on ${name} opens it`, await page.locator(opened).count() > 0);
    await measure(page, theme, screen, opened);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(350);
    ok(`${T_} @${W}: Escape closes ${name}`, await page.locator(opened).count() === 0);
    ok(`${T_} @${W}: ...and focus returns to ${name}'s button`, (await activeId()) === trigger, String(await activeId()));
  };
  try {
    group(`${T_} @${W} — the staff shell`);
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: "networkidle" });
    const lg = page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first();
    if (await lg.count()) { await lg.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(500); }
    await page.locator("button:not([disabled])", { hasText: "Head Coach" }).first().click({ timeout: 4000 }).catch(() => {});
    await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 }).catch(() => {});
    await page.waitForSelector('[data-testid="mnav"]', { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(1200);
    ok(`${T_} @${W}: signed in, with the bar at the bottom`, await tid("mnav").count() === 1);
    await measure(page, theme, "staffdash");
    // A coach's menu is his four homes, all on the bar, with no More (EXPERIENCE_PASS §1.2, Q1).
    ok(`${T_} @${W}: the coach's bar has no More`, await tid("mnav-more").count() === 0);
    // The Menu: the homes, light or dark, Settings, Sign out, and the demonstration's roles under them.
    await overlay("header-account", '[role="menu"]', "staffrolemenu", "the Menu");
    await overlay("topbar-search", '[role="dialog"][aria-label="Search"]', "staffsearch", "search");

    // The KPI tiles (ui/primitives.jsx's KPICard: Injuries, Logistics): a label, a figure and a note, each 12px at the least,
    // and the screens that draw them fit the width. Reached as a coach reaches them: Team, then Who's out; Logistics on the bar.
    for (const [dest, screen] of [["injuries", "staffinjuries"], ["logistics", "stafflogistics"]]) {
      await (await destLocator(page, dest)).click({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(900);
      const kpi = await page.evaluate(() => [...document.querySelectorAll('[data-testid="kpi-card"] *')]
        .filter((e) => [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()))
        .map((e) => parseFloat(getComputedStyle(e).fontSize)));
      ok(`${T_} @${W}: ${dest} draws KPI tiles (${kpi.length} texts in them)`, kpi.length > 0);
      ok(`${T_} @${W}: ...every text in a KPI tile is 12px or more`, kpi.every((n) => n >= 12), kpi.filter((n) => n < 12).join(","));
      await measure(page, theme, screen);
    }
    await tid("mnav-matches").click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(1000);
    await measure(page, theme, "staffmatches");
    await page.locator('[data-testid^="mc-open-"]').first().click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(900);
    await tid("mc-tab-scorecard").click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(500);
    ok(`${T_} @${W}: the fixture opens into its own view`, await tid("mc-scorecard").count() === 1);
    await measure(page, theme, "staffscorecard");
    // The fixture's More menu by keyboard (tabStrip.jsx), as the WAI-ARIA APG's menu button has it (Kameel, 29 Oct):
    // the arrows move within it, Escape gives focus back to More, Tab and Shift+Tab leave it and close it.
    ok(`${T_} @${W}: the fixture's tab strip has a More at this width`, await tid("mc-more").count() === 1);
    for (const c of await moreMenuKeys(page)) ok(`${T_} @${W}: More — ${c.name}`, c.pass, c.detail);
    // Slice 6 (Q1): with the School home the director's five homes are all on the bar, and there is no More.
    await tid("header-account").click({ timeout: 4000 }).catch(() => {});
    await tid("role-option-directorofsport").click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(1200);
    ok(`${T_} @${W}: the director's bar is his five homes, and no More`, await tid("mnav-more").count() === 0 && await tid("mnav-staff").count() === 1);
    // The superadmin's recovery key reaches six homes; his phone's dock is four (slice 31; STITCH_FULL_MAP §3.3):
    // Team and Logistics are reached from a match and the desk's sidebar. No More, and no drawer.
    await tid("header-account").click({ timeout: 4000 }).catch(() => {});
    await tid("role-option-superadmin").click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(1200);
    const dockIds = await page.$$eval('[data-testid="mnav"] button', (els) => els.map((e) => e.getAttribute("data-testid")));
    ok(`${T_} @${W}: the superadmin's dock is Today, Matches, School, Platform, and no More`,
       dockIds.join() === "mnav-dashboard,mnav-matches,mnav-staff,mnav-platform" && await tid("mnav-more").count() === 0, dockIds.join());
    await measure(page, theme, "staffdock");
    ok(`${T_} @${W}: no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  } catch (e) {
    ok(`the ${T_} @${W} staff shell walk threw: ${/** @type {any} */ (e).message?.slice(0, 120)}`, false);
  } finally {
    await ctx.close();
  }
}

/**
 * I32: prefers-reduced-motion, on the match-day screens at 320. With the device asking for less motion, nothing on the
 * staff Dashboard (the live dot, the board, the rotating line), the dock, or the ground display's panels
 * may be running an animation longer than a cut (50ms). Falsified first, on the same screens without the preference:
 * the same probe must see the live dot pulsing, or it is counting nothing.
 */
async function motionWalk() {
  /** Running CSS animations and transitions longer than a cut, by what they animate. */
  const moving = (page) => page.evaluate(() => document.getAnimations()
    .filter((a) => a.playState === "running" && Number(a.effect?.getComputedTiming().activeDuration) > 50)
    .map((a) => `${/** @type {any} */ (a).animationName ?? /** @type {any} */ (a).transitionProperty ?? "?"} on ${(a.effect?.target instanceof Element ? a.effect.target.getAttribute("data-testid") || a.effect.target.className || a.effect.target.tagName : "?")}`));
  for (const reduce of [false, true]) {
    const W = vw();
    const ctx = await browser.newContext({ colorScheme: "dark", viewport: { width: W, height: 640 }, isMobile: true, hasTouch: true, reducedMotion: reduce ? "reduce" : "no-preference" });
    await offline(ctx);
    const page = await ctx.newPage();
    const which = reduce ? "reduced" : "unreduced";
    try {
      group(`@${W} — motion, ${which}`);
      await page.goto(`http://localhost:${PORT}/`, { waitUntil: "networkidle" });
      const lg = page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first();
      if (await lg.count()) { await lg.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(500); }
      await page.locator("button:not([disabled])", { hasText: "Head Coach" }).first().click({ timeout: 4000 }).catch(() => {});
      await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 }).catch(() => {});
      await page.waitForSelector('[data-testid="mnav"]', { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(1200);
      // The More drawer and its slide gave way to the dock (slice 31), whose one transition reduced motion cuts.
      const staff = await moving(page);
      if (!reduce) ok(`@${W}: the probe sees motion without the preference (${staff.length} running)`, staff.length > 0, staff.join(" · "));
      else ok(`@${W}: with the preference, nothing on the Dashboard or the dock runs longer than a cut`, staff.length === 0, staff.slice(0, 4).join(" · "));
      await page.goto(`http://localhost:${PORT}/display/${DISPLAY_ID}`, { waitUntil: "networkidle" });
      await page.waitForSelector('[data-testid="display-panel"] section', { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(400);
      const display = await moving(page);
      // The display's live dot and the rotation's own fade are the motion; neither survives the preference.
      if (reduce) ok(`@${W}: ...nor does the ground display`, display.length === 0, display.slice(0, 4).join(" · "));
    } catch (e) {
      ok(`the motion walk (${which}) threw: ${/** @type {any} */ (e).message?.slice(0, 120)}`, false);
    } finally {
      await ctx.close();
    }
  }
}

async function walk(theme) {
  const scheme = theme === "daylight" ? "light" : "dark";
  const ctx = await browser.newContext({ colorScheme: scheme });
  await offline(ctx);
  const page = await ctx.newPage();

  const click = async (re, ms = 4000) => {
    const l = page.locator("button:not([disabled])", { hasText: re }).first();
    if (!(await l.count())) return false;
    try { await l.click({ timeout: ms }); } catch { return false; }
    await page.waitForTimeout(300);
    return true;
  };

  const unnamedControls = () => unnamedControlsOf(page);

  const T_ = theme === "daylight" ? "Daylight" : "Floodlit";
  try {
    group(`${T_} — the theme is decided before the app runs`);
    // Hold the app's own script back, so what is on screen is only what
    // index.html did: if the page is already the right colour, it cannot
    // flash the wrong one while the bundle loads.
    let release;
    const held = new Promise((r) => { release = r; });
    await page.route(/\/assets\/index-[^/]+\.js$/, async (route) => { await held; await route.continue().catch(() => {}); });
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: "commit" });
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-theme"), null, { timeout: 5000 }).catch(() => {});
    const early = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      bg: getComputedStyle(document.documentElement).backgroundColor,
      meta: document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
      app: document.getElementById("root")?.childElementCount ?? 0,
    }));
    const canvas = theme === "daylight" ? DAYLIGHT_CANVAS : FLOODLIT_CANVAS;
    ok(`before the app has drawn anything, the page is ${theme}`, early.app === 0 && early.theme === theme, JSON.stringify(early));
    ok("...painted in its canvas", early.bg === rgbOf(canvas), early.bg);
    ok("...with the browser's theme-color to match", early.meta === canvas, early.meta);
    release();
    await page.waitForLoadState("networkidle");
    ok("the app agrees once it runs", await page.evaluate(() => document.documentElement.dataset.theme) === theme);

    group(`${T_} — the stylesheet`);
    const css = await page.evaluate(() =>
      [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules].map((r) => r.cssText); } catch { return []; } }).join("\n"));
    ok("a visible focus ring is defined", /:focus-visible[^{]*\{[^}]*outline:/.test(css));
    // One rule is allowed to remove the outline: the one that suppresses it for
    // MOUSE interaction, immediately after :focus-visible has defined it. Any
    // other outline:none is a focus indicator someone deleted.
    const outlineKills = (css.match(/[^}]*\{[^}]*outline:\s*(none|0)[^}]*\}/g) || [])
      .filter((r) => !/:focus:not\(:focus-visible\)/.test(r));
    ok("focus is never removed without a replacement", outlineKills.length === 0,
       outlineKills.slice(0, 2).join(" "));
    ok("prefers-reduced-motion is honoured", /prefers-reduced-motion/.test(css));
    ok("there is a skip link", /\.skip-link/.test(css));
    ok("the board's flip is defined, and cut by reduced motion with everything else", /\.os-board-flip/.test(css));

    group(`${T_} — landing and login`);
    // Both counts have to be able to fail: a 9px line, and pale grey on
    // white, put on the page and taken off again.
    const probe = await page.evaluate(() => {
      const d = document.createElement("div");
      d.innerHTML = '<p style="font-size:9px">probe small</p><p style="color:#eeeeee;background:#ffffff;font-size:14px">probe pale</p>';
      document.body.appendChild(d);
      return true;
    });
    const probed = probe && await survey(page);
    await page.evaluate(() => document.body.lastElementChild.remove());
    ok("the floor count sees a 9px line", probed.some((i) => i.text === "probe small" && i.size < 12));
    ok("...and the contrast count sees pale grey on white", probed.some((i) => i.text === "probe pale" && i.ratio != null && i.ratio < 4.5));
    // ...and the emoji count sees one on a button, in a nav and in a name,
    // and not one in a paragraph somebody wrote.
    await page.evaluate(() => {
      const d = document.createElement("div");
      d.innerHTML = '<button>🏏 Drive</button><nav><span>📅 Calendar</span></nav><button aria-label="🔔 Alerts">x</button><p>Great knock 🎉</p>';
      document.body.appendChild(d);
    });
    const emojiProbe = await emojiInControls(page);
    await page.evaluate(() => document.body.lastElementChild.remove());
    ok("...and the emoji count sees them in controls and names, not in prose", emojiProbe.length === 3, emojiProbe.join(" · "));
    // ...and the tap floor sees a 30px key, and not one hidden from everyone.
    await page.evaluate(() => {
      const d = document.createElement("div");
      d.innerHTML = '<button style="width:30px;height:30px">probe key</button><button aria-hidden="true" style="width:30px;height:30px">hidden</button>';
      document.body.appendChild(d);
    });
    const tapProbe = await smallTargets(page);
    await page.evaluate(() => document.body.lastElementChild.remove());
    ok("...and the tap floor sees a 30px key, not a hidden one", tapProbe.some((t) => /probe key/.test(t)) && !tapProbe.some((t) => /hidden/.test(t)), tapProbe.join(" · "));
    // ...and the field-type floor sees a 13px input, select and textarea, and not a 16px one, a checkbox or a hidden one.
    await page.evaluate(() => {
      const d = document.createElement("div");
      d.innerHTML = '<input aria-label="probe small" style="font-size:13px"><select aria-label="probe sel" style="font-size:12px"></select><textarea aria-label="probe area" style="font-size:15px"></textarea><input aria-label="probe fine" style="font-size:16px"><input type="checkbox" style="font-size:10px"><input aria-label="probe hid" aria-hidden="true" style="font-size:10px">';
      document.body.appendChild(d);
    });
    const fieldProbe = await smallFieldType(page);
    await page.evaluate(() => document.body.lastElementChild.remove());
    ok("...and the field-type floor sees a 13px input, select and textarea, not a 16px one", fieldProbe.length === 3 && !fieldProbe.some((t) => /probe fine|probe hid/.test(t)), fieldProbe.join(" · "));
    // "landing" is the public home page since SCRBRD-142 (home.html, at / in
    // production; this walk's server answers / with the app, so it is asked
    // for by name). The app's own first screen is the login page.
    await page.goto(`http://localhost:${PORT}/home.html`, { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    await measure(page, theme, "landing");
    let unnamed = await unnamedControls();
    ok("every control on the home page has a name", unnamed.length === 0, unnamed.slice(0, 4).join(", "));

    await page.goto(`http://localhost:${PORT}/`, { waitUntil: "networkidle" });
    await click(/Get Started|Log In/, 5000);
    await page.waitForTimeout(700);
    await measure(page, theme, "login");
    unnamed = await unnamedControls();
    ok("every control on the login page has a name", unnamed.length === 0, unnamed.slice(0, 4).join(", "));
    const labelled = await page.evaluate(() =>
      [...document.querySelectorAll("input")].every((i) =>
        i.getAttribute("aria-label") || (i.id && document.querySelector(`label[for="${CSS.escape(i.id)}"]`))));
    ok("every input is labelled, not merely placeheld", labelled);

    group(`${T_} — keyboard`);
    // Tab from the top and confirm focus actually lands somewhere visible.
    await page.keyboard.press("Tab");
    const first = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      return { tag: el.tagName, text: (el.textContent || "").trim().slice(0, 30), outline: s.outlineStyle, width: s.outlineWidth };
    });
    ok("Tab moves focus off the body", first !== null);
    // Inline styles beat the stylesheet, and 17 inputs carried outline:none —
    // so every field in the app was focusable with no way to see it.
    const inputRing = await page.evaluate(() => {
      const i = document.querySelector("input");
      if (!i) return null;
      i.focus();
      return getComputedStyle(i).outlineStyle;
    });
    ok("a focused input is not stripped of its outline inline", inputRing !== "none", inputRing);

    group(`${T_} — inside the app`);
    await click("Head Coach", 4000);
    await click(/^Sign In$/, 5000);
    await page.waitForTimeout(1600);
    ok("signed in", /Dashboard|Match Centre|Today|Matches/i.test(await page.$eval("body", (e) => e.innerText)));
    await measure(page, theme, "dashboard");
    // SCRBRD-131: the bell's count was 9px, under the floor, and the ratchet let it by.
    // The bell is in the header now, on every screen (EXPERIENCE_PASS §1.2).
    const bell = page.locator('[data-testid="nav-alerts-badge"], [data-testid="topbar-alerts-badge"]');
    ok("the notification bell shows its unread count", (await bell.count()) === 1);
    if (await bell.count()) {
      const size = await bell.evaluate((n) => parseFloat(getComputedStyle(n).fontSize));
      ok(`...in 12px at the least (${size}px)`, size >= 12);
    }

    unnamed = await unnamedControls();
    ok("every control in the shell has a name", unnamed.length === 0, unnamed.slice(0, 5).join(", "));

    // The day sheet's board carries the Tier 2 line (DESIGN_DIRECTION §10),
    // which rotates by itself — so it has a pause button (WCAG 2.2.2). Its
    // type and contrast are in the dashboard's counts above; its size and its
    // name are checked here, and that it does what it says.
    const pause = page.locator('[data-testid="day-board-insight-pause"]');
    ok("the day sheet's board has its rotating line, and a pause button for it", (await pause.count()) === 1);
    if (await pause.count()) {
      const box = await pause.boundingBox();
      ok(`...44px or more (${Math.round(box?.width ?? 0)}x${Math.round(box?.height ?? 0)})`, box && box.width >= 43.99 && box.height >= 43.99);
      ok("...named for what it does", await pause.getAttribute("aria-label") === "Pause the rotating line");
      await pause.click({ timeout: 2000 });
      ok("...and does it: paused, it offers to play",
         await pause.getAttribute("aria-label") === "Play the rotating line"
         && await page.locator('[data-testid="day-board-insight"]').getAttribute("data-paused") === "true");
      await pause.click({ timeout: 2000 });
      ok("...and the line is not a live region",
         await page.evaluate(() => !document.querySelector('[data-testid="day-board-insight"]')?.closest("[aria-live]")));
    }
    const boardTargets = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="day-board"] button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width < 43.99 || r.height < 43.99; }).length);
    ok("nothing tapped on the board is under 44px", boardTargets === 0, String(boardTargets));

    const landmarks = await page.evaluate(() => ({
      nav: document.querySelectorAll("nav").length,
      main: document.querySelectorAll("main").length,
      current: document.querySelectorAll("[aria-current]").length,
    }));
    ok("the page has navigation and main landmarks", landmarks.nav >= 1 && landmarks.main === 1);
    // The skip link exists so a keyboard user can reach the content without
    // tabbing through up to nineteen navigation entries on every page change.
    // It only has to precede the navigation, not every control in the document.
    ok("a skip link precedes the navigation",
       await page.evaluate(() => {
         const a = document.querySelector(".skip-link");
         const nav = document.querySelector("nav");
         return !!a && !!nav && !!(a.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING);
       }));
    ok("...and it targets the main region",
       await page.evaluate(() => {
         const a = document.querySelector(".skip-link");
         return !!a && !!document.querySelector(a.getAttribute("href"));
       }));
    ok("the active page is marked, not just tinted", landmarks.current >= 1);

    // A view change is told (WCAG 4.1.3) and focus follows it (2.4.3): the shell
    // swaps views without a page load, so without this a screen-reader user
    // hears nothing when they choose one and focus stays on the menu item.
    const announcer = page.locator('[data-testid="view-announcer"]');
    const viewRegion = await announcer.evaluate((e) => ({ live: e.getAttribute("aria-live"), atomic: e.getAttribute("aria-atomic"), text: e.textContent,
      hidden: getComputedStyle(e).position === "absolute" && e.getBoundingClientRect().width <= 1 })).catch(() => null);
    ok("view changes have a polite, atomic live region, visually hidden", viewRegion?.live === "polite" && viewRegion.atomic === "true" && viewRegion.hidden, JSON.stringify(viewRegion));
    ok("...which is empty on first load: nothing is announced for the page the app opens on", viewRegion?.text === "", JSON.stringify(viewRegion));
    const inMain = () => page.evaluate(() => { const m = document.getElementById("os-content"), a = document.activeElement;
      return { isMain: a === m, tag: a?.tagName, inside: !!m && m.contains(a), landmark: m?.tagName }; });

    // Settings → Me carries the theme control (DESIGN_DIRECTION §3.1).
    // Settings is under the person's name in the header now (EXPERIENCE_PASS §1.2, Slice 5).
    await page.locator('[data-testid="nav-settings"]').first().click({ timeout: 6000 });
    // Waits for the view's own words, not a clock: the view is a lazy chunk, slower than any sleep on a loaded machine.
    const saidSo = (/** @type {string} */ words) => page.waitForFunction((w) => document.querySelector('[data-testid="view-announcer"]')?.textContent === w,
      words, { timeout: 8000 }).catch(() => {});
    await saidSo("Settings, page loaded");
    ok("choosing Settings says \"Settings, page loaded\"", await announcer.textContent() === "Settings, page loaded", await announcer.textContent());
    const afterSettings = await inMain();
    ok("...and moves focus to the main landmark, off the menu item", afterSettings.isMain && afterSettings.tag === "MAIN", JSON.stringify(afterSettings));
    await page.keyboard.press("Tab");
    const afterTab = await inMain();
    ok("...so the next Tab lands on the page's first control", afterTab.inside && !afterTab.isMain, JSON.stringify(afterTab));
    // Slice 6 (EXPERIENCE_PASS §1.6): Settings is the person's own, and with Me its only tab no tab strip is drawn, so
    // the control the person is on is the one the Tab above reached; where a strip is drawn, it is the Me tab.
    const meTab = page.locator('[role="tab"]', { hasText: /^Me$/ }).first();
    if (await meTab.count()) {
      await meTab.click({ timeout: 4000 }).catch(() => {});
      await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "tab" && document.activeElement?.textContent?.trim() === "Me",
        null, { timeout: 4000 }).catch(() => {});
    }
    // Slice 24d: the Head Coach's Me is a list of rows; the theme is on Appearance's own page. The row is opened with
    // the keyboard, focus goes to the page's title, and the next Tab reaches the theme's first radio.
    const rowFocused = await page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? "");
    ok("the first control on his Me is its first row", /^settings-row-/.test(rowFocused), rowFocused);
    await page.locator('[data-testid="settings-row-appearance"]').first().focus({ timeout: 4000 }).catch(() => {});
    await page.keyboard.press("Enter");
    await page.locator('[data-testid="settings-page-appearance"]').first().waitFor({ timeout: 6000 }).catch(() => {});
    ok("...Appearance opens its own page, and focus goes to its title",
       await page.evaluate(() => document.activeElement?.id === "settings-page-title"));
    await page.keyboard.press("Tab");
    await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "radio", null, { timeout: 4000 }).catch(() => {});
    const focusNow = () => page.evaluate(() => {
      const a = document.activeElement;
      return a && a !== document.body && document.querySelector("main")?.contains(a) ? `${a.getAttribute("role") ?? a.tagName.toLowerCase()}:${a.textContent?.trim()}` : "";
    });
    const onTab = await focusNow();
    await page.waitForTimeout(2500);
    ok("a background refresh of the data moves nothing: focus is where the person left it",
       /^(radio:Same as my phone|tab:Me)$/.test(onTab) && (await focusNow()) === onTab, onTab);
    ok("...and says nothing more", await announcer.textContent() === "Settings, page loaded");
    const settingsChoice = await page.evaluate(() => {
      const g = document.querySelector('[data-testid="theme-choice"]');
      return g ? { role: g.getAttribute("role"), radios: [...g.querySelectorAll('[role="radio"]')].map((b) => [b.textContent.trim(), b.getAttribute("aria-checked")]) } : null;
    });
    ok("Settings offers light, dark and the phone's own as one radiogroup",
       settingsChoice?.role === "radiogroup" && settingsChoice.radios.map((r) => r[0]).join() === "Light (Daylight),Dark (Floodlit),Same as my phone", JSON.stringify(settingsChoice));
    ok("...with the phone's own chosen on a device that has chosen nothing", settingsChoice?.radios.find((r) => r[0] === "Same as my phone")?.[1] === "true");

    await page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 });
    // The menu word is Matches now (EXPERIENCE_PASS Q4).
    await saidSo("Matches, page loaded");
    ok("a second view change: the words change to \"Matches, page loaded\"", await announcer.textContent() === "Matches, page loaded", await announcer.textContent());
    ok("...and focus is on the main landmark again", (await inMain()).isMain);
    await measure(page, theme, "matchcentre");
    // The fixture's own view (step 3c): its Scorecard, the densest tab.
    await page.locator('[data-testid^="mc-open-"]').first().click({ timeout: 8000 }).catch(() => {});
    await page.locator('[data-testid="mc-tab-scorecard"]').click({ timeout: 8000 }).catch(() => {});
    await page.locator('[data-testid="mc-scorecard"]').waitFor({ timeout: 8000 }).catch(() => {});
    ok("the Match Centre opens a fixture into its own view", await page.locator('[data-testid="mc-scorecard"]').count() === 1);
    await measure(page, theme, "matchview");

    // SCRBRD-102: the Analytics tab, on the same fixture — the wagon-wheel
    // analysis panel (scorer/wagonAnalysisPanel.jsx's WagonAnalysisPanel),
    // never opened by this walk before.
    await pickTab(page, "analytics", { timeout: 8000 }).catch(() => {});
    await page.locator('[data-testid="mc-analytics"]').waitFor({ timeout: 8000 }).catch(() => {});
    await afterReads(page, 0);
    ok("the Match Centre's Analytics tab is drawn", await page.locator('[data-testid="mc-analytics"]').count() === 1);
    // The falsification: a 9px line, pale-on-white text and an emoji in a
    // control, planted on THIS screen — proving the ratchets below would
    // actually catch them, not just read a number they never had a chance to
    // move (the same three probes the landing page's own floors get, §"landing
    // and login" above).
    await page.evaluate(() => {
      const d = document.createElement("div");
      d.innerHTML = '<p style="font-size:9px">analytics probe small</p>' +
        '<p style="color:#eeeeee;background:#ffffff;font-size:14px">analytics probe pale</p>' +
        '<button>🎯 Probe</button>';
      document.body.appendChild(d);
    });
    const analyticsProbeText = await survey(page);
    const analyticsProbeEmoji = await emojiInControls(page);
    await page.evaluate(() => document.body.lastElementChild.remove());
    ok("...the Analytics probe: a 9px line is seen", analyticsProbeText.some((i) => i.text === "analytics probe small" && i.size < 12));
    ok("...pale-on-white text is seen", analyticsProbeText.some((i) => i.text === "analytics probe pale" && i.ratio != null && i.ratio < 4.5));
    ok("...and an emoji in a control is seen", analyticsProbeEmoji.length > 0, analyticsProbeEmoji.join(" · "));
    await measure(page, theme, "analytics");

    await page.locator('[data-testid="mc-back"]').click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(600);

    // A player profile's Career tab — season and career figures, dismissal
    // and wicket breakdowns, and the career wagon wheel — never opened by
    // this walk before either.
    group(`${T_} — a player profile's Career tab`);
    await (await destByWord(page, /Profiles/)).click({ timeout: 6000 });
    await page.waitForTimeout(700);
    await page.locator('[data-testid^="roster-player-"]').first().click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(500);
    await page.locator('[data-testid="profile-tab-career"]').click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(600);
    ok("the profile's Career tab is drawn", await page.locator('[data-testid="dismissal-breakdown-batting"]').count() === 1);
    // The falsification, same as the Analytics tab's above.
    await page.evaluate(() => {
      const d = document.createElement("div");
      d.innerHTML = '<p style="font-size:9px">career probe small</p>' +
        '<p style="color:#eeeeee;background:#ffffff;font-size:14px">career probe pale</p>' +
        '<button>🎯 Probe</button>';
      document.body.appendChild(d);
    });
    const careerProbeText = await survey(page);
    const careerProbeEmoji = await emojiInControls(page);
    await page.evaluate(() => document.body.lastElementChild.remove());
    ok("...the Career probe: a 9px line is seen", careerProbeText.some((i) => i.text === "career probe small" && i.size < 12));
    ok("...pale-on-white text is seen", careerProbeText.some((i) => i.text === "career probe pale" && i.ratio != null && i.ratio < 4.5));
    ok("...and an emoji in a control is seen", careerProbeEmoji.length > 0, careerProbeEmoji.join(" · "));
    await measure(page, theme, "career");

    await page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 });
    await page.waitForTimeout(800);
    await click(/^Live$/, 2500);
    await click(/Open Live Scorer|Start Scoring|Resume Scoring/i, 5000);
    await page.waitForTimeout(1600);

    // The new-over sheet is up the moment the scorer opens, which makes this
    // the natural place to check the dialog contract rather than trying to
    // provoke one later.
    group(`${T_} — dialogs`);
    // A resumed fixture already has batters and a bowler, so nothing blocks the
    // pad. Recording a wicket opens the dismissal sheet, which is the modal a
    // scorer meets most often and under the most time pressure.
    await measure(page, theme, "pad");
    if (!(await page.locator('[data-testid="basic-pad"]').count())) { await page.locator('[data-testid="pad-menu"]').click({ timeout: 2500 }).catch(() => {}); await page.locator('[data-testid="pad-basic-scoring"]').click({ timeout: 2500 }).catch(() => {}); }
    await page.waitForTimeout(400);
    await page.locator('button[aria-label="Wicket"]').first().click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(800);
    if (process.env.A11Y_DEBUG) console.log("[debug] scorer:\n" + (await page.$eval("body", (e) => e.innerText)).slice(0, 300));
    const dlg = await page.evaluate(() => {
      const d = document.querySelector('[role="dialog"]');
      return d ? { modal: d.getAttribute("aria-modal"), named: !!d.getAttribute("aria-labelledby"),
                   focusInside: d.contains(document.activeElement) } : null;
    });
    ok("the dismissal sheet is a modal dialog", dlg?.modal === "true");
    ok("...with a name", !!dlg?.named);
    ok("...and focus moved into it", !!dlg?.focusInside);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    ok("Escape closes it", await page.evaluate(() => !document.querySelector('[role="dialog"]')));

    group(`${T_} — the scoring pad`);
    for (let i = 0; i < 4; i++) {
      const b = page.locator("button:not([disabled])", { hasText: /\bBOWL\b/ }).first();
      if (await b.count()) { try { await b.click({ timeout: 1500 }); } catch {} await page.waitForTimeout(500); }
    }
    if (!(await page.locator('[data-testid="basic-pad"]').count())) { await page.locator('[data-testid="pad-menu"]').click({ timeout: 2500 }).catch(() => {}); await page.locator('[data-testid="pad-basic-scoring"]').click({ timeout: 2500 }).catch(() => {}); }
    await page.waitForTimeout(500);

    unnamed = await unnamedControls();
    ok("every key on the pad has a name", unnamed.length === 0, unnamed.slice(0, 5).join(", "));

    // The keys read "4" and "·" and "↩". None of those is a cricket outcome.
    const names = await page.evaluate(() =>
      [...document.querySelectorAll("button[aria-label]")].map((b) => b.getAttribute("aria-label")));
    ok("the boundary key says what it does", names.some((n) => /four/i.test(n)), names.slice(0, 6).join(" | "));
    ok("the dot ball key says what it does", names.some((n) => /dot ball/i.test(n)));
    ok("undo says what it undoes", names.some((n) => /undo/i.test(n)));

    ok("the score is in a live region",
       await page.evaluate(() => !!document.querySelector('[aria-live="polite"]')));

    // The pad's own change of view (its tab bar) moves focus to the pad's main,
    // like the shell's; nothing else the pad does does (checked after the taps).
    await page.locator('[data-testid="pad-tabs"] button', { hasText: /Cards/ }).click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(400);
    const padFocus = await page.evaluate(() => ({ id: document.activeElement?.id, tag: document.activeElement?.tagName, label: document.activeElement?.getAttribute("aria-label") }));
    ok("choosing the pad's Cards view moves focus to its main landmark, named for the view", padFocus.id === "pad-content" && padFocus.tag === "MAIN" && padFocus.label === "Cards", JSON.stringify(padFocus));
    await page.locator('[data-testid="pad-tabs"] button', { hasText: /Score/ }).click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(400);

    // ── The over as chips (DESIGN_DIRECTION §10, step 3b) ──
    // A run, a four and a wide, so the board draws chips of three kinds; then
    // the pad is measured again as "padOver", against the same floors as the
    // pad: the chips' figures are text on their own fill, so the contrast
    // count measures them on the colour they sit on.
    // An extra is two taps since SCRBRD-100: the kind, then its runs.
    for (const keys of [["run-1"], ["run-4"], ["key-wide", "extra-run-0"]]) {
      for (const key of keys) await page.locator(`[data-testid="${key}"]`).first().click({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(2000);
    }
    const chips = await page.evaluate(() => [...document.querySelectorAll('[data-testid="board-over"] [data-chip]')].map((c) => {
      const r = c.getBoundingClientRect();
      return { kind: c.dataset.chip, text: c.textContent, w: r.width, h: r.height, tab: getComputedStyle(c).fontVariantNumeric };
    }));
    ok(`the over is drawn as chips, each carrying its figure (${chips.map((c) => c.text).join(" ")})`,
       chips.length >= 3 && chips.every((c) => c.text.trim().length > 0) && chips.some((c) => c.kind === "four") && chips.some((c) => c.kind === "extra"));
    ok("...every chip at least 24px, with tabular figures",
       chips.every((c) => c.w >= 24 && c.h >= 24 && /tabular-nums/.test(c.tab)), JSON.stringify(chips.filter((c) => c.w < 24 || c.h < 24)));
    ok("...and the over is said in words", /This over: .*4 runs.*wide/.test(await page.locator('[data-testid="board-over"] .sr-only').textContent().catch(() => "")));
    ok("scoring balls never moved focus to the main landmark (only a change of view does)", await page.evaluate(() => document.activeElement?.id !== "pad-content"));
    await measure(page, theme, "padOver");

    // ── Pro mode (SCRBRD-095 item 2) ──
    // The hub (scoring.jsx) and the cards it shows (panels.jsx, charts.jsx'
    // ManhattanChart) kept their pre-2.1 styling — sub-12px labels, badges and
    // pills below the tap floor — because this walk never opened them: the
    // pad it measures every run is the three-phase or Basic Scoring one.
    // Falsified below, on this exact screen, before it is trusted.
    group(`${T_} — Pro mode`);
    await page.locator('[data-testid="pad-menu"]').click({ timeout: 2500 });
    await page.waitForTimeout(300);
    await page.locator('[data-testid="pad-pro-mode"]').click({ timeout: 2500 });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
    // The same three steps, with full capture's own keys beside them (26 Dec 2026).
    ok("Pro mode adds full capture's own keys to the three steps: over or round the wicket, and More",
       await page.evaluate(() => !!document.querySelector('[data-testid="one-pad"] [data-testid="pad-approach"]') && !!document.querySelector('[data-testid="one-pad"] [data-testid="pad-more"]') && !document.querySelector('[data-testid="basic-pad"]')));
    // The falsification: a 9px line, a 30px key and an emoji, planted on THIS
    // screen — proving the plumbing a "pro" ceiling relies on actually sees
    // what is on it, not only what the landing page's own probe (above)
    // already proved of the shared survey/smallTargets/emoji functions.
    await page.evaluate(() => {
      const d = document.createElement("div");
      d.innerHTML = '<p style="font-size:9px">pro probe small</p><button style="width:30px;height:30px">🎯</button>';
      document.body.appendChild(d);
    });
    const proProbeText = await survey(page);
    const proProbeTiny = await smallTargets(page);
    const proProbeEmoji = await emojiInControls(page);
    await page.evaluate(() => document.body.lastElementChild.remove());
    ok("...the Pro mode probe: a 9px line is seen", proProbeText.some((i) => i.text === "pro probe small" && i.size < 12));
    ok("...a 30px key is seen", proProbeTiny.some((t) => /30x30/.test(t)));
    ok("...and an emoji in a control is seen", proProbeEmoji.length > 0, proProbeEmoji.join(" · "));
    await measure(page, theme, "pro");
    unnamed = await unnamedControls();
    ok("every control in Pro mode has a name", unnamed.length === 0, unnamed.slice(0, 5).join(", "));
    // Back to the ordinary pad, so the rest of this walk (menu, theme,
    // Colours) drives the screen it always has.
    await page.locator('[data-testid="pad-menu"]').click({ timeout: 2500 });
    await page.waitForTimeout(300);
    await page.locator('[data-testid="pad-pro-mode"]').click({ timeout: 2500 });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);

    // ── A switch while the app is open ──
    const flipTo = theme === "daylight" ? "floodlit" : "daylight";
    group(`${T_} → ${flipTo === "daylight" ? "Daylight" : "Floodlit"} while the app is open`);
    // Every screen above has been drawn in this theme, and the lazy views
    // have loaded in it. Now the device switches — as a phone does at dusk or
    // at sunrise — and every screen, the pad first, must be in the new theme
    // without a reload: nothing may still wear one of the old theme's own
    // surfaces or inks. A colour copied into a constant when its module
    // loaded is exactly what this finds.
    await page.emulateMedia({ colorScheme: flipTo === "daylight" ? "light" : "dark" });
    await page.waitForFunction((t) => document.documentElement.dataset.theme === t, flipTo, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(300);
    const stale = theme === "floodlit" ? FLOODLIT_ONLY : DAYLIGHT_ONLY;
    const pad = await staleOn(page, stale);
    ok("the device's switch applies without a reload", pad.theme === flipTo, pad.theme);
    ok("...the page and the browser's theme-color follow it",
       pad.body === rgbOf(flipTo === "daylight" ? DAYLIGHT_CANVAS : FLOODLIT_CANVAS) && pad.meta === (flipTo === "daylight" ? DAYLIGHT_CANVAS : FLOODLIT_CANVAS),
       `${pad.body} ${pad.meta}`);
    ok("...and nothing on the pad keeps the old theme", pad.hits.length === 0, pad.hits.slice(0, 4).join(" · "));
    // Out of the pad and through the screens the walk has already loaded.
    await page.locator(".os-exit-scorer").click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(900);
    // Matches and Today in the menu, Settings under the name in the header (EXPERIENCE_PASS §1.2, Q4).
    for (const [label, sel] of [["Matches", page.locator("nav button", { hasText: /^\s*Matches/ })], ["Settings", page.locator('[data-testid="nav-settings"]')], ["Today", page.locator("nav button", { hasText: /^\s*Today/ })]]) {
      await sel.first().click({ timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(800);
      const s = await staleOn(page, stale);
      ok(`...nor on ${label}`, s.hits.length === 0, s.hits.slice(0, 4).join(" · "));
    }
    await page.emulateMedia({ colorScheme: scheme });
    // Back again, waited for as a state: the theme the device now asks for, within 8s, never a fixed half second.
    await page.waitForFunction((t) => document.documentElement.dataset.theme === t, theme, { timeout: 8000 }).catch(() => {});
    ok("...and back again", await page.evaluate(() => document.documentElement.dataset.theme) === theme,
       await page.evaluate(() => `${document.documentElement.dataset.theme} stored=${(() => { try { return localStorage.getItem("scrbrd:theme"); } catch { return "x"; } })()}`));
    await page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 });
    await page.waitForTimeout(800);
    await click(/^Live$/, 2500);
    await click(/Open Live Scorer|Start Scoring|Resume Scoring/i, 5000);
    await page.waitForTimeout(1200);

    // ── The pad's menu: the override, live and remembered ──
    group(`${T_} — the pad's menu`);
    const menu = page.locator('[data-testid="pad-menu"]');
    ok("the pad has a menu, and it is named", (await menu.count()) === 1 && (await menu.getAttribute("aria-label")) === "Pad menu");
    await menu.click({ timeout: 3000 });
    await page.waitForTimeout(300);
    ok("...which opens, and says so", (await menu.getAttribute("aria-expanded")) === "true"
       && await page.locator('[data-testid="pad-display"]').count() === 1);
    // Slice 22: the theme is one row down, in Display and feel.
    await page.locator('[data-testid="pad-display"]').click({ timeout: 3000 });
    await page.waitForTimeout(300);
    ok("...Display and feel holds the theme", await page.locator('[role="dialog"] [data-testid="pad-theme-choice"][role="radiogroup"]').count() === 1);
    const other = flipTo;
    await page.locator(`[data-testid="pad-theme-choice-${other}"]`).click({ timeout: 3000 });
    await page.waitForTimeout(400);
    const afterOverride = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      stored: (() => { try { return localStorage.getItem("scrbrd:theme"); } catch { return "x"; } })(),
      meta: document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
      checked: document.querySelector('[data-testid="pad-theme-choice"] [aria-checked="true"]')?.textContent.trim(),
    }));
    ok(`choosing ${other} on the pad overrides the device (${scheme})`, afterOverride.theme === other, JSON.stringify(afterOverride));
    ok("...is the checked choice", afterOverride.checked?.toLowerCase().includes(other));
    ok("...is stored on this device", afterOverride.stored === other);
    ok("...and the browser's theme-color follows", afterOverride.meta === (other === "daylight" ? DAYLIGHT_CANVAS : FLOODLIT_CANVAS));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    ok("Escape closes Display and feel, and focus is back on the menu", (await menu.getAttribute("aria-expanded")) === "false"
       && await page.locator('[role="dialog"]').count() === 0 && await page.evaluate(() => document.activeElement?.dataset.testid) === "pad-menu");
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    ok("the override survives a reload", await page.evaluate(() => document.documentElement.dataset.theme) === other);
    // System again, through the control where it is on screen: the device's
    // own setting decides once more, and nothing is left stored.
    if (await page.locator('[data-testid="pad-menu"]').count()) {
      await page.locator('[data-testid="pad-menu"]').click({ timeout: 3000 });
      await page.waitForTimeout(300);
      await page.locator('[data-testid="pad-display"]').click({ timeout: 3000 });
      await page.locator('[data-testid="pad-theme-choice-system"]').click({ timeout: 3000 });
    } else {
      await page.evaluate(() => { try { localStorage.removeItem("scrbrd:theme"); } catch { /* nothing to remove */ } });
      await page.reload({ waitUntil: "networkidle" });
    }
    await page.waitForFunction((t) => document.documentElement.dataset.theme === t, theme, { timeout: 8000 }).catch(() => {});
    ok("choosing System hands the decision back to the device",
       await page.evaluate(() => document.documentElement.dataset.theme) === theme
       && await page.evaluate(() => { try { return localStorage.getItem("scrbrd:theme"); } catch { return null; } }) === null);

    // ── Colours (§3.9): beside the theme on the pad's menu ──
    group(`${T_} — Colours on the pad's menu`);
    const chipFills = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="board-over"] [data-chip]')]
      .filter((c) => c.dataset.chip !== "dot").map((c) => `${c.dataset.chip}:${getComputedStyle(c).backgroundColor}`).join("|"));
    const standardFills = await chipFills();
    const padMenu = page.locator('[data-testid="pad-menu"]');
    await page.waitForTimeout(300);
    if (!(await page.locator('[data-testid="pad-display-sheet"]').count())) {
      await padMenu.click({ timeout: 3000 }).catch(() => {});
      await page.locator('[data-testid="pad-display"]').click({ timeout: 3000 }).catch(() => {});
    }
    await page.locator('[data-testid="pad-vision-choice"][role="radiogroup"]').waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
    ok("the menu offers Colours as one radiogroup: Standard, Red-green safe, Blue-yellow safe",
       await page.evaluate(() => [...document.querySelectorAll('[data-testid="pad-vision-choice"][role="radiogroup"] [role="radio"]')]
         .map((b) => b.textContent.trim()).join()) === "Standard,Red-green safe,Blue-yellow safe");
    await page.locator('[data-testid="pad-vision-choice-redgreen"]').click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(400);
    const rg = await page.evaluate(() => ({
      vision: document.documentElement.dataset.vision, theme: document.documentElement.dataset.theme,
      stored: (() => { try { return localStorage.getItem("scrbrd:vision"); } catch { return "x"; } })(),
    }));
    ok("choosing Red-green safe applies it, and keeps the theme", rg.vision === "redgreen" && rg.theme === theme, JSON.stringify(rg));
    ok("...is stored on this device", rg.stored === "redgreen");
    const rgFills = await chipFills();
    ok("...and the chips change colour (and nothing else about them)", standardFills !== "" && rgFills !== standardFills
       && rgFills.split("|").map((x) => x.split(":")[0]).join() === standardFills.split("|").map((x) => x.split(":")[0]).join(), `${standardFills} → ${rgFills}`);
    await page.keyboard.press("Escape");
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    ok("Colours survives a reload", await page.evaluate(() => document.documentElement.dataset.vision) === "redgreen");
    if (await page.locator('[data-testid="pad-menu"]').count()) {
      await page.locator('[data-testid="pad-menu"]').click({ timeout: 3000 });
      await page.locator('[data-testid="pad-display"]').click({ timeout: 3000 });
      await page.locator('[data-testid="pad-vision-choice-standard"]').waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
      await page.locator('[data-testid="pad-vision-choice-standard"]').click({ timeout: 3000 });
    } else {
      await page.evaluate(() => { try { localStorage.removeItem("scrbrd:vision"); } catch { /* nothing to remove */ } });
      await page.reload({ waitUntil: "networkidle" });
    }
    await page.waitForTimeout(400);
    ok("choosing Standard puts the colours back and stores nothing",
       await page.evaluate(() => document.documentElement.dataset.vision) === "standard"
       && await page.evaluate(() => { try { return localStorage.getItem("scrbrd:vision"); } catch { return "x"; } }) === null);
  } catch (e) {
    ok(`the ${theme} accessibility walk threw: ${e.message?.slice(0, 100)}`, false);
  } finally {
    await ctx.close();
  }
}

/**
 * §4 rule 1 — no scrolling to reach a key — for the strip the pad always
 * carries (Wide, No ball, Dot, Undo), on phones, where the bottom bar sits
 * over the page. Step 3b grew the board (the partnership, the chips) and
 * a chase's two-line target pushed the strip 19px under the bar at 390×844;
 * this keeps it from coming back.
 *
 *   390×844  the strip's bottom at least STRIP_CLEAR above the bar's top,
 *            in its own place (no key under it or below it), page unscrolled —
 *            three-phase (the Shot phase it opens on, and Outcome) and Basic
 *            Scoring, first innings and a chase;
 *   360×740  a small Android: the strip on screen above the bar without
 *            scrolling (it docks there: .pad-strip-dock), the number printed.
 *
 * The chase is the board's own sub-line element given a chase's words —
 * "Need 45 off 34 · CRR 9.91 · RRR 7.94", two lines at 390 — because the
 * demo has no second innings to open. The over is a real one: a run, a four,
 * a six, a wide and a no-ball, recorded on the pad.
 */
const STRIP_CLEAR = 16;
async function padFit() {
  for (const [w, hgt] of [[390, 844], [360, 740]]) {
    const ctx = await browser.newContext({ colorScheme: "dark", viewport: { width: w, height: hgt } });
    await offline(ctx);
    const page = await ctx.newPage();
    try {
      await page.goto(`http://localhost:${PORT}/`, { waitUntil: "networkidle" });
      const click = async (re) => { const l = page.locator("button:not([disabled])", { hasText: re }).first(); if (await l.count()) { await l.click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(400); } };
      await click(/Get Started|Log In/); await click("Head Coach"); await click(/^Sign In$/); await page.waitForTimeout(1500);
      await page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 });
      await page.waitForTimeout(800); await click(/^Live$/); await click(/Open Live Scorer|Start Scoring|Resume Scoring/i); await page.waitForTimeout(1600);
      const basic = async (on) => {
        if (((await page.locator('[data-testid="basic-pad"]').count()) > 0) === on) return;
        await page.locator('[data-testid="pad-menu"]').click({ timeout: 2500 });
        await page.locator('[data-testid="pad-basic-scoring"]').click({ timeout: 2500 });
        await page.keyboard.press("Escape");
        await page.waitForTimeout(400);
      };
      await basic(true);
      for (const k of ["run-1", "run-4", "run-6"]) { await page.locator(`[data-testid="${k}"]`).click({ timeout: 3000 }); await page.waitForTimeout(1900); }
      // The extras in two taps (SCRBRD-100): the kind, then the runs.
      for (const k of ["key-wide", "key-noball"]) {
        await page.locator(`[data-testid="${k}"]`).click({ timeout: 3000 });
        await page.locator('[data-testid="extra-run-0"]').click({ timeout: 3000 });
        await page.waitForTimeout(1900);
      }
      await page.waitForTimeout(600);
      const where = () => page.evaluate(() => {
        scrollTo(0, 0);
        const strip = document.querySelector('[data-testid="pad-strip"]').getBoundingClientRect();
        const bar = document.querySelector('[data-testid="pad-tabs"]').getBoundingClientRect();
        const pad = document.querySelector('[data-testid="one-pad"], [data-testid="basic-pad"]');
        const keys = [...pad.querySelectorAll("button")].filter((k) => !k.closest('[data-testid="pad-strip"]')).map((k) => ({ bottom: k.getBoundingClientRect().bottom, ghost: k.classList.contains("pad-ghost") }));
        return { clear: Math.round(bar.top - strip.bottom), stripBottom: Math.round(strip.bottom), barTop: Math.round(bar.top), scrollY: scrollY,
                 covered: keys.filter((k) => !k.ghost && k.bottom > strip.top).length,
                 fading: keys.filter((k) => k.ghost && k.bottom > strip.top).length,   // the pressed key's copy, gone in 300ms and no key (pad.jsx fade())
                 chips: document.querySelectorAll('[data-testid="board-over"] [data-chip]').length };
      });
      const chase = () => page.evaluate(() => { document.querySelector('[data-testid="board-sub"]').textContent = "Need 45 off 34 · CRR 9.91 · RRR 7.94"; });
      const cases = [["three-phase, Shot", false, null], ["three-phase, Outcome", false, "outcome"], ["Basic Scoring", true, null]];
      for (const [name, isBasic, phase] of cases) {
        for (const innings of ["first innings", "a chase"]) {
          await page.reload({ waitUntil: "networkidle" }); await page.waitForTimeout(1500);
          await basic(isBasic);
          if (phase === "outcome") {
            await page.locator('[data-testid="shot-drive"]').click({ timeout: 3000 });
            await page.locator('[data-testid="area-none"]').click({ timeout: 3000 });
          }
          if (innings === "a chase") await chase();
          const m = await where();
          const at = `${w}×${hgt} ${name}, ${innings}: strip ${m.clear}px above the bar (${m.chips} chips; ${m.covered} key${m.covered === 1 ? "" : "s"} under or below it)`;
          console.log(`  (${at})`);
          if (w === 390) ok(`${at} — at least ${STRIP_CLEAR}, in its place, unscrolled`, m.clear >= STRIP_CLEAR && m.covered === 0 && m.scrollY === 0 && m.chips >= 6, JSON.stringify(m));
          else ok(`${at} — on screen without scrolling`, m.clear >= 0 && m.stripBottom <= hgt && m.scrollY === 0, JSON.stringify(m));
          // An extra's second tap (SCRBRD-100 item 3) asks its runs in the
          // pad's own space: the strip stays where the thumb is, and the
          // runs are on screen above it. The no-ball's is the tallest.
          if (innings === "a chase") {
            // Where the page stands before the extra opens: on a small phone the
            // pad has already brought the Outcome keys clear of the docked strip
            // (pad.jsx useClearOfStrip, interface review 11 Nov 2026), so the
            // page is not at its top; opening the runs must not move it.
            // The walk's own scrollTo(0, 0) above is undone by the pad once the
            // chase's longer line has re-measured it, so let that settle first.
            await page.waitForTimeout(400);
            const y0 = await page.evaluate(() => scrollY);
            const before = await page.evaluate(() => Math.round(document.querySelector('[data-testid="pad-strip"]').getBoundingClientRect().top));
            await page.locator('[data-testid="key-noball"]').click({ timeout: 3000 });
            await page.waitForTimeout(250);
            const open = await page.evaluate(() => {
              const strip = document.querySelector('[data-testid="pad-strip"]').getBoundingClientRect();
              const keys = [...document.querySelectorAll('[data-testid="extra-panel"] button')].map((k) => k.getBoundingClientRect());
              const board = document.querySelector('[data-testid="pad-board"]').getBoundingClientRect();
              return { stripTop: Math.round(strip.top), keys: keys.length, above: keys.every((k) => k.bottom <= strip.top + 1),
                       onScreen: keys.every((k) => k.top >= 0), overBoard: keys.some((k) => k.top < board.bottom), scrollY };
            });
            ok(`${w}×${hgt} ${name}: the no-ball's runs open over the pad's keys, the strip unmoved (${before} → ${open.stripTop}), none over the board`,
               open.keys >= 10 && open.stripTop === before && open.above && open.onScreen && !open.overBoard && open.scrollY === y0, JSON.stringify({ ...open, y0 }));
            await page.locator('[data-testid="extra-cancel"]').click({ timeout: 3000 });
          }
        }
      }
    } catch (e) {
      ok(`the ${w}×${hgt} pad-fit walk threw: ${e.message?.slice(0, 100)}`, false);
    } finally {
      await ctx.close();
    }
  }
}

/**
 * SCRBRD-133 G1: the ground display at its three sizes, through every panel
 * of its rotation (the dwell shortened by its own test hook), measured by the
 * same three ratchets as every other screen: the type floor, contrast on what
 * is actually behind the text, emoji in controls. The daylight pass opens the
 * display's own Daylight setting. Falsified on the display itself first.
 * @param {"floodlit" | "daylight"} theme
 */
async function displayWalk(theme) {
  // At a narrow width (I32) the display is a phone's: the one size, at the walk's own width and a phone's height.
  for (const [w, h, screen] of NARROW ? [[NARROW.width, 640, "display"]] : [[1920, 1080, "display1080"], [1024, 768, "display768"], [390, 844, "display390"]]) {
    const ctx = await browser.newContext({ colorScheme: theme === "daylight" ? "light" : "dark", viewport: { width: w, height: h } });
    await offline(ctx);
    const page = await ctx.newPage();
    try {
      await page.addInitScript("window.__SCRBRD_DISPLAY_DWELL_MS__ = 900;");
      await page.goto(`http://localhost:${PORT}/display/${DISPLAY_ID}${theme === "daylight" ? "?theme=daylight" : ""}`, { waitUntil: "networkidle" });
      await page.waitForSelector('[data-testid="display-panel"] section', { timeout: 8000 }).catch(() => {});
      const drawn = await page.evaluate(() => document.querySelector('[data-testid="display"]')?.getAttribute("data-theme-display"));
      ok(`${theme} ${w}×${h}: the ground display is drawn${theme === "daylight" ? ", in its own Daylight" : ""}`, drawn === theme, String(drawn));
      if (screen === "display1080") {
        await page.evaluate(() => {
          const d = document.createElement("div");
          d.innerHTML = '<p style="font-size:9px">display probe small</p><p style="color:#1a1f1a;font-size:14px">display probe dark</p>';
          document.querySelector('[data-testid="display-panel"]').appendChild(d);
        });
        const probe = await survey(page);
        await page.evaluate(() => document.querySelector('[data-testid="display-panel"]').lastElementChild.remove());
        ok(`${theme}: the display probe — a 9px line is seen`, probe.some((i) => i.text === "display probe small" && i.size < 12));
        ok(`${theme}: ...and near-black on the board's black is seen`, probe.some((i) => i.text === "display probe dark" && i.ratio != null && i.ratio < 4.5));
      }
      const most = { type: 0, contrast: 0, emoji: 0 };
      const panels = new Set();
      for (let i = 0; i < 5; i++) {
        panels.add(await page.evaluate(() => document.querySelector('[data-testid="display"]')?.getAttribute("data-panel")));
        await measure(page, theme, screen);
        if (!NARROW) for (const k of /** @type {const} */ (["type", "contrast", "emoji"])) most[k] = Math.max(most[k], measured[theme][k][screen]);
        await page.waitForTimeout(900);
      }
      if (!NARROW) for (const k of /** @type {const} */ (["type", "contrast", "emoji"])) measured[theme][k][screen] = most[k];
      ok(`${theme} ${w}×${h}: measured over the cycle's three panels (${[...panels].join(", ")})`,
         ["partnership", "overs", "bowling"].every((p) => panels.has(p)), [...panels].join(", "));
    } catch (e) {
      ok(`the ${theme} ${w}×${h} display walk threw: ${/** @type {any} */ (e).message?.slice(0, 100)}`, false);
    } finally {
      await ctx.close();
    }
  }
}

try {
  if (!ONLY) {
  await walk("floodlit");
  await captainWalk("floodlit");
  await cockpitWalk("floodlit");
  await importWalk("floodlit");
  await listingWalk("floodlit", 1280);
  await listingWalk("floodlit", 390);
  await selectionWalk("floodlit", 1280);
  await selectionWalk("floodlit", 390);
  await termsWalk("floodlit", 1366);
  await termsWalk("floodlit", 390);
  await departedWalk("floodlit", 1366);
  await departedWalk("floodlit", 390);
  await signupWalk("floodlit");
  await practiceWalk("floodlit");
  await scorerHomeWalk("floodlit");
  await walk("daylight");
  await captainWalk("daylight");
  await cockpitWalk("daylight");
  await importWalk("daylight");
  await listingWalk("daylight", 1280);
  await listingWalk("daylight", 390);
  await selectionWalk("daylight", 1280);
  await selectionWalk("daylight", 390);
  await termsWalk("daylight", 1366);
  await termsWalk("daylight", 390);
  await departedWalk("daylight", 1366);
  await departedWalk("daylight", 390);
  await signupWalk("daylight");
  await practiceWalk("daylight");
  await scorerHomeWalk("daylight");

  group("The ground display (SCRBRD-133 G1) — three sizes, every panel");
  await displayWalk("floodlit");
  await displayWalk("daylight");

  group("The pad's strip on a phone (§4 rule 1) — no scrolling to reach it");
  await padFit();
  }

  // ── I32: the match-day screens again, at the narrowest phone (320), in both themes ──
  // The staff shell is also asked at 375 and 414, and the display at all three. Every list of narrowAudit is empty.
  if (process.env.A11Y_SHOTS) await (await import("node:fs/promises")).mkdir(process.env.A11Y_SHOTS, { recursive: true });
  if (ONLY && want("padfit")) await padFit();
  if (ONLY && want("selection")) for (const th of /** @type {const} */ (["floodlit", "daylight"])) { await selectionWalk(th, 1280); await selectionWalk(th, 390); }
  if (ONLY && want("listing")) for (const th of /** @type {const} */ (["floodlit", "daylight"])) { await listingWalk(th, 1280); await listingWalk(th, 390); }
  if (ONLY && want("terms")) for (const th of /** @type {const} */ (["floodlit", "daylight"])) { await termsWalk(th, 1366); await termsWalk(th, 390); }
  if (ONLY && want("departed")) for (const th of /** @type {const} */ (["floodlit", "daylight"])) { await departedWalk(th, 1366); await departedWalk(th, 390); }
  for (const width of (process.env.A11Y_WIDTHS ?? "320,375,414").split(",").map(Number)) {
    NARROW = { width };
    for (const th of /** @type {const} */ (["floodlit", "daylight"]).filter((t) => !process.env.A11Y_THEME || t === process.env.A11Y_THEME)) {
      if (want("staff")) await narrowStaffWalk(th);
      if (want("display")) { group(`${th} @${width} — the ground display`); await displayWalk(th); }
      if (width !== 320) continue;
      if (want("scorerhome")) await scorerHomeWalk(th);
      if (want("practice")) await practiceWalk(th);
      if (want("cockpit")) await cockpitWalk(th);
      if (want("captain")) await captainWalk(th);
    }
    if (width === 320 && want("motion")) await motionWalk();
  }
  NARROW = null;

  if (!ONLY) {
  group("The type floor (§3.2) — a ratchet");
  for (const th of ["floodlit", "daylight"]) {
    for (const [screen, ceiling] of Object.entries(TYPE_FLOOR_CEILING)) {
      const n = measured[th].type[screen];
      ok(`${th} ${screen}: ${n} rendered text under 12px (ceiling ${ceiling})`, n != null && n <= ceiling);
    }
  }
  const lower = Object.entries(TYPE_FLOOR_CEILING).filter(([s, c]) => measured.floodlit.type[s] != null && measured.floodlit.type[s] < c);
  if (lower.length) console.log(`  (lower the ceiling: ${lower.map(([s]) => `${s} ${measured.floodlit.type[s]}`).join(", ")})`);

  group("The tap floor on the pad (§3.5) — a ratchet");
  for (const th of ["floodlit", "daylight"]) {
    for (const [screen, ceiling] of Object.entries(TAP_FLOOR_CEILING)) {
      const n = measured[th].tap[screen];
      ok(`${th} ${screen}: ${n} tapped under 44px (ceiling ${ceiling})`, n != null && n <= ceiling);
    }
  }

  group(`The type inside a field (${TOKENS.floor.control}px, so a phone does not zoom) — per screen, none allowed`);
  for (const th of ["floodlit", "daylight"]) {
    for (const [screen, n] of Object.entries(measured[th].field)) {
      ok(`${th} ${screen}: ${n} fields under ${TOKENS.floor.control}px (ceiling ${CONTROL_TYPE_CEILING})`, n <= CONTROL_TYPE_CEILING);
    }
  }

  group("One filled button per screen and per dialog (slice 16b) — a ratchet");
  for (const th of ["floodlit", "daylight"]) {
    for (const [screen, n] of Object.entries(measured[th].filled)) {
      const ceiling = FILLED_CEILING[screen] ?? FILLED_DEFAULT;
      ok(`${th} ${screen}: ${n} filled buttons (ceiling ${ceiling})`, n <= ceiling);
    }
  }

  group("No date in its machine form (slice 16b) — per screen, none allowed");
  for (const th of ["floodlit", "daylight"]) {
    for (const [screen, n] of Object.entries(measured[th].iso)) {
      ok(`${th} ${screen}: ${n} ISO dates drawn (ceiling ${ISO_EXEMPT[screen] ?? ISO_CEILING})`, n <= (ISO_EXEMPT[screen] ?? ISO_CEILING));
    }
  }

  group("Emoji in controls and labels (§3.4) — a ratchet");
  for (const th of ["floodlit", "daylight"]) {
    for (const [screen, ceiling] of Object.entries(EMOJI_CEILING)) {
      const n = measured[th].emoji[screen];
      ok(`${th} ${screen}: ${n} emoji in controls and labels (ceiling ${ceiling})`, n != null && n <= ceiling);
    }
  }
  const fewer = Object.entries(EMOJI_CEILING).filter(([s, c]) => measured.floodlit.emoji[s] != null && measured.floodlit.emoji[s] < c);
  if (fewer.length) console.log(`  (lower the ceiling: ${fewer.map(([s]) => `${s} ${measured.floodlit.emoji[s]}`).join(", ")})`);

  group("Rendered contrast, per theme — a ratchet");
  for (const th of ["floodlit", "daylight"]) {
    for (const [screen, ceiling] of Object.entries(CONTRAST_CEILING[th])) {
      const n = measured[th].contrast[screen];
      ok(`${th} ${screen}: ${n} text below AA on what is behind it (ceiling ${ceiling})`, n != null && n <= ceiling);
    }
  }
  }
} finally {
  await browser.close();
  server.close();
  signupServer.close();
}

console.log(`\n${"─".repeat(52)}\nACCESSIBILITY SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
