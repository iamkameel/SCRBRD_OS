#!/usr/bin/env node
/**
 * What analytics may see of an address (lib/analyticsScrub.js): the screen,
 * never the thing on it. Every route that carries an id, an unknown route, a
 * deep id, and queries and hashes that carry ids or an email.
 */
import { scrubForAnalytics, scrubbedPath } from "../src/lib/analyticsScrub.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };
const O = "https://scrbrd.example";
const UUID = "aaaaaaaa-0000-0000-0000-000000000005";
const SCHOOL = "11111111-1111-1111-1111-111111111111";
const is = (url, want) => { const got = scrubForAnalytics(url); ok(`${url} → ${want}`, got === want, got); };

// A parent's code on her son's phone (db/264) is after the #, and stays there.
ok("a parent's code is not told", !scrubForAnalytics(`${O}/phone#${"A".repeat(91)}`).includes("AAAA"));

// The things' addresses (lib/things.js) and the Match Centre's.
is(`${O}/app/players/${UUID}`, `${O}/app/players/:id`);
is(`${O}/app/players/p1`, `${O}/app/players/:id`);
is(`${O}/app/teams/${SCHOOL}.U15A`, `${O}/app/teams/:id`);
is(`${O}/app/teams/${encodeURIComponent(`${SCHOOL}.1XI`)}`, `${O}/app/teams/:id`);
is(`${O}/app/grounds/${UUID}`, `${O}/app/grounds/:id`);
is(`${O}/app/matches/${UUID}`, `${O}/app/matches/:id`);
// A team's invite link (/j/<22 base64url>): the token is a secret, and can be all letters.
is(`${O}/j/abcdefghijklmnopqrstuv`, `${O}/j/:id`);
is(`${O}/j/Abc-defGhi_jkl0mnopqrs`, `${O}/j/:id`);
is(`${O}/j/abcdefghijklmnopqrstuv/`, `${O}/j/:id`);
is(`${O}/j`, `${O}/j`);
// Deeper under a known prefix: one placeholder, nothing after it.
is(`${O}/app/matches/${UUID}/scorecard`, `${O}/app/matches/:id`);
is(`${O}/app/players/${UUID}/${SCHOOL}/x`, `${O}/app/players/:id`);
is(`${O}/app/players/`, `${O}/app/players`);
is(`${O}/app/matches`, `${O}/app/matches`);
// Screens with no id keep their word.
is(`${O}/app`, `${O}/app`);
is(`${O}/app/platform`, `${O}/app/platform`);
is(`${O}/`, `${O}/`);
is(`${O}`, `${O}/`);
// Unknown routes: the first two segments, and a segment that is not a plain word is an id.
is(`${O}/live/${UUID}`, `${O}/live/:id`);
is(`${O}/app/${UUID}`, `${O}/app/:id`);
is(`${O}/${UUID}/players`, `${O}/:id/players`);
is(`${O}/a/b/c/${UUID}`, `${O}/a/b`);
is(`${O}/app/new-thing/${UUID}/${UUID}`, `${O}/app/new-thing`);
is(`${O}/join/abc123def`, `${O}/join/:id`);
is(`${O}/u/parent%40example.invalid`, `${O}/u/:id`);
is(`${O}/u/parent@example.invalid`, `${O}/u/:id`);
is(`${O}/x/${"a".repeat(40)}`, `${O}/x/:id`);
is(`${O}/x/%E0%A4%A`, `${O}/x/:id`);
// Queries and hashes go whole, whatever they carry.
is(`${O}/app?player=${UUID}`, `${O}/app`);
is(`${O}/app/players/${UUID}?email=parent@example.invalid&tab=x`, `${O}/app/players/:id`);
is(`${O}/app#read-${UUID}`, `${O}/app`);
is(`${O}/#news-${UUID}`, `${O}/`);
is(`${O}/app/matches/${UUID}?since=4#read-${UUID}`, `${O}/app/matches/:id`);
// The origin stays, port and all; anything that is not a web address is nothing.
is(`http://localhost:4381/app/teams/${SCHOOL}.U13B`, "http://localhost:4381/app/teams/:id");
is("", "");
is("not a url", "");
is(`/app/players/${UUID}`, "");
is(`javascript:alert("${UUID}")`, "");
ok("null is nothing", scrubForAnalytics(null) === "" && scrubForAnalytics(undefined) === "");
ok("a URL object reads the same", scrubForAnalytics(new URL(`${O}/app/players/${UUID}?q=1`)) === `${O}/app/players/:id`);

// Fail closed, broadly: no output ever carries a UUID, an email or a digit run from its input.
const shapes = [`/app/players/${UUID}`, `/app/teams/${SCHOOL}.U15A`, `/app/grounds/${UUID}`, `/app/matches/${UUID}`,
  `/${UUID}`, `/app/${UUID}/${UUID}`, `/live/${UUID}?x=${UUID}#read-${UUID}`, `/q?e=a@b.co`, `/#news-${UUID}`, `/p/12345`];
for (const s of shapes) {
  const out = scrubForAnalytics(O + s);
  ok(`${s}: no UUID, email or number left`, !/[0-9a-f]{8}-[0-9a-f]{4}/i.test(out) && !/@/.test(out) && !/\d{3,}/.test(out.slice(O.length)), out);
}

ok("the path of a scrubbed address", scrubbedPath(`${O}/app/players/:id`) === "/app/players/:id");
ok("...and of nothing", scrubbedPath("") === "/");

console.log(`\n${"─".repeat(52)}\nANALYTICS SCRUB: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
