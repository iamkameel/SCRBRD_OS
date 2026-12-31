#!/usr/bin/env node
/** After the match, one boy's shots are his own (lib/shotsHeld.js; db/262): what a screen draws of what the server held. node apps/web/test/shots-held.test.mjs */
import { heldIn, sectorsOver } from "../src/lib/shotsHeld.js";
import { shotsHeldFrom } from "../src/lib/held.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };

const inn = { ballLog: [{ strikerId: "a" }, { strikerId: "b" }] };
const shots = { boys: ["a"], side: [{ innings: 0, held: false, sectors: [{ sector: 3, shots: 4 }, { sector: 9, shots: 2 }] }, { innings: 1, held: true, sectors: [] }],
  bowlers: [{ innings: 0, bowler: "z", held: false, sectors: [] }, { innings: 1, bowler: "a", held: true, sectors: [] }] };
ok("while it is live the server says nothing, and nothing is held", heldIn(null, inn, 0) === null && heldIn(undefined, inn, 0) === null && sectorsOver(null) === null);
const h = heldIn(shots, inn, 0);
ok("one of theirs is his to read and the other is not", !!h && h.has("a") && !h.has("b") && !h.has(null));
ok("the innings' own charts, and no other's", h?.side?.sectors.length === 2 && h.bowlers.map((b) => b.bowler).join() === "z" && heldIn(shots, inn, 1)?.side.held === true);
ok("every batter in it his to read: the screen is as it was", heldIn({ ...shots, boys: ["a", "b"] }, inn, 0) === null);
ok("no placement recorded is not a held chart", heldIn({ ...shots, side: [] }, inn, 0)?.side === null);

const over = sectorsOver(shots);
ok("the big screen is given the server's sectors, with no runs", over.length === 2 && over.every((s) => s.runs === null && s.innings === 0));

const boy = { id: "a", school: "h", team: "1XI" };
const held = (...as) => shotsHeldFrom(boy, as);
ok("his side's coach, assistant and manager, a coach of every side, and his parent have them", ["coach", "assistantcoach", "teammanager"].every((role) => !held({ role, school: "h", team: "1XI" }))
  && !held({ role: "coach", school: "h" }) && !held({ role: "guardian", school: "h", subjects: ["a"] }) && !held({ role: "selfaccess", school: "h", subjects: ["a"] }));
ok("another side's coach, another school's, the principal, the director, the scorer and a team-mate do not", held({ role: "coach", school: "h", team: "2XI" }, { role: "coach", school: "w", team: "1XI" }, { role: "principal", school: "h" },
  { role: "directorofsport", school: "h" }, { role: "scorer", school: "h" }, { role: "player", school: "h", team: "1XI" }, { role: "guardian", school: "h", subjects: ["b"] }));
ok("a coach lent for one match does not", held({ role: "coach", school: "h", team: "1XI", fixture: "m" }));

console.log(`SHOTS HELD (WEB): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
