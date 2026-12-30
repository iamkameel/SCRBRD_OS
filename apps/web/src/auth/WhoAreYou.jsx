import { T, px } from "../design/tokens.js";
import { DOORS } from "../lib/doors.js";

// ══════════════════════════════════════════════════════
//  "WHO ARE YOU?"  (Kameel, 28 Dec 2026)
//
//  One question for somebody who has signed up and has no school yet, each
//  answer with one line saying what happens next. No tour, and no word about a
//  screen the person may never have (EXPERIENCE_PASS Q13).
//
//  An answer opens a part of the no-school screen (NoSchool.jsx), leaves its
//  order as it was (EXPERIENCE_PASS §2.5), and GRANTS NOTHING: every path still ends in a request that a person answers,
//  in a match that stays on this phone, or in a school's public scores. It can
//  be skipped. It stays in this tab (sessionStorage), is never sent, and goes
//  when the person signs out.
//
//  A pupil is not a card. He is told his school will show him a code; the
//  join form's "I am a pupil" is where it was.
// ══════════════════════════════════════════════════════

const FONT = { head: "'Syne',sans-serif", body: "'DM Sans',sans-serif" };
const text = (size = 14, color = T.content.secondary) => ({ fontFamily: FONT.body, fontSize: `${size}px`, lineHeight: 1.5, color });

/**
 * Each answer: `next`, the one line on its card; `now`, what to do, once it is
 * chosen.
 * An umpire asks a school, and its yes puts him on its umpires' list (db/248).
 */
export const WHO = Object.freeze([
  { id: "parent", title: "My child plays", next: "Ask your child's school to link you. Once it says yes, you see your child's matches.",
    now: "Find your child's school below and ask to be linked. The school checks it and answers here." },
  { id: "coach", title: "I coach or work at a school", next: "Ask your school to let you in. If the office has listed you, you are in at once.",
    now: "Pick your school below, then \"I work at the school\". If the office has not listed you, someone there answers here." },
  { id: "score", title: "I score", next: "Score a match on this phone now.",
    now: "Start a match above. To score for a school, ask to join it further down." },
  { id: "umpire", title: "I umpire", next: "Ask a school to put you on its umpires' list. You then see its matches, and umpire the ones it puts you on.",
    now: "Pick the school below and ask. Someone there answers here, and each match it puts you on comes to you." },
  { id: "school", title: "I run a school's cricket", next: "Tell SCRBRD your school's name and town. A person reads every request.",
    now: "Tell SCRBRD about your school below. We tell you here when it is answered." },
  { id: "follow", title: "I just want to follow", next: "Pick a school and see its public scores, fixtures and results.",
    now: "Pick a school below and follow it. Nothing is asked of the school." },
]);

/** Which kind the join form starts with. Never staff: that would ask the school's register before the person had said so. @param {string | null} who */
export const joinKindFor = (who) => (who === "parent" || who === "umpire" ? who : who === "follow" ? "follower" : null);

const KEY = "scrbrd:who";
const SKIP = "skip";
const isWho = (/** @type {unknown} */ v) => v === SKIP || WHO.some((w) => w.id === v);
/** The home page's door, where it names one, or what was chosen in this tab. @param {string | null} door */
export function firstWho(door) {
  if (door && door !== "signup" && DOORS.includes(door)) return door;
  try { const v = sessionStorage.getItem(KEY); return isWho(v) ? v : null; } catch { return null; }
}
/** @param {string | null} who */
export function keepWho(who) {
  try { if (who) sessionStorage.setItem(KEY, who); else sessionStorage.removeItem(KEY); } catch { /* no storage: asked again next time */ }
}

const linkBtn = () => ({ display: "inline-flex", alignItems: "center", minHeight: px(T.floor.target), padding: 0, border: "none", background: "transparent",
  cursor: "pointer", color: T.brand.accentText, fontFamily: FONT.body, fontSize: "14px", fontWeight: 600, textDecoration: "none" });

/**
 * @param {{ who: string | null, sent: boolean, onChoose: (who: string | null) => void }} p
 *   `sent`: something of this person's is with a school or with SCRBRD, or a school is followed.
 */
export function WhoAreYou({ who, sent, onChoose }) {
  const w = WHO.find((x) => x.id === who);
  const card = { borderRadius: "18px", border: `1px solid ${T.line.normal}`, borderTop: `3px solid ${T.brand.accentText}`, background: T.surface.base, padding: "18px 16px", marginBottom: "16px" };
  const head = { margin: "0 0 4px", fontFamily: FONT.head, fontSize: "22px", fontWeight: 800, letterSpacing: "-0.01em", color: T.content.primary, outline: "none" };
  if (who === SKIP) return null;
  if (w) {
    return (
      <section data-testid="who-chosen" data-who={w.id} aria-labelledby="who-title" style={card}>
        <h2 id="who-title" tabIndex={-1} style={head}>{w.title}</h2>
        <div data-testid="who-now" style={text(14)}>{!sent ? w.now : w.id === "follow" ? "What you follow shows on this page." : "What you have asked, and where it stands, is on this page under Your requests."}</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0 20px" }}>
          <button type="button" className="pressBtn" data-testid="who-change" onClick={() => onChoose(null)} style={linkBtn()}>Change this</button>
          {w.id === "follow" && <a href="/" data-testid="who-watch" style={linkBtn()}>Watch a match</a>}
        </div>
      </section>
    );
  }
  return (
    <section data-testid="who-are-you" aria-labelledby="who-title" style={card}>
      <h2 id="who-title" tabIndex={-1} style={head}>Who are you?</h2>
      <div style={{ ...text(14), marginBottom: "14px" }}>It only decides what we show you first. You can change it.</div>
      {WHO.map((x) => (
        <button key={x.id} type="button" className="pressBtn" data-testid={`who-${x.id}`} onClick={() => onChoose(x.id)}
          style={{ display: "flex", alignItems: "center", gap: "12px", width: "100%", textAlign: "left", minHeight: px(T.floor.target), padding: "12px 16px", marginBottom: "10px",
            borderRadius: "14px", cursor: "pointer", boxSizing: "border-box", border: `1px solid ${T.line.strong}`, background: T.surface.raised }}>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: "block", fontFamily: FONT.head, fontSize: "16px", fontWeight: 700, color: T.content.primary }}>{x.title}</span>
            <span style={{ display: "block", ...text(13), marginTop: "2px" }}>{x.next}</span>
          </span>
          <span aria-hidden="true" style={{ fontSize: "22px", color: T.brand.accentText }}>›</span>
        </button>
      ))}
      <div data-testid="who-pupil" style={{ ...text(13), display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0 14px", marginTop: "6px" }}>
        <span>Play for a school? Your school will show you a code to scan.</span>
        <a href="/" data-testid="who-watch" style={linkBtn()}>Watch a match</a>
      </div>
      <button type="button" className="pressBtn" data-testid="who-skip" onClick={() => onChoose(SKIP)} style={linkBtn()}>Skip this</button>
    </section>
  );
}
