import { Fragment, Suspense, useEffect, useId, useState } from "react";
import { lazyAgain } from "../lib/lazyAgain.jsx";
import { D, textOn } from "../design/tokens.js";
import { ROLES } from "../design/roles.js";
import { SectionHeader } from "../ui/primitives.jsx";
import { api, readShared, signedIn } from "../lib/api.js";
import { useLive } from "../lib/live.js";
import { useNav } from "../lib/features.js";
import { useMedia } from "../ui/useMedia.js";
import { whoIsAsked } from "../lib/secondStep.js";
import { saClock } from "../lib/saTime.js";
import { STATUS_LABEL, UPGRADES } from "../data/roadmap.js";
import { SchoolRequestsPanel } from "./schoolRequests.jsx";
import { supportRefusal } from "./support.jsx";
import {
  FEATURES_NOT_YET, HEALTH_NOT_YET, SCHOOLS_NOT_YET, dlsWords, featuresWords, healthRows, liveSessions,
  platformSections, roadmapWords, schoolsWords, supportWho,
} from "../lib/platformHome.js";
import {
  LOG_EMPTY, changeWords, joinPages, logPath, logRefusedWords, personWords, schoolWords, whatWords, whenWords, whoWords,
} from "../lib/controlLog.js";

// ══════════════════════════════════════════════════════
//  THE PLATFORM'S HOME  (PLATFORM_CONTROLS §7, slice 5)
//
//  One screen for superadmin and platformadmin, the most urgent first: whether
//  the platform is well, the owner's own two switches, who is inside a school on
//  a support session, the schools, the features, and then the platform's
//  standing work (schools asking to be added, the rain rule's table, what is
//  built). What is frozen and what clocks are running lead it the day they hold
//  something; until then they are a line each, last. The pitch deck is under it.
//
//  It decides nothing. Each section is drawn under the destination its panel
//  was drawn for (lib/platformHome.js, through useNav, the menu's own reach),
//  and every read is the server's: /api/health (no session), public_schools(),
//  feature_flags, support_access, school_add_requests, the DLS list and the
//  control log (read as the caller under RLS: §6 decides each row), each
//  refused or narrowed there as it was before this screen existed.
//
//  A section with nothing to say is one grey line, so the first thing that
//  needs a person is near the top of the phone (§7). It renders no child's
//  data: the only names on it are schools' and, on a request, the adult who
//  asked, as the requests panel always drew.
//
//  Floors: 12px text, 44px targets, no motion of its own.
// ══════════════════════════════════════════════════════

// Said when nobody is waiting (the requests panel's own words as a section, SchoolRequestsView). A binding of the
// prop's own name, so the import check reads the attribute as the name it is.
const emptyWords = "Nobody is waiting for a school to be added.";

// The owner's second sign-in step: turning it on, and his own phone's secret.
const StaySwitch = lazyAgain(() => import("./staySwitch.jsx").then((m) => ({ default: m.StaySwitch })));
const SealNumbers = lazyAgain(() => import("./sealnumbers.jsx").then((m) => ({ default: m.SealNumbers })));
const OwnerStep = lazyAgain(() => import("./ownerstep.jsx").then((m) => ({ default: m.OwnerStep })));

// News (docs/design/NEWSFEED.md slice 1), after the first screen: what happened on the platform, under what needs somebody.
const PlatformNews = lazyAgain(() => import("./feed.jsx").then((m) => ({ default: m.PlatformNews })));

const SUB = () => ({ fontFamily: D.body, fontSize: "12px", color: D.textMuted, lineHeight: 1.5 });
const TONE = () => ({ good: textOn(D.emerald), bad: textOn(D.rose), quiet: D.textSecondary });

/** A button that opens another section or screen: a pill, 44px tall, as the home bar draws its own. */
function Go({ children, onClick, testid }) {
  return (
    <button type="button" onClick={onClick} data-testid={testid} className="pressBtn"
      style={{ display: "inline-flex", alignItems: "center", gap: "6px", padding: "6px 16px", minHeight: "44px", boxSizing: "border-box",
        borderRadius: D.pill, border: `1px solid ${D.border}`, background: "transparent", cursor: "pointer",
        fontFamily: D.body, fontSize: "12px", fontWeight: 600, color: D.textPrimary }}>
      {children}
    </button>
  );
}

/** A section's frame: its heading, and what it says. */
function Part({ k, title, children }) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-testid={`platform-part-${k}`}
      style={{ background: D.surf1, border: `1px solid ${D.border}`, borderRadius: D.lg, padding: "14px 16px", minWidth: 0 }}>
      <h3 id={id} style={{ fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary, margin: "0 0 8px" }}>{title}</h3>
      {children}
    </section>
  );
}

/** A section with nothing to show: one grey line (§7), its heading and why. */
function Quiet({ k, title, line }) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-testid={`platform-part-${k}`} data-quiet="true"
      style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "4px 10px", padding: "10px 16px",
        border: `1px solid ${D.border}`, borderRadius: D.lg, background: "transparent", minWidth: 0 }}>
      <h3 id={id} style={{ fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textSecondary, margin: 0 }}>{title}</h3>
      <p data-testid={`platform-quiet-${k}`} style={{ ...SUB(), margin: 0, flex: "1 1 240px" }}>{line}</p>
    </section>
  );
}

/** One read's three states, said in words: asking, refused, answered. */
function useRead(path, { enabled = true, pick = (r) => r } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: enabled });
  useEffect(() => {
    if (!enabled) return undefined;
    let off = false;
    api(path, { timeoutMs: 6000 })
      .then((r) => { if (!off) setState({ data: pick(r), error: null, loading: false }); })
      .catch((e) => { if (!off) setState({ data: null, error: e?.code || "unreachable", loading: false }); });
    return () => { off = true; };
    // `pick` is a reader of the answer, not a reason to ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, enabled]);
  return state;
}

const Asking = ({ what }) => <p role="status" style={{ ...SUB(), margin: 0 }}>Asking the server for {what}…</p>;
const Refused = ({ what, code }) => <p role="alert" style={{ ...SUB(), margin: 0, color: textOn(D.rose) }}>Couldn't read {what} ({code}).</p>;

// ── Health ──
function Health() {
  // /api/health needs no session, so the demo asks it too; no answer is itself the finding.
  const [h, setH] = useState({ data: null, loading: true });
  useEffect(() => {
    let off = false;
    api("/api/health", { timeoutMs: 5000 })
      .then((r) => { if (!off) setH({ data: r, loading: false }); })
      .catch(() => { if (!off) setH({ data: null, loading: false }); });
    return () => { off = true; };
  }, []);
  if (h.loading) return <Asking what="its health"/>;
  const tone = TONE();
  return (
    <>
      <dl data-testid="platform-health" style={{ display: "grid", gridTemplateColumns: "minmax(110px, max-content) 1fr", gap: "6px 14px", margin: 0 }}>
        {healthRows(h.data).map((r) => (
          <div key={r.key} style={{ display: "contents" }}>
            <dt style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted }}>{r.label}</dt>
            <dd data-testid={`platform-health-${r.key}`} data-tone={r.tone} style={{ fontFamily: D.body, fontSize: "12px", color: tone[r.tone], margin: 0, overflowWrap: "anywhere" }}>{r.value}</dd>
          </div>
        ))}
      </dl>
      <p style={{ ...SUB(), margin: "10px 0 0" }}>{HEALTH_NOT_YET}</p>
    </>
  );
}

// ── Support sessions live ──
const roleLabel = (r) => ROLES[r]?.label ?? r;
function SupportLive({ role, onNav }) {
  const [nonce, setNonce] = useState(0);
  const again = () => setNonce((n) => n + 1);
  const read = useLive("support_access", role, nonce);
  const live = liveSessions(read.rows);
  const [said, setSaid] = useState({});
  // Live or not is the server's: asked again every half minute while any is live, as the support panel does.
  useEffect(() => {
    if (!live.length) return undefined;
    const t = setInterval(again, 30000);
    return () => clearInterval(t);
  }, [live.length]);
  const end = async (s) => {
    setSaid((m) => ({ ...m, [s.id]: "" }));
    try {
      const r = await api(`/api/support/access/${s.id}/end`, { method: "POST" });
      if (r?.note === "already_ended") setSaid((m) => ({ ...m, [s.id]: "It had already been ended." }));
      again();
    } catch (e) { setSaid((m) => ({ ...m, [s.id]: supportRefusal(e) })); }
  };
  const begin = <Go onClick={() => onNav("support")} testid="platform-go-support">Begin a session</Go>;
  if (read.loading && !read.rows.length) return <Asking what="the support sessions"/>;
  if (read.error) return <Refused what="the support sessions" code={read.error}/>;
  if (!live.length) {
    return (
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 12px" }}>
        <p data-testid="platform-support-none" style={{ ...SUB(), margin: 0, flex: "1 1 240px" }}>No support session is live.</p>
        {begin}
      </div>
    );
  }
  return (
    <div>
      {live.map((s) => (
        <div key={s.id} data-testid={`platform-support-${s.id}`}
          style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 12px", padding: "8px 0", borderTop: `1px solid ${D.border}` }}>
          <div style={{ flex: "1 1 220px", minWidth: 0 }}>
            <div style={{ fontFamily: D.body, fontSize: "12px", fontWeight: 600, color: D.textPrimary, overflowWrap: "anywhere" }}>{supportWho(s, roleLabel)}</div>
            <div style={SUB()}>Ends at {saClock(s.expiresAt) ?? "a time the server holds"}.</div>
            {said[s.id] && <div role="alert" style={{ ...SUB(), color: textOn(D.rose) }}>{said[s.id]}</div>}
          </div>
          <button type="button" onClick={() => end(s)} data-testid={`platform-support-end-${s.id}`} className="pressBtn"
            style={{ padding: "6px 16px", minHeight: "44px", borderRadius: D.pill, border: `1px solid ${D.rose}`, background: "transparent",
              color: textOn(D.rose), fontFamily: D.head, fontSize: "12px", fontWeight: 700, cursor: "pointer" }}>End</button>
        </div>
      ))}
      <div style={{ marginTop: "8px" }}>{begin}</div>
    </div>
  );
}

// ── Schools ──
function Schools() {
  // The one platform-wide read of schools there is (public_schools(): id and name). Standing, listing, grants and
  // last activity need reads that come with slices 1, 2 and 4.
  const read = useRead("/api/schools", { pick: (r) => r?.rows ?? [] });
  if (read.loading) return <Asking what="the schools"/>;
  if (read.error) return <Refused what="the schools" code={read.error}/>;
  const rows = read.data;
  return (
    <>
      {rows.length > 0 ? (
        <details data-testid="platform-schools">
          <summary style={{ display: "flex", alignItems: "center", minHeight: "44px", cursor: "pointer", fontFamily: D.body, fontSize: "12px", color: D.textPrimary }}>
            <span data-testid="platform-schools-count">{schoolsWords(rows.length)}</span>
            <span style={{ ...SUB(), marginLeft: "8px" }}>Show them</span>
          </summary>
          <ul style={{ listStyle: "none", padding: 0, margin: "4px 0 0", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: "4px 14px" }}>
            {rows.map((s) => <li key={s.id} style={{ fontFamily: D.body, fontSize: "12px", color: D.textSecondary, overflowWrap: "anywhere" }}>{s.name}</li>)}
          </ul>
        </details>
      ) : <p data-testid="platform-schools-count" style={{ ...SUB(), margin: 0 }}>{schoolsWords(0)}</p>}
      <p style={{ ...SUB(), margin: "8px 0 0" }}>{SCHOOLS_NOT_YET}</p>
    </>
  );
}

// ── Features ──
function Features({ reach, onNav }) {
  const read = useRead("/api/read/feature_flags", { enabled: signedIn(), pick: (r) => r?.rows ?? [] });
  const modules = reach.includes("modules") && <Go onClick={() => onNav("modules")} testid="platform-go-modules">Open Modules</Go>;
  if (!signedIn()) return <Line text="Sign in to the live platform to see the switches.">{modules}</Line>;
  if (read.loading) return <Asking what="the switches"/>;
  if (read.error) return <Refused what="the switches" code={read.error}/>;
  const rows = read.data;
  return (
    <>
      <Line text={featuresWords(rows)} testid="platform-features-count">{modules}</Line>
      {rows.length > 0 && (
        <details data-testid="platform-features">
          <summary style={{ display: "flex", alignItems: "center", minHeight: "44px", cursor: "pointer", ...SUB() }}>Show each switch</summary>
          <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {rows.map((f) => (
              <li key={f.key} style={{ padding: "6px 0", borderTop: `1px solid ${D.border}`, fontFamily: D.body, fontSize: "12px", color: D.textSecondary, overflowWrap: "anywhere" }}>
                <span style={{ fontFamily: D.mono, color: D.textPrimary }}>{f.key}</span>
                {" · "}{f.enabled ? "on by default" : "off by default"}
                {f.reason ? <span style={{ color: D.textMuted }}>{" · "}{f.reason}</span> : null}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p style={{ ...SUB(), margin: "8px 0 0" }}>{FEATURES_NOT_YET}</p>
    </>
  );
}

/** One sentence and, beside it, where to go from it. */
function Line({ text, testid, children }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 12px" }}>
      <p data-testid={testid} style={{ fontFamily: D.body, fontSize: "12px", color: D.textPrimary, lineHeight: 1.5, margin: 0, flex: "1 1 240px" }}>{text}</p>
      {children}
    </div>
  );
}

// ── The control log (§6, §7 item 7) ──
/**
 * The newest changes to any switch, a page at a time. Each row: when (the
 * Johannesburg clock), what, which school, before → after, who (a role), and
 * why. The server reads the log as the caller, so the platform sees all of it;
 * this draws what came back and decides nothing. A read that fails says so in
 * this section alone: the rest of the home is drawn as it was.
 */
function ControlLog() {
  const [nonce, setNonce] = useState(0);
  const [log, setLog] = useState({ rows: [], next: null, loading: true, error: null });
  const [more, setMore] = useState({ loading: false, error: null });
  useEffect(() => {
    let off = false;
    setLog((l) => ({ ...l, loading: true, error: null }));
    // Shared with News, which says the same rows in a sentence (lib/api.js readShared): one request for the two.
    readShared(logPath(), { timeoutMs: 6000, fresh: nonce > 0 })
      .then((r) => { if (!off) setLog({ rows: r?.rows ?? [], next: r?.next ?? null, loading: false, error: null }); })
      .catch((e) => { if (!off) setLog({ rows: [], next: null, loading: false, error: e?.code || "unreachable" }); });
    return () => { off = true; };
  }, [nonce]);
  const showMore = async () => {
    if (!log.next || more.loading) return;
    setMore({ loading: true, error: null });
    try {
      const r = await api(logPath(log.next), { timeoutMs: 6000 });
      setLog((l) => ({ ...l, rows: joinPages(l.rows, r?.rows ?? []), next: r?.next ?? null }));
      setMore({ loading: false, error: null });
    } catch (e) { setMore({ loading: false, error: e?.code || "unreachable" }); }
  };
  if (log.loading && !log.rows.length) return <Asking what="the control log"/>;
  if (log.error) {
    return (
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 12px" }}>
        <p role="alert" data-testid="platform-log-refused" style={{ ...SUB(), margin: 0, flex: "1 1 240px", color: textOn(D.rose) }}>{logRefusedWords(log.error)}</p>
        <Pill onClick={() => setNonce((n) => n + 1)} testid="platform-log-retry">Try again</Pill>
      </div>
    );
  }
  if (!log.rows.length) return <p data-testid="platform-log-empty" style={{ ...SUB(), margin: 0 }}>{LOG_EMPTY}</p>;
  return (
    <>
      <ol data-testid="platform-log" style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {log.rows.map((r) => <LogRow key={r.id} r={r}/>)}
      </ol>
      {more.error && <p role="alert" style={{ ...SUB(), margin: "8px 0 0", color: textOn(D.rose) }}>{logRefusedWords(more.error)}</p>}
      {log.next && (
        <div style={{ marginTop: "8px" }}>
          <Pill onClick={showMore} testid="platform-log-more" busy={more.loading}>{more.loading ? "Asking…" : "Show more"}</Pill>
        </div>
      )}
    </>
  );
}

/** One change: what and where, before → after, who and when, and the reason under it. */
function LogRow({ r }) {
  const about = personWords(r.person, roleLabel);
  return (
    <li data-testid={`platform-log-row-${r.id}`} data-kind={r.kind}
      style={{ padding: "8px 0", borderTop: `1px solid ${D.border}`, minWidth: 0 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "2px 10px" }}>
        <span style={{ fontFamily: D.body, fontSize: "12px", fontWeight: 600, color: D.textPrimary, overflowWrap: "anywhere", flex: "1 1 220px" }}>
          {whatWords(r)}
        </span>
        <time dateTime={r.at} style={{ ...SUB(), whiteSpace: "nowrap" }}>{whenWords(r.at)}</time>
      </div>
      <div style={{ ...SUB(), color: D.textSecondary, overflowWrap: "anywhere" }}>
        {schoolWords(r)}{" · "}<span data-testid="platform-log-change" style={{ fontWeight: 600, color: D.textPrimary }}>{changeWords(r)}</span>
        {about ? ` · ${about}` : ""}
      </div>
      <div style={{ ...SUB(), overflowWrap: "anywhere" }}>
        By {whoWords(r.by, roleLabel)}{r.seconded ? ", seconded" : ""}
        {r.reason ? <>{": "}<q style={{ color: D.textSecondary }}>{r.reason}</q></> : ""}
      </div>
    </li>
  );
}

/** A button that stays in its section (try again, show more): a pill, 44px tall. */
function Pill({ children, onClick, testid, busy = false }) {
  return (
    <button type="button" onClick={onClick} data-testid={testid} className="pressBtn" disabled={busy} aria-busy={busy || undefined}
      style={{ display: "inline-flex", alignItems: "center", padding: "6px 16px", minHeight: "44px", boxSizing: "border-box",
        borderRadius: D.pill, border: `1px solid ${D.border}`, background: "transparent", cursor: busy ? "default" : "pointer",
        fontFamily: D.body, fontSize: "12px", fontWeight: 600, color: D.textPrimary }}>
      {children}
    </button>
  );
}

// ── DLS table ──
function Dls({ onNav }) {
  const read = useRead("/api/admin/dls-tables", { enabled: signedIn(), pick: (r) => r?.tables ?? [] });
  const go = <Go onClick={() => onNav("dls")} testid="platform-go-dls">Open the DLS table</Go>;
  if (!signedIn()) return <Line text="Sign in to the live platform to see the DLS tables.">{go}</Line>;
  if (read.loading) return <Asking what="the DLS tables"/>;
  if (read.error) return <><Refused what="the DLS tables" code={read.error}/><div style={{ marginTop: "8px" }}>{go}</div></>;
  return <Line text={dlsWords(read.data)} testid="platform-dls-words">{go}</Line>;
}

/**
 * The platform's home. `onNav` opens a destination (a section of this home, or Modules on the School home).
 * @param {{ role: string, onNav: (page: string) => void }} props
 */
export function PlatformHome({ role, onNav }) {
  const reach = useNav(role);
  const wide = useMedia("(min-width: 1200px)");
  const parts = platformSections(reach);
  if (!parts.length) return null;
  const now = parts.filter((s) => !s.later), later = parts.filter((s) => s.later);
  const news = signedIn() ? <Suspense fallback={null}><PlatformNews role={role} onNav={onNav} parts={now.map((s) => s.key)} wide={wide}/></Suspense> : null;
  const body = (s) => {
    if (s.later) return <Quiet key={s.key} k={s.key} title={s.title} line={s.later}/>;
    switch (s.key) {
      case "health":   return <Part key={s.key} k={s.key} title={s.title}><Health/></Part>;
      case "support":  return signedIn()
        ? <Part key={s.key} k={s.key} title={s.title}><SupportLive role={role} onNav={onNav}/></Part>
        : <Quiet key={s.key} k={s.key} title={s.title} line="Sign in to the live platform to see support sessions."/>;
      case "schools":  return <Part key={s.key} k={s.key} title={s.title}><Schools/></Part>;
      case "features": return <Part key={s.key} k={s.key} title={s.title}><Features reach={reach} onNav={onNav}/></Part>;
      case "log":      return signedIn()
        ? <Part key={s.key} k={s.key} title={s.title}><ControlLog/></Part>
        : <Quiet key={s.key} k={s.key} title={s.title} line="Sign in to the live platform to see the control log."/>;
      case "requests": return <Part key={s.key} k={s.key} title={s.title}><SchoolRequestsPanel emptyWords={emptyWords}/></Part>;
      case "dls":      return <Part key={s.key} k={s.key} title={s.title}><Dls onNav={onNav}/></Part>;
      case "roadmap":  return (
        <Part key={s.key} k={s.key} title={s.title}>
          <Line text={roadmapWords(UPGRADES, STATUS_LABEL)} testid="platform-roadmap-words">
            <Go onClick={() => onNav("roadmap")} testid="platform-go-roadmap">Open what's built</Go>
          </Line>
        </Part>
      );
      default: return null;
    }
  };
  return (
    <div className="os-page" data-testid="platform-home">
      <SectionHeader title="Platform" sub="What SCRBRD holds and no school does, the most urgent first." color={D.indigo}/>
      {/* News is under every section that holds something and over the grey lines (§5.1); on a wide screen it has the
          right third, from the top, and the sections keep the left. */}
      <div style={wide && news ? { display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)", gap: "16px", alignItems: "start" } : undefined}>
        <div style={{ display: "grid", gap: "10px", minWidth: 0 }}>
          {now.map((s) => (s.key === "health"
            // The owner's switches, and his numbers to seal, directly after it: what he comes here to turn on or off.
            ? <Fragment key={s.key}>{body(s)}{signedIn() && whoIsAsked().asked && <Suspense fallback={null}><StaySwitch/><OwnerStep/><SealNumbers/></Suspense>}</Fragment>
            : body(s)))}
          {!wide && news}
          {later.map(body)}
        </div>
        {wide && news}
      </div>
      {reach.includes("pitchdeck") && (
        <div style={{ marginTop: "16px" }} data-testid="platform-deck">
          <Go onClick={() => onNav("pitchdeck")} testid="platform-go-pitchdeck">The pitch deck</Go>
        </div>
      )}
    </div>
  );
}
