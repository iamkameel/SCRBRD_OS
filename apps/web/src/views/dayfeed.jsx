/**
 * NEWS UNDER A DAY SCREEN, AND ON THE DOOR (docs/design/NEWSFEED.md, slice 4; lib/feed.js arranges it).
 *
 * The scorer's Today, the driver's trips and the ground staff's grounds each keep their day's work first and have the
 * same block last. Each is handed the rows its screen has already read, and asks only for the notices and posts, the
 * results' words (a scorer), and the forecast for the matches on his fields (ground staff). Nothing is polled.
 *
 * And a person with no school: the public page's matches of today, at team level, under his requests. Nothing there is
 * read as him, so nothing there is more than anybody is told.
 */
import { useState } from "react";
import { T } from "../design/tokens.js";
import { feedSays, groundItems, lastPost, NOTHING_NEW, NOTHING_OPEN, openItems, pickItems, sinceLast, tripItems } from "../lib/feed.js";
import { onGround } from "../lib/groundsDay.js";
import { useLive } from "../lib/live.js";
import { useNotifications } from "../lib/notifications.js";
import { readState } from "../lib/readState.js";
import { signalNow } from "../lib/standing.js";
import { BigNews, FeedList, NewsBlock, useFeedReader, useHomeLine, useLanes, useOpenFixtures } from "./feed.jsx";

/** @typedef {(page: string, section?: string | null, to?: string | null) => void} Nav */
/** @typedef {import("./feed.jsx").Read} Read */
const WEEK = 7 * 864e5;

/** The block, and what every day screen does the same. @param {{ role: string, onNav: Nav, screen: "scorer" | "driver" | "grounds", items: import("../lib/feed.js").Item[], reads: { what: string, state: string }[], reader: ReturnType<typeof useFeedReader>, nonce: number, onRetry: () => void, drawn?: Set<string>, quiet?: string, part?: boolean }} p */
function DayBlock({ role, onNav, screen, items, reads, reader, nonce, onRetry, drawn, quiet = NOTHING_NEW, part = true }) {
  const { nav, onOpen, seen } = reader;
  const home = useHomeLine(role, nav, nonce);
  const said = feedSays({ items: pickItems(screen, items, 3, { drawn }), reads, quiet, offline: signalNow().lost });
  return <NewsBlock said={said} onOpen={onOpen} onRetry={onRetry} part={part} home={home && { words: home.words, onOpen: () => home.open(onNav) }}
    onAll={nav.includes("news") ? () => { seen.mark(Date.now()); onNav("news"); } : null}/>;
}

/**
 * The scorer's: what the school has confirmed of the matches he may read, what changed, and the posts.
 * @param {{ role: string, onNav: Nav, matches: any[], matchesRead: Read, drawn: Set<string> }} p  drawn: the matches his Today shows by themselves
 */
export function ScorerNews({ role, onNav, matches, matchesRead, drawn }) {
  const [nonce, setNonce] = useState(0);
  const reader = useFeedReader(role, onNav), ctx = { ...reader.ctx, confirms: true };
  const { list } = useNotifications(role, nonce);
  const { items, reads } = useLanes({ role, screen: "scorer", nonce, ctx, held: { matches, matchesRead, training: [], trainingRead: null, notices: list.rows, noticesRead: list, drawn } });
  const since = sinceLast(items, ctx.now);
  return <DayBlock role={role} onNav={onNav} screen="scorer" items={since.items} quiet={since.quiet} reads={reads} reader={reader} nonce={nonce} onRetry={() => setNonce((n) => n + 1)} drawn={drawn} part={false}/>;
}

/** The driver's: his week where it is more than one trip, and the school's last post. @param {{ role: string, onNav: Nav, trips: any[], tripsRead: Read }} p  trips: his own, called off left out */
export function DriverNews({ role, onNav, trips, tripsRead }) {
  const [nonce, setNonce] = useState(0);
  const reader = useFeedReader(role, onNav);
  const { list } = useNotifications(role, nonce);
  const { items, reads } = useLanes({ role, screen: "driver", nonce, ctx: reader.ctx, held: { matches: [], matchesRead: tripsRead, training: [], trainingRead: null, notices: list.rows, noticesRead: list } });
  return <DayBlock role={role} onNav={onNav} screen="driver" items={[...tripItems(trips, reader.ctx), ...lastPost(items)]} reader={reader} nonce={nonce} onRetry={() => setNonce((n) => n + 1)}
    reads={[{ what: "your trips", state: readState(tripsRead, { what: "your trips" }).state }, ...reads]}/>;
}

/**
 * The ground staff's: the week on the fields they keep and the rain, a ground that has been closed since before today,
 * what changed about those matches, the next one there, and the school's last post.
 * @param {{ role: string, onNav: Nav, matches: any[], matchesRead: Read, grounds: any[], closures: Record<string, any[]>, closuresReady: boolean, drawn: Set<string> }} p
 *   grounds: the ones he keeps; closures: as his screen read them, by ground; drawn: the matches his day shows
 */
export function GroundsNews({ role, onNav, matches, matchesRead, grounds, closures, closuresReady, drawn }) {
  const [nonce, setNonce] = useState(0);
  const reader = useFeedReader(role, onNav), { ctx } = reader;
  const { list } = useNotifications(role, nonce);
  const here = matches.filter((m) => grounds.some((g) => onGround(g, m))), ids = new Set(here.map((m) => m.id));
  const notices = list.rows.filter((/** @type {any} */ n) => n.type !== "fixture" || (n.subjectKind === "match" && ids.has(n.subjectId)));
  const { items, reads } = useLanes({ role, screen: "grounds", nonce, ctx, held: { matches: here, matchesRead, training: [], trainingRead: null, notices, noticesRead: list } });
  const soon = here.some((m) => m.status === "upcoming" && Date.parse(m.startsAt) > ctx.now && Date.parse(m.startsAt) - ctx.now < WEEK);
  const weather = useLive(soon ? "weather" : null, role, nonce);
  const unread = closuresReady && grounds.some((g) => g.live !== false && !closures[g.id]);
  const all = [...groundItems({ matches: here, grounds, closures, weather: weather.rows }, ctx), ...lastPost(items)];
  return <BigNews.Provider value={true}><DayBlock role={role} onNav={onNav} screen="grounds" items={all} reader={reader} nonce={nonce} onRetry={() => setNonce((n) => n + 1)} drawn={drawn}
    reads={[...reads, ...(soon ? [{ what: "the forecast", state: readState(weather, { what: "the forecast" }).state }] : []), { what: "the closures", state: !closuresReady ? "loading" : unread ? "failed" : "ok" }]}/></BigNews.Provider>;
}

/** How many of the public page's matches stand before "Show more". */
const FEW = 3;
/** For a person with no school yet: what the public page tells anybody today, and no child. @param {{ already?: Set<string> }} p  already: the matches of the schools he follows, which are above */
export function OpenNews({ already = new Set() }) {
  const [nonce, setNonce] = useState(0), [all, setAll] = useState(false);
  const open = useOpenFixtures(true, nonce);
  const items = openItems(open.rows.filter((f) => !already.has(f.id)), { now: Date.now(), nav: [], reader: { schools: new Set(), sides: new Set() } });
  const said = feedSays({ items: all ? items : items.slice(0, FEW), reads: [{ what: "the public page", state: readState(open, { what: "the public page" }).state }], quiet: NOTHING_OPEN, offline: signalNow().lost });
  return (
    <section aria-labelledby="open-news-h" data-testid="day-news" data-feed={said.state} style={{ borderRadius: "18px", border: `1px solid ${T.line.normal}`, background: T.surface.base, padding: "18px 16px", marginBottom: "16px", minWidth: 0, boxSizing: "border-box" }}>
      <h2 id="open-news-h" style={{ margin: "0 0 8px", fontFamily: T.type.head, fontSize: "16px", fontWeight: 800, color: T.content.primary }}>From schools on SCRBRD</h2>
      <FeedList said={said} onOpen={() => {}} onRetry={() => setNonce((n) => n + 1)}/>
      {items.length > FEW && !all && said.state === "ready" && <button type="button" className="pressBtn" data-testid="open-news-more" onClick={() => setAll(true)}
        style={{ minHeight: `${T.floor.target}px`, padding: `0 ${T.space.lg}`, marginTop: T.space.sm, borderRadius: T.radius.pill, border: `1px solid ${T.line.strong}`, background: "transparent", color: T.content.primary, cursor: "pointer", fontFamily: T.type.head, fontSize: "14px", fontWeight: 700 }}>Show {items.length - FEW} more</button>}
    </section>
  );
}
