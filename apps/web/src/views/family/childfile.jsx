/**
 * One child's card on the parent's Family screen (step 4 P6), and the
 * panels it opens: Who to ring (P7a), Their record (P7b), Health, and
 * Consents (P7d — the existing passport and scouting consents, as they are).
 *
 * Each is its own component so that a later card on this screen (a lift
 * club's, the account, the consents read of phase B) is added beside these
 * rather than into them. Every panel reads only when it is opened: opening
 * a child's contacts or record is a disclosure the server logs, and a parent
 * glancing at the Family screen has not asked for one.
 */
import { identityLine } from "@scrbrd/policy/identity-number";
import { numberFrom } from "../../lib/identityNumber.js";
import { Suspense, useEffect, useRef, useState } from "react";
import { roleGrants } from "@scrbrd/policy/roles";
import { T } from "../../design/tokens.js";
import { PERSONA_NAV, ROLE_IDENTITY } from "../../design/roles.js";
import { api, signedIn } from "../../lib/api.js";
import { useLive } from "../../lib/live.js";
import { humanDay, humanDob } from "../../lib/format.js";
import { familyOf } from "../../lib/held.js";
import { navOff, useFeatures } from "../../lib/features.js";
import { closedCardWords, holds, linkEndWords, longDate, takeDoor } from "../../lib/family.js";
import { backWords, phaseWord, severityWord } from "../../lib/injury.js";
import { PassportTab } from "../SettingsView.jsx";
import { InjuryHistory } from "../injuryreview.jsx";
import { PublicNameSwitch } from "../publicname.jsx";
import { GUARDIAN_TERMS_VERSION, agreedWords } from "../../lib/guardianLink.js";
import { AgreeTerms } from "./terms.jsx";
import { NOT_YET, lookWords } from "../../lib/hurt.js";
import { HealthConsentPrompt, HealthConsentSection } from "../healthconsent.jsx";
import { FitnessTests, useFitness } from "./fitness.jsx";
import { Action, Card, Line, OpenRow, Unread } from "./parts.jsx";
import { PastMatches } from "./matches.jsx";
import { BowlingLoad, ChildSkills, ConductRecord } from "./hesees.jsx";
import { useTodo } from "./todo.jsx";
import { BoardsAt } from "./boards.jsx";
import { SeasonTrend } from "../seasontrend.jsx";
import { TopScores } from "../topscores.jsx";
import { ADDED_WAITS, OWN_SIGNIN_REFUSALS, accountWords, heldWords, ownSigninWords } from "../../lib/ownSignin.js";
import { correctedWords } from "@scrbrd/policy/date-of-birth";
import { HurtSteps } from "../firstaid/HurtSteps.jsx";
import { HurtPast } from "../firstaid/HurtPast.jsx";
import { lazyAgain } from "../../lib/lazyAgain.jsx";

/** db/264: his phone and a PIN, with no email. Fetched when his panel is opened. */
const BoysPhone = lazyAgain(() => import("./boysPhone.jsx").then((m) => ({ default: m.BoysPhone })));

/** Roles that never belong in "who else can see this": the break-glass keys and the platform. */
const NOT_A_PERSON_AT_SCHOOL = new Set(["superadmin", "platformadmin"]);

/**
 * Who else may read a capability, by the policy itself — boundaries()-style,
 * never prose (§2.1 P7a): the roles that hold it, as the school names them,
 * leaving out the family persona's own roles and the platform's.
 */
export function whoElseHolds(capability) {
  const mine = new Set(PERSONA_NAV.family.roles);
  // ROLE_IDENTITY names every policy role (design.test holds that), so its
  // keys are the policy's roles, in the order a legend draws them.
  return Object.keys(ROLE_IDENTITY)
    .filter((r) => !NOT_A_PERSON_AT_SCHOOL.has(r) && !mine.has(r) && roleGrants(r, capability))
    .map((r) => ROLE_IDENTITY[r]?.label ?? r);
}

/**
 * The day the school office last corrected his date of birth (db/190; the
 * re-dating design §5.1), to his family and to him; null otherwise or until
 * read. `playerId` null: the reader's own record (the boy's Me).
 * @param {string | null} playerId
 * @returns {string | null}
 */
export function useCorrectedOn(playerId) {
  const [on, setOn] = useState(/** @type {string | null} */ (null));
  useEffect(() => {
    let live = true;
    api(`/api/date-of-birth/corrected${playerId ? `?player=${encodeURIComponent(playerId)}` : ""}`)
      .then((r) => { if (live) setOn(typeof r?.on === "string" ? r.on : null); })
      .catch(() => { if (live) setOn(null); });
    return () => { live = false; };
  }, [playerId]);
  return on;
}

export function ChildFileCard({ child, role, w, todo = null, onAgreed, onCareer = null }) {
  // A door from his Home's To-do list (GA-I20 A1) opens one panel here, once.
  const [panel, setPanel] = useState(() => takeDoor(child.id));
  const opened = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => { if (panel) opened.current?.scrollIntoView?.({ block: "start" }); }, []);  // eslint-disable-line react-hooks/exhaustive-deps -- on arrival only
  const name = child.knownAs || child.name;
  const toggle = (p) => setPanel((x) => (x === p ? null : p));
  // The ask and the switch share one nonce, so an answer given in either redraws both.
  const [consentNonce, setConsentNonce] = useState(0);
  // db/190 (§5.1): the office corrected his date of birth; she is told the day, never the dates.
  const corrected = useCorrectedOn(child.id);
  // What he sees, she sees (db/207), once her link to him is verified and live:
  // before that the server sends nothing, and "nothing" would read as "none".
  const { features } = useFeatures();
  const hers = !signedIn() || familyOf().has(child.id);
  // db/268: his fitness tests are always hers to see. No row, no door: his school has them off.
  const fitness = useFitness(role, child.id, hers);
  return (
    <Card label={child.name} testid={`family-child-${child.id}`}>
      <Line quiet>{[child.schoolName, child.team, child.verification === "verified" ? "link verified" : null].filter(Boolean).join(" · ")}</Line>
      {/* His own count, opening his Home (GA-I20 A1, D1): never a sum across children. */}
      {todo}
      {child.consent !== "granted" && (
        <Line testid="family-consent-pending">{child.consent === "withdrawn" && child.consentAt
          ? `You withdrew the ${w.place}'s terms for ${name} on ${longDate(child.consentAt)}. Lifts and health monitoring are off until they are agreed again.`
          : `The ${w.place}'s terms for ${name} are not agreed yet.`}</Line>
      )}
      <Line testid={`family-link-end-${child.id}`}>{linkEndWords(child, w)}</Line>
      {corrected && <Line testid={`family-dob-corrected-${child.id}`}>{correctedWords(corrected, name)}</Line>}
      <BoardsAt playerId={child.id}/>
      {/* Q16: health monitoring's one-time ask, on his own file (it was Settings → Me's). */}
      <HealthConsentPrompt role={role} playerId={child.id} onChanged={() => setConsentNonce((n) => n + 1)}/>
      <div ref={opened} style={{ display: "grid", gap: T.space.xs }}>
        {onCareer && hers && (
          <OpenRow onClick={onCareer} testid={`family-open-career-${child.id}`}>
            <span style={{ ...T.role.body, fontWeight: 600 }}>{name}&apos;s career</span>
            <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>Every season, every innings, every wicket</span>
          </OpenRow>
        )}
        {/* GA-I20 A2 (N6, D7): the terms, read whole and agreed for her own link; agreed, the record's words. */}
        <OpenRow onClick={() => toggle("terms")} testid={`family-open-terms-${child.id}`}>
          <span style={{ ...T.role.body, fontWeight: 600 }}>{child.consent === "granted" ? `The ${w.place}'s terms`
            : child.verification && child.verification !== "verified" ? "Read the terms" : "Read and agree"}</span>
          <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>
            {child.consent === "granted" ? agreedWords(child.consentAt, child.consentVersion) : `The ${w.place}'s terms for ${name}, version ${GUARDIAN_TERMS_VERSION}`}
          </span>
        </OpenRow>
        {panel === "terms" && <AgreeTerms child={child} w={w} onAgreed={onAgreed} onClose={() => setPanel(null)}/>}
        <OpenRow onClick={() => toggle("ring")} testid={`family-open-ring-${child.id}`}>
          <span style={{ ...T.role.body, fontWeight: 600 }}>Who to ring</span>
          <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>The numbers the {w.place} calls if {name} is hurt</span>
        </OpenRow>
        {panel === "ring" && <WhoToRing child={child} role={role}/>}
        <OpenRow onClick={() => toggle("record")} testid={`family-open-record-${child.id}`}>
          <span style={{ ...T.role.body, fontWeight: 600 }}>{name}&apos;s record</span>
          <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>What the {w.place} holds: name, date of birth, address, ID</span>
        </OpenRow>
        {panel === "record" && <TheirRecord child={child} role={role}/>}
        <OpenRow onClick={() => toggle("health")} testid={`family-open-health-${child.id}`}>
          <span style={{ ...T.role.body, fontWeight: 600 }}>Health history</span>
          <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>Injuries on record, how each has gone, and when {name} is back</span>
        </OpenRow>
        {panel === "health" && <Health child={child} role={role}/>}
        {hers && !navOff(features, "skills") && (
          <OpenRow onClick={() => toggle("skills")} testid={`family-open-skills-${child.id}`}>
            <span style={{ ...T.role.body, fontWeight: 600 }}>Skills</span>
            <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>His coach&apos;s scores for {name}, his targets, and any note his coach has shared</span>
          </OpenRow>
        )}
        {hers && panel === "skills" && <ChildSkills child={child} role={role} name={name}/>}
        {hers && !navOff(features, "training") && (
          <OpenRow onClick={() => toggle("bowling")} testid={`family-open-bowling-${child.id}`}>
            <span style={{ ...T.role.body, fontWeight: 600 }}>Bowling load</span>
            <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>What {name} has bowled this week and today</span>
          </OpenRow>
        )}
        {hers && panel === "bowling" && <BowlingLoad child={child} role={role}/>}
        {fitness.shown && (
          <OpenRow onClick={() => toggle("fitness")} testid={`family-open-fitness-${child.id}`}>
            <span style={{ ...T.role.body, fontWeight: 600 }}>Fitness tests</span>
            <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>Each test {name} has done, and the day</span>
          </OpenRow>
        )}
        {fitness.shown && panel === "fitness" && <FitnessTests fitness={fitness} family/>}
        {/* On request, as his own is (STEP4 §9 Q6): never on Home, never counted in a to-do. */}
        {hers && (
          <OpenRow onClick={() => toggle("conduct")} testid={`family-open-conduct-${child.id}`}>
            <span style={{ ...T.role.body, fontWeight: 600 }}>Conduct record</span>
            <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>Anything the {w.place} has recorded about {name}&apos;s conduct</span>
          </OpenRow>
        )}
        {hers && panel === "conduct" && <div data-testid={`child-conduct-${child.id}`} style={{ display: "grid", gap: T.space.sm, padding: `0 ${T.space.xs}` }}><ConductRecord child={child} role={role}/></div>}
        <OpenRow onClick={() => toggle("consents")} testid={`family-open-consents-${child.id}`}>
          <span style={{ ...T.role.body, fontWeight: 600 }}>Consents</span>
          <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>Public match pages, health monitoring, where {name}&apos;s {w.record} may travel, and scouts</span>
        </OpenRow>
        {panel === "consents" && <Consents child={child} role={role} nonce={consentNonce} onChanged={() => setConsentNonce((n) => n + 1)}/>}
        {/* db/169 (Q5): his own sign-in, allowed or stopped by her, on her own link. */}
        <OpenRow onClick={() => toggle("signin")} testid={`family-open-signin-${child.id}`}>
          <span style={{ ...T.role.body, fontWeight: 600 }}>His own sign-in</span>
          <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>Whether {name} may sign in to his own page</span>
        </OpenRow>
        {panel === "signin" && <OwnSignIn child={child} name={name} w={w}/>}
      </div>
    </Card>
  );
}

/**
 * The closed card (db/187, docs/design/DEPARTED_FAMILY.md §6): a child of
 * hers who has left his school. His record stays hers to read until her link
 * ends (db/62: his eighteenth birthday), and nothing new is added to it. Four
 * doors, each the same panel his open card opens, and the To-do's two rows
 * when one is unanswered (R8a, R8b). Never the kind of leaving, the office's
 * note, the school he went to, who recorded it, or any other child: none of
 * them is in what the card is drawn from (my_children's standing and day).
 * The school's line is said once, under the card, and only when no other
 * child of hers is at that school (`schoolLine`).
 */
export function ClosedChildCard({ child, role, w, kids, onAgreed }) {
  const [panel, setPanel] = useState(() => takeDoor(child.id));
  const toggle = (p) => setPanel((x) => (x === p ? null : p));
  const [consentNonce, setConsentNonce] = useState(0);
  const said = closedCardWords(child, kids);
  const name = child.knownAs || child.name;
  // GA-I20 for a boy who has left: the terms and his public name, nothing else (lib/todo.js).
  const { t } = useTodo({ child, matches: [], matchesRead: { loading: false, error: null }, now: Date.now(), again: consentNonce });
  const first = t.rows.find((r) => r.state === "open");
  return (
    <>
      <Card label={said.title} testid={`family-closed-${child.id}`}>
        <Line testid={`family-closed-line-${child.id}`}>{said.line}</Line>
        <div style={{ display: "grid", gap: T.space.xs }}>
          {t.open > 0 && first && (
            <OpenRow onClick={() => toggle(first.door?.kind === "terms" ? "terms" : "consents")} testid={`family-closed-todo-${child.id}`}>
              <span style={{ ...T.role.body, fontWeight: 600 }}>{t.open} to answer</span>
              <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>{first.fact}</span>
            </OpenRow>
          )}
          {panel === "terms" && <AgreeTerms child={child} w={w} onAgreed={onAgreed} onClose={() => setPanel(null)}/>}
          <OpenRow onClick={() => toggle("matches")} testid={`family-closed-open-matches-${child.id}`}>
            <span style={{ ...T.role.body, fontWeight: 600 }}>His matches and figures</span>
            <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>The matches {name} was picked for</span>
          </OpenRow>
          {panel === "matches" && (
            <>
              <PastMatches child={child} role={role} heading={`${name}'s matches`} testid={`family-closed-matches-${child.id}`}/>
              {signedIn() && (
                <SeasonTrend role={role} playerId={child.id} who={name} bare quietWhenNone
                  frame={(p) => <Card label="Innings by innings" testid={`family-closed-trend-${child.id}`} weight="quiet">{p}</Card>}/>
              )}
              <TopScores role={role} playerId={child.id} testid={`family-closed-top-scores-${child.id}`}
                frame={(title, body) => <Card label={title} weight="quiet">{body}</Card>}/>
            </>
          )}
          <OpenRow onClick={() => toggle("passport")} testid={`family-closed-open-passport-${child.id}`}>
            <span style={{ ...T.role.body, fontWeight: 600 }}>Share his record</span>
            <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>{name}&apos;s cricket record, and who may see it after this school</span>
          </OpenRow>
          {panel === "passport" && <PassportTab role={role} only={[child]}/>}
          <OpenRow onClick={() => toggle("consents")} testid={`family-closed-open-consents-${child.id}`}>
            <span style={{ ...T.role.body, fontWeight: 600 }}>Consents</span>
            <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>His name on public match pages, and where his {w.record} may travel</span>
          </OpenRow>
          {panel === "consents" && <Consents child={child} role={role} nonce={consentNonce} onChanged={() => setConsentNonce((n) => n + 1)}/>}
          <OpenRow onClick={() => toggle("ring")} testid={`family-closed-open-ring-${child.id}`}>
            <span style={{ ...T.role.body, fontWeight: 600 }}>Who to ring</span>
            <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>The numbers on {name}&apos;s record</span>
          </OpenRow>
          {panel === "ring" && <WhoToRing child={child} role={role}/>}
        </div>
      </Card>
      {said.schoolLine && <Line quiet testid={`family-closed-school-${child.id}`}>{said.schoolLine}</Line>}
    </>
  );
}

// ── P7a · Who to ring ──────────────────────────────────

const RELATIONSHIPS = [["mother", "Mother"], ["father", "Father"], ["guardian", "Guardian"], ["grandparent", "Grandparent"],
  ["sibling", "Brother or sister"], ["family", "Other family"], ["other", "Someone else"]];
const field = () => ({ minHeight: "44px", ...T.role.control, color: T.content.primary, background: T.surface.base,
  border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md, padding: `0 ${T.space.md}`, width: "100%", boxSizing: "border-box" });
const fieldLabel = () => ({ display: "grid", gap: T.space.xs, ...T.role.body, fontSize: "14px", color: T.content.secondary });

export function WhoToRing({ child, role }) {
  const [nonce, setNonce] = useState(0);
  const { rows, loading, error } = useLive("emergency_contacts", role, nonce, { playerId: child.id });
  const mine = rows.filter((c) => c.playerId === child.id).sort((a, b) => a.priority - b.priority);
  const mayManage = holds(role, "player.emergency.manage");
  const [form, setForm] = useState(null);
  const [said, setSaid] = useState("");
  // The one just removed, until something else is done here: Remove sits beside Change, and a number a
  // school rings in an emergency must come back in one tap, not from memory.
  const [removed, setRemoved] = useState(null);
  const others = whoElseHolds("player.emergency.read");
  const asForm = (c) => ({ priority: String(c.priority), name: c.name, relationship: c.relationship,
    phone: c.phone, phoneAlt: c.phoneAlt ?? "", email: c.email ?? "", note: c.note ?? "" });
  const save = async (f = form) => {
    setSaid("");
    try {
      await api(`/api/players/${child.id}/emergency-contacts`, { method: "POST", body: { ...f, priority: Number(f.priority) } });
      setForm(null); setRemoved(null); setNonce((n) => n + 1);
    } catch (e) { setSaid(SAY[e.code] ?? "Not saved. Check the number and try again."); }
  };
  const retire = async (c) => {
    setSaid(""); setRemoved(null);
    try { await api(`/api/emergency-contacts/${c.id}/retire`, { method: "POST" }); setRemoved(asForm(c)); setNonce((n) => n + 1); }
    catch { setSaid("Not removed. Try again."); }
  };
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const free = [1, 2, 3].find((p) => !mine.some((c) => c.priority === p)) ?? 3;
  return (
    <div data-testid="who-to-ring" style={{ display: "grid", gap: T.space.sm, padding: `0 ${T.space.xs}` }}>
      {loading && !rows.length ? <Line quiet>Reading the contacts…</Line> : error ? <Unread what="the contacts" onRetry={() => setNonce((n) => n + 1)}/> : null}
      {!loading && !error && !mine.length && <Line>No one is on record to ring. Add the first number below.</Line>}
      {mine.map((c) => (
        <div key={c.id} data-testid={`contact-${c.id}`} style={{ border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md,
          padding: T.space.md, display: "grid", gap: "2px" }}>
          <span style={{ ...T.role.body, fontWeight: 600, color: T.content.primary }}>{c.priority}. {c.name} <span style={{ fontWeight: 400, color: T.content.secondary }}>({c.relationship})</span></span>
          <span style={{ ...T.role.figure.sm, color: T.content.primary }}>{c.phone}{c.phoneAlt ? ` · ${c.phoneAlt}` : ""}</span>
          {c.email && <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>{c.email}</span>}
          {c.note && <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>{c.note}</span>}
          {mayManage && (
            <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap", marginTop: T.space.xs }}>
              <Action testid={`contact-edit-${c.id}`} onClick={() => setForm(asForm(c))}>Change</Action>
              <Action testid={`contact-retire-${c.id}`} onClick={() => retire(c)}>Remove</Action>
            </div>
          )}
        </div>
      ))}
      {said && <p role="alert" style={{ ...T.role.body, color: T.semantic.criticalText, margin: 0 }}>{said}</p>}
      {removed && !form && (
        <div role="status" data-testid="contact-removed" style={{ display: "flex", alignItems: "center", gap: T.space.sm, flexWrap: "wrap" }}>
          <span style={{ ...T.role.body, color: T.content.primary }}>{removed.name} is removed.</span>
          <Action testid="contact-put-back" onClick={() => save(removed)}>Undo: put {removed.name} back</Action>
        </div>
      )}
      {mayManage && !form && (
        <div><Action testid="contact-add" onClick={() => setForm({ priority: String(free), name: "", relationship: "mother", phone: "", phoneAlt: "", email: "", note: "" })}>Add a number</Action></div>
      )}
      {form && (
        <form data-testid="contact-form" onSubmit={(e) => { e.preventDefault(); save(); }}
          style={{ display: "grid", gap: T.space.sm, border: `1px solid ${T.line.strong}`, borderRadius: T.radius.md, padding: T.space.md }}>
          <label style={fieldLabel()}>Order to ring in
            <select value={form.priority} onChange={set("priority")} data-testid="contact-priority" style={field()}>
              {[1, 2, 3].map((p) => <option key={p} value={p}>{p === 1 ? "First" : p === 2 ? "Second" : "Third"}</option>)}
            </select>
          </label>
          <label style={fieldLabel()}>Name<input value={form.name} onChange={set("name")} data-testid="contact-name" style={field()} autoComplete="off"/></label>
          <label style={fieldLabel()}>Who they are
            <select value={form.relationship} onChange={set("relationship")} data-testid="contact-relationship" style={field()}>
              {RELATIONSHIPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label style={fieldLabel()}>Phone<input value={form.phone} onChange={set("phone")} data-testid="contact-phone" inputMode="tel" style={field()}/></label>
          <label style={fieldLabel()}>Another phone (optional)<input value={form.phoneAlt} onChange={set("phoneAlt")} inputMode="tel" style={field()}/></label>
          <label style={fieldLabel()}>Email (optional)<input value={form.email} onChange={set("email")} inputMode="email" style={field()}/></label>
          <label style={fieldLabel()}>A note (optional)<input value={form.note} onChange={set("note")} maxLength={200} style={field()}/></label>
          <Line quiet>A number saved in a place already taken replaces the one there; the old one is kept on record, not deleted.</Line>
          <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
            <Action primary type="submit" testid="contact-save">Save</Action>
            <Action onClick={() => setForm(null)}>Cancel</Action>
          </div>
        </form>
      )}
      {others.length > 0 && (
        <Line quiet testid="contact-who-else">Who else can see these: {others.join(", ")} — the people around {child.knownAs || child.name} on a match day.</Line>
      )}
    </div>
  );
}

const SAY = {
  phone_invalid: "That phone number does not look right.", phone_alt_invalid: "The other phone number does not look right.",
  email_invalid: "That email address does not look right.", name_required: "Add a name.",
  not_permitted: "The school's records did not take that. Ask the office.",
};

// ── P7b · Their record ─────────────────────────────────

/**
 * What the school holds about the child that she may read (§2.1 P7b), from
 * the `players` read, masked per row by the policy. The ID number arrives
 * as its first six digits and a mask, never whole (Kameel, 17 Dec 2026:
 * "Only the first 6 digits of an ID should be visible if it should be shown.
 * Never the last digits."). The server masks it, so there is nothing more to
 * reveal and no Show: the six are the date of birth already drawn above.
 * The one place a date of birth is drawn — her own child, on her own screen.
 *
 * `self`: the pupil's own Me. His ID number is never drawn there, not even
 * behind a tap (READERS_child_data Q16, 21 Oct 2026): selfaccess no longer
 * holds player.identity.read (db/116), and the office gives it to him on
 * request. The row is left out, not shown as "Not on record", which would be
 * untrue.
 */
export function TheirRecord({ child, role, self = false }) {
  const [nonce, setNonce] = useState(0);
  const { rows, loading, error } = useLive("players", role, nonce);
  const p = rows.find((r) => r.id === child.id) ?? null;
  if (loading && !rows.length) return <Line quiet>Reading the record…</Line>;
  if (error) return <Unread what="the record" onRetry={() => setNonce((n) => n + 1)}/>;
  if (!p) return <Line quiet>The record could not be read.</Line>;
  const rowsOf = [
    ["Full name", p.name],
    ["Known as", child.knownAs],
    ["Date of birth", p.born ? humanDob(p.born) : null],
    ["Address", p.address ?? null],
    ["Home town", p.hometown ?? null],
    ["Height", p.height ? `${p.height} cm` : null],
    ["Weight", p.weight ? `${p.weight} kg` : null],
  ].filter(([, v]) => v);
  return (
    <div data-testid="their-record" style={{ display: "grid", gap: T.space.sm, padding: `0 ${T.space.xs}` }}>
      <dl style={{ margin: 0, display: "grid", gap: T.space.xs }}>
        {rowsOf.map(([k, v]) => (
          <div key={k} style={{ display: "grid", gridTemplateColumns: "minmax(110px, 150px) 1fr", gap: T.space.md }}>
            <dt style={{ ...T.role.label, color: T.content.secondary }}>{k}</dt>
            <dd style={{ ...T.role.body, color: T.content.primary, margin: 0 }}>{v}</dd>
          </div>
        ))}
        {!self && p.idNumber !== undefined && (
          <div style={{ display: "grid", gridTemplateColumns: "minmax(110px, 150px) 1fr", gap: T.space.md, alignItems: "center" }}>
            <dt style={{ ...T.role.label, color: T.content.secondary }}>ID number</dt>
            <dd style={{ margin: 0 }}>
              <span data-testid="record-id" style={{ ...T.role.figure.sm, color: T.content.primary }}>
                {p.idNumber == null ? identityLine({ kind: p.idKind === "sa_id" ? null : p.idKind, country: p.idCountry }) : <><span aria-hidden="true">{p.idNumber}</span><span className="sr-only">{idSaid(p.idNumber)}</span></>}
              </span>
              {numberFrom(p) && <span data-testid="record-id-from" style={{ ...T.role.label, display: "block", color: T.content.secondary }}>{numberFrom(p)}</span>}
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

/** The masked number as a screen reader should say it, not as thirteen bullets. */
function idSaid(/** @type {string} */ shown) {
  const six = /^[0-9]{6}/.exec(shown)?.[0];
  return six ? `${six.split("").join(" ")}, and seven digits not shown` : "On record, not shown";
}

// ── Health ─────────────────────────────────────────────

/**
 * The child's health history: every injury on record for him, every tier a
 * guardian (or the boy himself) holds, and for each the dated history of the
 * physio's looks at it (GA-I19 slice B, D3). The notes are on a tap, and so is
 * the history, which is read only when it is opened (a disclosure the server
 * logs). The phase is said in the school's three words, never the database's.
 * She is not shown the physio's worklist or a due date: this is what happened,
 * not what the physio has to do.
 */
export function Health({ child, role, self = false }) {
  const [nonce, setNonce] = useState(0);
  const { rows, loading, error, disabled } = useLive("injuries", role, nonce);
  const hurts = useLive("hurt_off", role, nonce);
  const ended = useLive("hurt_off_past", role, nonce);
  const mine = rows.filter((i) => i.player === child.id);
  const [open, setOpen] = useState(null);
  const [seen, setSeen] = useState(null);
  if (disabled) return <Line quiet>The {self ? "" : "school's "}injury records are not in use here.</Line>;
  if (loading && !rows.length) return <Line quiet>Reading the health record…</Line>;
  if (error) return <Unread what="the health record" onRetry={() => setNonce((n) => n + 1)}/>;
  const hurt = hurts.rows.filter((h) => h.playerId === child.id);
  const past = <HurtPast rows={ended.rows.filter((h) => h.playerId === child.id)}/>;
  if (!mine.length && !hurt.length) return hurts.error ? <Unread what="the health record" onRetry={() => setNonce((n) => n + 1)}/> : <><Line testid="health-none">No injury is on record.</Line>{past}</>;
  return (
    <div data-testid="health" style={{ display: "grid", gap: T.space.sm, padding: `0 ${T.space.xs}` }}>
      {/* He came off hurt and nobody has looked at him yet (db/226). */}
      {hurt.map((h) => (
        <div key={h.id} data-testid={`hurt-${h.id}`} style={{ border: `1px solid ${T.line.strong}`, borderRadius: T.radius.md, padding: T.space.md, display: "grid", gap: "2px" }}>
          <span style={{ ...T.role.body, fontWeight: 600, color: T.content.primary }}>{NOT_YET}</span>
          <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>{lookWords(h)}</span>
          <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>{h.medicalHere
            ? "The school's medical staff have been asked to look. This closes when they have."
            : "The school will speak to you. This closes when it has. If nobody has, ring the school."}</span>
          <HurtSteps steps={h.steps}/>
        </div>
      ))}
      {mine.map((i) => (
        <div key={i.id} data-testid={`injury-${i.id}`} style={{ border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md, padding: T.space.md, display: "grid", gap: "2px" }}>
          <span style={{ ...T.role.body, fontWeight: 600, color: T.content.primary }}>{i.type ?? "An injury"}</span>
          <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }} data-testid={`injury-line-${i.id}`}>
            {[phaseWord(i.phase), severityWord(i.severity), i.rtw ? backWords(i.rtw, humanDay) : null].filter(Boolean).join(" · ")}
          </span>
          {(i.notes || i.physio) && (open === i.id
            ? <p data-testid="injury-notes" style={{ ...T.role.body, color: T.content.primary, margin: 0 }}>{[i.notes, i.physio ? `Physio: ${i.physio}` : null].filter(Boolean).join(" · ")}</p>
            : <div><Action testid={`injury-open-${i.id}`} onClick={() => setOpen(i.id)}>The physio&apos;s notes</Action></div>)}
          <div style={{ marginTop: T.space.xs }}>
            {seen === i.id
              ? <InjuryHistory injuryId={i.id} role={role} recordingNote={i.notes} testid={`injury-history-${i.id}`}/>
              : <Action testid={`injury-history-open-${i.id}`} onClick={() => setSeen(i.id)}>How it has gone</Action>}
          </div>
        </div>
      ))}
      {past}
    </div>
  );
}

// ── P7d · Consents ─────────────────────────────────────

/**
 * The consents that exist today, as they are (§8 phase A): where his record
 * may travel (the passport) and whether accredited scouts may see him — the
 * Settings screen's own PassportTab and ScoutingConsentSection, narrowed to
 * this one child — and, first, whether he is named on public match pages
 * (PUBLIC_DATA C1, publicname.jsx). The consents read and the terms are
 * phase B.
 */
export function Consents({ child, role, nonce = 0, onChanged }) {
  return (
    <div data-testid="family-consents" style={{ display: "grid", gap: T.space.sm }}>
      <PublicNameSwitch child={child}/>
      {/* Q16: health monitoring, moved whole from Settings → Me; the wording, version and rules are healthconsent.jsx's. */}
      <HealthConsentSection role={role} playerId={child.id} nonce={nonce} onChanged={onChanged}/>
      <PassportTab role={role} only={[child]}/>
    </div>
  );
}


// ── db/169 · His own sign-in (Q5, Q6) ──────────────────

/**
 * Whether the boy may sign in to his own page, and her yes or no. Read only
 * when opened; the database decides who may answer, and works out whether a
 * yes is in force on every read he makes.
 */
export function OwnSignIn({ child, name, w }) {
  const [state, setState] = useState(/** @type {any} */ (undefined));
  const [account, setAccount] = useState(/** @type {any} */ (null)), [waits, setWaits] = useState(/** @type {string | null} */ (null));
  const [nonce, setNonce] = useState(0);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const phones = signedIn() && !!state && !state.adult;
  const [gives, setGives] = useState(/** @type {boolean | null} */ (null));   // "Give Sipho his own sign-in" shows, which asks the same thing
  useEffect(() => {
    let off = false;
    api(`/api/players/${child.id}/own-signin`)
      .then((r) => { if (!off) { setState(r?.ownSignIn ?? null); setAccount(r?.account ?? null); setWaits(r?.pageWaits ?? null); } })
      .catch(() => { if (!off) setState(null); });
    return () => { off = true; };
  }, [child.id, nonce]);
  const answer = async (/** @type {boolean} */ allow) => {
    setBusy(true); setSaid("");
    try {
      const r = await api(`/api/players/${child.id}/own-signin`, { method: "POST", body: { allow } });
      // S5: her yes is recorded, but his recognised account could not be opened by it: say why.
      setSaid(heldWords(r?.held, name) ?? "");
      setNonce((n) => n + 1);
      return true;
    }
    catch (e) { setSaid(OWN_SIGNIN_REFUSALS[/** @type {any} */ (e)?.code] ?? OWN_SIGNIN_REFUSALS.fallback); return false; }
    finally { setBusy(false); }
  };
  const mayAllow = state?.canAllow && !account && !(state.yours && state.held);
  return (
    <div data-testid={`own-signin-${child.id}`} style={{ display: "grid", gap: T.space.sm, padding: `0 ${T.space.xs}` }}>
      {state === undefined ? <Line quiet>Reading…</Line> : state === null ? <Unread what="his own sign-in"/> : (
        <>
          <Line testid="own-signin-words">{ownSigninWords(state, name, w.place)}</Line>
          {state.canAllow && !state.inForce && (
            <Line quiet>Until you say yes, {name} sees only the public pages and his school&apos;s safeguarding contacts. You may stop it at any time, and from eighteen it is his.</Line>
          )}
          {state.held && !said && <Line testid="own-signin-held">{heldWords(true, name)}</Line>}
          {waits && <Line testid="own-signin-added">{ADDED_WAITS(waits, name)}</Line>}
          {state.canAllow && accountWords(account, w.place) && (
            <Line testid="own-signin-account">{accountWords(account, w.place)}</Line>
          )}
          {phones && <Suspense fallback={<Line quiet>Reading…</Line>}><BoysPhone child={child} name={name} onChanged={() => setNonce((n) => n + 1)} onGives={setGives} allow={mayAllow ? () => answer(true) : null}/></Suspense>}
          <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
            {mayAllow && (!phones || gives === false) && <Action disabled={busy} onClick={() => answer(true)} testid="own-signin-allow">Allow his own sign-in</Action>}
            {state.canStop && <Action disabled={busy} onClick={() => answer(false)} testid="own-signin-stop">Stop his own sign-in</Action>}
          </div>
        </>
      )}
      {said && <Line testid="own-signin-said">{said}</Line>}
    </div>
  );
}
