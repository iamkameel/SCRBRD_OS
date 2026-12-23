/**
 * The demo's match: a T20's first innings in its seventh over, as the pad's
 * `resume`. Built from the events the pad itself records (opening.js,
 * delivery.js), each ball stamped with who was in when it was bowled, so the
 * board, the cards, the wagon wheel and undo all fold one log.
 *
 * Every player is invented. No name is in db/98 or tools/demo-cast.mjs, and
 * apps/web/test/demo-match.test.mjs holds that.
 *
 * `cfg.demo` with no matchId is what keeps it on the page (engine.jsx).
 */
import { CAPTURE_PROFILE, DISMISSAL, SECTORS, ball, batters, bowler, deriveInnings, newEventId } from "@scrbrd/scoring";
import { crease, deliveryEvents } from "../scorer/delivery.js";
import { openingEvents } from "../scorer/opening.js";
import { VISITORS } from "./home.js";

export const HOME_XI = ["L. Thorburn", "S. Mncube", "W. Steynberg", "P. Reddiar", "K. Masuku", "C. Fairbairn",
  "M. Ebrahim", "A. Crossley", "H. Lockwood", "D. Lombaard", "J. Kettle"];
export const VISITORS_XI = ["R. Penhaligon", "B. Harcourt", "S. Moodliar", "D. Whitcombe", "E. Botma", "L. Ngubo",
  "V. Perumal", "O. Strachan", "T. Ashgrove", "N. Bezuidt", "G. Marchbank"];

/** The wedge a shot is tapped in, by the engine's own word for it. @param {string} key */
const seg = (key) => /** @type {{seg: number}} */ (SECTORS.find((s) => s.key === key)).seg;
/** Off the bat, with the shot and where it went. */
const hit = (/** @type {number} */ value, /** @type {string} */ shot, /** @type {string} */ area) =>
  ({ type: "run", value, shot, seg: seg(area), zone: value === 4 || value === 6 ? "boundary" : value ? "outer" : "inner" });
const run = (/** @type {number} */ value) => ({ type: "run", value });
const out = (/** @type {string} */ dismissal, /** @type {string | null} */ fielder = null) => ({ type: "W", value: 0, dismissal, fielder });

const [A, B, C, D] = VISITORS_XI;
/** Over by over: who bowls it, and each ball. The seventh is two balls old. */
const OVERS = () => [
  [A, run(0), run(1), run(0), hit(4, "drive", "cover"), run(0), run(1)],
  [B, run(0), hit(2, "flick", "mid_wicket"), run(0), out(DISMISSAL.CAUGHT, "E. Botma"), run(0), run(1)],
  [A, hit(1, "glance", "fine_leg"), run(0), { type: "Wd", value: 0 }, hit(4, "cut", "point"), run(0), run(1), run(1)],
  [B, run(0), run(1), hit(6, "pull", "square_leg"), run(0), { type: "LB", value: 1 }, run(0)],
  [C, run(1), run(1), out(DISMISSAL.BOWLED), run(0), run(1), hit(2, "drive", "mid_off")],
  [D, hit(4, "sweep", "square_leg"), run(1), run(0), run(1), hit(1, "drive", "mid_on"), run(0)],
  [C, run(1), run(0)],
];

/**
 * @param {string} home  the home side's name (home.js)
 * @returns {{cfg: any, events: any[][], curIn: 0}} a fresh match, the same every time
 */
export function demoMatch(home) {
  const cfg = {
    demo: true, matchId: null, team1: home, team2: VISITORS, teamCode: home, overs: 20, format: "T20",
    // Runs first: one tap is a ball, which is what the person holding the phone is asked for.
    captureProfile: CAPTURE_PROFILE.QUICK,
    squad1: HOME_XI, squad2: VISITORS_XI, opener1: HOME_XI[0], opener2: HOME_XI[1], openBowler: A,
  };
  const stamp = (/** @type {any} */ e) => ({ ...e, id: newEventId("demo", "local") });
  const [first, second] = openingEvents(cfg, { stamp });
  const log = [...first];
  let next = 2;
  OVERS().forEach(([by, ...balls], i) => {
    if (i > 0) log.push(stamp(bowler({ innings: 0, bowler: /** @type {string} */ (by) })));
    for (const b of /** @type {any[]} */ (balls)) {
      const before = deriveInnings(log, {});
      if (b.type === "W") {
        log.push(stamp(ball({ innings: 0, ...b, shot: null, seg: null, zone: null, freeHit: false, ...crease(before) })));
        log.push(stamp(batters({ innings: 0, striker: HOME_XI[next++] })));
      } else {
        for (const e of deliveryEvents({ curIn: 0, before, freeHit: false, shot: null, seg: null, zone: null, approach: null, ...b })) log.push(stamp({ ...e, innings: 0 }));
      }
    }
  });
  return { cfg, events: [log, second.map(stamp)], curIn: 0 };
}
