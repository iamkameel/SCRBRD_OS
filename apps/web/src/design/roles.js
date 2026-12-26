import { SUBJECT_SCOPED_ROLES, roleGrants } from "@scrbrd/policy/roles";
import { themeName } from "./tokens.js";

/* ═══════════════════════════════════════════════════════
   ROLE IDENTITY
   ═══════════════════════════════════════════════════════

   ONE VOCABULARY. This file used to name seventeen roles the authorization
   model had never heard of — superadmin, headmaster, sportsmaster, headcoach —
   while fourteen roles that DO carry permissions had no visual identity at
   all. Signing in as a director of sport produced ROLES[undefined] and an
   empty shell: no navigation, no colour, no name.

   The policy's roles are the vocabulary now, because they are the ones that
   decide anything. The old names do not live on even as aliases (SCRBRD-027):
   every sign-in and onboarding entry point speaks a real policy role name
   directly, so there is nothing left to translate.

   COLOUR CARRIES MEANING, IN TWO DIMENSIONS.
   Family says which domain of access a role sits in; position within the
   family says how senior it is. Both are legible at a glance, which is the
   whole justification for giving roles colours at all — the audit's §4.2
   calls role colour a permission-context signal, and a signal that repeats
   itself is not one.

   The audit found six colliding pairs across seventeen roles, every collision
   between an original role and one added in a merge: the new ones were given
   recycled colours. Super Admin and Headmaster were identical while having
   materially different access to clinical records. Driver and Finance Admin
   were identical. The signal was ambiguous exactly where the access
   differences were largest.

   HOW THESE VALUES WERE CHOSEN — all of it checked, none of it eyeballed:
     - every colour clears WCAG AA (4.5:1) against all five surfaces, because
       role colour is used as TEXT; the weakest is 5.1:1
     - all twenty-two are distinct: minimum ΔE76 of 10.4 across all 231 pairs
     - siblings share a hue and differ in lightness, so Coach and Assistant
       Coach look related — which they are — without looking the same
     - the off-palette #22d3ee is gone; so is every recycled value

   apps/web/test/design.test.mjs re-derives all of this on every run. A new
   role with a borrowed colour, or one that fails contrast, fails the build.

   TWO VALUES PER ROLE (2.1). The colours below were chosen for contrast
   UNDER LIGHTS — every one is a light tint that reads on near-black and
   would all but vanish on the Daylight whitewash (Coach's green is 2.86:1 on
   white, 2.28:1 on a hover row). ROLE_DAYLIGHT, after the table, is each role's daylight value:
   the same family hue, deepened until it reads on the DARKEST daylight
   surface, with siblings still stepping in lightness. `color` is a getter
   that answers for the theme in force, so every screen that reads
   ROLES[r].color is right in both without knowing there are two.
*/

// `icon` is a NAME from ui/icons.jsx (a Lucide icon or one of the cricket
// glyphs), drawn by <Icon name={…}/> — never an emoji (DESIGN_DIRECTION §3.4;
// apps/web/test/icons.test.mjs checks every one resolves). Siblings may share
// one: Assistant Coach and Sponsorship both shake hands.
const ROLE_IDENTITY = {
  // platform — operating the platform itself
  // The owner's key sits first and reads gold, because it is not a job at a
  // school and should not look like one. Gold is 21.6 dE from its nearest
  // neighbour (Match Official) and 8.83:1 on the darkest surface, so it clears
  // both bars the suite holds with room to spare — checked, not chosen by eye.
  superadmin:             { label:"Super Admin", icon:"key-round", color:"#f5c518", family:"platform" },  // 8.83:1
  platformadmin:          { label:"Platform Admin", icon:"zap", color:"#c5adfa", family:"platform" },  // 7.66:1
  // governance — running an institution
  principal:              { label:"Principal", icon:"graduation-cap", color:"#8a8cf4", family:"governance" },  // 5.1:1
  directorofsport:        { label:"Director of Sport", icon:"medal", color:"#a1a3f7", family:"governance" },  // 6.5:1
  schooladmin:            { label:"School Admin", icon:"school", color:"#b9baf9", family:"governance" },  // 8.18:1
  sportsadmin:            { label:"Sports Admin", icon:"clipboard-list", color:"#d0d1fb", family:"governance" },  // 10.13:1
  // coaching — coaching a side
  coach:                  { label:"Coach", icon:"target", color:"#0fae79", family:"coaching" },  // 5.25:1
  assistantcoach:         { label:"Assistant Coach", icon:"handshake", color:"#11ca8d", family:"coaching" },  // 7.04:1
  teammanager:            { label:"Team Manager", icon:"megaphone", color:"#14eba4", family:"coaching" },  // 9.6:1
  // playing — playing, or belonging to someone who does
  // A pupil holds `player` for the things about the team and `selfaccess`
  // for his own record; the two together are the pupil. `also` says so, so
  // the persona's menu (and the demo's) carries his own screens without the
  // team role having to hold a capability across the side.
  player:                 { label:"Player", icon:"bat", color:"#08a3e8", family:"playing", also:["selfaccess"] },  // 5.29:1
  guardian:               { label:"Parent / Guardian", icon:"users-round", color:"#3fbff8", family:"playing" },  // 7.15:1
  spectator:              { label:"Spectator", icon:"eye", color:"#8ed9fb", family:"playing" },  // 9.62:1
  // Not a job — it is the pupil's own file. A `selfaccess` assignment names one
  // person in assignment_subject and carries the capabilities that read their
  // medical, PII and development records, scoped to that one player row. It
  // rarely appears in a role switcher, but the model has 23 roles and every one
  // of them needs an identity or the shell renders a blank for it.
  selfaccess:             { label:"My Record", icon:"id-card", color:"#f472b6", family:"playing" },  // 6.00:1
  // A temporary, single-player grant from another coach — not a job anyone
  // holds, but a role in the model, and every role in the model needs an
  // identity or the shell renders a blank for it. Deliberately the greyest
  // colour in the palette: it is borrowed access, and it should not look like
  // a position at the school.
  enquiry:                { label:"Enquiry Access", icon:"key", color:"#a1a1aa", family:"admin" },  // 6.20:1
  // match — officiating and recording a match
  scorer:                 { label:"Scorer", icon:"scorebook", color:"#d88b09", family:"match" },  // 5.44:1
  official:               { label:"Match Official", icon:"compass", color:"#f8b94f", family:"match" },  // 8.6:1
  // analysis — reading the game
  analyst:                { label:"Performance Analyst", icon:"trending-up", color:"#f9761a", family:"analysis" },  // 5.45:1
  scout:                  { label:"Scout", icon:"search", color:"#fcb483", family:"analysis" },  // 8.56:1
  // clinical — clinical care
  medical:                { label:"Medical Staff", icon:"stethoscope", color:"#f99fae", family:"clinical" },  // 7.57:1
  // The strength-and-conditioning coach (SCRBRD-110, db/60): clinical's
  // family, a coral beside the physio's pink — 16.0 dE from it and 6.20:1 on
  // the darkest surface, computed against the table, not chosen by eye.
  fitness:                { label:"Strength & Conditioning", icon:"dumbbell", color:"#de998d", family:"clinical" },  // 6.20:1
  // operations — getting people and grounds ready
  transportcoordinator:   { label:"Transport Coordinator", icon:"map", color:"#13aa9a", family:"operations" },  // 5.17:1
  driver:                 { label:"Driver", icon:"bus", color:"#16cab7", family:"operations" },  // 7.26:1
  facilities:             { label:"Groundskeeper", icon:"sprout", color:"#22e7d1", family:"operations" },  // 9.58:1
  // commercial — money
  finance:                { label:"Finance Admin", icon:"banknote", color:"#83cb16", family:"commercial" },  // 7.51:1
  // SCRBRD-030 split the old `finance` bundle: this is the commercial half,
  // sponsorship.finance.read included, kept out of the school office's own
  // grantable list the same way finance itself is. Same family as finance —
  // both are "money" — a different hue so the two are never mistaken for one
  // another: 11.55 dE from its nearest neighbour (Super Admin's gold) and
  // 6.69:1 on the darkest surface, checked, not chosen by eye.
  sponsorship:            { label:"Sponsorship", icon:"handshake", color:"#d1ae00", family:"commercial" },  // 6.69:1
  // media — telling people about it
  media:                  { label:"Media", icon:"newspaper", color:"#f59ec9", family:"media" },  // 7.58:1
  // competition — running a competition
  competitionadmin:       { label:"Competition Admin", icon:"trophy", color:"#07c8e9", family:"competition" },  // 7.46:1
  // A union's named selectors and its schools cricket manager (db/124): the
  // competition family, a lightness step above the organiser's cyan — 12.0 dE
  // from it, 22.3 from the next nearest, 9.25:1 on the darkest surface,
  // computed against the table, not chosen by eye.
  unionselector:          { label:"Union Selector", icon:"clipboard-list", color:"#00e4fc", family:"competition" },  // 9.25:1
  // safeguarding — the Designated Safeguarding Officer (CSA p15–17; db/57).
  // A family of its own: the DSO is nobody's boss, colleague or coach, and
  // the colour should not borrow governance's. Violet-magenta, 29.0 dE from
  // its nearest neighbour and 5.93:1 on the darkest surface — computed
  // against the table, not chosen by eye.
  dso:                    { label:"Safeguarding Officer", icon:"hand-heart", color:"#e77ef1", family:"safeguarding" },  // 5.93:1
};

/**
 * Each role's colour in DAYLIGHT. Same checks as the table above, against the
 * daylight surfaces (the ratio is on the darkest of them, #e3e7dd): every one
 * clears 4.5:1, and the closest pair is 8.9 dE apart (Assistant Coach and
 * Team Manager, siblings in one family). Designed in CIELAB lightness /
 * chroma / hue — one hue per family, siblings a lightness step apart — then
 * darkened in L* only where a value fell short of 4.55:1.
 */
const ROLE_DAYLIGHT = {
  superadmin:           "#6d5800",  // 5.50:1
  platformadmin:        "#763f81",  // 5.98:1
  principal:            "#38308a",  // 8.55:1
  directorofsport:      "#48418d",  // 6.93:1
  schooladmin:          "#575290",  // 5.55:1
  sportsadmin:          "#63618f",  // 4.60:1
  coach:                "#00491d",  // 8.49:1
  assistantcoach:       "#005e2c",  // 6.35:1
  teammanager:          "#007340",  // 4.75:1
  player:               "#004785",  // 7.47:1
  guardian:             "#005b8c",  // 5.82:1
  spectator:            "#006e92",  // 4.59:1
  selfaccess:           "#92175e",  // 6.68:1
  enquiry:              "#4b4e52",  // 6.67:1
  scorer:               "#743900",  // 7.19:1
  official:             "#905a16",  // 4.57:1
  analyst:              "#9c3407",  // 5.76:1
  scout:                "#98552e",  // 4.56:1
  medical:              "#992d3f",  // 5.98:1
  fitness:              "#a51b2a",  // 6.00:1, 16.0 dE from medical
  transportcoordinator: "#004844",  // 8.33:1
  driver:               "#005d56",  // 6.20:1
  facilities:           "#00736a",  // 4.57:1
  finance:              "#34650b",  // 5.56:1
  sponsorship:          "#464a00",  // 7.47:1
  media:                "#8e3e7c",  // 5.35:1
  competitionadmin:     "#00626d",  // 5.64:1
  unionselector:        "#004858",  // 8.10:1, 12.1 dE from competitionadmin
  dso:                  "#7a0891",  // 7.37:1, 29.3 dE from its nearest
};

// `color` answers for the theme in force. A getter, so a screen that read the
// colour an hour ago under lights reads the daylight one on its next render.
const colourFor = (r, floodlit) => ({
  enumerable: true, configurable: true,
  get: () => (themeName() === "daylight" ? ROLE_DAYLIGHT[r] ?? floodlit : floodlit),
});
for (const [r, id] of Object.entries(ROLE_IDENTITY)) Object.defineProperty(id, "color", colourFor(r, id.color));

/* ── Navigation, derived from capabilities ──────────────────────────
   The nav used to be a hand-written list per role, which is a second place
   for authority to live and a second place for it to drift: a role could gain
   a capability and never gain the menu entry, or keep an entry long after the
   capability went. Both happened.

   A destination is offered when the role holds the capability that governs
   what is on it. This is presentation only — every view behind these entries
   re-authorises server-side against the person's assignments, so a wrong
   answer here shows the wrong menu, never the wrong data.

   `null` means "everyone": your own dashboard, your own alerts, your own
   settings, and the rulebook, which is reference material.
*/
const NAV_CAPABILITY = {
  dashboard:     null,
  news:          "news.read",
  matches:       "fixture.read",
  competitions:  "competition.read",
  leagues:       "competition.read",
  squad:         "team.read",
  profiles:      "player.profile.read",
  analytics:     "analytics.read",
  skills:        "player.development.read",
  training:      "player.development.read",
  injuries:      "medical.status.read",
  logistics:     "transport.read",
  calendar:      "fixture.read",
  fields:        "facility.read",
  // The read side of match_duties' own union — each sub-select carries its
  // own capability regardless of this entry, so a role sees no more here
  // than it would opening one fixture's duty roster at a time.
  readiness:     "fixture.read",
  // The same capability the appointments themselves are read under. Nav mirrors
  // the API; the API is the security — a destination that appears for somebody
  // who may not read a fixture would show them an empty screen, not a leak,
  // but it would still be the browser making a claim about authority.
  officials:     "fixture.read",
  staff:         "user.read",
  // The read capability the sponsors themselves are read under, not the manage
  // one: a director of sport who may see which boards are committed but may
  // not sign a brand still needs the destination. What they can DO once there
  // is decided by the same capability twice — once for the button, once, and
  // authoritatively, by the INSERT policy.
  sponsors:      "sponsorship.read",
  notifications: null,
  // Everyone: raising a safeguarding concern is not a capability (db/57's
  // safeguarding_concern_raise() needs a session and nothing else — CSA p18,
  // p53), so the destination is everyone's. What a DSO sees there beside the
  // form is the server's answer to safeguarding.concern.read, not this map's.
  safeguarding:  null,
  settings:      null,
  management:    "user.role.assign",
  // The modules screen. Gated by the capability that can HIDE a module rather
  // than the one that can grant one, because that is the wider of the two — a
  // platform administrator holds both. Not itself a switchable module: a
  // destination you can turn off and then cannot reach to turn back on is a
  // destination nobody can recover.
  modules:       "school.feature.manage",
  rulebook:      null,
  // The platform's home (PLATFORM_CONTROLS §7, slice 5): health, live support
  // sessions, schools, features, requests, the DLS table and what is built, in
  // one screen, for the two platform roles. The pitch deck sits under it.
  platform:      "platform.tenant.manage",
  pitchdeck:     "platform.tenant.manage",
  // ── Settings, taken apart (EXPERIENCE_PASS §1.6, Slice 6). Each was a tab of
  // the one Settings screen; each is now a section of the home it belongs to,
  // and Settings is the person's own. A tab drawn for everybody (Record, What's
  // built) takes the gate of the home it moved to: the move only ever narrows
  // who is offered it, and every read inside is the server's, as it was.
  // The school's record: its figures, the names-off and listing switches, the
  // lift policy and purge, who read what. The office's (user.read), and anyone
  // who acts on a panel in it (NAV_ALSO below), so nobody loses a switch; the
  // lift purge's holders find it on Logistics, Transport as well.
  record:        "user.read",
  // The platform's own (the Platform home): schools asking to be added (db/158),
  // an hour's support access at one school, the rain rule's table, and what is
  // built. Each under the capability its panel was drawn for; "What's built"
  // was everybody's tab and is the platform's now, beside the pitch deck.
  requests:      "platform.tenant.manage",
  support:       "platform.support.impersonate",
  dls:           "platform.reference.manage",
  roadmap:       "platform.tenant.manage",
  // A union selector's list of the boys whose families named his union
  // (UNION_SELECTOR_FIND S3, db/125). The passport's own capability: the
  // role holds nothing else of a boy, and the definers decide every row.
  selection:     "passport.union.read",
  // ── The two persona apps (redesign step 4, docs/design/STEP4_parent_pupil.md
  // §2.0). Each is still checked against a capability its role holds, so a
  // persona's bar can only ever be NARROWER than this map. Which persona a
  // person gets is PERSONA_NAV below; none of these is offered to staff on
  // capability alone.
  // The parent's: Home (one child), Matches, Notices, Family.
  children:      "player.profile.read",
  fixtures:      "fixture.read",
  notices:       "news.read",
  family:        "player.profile.read",
  // The pupil's: Home, Matches, Passport, Me. "Me" is his own file, which
  // only `selfaccess` reaches: a `player` alone holds no player.pii.read.
  myhome:        "fixture.read",
  mymatches:     "fixture.read",
  passport:      "player.performance.read",
  me:            "player.pii.read",
};

/* ── Grouping ───────────────────────────────────────────────────────
   Twenty-two destinations in one column is a list to be read, not a menu to
   be scanned. Each belongs to one group, and the groups are ordered by how
   often the person at the ground needs them: the fixture first, the people
   in it, their development, what it takes to get them there, then the
   administration, then the person's own screens last.

   This is the ONLY ordered structure. NAV_ORDER is derived from it, so a
   destination cannot be in the capability map and missing from the menu, or
   drawn twice: the design test checks both directions. Grouping is
   presentation — a group with nothing in it for this role is not drawn, and
   nothing here adds a destination the capability map withheld.
*/
const NAV_GROUPS = [
  // `leagues` is still a destination here (its own capability, module and view),
  // but the menu draws it inside the Competitions home, not as a second entry
  // (design/homes.js, lib/homeNav.js).
  { key:"play",    label:"Play",       items:["dashboard","news","matches","calendar","competitions","leagues","officials"] },
  { key:"people",  label:"People",     items:["squad","profiles","selection","injuries"] },
  { key:"develop", label:"Develop",    items:["analytics","skills","training"] },
  { key:"operate", label:"Operate",    items:["logistics","fields","sponsors","readiness"] },
  // The School home (staff, with Access, Record, Modules and Sponsors) and the
  // Platform home (platform, with the pitch deck under it), after Logistics:
  // the office's work after the match day's (EXPERIENCE_PASS §1.7).
  { key:"admin",   label:"Administer", items:["staff","management","record","modules","platform","pitchdeck","requests","support","dls","roadmap"] },
  // The persona apps' destinations (step 4). Drawn as the one section of a
  // persona's own rail, and — the family's Home and Family only — as a
  // section of the staff menu of somebody who is also a parent.
  { key:"family",  label:"Family",     items:["children","fixtures","notices","family"] },
  { key:"pupil",   label:"Yours",      items:["myhome","mymatches","passport","me"] },
  { key:"you",     label:"You",        items:["notifications","safeguarding","settings","rulebook"] },
];

/** destination → group key */
const NAV_GROUP = Object.fromEntries(NAV_GROUPS.flatMap((g) => g.items.map((k) => [k, g.key])));

/** The order destinations appear in: group by group, dashboard first. */
const NAV_ORDER = NAV_GROUPS.flatMap((g) => g.items);

/**
 * A role's (already-narrowed) destinations, arranged for drawing:
 * `[{ key, label, items }]` in group order, empty groups left out. The order
 * within a group is the group's, not the caller's, so two shells that pass
 * the same keys draw the same menu.
 */
const groupNav = (keys) =>
  NAV_GROUPS.map((g) => ({ key: g.key, label: g.label, items: g.items.filter((k) => keys.includes(k)) }))
            .filter((g) => g.items.length > 0);

/* ── The persona menus (G12, step 4 §2.0) ───────────────────────────
   A parent and a pupil are not a staff application with the staff parts
   removed. Each gets a fixed bar of four, drawn here and still checked
   against capabilities (a destination whose read the roles cannot make is
   left out), so a persona's menu is only ever narrower than the capability
   map, never wider. Four items and no "More": the bell, raising a concern
   and the person's name, with Settings and signing out under it, sit in the
   one header at the top (§2.0; DESIGN_DIRECTION §2.1).

   A persona is decided by the SET of roles a person holds, never by one
   badge: only somebody who is a guardian and nothing else is the family
   persona, and only somebody who is a player with his own record and
   nothing else is the pupil. A coach who is also a parent keeps the staff
   menu and gains the family's Home and Family beside it (`alongside`); a
   `player` with no `selfaccess` is not the pupil persona (he has no file).

   Presentation only, like everything in this file: each screen's reads are
   re-authorised server-side, and a wrong answer here draws the wrong menu,
   never the wrong data.

   `keeps` (EXPERIENCE_PASS Q2, decided 13 Nov): a role held BESIDE the
   persona's own that leaves the persona's app as it is. A pupil or a parent
   who is also appointed to score keeps the four-item bar; scoring is a block
   on his Home ("Appointed to score") and on the appointed match, never a
   fifth item. What he may read as a scorer is unchanged and the server's. */
const PERSONA_KEEPS = Object.freeze(["scorer"]);
const PERSONA_NAV = {
  family: { roles:["guardian"], needs:["guardian"], keeps:PERSONA_KEEPS,
            bar:["children","fixtures","notices","family"], alongside:["children","family"] },
  pupil:  { roles:["player","selfaccess"], needs:["player","selfaccess"], keeps:PERSONA_KEEPS,
            bar:["myhome","mymatches","passport","me"], alongside:[] },
};
/** Destinations that belong to a persona's app and never to a staff menu on capability alone. */
const PERSONA_ONLY = new Set(Object.values(PERSONA_NAV).flatMap((p) => p.bar));
/** Screens a persona reaches from its header rather than its bar (§2.0): under its name, and its concern button. */
const PERSONA_ASIDE = ["settings", "safeguarding"];

/** "family", "pupil", or null for everybody else — from the SET of roles held. */
const personaFor = (roles) => {
  const held = [...new Set(roles ?? [])];
  if (!held.length) return null;
  const hit = Object.entries(PERSONA_NAV).find(([, p]) =>
    held.every((r) => p.roles.includes(r) || p.keeps.includes(r)) && p.needs.every((r) => held.includes(r)));
  return hit ? hit[0] : null;
};

/**
 * A second capability that also opens a destination. Training is the
 * development reader's (its plans and the boy's record beside them) and the
 * session runner's: the team manager runs the session, its plan and its
 * register (team.training.run, GA-I26a AH-D8), and reads no development.
 */
const NAV_ALSO = {
  training: "team.training.run",
  // The school's record (Slice 6): the panels it carries are each drawn under
  // their own capability; whoever holds one is offered the section, so the
  // move out of Settings takes no switch from anybody. The lift purge
  // (transport.lift.oversee) is on Logistics, Transport too (review SF4), which
  // every holder of it reaches, so the transport coordinator keeps §1.8's menu.
  record: Object.freeze(["broadcast.publish", "transport.lift.policy", "audit.read"]),
};
/** The capabilities NAV_ALSO adds for destination `k` (none, one or several). @param {string} k @returns {string[]} */
const navAlso = (k) => (Object.hasOwn(NAV_ALSO, k) ? [NAV_ALSO[k]].flat() : []);

/**
 * A destination drawn only for a role that can ACT on what it lists, beside
 * reading it (EXPERIENCE_PASS Q17, decided 13 Nov). "To resolve" is read under
 * fixture.read, which a spectator, an official and a scorer hold, and none of
 * them owns a row on it. It is drawn for a role that holds fixture.read AND
 * one of the capabilities a row is acted on with, and that is no guardian's,
 * pupil's or enquirer's (they are scoped to one child): the queue's own
 * reader rule (lib/queue.js isQueueReader), said per role —
 *   team.select, player.workload.read   the cockpit's entry: a side's rows
 *   clearance.read, user.role.assign, user.invite, guardian.link.manage,
 *   transport.lift.oversee              the office's rows (OFFICE_CAPS)
 *   result.confirm                      results to confirm (OFFICIAL_RESULT)
 *   scoring.amend.approve               corrections waiting (O7)
 *   recognition.match.award             Player of the Match to decide (R7)
 * ONLY EVER NARROWS: it is asked after the capability above, and a role this
 * removes the entry from keeps every read it had (apps/web/test/design.test.mjs
 * holds it to the queue's rule for every role).
 */
const NAV_ACTS = Object.freeze({
  readiness: Object.freeze(["team.select", "player.workload.read", "clearance.read", "user.role.assign", "user.invite",
    "guardian.link.manage", "transport.lift.oversee", "result.confirm", "scoring.amend.approve", "recognition.match.award"]),
});

/**
 * A parent's reads of her own child open no staff destination (Kameel, 24 Dec
 * 2026: a parent sees what her child sees; db/207). `guardian` holds
 * player.development.read for the boys her links name, and Skills and Training
 * are a side's screens: a team manager who is also a parent keeps the menu his
 * own role gives him. Only ever narrows.
 */
const NAV_NOT_AS_PARENT = Object.freeze(["skills", "training"]);

/**
 * A destination that needs a second read before it can hold anything. Team is
 * a side's boys: an umpire, a scout, a league's organiser and the transport
 * coordinator read that the side exists (team.read, which a fixture needs) and
 * none of the boys in it, so the tab was empty for them for ever. Only ever
 * narrows, and by role: whoever also holds a role it serves keeps it.
 */
const NAV_NEEDS = Object.freeze({ squad: "player.profile.read" });

/** Does this role open destination `k`: its capability, or the one NAV_ALSO adds; and, where NAV_ACTS names some, one it acts with. */
const navGrants = (role, k) => {
  if (role === "guardian" && NAV_NOT_AS_PARENT.includes(k)) return false;
  const cap = NAV_CAPABILITY[k];
  const reads = cap === null || roleGrants(role, cap) || navAlso(k).some((c) => roleGrants(role, c));
  if (reads && Object.hasOwn(NAV_NEEDS, k) && !roleGrants(role, NAV_NEEDS[k])) return false;
  if (!reads || !Object.hasOwn(NAV_ACTS, k)) return reads;
  return !SUBJECT_SCOPED_ROLES.includes(role) && NAV_ACTS[k].some((c) => roleGrants(role, c));
};

/** The destinations a SET of roles reaches: what any of them holds. */
const navForRoles = (roles) => {
  const held = [...new Set(roles)];
  const holds = (k) => NAV_CAPABILITY[k] === null || held.some((r) => navGrants(r, k));
  const persona = personaFor(held);
  if (persona) return PERSONA_NAV[persona].bar.filter(holds);
  const beside = new Set(Object.values(PERSONA_NAV)
    .filter((p) => p.needs.every((r) => held.includes(r)))
    .flatMap((p) => p.alongside));
  return NAV_ORDER.filter((k) => (!PERSONA_ONLY.has(k) || beside.has(k)) && holds(k));
};

/** A persona's destinations: its role, plus the roles it always comes with. */
const navFor = (role) => navForRoles([role, ...(ROLE_IDENTITY[role]?.also ?? [])]);

/* ── Legacy names — retired (SCRBRD-027) ─────────────────────────────
   The demonstration accounts, the seeded fixtures and the onboarding persona
   picker used to speak an old vocabulary (superadmin-as-alias, headmaster,
   sportsmaster, parent, assistant…) that this file mapped onto the policy's
   own role names via rbac/legacy-roles.js's LEGACY_ROLE_NAMES.

   That vocabulary is gone from every entry point that can set the SIGNED-IN
   role — LoginPage's accounts (and, until its retirement, OnboardingFlow) and
   ManagementView's role picker all speak policy role names directly now
   (apps/web/test/design.test.mjs asserts this for the first two). With
   nothing left to translate, `canonicalRole` is identity on every policy
   role and ROLES carries exactly ROLE_IDENTITY's keys — no wider lookup
   table for a menu to accidentally iterate and duplicate.
*/

/** Identity on the policy vocabulary — kept as a function because every call
 *  site names it, not what it does; AppHeader and SettingsView both compare a
 *  role against `canonicalRole(other)` rather than the role itself. */
const canonicalRole = (r) => r;

/** The shape the shell reads: label, icon, colour and nav, per policy role. */
// Descriptors, not a spread: `{ ...id }` would copy the colour getter's
// VALUE at import time, and every role would keep the theme it loaded in.
const ROLES = Object.fromEntries(
  Object.entries(ROLE_IDENTITY).map(([r, id]) => [r, Object.defineProperties({ nav: navFor(r) }, Object.getOwnPropertyDescriptors(id))]),
);

/** Roles grouped by access domain — for a legend, or a role picker. */
const ROLE_FAMILIES = Object.entries(ROLE_IDENTITY).reduce((acc, [r, id]) => {
  (acc[id.family] ??= []).push(r);
  return acc;
}, {});

const NAV_META = {
  // The homes keep the keys of the destinations they grew from (EXPERIENCE_PASS
  // §1.2, Q4): Dashboard is Today, Match Centre is Matches, Squad is Team.
  dashboard:    { icon:"layout-dashboard", label:"Today"        },
  matches:      { icon:"stumps", label:"Matches"      },
  competitions: { icon:"trophy", label:"Competitions" },
  leagues:      { icon:"clipboard-list", label:"Leagues"      },
  squad:        { icon:"users", label:"Team"         },
  profiles:     { icon:"user", label:"Profiles"     },
  analytics:    { icon:"chart-column", label:"Analytics"    },
  skills:       { icon:"target", label:"Skills"       },
  training:     { icon:"dumbbell", label:"Training"     },
  injuries:     { icon:"bandage", label:"Injuries"     },
  logistics:    { icon:"bus", label:"Logistics"    },
  calendar:     { icon:"calendar", label:"Calendar"     },
  fields:       { icon:"ground", label:"Fields"       },
  readiness:    { icon:"shield-check", label:"To resolve"   },
  officials:    { icon:"hand", label:"Officials"    },
  // The School home keeps Staff's key; its first section is People.
  staff:        { icon:"school", label:"People"       },
  sponsors:     { icon:"handshake", label:"Sponsors"     },
  news:         { icon:"newspaper", label:"Newsfeed"     },
  // The bell's word is "Notices" for everyone (Kameel, slice 12 call 3, 26 Nov; done in slice 17): the staff's
  // and the pupil's one Notices screen, and the parent's own, are named alike.
  notifications:{ icon:"bell", label:"Notices"      },
  safeguarding: { icon:"hand-heart", label:"Safeguarding" },
  settings:     { icon:"settings", label:"Settings"     },
  management:   { icon:"user-cog", label:"Management"   },
  modules:      { icon:"sliders-horizontal", label:"Modules"      },
  rulebook:     { icon:"book-open", label:"Rulebook"     },
  platform:     { icon:"radio-tower", label:"Platform"     },
  pitchdeck:    { icon:"presentation", label:"Pitch deck"   },
  record:       { icon:"landmark", label:"Record"       },
  requests:     { icon:"school", label:"School requests" },
  support:      { icon:"life-buoy", label:"Support access" },
  dls:          { icon:"clipboard-list", label:"DLS table" },
  roadmap:      { icon:"map", label:"What's built" },
  selection:    { icon:"clipboard-list", label:"Selection"    },
  // The persona apps (step 4 §2.0, Q11): the same four words at a school and
  // a club; the nouns inside the screens come from lib/words.js (G15).
  children:     { icon:"house", label:"Home"         },
  fixtures:     { icon:"stumps", label:"Matches"      },
  notices:      { icon:"bell", label:"Notices"      },
  family:       { icon:"users-round", label:"Family"       },
  myhome:       { icon:"house", label:"Home"         },
  mymatches:    { icon:"stumps", label:"Matches"      },
  passport:     { icon:"award", label:"Passport"     },
  me:           { icon:"id-card", label:"Me"           },
};

export { NAV_NOT_AS_PARENT, NAV_META, NAV_GROUPS, NAV_GROUP, NAV_ORDER, PERSONA_ASIDE, PERSONA_KEEPS, PERSONA_NAV, PERSONA_ONLY, ROLES, ROLE_DAYLIGHT, ROLE_IDENTITY, ROLE_FAMILIES, NAV_ACTS, NAV_ALSO, NAV_CAPABILITY, canonicalRole, groupNav, navFor, navForRoles, navGrants, personaFor };
