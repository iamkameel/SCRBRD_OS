#!/usr/bin/env node
/**
 * Every code the database allows, on a list a person can read, has its words:
 * each list is read from its CHECK, so a new value with none fails here.
 */
import { readFileSync } from "node:fs";
import { PHASE_WORDS } from "../src/lib/injury.js";
import { SURFACES } from "../src/lib/groundStrips.js";
import { roleText, roleWord } from "../src/lib/playingRole.js";
import {
  COMPETITION_TYPES, KIT_CONDITIONS, KIT_KINDS, NOTICE_KINDS, SESSION_TYPES, URGENCIES, VEHICLE_CONDITIONS,
  kitKindWord, noticeKindWord, plainCode, urgentWord,
} from "../src/lib/words.js";

let pass = 0, fail = 0;
const ok = (n, c, said = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, said); } };

/** The quoted values of the CHECK that `after` leads to. */
const allowed = (file, after) => {
  const sql = readFileSync(new URL(`../../../db/${file}`, import.meta.url), "utf8");
  const found = new RegExp(`${after}\\s*(?:IN)?\\s*\\(([^)]*)\\)`).exec(sql);
  return [...(found?.[1] ?? "").matchAll(/'([^']+)'/g)].map((m) => m[1]);
};

const LISTS = [
  ["player.playing_role", allowed("00_schema_core.sql", "playing_role IN"), 4, (v) => !!roleWord(v)],
  ["injury.phase", allowed("00_schema_core.sql", "CHECK \\(phase IN"), 3, (v) => Object.hasOwn(PHASE_WORDS, v)],
  ["training_session.session_type", allowed("08_schema_programme.sql", "session_type IN"), 7, (v) => Object.hasOwn(SESSION_TYPES, v)],
  ["competition.comp_type", allowed("127_fixture_class.sql", "comp_type IS NOT NULL AND comp_type IN"), 3, (v) => Object.hasOwn(COMPETITION_TYPES, v)],
  ["equipment.kind", allowed("08_schema_programme.sql", "kind\\s+text NOT NULL CHECK \\(kind IN(?= \\('bat')"), 10, (v) => Object.hasOwn(KIT_KINDS, v)],
  ["equipment.condition", allowed("08_schema_programme.sql", "DEFAULT 'good' CHECK \\(condition IN"), 4, (v) => Object.hasOwn(KIT_CONDITIONS, v)],
  ["vehicle.condition", allowed("08_schema_programme.sql", "condition IS NULL OR condition IN"), 5, (v) => Object.hasOwn(VEHICLE_CONDITIONS, v)],
  ["ground strip surface", allowed("234_ground_strips.sql", "CHECK \\(surface IN"), 5, (v) => SURFACES.some((s) => s.value === v)],
  ["notification.kind", allowed("116_readers_privacy.sql", "CHECK \\(kind IN"), 10, (v) => Object.hasOwn(NOTICE_KINDS, v)],
  ["notification.urgency", allowed("08_schema_programme.sql", "urgency\\s+text[^,]*?urgency IN"), 3, (v) => Object.hasOwn(URGENCIES, v)],
];

for (const [name, values, count, has] of LISTS) {
  ok(`the CHECK on ${name} is read`, values.length >= count, values.join());
  for (const v of values) ok(`${name}: ${v} has words`, has(v), v);
}

ok("an unknown code keeps its words apart", kitKindWord("catching_net") === "catching net" && roleText("opening_bat") === "opening bat");
ok("nothing recorded says nothing", plainCode(null) === "" && roleText(null) === "" && kitKindWord(null) === "");
ok("a system notice has no kind word", noticeKindWord("system") === "");
ok("only urgent is marked", urgentWord({ type: "fixture", urgency: "high" }) === "Urgent" && urgentWord({ type: "fixture", urgency: "medium" }) === "");
for (const type of ["injury", "welfare", "safeguarding", "compromise"]) {
  ok(`a ${type} notice gets no label`, noticeKindWord(type) === "" && urgentWord({ type, urgency: "high" }) === "");
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
