import { NO_NUMBER, numberBody, numberSaid, readTyped } from "../lib/identityNumber.js";
import { NumberFields, NumbersPanel, useNumbers } from "./identitynumber.jsx";
import { CoveredField, CoveredWhere } from "../ui/covered.jsx";
import { NEEDED, isCovered } from "../lib/secondStep.js";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { lazyAgain } from "../lib/lazyAgain.jsx";
import pkg from "../../package.json";
import { ROLES, ROLE_FAMILIES, ROLE_IDENTITY } from "../design/roles.js";
import { boundaries, ROLE_CAPABILITIES, SUBJECT_SCOPED_ROLES, TEAM_SCOPED_ROLES } from "@scrbrd/policy/roles";
import { D, T, px, textOn } from "../design/tokens.js";
import { Avatar, Badge, Btn, Card, EmptyState, Input, Modal, SectionHeader, Select } from "../ui/primitives.jsx";
import { Metric, MetricGroup } from "../ui/data.jsx";
import { useLive, useRows } from "../lib/live.js";
import { profile, schoolsWhere } from "../lib/session.js";
import { phoneIsNext, phoneOpened, whoIsAsked } from "../lib/secondStep.js";
import { personaOf, sportsOn, useFeatures, useSports } from "../lib/features.js";
import { keepsConsentInSettings } from "../lib/family.js";
import { EighteenCard, HealthConsentSection } from "./healthconsent.jsx";
import { canScore, holdsCapability } from "../rbac/index.js";
import { askAbout } from "../lib/meDoor.js";
import { decidesFor, ownRecordsOf, passportConsentReader, readsScoutingOf } from "../lib/held.js";
import { unionReadLines, unionReadWords } from "../lib/unionReads.js";
import { api, signedIn } from "../lib/api.js";
import { ceilingWords } from "../lib/ceilingWords.js";
import { AlertsHere } from "./alertsHere.jsx";
import { EmailHere } from "./emailHere.jsx";
import { AlertPrefsSection } from "./alertPrefs.jsx";
import { BIRTH_DATE_MESSAGE } from "@scrbrd/policy/date-of-birth";
import { STATUS_LABEL, STATUS_TONE, UPGRADES } from "../data/roadmap.js";
import { SupportAccessPanel } from "./support.jsx";
import { DlsTablesPanel } from "./dlsTables.jsx";
// Settings → Import: a spreadsheet of boys, checked, then imported (services/api/io/import-api.mjs).
import { ImportPanel, canImport } from "./importer.jsx";
import { StaffRegisterPanel, canSeeRegister } from "./staffRegister.jsx";
// The enrolment form, its words and the one-time code card are shared with the
// Management screen (views/enrol.jsx): one form, one set of refusals in words.
import { ENROL_MESSAGE, EnrolModal, IssuedCodeModal, PUPILS_BY_OFFICE, grantableFor, issuedFrom, opensPupilAccounts } from "./enrol.jsx";
// SCRBRD-140: the ways a person signs in (Me), and the office's Google claims (People).
import { WaysToSignIn } from "./signins.jsx";
import { PHONE_ACCOUNT_HOW } from "../lib/boysPhone.js";
// GA-I03 (db/85): ending every sign-in the person holds, this device's last.
import { SignOutEverywhere } from "./signoutall.jsx";
import { ClaimsPanel } from "./claims.jsx";
import { claimsToAnswer } from "../lib/signins.js";
import { PeoplePanel } from "./people.jsx";
import { PupilClaimsPanel } from "./pupilClaims.jsx";
import { FamilyListPanel } from "./familyList.jsx";
import { WeekLinksPanel } from "./parentLinks.jsx";
import { TermsMissingPanel } from "./termsMissing.jsx";
import { ComingOfAgePanel } from "./comingofage.jsx";
import { AfterCorrectionPanel } from "./afteracorrection.jsx";
import { mayCorrectBirthday } from "./playeredit.jsx";
// SCRBRD-083 C4 (db/47): a school's names-off switch per age group.
import { NamesOffPanel } from "./publicname.jsx";
import { SeasonMoves } from "./seasonMoves.jsx";
import { SchoolSides } from "./schoolSides.jsx";
// SCRBRD-142 phase 2: the school lists its published matches on the home page.
import { ListingPanel } from "./listing.jsx";
// SCRBRD-124 (db/70): the principal's lift policy, and a parent's standing and declaration.
// Slice 24d: her standing and declaration are on Family now; Me keeps a row where they were.
import { LiftClubMoved, LiftPolicyPanel, LiftPurgePanel } from "./lifts.jsx";
import { ThemeChoice, VisionChoice } from "../ui/ThemeChoice.jsx";
import { Icon } from "../ui/icons.jsx";
import { StateLabel } from "../ui/stateLabel.jsx";
import { useBackCloses } from "../lib/steps.js";
const SoundChoice = lazyAgain(() => import("../ui/soundChoice.jsx").then((m) => ({ default: m.SoundChoice })));
const MyPin = lazyAgain(() => import("./myPin.jsx"));
const MyGoogle = lazyAgain(() => import("./myGoogle.jsx"));
const YourPhone = lazyAgain(() => import("./yourphone.jsx").then((m) => ({ default: m.YourPhone })));

// ══════════════════════════════════════════════════════
//  SETTINGS, TAKEN APART  (EXPERIENCE_PASS §1.6, Slice 6)
//
//  This screen held nine tabs for five audiences. Each part now lives where
//  its readers look for it, moved whole, each under the gate it had or the
//  narrower one of the home it moved to (design/roles.js, design/homes.js):
//    People, Import   — School, People (the office), under the staff register
//    Roles            — School, Access, under Management, as its reference
//    School           — School, Record
//    Roadmap          — Platform, What's built
//    Support, DLS     — Platform, Support access and DLS table
//    Passport         — the player page (the office, his coach), Family on the
//                       child's file (a parent), a pupil's own on his Me (slice
//                       24d), and here only for a pupil outside the pupil's app
//    Lift club        — Family (slice 24d), a row on Me where it was
//  What is left under the person's own name is theirs: Me, and the passport of
//  their own record when he has no Me of his own to hold it. `part` names one of the moved parts, drawn where it now
//  lives; with none, this is the person's own Settings.
//
//  Everything drawn here is live and row-scoped: the reads go through the
//  same choke point as every other screen, and the client decides nothing
//  about authority. The one exception is the roadmap, which is a list about
//  the codebase and is kept honest against it by hand. A part's reads are its
//  own: opening your own Settings reads nobody else's accounts.
// ══════════════════════════════════════════════════════

// The person's own Settings: Me, and where his own record may travel when he
// has one (a pupil's self-access link; under eighteen his guardian decides,
// and he may take a school's name back himself).
// Slice 24d (Kameel: "the Passport to his Me"): a pupil in the pupil's app has
// his Passport on his own Me, and a row here where the tab was. A pupil outside
// it (he also holds a staff role) has no Me of his own, so keeps the tab, as
// he keeps the eighteen card (keepsConsentInSettings, Q16).
const passportOnMe = (role) => personaOf(role) === "pupil";
const OWN_TABS = [
  { id: "me",       label: "Me",       hint: "This device, what reaches you, and how you sign in" },
  { id: "passport", label: "Share my record", hint: "Where my record may travel", offered: (role) => ownRecordsOf().size > 0 && !passportOnMe(role) },
];

// ── Small shared pieces ────────────────────────────────
// Card has overflow:hidden and NO padding of its own; a title set flush
// against its edge loses its first glyph to the rounded corner (the first
// screenshots read "ccounts" and "ilton College"). Every card on this
// screen is a padded one; an explicit padding in sx still wins.
const Panel = ({ sx, ...rest }) => <Card sx={{ padding: "16px", ...sx }} {...rest}/>;
const H = () => ({ fontFamily: D.head, fontSize: "13px", fontWeight: 700, color: D.textPrimary });
const SUB = () => ({ fontFamily: D.body, fontSize: "12px", color: D.textMuted, lineHeight: 1.5 });
const MONO = () => ({ fontFamily: D.mono, fontSize: "12px", color: D.textMuted });
const EYEBROW = () => ({ fontFamily: D.head, fontSize: "12px", fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: D.textMuted });

const CardHead = ({ title, sub, aside }) => (
  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px", flexWrap: "wrap", marginBottom: sub ? "12px" : "10px" }}>
    <div style={{ minWidth: 0 }}>
      <div style={H()}>{title}</div>
      {sub && <div style={{ ...SUB(), marginTop: "3px", maxWidth: "62ch" }}>{sub}</div>}
    </div>
    {aside && <div style={{ flexShrink: 0 }}>{aside}</div>}
  </div>
);

const TH = ({ children, align = "left" }) => (
  <th style={{ padding: "9px 12px", fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textMuted,
               letterSpacing: "0.08em", textTransform: "uppercase", textAlign: align, whiteSpace: "nowrap" }}>{children}</th>
);
const TD = ({ children, align = "left", mono, sx }) => (
  <td style={{ padding: "10px 12px", textAlign: align, verticalAlign: "middle",
               fontFamily: mono ? D.mono : D.body, fontSize: "12px",
               color: mono ? D.textMuted : D.textPrimary, ...sx }}>{children}</td>
);

const SmallBtn = ({ children, sx, ...rest }) => (
  <button {...rest} style={{ background: "none", border: `1px solid ${D.border}`, borderRadius: D.sm,
    padding: "3px 9px", cursor: rest.disabled ? "default" : "pointer", fontFamily: D.body, fontSize: "12px",
    color: D.textSecondary, ...sx }}>{children}</button>
);

/** "3 d ago", "just now", or an em dash. Never a raw ISO timestamp on a screen. */
const ago = (t) => {
  if (!t) return "—";
  const ms = Date.now() - new Date(t).getTime();
  if (!Number.isFinite(ms)) return "—";
  const m = Math.round(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} d ago`;
  return new Date(t).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });
};
const day = (t) => (t ? String(t).slice(0, 10) : "—");

/**
 * Settings, or one of the parts it held (EXPERIENCE_PASS §1.6). No hooks here:
 * each part holds its own, so a part reads only what it draws.
 * @param {{ role: string, part?: "people" | "roles" | "record" | "roadmap" | "support" | "dls" | null,
 *           users?: any[], setUsers?: Function, onDirectoryChanged?: Function, onSignOut?: Function,
 *           onNav?: (page: string) => void }} props
 */
function SettingsView({ part = null, ...props }) {
  if (part === "people") return <PeoplePart {...props}/>;
  if (part === "roles") return <RolesPart {...props}/>;
  if (part === "record") return <RecordPart {...props}/>;
  if (part === "roadmap") return <PartPage title="What's built" sub="Built, built underneath, and planned, against the walks that prove each." testid="part-roadmap"><RoadmapTab/></PartPage>;
  if (part === "support") return <PartPage title="Support access" sub="Reach one school, for an hour, on the record." testid="part-support"><SupportAccessPanel role={props.role}/></PartPage>;
  if (part === "dls") return <PartPage title="DLS table" sub="Load, publish and withdraw the rain rule's table." testid="part-dls"><DlsTablesPanel role={props.role}/></PartPage>;
  return <OwnSettings role={props.role} onSignOut={props.onSignOut} onNav={props.onNav}/>;
}

/** A moved part, under a header of its own, as a section of its home. */
function PartPage({ title, sub, testid, children }) {
  return (
    <div className="os-page" data-testid={testid}>
      <SectionHeader title={title} sub={sub} color={D.violet}/>
      {children}
    </div>
  );
}

/** The person's own Settings: under their name in the header, and only what is theirs. */
function OwnSettings({ role, onSignOut, onNav }) {
  const tabs = OWN_TABS.filter((t) => !t.offered || t.offered(role));
  // Where the Passport tab was, for a pupil whose Passport is on his Me now (slice 24d): the same test the tab had.
  const passportMoved = passportOnMe(role) && ownRecordsOf().size > 0;
  const [tab, setTab] = useState("me");
  const shown = tabs.some((t) => t.id === tab) ? tab : "me";
  return (
    <div className="os-page" data-testid="own-settings">
      <SectionHeader title="Settings"
        sub={personaOf(role) ? "This device, what reaches you, and how you sign in." : "Yours: who you are here, this device, how you sign in, and what reaches you."}
        color={D.violet}/>
      {tabs.length > 1 && (
        <div role="tablist" aria-label="Settings sections"
             style={{ display: "flex", gap: "6px", marginBottom: "18px", flexWrap: "wrap" }}>
          {tabs.map((t) => {
            const on = shown === t.id;
            return (
              <button key={t.id} role="tab" aria-selected={on} aria-controls={`settings-panel-${t.id}`}
                      id={`settings-tab-${t.id}`} title={t.hint} onClick={() => setTab(t.id)} className="pressBtn"
                      style={{ display: "inline-flex", alignItems: "center", gap: "7px", minHeight: "44px",
                        padding: "6px 16px", borderRadius: D.pill, cursor: "pointer",
                        border: `1px solid ${on ? D.chosenEdge : D.border}`, background: on ? D.chosen : "transparent",
                        fontFamily: D.body, fontSize: "12px", fontWeight: on ? 700 : 400, color: on ? D.textPrimary : D.textMuted }}>
                {t.label}
              </button>
            );
          })}
        </div>
      )}
      {passportMoved && (
        <MovedRow testid="passport-moved" title="Share my record" words="Where your record may travel is on My profile now, under About me."
          open="Open My profile" onOpen={onNav ? () => { askAbout(); onNav("me"); } : null}/>
      )}
      <div {...(tabs.length > 1 ? { role: "tabpanel", "aria-labelledby": `settings-tab-${shown}` } : {})} id={`settings-panel-${shown}`}>
        {shown === "me" && <MeTab role={role} onSignOut={onSignOut} onNav={onNav}/>}
        {shown === "passport" && <OwnPassport role={role}/>}
      </div>
    </div>
  );
}

/**
 * A part that moved out of Settings (slice 24d), said where it was, with the way to it: Settings keeps a link where
 * each part used to be, so no one loses it. Without `onOpen` it still says where.
 */
function MovedRow({ testid, title, words, open, onOpen }) {
  return (
    <Panel data-testid={testid} sx={{ marginBottom: "16px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: T.space.md, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 220px", minWidth: 0 }}>
          <div style={H()}>{title}</div>
          <div style={{ ...SUB(), marginTop: "3px" }}>{words}</div>
        </div>
        {onOpen && (
          <button type="button" onClick={onOpen} className="pressBtn os-state" data-testid={`${testid}-open`}
            style={{ minHeight: px(T.floor.target), padding: `0 ${T.space.lg}`, borderRadius: T.radius.pill, cursor: "pointer",
              background: "transparent", border: `1px solid ${T.line.strong}`, color: T.content.primary, fontFamily: T.type.body, fontSize: "14px", fontWeight: 600 }}>
            {open}
          </button>
        )}
      </div>
    </Panel>
  );
}

/** Settings' Roles, as Access's reference (School, Access). */
function RolesPart({ role, users: usersFromApp }) {
  const { rows: read } = useLive("users", role);
  const users = usersFromApp || read;
  return (
    <div data-testid="part-roles">
      <RolesTab users={users} grantable={grantableFor(role)}/>
    </div>
  );
}

/** Settings' School, as the School home's Record. */
function RecordPart({ role, users: usersFromApp, onNav }) {
  const COACHES = useRows("coaches", role);
  const { rows: PLAYERS } = useLive("players", role);
  const STAFF = useRows("staff", role);
  const { rows: read } = useLive("users", role);
  const users = usersFromApp || read;
  return (
    <PartPage title="Record" sub="What is on record for each school you belong to, what is public, and who read what." testid="part-record">
      <SchoolTab role={role} users={users} players={PLAYERS} staff={STAFF} coaches={COACHES} canAudit={holdsCapability(role, "audit.read")} onNav={onNav}/>
    </PartPage>
  );
}

/**
 * Settings' People and Import, under the staff register's screen (School,
 * People): who can sign in, who on the roster cannot yet, the Google sign-ins
 * waiting for the office, and the spreadsheet and staff register.
 */
function PeoplePart({ role, users: usersFromApp, setUsers: setUsersFromApp, onDirectoryChanged, onOpenPlayer = null }) {
  // Read through the choke point: row-scoped and column-masked for this
  // principal. Importing the raw constant here would bypass both.
  // Bumped after a write so the accounts table re-reads instead of showing the
  // roster as it was before the enrolment. Declared ahead of the reads that
  // take it: a const used above its own declaration is a dead-zone crash.
  const [nonce, setNonce] = useState(0);
  const { rows: PLAYERS } = useLive("players", role);
  const { rows: USERS_INITIAL } = useLive("users", role, nonce);
  // `useState(USERS_INITIAL)` captured the directory on the first render,
  // which is now the empty array before the read resolves — the same stale
  // copy that blanked the notifications feed. Local edits are held separately
  // so a re-fetch does not discard them.
  const [usersLocal, setUsersLocal] = useState(null);
  const users    = usersFromApp || usersLocal || USERS_INITIAL;
  const setUsers = setUsersFromApp || setUsersLocal;
  void setUsers;

  // A boy with no guardian linked, sent from the list of those missing to the family list's first empty row.
  const [listFor, setListFor] = useState(/** @type {{ school: string, playerId: string, name: string } | null} */ (null));
  // The enrolment dialog: null while closed, else what it opens with. The
  // form itself (views/enrol.jsx) holds its own fields and its own refusal.
  const [enrolWith, setEnrolWith] = useState(null);
  // The code, held until it is dismissed. It exists in readable form exactly
  // once — this is that once.
  const [issued, setIssued] = useState(null);
  // WHO MAY MANAGE PEOPLE, by the capability rather than by a name.
  // holdsCapability() answers from the policy and works for both vocabularies
  // — the demonstration alias and the real role name — because the alias
  // resolves through the same assignments the real name does.
  const canEdit = holdsCapability(role, "user.role.assign");
  // A pupil's account is opened, and his code issued, by the office alone
  // (db/122 §1d): the readers shown a pupil's address. Everyone on the
  // no-account card is a pupil, so the director of sport is told who enrols
  // them instead of being offered a form the server would refuse.
  const pupilsHere = canEdit && opensPupilAccounts(role);

  // Roster people with no account, by the link the accounts read carries.
  // Both sides are already row-scoped in Postgres for this reader, so this
  // reconciles two permitted lists rather than widening either.
  const linkedPlayerIds = new Set(users.map((u) => u.player).filter(Boolean));
  const noAccount = PLAYERS.filter((p) => !linkedPlayerIds.has(p.id));

  // THE GAPS db/10 AND db/11 COULD ONLY WARN ABOUT — dob_gaps() reads the
  // same two facts back so this screen can name them where the office looks.
  const dobGapsRead = useLive("dob_gaps", role, nonce);
  const dobGaps = dobGapsRead.rows;
  const noDob = dobGaps.filter((g) => g.kind === "no_dob");
  const linkEnded = dobGaps.filter((g) => g.kind === "guardian_link_ended");

  // ONE MODAL DOES BOTH STEPS: capture the birthday, then re-establish the
  // guardian link the read carried along, so the office does it once.
  const [captureFor, setCaptureFor] = useState(null);
  const [captureValue, setCaptureValue] = useState({ born: "", ...NO_NUMBER });
  const [capturing, setCapturing] = useState(false);
  const [captureError, setCaptureError] = useState(null);
  const captureCheck = readTyped(captureValue);
  const captureNumbers = useNumbers(captureFor && mayCorrectBirthday(role) ? PLAYERS.find((p) => p.id === captureFor.playerId)?.school : null);
  const openCapture = (target) => { setCaptureFor(target); setCaptureValue({ born: "", ...NO_NUMBER }); setCaptureError(null); };
  const saveDob = async () => {
    if (!captureFor) return;
    setCaptureError(null);
    setCapturing(true);
    try {
      await api(`/api/players/${captureFor.playerId}/date-of-birth`, { method: "POST", body: {
        born: captureValue.born || undefined,
        ...numberBody(captureValue),
      } });
      if (captureFor.guardianId) {
        await api(`/api/players/${captureFor.playerId}/guardians`, { method: "POST", body: {
          guardianId: captureFor.guardianId,
          relationship: captureFor.relationship || "parent",
        } });
      }
      setCaptureFor(null);
      setCaptureValue({ born: "", ...NO_NUMBER });
      setNonce((n) => n + 1);
    } catch (e) {
      setCaptureError(numberSaid(e)?.text || e?.code || e?.message || "capture_failed");
    } finally {
      setCapturing(false);
    }
  };

  // After the server has said yes. The server decided everything — whether
  // this caller may, whether the role is one they can grant, whether the boy
  // already has an account; the form only sent the fields and showed the answer.
  const enrolled = ({ out, name }) => {
    setEnrolWith(null);
    setIssued(issuedFrom(out, name));
    setNonce((n) => n + 1);
    onDirectoryChanged?.();
  };

  // A fresh code for an account that already exists — through
  // login_code_issue(), which refuses anyone without user.invite at that
  // school, refuses a code issued to yourself, and keeps a pupil's code for
  // the school office (db/122 §1d). The account is named by its id, as Add
  // role names it: a pupil's address is not this reader's to have been given.
  // The Claims panel's answer uses it; the account list issues its own
  // (views/people.jsx).
  const issueCodeFor = async (u) => {
    try {
      const out = await api("/api/auth/invite", { method: "POST", body: { userId: u.id } });
      setIssued({ code: out?.code, expiresAt: out?.expiresAt, name: u.name });
    } catch (e) {
      setIssued({ code: null, refused: true, error: ENROL_MESSAGE[e?.code] || e?.code || "code_not_issued", name: u.name });
    }
  };

  // The number on the People tab: things to fix, not things to read.
  // Google sign-ins waiting for the office to look at (SCRBRD-140 §3.3). The
  // read returns only claims on accounts this caller may issue a code to.
  // db/215: and the principal, for a listed parent (guardian.signin.confirm).
  const canCode = holdsCapability(role, "user.invite"), canClaims = canCode || holdsCapability(role, "guardian.signin.confirm");
  const claims = useLive("sign_in_claims", role, nonce);
  const attention = noAccount.length + noDob.length + linkEnded.length + (canClaims ? claimsToAnswer(claims.rows).length : 0);

  return (
    <div className="os-page" data-testid="part-people" style={{ paddingTop: 0 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: "10px", flexWrap: "wrap", margin: "8px 0 12px" }}>
        <h2 style={{ ...H(), fontSize: "15px", margin: 0 }}>Accounts</h2>
        {attention > 0 && (
          <span data-testid="people-attention" style={{ fontFamily: D.mono, fontSize: "12px", fontWeight: 700,
            padding: "1px 8px", borderRadius: D.pill, background: D.amber + "22", color: textOn(D.amber) }}>{attention} to attend to</span>
        )}
      </div>
      <div data-testid="settings-panel-users">
        {canClaims && signedIn() && (
          <ClaimsPanel rows={claims.rows} loading={claims.loading} locked={claims.error === NEEDED || isCovered(claims)} step={claims.step} error={claims.error}
            onChanged={() => setNonce((n) => n + 1)} onIssueCode={issueCodeFor} codes={canCode}/>
        )}
        {/* db/168: a pupil under 18 who said "I am a pupil here". The office and the principal answer it. */}
        {signedIn() && holdsCapability(role, "guardian.link.manage") && <PupilClaimsPanel players={PLAYERS}/>}
        {/* The boys whose guardian has not agreed to the terms (Today's "Guardians agreed" tile opens it), read on a tap. */}
        {signedIn() && holdsCapability(role, "guardian.link.manage") && (
          <TermsMissingPanel role={role} onOpenPlayer={onOpenPlayer} onList={(b) => setListFor({ ...b })}/>
        )}
        {/* db/174: the family list. The office and the principal list a child's parents' and the pupil's own addresses. */}
        {signedIn() && holdsCapability(role, "guardian.link.manage") && <FamilyListPanel players={PLAYERS} listFor={listFor}/>}
        {/* db/216: the week's parent links. The principal signs; the office reads. The DSO's is on Safeguarding. */}
        {signedIn() && holdsCapability(role, "guardian.link.manage") && <WeekLinksPanel capability="guardian.link.manage"/>}
        {/* db/173: "Coming of age", the office's: a date nobody at the office checked, of a boy 18 within 60 days. */}
        {signedIn() && mayCorrectBirthday(role) && <ComingOfAgePanel/>}
        {signedIn() && mayCorrectBirthday(role) && <NumbersPanel/>}
        {/* db/188: "After a correction", the office's: what followed a corrected date of birth, and its tap. */}
        {signedIn() && mayCorrectBirthday(role) && <AfterCorrectionPanel/>}
        <PeopleTab role={role} users={users} players={PLAYERS}
                   noAccount={noAccount} gapsRead={dobGapsRead} noDob={noDob} linkEnded={linkEnded}
                   canEdit={canEdit} pupilsHere={pupilsHere} refresh={nonce}
                   onEnrol={() => setEnrolWith({ role: pupilsHere ? "player" : "" })}
                   onEnrolFor={(p) => setEnrolWith({ name: p.name, role: "player", player: p.id })}
                   onCapture={openCapture}
                   onDirectoryChanged={() => { setNonce((n) => n + 1); onDirectoryChanged?.(); }}/>
      </div>
      {(canImport(role) || canSeeRegister(role)) && (
        <div data-testid="settings-panel-import" style={{ display: "grid", gap: "16px", marginTop: "16px" }}>
          <ImportPanel role={role}/><StaffRegisterPanel role={role}/>
        </div>
      )}

      {/* ── ENROL MODAL ── views/enrol.jsx. The fields are the ones
          enrol_person() takes and no others: a form that collects something
          the server has no place to put is a form that quietly discards it. */}
      {enrolWith && (
        <EnrolModal role={role} players={PLAYERS} accountless={noAccount} initial={enrolWith}
                    onClose={() => setEnrolWith(null)} onEnrolled={enrolled}/>
      )}

      {/* ── CAPTURE A DATE OF BIRTH ── the same form for both rows of the
          card: a plain gap asks for one write, a guardian-link-ended row asks
          for two — this one and then guardian_link_establish(). */}
      {captureFor && (
        <Modal title={captureFor.guardianId ? "Capture & re-establish" : "Capture date of birth"}
               onClose={() => { setCaptureFor(null); setCaptureError(null); }}>
          <div style={{ ...SUB(), marginBottom: "10px" }}>
            <strong style={{ color: D.textPrimary }}>{captureFor.name}</strong> has no date of birth on record.
            {captureFor.guardianId
              ? ` Once it is captured, ${captureFor.guardianName || "the guardian"}'s link (${captureFor.relationship || "parent"}) is made again in the same step. The principal, or a colleague at the office, then checks it on his Edit Profile: whoever makes a link does not check it.`
              : " Type it, or give an ID number and it will be read from that."}
          </div>
          <Input label="Date of birth" value={captureValue.born}
                 onChange={(v) => setCaptureValue((p) => ({ ...p, born: v }))} type="date"/>
          {captureNumbers.data && <NumberFields value={captureValue} onChange={setCaptureValue} kept={captureNumbers.data.kept === true} words="Identity number (optional)"/>}
          {captureCheck && captureCheck.ok === false && (
            <div data-testid="capture-dob-note" role="alert" style={{ marginTop: "8px", fontFamily: D.body, fontSize: "12px", color: D.roseText }}>
              {captureCheck.words}
            </div>
          )}
          {captureCheck && captureCheck.ok && captureCheck.fromNumber && (
            <div style={{ marginTop: "8px", fontFamily: D.body, fontSize: "12px", color: D.textMuted }}>
              Born <b style={{ color: D.textSecondary }}>{captureCheck.born}</b>, read from the ID number.
            </div>
          )}
          {captureError && (
            <div data-testid="capture-dob-error" role="alert" style={{ marginTop: "10px", padding: "8px 10px", borderRadius: D.sm,
              background: D.rose + "14", border: `1px solid ${D.rose}33`, fontFamily: D.body, fontSize: "12px", color: D.roseText }}>
              {BIRTH_DATE_MESSAGE[captureError] || ENROL_MESSAGE[captureError] || captureError}
            </div>
          )}
          <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end", marginTop: "10px" }}>
            <Btn variant="ghost" onClick={() => { setCaptureFor(null); setCaptureError(null); }}>Cancel</Btn>
            <Btn data-testid="save-dob" onClick={saveDob} disabled={capturing || !captureCheck?.ok}>
              {capturing ? "Saving…" : captureFor.guardianId ? "Capture & re-establish" : "Capture"}
            </Btn>
          </div>
        </Modal>
      )}

      {/* ── THE CODE, ONCE ── views/enrol.jsx */}
      {issued && <IssuedCodeModal issued={issued} onClose={() => setIssued(null)}/>}
    </div>
  );
}

// ══════════════════════════════════════════════════════
//  PEOPLE — who can sign in, and who cannot yet
// ══════════════════════════════════════════════════════
function PeopleTab({ role, users, players, noAccount, gapsRead, noDob, linkEnded, canEdit, pupilsHere, refresh,
                     onEnrol, onEnrolFor, onCapture, onDirectoryChanged }) {
  const active = users.filter((u) => u.status === "active").length;

  return (
    <div>
      <MetricGroup min={150} sx={{ marginBottom: "16px" }}>
        <Metric label="Accounts" value={users.length} sub={`${active} active`}/>
        <Metric label="On the roster" value={players.length} sub="people with a record"/>
        <Metric label="Without an account" value={noAccount.length} tone={noAccount.length ? D.amber : undefined} sub={`of ${players.length} cannot sign in yet`}/>
        <Metric label="No date of birth" value={isCovered(gapsRead) && !noDob.length ? "—" : noDob.length} tone={noDob.length ? D.rose : undefined} sub={linkEnded.length ? `${linkEnded.length} guardian link${linkEnded.length === 1 ? "" : "s"} ended` : "family access depends on it"}/>
      </MetricGroup>

      {/* THE PEOPLE WITH NO ACCOUNT. A boy on the roster who cannot sign in is
          an access-control fact, not an absence, and the chip IS the way in. */}
      {noAccount.length > 0 && (
        <Panel sx={{ padding: "14px", marginBottom: "14px", borderLeft: `3px solid ${D.amber}` }} data-testid="people-without-accounts">
          <div style={{ ...H(), fontSize: "12px", marginBottom: "4px" }}>
            On a roster, no account — {noAccount.length} of {players.length}
          </div>
          <div style={{ ...SUB(), marginBottom: "10px" }}>
            These people appear in Squad and Profiles and have their own page, but cannot sign in.
            An account is what links the two: without one, nobody can read their own record.
            {pupilsHere ? " Choose somebody to open an account for them." : ""}
          </div>
          {canEdit && !pupilsHere && (
            <div data-testid="no-account-office" role="note" style={{ ...SUB(), marginBottom: "10px" }}>{PUPILS_BY_OFFICE}</div>
          )}
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            {noAccount.map((p) => {
              const Tag = pupilsHere ? "button" : "span";
              return (
                <Tag key={p.id} data-testid={`no-account-${p.id}`}
                  {...(pupilsHere ? { onClick: () => onEnrolFor(p), title: `Enrol ${p.name}` } : {})}
                  style={{ display: "inline-flex", alignItems: "center", gap: "6px",
                    padding: "4px 10px", borderRadius: D.pill, background: D.amber + "14", border: `1px solid ${D.amber}33`,
                    fontFamily: D.body, fontSize: "12px", color: D.textSecondary, cursor: pupilsHere ? "pointer" : "default" }}>
                  <Avatar name={p.name} size={18} color={D.amber}/>
                  {p.name}
                  <span style={{ ...MONO(), fontSize: "12px" }}>{p.team}</span>
                </Tag>
              );
            })}
          </div>
        </Panel>
      )}

      {/* THE GAPS db/10 AND db/11 COULD ONLY WARN ABOUT. Two rows from one
          read under one heading, because the second is a consequence of the
          first: a guardian link cannot be re-established until the birthday
          above it is captured. */}
      <CoveredWhere from={gapsRead} compact testId="dob-gaps-covered"/>
      {(noDob.length > 0 || linkEnded.length > 0) && (
        <Panel sx={{ padding: "14px", marginBottom: "14px", borderLeft: `3px solid ${D.rose}` }} data-testid="dob-gaps">
          <div style={{ ...H(), fontSize: "12px", marginBottom: "4px" }}>
            No date of birth on record — {noDob.length} of {players.length}
          </div>
          <div style={{ ...SUB(), marginBottom: "10px" }}>
            Nobody's family can be linked to them and no guardian link can be given an end date until this is captured.
            {canEdit ? " Choose somebody to capture it." : ""}
          </div>
          {noDob.length > 0 && (
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: linkEnded.length > 0 ? "14px" : 0 }}>
              {noDob.map((p) => {
                const Tag = canEdit ? "button" : "span";
                return (
                  <Tag key={p.playerId} data-testid={`dob-gap-${p.playerId}`}
                    {...(canEdit ? { onClick: () => onCapture({ playerId: p.playerId, name: p.name }), title: `Capture ${p.name}'s date of birth` } : {})}
                    style={{ display: "inline-flex", alignItems: "center", gap: "6px",
                      padding: "4px 10px", borderRadius: D.pill, background: D.rose + "14", border: `1px solid ${D.rose}33`,
                      fontFamily: D.body, fontSize: "12px", color: D.textSecondary, cursor: canEdit ? "pointer" : "default" }}>
                    <Avatar name={p.name} size={18} color={D.rose}/>
                    {p.name}
                    <span style={{ ...MONO(), fontSize: "12px" }}>{p.team}</span>
                  </Tag>
                );
              })}
            </div>
          )}
          {linkEnded.length > 0 && (
            <>
              <div style={{ ...H(), fontSize: "12px", marginBottom: "4px" }}>
                Guardian access ended for want of it — {linkEnded.length}
              </div>
              <div style={{ ...SUB(), marginBottom: "10px" }}>
                These links were live once. Capturing the birthday and re-establishing the link is one step.
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                {linkEnded.map((g) => (
                  <div key={g.linkId} data-testid={`guardian-link-ended-${g.linkId}`}
                    style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap",
                      padding: "6px 10px", borderRadius: D.sm, background: D.amber + "0c", border: `1px solid ${D.amber}22` }}>
                    <Avatar name={g.name} size={18} color={D.amber}/>
                    <span style={{ fontFamily: D.body, fontSize: "12px", color: D.textSecondary }}>{g.name}</span>
                    <span style={{ ...MONO(), fontSize: "12px" }}>
                      {g.relationship} · {g.guardianName || g.guardianEmail || "unknown guardian"} · ended {g.endedOn}
                    </span>
                    {canEdit && (
                      <SmallBtn data-testid={`relink-${g.linkId}`} sx={{ marginLeft: "auto" }}
                        onClick={() => onCapture({ playerId: g.playerId, name: g.name, guardianId: g.guardianId, guardianName: g.guardianName, relationship: g.relationship })}>
                        Capture &amp; re-establish
                      </SmallBtn>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </Panel>
      )}

      {/* THE ONE ACCOUNT LIST (2 Dec 2026): views/people.jsx, the list Access →
          Users draws too, with every role each person holds. Its Add role, End
          role, Sign-in code, Disable and Enable are the same here; enrolment
          stays this screen's own, because it links a roster record. */}
      <Panel>
        <CardHead title="Accounts"
          sub="Everyone who can sign in at a school you manage, with every role they hold."
          aside={canEdit && <Btn size="sm" data-testid="enrol-person" onClick={onEnrol}>Enrol a person</Btn>}/>
        <PeoplePanel role={role} players={players} fold showAddUser={false} refresh={refresh} onDirectoryChanged={onDirectoryChanged}/>
      </Panel>
    </div>
  );
}

// ══════════════════════════════════════════════════════
//  ROLES — what each role may do, read from the policy
// ══════════════════════════════════════════════════════
// Capabilities are grouped by their own domain prefix (player.*, fixture.*,
// medical.*), which needs no table to maintain and cannot disagree with what
// the database enforces. A hand-written permission list is a second place for
// authority to live and a second place for it to drift.
const DOMAIN_LABEL = {
  player: "Players", fixture: "Fixtures", team: "Teams", scoring: "Scoring",
  medical: "Medical", clearance: "Clearances", transport: "Transport",
  facility: "Grounds", competition: "Competitions", result: "Results", news: "News",
  sponsorship: "Sponsorship", invoice: "Finance", user: "People",
  school: "School", platform: "Platform", analytics: "Analytics",
  opposition: "Opposition", scouting: "Scouting", officiating: "Officials",
  recognition: "Recognition", discipline: "Discipline", availability: "Availability",
  audit: "Audit", broadcast: "Broadcast", guardian: "Guardians",
  safeguarding: "Safeguarding", wellness: "Wellness", fitness: "Fitness",
  passport: "Passport", boarding: "Boarding",
};
const capsOf = (r) => [...(ROLE_CAPABILITIES[r] ?? [])];
const domainsOf = (r) => {
  const by = {};
  for (const c of capsOf(r)) (by[c.split(".")[0]] ??= []).push(c);
  return Object.entries(by).sort((a, b) => b[1].length - a[1].length);
};
// The two shape rules the database enforces on an assignment, said plainly.
const scopeNote = (r) =>
  TEAM_SCOPED_ROLES.includes(r) ? "Must name a team"
  : SUBJECT_SCOPED_ROLES.includes(r) ? "Must name a person"
  : ROLE_IDENTITY[r]?.family === "platform" ? "Platform-wide, no school"
  : "Scoped to a school";

function RolesTab({ users, grantable }) {
  // Boarding switched off is absent, here too (BOARDING_HOUSE.md §1.4).
  const { features } = useFeatures();
  const hidden = features?.boarding === true ? "" : "boarding";
  const [family, setFamily] = useState("");
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const families = Object.entries(ROLE_FAMILIES).filter(([f]) => !family || f === family);
  const matches = (r) => !needle || `${ROLES[r]?.label ?? r} ${capsOf(r).join(" ")}`.toLowerCase().includes(needle);
  const total = Object.values(ROLE_FAMILIES).flat().length;
  return (
    <div data-testid="roles-tab">
      <Panel sx={{ marginBottom: "14px" }}>
        <CardHead title={`${total} roles, ${Object.keys(ROLE_FAMILIES).length} families`}
          sub="Every role the authorization model knows about. What each one can do is read from the policy that generates the database's row-level security — not described alongside it. A role you may appoint people to is marked."/>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a role or a capability…" aria-label="Search roles"
                 style={{ flex: "1 1 220px", minWidth: "160px", background: D.surf2, border: `1px solid ${D.border}`, borderRadius: D.sm,
                          padding: "7px 10px", fontFamily: D.body, fontSize:T.role.control.fontSize, color: D.textPrimary }}/>
          <select value={family} onChange={(e) => setFamily(e.target.value)} aria-label="Filter by family"
                  style={{ background: D.surf2, border: `1px solid ${D.border}`, borderRadius: D.sm, padding: "7px 10px", fontFamily: D.body, fontSize:T.role.control.fontSize, color: D.textPrimary, textTransform: "capitalize" }}>
            <option value="">Every family</option>
            {Object.keys(ROLE_FAMILIES).map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </div>
      </Panel>
      {families.map(([fam, members]) => {
        const list = members.filter(matches);
        if (list.length === 0) return null;
        return (
          <div key={fam} style={{ marginBottom: "18px" }}>
            <div style={{ ...EYEBROW(), marginBottom: "8px" }}>{fam} <span style={{ ...MONO(), letterSpacing: 0, textTransform: "none" }}>· {list.length}</span></div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(270px,1fr))", gap: "12px" }}>
              {list.map((r) => {
                const rc = ROLES[r];
                const doms = domainsOf(r).filter(([d]) => d !== hidden);
                const n = doms.reduce((t, [, c]) => t + c.length, 0);
                const held = users.filter((u) => u.role === r).length;
                const mine = grantable.includes(r);
                return (
                  <Panel key={r} sx={{ padding: "16px", border: mine ? `1px solid ${D.violet}33` : undefined }} data-testid={`role-card-${r}`}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px" }}>
                      <div style={{ width: "38px", height: "38px", borderRadius: D.md, background: rc.color + "18", border: `1px solid ${rc.color}22`,
                                    display: "flex", alignItems: "center", justifyContent: "center", fontSize: "20px", flexShrink: 0, color: rc.color }}><Icon name={rc.icon}/></div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontFamily: D.head, fontSize: "13px", fontWeight: 700, color: rc.color }}>{rc.label}</div>
                        <div style={{ ...MONO(), fontSize: "12px" }}>
                          {n} capabilit{n === 1 ? "y" : "ies"} · {rc.nav.length} screens · {held} account{held === 1 ? "" : "s"}
                        </div>
                      </div>
                      {mine && <Badge color={D.violet}>You can appoint</Badge>}
                    </div>
                    <div style={{ ...MONO(), fontSize: "12px", marginBottom: "9px", letterSpacing: "0.04em" }}>{scopeNote(r)}</div>
                    {doms.length === 0
                      ? <div style={SUB()}>No capabilities.</div>
                      : doms.map(([dom, list2]) => (
                          <details key={dom} style={{ padding: "2px 0" }}>
                            <summary style={{ cursor: "pointer", listStyle: "none", display: "flex", alignItems: "center", gap: "7px",
                                              fontFamily: D.body, fontSize: "12px", color: D.textSecondary, lineHeight: 1.5 }}>
                              <span style={{ width: "5px", height: "5px", borderRadius: "50%", background: rc.color, flexShrink: 0 }}/>
                              {DOMAIN_LABEL[dom] ?? dom}
                              <span style={{ ...MONO(), fontSize: "12px" }}>· {list2.length}</span>
                            </summary>
                            <div style={{ padding: "2px 0 4px 12px", display: "flex", flexWrap: "wrap", gap: "4px" }}>
                              {list2.map((c) => <code key={c} style={{ ...MONO(), fontSize: "12px", padding: "1px 6px", borderRadius: D.pill, background: D.surf2, border: `1px solid ${D.border}` }}>{c}</code>)}
                            </div>
                          </details>
                        ))}
                  </Panel>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ══════════════════════════════════════════════════════
//  ME — my own access, this device, my clearances
// ══════════════════════════════════════════════════════
/**
 * Where your authority stops, and who decides instead. SCRBRD-033.
 *
 * Every other screen in the product tells a person what they can do. This one
 * tells them what they cannot, which is the half that matters at the moment
 * somebody asks them for something they should not hand over.
 *
 * Nothing here is written per role. boundaries() derives it from the same
 * policy that generates the database's row-level security, so it cannot drift
 * from what would actually happen — and a capability moved between roles moves
 * this text with it. It is the sensitive set the role does not hold, which is
 * three to nine lines rather than the seventy-odd of a full complement.
 *
 * The hand-off is derived too: whoever holds the capability IS the answer to
 * "then who". Break-glass accounts are left out of that list on purpose, in
 * boundaries() itself, with the reason.
 */
const ASK_SHOWN = 4;
// Behind one link, in words (DESIGN_DIRECTION §5 Q4 (a), slice 12): the row says what is behind it, and the list
// names each thing and who to ask, never the capability's code.
function BoundariesSection({ role }) {
  const bounds = boundaries(role);
  const [open, setOpen] = useState(false);
  if (bounds.length === 0) return null;     // the owner's key holds everything
  return (
    <Panel>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={open ? "boundaries-list" : undefined}
        className="pressBtn os-state" data-testid="boundaries-open"
        style={{ width: "100%", minHeight: px(T.floor.target), display: "flex", alignItems: "center", gap: T.space.md, padding: `${T.space.xs} 0`,
          background: "transparent", border: "none", cursor: "pointer", textAlign: "left", borderRadius: T.radius.md }}>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ ...H(), display: "block" }}>Where your access stops</span>
          <span style={{ ...SUB(), display: "block", marginTop: "3px" }}>What you cannot see here, and who to ask instead.</span>
        </span>
        <span aria-hidden="true" style={{ ...T.role.body, color: T.content.secondary, flexShrink: 0 }}>{open ? "▴" : "▾"}</span>
      </button>
      {open && (
      <div id="boundaries-list" data-testid="boundaries-section" style={{ display: "grid", gap: "8px", marginTop: T.space.md }}>
        <div style={{ ...SUB(), maxWidth: "62ch" }}>Read from the same rules the database keeps, so it is what would happen if you asked.</div>
        {bounds.map((b) => {
          const shown = b.askInstead.slice(0, ASK_SHOWN).map((r) => ROLES[r]?.label ?? r);
          const rest = b.askInstead.length - shown.length;
          return (
            <div key={b.capability} data-testid={`boundary-${b.capability}`}
                 style={{ padding: "10px 12px", borderRadius: D.md, background: D.surf2 + "66",
                          border: `1px solid ${D.border}` }}>
              <div style={{ fontFamily: D.body, fontSize: "12px", fontWeight: 600, color: D.textPrimary }}>{b.what}</div>
              <div style={{ ...SUB(), marginTop: "3px" }}>
                Ask <span style={{ color: D.textSecondary }}>{shown.join(", ")}</span>
                {rest > 0 ? ` or ${rest} other${rest === 1 ? "" : "s"}` : ""}.
              </div>
            </div>
          );
        })}
      </div>
      )}
    </Panel>
  );
}

/**
 * The device's look (DESIGN_DIRECTION §3.1, §3.9): the theme, and the colours beside it. It belongs to the device,
 * not the account, and is the one setting here somebody changes standing in the sun.
 */
function Appearance() {
  return (
    <Panel data-testid="appearance">
      <CardHead title="Appearance"
        sub="Light for the sun, dark under lights, or the same as this device's own setting, changing with it."/>
      <div style={{ maxWidth: "420px" }}><ThemeChoice/></div>
      {/* Colours sit beside the theme: the same device-only kind of choice, and one a person makes once. */}
      <div style={{ maxWidth: "420px", marginTop: T.space.lg }} data-testid="appearance-colours">
        <div style={{ ...T.role.label, color: T.content.secondary, marginBottom: T.space.sm }}>Colours</div>
        <VisionChoice/>
      </div>
    </Panel>
  );
}

/** Sound on the scoring pad: the pad's own choice (its speaker button), for whoever may score. It belongs to the device. */
function PadSound() {
  return (
    <Panel data-testid="pad-sound-setting">
      <CardHead title="Sound on the scoring pad" sub="What this phone plays as you score. The speaker button on the pad is the same choice."/>
      <div style={{ maxWidth: "420px" }}><Suspense fallback={null}><SoundChoice/></Suspense></div>
    </Panel>
  );
}

/**
 * Ways to sign in for a pupil or a parent (DESIGN_DIRECTION §2.5): one line, then "More", which opens the list and
 * the way to add Google. Nothing is read until it is opened.
 */
function WaysToSignInRow() {
  const [open, setOpen] = useState(false);
  return (
    <div data-testid="ways-to-sign-in">
      <div style={{ display: "flex", alignItems: "center", gap: T.space.md, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 220px", minWidth: 0 }}>
          <div style={H()}>Ways to sign in</div>
          <div style={{ ...SUB(), marginTop: "3px" }}>The code from your school office always works. Google too, once you add it.</div>
        </div>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={open ? "ways-to-sign-in-more" : undefined}
          aria-label={`${open ? "Less" : "More"}: ways to sign in`}
          className="pressBtn os-state" data-testid="ways-to-sign-in-more-toggle"
          style={{ minHeight: px(T.floor.target), minWidth: px(T.floor.target), padding: `0 ${T.space.lg}`, borderRadius: T.radius.pill, cursor: "pointer",
            background: "transparent", border: `1px solid ${T.line.strong}`, color: T.content.primary, fontFamily: T.type.body, fontSize: "14px", fontWeight: 600 }}>
          {open ? "Less" : "More"}
        </button>
      </div>
      {open && <div id="ways-to-sign-in-more" style={{ marginTop: T.space.md }}><WaysToSignIn bare/></div>}
    </div>
  );
}

/**
 * A pupil's and a parent's Me (DESIGN_DIRECTION §5 Q4 (a), decided; slice 12): Appearance with Colours, Alerts and
 * quiet hours, Ways to sign in, and Sign out everywhere. No access list, no boundaries and no clearances: those were
 * forty rows of codes on a child's phone. A parent's lift club is on Family now (slice 24d), with a row here where
 * it was, drawn where it is live at her child's school as the panel was; her clearances appear once she drives:
 * once a yearly driver's declaration stands for her at one of her schools (GET /api/lifts/standing's
 * `declaration`, my_lift_standing()'s declaration_id, db/70), read by that row as the panel read it.
 */
function PersonaMe({ role, onSignOut, onNav, persona }) {
  const live = signedIn();
  const [declared, setDeclared] = useState(/** @type {Record<string, boolean>} */ ({}));
  const onDeclared = useCallback((/** @type {string} */ schoolId, /** @type {boolean} */ has) =>
    setDeclared((m) => (m[schoolId] === has ? m : { ...m, [schoolId]: has })), []);
  const drives = persona === "family" && Object.values(declared).some(Boolean);
  return (
    <div style={{ display: "grid", gap: "16px" }} data-testid="me-persona">
      <Appearance/>
      {canScore(role) && <PadSound/>}
      <AlertsHere/>
      <EmailHere/>
      {/* NOTIFICATIONS D20, D21: which alerts reach the phone, a parent's per child, and the quiet hours. */}
      <AlertPrefsSection role={role}/>
      {/* db/264: a boy with no email signs in with this phone and his PIN, and there is nothing here to add but a PIN of his own (db/267). */}
      {live && <Panel>{profile()?.user?.phone ? <div data-testid="phone-and-pin"><div style={H()}>Phone and PIN</div><div style={{ ...SUB(), marginTop: "3px" }}>{PHONE_ACCOUNT_HOW}</div><Suspense fallback={null}><MyPin/><MyGoogle/></Suspense></div> : <WaysToSignInRow/>}</Panel>}
      {live && onSignOut && !profile()?.user?.phone && <Panel><SignOutEverywhere onSignedOut={onSignOut}/></Panel>}
      {persona === "family" && <LiftClubMoved onOpen={onNav ? () => onNav("family") : undefined} onDeclared={onDeclared}/>}
      {drives && <MyClearancesSection role={role}/>}
    </div>
  );
}

function MeTab({ role, onSignOut, onNav }) {
  const persona = personaOf(role);
  if (persona) return <PersonaMe role={role} onSignOut={onSignOut} onNav={onNav} persona={persona}/>;
  return <StaffMe role={role} onSignOut={onSignOut} onNav={onNav}/>;
}

/**
 * Everybody else's Me (Q4 (a), slice 12), as a list of rows (slice 24d; Kameel: "The rows in a later slice"): who
 * you are here, then a row for each part, each opening its own page — your clearances near the top, then this
 * device, how you sign in, your alerts and your appointments — and "Where your access stops", which was a row
 * already. Each part is the one this screen drew before, whole: its control, its words and its test ids. A part's
 * reads are made when its page is open, never on the list.
 */
function StaffMe({ role, onSignOut, onNav }) {
  const me = profile();
  // Q16's one exception: a pupil outside the pupil's app (he also holds a staff
  // role) keeps his own row and the eighteen card here, or he would lose them.
  const keepConsent = keepsConsentInSettings(me?.assignments, personaOf(role));
  const [consentNonce, setConsentNonce] = useState(0);
  const consentChanged = () => setConsentNonce((n) => n + 1);
  const live = signedIn();
  const assignments = me?.assignments ?? [];
  // The row whose page is open, and the row to give focus back to on Back.
  const [open, setOpen] = useState(/** @type {string | null} */ (() => (phoneIsNext() ? "phone" : null)));
  useEffect(phoneOpened, []);
  // The second sign-in step's row: for a role it is for, once the server has an address set.
  const asked = live && !!whoIsAsked().asked;
  const [phones, setPhones] = useState(false);
  useEffect(() => {
    let off = false;
    if (asked) import("../lib/phoneStep.js").then((m) => m.addressSet()).then((on) => { if (!off) setPhones(on); }, () => {});
    return () => { off = true; };
  }, [asked]);
  const [cameFrom, setCameFrom] = useState(/** @type {string | null} */ (null));
  const closeRow = () => { setCameFrom(open); setOpen(null); };
  useBackCloses(!!open, closeRow, { name: "Me" });
  useEffect(() => {
    if (open) document.getElementById("settings-page-title")?.focus();
    else if (cameFrom) document.getElementById(`settings-row-${cameFrom}`)?.focus();
  }, [open, cameFrom]);
  const rows = [
    // Clearances near the top (Q4 (a)): what the school has checked, and when it will ask again.
    { id: "clearances", title: "My clearances", sub: "What the school has checked, and when it will ask again.",
      page: <MyClearancesSection role={role}/> },
    // Health monitoring's consent, its one-time ask and the eighteen card
    // moved whole to Family, on each child's file, and to the pupil's Me
    // (EXPERIENCE_PASS Q16, §1.6, decided 13 Nov). Nothing about them
    // changed but where they are found. A pupil who is not in the pupil's
    // app keeps his own here.
    keepConsent && { id: "health", title: "Health monitoring", sub: "Your own row, and what changes at eighteen.",
      page: <>
        <EighteenCard role={role} nonce={consentNonce} onChanged={consentChanged}/>
        <HealthConsentSection role={role} selfOnly nonce={consentNonce} onChanged={consentChanged}/>
      </> },
    { id: "appearance", title: "Appearance", sub: "Light, dark or the same as your phone, and colours, on this device.",
      page: <Appearance/> },
    canScore(role) && { id: "pad-sound", title: "Sound on the scoring pad", sub: "Off, taps, or taps and voice, on this device. Play a test sound.",
      page: <PadSound/> },
    // SCRBRD-140: the Google accounts on this account, and adding another.
    live && { id: "sign-in", title: "Ways to sign in", sub: "The code from your school office, and Google.",
      page: <Panel><WaysToSignIn/></Panel> },
    phones && { id: "phone", title: "Your phone", sub: "The touch that opens children's private records.",
      page: <Suspense fallback={null}><YourPhone onSignOut={onSignOut}/></Suspense> },
    // GA-I03: every sign-in this person holds, ended in one act.
    live && onSignOut && { id: "sign-out", title: "Sign out everywhere", sub: "Every phone, tablet and computer, at once.",
      page: <Panel><SignOutEverywhere onSignedOut={onSignOut}/></Panel> },
    // NOTIFICATIONS D20, D21: which alerts reach the phone, a parent's per child.
    { id: "alerts", title: "Alerts", sub: "Notices on this device, and what reaches your phone.",
      page: <><AlertsHere/><EmailHere/><AlertPrefsSection role={role}/></> },
    { id: "access", title: "My access", sub: "Every appointment you hold.",
      page: <Panel>
        <CardHead title="My access"
          sub="Every appointment you hold, as the database sees it. Revoking one takes effect on your next request, not your next sign-in; ask the school office if one is wrong."/>
        {assignments.length === 0
          ? <EmptyState icon="key-round" message={live ? "You hold no appointment yet. Your requests are answered by the school." : "Sign in to see your appointments."}/>
          : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: "10px" }}>
              {assignments.map((a) => {
                const rc = ROLES[a.role];
                return (
                  <div key={a.id} style={{ display: "flex", gap: "10px", alignItems: "flex-start", padding: "10px 12px", borderRadius: D.md,
                                           background: D.surf2 + "66", border: `1px solid ${D.border}` }}>
                    <div style={{ fontSize: "18px", lineHeight: 1, color: rc?.color || D.textPrimary }}>{rc?.icon ? <Icon name={rc.icon}/> : "•"}</div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: rc?.color || D.textPrimary }}>{rc?.label ?? a.role}</div>
                      <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textSecondary }}>{a.school ? (a.schoolName || "This school") : "Platform-wide — every school"}</div>
                      <div style={MONO()}>{[a.team && `side ${a.team}`, a.season, a.fixture && "one fixture"].filter(Boolean).join(" · ") || scopeNote(a.role)}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
      </Panel> },
  ].filter(Boolean);
  const shown = rows.find((r) => r && r.id === open);
  if (shown) return (
    <div style={{ display: "grid", gap: "16px" }} data-testid={`settings-page-${shown.id}`}>
      <div style={{ display: "flex", alignItems: "center", gap: T.space.md, flexWrap: "wrap" }}>
        <button type="button" onClick={closeRow} className="pressBtn os-state" data-testid="settings-page-back"
          aria-label="Back to Me"
          style={{ minHeight: px(T.floor.target), minWidth: px(T.floor.target), padding: `0 ${T.space.lg}`, borderRadius: T.radius.pill, cursor: "pointer",
            background: "transparent", border: `1px solid ${T.line.strong}`, color: T.content.primary, fontFamily: T.type.body, fontSize: "14px", fontWeight: 600 }}>
          <span aria-hidden="true">‹ </span>Me
        </button>
        <h2 id="settings-page-title" tabIndex={-1} style={{ ...H(), fontSize: "15px", margin: 0, outline: "none" }}>{shown.title}</h2>
      </div>
      {shown.page}
    </div>
  );
  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <Panel>
        <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" }}>
          <Avatar name={me?.user?.name || ROLES[role]?.label || "You"} size={48} color={ROLES[role]?.color || D.violet}/>
          <div style={{ minWidth: 0, flex: "1 1 auto", maxWidth: "calc(100% - 62px)", overflowWrap: "anywhere" }}>
            <div style={{ ...H(), fontSize: "15px" }}>{me?.user?.name || (live ? "Signed in" : "Not signed in")}</div>
            <div style={MONO()}>{me?.user?.email || (live ? "" : "Nothing on these screens is yours, and nothing is saved.")}</div>
          </div>
          {live ? <Badge color={D.emerald}>Signed in</Badge> : <StateLabel kind="demo" compact/>}
        </div>
      </Panel>

      {/* One row a part, each opening its own page (slice 24d). */}
      <Panel data-testid="settings-rows" sx={{ padding: "4px 16px" }}>
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {rows.map((r, i) => r && (
            <li key={r.id} style={{ borderTop: i ? `1px solid ${T.line.normal}` : "none" }}>
              <button type="button" id={`settings-row-${r.id}`} data-testid={`settings-row-${r.id}`} onClick={() => setOpen(r.id)}
                className="pressBtn os-state"
                style={{ width: "100%", minHeight: px(T.floor.target), display: "flex", alignItems: "center", gap: T.space.md, padding: `${T.space.sm} 0`,
                  background: "transparent", border: "none", cursor: "pointer", textAlign: "left", borderRadius: T.radius.md }}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ ...H(), display: "block" }}>{r.title}</span>
                  <span style={{ ...SUB(), display: "block", marginTop: "3px" }}>{r.sub}</span>
                </span>
                <span aria-hidden="true" style={{ ...T.role.body, color: T.content.secondary, flexShrink: 0 }}>›</span>
              </button>
            </li>
          ))}
        </ul>
      </Panel>

      {/* "Where your access stops", behind one link, in words: a row already, opened where it is. */}
      <BoundariesSection role={role}/>

      {/* SCRBRD-124: lift clubs — where she stands, and her yearly
          declaration — are on Family now (slice 24d): a parent on staff
          reaches Family beside his homes (PERSONA_NAV.family.alongside), and
          only a guardian arranges lifts. The row is drawn only where the
          module is live at his son's school, as the panel was. */}
      <LiftClubMoved onOpen={onNav ? () => onNav("family") : undefined}/>
    </div>
  );
}

// What each school holds on ME and when it lapses. Read under the identity
// policy: these rows are mine, and nobody else's appear here whatever my role.
function MyClearancesSection({ role }) {
  const rows = useLive("my_clearances", role).rows;
  // Text-safe halves: criticalText, never critical (fill only).
  const tone = { missing: T.semantic.criticalText, expired: T.semantic.criticalText, revoked: T.semantic.warning,
                 expiring: T.semantic.warning, current: T.semantic.positive };
  return (
    <Panel data-testid="my-clearances">
      <CardHead title="My clearances"
        sub="What the school has on record that it checked, and the date it will ask again. The office records these; if one is wrong, ask them. CSA's Safeguarding Policy asks every adult who works with children for a police clearance, the Children's Act register and the Sexual Offences Register, each within 24 months, and the Safeguarding Awareness Certificate every year."/>
      {rows.length === 0
        ? <EmptyState icon="id-card" message="Nothing recorded for you."/>
        : rows.map((r) => (
          <div key={r.id} style={{ display: "flex", alignItems: "center", gap: T.space.md, padding: `${T.space.sm} 0`, borderTop: `1px solid ${T.line.normal}` }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ ...T.role.body, color: T.content.primary, fontWeight: 600 }}>{r.kindLabel}</div>
              <div style={{ ...T.role.body, fontSize: `${T.floor.read}px`, color: T.content.secondary }}>{r.schoolName} · issued {r.issuedOn} · {r.status === "revoked" ? "revoked" : `lapses ${r.expiresOn}`}</div>
            </div>
            <span style={{ fontSize: `${T.floor.read}px`, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em",
                           padding: `${T.space.xs} ${T.space.sm}`, borderRadius: T.radius.pill,
                           border: `1px solid ${tone[r.status]}`, color: tone[r.status] }}>{r.status}</span>
          </div>
        ))}
    </Panel>
  );
}

// ══════════════════════════════════════════════════════
//  PASSPORT — where a boy's record may travel
// ══════════════════════════════════════════════════════
// A boy's record goes to another school only when his family names it. The
// list is what the server lets this person see — their own grants, or, for
// the office of a school named, the ones naming it (db/115: not its coaches,
// who open the passport itself on the boy's profile) — and the form is
// refused by the API for anyone who is not his family; the message below says
// so in its words.
/**
 * Whether a boy may be seen by accredited scouts. SCRBRD-055.
 *
 * The gate has always worked: scouting_candidates() inner-joins on
 * consent_state = 'granted', so a withdrawal and a decision never made both
 * fall out, and only a guardian can set it — scouting_consent_set() takes no
 * administrative override. What did not exist was anywhere to LOOK at it. A
 * consent the family who gave it cannot inspect, or change their mind about
 * without asking somebody to make an API call, is a consent in name.
 *
 * Drawn beside the passport consent because they are the same act on the same
 * child: naming who may see him. A boy with no row has made no decision, and
 * that reads as "not shown to scouts" rather than as a blank, because the two
 * are the same thing here — the join excludes both — and saying so is the
 * honest version.
 */
// REACH R-B (db/115): the decision is read by his family, the office at his
// school and his own side's coach, and by nobody else. The card lists only the
// boys whose decision this reader is shown, so that a team-mate's absent row
// is never drawn as "no decision recorded"; a reader shown none is told whose
// it is, rather than handed an empty list that reads as "nobody decided".
// The door's refusals, in words (db/122: a boy of eighteen records his own
// decision; under eighteen it is his guardian's).
// db/125 §5 (1) (Kameel, 30 Oct 2026; READERS Q1): from his eighteenth
// birthday his guardian gives no new yes, for his record or for scouts; her
// "no" and her taking a name back still count.
export const HE_IS_OF_AGE = "He is eighteen: he gives this consent himself.";
const SCOUTING_REFUSAL = {
  not_yet_eighteen: "You can decide this for yourself from your eighteenth birthday. Until then it is your parent's or guardian's decision.",
  // db/125 §5 (1): from his eighteenth birthday a guardian's yes is his to give.
  he_is_of_age: HE_IS_OF_AGE,
  not_a_consented_guardian: "Only his parent or guardian decides this, or the boy himself once he is eighteen. The school cannot decide it for a family.",
};
// `hisToSay` false: the reader is the boy, not yet eighteen, or one of the school's staff (`staff`). The standing is
// shown with whose decision it is, and no button they would be refused on.
function ScoutingConsentSection({ role, players: offered, hisToSay = true, staff = false }) {
  const [nudge, setNudge] = useState(0);
  const [said, setSaid] = useState("");
  const players = offered.filter((p) => readsScoutingOf(p));
  const read = useLive("scouting_consent", role, nudge), rows = read.rows;
  const decided = new Map(rows.map((r) => [r.playerId, r]));
  const set = async (playerId, granted) => {
    setSaid("");
    try { await api(`/api/players/${playerId}/scouting-consent`, { method: "POST", body: { granted } }); setNudge((n) => n + 1); }
    catch (e) { setSaid(SCOUTING_REFUSAL[e?.code] || e.message || "Refused."); }
  };
  // The boy himself, not yet eighteen: where it stands and who decides, in one line to him. Where the read can't
  // say (still asking, failed or covered), the standing is left unsaid.
  if (!hisToSay && !staff && players.length > 0) {
    return (
      <Panel sx={{ marginTop: "16px" }} data-testid="scouting-consent-section">
        <CardHead title="Seen by scouts"/>
        <CoveredWhere from={read} compact onRetry={() => setNudge((n) => n + 1)} testId="scouting-covered"/>
        {players.map((p) => {
          const c = decided.get(p.id);
          const known = !read.loading && !read.error && (!!c || !isCovered(read));
          return (
            <div key={p.id} data-testid={`scouting-consent-${p.id}`} style={{ fontFamily: D.body, fontSize: "13px", lineHeight: 1.5, color: D.textSecondary }}>
              <span data-testid="scouting-not-yet">
                {known && <span data-testid={`scouting-state-${p.id}`}>{c?.granted === true ? "Scouts can see your cricket record. " : "Scouts can't see your cricket record. "}</span>}
                Your parent or guardian decides this until you are 18.
              </span>
            </div>
          );
        })}
      </Panel>
    );
  }
  return (
    <Panel sx={{ marginTop: "16px" }} data-testid="scouting-consent-section">
      <CardHead title="Seen by scouts"
        sub="Only an accredited scout, only with a family's yes, and only ever the cricket record. A boy nobody has decided for is not shown — there is no default yes here."/>
      {said && <div role="alert" style={{ fontFamily: D.body, fontSize: "12px", color: textOn(D.rose), marginBottom: "8px" }}>{said}</div>}
      {players.length > 0 && <CoveredWhere from={read} compact onRetry={() => setNudge((n) => n + 1)} testId="scouting-covered"/>}
      {players.length === 0
        ? <EmptyState icon="telescope" message={offered.length === 0 ? "No player to decide for."
            : "Not yours to see. A boy's scouting decision is read by his family, his school's office and his own coach."}/>
        : players.map((p) => {
            const c = decided.get(p.id);
            const on = c?.granted === true;
            return (
              <div key={p.id} data-testid={`scouting-consent-${p.id}`}
                   style={{ display: "flex", alignItems: "center", gap: "10px", padding: "8px 0", borderTop: `1px solid ${D.border}` }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textPrimary, fontWeight: 600 }}>{p.name}</div>
                  <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted }}>
                    {c ? `${c.lapsed ? "lapsed: the link of the person who said yes has ended" : c.state} ${c.decidedAt ?? ""}${c.decidedBy ? ` · ${c.decidedBy}` : ""}`.trim() : isCovered(read) ? <CoveredField from={read}/> : "no decision recorded"}
                  </div>
                </div>
                <span data-testid={`scouting-state-${p.id}`}
                      style={{ fontFamily: D.mono, fontSize: "12px", textTransform: "uppercase",
                               color: on ? textOn(D.emerald) : D.textMuted }}>
                  {on ? "shown to scouts" : "not shown"}
                </span>
                {hisToSay && <Btn variant="ghost" onClick={() => set(p.id, !on)} data-testid={`scouting-toggle-${p.id}`}>
                  {on ? "Withdraw" : "Allow"}
                </Btn>}
              </div>
            );
          })}
      {!hisToSay && players.length > 0 && (
        <div data-testid="scouting-not-yet" style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, marginTop: "8px" }}>{SCOUTING_REFUSAL.not_a_consented_guardian}</div>
      )}
    </Panel>
  );
}

const PASSPORT_NONE = {
  family: "No school has been named.",
  office: "No family has named your school.",
  none: "Not yours to see. Where a boy's record may travel is read by his family and by the office of the school it names.",
};
// db/124: a family names his own province's union or CSA Schools, never another's.
export const PASSPORT_NOT_HIS_UNION = "That union is not his. A family names the union of his school's province, or CSA Schools.";
// db/124 §6 Q4 (Kameel, 30 Oct 2026): a school, his own provincial union or
// CSA Schools; a club or an academy is not offered, and is refused, until
// Kameel decides on them.
export const PASSPORT_NOT_A_SCHOOL = "A club or an academy can't be named yet. Name a school, his own provincial union or CSA Schools.";
export const PASSPORT_WHO_MAY_BE_NAMED = "You can name a school, his own provincial union or CSA Schools. Clubs and academies can't be named yet.";
// A row naming what may no longer be named (a club, or a union that is no
// longer his): it opens nothing, and his family may take it back.
const PASSPORT_REFUSED_ROW = " · no longer opens his record: only a school, his own provincial union or CSA Schools can be named. His family can take this name back.";
// db/124 (Kameel, 29 Oct 2026: "Named selectors and the schools cricket
// manager only, every read logged"): who at a union opened his passport.
const UNION_READS_NONE = "No union has opened his passport.";
// The withdraw route answers 403 when nothing was withdrawn (db/122 §1d).
export const PASSPORT_WITHDRAW_REFUSED = "That name was not taken back. Only his family, on a link the school has verified and that is still open, can take a school's name back, and it may already have been taken back.";

// Settings → Passport is offered only to somebody whose own record it is (a boy outside the pupil's app, one who has
// left): as his Me draws it, so under eighteen he reads it and is offered nothing the server would refuse him.
function OwnPassport({ role }) {
  const mine = [...ownRecordsOf()];
  const { rows: consents } = useLive("consents", role);
  return <PassportTab role={role} only={mine.map((id) => ({ id }))} self
    ofAge={consents.some((c) => mine.includes(c.playerId) && c.relation === "self" && c.adult === true)}/>;
}

// `only` (step 4 P7d): the family app opens this on ONE child's Family card,
// and narrows the players offered and the grants listed to that child. The
// server decides as it always has; this only keeps a child's card about him.
// `self` (a boy's own Me): his record is the one chosen, and `ofAge`, the
// server's word, says whether the naming and the scouts' yes are his to give.
// An empty list is said as the reader's (db/115): the family has named no
// school, no family has named the office's school, or it is not his to see.
function PassportTab({ role, only = null, self = false, ofAge = false }) {
  const [nudge, setNudge] = useState(0);
  const [schools, setSchools] = useState([]);
  const [playerId, setPlayerId] = useState(self ? only?.[0]?.id ?? "" : "");
  const [schoolId, setSchoolId] = useState("");
  const [said, setSaid] = useState("");
  const staff = !!only && !only.some((c) => decidesFor(c.id));
  const hisToSay = !staff && (!self || ofAge);
  const { rows: allPlayers } = useLive("players", role);
  const onlyIds = only ? new Set(only.map((c) => c.id)) : null;
  const players = onlyIds ? allPlayers.filter((p) => onlyIds.has(p.id)) : allPlayers;
  const consents = useLive("passport_consents", role, nudge), rows = consents.rows.filter((r) => !onlyIds || onlyIds.has(r.playerId));
  // Who at a union looked (db/124): his family's alone, so drawn for a family,
  // a guardian's and the boy's own on his self-access link alike (S4 Q1). A
  // selector's list appearances (db/125 'list') are grouped per reader per SA
  // day with a count; an opened passport and a name-only read stay a line each.
  const unionReads = useLive("passport_union_reads", role, nudge).rows.filter((r) => !onlyIds || onlyIds.has(r.playerId));
  const forFamily = passportConsentReader() === "family";
  const nameOf = (id) => players.find((p) => p.id === id)?.name ?? rows.find((r) => r.playerId === id)?.name ?? "His record";
  // What may be named for THIS boy (db/124 §6 Q4): every school, his own
  // provincial union and CSA Schools, read from the server's own test, so the
  // list offers nothing the grant would refuse. Read again for each boy.
  useEffect(() => {
    let off = false;
    setSchools([]); setSchoolId("");
    if (!playerId) return () => { off = true; };
    api(`/api/read/passport_recipients?playerId=${encodeURIComponent(playerId)}`)
      .then((r) => { if (!off && r?.rows) setSchools(r.rows); }).catch(() => {});
    return () => { off = true; };
  }, [playerId]);
  const chosenKind = schools.find((s) => s.id === schoolId)?.kind;
  // A pupil's own record (his self-access link): under eighteen his guardian
  // decides where it travels; from eighteen he does (db/122, Kameel 29 Oct
  // 2026: "Under eighteen, only his guardian; at eighteen, he does it
  // himself"). The server decides; this only says so in words.
  const ownRecords = ownRecordsOf();
  const OWN_RECORD_WORDS = "Until you are eighteen, your parent or guardian decides which school your record goes to. You can take a school's name back yourself at any time. From your eighteenth birthday you decide both.";
  const grant = async () => {
    setSaid("");
    try { await api("/api/passport/consent", { method: "POST", body: { playerId, schoolId } }); setSchoolId(""); setNudge((n) => n + 1); }
    catch (e) {
      setSaid(e?.code === "not_his_union" || e?.message === "not_his_union" ? PASSPORT_NOT_HIS_UNION
        : e?.code === "not_a_school" || e?.message === "not_a_school" ? PASSPORT_NOT_A_SCHOOL
        : e?.code === "he_is_of_age" || e?.message === "he_is_of_age" ? HE_IS_OF_AGE
        : ownRecords.has(playerId) && e?.status === 403 ? OWN_RECORD_WORDS : (e.message || "Refused."));
    }
  };
  // Nothing withdrawn is answered 403 (db/122 §1d), so it is said, and the
  // list is read again in case the row has changed under the reader.
  const withdraw = async (id) => {
    setSaid("");
    try { await api(`/api/passport/consent/${id}/withdraw`, { method: "POST" }); setNudge((n) => n + 1); }
    catch (e) { setSaid(e?.status === 403 ? PASSPORT_WITHDRAW_REFUSED : (e.message || "Refused.")); setNudge((n) => n + 1); }
  };
  // §3.5: 44px to tap (T.floor.target); the two selects were 34 tall (the parent's Consents, slice 6).
  // Slice 24d review: the field edge is the one the app's fields use (T.content.tertiary, 3:1 and more on every
  // surface, both themes), and each select shrinks to the width it is given and wraps under the other, so it fits a
  // pupil's Me at 320 and at 200% zoom as well as Settings.
  const sel = { minHeight: px(T.floor.target), background: D.surf2, border: `1px solid ${T.content.tertiary}`, borderRadius: D.sm, padding: "7px 10px", fontFamily: D.body, fontSize: T.role.control.fontSize, color: D.textPrimary,
                flex: "1 1 12rem", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", textOverflow: "ellipsis" };
  const open = rows.filter((r) => !r.withdrawnAt), closed = rows.filter((r) => r.withdrawnAt);
  return (
    <>
      <Panel data-testid="passport-tab">
      <CardHead title={self ? "Share my record" : "Share his record"}
        sub="A boy's cricket record stays with his school until his family names another school, his provincial union or CSA Schools. Only his cricket record travels: nothing medical, no files, no notes. At a union only its named selectors and schools cricket manager open it, and each time is listed here. A family can take a name back at any time."/>
      {hisToSay && <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", marginBottom: "12px" }}>
        {!self && <select value={playerId} onChange={(e) => setPlayerId(e.target.value)} aria-label="Which player" style={sel}>
          <option value="">Which player?</option>
          {players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>}
        <select value={schoolId} onChange={(e) => setSchoolId(e.target.value)} aria-label="Which school" style={sel}>
          <option value="">{playerId ? "Which school or union?" : "Choose a player first"}</option>
          {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <Btn onClick={grant} disabled={!playerId || !schoolId}>
          {chosenKind === "union" ? "Name his union" : chosenKind === "federation" ? "Name CSA Schools" : "Name this school"}
        </Btn>
      </div>}
      {hisToSay && <div data-testid="passport-who-may-be-named" style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, marginBottom: "8px" }}>{PASSPORT_WHO_MAY_BE_NAMED}</div>}
      {ownRecords.has(playerId) && (
        <div data-testid="passport-own-record" style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, marginBottom: "8px" }}>{OWN_RECORD_WORDS}</div>
      )}
      {said && <div role="alert" style={{ fontFamily: D.body, fontSize: "12px", color: textOn(D.rose), marginBottom: "8px" }}>{said}</div>}
      <CoveredWhere from={consents} compact onRetry={() => setNudge((n) => n + 1)} testId="passport-consents-covered"/>
      {rows.length === 0
        ? !isCovered(consents) && <EmptyState icon="stamp" message={PASSPORT_NONE[passportConsentReader() ?? "none"]}/>
        : [...open, ...closed].map((r) => (
          <div key={r.id} data-testid={`passport-consent-${r.id}`} style={{ display: "flex", alignItems: "center", gap: "10px", padding: "8px 0", borderTop: `1px solid ${D.border}`, opacity: r.withdrawnAt ? 0.6 : 1 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textPrimary, fontWeight: 600 }}>{r.name} → {r.toSchoolName ?? "a school"}</div>
              <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted }}>named {day(r.grantedAt)}{r.withdrawnAt ? ` · withdrawn ${day(r.withdrawnAt)}` : ""}{r.lapsed ? " · lapsed: the link of the person who named it has ended, so the school no longer opens his record. His family can name it again." : ""}{r.refused ? PASSPORT_REFUSED_ROW : ""}</div>
            </div>
            {r.lapsed && <span data-testid={`passport-lapsed-${r.id}`} style={{ fontFamily: D.mono, fontSize: "12px", textTransform: "uppercase", color: D.textMuted }}>lapsed</span>}
            {r.withdrawnAt
              ? <span style={{ fontFamily: D.mono, fontSize: "12px", textTransform: "uppercase", color: D.textMuted }}>withdrawn</span>
              : decidesFor(r.playerId) && <Btn variant="ghost" onClick={() => withdraw(r.id)}>Withdraw</Btn>}
          </div>
        ))}
      {forFamily && (
        <div data-testid="passport-union-reads" style={{ borderTop: `1px solid ${D.border}`, marginTop: "8px", paddingTop: "8px" }}>
          <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textPrimary, fontWeight: 600, marginBottom: "4px" }}>Who at a union looked</div>
          {unionReads.length === 0
            ? <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted }}>{UNION_READS_NONE}</div>
            : unionReadLines(unionReads).map((l, i) => (
              <div key={`${l.playerId}-${l.kind}-${l.readAt}-${i}`} data-testid={`passport-union-read-${l.playerId}`} data-kind={l.kind}
                   style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, padding: "2px 0" }}>
                {nameOf(l.playerId)}: {unionReadWords(l)}
              </div>
            ))}
        </div>
      )}
      </Panel>
      <ScoutingConsentSection role={role} players={players} hisToSay={hisToSay} staff={staff}/>
    </>
  );
}

// ══════════════════════════════════════════════════════
//  SCHOOL — what is on record for each school I belong to
// ══════════════════════════════════════════════════════
// This used to draw one hard-coded institution — altitude, climate, a founding
// year — whoever was signed in, with a version number that was never true and
// an "Edit Config" button wired to nothing. Every figure here is a live row
// this person may read, per school they actually belong to.
function SchoolTab({ role, users, players, staff, coaches, canAudit, onNav }) {
  const me = profile();
  const live = signedIn();
  const sportsState = useSports();
  // Switched off is hidden (Kameel, 13 Nov 2026): the sports and the modules
  // drawn here are the ones on for this person. The Modules screen, where a
  // school throws the switches, still lists every one.
  const sports = sportsOn(sportsState?.sports);
  const features = useRows("my_features", role);
  const schools = useMemo(() => {
    const m = new Map();
    for (const a of me?.assignments ?? []) if (a.school) m.set(a.school, { id: a.school, name: a.schoolName || "This school", roles: new Set() });
    for (const a of me?.assignments ?? []) if (a.school) m.get(a.school).roles.add(a.role);
    if (m.size === 0) {
      // Demonstration, or a platform-wide key: the schools are whichever ones
      // the rows this person may read belong to.
      for (const p of players) if (p.school && !m.has(p.school)) m.set(p.school, { id: p.school, name: p.schoolName || p.school, roles: new Set() });
    }
    return [...m.values()];
  }, [me, players]);
  const platformWide = (me?.assignments ?? []).some((a) => !a.school);
  const modulesOn = features.filter((f) => f.kind === "module" && f.enabled);

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      {schools.length === 0
        ? <Panel><EmptyState icon="school" message={live ? "You belong to no school yet." : "Sign in to see your schools."}/></Panel>
        : schools.map((s) => {
          const at = (rows) => rows.filter((r) => r.school === s.id);
          const teams = [...new Set(at(players).map((p) => p.team).filter(Boolean))].sort();
          return (
            <Panel key={s.id}>
              <CardHead title={s.name}
                sub={s.roles.size ? `You are ${[...s.roles].map((r) => ROLES[r]?.label ?? r).join(", ")} here.` : platformWide ? "Reached through a platform-wide key." : undefined}
/>
              <MetricGroup min={130}>
                <Metric label="Players" value={at(players).length} size="sm" sub={`${teams.length} side${teams.length === 1 ? "" : "s"}`}/>
                <Metric label="Coaches" value={at(coaches).length} size="sm"/>
                <Metric label="Staff" value={at(staff).length} size="sm"/>
                <Metric label="Accounts" value={at(users).length} size="sm" sub="can sign in"/>
              </MetricGroup>
              {/* The sides the school fields (db/242): its keepers' list, and to anybody else the codes on the roster, as before. */}
              <SchoolSides live={live} schoolId={s.id} role={role} players={players} onNav={onNav} fallback={teams.length > 0 ? (
                <div style={{ marginTop: "12px" }}>
                  <div style={{ ...EYEBROW(), marginBottom: "6px" }}>Sides</div>
                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                    {teams.map((t) => <Badge key={t} color={D.indigo}>{t}</Badge>)}
                  </div>
                </div>
              ) : null}/>
              {/* The season (db/240): who is over his side's age group, and the side suggested. */}
              {live && holdsCapability(role, "player.age.read") && <SeasonMoves schoolId={s.id} role={role}/>}
              {/* PUBLIC_DATA C4: names off per age group. Drawn only when the
                  read says this reader may change it (broadcast.publish,
                  school-wide); public_names_off_set() decides again. */}
              {live && holdsCapability(role, "broadcast.publish") && <NamesOffPanel schoolId={s.id}/>}
              {/* The listing switch (db/82): drawn for anybody the read lets see it,
                  and disabled, with the reason, for one who may not change it. */}
              {live && holdsCapability(role, "broadcast.publish") && <ListingPanel schoolId={s.id}/>}
            </Panel>
          );
        })}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", gap: "16px" }}>
        <Panel>
          <CardHead title="Sports" sub="What the platform has granted, and how much of each is in use — a sport that is on and empty is not the same as one adopted."/>
          {sports.length === 0
            ? <EmptyState icon="bat" message={live ? "No sport has been granted." : "Sign in to see granted sports."}/>
            : sports.map((sp) => (
              <div key={sp.code} style={{ display: "flex", alignItems: "center", gap: "10px", padding: "7px 0", borderTop: `1px solid ${D.border}` }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textPrimary, fontWeight: 600 }}>{sp.label ?? sp.code}</div>
                  <div style={MONO()}>{sp.engine ? `${sp.engine} engine` : "no scoring engine"} · {sp.fixtures ?? 0} fixture{sp.fixtures === 1 ? "" : "s"}</div>
                </div>
                <Badge color={D.emerald}>On</Badge>
              </div>
            ))}
        </Panel>
        <Panel>
          <CardHead title="Modules" sub="What is switched on for you, resolved across every school you belong to: off at any of them is off, and is not listed. The Modules screen is where a school changes this."/>
          {modulesOn.length === 0
            ? <EmptyState icon="puzzle" message={live ? "Nothing to show." : "Sign in to see your modules."}/>
            : (
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }} data-testid="settings-modules-on">
                {modulesOn.map((f) => <Badge key={f.key} color={D.emerald}>{f.label ?? f.key}</Badge>)}
              </div>
            )}
        </Panel>
      </div>

      <OpenCeiling/>

      {/* SCRBRD-124: the school's lift policy, signed or withdrawn by the
          principal (the second of the two keys). Drawn for transport.lift.policy. */}
      <LiftPolicyPanel/>
      {/* SCRBRD-124 phase 2 (db/76): the lift records due for purge, pressed
          by the office (transport.lift.oversee), never by a job. */}
      <LiftPurgePanel/>

      {canAudit && <AuditSection role={role} users={users} players={players}/>}

      <Panel>
        <CardHead title="This build" sub="What is running, and where it is pointed."/>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: "10px" }}>
          {[
            ["SCRBRD", `v${pkg.version}`],
            ["Data", live ? "Live — your school's database" : "Demo — nothing is saved"],
            ["Roles known", String(Object.values(ROLE_FAMILIES).flat().length)],
            ["Capabilities", String(new Set(Object.values(ROLE_CAPABILITIES).flat()).size)],
          ].map(([l, v]) => (
            <div key={l} style={{ padding: "8px 10px", borderRadius: D.sm, background: D.surf2 + "66", border: `1px solid ${D.border}` }}>
              <div style={EYEBROW()}>{l}</div>
              <div style={{ fontFamily: D.mono, fontSize: "12px", color: D.textPrimary, marginTop: "3px" }}>{v}</div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

// WHO READ WHAT, and who had support access. The school's own record, drawn
// for whoever holds audit.read there: the question a parent asks the office,
// and the office can now answer from this screen rather than from the
// database. The API filters every row to the reader's school.
//
// FOR ONE CHILD (docs/pilot/WHO_READ_RUNBOOK.md step 3): the office finds the
// child by name among the players it already reads, and the list becomes the
// log's per-child answer, GET /api/read/access_log?playerId=<child>. The
// server decides again (audit.read at the school, this school's rows only),
// hides every safeguarding read (db/57), and puts the asking itself on the
// record, naming the child. The picker is drawn inside this section only,
// which only an audit.read holder is drawn; it adds no name the reader's own
// players read did not already hold. Nothing here is on a public page.
function AuditSection({ role, users = [], players = [] }) {
  const [child, setChild] = useState(/** @type {{id: string, name: string, team: string | null} | null} */ (null));
  const log = useLive("access_log", role, 0, child ? { playerId: child.id } : null);
  // The server answers for the child alone; held to it here as well, so a
  // demonstration's rows (or a stale answer while the next arrives) never
  // show another child's reads under his name.
  const reads = child ? log.rows.filter((r) => (r.recordIds ?? []).includes(child.id)) : log.rows;
  const roleOf = useMemo(() => new Map(users.map((u) => [u.id, ROLES[u.role]?.label ?? u.role])), [users]);
  const [nonce, setNonce] = useState(0);
  const sessions = useRows("support_access", role, nonce);
  // The office may end a session early — the school does not have to trust the
  // platform to leave. Same capability support_access_end() checks; courtesy only.
  const canEnd = holdsCapability(role, "user.role.assign");
  const [endSaid, setEndSaid] = useState({});
  const endSession = async (s) => {
    setEndSaid((m) => ({ ...m, [s.id]: "" }));
    try {
      const r = await api(`/api/support/access/${s.id}/end`, { method: "POST" });
      if (r?.note === "already_ended") setEndSaid((m) => ({ ...m, [s.id]: "It had already been ended." }));
    } catch (e) {
      const code = e?.code || e?.message;
      setEndSaid((m) => ({ ...m, [s.id]: code === "not_permitted"
        ? "Only someone who makes appointments at this school can end a session."
        : `The server refused: ${code ?? "unreachable"}.` }));
    }
    setNonce((n) => n + 1);
  };
  const recent = child ? reads : reads.slice(0, 40);
  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <Panel data-testid="who-read">
        <CardHead title="On the record: who read what"
          sub="Every read of a restricted field — a date of birth, a clinical note — and every read made from outside the school. What was actually received, not what was asked for."/>
        <ChildPicker players={players} child={child} onPick={setChild}/>
        <p data-testid="who-read-count" aria-live="polite" style={{ fontFamily: D.body, fontSize: "13px", color: D.textSecondary, margin: "0 0 10px" }}>
          {log.loading ? "Reading the record…"
            : recent.length === 0 && isCovered(log) ? ""
            : log.error ? "The record could not be read just now. Choose the child again, or reload the page."
            : child ? `${reads.length} ${reads.length === 1 ? "read" : "reads"} about ${child.name}, newest first. Safeguarding reads are never listed here, and this question is itself on the record.`
            : `The ${recent.length} newest reads across the school. Find a child above for his reads alone.`}
        </p>
        {!log.loading && <CoveredWhere from={log} compact testId="who-read-covered"/>}
        {log.loading || log.error || (recent.length === 0 && isCovered(log)) ? null : recent.length === 0
          ? <EmptyState icon="book-open" message={child ? `Nothing restricted about ${child.name} has been read.` : "Nothing restricted has been read yet."}/>
          : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr style={{ background: D.surf2 }}>
                  <TH>Who</TH><TH>What</TH><TH align="center">Records</TH><TH>Fields</TH><TH align="center">How</TH><TH align="center">When</TH>
                </tr></thead>
                <tbody>
                  {recent.map((r) => (
                    <tr key={r.id} data-testid="who-read-row" data-resource={r.resource} style={{ borderTop: `1px solid ${D.border}` }}>
                      <TD>{r.personName ?? "—"}{roleOf.get(r.personId) ? <span style={{ color: D.textSecondary }}> · {roleOf.get(r.personId)}</span> : null}</TD>
                      <TD mono>{r.resource}</TD>
                      <TD align="center" mono>{r.recordCount}</TD>
                      <TD mono>{(r.fields ?? []).join(", ") || "—"}</TD>
                      <TD align="center">
                        {r.supportAccessId ? <Badge color={D.amber}>Support</Badge> : r.platformWide ? <Badge color={D.violet}>Platform</Badge> : <Badge color={D.textMuted}>Own school</Badge>}
                      </TD>
                      <TD align="center" mono title={r.occurredAt ? new Date(r.occurredAt).toLocaleString() : undefined}>
                        {ago(r.occurredAt)}{child && r.occurredAt ? <div>{whenWords(r.occurredAt)}</div> : null}
                      </TD>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </Panel>
      <Panel data-testid="school-support-access">
        <CardHead title="Support access"
          sub="When the platform reached this school as one of its own roles: who, why, for how long, and who ended it. A session stops by itself within its minutes; the office can end one sooner."/>
        {sessions.length === 0
          ? <EmptyState icon="life-buoy" message="No support session has reached this school."/>
          : sessions.map((s) => (
            <div key={s.id} style={{ display: "flex", alignItems: "center", gap: "10px", padding: "8px 0", borderTop: `1px solid ${D.border}`, flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: "200px" }}>
                <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textPrimary, fontWeight: 600 }}>{s.actorName ?? "Platform support"} as {ROLES[s.role]?.label ?? s.role}</div>
                <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textSecondary }}>{s.reason}</div>
                <div style={MONO()}>began {ago(s.startedAt)} · {s.endedAt ? `ended ${ago(s.endedAt)}${s.endedByName ? ` by ${s.endedByName}` : ""}` : s.live ? `until ${new Date(s.expiresAt).toLocaleTimeString()}` : "expired"}</div>
              </div>
              <Badge color={s.live ? D.amber : D.textMuted}>{s.live ? "Live now" : "Over"}</Badge>
              {s.live && canEnd && <Btn size="sm" variant="danger" onClick={() => endSession(s)} data-testid="school-support-end">End now</Btn>}
              {endSaid[s.id] && <div role="alert" style={{ flexBasis: "100%", fontFamily: D.body, fontSize: "12px", color: D.roseText }}>{endSaid[s.id]}</div>}
            </div>
          ))}
      </Panel>
    </div>
  );
}

/** "4 Nov 2026, 14:02" on the school's clock: the date the office writes in its answer. @param {string} t */
const whenWords = (t) => new Date(t).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

// THE CHILD PICKER for "who read my child's record?": a name search over the
// players this reader already reads, at most eight answers, each a 44px
// choice; the chosen child is said, with the way back to the whole school.
// No name is fetched for it and none is drawn before two letters are typed.
function ChildPicker({ players, child, onPick }) {
  const [q, setQ] = useState("");
  // The control that was pressed goes away (a choice, then "Back"): focus moves to
  // the one that replaces it, never to the page's top (WCAG 2.4.3). Not on first draw.
  const moved = useRef(false);
  const next = useRef(/** @type {HTMLElement | null} */ (null));
  useEffect(() => { if (moved.current) next.current?.focus(); }, [child]);
  const pick = (/** @type {any} */ c) => { moved.current = true; onPick(c); };
  const term = q.trim().toLowerCase();
  const found = term.length < 2 ? [] : players.filter((p) => String(p.name ?? "").toLowerCase().includes(term))
    .sort((a, b) => String(a.name).localeCompare(String(b.name))).slice(0, 8);
  const choice = { minHeight: "44px", padding: "0 14px", background: "transparent", color: D.textPrimary, border: `1px solid ${D.border}`,
    borderRadius: D.md, cursor: "pointer", fontFamily: D.body, fontSize: "14px", textAlign: "left" };
  if (child) {
    return (
      <div data-testid="who-read-child" style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", marginBottom: "10px" }}>
        <span style={{ fontFamily: D.body, fontSize: "14px", color: D.textPrimary, fontWeight: 600 }}>
          This child: {child.name}{child.team ? ` · ${child.team}` : ""}
        </span>
        <button type="button" className="os-state" data-testid="who-read-clear" ref={next} onClick={() => { pick(null); setQ(""); }} style={choice}>
          Back to the whole school
        </button>
      </div>
    );
  }
  return (
    <div style={{ marginBottom: "10px", maxWidth: "520px" }}>
      <label htmlFor="who-read-search" style={{ display: "block", fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textMuted,
        letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: "5px" }}>Find a child by name</label>
      <input id="who-read-search" data-testid="who-read-search" ref={next} type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off"
        aria-describedby="who-read-search-hint"
        style={{ width: "100%", minHeight: "44px", padding: "0 12px", background: D.surf2, border: `1px solid ${D.border}`, borderRadius: D.md,
          color: D.textPrimary, fontFamily: D.body, fontSize:T.role.control.fontSize, boxSizing: "border-box" }}/>
      <div id="who-read-search-hint" aria-live="polite" style={{ fontFamily: D.body, fontSize: "12px", color: D.textSecondary, marginTop: "4px" }}>
        {term.length < 2 ? "Type two letters or more of his name."
          : found.length ? `${found.length} ${found.length === 1 ? "match" : "matches"}${found.length === 8 ? " shown; type more to narrow them" : ""}.`
          : "No child of this school by that name."}
      </div>
      {found.length > 0 && (
        <ul aria-label="Children who match" style={{ listStyle: "none", margin: "8px 0 0", padding: 0, display: "grid", gap: "6px" }}>
          {found.map((p) => (
            <li key={p.id}>
              <button type="button" className="os-state" data-testid={`who-read-option-${p.id}`} onClick={() => pick({ id: p.id, name: p.name, team: p.team ?? null })}
                style={{ ...choice, width: "100%" }}>
                {p.name}{p.team ? <span style={{ color: D.textSecondary }}> · {p.team}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// THE OPEN BAND'S CEILING. The platform's directive limits a pace bowler by
// age band and leaves Open alone: U17 and U18 play Open at school level, and
// an Open club side may field grown men. A high school may still put its own
// line under its schoolboys, and this is where it says so.
function OpenCeiling() {
  const schools = schoolsWhere("player.workload.manage");
  const [schoolId, setSchoolId] = useState(schools[0]?.id ?? "");
  const [spell, setSpell] = useState("");
  const [dayCap, setDayCap] = useState("");
  const [said, setSaid] = useState("");
  const [done, setDone] = useState("");
  if (schools.length === 0) return null;
  const save = async () => {
    setSaid(""); setDone("");
    try {
      const r = await api("/api/bowling-ceiling", { method: "POST", body: {
        schoolId,
        maxOversPerSpell: spell === "" ? null : Number(spell),
        maxOversPerDay: dayCap === "" ? null : Number(dayCap),
      } });
      setDone(`Set: ${r.maxOversPerSpell ?? "no"} per spell, ${r.maxOversPerDay ?? "no"} per day.`);
    } catch (e) { setSaid(ceilingWords(e)); }
  };
  return (
    <Panel data-testid="open-ceiling">
      <CardHead title="Open-band bowling ceiling"
        sub="The junior directives cap a pace bowler by age band. Open carries none, because U17 and U18 play Open division. A school may put its own line under them anyway. Leave a field empty to set no limit of that kind."/>
      <div style={{ maxWidth: "520px" }}>
        {schools.length > 1 && <Select label="School" value={schoolId} onChange={setSchoolId}
          options={schools.map((s) => ({ value: s.id, label: s.name }))}/>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
          <Input label="Overs per spell" value={spell} onChange={setSpell} type="number" placeholder="e.g. 7"/>
          <Input label="Overs per day" value={dayCap} onChange={setDayCap} type="number" placeholder="e.g. 18"/>
        </div>
        {said && <div role="alert" data-testid="ceiling-said" style={{ fontFamily: D.body, fontSize: "12px", color: textOn(D.rose), marginBottom: "8px" }}>{said}</div>}
        {done && <div role="status" data-testid="ceiling-done" style={{ fontFamily: D.body, fontSize: "12px", color: textOn(D.emerald), marginBottom: "8px" }}>{done}</div>}
        <Btn size="sm" onClick={save} disabled={!schoolId || (spell === "" && dayCap === "")}>Set the ceiling</Btn>
      </div>
    </Panel>
  );
}

// ══════════════════════════════════════════════════════
//  ROADMAP — against what is actually built
const priCol = (p) => p === "high" ? D.rose : p === "medium" ? D.amber : D.sky;
const catCol = (c) => c === "AI & Analysis" ? D.violet : c === "Integrations" ? D.teal : c === "Comms" ? D.indigo : c === "Fitness" ? D.emerald : D.orange;

function RoadmapTab() {
  const [only, setOnly] = useState("");
  const counts = Object.fromEntries(["shipped", "partial", "planned"].map((s) => [s, UPGRADES.filter((u) => u.status === s).length]));
  return (
    <div>
      <Panel sx={{ marginBottom: "16px" }}>
        <CardHead title="Platform roadmap" sub="Every shipped item names the walk that covers it, and a test checks that walk exists and is registered to run — so the claim falls over in the suite rather than quietly on this page. Priority is an opinion and survives as a tint."/>
        <MetricGroup min={130}>
          {["shipped", "partial", "planned"].map((s) => (
            <button key={s} onClick={() => setOnly(only === s ? "" : s)} aria-pressed={only === s}
                    style={{ textAlign: "left", background: only === s ? STATUS_TONE[s] + "14" : "transparent", border: `1px solid ${only === s ? STATUS_TONE[s] + "55" : D.border}`, borderRadius: D.md, padding: "8px 10px", cursor: "pointer" }}>
              <Metric label={STATUS_LABEL[s]} value={counts[s]} size="sm" tone={STATUS_TONE[s]}/>
            </button>
          ))}
        </MetricGroup>
      </Panel>
      {["shipped", "partial", "planned"].filter((s) => !only || s === only).map((st) => (
        <div key={st} style={{ marginBottom: "20px" }} data-testid={`roadmap-${st}`}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px", flexWrap: "wrap" }}>
            <Badge color={STATUS_TONE[st]}>{STATUS_LABEL[st]}</Badge>
            <span style={MONO()}>{counts[st]} items</span>
            {st === "partial" && <span style={SUB()}>— the data is built and permission-scoped; no screen reads it yet</span>}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(280px,1fr))", gap: "10px" }}>
            {UPGRADES.filter((u) => u.status === st).map((up) => (
              <Panel key={up.id} sx={{ padding: "14px", border: `1px solid ${STATUS_TONE[st]}22`, borderLeft: `3px solid ${priCol(up.priority)}` }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px", marginBottom: "6px" }}>
                  <div style={{ fontFamily: D.body, fontSize: "13px", fontWeight: 600, color: D.textPrimary, flex: 1 }}>{up.title}</div>
                  <Badge color={catCol(up.category)}>{up.category}</Badge>
                </div>
                <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textSecondary, lineHeight: 1.5, marginBottom: "10px" }}>{up.desc}</div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <div style={MONO()}>
                    {up.priority} priority · effort <span style={{ color: up.effort === "Low" ? D.emerald : up.effort === "Medium" ? D.amber : textOn(D.rose) }}>{up.effort}</span>
                  </div>
                  <span style={{ fontFamily: D.mono, fontSize: "12px", color: STATUS_TONE[st] }}>{STATUS_LABEL[st]}</span>
                </div>
              </Panel>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// PassportTab (with ScoutingConsentSection inside it) is reached from the
// family app's Consents (step 4 P7d) as well as from here.
export { MyClearancesSection, OwnPassport, PassportTab, SettingsView };
