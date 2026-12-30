import { useEffect, useRef, useState } from "react";
import { T } from "../design/tokens.js";
import { Logo } from "../ui/logo.jsx";
import { api } from "../lib/api.js";
import { leftWords, sinceDay } from "../lib/workStop.js";

/**
 * His work with children at a school is stopped by its safeguarding officer (db/251;
 * docs/design/SAFEGUARDING_DSO.md §5): the plain page his app closes to, on his next tap or his next sign-in.
 *
 * It says what his one notice says, whom to speak to, what is kept and what he still has. Never why, never that
 * somebody raised something, and nothing of the school's: the person holding this phone may not be alone.
 *
 * @param {{ session: any, pad: boolean, onCarryOn: () => void, onAgain: () => Promise<boolean>, onSignOut: () => void }} p
 */
export function StoppedWork({ session, pad, onCarryOn, onAgain, onSignOut }) {
  const stops = session.workStops ?? [], left = leftWords(session);
  const [who, setWho] = useState(/** @type {Record<string, string[]>} */ ({}));
  // A parent who holds no work here is told no more than his notice tells him: no lifts and no new work. Which it is, is
  // read from the notice; undefined while it is asked, and only a parent's is asked.
  const own = (session.assignments ?? []).filter((/** @type {any} */ a) => ["guardian", "selfaccess", "player"].includes(a.role)).map((/** @type {any} */ a) => a.school);
  const ask = stops.some((/** @type {any} */ w) => own.includes(w.school));
  const [worked, setWorked] = useState(/** @type {string[] | null} */ (ask ? null : stops.map((/** @type {any} */ w) => w.school)));
  const [busy, setBusy] = useState(false), [said, setSaid] = useState("");
  const head = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  useEffect(() => {
    let off = false;
    if (ask) api("/api/read/notifications").then((r) => r?.rows ?? [], () => null).then((rows) => {
      if (!off) setWorked(stops.map((/** @type {any} */ w) => w.school).filter((/** @type {string} */ s) => !own.includes(s) || !rows || rows.some((/** @type {any} */ n) => n.school_id === s && n.title === "Your assignments are suspended")));
    });
    window.scrollTo(0, 0); head.current?.focus({ preventScroll: true });
    // Her name, where he may still read it; the page is whole without it.
    api("/api/safeguarding/contacts").then((r) => {
      if (off) return;
      /** @type {Record<string, string[]>} */ const by = {};
      for (const c of r?.rows ?? []) if (c.name && c.heldAt === "school") (by[c.schoolId] ??= []).push(c.name);
      setWho(by);
    }).catch(() => {});
    return () => { off = true; };
  }, []);
  useEffect(() => { if (worked) head.current?.focus({ preventScroll: true }); }, [worked]);
  const again = async () => {
    if (busy) return;
    setBusy(true); setSaid("");
    try { if (await onAgain()) return; setSaid("Nothing has changed yet."); }
    catch { setSaid("SCRBRD can't be reached. Try again when you have a signal."); }
    setBusy(false);
  };
  const words = (/** @type {string} */ color = T.content.primary) => ({ margin: 0, fontFamily: T.type.body, fontSize: "16px", lineHeight: 1.55, color, overflowWrap: /** @type {const} */ ("anywhere") });
  const h2 = { margin: 0, fontFamily: T.type.body, fontSize: "14px", fontWeight: 600, color: T.content.secondary };
  const pill = (/** @type {boolean} */ main) => ({ minHeight: "52px", width: "100%", padding: "10px 20px", borderRadius: T.radius.pill, boxSizing: /** @type {const} */ ("border-box"), cursor: "pointer",
    border: `1px solid ${main ? T.light.actionEdge : T.line.strong}`, background: main ? T.light.action : "transparent", color: main ? T.light.actionInk : T.content.primary,
    fontFamily: T.type.head, fontSize: "15px", fontWeight: 700 });
  if (!worked) return <main role="status" style={{ minHeight: "100dvh", background: T.surface.canvas, padding: "24px 16px", boxSizing: "border-box", ...words(T.content.secondary) }}>Reading your account…</main>;
  const heading = (/** @type {any} */ w) => (worked.includes(w.school) ? `Your work at ${w.schoolName} is suspended` : `You can't give lifts or take on work at ${w.schoolName} at present`);
  return (
    <main data-testid="work-stopped" style={{ minHeight: "100dvh", background: T.surface.canvas, padding: "24px 16px 40px", boxSizing: "border-box" }}>
      <div style={{ maxWidth: "440px", margin: "0 auto", display: "grid", gap: "22px" }}>
        <div><Logo height={22} alt="SCRBRD"/></div>
        {stops.map((/** @type {any} */ w, /** @type {number} */ i) => (
          <section key={w.school} style={{ display: "grid", gap: "12px" }}>
            {i === 0
              ? <h1 ref={head} tabIndex={-1} data-testid="work-stopped-title" style={{ margin: 0, outline: "none", fontFamily: T.type.head, fontSize: "26px", lineHeight: 1.2, fontWeight: 700, color: T.content.primary, overflowWrap: "anywhere" }}>{heading(w)}</h1>
              : <h2 style={{ margin: 0, fontFamily: T.type.head, fontSize: "20px", lineHeight: 1.25, fontWeight: 700, color: T.content.primary, overflowWrap: "anywhere" }}>{heading(w)}</h2>}
            <p style={words()}>{worked.includes(w.school)
              ? `The school's Designated Safeguarding Officer (DSO) suspended it on ${sinceDay(w.since)}. Until it is lifted, the school's pages are closed to you in SCRBRD.`
              : `The school's Designated Safeguarding Officer (DSO) decided it on ${sinceDay(w.since)}. Your own child's side is as it was.`}</p>
            <p style={words()} data-testid="work-stopped-who">Speak to {who[w.school] ? `${who[w.school].join(" or ")}, the DSO` : "the DSO"} at the school.</p>
          </section>
        ))}
        <section style={{ display: "grid", gap: "8px" }} data-testid="work-stopped-kept">
          <h2 style={h2}>What you had done</h2>
          <p style={words()}>{pad
            ? "Your scoring is safe. Every ball that reached the school is with the match, and any that hadn't is kept on this phone. You don't need to do anything with it."
            : "Everything you saved is kept, and so is every ball you scored."}</p>
        </section>
        {left.length > 0 && (
          <section style={{ display: "grid", gap: "8px" }} data-testid="work-stopped-left">
            <h2 style={h2}>What you still have</h2>
            <ul style={{ margin: 0, paddingLeft: "20px", display: "grid", gap: "4px" }}>{left.map((x) => <li key={x} style={words()}>{x}</li>)}</ul>
          </section>
        )}
        <div style={{ display: "grid", gap: "10px" }}>
          {left.length > 0
            ? <button type="button" className="pressBtn" data-testid="work-stopped-on" onClick={onCarryOn} style={pill(true)}>Carry on</button>
            : <button type="button" className="pressBtn" data-testid="work-stopped-again" aria-busy={busy || undefined} onClick={again} style={pill(true)}>{busy ? "Checking…" : "Check again"}</button>}
          <button type="button" className="pressBtn" data-testid="work-stopped-out" onClick={onSignOut} style={pill(false)}>Sign out</button>
          <p role="status" data-testid="work-stopped-said" style={{ ...words(T.content.secondary), fontSize: "14px", minHeight: "22px" }}>{said}</p>
        </div>
      </div>
    </main>
  );
}
