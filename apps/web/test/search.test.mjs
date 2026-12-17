// Search that finds the right thing (Kameel, 17 Dec 2026): lib/search.js — folding, word order, accents, the
// three tiers, ties by type, the caps and "Show all".
import { CAPS, capped, dateWords, foldForSearch, rankFound, searchable, sideSearchName, tierOf, typePlural, searchWords } from "../src/lib/search.js";

let bad = 0, good = 0;
const ok = (name, cond, extra) => { if (!cond) { bad++; console.error(`FAIL ${name}`, extra ?? ""); } else { good++; console.log(`ok   ${name}`); } };
const names = (/** @type {any[]} */ rs) => rs.map((r) => r.name);

// ── Folding ──
ok("case does not matter", foldForSearch("JOHN Smith") === "john smith");
ok("accents do not matter (NFD, marks stripped)", foldForSearch("Zoë") === "zoe" && foldForSearch("Andrés Müller") === "andres muller" && foldForSearch("Ç") === "c");
ok("a precomposed and a decomposed accent fold the same", foldForSearch("Zoë") === foldForSearch("Zoë"));
ok("another script's vowel signs are kept: राम is not रमा", foldForSearch("राम") !== foldForSearch("रमा")
  && foldForSearch("राम") === "राम" && tierOf(searchWords("रमा"), "राम") === 0 && tierOf(searchWords("राम"), "राम") === 3);
ok("letters NFD leaves whole are spelled out", foldForSearch("Søren Łukasz Strauß") === "soren lukasz strauss");
ok("an apostrophe joins: O'Brien is obrien", foldForSearch("O'Brien") === "obrien" && foldForSearch("O’Brien") === "obrien");
ok("other punctuation is a space, spaces single", foldForSearch("  Smith-Jones,  K. ") === "smith jones k");
ok("Westville Boys' High folds whole", foldForSearch("Westville Boys' High") === "westville boys high");
ok("nothing folds to nothing", foldForSearch(null) === "" && foldForSearch(undefined) === "" && searchWords("  ") .length === 0);
ok("two letters is the least searched", !searchable("j") && !searchable(" j ") && searchable("jo") && !searchable("é") && searchable("zö"));

// ── Tiers ──
const q = (/** @type {string} */ s) => searchWords(s);
ok("the whole name, in order, is tier 3", tierOf(q("john smith"), "John Smith") === 3);
ok("word order does not matter: smith john is the whole name", tierOf(q("smith john"), "John Smith") === 3);
ok("accents and case do not matter for the whole name", tierOf(q("zoe marais"), "Zoë Marais") === 3);
ok("a word starting with the query is tier 2", tierOf(q("smi"), "John Smith") === 2 && tierOf(q("smith"), "John Smith") === 2);
ok("every word must start a word: smi jo is tier 2", tierOf(q("smi jo"), "John Smith") === 2);
ok("inside a word is tier 1", tierOf(q("mit"), "John Smith") === 1);
ok("a word not there at all is no match", tierOf(q("john brown"), "John Smith") === 0 && tierOf(q("xq"), "John Smith") === 0);
ok("a question finds no player (Enter still asks Stats-Magic)", tierOf(q("what is james whitfield's strike rate"), "James Whitfield") === 0);
ok("the other words are searched, never as the whole name", tierOf(q("saturday"), "Hilton v Westville", ["saturday sat 5 december"]) === 2
  && tierOf(q("hilton v westville"), "Hilton v Westville", []) === 3
  && tierOf(q("hilton saturday"), "Hilton v Westville", ["saturday"]) === 2);
ok("an empty query matches nothing", tierOf([], "John Smith") === 0);

// ── Ranking ──
const items = [
  { type: "match", name: "Hilton 1st XI v Smithfield 1st XI", other: [] },
  { type: "player", name: "Kyle Goldsmith" },
  { type: "player", name: "Smith Ndlovu" },
  { type: "staff", name: "John Smith" },
  { type: "player", name: "John Smith" },
  { type: "school", name: "Smithson College" },
];
const r = rankFound("smith john", items);
ok("rank: only items with every word", names(r).join("|") === "John Smith|John Smith", names(r));
ok("rank: a tie in tier goes by type order (player before staff)", r[0].type === "player" && r[1].type === "staff");
const r2 = rankFound("smith", items);
ok("rank: a one-word name equal to the query is tier 3, first whatever its type",
  rankFound("smithson", [...items, { type: "school", name: "Smithson" }])[0].name === "Smithson");
ok("rank: word starts (tier 2) come before contains (tier 1)",
  r2.findIndex((x) => x.name === "Kyle Goldsmith") > r2.findIndex((x) => x.name === "Smithson College")
  && r2.find((x) => x.name === "Kyle Goldsmith")?.tier === 1, r2.map((x) => `${x.name}:${x.tier}`));
ok("rank: within a tier, type order, then the read's own order",
  names(r2.filter((x) => x.tier === 2)).join("|") === "Smith Ndlovu|John Smith|John Smith|Hilton 1st XI v Smithfield 1st XI|Smithson College",
  r2.map((x) => `${x.type}:${x.name}:${x.tier}`));
ok("rank: a whole-name match beats a word start of an earlier type",
  rankFound("smithson college", items)[0].name === "Smithson College" && rankFound("smithson college", items).length === 1);
ok("rank: one letter searches nothing", rankFound("s", items).length === 0);
ok("rank: accents in the data", names(rankFound("zoe", [{ type: "player", name: "Zoë Marais" }, { type: "player", name: "Zola Budd" }])).join("|") === "Zoë Marais");
ok("rank: accents in the query", names(rankFound("Zoë", [{ type: "player", name: "Zoe Marais" }])).join("|") === "Zoe Marais");
ok("rank: no item is changed, each carries its tier", (() => { const x = rankFound("john", items); return x.every((i) => typeof i.tier === "number") && items.every((i) => !("tier" in i)); })());

// ── Dates and sides ──
ok("a fixture's day in words", dateWords("2026-12-05") === "saturday sat 5 december dec 2026 2026-12-05", dateWords("2026-12-05"));
ok("a day that is not one gives no words", dateWords(null) === "" && dateWords("soon") === "" && dateWords("2026-13-01") === "");
ok("a match is found by its day's words", tierOf(q("sat 5 dec"), "Hilton v Westville", [dateWords("2026-12-05")]) === 2
  && tierOf(q("december"), "Hilton v Westville", [dateWords("2026-12-05")]) === 2);
ok("a side's name", sideSearchName("Hilton College", "1XI") === "Hilton College 1st XI" && sideSearchName(null, "U15A") === "U15A");

// ── Caps and Show all ──
const many = Array.from({ length: 9 }, (_, i) => ({ type: "player", name: `Boy ${i}` }))
  .concat(Array.from({ length: 2 }, (_, i) => ({ type: "staff", name: `Coach ${i}` })))
  .concat(Array.from({ length: 5 }, (_, i) => ({ type: "match", name: `Match ${i}` })));
const c = capped(many);
ok("caps: players held to four, matches to three, staff under its cap whole",
  c.shown.filter((x) => x.type === "player").length === CAPS.player && c.shown.filter((x) => x.type === "match").length === CAPS.match
  && c.shown.filter((x) => x.type === "staff").length === 2);
ok("caps: each type held back says its whole count, in type order",
  JSON.stringify(c.more) === JSON.stringify([{ type: "player", total: 9 }, { type: "match", total: 5 }]), c.more);
const c2 = capped(many, ["player"]);
ok("Show all players: every player, the others still capped",
  c2.shown.filter((x) => x.type === "player").length === 9 && c2.shown.filter((x) => x.type === "match").length === 3
  && JSON.stringify(c2.more) === JSON.stringify([{ type: "match", total: 5 }]));
ok("caps keep the ranked order", capped(rankFound("boy", many)).shown.map((x) => x.name).join("|") === "Boy 0|Boy 1|Boy 2|Boy 3");
ok("plural words", typePlural("player") === "players" && typePlural("match") === "matches" && typePlural("staff") === "staff");

console.log(`\n${good} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
