import { D } from "../design/tokens.js";
import { fmtOv, isOut } from "./format.js";
import { lastWicketOf } from "./boardData.js";
import { lastWicketWords } from "../lib/announce.js";
import { boundaryHit, ownRateChaseLine, projectedTotal } from "@scrbrd/scoring";

/** A four or a six to the rope, as the engine judges it (boundaryHit(), the Laws audit F7). @param {any} b */
const isBoundary = (b) => boundaryHit(b) != null;

/* ═══════════════════════════════════════════════════════
   INTELLIGENCE ENGINE
═══════════════════════════════════════════════════════ */
const getPhase=(balls,overs)=>{
  const ov=Math.floor(balls/6)+1;
  if(overs<=10)return ov<=3?"POWERPLAY":ov<=7?"MIDDLE":"DEATH";
  if(overs<=20)return ov<=6?"POWERPLAY":ov<=15?"MIDDLE":"DEATH";
  return ov<=10?"POWERPLAY":ov<=40?"MIDDLE":"DEATH";
};

const buildSignals=(inn,overs,target,isChase)=>{
  if(!inn||inn.balls===0)return null;
  const{runs,wickets,balls,ballLog,batsmen,bowlers}=inn;
  const maxBalls=overs*6,rr=balls>0?(runs/(balls/6)):0;
  const reqRr=isChase&&target&&balls<maxBalls?((target-runs)/((maxBalls-balls)/6)):null;
  const rrDelta=reqRr!=null?rr-reqRr:null;
  const projected=balls>0?Math.round(runs/(balls/maxBalls)):0;
  const ll=n=>ballLog.filter(b=>b.type!=="Wd"&&b.type!=="Nb").slice(-n);
  const l6=ballLog.slice(-6),l12=ballLog.slice(-12),ll6=ll(6),ll12=ll(12);
  const dotsL6=ll6.filter(b=>b.value===0&&b.type==="run").length;
  const dotsL12=ll12.filter(b=>b.value===0&&b.type==="run").length;
  // A four or a six is a boundary (the Laws audit F7): the engine's one test.
  const bndsL6=l6.filter(isBoundary).length;
  const bndsL12=l12.filter(isBoundary).length;
  const wktsL12=l12.filter(isOut).length;
  const runsL6=l6.reduce((s,b)=>s+(b.value||0),0);
  const runsL12=l12.reduce((s,b)=>s+(b.value||0),0);
  const lastBndIdx=[...ballLog].reverse().findIndex(isBoundary);
  const bndDrought=lastBndIdx===-1?balls:lastBndIdx;
  const curBow=bowlers.find(b=>b.id===inn.bowler);
  const curBowEcon=curBow?.balls>0?+(curBow.runs/(curBow.balls/6)).toFixed(2):0;
  const striker=batsmen.find(b=>b.id===inn.striker);
  const strikerSR=striker?.balls>0?+((striker.runs/striker.balls)*100).toFixed(1):0;
  const lastWktIdx=[...ballLog].reverse().findIndex(isOut);
  const pshipBalls=lastWktIdx===-1?balls:lastWktIdx;
  const pshipRuns=lastWktIdx===-1?runs:ballLog.slice(ballLog.length-lastWktIdx).reduce((s,b)=>s+(b.value||0),0);
  let pressure=30;
  if(dotsL6>=4)pressure+=18;if(dotsL12>=8)pressure+=10;
  if(wktsL12>=2)pressure+=22;if(wktsL12>=3)pressure+=12;
  if(bndDrought>=18)pressure+=10;
  if(reqRr!=null&&reqRr-rr>2)pressure+=15;
  if(reqRr!=null&&reqRr-rr>4)pressure+=10;
  if(striker?.balls<8&&wickets>0)pressure+=8;
  pressure=Math.min(100,Math.max(0,pressure));
  const pLbl=pressure<26?"LOW":pressure<51?"MED":pressure<76?"HIGH":"EXTREME";
  const pCol=pressure<26?D.emerald:pressure<51?D.amber:pressure<76?D.orange:D.rose;
  let mom=0;
  const recentRR=ll12.length>0?(runsL12/(ll12.length/6)):0;
  mom+=(recentRR-rr)*10;mom-=wktsL12*18;mom+=bndsL12*8;
  mom=Math.min(100,Math.max(-100,mom));
  const mLbl=mom>20?"BAT":mom<-20?"BOWL":"EVEN";
  const mCol=mom>20?D.emerald:mom<-20?D.rose:D.amber;
  const phase=getPhase(balls,overs);
  const flags=[];
  if(isChase&&reqRr&&rrDelta>0.5)flags.push("CHASE_ON_TRACK");
  if(isChase&&reqRr&&rrDelta<-1&&maxBalls-balls>18)flags.push("CHASE_BEHIND");
  if(wktsL12>=2||(striker?.balls<8&&wickets>=3))flags.push("COLLAPSE_RISK");
  if(runsL6>=12||bndsL6>=2)flags.push("BOWLER_UNDER_PUMP");
  if(striker?.balls<12&&wickets>0)flags.push("NEW_BATTER_SETTLING");
  if(pshipBalls>=24&&pshipRuns>=30)flags.push("PARTNERSHIP_STABILISING");
  if(bndDrought>=18)flags.push("BOUNDARY_DROUGHT");
  if(phase==="DEATH")flags.push("DEATH_OVERS");
  if(curBow?.wickets>=1&&curBow?.balls%6===3)flags.push("HAT_TRICK_POSSIBLE");
  return{rr:+rr.toFixed(2),reqRr:reqRr?+reqRr.toFixed(2):null,rrDelta:rrDelta?+rrDelta.toFixed(2):null,
    projected,dotsL6,dotsL12,bndsL6,bndsL12,wktsL12,runsL6,runsL12,bndDrought,
    curBowEcon,curBow,striker,strikerSR,strikerBalls:striker?.balls||0,
    pshipRuns,pshipBalls,pressure,pressureLabel:pLbl,pressureColor:pCol,
    mom:+mom.toFixed(0),momLabel:mLbl,momColor:mCol,phase,flags,
    runs,wickets,balls,overs,maxBalls,isChase,target};
};

const buildNarratives=(sig,lastOver)=>{
  if(!sig)return[];const n=[];
  // `icon` is a name from ui/icons.jsx.
  const push=(type,pri,hl,chips,accent=D.emerald,icon="")=>n.push({type,pri,hl,chips,accent,icon});
  if(lastOver){
    const ovR=lastOver.balls.reduce((s,b)=>s+(b.value||0),0);
    const ovW=lastOver.balls.filter(isOut).length;
    const ovB=lastOver.balls.filter(isBoundary).length;
    const ovD=lastOver.balls.filter(b=>b.value===0&&b.type==="run").length;
    const imp=ovR>=14?"HIGH":ovR>=8?"MED":"LOW";
    const ic=imp==="HIGH"?D.amber:imp==="MED"?D.orange:D.textSecondary;
    push("END_OF_OVER",92,`Over ${lastOver.over+1}: ${ovR} run${ovR!==1?"s":""}${ovW?" · "+ovW+"W":""}`,
      [{l:"Runs",v:ovR,c:ic},{l:"Dots",v:ovD},{l:"Bnds",v:ovB},{l:"Impact",v:imp,c:ic}],ic,"overs");
  }
  if(sig.flags.includes("HAT_TRICK_POSSIBLE")&&sig.curBow)
    push("HAT_TRICK",96,`Hat-trick ball — ${sig.curBow.name}`,[{l:"Wickets",v:sig.curBow.wickets,c:D.rose},{l:"This spell",v:sig.curBow.balls>0?fmtOv(sig.curBow.balls):"0"}],D.rose,"sparkles");
  if(sig.isChase&&sig.reqRr!=null){
    const need=(sig.target||0)-sig.runs;
    const ballsLeft=sig.maxBalls-sig.balls;
    if(sig.rrDelta<-1)push("CHASE_BEHIND",83,`Need ${need} off ${ballsLeft} balls`,
      [{l:"RRR",v:sig.reqRr,c:D.rose},{l:"CRR",v:sig.rr},{l:"Behind",v:"+"+Math.abs(sig.rrDelta).toFixed(1),c:D.rose}],D.rose,"target");
    else push("CHASE_ON_TRACK",66,`${need} from ${ballsLeft} — on track`,
      [{l:"RRR",v:sig.reqRr,c:D.emerald},{l:"CRR",v:sig.rr,c:D.emerald},{l:"Ahead",v:sig.rrDelta>0?"+"+sig.rrDelta.toFixed(1):"—",c:D.emerald}],D.emerald,"circle-check");
  }
  if(sig.pressure>=75)push("PRESSURE",80,
    sig.pressureLabel==="EXTREME"?"Under extreme pressure":"Batting under pressure",
    [{l:"Dots/6",v:sig.dotsL6,c:sig.pressureColor},{l:"Score",v:sig.pressure+"%",c:sig.pressureColor},{l:"Drought",v:sig.bndDrought+"b"}],sig.pressureColor,"flame");
  if(Math.abs(sig.mom)>40)push("MOMENTUM",70,
    sig.momLabel==="BAT"?"Bat dominating — bowler under pump":"Bowlers wrestling control back",
    [{l:"Last 6",v:sig.runsL6+"r"},{l:"Bnds/12",v:sig.bndsL12},{l:"Wkts/12",v:sig.wktsL12}],sig.momColor,sig.momLabel==="BAT"?"bat":"ball");
  if(sig.flags.includes("COLLAPSE_RISK"))push("COLLAPSE",78,`${sig.wktsL12} wickets in last 12 balls — nervy`,
    [{l:"Wickets",v:sig.wktsL12,c:D.rose},{l:"Dots/12",v:sig.dotsL12},{l:"New bat",v:sig.strikerBalls<10?"Yes":"—"}],D.rose,"trending-down");
  if(sig.flags.includes("NEW_BATTER_SETTLING")&&sig.striker)push("SETTLING",55,`${sig.striker.name} at the crease`,
    [{l:"Balls",v:sig.strikerBalls},{l:"Runs",v:sig.striker.runs},{l:"SR",v:sig.strikerSR}],D.sky,"bat");
  if(sig.flags.includes("PARTNERSHIP_STABILISING"))push("PARTNERSHIP",50,"Partnership steadying the ship",
    [{l:"P'ship",v:sig.pshipRuns+"("+sig.pshipBalls+"b)"},{l:"Rate",v:sig.pshipBalls>0?(sig.pshipRuns/(sig.pshipBalls/6)).toFixed(1):"—"}],D.emerald,"handshake");
  if(sig.flags.includes("BOUNDARY_DROUGHT")&&!sig.flags.includes("PRESSURE"))push("DROUGHT",52,
    `Boundary drought — ${sig.bndDrought} balls`,
    [{l:"Drought",v:sig.bndDrought+"b",c:D.amber},{l:"Dots/6",v:sig.dotsL6},{l:"Proj",v:sig.projected}],D.amber,"hourglass");
  if(!sig.isChase&&sig.balls>=24)push("PROJECTION",38,
    `At this rate: ${sig.projected} projected`,
    [{l:"RR",v:sig.rr},{l:"Balls left",v:sig.maxBalls-sig.balls},{l:"Phase",v:sig.phase}],D.violet,"chart-column");
  // Always push a baseline RR card
  if(!sig.isChase)push("RUN_RATE",10,`Run rate: ${sig.rr} rpo`,
    [{l:"Runs",v:sig.runs},{l:"Overs",v:fmtOv(sig.balls)},{l:"Proj",v:sig.projected}],D.sky,"trending-up");
  return n.sort((a,b)=>b.pri-a.pri);
};

/* ═══════════════════════════════════════════════════════
   THE BOARD'S TIER 2 LINE (DESIGN_DIRECTION §10)
═══════════════════════════════════════════════════════ */
const MILESTONE_WORD = { 50: "fifty", 100: "a hundred", 150: "150", 200: "200" };
/** The next landmark above `runs` and how far off it is, when it is within `reach`. */
const inReach = (runs, reach, marks = [50, 100, 150, 200]) => {
  const m = marks.find((x) => x > runs);
  return m != null && m - runs <= reach ? { mark: m, need: m - runs } : null;
};

/**
 * The lines the board's `insight` slot takes turns with, from the fold alone:
 * a milestone in reach for a batter, for the stand or for a bowler; the
 * projected total in a first innings, or in a chase where its rate so far
 * would take it; a boundary drought; the last wicket.
 * Only what the innings can say — a line with nothing behind it is not
 * written, so an innings too young to say anything gives none and the slot is
 * not drawn. Spectator screens only (the pad never shows Tier 2).
 *
 * Each line says whom it is about (EXPERIENCE_PASS Q10, decided 13 Nov):
 * `about` is null for a line that names nobody (the stand, the projection,
 * the drought), the player's id for one that names a boy, and "?" for one
 * that names a boy the fold gives no id for. A family's or a pupil's screen
 * keeps only lines about nobody or about its own boy (aboutWhom() below), so
 * "?" is never kept there.
 *
 * THE SMART LINE (TV_GRAPHICS §2, §7, §10), in the order it is said:
 *
 *   1  what is about to matter: a batter or the stand within ten of a
 *      landmark, a bowler one wicket from five, as soon as it is true
 *   2  the ball just bowled: after a four or a six, the innings' fours and
 *      sixes; after a wicket, "Six, then out next ball" where that is the
 *      story, and how he was out in the scorecard's words
 *   3  the rest, which take their 8-second turns when nothing has happened
 *
 * The first line is the one a screen shows when the ball arrives (Insight
 * goes back to it). ONE HOME FOR EACH FACT: `beside` is the Board's own props
 * where the line stands under a Board, and what that board already says (its
 * last-wicket row, "At this rate") is not said again here.
 *
 * @param {object} inn  a folded innings
 * @param {{target?: number|null, overs?: number, format?: unknown, beside?: {lastWicket?: unknown, sub?: unknown} | null}} [o]
 *   `format` match.format (a declaration match projects nothing)
 * @returns {{text: string, about: string | null}[]}
 */
const boardInsights = (inn, { target = null, overs = 20, format = null, beside = null } = {}) => {
  if (!inn || !inn.balls || inn.complete) return [];
  const out = [];
  const pair = [inn.striker, inn.nonStriker].map((id) => inn.batsmen?.find((b) => b.id === id)).filter(Boolean);
  for (const b of pair) {
    const r = inReach(b.runs ?? 0, 10);
    if (r) out.push({ text: `${b.name} needs ${r.need} for ${MILESTONE_WORD[r.mark]}`, about: b.id ?? "?" });
  }
  const cp = inn.curPartner;
  if (pair.length === 2 && cp) {
    const r = inReach(cp.runs ?? 0, 10, [50, 100, 150]);
    if (r) out.push({ text: `The stand needs ${r.need} for a ${r.mark === 50 ? "fifty" : r.mark === 100 ? "hundred" : r.mark} partnership`, about: null });
  }
  const bw = inn.bowlers?.find((b) => b.id === inn.bowler);
  if (bw && bw.wickets === 4) out.push({ text: `${bw.name} needs one more for five wickets`, about: bw.id ?? "?" });
  // The ball just bowled. The fold's own last delivery, so a ball put right or taken back is answered as it now stands.
  const log = inn.ballLog ?? [], last = log[log.length - 1], before = log[log.length - 2];
  const said = beside?.lastWicket ? null : lastWicketOf(inn);
  const justOut = !!last && isOut(last);
  if (justOut) {
    const hit = before && before.strikerId != null && before.strikerId === (last.dismissed ?? last.strikerId) ? boundaryHit(before) : null;
    if (hit) out.push({ text: `${hit === 6 ? "Six" : "Four"}, then out next ball`, about: null });
    // The scorecard's words name the bowler and the catcher: never kept on a family's screen ("?").
    if (said) out.push({ text: lastWicketWords(said), about: "?" });
  } else if (last && isBoundary(last)) {
    const n = (/** @type {number} */ k, /** @type {string} */ one) => `${k} ${k === 1 ? one : `${one === "six" ? "sixes" : "fours"}`}`;
    const fours = log.filter((b) => boundaryHit(b) === 4).length, sixes = log.filter((b) => boundaryHit(b) === 6).length;
    out.push({ text: `${[fours ? n(fours, "four") : null, sixes ? n(sixes, "six") : null].filter(Boolean).join(" and ")} this innings`, about: null });
  }
  // GA-I29 A0: the projection is @scrbrd/scoring scenario.mjs's, at its one
  // minimum of twelve legal balls (A-D8): in a first innings the total at the
  // rate so far (S5), in a chase where that rate would take it (S8) — the line
  // the ground display's rotation carries, with no stepper (A5, Q6).
  if (target == null) {
    const p = /At this rate/.test(String(beside?.sub ?? "")) ? null : projectedTotal(inn, { overs, format });
    if (p) out.push({ text: `Projected ${p.runs} at ${p.crr} an over`, about: null });
  } else {
    const own = ownRateChaseLine(inn, { target, overs, format });
    if (own) out.push({ text: own, about: null });
  }
  // Legal deliveries since the last boundary (a four or six to the rope, F7).
  let dry = 0;
  for (let i = log.length - 1; i >= 0; i--) {
    const b = log[i];
    if (isBoundary(b)) break;
    if (b.type !== "Wd" && b.type !== "Nb") dry++;
  }
  if (dry >= 18) out.push({ text: `No boundary for ${dry} balls`, about: null });
  const fw = inn.fow?.[inn.fow.length - 1];
  if (fw && beside?.lastWicket) out.push({ text: `Last wicket fell at ${fw.runs}/${fw.wickets}, ${fw.overs} overs`, about: null });
  else if (fw) {
    // The fold's fall of wickets carries his name, not his id: the one batter out under that name, or "?".
    const out1 = (inn.batsmen ?? []).filter((b) => b.status === "out" && b.name === fw.batsman);
    out.push({ text: `Last wicket: ${fw.batsman} at ${fw.runs}/${fw.wickets}, ${fw.overs} overs`, about: out1.length === 1 ? out1[0].id ?? "?" : "?" });
  }
  return out;
};

/**
 * The insight lines a screen may draw, as text (Q10): every line, or with
 * `focus` (the ids a family's or pupil's screen is for) only the lines about
 * nobody and about him.
 * @param {{text: string, about: string | null}[]} lines  @param {Set<string> | null} [focus]
 * @returns {string[]}
 */
const aboutWhom = (lines, focus = null) =>
  lines.filter((l) => !focus || l.about == null || focus.has(l.about)).map((l) => l.text);

export { aboutWhom, boardInsights, buildNarratives, buildSignals, getPhase };
