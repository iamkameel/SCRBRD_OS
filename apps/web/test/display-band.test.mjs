// Redesign slice 23, the ground display (DESIGN_DIRECTION_SLICES §8; Kameel,
// 9 Dec, Q3: "One panel, Stitch's top band"):
//
//   1. The same match: the display's sentence is the public page's for the
//      same read, in each state (both are public/reads.js storyCard()); a
//      chase is "Need 24 off 16" beside the total, as on every scoreboard.
//   2. Before the first ball: both sides, the card's words, and "The board
//      opens with the first ball."
//   3. The band: CRR; RRR and its direction in a chase; par with its margin
//      where par applies; a super over's block and the umpires' revisions as
//      a note (display/data.js bandOf()).
//   4. CRI-1.8's par estimate (Kameel, 23 Oct; "leave it as shipped"),
//      labelled, only where par defines one; no other percentage. Stitch's
//      own win-probability widget stays parked (9 Dec, Q3).
//
//   node --import ./tools/register-jsx.mjs apps/web/test/display-band.test.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { sealInnings, deriveInnings } from "@scrbrd/scoring";
import { publicStory, storyCard } from "../src/public/reads.js";
import { foldable } from "../src/public/publicLog.js";
import { DisplayView } from "../src/display/DisplayView.jsx";
import { bandOf, displayState, parOf, trackOf } from "../src/display/data.js";
import { teamOf } from "../src/lib/matchCentre.js";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { console.log(`${c ? "✓" : "✗"} ${n}${c || !d ? "" : `\n    ${typeof d === "string" ? d : JSON.stringify(d)}`}`); if (c) pass++; else fail++; };
const group = (t) => console.log(`\n${t}`);

// ── A public log, as /api/public/matches/:id/log sends it: pseudonyms and labels ──
const H = Array.from({ length: 11 }, (_, i) => ({ id: `h${String(i).padStart(11, "0")}`, label: i === 0 ? "D Erasmus" : "Batter" }));
const K = Array.from({ length: 11 }, (_, i) => ({ id: `k${String(i).padStart(11, "0")}`, label: "Bowler" }));
const people = { [H[0].id]: "D Erasmus" };
let seq = 0;
const ev = (o, innings = 0) => ({ innings, seq: ++seq, id: `e${String(seq).padStart(15, "0")}`, clientTs: 1_790_000_000_000 + seq * 1000, ...o });
const head = (status) => ({ id: "m23", homeLabel: "Hilton College 1XI", homeCode: "HIL", homeTeam: "1XI", awayLabel: "Kearsney College 1XI",
  awayOnPlatform: false, awayTeam: null, status, startsAt: "2026-09-26T07:30:00.000Z", ground: "Main Oval", overs: 5, format: "T5" });
const open0 = () => [
  ev({ kind: "innings_start", battingTeam: "1XI", bowlingTeam: "Kearsney College 1XI", teamKey: "1XI", bowlingTeamKey: "Kearsney College 1XI",
    squad: H, bowlingSquad: K, overs: 5 }),
  ev({ kind: "batters", striker: H[0].id, nonStriker: H[1].id }), ev({ kind: "bowler", bowler: K[0].id })];
/** `runs` a ball for `n` legal balls of innings `inn`, the bowlers turning about. */
const balls = (n, runs, inn = 0, bat = H, bowl = K) => {
  const out = [];
  for (let k = 0; k < n; k++) {
    if (k && k % 6 === 0) out.push(ev({ kind: "bowler", bowler: bowl[(k / 6) % 2].id }, inn));
    out.push(ev({ kind: "ball", type: "run", value: runs[k % runs.length], striker: bat[0].id, nonStriker: bat[1].id, bowler: bowl[Math.floor(k / 6) % 2].id }, inn));
  }
  return out;
};
const sealed = (evs) => {
  const end = sealInnings(deriveInnings(foldable(evs, people)), "overs");
  return [...evs, ev({ ...end, kind: end.kind }, 0)];
};
// Hilton 30 off five overs (one a ball), sealed: Kearsney need 31.
const first = () => sealed([...open0(), ...balls(30, [1])]);
const chaseOpen = () => [
  ev({ kind: "innings_start", battingTeam: "Kearsney College 1XI", bowlingTeam: "1XI", teamKey: "Kearsney College 1XI", bowlingTeamKey: "1XI",
    squad: K, bowlingSquad: H, overs: 5, target: 31 }, 1),
  ev({ kind: "batters", striker: K[0].id, nonStriker: K[1].id }, 1), ev({ kind: "bowler", bowler: H[0].id }, 1)];

const STATES = {
  "before the first ball": { status: "upcoming", events: () => [] },
  "a first innings": { status: "live", events: () => [...open0(), ...balls(14, [2, 1, 0])] },
  "the innings break": { status: "live", events: () => first() },
  "a chase": { status: "live", events: () => [...first(), ...chaseOpen(), ...balls(14, [1, 0], 1, K, H)] },
  "play stopped": { status: "live", events: () => [...open0(), ...balls(8, [1]), ev({ kind: "play_stopped", reason: "rain", at: Date.parse("2026-09-26T09:32:00Z") })] },
  "the result": { status: "live", events: () => [...first(), ...chaseOpen(), ...balls(6, [6], 1, K, H)] },
};

/** The display as /display draws it for one read, its markup, and what the public page's card says for the same read. */
function drawn(status, events, { par = null, onClose = null } = {}) {
  const story = /** @type {any} */ (publicStory({ header: head(status), fold: {}, events, people }));
  const card = storyCard(story, null, Date.parse("2026-09-26T06:00:00Z"));
  const html = renderToStaticMarkup(h(DisplayView, { match: story.match, events: story.events, fold: {}, innings: story.played, result: story.result,
    settled: story.settled, commentary: story.commentary, ready: true, settings: { theme: "floodlit", dwell: "normal", reduceMotion: false },
    status: {}, par, card: onClose ? null : card, onClose }));
  return { story, card, html };
}
const unescape = (s) => s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
/** The text of the first element with this test id (no nested markup in the ones read here). */
const textOf = (html, id) => {
  const m = html.match(new RegExp(`data-testid="${id}"[^>]*>([^<]*)<`));
  return m ? unescape(m[1]) : null;
};
const plain = (html) => unescape(html.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

group("1. The same match: the display's sentence is the public page's, in each state but a chase");
for (const [label, { status, events }] of Object.entries(STATES).filter(([l]) => l !== "a chase")) {
  seq = 0;
  const { card, html } = drawn(status, events());
  const shown = textOf(html, "display-sentence");
  const want = [card.sentence.text, label === "before the first ball" ? card.soon : null].filter(Boolean).join(" · ");
  ok(`${label}: "${shown}" (${card.sentence.state})`, shown != null && shown === want, { shown, want });
}
{
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "src", "public", "PublicMatch.jsx"), "utf8");
  ok("the public page's card is storyCard()'s too, and it makes no card of its own", /storyCard\(/.test(src) && !/cardModel\(/.test(src));
}
{
  seq = 0;
  const { html } = drawn("live", STATES["a chase"].events());
  ok("a chase is said beside the total, in the scoreboard's words: \"Need 24 off 16\" (TV_GRAPHICS §9)", textOf(html, "display-state") === "Need 24 off 16", textOf(html, "display-state"));
  ok("...and once: no sentence over it says it again", textOf(html, "display-sentence") === null && (plain(html).match(/need 24/gi) ?? []).length === 1);
}

group("2. Before the first ball");
{
  seq = 0;
  const { html } = drawn("upcoming", []);
  ok("both sides, large (the board's pre-first-ball mark)", /data-pre="true"/.test(html) && /Hilton College 1XI/.test(html) && /Kearsney College 1XI/.test(html));
  ok("where and when, in the card's words: \"Starts at 09:30 · Main Oval\"", /^Starts at 09:30 · Main Oval/.test(textOf(html, "display-sentence") ?? ""), textOf(html, "display-sentence"));
  ok("...and \"The board opens with the first ball.\"", textOf(html, "display-opens") === "The board opens with the first ball.");
  ok("no total, no band, no figure yet", !/display-total|display-band/.test(html));
}

group("3. The band");
{
  seq = 0;
  const { story } = drawn("live", STATES["a first innings"].events());
  const state = displayState({ match: story.match, innings: story.played });
  // 14 balls of 2, 1, 0: 15 runs. CRR 6.43. No par report: no par figure.
  const b = bandOf(state, parOf({ state, events: story.events, fold: {}, report: null }), null);
  ok(`a first innings with no par: CRR alone (${JSON.stringify(b?.figures)})`, b?.figures.length === 1 && b.figures[0].label === "CRR" && b.figures[0].figure === "6.43" && b.note === null);
  // The ground's par for this position: 10, so 5 ahead.
  const report = { at: { innings: 0, balls: 14, wickets: 0, overs: 5, stops: 0 }, venue: { par: 40, n: 9, range: { low: 20, high: 60 }, parAt: 10, sufficient: true } };
  const par = parOf({ state, events: story.events, fold: {}, report });
  const track = trackOf(state, par, teamOf(story.match, state.inn).short);
  const bp = bandOf(state, par, track);
  const pf = bp?.figures.find((f) => f.key === "par");
  ok(`...with par: "Par 10 · +5", the rate track's own figures (${JSON.stringify(pf)})`, pf?.label === "Par" && pf.figure === "10" && pf.note === "+5"
     && track?.from.text === pf.figure && track?.gap === pf.note);
  const { html } = drawn("live", STATES["a first innings"].events(), { par: report });
  ok("...drawn in the band, labelled", /data-testid="display-band-par"/.test(html) && /data-testid="display-band-crr"/.test(html) && />Par</.test(html) && />CRR</.test(html));
}
{
  seq = 0;
  const { story, html } = drawn("live", STATES["a chase"].events());
  const state = displayState({ match: story.match, innings: story.played });
  const par = parOf({ state, events: story.events, fold: {}, report: null });
  const b = bandOf(state, par, trackOf(state, par, null));
  const rrr = b?.figures.find((f) => f.key === "rrr");
  // 7 off 14 (1, 0 …): CRR 3.00; 24 off 16: RRR 9.00, and climbing from 6.20 at the start.
  ok(`a chase: CRR 3.00 and RRR 9.00 (${JSON.stringify(b?.figures)})`, b?.figures.map((f) => `${f.label} ${f.figure}`).join() === "CRR 3.00,RRR 9.00");
  ok(`...the required rate's direction once two overs are bowled: "${rrr?.note}"`, rrr?.note === "climbing");
  ok("...in the band", /data-testid="display-band-rrr"/.test(html) && /data-testid="display-band-crr"/.test(html));
  ok("...and no second line repeating it (the state says the chase)", !/data-testid="display-sub"/.test(html));
}
{
  seq = 0;
  const { story } = drawn("live", STATES["play stopped"].events());
  const state = displayState({ match: story.match, innings: story.played });
  const b = bandOf(state, null, null);
  ok(`play stopped: the band says nothing of why, and "Play stopped" is the sentence's (${JSON.stringify(b)})`, b?.note === null && !/rain|hurt|injur/i.test(JSON.stringify(b)));
}

group("4. CRI-1.8's par estimate, labelled, only where par defines one; no other percentage");
{
  seq = 0;
  const evs = STATES["a first innings"].events();
  const report = { at: { innings: 0, balls: 14, wickets: 0, overs: 5, stops: 0 }, venue: { par: 40, n: 9, range: { low: 20, high: 60 }, parAt: 10, sufficient: true } };
  const pub = drawn("live", evs, { par: report });
  const est = textOf(pub.html, "display-estimate");
  ok(`a par report that makes an estimate: on /display, labelled, the sides by name only: "${est}"`,
     /^Par estimate: \S.* \d+% · \S.* \d+%$/.test(est ?? "") && !/Erasmus|Batter|Bowler/.test(est ?? ""), est);
  const pcts = plain(pub.html).match(/\d+\s?%/g) ?? [];
  ok(`...and the only percentages on it are the estimate's two (${pcts.join(", ")})`, pcts.length === 2 && pcts.every((p) => (est ?? "").includes(p)));
  ok("...under the band, as before slice 23", pub.html.indexOf('data-testid="display-band"') < pub.html.indexOf('data-testid="display-estimate"'));
  seq = 0;
  const big = drawn("live", STATES["a first innings"].events(), { par: report, onClose: () => {} });
  ok("...the signed-in big screen says the same line", textOf(big.html, "mc-bigscreen-estimate") === est);
  for (const [label, { status, events }] of Object.entries(STATES)) {
    seq = 0;
    const t = plain(drawn(status, events()).html);
    ok(`${label}, no par: no estimate and no percentage`, !/estimate/i.test(t) && !/\d\s?%/.test(t), t.slice(0, 200));
  }
}

console.log(`\nDISPLAY BAND: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
