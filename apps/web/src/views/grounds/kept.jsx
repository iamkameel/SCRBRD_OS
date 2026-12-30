/**
 * What the ground staff's screens keep on the phone, and its sending (lib/groundKept.js): his own screen
 * (keeperday.jsx), the square (strips.jsx), and the ground's page where the office enters the log for him (logcard.jsx). Sent only as the
 * person who tapped it: kept under his id, and never while somebody else is signed in.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { D, T, textOn } from "../../design/tokens.js";
import { api, signedIn } from "../../lib/api.js";
import { profile } from "../../lib/session.js";
import { readOnce } from "../../lib/live.js";
import { saClock } from "../../lib/saTime.js";
import { Said } from "../../ui/said.jsx";
import { refreshGroundWords } from "../../lib/groundWord.js";
import { refreshKeepOff } from "../../lib/keepOff.js";
import { keptFor, landedFor, onKept, sendKept, stillToSend } from "../../lib/groundKept.js";
import { BigButton, Picture, sayStyle } from "./big.jsx";

const REFUSED = {
  day_invalid: "It was said for a day that is too far off, or gone.",
  next_invalid: "The time you said you will look again has passed. Say it again.",
  not_permitted: "The server says you may not change this one.",
  no_such_match: "That fixture is no longer there.",
  empty_report: "There is nothing left to record. Say at least one thing.",
  day_over: "It was midnight, so it can't be undone. Correct it instead.",
  already_corrected: "Somebody has corrected that one already.",
  already_undone: "That one was undone.",
  no_such_entry: "That one is no longer there.",
  too_old: "It was kept on this phone for more than a month.",
  no_such_ground: "That ground is no longer in use.",
  number_taken: "Another one here has that number.",
  strip_chosen: "A match to come is on that strip. Choose another strip for it first.",
  strip_retired: "That strip is retired. Bring it back, or choose another.",
  no_such_strip: "That strip is not on this ground now.",
  no_such_rain: "The rain it was about is no longer in the log.",
  no_such_limit: "That one is no longer there.",
  later_word: "Somebody changed that strip after you did, so theirs was left.",
  who_invalid: "That person is not one of this school's ground staff now.",
};
const refusedWords = (/** @type {string} */ code) => REFUSED[code] ?? `The server would not take it (${code}).`;

/** The routes and reads lib/groundKept.js sends with. A read that fails throws its status, so a no is told from no signal. */
const wireFor = (/** @type {string} */ who) => {
  const mine = () => { if (profile()?.user?.id !== who) throw new Error("someone_else"); };
  const row = async (/** @type {string} */ resource, /** @type {string} */ query) => {
    mine();
    const r = await readOnce(resource, query, { fresh: true });
    if (r.error) throw Object.assign(new Error(r.error), { code: r.error, status: r.status });
    return r.rows[0] ?? null;
  };
  return {
    pitch: (/** @type {string} */ id) => row("pitch_report", `?matchId=${id}`),
    ground: (/** @type {string} */ id) => row("ground_conditions", `?groundId=${id}`),
    closures: async (/** @type {string} */ id) => { mine(); return (await api(`/api/grounds/${id}/closures`))?.closures ?? []; },
    post: async (/** @type {string} */ path, /** @type {any} */ body = {}) => { mine(); return api(path, { method: "POST", body, kept: !path.startsWith("/api/ground-closures/") }); },
  };
};

/**
 * What is kept, what has gone, and the sending of it: now, when the phone says it has signal again, and every half
 * minute while something waits, because one bar comes and goes without the phone saying so.
 */
export function useKept() {
  const who = (signedIn() && profile()?.user?.id) || "demo";
  const [kept, setKept] = useState(() => keptFor(who));
  const [gone, setGone] = useState(/** @type {{ pitch: Record<string, any>, ground: Record<string, any>, closure: Record<string, any>, word: Record<string, any> }} */ ({ pitch: {}, ground: {}, closure: {}, word: {} }));
  const wire = useMemo(() => wireFor(who), [who]);
  const [saidOnce, setSaidOnce] = useState(0), [logged, setLogged] = useState(0), [stripped, setStripped] = useState(0), [routined, setRoutined] = useState(0);
  useEffect(() => { setKept(keptFor(who)); return onKept(() => setKept(keptFor(who))); }, [who]);
  const send = useCallback(async () => {
    if (who === "demo") return;
    const sent = await sendKept(who, wire);
    if (sent.some((s) => s.kind === "word")) { refreshGroundWords(); setSaidOnce((n) => n + 1); }
    if (sent.some((s) => s.kind === "work")) { refreshKeepOff(); setLogged((n) => n + 1); }
    if (sent.some((s) => s.kind === "strip")) setStripped((n) => n + 1);
    if (sent.some((s) => s.kind === "routine")) setRoutined((n) => n + 1);
    if (sent.length) setGone((g) => {
      const next = { pitch: { ...g.pitch }, ground: { ...g.ground }, closure: { ...g.closure }, word: { ...g.word } };
      for (const s of sent) {
        if (s.kind === "work" || s.kind === "strip" || s.kind === "routine") continue;
        if (s.kind === "closure") next.closure[s.row.id] = { ...s.row, groundId: s.id };
        else next[s.kind][s.id] = { row: s.row, stood: s.stood };
      }
      return next;
    });
  }, [who, wire]);
  const waits = stillToSend(kept);
  useEffect(() => { send(); }, [send]);
  useEffect(() => {
    if (!waits) return undefined;
    window.addEventListener("online", send);
    const t = setInterval(send, 30000);
    return () => { window.removeEventListener("online", send); clearInterval(t); };
  }, [waits, send]);
  return { who, kept, gone, sentWork: landedFor(who), sentStrips: landedFor(who, "strip"), sentRoutine: landedFor(who, "routine"), send, wire, saidOnce, logged, stripped, routined };
}

const FIELD_WORDS = { surface: "surface", pace: "pace", favours: "favours", coversOn: "covers", notes: "the note", outfield: "outfield",
  grassMm: "grass", drainageMin: "after rain" };

/** "Kept on this phone", then "Sent". @param {{ entry?: any, sent?: any, name: string, onRetry: () => void, onDrop: () => void }} p */
export function Where({ entry, sent, name, onRetry, onDrop }) {
  if (entry?.refused) {
    return (
      <div role="alert" data-testid={`${name}-refused`} style={{ marginBottom: "12px" }}>
        <p style={sayStyle({ color: textOn(D.rose) })}>Not saved. {refusedWords(entry.refused)}</p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
          <BigButton onClick={onRetry}>Try again</BigButton>
          <BigButton onClick={onDrop}>Throw it away</BigButton>
        </div>
      </div>
    );
  }
  // One line that says where it is: "Kept on this phone" turns over to "Sent" while he watches.
  const stood = (sent?.stood ?? []).map((/** @type {string} */ k) => FIELD_WORDS[k] ?? k);
  const text = entry ? `Kept on this phone at ${saClock(entry.at)}. Not sent yet.`
    : sent ? `Sent.${stood.length > 0 ? ` Somebody recorded this after you did, so theirs was left: ${stood.join(", ")}.` : ""}` : "";
  return (
    <Said text={text} testid={`${name}-${entry ? "kept" : "saved"}`} style={sayStyle({ fontWeight: 600 })}
      mark={entry ? <Picture name="smartphone" size={18}/> : <span style={{ color: T.brand.accentText }}><Picture name="check" size={18}/></span>}/>
  );
}
