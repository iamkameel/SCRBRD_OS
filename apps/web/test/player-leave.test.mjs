/**
 * A pupil leaving the school, and coming back, on the Squad screen (db/180):
 * "Record that he has left" on Edit Profile and "He has come back" on the
 * "Left the school" list. The words: every refusal either door gives has
 * plain words; the kinds are the server's; what follows is said before the
 * tap, and names no reason; the note's limit is the server's. And the
 * section is the office's (player.profile.manage), the tick the link
 * manager's (guardian.link.manage). The route's own rules are
 * services/api/write/roster-leave.test.mjs; the database's are db/99 §155.
 * (The .jsx files are read as text: their imports reach the app's
 * package.json, which a plain render cannot load.)
 *
 *   node apps/web/test/player-leave.test.mjs
 */
import { readFileSync } from "node:fs";
import { LEAVE_KINDS, LEAVE_SAY, NOTE_MAX, BACK_DAYS, dayWords, daysBefore, kindWords, leaveRefusal, leavingSays, returnSays, roleEndWords, schoolToday } from "../src/lib/playerLeave.js";
import { LEAVE_KINDS as SERVER_KINDS, NOTE_MAX as SERVER_NOTE_MAX } from "../../../services/api/write/roster-api.mjs";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 240)}` : ""); } };
const group = (t) => console.log("\n" + t);

group("The kinds and the limits are the server's");
ok("the same five kinds, in the same order", LEAVE_KINDS.map(([k]) => k).join() === SERVER_KINDS.join());
ok("each kind has words of its own", new Set(LEAVE_KINDS.map(([, w]) => w)).size === 5 && LEAVE_KINDS.every(([k, w]) => w && w !== k));
ok("kindWords reads them", kindWords("finished") === "He finished school" && kindWords("transferred") === "He moved to another school on SCRBRD");
ok("the note's limit is the server's", NOTE_MAX === SERVER_NOTE_MAX && NOTE_MAX === 300);
ok("thirty days back (Q4)", BACK_DAYS === 30);

group("Every refusal has plain words");
const sql = readFileSync(new URL("../../../db/180_player_leaving.sql", import.meta.url), "utf8");
const apiAll = readFileSync(new URL("../../../services/api/write/roster-api.mjs", import.meta.url), "utf8");
// The leaving and return rules only (the rename's codes are its own screen's).
const api = apiAll.slice(apiAll.indexOf("A pupil leaving the school, and coming back (db/180)"), apiAll.indexOf("export function leaveStatus"));
const codes = new Set([
  ...[...sql.matchAll(/SELECT false, '([a-z_]+)'/g)].map((m) => m[1]),
  ...[...api.matchAll(/reason: "([a-z_]+)"/g)].map((m) => m[1]),
]);
ok("the doors' refusals were found", codes.size >= 20, [...codes].join());
for (const c of codes) ok(`"${c}" has words`, typeof LEAVE_SAY[c] === "string" && LEAVE_SAY[c].length > 10, c);
ok("a refusal the screen does not know falls back to the server's detail", leaveRefusal({ code: "x_y", detail: "As said." }) === "As said.");
ok("...or to a plain sentence", leaveRefusal({}) === LEAVE_SAY.refused);
ok("a public-name refusal under the tick says nothing was recorded",
   /nothing was recorded/.test(leaveRefusal({ code: "public_name_no_verified_link" })));
ok("no word is under-explained jargon", Object.values(LEAVE_SAY).every((w) => !/_/.test(w)));

group("What follows is said before the tap, and names no reason");
const says = leavingSays("Rohan Pillay");
ok("five sentences", says.length === 5, says.length);
ok("he comes off his side and cannot be picked", /off his side's list/.test(says[0]) && /nobody can pick him/.test(says[0]));
ok("his coaches stop seeing his record", /coaches stop seeing/.test(says[1]));
ok("his seats are withdrawn and the asker told", /withdrawn/.test(says[2]) && /told/.test(says[2]));
ok("his parents keep their link until his 18th birthday", /until his 18th birthday/.test(says[3]));
ok("...and the reason and the note are kept from them", /reason and your note are not shown/.test(says[3]));
ok("every match stays as scored", /stays exactly as it was scored/.test(says[4]));
ok("no sentence names a reason for leaving", says.every((s) => !LEAVE_KINDS.some(([, w]) => s.includes(w))));
ok("by default the app tells his parents", /The app tells them he has left/.test(says[3]));
const quiet = leavingSays("Rohan Pillay", { tellParents: false });
ok("...and with the office's tick it says the office will", /does not tell them: the office will/.test(quiet[3]) && !/tells them he has left/.test(quiet[3]));
const signin = leavingSays("Rohan Pillay", { signinYesEnds: true });
ok("when a school's yes for his own sign-in ends, the sheet says so", signin.length === 6
   && signin.some((s) => /permission for his own sign-in ends/.test(s) && /parent's own yes/.test(s)));
ok("the return says a new yes for his own sign-in is needed", returnSays.some((s) => /new yes for his own sign-in/.test(s) && /does not come back/.test(s)));
ok("...and that no other role comes back", returnSays.some((s) => /Any other role/.test(s) && /grant it again/.test(s)));
ok("a role that ends reads in words", roleEndWords({ role: "player", words: "Player", team: "U15A" }) === "Player (U15A)"
   && roleEndWords({ role: "scorer", words: "Scorer", team: null }) === "Scorer");
ok("a check's own words are shown, and that nothing changed", leaveRefusal({ code: "refused", detail: "Not today." }) === "Not today. Nothing was changed.");

group("Dates in words");
ok("a day reads as words", dayWords("2026-11-30") === "30 November 2026", dayWords("2026-11-30"));
ok("nothing reads as nothing", dayWords(null) === "" && dayWords("not a day") === "");
ok("thirty days before 2 December is 2 November", daysBefore("2026-12-02", 30) === "2026-11-02");
ok("the school's day is Johannesburg's", schoolToday(Date.parse("2026-12-01T22:30:00Z")) === "2026-12-02");

group("The section is the office's; the tick the link manager's");
const view = readFileSync(new URL("../src/views/playerleave.jsx", import.meta.url), "utf8");
const edit = readFileSync(new URL("../src/views/playeredit.jsx", import.meta.url), "utf8");
const squad = readFileSync(new URL("../src/views/SquadView.jsx", import.meta.url), "utf8");
ok("Edit Profile draws it only under player.profile.manage", /\{mayManage && <RecordLeaving /.test(edit)
   && /const mayManage = holdsCapability\(role, "player\.profile\.manage"\)/.test(edit));
ok("the tick only under guardian.link.manage", /const mayTick = holdsCapability\(role, "guardian\.link\.manage"\)/.test(view)
   && /\{mayTick && \(/.test(view) && /publicNameOff: mayTick && v\.publicNameOff/.test(view));
ok("the tick is off until ticked (Q5)", /publicNameOff: false/.test(view));
ok("...and offered only where the server says it can take anything off", /pre\?\.publicNameTick === "ok"/.test(view));
ok("the office may say it tells his parents itself, off by default", /officeTells: false/.test(view)
   && /Don't tell his parents through the app; the office will tell them/.test(view) && /tellParents: !v\.officeTells/.test(view));
ok("the roles that end are said before the tap, from the server's preview", /leave-preview/.test(view) && /These roles of his at the school end/.test(view));
ok("while he is scoring a live match the leaving cannot be recorded", /!pre\.scoringNow/.test(view) && /LEAVE_SAY\.scoring_now/.test(view));
ok("the list is the office's and is drawn on Squad", /mayRecordLeaving\(role\) \|\| !rows\.length\) return null/.test(view)
   && /<LeftTheSchool role=\{role\}/.test(squad));
ok("the buttons read as the design names them", />\s*Record that he has left<\/button>/.test(view) && /He has come back<\/button>/.test(view));
ok("the note is said to be the office's only", /Seen by the school office only, never by a coach or a parent/.test(view));
ok("the day is bounded thirty days back and today", /min=\{daysBefore\(today, BACK_DAYS\)\} max=\{today\}/.test(view));
ok("nothing pressed under 44px", !/minHeight: "(?:[0-3]\d|4[0-3])px"/.test(view));
ok("nothing read under 12px", !/fontSize: "(?:[0-9]|1[01])px"/.test(view));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
