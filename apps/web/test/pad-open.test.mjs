/**
 * Where "Start scoring" opens the pad, for one fixture (lib/padOpen.js, App.jsx openScorer).
 *
 * Kameel, 17 Dec 2026: in the demonstration, "Start scoring" on a sample fixture still to be played opened the pad's
 * practice setup ("Demonstration match", Choose…), not the fixture. Signed in, a scheduled fixture opens at the
 * toss, for that fixture. Hand-built rows, no DOM. The browser walk (tools/smoke-browser-scorer-today.mjs) holds
 * the screen to it.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/pad-open.test.mjs
 */
import { fixtureCfg, oversOfFormat, padOpenOf } from "../src/lib/padOpen.js";
import { MATCHES } from "../src/data/mock.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);

group("Signed in: a scheduled fixture opens on itself, with a server behind it");
{
  const m = { id: "77777777-0000-0000-0000-000000000002", homeTeam: "1XI", awayTeam: "Michaelhouse", status: "upcoming", live: true, overs: 20,
              schoolId: "s1", startsAt: "2026-12-20T08:00:00Z", format: "T20", homeLabel: "Hilton College 1XI", awayLabel: null, homeCode: "HIL" };
  const at = padOpenOf(m);
  ok("a fixture", at.kind === "fixture");
  ok("...its id, both sides and its overs, live (the pad queues and sends, and asks the toss with none on record)",
     at.kind === "fixture" && at.cfg.matchId === m.id && at.cfg.team1 === "1XI" && at.cfg.team2 === "Michaelhouse" && at.cfg.overs === 20 && at.cfg.live === true, at);
  ok("...its start, format, school and full names go with it", at.kind === "fixture" && at.cfg.startsAt === m.startsAt && at.cfg.format === "T20"
     && at.cfg.schoolId === "s1" && at.cfg.homeLabel === "Hilton College 1XI" && at.cfg.homeCode === "HIL" && !("awayLabel" in at.cfg), at);
  ok("...reopened by the session restore, it says so", padOpenOf(m, { restored: true }).kind === "fixture" && fixtureCfg(m, { restored: true }).restored === true
     && !("restored" in fixtureCfg(m)));
  ok("...a check book is the check book", fixtureCfg({ ...m, checkBook: true }).checkBook === true);
  ok("...a live fixture opens the same way", padOpenOf({ ...m, status: "live" }).kind === "fixture");
}

group("The demonstration: a sample fixture still to be played opens on itself, at the toss, on this phone");
{
  const m5 = MATCHES.find((m) => m.id === "m5");
  const at = padOpenOf(m5, { competitionFormat: "T20" });
  ok("Hilton 1st XI v Durban High School 1st XI: the fixture, not the practice setup", at.kind === "sample", at);
  ok("...both sides, its id, its competition's overs", at.kind === "sample" && at.cfg.matchId === "m5" && at.cfg.team1 === "Hilton 1st XI"
     && at.cfg.team2 === "Durban High School 1st XI" && at.cfg.overs === 20, at);
  ok("...with no server behind it: nothing is queued or sent (no `live`)", at.kind === "sample" && !("live" in at.cfg));
  ok("...a 50-over competition's fixture has 50 overs", padOpenOf(MATCHES.find((m) => m.id === "m6"), { competitionFormat: "50-over" }).cfg?.overs === 50);
  ok("...a format nobody can read: 20", padOpenOf({ id: "x", status: "upcoming", homeTeam: "A", awayTeam: "B" }).cfg?.overs === 20);
  ok("the live sample is still seeded from its stored score", padOpenOf(MATCHES.find((m) => m.id === "m3")).kind === "seeded");
  ok("a played sample is no fixture to score: the start screen", padOpenOf(MATCHES.find((m) => m.id === "m1")).kind === "start");
  ok("no fixture: the pad's own start screen", JSON.stringify(padOpenOf(null)) === JSON.stringify({ kind: "start", matchId: null }));
}

group("A format in overs");
{
  ok("T20, T10", oversOfFormat("T20") === 20 && oversOfFormat("t10") === 10);
  ok("50-over, 40 overs", oversOfFormat("50-over") === 50 && oversOfFormat("40 overs") === 40);
  ok("a declaration match, or none: unknown", oversOfFormat("2-day") === null && oversOfFormat(null) === null && oversOfFormat("") === null);
}

console.log(`\n${"─".repeat(52)}\nPAD OPEN: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
