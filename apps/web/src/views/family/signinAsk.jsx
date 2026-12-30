/**
 * "IS THIS HIM?"  (db/252): an account signed in at the school with her child's
 * name, and she is asked. Her yes and the school's yes open his page, in either
 * order; "Not him" ends it and tells the school's safeguarding officers, naming
 * nobody.
 *
 * Only what the server answers is drawn: requests about a child already linked to
 * her, whose terms she has agreed (pupil_signins_mine()). Nothing here hints at
 * any other child, and a parent with nothing to answer sees nothing at all.
 *
 * Drawn first on her Home and on Family, because a notice sends her to either.
 */
import { useEffect, useState } from "react";
import { T } from "../../design/tokens.js";
import { api, signedIn } from "../../lib/api.js";
import { OWN_SIGNIN_REFUSALS, SIGNIN_ASK, signinAsked } from "../../lib/ownSignin.js";
import { Action, Card, Line, RetryBtn } from "./parts.jsx";

/** @param {{ kids: any[] }} p */
export function SigninAsk({ kids }) {
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null));
  const [failed, setFailed] = useState(false), [nonce, setNonce] = useState(0);
  const [busy, setBusy] = useState(false), [sure, setSure] = useState(/** @type {string | null} */ (null));
  const [said, setSaid] = useState(/** @type {{ id: string, ok: boolean, words: string, held?: string | null } | null} */ (null));
  useEffect(() => {
    if (!signedIn()) return undefined;
    let off = false;
    const read = () => api("/api/family/signins").then((r) => { if (!off) { setRows(r?.rows ?? []); setFailed(false); } }, () => { if (!off) setFailed(true); });
    read();
    // Her phone was in her pocket while he asked: asked again when she comes back to it.
    const back = () => { if (document.visibilityState === "visible") read(); };
    document.addEventListener("visibilitychange", back);
    return () => { off = true; document.removeEventListener("visibilitychange", back); };
  }, [nonce]);
  if (!signedIn()) return null;
  const nameOf = (r) => { const k = (kids ?? []).find((c) => c.id === r.playerId); return k?.knownAs || k?.name || r.playerName || "your child"; };
  const schoolOf = (r) => (kids ?? []).find((c) => c.id === r.playerId)?.schoolName ?? "his school";

  const answer = async (r, him) => {
    if (busy) return;
    setBusy(true); setSaid(null);
    try {
      const x = him ? await api(`/api/players/${r.playerId}/own-signin`, { method: "POST", body: { allow: true } }) : await api(`/api/pupil-claims/${r.id}/family-not-him`, { method: "POST" });
      setSaid({ id: r.id, ok: true, held: x?.held ?? null, words: him ? SIGNIN_ASK.yesSaid(nameOf(r), r.schoolSaid, x?.held) : SIGNIN_ASK.noSaid(nameOf(r)) });
      setSure(null); setNonce((n) => n + 1);
    } catch (e) {
      const c = /** @type {any} */ (e)?.code;
      setSaid({ id: r.id, ok: false, words: him ? OWN_SIGNIN_REFUSALS[c] ?? OWN_SIGNIN_REFUSALS.fallback : c === "not_permitted" ? SIGNIN_ASK.gone : OWN_SIGNIN_REFUSALS.fallback });
      if (c === "not_permitted") setNonce((n) => n + 1);
    }
    setBusy(false);
  };

  // A yes that opened him, or a "Not him", takes the question away: what it did is still said once.
  const orphan = said && !(rows ?? []).some((r) => r.id === said.id) ? said : null;
  if (failed && !rows) return <Card label="His own sign-in" testid="signin-ask-failed"><Line quiet>{SIGNIN_ASK.unread}</Line><RetryBtn onRetry={() => setNonce((n) => n + 1)} testid="signin-ask-retry"/></Card>;
  if (!rows?.length && !orphan) return null;
  return (
    <>
      {orphan && <Card label="His own sign-in" testid="signin-ask-done"><div role="status"><Line testid="signin-ask-said">{orphan.words}</Line></div></Card>}
      {(rows ?? []).map((r) => {
        // Both have said yes and it is still here: his page has not opened, and the school is next.
        const name = nameOf(r), q = signinAsked(r, name, schoolOf(r));
        return (
          <Card key={r.id} label={`${name}'s own sign-in`} testid="signin-ask" weight={r.youSaid ? "standard" : "lead"}>
            {r.youSaid && sure !== r.id
              ? <div role="status"><Line testid="signin-ask-waits">{SIGNIN_ASK.yesSaid(name, r.schoolSaid, r.schoolSaid ? (said?.id === r.id && said.held) || "waits" : null)}</Line></div>
              : <>
                <p data-testid="signin-ask-words" style={{ ...T.role.title.md, color: T.content.primary, margin: 0, overflowWrap: "anywhere" }}>{q.title}</p>
                <Line quiet>{sure === r.id ? SIGNIN_ASK.sure : q.line}</Line>
              </>}
            <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
              {sure === r.id ? <>
                <Action primary disabled={busy} onClick={() => answer(r, false)} testid="signin-ask-no-yes">It is not him</Action>
                <Action disabled={busy} onClick={() => setSure(null)} testid="signin-ask-no-back">Go back</Action>
              </> : <>
                {!r.youSaid && <Action primary disabled={busy} onClick={() => answer(r, true)} testid="signin-ask-yes">Yes, it is him</Action>}
                <Action disabled={busy} onClick={() => { setSaid(null); setSure(r.id); }} testid="signin-ask-no">Not him</Action>
              </>}
            </div>
            {said?.id === r.id && !said.ok && <div role="alert"><Line testid="signin-ask-problem">{said.words}</Line></div>}
          </Card>
        );
      })}
    </>
  );
}
