import { T, clr, px } from "../design/tokens.js";
import { DOORS } from "../lib/doors.js";

// ══════════════════════════════════════════════════════
//  "WHO ARE YOU?"  (Kameel, 28 Dec 2026)
//
//  The first question for somebody who has signed up and has no school yet, in
//  the shape of the sign-up he first drew: who you are, your school, what
//  happens next, with a thin bar for how far along.
//
//  A card picks which part of the no-school screen leads (auth/NoSchool.jsx)
//  and GRANTS NOTHING: every path still ends in a request that a person
//  answers, in a match that stays on this phone, or in a school's public
//  scores. The choice stays in this tab (sessionStorage), is never sent, and
//  goes when the person signs out.
//
//  A pupil is not a card. He is told his school will show him a code; the
//  join form's "I am a pupil" is where it was.
// ══════════════════════════════════════════════════════

const FONT = { head: "'Syne',sans-serif", body: "'DM Sans',sans-serif" };
const text = (size = 14, color = T.content.secondary) => ({ fontFamily: FONT.body, fontSize: `${size}px`, lineHeight: 1.5, color });

/**
 * Each card: what it gives; `now`, what to do next; `then`, what is waiting
 * once that is done. Only what SCRBRD does today.
 * `order` is which blocks of the screen lead, first first.
 */
export const WHO = Object.freeze([
  { id: "parent", title: "My child plays", gives: "Follow your child's matches, scores and lifts.",
    now: "Find your child's school and ask to be linked. Someone at the school checks it.",
    then: ["The school checks your request and answers it here.", "Once it says yes, your child's fixtures, live scores and lifts are waiting for you.", "Nothing about your child is public unless you agree."],
    order: ["join", "ask", "followed", "scoring"] },
  { id: "coach", title: "I coach", gives: "Your squads, match days and training in one place.",
    now: "Pick your school, then tap \"I work at the school\". If the office has listed you, you are in at once.",
    then: ["If the office has not listed you, someone at the school answers here.", "Once it says yes, your squads, match days and training are waiting for you."],
    order: ["join", "ask", "scoring", "followed"] },
  { id: "score", title: "I score or umpire", gives: "Score every ball on this phone, signal or not.",
    now: "Start a match on this phone now. To score or umpire for a school, ask to join it further down.",
    then: ["The school answers here.", "Once it says yes, its matches are waiting for you. Until then, you can score on this phone."],
    order: ["scoring", "join", "ask", "followed"] },
  { id: "school", title: "I run a school's cricket", gives: "Bring your school's teams, scorers and families together.",
    now: "Tell SCRBRD your school's name and town. A person reads every request.",
    then: ["SCRBRD answers here, under Your requests, within a week. Look in again to see it.", "When your school is added, find it in the list and ask to join it."],
    order: ["ask", "join", "scoring", "followed"] },
  { id: "follow", title: "I just want to follow", gives: "A school's public scores, fixtures and results.",
    now: "Pick a school and follow it. Nothing is asked of the school.",
    then: ["The school's public scores, fixtures and results show on this page."],
    order: ["join", "followed", "ask", "scoring"] },
]);

/** The screen as it is with nothing chosen. */
export const PLAIN_ORDER = Object.freeze(["scoring", "followed", "join", "ask"]);
/** @param {string | null} who */
export const orderFor = (who) => WHO.find((w) => w.id === who)?.order ?? PLAIN_ORDER;

/** Which kind the join form starts with. Never staff: that would ask the school's register before the person had said so. @param {string | null} who */
export const joinKindFor = (who) => (who === "parent" ? "parent" : who === "follow" ? "follower" : null);

const KEY = "scrbrd:who";
const isWho = (/** @type {unknown} */ v) => WHO.some((w) => w.id === v);
/** The home page's door, where it names one, or what was chosen in this tab. @param {string | null} door */
export function firstWho(door) {
  if (door && door !== "signup" && DOORS.includes(door)) return door;
  try { const v = sessionStorage.getItem(KEY); return isWho(v) ? v : null; } catch { return null; }
}
/** @param {string | null} who */
export function keepWho(who) {
  try { if (who) sessionStorage.setItem(KEY, who); else sessionStorage.removeItem(KEY); } catch { /* no storage: asked again next time */ }
}

const STEPS = ["Who you are", "Your school", "What happens next"];

/** The thin bar: how far along, said in words beside it. @param {{ at: number }} p */
function Progress({ at }) {
  return (
    <div style={{ marginBottom: "14px" }}>
      <div aria-hidden="true" style={{ height: "4px", borderRadius: "4px", background: T.fill.track, overflow: "hidden" }}>
        <div style={{ height: "100%", width: `${(at / STEPS.length) * 100}%`, borderRadius: "4px", background: T.light.action }}/>
      </div>
      <div data-testid="who-step" style={{ ...text(12, T.content.secondary), marginTop: "6px" }}>{`Step ${at} of ${STEPS.length} · ${STEPS[at - 1]}`}</div>
    </div>
  );
}

const linkBtn = () => ({ display: "inline-flex", alignItems: "center", minHeight: px(T.floor.target), padding: 0, border: "none", background: "transparent",
  cursor: "pointer", color: T.brand.blueText, fontFamily: FONT.body, fontSize: "14px", fontWeight: 600, textDecoration: "none" });

/**
 * @param {{ who: string | null, sent: boolean, onChoose: (who: string | null) => void }} p
 *   `sent`: something of this person's is with a school or with SCRBRD, or he follows a school.
 */
export function WhoAreYou({ who, sent, onChoose }) {
  const w = WHO.find((x) => x.id === who);
  const card = { borderRadius: "16px", border: `1px solid ${T.line.normal}`, background: T.fill.panel, padding: "20px", marginBottom: "16px" };
  const head = { margin: "0 0 4px", fontFamily: FONT.head, fontSize: "18px", fontWeight: 800, color: T.content.primary, outline: "none" };
  if (w) {
    return (
      <section data-testid="who-chosen" data-who={w.id} aria-labelledby="who-title" style={card}>
        <Progress at={sent ? 3 : 2}/>
        <h2 id="who-title" tabIndex={-1} style={head}>{w.title}</h2>
        {sent
          ? <ul data-testid="who-then" style={{ ...text(14), margin: "6px 0 0", paddingLeft: "20px" }}>{w.then.map((l) => <li key={l} style={{ marginBottom: "4px" }}>{l}</li>)}</ul>
          : <div data-testid="who-now" style={text(14)}>{w.now}</div>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0 20px" }}>
          <button type="button" className="pressBtn" data-testid="who-change" onClick={() => onChoose(null)} style={linkBtn()}>Not you? Choose again</button>
          {w.id === "follow" && <a href="/" data-testid="who-watch" style={linkBtn()}>Watch a match</a>}
        </div>
      </section>
    );
  }
  return (
    <section data-testid="who-are-you" aria-labelledby="who-title" style={card}>
      <Progress at={1}/>
      <h2 id="who-title" tabIndex={-1} style={head}>Who are you?</h2>
      <div style={{ ...text(14), marginBottom: "14px" }}>It only decides what we show you first. You can change it.</div>
      {WHO.map((x) => (
        <button key={x.id} type="button" className="pressBtn" data-testid={`who-${x.id}`} onClick={() => onChoose(x.id)}
          style={{ display: "flex", alignItems: "center", gap: "12px", width: "100%", textAlign: "left", minHeight: px(T.floor.target), padding: "12px 14px", marginBottom: "8px",
            borderRadius: "12px", cursor: "pointer", boxSizing: "border-box", border: `1px solid ${clr(T.brand.blue, 0.4)}`, background: T.fill.field }}>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: "block", fontFamily: FONT.head, fontSize: "15px", fontWeight: 700, color: T.content.primary }}>{x.title}</span>
            <span style={{ display: "block", ...text(13), marginTop: "2px" }}>{x.gives}</span>
          </span>
          <span aria-hidden="true" style={{ fontSize: "18px", color: T.brand.blueText }}>›</span>
        </button>
      ))}
      <div data-testid="who-pupil" style={{ ...text(13), display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0 14px", marginTop: "6px" }}>
        <span>Play for a school? Your school will show you a code to scan.</span>
        <a href="/" data-testid="who-watch" style={linkBtn()}>Watch a match</a>
      </div>
    </section>
  );
}
