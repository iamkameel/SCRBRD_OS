/**
 * SCRBRD-133 §5.2–5.3 (G3), EXPERIENCE_PASS Slice 2: lib/moments.js. Each
 * trigger of the catalogue from a built log, through the shared generator and
 * the fold, as the pages feed it: the lines new in one read, the fold before
 * it and after. The exact card, the merge, the drop, the hold, the gap. A
 * wrong trigger is a silent lie on a public screen.
 *
 *   node apps/web/test/moments.test.mjs
 */
import { inningsStart, batters, bowler, ball, revision, penalty, playStopped, sealInnings, voidEvent, deriveMatch, deriveInnings,
  deriveCommentary, BALL_TYPE } from "@scrbrd/scoring";
import { boardTags, endsHeld, lineBall, momentsFrom, personOf, enqueue, SIZE, SHOW_MS, GAP, QUEUE_MAX } from "../src/lib/moments.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);

const HOME = Array.from({ length: 11 }, (_, i) => ({ id: `h${i}`, name: `H Batter${i}` }));
const AWAY = Array.from({ length: 11 }, (_, i) => ({ id: `a${i}`, name: `A Bowler${i}` }));
const nameOf = (r) => [...HOME, ...AWAY].find((p) => p.id === r)?.name ?? r;
const side = (inn) => (inn?.battingTeam === "Home" ? "Home XI" : "Away XI");

/** A match, grown a read at a time: each read() is what a page gets. */
function game({ overs = 20 } = {}) {
  let n = 0;
  const log = [];
  let seen = new Set();
  let prev = null;
  const add = (inn, ...es) => { for (const e of es) log.push({ ...e, innings: inn, id: `x${++n}` }); return log[log.length - 1]; };
  const read = () => {
    const fold = deriveMatch(log);
    const lines = deriveCommentary(log, { nameOf });
    const fresh = lines.filter((c) => !seen.has(c.key));
    seen = new Set(lines.map((c) => c.key));
    const cards = momentsFrom(fresh, prev, fold, { side });
    prev = fold;
    return { fresh, fold, cards };
  };
  add(0, inningsStart({ battingTeam: "Home", bowlingTeam: "Away", squad: HOME, bowlingSquad: AWAY, overs }),
    batters({ striker: "h0", nonStriker: "h1" }), bowler({ bowler: "a0" }));
  read();
  return { add, read, log };
}
const said = (cards) => cards.map((c) => `${c.kind}: ${c.title}${c.body ? ` / ${c.body}` : ""}${c.above ? ` [${c.above}]` : ""}`);

group("1, 2. A four and a six: a beat, 2.5 s; a run or a dot, none; nothing new, none");
{
  const g = game();
  g.add(0, ball({ value: 4 }));
  let r = g.read();
  ok("a four: FOUR, a beat of 2.5 s", r.cards.length === 1 && r.cards[0].kind === "four" && r.cards[0].title === "Four"
     && r.cards[0].size === SIZE.BEAT && r.cards[0].ms === SHOW_MS.beat && SHOW_MS.beat === 2500, said(r.cards));
  g.add(0, ball({ value: 6 }));
  r = g.read();
  ok("a six: SIX", said(r.cards).join() === "six: Six", said(r.cards));
  g.add(0, ball({ value: 1 }), ball({ value: 0 }));
  ok("a single and a dot: no card", g.read().cards.length === 0);
  ok("a read with nothing new: no card (a reload replays nothing)", g.read().cards.length === 0);
  ok("nothing arrived, no fold before (a first read): no card", momentsFrom([], null, r.fold).length === 0);
}

group("A ball put right on the pad (its shot or its place) is no second celebration");
{
  const g = game();
  const six = g.add(0, ball({ value: 6, shot: "loft" }));
  ok("the six, once", said(g.read().cards).join() === "six: Six");
  g.add(0, voidEvent({ target: six.id }), ball({ value: 6, shot: "slog" }));
  ok("its shot put right: no card", g.read().cards.length === 0);
  g.add(0, ball({ value: 6 }));
  ok("the next six is a six", said(g.read().cards).join() === "six: Six");
  const four = g.add(0, ball({ value: 4 }));
  g.read();
  g.add(0, voidEvent({ target: four.id }), ball({ value: 6 }));
  ok("a four that was a six all along: another ball, and its card", said(g.read().cards).join() === "six: Six");
}

group("3. A wicket: big, 6 s (TV_GRAPHICS §10: his card about six seconds), the batter out as the card shows him");
{
  const g = game();
  g.add(0, ball({ value: 2 }), ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }));
  const r = g.read();
  const w = r.cards.find((c) => c.kind === "wicket");
  ok("WICKET, big, 6 s", w && w.title === "Wicket" && w.size === SIZE.BIG && w.ms === SHOW_MS.long && SHOW_MS.long === 6000, said(r.cards));
  ok(`...with the card's dismissal, his name and figures: "${w?.body}"`, /^b A Bowler0 · H Batter0 2 \(2\)$/.test(w?.body ?? ""), w?.body);
  g.add(0, batters({ striker: "h2" }), ball({ value: 0 }), ball({ type: BALL_TYPE.WICKET, dismissal: "run out", dismissed: "h1", outAt: "bowler_end" }));
  const r2 = g.read();
  ok("run out at the other end: the card is the batter who went, not the striker", /H Batter1 0 \(0\)$/.test(r2.cards.find((c) => c.kind === "wicket")?.body ?? ""), said(r2.cards));
}

group("The three cards of a person: out, in, a new bowler; one layout, this match's facts (TV_GRAPHICS §3, §10)");
{
  const g = game();
  g.add(0, ball({ value: 4 }), ball({ value: 6 }), ball({ value: 1 }), ball({ value: 0 }), ball({ value: 0 }), ball({ value: 0 }));
  g.read();
  g.add(0, bowler({ bowler: "a1" }));
  const rb = g.read(), nb = rb.cards[0];
  ok("a bowler on for the first time: NEW BOWLER, big, 4 s, his name and \"Into the attack\"", rb.cards.length === 1 && nb.kind === "new_bowler" && nb.title === "New bowler" && nb.size === SIZE.BIG
     && nb.ms === SHOW_MS.short && nb.body === "A Bowler1 · Into the attack", said(rb.cards));
  ok("...he has not bowled: a name and a line, no rows", JSON.stringify(personOf(nb, rb.fold.innings)) === JSON.stringify({ name: "A Bowler1", context: "Into the attack", rows: [] }), personOf(nb, rb.fold.innings));
  g.add(0, ball({ value: 0 }), ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }));
  const rw = g.read(), w = rw.cards.find((c) => c.kind === "wicket"), pw = personOf(w, rw.fold.innings);
  ok("a batter out: his name, how he went, then runs, balls, fours, sixes and strike rate", JSON.stringify(pw) === JSON.stringify({ name: "H Batter0", context: "b A Bowler1",
    rows: [["Runs", "11"], ["Balls", "5"], ["Fours", "1"], ["Sixes", "1"], ["Strike rate", "220.0"]] }), pw);
  ok("...five rows at most, and nothing the fold does not hold: no age, no career", [pw, personOf(nb, rw.fold.innings)].every((p) => p.rows.length <= 5 && !/age|career|season|average|born/i.test(JSON.stringify(p))));
  ok("...read from the fold being drawn: the bowler's card, still up, has his figures as the board has them",
     JSON.stringify(personOf(nb, rw.fold.innings).rows) === JSON.stringify([["Overs", "0.2"], ["Maidens", "0"], ["Runs", "0"], ["Wickets", "1"], ["Economy", "0.00"]]), personOf(nb, rw.fold.innings));
  g.add(0, batters({ striker: "h2" }));
  const ri = g.read(), ni = ri.cards[0];
  ok("the next batter named: NEW BATTER, big, 4 s, his name and his place in the order", ri.cards.length === 1 && ni.kind === "new_batter" && ni.size === SIZE.BIG && ni.ms === SHOW_MS.short
     && JSON.stringify(personOf(ni, ri.fold.innings)) === JSON.stringify({ name: "H Batter2", context: "In at No. 3", rows: [] }), said(ri.cards));
  ok("the openers are no card, nor the first bowler of a page's first read", game().read().cards.length === 0);
  // The same two swapped (the pad's correction of who is on strike) is nobody new.
  g.add(0, batters({ striker: "h1", nonStriker: "h2" }));
  ok("a change of ends is no card", g.read().cards.length === 0);
  // A new spell: a0, then a1, a2, then a0 again.
  g.add(0, ball({ value: 0 }), ball({ value: 0 }), ball({ value: 0 }), ball({ value: 0 }), bowler({ bowler: "a2" }), ...Array.from({ length: 6 }, () => ball({ value: 0 })),
    bowler({ bowler: "a3" }), ...Array.from({ length: 6 }, () => ball({ value: 0 })));
  g.read();
  g.add(0, bowler({ bowler: "a0" }));
  const rs = g.read(), sp = rs.cards.find((c) => c.kind === "new_bowler");
  ok("back for a new spell: BACK TO BOWL, with his figures in this innings", sp?.title === "Back to bowl" && personOf(sp, rs.fold.innings)?.context === "Back for a new spell"
     && personOf(sp, rs.fold.innings).rows.map((r) => r.join(" ")).join() === "Overs 1,Maidens 0,Runs 11,Wickets 0,Economy 11.00", [said(rs.cards), personOf(sp, rs.fold.innings)]);
  // A family's screen (Q10): another boy's card keeps its title and loses him; his own boy's wicket has no dismissal line.
  const fam = (cards, focus) => momentsFrom(cards, null, rw.fold, { focus }).find((c) => c.kind === "wicket");
  ok("a family's screen: another boy out is WICKET and nobody", personOf(fam(rw.fresh, ["h5"]), rw.fold.innings) === null && fam(rw.fresh, ["h5"]).body === null);
  ok("...their own boy out: his name and figures, never the line that names the bowler and the catcher", personOf(fam(rw.fresh, ["h0"]), rw.fold.innings)?.context === null
     && personOf(fam(rw.fresh, ["h0"]), rw.fold.innings).name === "H Batter0");
  ok("...a new bowler who is not theirs: the title alone", (() => { const c = momentsFrom(rb.fresh, null, rb.fold, { focus: ["h0"] })[0]; return c.title === "New bowler" && c.body === null && personOf(c, rb.fold.innings) === null; })());
  ok("a public page's fold names by its own label, and the card says that and no more", (() => {
    const pub = { innings: rw.fold.innings.map((inn) => ({ ...inn, batsmen: inn.batsmen.map((b) => ({ ...b, name: "Batter", dismissal: b.dismissal ? "c Fielder b Bowler" : null })) })) };
    const p = personOf(w, pub.innings); return p.name === "Batter" && p.context === "c Fielder b Bowler"; })());
  // A batter who retired and comes back is no card: a retirement is never said (D8).
  const h = game();
  h.add(0, ball({ value: 1 }), { kind: "retire", batter: "h1", reason: "hurt" }, batters({ striker: "h2" }), ball({ value: 1 }));
  h.read();
  h.add(0, ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }), batters({ striker: "h1" }));
  ok("a batter who resumes is no card", !h.read().cards.some((c) => c.kind === "new_batter"));
  const q = enqueue([], [w, ni], null);
  ok("a wicket and the next batter in one read: both wait their turn, the wicket first", q.map((c) => c.kind).join() === "wicket,new_batter");
}

group("4, 5. Fifty and a fifty stand on one four: one card, FIFTY, \"with a four\"");
{
  const g = game();
  for (let i = 0; i < 6; i++) g.add(0, ball({ value: 6 }));
  g.add(0, bowler({ bowler: "a1" }));
  g.read();
  // The over's end swapped the ends: h1 faces. A single puts h0 back on strike, on 36.
  g.add(0, ball({ value: 1 }), ball({ value: 6 }), ball({ value: 4 }));
  g.read();   // h0 46, the stand 47
  g.add(0, ball({ value: 4 }));
  const r = g.read();
  ok(`h0 to 50 with a four, the stand to 51: "${said(r.cards).join(" | ")}"`, r.cards.length === 1 && r.cards[0].kind === "fifty"
     && r.cards[0].title === "Fifty" && r.cards[0].above === "with a four" && r.cards[0].size === SIZE.BIG, said(r.cards));
  ok("...his name and the mark, from the fold: \"H Batter0 · 50 off 10\"", r.cards[0]?.body === "H Batter0 · 50 off 9", r.cards[0]?.body);
  ok("the line it came from carries the fact, not only the words", r.fresh.some((c) => c.kind === "milestone" && c.moment?.kind === "batter_mark" && c.moment.mark === 50)
     && r.fresh.some((c) => c.kind === "milestone" && c.moment?.kind === "partnership" && c.moment.mark === 50), r.fresh.map((c) => c.moment ?? c.kind));
  ok("a milestone line with no fact is no card: never guessed from its words",
     momentsFrom([{ kind: "milestone", key: "e:zz", innings: 0, text: "Fifty for Someone, from 30 balls." }], r.fold, r.fold).length === 0);
}

group("6, 7, 8. A hat-trick and a five-for: the tag is no card; the hat-trick 6 s; the five-for 4 s");
{
  const g = game();
  let at = 2;
  // The ball's own cards: the batter named in the same read has a card of his own after it (the three cards, below).
  const out = () => { g.add(0, ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }), batters({ striker: `h${at++}` })); const r = g.read(); return { ...r, all: r.cards, cards: r.cards.filter((c) => c.kind !== "new_batter") }; };
  const r1 = out();
  ok("one wicket: WICKET", said(r1.cards).length === 1 && r1.cards[0].kind === "wicket");
  ok("...and the batter named with it: his card, after the wicket's", said(r1.all).join(" | ") === "wicket: Wicket / b A Bowler0 · H Batter0 0 (1) | new_batter: New batter / H Batter2 · In at No. 3", said(r1.all));
  const r2 = out();
  ok("two in two: still WICKET, and \"on a hat-trick\" is the board's tag, not a card",
     r2.cards.length === 1 && r2.cards[0].kind === "wicket" && r2.fresh.some((c) => c.moment?.kind === "hat_trick_ball"), said(r2.cards));
  const r3 = out();
  ok("three in three: HAT-TRICK, big, 6 s, the dismissal its line", r3.cards.length === 1 && r3.cards[0].kind === "hat_trick" && r3.cards[0].ms === SHOW_MS.long
     && /^b A Bowler0 · H Batter\d+ 0 \(1\)$/.test(r3.cards[0].body ?? ""), said(r3.cards));
  out();
  const r5 = out();
  const five = r5.cards[0];
  ok(`the fifth: one card, the biggest of the ball's ("${said(r5.cards).join(" | ")}")`, r5.cards.length === 1
     && (five.kind === "hat_trick" || five.kind === "five_wickets"), said(r5.cards));
  const facts = r5.fresh.filter((c) => c.moment?.kind === "bowler_wickets");
  ok("...the line says five wickets as a fact: 5 for 0", facts.length === 1 && facts[0].moment.wickets === 5 && facts[0].moment.runs === 0, r5.fresh.map((c) => c.moment));
  // A five-for on its own: the card's words.
  const lone = momentsFrom(facts, r5.fold, r5.fold);
  ok("FIVE WICKETS on its own: \"Five wickets / A Bowler0 5/0\", 4 s", lone.length === 1 && lone[0].title === "Five wickets" && lone[0].body === "A Bowler0 5/0"
     && lone[0].ms === SHOW_MS.short, said(lone));
}

group("11, 12. Innings closed, then the target");
{
  const g = game({ overs: 2 });
  for (let i = 0; i < 6; i++) g.add(0, ball({ value: 1 }));
  g.add(0, bowler({ bowler: "a1" }));
  g.read();
  for (let i = 0; i < 6; i++) g.add(0, ball({ value: 1 }));
  // The twelfth ball ends the innings by the Laws: the generator closes it with that read.
  let r = g.read();
  const first = deriveInnings(g.log.filter((e) => e.innings === 0));
  g.add(0, sealInnings(first));
  ok("...and the scorer's seal after it says nothing new", g.read().cards.length === 0);
  const closed = r.cards.find((c) => c.kind === "innings_closed");
  ok(`INNINGS CLOSED, big, 6 s: "${closed?.title} / ${closed?.body}"`, closed?.title === "Innings closed" && closed.body === "Home XI 12/0 (2 overs)"
     && closed.ms === SHOW_MS.long, said(r.cards));
  g.add(1, inningsStart({ battingTeam: "Away", bowlingTeam: "Home", squad: AWAY, bowlingSquad: HOME, overs: 2, target: 13 }));
  r = g.read();
  ok("TARGET 13, from 2 overs, big, 6 s", said(r.cards).join() === "target: Target 13 / from 2 overs" && r.cards[0].ms === SHOW_MS.long, said(r.cards));
  g.add(1, batters({ striker: "a0", nonStriker: "a1" }), bowler({ bowler: "h0" }), ball({ value: 0 }));
  g.read();
  g.add(1, revision({ overs: 1, target: 8, reason: "rain" }));
  r = g.read();
  ok(`15. a revision: "${said(r.cards).join(" | ")}"`, r.cards.length === 1 && r.cards[0].kind === "revision" && r.cards[0].title === "Overs revised to 1"
     && r.cards[0].body === "Target 8 from 1 over", said(r.cards));
  g.add(1, penalty({ runs: 5, toBattingTeam: true }));
  r = g.read();
  ok("16. five penalty runs: to the side, never the boy", said(r.cards).join() === "penalty: 5 penalty runs / to Away XI", said(r.cards));
  g.add(1, penalty({ runs: 5, toBattingTeam: false }));
  r = g.read();
  ok("...and to the fielding side", said(r.cards).join() === "penalty: 5 penalty runs / to Home XI", said(r.cards));
  g.add(1, playStopped({ reason: "rain", note: "a note the page must never say" }));
  r = g.read();
  const stop = r.cards.find((c) => c.kind === "stopped");
  ok(`14. play stopped: held, the reason's word and the score, never the note ("${stop?.body}")`, stop?.size === SIZE.HELD && stop.ms === null
     && stop.title === "Play stopped" && /^rain · 0\.1 ov, 5\/0$/.test(stop.body ?? "") && !/note/.test(JSON.stringify(stop.body)), said(r.cards));
  ok("...and not again on the next read while it stays stopped", g.read().cards.length === 0);
}

group("13. The result: held");
{
  const res = momentsFrom([{ kind: "result", key: "result:m1", innings: 1, over: 0, ball: 0, text: "Away XI won by 5 wickets" }], null, { innings: [] });
  ok("the result line: held, its words", res.length === 1 && res[0].kind === "result" && res[0].size === SIZE.HELD && res[0].title === "Away XI won by 5 wickets");
}

group("17. A super over's first innings");
{
  const fold = { innings: [{ battingTeam: "Home" }, { battingTeam: "Away" }, { battingTeam: "Away", superOver: 1 }, { battingTeam: "Home", superOver: 1, target: 9, overs: 1 }] };
  const so = momentsFrom([{ kind: "innings_start", key: "e:so1", innings: 2, text: "" }], null, fold, { side });
  ok("SUPER OVER, Away XI to bat", said(so).join() === "super_over: Super over / Away XI to bat", said(so));
  const second = momentsFrom([{ kind: "innings_start", key: "e:so2", innings: 3, text: "" }], null, fold, { side });
  ok("...its second: the target", said(second).join() === "target: Target 9 / from 1 over", said(second));
}

group("The gap: more than six deliveries in one read cut to state, with no card");
{
  const g = game();
  for (let i = 0; i < GAP; i++) g.add(0, ball({ value: 4 }));
  ok(`${GAP} fours in one read: cards`, g.read().cards.length === GAP);
  for (let i = 0; i < GAP + 1; i++) g.add(0, ball({ value: i === 0 ? 6 : 4 }));
  const r = g.read();
  ok(`${GAP + 1} deliveries in one read: no card at all`, GAP === 6 && r.cards.length === 0, said(r.cards));
  const withResult = momentsFrom([...r.fresh, { kind: "result", key: "result:m", innings: 0, text: "Home XI won" }], null, r.fold);
  ok("...but the result that came with them is still its card: the state the board cuts to", said(withResult).join() === "result: Home XI won", said(withResult));
}

group("7, 9. The board's tags: Free hit, Hat-trick ball, until the next counted ball");
{
  const g = game();
  g.add(0, ball({ type: BALL_TYPE.NO_BALL, value: 0 }));
  let r = g.read();
  const tags = () => boardTags(r.fold.innings[0], deriveCommentary(g.log, { nameOf }), 0);
  ok("a no-ball: \"Free hit\"", tags().join() === "Free hit", tags());
  g.add(0, ball({ value: 1 }));
  r = g.read();
  ok("...gone after the free hit", tags().length === 0, tags());
  g.add(0, ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }), batters({ striker: "h2" }), ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }), batters({ striker: "h3" }));
  r = g.read();
  ok("two of his in two: \"Hat-trick ball\"", tags().join() === "Hat-trick ball", tags());
  g.add(0, ball({ type: BALL_TYPE.WIDE, value: 0 }));
  r = g.read();
  ok("...a wide neither makes nor breaks it: still", tags().join() === "Hat-trick ball", tags());
  g.add(0, ball({ value: 0 }));
  r = g.read();
  ok("...his next counted ball ends it", tags().length === 0, tags());
  ok("a finished innings has no tag", boardTags({ ...r.fold.innings[0], complete: true, freeHit: true }, [], 0).length === 0);
}

group("S1. Hat-trick ball only while that bowler is on, never through another's over");
{
  const g = game();
  for (let i = 0; i < 4; i++) g.add(0, ball({ value: 0 }));
  g.add(0, ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }), batters({ striker: "h2" }), ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }), batters({ striker: "h3" }));
  let r = g.read();
  const tags = () => boardTags(r.fold.innings[0], deriveCommentary(g.log, { nameOf }), 0);
  ok("two in two with the over's last two balls: between overs, no bowler on, no tag", tags().length === 0, tags());
  g.add(0, bowler({ bowler: "a1" }), ball({ value: 0 }), ball({ value: 1 }));
  r = g.read();
  ok("another bowler's over: no tag on any of his balls", tags().length === 0, tags());
  for (let i = 0; i < 4; i++) g.add(0, ball({ value: 0 }));
  g.add(0, bowler({ bowler: "a0" }));
  r = g.read();
  ok("the hat-trick bowler back on, his next ball not yet bowled: \"Hat-trick ball\"", tags().join() === "Hat-trick ball", tags());
  g.add(0, ball({ value: 0 }));
  r = g.read();
  ok("...and his next counted ball ends it", tags().length === 0, tags());
}

group("S5. Super over tied: held, \"another to follow\", never beside a result");
{
  const tied = { innings: [{ battingTeam: "Home" }, { battingTeam: "Away" },
    { battingTeam: "Home", superOver: 1, runs: 8, wickets: 0, balls: 6, complete: true, overs: 1 },
    { battingTeam: "Away", superOver: 1, runs: 8, wickets: 0, balls: 6, complete: true, overs: 1, target: 9 }] };
  const before = { innings: [tied.innings[0], tied.innings[1], tied.innings[2], { ...tied.innings[3], runs: 7, balls: 5, complete: false }] };
  const end = { kind: "innings_end", key: "i3:end", innings: 3, text: "" };
  const c = momentsFrom([end], before, tied, { side });
  const t = c.find((x) => x.kind === "super_over_tied");
  ok(`the pair level, none opened after it: SUPER OVER TIED, held (${said(c).join(" | ")})`, t?.size === SIZE.HELD && t.title === "Super over tied" && t.body === "Another to follow");
  ok("...not again on a later read", !momentsFrom([], tied, tied).some((x) => x.kind === "super_over_tied"));
  ok("...and not when the match's result comes with it (the result is that state)",
     !momentsFrom([end, { kind: "result", key: "result:m", innings: 3, text: "Match tied" }], before, tied).some((x) => x.kind === "super_over_tied"));
}

group("N5. A family's screen: a card about another boy keeps its title, drops the line that names him");
{
  const g = game();
  for (let i = 0; i < 6; i++) g.add(0, ball({ value: 6 }));
  g.add(0, bowler({ bowler: "a1" }));
  g.read();
  g.add(0, ball({ value: 1 }), ball({ value: 6 }), ball({ value: 4 }));
  const r0 = g.read();
  g.add(0, ball({ value: 4 }));
  const fold = deriveMatch(g.log);
  const fresh = deriveCommentary(g.log, { nameOf }).filter((c) => c.key.startsWith(`e:${g.log[g.log.length - 1].id}`));
  const mine = momentsFrom(fresh, r0.fold, fold, { focus: ["h0", "h1"] });
  ok("his family (both of the stand): FIFTY with its line", mine[0]?.kind === "fifty" && mine[0].body === "H Batter0 · 50 off 9", said(mine));
  const other = momentsFrom(fresh, r0.fold, fold, { focus: ["h5"] });
  ok("another boy's family: FIFTY, and no line naming him", other.length === 1 && other[0].kind === "fifty" && other[0].body === null && other[0].title === "Fifty", said(other));
  const half = momentsFrom(fresh, r0.fold, fold, { focus: ["h0"] });
  // Review R1: the merged card keeps the line it shows (his fifty, naming only him), not the stand's it outranked.
  ok("...h0's own family, the ball also the stand's fifty with h1: his own line stays, it names only him",
     half[0]?.kind === "fifty" && half[0].body === "H Batter0 · 50 off 9" && half[0].about?.join() === "h0", said(half));
  ok("...and h1's family, whose boy is only in the stand: the title, no line (it names h0)",
     momentsFrom(fresh, r0.fold, fold, { focus: ["h1"] })[0]?.body === null);
  ok("no focus (staff, public): the line as ever", momentsFrom(fresh, r0.fold, fold)[0]?.body === "H Batter0 · 50 off 9");
  const w = game();
  w.add(0, ball({ value: 2 }), ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }));
  const wf = deriveMatch(w.log);
  const wl = deriveCommentary(w.log, { nameOf }).filter((c) => c.kind === "wicket");
  ok("his own boy out: his name and figures, not the dismissal that names the bowler",
     momentsFrom(wl, null, wf, { focus: ["h0"] })[0]?.body === "H Batter0 2 (2)", said(momentsFrom(wl, null, wf, { focus: ["h0"] })));
  ok("another boy out: WICKET, no line", momentsFrom(wl, null, wf, { focus: ["h4"] })[0]?.body === null);
}

group("R1. A hat-trick on a family's screen: the dismissal only where it names his own boy, else the bowler's line");
{
  const g = game();
  let at = 2;
  for (let i = 0; i < 3; i++) g.add(0, ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }), batters({ striker: `h${at++}` }));
  const fold = deriveMatch(g.log);
  const lines = deriveCommentary(g.log, { nameOf });
  const third = lines.filter((c) => c.key.startsWith(lines.filter((x) => x.kind === "wicket")[2].key));
  const bowlerFamily = momentsFrom(third, null, fold, { focus: ["a0"] });
  ok("the bowler's family: HAT-TRICK with his own line, not the dismissal naming another boy", bowlerFamily[0]?.kind === "hat_trick"
     && bowlerFamily[0].body === "A Bowler0", said(bowlerFamily));
  const both = momentsFrom(third, null, fold, { focus: ["a0", "h3"] });
  ok("...a family of both: the dismissal, which names only theirs", both[0]?.body === "H Batter3 0 (1)", said(both));
  ok("...no focus: the dismissal as ever", /^b A Bowler0 · H Batter3 0 \(1\)$/.test(momentsFrom(third, null, fold)[0]?.body ?? ""), said(momentsFrom(third, null, fold)));
}

group("R2. A beat's spoken line on a family's screen: only where everyone it names is his");
{
  const g = game();
  g.add(0, ball({ value: 4 }));
  const r = g.read();
  const four = (focus) => momentsFrom(r.fresh, null, r.fold, { focus })[0];
  ok("no focus: the four carries its line to say", (four(null)?.line?.text ?? "").length > 0 && four(null).about?.join() === "h0,a0", four(null)?.about);
  ok("the batter's family: the bowler is not theirs, so just \"Four\"", four(["h0"])?.title === "Four" && four(["h0"]).line?.text === null);
  ok("...and a family of both: the line stays", four(["h0", "a0"])?.line?.text === four(null).line.text);
}

group("R3. A held card gives way to the result, and to play, never to a correction line");
{
  const tied = { key: "t", kind: "super_over_tied", size: SIZE.HELD, ms: null, title: "Super over tied", body: null, above: null, line: null };
  const res = { key: "r", kind: "result", size: SIZE.HELD, ms: null, title: "Match tied", body: null, above: null, line: null };
  ok("the result arrives with no ball: the tied card gives way", endsHeld(tied, [{ kind: "result" }], [res]));
  ok("a delivery ends it", endsHeld(tied, [{ kind: "ball" }], []));
  ok("a correction line does not", !endsHeld(tied, [{ kind: "correction" }], []));
  ok("the result on show is never displaced", !endsHeld(res, [{ kind: "ball" }], [res]));
  ok("nothing held on show: nothing to end", !endsHeld(null, [{ kind: "ball" }], [res]));
}

group("N6. A correction never fires a card: a line on a ball already drawn is none");
{
  const g = game();
  g.add(0, ball({ value: 4 }));
  const r = g.read();
  const seen = new Set(r.fresh.map(lineBall).filter(Boolean));
  const moved = [{ kind: "milestone", key: `${r.fresh.find((c) => c.kind === "four").key}#1`, innings: 0, moment: { kind: "batter_mark", player: "h0", mark: 50, balls: 30 } }];
  ok("a fifty moved onto a ball the page drew before: no card", momentsFrom(moved, r.fold, r.fold, { seen }).length === 0);
  ok("...the same line on a new ball is a card", momentsFrom(moved, r.fold, r.fold).length === 1);
}

group("N7. A revision written at the break, before the chase opens, is a card from its own figures");
{
  const rev = { kind: "revision", key: "e:rv", innings: 1, text: "", moment: { kind: "revision", overs: 16, target: 134 } };
  const c = momentsFrom([rev], { innings: [{ battingTeam: "Home" }] }, { innings: [{ battingTeam: "Home" }] });
  ok(`"Overs revised to 16 / Target 134 from 16 overs" (${said(c).join()})`, said(c).join() === "revision: Overs revised to 16 / Target 134 from 16 overs");
}

group("§5.3: the queue");
{
  const c = (kind, size) => ({ key: kind + Math.random(), kind, size, ms: 1, title: kind, body: null, above: null, line: null });
  const big = c("wicket", SIZE.BIG), four = c("four", SIZE.BEAT), six = c("six", SIZE.BEAT), held = c("stopped", SIZE.HELD);
  ok("a beat behind a big card on show is dropped", enqueue([], [four], big).length === 0);
  ok("a big card behind a big card waits", enqueue([], [c("fifty", SIZE.BIG)], big).length === 1);
  ok("a beat behind a beat waits", enqueue([], [six], four).length === 1);
  ok("a beat behind a waiting big card is dropped", enqueue([c("fifty", SIZE.BIG)], [four], null).length === 1);
  ok("a held card ends the queue: nothing after it waits", enqueue([], [held, c("fifty", SIZE.BIG), four], null).map((x) => x.kind).join() === "stopped");
  ok("...and what waited before it gives way", enqueue([c("fifty", SIZE.BIG)], [held], null).map((x) => x.kind).join() === "stopped");
  ok(`at most ${QUEUE_MAX} wait, the latest kept`, QUEUE_MAX === 3 && enqueue([], [1, 2, 3, 4, 5].map(() => c("fifty", SIZE.BIG)), null).length === 3);
}

console.log(`\n────────────────────────────────────────────────────\nMOMENTS: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
