import { useEffect, useId, useMemo, useState } from "react";
import { T } from "../design/tokens.js";
import { ROLES } from "../design/roles.js";
import { BentoCard } from "../ui/surfaces.jsx";
import { readShared, signedIn } from "../lib/api.js";
import { useNav } from "../lib/features.js";
import { useLive } from "../lib/live.js";
import { signalNow } from "../lib/standing.js";
import { readState } from "../lib/readState.js";
import { logPath } from "../lib/controlLog.js";
import { readStore } from "../lib/newsFeed.js";
import { readerOf } from "../lib/newsFilters.js";
import { profile } from "../lib/session.js";
import { shownAssignments } from "../lib/showAs.js";
import { requestResult } from "../lib/cockpitNav.js";
import { requestCompetition } from "../lib/competitionNav.js";
import { holdJump, requestFix } from "../lib/fixNote.js";
import { open as openNotice } from "../lib/notifications.js";
import { schoolNames } from "../lib/noticeList.js";
import { FULL_DAYS, inTheOpen, pick, platform, platformQuiet, posted, saidOf, seenStore } from "../lib/feed.js";

/**
 * NEWS ON A FIRST SCREEN (docs/design/NEWSFEED.md; lib/feed.js arranges it).
 *
 * The block every first screen shares, and the platform's: what happened and
 * what is coming, each in a sentence, each a door to the one place it belongs.
 * It loads after the first screen (a chunk of its own), makes only reads the
 * screen's own reader already makes, polls nothing, and keeps one thing on the
 * device: when this person last opened the feed.
 *
 * Nothing in it moves: no item slides, fades or pulses, and while it reads it
 * is three grey rows, so nothing under it jumps.
 */
const label = () => ({ ...T.role.label, color: T.content.secondary });
const quiet = () => ({ ...T.role.body, fontSize: "14px", color: T.content.secondary, margin: 0, overflowWrap: /** @type {const} */ ("anywhere") });
const pill = () => ({ minHeight: `${T.floor.target}px`, padding: `0 ${T.space.lg}`, borderRadius: T.radius.pill, border: `1px solid ${T.line.strong}`, background: "transparent",
  color: T.content.primary, cursor: "pointer", fontFamily: T.type.head, fontSize: "14px", fontWeight: 700 });
/** Two lines and no more: a long post's headline is whole on its own page. */
const two = /** @type {const} */ ({ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" });

/** The state of a match in a word; the play on now, and New, in the lime's readable half. @param {{ i: import("../lib/feed.js").Item }} p */
function Over({ i }) {
  if (!i.kicker && !i.word && !i.fresh) return null;
  const lit = { color: T.brand.accentText };
  return (
    <span data-testid="feed-over" style={{ ...label(), display: "flex", flexWrap: "wrap", gap: `0 ${T.space.sm}` }}>
      {i.kicker && <span data-testid="feed-kicker">{i.kicker}</span>}
      {i.word && <span data-testid="feed-word" style={i.word === "Playing now" ? lit : { color: T.content.primary }}>{i.word}</span>}
      {i.fresh && <span data-testid="feed-new" style={lit}>New</span>}
    </span>
  );
}

/** @param {{ i: import("../lib/feed.js").Item, onOpen: (i: import("../lib/feed.js").Item) => void, last: boolean }} p */
function Row({ i, onOpen, last }) {
  const post = i.lane === "P" ? i.from.id : null;
  const body = (
    <span style={{ display: "grid", gap: "2px", minWidth: 0 }}>
      <Over i={i}/>
      <span data-testid="feed-text" style={{ ...T.role.body, ...two, fontWeight: 600, color: T.content.primary, overflowWrap: "anywhere" }}>{i.text}</span>
      {i.under && <span data-testid="feed-under" style={{ ...T.role.body, fontSize: "14px", color: T.content.primary }}>{i.under}</span>}
      <span data-testid="feed-by" style={{ ...T.role.body, fontSize: "12px", color: T.content.secondary, overflowWrap: "anywhere" }}>{[i.by, i.age].filter(Boolean).join(" · ")}</span>
    </span>
  );
  const box = { display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "center", gap: `0 ${T.space.md}`, width: "100%", minHeight: `${T.floor.target}px`, boxSizing: /** @type {const} */ ("border-box"),
    padding: `${T.space.sm} 0`, margin: 0, textAlign: /** @type {const} */ ("left"), background: "transparent", color: "inherit", font: "inherit", border: 0, borderBottom: last ? 0 : `1px solid ${T.line.normal}` };
  return (
    // The spectator's headlines keep the ids his Today had before the feed (FanNews).
    <li data-testid={post ? `news-headline-${post}` : "feed-item"} data-feed-lane={i.lane} data-feed-key={i.key} data-match-id={i.match ?? undefined} style={{ listStyle: "none" }}>
      {i.door
        ? <button type="button" className="os-state" data-testid={post ? `news-headline-open-${post}` : `feed-open-${i.key}`} aria-label={post ? `Read: ${i.text}` : undefined} onClick={() => onOpen(i)} style={{ ...box, cursor: "pointer" }}>
            {body}<span aria-hidden="true" style={{ ...T.role.body, color: T.content.secondary }}>›</span>
          </button>
        : <div style={box}>{body}</div>}
    </li>
  );
}

/** Three grey rows, as tall as three short items, while the reads are out. */
const Waiting = () => (
  <div role="status" aria-label="Reading the news" data-testid="feed-waiting">
    {[0, 1, 2].map((n) => (
      <div key={n} aria-hidden="true" style={{ height: "76px", boxSizing: "border-box", padding: `${T.space.md} 0`, borderBottom: n < 2 ? `1px solid ${T.line.normal}` : 0, display: "grid", gap: T.space.sm, alignContent: "center" }}>
        <span style={{ height: "14px", width: n === 1 ? "72%" : "88%", borderRadius: T.radius.sm, background: T.surface.interactive }}/>
        <span style={{ height: "10px", width: "46%", borderRadius: T.radius.sm, background: T.surface.interactive }}/>
      </div>
    ))}
  </div>
);

/** The rows, or the one sentence; under them a read that failed, with Retry. @param {{ said: ReturnType<typeof saidOf>, onOpen: (i: import("../lib/feed.js").Item) => void, onRetry: () => void }} p */
export function FeedList({ said, onOpen, onRetry }) {
  if (said.state === "loading") return <Waiting/>;
  return (
    <>
      {said.items.length > 0 && <ul data-testid="feed-list" style={{ listStyle: "none", margin: 0, padding: 0 }}>{said.items.map((i, n) => <Row key={i.key} i={i} onOpen={onOpen} last={n === said.items.length - 1}/>)}</ul>}
      {said.quiet && <p data-testid="feed-quiet" style={quiet()}>{said.quiet}</p>}
      {said.failed && (
        <div data-testid="feed-failed" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: `${T.space.xs} ${T.space.md}`, marginTop: said.items.length ? T.space.sm : 0 }}>
          <p role="alert" style={{ ...quiet(), flex: "1 1 200px" }}>{said.failed}{said.failed.endsWith(".") ? "" : "."}</p>
          <button type="button" className="pressBtn" data-testid="feed-retry" onClick={onRetry} style={pill()}>Retry</button>
        </div>
      )}
    </>
  );
}

/**
 * The block itself, titled News, with "All news" where his menu has News.
 * Today draws it as its other cards are drawn; the platform's home as its sections are (`part`).
 * @param {{ said: ReturnType<typeof saidOf>, onOpen: (i: import("../lib/feed.js").Item) => void, onRetry: () => void, onAll?: (() => void) | null, part?: boolean, after?: import("react").ReactNode }} p
 */
export function NewsBlock({ said, onOpen, onRetry, onAll = null, part = false, after = null }) {
  const id = useId();
  const body = (
    <>
      <FeedList said={said} onOpen={onOpen} onRetry={onRetry}/>
      {after}
      {onAll && <button type="button" className="pressBtn" data-testid="day-news-all" onClick={onAll} style={{ ...pill(), marginTop: T.space.sm }}>All news <span aria-hidden="true">›</span></button>}
    </>
  );
  if (!part) return <BentoCard level="a" title="News" data-testid="day-news" data-feed={said.state}>{body}</BentoCard>;
  return (
    <section aria-labelledby={id} data-testid="day-news" data-feed={said.state}
      style={{ background: T.surface.raised, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.lg, padding: "14px 16px", minWidth: 0, boxSizing: "border-box" }}>
      <h3 id={id} style={{ fontFamily: T.type.head, fontSize: "14px", fontWeight: 700, color: T.content.primary, margin: 0 }}>News</h3>
      {body}
    </section>
  );
}

/** To a panel on the page he is on: shown, and focus with it. @param {string} testid */
function jumpTo(testid) {
  const el = /** @type {HTMLElement | null} */ (document.querySelector(`[data-testid="${testid}"]`));
  if (!el) return;
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
  el.focus({ preventScroll: true });
  holdJump(el, !!still);
}

/**
 * Who is reading, for the arranger, and what an open does: the item's own home
 * through the door the app already has to it. A notice opened here is read in
 * Notices too (one state, NOTIFICATIONS.md D17); anything opened is the feed
 * opened, for "New".
 * @param {string} role  @param {(page: string, section?: string | null, to?: string | null) => void} onNav
 */
export function useFeedReader(role, onNav) {
  const nav = useNav(role);
  const viewer = profile()?.user?.id || role || "anon";
  const seen = useMemo(() => seenStore(viewer), [viewer]);
  const [seenAt] = useState(() => seen.load());
  const [opened] = useState(() => readStore(viewer).load());
  const reader = readerOf(signedIn() ? shownAssignments() : []);
  const ctx = { now: Date.now(), nav, reader, names: schoolNames(), seenAt, opened };
  const onOpen = (/** @type {import("../lib/feed.js").Item} */ i) => {
    const d = i.door;
    if (!d) return;
    seen.mark(Date.now());
    if (d.notice) void openNotice(role, d.notice);
    if (d.part) { jumpTo(`platform-part-${d.part}`); return; }
    if (d.post) { onNav("news", null, `#read-${d.post}`); return; }
    if (d.match) requestResult(d.match);
    if (d.competition) requestCompetition(d.competition);
    if (d.session) requestFix({ page: "training", find: [`[data-testid="training-session-${d.session}"]`] });
    onNav(d.to);
  };
  return { ctx, nav, onOpen, seen };
}

/** One GET shared with the screen that already makes it: its rows, and what it said. @param {string | null} path @param {number} nonce @param {(b: any) => any[]} rowsOf */
export function useShared(path, nonce, rowsOf) {
  const [s, setS] = useState(/** @type {{ rows: any[], loading: boolean, error: string | null, status: number | null }} */ ({ rows: [], loading: !!path, error: null, status: null }));
  useEffect(() => {
    if (!path) return undefined;
    let off = false;
    setS((was) => ({ ...was, loading: true }));
    readShared(path, { timeoutMs: 6000, fresh: nonce > 0 })
      .then((b) => { if (!off) setS({ rows: rowsOf(b) ?? [], loading: false, error: null, status: null }); },
        (e) => { if (!off) setS({ rows: [], loading: false, error: e?.code || "unreachable", status: e?.status ?? null }); });
    return () => { off = true; };
    // `rowsOf` is a reader of the answer, not a reason to ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, nonce]);
  return s;
}

/** The public page's own answer for today. Its pages switched off is an answer of none, not a failure. */
export function useOpenFixtures(/** @type {boolean} */ on, /** @type {number} */ nonce) {
  const r = useShared(on ? "/api/public/live" : null, nonce, (b) => b?.fixtures ?? []);
  return r.status === 404 ? { ...r, error: null, status: null } : r;
}

const roleLabel = (/** @type {string} */ r) => /** @type {Record<string, any>} */ (ROLES)[r]?.label ?? r;
/**
 * The platform's News (slice 1): a school that joined, what somebody switched,
 * what was posted and what the public page shows. Each line is under the panel
 * its read belongs to: one who does not reach the panel has no line from it.
 * @param {{ role: string, onNav: (page: string, section?: string | null, to?: string | null) => void, parts: string[], wide: boolean }} p
 */
export function PlatformNews({ role, onNav, parts, wide }) {
  const [nonce, setNonce] = useState(0);
  const { ctx, nav, onOpen, seen } = useFeedReader(role, onNav);
  const logs = parts.includes("log"), asks = parts.includes("requests"), schools = parts.includes("schools");
  const log = useShared(logs ? logPath() : null, nonce, (b) => b?.rows);
  const requests = useLive(asks && schools ? "school_add_requests" : null, "platformadmin", nonce);
  const posts = useLive(nav.includes("news") ? "news" : null, role, nonce);
  const open = useOpenFixtures(true, nonce);
  const held = { log: logs ? log.rows : null, requests: asks && schools ? requests.rows : null };
  const items = [...platform(held, ctx, FULL_DAYS, roleLabel), ...posted(posts.rows, [], { ...ctx, kickers: true }, FULL_DAYS), ...inTheOpen(open.rows, ctx)];
  const reads = [
    ...(logs ? [{ what: "the control log", state: readState(log, { what: "the control log" }).state }] : []),
    ...(asks && schools ? [{ what: "the schools that joined", state: readState(requests, { what: "the school requests" }).state }] : []),
    ...(nav.includes("news") ? [{ what: "the posts", state: readState(posts, { what: "the news" }).state }] : []),
    { what: "the public page", state: readState(open, { what: "the public page" }).state },
  ];
  const said = saidOf({ items: pick("platform", items, wide ? 6 : 3), reads, quiet: platformQuiet(held, ctx.now), offline: signalNow().lost });
  return <NewsBlock said={said} onOpen={onOpen} onRetry={() => setNonce((n) => n + 1)} part
    onAll={nav.includes("news") ? () => { seen.mark(Date.now()); onNav("news"); } : null}/>;
}
