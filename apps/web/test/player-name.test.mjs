/**
 * Correcting a player's name on Squad → Edit Profile (POST /api/players/:id/name).
 *
 * The section is the office's (player.profile.manage) and closed until "Edit
 * name" is pressed; the name it sends is tidied as the server tidies it; and
 * the server's refusals each have plain words. The route's own rule and its
 * one column are services/api/write/roster-rename.test.mjs; the database's
 * answer is tools/smoke-roster.mjs. (playeredit.jsx is read as text: its
 * imports reach the app's package.json, which a plain render cannot load.)
 *
 *   node apps/web/test/player-name.test.mjs
 */
import { readFileSync } from "node:fs";
import { NAME_MAX, nameSaveable, tidyName } from "../src/lib/playerName.js";
import { NAME_MAX as SERVER_MAX, cleanPlayerName } from "../../../services/api/write/roster-api.mjs";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 240)}` : ""); } };
const group = (t) => console.log("\n" + t);

group("The name is tidied as the server tidies it");
ok("trimmed", tidyName("  Test Boy ") === "Test Boy");
ok("runs of spaces become one", tidyName("Test \t  Boy") === "Test Boy");
ok("nothing is nothing", tidyName(undefined) === "" && tidyName(null) === "");
ok("the screen's limit is the server's", NAME_MAX === SERVER_MAX);
for (const typed of ["  Test   Boy ", "A", "", "x".repeat(NAME_MAX), "x".repeat(NAME_MAX + 1)]) {
  const server = cleanPlayerName(typed);
  ok(`...and they agree on ${JSON.stringify(typed.length > 20 ? `${typed.length} characters` : typed)}`,
     server.ok === nameSaveable(typed, "Someone Else") && (!server.ok || server.name === tidyName(typed)));
}

group("Save is offered only for a change that fits");
ok("a new name that fits", nameSaveable("Test Boyd", "Test Boy") === true);
ok("not the same name, spaces aside", nameSaveable("  Test  Boy ", "Test Boy") === false);
ok("not an empty one", nameSaveable("   ", "Test Boy") === false);
ok("not one over the limit", nameSaveable("y".repeat(NAME_MAX + 1), "Test Boy") === false);

group("Drawn for the office, closed until asked, in words");
{
  const src = readFileSync(new URL("../src/views/playeredit.jsx", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("function EditName("), src.indexOf("function MoveSide("));
  ok("Edit Profile draws it under player.profile.manage, above the side",
     /\{mayManage && <EditName key=\{player\.id\} player=\{player\} onRenamed=\{onRenamed\}\/>\}\n\s+\{mayManage && <MoveSide/.test(src));
  ok("...closed until Edit name is pressed", /useState\(false\)/.test(body) && /\{!open && \(/.test(body) && />Edit name</.test(body));
  ok("...then a labelled field, Save name and Cancel", /htmlFor=\{id\}[^>]*>Full name</.test(body) && /Save name/.test(body) && />Cancel</.test(body));
  ok("...each control at least 44px tall", (body.match(/minHeight: "44px"/g) ?? []).length >= 2 && /<Go /.test(body));
  ok("...and no text under 12px", !/fontSize: "(\d|1[01])px"/.test(body));
  ok("it posts fullName to the rename route, and \"a different boy\" only when the office said so", /api\(`\/api\/players\/\$\{player\.id\}\/name`, \{ method: "POST", body: \{ fullName: next, \.\.\.\(differentBoy \? \{ differentBoy \} : \{\}\) \} \}\)/.test(body)
     && /onDifferent=\{\(\) => save\(true\)\}/.test(body) && /onClick=\{\(\) => save\(\)\}/.test(body));
  ok("a saved name says so, and the roster re-reads", /"Name saved\."/.test(body) && /onRenamed\?\.\(\)/.test(body));
  for (const code of ["name_required", "name_too_long", "not_permitted"])
    ok(`the refusal ${code} has a sentence`, new RegExp(`${code}: "[A-Z][^"]+\\.",`).test(src));
  ok("a name another boy has is said and asked about (db/223)", /sameNameSaid\(e, next\)/.test(body) && /<SameName /.test(body));
  ok("nothing about the name goes to the console", !/console\./.test(body));
  const squad = readFileSync(new URL("../src/views/SquadView.jsx", import.meta.url), "utf8");
  ok("Squad re-reads the roster after a rename", /onRenamed=\{\(\)=>setRosterNonce\(x=>x\+1\)\}/.test(squad));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
