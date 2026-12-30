import { useCallback, useEffect, useId, useState } from "react";
import { T } from "../../design/tokens.js";
import { api } from "../../lib/api.js";

/**
 * THE PAGE THE SAFEGUARDING OFFICER READS AND AGREES TO (docs/design/FIRST_AIDER.md §10, version 2), once a season, with
 * the school's own sentence on a knock to the head: until she has, nobody at the school can be put on as first-aider.
 * She takes it back here, at once, and takes any first-aider off with one tap. Taken off by her he is off at the school for
 * the season, until she says here that he may be put on again.
 *
 * The words are version 2: a pupil may be one, with an adult beside him (db/254). A change to what a first-aider may do is a new page, a new number here and in the database
 * (first_aid_page_version()), and a new yes.
 */
const VERSION = 2;
const REFUSED = /** @type {Record<string, string>} */ ({
  sentence_required: "Write the school's rule in one sentence first, from 10 to 300 letters.",
  not_permitted: "Only the school's own safeguarding officer can answer this.",
  page_changed: "This page has changed. Refresh, and read it again.",
  season_invalid: "That season can't be answered yet.",
  second_step_needed: "Confirm it's you with your second sign-in step first, then answer.",
});
const dayWords = (/** @type {string} */ iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Johannesburg" });

/** @param {{ school: { id: string, name: string } }} props */
export function FirstAidPageCard({ school }) {
  const [page, setPage] = useState(/** @type {any} */ (null));
  const [open, setOpen] = useState(/** @type {string | null} */ (null));
  const [words, setWords] = useState("");
  const [asking, setAsking] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState("");
  const [said, setSaid] = useState("");
  const ids = { h: useId(), box: useId(), bad: useId() };
  const load = useCallback(() => api(`/api/schools/${school.id}/first-aid-page`).then(setPage).catch(() => setPage(null)), [school.id]);
  useEffect(() => { void load(); }, [load]);
  if (!page?.maySign) return null;

  const post = async (/** @type {string} */ path, /** @type {any} */ body, /** @type {string} */ done) => {
    setBusy(true); setBad(""); setSaid("");
    try { await api(path, { method: "POST", body }); setSaid(done); setOpen(null); setAsking(null); setWords(""); await load(); }
    catch (/** @type {any} */ e) { setBad(REFUSED[e?.code] ?? "That didn't save. Try again."); } finally { setBusy(false); }
  };
  const answer = (/** @type {string} */ season, /** @type {boolean} */ agree) => {
    if (agree && words.trim().length < 10) { setBad(REFUSED.sentence_required); document.getElementById(ids.box)?.focus(); return; }
    void post(`/api/schools/${school.id}/first-aid-page`, { season, version: VERSION, agree, sentence: agree ? words : null },
      agree ? `Agreed for ${season}. The director of sport has been told.` : `Not agreed for ${season}. Nobody can be put on, and nobody already down can open the screen.`);
  };

  const p = { ...T.role.body, color: T.content.primary, margin: 0 };
  const btn = { minHeight: "44px", padding: `0 ${T.space.lg}`, background: "transparent", color: T.content.primary, border: `1px solid ${T.line.strong}`, borderRadius: T.radius.pill, cursor: "pointer", fontFamily: T.type.body, fontSize: "15px", fontWeight: 600 };
  const main = { ...btn, border: "none", background: T.light.action, color: T.light.actionInk };
  const row = { display: "flex", gap: T.space.sm, flexWrap: /** @type {const} */ ("wrap") };
  const list = { ...p, paddingLeft: "20px", display: "grid", gap: T.space.xs };

  return (
    <section aria-labelledby={ids.h} data-testid="first-aid-page" style={{ display: "grid", gap: T.space.md, background: T.surface.raised, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.lg, padding: T.space.lg }}>
      <h2 id={ids.h} style={{ fontFamily: T.type.body, fontSize: "18px", fontWeight: 600, color: T.content.primary, margin: 0 }}>First-aiders on SCRBRD</h2>
      {said && <p role="status" data-testid="first-aid-page-said" style={p}>{said}</p>}
      {!page.on && <p style={p}>Injuries is switched off for {school.name}, so nobody can be put on until it is on.</p>}
      {page.seasons.map((/** @type {any} */ s) => (
        <div key={s.season} data-testid={`first-aid-page-${s.season}`} data-answer={s.answer ?? "none"} style={{ display: "grid", gap: T.space.md }}>
          <p style={{ ...p, fontWeight: 600 }}>{s.season}: {s.answer === "agreed" ? `agreed by ${s.by} on ${dayWords(s.at)}.` : s.answer === "refused" ? `not agreed, ${s.by}, ${dayWords(s.at)}. Nobody can be put on.` : "one page to read, and one sentence to give. Until then nobody can be put on."}</p>
          {s.answer === "agreed" && <p style={p}>The school&apos;s rule on a knock to the head: {s.sentence}</p>}
          {open !== s.season && (
            <div style={row}>
              <button type="button" className="os-state" style={s.answer ? btn : main} data-testid="first-aid-page-read" onClick={() => { setOpen(s.season); setBad(""); setSaid(""); setWords(s.sentence ?? ""); }}>{s.answer === "agreed" ? "Read it, or change the sentence" : "Read the page"}</button>
              {s.answer === "agreed" && asking !== s.season && <button type="button" className="os-state" style={btn} data-testid="first-aid-page-back" onClick={() => setAsking(s.season)}>Take it back</button>}
            </div>
          )}
          {asking === s.season && (
            <div role="group" aria-label="Take it back" style={{ display: "grid", gap: T.space.sm }}>
              <p style={p}>{"Take it back? It takes effect at once: nobody can be put on, and a first-aider at a match now can't open the screen."}</p>
              <div style={row}>
                <button type="button" className="os-state" style={main} disabled={busy} data-testid="first-aid-page-back-yes" onClick={() => answer(s.season, false)}>Take it back</button>
                <button type="button" className="os-state" style={btn} onClick={() => setAsking(null)}>Keep it</button>
              </div>
            </div>
          )}
          {open === s.season && (
            <article data-testid="first-aid-page-words" style={{ display: "grid", gap: T.space.md, borderTop: `1px solid ${T.line.subtle}`, paddingTop: T.space.md }}>
              <h3 style={{ ...p, fontWeight: 700 }}>What you are agreeing to (version {VERSION})</h3>
              <p style={p}>{"The director of sport or sports administrator may name an adult (a teacher, a parent, a hired volunteer) as first-aider for one match, or for all of the school's matches on one day. You are told each time, and can take that person off, for the season, until you say otherwise. Nobody can be named without a first-aid certificate that the school has seen and that is valid on the day."}</p>
              <p style={p}><strong>A pupil may be named too</strong>{", with a first-aid certificate of his own and his own sign-in agreed to by the school and a parent. If he is under eighteen, an adult of the school is named beside him, who is off the field, and is neither umpiring nor scoring. Without that adult he can't open the screen. He may be one of the boys playing: the adult then has the phone, is told all he is told, and can record all he can. His parents are told, and can say no. He never records himself, and isn't told whether another boy's parents have a message."}</p>
              <p style={p}><strong>Where a side&apos;s coach is umpiring or scoring,</strong>{" the school names an adult to look after the side. That adult, and the one beside a pupil, record a boy who is hurt as his coach would, and are told of one with no name."}</p>
              <p style={{ ...p, fontWeight: 600 }}>From two hours before play to two hours after, on their own phone, they can:</p>
              <ul style={list}>
                <li>see the names on both team sheets;</li>
                <li>record that one of our boys is hurt and has come off, and tap what happened: a knock to the head, first aid given, rang his parent, ambulance called, gone to hospital, left with his parent, back on.</li>
              </ul>
              <p style={p}><strong>They cannot</strong> type anything or record a diagnosis. They see no phone number, no health detail, no injury record, no address, date of birth or ID number, and nothing once the hours end. While the match is still being scored, the hours go on.</p>
              <p style={p}><strong>They are told</strong> to stay in sight of another adult whenever they are with a boy. SCRBRD cannot check this.</p>
              <p style={p}><strong>When they record something, SCRBRD at once tells</strong>{" the boy's parents, his coach and the school's medical staff. You are told, with no name, when an ambulance is called for a boy, when a boy goes to hospital, or goes back on the field after a knock to the head. SCRBRD does not stop a boy going back on."}</p>
              <label htmlFor={ids.box} style={{ ...p, display: "grid", gap: T.space.sm }}>
                <span><strong>The school&apos;s rule on a knock to the head.</strong> Write it here in one sentence, from the school&apos;s own policy. The first-aider and the coach see it when a knock is recorded and again if the boy is put back on.</span>
                <textarea id={ids.box} value={words} rows={3} maxLength={300} onChange={(e) => { setWords(e.target.value); setBad(""); }} aria-describedby={bad ? ids.bad : undefined} data-testid="first-aid-page-sentence"
                  style={{ fontFamily: T.type.body, fontSize: "16px", color: T.content.primary, background: T.surface.base, border: `1px solid ${T.line.strong}`, borderRadius: T.radius.md, padding: T.space.md, width: "100%", boxSizing: "border-box", resize: "vertical" }}/>
              </label>
              <p style={p}>You agree once for the {s.season} season{" and can take it back at any time; it takes effect at once. If SCRBRD later does more, such as showing a first-aider a parent's number, you will be asked again."}</p>
              {bad && <p id={ids.bad} role="alert" data-testid="first-aid-page-bad" style={{ ...p, color: T.semantic.criticalText }}>{bad}</p>}
              <div style={row}>
                <button type="button" className="os-state" style={main} disabled={busy} data-testid="first-aid-page-agree" onClick={() => answer(s.season, true)}>I agree</button>
                <button type="button" className="os-state" style={btn} disabled={busy} data-testid="first-aid-page-refuse" onClick={() => answer(s.season, false)}>I do not agree</button>
                <button type="button" className="os-state" style={btn} onClick={() => { setOpen(null); setBad(""); }}>Close</button>
              </div>
            </article>
          )}
        </div>
      ))}
      {page.down.length > 0 && (
        <div style={{ display: "grid", gap: T.space.md, borderTop: `1px solid ${T.line.subtle}`, paddingTop: T.space.md }}>
          <h3 style={{ ...p, fontWeight: 600 }}>Down for a match</h3>
          {page.down.map((/** @type {any} */ d) => (
            <div key={d.id} data-testid="first-aid-page-down" style={{ display: "grid", gap: T.space.sm }}>
              <p style={{ ...p, overflowWrap: "anywhere" }}><strong>{d.name}</strong>, {d.match}. {d.pupil ? `A pupil${d.adult ? `, with ${d.adult} beside them` : ", with no adult beside them now"}. ` : ""}Put on by {d.by}.</p>
              <div style={row}><button type="button" className="os-state" style={btn} disabled={busy} aria-label={`Take ${d.name} off`} data-testid="first-aid-page-off" onClick={() => post(`/api/first-aiders/${d.id}/take-off`, {}, `${d.name} is off, and stays off until you say so. The school has been told.`)}>Take off</button></div>
            </div>
          ))}
        </div>
      )}
      {page.out?.length > 0 && (
        <div style={{ display: "grid", gap: T.space.md, borderTop: `1px solid ${T.line.subtle}`, paddingTop: T.space.md }}>
          <h3 style={{ ...p, fontWeight: 600 }}>Taken off by the safeguarding officer</h3>
          {page.out.map((/** @type {any} */ d) => (
            <div key={d.id} data-testid="first-aid-page-out" style={{ display: "grid", gap: T.space.sm }}>
              <p style={{ ...p, overflowWrap: "anywhere" }}><strong>{d.name}</strong>, on {dayWords(d.at)}. Off for this season at this school unless you allow it.</p>
              <div style={row}><button type="button" className="os-state" style={btn} disabled={busy} aria-label={`Allow ${d.name} again`} data-testid="first-aid-page-right" onClick={() => post(`/api/first-aiders/${d.id}/put-right`, {}, `${d.name} can be put on again. The school has been told.`)}>Allow again</button></div>
            </div>
          ))}
        </div>
      )}
      {bad && !open && <p role="alert" style={{ ...p, color: T.semantic.criticalText }}>{bad}</p>}
    </section>
  );
}
