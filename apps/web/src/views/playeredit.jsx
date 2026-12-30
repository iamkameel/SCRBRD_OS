/**
 * Edit Profile, on the Squad screen's player panel.
 *
 * It offers ONLY what a route exists to change, each under the capability the
 * route's own policy asks for (the server decides again; this only keeps from
 * drawing a control the person could never use):
 *
 *   - correcting his name          POST /api/players/:id/name (full_name only)
 *   - which side he plays for     POST /api/players/:id/team
 *   - how he bats and what he bowls  POST /api/players/:id/style
 *   - a missing date of birth     POST /api/players/:id/date-of-birth
 *                                 (writes only where there is none)
 *   - correcting a recorded one   POST /api/players/:id/date-of-birth/correction
 *                                 and GET …/date-of-birth/changes: the school
 *                                 office only, every change recorded (db/172),
 *                                 what was seen (db/188), and what followed:
 *                                 afteracorrection.jsx
 *   - who to ring in an emergency POST /api/players/:id/emergency-contacts
 *   - his name on public pages    POST /api/players/:id/public-name (the office,
 *                                 on a guardian's word or form) and
 *                                 …/never-public (the mark): publicname.jsx
 *   - a parent's link to him      POST /api/players/:id/guardians/verify and
 *                                 …/consent, under guardian.link.manage:
 *                                 guardianlink.jsx
 *   - every link, and ending one    GET /api/read/child_links, POST
 *                                 …/guardians/:link/revoke, under
 *                                 user.role.assign or guardian.link.manage:
 *                                 familylinks.jsx (db/109)
 *   - that he has left the school  POST /api/players/:id/leave, the office
 *                                 (player.profile.manage): playerleave.jsx
 *                                 (db/180); "He has come back" is on Squad's
 *                                 "Left the school" list
 *   - his own sign-in              GET/POST /api/players/:id/own-signin[/office],
 *                                 under guardian.link.manage: the form on
 *                                 file (who signed it, when), a withdrawal,
 *                                 or opening him now: ownsignin.jsx (db/169)
 *
 * Squad number, playing role and the rest have no route, so they have no
 * field here. The name, the side and the birthday need player.profile.manage, the third
 * player.emergency.manage, and the public-name section guardian.link.manage
 * or player.public.withhold (it draws only what its read returns). A
 * demonstration offers no writes at all.
 *
 * Floors: nothing read under 12px, nothing pressed under 44px.
 */
import { NO_NUMBER, numberBody, numberSaid, readTyped } from "../lib/identityNumber.js";
import { IdentityCard, NumberFields, NumberSaid, useNumbers } from "./identitynumber.jsx";
import { bareName } from "../lib/bareName.js";
import { sameNameSaid } from "../lib/sameName.js";
import { SameName } from "./samename.jsx";
import { useEffect, useId, useMemo, useState } from "react";
import { D, T, textOn } from "../design/tokens.js";
import { api, signedIn } from "../lib/api.js";
import { readLive, useLive } from "../lib/live.js";
import { actWords, isCovered, stepNeeded, stepOf } from "../lib/secondStep.js";
import { Covered } from "../ui/covered.jsx";
import { holdsCapability } from "../rbac/index.js";
import { resolveBirthDate, BIRTH_DATE_MESSAGE, BORN_SEEN, CORRECT_OWN_CHILD, previewWords, seenAsked } from "@scrbrd/policy/date-of-birth";
import { teamLabel } from "@scrbrd/policy/teams";
import { useSideChoices } from "../lib/useSides.js";
import { WhoToRing } from "./family/childfile.jsx";
import { PublicNameStaff } from "./publicname.jsx";
import { GuardianLinks } from "./guardianlink.jsx";
import { FamilyLinks, mayFamilyLinks } from "./familylinks.jsx";
import { HandFields } from "./handFields.jsx";
import { LinkedByOffice } from "./parentLinks.jsx";
import { officeHolds } from "../lib/session.js";
import { OfficeOwnSignIn } from "./ownsignin.jsx";
import { RecordLeaving } from "./playerleave.jsx";
import { AfterCorrectionRows } from "./afteracorrection.jsx";
import { holds } from "../lib/family.js";
import { NAME_MAX, nameSaveable, tidyName } from "../lib/playerName.js";

/**
 * A parent's link to him has ended, and nobody has looked at his list since: SCRBRD asks the office, each week, until
 * somebody says it is right (db/238). Drawn only for whoever is asked. Changing or removing a number is the list's own,
 * under it; nothing is removed by SCRBRD.
 */
function ContactsAsked({ player }) {
  const [asked, setAsked] = useState(false), [said, setSaid] = useState("");
  useEffect(() => { let off = false; readLive("asks_mine").then((a) => { if (!off) setAsked(!!a?.some((x) => x.kind === "contacts" && x.children.some((c) => c.id === player.id))); }); return () => { off = true; }; }, [player.id]);
  const right = async () => {
    setSaid("");
    try { await api(`/api/players/${player.id}/emergency-contacts/checked`, { method: "POST" }); setAsked(false); setSaid("Recorded. SCRBRD stops asking."); }
    catch (e) { setSaid(actWords(e, "Not recorded. Try again.")); }
  };
  if (!asked) return said ? <p role="status" data-testid="contacts-asked-said" style={{ ...T.role.body, color: T.content.primary, margin: "0 0 8px" }}>{said}</p> : null;
  return (
    <div data-testid="contacts-asked" style={{ border: `1px solid ${T.line.strong}`, borderRadius: T.radius.md, padding: "12px", margin: "0 0 12px", display: "grid", gap: "8px" }}>
      <p style={{ ...T.role.body, color: T.content.primary, margin: 0 }}>A parent&apos;s link to {bareName(player.name)} has ended. Is every number here still somebody to ring if he is hurt? Remove any that isn&apos;t.</p>
      <button type="button" className="pressBtn" data-testid="contacts-asked-right" onClick={() => { void right(); }}
        style={{ ...T.role.body, fontWeight: 600, minHeight: "44px", padding: "0 16px", justifySelf: "start", borderRadius: T.radius.pill, border: `1px solid ${T.line.strong}`, background: "transparent", color: T.content.primary, cursor: "pointer" }}>
        These are right
      </button>
      {said && <p role="alert" style={{ ...T.role.body, color: T.semantic.criticalText, margin: 0 }}>{said}</p>}
    </div>
  );
}

/** Does this person hold anything Edit Profile could offer? Signed out: nothing. */
export function mayEditProfile(role) {
  return signedIn() && (holdsCapability(role, "player.profile.manage") || holdsCapability(role, "player.emergency.manage")
    || mayPublicName(role) || mayFamilyLinks(role));
}

/** The public-name section: a guardian's answer recorded by the office, or the never-public mark. */
function mayPublicName(role) {
  return holds(role, "guardian.link.manage") || holds(role, "player.public.withhold");
}

const SAY = {
  not_permitted: "You may not change this player's record.",
  team_required: "Choose a side.",
  effective_on_invalid: "That date is not a date.",
  effective_on_in_future: "A move cannot be dated in the future.",
  born_required: "Give a date of birth.",
  not_found: "That player is not on record.",
  name_required: "Give his name, two letters at least.",
  name_too_long: "That name is too long. Keep it to 80 characters.",
};
const words = (e) => actWords(e, e?.detail || SAY[e?.code] || BIRTH_DATE_MESSAGE[e?.code] || "The change was refused.");

const heading = () => ({ fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textMuted, letterSpacing: "0.08em", textTransform: "uppercase", margin: "0 0 6px" });
const field = () => ({ width: "100%", minHeight: "44px", padding: "9px 12px", background: D.surf2, boxSizing: "border-box",
  border: `1px solid ${D.border}`, borderRadius: D.md, color: D.textPrimary, fontFamily: D.body, fontSize: T.role.control.fontSize });
const note = (bad) => ({ fontFamily: D.body, fontSize: "12px", margin: "6px 0 0", color: bad ? textOn(D.rose) : D.textSecondary });

function Go({ children, disabled, onClick, testid }) {
  return (
    <button type="button" className="pressBtn" disabled={disabled} onClick={onClick} data-testid={testid}
      style={{ minHeight: "44px", padding: "8px 16px", borderRadius: D.pill, cursor: disabled ? "not-allowed" : "pointer",
        background: D.gradMain, border: `1px solid ${D.actEdge}`, color: D.actInk,
        fontFamily: D.head, fontSize: "12px", fontWeight: 700, opacity: disabled ? 0.45 : 1, marginTop: "8px" }}>{children}</button>
  );
}

/** @param {{ role: string, player: { id: string, name: string, team: string, born?: string|null }, teams: string[], onMoved: (team: string) => void, onRenamed?: () => void, onLeft?: () => void }} props */
export function EditProfile({ role, player, teams, onMoved, onRenamed, onLeft }) {
  const mayManage = holdsCapability(role, "player.profile.manage");
  const mayContacts = holdsCapability(role, "player.emergency.manage");
  return (
    <div data-testid="edit-profile" style={{ display: "grid", gap: "16px", marginTop: "12px", paddingTop: "12px", borderTop: `1px solid ${D.border}` }}>
      {mayManage && <EditName key={player.id} player={player} onRenamed={onRenamed}/>}
      {mayManage && <MoveSide player={player} teams={teams} onMoved={onMoved}/>}
      {mayManage && <EditStyle key={`style-${player.id}`} player={player} onSaved={onRenamed}/>}
      {mayManage && <CaptureBirthday role={role} player={player}/>}
      {mayCorrectBirthday(role) && <CorrectBirthday player={player}/>}
      {mayCorrectBirthday(role) && <IdentityCard key={`${player.id} ${player.idGivenAt ?? ""} ${player.idSeenAt ?? ""}`} player={player}/>}
      {mayContacts && (
        <div data-testid="edit-contacts">
          <p style={heading()}>Who to ring</p>
          <ContactsAsked player={player}/>
          <WhoToRing child={{ id: player.id, name: player.name }} role={role}/>
        </div>
      )}
      {mayFamilyLinks(role) && <FamilyLinks role={role} player={player}/>}
      {(officeHolds("guardian.link.manage") || holdsCapability(role, "safeguarding.concern.read")) && <LinkedByOffice player={player}/>}
      {holdsCapability(role, "guardian.link.manage") && <GuardianLinks role={role} player={player}/>}
      {officeHolds("guardian.link.manage") && <OfficeOwnSignIn player={player}/>}
      {mayPublicName(role) && <PublicNameStaff player={player}/>}
      {mayManage && <RecordLeaving key={`leave-${player.id}`} role={role} player={player} onLeft={onLeft}/>}
    </div>
  );
}

/**
 * Correcting his name (a misspelling, the name he goes by). Closed until
 * "Edit name" is pressed, so a slip of the thumb changes nothing. The route
 * writes full_name alone (roster-api.mjs rename); what is shown on a public
 * page is still the public-name rule's, below.
 */
function EditName({ player, onRenamed }) {
  const id = useId();
  const recorded = bareName(player.name);
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(recorded ?? "");
  const [said, setSaid] = useState({ text: "", bad: false });
  const [busy, setBusy] = useState(false);
  const next = tidyName(v);
  const [shared, setShared] = useState(/** @type {ReturnType<typeof sameNameSaid>} */ (null));
  const save = async (differentBoy = false) => {
    setBusy(true); setSaid({ text: "", bad: false }); setShared(null);
    try {
      await api(`/api/players/${player.id}/name`, { method: "POST", body: { fullName: next, ...(differentBoy ? { differentBoy } : {}) } });
      setOpen(false);
      setSaid({ text: "Name saved.", bad: false });
      onRenamed?.();
    } catch (e) {
      const same = sameNameSaid(e, next);
      if (same) setShared(same); else setSaid({ text: words(e), bad: true });
    }
    finally { setBusy(false); }
  };
  return (
    <div data-testid="edit-name">
      <p style={heading()}>Name</p>
      {!open && (
        <button type="button" className="pressBtn" data-testid="edit-name-open"
          onClick={() => { setV(recorded ?? ""); setSaid({ text: "", bad: false }); setShared(null); setOpen(true); }}
          style={{ minHeight: "44px", padding: "8px 16px", borderRadius: D.pill, cursor: "pointer", background: "transparent",
            border: `1px solid ${D.border}`, color: D.textPrimary, fontFamily: D.head, fontSize: "12px", fontWeight: 700 }}>Edit name</button>
      )}
      {open && <>
        <label htmlFor={id} style={{ ...note(false), display: "block" }}>Full name</label>
        <input id={id} value={v} maxLength={120} autoComplete="off" onChange={(e) => { setV(e.target.value); setShared(null); }} style={field()} data-testid="edit-name-input"/>
        {next.length > NAME_MAX && <p role="alert" style={note(true)}>{SAY.name_too_long}</p>}
        {shared && <SameName said={shared} busy={busy} onDifferent={() => save(true)}/>}
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <Go disabled={busy || !nameSaveable(v, recorded)} onClick={() => save()} testid="edit-name-save">{busy ? "Saving…" : "Save name"}</Go>
          <button type="button" className="pressBtn" data-testid="edit-name-cancel" onClick={() => { setOpen(false); setSaid({ text: "", bad: false }); }}
            style={{ minHeight: "44px", padding: "8px 16px", marginTop: "8px", borderRadius: D.pill, cursor: "pointer", background: "transparent",
              border: `1px solid ${D.border}`, color: D.textSecondary, fontFamily: D.head, fontSize: "12px", fontWeight: 700 }}>Cancel</button>
        </div>
      </>}
      {said.text && <p role={said.bad ? "alert" : "status"} style={note(said.bad)}>{said.text}</p>}
    </div>
  );
}

function MoveSide({ player, teams, onMoved }) {
  const id = useId();
  const [to, setTo] = useState(player.team);
  const [said, setSaid] = useState({ text: "", bad: false });
  const [busy, setBusy] = useState(false);
  const options = useSideChoices(player.school, [...teams, player.team]);
  const move = async () => {
    setBusy(true); setSaid({ text: "", bad: false });
    try {
      await api(`/api/players/${player.id}/team`, { method: "POST", body: { teamCode: to } });
      onMoved(to);
    } catch (e) { setSaid({ text: words(e), bad: true }); }
    finally { setBusy(false); }
  };
  return (
    <div data-testid="edit-side">
      <label htmlFor={id} style={heading()}>Side</label>
      <select id={id} value={to} onChange={(e) => setTo(e.target.value)} style={field()} data-testid="edit-side-select">
        {options.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
      </select>
      <Go disabled={busy || to === player.team} onClick={move} testid="edit-side-save">Move him</Go>
      {said.text && <p role="alert" style={note(said.bad)}>{said.text}</p>}
    </div>
  );
}

/** How he bats and what he bowls, put right later. Only what was changed is sent. */
function EditStyle({ player, onSaved }) {
  const recorded = { battingStyle: player.batHand ?? "", bowlingArm: player.bowlArm ?? "", bowlingStyle: player.bowlStyle ?? "" };
  const [kept, setKept] = useState(recorded);
  const [v, setV] = useState(recorded);
  const [said, setSaid] = useState({ text: "", bad: false });
  const [busy, setBusy] = useState(false);
  const changed = Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== kept[k]).map(([k, x]) => [k, x || null]));
  const save = async () => {
    setBusy(true); setSaid({ text: "", bad: false });
    try {
      await api(`/api/players/${player.id}/style`, { method: "POST", body: changed });
      setKept(v); setSaid({ text: "Saved.", bad: false });
      onSaved?.();
    } catch (e) { setSaid({ text: words(e), bad: true }); }
    finally { setBusy(false); }
  };
  return (
    <div data-testid="edit-style">
      <HandFields value={v} onChange={(next) => { setV(next); setSaid({ text: "", bad: false }); }} testid="edit-hand"/>
      <Go disabled={busy || !Object.keys(changed).length} onClick={save} testid="edit-style-save">{busy ? "Saving…" : "Save batting and bowling"}</Go>
      {said.text && <p role={said.bad ? "alert" : "status"} style={note(said.bad)}>{said.text}</p>}
    </div>
  );
}

/**
 * Only for a boy the school's own gaps list says has no birthday: the route
 * writes only where there is none, and correcting a wrong one is a larger
 * decision it keeps out of reach on purpose.
 */
function CaptureBirthday({ role, player }) {
  const [nonce, setNonce] = useState(0);
  const gapsRead = useLive("dob_gaps", role, nonce);
  const gaps = gapsRead.rows;
  const [v, setV] = useState({ born: "", ...NO_NUMBER });
  const [said, setSaid] = useState({ text: "", bad: false });
  const [busy, setBusy] = useState(false);
  const idBorn = useId();
  const [twice, setTwice] = useState(/** @type {ReturnType<typeof numberSaid>} */ (null));
  const missing = gaps.some((g) => g.kind === "no_dob" && g.playerId === player.id);
  // An ID number, first or not, is the office's to write (db/173): the field
  // is the office's alone, and the server refuses it from anyone else.
  const numbers = useNumbers(missing && mayCorrectBirthday(role) ? player.school : null);
  if (!missing && isCovered(gapsRead)) return (
    <div data-testid="edit-dob"><p style={heading()}>Date of birth</p><Covered step={gapsRead.step} compact onRetry={() => setNonce((n) => n + 1)} testId="edit-dob-covered"/></div>
  );
  if (!missing) return null;
  const check = readTyped(v);
  const save = async () => {
    setBusy(true); setSaid({ text: "", bad: false }); setTwice(null);
    try {
      await api(`/api/players/${player.id}/date-of-birth`, { method: "POST", body: { born: v.born || undefined, ...numberBody(v) } });
      setV({ born: "", ...NO_NUMBER }); setNonce((n) => n + 1);
      setSaid({ text: "Date of birth recorded.", bad: false });
    } catch (e) { setTwice(numberSaid(e)); setSaid({ text: numberSaid(e) ? "" : words(e), bad: true }); }
    finally { setBusy(false); }
  };
  return (
    <div data-testid="edit-dob">
      <p style={heading()}>Date of birth</p>
      <p style={note(false)}>None is on record for {player.name}.</p>
      <label htmlFor={idBorn} style={{ ...note(false), display: "block" }}>Date of birth</label>
      <input id={idBorn} type="date" value={v.born} onChange={(e) => setV((x) => ({ ...x, born: e.target.value }))} style={field()} data-testid="edit-dob-born"/>
      {numbers.data && <NumberFields value={v} onChange={setV} kept={numbers.data.kept === true} words="Identity number (an SA ID gives the date above)"/>}
      {check && check.ok === false && <p role="alert" style={note(true)}>{check.words}</p>}
      <NumberSaid said={twice} player={player.id}/>
      <Go disabled={busy || !check?.ok} onClick={save} testid="edit-dob-save">Record it</Go>
      {said.text && <p role={said.bad ? "alert" : "status"} style={note(said.bad)}>{said.text}</p>}
    </div>
  );
}

/**
 * The school office's three capabilities together (db/172's
 * player_born_office(), which the server asks again): the principal, the
 * director of sport and the sports administrator each lack one of them, and
 * SCRBRD's own people are no school's office (lib/session.js officeHolds()).
 */
export function mayCorrectBirthday(role) {
  return signedIn() && officeHolds("guardian.link.manage") && ["player.profile.manage", "player.identity.read", "guardian.link.manage"]
    .every((c) => holdsCapability(role, c));
}

/** The school's day (Johannesburg), yyyy-mm-dd. */
const todayIso = () => new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);

/** How a change came about, in the office's words. */
const HOW = { capture: "recorded", correction: "corrected", import: "from a roster import", owner: "by SCRBRD" };
const day = (iso) => {
  const d = iso ? new Date(`${String(iso).slice(0, 10)}T00:00:00Z`) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "none";
};
const when = (ts) => {
  const d = ts ? new Date(ts) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Johannesburg" }) : "";
};

/**
 * Correcting a date of birth already on record: the office only, and every
 * change is kept, before and after, who and when (Kameel, 20 Nov 2026). The
 * server refuses a date that disagrees with the ID number on his record; a
 * boy with no date at all is CaptureBirthday's above. Draws nothing for a
 * person the server does not answer.
 */
function CorrectBirthday({ player }) {
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState(/** @type {{ born: string|null, changes: any[] } | null} */ (null));
  const [born, setBorn] = useState("");
  const [why, setWhy] = useState("");
  const [said, setSaid] = useState({ text: "", bad: false });
  // db/188 (Q5): what the office saw, asked when the new date makes him 18
  // within 60 days and the one on record did not.
  const [seen, setSeen] = useState("");
  // The server's own answer, should the school's day and this device's differ.
  const [seenRequired, setSeenRequired] = useState(false);
  // db/188: what followed, as the correction answered it, with its acts.
  const [followups, setFollowups] = useState(/** @type {{ schoolId: string, rows: any[] } | null} */ (null));
  const [busy, setBusy] = useState(false);
  // db/190 (the re-dating design §5.1): what the save will do, worked out by
  // the database itself (player_born_correct_preview(): the correction made
  // and rolled back), for the date typed. null: nothing asked yet.
  const [preview, setPreview] = useState(/** @type {{ born: string, p: any } | null} */ (null));
  const [shut, setShut] = useState(/** @type {import("../lib/secondStep.js").SecondStep | null} */ (null));
  // An office person who is his own guardian corrects nothing of his (Q8):
  // asked once, of the date on record, before anything is typed.
  const [ownChild, setOwnChild] = useState(false);
  const idBorn = useId(), idWhy = useId(), idHint = useId(), idSeen = useId(), idPreview = useId();
  useEffect(() => {
    let live = true;
    api(`/api/players/${player.id}/date-of-birth/changes`)
      .then((r) => { if (live) { setState({ born: r?.born ?? null, changes: Array.isArray(r?.changes) ? r.changes : [] }); setShut(isCovered(r) ? stepOf(r) : null); } })
      .catch((e) => { if (live) { setState(null); setShut(stepNeeded(e)); } });
    return () => { live = false; };
  }, [player.id, nonce]);
  useEffect(() => {
    if (!state?.born) return undefined;
    let live = true;
    api(`/api/players/${player.id}/date-of-birth/correction/preview`, { method: "POST", body: { born: state.born } })
      .then(() => { if (live) setOwnChild(false); })
      .catch((e) => { if (live) setOwnChild(/** @type {any} */ (e)?.code === "own_child"); });
    return () => { live = false; };
  }, [player.id, state?.born]);
  const check = born ? resolveBirthDate({ born }) : null;
  const typed = check?.ok ? check.born : null;
  // The preview for the date typed, read a moment after the typing stops.
  useEffect(() => {
    if (!typed || ownChild || !state?.born || typed === state.born) { setPreview(null); return undefined; }
    let live = true;
    const t = setTimeout(() => {
      api(`/api/players/${player.id}/date-of-birth/correction/preview`, { method: "POST", body: { born: typed } })
        .then((p) => { if (live) setPreview({ born: typed, p }); })
        .catch((e) => { if (live) setPreview({ born: typed, p: { error: /** @type {any} */ (e)?.code ?? "refused" } }); });
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [player.id, typed, ownChild, state?.born]);
  if (shut && !state?.born) return (
    <div data-testid="edit-dob-shut"><p style={heading()}>Date of birth</p><Covered step={shut} compact onRetry={() => setNonce((n) => n + 1)}/></div>
  );
  if (!state || !state.born) return null;
  const reason = /[\p{L}\p{N}]/u.test(why) ? why.trim() : "";
  const asked = !!check?.ok && (seenRequired || seenAsked(state.born, check.born, todayIso()) || (preview?.born === typed && preview?.p?.seenAsked === true));
  const shown = preview && preview.born === typed ? preview.p : null;
  const pw = shown && !shown.error ? previewWords(shown) : null;
  if (ownChild) {
    return (
      <div data-testid="edit-dob-correct">
        <p style={heading()}>Correct the date of birth</p>
        <p style={note(false)} data-testid="edit-dob-own-child">{CORRECT_OWN_CHILD}</p>
      </div>
    );
  }
  const save = async () => {
    setBusy(true); setSaid({ text: "", bad: false }); setFollowups(null); setPreview(null);
    try {
      const r = await api(`/api/players/${player.id}/date-of-birth/correction`,
                          { method: "POST", body: { born, reason, ...(asked && seen ? { seen } : {}) } });
      setBorn(""); setWhy(""); setSeen(""); setSeenRequired(false); setNonce((n) => n + 1);
      setFollowups(r?.schoolId && Array.isArray(r?.followups) && r.followups.length ? { schoolId: r.schoolId, rows: r.followups } : null);
      setSaid({ text: r?.unchanged ? "That is the date already on record." : "Date of birth corrected.", bad: false });
    } catch (e) {
      if (/** @type {any} */ (e)?.code === "seen_required") setSeenRequired(true);
      setSaid({ text: words(e), bad: true });
    }
    finally { setBusy(false); }
  };
  return (
    <div data-testid="edit-dob-correct">
      <p style={heading()}>Correct the date of birth</p>
      <p style={note(false)} data-testid="edit-dob-on-record">On record for {player.name}: {day(state.born)}.</p>
      <p style={note(false)}>Every change is kept: the date before and after, who made it and when. If his ID number is on file, the date must agree with it.</p>
      <label htmlFor={idBorn} style={{ ...note(false), display: "block" }}>The right date of birth</label>
      <input id={idBorn} type="date" value={born} onChange={(e) => setBorn(e.target.value)} style={field()} data-testid="edit-dob-correct-born"/>
      {check && check.ok === false && <p role="alert" style={note(true)}>{BIRTH_DATE_MESSAGE[check.reason] || check.reason}</p>}
      <label htmlFor={idWhy} style={{ ...note(false), display: "block" }}>Why are you correcting it?</label>
      <input id={idWhy} value={why} maxLength={200} aria-describedby={idHint} onChange={(e) => setWhy(e.target.value)}
        style={field()} data-testid="edit-dob-correct-reason" placeholder="Birth certificate seen"/>
      <p id={idHint} style={note(false)}>For example: birth certificate seen. Kept with the change.</p>
      {asked && (
        <fieldset data-testid="edit-dob-correct-seen" aria-describedby={idSeen}
          style={{ border: `1px solid ${D.border}`, borderRadius: D.md, margin: "8px 0 0", padding: "6px 12px 10px" }}>
          <legend style={{ ...note(false), padding: "0 4px", fontWeight: 700, color: D.textPrimary }}>What did you see?</legend>
          <p id={idSeen} style={{ ...note(false), marginTop: 0 }}>This date makes him 18 within 60 days, and his own sign-in then opens on it.</p>
          {Object.entries(BORN_SEEN).map(([k, label]) => (
            <label key={k} style={{ display: "flex", alignItems: "center", gap: "10px", minHeight: "44px", cursor: "pointer",
                                    fontFamily: D.body, fontSize: "14px", color: D.textPrimary }}>
              <input type="radio" name={idSeen} value={k} checked={seen === k} onChange={() => setSeen(k)}
                data-testid={`edit-dob-correct-seen-${k}`} style={{ width: "20px", height: "20px", margin: 0 }}/>
              {label}
            </label>
          ))}
        </fieldset>
      )}
      {typed && typed !== state.born && (
        <div id={idPreview} role="status" aria-live="polite" data-testid="edit-dob-preview"
          style={{ marginTop: "8px", padding: "8px 12px", borderRadius: D.md, border: `1px solid ${D.border}`, background: D.surf2 }}>
          {!shown && <p style={{ ...note(false), marginTop: 0 }}>Working out what this changes…</p>}
          {shown?.error && <p style={{ ...note(false), marginTop: 0 }} data-testid="edit-dob-preview-refused">{words({ code: shown.error })}</p>}
          {pw && (
            <>
              <p style={{ ...note(false), marginTop: 0, color: D.textPrimary, fontSize: "14px" }} data-testid="edit-dob-preview-will">{pw.will}</p>
              {pw.waits && <p style={note(false)} data-testid="edit-dob-preview-waits">{pw.waits}</p>}
              {pw.told && <p style={note(false)} data-testid="edit-dob-preview-told">{pw.told}</p>}
            </>
          )}
        </div>
      )}
      <Go disabled={busy || !check?.ok || !reason || (asked && !seen)} onClick={save} testid="edit-dob-correct-save">Correct it</Go>
      {said.text && <p role={said.bad ? "alert" : "status"} style={note(said.bad)} data-testid="edit-dob-correct-said">{said.text}</p>}
      {followups && (
        <div data-testid="edit-dob-links">
          <p style={{ ...note(false), fontWeight: 700 }}>What followed</p>
          <AfterCorrectionRows schoolId={followups.schoolId} playerId={player.id} rows={followups.rows}/>
        </div>
      )}
      {state.changes.length > 0 && (
        <ul data-testid="edit-dob-changes" style={{ listStyle: "none", padding: 0, margin: "10px 0 0", display: "grid", gap: "4px" }}>
          {state.changes.map((c, i) => (
            <li key={`${c.at}-${i}`} style={note(false)}>
              {when(c.at)}: {day(c.was)} to {day(c.became)}, {HOW[c.how] || c.how}{c.by ? `, by ${c.by}` : ""}{c.reason ? `: ${c.reason}` : ""}.
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
