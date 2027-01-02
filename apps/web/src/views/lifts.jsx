/**
 * Parent lift clubs, phase 1: the arrangement (SCRBRD-124; db/70); and at the
 * end of this file phase 2, the day (db/76): the driver's and the family's
 * day cards, the coach's expected list, the office's exceptions and purge
 * list, and the boy of eighteen's own line.
 *
 * Three pieces, over services/api/write/lift-api.mjs:
 *
 *   LiftsPanel             the fixture card (the Squad screen, beside
 *                          Availability, until STEP 4's P3 exists): the offers
 *                          on the side's fixture, a seat asked for, withdrawn
 *                          or confirmed again, in words; the driver's own card
 *                          with her requests to accept or decline; the offer
 *                          form (a round trip is two offers made by one form);
 *                          and, for the office, the counts. For a pupil of
 *                          eighteen still at school (Kameel's follow-up,
 *                          2026-10-01), a simple "Ask for a seat" for himself
 *                          on his own fixtures; the server decides who that
 *                          is, and for anybody else the list is empty.
 *   LiftPolicyPanel        Settings → School: the principal signs the
 *                          school's lift policy, or withdraws it.
 *   LiftDeclarationPanel   Settings → Me (the family's own page until STEP 4's
 *                          Family exists): where she stands — may she drive,
 *                          and if not why, in the school's words — and her
 *                          yearly declaration.
 *
 * WHAT THESE SCREENS DECIDE: nothing. Every act is one route, every route one
 * database function, and a refusal comes back as a word this file puts into a
 * sentence. Who a parent sees is the database's: the offers on her son's side,
 * the other passengers only once her own seat is confirmed (D6), numbers only
 * on the day (phase 2's card). Nothing is shown when the module is not live at
 * the school: a switch that is off is not on the screen.
 *
 * NO ADDRESS ANYWHERE. The meeting point is the school's named spot or the
 * ground (D3); the only free text is the driver's 120-character note, and its
 * field says "a public place, never a home".
 */
import { useEffect, useId, useMemo, useState } from "react";
import { D, T, inkOn, textOn } from "../design/tokens.js";
import { Badge, Card } from "../ui/primitives.jsx";
import { useLive } from "../lib/live.js";
import { onBeat } from "../lib/beat.js";
import { api, signedIn } from "../lib/api.js";
import { isOff, useFeatures } from "../lib/features.js";
import { profile, schoolsWhere } from "../lib/session.js";
import { humanDay, humanWhen } from "../lib/format.js";
import { roleGrants } from "@scrbrd/policy/roles";
import { isTheirs } from "../lib/family.js";
import { EXCEPTION_WORDS } from "../lib/liftWords.js";
import { sidesOf, otherSideOf } from "../lib/matchCentre.js";

const TZ = "Africa/Johannesburg";

/** May the day's card ask again by itself? Only where nobody reading it is a driver. @param {Record<string, any[] | null>} day */
export const mayKeepAsking = (day) => {
  const rows = Object.values(day ?? {}).flatMap((r) => r ?? []);
  return rows.length > 0 && !rows.some((e) => e.as === "driver");
};

/**
 * The school's starting point for its own policy (§3.2): every point the
 * design lists, in plain words, for the principal to make the school's own.
 * A DRAFT for Kameel's words; nothing here is enforced but the two switches.
 */
export const LIFT_POLICY_TEMPLATE = [
  "Lifts to fixtures are arranged between families. The school makes a place for families to arrange them; it does not operate lifts, inspect or insure any car, or assign any child to any car.",
  "A parent who offers lifts declares once a year that she holds a valid driving licence, that the car is insured and roadworthy, and that every passenger will wear a seat belt. These are the parent's own statements; the school does not verify them.",
  "Every lift is agreed by the boy's own parent or guardian for that lift, with that driver. A boy under eighteen does not arrange a lift himself.",
  "Lifts meet at the school's named meeting point or at the ground, never at a home. No address is ever asked for.",
  "If a boy is not collected, the driver stays with him and rings the school office.",
  "Any concern about a lift, or about anybody's conduct, goes to the school's Designated Safeguarding Officer. The DSO card is on every screen.",
].join("\n\n");

/** A seat's status, in the family's words. */
const SEAT_WORDS = {
  confirmed: "Confirmed",
  requested: "Asked for — waiting for the driver",
  invited: "Invited — waiting for you",
  awaiting_driver: "The fixture moved — waiting for the driver",
  awaiting_guardian: "Changed — please confirm again",
  declined: "Not accepted",
  withdrawn: "Withdrawn",
  cancelled: "No longer available",
  void: "No longer available",
};
/** The driver's words, where hers differ: a yes that is owed is the family's, never hers. */
const DRIVER_SEAT_WORDS = { ...SEAT_WORDS, awaiting_guardian: "Waiting for his family's yes" };
const seatColor = (s) => (s === "confirmed" ? D.emerald
  : s === "awaiting_guardian" || s === "awaiting_driver" || s === "requested" ? D.amber
  : D.textMuted);

/** A refusal's word, as a sentence. */
const REFUSAL = {
  not_signed_in: "Your session has ended. Sign in again; nothing was changed.",
  not_permitted: "You cannot do that for this lift.",
  module_disabled: "Lift clubs are not switched on at this school.",
  version_conflict: "The lift changed while you were looking at it. It has been reloaded; look again.",
  already_on_a_lift: "He already has a seat on another lift for this leg.",
  already_offered: "You already offer this leg of this fixture.",
  seats_full: "That is more boys than the seats offered.",
  one_to_one_not_allowed: "The school's policy does not allow one boy alone with a driver who is not his parent. Accept two together, or none.",
  awaiting_driver: "The fixture has moved. The driver must confirm she still offers the lift first.",
  awaiting_guardian: "The family has not yet said yes to the lift as it now stands.",
  consent_not_granted: "The school has not recorded your consent to the processing of your child's information, which lift clubs need. Ask the school office.",
  pupil_excluded: "Lift clubs are arranged between parents. A pupil does not drive or offer lifts, or ask for anybody but himself.",
  not_yet_eighteen: "A pupil under eighteen does not ask for a seat himself: his parent asks for him.",
  not_at_school: "Only a pupil still at the school may ask for a seat himself.",
  driver_own_child: "Your own son rides with you; he needs no seat.",
  not_on_side: "He is not in this side.",
  offer_not_open: "This lift is not taking requests.",
  offer_ended: "This lift is no longer available.",
  fixture_not_ahead: "This fixture is not ahead any more.",
  meet_after_start: "The way there must meet before the fixture starts.",
  meet_before_start: "The way home must meet after the fixture starts.",
  meet_at_past: "That meeting time has passed.",
  more_seats_than_declared: "That is more seats than your declaration names.",
  seats_below_confirmed: "That is fewer seats than boys already confirmed.",
  no_child_on_side: "You may offer lifts only to your own son's fixtures.",
  no_declaration: "Make your yearly driver's declaration first (Settings → Me).",
  declaration_expired: "Your driver's declaration has expired. Make a new one in Settings → Me.",
  clearance_required: "The school's policy asks drivers for the three CSA clearances, and the office has not recorded all three.",
  declaration_incomplete: "Every statement must be ticked.",
  contact_required: "Choose the number the families should ring you on.",
  registration: "That registration is not one we can read: letters, numbers and spaces.",
  vehicle_description: "Describe the car in 3 to 60 characters.",
  policy_too_short: "The policy must be at least 200 characters.",
  policy_too_long: "The policy must be at most 6000 characters.",
  no_live_policy: "There is no policy to withdraw.",
  nothing_to_reaffirm: "Nothing has changed under this lift.",
  legs: "Choose the way there, the way home, or both.",
  note_too_long: "The note is at most 120 characters.",
};
const say = (e) => REFUSAL[e?.code] ?? (e?.status ? `Not done. The server said ${e.code || `HTTP ${e.status}`}.` : "Could not reach the server. Nothing was changed.");

/**
 * Her yes to a seat he took himself (db/206), refused: what happened to the
 * seat and what she can do. No reason for the correction, no other child.
 */
const YES_REFUSAL = {
  one_to_one_not_allowed: "His seat has ended: the school does not allow one boy alone in the car with a driver who is not his parent. Please make other arrangements.",
  driver_own_child: "His seat has ended: the driver is his own parent or guardian, so he needs no seat on this lift. If he is not riding with them, please make other arrangements.",
  seat_ended: "His seat on this lift has already ended. Please make other arrangements.",
  not_waiting: "This seat already has a parent's yes. There is nothing more to do.",
  module_disabled: "Lift clubs are switched off at this school, so your yes was not kept and his seat will end. Please make other arrangements.",
  not_permitted: "You cannot say yes to this seat. Ask his other parent, or the school office.",
};
/** Her yes stands, and he may not be the only child in the car: the driver takes him with another, or not at all. */
const YES_KEPT = "Your yes is kept. The driver is asked again.";

/** "Sat 3 Oct", "07:15", on the Johannesburg clock. */
const saDay = (t) => new Date(t).toLocaleDateString("en-CA", { timeZone: TZ });
const saClock = (t) => new Date(t).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
/** A day (YYYY-MM-DD) and a clock (HH:MM) in Johannesburg, as an instant. South Africa keeps no summer time. */
const saInstant = (day, clock) => `${day}T${clock}:00+02:00`;

const label = () => ({ fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textMuted, letterSpacing: "0.08em", textTransform: "uppercase" });
const body = () => ({ fontFamily: D.body, fontSize: "13px", color: D.textPrimary, lineHeight: 1.5 });
const muted = () => ({ fontFamily: D.body, fontSize: "12px", color: D.textMuted, lineHeight: 1.5 });
const alert = () => ({ fontFamily: D.body, fontSize: "12px", color: textOn(D.rose), marginTop: "6px" });

/**
 * The controls, at the floors the redesign holds every new screen to (§3.2,
 * §3.5): nothing read under 12px, nothing pressed under 44px.
 */
function Btn({ children, onClick, variant = "primary", disabled, ...rest }) {
  const bg = variant === "primary" ? D.gradMain : variant === "danger" ? D.rose : "transparent";
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="pressBtn" {...rest} style={{
      minHeight: "44px", padding: "8px 16px", borderRadius: D.pill, cursor: disabled ? "not-allowed" : "pointer",
      border: `1px solid ${variant === "ghost" ? D.border : variant === "primary" ? D.actEdge : "transparent"}`, background: bg,
      color: variant === "ghost" ? D.textPrimary : variant === "primary" ? D.actInk : inkOn(bg), fontFamily: D.head, fontSize: "13px", fontWeight: 700,
      opacity: disabled ? 0.45 : 1 }}>{children}</button>
  );
}
const fieldStyle = () => ({ width: "100%", minHeight: "44px", padding: "9px 12px", background: D.surf2, boxSizing: "border-box",
  border: `1px solid ${D.border}`, borderRadius: D.md, color: D.textPrimary, fontFamily: D.body, fontSize: T.role.control.fontSize });
const fieldLabel = () => ({ display: "block", fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textMuted,
  letterSpacing: "0.04em", marginBottom: "5px" });
function Input({ label: words, value, onChange, type = "text", ...rest }) {
  const id = useId();
  return (
    <div style={{ marginBottom: "12px" }}>
      <label htmlFor={id} style={fieldLabel()}>{words}</label>
      <input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} {...rest} style={fieldStyle()}/>
    </div>
  );
}
function Select({ label: words, value, onChange, options, ...rest }) {
  const id = useId();
  return (
    <div style={{ marginBottom: "12px" }}>
      <label htmlFor={id} style={fieldLabel()}>{words}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} {...rest} style={fieldStyle()}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

/** A checkbox with its words, 44px to tap. */
function Tick({ checked, onChange, children, testid }) {
  return (
    <label style={{ display: "flex", gap: "10px", alignItems: "flex-start", minHeight: "44px", cursor: "pointer", ...body() }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={testid}
        style={{ width: "20px", height: "20px", marginTop: "2px", flexShrink: 0 }}/>
      <span>{children}</span>
    </label>
  );
}

/** Where the caller stands at a school; refetched when `nonce` moves. */
function useStanding(schoolId, nonce = 0) {
  const [s, setS] = useState(null);
  useEffect(() => {
    if (!schoolId) return undefined;
    let gone = false;
    api(`/api/lifts/standing?schoolId=${schoolId}`).then((r) => { if (!gone) setS(r); }).catch(() => { if (!gone) setS(null); });
    return () => { gone = true; };
  }, [schoolId, nonce]);
  return s;
}

// ══════════════════════════════════════════════════════════════════
//  The fixture card: Lifts
// ══════════════════════════════════════════════════════════════════

/**
 * @param {{ role: string, team: string }} props
 */
export function LiftsPanel({ role, team }) {
  const family = schoolsWhere("transport.lift.arrange");
  const office = schoolsWhere("transport.lift.oversee");
  // A pupil — he arranges, receives and oversees no lift, and reads his own
  // file (selfaccess's medical.details.read, which no coach holds): his own
  // seat only, if the server lists him on any lift — at eighteen and still at
  // school. Presentation, not an authorization answer: the list is the
  // server's, and it is empty for anybody else.
  const pupil = !family.length && !office.length && !schoolsWhere("transport.lift.receive").length
    && (profile()?.assignments ?? []).some((a) => roleGrants(a.role, "medical.details.read"));
  const [picked, setPicked] = useState("");
  const { rows: matches } = useLive("matches", role);
  const upcoming = useMemo(() => (matches ?? [])
    .filter((m) => m.homeTeam === team && m.status === "upcoming" && m.startsAt && new Date(m.startsAt) > new Date())
    .sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt))), [matches, team]);
  const match = upcoming.find((m) => m.id === picked) ?? upcoming[0] ?? null;
  if (pupil && upcoming.length) return <SelfLifts upcoming={upcoming.slice(0, 5)}/>;
  if (!match || (!family.length && !office.length)) return null;
  // On the day (db/76), a parent on the staff drives from here too.
  return (
    <>
      {family.length > 0 && inLiftDay(match.startsAt) && <LiftDayCards match={match}/>}
      <LiftsForFixture key={match.id} match={match} upcoming={upcoming} onPick={setPicked}
        familySchool={family[0]?.id ?? null} office={office.length > 0}/>
    </>
  );
}

/**
 * Lifts on ONE fixture, for the family and pupil apps (step 4 P3, S3): a
 * parent's or a pupil's menu has no Squad screen, so the fixture they open is
 * where lifts are asked for. The same blocks as LiftsPanel, for this fixture
 * only; the server decides what is listed (empty for anybody it is not for).
 * @param {{ match: any }} props
 */
export function FixtureLifts({ match, child = null }) {
  const family = schoolsWhere("transport.lift.arrange");
  const pupil = !family.length && (profile()?.assignments ?? []).some((a) => roleGrants(a.role, "medical.details.read"));
  if (!match?.id) return null;
  // On the day (db/76): the day cards, whatever the fixture's status — the
  // way home is after the start. A pupil's is his own seat, at eighteen.
  const day = (family.length || pupil) && inLiftDay(match.startsAt)
    ? <LiftDayCards match={match} childId={pupil ? null : child?.id ?? null}/> : null;
  if (match.status !== "upcoming") return day;
  if (pupil) return <>{day}<SelfLifts upcoming={[match]}/></>;
  if (!family.length) return null;
  return <>{day}<LiftsForFixture key={match.id} match={match} upcoming={[match]} onPick={() => {}}
    familySchool={family[0]?.id ?? null} office={false}/></>;
}

/** One act, then reload; a refusal said beside the thing it refused. */
function useAct(reload) {
  const [said, setSaid] = useState({ at: null, text: "" });
  // `words`: this act's own refusals, each of which may have ended the thing
  // it was about, so the list is read again.
  const act = async (at, path, payload, words = null) => {
    setSaid({ at, text: "" });
    try {
      const r = await api(path, { method: "POST", body: payload ?? {} });
      if (r?.askedAgain) setSaid({ at, text: YES_KEPT, kept: true });
      reload();
      return true;
    } catch (e) {
      if (e?.code === "version_conflict" || words?.[e?.code]) reload();
      setSaid({ at, text: words?.[e?.code] ?? say(e) });
      return false;
    }
  };
  return { act, said };
}

/**
 * A pupil's own lifts (Kameel's follow-up, 2026-10-01): a boy of eighteen
 * still at school asks a seat for himself on his own fixtures, withdraws it,
 * and once it is confirmed reads who drives. Under eighteen, gone from
 * school, or the module off, the server lists nothing and nothing is shown.
 */
function SelfLifts({ upcoming }) {
  const [nonce, setNonce] = useState(0);
  const [byMatch, setByMatch] = useState({});
  const { act, said } = useAct(() => setNonce((n) => n + 1));
  const ids = upcoming.map((m) => m.id).join(",");
  useEffect(() => {
    let gone = false;
    Promise.all(upcoming.map((m) => api(`/api/matches/${m.id}/lifts`)
      .then((r) => [m.id, (r.rows ?? []).filter((o) => (o.myChildren ?? []).some((c) => c.how === "self"))])
      .catch(() => [m.id, []])))
      .then((pairs) => { if (!gone) setByMatch(Object.fromEntries(pairs)); });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ids` is the list's identity
  }, [ids, nonce]);
  const shown = upcoming.filter((m) => (byMatch[m.id] ?? []).length > 0);
  if (!shown.length) return null;
  return (
    <Card sx={{ padding: "14px 16px", marginBottom: "16px" }} data-testid="lifts-self">
      <div style={label()}>Lifts</div>
      <p style={{ ...muted(), margin: "4px 0 0" }}>
        Arranged between families; the school facilitates and does not operate lifts. At eighteen you may ask for a seat for yourself.
      </p>
      {shown.map((m) => (
        <div key={m.id} style={{ marginTop: "12px" }}>
          <div style={{ ...body(), fontWeight: 600 }}>v {otherSideOf(m) ?? sidesOf(m).away.full} · {humanWhen(m.date, m.time)}</div>
          <div style={{ display: "grid", gap: "8px", marginTop: "8px" }}>
            {byMatch[m.id].map((o) => <OfferRow key={o.id} o={o} act={act} said={said}/>)}
          </div>
        </div>
      ))}
    </Card>
  );
}

/**
 * Offers, seats and the office's counts, where lift clubs are on for this
 * person. Off, they are not drawn and nothing is asked for: the server refuses
 * every read of an arrangement (the day's own cards are never gated, db/76).
 */
function LiftsForFixture(props) {
  const { features, ready } = useFeatures();
  return !ready || isOff(features, "lift_club") ? null : <LiftsOnFixture {...props}/>;
}

function LiftsOnFixture({ match, upcoming, onPick, familySchool, office }) {
  const [nonce, setNonce] = useState(0);
  const [offers, setOffers] = useState([]);
  const [summary, setSummary] = useState([]);
  const standing = useStanding(familySchool, nonce);
  const reload = () => setNonce((n) => n + 1);
  const { act, said } = useAct(reload);

  useEffect(() => {
    let gone = false;
    if (familySchool) {
      api(`/api/matches/${match.id}/lifts`).then((r) => { if (!gone) setOffers(r.rows ?? []); }).catch(() => { if (!gone) setOffers([]); });
    }
    if (office) {
      api(`/api/matches/${match.id}/lifts/summary`).then((r) => { if (!gone) setSummary(r.rows ?? []); }).catch(() => { if (!gone) setSummary([]); });
    }
    return () => { gone = true; };
  }, [match.id, familySchool, office, nonce]);

  const familyLive = Boolean(standing?.moduleLive);
  if (!familyLive && !(office && summary.length)) return null;
  const mine = offers.filter((o) => o.mine);
  const others = offers.filter((o) => !o.mine);

  return (
    <Card sx={{ padding: "14px 16px", marginBottom: "16px" }} data-testid="lifts-panel">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "12px", flexWrap: "wrap" }}>
        <div>
          <div style={label()}>Lifts</div>
          <div data-testid="lifts-fixture" style={{ ...body(), marginTop: "4px" }}>
            v {otherSideOf(match) ?? sidesOf(match).away.full} · {humanWhen(match.date, match.time)}
          </div>
        </div>
      </div>
      {upcoming.length > 1 && (
        <div style={{ marginTop: "10px", maxWidth: "360px" }}>
          <Select label="Fixture" value={match.id} onChange={onPick}
            options={upcoming.map((m) => ({ value: m.id, label: `v ${otherSideOf(m) ?? sidesOf(m).away.full} · ${humanWhen(m.date, m.time)}` }))}/>
        </div>
      )}
      <p style={{ ...muted(), margin: "8px 0 0" }} data-testid="lifts-facilitates">
        Arranged between families; the school facilitates and does not operate lifts.
      </p>

      {familyLive && (
        <>
          {others.length === 0 && mine.length === 0 && (
            <div style={{ ...muted(), marginTop: "12px" }} data-testid="lifts-none">No lifts are offered for this fixture yet.</div>
          )}
          <div style={{ display: "grid", gap: "8px", marginTop: "12px" }}>
            {others.map((o) => <OfferRow key={o.id} o={o} act={act} said={said}/>)}
          </div>
          {mine.map((o) => <DriverCard key={o.id} o={o} act={act} said={said} nonce={nonce}/>)}
          <OfferForm match={match} standing={standing} mineLegs={mine.map((o) => o.leg)} act={act} said={said}/>
        </>
      )}
      {office && summary.length > 0 && <OfficeCounts rows={summary}/>}
    </Card>
  );
}

/** One offer, as a family reads it: the driver, the place, the time, the seats, and her own boys' seats. */
function OfferRow({ o, act, said }) {
  const legWord = o.leg === "out" ? "There" : "Back";
  const children = o.myChildren ?? [];
  const seatOf = (pid) => (o.mySeats ?? []).find((s) => s.playerId === pid);
  return (
    <div data-testid={`lift-offer-${o.id}`} style={{ padding: "10px 12px", borderRadius: D.sm, background: D.surf2,
      border: `1px solid ${o.awaitingDriver ? D.amber + "55" : D.border}` }}>
      <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
        <Badge color={D.sky}>{legWord}</Badge>
        {o.driverName
          ? <span style={{ ...body(), fontWeight: 600 }} data-testid={`lift-driver-${o.id}`}>{o.driverName}</span>
          : <span style={muted()} data-testid={`lift-driver-${o.id}`}>The driver is named once your seat is confirmed</span>}
        <span style={muted()}>{o.meetPlace} · {saClock(o.meetAt)}</span>
        <span style={muted()} data-testid={`lift-seats-${o.id}`}>{o.seatsLeft} of {o.seats} seats left</span>
        {o.state === "closed" && <Badge color={D.textMuted}>Full list</Badge>}
      </div>
      {o.note && <div style={{ ...muted(), marginTop: "4px" }}>“{o.note}”</div>}
      {o.awaitingDriver && <div style={{ ...muted(), marginTop: "4px", color: textOn(D.amber) }}>The fixture has moved; the driver has not yet confirmed this lift.</div>}
      {children.map((c) => {
        const seat = seatOf(c.playerId);
        const live = seat && ["confirmed", "requested", "invited", "awaiting_driver", "awaiting_guardian"].includes(seat.status);
        const lone = !seat && o.confirmed === 0;
        return (
          <div key={c.playerId} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px",
            flexWrap: "wrap", marginTop: "8px", paddingTop: "8px", borderTop: `1px solid ${D.border}` }}>
            <div style={{ minWidth: 0 }}>
              <span style={{ ...body(), fontWeight: 600 }}>{c.how === "self" ? "Your seat" : c.name}</span>
              {seat && <span style={{ marginLeft: "8px" }}><Badge color={seatColor(seat.status)} data-testid={`lift-status-${o.id}-${c.playerId}`}>{seat.needsYes ? "Waiting for your yes" : SEAT_WORDS[seat.status] ?? seat.status}</Badge></span>}
              {seat?.needsYes && (
                <p style={{ ...body(), margin: "4px 0 0", maxWidth: "62ch" }} data-testid={`lift-needs-yes-${o.id}-${c.playerId}`}>
                  He took this seat himself. Now that his date of birth has been corrected, he needs your yes.
                  Say yes by {saClock(o.meetAt)} on {humanDay(o.meetAt)}, or the seat ends.
                </p>
              )}
              {lone && c.how === "guardian" && (
                <div style={muted()}>{c.name} would be the only other boy in the car.</div>
              )}
              {said.at === `${o.id}:${c.playerId}` && said.text && (
                <div role={said.kept ? "status" : "alert"} data-testid={`lift-said-${o.id}-${c.playerId}`}
                  style={said.kept ? { ...body(), marginTop: "6px" } : alert()}>{said.text}</div>
              )}
            </div>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {!live && o.state === "open" && !o.awaitingDriver && (
                <Btn data-testid={`lift-ask-${o.id}-${c.playerId}`}
                  onClick={() => act(`${o.id}:${c.playerId}`, `/api/lifts/${o.id}/seats`, { playerId: c.playerId })}>
                  Ask for a seat
                </Btn>
              )}
              {live && seat.needsYes && (
                <Btn data-testid={`lift-yes-${o.id}-${c.playerId}`}
                  onClick={() => act(`${o.id}:${c.playerId}`, `/api/lift-seats/${seat.seatId}/guardian-yes`, {}, YES_REFUSAL)}>
                  Say yes to the seat
                </Btn>
              )}
              {live && !seat.needsYes && seat.status === "awaiting_guardian" && (
                <Btn data-testid={`lift-reconfirm-${o.id}-${c.playerId}`}
                  onClick={() => act(`${o.id}:${c.playerId}`, `/api/lift-seats/${seat.seatId}/reconfirm`)}>
                  Confirm again
                </Btn>
              )}
              {/* Her no to a waiting seat is the same act: the driver hears now, not at the meeting time. */}
              {live && (
                <Btn variant="ghost" data-testid={`lift-withdraw-${o.id}-${c.playerId}`}
                  onClick={() => act(`${o.id}:${c.playerId}`, `/api/lift-seats/${seat.seatId}/withdraw`)}>
                  {seat.needsYes ? "Say no" : "Withdraw"}
                </Btn>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** The driver's own offer: her requests, to accept (several together) or decline; reaffirm; close; cancel. */
function DriverCard({ o, act, said, nonce }) {
  const [seats, setSeats] = useState([]);
  const [chosen, setChosen] = useState({});
  useEffect(() => {
    let gone = false;
    api(`/api/lifts/${o.id}/passengers`).then((r) => { if (!gone) setSeats(r.rows ?? []); }).catch(() => { if (!gone) setSeats([]); });
    return () => { gone = true; };
  }, [o.id, nonce]);
  const asked = seats.filter((s) => s.status === "requested");
  const picked = asked.filter((s) => chosen[s.seatId]).map((s) => s.seatId);
  const at = `driver:${o.id}`;
  return (
    <div data-testid={`lift-driver-card-${o.id}`} style={{ marginTop: "12px", padding: "12px", borderRadius: D.sm,
      border: `1px solid ${D.sky}55`, background: D.surf2 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
        <div style={body()}>
          <strong>Your lift {o.leg === "out" ? "there" : "back"}</strong> · {o.meetPlace} · {saClock(o.meetAt)} · {o.confirmed} of {o.seats} seats taken
        </div>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          {o.state === "open" && <Btn variant="ghost" data-testid={`lift-close-${o.id}`} onClick={() => act(at, `/api/lifts/${o.id}/close`)}>Take no more requests</Btn>}
          <Btn variant="danger" data-testid={`lift-cancel-${o.id}`} onClick={() => act(at, `/api/lifts/${o.id}/cancel`)}>Cancel this lift</Btn>
        </div>
      </div>
      {o.awaitingDriver && (
        <div style={{ marginTop: "8px", display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ ...muted(), color: textOn(D.amber) }}>The fixture has moved. Do you still offer this lift? If the meeting time is now wrong, cancel and offer again.</span>
          <Btn data-testid={`lift-reaffirm-${o.id}`} onClick={() => act(at, `/api/lifts/${o.id}/reaffirm`, { version: o.version })}>Yes, I still offer it</Btn>
        </div>
      )}
      <div style={{ display: "grid", gap: "6px", marginTop: "10px" }}>
        {seats.length === 0 && <div style={muted()}>Nobody has asked for a seat yet.</div>}
        {seats.map((s) => (
          <div key={s.seatId} data-testid={`lift-passenger-${s.seatId}`} style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            {s.status === "requested" ? (
              <Tick checked={Boolean(chosen[s.seatId])} onChange={(v) => setChosen((c) => ({ ...c, [s.seatId]: v }))} testid={`lift-pick-${s.seatId}`}>
                {s.name}
              </Tick>
            ) : <span style={{ ...body(), minHeight: "44px", display: "flex", alignItems: "center" }}>{s.name}</span>}
            <Badge color={seatColor(s.status)} data-testid={`lift-passenger-status-${s.seatId}`}>{DRIVER_SEAT_WORDS[s.status] ?? s.status}</Badge>
            {s.status === "requested" && (
              <Btn variant="ghost" data-testid={`lift-decline-${s.seatId}`} onClick={() => act(at, `/api/lift-seats/${s.seatId}/decline`)}>Decline</Btn>
            )}
          </div>
        ))}
      </div>
      {asked.length > 0 && (
        <div style={{ marginTop: "8px", display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <Btn disabled={!picked.length} data-testid={`lift-accept-${o.id}`}
            onClick={async () => { if (await act(at, `/api/lifts/${o.id}/accept`, { seatIds: picked })) setChosen({}); }}>
            Accept {picked.length > 1 ? `these ${picked.length}` : "this one"}
          </Btn>
          {picked.length === 1 && o.confirmed === 0 && <span style={muted()}>He would be the only other boy in the car.</span>}
        </div>
      )}
      {said.at === at && said.text && <div role="alert" style={alert()} data-testid={`lift-driver-said-${o.id}`}>{said.text}</div>}
    </div>
  );
}

/** The offer form: the way there, the way home, or both (D1), at the school's point or the ground. */
function OfferForm({ match, standing, mineLegs, act, said }) {
  const start = match.startsAt;
  const day = saDay(start);
  const [out, setOut] = useState(!mineLegs.includes("out"));
  const [back, setBack] = useState(!mineLegs.includes("back"));
  const [seats, setSeats] = useState(String(Math.min(3, standing?.declaration?.seats ?? 3)));
  const [kind, setKind] = useState("school");
  const [outAt, setOutAt] = useState(saClock(new Date(new Date(start).getTime() - 105 * 60_000)));
  const [backAt, setBackAt] = useState(saClock(new Date(new Date(start).getTime() + 300 * 60_000)));
  const [note, setNote] = useState("");
  if (!standing) return null;
  if (!standing.mayDrive) {
    return (
      <div data-testid="lift-standing-line" style={{ ...muted(), marginTop: "12px" }}>
        To offer a lift: {standing.words}
      </div>
    );
  }
  if (mineLegs.includes("out") && mineLegs.includes("back")) return null;
  const legs = [
    out && !mineLegs.includes("out") ? { leg: "out", seats: Number(seats), meetKind: kind, meetAt: saInstant(day, outAt), note: note || null } : null,
    back && !mineLegs.includes("back") ? { leg: "back", seats: Number(seats), meetKind: kind, meetAt: saInstant(day, backAt), note: note || null } : null,
  ].filter(Boolean);
  return (
    <details style={{ marginTop: "12px" }} data-testid="lift-offer-form">
      <summary style={{ ...body(), cursor: "pointer", minHeight: "44px", display: "flex", alignItems: "center", fontWeight: 600 }}>
        Offer a lift for this fixture
      </summary>
      <div style={{ display: "grid", gap: "4px", marginTop: "6px", maxWidth: "460px" }}>
        {!mineLegs.includes("out") && <Tick checked={out} onChange={setOut} testid="lift-form-out">The way there</Tick>}
        {out && !mineLegs.includes("out") && <Input label="Leaving at (there)" type="time" value={outAt} onChange={setOutAt} data-testid="lift-form-out-at"/>}
        {!mineLegs.includes("back") && <Tick checked={back} onChange={setBack} testid="lift-form-back">The way home</Tick>}
        {back && !mineLegs.includes("back") && <Input label="Leaving at (home)" type="time" value={backAt} onChange={setBackAt} data-testid="lift-form-back-at"/>}
        <Select label="Seats for other boys" value={seats} onChange={setSeats} data-testid="lift-form-seats"
          options={Array.from({ length: standing.declaration?.seats ?? 1 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))}/>
        <Select label="Meeting point" value={kind} onChange={setKind} data-testid="lift-form-kind"
          options={[{ value: "school", label: "At school" }, { value: "ground", label: "At the ground" }]}/>
        <Input label="A note for the families (a public place, never a home; no addresses)" value={note}
          onChange={(v) => setNote(v.slice(0, 120))} maxLength={120} data-testid="lift-form-note"/>
        <div>
          <Btn disabled={!legs.length} data-testid="lift-form-submit"
            onClick={() => act("offer", `/api/matches/${match.id}/lifts`, { legs })}>
            {legs.length === 2 ? "Offer both ways" : "Offer this lift"}
          </Btn>
        </div>
        {said.at === "offer" && said.text && <div role="alert" style={alert()} data-testid="lift-form-said">{said.text}</div>}
      </div>
    </details>
  );
}

/** The office's counts on the fixture (D10): no names. */
function OfficeCounts({ rows }) {
  return (
    <div data-testid="lift-office-counts" style={{ marginTop: "12px", paddingTop: "10px", borderTop: `1px solid ${D.border}` }}>
      <div style={label()}>Lifts, in counts</div>
      {rows.map((r) => (
        <div key={`${r.schoolId}:${r.leg}`} data-testid={`lift-count-${r.leg}`} style={{ ...body(), marginTop: "4px" }}>
          {r.leg === "out" ? "There" : "Back"}: {r.offers} lift{r.offers === 1 ? "" : "s"}, {r.seatsOffered} seats,
          {" "}{r.confirmed} confirmed, {r.requested} asked for{r.awaiting ? `, ${r.awaiting} waiting on a yes` : ""}
        </div>
      ))}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════
//  Settings → School: the principal's policy
// ══════════════════════════════════════════════════════════════════

export function LiftPolicyPanel() {
  const schools = schoolsWhere("transport.lift.policy");
  if (!schools.length) return null;
  return <>{schools.map((s) => <LiftPolicyForSchool key={s.id} school={s}/>)}</>;
}

function LiftPolicyForSchool({ school }) {
  const [nonce, setNonce] = useState(0);
  const [policy, setPolicy] = useState(undefined);
  const [text, setText] = useState(LIFT_POLICY_TEMPLATE);
  const [clearance, setClearance] = useState(true);
  const [oneToOne, setOneToOne] = useState(true);
  const [meet, setMeet] = useState("");
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const { features } = useFeatures();
  useEffect(() => {
    let gone = false;
    api(`/api/lifts/policy?schoolId=${school.id}`).then((r) => {
      if (gone) return;
      setPolicy(r.policy);
      if (r.policy) {
        setText(r.policy.body); setClearance(r.policy.requiresClearance); setOneToOne(r.policy.allowOneToOne); setMeet(r.policy.meetNote ?? "");
      }
    }).catch(() => { if (!gone) setPolicy(null); });
    return () => { gone = true; };
  }, [school.id, nonce]);
  const send = async (path, payload, done) => {
    setBusy(true); setSaid("");
    try { await api(path, { method: "POST", body: payload }); setSaid(done); setNonce((n) => n + 1); }
    catch (e) { setSaid(say(e)); }
    finally { setBusy(false); }
  };
  // Lift clubs switched off for this person: the panel is hidden (Kameel,
  // 13 Nov 2026), unless a signed policy still stands. Withdrawing it is never
  // module-gated (server.mjs), so the way to stop stays on the screen.
  if (isOff(features, "lift_club") && !policy) return null;
  const length = text.trim().length;
  return (
    <Card sx={{ padding: "16px", marginTop: "16px" }} data-testid="lift-policy-panel">
      <div style={{ fontFamily: D.head, fontSize: "13px", fontWeight: 700, color: D.textPrimary }}>Lift clubs at {school.name}</div>
      <p style={{ ...muted(), margin: "4px 0 10px", maxWidth: "62ch" }}>
        Families give each other's boys lifts to fixtures; the school facilitates and does not operate them. Lift clubs are
        live at the school only while the platform has switched them on AND this policy, signed by you, stands. Every parent
        reads it before offering or asking. Withdrawing it cancels every open lift at once.
      </p>
      <div data-testid="lift-policy-state" style={{ ...body(), marginBottom: "10px" }}>
        {policy === undefined ? "Loading…"
          : policy ? `Version ${policy.version}, signed by ${policy.signedBy ?? "the principal"} on ${humanDay(policy.signedAt)}. ${policy.live ? "Lift clubs are live." : "Lift clubs are not switched on by the platform."}`
          : "No policy is signed: lift clubs are off at this school."}
      </div>
      <label htmlFor={`lift-policy-${school.id}`} style={{ ...label(), display: "block", marginBottom: "5px" }}>The school's lift policy</label>
      <textarea id={`lift-policy-${school.id}`} data-testid="lift-policy-body" value={text} onChange={(e) => setText(e.target.value)} rows={12}
        style={{ width: "100%", padding: "10px 12px", background: D.surf2, border: `1px solid ${D.border}`, borderRadius: D.md,
                 color: D.textPrimary, fontFamily: D.body, fontSize:T.role.control.fontSize, lineHeight: 1.5, boxSizing: "border-box" }}/>
      <div style={{ ...muted(), marginBottom: "8px" }}>{length} characters (200 to 6000).</div>
      <Tick checked={clearance} onChange={setClearance} testid="lift-policy-clearance">
        Drivers must hold a current police clearance, Children's Act register clearance and Sexual Offences Register clearance, recorded by the office.
      </Tick>
      <Tick checked={oneToOne} onChange={setOneToOne} testid="lift-policy-one-to-one">
        A boy may be the only passenger in a car that is not his parent's (both families are told before they agree).
      </Tick>
      <Input label="The school's meeting point (optional, a public place)" value={meet} onChange={(v) => setMeet(v.slice(0, 80))}
        maxLength={80} placeholder="the Chapel car park" data-testid="lift-policy-meet"/>
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        <Btn disabled={busy} data-testid="lift-policy-sign"
          onClick={() => send("/api/lifts/policy", { schoolId: school.id, body: text, requiresClearance: clearance, allowOneToOne: oneToOne, meetNote: meet }, "Signed.")}>
          {policy ? "Sign this as the new version" : "Sign and switch lift clubs on"}
        </Btn>
        {policy && (
          <Btn variant="danger" disabled={busy} data-testid="lift-policy-withdraw"
            onClick={() => send("/api/lifts/policy/withdraw", { schoolId: school.id }, "Withdrawn. Every open lift is cancelled and the families are told.")}>
            Withdraw: pause lift clubs
          </Btn>
        )}
      </div>
      {said && <div role="status" data-testid="lift-policy-said" style={{ ...body(), marginTop: "8px" }}>{said}</div>}
    </Card>
  );
}

// ══════════════════════════════════════════════════════════════════
//  Family (Settings → Me until slice 24d): the parent's standing and declaration
// ══════════════════════════════════════════════════════════════════

/**
 * @param {{ onDeclared?: (schoolId: string, declared: boolean) => void }} [props]  told, per school, whether a driver's
 *   declaration stands for her there (the standing's `declaration`): a parent's Settings shows her clearances once one
 *   does (DESIGN_DIRECTION §5 Q4 (a)). Read from the standing this panel reads anyway; nothing more is asked.
 */
export function LiftDeclarationPanel({ onDeclared } = {}) {
  const schools = schoolsWhere("transport.lift.arrange");
  if (!schools.length) return null;
  return <>{schools.map((s) => <LiftDeclarationForSchool key={s.id} school={s} onDeclared={onDeclared}/>)}</>;
}

/**
 * Where the lift club was, on Settings → Me (redesign slice 24d; Kameel: "Move them later: the lift club to
 * Family"). The panel itself is drawn on Family now; this row says so where it used to be, for the same schools and
 * under the same test: a school where she arranges lifts (transport.lift.arrange, which only a guardian holds) and
 * the module is live there (the standing's `moduleLive`), so a reader who had no lift club in Settings has no row
 * here either. The standing is the read the panel made in Settings, made once more here; it still tells Me, per
 * school, whether a driver's declaration stands for her (`onDeclared`), as the panel did, so her clearances show
 * where they did.
 * @param {{ onOpen?: () => void, onDeclared?: (schoolId: string, declared: boolean) => void }} [props]
 */
export function LiftClubMoved({ onOpen, onDeclared } = {}) {
  const schools = schoolsWhere("transport.lift.arrange");
  if (!schools.length) return null;
  return <>{schools.map((s) => <LiftClubMovedFor key={s.id} school={s} onOpen={onOpen} onDeclared={onDeclared}/>)}</>;
}

function LiftClubMovedFor({ school, onOpen, onDeclared }) {
  const standing = useStanding(school.id);
  const declared = !!standing?.declaration;
  useEffect(() => { onDeclared?.(school.id, declared); }, [school.id, declared, onDeclared]);
  if (!standing?.moduleLive) return null;
  return (
    <Card sx={{ padding: "16px", marginTop: "16px" }} data-testid="lift-club-moved" data-school={school.id}>
      <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 220px", minWidth: 0 }}>
          <div style={{ fontFamily: D.head, fontSize: "13px", fontWeight: 700, color: D.textPrimary }}>Lift club at {school.name}</div>
          <div style={{ ...muted(), marginTop: "3px" }}>Your lift club is on Family now: the school&apos;s lift policy and your yearly driver&apos;s declaration.</div>
        </div>
        {onOpen && <Btn variant="ghost" onClick={onOpen} data-testid="lift-club-moved-open">Open Family</Btn>}
      </div>
    </Card>
  );
}

/**
 * Her children at the school: the subjects of her assignments there that
 * arrange lifts — by capability, never by a role's name (§21.1).
 */
const childrenAt = (schoolId) => [...new Set((profile()?.assignments ?? [])
  .filter((a) => a.school === schoolId && roleGrants(a.role, "transport.lift.arrange")).flatMap((a) => a.subjects ?? []))];

function LiftDeclarationForSchool({ school, onDeclared }) {
  const [nonce, setNonce] = useState(0);
  const standing = useStanding(school.id, nonce);
  const declared = !!standing?.declaration;
  useEffect(() => { onDeclared?.(school.id, declared); }, [school.id, declared, onDeclared]);
  const [policy, setPolicy] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [f, setF] = useState({ vehicle: "", registration: "", seats: "3", licenceHeld: false, insured: false,
                               roadworthy: false, belts: false, codeAcknowledged: false, contactId: "" });
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const kids = childrenAt(school.id).join(",");
  useEffect(() => {
    if (!standing?.moduleLive) return undefined;
    let gone = false;
    api(`/api/lifts/policy?schoolId=${school.id}`).then((r) => { if (!gone) setPolicy(r.policy); }).catch(() => {});
    Promise.all(kids.split(",").filter(Boolean).map((pid) =>
      api(`/api/read/emergency_contacts?playerId=${pid}`).then((r) => r.rows ?? []).catch(() => [])))
      .then((lists) => { if (!gone) setContacts(lists.flat()); });
    return () => { gone = true; };
  }, [school.id, standing?.moduleLive, kids]);
  if (!standing?.moduleLive) return null;
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const d = standing.declaration;
  const send = async (path, payload, done) => {
    setBusy(true); setSaid("");
    try { await api(path, { method: "POST", body: payload }); setSaid(done); setNonce((n) => n + 1); }
    catch (e) { setSaid(say(e)); }
    finally { setBusy(false); }
  };
  return (
    <Card sx={{ padding: "16px", marginTop: "16px" }} data-testid="lift-declaration-panel">
      <div style={{ fontFamily: D.head, fontSize: "13px", fontWeight: 700, color: D.textPrimary }}>Lift club at {school.name}</div>
      <div data-testid="lift-standing" style={{ ...body(), margin: "6px 0 10px" }}>
        {standing.mayDrive ? `You may offer lifts to your son's fixtures, in your ${d?.vehicle} (${d?.registration}), with ${d?.seats} seats for other boys. Your declaration runs to ${d?.expiresOn ? humanDay(d.expiresOn) : "next year"}.`
          : standing.words}
      </div>
      {/* db/187 (DEPARTED_FAMILY §5): no child of hers at the school now; the declaration she made reads withdrawn. */}
      {!d && standing.reason === "no_child_at_school" && standing.withdrawnOn && (
        <div data-testid="lift-declaration-withdrawn" style={{ ...body(), marginBottom: "8px" }}>
          Your driver&apos;s declaration here was withdrawn on {humanDay(standing.withdrawnOn)}.
        </div>
      )}
      {d && !d.policyCurrent && <div style={{ ...muted(), marginBottom: "8px" }}>The school has signed a new policy since your declaration. Read it and declare again.</div>}
      {policy && (
        <details data-testid="lift-policy-read" open={!d}>
          <summary style={{ ...body(), cursor: "pointer", minHeight: "44px", display: "flex", alignItems: "center", fontWeight: 600 }}>
            The school's lift policy (version {policy.version})
          </summary>
          <div style={{ ...body(), whiteSpace: "pre-wrap", padding: "8px 0" }} data-testid="lift-policy-text">{policy.body}</div>
        </details>
      )}
      {!["pupil_excluded", "consent_not_granted", "module_off", "no_policy", "no_child_at_school", "work_stopped"].includes(standing.reason) && (
        <details data-testid="lift-declare-form" open={!d}>
          <summary style={{ ...body(), cursor: "pointer", minHeight: "44px", display: "flex", alignItems: "center", fontWeight: 600 }}>
            {d ? "Declare again (a new car, or a new year)" : "Make your yearly driver's declaration"}
          </summary>
          <div style={{ maxWidth: "460px", marginTop: "6px" }}>
            <Input label="The car (e.g. silver Toyota Fortuner)" value={f.vehicle} onChange={set("vehicle")} maxLength={60} data-testid="lift-declare-vehicle"/>
            <Input label="Registration" value={f.registration} onChange={set("registration")} maxLength={14} data-testid="lift-declare-registration"/>
            <Select label="Seats with belts for other boys (not your own children)" value={f.seats} onChange={set("seats")} data-testid="lift-declare-seats"
              options={[1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: String(n), label: String(n) }))}/>
            <Tick checked={f.licenceHeld} onChange={set("licenceHeld")} testid="lift-declare-licence">I hold a valid driving licence.</Tick>
            <Tick checked={f.insured} onChange={set("insured")} testid="lift-declare-insured">The car is insured.</Tick>
            <Tick checked={f.roadworthy} onChange={set("roadworthy")} testid="lift-declare-roadworthy">The car is roadworthy.</Tick>
            <Tick checked={f.belts} onChange={set("belts")} testid="lift-declare-belts">Every passenger will wear a seat belt.</Tick>
            <Tick checked={f.codeAcknowledged} onChange={set("codeAcknowledged")} testid="lift-declare-code">
              I have read the school's lift policy above and CSA's code of conduct, and accept them.
            </Tick>
            <fieldset style={{ border: "none", padding: 0, margin: "8px 0" }}>
              <legend style={{ ...label(), marginBottom: "6px" }}>The number families on your lift ring on the day</legend>
              {contacts.length === 0 && <div style={muted()}>Add your number to your son's emergency contacts first; it is chosen from there.</div>}
              {contacts.map((c) => (
                <label key={c.id} style={{ display: "flex", gap: "10px", alignItems: "center", minHeight: "44px", cursor: "pointer", ...body() }}>
                  <input type="radio" name={`lift-contact-${school.id}`} checked={f.contactId === c.id} onChange={() => set("contactId")(c.id)}
                    data-testid={`lift-declare-contact-${c.id}`} style={{ width: "20px", height: "20px" }}/>
                  <span>{c.name} ({c.relationship}) · {c.phone}</span>
                </label>
              ))}
            </fieldset>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <Btn disabled={busy} data-testid="lift-declare-submit"
                onClick={() => send("/api/lifts/declaration", { schoolId: school.id, ...f, seats: Number(f.seats) }, "Declared.")}>
                Declare
              </Btn>
              {d && (
                <Btn variant="ghost" disabled={busy} data-testid="lift-declare-withdraw"
                  onClick={() => send("/api/lifts/declaration/withdraw", { schoolId: school.id }, "Withdrawn. Your open lifts are cancelled and the families told.")}>
                  Stop offering lifts
                </Btn>
              )}
            </div>
          </div>
        </details>
      )}
      {said && <div role="status" data-testid="lift-declare-said" style={{ ...body(), marginTop: "8px" }}>{said}</div>}
    </Card>
  );
}

// ══════════════════════════════════════════════════════════════════
//  Phase 2 (db/76): the day
// ══════════════════════════════════════════════════════════════════
//
// Every card below reads one route and acts through one route; the database
// decides who sees which names (the driver hers, logged; a family its own
// boys; the coach the way there, logged; the office the exceptions, logged)
// and the numbers stay lift_contacts()'s, on the day. Nothing here is
// module-gated: a lift on the road is seen through.

/** Within the day window (the day before to the day after), as the client chooses what to ask about. */
export const inLiftDay = (startsAt, now = Date.now()) => {
  const t = Date.parse(startsAt ?? "");
  return Number.isFinite(t) && Math.abs(t - now) < 36 * 3600e3;
};

const DAY_REFUSAL = {
  on_the_road: "This lift is under way: it is seen through to its end. Ring the families, or the office resolves.",
  not_the_day: "Marks are made on the day of the lift.",
  already_departed: "The lift is already marked as left.",
  already_arrived: "The lift is already marked as arrived.",
  already_marked: "That is already marked.",
  already_received: "He has already been received.",
  not_confirmed: "That seat is not confirmed: do not take him.",
  not_boarded: "Mark him in the car first.",
  not_departed: "Mark the lift as left first.",
  unknown_event: "That is not a mark.",
  resolution: "Choose how it was resolved.",
  not_yet: "The lift's meeting time has not come yet.",
  not_due: "Not due yet: lift records are kept three years after the fixture, declarations a year after they end.",
  lifts_remain: "Lift records still name this declaration; they go first.",
};
const sayDay = (e) => DAY_REFUSAL[e?.code] ?? say(e);

/** One act, then reload; a refusal said beside the thing it refused (the day's words). */
function useDayAct(reload) {
  const [said, setSaid] = useState({ at: null, text: "" });
  const act = async (at, path, payload) => {
    setSaid({ at, text: "" });
    try { await api(path, { method: "POST", body: payload ?? {} }); reload(); return true; }
    catch (e) { setSaid({ at, text: sayDay(e) }); return false; }
  };
  return { act, said };
}

/** "In the car 07:20 · Handed over 08:40" — the marks on one seat, in words. */
function marksWords(s) {
  return [
    s.boardedAt && `In the car ${saClock(s.boardedAt)}`,
    s.handedOverAt && (s.handoverKind === "not_collected" ? `Not collected ${saClock(s.handedOverAt)}` : `Handed over ${saClock(s.handedOverAt)}`),
    s.acknowledgedAt && `Received ${saClock(s.acknowledgedAt)}`,
    s.resolvedAt && s.resolution !== "collected_late" && `Resolved by the office ${saClock(s.resolvedAt)}`,
  ].filter(Boolean).join(" · ");
}

/** A phone number as a link to ring, 44px to tap. */
function Ring({ phone, testid }) {
  if (!phone) return null;
  return (
    <a href={`tel:${String(phone).replace(/[^+\d]/g, "")}`} data-testid={testid}
      style={{ display: "inline-flex", alignItems: "center", minHeight: "44px", color: textOn(D.sky), fontFamily: D.body,
               fontSize: "14px", fontWeight: 600 }}>{phone}</a>
  );
}

/** The numbers on the day (lift_contacts(), logged): null off the day or for anybody else. */
function useContacts(offerId, nonce) {
  const [c, setC] = useState(null);
  useEffect(() => {
    let gone = false;
    api(`/api/lifts/${offerId}/contacts`).then((r) => { if (!gone) setC(r.contacts ?? null); }).catch(() => { if (!gone) setC(null); });
    return () => { gone = true; };
  }, [offerId, nonce]);
  return c;
}

/**
 * The day cards on one fixture (lift_my_day()): the driver's — her marks and
 * her passengers' numbers — and the family's — the driver's number and car,
 * and "confirm collected" on the way home. `childId` narrows a family's card
 * to one boy (a family Home is about one child). Nothing off the day.
 */
export function LiftDayCards({ match, childId = null, read = undefined, onReload = undefined }) {
  const [nonce, setNonce] = useState(0);
  const [own, setRows] = useState([]);
  // `read` given: the caller made the day's read (the family Home, which
  // shares it with the To-do list so the day is read once, GA-I20 A1);
  // `undefined` while it is out, `null` if it failed. Otherwise this reads.
  const held = read !== undefined || onReload !== undefined;
  const reload = held ? (onReload ?? (() => {})) : () => setNonce((n) => n + 1);
  useEffect(() => {
    if (held) return undefined;
    let gone = false;
    api(`/api/matches/${match.id}/lifts/day`).then((r) => { if (!gone) setRows(r.rows ?? []); }).catch(() => { if (!gone) setRows([]); });
    return () => { gone = true; };
  }, [match.id, nonce, held]);
  const rows = held ? (read ?? []) : own;
  const shown = rows
    .map((e) => (e.as === "family" && childId ? { ...e, seats: e.seats.filter((s) => s.playerId === childId) } : e))
    .filter((e) => e.as === "driver" || e.seats.length);
  if (!shown.length) return null;
  return (
    <div style={{ display: "grid", gap: "10px", marginBottom: "16px" }} data-testid="lift-day">
      {shown.map((e) => (e.as === "driver"
        ? <DriverDay key={e.offerId} e={e} reload={reload} nonce={nonce}/>
        : <FamilyDay key={e.offerId} e={e} reload={reload} nonce={nonce}/>))}
    </div>
  );
}

/** Is a lift of this child's day still going: her own drive, or his seat, not finished. @param {Record<string, any[] | null | undefined> | null} day @param {string} childId */
export function liftGoing(day, childId) {
  return Object.values(day ?? {}).some((rows) => (rows ?? []).some((e) => e.state !== "done"
    && (e.as === "driver" || e.seats.some((/** @type {any} */ s) => s.playerId === childId && !s.acknowledgedAt && !s.resolvedAt))));
}

/** The driver's day card: left, boy in, handed over, not collected, arrived; and the numbers. */
function DriverDay({ e, reload, nonce }) {
  const { act, said } = useDayAct(reload);
  const contacts = useContacts(e.offerId, nonce);
  const there = e.leg === "out";
  const taking = e.seats.filter((s) => s.status === "confirmed" || s.status === "done");
  const notTaking = e.seats.filter((s) => !(s.status === "confirmed" || s.status === "done"));
  const at = `day:${e.offerId}`;
  const numbers = (pid) => contacts?.passengers?.find((p) => p.playerId === pid) ?? null;
  return (
    <Card sx={{ padding: "14px 16px" }} data-testid={`lift-day-driver-${e.offerId}`}>
      <div style={label()}>Your lift {there ? "there" : "home"} today</div>
      <div style={{ ...body(), marginTop: "4px" }}>
        {e.meetPlace} · {saClock(e.meetAt)}
        {e.departedAt && <> · Left {saClock(e.departedAt)}</>}
        {e.arrivedAt && <> · Arrived {saClock(e.arrivedAt)}</>}
        {e.state === "done" && <> · <strong>Done</strong></>}
      </div>
      {e.awaitingDriver && <div style={{ ...muted(), color: textOn(D.amber), marginTop: "4px" }}>The fixture has moved: confirm the lift on the fixture before you leave.</div>}
      <div style={{ display: "grid", gap: "8px", marginTop: "10px" }}>
        {taking.length === 0 && <div style={muted()}>No boy is confirmed on this lift.</div>}
        {taking.map((s) => {
          const n = numbers(s.playerId);
          const done = s.acknowledgedAt || s.resolvedAt;
          return (
            <div key={s.seatId} data-testid={`lift-day-seat-${s.seatId}`} style={{ padding: "8px 10px", borderRadius: D.sm, background: D.surf2,
              border: `1px solid ${s.handoverKind === "not_collected" && !done ? D.rose : D.border}` }}>
              <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ ...body(), fontWeight: 600 }}>{s.name}</div>
                  <div style={muted()} data-testid={`lift-day-marks-${s.seatId}`}>{marksWords(s) || "Not yet in the car"}</div>
                </div>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  {e.state !== "done" && !s.boardedAt && !done && (
                    <Btn data-testid={`lift-board-${s.seatId}`} onClick={() => act(at, `/api/lift-seats/${s.seatId}/mark`, { event: "boarded" })}>In the car</Btn>
                  )}
                  {e.departedAt && s.boardedAt && !s.handedOverAt && !done && (
                    <>
                      <Btn data-testid={`lift-handover-${s.seatId}`} onClick={() => act(at, `/api/lift-seats/${s.seatId}/mark`, { event: "handed_over" })}>Handed over</Btn>
                      <Btn variant="ghost" data-testid={`lift-notcollected-${s.seatId}`} onClick={() => act(at, `/api/lift-seats/${s.seatId}/mark`, { event: "not_collected" })}>Not collected</Btn>
                    </>
                  )}
                </div>
              </div>
              {n && (
                <div style={{ marginTop: "6px", display: "grid", gap: "2px" }} data-testid={`lift-day-numbers-${s.seatId}`}>
                  {n.guardian && <div style={muted()}>Consent given by {n.guardian}</div>}
                  {(n.contacts ?? []).map((c, i) => (
                    <div key={i} style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", ...muted() }}>
                      <span>{c.name}{c.relationship ? ` (${c.relationship})` : ""}</span>
                      <Ring phone={c.phone}/>{c.phoneAlt && <Ring phone={c.phoneAlt}/>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {notTaking.length > 0 && (
        <div style={{ marginTop: "10px" }} data-testid={`lift-day-nottaking-${e.offerId}`}>
          <div style={{ ...label(), color: textOn(D.rose) }}>Not confirmed — do not take</div>
          {notTaking.map((s) => <div key={s.seatId} style={muted()}>{s.name} · {DRIVER_SEAT_WORDS[s.status] ?? s.status}</div>)}
        </div>
      )}
      {e.state !== "done" && (
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "10px" }}>
          {!e.departedAt && <Btn data-testid={`lift-left-${e.offerId}`} disabled={e.awaitingDriver} onClick={() => act(at, `/api/lifts/${e.offerId}/mark`, { event: "departed" })}>We have left</Btn>}
          {e.departedAt && !e.arrivedAt && <Btn data-testid={`lift-arrived-${e.offerId}`} onClick={() => act(at, `/api/lifts/${e.offerId}/mark`, { event: "arrived" })}>We have arrived</Btn>}
        </div>
      )}
      {said.at === at && said.text && <div role="alert" style={alert()} data-testid={`lift-day-said-${e.offerId}`}>{said.text}</div>}
      <p style={{ ...muted(), margin: "8px 0 0" }}>If a boy is not collected, stay with him and ring his family; the school office is told.</p>
    </Card>
  );
}

/** The family's day card: who drives, her number and the car, the marks, and "confirm collected" on the way home. */
function FamilyDay({ e, reload, nonce }) {
  const { act, said } = useDayAct(reload);
  const contacts = useContacts(e.offerId, nonce);
  const d = contacts?.driver ?? null;
  const at = `famday:${e.offerId}`;
  return (
    <Card sx={{ padding: "14px 16px" }} data-testid={`lift-day-family-${e.offerId}`}>
      <div style={label()}>Lift {e.leg === "out" ? "there" : "home"} today</div>
      <div style={{ ...body(), marginTop: "4px" }}>
        With {e.driverName} · {e.meetPlace} · {saClock(e.meetAt)}
        {e.departedAt && <> · Left {saClock(e.departedAt)}</>}
        {e.arrivedAt && <> · Arrived {saClock(e.arrivedAt)}</>}
      </div>
      {d && (
        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", ...muted() }} data-testid={`lift-day-car-${e.offerId}`}>
          <span>{d.vehicle}{d.registration ? ` · ${d.registration}` : ""}</span>
          <Ring phone={d.phone} testid={`lift-driver-phone-${e.offerId}`}/>{d.phoneAlt && <Ring phone={d.phoneAlt}/>}
        </div>
      )}
      {e.seats.map((s) => (
        <div key={s.seatId} style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", justifyContent: "space-between", marginTop: "8px" }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ ...body(), fontWeight: 600 }}>{s.self ? "You" : s.name}</div>
            <div style={muted()} data-testid={`lift-day-marks-${s.seatId}`}>
              {s.needsYes ? `He took this seat himself. Say yes on the fixture by ${saClock(e.meetAt)}, or the seat ends.`
                : marksWords(s) || (SEAT_WORDS[s.status] ?? s.status)}
            </div>
          </div>
          {s.mayReceive && e.leg === "back" && (e.departedAt || s.handedOverAt) && (
            <Btn data-testid={`lift-collected-${s.seatId}`} onClick={() => act(at, `/api/lift-seats/${s.seatId}/receive`)}>
              {s.self ? "I am home" : "Confirm collected"}
            </Btn>
          )}
        </div>
      ))}
      {said.at === at && said.text && <div role="alert" style={alert()}>{said.text}</div>}
    </Card>
  );
}

/**
 * The coach's expected list for the way there (lift_expected(), logged):
 * each boy arriving by lift, with whom, when, the marks, "not left" when the
 * lift is late, and "with us".
 */
export function LiftExpected({ match }) {
  const [nonce, setNonce] = useState(0);
  const [rows, setRows] = useState([]);
  const { act, said } = useDayAct(() => setNonce((n) => n + 1));
  useEffect(() => {
    let gone = false;
    api(`/api/matches/${match.id}/lifts/expected`).then((r) => { if (!gone) setRows(r.rows ?? []); }).catch(() => { if (!gone) setRows([]); });
    return () => { gone = true; };
  }, [match.id, nonce]);
  if (!rows.length) return null;
  return (
    <Card sx={{ padding: "14px 16px", marginBottom: "16px" }} data-testid={`lift-expected-${match.id}`}>
      <div style={label()}>Arriving by lift · v {otherSideOf(match) ?? sidesOf(match).away.full}</div>
      <div style={{ display: "grid", gap: "8px", marginTop: "8px" }}>
        {rows.map((r) => (
          <div key={r.seatId} data-testid={`lift-expected-row-${r.seatId}`} style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ ...body(), fontWeight: 600 }}>{r.name}</div>
              <div style={muted()}>
                With {r.driverName} · meets {saClock(r.meetAt)}
                {r.departedAt ? ` · left ${saClock(r.departedAt)}` : ""}
                {marksWords(r) ? ` · ${marksWords(r)}` : ""}
              </div>
              {r.notLeft && <div style={{ ...muted(), color: textOn(D.rose) }} data-testid={`lift-notleft-${r.seatId}`}>Not left: the lift is late and not marked as leaving.</div>}
            </div>
            {!r.acknowledgedAt && !r.resolvedAt && (
              <Btn data-testid={`lift-with-us-${r.seatId}`} onClick={() => act(r.seatId, `/api/lift-seats/${r.seatId}/receive`)}>With us</Btn>
            )}
            {said.at === r.seatId && said.text && <div role="alert" style={alert()}>{said.text}</div>}
          </div>
        ))}
      </div>
    </Card>
  );
}

/**
 * The office's exceptions at a school (lift_exceptions(), by name, logged),
 * each to be resolved: collected late, at the school office, or other. A red
 * line stays until it is.
 */
export function LiftExceptions({ schoolId }) {
  const [nonce, setNonce] = useState(0);
  const [rows, setRows] = useState([]);
  const [how, setHow] = useState({});
  const { act, said } = useDayAct(() => setNonce((n) => n + 1));
  useEffect(() => {
    let gone = false;
    api(`/api/lifts/exceptions?schoolId=${schoolId}`).then((r) => { if (!gone) setRows(r.rows ?? []); }).catch(() => { if (!gone) setRows([]); });
    return () => { gone = true; };
  }, [schoolId, nonce]);
  if (!rows.length) return null;
  return (
    <Card sx={{ padding: "14px 16px", marginBottom: "16px", border: `1px solid ${D.rose}` }} data-testid="lift-exceptions">
      <div style={{ ...label(), color: textOn(D.rose) }}>Lift exceptions</div>
      <div style={{ display: "grid", gap: "10px", marginTop: "8px" }}>
        {rows.map((r) => (
          <div key={r.seatId} data-testid={`lift-exception-${r.seatId}`} style={{ display: "grid", gap: "4px" }}>
            <div style={body()}><strong>{r.name}</strong> · {EXCEPTION_WORDS[r.kind] ?? r.kind}</div>
            <div style={muted()}>{r.leg === "out" ? "To the fixture" : "Home"} with {r.driverName} · since {saClock(r.since)}</div>
            <div style={{ display: "flex", gap: "8px", alignItems: "flex-end", flexWrap: "wrap" }}>
              <div style={{ minWidth: "220px" }}>
                <Select label="Resolved" value={how[r.seatId] ?? "collected_late"} onChange={(v) => setHow((h) => ({ ...h, [r.seatId]: v }))}
                  data-testid={`lift-resolution-${r.seatId}`}
                  options={[{ value: "collected_late", label: "Collected late by his family" },
                            { value: "school_office", label: "With the school office" },
                            { value: "other", label: "Other (the DSO knows)" }]}/>
              </div>
              <div style={{ marginBottom: "12px" }}>
                <Btn data-testid={`lift-resolve-${r.seatId}`}
                  onClick={() => act(r.seatId, `/api/lift-seats/${r.seatId}/resolve`, { resolution: how[r.seatId] ?? "collected_late" })}>Resolve</Btn>
              </div>
            </div>
            {said.at === r.seatId && said.text && <div role="alert" style={alert()}>{said.text}</div>}
          </div>
        ))}
      </div>
    </Card>
  );
}

/**
 * The lift cards on the Squad screen on the day: the office's exceptions at
 * the school, and the coach's expected list for each of the side's fixtures
 * in the window. Presentation only: the server answers empty for anybody it
 * is not for.
 */
export function LiftDayStaff({ role, team }) {
  const receive = schoolsWhere("transport.lift.receive");
  const office = schoolsWhere("transport.lift.oversee");
  const { rows: matches } = useLive("matches", role);
  const today = useMemo(() => (matches ?? []).filter((m) => m.homeTeam === team && inLiftDay(m.startsAt)), [matches, team]);
  if (!receive.length && !office.length) return null;
  return (
    <>
      {office.map((s) => <LiftExceptions key={s.id} schoolId={s.id}/>)}
      {receive.length > 0 && today.map((m) => <LiftExpected key={m.id} match={m}/>)}
    </>
  );
}

/**
 * Lifts today on a family's Home (one child): the day cards on each of his
 * side's fixtures in the window. The pupil of eighteen reads his own line
 * (MyLiftLine) instead.
 */
export function LiftsToday({ child, matches, day = undefined, onReload = undefined }) {
  const family = schoolsWhere("transport.lift.arrange");
  const today = (matches ?? []).filter((m) => isTheirs(m, child) && inLiftDay(m.startsAt));
  if (!family.length || !today.length) return null;
  // `day` (matchId → the day's read), when the Home made the reads itself.
  return <>{today.map((m) => (day
    ? <LiftDayCards key={m.id} match={m} childId={child.id} read={day[m.id]} onReload={onReload}/>
    : <LiftDayCards key={m.id} match={m} childId={child.id}/>))}</>;
}

/**
 * The day's reads for one child's Home (GA-I20 A1): `lift_my_day()` for each
 * of his side's fixtures within the day, once, shared by the day cards and the
 * To-do list's R7. `null` when the day does not apply (no lift capability, or
 * no fixture today); otherwise matchId → rows, `undefined` while out, `null`
 * if the read failed. `reload` reads them again.
 */
export function useLiftDay(child, matches, now) {
  const [nonce, setNonce] = useState(0);
  const family = schoolsWhere("transport.lift.arrange").length > 0;
  const ids = family ? (matches ?? []).filter((m) => isTheirs(m, child) && inLiftDay(m.startsAt, now)).map((m) => m.id) : [];
  const key = ids.join(",");
  const [state, setState] = useState({ key: "", day: {} });
  // A waiting family's card left open learns that the car has left or he was handed over (lib/beat.js). Never the
  // driver's: her read names her passengers, and the database writes each one down (lift_my_day(), db/76).
  const waiting = state.key === key && mayKeepAsking(state.day);
  useEffect(() => (key && waiting ? onBeat(() => setNonce((n) => n + 1)) : undefined), [key, waiting]);
  useEffect(() => {
    if (!key || !signedIn()) return undefined;
    let gone = false;
    // A new set of fixtures starts afresh; reading the same set again keeps
    // what was read until the new answer comes, so a card does not blink.
    setState((s) => (s.key === key ? s : { key, day: {} }));
    for (const id of key.split(",")) {
      api(`/api/matches/${id}/lifts/day`)
        .then((r) => { if (!gone) setState((s) => (s.key === key ? { ...s, day: { ...s.day, [id]: r.rows ?? [] } } : s)); })
        // What was read stays where a later read fails.
        .catch(() => { if (!gone) setState((s) => (s.key === key ? { ...s, day: { ...s.day, [id]: s.day[id] ?? null } } : s)); });
    }
    return () => { gone = true; };
  }, [key, nonce]);
  if (!key) return { day: null, reload: () => {} };
  return { day: state.key === key ? state.day : {}, reload: () => setNonce((n) => n + 1) };
}

/**
 * The boy's own line on his Home (my_lifts()): for a pupil of eighteen still
 * at school, his confirmed lifts — who drives, where, when, the car; never a
 * number. "I am home" on the way home once the car has left. Empty for
 * anybody else, a pupil under eighteen included.
 */
export function MyLiftLine() {
  const [nonce, setNonce] = useState(0);
  const [rows, setRows] = useState([]);
  const { act, said } = useDayAct(() => setNonce((n) => n + 1));
  useEffect(() => {
    let gone = false;
    api("/api/lifts/mine").then((r) => { if (!gone) setRows(r.rows ?? []); }).catch(() => { if (!gone) setRows([]); });
    return () => { gone = true; };
  }, [nonce]);
  if (!rows.length) return null;
  return (
    <Card sx={{ padding: "14px 16px" }} data-testid="my-lifts">
      <div style={label()}>Your lifts</div>
      {rows.map((r) => (
        <div key={r.seatId} style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", justifyContent: "space-between", marginTop: "6px" }}>
          <div style={body()} data-testid={`my-lift-${r.seatId}`}>
            Lift {r.leg === "out" ? "there" : "home"} with {r.driverName} · {saDay(r.meetAt) === saDay(new Date()) ? "today" : saDay(r.meetAt)} {saClock(r.meetAt)} · {r.meetPlace}{r.vehicle ? ` · ${r.vehicle}` : ""}
          </div>
          {r.mayReceive && <Btn data-testid={`my-lift-home-${r.seatId}`} onClick={() => act(r.seatId, `/api/lift-seats/${r.seatId}/receive`)}>I am home</Btn>}
          {said.at === r.seatId && said.text && <div role="alert" style={alert()}>{said.text}</div>}
        </div>
      ))}
    </Card>
  );
}

/**
 * Settings → School, for the office (transport.lift.oversee): the lift records
 * due for purge (§5.3, D9) — lifts three years after the fixture, drivers'
 * declarations a year after they end. Pressed here, never by a job; a row of
 * counts naming nobody remains.
 */
export function LiftPurgePanel() {
  const schools = schoolsWhere("transport.lift.oversee");
  if (!schools.length) return null;
  return <>{schools.map((s) => <LiftPurgeForSchool key={s.id} school={s}/>)}</>;
}

function LiftPurgeForSchool({ school }) {
  const [nonce, setNonce] = useState(0);
  const [rows, setRows] = useState(null);
  const { act, said } = useDayAct(() => setNonce((n) => n + 1));
  useEffect(() => {
    let gone = false;
    api(`/api/lifts/purge?schoolId=${school.id}`).then((r) => { if (!gone) setRows(r.rows ?? []); }).catch(() => { if (!gone) setRows([]); });
    return () => { gone = true; };
  }, [school.id, nonce]);
  if (!rows || !rows.length) return null;
  return (
    <Card sx={{ padding: "16px", marginTop: "16px" }} data-testid="lift-purge-panel">
      <div style={{ fontFamily: D.head, fontSize: "13px", fontWeight: 700, color: D.textPrimary }}>Lift records due for purge at {school.name}</div>
      <p style={{ ...muted(), margin: "4px 0 10px", maxWidth: "62ch" }}>
        Lift records are kept three years after the fixture, so a late concern can be checked; drivers' declarations a year
        after they end. Purging deletes them; a count for the season, naming nobody, remains.
      </p>
      <div style={{ display: "grid", gap: "6px" }}>
        {rows.map((r) => (
          <div key={r.id} data-testid={`lift-purge-row-${r.id}`} style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" }}>
            <span style={body()}>
              {r.kind === "offer" ? `A lift ${r.leg === "out" ? "there" : "home"}, fixture of ${humanDay(r.day)}, ${r.seats} seat${r.seats === 1 ? "" : "s"}`
                : `A driver's declaration that ended ${humanDay(r.day)}`}
            </span>
            <Btn variant="ghost" data-testid={`lift-purge-${r.id}`}
              onClick={() => act(r.id, r.kind === "offer" ? `/api/lifts/${r.id}/purge` : `/api/lift-declarations/${r.id}/purge`)}>Purge</Btn>
            {said.at === r.id && said.text && <div role="alert" style={alert()}>{said.text}</div>}
          </div>
        ))}
      </div>
    </Card>
  );
}
