#!/usr/bin/env node
/**
 * Every playing role and drill category the database allows has a colour and a
 * word, and a hand or an arm nobody has given is said as not known.
 */
import { readFileSync } from "node:fs";
import { drillColor, drillWord, roleColor, roleWord } from "../src/lib/playingRole.js";
import { batWords, bowlWords, roleWords } from "../src/lib/squadAnswers.js";

let pass = 0, fail = 0;
const ok = (n, c, said = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, said); } };
const allowed = (file, pattern) => {
  const found = pattern.exec(readFileSync(new URL(`../../../db/${file}`, import.meta.url), "utf8"));
  return [...(found?.[1] ?? "").matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
};

const roles = allowed("00_schema_core.sql", /playing_role IN\s*\(([^)]*)\)/);
ok("the CHECK on player.playing_role is read", roles.length === 4, roles.join());
for (const r of roles) ok(`${r} has a word and a colour`, !!roleWord(r) && !!roleColor(r), r);
ok("...each its own colour", new Set(roles.map(roleColor)).size === roles.length);
ok("an unrecorded role has no word", roleWord(null) === null && roleWord("BAT") === null);

const drills = allowed("08_schema_programme.sql", /category\s+text NOT NULL CHECK \(category IN \(([^)]*)\)\),\s+duration_min/);
ok("the CHECK on drill.category is read", drills.length === 6, drills.join());
for (const c of drills) ok(`${c} has a word and a colour`, drillWord(c) !== c && !!drillColor(c), c);

ok("no hand is not a right hand", batWords(null) === "Hand not known yet" && roleWords({ role: "batter" }) === "Batter, hand not known yet");
ok("no arm and no pace is not medium", bowlWords(null, null) === "Not known yet");
ok("an arm alone says so", bowlWords("L", null) === "Left-arm, pace or spin not known yet");
ok("both are said", bowlWords("R", "F") === "Right-arm fast");

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
