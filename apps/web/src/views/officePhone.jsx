/**
 * HIS PHONE AND HIS PIN, AT THE SCHOOL OFFICE  (db/265, docs/design/BOY_NO_EMAIL.md O3).
 * On Squad, Edit Profile, inside his own sign-in, for a boy who opens his page
 * with a phone and a PIN, and for one of eighteen who has no sign-in yet, or a
 * new phone (db/267): nobody at home sets that up any more. For any other boy
 * it draws nothing.
 *
 *   GET  /api/players/:id/phone/office
 *   POST /api/players/:id/phone/office/new-pin { here: true }
 *   POST /api/players/:id/phone/office/his { key, here: true }
 *   POST /api/players/:id/phone/office/code { here: true }
 *
 * A phone whose adding parent's link has ended or is paused is asked about
 * here too: he shows it, and she says that it is his.
 *
 * He is at the desk with his phone: she ticks that he is, and for ten minutes
 * his own phone asks him to choose a PIN. She never sees one. Who may, and who
 * is told, is the database's.
 */
import { useEffect, useState } from "react";
import { D, T } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { HE_IS_HERE, LET_HIM, LET_HIM_FIRST, NO_PIN_YET, SET_UP_HIS, countdown, officeWords, phoneUrl } from "../lib/boysPhone.js";
import { longDate } from "../lib/family.js";
import { QrCode } from "../ui/qrCode.jsx";
import { DBtn, dHead, dNote } from "./publicname.jsx";

/** @param {{ player: { id: string, name: string } }} p */
export function OfficePhone({ player }) {
  const [s, setS] = useState(/** @type {any} */ (null)), [adult, setAdult] = useState(/** @type {{ refusal: string | null, has: boolean } | null} */ (null)), [nonce, setNonce] = useState(0);
  const [here, setHere] = useState(false), [busy, setBusy] = useState(false);
  const [done, setDone] = useState(/** @type {{ second: boolean, first: boolean } | null} */ (null)), [problem, setProblem] = useState("");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let off = false;
    api(`/api/players/${player.id}/phone/office`).then((r) => { if (!off) { setS(r?.phone ?? null); setAdult(r?.adult ?? null); setNow(Date.now()); } }, () => { /* the panel above says what could not be read */ });
    return () => { off = true; };
  }, [player.id, nonce]);
  const left = s?.choosingUntil ? Date.parse(s.choosingUntil) - now : 0, choosing = left > 0;
  useEffect(() => {
    if (!choosing) return undefined;
    const tick = setInterval(() => setNow(Date.now()), 1000), ask = setInterval(() => setNonce((n) => n + 1), 5000);
    return () => { clearInterval(tick); clearInterval(ask); };
  }, [choosing]);
  const again = () => setNonce((n) => n + 1);
  const of18 = adult && (!adult.refusal || adult.refusal === "own_child" || adult.refusal === "team_required") ? <NewPhone key={player.id} player={player} adult={adult} onOpened={again}/> : null;
  if (!s) return of18 && <div data-testid="office-phone" data-state="none" style={{ margin: "14px 0" }}><p style={dHead()}>His phone and PIN</p>{of18}</div>;
  const his = async (/** @type {string} */ key) => {
    if (busy) return;
    setBusy(true); setProblem("");
    try { await api(`/api/players/${player.id}/phone/office/his`, { method: "POST", body: { key, here } }); setNonce((n) => n + 1); }
    catch (e) { setProblem(officeWords(e)); }
    setBusy(false);
  };
  const asked = s.asked ?? [], opens = s.phones - asked.length, tick = s.phones > 0 && !s.ownChild && !choosing;
  const go = async () => {
    if (busy) return;
    setBusy(true); setProblem("");
    try { const r = await api(`/api/players/${player.id}/phone/office/new-pin`, { method: "POST", body: { here } }); setDone({ second: r?.second === true, first: s.first }); setHere(false); setNonce((n) => n + 1); }
    catch (e) { setProblem(officeWords(e)); }
    setBusy(false);
  };
  const line = { ...dNote(), fontSize: "14px", color: D.textPrimary };
  return (
    <div data-testid="office-phone" data-state={choosing ? "choosing" : s.secondWaits ? "second" : s.locked ? "locked" : "ready"} style={{ margin: "14px 0" }}>
      <p style={dHead()}>His phone and PIN</p>
      <p style={line} data-testid="office-phone-words">{s.phones === 0 ? "No phone opens his page now. His parent adds one on Family, under his own sign-in."
        : s.first ? NO_PIN_YET(s.opened)
        : s.secondWaits ? "He has chosen a new PIN. It works when a second person at the school has said yes to it on Today."
        : s.locked ? "Five wrong PINs were typed, so his phone is locked until he has a new one."
        : opens === 0 ? "The phone on his sign-in opens nothing for now."
        : !s.opened ? "He has chosen his PIN. His page opens when a second person at the school has said yes on Today."
        : `He opens his page on ${opens === 1 ? "his phone" : `${opens} phones`} with a PIN.`}</p>
      {choosing ? <p role="status" data-testid="office-phone-choosing" style={{ ...line, fontWeight: 600 }}>{done ? done.first ? LET_HIM_FIRST(s.opened) : LET_HIM(done.second) : "He is choosing it on his own phone now. You don't see it."} <span aria-hidden="true" style={{ fontVariantNumeric: "tabular-nums" }}>{countdown(left)} left.</span></p>
        : s.phones > 0 && s.ownChild && <p style={line} data-testid="office-phone-own">{officeWords({ status: 403, code: "own_child" })}</p>}
      {tick && <>
          <label style={{ ...line, display: "flex", alignItems: "center", gap: "10px", minHeight: "44px", fontWeight: 600 }}>
            <input type="checkbox" checked={here} disabled={busy} onChange={(e) => { setHere(e.target.checked); setProblem(""); }} data-testid="office-phone-here" style={{ width: "22px", height: "22px", flex: "none", accentColor: T.brand.accentText }}/>
            {HE_IS_HERE}
          </label>
          {asked.map((/** @type {any} */ a) => (
            <div key={a.key} data-testid="office-phone-asked" style={{ margin: "0 0 12px" }}>
              <p style={line}>Is this his phone? {a.name}, added by {a.addedBy} on {longDate(a.addedAt)}. It opens nothing until another parent of his says so, or you do with the phone in his hand.</p>
              <DBtn disabled={busy || !here} onClick={() => his(a.key)} testid="office-phone-his">{busy ? "Working…" : "Yes, this is his phone"}</DBtn>
            </div>))}
          {opens > 0 && <DBtn disabled={busy || !here} onClick={go} testid="office-phone-new-pin">{busy ? "Working…" : s.first ? "Let him choose his PIN" : "Let him choose a new PIN"}</DBtn>}
        </>}
      {problem && <p role="alert" data-testid="office-phone-problem" style={{ ...dNote(true), fontSize: "14px" }}>{problem}</p>}
      {!choosing && of18}
    </div>
  );
}

/**
 * The code his own phone's camera opens, for ten minutes and once. He is there, and it is he who chooses the PIN.
 * @param {{ player: { id: string }, adult: { refusal: string | null, has: boolean }, onOpened: () => void }} p
 */
function NewPhone({ player, adult, onOpened }) {
  const [here, setHere] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const [code, setCode] = useState(/** @type {{ url: string, ends: number } | null} */ (null)), [now, setNow] = useState(() => Date.now());
  const live = !!code && code.ends > now;
  useEffect(() => {
    if (!live) return undefined;
    const tick = setInterval(() => setNow(Date.now()), 1000), ask = setInterval(onOpened, 5000);
    return () => { clearInterval(tick); clearInterval(ask); };
  }, [live]);   // eslint-disable-line react-hooks/exhaustive-deps
  const line = { ...dNote(), fontSize: "14px", color: D.textPrimary };
  const show = async () => {
    if (busy) return;
    setBusy(true); setProblem("");
    try {
      const r = await api(`/api/players/${player.id}/phone/office/code`, { method: "POST", body: { here } });
      setCode({ url: phoneUrl(window.location.origin, r.code), ends: Date.now() + Number(r.seconds) * 1000 }); setNow(Date.now());
    } catch (e) { setProblem(officeWords(e)); }
    setBusy(false);
  };
  return (
    <div data-testid="office-new-phone" data-live={live}>
      <p style={line} data-testid="office-new-phone-words">{adult.refusal ? officeWords({ status: 409, code: adult.refusal }) : SET_UP_HIS(adult.has)}</p>
      {!adult.refusal && (live ? <>
        <p style={{ ...line, fontWeight: 600 }}>He points his own phone's camera at this, and {adult.has ? "types his PIN" : "chooses his PIN"} on it. You don't see it.</p>
        <div data-testid="office-new-phone-code" data-url={code?.url} style={{ width: "240px", maxWidth: "100%", margin: "10px 0" }}><QrCode text={code?.url ?? ""} label="The code his phone opens"/></div>
        <p style={line}><span aria-hidden="true" style={{ fontVariantNumeric: "tabular-nums" }}>{countdown((code?.ends ?? 0) - now)}</span> left. It works once.</p>
      </> : <>
        {code && <p role="status" style={line}>That code has ended.</p>}
        <label style={{ ...line, display: "flex", alignItems: "center", gap: "10px", minHeight: "44px", fontWeight: 600 }}>
          <input type="checkbox" checked={here} disabled={busy} onChange={(e) => { setHere(e.target.checked); setProblem(""); }} data-testid="office-new-phone-here" style={{ width: "22px", height: "22px", flex: "none", accentColor: T.brand.accentText }}/>
          {HE_IS_HERE}
        </label>
        <DBtn disabled={busy || !here} onClick={show} testid="office-new-phone-go">{busy ? "Working…" : code ? "Show another code" : "Set up his phone"}</DBtn>
      </>)}
      {problem && <p role="alert" data-testid="office-new-phone-problem" style={{ ...dNote(true), fontSize: "14px" }}>{problem}</p>}
    </div>
  );
}
