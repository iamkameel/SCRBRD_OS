/**
 * The top of the pages people open for the cricket (ui/pageBand.jsx): a name, a line, one main button and a picture that says
 * nothing a person needs, so a screen reader passes it by. And never on a screen that is read, not looked at.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PageBand } from "../src/ui/pageBand.jsx";

let pass = 0, fail = 0;
const ok = (name, cond, got) => { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name}`, got ?? ""); } };
const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");

// A page with one picture names it; one that changes with what is on it (its filter, its part, nothing there yet) names each.
for (const [picture, view] of [["matches", "MatchCentreView"], ["toss", "MatchCentreView"], ["scoreboard", "MatchCentreView"], ["team", "SquadView"],
  ["training", "TrainingView"], ["coaching", "TrainingView"], ["calendar", "CalendarView"], ["competitions", "CompetitionsView"], ["officials", "OfficialsView"],
  ["skills", "SkillsView"], ["analytics", "AnalyticsView"], ["family", "family/matches"], ["scorer", "ScorerHomeView"], ["scorer", "scorebook"],
  ["toss", "../scorer/matchSetup"], ["kitbag", "LogisticsView"], ["pavilion", "LogisticsView"], ["groundstaff", "FieldsView"],
  ["groundstaff", "grounds/keeperday"], ["drinks", "NewsView"]]) {
  const html = renderToStaticMarkup(h(PageBand, { title: "A page", picture, line: "Today 14:30", action: h("button", null, "Go") }));
  ok(`${picture}: the name is the page's heading, once`, (html.match(/<h2/g) ?? []).length === 1 && />A page<\/h2>/.test(html));
  ok(`${picture}: its line and its button`, /Today 14:30/.test(html) && /<button>Go<\/button>/.test(html));
  ok(`${picture}: the picture is decoration (alt="") with its size said, so nothing jumps`, /<img[^>]* alt=""[^>]*width="\d+" height="\d+"/.test(html), html);
  const file = new URL(`../src/assets/pictures/${picture}.webp`, import.meta.url);
  ok(`${picture}: the file is there, and light (under 50 KB)`, existsSync(file) && statSync(file).size < 50 * 1024);
  ok(`${picture}: ${view} draws it`, new RegExp(`<PageBand picture=("${picture}"|\\{[^}]*"${picture}"[^}]*\\})`).test(src(`views/${view}.jsx`)));
}
ok("no line, no empty paragraph", !/<p/.test(renderToStaticMarkup(h(PageBand, { title: "A page", picture: "team" }))));

const files = (/** @type {string} */ dir) => readdirSync(new URL(`../src/${dir}`, import.meta.url), { recursive: true })
  .map((f) => `${dir}/${f}`).filter((f) => f.endsWith(".jsx"));
const drawn = [...files("views"), ...files("scorer")].filter((f) => /<PageBand/.test(src(f))).sort();
ok("the scorer's Today: no picture when something needs them first", /sections\.includes\("p0"\) \? \(\s*<div[\s\S]{0,900}\) : \([\s\S]{0,200}<PageBand picture="scorer"/.test(src("views/ScorerHomeView.jsx")));
ok("on those pages and no other: never the pad, a live score, an injury, a discipline or a safeguarding screen",
  drawn.join() === ["scorer/matchSetup.jsx", ...["AnalyticsView", "CalendarView", "CompetitionsView", "FieldsView", "LogisticsView", "MatchCentreView",
    "NewsView", "OfficialsView", "ScorerHomeView", "SkillsView", "SquadView", "TrainingView", "family/matches", "grounds/keeperday", "me/career", "me/quick", "scorebook"].map((v) => `views/${v}.jsx`)].join(), drawn);

console.log(`\nPAGE BAND: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
