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
import { DISMISSAL, ball, batters, bowler, deriveInnings, newEventId, placementFromTap } from "@scrbrd/scoring";
import { crease, deliveryEvents } from "../scorer/delivery.js";
import { openingEvents } from "../scorer/opening.js";
import { VISITORS } from "./home.js";

export const HOME_XI = ["L. Thorburn", "S. Mncube", "W. Steynberg", "P. Reddiar", "K. Masuku", "C. Fairbairn",
  "M. Ebrahim", "A. Crossley", "H. Lockwood", "D. Lombaard", "J. Kettle"];
export const VISITORS_XI = ["R. Penhaligon", "B. Harcourt", "S. Moodliar", "D. Whitcombe", "E. Botma", "L. Ngubo",
  "V. Perumal", "O. Strachan", "T. Ashgrove", "N. Bezuidt", "G. Marchbank"];

/** Off the bat, with the shot and the point it went to: degrees clockwise from behind the batter, and how far towards the rope. */
const hit = (/** @type {number} */ value, /** @type {string} */ shot, /** @type {number} */ angle, /** @type {number} */ radius) =>
  ({ type: "run", value, shot, placement: placementFromTap({ angle, radius }) });
const run = (/** @type {number} */ value) => ({ type: "run", value });
const out = (/** @type {string} */ dismissal, /** @type {string | null} */ fielder = null) => ({ type: "W", value: 0, dismissal, fielder });

const [A, B, C, D] = VISITORS_XI;
/** Over by over: who bowls it, and each ball. The seventh is two balls old. */
const OVERS = () => [
  [A, run(0), run(1), run(0), hit(4, "drive", 238, 1), run(0), run(1)],
  [B, run(0), hit(2, "flick", 122, 0.74), run(0), out(DISMISSAL.CAUGHT, "E. Botma"), run(0), run(1)],
  [A, hit(1, "glance", 34, 0.62), run(0), { type: "Wd", value: 0 }, hit(4, "cut", 274, 1), run(0), run(1), run(1)],
  [B, run(0), run(1), hit(6, "pull", 104, 1), run(0), { type: "LB", value: 1 }, run(0)],
  [C, run(1), run(1), out(DISMISSAL.BOWLED), run(0), run(1), hit(2, "drive", 206, 0.8)],
  [D, hit(4, "sweep", 78, 1), run(1), run(0), run(1), hit(1, "drive", 158, 0.55), run(0)],
  [C, run(1), run(0)],
];

/**
 * @param {string} home  the home side's name (home.js)
 * @returns {{cfg: any, events: any[][], curIn: 0}} a fresh match, the same every time
 */
export function demoMatch(home) {
  const cfg = {
    demo: true, matchId: null, team1: home, team2: VISITORS, teamCode: home, overs: 20, format: "T20",
    // No capture declared: the pad opens on one tap a ball, and the wagon wheel draws the shots there are
    // (declared quick, it would say none was asked for).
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
  // The second's is the pad's own note of who bats next, with no id (opening.js): the break opens it.
  return { cfg, events: [log, second], curIn: 0 };
}
