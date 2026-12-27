/**
 * THE MOMENT CARDS (SCRBRD-133 §5, decided 2 Oct, D1–D16; EXPERIENCE_PASS
 * Slice 2, C4): which card a read's new lines earn, how big, for how long,
 * and how a flurry is merged and queued. One module for the Match Centre,
 * the public page and the ground display (live.js useMoments()), so the
 * three cannot say a moment differently.
 *
 * PURE. No React, no DOM, no clock: momentsFrom() reads the lines that
 * arrived in one read and the fold before and after it, and returns cards;
 * enqueue() decides what waits. lib/moments.test.mjs (apps/web/test) feeds it
 * each trigger of §5.2 from a built log and asserts the exact card, the merge
 * and the drop. A wrong trigger is a silent lie on a public screen (§8 G3),
 * so every card here is matched on a field the generator or the fold sets,
 * never on the words of a line: a milestone line carries its fact
 * (`moment`, @scrbrd/scoring commentary.mjs), a penalty its side, a
 * revision its figures.
 *
 * WORDS. A card says only what the page already says: the generator's lines
 * and the fold's figures, in the page's own names (on the public page and the
 * display, the public projection's: publicName() or a position). A side by
 * `side()`, the caller's. A retirement, a bowler taking over mid-over, the
 * keeper and a batter who resumes are no card (§5.2's last row): a
 * retirement's reason is health (N2).
 *
 * THE THREE CARDS OF A PERSON (TV_GRAPHICS §3, §10; Kameel's decisions 1 and
 * 2, 27 Dec 2026, which replace §5.2's "no card for a new batter"): a batter
 * out, a new batter, a new bowler. One layout, personOf(): his name, one line
 * of context, up to five rows, every one this match's and the fold's. No age,
 * photograph, career or season figure: the fold has none to give.
 *
 * ONLY WHAT ARRIVES. The caller passes the lines new since its last read and
 * nothing on the first: a reload replays nothing (live.js useArrivals()).
 * More than GAP deliveries in one read is a gap (the phone slept, the tab was
 * hidden, §4.4): no card for any of them; the board cuts to where the match
 * stands, and only the result, which is that state, is still its card.
 *
 * NEVER A CORRECTION (GA-I36). A void can move a milestone onto a later ball
 * whose line the page has already drawn (`e:<later>#1`): a line whose ball
 * was seen before (`seen`) is no card, so a correction is never told as play.
 * Nor is a ball whose stroke the scorer put right on the pad (scorer/lastBall.js):
 * it comes in again under a new id, in the old one's place (putRightIn()).
 *
 * A FAMILY'S SCREEN (`focus`, Q10, the lead's call on 14 Nov: "a family's
 * screen names no other child"): a card about a boy not in focus keeps its
 * title and drops the line that names him; a wicket of his own boy keeps his
 * name and figures and drops the dismissal, which names the bowler.
 */

import { superOversOf } from "./superOver.js";

/** A card's size: a beat (the chip's colour), a big card (the board's lime), or held until the state changes. */
export const SIZE = Object.freeze({ BEAT: "beat", BIG: "big", HELD: "held" });

/** §5.2's times, in ms. A held card has none. */
export const SHOW_MS = Object.freeze({ beat: 2500, short: 4000, long: 6000 });

/** More than this many deliveries arriving in one read is a gap: no card (§4.4). */
export const GAP = 6;

/** At most this many cards wait their turn (§5.3; the built QUEUE_MAX was four). */
export const QUEUE_MAX = 3;

/**
 * §5.3's order of size, biggest first: the card a ball keeps when it earns
 * several, and the order a queue is judged in.
 */
export const ORDER = Object.freeze(["result", "stopped", "super_over_tied", "super_over", "hat_trick", "five_wickets", "hundred",
  "partnership_100", "fifty", "partnership_50", "wicket", "target", "revision", "innings_closed", "penalty", "new_batter", "new_bowler", "six", "four"]);
const rank = (/** @type {string} */ kind) => { const i = ORDER.indexOf(kind); return i < 0 ? ORDER.length : i; };

/** A delivery's line: what GAP counts. */
const DELIVERY = new Set(["ball", "four", "six", "wicket"]);

const WORD = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const cap = (/** @type {string} */ s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const oversText = (/** @type {number} */ balls) => String(Math.floor(balls / 6)) + (balls % 6 ? "." + (balls % 6) : "");
/** "1 over", "20 overs". */
const overWord = (/** @type {number | string} */ n) => (String(n) === "1" ? "1 over" : `${n} overs`);
/** The event a line was told from: `e:<id>` and `e:<id>#<n>` are one ball's. */
const ballOf = (/** @type {{key?: string}} */ c) => { const m = /^e:(.+?)(?:#\d+)?$/.exec(c?.key ?? ""); return m ? m[1] : null; };

/**
 * @typedef {{key: string, kind: string, size: string, ms: number | null, title: string, body: string | null,
 *   above: string | null, line: any, about?: (string | null)[], person?: Person | null}} Card
 *   `kind` one of ORDER; `ms` how long it shows (null: held); `title` the card's words, `body` the line under
 *   them, `above` the small line above (a merged moment's: "with a six"); `line` the commentary line it came from;
 *   `about` the players its line names (what `focus` is judged on); `person` whose card it is (personOf())
 * @typedef {{role: "out" | "in" | "bowler", id: string, innings: number, context?: string | null}} Person
 */

/** What a ball put right keeps: everything but its stroke. */
const KEPT = ["type", "value", "strikerId", "bowlerId", "dismissed"];
/** The balls of `now` that are one of `was` put right: in its place, the same in all but the stroke, and the old one gone. @param {any} was @param {any} now @returns {string[]} */
function putRightIn(was, now) {
  const old = was?.ballLog ?? [], log = now?.ballLog ?? [], here = new Set(log.map((/** @type {any} */ b) => b.id));
  return log.filter((/** @type {any} */ b, /** @type {number} */ i) => old[i] && old[i].id !== b.id && !here.has(old[i].id) && KEPT.every((k) => (old[i][k] ?? null) === (b[k] ?? null)))
    .map((/** @type {any} */ b) => String(b.id));
}

/**
 * The cards one read's arrivals earn, merged per ball, biggest first within a
 * ball and in the order the balls came.
 *
 * @param {any[]} arrivals  the commentary lines new in this read, in the generator's order
 * @param {{innings?: any[]} | null} before  the fold as the page last drew it (null: nothing yet)
 * @param {{innings?: any[]} | null} after  the fold this read gives
 * @param {{side?: (inn: any) => string, seen?: ReadonlySet<string> | null, focus?: readonly string[] | null}} [o]
 *   `side`: a side's name, as the page writes it; `seen`: the balls (event ids) whose lines earlier reads drew;
 *   `focus`: a family's or a pupil's screen, the ids it is for
 * @returns {Card[]}
 */
export function momentsFrom(arrivals, before, after, { side = (inn) => String(inn?.battingTeam ?? ""), seen = null, focus = null } = {}) {
  // A gap plays no steps: only what the state now is (the result) is still said, as the board cuts to it.
  const gap = isGap(arrivals);
  const all = Array.isArray(arrivals) ? arrivals : [];
  // A correction moves facts onto balls already drawn: never a card (GA-I36).
  const was = before?.innings ?? [];
  const now = after?.innings ?? [];
  const again = new Set(now.flatMap((inn, i) => putRightIn(was[i], inn)));
  const lines = (gap ? all.filter((c) => c?.kind === "result") : all).filter((c) => { const b = ballOf(c); return b == null || (!seen?.has(b) && !again.has(b)); });
  /** @type {Card[]} */
  const cards = [];
  const card = (/** @type {any} */ line, /** @type {string} */ kind, /** @type {string} */ size, /** @type {number | null} */ ms,
    /** @type {string} */ title, /** @type {string | null} */ body = null, /** @type {(string | null)[]} */ about = [], /** @type {Person | null} */ person = null) =>
    cards.push({ key: line.key, kind, size, ms, title, body, above: null, line, about, ...(person ? { person } : {}) });
  const nameIn = (/** @type {any} */ inn, /** @type {any} */ id, /** @type {"batsmen" | "bowlers"} */ list) =>
    (inn?.[list] ?? []).find((/** @type {any} */ p) => p.id === id)?.name ?? null;

  for (const c of lines) {
    const inn = now[c.innings];
    /** The striker and the bowler of the line's ball: whom a beat's spoken line names. */
    const pair = () => {
      const b = (inn?.ballLog ?? []).find((/** @type {any} */ x) => String(x.id) === ballOf(c));
      return b ? [b.strikerId ?? null, b.bowlerId ?? null] : [null];
    };
    switch (c.kind) {
      case "four": card(c, "four", SIZE.BEAT, SHOW_MS.beat, "Four", null, pair()); break;
      case "six": card(c, "six", SIZE.BEAT, SHOW_MS.beat, "Six", null, pair()); break;
      case "wicket": {
        // The batter out on this ball, as the card shows him: "c Pillay b Naidoo · D Erasmus 23 (18)".
        const id = ballOf(c);
        const b = id != null ? (inn?.ballLog ?? []).find((/** @type {any} */ x) => String(x.id) === id) : null;
        const outId = b ? (b.dismissed ?? b.strikerId) : null;
        const bat = outId != null ? (inn?.batsmen ?? []).find((/** @type {any} */ x) => x.id === outId) : null;
        // A family's screen: his own boy's name and figures, not the dismissal (it names the bowler).
        const how = bat?.dismissal && !focus?.length ? bat.dismissal + " · " : "";
        // His card, about six seconds (TV_GRAPHICS §10); on a family's screen without the dismissal's line.
        card(c, "wicket", SIZE.BIG, SHOW_MS.long, "Wicket", bat ? how + `${bat.name} ${bat.runs} (${bat.balls})` : null, [outId],
          bat ? { role: "out", id: outId, innings: c.innings, ...(focus?.length ? { context: null } : {}) } : null);
        break;
      }
      case "new_batter": {
        // Who came in is the fold's: the batters it has now and had not before. The openers are no card, nor is a
        // batter who resumes (he was there before); and where the lines and the newcomers do not pair off, nobody is guessed.
        const prior = was[c.innings]?.batsmen ?? [];
        const came = prior.length ? (inn?.batsmen ?? []).filter((/** @type {any} */ b) => !prior.some((/** @type {any} */ x) => x.id === b.id)) : [];
        const told = lines.filter((x) => x.kind === "new_batter" && x.innings === c.innings);
        const b = came.length === told.length ? came[told.indexOf(c)] : null;
        if (!b) break;
        const place = `In at No. ${inn.batsmen.indexOf(b) + 1}`;
        card(c, "new_batter", SIZE.BIG, SHOW_MS.short, "New batter", `${b.name} · ${place}`, [b.id], { role: "in", id: b.id, innings: c.innings, context: place });
        break;
      }
      case "bowler": {
        // The generator says a bowler only when he comes on: for the first time, or back for a new spell.
        const id = (inn?.overLog ?? []).find((/** @type {any} */ o) => o.over === c.over)?.balls?.[0]?.bowlerId ?? inn?.bowler ?? null;
        const b = id != null ? (inn?.bowlers ?? []).find((/** @type {any} */ x) => x.id === id) : null;
        if (!b) break;
        const had = (was[c.innings]?.bowlers ?? []).find((/** @type {any} */ x) => x.id === id);
        const back = (had?.balls ?? 0) > 0 || (had?.runs ?? 0) > 0;
        const context = back ? "Back for a new spell" : c.over === 0 ? "Opening the bowling" : "Into the attack";
        card(c, "new_bowler", SIZE.BIG, SHOW_MS.short, back ? "Back to bowl" : "New bowler", `${b.name} · ${context}`, [id], { role: "bowler", id, innings: c.innings, context });
        break;
      }
      case "milestone": {
        const m = c.moment;
        if (!m) break;   // a line the generator gave no fact is no card: never guessed from its words
        if (m.kind === "batter_mark") {
          const kind = m.mark >= 100 ? "hundred" : "fifty";
          const title = m.mark === 50 ? "Fifty" : m.mark === 100 ? "Hundred" : String(m.mark);
          const who = nameIn(inn, m.player, "batsmen");
          card(c, kind, SIZE.BIG, SHOW_MS.short, title, who ? `${who} · ${m.mark} off ${m.balls}` : null, [m.player]);
        } else if (m.kind === "partnership") {
          const a = nameIn(inn, m.bat1, "batsmen"), b = nameIn(inn, m.bat2, "batsmen");
          card(c, m.mark >= 100 ? "partnership_100" : "partnership_50", SIZE.BIG, SHOW_MS.short, `Partnership ${m.mark}`,
            a && b ? `${a} and ${b} · ${m.balls} balls` : null, [m.bat1, m.bat2]);
        } else if (m.kind === "bowler_wickets") {
          const who = nameIn(inn, m.player, "bowlers");
          card(c, "five_wickets", SIZE.BIG, SHOW_MS.short, `${cap(WORD[m.wickets] ?? String(m.wickets))} wickets`,
            who ? `${who} ${m.wickets}/${m.runs}` : null, [m.player]);
        } else if (m.kind === "hat_trick") {
          card(c, "hat_trick", SIZE.BIG, SHOW_MS.long, "Hat-trick", nameIn(inn, m.player, "bowlers"), [m.player]);
        }
        // "On a hat-trick" (hat_trick_ball) is the board's tag, not a card (§5.2 row 7).
        break;
      }
      case "innings_end":
        if (inn) card(c, "innings_closed", SIZE.BIG, SHOW_MS.long, "Innings closed", `${side(inn)} ${inn.runs}/${inn.wickets} (${overWord(oversText(inn.balls ?? 0))})`);
        break;
      case "innings_start": {
        if (!inn) break;
        const so = inn.superOver != null;
        const firstOfPair = so && !(now[c.innings - 1]?.superOver === inn.superOver);
        if (firstOfPair) card(c, "super_over", SIZE.BIG, SHOW_MS.long, "Super over", `${side(inn)} to bat`);
        else if (inn.target != null) card(c, "target", SIZE.BIG, SHOW_MS.long, `Target ${inn.target}`, `from ${overWord(inn.overs)}`);
        break;
      }
      case "revision": {
        // The line's own figures (its fact), so a revision written at the break, before the chase has opened, is a card too.
        const r = c.moment?.kind === "revision" ? c.moment : inn?.revised;
        if (!r) break;
        const target = r.target ?? inn?.target ?? null;
        const title = r.overs != null ? `Overs revised to ${r.overs}` : r.target != null ? `Target revised to ${r.target}` : null;
        if (title) card(c, "revision", SIZE.BIG, SHOW_MS.long, title, r.overs != null && target != null ? `Target ${target} from ${overWord(r.overs)}` : null);
        break;
      }
      case "penalty": {
        const m = c.moment;
        if (!m || !inn) break;
        // The side, never the boy (083 Q4): to the batting side, or to the fielding one.
        // The fielding side as an innings of its own: its names, and the other end of the fixture (withSides()).
        const flip = inn.fixtureSide === "home" ? "away" : inn.fixtureSide === "away" ? "home" : inn.fixtureSide;
        const to = m.toBatting ? side(inn) : side({ ...inn, battingTeam: inn.bowlingTeam, teamKey: inn.bowlingTeamKey, fixtureSide: flip });
        card(c, "penalty", SIZE.BIG, SHOW_MS.short, `${m.runs} penalty ${m.runs === 1 ? "run" : "runs"}`, to ? `to ${to}` : null);
        break;
      }
      case "result": card(c, "result", SIZE.HELD, null, c.text ?? "Result"); break;
      default: break;
    }
  }

  // §5.2 row 18: a super over tied, no next one opened, and no result with it: held until the next innings_start.
  const pairs = superOversOf(now), had = superOversOf(was);
  const lastPair = pairs[pairs.length - 1];
  if (!gap && lastPair?.state === "tied" && lastPair.n === Math.max(...now.map((x) => x?.superOver ?? 0))
      && had.find((x) => x.n === lastPair.n)?.state !== "tied" && !lines.some((c) => c.kind === "result")) {
    cards.push({ key: `super_over_tied:${lastPair.n}`, kind: "super_over_tied", size: SIZE.HELD, ms: null, title: "Super over tied",
      body: "Another to follow", above: null, line: null });
  }

  // Fold states (§5.2 rows 14 and 18), held until the state changes.
  const last = now.length ? now[now.length - 1] : null;
  const lastWas = was[now.length - 1] ?? null;
  if (!gap && last?.stopped && !lastWas?.stopped && lines.length) {
    const why = { rain: "rain", bad_light: "bad light", wet_ground: "a wet ground" }[String(last.stopped.reason)] ?? null;
    const score = `${oversText(last.balls ?? 0)} ov, ${last.runs}/${last.wickets}`;
    const key = `stopped:${now.length - 1}:${last.interruptions?.length ?? 0}`;
    cards.push({ key, kind: "stopped", size: SIZE.HELD, ms: null, title: "Play stopped", body: why ? `${why} · ${score}` : score, above: null, line: null });
  }
  const merged = mergeByBall(cards, focus);
  if (!focus?.length) return merged;
  // Q10 on a family's screen: the line that names another child goes, and the line a screen reader would say
  // with it (a beat's ball, S2); the title stays.
  return merged.map((c) => (inFocus(c.about, focus) ? c : { ...c, body: null, person: null, line: c.line ? { ...c.line, text: null } : null }));
}

/**
 * A person's card, as it is drawn: his name, one line of context, up to five
 * rows (TV_GRAPHICS §3; one layout for the three). Read from the fold the
 * screen is drawing NOW, not kept from when the card was made, so no figure
 * on it is a ball behind the board beside it. Names are the fold's own: on a
 * public page the public projection's label, and nothing is looked up.
 * @param {Card | null | undefined} card  @param {any[] | null | undefined} innings  the fold's innings, as useMoments() was given them
 * @returns {{name: string, context: string | null, rows: [string, string][]} | null}
 */
export function personOf(card, innings) {
  const p = card?.person, inn = p ? innings?.[p.innings] : null;
  if (!p || !inn) return null;
  const b = (p.role === "bowler" ? inn.bowlers : inn.batsmen)?.find((/** @type {any} */ x) => x.id === p.id);
  if (!b) return null;
  /** @type {[string, string][]} */
  let rows = [];
  if (p.role === "bowler" && ((b.balls ?? 0) > 0 || (b.runs ?? 0) > 0)) {
    rows = [["Overs", oversText(b.balls ?? 0)], ["Maidens", String(b.maidens ?? 0)], ["Runs", String(b.runs ?? 0)], ["Wickets", String(b.wickets ?? 0)],
      ["Economy", b.balls ? ((b.runs ?? 0) / (b.balls / 6)).toFixed(2) : "–"]];
  } else if (p.role === "out") {
    rows = [["Runs", String(b.runs ?? 0)], ["Balls", String(b.balls ?? 0)], ["Fours", String(b.fours ?? 0)], ["Sixes", String(b.sixes ?? 0)],
      ["Strike rate", b.balls ? (((b.runs ?? 0) / b.balls) * 100).toFixed(1) : "–"]];
  }
  return { name: b.name, context: p.context !== undefined ? p.context : p.role === "out" ? b.dismissal ?? null : null, rows };
}

/** Does every boy a line names belong to this screen? (No focus: yes.) @param {(string | null)[] | undefined} about  @param {readonly string[] | null | undefined} focus */
const inFocus = (about, focus) => !focus?.length || (about ?? []).every((id) => id != null && focus.includes(id));

/** What ends a held card: play moving again (a delivery, an interruption's line, an innings starting or ending). */
const MOVES = new Set(["ball", "four", "six", "wicket", "interruption", "innings_start", "innings_end"]);

/**
 * Does the held card on show give way to this read? Play moving again ends it
 * (never a quiet correction line, N8), and so does the result, which is the
 * state that follows it (a tied super over the light then ended, R3). The
 * result itself is never displaced.
 * @param {Card | null} showing  @param {any[]} fresh  the read's new lines  @param {Card[]} cards  the cards they earned
 */
export function endsHeld(showing, fresh, cards) {
  if (showing?.size !== SIZE.HELD || showing.kind === "result") return false;
  return cards.some((c) => c.kind === "result") || (fresh ?? []).some((i) => MOVES.has(i?.kind));
}

/** More than GAP deliveries in one read: a gap (§4.4). @param {any[] | null | undefined} arrivals */
export const isGap = (arrivals) => (Array.isArray(arrivals) ? arrivals : []).filter((c) => DELIVERY.has(c?.kind)).length > GAP;

/** The ball a line was told from (its event id), or null: what `seen` holds. @param {{key?: string}} c */
export const lineBall = (c) => ballOf(c);

/**
 * A ball's moments are one card: the biggest, with the next as its above
 * (§5.3). The card keeps the line it shows and whom that line names: a
 * wicket that is also a hat-trick or a five-for shows the dismissal, unless
 * on a family's screen it names a boy who is not his, when the bowler's own
 * line stays (review R1).
 * @param {Card[]} cards  @param {readonly string[] | null} [focus]
 */
function mergeByBall(cards, focus = null) {
  /** @type {Card[]} */
  const out = [];
  /** @type {Map<string, Card[]>} */
  const by = new Map();
  for (const c of cards) {
    const b = c.line ? ballOf(c.line) : null;
    if (b == null) { out.push(c); continue; }
    const list = by.get(b);
    if (list) list.push(c); else { by.set(b, [c]); out.push(c); }
  }
  return out.map((c) => {
    const b = c.line ? ballOf(c.line) : null;
    const same = b != null ? by.get(b) ?? [c] : [c];
    if (same.length < 2) return c;
    const [top, ...rest] = [...same].sort((x, y) => rank(x.kind) - rank(y.kind));
    const four = rest.find((x) => x.kind === "four" || x.kind === "six");
    const wicket = rest.find((x) => x.kind === "wicket");
    // A wicket that is also a hat-trick or a five-for keeps the dismissal as the card's line.
    const dismissal = !!wicket?.body && (top.kind === "hat_trick" || top.kind === "five_wickets") && inFocus(wicket.about, focus);
    return {
      ...top,
      about: dismissal ? wicket?.about ?? [] : top.about ?? [],
      body: dismissal ? wicket?.body ?? null : top.body,
      above: four ? `with a ${four.kind}` : wicket && top.kind !== "hat_trick" && top.kind !== "five_wickets" ? "with a wicket" : null,
    };
  });
}

/**
 * The board's two tags (§5.2 rows 7 and 9; EXPERIENCE_PASS C5), words beside
 * the chips, no motion: "Free hit" while the fold says the next ball is one,
 * and "Hat-trick ball" from the generator's "on a hat-trick" line until that
 * bowler's next counted ball (a wide or a no-ball neither makes nor breaks a
 * hat-trick, as facts.mjs reads it), and only while he is the bowler on: never
 * through another bowler's over. Names nobody.
 * @param {any} inn  the innings the board shows  @param {any[]} lines  the commentary  @param {number} n  that innings' number
 * @returns {string[]}
 */
export function boardTags(inn, lines, n) {
  if (!inn || inn.complete) return [];
  const out = [];
  if (inn.freeHit === true) out.push("Free hit");
  const on = [...(lines ?? [])].reverse().find((c) => c?.innings === n && c.kind === "milestone" && c.moment?.kind === "hat_trick_ball");
  if (on) {
    const log = Array.isArray(inn.ballLog) ? inn.ballLog : [];
    const at = log.findIndex((/** @type {any} */ b) => String(b.id) === ballOf(on));
    const later = at < 0 ? [] : log.slice(at + 1);
    if (at >= 0 && (inn.bowler ?? null) === on.moment.player && !later.some((/** @type {any} */ b) => (b.bowlerId ?? b.bowler) === on.moment.player && b.type !== "Wd" && b.type !== "Nb")) out.push("Hat-trick ball");
  }
  return out;
}

/**
 * What waits behind the card on show (§5.3): a beat behind a big card is
 * dropped; a big card behind a big card waits; a held card ends the queue
 * (nothing after it waits); at most QUEUE_MAX wait.
 * @param {Card[]} queue  what already waits  @param {Card[]} cards  the new ones
 * @param {Card | null} showing  the card on show
 * @returns {Card[]}
 */
export function enqueue(queue, cards, showing) {
  let q = [...queue];
  for (const c of cards) {
    const ahead = [showing, ...q].filter(Boolean);
    if (ahead.some((x) => x?.size === SIZE.HELD) && c.size !== SIZE.HELD) continue;
    if (c.size === SIZE.BEAT && ahead.some((x) => x?.size !== SIZE.BEAT)) continue;
    if (c.size === SIZE.HELD) q = q.filter((x) => x.size === SIZE.HELD);
    q.push(c);
  }
  return q.slice(-QUEUE_MAX);
}
