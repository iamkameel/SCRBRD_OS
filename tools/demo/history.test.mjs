// The demo history's generator: what it promises before anything is pasted.
import { createHash } from "node:crypto";
import { deriveInnings } from "@scrbrd/scoring";
import { history, historyFiles, fitnessFile, FITNESS, FITNESS_DAYS, HONOURS, PILLAY, LAST_DAY } from "./history.mjs";

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass += 1; else { fail += 1; console.error("FAIL", name, extra ?? ""); } };

const all = history();
ok("three seasons", [2024, 2025, 2026].every((y) => all.filter((m) => m.year === y).length === 22));
for (const code of ["HIL", "WES"]) {
  for (const y of [2024, 2025, 2026]) ok(`${code} about fourteen a season ${y}`, all.filter((m) => m.year === y && (m.home === code || m.away === code)).length === 14);
}
ok("only the past", all.every((m) => m.day <= LAST_DAY));
ok("one match a day", new Set(all.map((m) => m.day)).size === all.length);
let runs = 0, outs = 0, innings = 0, hundreds = 0, fives = 0, ducks = 0, wides = 0, noBalls = 0, runOuts = 0, placed = 0;
for (const m of all) {
  for (const i of [0, 1]) {
    const d = deriveInnings(m.events.filter((e) => e.innings === i));
    const b = d.batsmen.find((x) => x.id === PILLAY);
    if (b && b.balls > 0) { innings += 1; runs += b.runs; if (b.status === "out") { outs += 1; if (!b.runs) ducks += 1; } if (b.runs >= 100) hundreds += 1; }
    fives += d.bowlers.filter((x) => x.wickets >= 5).length;
  }
  for (const e of m.events) {
    if (e.type === "Wd") wides += 1;
    if (e.type === "Nb") noBalls += 1;
    if (e.dismissal === "run_out") runOuts += 1;
    if (e.placementSource ?? e.seg != null) placed += 1;
  }
}
const avg = runs / outs;
ok("R Pillay: about forty innings", innings >= 37 && innings <= 41, innings);
ok("R Pillay: average in the thirties", avg >= 30 && avg < 40, avg);
ok("R Pillay: one hundred", hundreds === 1, hundreds);
ok("ducks, five-fors, run outs, wides, no balls, placed shots", ducks > 0 && fives > 2 && runOuts > 0 && wides > 50 && noBalls > 20 && placed > 2000, { ducks, fives, runOuts, wides, noBalls, placed });
ok("the same every run", JSON.stringify(history()[5].events) === JSON.stringify(all[5].events));

ok("nobody bowls who is not on the sheet", all.every((m) => [0, 1].every((i) => {
  const field = (i === 0) === (m.first === "home") ? m.awaySide : m.homeSide;
  return m.events.every((e) => e.innings !== i || e.bowler == null || field.order.includes(e.bowler));
})));
ok("each honour is dated on a match he played", HONOURS.every(([, , season, day]) => day.startsWith(season)
  && all.some((m) => m.day === day && [m.homeSide, m.awaySide].some((x) => x.order.includes(PILLAY)))));

const files = historyFiles();
ok("two files, 110 KB together at most", files.length === 2 && files.reduce((n, [, sql]) => n + Buffer.byteLength(sql), 0) <= 110 * 1024);
for (const [name, sql] of files) {
  const body = /\$scrbrd_paste\$\n([\s\S]*)\n\$scrbrd_paste\$/.exec(sql)?.[1] ?? "";
  ok(`${name}: its md5 is the one it checks`, sql.includes(`'${createHash("md5").update(body).digest("hex")}'`));
  ok(`${name}: refuses a real account`, body.includes("email NOT LIKE '%@example.invalid'"));
  // (not in the ball strings, where '@' is a digit)
  ok(`${name}: every address is invented`, [...body.replace(/\$d\$[\s\S]*?\$d\$/, "").matchAll(/[\w.]+@[\w.-]+/g)].every(([a]) => a.endsWith("@example.invalid")));
}

// ── Fitness tests (db/268), a third file ──
const [fitName, fit] = fitnessFile();
const fitBody = /\$scrbrd_paste\$\n([\s\S]*)\n\$scrbrd_paste\$/.exec(fit)?.[1] ?? "";
ok(`${fitName}: its md5 is the one it checks, and it refuses a real account`, fit.includes(`'${createHash("md5").update(fitBody).digest("hex")}'`) && fitBody.includes("email NOT LIKE '%@example.invalid'"));
ok("...it is small, and adds no person and no player", Buffer.byteLength(fit) < 8 * 1024 && !/INSERT INTO (player|app_user|role_assignment|assignment_subject)\b/.test(fitBody));
ok("...a yes is added only where nobody has answered, and no result without one", /IF NOT EXISTS \(SELECT 1 FROM health_monitoring_consent c WHERE c\.player_id = g\.id\)/.test(fitBody) && /CONTINUE WHEN NOT health_consent_live/.test(fitBody));
ok("...every result is inside a year, and three days of each", Math.max(...FITNESS_DAYS) < 340 && FITNESS.every(([, , x]) => x.length === FITNESS_DAYS.length));

console.log(`demo history: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
