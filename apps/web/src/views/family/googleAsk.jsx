import { useState } from "react";
import { T } from "../../design/tokens.js";
import { api } from "../../lib/api.js";
import { googleAsked, googleSaid, googleSaidNo } from "../../lib/googleLater.js";
import { Action, Card, Line } from "./parts.jsx";

// ══════════════════════════════════════════════════════
//  A GOOGLE ACCOUNT HE ADDED  (db/267)
//
//  One card an account: the whole address, and yes or no. Nothing opens before
//  a yes, and the first answer of any of his parents is the answer. What she
//  said stays on her screen once, for the card itself is gone from the list.
// ══════════════════════════════════════════════════════

/** @param {{ rows: any[], nameOf: (r: any) => string, onAnswered: () => void }} p */
export default function GoogleAsk({ rows, nameOf, onAnswered }) {
  const [busy, setBusy] = useState(false), [said, setSaid] = useState(/** @type {Record<string, { words: string, done: boolean }>} */ ({}));
  const [answered, setAnswered] = useState(/** @type {any[]} */ ([]));
  const answer = async (/** @type {any} */ r, /** @type {boolean} */ yes) => {
    if (busy) return;
    setBusy(true);
    const put = (/** @type {string} */ words, /** @type {boolean} */ done) => { setSaid((m) => ({ ...m, [r.id]: { words, done } })); if (done) setAnswered((a) => [...a.filter((x) => x.id !== r.id), r]); };
    try {
      const x = await api(`/api/family/google/${r.id}/${yes ? "yes" : "no"}`, { method: "POST" });
      if (x?.ok === false) put(googleSaidNo(x), true); else put(googleSaid(nameOf(r), yes), true);
      onAnswered();
    } catch (/** @type {any} */ e) { put(googleSaidNo(e), e?.code === "not_permitted"); }
    setBusy(false);
  };
  return [...answered, ...rows.filter((r) => !answered.some((a) => a.id === r.id))].map((r) => {
    const name = nameOf(r), q = googleAsked(r, name), s = said[r.id];
    return (
      <Card key={r.id} label={`${name}'s own sign-in`} testid="google-ask" weight={s?.done ? "standard" : "lead"}>
        {s?.done ? <div role="status"><Line testid="google-ask-said">{s.words}</Line></div> : <>
          <p data-testid="google-ask-words" style={{ ...T.role.title.md, color: T.content.primary, margin: 0, overflowWrap: "anywhere" }}>{q.title}</p>
          <Line quiet>{q.line}</Line>
          <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
            <Action primary disabled={busy} onClick={() => answer(r, true)} testid="google-ask-yes">Yes, it is his</Action>
            <Action disabled={busy} onClick={() => answer(r, false)} testid="google-ask-no">No, turn it down</Action>
          </div>
          {s && <div role="alert"><Line testid="google-ask-problem">{s.words}</Line></div>}
        </>}
      </Card>
    );
  });
}
