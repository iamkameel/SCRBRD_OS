/**
 * NOTHING FELL OFF (Kameel, 30 Dec 2026): what the pupil's old Passport and Me, the staff's old page on a boy and the
 * career cards showed, each found where My profile draws it now, or named with why it is not there. The career read's own
 * fields, one by one, are apps/web/test/career-page.test.mjs's. The staff's page is drawn here too, with nothing on it twice.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/profile-kept.test.mjs
 */
import { readFileSync } from "node:fs";
let pass = 0, fail = 0;
const ok = (/** @type {string} */ name, /** @type {any} */ cond, /** @type {any} */ saw = undefined) => { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name}`, saw ?? ""); } };
const src = (/** @type {string} */ f) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8").replace(/\{?\/\*[\s\S]*?\*\/\}?/g, "").replace(/^\s*\/\/.*$/gm, "");

/** What was shown, the file that draws it now, and the words in that file that do. @type {[string, string, string][]} */
const NOW = [
  // The Passport's board and its five tabs.
  ["his name, school and side", "views/me/career.jsx", "lines={[[boy.schoolName, boy.team && teamLabel(boy.team)]"],
  ["the hand he bats with, his shirt and what he bowls", "views/me/career.jsx", "[[captain, shirt, bat], [ball]]"],
  ["runs", "views/me/scoreboard.jsx", 'testid="passport-runs"'], ["wickets", "views/me/scoreboard.jsx", 'testid="passport-wickets"'],
  ["average", "views/me/scoreboard.jsx", 'testid="passport-avg"'], ["strike rate", "views/me/scoreboard.jsx", 'testid="passport-sr"'], ["economy", "views/me/scoreboard.jsx", 'testid="passport-econ"'],
  ["caps, and the day of the first", "views/me/scoreboard.jsx", "Caps are those for the {teamLabel(team)}: cap {cap.capNo}"], ["what the figures rest on, a scorebook's innings with them", "views/me/scoreboard.jsx", "basisWords(career)"],
  ["each season's batting and bowling", "views/me/career.jsx", 'testid="passport-season-bowl"'], ["the season innings by innings", "views/me/career.jsx", 'testid="passport-trend"'],
  ["how he is out", "views/me/career.jsx", 'testId="passport-how-out"'], ["how he takes wickets", "views/me/career.jsx", 'testId="passport-how-wickets"'],
  ["the wagon wheel, where he meets the ball and which way it goes", "views/me/career.jsx", "<CareerWagonWheel player="],
  ["honours, colours and caps, a withdrawn one with its date", "views/me/career.jsx", 'testid="passport-honour-withdrawn"'], ["what an honour was given for, and whether it is on the public board", "views/me/career.jsx", "h.citation"],
  ["milestones, and whether the scorer has confirmed the match", "views/me/career.jsx", "<SealMark sealed={m.sealed}"], ["personal bests", "views/me/career.jsx", "<PersonalBests"],
  ["each line of his record, who confirmed it and when", "views/me/career.jsx", "recordWords(l, dayMonthYear)"], ["compare with a team-mate", "views/family/pupil.jsx", "<Compare role="],
  // Me.
  ["his health", "views/family/pupil.jsx", 'testid="me-health"'], ["health monitoring's consent", "views/family/pupil.jsx", "<HealthConsentSection"], ["his ratings", "views/family/pupil.jsx", 'testid="me-ratings"'],
  ["his bowling load", "views/family/pupil.jsx", 'testid="me-bowling"'], ["his record as the school has it", "views/family/pupil.jsx", 'testid="me-record"'], ["his conduct", "views/family/pupil.jsx", 'testid="me-conduct"'],
  ["where his record may travel, his own", "views/family/pupil.jsx", 'data-testid="me-passport"'], ["the way to Settings", "views/family/pupil.jsx", 'testid="me-settings"'],
  // The staff's page on a boy: its head, its panel and its tabs.
  ["captain or vice-captain", "views/profiles/boyPage.jsx", '"Vice-captain"'], ["his fitness, for who reads it", "views/profiles/boyPage.jsx", 'data-testid="player-page-fitness"'],
  ["his next fixture and his answer", "views/profiles/boyPage.jsx", "<NextFixture on={on}/>"], ["his load this week", "views/profiles/boyPage.jsx", "<WeekLoad on={on}/>"], ["Set availability and Edit profile", "views/profiles/boyPage.jsx", "<Actions player={p}"],
  ["his coach's score for each skill", "views/profiles/boyPage.jsx", "<SkillScores groups={groups}"], ["his ratings as a shape, and the overall", "views/me/career.jsx", "<SkillsShape skills={radar}"],
  ["his highest scores", "views/me/career.jsx", "<TopScoresList"], ["his form, last innings first, each to its match", "views/me/career.jsx", 'testid="profile-innings-list"'], ["against each opponent", "views/me/career.jsx", "<AgainstSchools"],
  ["the role he plays", "views/ProfilesView.jsx", '["Plays as", roleWord(p.role)]'], ["where he bats", "views/ProfilesView.jsx", '["Bats", p.battingPos'], ["his date of birth", "views/ProfilesView.jsx", '["Born", p.born'],
  ["his height and weight, and that they are kept shut", "views/ProfilesView.jsx", '["Height and weight", covered'], ["his home town and house", "views/ProfilesView.jsx", '["School house", p.houseAtSchool]'], ["what is written about him", "views/ProfilesView.jsx", "note: p.bio"],
  ["his injury, its phase and the day he is back", "views/ProfilesView.jsx", 'data-testid="boy-injury"'], ["his coaches' notes, for the principal", "views/ProfilesView.jsx", 'id: "boy-notes"'], ["his conduct record", "views/ProfilesView.jsx", 'id: "boy-conduct"'],
  ["where his record may travel", "views/ProfilesView.jsx", 'id: "player-passport-consent"'],
];
for (const [what, file, words] of NOW) ok(what, src(file).includes(words), `${file} has no ${words}`);

/** What is not on it, and why. */
const LEFT_OUT = {
  "the tabs": "one scroll, with a row of jumps under the board",
  "\"Your last innings\", eight figures in a row": "every innings is listed, newest first, with how he was out",
  "each fifty and hundred as a milestone of its own": "the first of each is a milestone; every one is in his innings and his highest scores",
  "the number in a circle": "his picture stands there, and his shirt is on the banner",
  "his figures as sentences beside the board": "the board says them, and Career in full says every one",
  "maidens, season form and opponents in the demonstration": "sample figures of players who do not exist; no read has ever answered them",
  "the word for a skill (Elite, Good, Avg, Dev)": "it judged a child on a scale out of 100 his coach never used",
  "the sides he came through, as a path": "each side's cap, its number, his games in it and his first day are with his honours",
  "the read's own words for how sure a line is": "said as who confirmed it, and when",
};
ok("each thing left out says why", Object.values(LEFT_OUT).every((w) => w.length > 20));

const boy = src("views/profiles/boyPage.jsx"), staff = src("views/ProfilesView.jsx"), career = src("views/me/career.jsx");
ok("the staff's page is his own page: the same component, with his banner and board", boy.includes("<CareerPage boy={p}") && !/head=\{false\}/.test(boy));
ok("...and it cannot change his picture", !/\bself\b(?=[\s/>=])/.test(boy.slice(boy.indexOf("<CareerPage"), boy.indexOf("more={[["))) && career.includes("change={self}"));
ok("his honours are drawn once: no second Recognition card", !/RecognitionCard|recognition-card/.test(staff) && !/useLive\("recognition"/.test(staff + boy));
ok("...nor his figures, his form or his highest scores a second time", !/figureLines|formRows|<TopScores/.test(boy));
ok("a part behind a tap is not there until it is opened, so it asks for nothing", src("views/me/fold.jsx").includes("{open && <div"));
const career_ = career;
{
  const { careerInFull } = /** @type {any} */ (await import("../src/lib/careerPage.js")), { rateOrCount, seasonLine } = await import("../src/lib/figureWords.js");
  const { createElement: h } = await import("react"), { renderToStaticMarkup } = await import("react-dom/server");
  const { Scoreboard } = await import("../src/views/me/scoreboard.jsx"), { factsOf } = await import("../src/views/me/career.jsx"), { asCareer } = await import("../src/lib/live.js");
  const career = asCareer({ player_id: "p", runs: 56, bat_matches: 9, balls_faced: 70, dismissals: 4, bowl_matches: 35, runs_conceded: 903, balls_bowled: 833, wickets: 26, matches_played: 37 });
  const board = (/** @type {"bat" | "bowl" | "field" | "keep"} */ leads, keep = null, /** @type {any} */ o = {}) => renderToStaticMarkup(h(Scoreboard, /** @type {any} */ ({ career, careerRead: { rows: [career], loading: false, error: null, live: true }, parts: ["bat", "keep", "bowl", "field"], retry: () => {}, blocked: false, self: true, leads, whose: "p", since: null, capDay: false, team: "1XI",
    cap: { appearances: 35, capNo: 4, firstOn: "2024-01-20" }, field: null, keep, keeper: !!keep, board: { matches: career.matches, innings: 9, bowled: 35, highest: "16*", best: "3/28", fifties: 0, hundreds: 0 }, ...o })));
  const rows = (/** @type {string} */ html) => [...html.matchAll(/<dl data-testid="passport-(with-bat|with-ball|hands|gloves)"[\s\S]*?<\/dl>/g)].map((m) => `${m[1]}: ${[...m[0].matchAll(/<dd[^>]*>([^<]*)<\/dd><dt[^>]*>([^<]*)/g)].map((x) => `${x[2]} ${x[1]}`).join(", ")}`);
  const b = board("bowl"), blue = [...b.matchAll(/<dl data-testid="passport-with-ball"[\s\S]*?<\/dl>/g)][0]?.[0] ?? "";
  ok("a bowler's board: his bowling first, one craft to a row, so an average under his wickets is his bowling average", rows(b).join(" | ") === "with-ball: Best 3/28, Average 34.73, Economy 6.50 | with-bat: Runs 56, Highest 16*, Average 14.00", rows(b));
  ok("...each row one colour", !blue.includes("#ffd166") && blue.includes("#8ab8ff") && /in <span data-testid="profile-innings">35<\/span> innings/.test(b));
  ok("a batter's and a keeper's as they were", rows(board("bat")).join(" | ") === "with-bat: Highest 16*, Average 14.00, Strike rate 80.00 | with-ball: Wickets 26, Best 3/28, Economy 6.50" && rows(board("bat", /** @type {any} */ ({ a: 9, b: 5, kept: 42 }))).map((r) => r.split(":")[0]).join() === "with-bat,gloves,with-ball", rows(board("bat")));
  const over = asCareer({ player_id: "p", runs: 283, bat_matches: 29, balls_faced: 274, dismissals: 19, bowl_matches: 1, runs_conceded: 7, balls_bowled: 6, wickets: 0, matches_played: 43 }), one = { a: 0, b: 0, kept: 1 };
  const day = rows(board("bat", /** @type {any} */ ({ a: 9, b: 5, kept: 43 }), { career: over, parts: ["bat", "keep", "field", "bowl"], trade: false }));
  ok("a keeper's one over: his bowling is a row of its own, last, with counts and no rate made of six balls", day.map((r) => r.split(":")[0]).join() === "with-bat,gloves,with-ball" && /Wickets 0, Best 3\/28, Over 1$/.test(day[2]), day);
  ok("...and before it, no row, nor while his figures are read", rows(board("bat", /** @type {any} */ ({ a: 9, b: 5, kept: 42 }), { parts: ["bat", "keep", "field"], trade: false })).length === 2 && !rows(board("bat", null, { career: null, parts: ["bat", "field"], trade: false, keeper: false })).some((r) => /with-ball/.test(r)));
  ok("a batter handed the gloves for an innings: his catches where they were, and the innings kept in a row under them", rows(board("bat", /** @type {any} */ (one), { keeper: false, field: { a: 12, b: 1, kept: 0 }, parts: ["bat", "field", "keep"], trade: false })).slice(1).join(" | ") === "hands: Catches 12, Run out 1 | gloves: Innings kept 1");
  const unbatted = asCareer({ player_id: "p", runs: 0, bat_matches: 0, balls_faced: 0, dismissals: 0, bowl_matches: 0, runs_conceded: 0, balls_bowled: 0, wickets: 0, matches_played: 2 }), sheet = { matches: 2, innings: 0, bowled: 0, highest: null, best: null, fifties: 0, hundreds: 0 };
  const words = (/** @type {string} */ html) => (html.match(/passport-(?:runs|wickets|balls|hands)" class="sr-only">[^<]*/)?.[0].replace(/^.*>/, "") ?? "?") + " " + (html.match(/text-wrap:balance">(.*?)<\/p>/)?.[1] ?? "?").replace(/<[^>]+>/g, "");
  const gloved = board("keep", /** @type {any} */ ({ a: 0, b: 1, kept: 1 }), { career: unbatted, board: sheet, keeper: false, batted: false, parts: ["bat", "field", "keep"], trade: false });
  ok("a boy who has kept and never batted: his stumping on the flaps, said once, and no batting row", words(gloved) === "1 stumping in 1 innings" && rows(gloved).length === 0 && !/Average|Strike rate|Balls? faced|Highest/.test(gloved.replace(/<details[\s\S]*?<\/details>/, "")), [words(gloved), rows(gloved)]);
  const spell = (/** @type {number} */ w, /** @type {number} */ n) => board("bowl", null, { career: asCareer({ player_id: "p", runs: 0, bat_matches: 0, balls_faced: 0, dismissals: 0, bowl_matches: 1, runs_conceded: 7, balls_bowled: n, wickets: w, matches_played: 1 }), board: { ...sheet, bowled: 1, best: `${w}/7` }, batted: false, keeper: false, parts: ["bat", "field", "bowl"], trade: false });
  ok("...who has bowled: his wickets, or the balls he bowled before he has one", words(spell(2, 12)) === "2 wickets in 1 innings" && rows(spell(2, 12)).join() === "with-ball: Best 2/7, Runs conceded 7, Overs 2" && words(spell(0, 8)) === "8 balls bowled in 1 innings" && rows(spell(0, 8)).join() === "with-ball: Wickets 0, Best 0/7, Overs 1.2", [words(spell(2, 12)), rows(spell(2, 12)), words(spell(0, 8)), rows(spell(0, 8))]);
  const unfaced = rows(board("bat", null, { career: asCareer({ player_id: "p", runs: 0, bat_matches: 1, balls_faced: 0, dismissals: 1, bowl_matches: 0, balls_bowled: 0, wickets: 0, matches_played: 1 }), board: { ...sheet, innings: 1, highest: "0" }, keeper: false, parts: ["bat", "field"], trade: false }));
  ok("run out without facing: no average and no strike rate made of no balls", unfaced.join() === "with-bat: Highest 0", unfaced);
  const full = (/** @type {any[]} */ ...a) => careerInFull(...a).map((/** @type {any} */ g) => g.title).join();
  ok("Career in full has his bowling from the first ball, a wide, and not before", full({ ...over, ballsBowled: 0 }, [], rateOrCount, true) === "Batting,Bowling" && full({ ...over, ballsBowled: 0 }, [], rateOrCount, false) === "Batting");
  ok("every part asks once whether he has: the tab, the board, the season, Career in full and the headings", /const \{ bowls, keeps \} = doneOf\(/.test(career_) && (career_.match(/parts=\{turns\}/g) ?? []).length === 2 && /<InFull career=\{career\} seasons=\{seasons\} bowls=\{bowls\}\/>/.test(career_) && /!withBall \? \[\] : \[\["bowling"/.test(career_) && !/ballsBowled > 0/.test(src("views/me/scoreboard.jsx")));
  const few = asCareer({ player_id: "p", runs: 7, bat_matches: 1, balls_faced: 5, dismissals: 1, bowl_matches: 1, runs_conceded: 7, balls_bowled: 6, wickets: 1, matches_played: 1 });
  ok("a rate under thirty balls gives way to a count with its own name, never a sentence in a number's place", ["avg", "sr", "econ", "bowlAvg"].map((k) => { const r = rateOrCount(/** @type {any} */ (k), few); return `${r.label} ${r.text}`; }).join() === "Time out 1,Balls faced 5,Over 1,Runs conceded 7"
    && !/guide/.test(board("bat", null, { career: few })) && /start from 30 balls, faced for batting and bowled for bowling/.test(board("bat", null, { career: few })) && rateOrCount("avg", career).text === "14.00");
  ok("...in Career in full the count is there already, so it is said once, and the economy is his overs", JSON.stringify(careerInFull(few, [], rateOrCount).map((/** @type {any} */ g) => g.rows.map((/** @type {any} */ r) => r[0]))).includes('["Innings","Runs","Balls faced","Times out","Fours","Sixes"],["Wickets","Balls bowled","Runs conceded","Over"'), JSON.stringify(careerInFull(few, [], rateOrCount)));
  const line = seasonLine({ ...few, currentSeason: true }, "self", { plain: true });
  ok("...and a sentence leaves the rate out", line.bat === "You have made 7 runs in 1 innings" && line.bowl === "You have taken 1 wicket" && line.econ === null, line);
  const { CRICKETERS, pictureByPlay, sceneOf } = await import("../src/lib/personPicture.js"), { pictureOfPlayer } = await import("../src/lib/myWork.js"), { ProfileBanner } = await import("../src/views/me/banner.jsx"), { PICTURES } = await import("../src/ui/pageBand.jsx");
  const pics = (/** @type {any} */ own, scene = "skills") => [...renderToStaticMarkup(h(ProfileBanner, /** @type {any} */ ({ name: "A Boy", scene, lines: [], own, whose: null }))).matchAll(/pictures\/([a-z]+)\.webp/g)].map((m) => m[1]);
  ok("the face in the frame and the figure on the green are one cricketer, by default", ["batter", "bowler", "allrounder", "keeper", null].every((r) => { const p = pics(pictureByPlay(r), pictureOfPlayer(r)); return p.length === 2 && p[0] === p[1] && sceneOf(pictureByPlay(r).drawing) === pictureOfPlayer(r); }), ["batter", "allrounder"].map((r) => pics(pictureByPlay(r), pictureOfPlayer(r))));
  ok("...and whichever he chooses, a boy or an adult; with his initials the page's own drawing stays", CRICKETERS.every((c) => { const p = pics({ drawing: c.id, ground: "sky" }); return p.length === 2 && p[0] === p[1] && Object.hasOwn(PICTURES, c.from); }) && pics({ drawing: "initials", ground: "sky" }, "scorer").join() === "scorer");
  ok("matches are every one he played, said, with what a cap is", />37<\/span> matches/.test(b) && /on the team sheet for or are in the scorer/.test(b) && /Caps are those for the 1st XI: cap 4\./.test(b));
  const facts = (/** @type {any} */ o) => factsOf({ squadNo: 9, batHand: "R", ...o }, null).join(" | ");
  ok("a bowler's banner says how he bowls first, in the words there are", facts({ role: "bowler", bowlStyle: "F", bowlArm: "R" }) === "Shirt 9 · Bowls right-arm fast | Right-hand bat" && facts({ role: "bowler", bowlStyle: "F" }) === "Shirt 9 · Bowls fast | Right-hand bat" && facts({ role: "allrounder", bowlStyle: "S" }) === "Shirt 9 · Right-hand bat | Bowls spin" && facts({ role: "bowler" }) === "Shirt 9 · Right-hand bat | ", [facts({ role: "bowler", bowlStyle: "F" }), facts({ role: "bowler" })]);
  const { Honours } = await import("../src/views/me/career.jsx").then((m) => ({ Honours: m.HonourLine }));
  const said = (/** @type {any} */ r) => renderToStaticMarkup(h(Honours, { h: r })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  ok("a cap: its number, his games and his first day", said({ family: "cap", kind: "cap", label: "1XI cap #7 · 12 appearances", on: "2025-02-08", isPublic: true }) === "1XI cap #7 · 12 appearances · first 8 Feb 2025", said({ family: "cap", kind: "cap", label: "1XI cap #7 · 12 appearances", on: "2025-02-08", isPublic: true }));
  ok("an honour: its season, what it was for, and that the public board has it", said({ family: "honour", kind: "colours", label: "Full colours", season: "2025", citation: "For the season", isPublic: true }) === "Full colours · 2025 For the season · On the public board", said({ family: "honour", kind: "colours", label: "Full colours", season: "2025", citation: "For the season", isPublic: true }));
}
console.log(`\nPROFILE KEPT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
