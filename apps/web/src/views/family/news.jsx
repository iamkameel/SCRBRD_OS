import { useState } from "react";
import { useLive } from "../../lib/live.js";
import { signalNow } from "../../lib/standing.js";
import { readState } from "../../lib/readState.js";
import { holdsAsHeld } from "../../lib/held.js";
import { shownRoles } from "../../lib/showAs.js";
import { useNotifications } from "../../lib/notifications.js";
import { requestResult } from "../../lib/cockpitNav.js";
import { callName } from "../../lib/myWork.js";
import { fixtureDoorTo, fixturesOf, ownRecordId } from "../../lib/family.js";
import { busWords, childCtx, feedSays, liftWords, openChildren, pickItems, wholeFeed } from "../../lib/feed.js";
import { useMedia } from "../../ui/useMedia.js";
import { NewsBlock, useFeedReader, useLanes, WholeFeed } from "../feed.jsx";
import { Card } from "./parts.jsx";

/**
 * NEWS FOR A FAMILY (docs/design/NEWSFEED.md slice 3): a block in each child's
 * section on a parent's Home, the same block on a pupil's own Home in place of
 * its "Posted" card, and the whole of it on News, child by child.
 *
 * ONE CHILD AT A TIME. lib/feed.js childRows() narrows the rows to him before
 * anything is said, so two children share no line but a match their two
 * schools played each other, and nothing is added up. A child whose link
 * waits, has ended, or whose terms she has not agreed has no block, and the
 * feed says nothing about why: that is the family screen's to say.
 *
 * Its fixtures, his trip and her lifts are the Home's own reads, handed in.
 * It asks for the posts, the training and the other results' words, polls
 * nothing and keeps nothing on the device but when this person last looked.
 */

/** His reader, and the pages a family's items open. @param {ReturnType<typeof useFeedReader>["ctx"]} ctx @param {string} role @param {any} child @param {{ many: boolean, self: boolean }} o */
function hisCtx(ctx, role, child, { many, self }) {
  const c = childCtx(ctx, child, { kicker: many, sealed: !self });
  return { ...c, opened: ctx.opened, nav: holdsAsHeld(role, "news.read", shownRoles()) ? c.nav : ["matches"] };
}
/** Are her children at two schools? Only then does an item say which. @param {any[]} kids */
const twoSchools = (kids) => new Set(kids.map((k) => k.school)).size > 1;

/**
 * @param {{ role: string, onNav: (page: string, section?: string | null, to?: string | null) => void, child: any, kids?: any[], self?: boolean,
 *   matches: any[], matchesRead: any, trip?: any, lifts?: Record<string, any> | null, onOpen: (kind: "match" | "fixture", m: any) => void, onRetry: () => void }} p
 *   trip: his next fixture's, as the card above read it; lifts: her lifts by fixture, as her list read them
 */
export function ChildNews({ role, onNav, child, kids = [], self = false, matches, matchesRead, trip = null, lifts = null, onOpen, onRetry }) {
  const [nonce, setNonce] = useState(0);
  const wide = useMedia("(min-width: 1200px)");
  const f = fixturesOf(matches, child, Date.now()), next = f.upcoming[0] ?? null;
  const open = (/** @type {string} */ id) => {
    const m = matches.find((x) => x.id === id);
    if (m) onOpen([...f.upcoming, ...f.postponed].includes(m) ? "fixture" : "match", m);
  };
  const reader = useFeedReader(role, onNav, open);
  const ctx = hisCtx(reader.ctx, role, child, { many: twoSchools(kids), self });
  const { list } = useNotifications(role, nonce);
  // His Home has the next session on a card of its own; hers has none.
  const training = useLive(self ? null : "training", role, nonce);
  const how = next ? [trip?.matchId === next.id ? busWords(trip) : null, self ? null : liftWords(lifts?.[next.id], child.id)].filter(Boolean).join(" · ") : "";
  // What the cards above say is not said again; the next match is, where there is how he gets there to say.
  const drawn = new Set([f.live[0]?.id, f.played[0]?.id, how ? null : next?.id].filter(Boolean));
  const screen = self ? "pupil" : "family";
  const { items, reads } = useLanes({ role, screen, nonce, ctx, held: { matches, matchesRead, training: training.rows, trainingRead: self ? null : training, notices: list.rows, noticesRead: list,
    others: kids.filter((k) => k.id !== child.id).map((k) => k.id), drawn, how: how && next ? { match: next.id, words: how } : null } });
  const said = feedSays({ items: pickItems(screen, items, wide ? 6 : 3, { drawn }), reads, offline: signalNow().lost });
  return <NewsBlock said={said} onOpen={reader.onOpen} onRetry={() => { onRetry(); setNonce((n) => n + 1); }}
    onAll={ctx.nav.includes("news") ? () => { reader.seen.mark(Date.now()); onNav("news"); } : null}
    frame={(body) => <Card label="News" testid={self ? "news-card" : "family-news"} weight="quiet">{body}</Card>}/>;
}

/** One child's sixty days, under his name. @param {{ role: string, onNav: (page: string) => void, wide: boolean, child: any, kids: any[], self: boolean, held: any, nonce: number, onRetry: () => void }} p */
function ChildWhole({ role, onNav, wide, child, kids, self, held, nonce, onRetry }) {
  const reader = useFeedReader(role, onNav, (id) => {
    const page = self ? "mymatches" : "fixtures";
    if (!reader.nav.includes(page)) { requestResult(id); onNav("matches"); return; }
    fixtureDoorTo(id, self ? null : child.id);
    onNav(page);
  });
  const ctx = hisCtx(reader.ctx, role, child, { many: twoSchools(kids), self }), screen = self ? "pupil" : "family";
  const { items, reads } = useLanes({ role, screen, full: true, without: ["P"], nonce, ctx, held: { ...held, others: kids.filter((k) => k.id !== child.id).map((k) => k.id) } });
  const said = feedSays({ items: wholeFeed(screen, items), reads, offline: signalNow().lost });
  return <WholeFeed said={said} onOpen={reader.onOpen} onRetry={onRetry} seen={reader.seen} wide={wide} matches title={self ? "From SCRBRD" : callName(child.name, child.knownAs)} child={child.id}/>;
}

/**
 * The family's half of News: each child's own, or the pupil's. The posts are beside it, as they are for everybody.
 * @param {{ role: string, onNav: (page: string) => void, wide: boolean, self: boolean }} p
 */
export function FamilyNews({ role, onNav, wide, self }) {
  const [nonce, setNonce] = useState(0);
  const id = self ? ownRecordId() : null;
  const kidsRead = useLive(self ? null : "my_children", role, nonce), own = useLive(id ? "players" : null, role, nonce, id ? { playerId: id } : null);
  const matches = useLive("matches", role, nonce), training = useLive("training", role, nonce);
  const { list } = useNotifications(role, nonce);
  const kids = self ? own.rows.filter((p) => p.id === id) : openChildren(kidsRead.rows);
  const who = self ? own : kidsRead, retry = () => setNonce((n) => n + 1);
  const held = { matches: matches.rows, matchesRead: matches, training: training.rows, trainingRead: training, notices: list.rows, noticesRead: list };
  const reader = useFeedReader(role, onNav);
  if (readState(who, { what: "" }).state === "failed") return <WholeFeed said={feedSays({ items: [], reads: [{ what: self ? "your matches" : "your children's matches", state: "failed" }], offline: signalNow().lost })} onOpen={() => {}} onRetry={retry} seen={reader.seen} wide={wide} matches={false}/>;
  if (!kids.length) return null;
  return (
    <div data-testid="news-family" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "16px", alignContent: "start" }}>
      {kids.map((c) => <ChildWhole key={c.id} role={role} onNav={onNav} wide={wide} child={c} kids={kids} self={self} held={held} nonce={nonce} onRetry={retry}/>)}
    </div>
  );
}
