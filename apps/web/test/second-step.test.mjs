/**
 * What the screens hear of the second sign-in step (lib/secondStep.js), and
 * that every read it can keep shut has a component that says so
 * (tools/second-step-covered.json).
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { LOCKED_ACT, NEEDED, NOTICES_MAY, actWords, confirmerWord, confirmerWords, coveredWords, getAsk, isCovered, keptError, leftWords, noteStep, onStep, passedUntil, stepFrom, stepNeeded, stepOf, stepPassed, stepRefusedAct, stepShut } from "../src/lib/secondStep.js";
import { keptWords, readState, combineReads } from "../src/lib/readState.js";
import { api, readShared, setToken } from "../src/lib/api.js";
import { readOnce } from "../src/lib/live.js";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? JSON.stringify(d) : ""); } };
const ROOT = new URL("../../../", import.meta.url).pathname;
const stale = { state: "stale", covered: ["discipline.read"] };
const read = (o) => ({ rows: [], live: true, loading: false, error: null, status: null, ...o });

// The words, and nothing but the words.
ok("stale", coveredWords(stale) === "Locked. Touch your phone to open this.");
ok("not set up", coveredWords({ state: "not_set_up", covered: [] }) === "Set up your phone to open this.");
const role = (role, confirmer, confirmed = false) => ({ role, confirmer, confirmed, schoolId: "s", school: "S" });
ok("waiting names who confirms", coveredWords({ state: "waiting", covered: ["discipline.read"] }, [role("schooladmin", "principal")]) === "Waiting for your principal to confirm your phone.");
ok("...by the server's word, not by the role", coveredWords({ state: "waiting", covered: ["medical.nature.read"] }, [role("medical", "superadmin")]) === "Waiting for SCRBRD's owner to confirm your phone.");
ok("...of the role that holds what was covered", confirmerWords(["safeguarding.concern.read"], [role("directorofsport", "principal", true), role("dso", "superadmin")]) === "SCRBRD's owner");
ok("...of those not confirmed yet", confirmerWords([], [role("directorofsport", "principal", true), role("dso", "dso")]) === "another safeguarding officer");
ok("...and of nobody, when the server names nobody", coveredWords({ state: "waiting", covered: [] }, [role("principal", null)]) === "Waiting for your phone to be confirmed." && confirmerWord("somebody") === null);
ok("an officer is told with no number", NOTICES_MAY === "Safeguarding notices may be waiting." && !/\d/.test(NOTICES_MAY));
ok("no button until something fills the ask", getAsk() === null);

// Passed, for as long as the server said and no longer.
ok("the time left is in words", leftWords(720_000, 0) === "about 12 minutes left" && leftWords(60_000, 0) === "about 1 minute left" && leftWords(20_000, 0) === "less than a minute left");
{
  const heard = [];
  const off = onStep((n) => heard.push(n));
  const soon = () => new Date(Date.now() + 60_000).toISOString();
  setToken("walk-one"); stepPassed(soon());
  ok("passed until then", passedUntil() > Date.now());
  setToken("walk-two");
  ok("another sign-in has passed nothing", passedUntil() === 0);
  stepPassed(soon()); stepRefusedAct();
  ok("an act refused means it had ended", passedUntil() === 0);
  stepShut("locked"); off(); stepPassed(soon()); stepShut("ended");
  ok("each is told to whoever draws it, until they stop", heard.join() === "passed,ended,passed,ended,refused,locked", heard);
  setToken(null);
}

// The state.
ok("an answered read with a covered mark is covered, never empty", readState(read({ step: stale }), { what: "the record" }).state === "covered");
ok("...whoever is not assessed, or may not read", readState(read({ step: stale }), { subject: true }).state === "covered" && readState(read({ step: stale }), { mayRead: false }).state === "covered");
ok("a refusal by the step is covered, never forbidden or failed", readState(read({ live: false, error: NEEDED, status: 403, step: stale })).state === "covered");
ok("rows stay rows", readState(read({ rows: [{}], step: stale })).state === "ok");
ok("passed: empty is empty again", readState(read({ step: { state: "fresh", covered: ["discipline.read"] } })).state === "empty");
ok("nothing covered: empty is empty", readState(read({ step: { state: "stale", covered: [] } })).state === "empty");
ok("the step on nowhere: as it was", readState(read(), { what: "the record" }).sentence === "No record on record.");
ok("a true refusal is still one", readState(read({ error: "not_permitted", status: 403, step: { state: "stale", covered: [] } })).state === "forbidden");
ok("two reads, one kept shut: covered, not empty", combineReads([{ what: "a", read: read({ step: stale }) }, { what: "b", read: read() }]).state === "covered");
ok("isCovered asks for the capability named", isCovered({ step: stale }, "discipline.read") && !isCovered({ step: stale }, "medical.nature.read") && !isCovered(null));
ok("a figure says so in its own place", keptWords("the pupil claims", keptError({ step: stale })) === "The pupil claims: locked. Touch your phone to open this." && keptWords("x", "unreachable") === null);

// On the wire.
ok("no header, nothing said", stepFrom(new Headers()) === null);
ok("the two headers", JSON.stringify(stepFrom(new Headers({ "scrbrd-second-step": "stale", "scrbrd-covered": "a.b,c.d" }))) === '{"state":"stale","covered":["a.b","c.d"]}');
const note = noteStep({ rows: [] }, stale);
ok("kept beside an answer, never in it", stepOf(note) === stale && JSON.stringify(note) === '{"rows":[]}');
const answers = [];
globalThis.fetch = /** @type {any} */ (async () => { const [status, body, headers] = answers.shift(); return new Response(JSON.stringify(body), { status, headers }); });
const H = { "scrbrd-second-step": "stale", "scrbrd-covered": "discipline.read" };
setToken("walk-not-a-key");
answers.push([200, { rows: [] }, H]);
ok("a shared read's copy carries it", isCovered(await readShared("/api/read/x")));
answers.push([200, { rows: [] }, H]);
ok("...and useLive()'s state", isCovered(await readOnce("disciplinary_records", "?playerId=1")));
answers.push([200, { rows: [] }, {}]);
ok("no header: the state is what it always was", !("step" in await readOnce("disciplinary_records", "?playerId=2")));
answers.push([403, { error: NEEDED }, H]);
const e = await api("/api/x", { method: "POST", body: {} }).catch((x) => x);
ok("a refused act says so, whatever the screen's own words", stepNeeded(e)?.state === "stale" && actWords(e, "Refused.") === LOCKED_ACT && actWords({ code: "other" }, "Refused.") === "Refused.");

// Every route it can keep shut, and the component that says it.
const { routes } = JSON.parse(readFileSync(join(ROOT, "tools/second-step-covered.json"), "utf8"));
const files = readdirSync(join(ROOT, "apps/web/src"), { recursive: true }).map(String).filter((f) => /\.jsx?$/.test(f));
const src = files.map((f) => ({ f, text: readFileSync(join(ROOT, "apps/web/src", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "") }));
for (const r of routes) {
  if (!r.component) { ok(`${r.route} names a component`, false); continue; }
  const resource = r.route.match(/^\/api\/read\/(\w+)$/)?.[1];
  if (r.component === "none: no screen asks for it") {
    const last = r.route.split("/").pop();
    const asks = src.filter(({ text }) => resource ? new RegExp(`(use\\w+|read\\w+|ask)\\(\\s*"${resource}"`).test(text)
      : new RegExp(r.route.replace(/:id/g, "\\$\\{[^}]*\\}(?:\\)\\})?")).test(text) || (r.route.includes("/export/") && text.includes(`/export/${last}`)));
    ok(`${r.route}: no screen asks for it`, asks.length === 0, asks.map((a) => a.f));
    continue;
  }
  const [file, name] = r.component.split("#");
  const path = join(ROOT, file);
  const text = existsSync(path) ? readFileSync(path, "utf8") : "";
  ok(`${r.route}: ${r.component} exists`, !!name && new RegExp(`function ${name}\\b`).test(text));
  ok(`${r.route}: ${file} draws what is kept shut`, /<Covered|<ReadState|keptWords\(/.test(text));
}
// useRows() hands over the rows and drops their state.
const covered = new Set(routes.map((r) => r.route.match(/^\/api\/read\/(\w+)$/)?.[1]).filter(Boolean));
const dropped = src.flatMap(({ f, text }) => [...text.matchAll(/useRows\(\s*"(\w+)"/g)].filter((m) => covered.has(m[1])).map((m) => `${f}: ${m[1]}`));
ok("no read the step can cover goes through useRows()", dropped.length === 0, dropped);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
