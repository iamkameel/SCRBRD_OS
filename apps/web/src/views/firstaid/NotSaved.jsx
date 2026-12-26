import { T } from "../../design/tokens.js";
import { saClock } from "../../lib/saTime.js";
import { notSaved, tapRefusal, tapWords } from "../../lib/firstAid.js";
import { dropHurt, sendHurtSoon, unrefuseHurt } from "../../lib/hurtKept.js";

/**
 * WHAT A FIRST-AIDER TAPPED AND THE SERVER REFUSED (db/239), one part for each boy, above everything else he sees: on both
 * teams, on the boy's own page, once his screen is shut, and on the door to it. Nobody has been told of it, so he is
 * told to tell the coach himself. It stays until it goes or he leaves it. "Try again" sends all of that boy's, in order.
 *
 * @param {{ who: string, kept: import("../../lib/hurtKept.js").HurtEntry[], boyOf?: (playerId: string) => { name: string, coach: string | null } | null, only?: string | null }} p
 *   `boyOf`: his name and his coach's, where this page still has them. None is kept on the phone.
 */
export function NotSaved({ who, kept, boyOf = () => null, only = null }) {
  const boys = [...new Set(notSaved(kept).filter((e) => !only || e.playerId === only).map((e) => `${e.matchId} ${e.playerId}`))];
  if (!boys.length) return null;
  const p = { ...T.role.body, color: T.content.primary, margin: 0, overflowWrap: /** @type {const} */ ("anywhere") };
  const btn = { minHeight: "56px", width: "100%", padding: `${T.space.sm} ${T.space.lg}`, background: T.surface.base, color: T.content.primary, border: `2px solid ${T.line.strong}`, borderRadius: T.radius.md,
    cursor: "pointer", fontFamily: T.type.body, fontSize: "17px", fontWeight: 700, boxSizing: /** @type {const} */ ("border-box") };
  return (
    <div role="alert" data-testid="first-aid-not-saved" style={{ display: "grid", gap: T.space.md }}>
      {boys.map((k) => {
        const [matchId, playerId] = k.split(" ");
        const his = notSaved(kept).filter((e) => e.matchId === matchId && e.playerId === playerId);
        const boy = boyOf(playerId);
        return (
          <div key={k} style={{ display: "grid", gap: T.space.sm, padding: T.space.md, border: `2px solid ${T.semantic.critical}`, borderRadius: T.radius.md, background: T.surface.raised }}>
            <p style={{ ...p, fontWeight: 700, color: T.semantic.criticalText }}>Not saved: {boy?.name ?? "a boy on your side"}</p>
            {his.map((e) => <p key={e.key} style={{ ...p, fontWeight: 600 }}>{tapWords(e)}, {saClock(e.at)}</p>)}
            <p style={{ ...p, fontWeight: 700 }}>Tell his coach now{boy?.coach ? `: ${boy.coach}` : ""}. Nobody has been told by SCRBRD.</p>
            <p style={p}>{tapRefusal(his[0].refused)}</p>
            <button type="button" className="os-state" style={btn} data-testid="first-aid-again" onClick={() => { for (const e of his) unrefuseHurt(who, e.key); void sendHurtSoon(); }}>Try again</button>
            <button type="button" className="os-state" style={btn} data-testid="first-aid-leave-it" onClick={() => { for (const e of his) dropHurt(who, e.key); }}>Leave it</button>
          </div>
        );
      })}
    </div>
  );
}
