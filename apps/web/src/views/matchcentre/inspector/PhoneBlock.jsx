import { useEffect, useState } from "react";
import { useLive } from "../../../lib/live.js";
import { readState } from "../../../lib/readState.js";
import { deviceMatches } from "../../../lib/deviceMatches.js";
import { onHeldSent, sendsAlone, whyOfItem } from "../../../lib/oneSender.js";
import { fixtureState } from "../../../lib/scorerHome.js";
import { phoneWords, sentWords } from "../../../lib/scorerDesk.js";
import { ReadState } from "../../../ui/primitives.jsx";
import { Block, Said } from "./frame.jsx";

/**
 * Slice 27, the scorer's desk: which phone holds this fixture's scoring, and what this phone has still to send.
 * A read-only view of the pad's state (lib/scorerDesk.js): the phone is the server's word, from the match_duties
 * read's `scoring` row; the count is this phone's own outbox, the one the scorer's home counts
 * (lib/deviceMatches.js). Nothing here claims, sends or clears; "Resume scoring" above opens the pad, which does.
 * Drawn for a reader who may score this fixture (lib/matchInspector.js).
 * @param {{ match: any, role: any, nonce?: number, decided?: boolean }} p
 */
export function PhoneBlock({ match, role, nonce = 0, decided = false }) {
  const read = useLive("match_duties", role, nonce, { matchId: match.id });
  const said = readState(read, { what: "which phone is scoring" });
  const session = (read.rows ?? []).find((r) => r?.duty === "scoring" && (r.matchId == null || r.matchId === match.id)) ?? null;
  const state = fixtureState(match, session, decided);
  const phone = phoneWords(state);
  const [sends, setSends] = useState(0);
  useEffect(() => onHeldSent(() => setSends((n) => n + 1)), []);
  const [box, setBox] = useState(/** @type {{ pending: number | null, held: number | null, onPhone: boolean } | null} */ (null));
  useEffect(() => {
    let off = false;
    deviceMatches().catch(() => ({ ok: false, saved: [], outbox: null })).then((d) => {
      if (off) return;
      const onPhone = (d.saved ?? []).some((s) => s?.matchId === match.id);
      setBox({ onPhone, pending: d.outbox ? d.outbox.pending.get(match.id) ?? 0 : null, held: d.outbox ? d.outbox.held.get(match.id) ?? 0 : null });
    });
    return () => { off = true; };
  }, [match.id, nonce, sends]);
  // The phone's own word for a signal; a phone that cannot say is taken as online (lib/scorerHome.js pendingWords).
  const online = typeof navigator === "undefined" || navigator.onLine !== false;
  const sent = box ? sentWords({ ...box, online, elsewhere: ["held_other", "held_you", "handover"].includes(state),
    send: { alone: sendsAlone(), why: whyOfItem({ matchId: match.id }) } }) : null;
  return (
    <Block label="Scoring" testid="mi-phone">
      {["loading", "failed", "forbidden"].includes(said.state)
        ? <ReadState read={said} compact testId="mi-phone-read"/>
        : phone && <Said testid="mi-phone-where">{phone}</Said>}
      {sent && <Said testid="mi-phone-sent" quiet={!sent.waiting}>{sent.words}</Said>}
    </Block>
  );
}
