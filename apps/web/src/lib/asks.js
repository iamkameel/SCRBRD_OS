/**
 * WHAT SCRBRD IS ASKING THE READER FOR (db/238; Kameel, 26 Dec 2026: "our own
 * system should be prompting for these things").
 *
 * GET /api/read/asks_mine, worked out by the server as it is read: a thing done
 * is gone from it. Two places draw it. A parent's and a pupil's own go on the
 * to-do list on their Home (lib/todo.js R11). Everybody else's are the card on
 * Today, "SCRBRD is asking you" (views/asksMine.jsx): each a count and by when,
 * and one tap deeper the boys it is about, each opening his profile, because
 * that is where it is done.
 *
 * Nothing medical comes here: the server leaves it out (GA-I19 D5). Its notice
 * opens Injuries, below.
 *
 * Pure: no React, no DOM, no clock.
 */
import { longDate } from "./linkWords.js";

/**
 * @typedef {{ id: string, name: string, team: string | null, dueOn: string | null }} AskedAbout
 * @typedef {{ kind: string, school: string, schoolName: string, why: string, n: number, dueOn: string | null,
 *             overdue: boolean, askedAt: string | null, children: AskedAbout[] }} Ask
 * @typedef {{ key: string, kind: string, school: string, here: boolean, fact: string, under: string, how: string, boys: AskedAbout[],
 *             door: { page: string, label: string, fix?: string } | null }} AskRow
 */

/** A row of asks_mine. @param {any} r @returns {Ask} */
export const asAsk = (r) => ({ kind: r.kind, school: r.school_id, schoolName: r.school_name, why: r.why, n: r.n, dueOn: r.due_on ?? null,
  overdue: r.overdue === true, askedAt: r.asked_at ?? null, children: Array.isArray(r.children) ? r.children : [] });

/** His family's, and his own: the to-do list says those. @param {Ask} a */
export const isFamilys = (a) => a.why === "parent" || a.why === "self";

const count = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many) => (n === 1 ? one : `${n} ${many}`);

/** What each kind says to whoever does it. @type {Record<string, (a: Ask) => { fact: string, how: string, door?: AskRow["door"] }>} */
const SAYS = {
  identity: (a) => ({ fact: count(a.n, "A boy has no identity number", "boys have no identity number"),
    how: "No parent of his is linked on SCRBRD to ask. Link a parent, record the number, or record that the family has none. He plays either way." }),
  identity_seen: (a) => ({ fact: count(a.n, "An identity document to see", "identity documents to see"),
    how: "The number is on record. Look at the paper, then tap \"Document seen\" on his profile." }),
  born: (a) => ({ fact: count(a.n, "A date of birth to confirm", "dates of birth to confirm"),
    how: "He is eighteen, or will be within 60 days. Look at the paper, and confirm the date on his profile." }),
  contacts: (a) => ({ fact: count(a.n, "Check whom to ring for a boy", "boys: check whom to ring"),
    how: "A parent's link to him has ended. Check that every number is still somebody to ring, then say so on his profile." }),
  clearance_own: (a) => ({ fact: a.overdue ? count(a.n, "Your clearance has run out", "of your clearances have run out, or soon will") : count(a.n, "Your clearance runs out soon", "of your clearances run out soon"),
    how: "Renew it and give the new one to the school, which records it. Nobody records their own." }),
  clearance_keep: (a) => ({ fact: a.overdue ? count(a.n, "A clearance has run out", "clearances have run out, or soon will") : count(a.n, "A clearance runs out soon", "clearances run out soon"),
    how: "", door: { page: "staff", label: "The register", fix: "register" } }),
  over_age: (a) => ({ fact: count(a.n, "A boy is over his side's age group", "boys are over their side's age group"),
    how: "Move him to a side of his own age group, on his profile. SCRBRD moves nobody.", door: { page: "record", label: "Season", fix: "season" } }),
  moving_up: (a) => ({ fact: count(a.n, "A boy in your side moves up an age group", "boys in your side move up an age group"),
    how: "He is over your side's age group for the season, so he can't be picked for it. The school office moves him." }),
  join_decide: (a) => ({ fact: count(a.n, "Two records may be one boy: you decide", "pairs of records may each be one boy: you decide"),
    how: "It takes two people: somebody has asked, and you are the second. Have his identity document in your hand." }),
  join_undo: (a) => ({ fact: count(a.n, "A join of two records is to be undone: yes or no?", "joins of two records are to be undone: yes or no?"),
    how: "It takes two people: somebody has asked, and you are the second." }),
  link_second: (a) => ({ fact: count(a.n, "A parent who works here: yes or no?", "parents who work here: yes or no?"),
    how: "Somebody at the school linked them by hand, and it takes two people. Until you say yes they read nothing of the boy." }),
  parent_home: (a) => ({ fact: count(a.n, "A parent asks to be let in", "parents ask to be let in"),
    how: "They asked from home, and it takes two people. Each one says what ties them to the boy and what is missing. Until you say yes they read nothing of him." }),
  page_second: (a) => ({ fact: count(a.n, "A pupil's own page: yes or no?", "pupils' own pages: yes or no?"),
    how: "One person at the school did both halves of it, and it takes two people. It is shut until you say yes." }),
  age_sheet: (a) => ({ fact: count(a.n, "A boy is too old for a sheet he is on", "boys are too old for a sheet they are on"),
    how: "Open the coming fixture, change the side, and take him off it. Until then the side can't be changed." }),
};

/** Answered under its own row on Today (views/recordjoin.jsx), and on no other page. */
const HERE = new Set(["join_decide", "join_undo", "link_second", "page_second", "parent_home"]);

/** Why it has come to him, where it isn't plainly his. @param {Ask} a */
const whyYou = (a) => (a.why === "principal" && a.kind.startsWith("join") ? "one person holds the office's job" : a.why === "owner" || a.why === "superadmin" ? "nobody at the school can" : a.why === "added" ? "you added him" : null);

/** By when, as the server says it. @param {Ask} a */
const when = (a) => (!a.dueOn ? null : a.kind.startsWith("clearance") ? (a.n === 1 ? longDate(a.dueOn) : `the first on ${longDate(a.dueOn)}`)
  : a.overdue ? `overdue since ${longDate(a.dueOn)}` : `by ${longDate(a.dueOn)}`);

/**
 * Today's rows: everything asked of him but what his own family's list says. The
 * school is named where he is asked for more than one.
 * @param {Ask[]} asks  @returns {AskRow[]}
 */
export function askRows(asks) {
  const mine = (asks ?? []).filter((a) => !isFamilys(a) && Object.hasOwn(SAYS, a.kind) && a.n > 0);
  const many = new Set(mine.map((a) => a.school)).size > 1;
  return mine.map((a) => {
    const s = SAYS[a.kind](a);
    return { key: `${a.kind}:${a.school}`, kind: a.kind, school: a.school, here: HERE.has(a.kind), fact: s.fact, how: s.how, boys: a.children, door: s.door ?? null,
             under: [when(a), many ? a.schoolName : null, whyYou(a)].filter(Boolean).join(" · ") };
  });
}

// ── The notice's door ──────────────────────────────────────────────

/** Each ask's notice, by the start of its title (db/238 ask_words()), and the page that settles it. A lift's names no page: the fixture is on Home. */
const NOTICE = Object.freeze([
  ["A boy hurt in a match is still open", "injuries", "Open Injuries"],
  ["An injury is due to be looked at", "injuries", "Open Injuries"],
  ["Injuries are due to be looked at", "injuries", "Open Injuries"],
  ["Nobody can close an injury", "staff", "Open People"],
  ["A clearance ", "staff", "Open the register", "register"],
  ["A boy is over his side's age group", "record", "Open Season", "season"],
  ["Boys are over their side's age group", "record", "Open Season", "season"],
  ["A boy in your side moves up", "dashboard", "See who"],
  ["Boys in your side move up", "dashboard", "See who"],
  ["A boy is too old for a sheet", "dashboard", "See who"],
  ["Boys are too old for a sheet", "dashboard", "See who"],
  ["Two records may be one boy", "dashboard", "Open it"],
  ["Records that may be one boy", "dashboard", "Open them"],
  ["A join of two records is to be undone", "dashboard", "Open it"],
  ["Joins of two records are to be undone", "dashboard", "Open them"],
  ["A parent link is waiting for you", "dashboard", "Open it"],
  ["Parent links are waiting for you", "dashboard", "Open them"],
  ["A parent asks to be let in", "dashboard", "Open it"],
  ["Parents ask to be let in", "dashboard", "Open them"],
  ["No bus is booked", "logistics", "Open Transport"],
  ["A scorer or an umpire is not named", "officials", "Open Officials"],
  ["Playing conditions are not set", "competitions", "Open Competitions"],
  ["Somebody is waiting to be let in", "staff", "Open People"],
  ["People are waiting to be let in", "staff", "Open People"],
  ["An identity number is ", "dashboard", "See who"],
  ["An identity document is waiting", "dashboard", "See who"],
  ["A date of birth is waiting", "dashboard", "See who"],
  ["Check whom to ring", "dashboard", "See who"],
]);

/** In a parent's app every ask is settled from Family; in a pupil's, from his Home. */
const FAMILYS = ["An identity number is ", "The school's terms are waiting for you", "Is this your child signing in?", "Your child's own page has opened"];

/**
 * Where an ask's notice leads in this reader's app, or null: a notice that is not an ask, or a page his menu has not got.
 * @param {any} n  a row from asNotification()
 * @param {{ persona: "family" | "pupil" | null, nav: string[] }} reader
 * @returns {{ to: string, words: string, fix?: string } | null}
 */
export function askLink(n, { persona, nav }) {
  if (n?.type !== "system" || n.subjectKind !== "system" || n.retracts || typeof n.title !== "string") return null;
  const has = (/** @type {string} */ p) => (nav ?? []).includes(p);
  if (persona === "family") return FAMILYS.some((t) => n.title.startsWith(t)) && has("family") ? { to: "family", words: "Open Family" } : null;
  if (persona) return null;
  const d = NOTICE.find(([t]) => n.title.startsWith(t));
  return d && has(d[1]) ? { to: d[1], words: d[2], ...(d[3] ? { fix: d[3] } : {}) } : null;
}
