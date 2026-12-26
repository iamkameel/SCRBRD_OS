#!/usr/bin/env node
/**
 * A LOCAL stand-in for demo-players-330.sql, the demo copy's 330 invented
 * boys and their parents, which is kept out of this repository.
 *
 *   node tools/demo/local-330.mjs <out.sql>
 *
 * For a database on this machine only (tools/smoke-browser-matchday-kit.mjs
 * pastes it as the owner, after `migrate --reset --seed`). It builds the shape
 * the demo cast and the match-day kit read, and nothing more:
 *
 *   Kearsney College     school 33333333-…, and its office, office.kea@
 *   330 boys             ids de300000-0000-4000-8000-000000000001…330;
 *                        Westville 1–165, Kearsney 166–330; fifteen a side,
 *                        squad numbers 1–15, in the order 1XI, 2XI, 3XI, U16A,
 *                        U16B, U15A, U15B, U14A, U14B, U13A, U12A (so the
 *                        1XI's number 1 is boy 001, the U16B's 061 and the
 *                        U14A's 106, as SOLO_TEST.md's parent table says)
 *   330 parents          parent.001@ … parent.330@, each a guardian of his own
 *                        boy, the link verified and agreed (popia-2026-01)
 *   a contact card       one emergency contact a boy, the parent, a number
 *                        that is plainly not a number (+27 00 000 0NNN)
 *
 * Every name is "WES Boy 001" or "KEA Parent 166": invented, no real child.
 * Written as the owner, as a seed is: this is fixture data for a walk, not
 * the app's road (that is the cast's and the kit's job).
 */
import { writeFileSync } from "node:fs";

const WES = "22222222-2222-2222-2222-222222222222";
const KEA = "33333333-3333-3333-3333-333333333333";
const KEA_OFFICE = "88888888-0000-0000-0000-0000000000ea";
const ORDER = ["1XI", "2XI", "3XI", "U16A", "U16B", "U15A", "U15B", "U14A", "U14B", "U13A", "U12A"];
const pad3 = (n) => String(n).padStart(3, "0");
const pid = (n) => `de300000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const gid = (n) => `de300000-0000-4000-9000-${String(n).padStart(12, "0")}`;   // parent account
const aid = (n) => `de300000-0000-4000-a000-${String(n).padStart(12, "0")}`;   // guardian assignment

/** Born so the boy fits his side today: an open side at about sixteen and a half, an Under-NN side NN-1 at 1 January (from 2 December the next one). */
const born = (side, squad) => {
  const m = /^U(\d+)/.exec(side);
  if (!m) return `(current_date - interval '16 years' - interval '${squad % 11} months')::date`;
  return `(make_date(extract(year from current_date + 30)::int - ${Number(m[1])}, 2, 1) + ${squad * 9})`;
};

export function local330Sql() {
  const players = [], parents = [], assigns = [], links = [], contacts = [];
  for (const [si, school] of [[0, { id: WES, code: "WES" }], [1, { id: KEA, code: "KEA" }]]) {
    let n = si * 165;
    for (const side of ORDER) {
      for (let squad = 1; squad <= 15; squad++) {
        n += 1;
        players.push(`('${pid(n)}', '${school.id}', '${side}', '${school.code} Boy ${pad3(n)}', ${squad}, ${born(side, squad)})`);
        parents.push(`('${gid(n)}', '${school.id}', 'parent.${pad3(n)}@example.invalid', '${school.code} Parent ${pad3(n)} (demo)', 'guardian')`);
        assigns.push(`('${aid(n)}', '${gid(n)}', 'guardian', '${school.id}', NULL)`);
        links.push(`('${aid(n)}', '${pid(n)}', 'parent', 'verified', '${school.id === WES ? "88888888-0000-0000-0000-00000000000d" : KEA_OFFICE}', now(), 'granted', 'popia-2026-01', now())`);
        contacts.push(`('${pid(n)}', 1, '${school.code} Parent ${pad3(n)} (demo)', 'mother', '+27 00 000 0${pad3(n)}')`);
      }
    }
  }
  return `-- LOCAL ONLY: a stand-in for demo-players-330.sql (tools/demo/local-330.mjs). Never for a hosted database.
BEGIN;
DO $local$
BEGIN
  IF EXISTS (SELECT 1 FROM app_user WHERE email NOT LIKE '%@example.invalid') THEN
    RAISE EXCEPTION 'This database holds a real person''s account. The stand-in is for a local demo database only.';
  END IF;
  IF EXISTS (SELECT 1 FROM player WHERE id = '${pid(1)}') THEN
    RAISE EXCEPTION 'The 330 are already here.';
  END IF;
END $local$;
SELECT set_config('app.effective_on', '2026-01-15', true);
INSERT INTO school (id, code, name, kind, province) VALUES ('${KEA}', 'KEA', 'Kearsney College', 'school', 'KwaZulu-Natal')
  ON CONFLICT (id) DO NOTHING;
INSERT INTO app_user (id, school_id, email, name, role) VALUES ('${KEA_OFFICE}', '${KEA}', 'office.kea@example.invalid', 'KEA Office (demo)', 'schooladmin');
INSERT INTO role_assignment (person_id, role, school_id, team_code) VALUES ('${KEA_OFFICE}', 'schooladmin', '${KEA}', NULL);
INSERT INTO player (id, school_id, team_code, full_name, squad_no, born) VALUES
  ${players.join(",\n  ")};
SELECT set_config('app.effective_on', '', true);
INSERT INTO app_user (id, school_id, email, name, role) VALUES
  ${parents.join(",\n  ")};
INSERT INTO role_assignment (id, person_id, role, school_id, team_code) VALUES
  ${assigns.join(",\n  ")};
INSERT INTO assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at,
                                consent_state, consent_version, consent_at) VALUES
  ${links.join(",\n  ")};
INSERT INTO emergency_contact (player_id, priority, name, relationship, phone) VALUES
  ${contacts.join(",\n  ")};
COMMIT;
`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = process.argv[2];
  if (!out || out.startsWith("-")) { console.error("usage: node tools/demo/local-330.mjs <out.sql>"); process.exit(2); }
  writeFileSync(out, local330Sql());
  console.log(`${out}: the local stand-in for the 330 (330 boys, 330 parents, Kearsney and its office)`);
}
