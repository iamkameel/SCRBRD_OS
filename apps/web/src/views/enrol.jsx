import { lockedAct } from "../lib/secondStep.js";
import { useEffect, useId, useState } from "react";
import { GRANTABLE_ROLES, NO_CODE_ROLES, SUBJECT_SCOPED_ROLES, TEAM_SCOPED_ROLES, roleGrants } from "@scrbrd/policy/roles";
import { useSideChoices } from "../lib/useSides.js";
import { ROLES, canonicalRole } from "../design/roles.js";
import { D, T } from "../design/tokens.js";
import { Modal } from "../ui/primitives.jsx";
import { api } from "../lib/api.js";
import { holdsCapability } from "../rbac/index.js";
import { reachesEverySchool, schoolsWhere } from "../lib/session.js";
import { FORM_ON_FILE, formReady } from "../lib/ownSignin.js";
import { NOT_AT_PRESENT } from "../lib/workStop.js";

// ══════════════════════════════════════════════════════
//  ENROLMENT, SHARED
//
//  Settings → People and the Management screen both open an account (or add a
//  role to one) through the SAME call: POST /api/users, over enrol_person().
//  The form, the words for its refusals and the one-time code card live here
//  so the two screens cannot drift into two forms that mean different things.
//
//  The server decides everything — whether this caller may, whether the role
//  is one they can grant, whether the email already belongs to someone. The
//  role picker offers only what GRANTABLE_ROLES gives the caller's role, which
//  is presentation: a role left off the list is a role they cannot ask for by
//  accident, and the server refuses it regardless.
//
//  The type and touch floors (12px, 44px) are this file's own: the shared
//  Input/Select primitives are 10px labels on ~36px fields, and moving them
//  would move every screen that uses them.
// ══════════════════════════════════════════════════════

/**
 * Said in the office's words, not the database's. A code with no entry here is
 * NOT shown as itself — a person reading `check_violation` learns nothing —
 * the fallback says plainly that nothing was saved.
 */
/**
 * WHY A PARENT GETS NO CODE (db/198; Kameel, 17 Dec 2026: "a guardian always
 * signs in with her own Google account"). Shown where the code would have
 * been offered, and as the refusal's words.
 */
export const GUARDIAN_NO_CODE = "A parent or guardian signs in with their own Google account, so the school issues them no sign-in code. "
  + "Ask them to sign in to SCRBRD with Google. Their link to their child then comes through the school's family list, "
  + "a request they make in the app, or the link their child's coach shares.";

export const ENROL_MESSAGE = {
  get second_step_needed() { return lockedAct(); },
  not_permitted: "You may not do that here. Either you cannot open accounts at this school, or that role is not one you may grant.",
  not_at_present: NOT_AT_PRESENT,
  email_invalid: "That email address is not a valid one.",
  name_required: "A full name is needed.",
  school_required: "Choose the school this account is opened at.",
  role_invalid: "Choose a role.",
  player_required: "Choose the person on the roster this account is for.",
  player_invalid: "Choose the person from the list.",
  no_such_player: "That person is not on the roster.",
  player_not_at_that_school: "That person is on another school's roster.",
  player_already_has_an_account: "That person already has an account. Look for them in the list.",
  email_belongs_to_another_school: "That email address already belongs to an account at another school.",
  player_is_an_adult: "Guardian access ends at eighteen, and this person has turned eighteen.",
  player_date_of_birth_required: "Capture this person's date of birth first — guardian access is worked out from it.",
  team_required: "Choose the side this person coaches or manages. A pupil's side is his own on the roster: give him one there first.",
  team_code_invalid: "That is not a side this platform knows.",
  // db/176: a pupil's account takes a scorer's or a side's role once it is his own roster row's.
  pupil_needs_his_roster_row: "This is a pupil's account, not yet linked to his row on the roster. Link it to him first, through his claim or as a pupil, then give the role.",
  platform_role_needs_no_school: "That role belongs to no school, so it cannot be given at one.",
  not_requestable: "That role cannot be given this way.",
  already_pending: "A request for this is already waiting for an answer.",
  already_decided: "That request has already been answered.",
  no_result: "The server could not finish this. Nothing was changed.",
  refused: "The server refused this and did not say why. Nothing was changed.",
  missing_token: "You are not signed in.",
  // db/122 §1d: a pupil's account is opened, and his sign-in code issued, by the school office or the principal.
  office_only: "This is a pupil's account. Only the school office or the principal opens it or issues his sign-in code.",
  // db/197 (16 Dec 2026): nobody gives himself a role at a school.
  own_request: "You cannot give yourself a role. Somebody else at the school does it.",
  // db/197: an account with no school yet, which signed up by itself, asks from its own account.
  answer_his_request: "This account's own request is waiting under Pupil claims. Recognise him there, with the two words on his phone.",
  asks_from_own_account: "This person needs to ask for this role from their own account. Their request then waits in Requests for you.",
  // db/198 (Kameel, 17 Dec 2026): a guardian always signs in with her own Google account.
  guardian_signs_in_with_google: GUARDIAN_NO_CODE,
  // db/197: an account that signs in with Google uses that, not a code.
  has_own_sign_in: "This person signs in with their own account, so the school issues them no sign-in code. If they have lost it, they sign in with a new one and the office confirms it.",
  // db/169 (Q12): the office's tick, "The signed consent form is on file".
  form_no_date_of_birth: FORM_ON_FILE.form_no_date_of_birth,
  form_not_permitted: FORM_ON_FILE.form_not_permitted,
  form_form_signer_invalid: FORM_ON_FILE.form_form_signer_invalid,
  form_form_date_invalid: FORM_ON_FILE.form_form_date_invalid,
};
const UNSAID = "This was not saved. The server refused it for a reason that has no words yet, and nothing was changed.";
/** The words for a refusal code; a sentence even for a code nobody has written one for. */
export const enrolWords = (code) => ENROL_MESSAGE[code] || UNSAID;

/**
 * The schools this person may appoint at, for the form's school picker.
 *
 * A school office, a principal or a director of sport holds user.role.assign
 * at a NAMED school, and schoolsWhere() lists those. The platform account and
 * the owner's key hold it on an assignment that names no school, which the
 * server reads as every school (app_may_grant_at(), db/77). schoolsWhere()
 * finds nothing for them, so the form used to have no school to post to and
 * neither account could appoint anybody from a screen. For them: every school
 * on the platform, by the names public_schools() already gives a stranger at
 * sign-up (GET /api/schools), and nothing more.
 *
 *   { schools: [{ id, name }], everywhere, ready }
 *
 * `everywhere` also tells the form not to pre-choose: a tenant-less account is
 * asked which school, never put in the first one on the list.
 */
export function useAssignableSchools() {
  const named = schoolsWhere("user.role.assign");
  const everywhere = reachesEverySchool("user.role.assign");
  const [all, setAll] = useState(null);
  useEffect(() => {
    if (!everywhere) return undefined;
    let off = false;
    api("/api/schools")
      .then((r) => { if (!off) setAll((r?.rows ?? []).map((x) => ({ id: x.id, name: x.name }))); })
      .catch(() => { if (!off) setAll([]); });
    return () => { off = true; };
  }, [everywhere]);
  if (!everywhere) return { schools: named, everywhere: false, ready: true };
  return { schools: all ?? [], everywhere: true, ready: all !== null };
}

/**
 * The keys that belong to no school: the owner's and the platform's. Every
 * appointment these screens make is AT a school, so neither is ever offered
 * here — a school-scoped "super admin" would hold every capability at that
 * school (Kameel, 7 Oct: "a super admin role isn't attached to any school and
 * shouldn't be"). The server refuses it as well (db/86).
 */
export const PLATFORM_ROLES = ["superadmin", "platformadmin"];

/**
 * WHO OPENS A PUPIL'S ACCOUNT (db/122 §1d; Kameel, 29 Oct 2026): the school
 * office and the principal, who are shown a pupil's address
 * (app_user_email_seen(), db/118: guardian.link.manage at his school). Anyone
 * else — the director of sport included — still adds a role to his account by
 * its id, but neither opens it nor issues his code. The server refuses them
 * `office_only` before writing anything; this only keeps the screens from
 * offering what would be refused.
 */
export const opensPupilAccounts = (role) => holdsCapability(role, "guardian.link.manage");
/** Said where a pupil's account would have been offered to somebody who may not open one. */
export const PUPILS_BY_OFFICE = "The school office enrols pupils: a pupil's sign-in email and code are the office's alone.";

/** The roles this role may grant at a school, from the policy's own table. */
export const grantableFor = (role) => (GRANTABLE_ROLES[canonicalRole(role)] ?? []).filter((r) => !PLATFORM_ROLES.includes(r));

// The pupil's own account: a team role that is also a person on the roster.
const PUPIL_ROLES = ["player"];

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// ── Small fields at the floors ─────────────────────────
const labelStyle = () => ({ display: "block", fontFamily: D.head, fontSize: "12px", fontWeight: 700,
  color: D.textSecondary, letterSpacing: "0.02em", marginBottom: "6px" });
const fieldStyle = () => ({ width: "100%", minHeight: "44px", boxSizing: "border-box", padding: "10px 12px",
  background: D.surf2, border: `1px solid ${D.border}`, borderRadius: D.md, color: D.textPrimary,
  fontFamily: D.body, fontSize: T.role.control.fontSize });

export function TextField({ label, value, onChange, type = "text", placeholder, readOnly, ...rest }) {
  const id = useId();
  return (
    <div style={{ marginBottom: "14px" }}>
      <label htmlFor={id} style={labelStyle()}>{label}</label>
      <input id={id} type={type} value={value} placeholder={placeholder} readOnly={readOnly}
             aria-readonly={readOnly || undefined}
             onChange={(e) => onChange?.(e.target.value)} {...rest}
             style={{ ...fieldStyle(), ...(readOnly ? { background: "transparent", borderStyle: "dashed", color: D.textSecondary } : {}) }}/>
    </div>
  );
}

export function SelectField({ label, value, onChange, options, ...rest }) {
  const id = useId();
  return (
    <div style={{ marginBottom: "14px" }}>
      <label htmlFor={id} style={labelStyle()}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} {...rest} style={fieldStyle()}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

/** A button at the 44px floor, in the shared pill language. */
export function FormBtn({ children, variant = "primary", style, ...rest }) {
  const primary = variant === "primary";
  return (
    <button className="pressBtn" {...rest} style={{ minHeight: "44px", padding: "10px 20px", borderRadius: D.pill,
      border: `1px solid ${primary ? "transparent" : D.border}`, background: primary ? D.gradMain : "transparent",
      color: primary ? T.light.actionInk : D.textSecondary, fontFamily: D.head, fontSize: "13px", fontWeight: 700,
      letterSpacing: "0.02em", cursor: rest.disabled ? "not-allowed" : "pointer", opacity: rest.disabled ? 0.45 : 1, ...style }}>
      {children}
    </button>
  );
}

/**
 * The enrolment form, in a dialog.
 *
 *   role        the CALLER's role — decides what the picker offers
 *   players     the roster this caller can read (the "who is it for" choices)
 *   accountless the part of it with no account yet; a pupil's own account is
 *               for one of these. Omit to offer the whole roster.
 *   initial     { name, email, role, player } to start from
 *   fixed       { userId, name, email, school } — the person already has an
 *               account; the form shows both and will not change them, and the
 *               role is added to that account, named by its id (db/122). Its
 *               email may be absent: a pupil's is the office's alone (db/118),
 *               and the form then says so instead of drawing a field.
 *   onEnrolled  ({ out, name }) once the server has said yes
 *
 * `fixed.school` is where the role is added. Otherwise the school is the one
 * the caller holds user.role.assign at — a choice only if there is more than one,
 * and always a choice, with none made for them, for an account whose
 * assignment names no school (useAssignableSchools above).
 */
export function EnrolModal({ role, players = [], accountless, initial = {}, fixed = null, title = "Enrol a person",
                             intro, submitLabel = "Enrol", codeByDefault = true, onClose, onEnrolled }) {
  const grantable = grantableFor(role);
  const { schools, everywhere } = useAssignableSchools();
  // Opened from a roster person (Settings' "no account" chips), the school is
  // that person's own: a reader at several schools is not asked again.
  const fromRoster = players.find((p) => p.id === initial.player)?.school ?? null;
  const [school, setSchool] = useState(fixed?.school ?? initial.school
    ?? (fromRoster && (everywhere || schools.some((s) => s.id === fromRoster)) ? fromRoster : null));
  const schoolId = fixed?.school || school || (everywhere ? null : schools[0]?.id) || null;
  const [f, setF] = useState({
    name: fixed?.name ?? initial.name ?? "",
    email: fixed?.email ?? initial.email ?? "",
    role: grantable.includes(initial.role) ? initial.role : "",
    player: initial.player ?? "",
    team: initial.team ?? "",
    withCode: codeByDefault,
    formOnFile: false,
    formSignedBy: "",
    formSignedOn: "",
  });
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // A coach's side is chosen here. A pupil's is team-scoped too (REACH-D4,
  // db/108) but is not chosen: it is his own side on the roster, sent below
  // from the boy picked, and the server takes it from the roster as well.
  const teamScoped = TEAM_SCOPED_ROLES.includes(f.role) && !PUPIL_ROLES.includes(f.role);
  // Which roles name a person. A guardian's, a pupil's own-record access and an
  // enquiry's are about a child (the policy's list); a pupil's own account is
  // for one more — the pupil — and a pupil's account is one per child, so it is
  // offered only the roster people who have none yet.
  const forChild = SUBJECT_SCOPED_ROLES.includes(f.role);
  const subjectScoped = forChild || PUPIL_ROLES.includes(f.role);
  // The roster at the chosen school only. A reader at more than one school (the
  // owner's key reads every roster) would otherwise be offered a boy the server
  // refuses as player_not_at_that_school. A row naming no school is kept.
  const here = (p) => !p.school || !schoolId || p.school === schoolId;
  const teams = useSideChoices(schoolId, players.filter(here).map((p) => p.team));
  const choices = (forChild ? players : (accountless ?? players)).filter(here);
  const linked = players.find((p) => p.id === f.player) || null;

  const byAccount = !!fixed?.userId;
  // A pupil's new account is the office's to open (db/122 §1d), and an
  // account whose address this reader was not given is a pupil's, whose code
  // is the office's: neither is offered, rather than sent to be refused.
  const pupilByOffice = !byAccount && PUPIL_ROLES.includes(f.role) && !opensPupilAccounts(role);
  // A guardian's sign-in is her own Google account (db/198): no code is offered.
  const guardianNoCode = NO_CODE_ROLES.includes(f.role);
  const codeWithheld = (byAccount && !f.email) || guardianNoCode;
  const ready = !!schoolId && f.name.trim().length >= 2 && (byAccount || EMAIL.test(f.email.trim())) && !!f.role
    && (!teamScoped || !!f.team) && (!subjectScoped || !!f.player) && !pupilByOffice
    // D (Kameel, 20 Nov): who signed the form and the day, optional until counsel; checked when given.
    && (!(PUPIL_ROLES.includes(f.role) && f.formOnFile) || formReady({ signedBy: f.formSignedBy, signedOn: f.formSignedOn }));

  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      const out = await api("/api/users", { method: "POST", body: {
        // An existing account by its id; a new one by the email typed.
        ...(byAccount ? { userId: fixed.userId } : { email: f.email.trim(), name: f.name.trim() }),
        role: f.role,
        schoolId,
        // A coach's side is the one chosen; a pupil's is his own. A guardian's
        // reach is the child she answers for, not his side, so none is sent.
        teamCode: (teamScoped ? f.team : subjectScoped && !forChild ? linked?.team : "") || undefined,
        playerId: subjectScoped && f.player ? f.player : undefined,
        withCode: f.withCode === true && !codeWithheld,
        // db/169 (Q12): ticked by a person, never assumed. Unticked, his account is
        // opened and his own page waits for a parent's or guardian's yes.
        ...(PUPIL_ROLES.includes(f.role) && f.formOnFile === true
          ? { formOnFile: true, formSignedBy: f.formSignedBy.trim() || undefined, formSignedOn: f.formSignedOn || undefined } : {}),
      } });
      await onEnrolled?.({ out, name: f.name.trim(), role: f.role, team: teamScoped ? f.team : null });
    } catch (e) {
      setError(e?.code || "unsaid");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={title} onClose={onClose}>
      <div style={{ fontFamily: D.body, fontSize: "13px", color: D.textMuted, lineHeight: 1.5, marginBottom: "14px" }}>
        {intro ?? "This opens a real account and links it to their record. There is no email yet — ask for a sign-in code and hand it over in person."}
      </div>
      {!fixed && (everywhere || schools.length > 1) && (
        <SelectField label="School" value={schoolId || ""} data-testid="enrol-school"
                     onChange={(v) => { setSchool(v || null); setF((p) => ({ ...p, player: "" })); }}
                     options={[...(everywhere ? [{ value: "", label: "Choose a school…" }] : []),
                               ...schools.map((sc) => ({ value: sc.id, label: sc.name }))]}/>
      )}
      <TextField label="Full name" value={f.name} onChange={set("name")} placeholder="First Last" readOnly={!!fixed}
                 data-testid="enrol-name" autoComplete="off"/>
      {byAccount && !f.email
        ? <div data-testid="enrol-email-withheld" style={{ margin: "0 0 14px", fontFamily: D.body, fontSize: "13px", color: D.textMuted }}>
            Email shown to the school office only. The role is added to this account all the same; his sign-in code is the office's to issue.
          </div>
        : <TextField label="Email" value={f.email} onChange={set("email")} type="email" placeholder="name@school.co.za"
                     readOnly={!!fixed} data-testid="enrol-email" autoComplete="off"/>}
      <SelectField label="Role" value={f.role} onChange={(v) => setF((p) => ({ ...p, role: v, player: "", team: "" }))}
                   data-testid="enrol-role"
                   options={[{ value: "", label: "Choose a role…" },
                             ...grantable.map((v) => ({ value: v, label: ROLES[v]?.label ?? v }))]}/>
      {roleGrants(f.role, "officiating.report") && (
        <p data-testid="enrol-umpire" style={{ fontFamily: D.body, fontSize: "14px", lineHeight: 1.45, color: D.textSecondary, margin: "0 0 12px" }}>
          Goes on your list of umpires, for adults. He sees all your matches and their scores. He umpires or scores only a match he is put on, under Umpires and scorer.
        </p>
      )}
      {teamScoped && (
        <SelectField label="Which side" value={f.team} onChange={set("team")} data-testid="enrol-team"
                     options={[{ value: "", label: "Choose a side…" }, ...teams.map((t) => ({ value: t.code, label: t.label }))]}/>
      )}
      {subjectScoped && (
        <SelectField label={forChild ? "Which child" : "Who this account is for"} value={f.player}
                     onChange={(v) => setF((p) => ({ ...p, player: v, name: p.name || choices.find((x) => x.id === v)?.name || "" }))}
                     data-testid="enrol-player"
                     options={[{ value: "", label: "Choose from the roster…" },
                               ...choices.map((p) => ({ value: p.id, label: `${p.name} (${p.team})` }))]}/>
      )}
      {subjectScoped && schoolId && choices.length === 0 && (
        <div data-testid="enrol-no-roster" role="note" style={{ margin: "-6px 0 14px", fontFamily: D.body, fontSize: "13px",
          color: D.textMuted, lineHeight: 1.5 }}>
          {players.some((p) => p.school === schoolId)
            ? "Everyone on this school's roster that you can see already has an account."
            : "You cannot read this school's roster, so a role for a child cannot be given from here. The school office can give it, or you can under support access."}
        </div>
      )}
      {pupilByOffice && (
        <div data-testid="enrol-pupil-office" role="note" style={{ margin: "-6px 0 14px", fontFamily: D.body, fontSize: "13px",
          color: D.textMuted, lineHeight: 1.5 }}>
          {PUPILS_BY_OFFICE}
        </div>
      )}
      {PUPIL_ROLES.includes(f.role) && !pupilByOffice && (
        <label style={{ display: "flex", alignItems: "flex-start", gap: "10px", minHeight: "44px", cursor: "pointer", padding: "10px 0",
                        fontFamily: D.body, fontSize: "13px", color: D.textSecondary }}>
          <input type="checkbox" checked={f.formOnFile === true} data-testid="enrol-form-on-file"
                 onChange={(e) => set("formOnFile")(e.target.checked)}
                 style={{ width: "20px", height: "20px", flexShrink: 0, marginTop: "1px" }}/>
          <span><span style={{ color: D.textPrimary }}>{FORM_ON_FILE.label}</span><br/>{FORM_ON_FILE.hint}</span>
        </label>
      )}
      {PUPIL_ROLES.includes(f.role) && !pupilByOffice && f.formOnFile === true && (
        <FormOnFileFields by={f.formSignedBy} on={f.formSignedOn} setBy={set("formSignedBy")} setOn={set("formSignedOn")} testid="enrol-form"/>
      )}
      {guardianNoCode && (
        <div data-testid="enrol-guardian-no-code" role="note" style={{ margin: "-6px 0 14px", fontFamily: D.body, fontSize: "13px",
          color: D.textMuted, lineHeight: 1.5 }}>
          {GUARDIAN_NO_CODE}
        </div>
      )}
      {!codeWithheld && !pupilByOffice && (
        <label style={{ display: "flex", alignItems: "center", gap: "10px", minHeight: "44px", cursor: "pointer",
                        fontFamily: D.body, fontSize: "13px", color: D.textSecondary }}>
          <input type="checkbox" checked={f.withCode === true} data-testid="enrol-code"
                 onChange={(e) => set("withCode")(e.target.checked)}
                 style={{ width: "20px", height: "20px", flexShrink: 0 }}/>
          Issue a sign-in code now
        </label>
      )}
      {error && (
        <div data-testid="enrol-error" data-code={error} role="alert" style={{ marginTop: "10px", padding: "10px 12px", borderRadius: D.sm,
          background: D.rose + "14", border: `1px solid ${D.rose}33`, fontFamily: D.body, fontSize: "13px", color: D.roseText }}>
          {enrolWords(error)}
        </div>
      )}
      <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end", flexWrap: "wrap", marginTop: "14px" }}>
        <FormBtn variant="ghost" onClick={onClose}>Cancel</FormBtn>
        <FormBtn data-testid="enrol-submit" onClick={submit} disabled={busy || !ready}>{busy ? "Saving…" : submitLabel}</FormBtn>
      </div>
    </Modal>
  );
}

/**
 * THE CODE, ONCE. login_code_issue() stores a hash; the readable code exists
 * in the response that carried it and nowhere else, ever again.
 */
export function IssuedCodeModal({ issued, onClose }) {
  return (
    <Modal title={issued.code ? "Sign-in code" : issued.refused ? "No sign-in code issued" : "Account opened"} onClose={onClose}>
      {issued.code ? (
        <>
          <div style={{ fontFamily: D.body, fontSize: "13px", color: D.textSecondary, lineHeight: 1.6, marginBottom: "10px" }}>
            <strong style={{ color: D.textPrimary }}>{issued.name}</strong> now has an account.
            Write this code down and hand it over — it is shown once and cannot be read again.
          </div>
          <div data-testid="issued-code" style={{ fontFamily: D.mono, fontSize: "22px", letterSpacing: "0.18em",
            textAlign: "center", padding: "14px", borderRadius: D.sm, color: D.textPrimary,
            background: D.emerald + "14", border: `1px solid ${D.emerald}44` }}>{issued.code}</div>
          {issued.expiresAt && (
            <div style={{ fontFamily: D.body, fontSize: "13px", color: D.textMuted, marginTop: "8px", textAlign: "center" }}>
              Expires {new Date(issued.expiresAt).toLocaleString()}
            </div>
          )}
        </>
      ) : issued.refused ? (
        <div data-testid="code-refused" style={{ fontFamily: D.body, fontSize: "14px", color: D.textPrimary, lineHeight: 1.6 }}>
          <strong>{issued.name}</strong> was not given a code. {/[.!?]$/.test(issued.error) ? issued.error : `The server said ${issued.error}.`}
        </div>
      ) : (
        <div style={{ fontFamily: D.body, fontSize: "13px", color: D.textSecondary, lineHeight: 1.6 }}>
          <strong style={{ color: D.textPrimary }}>{issued.name}</strong> now has an account, but no
          sign-in code could be issued ({issued.error}). The account is real — issue a code from
          this screen when you are ready.
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "14px" }}>
        <FormBtn onClick={onClose}>Done</FormBtn>
      </div>
    </Modal>
  );
}

/** The issued-code card's content from an enrolment's answer, or null when none was asked for. */
export function issuedFrom(out, name) {
  if (out?.code) return { code: out.code, expiresAt: out.expiresAt, name };
  if (out?.codeError) return { code: null, error: ENROL_MESSAGE[out.codeError] || out.codeError, name };
  return null;
}


/**
 * D (Kameel, 20 Nov): who signed the consent form, as written on it, and the
 * day it was signed. Shown under "The signed consent form is on file" once it
 * is ticked, here and on the office's requests list.
 */
export function FormOnFileFields({ by, on, setBy, setOn, testid }) {
  const idBy = useId(), idOn = useId();
  const field = { width: "100%", minHeight: "44px", padding: "9px 12px", boxSizing: "border-box", borderRadius: D.sm,
                  border: `1px solid ${D.border}`, background: D.surf2, color: D.textPrimary, fontFamily: D.body, fontSize: T.role.control.fontSize };
  const label = { display: "block", fontFamily: D.body, fontSize: "12px", color: D.textSecondary, margin: "6px 0 4px" };
  const today = new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);
  return (
    <div role="group" aria-label={FORM_ON_FILE.label} style={{ display: "grid", gap: "2px", padding: "0 0 10px 30px" }}>
      <label htmlFor={idBy} style={label}>{FORM_ON_FILE.signedBy}</label>
      <input id={idBy} value={by} maxLength={200} autoComplete="off" onChange={(e) => setBy(e.target.value)} style={field} data-testid={`${testid}-signed-by`}/>
      <label htmlFor={idOn} style={label}>{FORM_ON_FILE.signedOn}</label>
      <input id={idOn} type="date" max={today} value={on} onChange={(e) => setOn(e.target.value)} style={field} data-testid={`${testid}-signed-on`}/>
    </div>
  );
}
