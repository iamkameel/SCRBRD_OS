import { createContext, useContext, useEffect, useId, useMemo, useState } from "react";
import { T } from "../design/tokens.js";
import { ROLES } from "../design/roles.js";
import { BentoCard } from "../ui/surfaces.jsx";
import { apiBase, readShared, signedIn } from "../lib/api.js";
import { useNav } from "../lib/features.js";
import { useLive } from "../lib/live.js";
import { signalNow } from "../lib/standing.js";
import { readState } from "../lib/readState.js";
import { logPath } from "../lib/controlLog.js";
import { readStore } from "../lib/newsFeed.js";
import { readerOf } from "../lib/newsFilters.js";
import { profile } from "../lib/session.js";
import { shownAssignments, shownRoles } from "../lib/showAs.js";
import { homeDoorTo } from "../lib/family.js";
import { callName } from "../lib/myWork.js";
import { requestResult } from "../lib/cockpitNav.js";
import { requestCompetition } from "../lib/competitionNav.js";
import { holdJump, requestFix } from "../lib/fixNote.js";
import { open as openNotice } from "../lib/notifications.js";
import { schoolNames } from "../lib/noticeList.js";
import { answersFor, boardItems, changedItems, childRows, comingItems, feedSays, FULL_DAYS, homeLine, honourItems, leagueItems, openItems, pickItems, platformItems, platformQuiet, postItems, resultIds, resultItems, SCREENS, seenStore, staffRows, WEEK_DAYS, wholeFeed } from "../lib/feed.js";
import { useMatchCards } from "../lib/matchCards.js";
import { useNotifications } from "../lib/notifications.js";
import { holdsAsHeld } from "../lib/held.js";
import { onlyOrganises } from "../lib/firstDoors.js";
import { platformSections } from "../lib/platformHome.js";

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
/** The ground staff's screen reads and taps at a bigger floor than the app's (GROUND_STAFF.md: 14px words, 64px to tap). */
export const BigNews = createContext(false);
/** @param {boolean} [big] */
const label = (big) => ({ ...T.role.label, ...(big ? { fontSize: "14px" } : {}), color: T.content.secondary });
/** @param {boolean} big */
const tap = (big) => (big ? 64 : T.floor.target);
const quiet = () => ({ ...T.role.body, fontSize: "14px", color: T.content.secondary, margin: 0, overflowWrap: /** @type {const} */ ("anywhere") });
/** @param {boolean} [big] */
const pill = (big = false) => ({ minHeight: `${tap(big)}px`, minWidth: `${tap(big)}px`, padding: `0 ${T.space.lg}`, borderRadius: T.radius.pill, border: `1px solid ${T.line.strong}`, background: "transparent",
  color: T.content.primary, cursor: "pointer", fontFamily: T.type.head, fontSize: "14px", fontWeight: 700 });
/** About two lines on a phone. Only a post's headline is ever longer, and it is whole on its own page. */
const LONG = 90;
/** Shortened at a word, never cut by its box: a narrow phone, or large text, takes the lines it needs. @param {string} s */
const short = (s) => (s.length > LONG ? `${s.slice(0, LONG).replace(/\s+\S*$/, "")}…` : s);

/** The state of a match in a word; the play on now, and New, in the lime's readable half. @param {{ i: import("../lib/feed.js").Item }} p */
function Over({ i }) {
  const big = useContext(BigNews);
  if (!i.kicker && !i.word && !i.fresh) return null;
  const lit = { color: T.brand.accentText };
  return (
    <span data-testid="feed-over" style={{ ...label(big), display: "flex", flexWrap: "wrap", gap: `0 ${T.space.sm}` }}>
      {i.kicker && <span data-testid="feed-kicker">{i.kicker}</span>}
      {i.word && <span data-testid="feed-word" style={i.word === "Playing now" ? lit : { color: T.content.primary }}>{i.word}</span>}
      {i.fresh && <span data-testid="feed-new" style={lit}>New</span>}
    </span>
  );
}

/** @param {{ i: import("../lib/feed.js").Item, onOpen: (i: import("../lib/feed.js").Item) => void, last: boolean }} p */
function Row({ i, onOpen, last }) {
  const post = i.lane === "P" ? i.from.id : null, big = useContext(BigNews);
  const body = (
    <span style={{ display: "grid", gap: "2px", minWidth: 0 }}>
      <Over i={i}/>
      <span data-testid="feed-text" style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, overflowWrap: "anywhere" }}>{post ? short(i.text) : i.text}</span>
      {i.under && <span data-testid="feed-under" style={{ ...T.role.body, fontSize: "14px", color: T.content.primary }}>{i.under}</span>}
      <span data-testid="feed-by" style={{ ...T.role.body, fontSize: big ? "14px" : "12px", color: T.content.secondary, overflowWrap: "anywhere" }}>{[i.by, i.age].filter(Boolean).join(" · ")}</span>
    </span>
  );
  const box = { display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "center", gap: `0 ${T.space.md}`, width: "100%", minHeight: `${tap(big)}px`, boxSizing: /** @type {const} */ ("border-box"),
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

/** The rows, or the one sentence; under them a read that failed, with Retry. @param {{ said: ReturnType<typeof feedSays>, onOpen: (i: import("../lib/feed.js").Item) => void, onRetry: () => void }} p */
export function FeedList({ said, onOpen, onRetry }) {
  const big = useContext(BigNews);
  if (said.state === "loading") return <Waiting/>;
  return (
    <>
      {said.items.length > 0 && <ul data-testid="feed-list" style={{ listStyle: "none", margin: 0, padding: 0 }}>{said.items.map((i, n) => <Row key={i.key} i={i} onOpen={onOpen} last={n === said.items.length - 1}/>)}</ul>}
      {said.quiet && <p data-testid="feed-quiet" style={quiet()}>{said.quiet}</p>}
      {said.failed && (
        <div data-testid="feed-failed" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: `${T.space.xs} ${T.space.md}`, marginTop: said.items.length ? T.space.sm : 0 }}>
          <p role="alert" style={{ ...quiet(), flex: "1 1 200px" }}>{said.failed}{said.failed.endsWith(".") ? "" : "."}</p>
          <button type="button" className="pressBtn" data-testid="feed-retry" onClick={onRetry} style={pill(big)}>Retry</button>
        </div>
      )}
    </>
  );
}

/**
 * The block itself, titled News, with "All news" where his menu has News.
 * Today draws it as its other cards are drawn; the platform's home as its sections are (`part`).
 * @param {{ said: ReturnType<typeof feedSays>, onOpen: (i: import("../lib/feed.js").Item) => void, onRetry: () => void, onAll?: (() => void) | null, part?: boolean, home?: { words: string, onOpen: () => void } | null, frame?: ((body: any) => any) | null }} p
 *   home: the one line a parent who also works at a school has under it (§2.3); frame: a family's own card (views/family/news.jsx)
 */
export function NewsBlock({ said, onOpen, onRetry, onAll = null, part = false, home = null, frame = null }) {
  const id = useId(), big = useContext(BigNews);
  const body = (
    <>
      <FeedList said={said} onOpen={onOpen} onRetry={onRetry}/>
      {onAll && <button type="button" className="pressBtn" data-testid="day-news-all" onClick={onAll} style={{ ...pill(big), marginTop: T.space.sm }}>All news <span aria-hidden="true">›</span></button>}
      {home && (
        <button type="button" className="os-state" data-testid="day-news-home" onClick={home.onOpen}
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: T.space.md, width: "100%", minHeight: `${tap(big)}px`, boxSizing: "border-box", margin: `${T.space.sm} 0 0`, padding: `${T.space.sm} 0 0`, border: 0, borderTop: `1px solid ${T.line.normal}`,
            background: "transparent", color: T.content.primary, cursor: "pointer", textAlign: "left", ...T.role.body, fontWeight: 600 }}>
          <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{home.words}</span><span aria-hidden="true" style={{ color: T.content.secondary }}>›</span>
        </button>
      )}
    </>
  );
  if (frame) return frame(<div data-testid="day-news" data-feed={said.state} style={{ minWidth: 0 }}>{body}</div>);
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
 * @param {((id: string) => void) | null} [onMatch]  how a family's own screens open a match; the Match Centre without it
 */
export function useFeedReader(role, onNav, onMatch = null) {
  const nav = useNav(role);
  const viewer = profile()?.user?.id || role || "anon";
  const seen = useMemo(() => seenStore(viewer), [viewer]);
  const [seenAt] = useState(() => seen.load());
  const [opened] = useState(() => readStore(viewer).load());
  // A coach who is also a parent: here he is the coach. His child's side and school are his on Home (§2.3).
  const as = signedIn() ? shownAssignments() : [], works = as.filter((/** @type {any} */ a) => a.role !== "guardian"), who = works.length ? works : as;
  const reader = readerOf(who);
  const names = new Map([...schoolNames()].filter(([id]) => who.some((/** @type {any} */ a) => a.school == null || a.school === id)));
  const ctx = { now: Date.now(), nav, reader, names, seenAt, opened };
  const onOpen = (/** @type {import("../lib/feed.js").Item} */ i) => {
    const d = i.door;
    if (!d) return;
    seen.mark(Date.now());
    if (d.notice) void openNotice(role, d.notice);
    if (d.part) { jumpTo(`platform-part-${d.part}`); return; }
    if (d.post) { onNav("news", null, `#read-${d.post}`); return; }
    if (d.match && onMatch) { onMatch(d.match); return; }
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

/**
 * The public page's own answer for today, asked as the public page asks it: with no sign-in on it. The pages switched
 * off (404) is an answer of none. An app served from another address than they are is never answered, so it does not
 * ask; a server that answers with a fault has failed.
 * @param {boolean} on  @param {number} nonce
 */
export function useOpenFixtures(on, nonce) {
  const asks = on && new URL(apiBase() || "/", window.location.href).origin === window.location.origin;
  const [s, setS] = useState(/** @type {{ rows: any[], loading: boolean, error: string | null, status: number | null }} */ ({ rows: [], loading: asks, error: null, status: null }));
  useEffect(() => {
    if (!asks) return undefined;
    let off = false;
    const say = (/** @type {any[]} */ rows, /** @type {number | null} */ status = null) => { if (!off) setS({ rows, loading: false, error: status == null ? null : status ? "error" : "unreachable", status: status || null }); };
    fetch(`${apiBase()}/api/public/live`, { credentials: "omit", headers: { accept: "application/json" }, signal: AbortSignal.timeout(6000) })
      .then(async (r) => say(r.ok ? (await r.json())?.fixtures ?? [] : [], r.ok || r.status === 404 ? null : r.status), () => say([], 0));
    return () => { off = true; };
  }, [asks, nonce]);
  return s;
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
  const items = [...platformItems(held, ctx, FULL_DAYS, roleLabel), ...postItems(posts.rows, [], { ...ctx, kickers: true }, FULL_DAYS), ...openItems(open.rows, ctx)];
  const reads = [
    ...(logs ? [{ what: "the control log", state: readState(log, { what: "the control log" }).state }] : []),
    ...(asks && schools ? [{ what: "the schools that joined", state: readState(requests, { what: "the school requests" }).state }] : []),
    ...(nav.includes("news") ? [{ what: "the posts", state: readState(posts, { what: "the news" }).state }] : []),
    { what: "the public page", state: readState(open, { what: "the public page" }).state },
  ];
  const said = feedSays({ items: pickItems("platform", items, wide ? 6 : 3), reads, quiet: platformQuiet(held, ctx.now), offline: signalNow().lost });
  return <NewsBlock said={said} onOpen={onOpen} onRetry={() => setNonce((n) => n + 1)} part
    onAll={nav.includes("news") ? () => { seen.mark(Date.now()); onNav("news"); } : null}/>;
}

/**
 * @typedef {{ rows: any[], loading: boolean, error?: string | null, status?: number | null }} Read
 * @typedef {object} Held  what the screen round the feed has already read, and hands in: none of it is asked for again
 * @property {any[]} matches  @property {Read} matchesRead
 * @property {any[]} training @property {Read | null} trainingRead  null where his screen shows no training
 * @property {any[]} notices  @property {Read} noticesRead
 * @property {{ match: string, at: string } | null} [bus]
 * @property {{ match: string, words: string } | null} [how]  how her child gets there, in words, from the reads her Home made
 * @property {string[]} [others]     her other children, whose news is in their own blocks
 * @property {Set<string>} [drawn]   matches a family's Home says by themselves: their words are not asked for again
 */
/**
 * Every item of his lanes, from what the screen holds and the few reads it does not: the results' words
 * (lib/matchCards.js, the screen's own), the next match's answers where he reads answers, the posts, and the table
 * or the boards where his menu has their page. Each is asked only for a lane this screen draws.
 * @param {{ role: string, screen: keyof typeof SCREENS, full?: boolean, without?: import("../lib/feed.js").Lane[], nonce: number, ctx: import("../lib/feed.js").Ctx & { opened?: Set<string> }, held: Held }} p
 */
export function useLanes({ role, screen, full = false, without = [], nonce, ctx, held: sent }) {
  // One child's block has his share of the rows; a coach's own has what is not only his child's school's. Nobody's is added to.
  const mineOnly = (/** @type {{ matches: any[], training: any[], notices: any[], posts?: any[] }} */ r) => (ctx.child ? childRows(ctx.child, sent.others ?? [], r) : staffRows(shownAssignments(), r));
  const held = { ...sent, ...mineOnly({ matches: sent.matches, training: sent.training, notices: sent.notices }) };
  // A first screen says the week's results and his last; the full feed has sixty days of them, and asks for their words.
  const days = full ? FULL_DAYS : WEEK_DAYS;
  const roles = shownRoles(), mayRead = (/** @type {string} */ c) => holdsAsHeld(role, c, roles);
  const has = (/** @type {import("../lib/feed.js").Lane} */ l) => SCREENS[screen].order.includes(l) && !without.includes(l);
  const plays = mayRead("fixture.read") && (has("R") || has("U")), posted = has("P") && ctx.nav.includes("news");
  const league = has("L") && ctx.nav.includes("competitions"), boards = has("S") && ctx.nav.includes("sponsors");
  const organiser = onlyOrganises(roles);
  const ids = plays && has("R") ? resultIds(held.matches, ctx, days).filter((id) => !held.drawn?.has(id)) : [];
  const cards = useMatchCards(ids, { nonce });
  const mine = plays && has("U") && has("R") && !ctx.child && mayRead("availability.read") ? answersFor(held.matches, ctx) : null;
  const answers = useLive(mine ? "availability" : null, role, nonce, mine ? { matchId: mine.id } : null);
  const posts = useLive(posted ? "news" : null, role, nonce), hisPosts = posted ? mineOnly({ matches: sent.matches, training: [], notices: [], posts: posts.rows }).posts ?? [] : [];
  const ladder = useLive(league ? "league" : null, role, nonce), competitions = useLive(league ? "competitions" : null, role, nonce);
  const deals = useLive(boards ? "sponsorships" : null, role, nonce);
  const open = useOpenFixtures(has("O"), nonce);

  const at = (/** @type {string} */ what, /** @type {Read} */ r) => ({ what, state: readState(/** @type {any} */ (r), { what }).state });
  const said = ids.filter((id) => cards[id] === null).length;
  const reads = [
    ...(plays && !has("R") ? [at("the matches", held.matchesRead)] : plays ? [at("the results", held.matchesRead), { what: "the results", state: ids.some((id) => cards[id] === undefined) ? "loading" : said ? "failed" : "ok" }] : []),
    ...(plays && has("U") && held.trainingRead ? [at("the training sessions", held.trainingRead)] : []),
    ...(mine ? [at("the answers so far", answers)] : []),
    ...(has("C") || has("H") ? [at("what changed", held.noticesRead)] : []),
    ...(posted ? [at("the posts", posts)] : []),
    ...(league ? [at("the table", ladder), at("the table", competitions)] : []),
    ...(boards ? [at("the boards", deals)] : []),
    ...(has("O") ? [at("the public page", open)] : []),
  ];
  const ok = (/** @type {Read} */ r) => ["ok", "empty", "stale"].includes(readState(/** @type {any} */ (r), { what: "" }).state);
  const items = [
    ...(boards && ok(deals) ? boardItems(deals.rows, ctx) : []),
    ...(plays ? resultItems(held.matches.filter((m) => cards[m.id] !== null), cards, ctx, days) : []),
    ...(plays ? comingItems({ matches: held.matches, training: held.trainingRead ? held.training : [], cards, answers: mine && ok(answers) ? { match: mine.id, rows: answers.rows } : null, bus: held.bus ?? null, how: held.how ?? null }, ctx, days) : []),
    ...changedItems(held.notices, held.matches, ctx, days),
    ...honourItems(held.notices, ctx, FULL_DAYS),
    // A league's organiser is told what was posted to the league, and no school's own (§2.2).
    ...postItems(organiser ? hisPosts.filter((n) => n.scope === "competition") : hisPosts, held.notices, { ...ctx, kickers: screen === "fan" }, FULL_DAYS),
    ...(league ? leagueItems({ ladder: ladder.rows, competitions: competitions.rows, matches: held.matches, organiser }, ctx) : []),
    ...openItems(open.rows, ctx),
  ];
  return { items, reads };
}

/** Whose news is on Home, where the person at work here is a parent too (§2.3): the words, and the way there; else null. @param {string} role @param {string[]} nav @param {number} nonce */
export function useHomeLine(role, nav, nonce) {
  const kids = useLive(nav.includes("children") && shownRoles().includes("guardian") ? "my_children" : null, role, nonce);
  const line = homeLine(kids.rows, callName);
  return line && { words: line.words, open: (/** @type {(page: string) => void} */ onNav) => { homeDoorTo(line.child); onNav("children"); } };
}

/**
 * Today's News, READ and not drawn (slice 2): it says what the block holds to
 * Today, which draws it in the place the day leaves (views/DashboardView.jsx).
 * So the block may stand under the day's work while that is being read, and
 * lead once it is found to hold nothing, without anything being asked twice.
 * @param {{ role: string, onNav: (page: string, section?: string | null, to?: string | null) => void, screen: keyof typeof SCREENS, wide: boolean, drawn: Set<string>, without: import("../lib/feed.js").Lane[], nonce: number, held: Held,
 *   onSaid: (v: { said: ReturnType<typeof feedSays>, onOpen: (i: import("../lib/feed.js").Item) => void, onAll: (() => void) | null, home: { words: string, onOpen: () => void } | null }) => void }} p
 */
export function DayNewsRead({ role, onNav, screen, wide, drawn, without, nonce, held, onSaid }) {
  const { ctx, nav, onOpen, seen } = useFeedReader(role, onNav);
  const { items, reads } = useLanes({ role, screen, without, nonce, ctx, held });
  const said = feedSays({ items: pickItems(screen, items, wide ? 6 : 3, { drawn, without }), reads, offline: signalNow().lost });
  const all = nav.includes("news");
  const home = useHomeLine(role, nav, nonce);
  const key = JSON.stringify([said, all, home]);
  useEffect(() => { onSaid({ said, onOpen, onAll: all ? () => { seen.mark(Date.now()); onNav("news"); } : null, home: home && { words: home.words, onOpen: () => home.open(onNav) } }); }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** How many of SCRBRD's own items the News section shows before "Show more". */
const FEW = 3;
/**
 * SCRBRD's half of the News section (slice 2): sixty days of what happened and what is coming, beside the posts, which
 * keep their own list. A platform's person has the platform's lines. Nothing to say draws nothing: the posts are the page.
 * @param {{ role: string, onNav: (page: string, section?: string | null, to?: string | null) => void, wide: boolean }} p
 */
export function ScrbrdNews({ role, onNav, wide }) {
  const [nonce, setNonce] = useState(0);
  const { ctx, nav, onOpen, seen } = useFeedReader(role, onNav);
  const roles = shownRoles(), organiser = onlyOrganises(roles);
  const matches = useLive("matches", role, nonce), training = useLive(organiser ? null : "training", role, nonce);
  const { list } = useNotifications(role, nonce);
  const parts = platformSections(nav).filter((p) => !p.later).map((p) => p.key);
  const logs = parts.includes("log"), asks = parts.includes("requests") && parts.includes("schools");
  const log = useShared(logs ? logPath() : null, nonce, (b) => b?.rows), requests = useLive(asks ? "school_add_requests" : null, "platformadmin", nonce);
  const held = { matches: organiser ? matches.rows.filter((m) => m.competitionId) : matches.rows, matchesRead: matches, training: training.rows, trainingRead: organiser ? null : training, notices: list.rows, noticesRead: list };
  const screen = organiser ? "league" : "staff";
  const lanes = useLanes({ role, screen, full: true, without: ["P"], nonce, ctx, held });
  const items = [...wholeFeed("platform", platformItems({ log: logs ? log.rows : null, requests: asks ? requests.rows : null }, ctx, FULL_DAYS, roleLabel)), ...wholeFeed(screen, lanes.items)];
  const said = feedSays({ items, reads: [...lanes.reads, ...(logs ? [{ what: "the control log", state: readState(log, { what: "the control log" }).state }] : []),
    ...(asks ? [{ what: "the schools that joined", state: readState(requests, { what: "the school requests" }).state }] : [])], offline: signalNow().lost });
  return <WholeFeed said={said} onOpen={onOpen} onRetry={() => setNonce((n) => n + 1)} seen={seen} wide={wide} matches={nav.includes("matches")}/>;
}

/**
 * Sixty days of it in a card: the few, "Show more", and where the older matches are. Nothing to say draws nothing.
 * @param {{ said: ReturnType<typeof feedSays>, onOpen: (i: import("../lib/feed.js").Item) => void, onRetry: () => void, seen: ReturnType<typeof seenStore>, wide: boolean, matches: boolean, title?: string, child?: string | null }} p
 */
export function WholeFeed({ said, onOpen, onRetry, seen, wide, matches, title = "From SCRBRD", child = null }) {
  const [all, setAll] = useState(false);
  // The full feed is open: what is New is New this once.
  useEffect(() => { if (said.state === "ready") seen.mark(Date.now()); }, [said.state, seen]);
  if (said.state === "ready" && !said.items.length && !said.failed) return null;
  const few = wide ? FEW * 2 : FEW, more = said.items.length - few;
  return (
    <section aria-label={title} data-testid={child ? "news-child" : "news-scrbrd"} data-child={child ?? undefined} data-feed={said.state}
      style={{ background: T.surface.raised, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.lg, padding: "14px 16px", minWidth: 0, boxSizing: "border-box" }}>
      <h3 style={{ fontFamily: T.type.head, fontSize: "14px", fontWeight: 700, color: T.content.primary, margin: 0, overflowWrap: "anywhere" }}>{title}</h3>
      <FeedList said={all ? said : { ...said, items: said.items.slice(0, few) }} onOpen={onOpen} onRetry={onRetry}/>
      {more > 0 && !all && <button type="button" className="pressBtn" data-testid="news-scrbrd-more" onClick={() => setAll(true)} style={{ ...pill(), marginTop: T.space.sm }}>Show {more} more</button>}
      {all && <p data-testid="news-scrbrd-end" style={{ ...quiet(), marginTop: T.space.sm }}>That is the last sixty days.{matches ? " Older matches are on Matches." : ""}</p>}
    </section>
  );
}
