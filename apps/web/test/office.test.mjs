/**
 * EXPERIENCE_PASS Slice 6, "The office": Settings taken apart (§1.6), the
 * School and Platform homes' parts, the set-up list (§2.7) and "A parent is
 * waiting" landing on her request, and the Safeguarding Officer's route (Q7).
 *
 * The homes' gates are proved role by role in homes.test.mjs; this holds the
 * parts themselves: a person's own Settings carries nobody else's accounts, a
 * moved part keeps its own gate inside it, and the set-up list reads nothing.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/office.test.mjs
 */
import { readFileSync } from "node:fs";
import { roleGrants } from "@scrbrd/policy/roles";
import { NAV_ALSO, NAV_CAPABILITY, ROLES, navForRoles } from "../src/design/roles.js";
import { HOMES, homeParts } from "../src/design/homes.js";
import { forgetSetup, learnSetup, setupKey, setupLearned } from "../src/lib/setupLearned.js";
import { setupLines } from "../src/lib/setupList.js";
import { fixFor } from "../src/lib/fixNote.js";
import { onlyUmpires } from "../src/lib/held.js";
import { doorsFor } from "../src/views/queueDoors.js";
import { officeTiles, tileSchools } from "../src/lib/officeTiles.js";
import { officeReader, officeRows, resultRows } from "../src/lib/queue.js";
import { termsGroups } from "../src/lib/termsMissing.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const src = (f) => readFileSync(new URL(f, import.meta.url), "utf8");

group("Settings, taken apart (§1.6): a person's own Settings is theirs");
{
  const settings = src("../src/views/SettingsView.jsx");
  const own = settings.slice(settings.indexOf("function OwnSettings("), settings.indexOf("/** Settings' Roles"));
  ok("own Settings offers Me, and a Passport only for a reader with his own record and no pupil's Me to hold it (slice 24d)",
     /\{ id: "me"/.test(settings) && /id: "passport".*offered: \(role\) => ownRecordsOf\(\)\.size > 0 && !passportOnMe\(role\)/.test(settings)
     && /const passportOnMe = \(role\) => personaOf\(role\) === "pupil";/.test(settings));
  ok("...and reads nothing of anybody else's: no accounts, roster, staff or claims read in it",
     !/useRows\(|useLive\(/.test(own), own.slice(0, 200));
  ok("the parts are named, and each draws one thing", ["people", "roles", "record", "roadmap", "support", "dls"].every((p) => settings.includes(`part === "${p}"`)));
  ok("People carries the claims (user.invite, or guardian.signin.confirm), the accounts, and Import with the register (their own gates)",
     /function PeoplePart\(/.test(settings) && /canCode = holdsCapability\(role, "user\.invite"\), canClaims = canCode \|\| holdsCapability\(role, "guardian\.signin\.confirm"\)/.test(settings)
     && /\(canImport\(role\) \|\| canSeeRegister\(role\)\) && \(/.test(settings));
  ok("the support and DLS panels keep their own gates inside them", /function SupportAccessPanel\(/.test(src("../src/views/support.jsx")) && /holdsCapability/.test(src("../src/views/support.jsx")) && /cap|holdsCapability|platform\.reference\.manage/.test(src("../src/views/dlsTables.jsx")));
  ok("the no-account figure carries its denominator", /sub=\{`of \$\{players\.length\} cannot sign in yet`\}/.test(settings));
  // (SettingsView imports package.json, so it is held by its source here and drawn by the walks.)
  ok("a parent's Settings: Me, and none of People, Roles, School, Roadmap or Import: those are parts, never tabs of it",
     /function OwnSettings\(/.test(settings) && !/id: "users"|id: "roles"|id: "school"|id: "upgrades"|id: "import"/.test(settings.slice(settings.indexOf("const OWN_TABS"), settings.indexOf("// ── Small shared pieces"))));
  ok("...with no tab strip when Me is the only tab", /\{tabs\.length > 1 && \(/.test(own));
  const app = src("../src/App.jsx");
  ok("the shell routes each part to its home's section",
     /staff:\s+<><StaffView role=\{role\}\/><SettingsView role=\{role\} part="people"/.test(app) && /record:\s+<SettingsView\s+role=\{role\} part="record"/.test(app)
     && /management:\s+<ManagementView\s+role=\{role\} onDirectoryChanged=\{refreshDirectory\} usersAfter=\{<SettingsView role=\{role\} part="roles"/.test(app)
     && /support:\s+<SettingsView\s+role=\{role\} part="support"\/>/.test(app) && /dls:\s+<SettingsView\s+role=\{role\} part="dls"\/>/.test(app)
     && /roadmap:\s+<SettingsView\s+role=\{role\} part="roadmap"\/>/.test(app));
  ok("...and Settings itself is the person's own, with the way to where its moved parts are (slice 24d)",
     /settings:\s+<SettingsView\s+role=\{role\} onSignOut=\{handleSignOut\} onNav=\{setPage\}\/>/.test(app));
  const profiles = src("../src/views/ProfilesView.jsx");
  ok("the office's Passport is on the player page, behind a tap, so opening a boy reads none of it",
     /id: "player-passport-consent"[^\n]*body: \(/.test(profiles) && /files\.map\(\(f\) => <File /.test(src("../src/views/profiles/boyPage.jsx")) && /\{open && <div/.test(src("../src/views/me/fold.jsx")) && /lazyAgain\(\(\) => import\("\.\/SettingsView\.jsx"\)/.test(profiles));
  ok("a family keeps it on the child's file", /<PassportTab role=\{role\} only=\{\[child\]\}\/>/.test(src("../src/views/family/childfile.jsx")));
}

group("Settings for a pupil, a parent and a coach (DESIGN_DIRECTION §5 Q4 (a), slice 12)");
{
  const settings = src("../src/views/SettingsView.jsx");
  const between = (a, b) => settings.slice(settings.indexOf(a), settings.indexOf(b, settings.indexOf(a)));
  const persona = between("function PersonaMe(", "\nfunction MeTab(");
  const staff = between("function StaffMe(", "// What each school holds on ME");
  const me = between("function MeTab(", "\nfunction StaffMe(");
  ok("Me is the persona's for a pupil or a parent, everybody else's otherwise", /const persona = personaOf\(role\);\s*if \(persona\) return <PersonaMe /.test(me) && /return <StaffMe /.test(me));
  const order = ["<Appearance/>", "<AlertsHere/>", "<EmailHere/>", "<AlertPrefsSection role={role}/>", "<WaysToSignInRow/>", "<SignOutEverywhere "];
  ok("a pupil's and a parent's Me: Appearance, Alerts and quiet hours, Ways to sign in, Sign out everywhere, in that order",
     order.every((t) => persona.includes(t)) && order.map((t) => persona.indexOf(t)).every((at, i, a) => i === 0 || at > a[i - 1]), persona.slice(0, 300));
  ok("...with no access list, no boundaries and no profile card",
     !/My access|BoundariesSection|assignments\.map|<Avatar /.test(persona));
  ok("...the lift club for a parent alone: a row where it was, opening Family, and telling Me whether she drives (slice 24d)",
     /\{persona === "family" && <LiftClubMoved onOpen=\{onNav \? \(\) => onNav\("family"\) : undefined\} onDeclared=\{onDeclared\}\/>\}/.test(persona)
     && !/LiftDeclarationPanel/.test(settings.slice(settings.indexOf("// ═══"))));
  ok("...and her clearances only once a declaration stands for her (the standing's declaration)",
     /const drives = persona === "family" && Object\.values\(declared\)\.some\(Boolean\);/.test(persona) && /\{drives && <MyClearancesSection role=\{role\}\/>\}/.test(persona)
     && (persona.match(/MyClearancesSection/g) ?? []).length === 1
     && /const declared = !!standing\?\.declaration;/.test(src("../src/views/lifts.jsx")) && /onDeclared\?\.\(school\.id, declared\)/.test(src("../src/views/lifts.jsx")));
  ok("Ways to sign in, for them, is one line and then More, and reads nothing until it is opened",
     /function WaysToSignInRow\(/.test(settings) && /\{open && <div id="ways-to-sign-in-more"[^>]*><WaysToSignIn bare\/><\/div>\}/.test(settings));
  ok("a coach's Me: his clearances near the top, before Appearance", staff.indexOf("<MyClearancesSection role={role}/>") > 0
     && staff.indexOf("<MyClearancesSection role={role}/>") < staff.indexOf("<Appearance/>"));
  const bounds = between("function BoundariesSection(", "\nfunction Appearance(");
  ok("...and Where your access stops behind one link, closed until it is opened",
     /useState\(false\)/.test(bounds) && /aria-expanded=\{open\}/.test(bounds) && /data-testid="boundaries-open"/.test(bounds) && /\{open && \(/.test(bounds));
  ok("...said in words: no capability code on the screen", !/\{b\.capability\}<\/div>/.test(bounds) && !/MONO\(\)/.test(bounds));
}

group("Staff Settings as a list of rows (DESIGN_DIRECTION_SLICES §9 24d): each part whole, on its own page");
{
  const settings = src("../src/views/SettingsView.jsx");
  const staff = settings.slice(settings.indexOf("function StaffMe("), settings.indexOf("// What each school holds on ME"));
  const ids = [...staff.matchAll(/\{ id: "([a-z-]+)", title: "([^"]+)"/g)].map((m) => m[1]);
  // "Your phone" is the second sign-in step's own row: only for a role it is for, and only where the server has an address set.
  ok("one row a part, in the order the parts were drawn", ids.join() === "clearances,health,appearance,pad-sound,sign-in,phone,sign-out,alerts,access", ids.join());
  ok("Your phone's row waits for both", /phones && \{ id: "phone"/.test(staff) && /if \(asked\) import\("\.\.\/lib\/phoneStep\.js"\)\.then\(\(m\) => m\.addressSet\(\)\)/.test(staff));
  ok("...each part the one Me drew before, whole",
     ["<MyClearancesSection role={role}/>", "<EighteenCard role={role} nonce={consentNonce} onChanged={consentChanged}/>",
      "<HealthConsentSection role={role} selfOnly nonce={consentNonce} onChanged={consentChanged}/>", "<Appearance/>",
      "<Panel><WaysToSignIn/></Panel>", "<Panel><SignOutEverywhere onSignedOut={onSignOut}/></Panel>",
      "<AlertsHere/><EmailHere/><AlertPrefsSection role={role}/>"].every((t) => staff.includes(t)));
  ok("...under the gates they had: health with keepConsent, the sign-ins when signed in",
     /keepConsent && \{ id: "health"/.test(staff) && /live && \{ id: "sign-in"/.test(staff) && /live && onSignOut && \{ id: "sign-out"/.test(staff));
  ok("a row opens its page, which has Back, and draws only that part",
     /data-testid=\{`settings-row-\$\{r\.id\}`\} onClick=\{\(\) => setOpen\(r\.id\)\}/.test(staff) && /data-testid=\{`settings-page-\$\{shown\.id\}`\}/.test(staff)
     && /data-testid="settings-page-back"/.test(staff) && /\{shown\.page\}/.test(staff));
  ok("Where your access stops stays the row it was, and the lift club where it was, under the list",
     staff.indexOf("<BoundariesSection role={role}/>") > staff.indexOf('data-testid="settings-rows"')
     && staff.indexOf("<LiftClubMoved ") > staff.indexOf("<BoundariesSection role={role}/>"));
  ok("a pupil's and a parent's Me are not rows", !/settings-row/.test(settings.slice(settings.indexOf("function PersonaMe("), settings.indexOf("\nfunction MeTab("))));
}

group("What slice 12 left for later (DESIGN_DIRECTION_SLICES §9 24d): each part moved whole, a row where it was");
{
  const settings = src("../src/views/SettingsView.jsx");
  const lifts = src("../src/views/lifts.jsx");
  const family = src("../src/views/family/family.jsx");
  const pupil = src("../src/views/family/pupil.jsx");
  const fileView = family.slice(family.indexOf("export function FamilyFile("));
  const pupilMe = pupil.slice(pupil.indexOf("export function PupilProfile("));
  const moved = lifts.slice(lifts.indexOf("export function LiftClubMoved("), lifts.indexOf("const childrenAt"));
  const panel = lifts.slice(lifts.indexOf("export function LiftDeclarationPanel("), lifts.indexOf("Phase 2 (db/76)"));
  ok("the lift club is on Family: the same panel, beside the children and on the empty state",
     /\n\s*<LiftDeclarationPanel\/>\n\s*<\/Page>/.test(fileView) && /after=\{signedIn\(\) && !loading \? <LiftDeclarationPanel\/> : null\}/.test(fileView));
  ok("...and Settings keeps a row where it was, for the same schools under the same test as the panel",
     /schoolsWhere\("transport\.lift\.arrange"\)/.test(moved) && /if \(!standing\?\.moduleLive\) return null;/.test(moved)
     && /schoolsWhere\("transport\.lift\.arrange"\)/.test(panel) && /if \(!standing\?\.moduleLive\) return null;/.test(panel.slice(panel.indexOf("function LiftDeclarationForSchool("))));
  ok("...the row reads only the standing the panel read, and writes nothing",
     !/api\(`\/api\/lifts\/(declaration|policy)/.test(moved.slice(moved.indexOf("function LiftClubMovedFor("))) && /useStanding\(school\.id\)/.test(moved));
  ok("...a parent on staff too: his Me draws the row, not the panel", /<LiftClubMoved onOpen=\{onNav \? \(\) => onNav\("family"\) : undefined\}\/>/.test(settings));
  ok("only a guardian arranges lifts, and every guardian reaches Family (her bar, or beside a staff menu)",
     roleGrants("guardian", "transport.lift.arrange")
     && ["player", "selfaccess", "coach", "registrar", "principal", "transportcoordinator"].every((r) => !roleGrants(r, "transport.lift.arrange"))
     && navForRoles(["guardian"]).includes("family") && navForRoles(["guardian", "coach"]).includes("family")
     && !navForRoles(["player", "selfaccess"]).includes("family"));
  ok("a pupil's Passport is on his own Me: the tab's own panel, about him alone, under the tab's test",
     /\{ownRecordsOf\(\)\.size > 0 && <div data-testid="me-passport"[^>]*>\s*<h3 [^>]*>Share my record<\/h3>\s*<PassportTab role=\{role\} only=\{\[me\]\} self\s+ofAge=\{consents\.some\(\(c\) => c\.playerId === me\.id && c\.relation === "self" && c\.adult === true\)\}\/><\/div>\}/.test(pupilMe));
  ok("...and Settings keeps a row where the tab was, opening Me, under the same test",
     /const passportMoved = passportOnMe\(role\) && ownRecordsOf\(\)\.size > 0;/.test(settings)
     && /<MovedRow testid="passport-moved" [^>]*onOpen=\{onNav \? \(\) => \{ askAbout\(\); onNav\("me"\); \} : null\}/.test(settings));
  ok("...never on a parent's screens but where it already was (the child's file, narrowed to him)",
     !/<PassportTab/.test(family) && (src("../src/views/family/childfile.jsx").match(/<PassportTab role=\{role\} only=\{\[child\]\}\/>/g) ?? []).length === 2);
}

group("The School and Platform homes keep each part's gate (or the home's, never wider)");
{
  ok("Record: user.read, or a capability one of its panels is drawn under", NAV_CAPABILITY.record === "user.read"
     && eq([...NAV_ALSO.record], ["broadcast.publish", "transport.lift.policy", "audit.read"]));
  ok("Platform's sections under the capabilities their panels had", NAV_CAPABILITY.requests === "platform.tenant.manage"
     && NAV_CAPABILITY.support === "platform.support.impersonate" && NAV_CAPABILITY.dls === "platform.reference.manage" && NAV_CAPABILITY.roadmap === "platform.tenant.manage");
  ok("School requests are no longer drawn on Management", !/SchoolRequestsPanel/.test(src("../src/views/ManagementView.jsx")));
  const sections = (r, k) => homeParts(k, ROLES[r].nav).sections.map((s) => s.key);
  ok("the transport coordinator has no School (§1.8), and his lift purge is on Logistics, Transport (review SF4)",
     !homeParts("staff", ROLES.transportcoordinator.nav).visible && roleGrants("transportcoordinator", "transport.lift.oversee")
     && sections("transportcoordinator", "logistics").includes("transport")
     && /schoolsWhere\("transport\.lift\.oversee"\)\.length>0&&\(\s*<div data-testid="logistics-lift-purge"><Suspense fallback=\{null\}><LiftPurgePanel\/>/.test(src("../src/views/LogisticsView.jsx")));
  ok("a parent reaches neither home", !homeParts("staff", ROLES.guardian.nav).visible && !homeParts("platform", ROLES.guardian.nav).visible);
  ok("School is keyed on Staff (nav-staff lands where it did); Platform on its own home, with the Pitch deck under it (PLATFORM_CONTROLS §7)",
     HOMES.staff.key === "staff" && HOMES.platform.key === "platform" && HOMES.platform.absorbs.includes("pitchdeck"));
}

group("The set-up list (§2.7): each line opens its fix, and goes when it is true");
{
  const office = ["dashboard", "matches", "squad", "staff", "management", "record", "readiness", "fields"];
  const all = () => true;
  const base = { reach: office, mayDo: all, matches: { answered: true, count: 0 }, players: [], parentsWaiting: 0, claimsWaiting: 0, grounds: [], assignments: [], today: "2027-01-05", account: "me", schools: ["A"], known: new Set() };
  const keys = (o) => (setupLines({ ...base, ...o }) ?? []).map((l) => l.key);
  ok("a new school: the safeguarding officer, staff, pupils, teams, a ground, the first fixture, and what is public, in a first evening's order", eq(keys({}), ["dso", "staff", "pupils", "teams", "ground", "fixture", "public"]), keys({}));
  ok("...a parent waiting adds her line after the teams", eq(keys({ parentsWaiting: 1 }), ["dso", "staff", "pupils", "teams", "parents", "ground", "fixture", "public"]));
  const officer = (more) => ({ role: "dso", school: "A", active: true, suspended: false, validUntil: null, ...more });
  ok("a safeguarding officer appointed at the school: that line goes", !keys({ assignments: [officer()] }).includes("dso"));
  ok("...not for another school's, another role, or one ended, suspended or run out", [officer({ school: "B" }), officer({ role: "coach" }), officer({ active: false }), officer({ suspended: true }), officer({ validUntil: "2027-01-04" })]
     .every((a) => keys({ assignments: [a] }).includes("dso")));
  ok("a ground at the school: that line goes, and another school's ground does not count", !keys({ grounds: [{ school: "A" }] }).includes("ground") && keys({ grounds: [{ school: "B" }] }).includes("ground"));
  ok("at two schools, each line stays until both have one", keys({ schools: ["A", "B"], grounds: [{ school: "A" }], assignments: [officer()] }).filter((k) => k === "dso" || k === "ground").length === 2);
  ok("a read that has not answered draws no line, rather than 'missing'", !keys({ grounds: null }).includes("ground") && !keys({ assignments: null }).includes("dso"));
  ok("...and each line needs what it takes: the ground facility.manage and the Fields page, the officer user.role.assign",
     !keys({ mayDo: (c) => c !== "facility.manage" }).includes("ground") && !keys({ reach: office.filter((p) => p !== "fields") }).includes("ground") && !keys({ mayDo: (c) => c !== "user.role.assign" }).includes("dso"));
  ok("...'A parent is waiting', and two are '2 parents are waiting'", setupLines({ ...base, parentsWaiting: 1 }).find((l) => l.key === "parents").fact === "A parent is waiting"
     && setupLines({ ...base, parentsWaiting: 2 }).find((l) => l.key === "parents").fact === "2 parents are waiting");
  ok("a Google sign-in claim is not counted as a parent (the read does not say whose account it is)", !keys({ claimsWaiting: 3 }).includes("parents"));
  ok("pupils imported: that line goes; sides made: that one too", !keys({ players: [{ id: "p" }] }).includes("pupils") && keys({ players: [{ id: "p" }] }).includes("teams")
     && !keys({ players: [{ id: "p", team: "U13A" }] }).includes("teams"));
  ok("the register said a row is listed, and the listing that the school chose: those go", !keys({ known: new Set([setupKey("me", "A", "staff")]) }).includes("staff")
     && !keys({ known: new Set([setupKey("me", "A", "public")]) }).includes("public"));
  // Review SF3: what a screen said is this account's, about that school.
  ok("...never another account's word on the same device", keys({ known: new Set([setupKey("someone", "A", "staff"), setupKey("someone", "A", "public")]) }).includes("staff")
     && keys({ known: new Set([setupKey("someone", "A", "public")]) }).includes("public"));
  ok("...nor one school's for another: at two schools, the line goes when both have said so",
     keys({ schools: ["A", "B"], known: new Set([setupKey("me", "A", "staff")]) }).includes("staff")
     && !keys({ schools: ["A", "B"], known: new Set([setupKey("me", "A", "staff"), setupKey("me", "B", "staff")]) }).includes("staff"));
  ok("...and with no account or no school, nothing counts as said", keys({ account: null, known: new Set([setupKey(null, "A", "staff")]) }).includes("staff")
     && keys({ schools: [], known: new Set([setupKey("me", "A", "staff")]) }).includes("staff"));
  ok("a fixture exists: no list at all", setupLines({ ...base, matches: { answered: true, count: 1 } }) === null);
  ok("the fixtures read not answered yet (or failed): no list, rather than a wrong one", setupLines({ ...base, matches: { answered: false, count: 0 } }) === null);
  ok("a coach (no School home) has no list", setupLines({ ...base, reach: ["dashboard", "matches", "squad", "readiness"] }) === null);
  ok("each line is drawn only where its capability is held: a director who may not import has no pupils line",
     !keys({ mayDo: (c) => c !== "player.profile.manage" }).includes("pupils") && !keys({ mayDo: (c) => c !== "user.role.assign" }).includes("staff")
     && !keys({ mayDo: (c) => c !== "broadcast.publish" }).includes("public"));
  const lines = setupLines(base);
  ok("every line says whose it is (the office, the safeguarding officer the principal's) and has one door to a screen in reach", lines.every((l) => l.owner === (l.key === "dso" ? "The principal" : "The office") && office.includes(l.door.page)));
  ok("...the ground line opens the form, the officer's lands on People",
     lines.find((l) => l.key === "ground").door.click === true && lines.find((l) => l.key === "ground").door.then === '[data-testid="add-ground-name"]' && lines.find((l) => l.key === "dso").door.fix === '[data-testid="people-search"]');
  ok("...the staff line lands on the register, the pupils line on Import, the public line on Record",
     lines.find((l) => l.key === "staff").door.fix === '[data-testid="register-panel"]' && lines.find((l) => l.key === "pupils").door.fix === '[data-testid="import-panel"]'
     && lines.find((l) => l.key === "public").door.page === "record");
  forgetSetup(); learnSetup("staff", "A", "me"); learnSetup("public", "A", null); learnSetup("public", null, "me");
  ok("learnSetup keeps what a screen says for one account at one school, and nothing without both",
     eq([...setupLearned()], [setupKey("me", "A", "staff")]));
  forgetSetup();
  ok("forgetSetup forgets it all", setupLearned().size === 0);
  {
    // Ticks last across a reload: a fresh module copy reads what the last one stored; blocked storage still works.
    const mem = new Map();
    globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
    const first = await import("../src/lib/setupLearned.js?persist1");
    first.learnSetup("staff", "A", "me");
    const second = await import("../src/lib/setupLearned.js?persist2");
    ok("what a screen said survives a reload, per account and school", eq([...second.setupLearned()], [setupKey("me", "A", "staff")]));
    second.forgetSetup();
    ok("...and signing out clears the store too", mem.size === 0);
    globalThis.localStorage = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
    const third = await import("../src/lib/setupLearned.js?persist3");
    third.learnSetup("public", "A", "me");
    ok("blocked storage: the list still works from memory", eq([...third.setupLearned()], [setupKey("me", "A", "public")]));
    delete globalThis.localStorage;
  }
  const app = src("../src/App.jsx");
  ok("signing out forgets it", /const handleSignOut = [^}]*\} = \{\}\) => \{\s*(?:\/\/[^\n]*\s*)*if \(pinPhone\(\) && signedIn\(\) && !gone\) \{ clearSession\(\); throwPageAway\(\); lockPhone\(\)[^\n]*\s*signOut\(\);\s*leaveShell\(\);/.test(app)
    && /const leaveShell = [\s\S]{0,400}throwPageAway\(\);/.test(app) && /const throwPageAway = \(\) => \{\s*drop\(\); forgetSetup\(\);/.test(app));
  const lib = src("../src/lib/setupLearned.js") + src("../src/lib/setupList.js").replace('import { learnedNow, setupKey } from "./setupLearned.js";', "");
  ok("the set-up list makes no read of its own", !/^\s*import\s|api\(|useLive|useRows|fetch\(/m.test(lib.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")));
  ok("the register and the listing say so when they draw it", /learnSetup\("staff", school, profile\(\)\?\.user\?\.id\)/.test(src("../src/views/staffRegister.jsx")) && /learnSetup\("public", schoolId, profile\(\)\?\.user\?\.id\)/.test(src("../src/views/listing.jsx")));
  const needs = src("../src/views/needsyou.jsx");
  ok("Today draws it inside Needs you, from the queue's rows and Today's own fixtures and players reads", /setupLines\(\{ reach, mayDo/.test(needs) && /data-testid="setup-list"/.test(needs)
     && /matchesAnswered=\{\[matchesRead, playersRead\]\.every/.test(src("../src/views/DashboardView.jsx")));
}

group("A parent is waiting: the row lands on her request; the claims on School, People");
{
  ok("the requests note lands on the one request, and falls back to the panel", eq(fixFor("requests", { requestId: "r1" }), { page: "management", find: ['[data-testid="request-row-r1"]'], fallback: ['[data-testid="requests-panel"]'] }));
  ok("...without one, the panel", eq(fixFor("requests"), { page: "management", find: ['[data-testid="requests-panel"]'] }));
  ok("the claims are School, People's now", fixFor("claims").page === "staff");
  const went = [];
  const door = doorsFor({ nav: ["staff", "management"], byId: new Map(), assignments: [], onNav: (p) => went.push(p) });
  door({ action: { kind: "claims", label: "Confirm" } }).go();
  door({ action: { kind: "requests", label: "Decide", requestId: "r9" } }).go();
  ok("the claims door opens School, People; the parents' door Access", eq(went, ["staff", "management"]));
  ok("...and no door for a reader without the screen", doorsFor({ nav: ["dashboard"], byId: new Map(), assignments: [], onNav: () => {} })({ action: { kind: "claims", label: "Confirm" } }) === null);
}

group("The Safeguarding Officer's route (Q7): Today, then the bell's notice, then the inbox");
{
  const app = src("../src/App.jsx");
  ok("nobody lands on Safeguarding: the DSO opens on Today like everyone else", !/setPage\("safeguarding"\)\s*;?\s*\}?\s*,\s*\[/.test(app) && !/safeguarding\.concern\.read/.test(app));
  const notes = src("../src/views/NotificationsView.jsx");
  ok("a safeguarding notice opens the inbox in one tap, for a holder of safeguarding.concern.read only",
     /const dso = !!onNav && holdsAsHeld\(role, "safeguarding\.concern\.read"\)/.test(notes) && /\{dso && n\.type === "safeguarding" && \(/.test(notes)
     && /onNav\("safeguarding"\)/.test(notes) && /notifications:<NotificationsView key=\{noticeKey\} role=\{role\} onNav=\{setPage\}\/>/.test(app));
  ok("...landed on the inbox itself (review SF2): a fix note for sg-inbox before the screen opens",
     /requestFix\(\{ page: "safeguarding", find: \['\[data-testid="sg-inbox"\]'\] \}\); onNav\("safeguarding"\)/.test(notes));
  ok("...the button is on the row, not inside the opened notice (the bell, then the notice: one tap)",
     notes.indexOf('data-testid="notice-open-inbox"') > notes.indexOf("{liftable(n)") && !/isOpen && dso/.test(notes));
  ok("Today's alerts and Home's notices never list a safeguarding notice", /NOTIFICATIONS\.filter\(\(n\) => !n\.read && n\.type !== "safeguarding"\)/.test(src("../src/views/DashboardView.jsx"))
     && /mine\.filter\(\(n\) => !n\.read && n\.type !== "safeguarding"\)/.test(src("../src/views/family/cards.jsx")));
  // An umpire who holds no other role: no training, no squad's news. One who also coaches keeps both.
  ok("an umpire and nothing else is told apart from one who also coaches", onlyUmpires("official", ["official"]) && !onlyUmpires("official", ["official", "coach"]) && !onlyUmpires("coach", ["coach"])
     && onlyUmpires("official", []) && !onlyUmpires("scorer", []));
  ok("the DSO card is still drawn last on Today", /dso && <div style=\{\{ marginTop: T\.space\.lg \}\}>\{dso\}<\/div>\}\s*<\/div>/.test(src("../src/views/DashboardView.jsx")));
}

group("The office's tiles (Stitch wave 5, XP-6 follow-up): a count, its source, owner and age, one door; no read of their own");
{
  const NOW = Date.parse("2026-12-19T08:00:00Z");
  const H = "hil", K = "kes";
  const A = (role, school, o = {}) => ({ role, school, team: null, ...o });
  const list = (assignments, reads) => officeReader(assignments).map((o) => ({ ...o, loading: false,
    ...officeRows({ school: o.school, may: o.may, now: NOW, ...reads(o.school) }) }));
  const req = (id, role, o = {}) => ({ id, role, state: "pending", decidable: true, school: H, requestedAt: "2026-12-16T08:00:00Z", ...o });
  const reads = () => ({ requests: [req("r1", "guardian"), req("r2", "guardian"), req("r3", "coach")], claims: [{ school_id: H, requested_at: "2026-12-18T08:00:00Z" }], pupils: 1 });

  // Who gets them: the office, the director, the principal; never a coach, a team manager, a parent, a pupil,
  // a sports administrator or a transport coordinator (both read their rows only on a tap), or a DSO.
  for (const role of ["schooladmin", "directorofsport", "principal"]) ok(`${role} gets the tiles`, tileSchools(officeReader([A(role, H)])).length === 1);
  for (const role of ["coach", "assistantcoach", "teammanager", "sportsadmin", "transportcoordinator", "dso"])
    ok(`${role} gets no tiles`, officeTiles({ offices: officeReader([A(role, H)]) }) === null);
  ok("a parent (subject-scoped) gets no tiles", officeTiles({ offices: officeReader([A("guardian", H, { subjects: ["p1"] })]) }) === null);
  ok("a pupil gets no tiles", officeTiles({ offices: officeReader([A("player", H, { subjects: ["p1"] })]) }) === null);
  ok("a coach of one side (team-scoped) gets no tiles", officeTiles({ offices: officeReader([{ role: "schooladmin", school: H, team: "U15A" }]) }) === null);

  const office = officeTiles({ offices: list([A("schooladmin", H)], reads) }) ?? [];
  ok("the office: parents, requests, sign-ins, pupils, in GA-I09 §3.3's order", eq(office.map((t) => t.key), ["parents", "requests", "signins", "pupils"]), office.map((t) => t.key).join());
  const t = Object.fromEntries(office.map((x) => [x.key, x]));
  ok("each count is the queue's own row's count", t.parents.count === 2 && t.requests.count === 1 && t.signins.count === 1 && t.pupils.count === 1,
    office.map((x) => `${x.key}=${x.count}`).join());
  ok("...with its source, its owner, and no deadline but its age (GA-I09 §2.4)", t.parents.source === "from the requests to join" && t.signins.source === "from the sign-ins"
     && t.pupils.source === "from the pupils' accounts" && office.every((x) => x.owner === "the office") && t.parents.when === "no deadline · oldest 3 days", JSON.stringify(t.parents));
  ok("...and one door each: the parents' lands on the oldest request, the others on their list", t.parents.action?.kind === "requests" && t.parents.action?.requestId === "r1"
     && t.requests.action?.kind === "requests" && t.signins.action?.kind === "claims" && t.pupils.action?.kind === "pupils");
  const doors = doorsFor({ nav: ["management", "staff"], byId: new Map(), assignments: [], onNav: () => {} });
  ok("...which open Access (Decide) and People (Confirm, Open), as Needs you's rows do", eq(office.map((x) => doors(/** @type {any} */ ({ action: x.action }))?.label), ["Decide", "Decide", "Confirm", "Open"]));

  const zero = officeTiles({ offices: list([A("schooladmin", H)], () => ({ requests: [], claims: [], pupils: 0 })) }) ?? [];
  ok("zero is said as zero, each still opening its list", zero.length === 4 && zero.every((x) => x.state === "none" && x.count === 0 && !!x.action) && t.parents.state === "open",
    zero.map((x) => `${x.key}:${x.state}`).join());
  const broken = officeTiles({ offices: list([A("schooladmin", H)], () => ({ requests: null, claims: [], pupils: 0, errors: { requests: "unreachable" } })) }) ?? [];
  ok("a failed read is a failed read, never 0, with Try again (I08)", broken.filter((x) => x.state === "could_not_read").length === 2
     && broken.filter((x) => x.state === "could_not_read").every((x) => x.count === null && x.action?.kind === "retry" && /unreachable/.test(x.fact)));
  ok("nothing is drawn while a list is still being read", officeTiles({ offices: officeReader([A("schooladmin", H)]).map((o) => ({ ...o, loading: true, rows: [], unread: [] })) }) === null);

  // The director: the results he may confirm, one tile; the office alone has no results tile.
  const res = resultRows({ now: NOW, rows: [{ matchId: "m1", home: "U15A", away: "Kearsney", startsAt: "2026-12-12T08:00:00Z", kind: "confirm" }] });
  const dir = officeTiles({ offices: list([A("directorofsport", H)], reads), results: { loading: false, ...res } }) ?? [];
  ok("the director: requests and sign-ins (no pupils: no guardian.link.manage), and the results", eq(dir.map((x) => x.key), ["parents", "requests", "signins", "results"]), dir.map((x) => x.key).join());
  const dirNone = officeTiles({ offices: list([A("directorofsport", H)], () => ({ requests: [], claims: [] })), results: { loading: false, ...res } }) ?? [];
  ok("...with none he may confirm, no sign-ins tile: a parent's may be waiting that he is not shown", eq(dirNone.map((x) => x.key), ["parents", "requests", "results"]), dirNone.map((x) => x.key).join());
  const dirDown = officeTiles({ offices: list([A("directorofsport", H)], () => ({ requests: [], claims: null, errors: { claims: "unreachable" } })) }) ?? [];
  ok("...and a read that failed is still said", dirDown.find((x) => x.key === "signins")?.state === "could_not_read");
  const r = dir.find((x) => x.key === "results");
  ok("...one result opens its fixture", r?.count === 1 && r.action?.kind === "result" && r.action?.matchId === "m1");
  const two = officeTiles({ offices: list([A("directorofsport", H)], reads), results: { loading: false, ...resultRows({ now: NOW, rows: [
    { matchId: "m1", home: "U15A", away: "Kearsney", startsAt: "2026-12-12T08:00:00Z", kind: "confirm" },
    { matchId: "m2", home: "U14A", away: "Clifton", startsAt: "2026-12-13T08:00:00Z", kind: "confirm" }] }) } }) ?? [];
  ok("...several open To resolve, where each is its own row", two.find((x) => x.key === "results")?.action?.kind === "resolve");

  // Two schools never blend (GA-I07): a tile each, named, counted from that school's rows alone.
  const both = officeTiles({ offices: list([A("schooladmin", H, { schoolName: "Hilton" }), A("schooladmin", K, { schoolName: "Kearsney" })], (s) => (s === H ? reads() : { requests: [], claims: [], pupils: 0 })) }) ?? [];
  ok("two schools: a tile per school, each named and counted alone", both.length === 8 && both.find((x) => x.key === `parents:${H}`)?.count === 2
     && both.find((x) => x.key === `parents:${K}`)?.count === 0 && /Kearsney$/.test(both.find((x) => x.key === `parents:${K}`)?.label ?? ""));

  // The guardians' agreement (Kameel, 23 Dec 2026): two numbers from Today's read, said in full.
  const quiet = () => ({ requests: [], claims: [], pupils: 0 });
  const withTerms = (/** @type {any} */ terms, a = [A("schooladmin", H)]) => (officeTiles({ offices: list(a, quiet).map((o) => ({ ...o, terms: typeof terms === "function" ? terms(o.school) : terms })) }) ?? []).filter((x) => /^terms/.test(x.key));
  const some = withTerms({ boys: 184, agreed: 182 })[0];
  ok("some agreed: \"182 of 184 boys\", open, with its source, owner and the door to who is missing", some?.figure === "182 of 184 boys" && some.count === 182 && some.state === "open"
     && some.fact === "Boys under 18 with a guardian who has agreed to the terms" && some.source === "from the family links" && some.owner === "the office" && some.when === "no deadline"
     && eq(some.action, { kind: "terms", label: "See who is missing", school: H }), JSON.stringify(some));
  ok("...which opens People, on that school's list, opened", doors(/** @type {any} */ ({ action: some?.action }))?.label === "See who is missing"
     && fixFor("terms", { school: H })?.page === "staff" && fixFor("terms", { school: H })?.click === true && fixFor("terms", { school: H })?.find[0].includes(`[data-school="${H}"]`));
  const none = withTerms({ boys: 3, agreed: 0 })[0];
  ok("none agreed is a true 0, not a gap", none?.figure === "0 of 3 boys" && none.count === 0 && none.state === "open");
  const all = withTerms({ boys: 184, agreed: 184 })[0];
  ok("all agreed is said as done", all?.figure === "184 of 184 boys" && all.state === "none" && /^Done:/.test(all.fact) && all.when === null);
  ok("one boy is one boy", withTerms({ boys: 1, agreed: 0 })[0]?.figure === "0 of 1 boy");
  const empty = withTerms({ boys: 0, agreed: 0 })[0];
  ok("no boys yet is said so, never \"0 of 0\"", empty?.state === "empty" && empty.count === null && !empty.figure && empty.fact === "No boys under 18 at the school yet" && !empty.action);
  const bad = withTerms({ error: "unreachable" })[0];
  ok("a failed read is said as failed, never a 0, with Try again", bad?.state === "could_not_read" && bad.count === null && !bad.figure && bad.action?.kind === "retry"
     && bad.fact === "Couldn't load the guardians' agreements (unreachable)", bad?.fact);
  ok("nothing answered (the read is not his): no tile", withTerms(undefined).length === 0);
  ok("the director does not manage guardian links: no tile, whatever came back", withTerms({ boys: 9, agreed: 1 }, [A("directorofsport", H)]).length === 0);
  const pair = withTerms((/** @type {string} */ s) => (s === H ? { boys: 184, agreed: 182 } : { boys: 40, agreed: 40 }), [A("schooladmin", H, { schoolName: "Hilton" }), A("schooladmin", K, { schoolName: "Kearsney" })]);
  const [onItsWay] = withTerms({ reading: true });
  ok("while it is read its tile holds its place, with no figure and no door, and the other tiles are drawn", onItsWay?.state === "reading" && onItsWay.count === null && onItsWay.figure === undefined
     && onItsWay.fact === "Reading…" && onItsWay.action === null
     && (officeTiles({ offices: list([A("schooladmin", H)], quiet).map((o) => ({ ...o, terms: { reading: true } })) }) ?? []).length === 5);
  ok("two schools: one tile each, named, counted alone", eq(pair.map((x) => [x.key, x.label, x.figure]), [[`terms:${H}`, "Guardians agreed · Hilton", "182 of 184 boys"], [`terms:${K}`, "Guardians agreed · Kearsney", "40 of 40 boys"]]), JSON.stringify(pair));
  const hook = src("../src/views/cockpit/useQueue.js");
  ok("the count is asked on Today only, where guardian links are managed, and the list of names never is",
     /if \(!signedIn\(\) \|\| !onOpen \|\| !pupilsKey\) return undefined;[\s\S]{0,300}ask\("guardian_terms_count"/.test(hook) && !/await[^;]*guardian_terms_count/.test(hook) && !/guardian_terms_missing/.test(hook));
  const groups = termsGroups([{ player_id: "a", full_name: "A Boy", team_code: "U14A", step: "agree", withdrew: true }, { player_id: "b", full_name: "B Boy", team_code: null, step: "link", withdrew: false }]);
  ok("the list groups the boys by what the office does next, linking first, empty groups left out", eq(groups.map((g) => [g.id, g.title, g.boys.map((b) => b.id)]),
     [["link", "No guardian linked", ["b"]], ["agree", "Guardian confirmed, not yet agreed", ["a"]]]) && groups[1].boys[0].tookBack === true);
  ok("...and is asked only once opened", /useLive\(open \? "guardian_terms_missing" : null/.test(src("../src/views/termsMissing.jsx")));

  // A tile is a count: no name, no list, no row's detail (GA-I09 §5), and no read of its own.
  const FIELDS = ["key", "school", "label", "state", "count", "figure", "fact", "source", "owner", "when", "action"];
  ok("a tile carries only its count and words, never items or a name", [...office, ...dir, ...both, ...pair, some, all, empty, bad].every((x) => Object.keys(x).every((k) => FIELDS.includes(k))));
  const tilesSrc = src("../src/lib/officeTiles.js") + src("../src/views/officeTiles.jsx");
  ok("the tiles make no read: no api(, readOnce, readShared, useLive or fetch", !/\b(api|readOnce|readShared|useLive|fetch)\(/.test(tilesSrc.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")));
  ok("...and draw under Needs you, from the queue Today already made", /officeTiles\(\{ offices: q\.offices, results: q\.results \}\)/.test(src("../src/views/needsyou.jsx")));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
