/**
 * The scorer's home as a day sheet (R0: ROLE_DASHBOARDS_v1.1 §3D, §4, §9):
 * the order of its sections and which show in each state; what goes on the
 * P0 card and what does not; the board drawn from the phone's own log with no
 * player named; the finished Pilot Matches kept as a sandbox; the week; the
 * start entry's words. Hand-built logs and rows, no DOM, no database, no clock.
 *
 * The browser walk (tools/smoke-browser-scorer-home.mjs) holds the screen to this.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/scorer-day.test.mjs
 */
import { readFileSync } from "node:fs";
import { inningsStart, batters, bowler, ball, BALL_TYPE } from "@scrbrd/scoring";
import {
  SECTION_ORDER, SANDBOX_WORDS, WEEK_DAYS, boardOfLog, finishedPilots, homeSections, nowItems, p0Items, scoreLine, startWords, weekOf,
  lastRecord, liveOffPhone, recordWords, phoneCardMatch, splitNow,
} from "../src/lib/scorerDay.js";
import { cardModel } from "../src/lib/matchCard.js";
import { homeRow, scoredOf } from "../src/lib/boardOfLog.js";
import { summarise } from "../src/lib/practice.js";
import { heldByMatch, pendingByMatch } from "../src/lib/deviceMatches.js";
import { abandonCode, callOffReady, callOffWaitWords, pilotStateWords, pilotUuid } from "../src/lib/pilot.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);

const NOW = Date.parse("2026-11-12T08:00:00Z");               // Thursday 10:00 SA
const T0 = Date.parse("2026-11-12T07:00:00Z");
const SQ_A = ["a1", "a2", "a3"].map((id) => ({ id, name: `Alpha ${id}` }));
const SQ_B = ["b1", "b2", "b3"].map((id) => ({ id, name: `Bravo ${id}` }));
const runs = (n, i = 0) => ball({ innings: i, type: BALL_TYPE.RUN, value: n, clientTs: T0 });
/** A log of one innings in play: the openers, the bowler, and these runs. */
const log = (...rs) => [[
  inningsStart({ innings: 0, battingTeam: "Hilton U13B", bowlingTeam: "Kearsney U13B", squad: SQ_A, bowlingSquad: SQ_B, overs: 20, clientTs: T0 }),
  batters({ innings: 0, striker: "a1", nonStriker: "a2", clientTs: T0 }),
  bowler({ innings: 0, bowler: "b1", clientTs: T0 }),
  ...rs.map((r) => runs(r)),
], []];

group("The sections, in the order the day happens");
{
  ok("the order is P0, today's match, Now, Start, the last match's record, Pilot Matches, This week", SECTION_ORDER.join() === "p0,today,now,start,record,pilots,week", SECTION_ORDER);
  ok("the record only after a match this phone finished", !homeSections({}).includes("record") && homeSections({ record: true }).join() === "now,start,record");
  const none = homeSections({});
  ok("nothing applies: Now (its empty state) and Start only", none.join() === "now,start", none);
  ok("a P0 item puts the card first", homeSections({ p0: 1 })[0] === "p0");
  ok("no P0 item, no card", !homeSections({ p0: 0 }).includes("p0"));
  ok("Pilot Matches when this account may send them, though none exists yet", homeSections({ pilotOffer: true }).join() === "now,start,pilots");
  ok("...or when one is on this phone or the server, whatever the switch says now", homeSections({ pilotsKnown: 2 }).includes("pilots"));
  ok("...and not for a scorer with no Pilot Match and no grant", !homeSections({ pilotOffer: false, pilotsKnown: 0 }).includes("pilots"));
  ok("This week when he has a fixture in it", homeSections({ week: 1, weekRead: "ok" }).at(-1) === "week");
  ok("...not when the read answered none", !homeSections({ week: 0, weekRead: "empty" }).includes("week") && !homeSections({ week: 0, weekRead: "ok" }).includes("week"));
  for (const st of ["loading", "failed", "forbidden", "disabled", "partial", "stale"]) {
    ok(`...but when the read is ${st}, it stays and says so (never drawn as none)`, homeSections({ week: 0, weekRead: st }).includes("week"));
  }
  const all = homeSections({ p0: 2, today: 1, pilotOffer: true, week: 3, weekRead: "ok", record: true });
  ok("his match today comes before Now, whatever is left on the phone", homeSections({ today: 1 }).join() === "today,now,start");
  ok("everything at once keeps the order", all.join() === SECTION_ORDER.join(), all);
  ok("each list is a subsequence of the order", [none, all, homeSections({ p0: 1, week: 1, weekRead: "ok" })]
    .every((l) => l.every((k, i) => i === 0 || SECTION_ORDER.indexOf(l[i - 1]) < SECTION_ORDER.indexOf(k))));
}

group("The board, from the phone's own log, with no player named");
{
  const b = boardOfLog(log(1, 4, 0, 6), { curIn: 0, overs: 20 });
  ok("the innings in play: its side, its total, its wickets, its overs", b && b.team === "Hilton U13B" && b.total === 11 && b.wickets === 0 && b.overs === "0.4", b);
  ok("...the over as the board's chips", JSON.stringify(b?.thisOver) === JSON.stringify(["1", "4", "·", "6"]), b?.thisOver);
  ok("...no batter, no bowler, no last wicket: nothing that names a child", b && !("batters" in b) && !("bowler" in b) && !("lastWicket" in b) && !("partnership" in b));
  ok("...and no typed name anywhere in it", !/Alpha|Bravo/.test(JSON.stringify(b)));
  const zero = boardOfLog(log(), { curIn: 0 });
  ok("an innings with no ball yet is 0 for 0 off 0.0: the real state, not a stand-in", zero && zero.total === 0 && zero.overs === "0.0", zero);
  ok("a log with no innings has no board (the screen says so)", boardOfLog([[], []]) === null);
  ok("a log that does not fold has no board, and does not throw", boardOfLog([[{ id: "e1" }, { id: "e2" }], []]) === null);
  ok("no log, no board", boardOfLog(null) === null && boardOfLog(undefined) === null);
}

group("Now: what this phone is part-way through");
{
  const fixtures = [{ matchId: "fx-1", title: "1XI v Kearsney", pending: 3, savedAt: NOW - 60e3, openable: true, match: { id: "fx-1" }, events: log(1), curIn: 0, overs: 20 }];
  const pilots = [
    { id: "pilot-aaaa", title: "Hilton U13B v Kearsney U13B", complete: false, savedAt: NOW - 10e3, log: { events: log(4), curIn: 0 }, meta: { match: { overs: 20 } } },
    { id: "pilot-bbbb", title: "Done v Dusted", complete: true, savedAt: NOW - 9e5, log: { events: log(1) } },
    { id: "pilot-cccc", title: "Set up v Unscored", complete: false, savedAt: NOW, log: { events: [[], []] } },
  ];
  const practices = [{ id: "practice-1", title: "Nets v Nets", complete: false, savedAt: NOW - 5e3, log: { events: log(2) } }];
  const pending = new Map([["pilot-aaaa", 2]]);
  const held = new Map([["fx-1", 1]]);
  const now = nowItems({ fixtures, pilots, practices, pending, held });
  ok("a fixture, an unfinished Pilot Match and an unfinished practice match; newest save first",
    now.map((i) => i.matchId).join() === "practice-1,pilot-aaaa,fx-1", now.map((i) => i.matchId));
  ok("a finished Pilot Match is not part-way through", !now.some((i) => i.matchId === "pilot-bbbb"));
  ok("a Pilot Match with nothing scored is not drawn as a session", !now.some((i) => i.matchId === "pilot-cccc"));
  ok("the Pilot Match's unsent events are the outbox's own count", now.find((i) => i.matchId === "pilot-aaaa").pending === 2);
  ok("a practice match has no outbox: nothing to send, ever", now.find((i) => i.matchId === "practice-1").pending === 0);
  ok("each has its board", now.every((i) => i.board && Number.isFinite(i.board.total)));
  const unread = nowItems({ pilots, pending: null, held: null });
  ok("an outbox that could not be read is null, never 0", unread.find((i) => i.matchId === "pilot-aaaa").pending === null
    && unread.find((i) => i.matchId === "pilot-aaaa").held === null);
  ok("nothing on the phone: nothing drawn (Now says so)", nowItems({}).length === 0);
}

group("P0: only what applies, in the brief's order");
{
  const it = (o) => ({ key: o.matchId, kind: "fixture", title: o.matchId, pending: 0, held: 0, openable: true, ...o });
  const none = p0Items([it({ matchId: "a" }), it({ matchId: "b", kind: "pilot" })], { device: "dev-me", at: NOW });
  ok("everything sent, nobody else holding, nothing held: no P0 at all", none.length === 0, none);
  ok("an unread outbox is not a P0 (it is said on the Now row)", p0Items([it({ matchId: "a", pending: null, held: null })]).length === 0);
  const now = [
    it({ matchId: "fx-held", held: 2 }),
    it({ matchId: "fx-lease" }),
    it({ matchId: "fx-queue", pending: 4 }),
    it({ matchId: "pilot-lease", kind: "pilot" }),
    it({ matchId: "pilot-lapsed", kind: "pilot" }),
    it({ matchId: "pilot-mine", kind: "pilot" }),
    it({ matchId: "fx-closed", pending: 5, openable: false }),
  ];
  const fixtureStates = new Map([["fx-lease", "held_other"], ["fx-queue", "held_here"], ["fx-held", "not_started"]]);
  const pilotSessions = new Map([
    ["pilot-lease", { holderDevice: "dev-other", leaseUntil: new Date(NOW + 60e3).toISOString() }],
    ["pilot-lapsed", { holderDevice: "dev-other", leaseUntil: new Date(NOW - 60e3).toISOString() }],
    ["pilot-mine", { holderDevice: "dev-me", leaseUntil: new Date(NOW + 60e3).toISOString() }],
  ]);
  const p0 = p0Items(now, { fixtureStates, pilotSessions, device: "dev-me", at: NOW });
  ok("the order: not yet sent, then held elsewhere, then held for him", p0.map((x) => x.kind).join() === "queue,lease,lease,lease,held", p0.map((x) => x.kind));
  ok("the queue counts what the outbox counts", p0[0].matchId === "fx-queue" && /^4 to send/.test(p0[0].label), p0[0]);
  ok("a fixture another device holds is a lease conflict", p0.some((x) => x.kind === "lease" && x.matchId === "fx-lease" && /Another device/.test(x.label)));
  ok("this device holding it is not", !p0.some((x) => x.kind === "lease" && x.matchId === "fx-queue"));
  ok("a Pilot Match another phone holds, its lease live", p0.some((x) => x.matchId === "pilot-lease" && x.why === "pilot_active"));
  ok("...and one whose lease lapsed: take over on the pad", p0.some((x) => x.matchId === "pilot-lapsed" && x.why === "pilot_lapsed" && /take over/.test(x.note)));
  ok("this phone holding its own Pilot Match is no conflict", !p0.some((x) => x.matchId === "pilot-mine"));
  ok("held events wait on him, counted", p0.some((x) => x.kind === "held" && x.matchId === "fx-held" && /^2 held/.test(x.label)));
  ok("a match he may no longer open is not offered as a P0 door", !p0.some((x) => x.matchId === "fx-closed"));
  ok("with the server's sessions unread, no Pilot Match is called a conflict", p0Items(now, { pilotSessions: null, device: "dev-me", at: NOW })
    .every((x) => !x.matchId.startsWith("pilot-")));
  ok("every P0 item names its match and says what to do", p0.every((x) => x.title && x.label && x.note));
  ok("no P0 word is a bare count or a colour: each is a sentence", p0.every((x) => /[a-z]/.test(x.label)));
}

group("The outbox, counted per match: unsent and held apart");
{
  const keys = ["pilot-x:dev-a:evt:000000001", "pilot-x:dev-a:evt:000000002", "pilot-x:dev-a:held:000000003", "pilot-x:dev-b:held:000000001",
                "m1:dev-a:meta", "m1:dev-a:sent:k1", "m1:dev-a:held:000000004"];
  const p = pendingByMatch(keys, "dev-a"), h = heldByMatch(keys, "dev-a");
  ok("a Pilot Match's outbox is counted by its id", p.get("pilot-x") === 2);
  ok("held keys are counted apart, this device's only", h.get("pilot-x") === 1 && h.get("m1") === 1);
  ok("meta and sent keys are neither", !p.has("m1"));
}

group("Pilot Matches: finished ones are kept as a sandbox; nothing promotes");
{
  const phone = [
    { id: "pilot-11111111-1111-4111-8111-111111111111", title: "A v B", complete: true, savedAt: NOW - 1e3, lines: [{ team: "A", runs: 84, wickets: 3, balls: 72 }] },
    { id: "pilot-22222222-2222-4222-8222-222222222222", title: "C v D", complete: false, savedAt: NOW },
  ];
  const server = [
    { id: "11111111-1111-4111-8111-111111111111", status: "finished", sides: [{ display_name: "A" }, { display_name: "B" }] },
    { id: "33333333-3333-4333-8333-333333333333", status: "abandoned", endedAt: new Date(NOW - 5e3).toISOString(), sides: [{ display_name: "E" }, { display_name: "F" }] },
    { id: "44444444-4444-4444-8444-444444444444", status: "live", sides: [{ display_name: "G" }, { display_name: "H" }] },
  ];
  const rows = finishedPilots(phone, server, pilotUuid);
  ok("the phone's finished match, and the server's abandoned one it lacks; not the one in progress, not a live one",
    rows.map((r) => r.title).join() === "A v B,E v F", rows.map((r) => r.title));
  ok("one row per match: the server's copy of a phone's match is not drawn twice", rows.filter((r) => r.title === "A v B").length === 1);
  ok("the phone's opens; the server's says where it is", rows[0].onPhone === true && rows[1].onPhone === false);
  ok("its own score, from its own log", scoreLine(rows[0].lines[0]) === "A 84/3 (12.0 ov)");
  ok("with the server unread, the phone's alone", finishedPilots(phone, null, pilotUuid).length === 1);
  ok("a match the server called off is drawn called off", finishedPilots(phone, [{ ...server[0], status: "abandoned" }], pilotUuid)[0].status === "abandoned");
  ok("...and one called off on this phone, not yet heard back, is Calling off…, never Called off (S1)",
    finishedPilots([{ ...phone[0], meta: { pilot: { callOff: { code: "weather", at: NOW } } } }], null, pilotUuid)[0].words === "Calling off…");
  ok("the server's status ranks first (N1): SCRBRD finished it though this phone has a call-off",
    finishedPilots([{ ...phone[0], meta: { pilot: { callOff: { code: "weather", at: NOW } } } }], [{ ...server[0], status: "finished" }], pilotUuid)[0].words === "Finished");
  ok("...a plain finish is finished", rows[0].status === "finished");
  ok("three words, the server's status first: In progress, Finished, Called off",
    pilotStateWords({ serverStatus: "live" }) === "In progress" && pilotStateWords({ serverStatus: "finished" }) === "Finished"
    && pilotStateWords({ serverStatus: "abandoned", complete: true }) === "Called off");
  ok("...then this phone's: what SCRBRD said before, then a call-off not yet on SCRBRD (Calling off…, S1), then the pad's own end",
    pilotStateWords({ meta: { pilot: { callOff: { code: "light" } } }, complete: true }) === "Calling off…" && pilotStateWords({ meta: { pilot: { callOff: { code: "light" }, abandoned: true } } }) === "Called off" && pilotStateWords({ meta: { pilot: { callOff: { code: "light" }, finished: true } } }) === "Finished"
    && pilotStateWords({ complete: true }) === "Finished" && pilotStateWords({}) === "In progress");
  ok("the stop's reason is kept as the server's code", abandonCode("rain") === "weather" && abandonCode("bad_light") === "light"
    && abandonCode("wet_ground") === "ground" && abandonCode("other") === "other" && abandonCode(undefined) === "other");
  ok("the words: kept as a sandbox, counted in no figure", /sandbox/.test(SANDBOX_WORDS.kept) && /no figure, standing or record/.test(SANDBOX_WORDS.why));
  ok("nothing finished: the empty state says what a finished one will be", /No finished Pilot Match yet/.test(SANDBOX_WORDS.empty));
  const view = readFileSync(new URL("../src/views/ScorerHomeView.jsx", import.meta.url), "utf8");
  ok("the screen has no promote action (promotion is R1)", !/promot/i.test(view.replace(/\/\/.*$|\/\*[\s\S]*?\*\/|\{\/\*[\s\S]*?\*\/\}/gm, "")));
  ok("...and no sponsor slot: a work mode (§7.1)", !/sponsor/i.test(view.replace(/\/\/.*$|\/\*[\s\S]*?\*\/|\{\/\*[\s\S]*?\*\/\}/gm, "")));
  ok("...and no KPI tile", !/KPICard|\bkpi/i.test(view));
  ok("...and the board is the one Board component", /import \{ Board \} from "\.\.\/ui\/board\.jsx"/.test(view));
}

group("Review S1, S3, S5, S6: nothing of a match left unsaid; nothing of a name handed over");
{
  const fin = (o = {}) => ({ id: "pilot-f", title: "F v G", complete: true, savedAt: NOW, hasEvents: true, board: { team: "F", total: 9, wickets: 1, overs: "1.0", thisOver: [] }, ...o });
  const gone = nowItems({ pilots: [fin({ meta: { pilot: { finished: true } } })], pending: new Map(), held: new Map() });
  ok("a finished Pilot Match with everything sent is not on Now", gone.length === 0);
  const balls = nowItems({ pilots: [fin()], pending: new Map([["pilot-f", 2]]), held: new Map() });
  ok("S1: finished, but two still to send: on Now, and a P0 queue item", balls.length === 1 && p0Items(balls).some((x) => x.kind === "queue"));
  const held = nowItems({ pilots: [fin()], pending: new Map(), held: new Map([["pilot-f", 1]]) });
  ok("S1: finished, one held: a P0 held item", p0Items(held).some((x) => x.kind === "held"));
  const unread = nowItems({ pilots: [fin()], pending: null, held: null });
  ok("S1: finished, its outbox unreadable: kept on Now (Could not count), not dropped", unread.length === 1 && unread[0].pending === null);
  const calling = nowItems({ pilots: [fin({ meta: { pilot: { callOff: { code: "weather", at: NOW, sealId: "s1" } } } })], pending: new Map(), held: new Map() });
  ok("S1: finished, its call-off not yet on SCRBRD: a P0 'Calling off' item", p0Items(calling).some((x) => x.kind === "calloff" && /Calling off/.test(x.label)));
  ok("...and once SCRBRD has it, none", nowItems({ pilots: [fin({ meta: { pilot: { callOff: { code: "weather" }, abandoned: true } } })], pending: new Map(), held: new Map() }).length === 0);
  ok("...a finished match is no lease conflict", !p0Items(calling, { pilotSessions: new Map([["pilot-f", { holderDevice: "dev-other", leaseUntil: new Date(NOW + 6e4).toISOString() }]]), device: "dev-me", at: NOW })
    .some((x) => x.kind === "lease"));
  const lost = nowItems({ pilots: [{ id: "pilot-x", title: "X v Y", complete: false, logError: true, savedAt: NOW }], pending: new Map(), held: new Map() });
  ok("S5: a Pilot Match whose log could not be read is an error item, never dropped", lost.length === 1 && lost[0].error === true && lost[0].board === null);
  ok("...said on the P0 card", p0Items(lost).some((x) => x.kind === "unread"));
  const w = p0Items([], { failures: [{ id: "pilot-w", what: "the call-off", title: "W v Z" }] });
  ok("S3: a record write that did not save is a P0 item that says what", w.length === 1 && w[0].kind === "write" && /the call-off/.test(w[0].note) && w[0].title === "W v Z");
  ok("...after the rest, in the order", p0Items(balls, { failures: [{ id: "pilot-w", what: "x" }] }).map((x) => x.kind).join() === "queue,write");
  ok("N5: while the grant is unknown the button says Start a match", startWords(null, true).action === "Start a match");
  // Re-check 1: a call-off makes the match over, in either innings.
  const firstOnly = { events: log(4), curIn: 0 };
  ok("a first-innings call-off is over: summarise() says complete", summarise({ pilot: { callOff: { code: "weather", at: NOW } } }, firstOnly).complete === true
    && summarise({ pilot: {} }, firstOnly).complete === false);
  const calledOffRow = homeRow("pilot-c", { pilot: { callOff: { code: "weather" }, abandoned: true }, match: { overs: 5 } }, firstOnly,
    summarise({ pilot: { callOff: { code: "weather" } } }, firstOnly));
  ok("...and once SCRBRD has it, the home has nothing of it on Now", nowItems({ pilots: [{ ...calledOffRow, title: "C v D" }], pending: new Map(), held: new Map() }).length === 0);
  const unsentRow = homeRow("pilot-c", { pilot: { callOff: { code: "weather" } }, match: { overs: 5 } }, firstOnly, summarise({ pilot: { callOff: { code: "weather" } } }, firstOnly));
  const unsentNow = nowItems({ pilots: [{ ...unsentRow, title: "C v D" }], pending: new Map(), held: new Map() });
  ok("...while its call-off is unsent it is a P0 'Calling off' item, marked over (the home keeps it off Now)",
    unsentNow.length === 1 && unsentNow[0].finished === true && p0Items(unsentNow).some((x) => x.kind === "calloff"));
  ok("re-check 1: a record saved before its first log save is no read error", homeRow("pilot-n", { pilot: {} }, null, { title: "N", lines: [], complete: false, savedAt: NOW }, { logSaved: false }).logError === false
    && homeRow("pilot-n", { pilot: {} }, null, { title: "N", lines: [], complete: false, savedAt: NOW }, { logSaved: true }).logError === true);
  // S6: what a store hands the home holds no name, and the home and its lib take none.
  const row = homeRow("pilot-h", { pilot: { roster: { slots: { s1: { name: "Golf One" } } }, slots: [], callOff: null }, players: [{ full_name: "Golf One" }], match: { overs: 1 } },
    { events: log(1, 2), curIn: 0, cfg: { squad1: SQ_A } }, { title: "Hilton U13B v Kearsney U13B", lines: [], complete: false, savedAt: NOW });
  ok("S6: a home row carries the board and the title, and no name of the log, the roster or the players",
    !/Alpha|Bravo|Golf/.test(JSON.stringify(row)) && row.board?.total === 3 && row.hasEvents === true && !("log" in row), JSON.stringify(row).slice(0, 200));
  const src = ["../src/views/ScorerHomeView.jsx", "../src/lib/scorerDay.js", "../src/lib/boardOfLog.js"].map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n");
  ok("S6: the home, scorerDay and boardOfLog read no roster, slot, squad, player or name field, and the home loads no log itself",
    !/\.roster\b|\.slots\b|\.squad|squad1|\.players\b|full_name|namesBody|restoreFromServer/.test(src.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, ""))
    && !/loadMatch|from "\.\.\/lib\/persist\.js"/.test(readFileSync(new URL("../src/views/ScorerHomeView.jsx", import.meta.url), "utf8")));
}

group("The call-off goes only after the seal it rests on (review B2)");
{
  // The window the review found: the seal emitted and the call-off saved in one tap, the outbox not yet holding the seal.
  ok("attached, nothing counted waiting, but the seal not yet in the outbox: not yet", !callOffReady({ attached: true, pending: 0, held: 0, seal: "unknown" }));
  ok("the seal queued: not yet", !callOffReady({ attached: true, pending: 1, held: 0, seal: "pending" }));
  ok("...queued, though the counts have not caught up: not yet", !callOffReady({ attached: true, pending: 0, held: 0, seal: "pending" }));
  ok("the seal held for a person: not yet", !callOffReady({ attached: true, pending: 0, held: 1, seal: "held" }));
  ok("the seal gone, but the phone does not hold the scoring: not yet", !callOffReady({ attached: false, pending: 0, held: 0, seal: "gone" }));
  ok("the seal gone, something else still to send: not yet", !callOffReady({ attached: true, pending: 2, held: 0, seal: "gone" }));
  ok("the seal on SCRBRD, nothing waiting, holding the scoring: now", callOffReady({ attached: true, pending: 0, held: 0, seal: "gone" }));
  ok("the waiting words name the real reason (N3)", /held list/.test(callOffWaitWords({ attached: true, held: 1 }))
    && /holds the scoring/.test(callOffWaitWords({ attached: false })) && /2 still to send/.test(callOffWaitWords({ attached: true, pending: 2 }))
    && /end of the innings/.test(callOffWaitWords({ attached: true, seal: "pending" })));
}

group("This week: the next seven days of his list");
{
  const at = (days, o = {}) => ({ match: { id: `d${days}`, status: "upcoming", startsAt: new Date(NOW + days * 864e5).toISOString(), ...o }, state: "not_started" });
  const items = [at(6), at(0), at(7), at(13), { match: { id: "live", status: "live", startsAt: new Date(NOW - 36e5).toISOString() }, state: "live" },
                 { match: { id: "nodate", status: "upcoming" }, state: "not_started" }];
  const { week, later } = weekOf({ items, shown: items }, NOW);
  ok(`within ${WEEK_DAYS} SA days, a live one, one with no date (it says so)`,
    week.map((i) => i.match.id).join() === "d6,d0,live,nodate", week.map((i) => i.match.id));
  ok("one still live on the record from a month ago is not this week's (lib/matchDay.js)", weekOf({ items: [], shown: [{ match: { id: "x", status: "live", startsAt: new Date(NOW - 30 * 864e5).toISOString() } }] }, NOW).week.length === 0);
  ok("the rest are counted, for the Match Centre", later === 2, later);
  ok("his order is kept (appointed first, as lib/scorerHome.js sorted it)", week[0].match.id === "d6");
  ok("none: none", weekOf({ items: [], shown: [] }, NOW).week.length === 0);
  // Kameel, 17 Dec 2026: the live match was under both Now and This week.
  const once = weekOf({ items, shown: items }, NOW, { above: new Set(["live", "d0"]) });
  ok("a fixture drawn above (Now's live card, a match on this phone) is not drawn again", once.week.map((i) => i.match.id).join() === "d6,nodate", once.week.map((i) => i.match.id));
  ok("...nor counted as later", once.later === 2, once.later);
}

group("Start: the pad's own setup, its words from what SCRBRD said");
{
  // Sentence case, and what happens said plainly, never a server's limit as a fault (Kameel, 17 Dec 2026).
  ok("granted and switched on: Start pilot match, sent live, team names only in public",
    startWords({ sync: true, granted: true }).action === "Start pilot match" && /score and team names only/.test(startWords({ sync: true, granted: true }).note));
  ok("switched off (as shipped): a practice match, and what happens to it, plainly",
    startWords({ sync: false, granted: false }).action === "Start practice match"
    && startWords({ sync: false }).note.endsWith("A practice match stays on this phone and isn't sent or counted."));
  ok("not granted: the same plain words, its own state", startWords({ sync: true, granted: false }).state === "not_granted"
    && startWords({ sync: true, granted: false }).note.endsWith("A practice match stays on this phone and isn't sent or counted."));
  ok("never asked and nothing remembered: not assumed", startWords(null).state === "unknown" && startWords(null).action === "Start practice match");
  ok("...no state presents the server as at fault", [{ sync: false }, { sync: true, granted: false }, null].every((st) =>
    !/could not be asked|not switched on|can't send|so this one/.test(startWords(st).note)));
  ok("still asking: says so", startWords(null, true).state === "loading" && /Checking/.test(startWords(null, true).note));
  ok("every state says what the setup asks: venue, both sides, their players", ["pilot", "off", "unknown"].every((k) =>
    /Venue/.test(startWords(k === "pilot" ? { sync: true, granted: true } : k === "off" ? { sync: false } : null).note)));
  ok("...and that the players' names are optional, by position (Q5)", ["pilot", "off", "unknown", "loading"].every((k) =>
    /names are optional/.test(startWords(k === "pilot" ? { sync: true, granted: true } : k === "off" ? { sync: false } : null, k === "loading").note)));
}

group("After a match: the plain record (§3.9), and Now's live fixture not on this phone");
{
  const id = (/** @type {string} */ s) => `${s}:x`;
  const ev = [[
    inningsStart({ innings: 0, battingTeam: "H", bowlingTeam: "K", squad: SQ_A, bowlingSquad: SQ_B, overs: 5, clientTs: T0 }),
    { ...runs(1), id: id("b1") }, { ...runs(4), id: id("b2") }, { ...runs(0), id: id("b3") },
    { kind: "void", innings: 0, target: id("b3"), reason: "wrong_ball", id: id("v1") },
  ], []];
  ok("the phone's log counted: balls less the one taken back, and the correction", scoredOf(ev).balls === 2 && scoredOf(ev).corrections === 1, scoredOf(ev));
  ok("...nothing to count is none, not a failure", scoredOf(null).balls === 0 && scoredOf([[], []]).corrections === 0);
  ok("a Pilot Match: balls, corrections, all sent", recordWords({ kind: "pilot", balls: 126, corrections: 2, pending: 0, held: 0 }) === "126 balls, 2 corrections, all sent");
  ok("...one of each in the singular", recordWords({ kind: "pilot", balls: 1, corrections: 1, pending: 0, held: 0 }) === "1 ball, 1 correction, all sent");
  ok("...none filed said as none", recordWords({ kind: "pilot", balls: 12, corrections: 0, pending: 0, held: 0 }) === "12 balls, no corrections, all sent");
  ok("...what is left to send counted, with a separator", recordWords({ kind: "pilot", balls: 1284, corrections: 0, pending: 3, held: 1 }) === "1,284 balls, no corrections, 4 still to send");
  ok("...an outbox nobody could read is said, never 0", /could not be counted/.test(recordWords({ kind: "pilot", balls: 3, corrections: 0, pending: null, held: null })));
  ok("a Practice Match: its balls, kept on this phone (its undo leaves nothing to count)", recordWords({ kind: "practice", balls: 40, corrections: 0, pending: null, held: null }) === "40 balls, kept on this phone only");
  ok("no points, streak, rank or standing in any of the words", !/point|streak|rank|standing|record of|best/i.test(
    ["pilot", "practice"].map((k) => recordWords({ kind: /** @type {any} */ (k), balls: 5, corrections: 1, pending: 0, held: 0 })).join(" ")));
  const done = (/** @type {string} */ rid, /** @type {number} */ at, over = {}) => ({ id: rid, title: `${rid} v Z`, lines: [], complete: true, savedAt: at, scored: { balls: 6, corrections: 0 }, ...over });
  ok("the last finished match on this phone, Practice or Pilot", lastRecord({ practices: [done("practice-a", 1)], pilots: [done("pilot-b", 2)], pending: new Map(), held: new Map() })?.id === "pilot-b");
  ok("...none finished: no record", lastRecord({ practices: [done("practice-a", 1, { complete: false })], pilots: [] }) === null);
  ok("...a finished match with no ball scored is no record", lastRecord({ practices: [done("practice-a", 1, { scored: { balls: 0, corrections: 0 } })] }) === null);
  ok("...a Pilot Match's unsent events counted from the outbox", /2 still to send/.test(lastRecord({ pilots: [done("pilot-b", 2)], pending: new Map([["pilot-b", 2]]), held: new Map() })?.words ?? ""));
  ok("homeRow carries the counts, never the log", (() => { const r = homeRow("pilot-q", { match: { overs: 5 } }, { events: ev }, summarise({}, { events: ev })); return r.scored.balls === 2 && !("log" in r) && !("events" in r); })());
  const items = [{ match: { id: "m-live", status: "live" } }, { match: { id: "m-here", status: "live" } }, { match: { id: "m-next", status: "upcoming" } }];
  const off = liveOffPhone(items, [{ kind: "fixture", matchId: "m-here" }, { kind: "practice", matchId: "m-live" }]);
  ok("Now's live fixtures: his side's live ones this phone does not hold", off.length === 1 && off[0].match.id === "m-live", off.map((i) => i.match.id));
  ok("...none live: none", liveOffPhone([{ match: { id: "m", status: "complete" } }], []).length === 0 && liveOffPhone(null, null).length === 0);
}

group("Now is today's; what this phone started earlier is Unfinished on this phone (17 Dec 2026)");
{
  // NOW is Thursday 12 Nov 10:00 SA. 21:59 UTC on the 11th is 23:59 SA on the 11th; 22:01 UTC is 00:01 SA on the 12th.
  const row = (/** @type {string} */ id, /** @type {string} */ at, over = {}) => ({ key: id, kind: "practice", matchId: id, savedAt: Date.parse(at), ...over });
  const items = [
    row("practice-today", "2026-11-12T06:00:00Z"),
    row("practice-just", "2026-11-11T22:01:00Z"),
    row("practice-yesterday", "2026-11-11T21:59:00Z"),
    row("practice-27nov", "2026-10-27T10:00:00Z"),
    row("fix-live-old", "2026-11-10T10:00:00Z", { kind: "fixture", match: { id: "fix-live-old", status: "live" } }),
    row("fix-old", "2026-11-10T10:00:00Z", { kind: "fixture", match: { id: "fix-old", status: "upcoming" } }),
    { key: "nosave", kind: "pilot", matchId: "pilot-nosave", savedAt: null },
  ];
  const { now: today, unfinished } = splitNow(items, NOW);
  ok("today's work stays in Now, by the SA day (00:01 SA counts, 23:59 the day before does not)",
    today.map((i) => i.key).join() === "practice-today,practice-just,fix-live-old", today.map((i) => i.key));
  ok("...a fixture the server says is live stays in Now, whenever this phone last saved it", today.some((i) => i.key === "fix-live-old"));
  ok("anything older is Unfinished on this phone, one saved with no time too",
    unfinished.map((i) => i.key).join() === "practice-yesterday,practice-27nov,fix-old,nosave", unfinished.map((i) => i.key));
  ok("every item once", today.length + unfinished.length === items.length);
}

group("A match this phone has scored has started: its card says so (17 Dec 2026)");
{
  const fix = nowItems({ fixtures: [{ matchId: "f1", title: "Hilton College U16B v Kearsney College", events: log(4, 2, 1), curIn: 0, overs: 20, savedAt: NOW,
    match: { id: "f1", homeTeam: "Hilton U13B", awayTeam: "Kearsney U13B", homeLabel: "Hilton College U13B", status: "upcoming", date: "2026-11-12", time: null } }],
    pending: new Map(), held: new Map() })[0];
  ok("the phone's log is folded for the card", fix.fold?.innings?.length === 1 && fix.fold.innings[0].runs === 7, fix.fold?.innings?.[0]?.runs);
  const m = phoneCardMatch(fix);
  const card = cardModel({ match: m, fold: fix.fold, now: NOW });
  ok("a fixture the server still lists as to come, with balls on this phone: Live, never Not started or To be arranged",
    card.state.kind === "live" && card.state.words === "Live" && !/Not started|To be arranged/.test(`${card.sentence.text} ${card.state.words}`), card);
  ok("...its score from the phone's log, its side named in full", card.sides[0].name.full === "Hilton College U13B" && card.sides[0].score === "7/0 · 0.3 overs" && card.sides[0].batting === true, card.sides[0]);
  ok("...nothing in on this phone: the server's word stands", phoneCardMatch({ ...fix, fold: null }).status === "upcoming");
  ok("...a match the server says is over, called off or postponed keeps that", ["complete", "postponed", "live"].every((st) =>
    phoneCardMatch({ ...fix, match: { ...fix.match, status: st } }).status === st));
  ok("...with no server answer (no status), balls on it: live", phoneCardMatch({ ...fix, match: { ...fix.match, status: undefined } }).status === "live");
}

console.log(`\n${"─".repeat(52)}\nSCORER DAY: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
