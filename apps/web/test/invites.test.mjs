/**
 * Team invite links, the client's pure part (lib/invites.js; INVITE_LINKS.md §3, §7, §10), in plain Node:
 * the address a link has, the text shared with it, which row a side shows, the token kept across Google's redirect,
 * and the bulk decline's "since". Also the two pages' sources: the join page asks for nothing but the school and
 * the side, and the share screen offers the coach no decline.
 *
 *   node apps/web/test/invites.test.mjs
 */
import { readFileSync } from "node:fs";
import { TOKEN, countsLine, dropToken, mayConfirmAt, endsLine, inviteUrl, inviteWords, keepToken, keptToken, linkFor, shareMessage, sinceOf, tokenOf, whatsappUrl } from "../src/lib/invites.js";

let pass = 0, fail = 0;
const ok = (n, c, why = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, why); } };
const group = (t) => console.log("\n" + t);
const TOK = "AbCdEfGhIjKlMnOpQrStUv";

group("the address");
ok("a link's token is 22 base64url characters", TOKEN.test(TOK) && !TOKEN.test(TOK + "x") && !TOKEN.test("short"));
ok("/j/<token> names it, with or without a trailing slash", tokenOf(`/j/${TOK}`) === TOK && tokenOf(`/j/${TOK}/`) === TOK);
ok("anything else names none", tokenOf("/app") === null && tokenOf(`/j/${TOK}/x`) === null && tokenOf("/j/short") === null && tokenOf(undefined) === null);
ok("the URL is origin + /j/ + token, nothing of a school or a side", inviteUrl("https://scrbrd.app/", TOK) === `https://scrbrd.app/j/${TOK}`);

group("what is shared");
const msg = shareMessage("U14A", "Hilton College");
const wa = whatsappUrl(msg, inviteUrl("https://scrbrd.app", TOK));
ok("WhatsApp: wa.me/?text= and the encoded message and URL", wa.startsWith("https://wa.me/?text=") && decodeURIComponent(wa.slice("https://wa.me/?text=".length)) === `${msg} https://scrbrd.app/j/${TOK}`);
ok("the message names the side and the school, and no person", /U14A/.test(msg) && /Hilton College/.test(msg) && !/coach/i.test(msg));

group("a side's link");
const rows = [
  { teamCode: "U14A", state: "ended", madeAt: "2026-12-01" }, { teamCode: "U14A", state: "live" },
  { teamCode: "U15A", state: "withdrawn" }, { teamCode: "U15B", state: "paused" },
];
ok("the live one wins over an older ended one", linkFor(rows, "U14A")?.state === "live");
ok("a paused one is shown", linkFor(rows, "U15B")?.state === "paused");
ok("an ended one is the last, where nothing is live", linkFor(rows, "U15A")?.state === "withdrawn");
ok("no row, no link", linkFor(rows, "U16A") === null && linkFor(null, "U16A") === null);
ok("the counts line names nobody", countsLine({ requests: 3, waiting: 1, claims: 2, follows: 4 }) === "3 requests · 1 waiting · 2 pupil claims · 4 follows");
ok("the end date reads in words", endsLine("2026-12-14") === "14 Dec 2026" && endsLine(null) === null && endsLine("x") === null);

group("who may confirm (D5)");
const asg = (role, team = "U14A", school = "s1") => [{ role, team, school }];
ok("the coach of the side", mayConfirmAt(asg("coach"), "s1", "U14A"));
ok("not the team manager, who makes and shares the link", !mayConfirmAt(asg("teammanager"), "s1", "U14A"));
ok("not an assistant coach, a parent, or a coach of another side or school", !mayConfirmAt(asg("assistantcoach"), "s1", "U14A") && !mayConfirmAt(asg("guardian"), "s1", "U14A")
   && !mayConfirmAt(asg("coach", "U15A"), "s1", "U14A") && !mayConfirmAt(asg("coach", "U14A", "s2"), "s1", "U14A") && !mayConfirmAt(null, "s1", "U14A"));

group("words and the bulk decline");
ok("a route's own sentence is shown", inviteWords({ detail: "Choose a boy who is on your side now." }) === "Choose a boy who is on your side now.");
ok("without one, a plain sentence by status", inviteWords({ status: 403 }) === "You cannot do that for this side." && /could not/.test(inviteWords({})));
ok("since: a day becomes an instant; a bad day is none", /^\d{4}-\d{2}-\d{2}T/.test(sinceOf("2026-12-01")) && sinceOf("") === null && sinceOf("01/12/2026") === null);

group("the token across Google's redirect");
const store = new Map();
globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
keepToken("not a token"); ok("a malformed token is not kept", keptToken() === null);
keepToken(TOK); ok("a token is kept", keptToken() === TOK);
dropToken(); ok("and dropped", keptToken() === null);
globalThis.sessionStorage = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
ok("a browser with storage blocked is not an error", (keepToken(TOK), keptToken() === null) && (dropToken(), true));

group("the screens, from their source");
const join = readFileSync(new URL("../src/auth/JoinLink.jsx", import.meta.url), "utf8");
ok("the join page draws the school, the side and the sign-in", /join-link-school/.test(join) && /join-link-side/.test(join) && /Sign in with Google/.test(join));
ok("...and no child, coach, count or crest", !/childName|player|coach|follows|requests|crest|logo/i.test(join.replace(/Ask your coach for a new one/g, "").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "")));
const share = readFileSync(new URL("../src/views/inviteLinks.jsx", import.meta.url), "utf8");
ok("the share screen draws the QR from lib/qr.js, with Copy and WhatsApp", /qrPath\(qrMatrix/.test(share) && /invite-copy/.test(share) && /invite-whatsapp/.test(share));
ok("the coach is offered Confirm, never a decline (D5); the bulk decline is the office's", /invite-confirm-/.test(share) && !/invite-request-decline|request-decline/.test(share) && /isOffice && row\.requests/.test(share));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
