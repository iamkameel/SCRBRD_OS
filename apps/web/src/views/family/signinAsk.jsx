/**
 * "IS THIS HIM?"  (db/252): an account signed in at the school with her child's
 * name, and she is asked. She says yes with the two words on his phone: three
 * goes, then the office. Her yes and the school's yes open his page, in either
 * order; "Not him" ends it and tells the school's safeguarding officers, who read
 * that it was she. An account the school added by hand asks for no words: her
 * yes is to its address.
 *
 * Once his page has opened, every parent linked to him reads which account it
 * opened for, for 30 days, and "Not him" shuts it.
 *
 * Only what the server answers is drawn: requests about a child already linked to
 * her, whose terms she has agreed (pupil_signins_mine()). Nothing here hints at
 * any other child, and a parent with nothing to answer sees nothing at all.
 *
 * Drawn first on her Home and on Family, because a notice sends her to either.
 */
import { Suspense, useEffect, useState } from "react";
import { T } from "../../design/tokens.js";
import { api, signedIn } from "../../lib/api.js";
import { OWN_SIGNIN_REFUSALS, SIGNIN_ASK, signinAsked } from "../../lib/ownSignin.js";
import { bothWords, missWords } from "../../lib/twoWords.js";
import { TwoWords } from "../../ui/twoWords.jsx";
import { afterYes } from "../../lib/boysPhone.js";
import { lazyAgain } from "../../lib/lazyAgain.jsx";
import { Action, Card, Line, RetryBtn } from "./parts.jsx";

const GoogleAsk = lazyAgain(() => import("./googleAsk.jsx"));
const HisPhone = lazyAgain(() => import("./boysPhone.jsx").then((m) => ({ default: m.HisPhone })));

/** @param {{ kids: any[] }} p */
export function SigninAsk({ kids }) {
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null)), [opened, setOpened] = useState(/** @type {any[]} */ ([]));
  const [typed, setTyped] = useState(/** @type {Record<string, string>} */ ({}));
  const [asked, setAsked] = useState(/** @type {any[] | null} */ (null));
  const [failed, setFailed] = useState(false), [nonce, setNonce] = useState(0);
  const [busy, setBusy] = useState(false), [sure, setSure] = useState(/** @type {string | null} */ (null));
  const [said, setSaid] = useState(/** @type {{ id: string, ok: boolean, words: string, held?: string | null, again?: boolean } | null} */ (null));
  useEffect(() => {
    if (!signedIn()) return undefined;
    let off = false;
    const read = () => api("/api/family/signins").then((r) => { if (!off) { setRows(r?.rows ?? []); setOpened(r?.opened ?? []); if (r?.google) setAsked(r.google); else setAsked((was) => was && []); setFailed(false); } }, () => { if (!off) setFailed(true); });
    read();
    // Her phone was in her pocket while he asked: asked again when she comes back to it.
    const back = () => { if (document.visibilityState === "visible") read(); };
    document.addEventListener("visibilitychange", back);
    return () => { off = true; document.removeEventListener("visibilitychange", back); };
  }, [nonce]);
  /** db/264: her yes to his phone takes the PIN too, on a screen of its own. */
  const [phone, setPhone] = useState(/** @type {any} */ (null));
  if (!signedIn()) return null;
  const nameOf = (r) => { const k = (kids ?? []).find((c) => c.id === r.playerId); return k?.knownAs || k?.name || r.playerName || "your child"; };
  const schoolOf = (r) => (kids ?? []).find((c) => c.id === r.playerId)?.schoolName ?? "his school";

  /** A PIN goes with her yes, unless one was chosen already for a phone from the poster: then his words alone. */
  const pinned = (r) => r.phone && !(r.poster && r.needsPin === false);

  const answer = async (r, him) => {
    if (busy) return;
    const added = r.schoolHow === "added";
    if (him && !added && !bothWords(typed[r.id])) { setSaid({ id: r.id, ok: false, words: "Type both words, as his phone shows them." }); return; }
    setBusy(true); setSaid(null);
    try {
      const x = him ? await api(`/api/pupil-claims/${r.id}/family-yes`, { method: "POST", body: added ? {} : { words: bothWords(typed[r.id]) } }) : await api(`/api/pupil-claims/${r.id}/family-not-him`, { method: "POST" });
      if (x?.ok === false) { setTyped((m) => ({ ...m, [r.id]: "" })); setSaid({ id: r.id, ok: false, words: missWords(x) ?? OWN_SIGNIN_REFUSALS.fallback }); if (!x.tries) setNonce((n) => n + 1); setBusy(false); return; }
      setSaid({ id: r.id, ok: true, again: x?.asked === true, held: x?.held ?? null, words: x?.asked ? SIGNIN_ASK.again(nameOf(r)) : him ? SIGNIN_ASK.yesSaid(nameOf(r), x?.open === true, x?.held) : r.openedOn ? SIGNIN_ASK.shut(nameOf(r)) : SIGNIN_ASK.noSaid(nameOf(r)) });
      setSure(null); setNonce((n) => n + 1);
    } catch (e) {
      const c = /** @type {any} */ (e)?.code;
      setSaid({ id: r.id, ok: false, words: c === "not_permitted" ? SIGNIN_ASK.gone : OWN_SIGNIN_REFUSALS[c] ?? OWN_SIGNIN_REFUSALS.fallback });
      if (c === "not_permitted") setNonce((n) => n + 1);
    }
    setBusy(false);
  };

  // A yes that opened him, or a "Not him", takes the question away: what it did is still said once.
  const orphan = said?.ok && (said.again || ![...(rows ?? []), ...(sure ? opened : [])].some((r) => r.id === said.id)) ? said : null;
  if (failed && !rows) return <Card label="His own sign-in" testid="signin-ask-failed"><Line quiet>{SIGNIN_ASK.unread}</Line><RetryBtn onRetry={() => setNonce((n) => n + 1)} testid="signin-ask-retry"/></Card>;
  // db/267: a Google account he added to his own sign-in. It is read with the rest, and drawn by a screen of its own.
  const google = asked && <Suspense fallback={null}><GoogleAsk rows={asked} nameOf={nameOf} onAnswered={() => setNonce((n) => n + 1)}/></Suspense>;
  if (!rows?.length && !opened.length && !orphan && !phone) return google || null;
  return (
    <>
      {google}
      {orphan && <Card label="His own sign-in" testid="signin-ask-done"><div role="status"><Line testid="signin-ask-said">{orphan.words}</Line></div></Card>}
      {(rows ?? []).map((r) => {
        // Both have said yes and it is still here: his page has not opened, and the school is next.
        const name = nameOf(r), q = signinAsked(r, name, schoolOf(r));
        return (
          <Card key={r.id} label={`${name}'s own sign-in`} testid="signin-ask" weight={r.youSaid ? "standard" : "lead"}>
            {r.youSaid && sure !== r.id
              ? <div role="status"><Line testid="signin-ask-waits">{r.phone && !r.schoolSaid ? `Your yes is in. ${afterYes(name, false)}` : SIGNIN_ASK.yesSaid(name, false, r.schoolSaid ? (said?.id === r.id && said.held) || "waits" : null)}</Line></div>
              : <>
                <p data-testid="signin-ask-words" style={{ ...T.role.title.md, color: T.content.primary, margin: 0, overflowWrap: "anywhere" }}>{q.title}</p>
                <Line quiet>{sure === r.id ? SIGNIN_ASK.sure : q.line}</Line>
                {sure !== r.id && r.schoolHow !== "added" && !(pinned(r) && r.tries > 0) && (r.tries > 0
                  ? <TwoWords value={typed[r.id] ?? ""} disabled={busy} invalid={said?.id === r.id && !said.ok} testid="signin-ask-two"
                      onChange={(v) => { setTyped((m) => ({ ...m, [r.id]: v })); if (said?.id === r.id) setSaid(null); }} onEnter={() => answer(r, true)}/>
                  : <Line testid="signin-ask-used-up">{SIGNIN_ASK.usedUp}</Line>)}
              </>}
            <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
              {sure === r.id ? <>
                <Action primary disabled={busy} onClick={() => answer(r, false)} testid="signin-ask-no-yes">It is not him</Action>
                <Action disabled={busy} onClick={() => setSure(null)} testid="signin-ask-no-back">Go back</Action>
              </> : <>
                {!r.youSaid && pinned(r) && r.tries > 0 && <Action primary disabled={busy} onClick={() => { setSaid(null); setPhone(r); }} testid="signin-ask-phone">Type his two words</Action>}
                {!r.youSaid && !pinned(r) && (r.schoolHow === "added" || r.tries > 0) && <Action primary disabled={busy || (r.schoolHow !== "added" && !bothWords(typed[r.id]))} onClick={() => answer(r, true)} testid="signin-ask-yes">{r.schoolHow === "added" ? "Yes, it is his" : "Yes, it is him"}</Action>}
                <Action disabled={busy} onClick={() => { setSaid(null); setSure(r.id); }} testid="signin-ask-no">Not him</Action>
              </>}
            </div>
            {said?.id === r.id && !said.ok && <div role="alert"><Line testid="signin-ask-problem">{said.words}</Line></div>}
          </Card>
        );
      })}
      {opened.map((r) => {
        const name = nameOf(r), q = SIGNIN_ASK.opened(name, r);
        return (
          <Card key={r.id} label={`${name}'s own sign-in`} testid="signin-opened" weight="standard">
            <p data-testid="signin-opened-words" style={{ ...T.role.title.md, color: T.content.primary, margin: 0, overflowWrap: "anywhere" }}>{q.title}</p>
            <Line quiet>{sure === r.id ? SIGNIN_ASK.sureOpened(name) : q.line}</Line>
            <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
              {sure === r.id ? <>
                <Action primary disabled={busy} onClick={() => answer(r, false)} testid="signin-opened-no-yes">Shut it: it is not him</Action>
                <Action disabled={busy} onClick={() => setSure(null)} testid="signin-opened-no-back">Go back</Action>
              </> : <Action disabled={busy} onClick={() => { setSaid(null); setSure(r.id); }} testid="signin-opened-no">Not him</Action>}
            </div>
            {said?.id === r.id && !said.ok && <div role="alert"><Line>{said.words}</Line></div>}
          </Card>
        );
      })}
      {phone && <Suspense fallback={null}><HisPhone player={{ id: phone.playerId }} name={nameOf(phone)} from="words" claim={phone.poster ? phone : null} onClose={() => { setPhone(null); setNonce((n) => n + 1); }}/></Suspense>}
    </>
  );
}
