import { fetchCommentary } from "../lib/ai.js";
import { batHandOf, hitForNone, isWicketBall } from "@scrbrd/scoring";
import { D, T, themed } from "../design/tokens.js";
import { areaWords } from "./field.js";

/* ═══════════════════════════════════════════════════════
   SHOT TYPES — for ball-by-ball commentary
═══════════════════════════════════════════════════════ */
const SHOT_CATEGORIES = themed(() => [
  {
    cat:"Attacking",color:D.amber,
    shots:[
      {id:"drive",label:"Drive"},
      {id:"pull",label:"Pull"},
      {id:"hook",label:"Hook"},
      {id:"cut",label:"Cut"},
      {id:"sweep",label:"Sweep"},
      {id:"ramp",label:"Ramp/Scoop"},
      {id:"flick",label:"Flick"},
      {id:"glance",label:"Glance"},
      {id:"loft",label:"Lofted Drive"},
      {id:"slog",label:"Slog"},
    ]
  },
  {
    cat:"Defensive",color:D.sky,
    shots:[
      {id:"fwd_def",label:"Forward Def"},
      {id:"back_def",label:"Back Def"},
      {id:"leave",label:"Left"},
      {id:"padded",label:"Padded Away"},
    ]
  },
  {
    cat:"Body Contact",color:D.violet,
    shots:[
      {id:"hit_body",label:"Hit Body"},
      {id:"hit_glove",label:"Hit Glove"},
      {id:"hit_helmet",label:"Hit Helmet"},
      {id:"hit_arm",label:"Hit Arm"},
      {id:"missed",label:"Missed / Beat"},
      {id:"inside_edge",label:"Inside Edge"},
      {id:"outside_edge",label:"Outside Edge"},
      {id:"top_edge",label:"Top Edge"},
      {id:"leading_edge",label:"Leading Edge"},
    ]
  },
  {
    cat:"Unusual",color:D.orange,
    shots:[
      {id:"reverse_sweep",label:"Reverse Sweep"},
      {id:"switch_hit",label:"Switch Hit"},
      {id:"paddle",label:"Paddle"},
      {id:"lap",label:"Lap"},
    ]
  },
], []);

const ALL_SHOTS = themed(() => SHOT_CATEGORIES.flatMap(c=>c.shots.map(s=>({...s,cat:c.cat,color:c.color}))), []);

/* ═══════════════════════════════════════════════════════
   THE PAD'S SHOTS: what he played, and nothing else (Kameel, 27 Dec 2026).
   A miss is not a shot, since any shot can miss, and nor is an edge: how the
   bat met it is asked with where it went (CONTACTS), and is the ball's
   `contact`. A ball left is its own thing.
   Words, with no icon (DESIGN_DIRECTION §3.4): "Drive" reads faster than a
   picture of a bat. `family` is the key's colour (T.key).
═══════════════════════════════════════════════════════ */
const SHOT_CATS = [
  {cat:"Sweeps and big hits", family:"big", shots:[
    {id:"reverse_sweep",label:"Rev Sweep"},
    {id:"switch_hit",  label:"Switch Hit"},
    {id:"ramp",        label:"Ramp"},
    {id:"paddle",      label:"Paddle"},
    {id:"sweep",       label:"Sweep"},
    {id:"loft",        label:"Loft"},
    {id:"slog",        label:"Slog"},
  ]},
  {cat:"Defended or left", family:"def", shots:[
    {id:"fwd_def",     label:"Fwd Def"},
    {id:"back_def",    label:"Back Def"},
    {id:"leave",       label:"Left"},
  ]},
  {cat:"Strokes", family:"stroke", shots:[
    {id:"hook",        label:"Hook"},
    {id:"glance",      label:"Glance"},
    {id:"drive",       label:"Drive"},
    {id:"cut",         label:"Cut"},
    {id:"pull",        label:"Pull"},
    {id:"flick",       label:"Flick"},
  ]},
];
/** The step's keys, four to a row: each family one block, the strokes by the thumb. */
const SHOT_ROWS = [["reverse_sweep","switch_hit","ramp","paddle"],["sweep","loft","slog","hook"],["fwd_def","back_def","leave","glance"],["drive","cut","pull","flick"]];
const PAD_SHOTS = SHOT_CATS.flatMap(c=>c.shots.map(s=>({...s,family:c.family})));

/** How the bat met it, as the event's `contact` has it (db/07). None of these is a clean hit: 'middle'. */
const CONTACTS = [
  {id:"outside_edge",label:"Outside edge"},
  {id:"inside_edge", label:"Inside edge"},
  {id:"top_edge",    label:"Top edge"},
  {id:"beat",        label:"Missed"},
  {id:"body",        label:"Pad or body"},
];

/**
 * Every shot a ball may have, for a screen that reads one: the pad's, and the
 * ids the pad made before 27 Dec 2026, when an edge or a miss was in the
 * shot's place. The pad makes no more of them; a ball in the book keeps its own.
 */
const ALL_SHOTS_FLAT = themed(() => [
  ...PAD_SHOTS.map(s=>({...s,color:T.key[s.family]})),
  ...[["outside_edge","Out Edge"],["inside_edge","In Edge"],["top_edge","Top Edge"],["hit_body","Hit Body"],["hit_glove","Hit Glove"],["missed","Missed"],["padded","Padded"]]
    .map(([id,label])=>({id,label,family:"met",color:T.key.met})),
], []);

/* ═══════════════════════════════════════════════════════
   AI COMMENTARY ENGINE
═══════════════════════════════════════════════════════ */
async function fetchAICommentary(ball,inn,milestone){
  const shot=ball.shot?ALL_SHOTS_FLAT.find(s=>s.id===ball.shot):null;
  // Where it went, for the batter who faced it (SCRBRD-101): a stored seg is
  // the screen's, mirrored for a left-hander, and a point has its position.
  const where=areaWords(ball,batHandOf(inn,ball.strikerId??ball.striker));
  const batsman=inn?.batsmen.find(b=>b.id===ball.striker);
  const bowler=inn?.bowlers.find(b=>b.id===ball.bowler);
  const score=inn?inn.runs+"/"+inn.wickets:"?";
  const over="Over "+(ball.over+1)+", ball "+(ball.ballInOver+1);
  const maxBalls=(inn?.balls||0);
  const totalOvers=Math.floor(maxBalls/6);
  const phase=totalOvers<6?"powerplay":totalOvers<15?"middle overs":"death overs";
  // Build rich context
  let eventDesc="";
  if(ball.type==="W")eventDesc=`WICKET — ${batsman?.name||"batter"} dismissed ${ball.dismissal}${bowler?" bowled by "+bowler.name:""}`;
  else if(isWicketBall(ball))eventDesc=`${ball.type==="Wd"?"Wide":"No ball"}, and a WICKET — ${batsman?.name||"batter"} dismissed ${ball.dismissal}`;
  else if(ball.type==="Wd")eventDesc="Wide delivery, sloppy line";
  else if(ball.type==="Nb")eventDesc=`No ball (${(ball.nbType||"front foot").replace("_"," ")}), ${ball.value||0} ${ball.nbRuns?(ball.nbRuns==="leg_byes"?"leg byes":"byes"):"runs off bat"}`;
  else if(ball.type==="B")eventDesc=`Byes — ${ball.value} run${ball.value!==1?"s":""}`;
  else if(ball.type==="LB")eventDesc=`Leg byes — ${ball.value} run${ball.value!==1?"s":""}`;
  else if(ball.value===6)eventDesc="SIX! Maximum — ball disappears into the crowd!";
  else if(ball.value===4)eventDesc="FOUR! Races away to the boundary!";
  else if(ball.value===0)eventDesc=hitForNone(ball)?"Hit, no run":"Dot ball";
  else eventDesc=`${ball.value} run${ball.value!==1?"s":""}`;
  // Partnership context
  const partner=inn?.curPartner;
  const partnerInfo=partner&&(partner.runs>0||partner.balls>0)?
    ` | Partnership: ${partner.runs} runs off ${partner.balls} balls`:""
  // Recent over analysis
  const recentBalls=inn?.ballLog?.slice(-6)||[];
  const recentRuns=recentBalls.reduce((s,b)=>s+(b.value||0),0);
  const hasMomentum=recentRuns>=12;
  const batContext=batsman?` | ${batsman.name}: ${batsman.runs}* (${batsman.balls}b, SR ${batsman.balls?Math.round(batsman.runs/batsman.balls*100):0})`:"";
  const bowlContext=bowler?` | ${bowler.name}: ${Math.floor(bowler.balls/6)}-${bowler.balls%6} ${bowler.runs}r ${bowler.wickets}w`:"";
  const milestoneCtx=milestone?` | MILESTONE: ${milestone}`:"";
  // Situation only. The commentator persona, the word count and the
  // formatting rules are the service's system prompt, so they are versioned
  // in one place rather than rebuilt per ball here.
  const prompt=`Match context: ${score} off ${over}, ${phase}${hasMomentum?" — batting team on a roll":""}
Ball: ${eventDesc}${shot?" | Shot: "+shot.label:""}${where?" | "+where:""}${ball.bowlerApproach?" | Bowling "+ball.bowlerApproach:""}${batContext}${bowlContext}${partnerInfo}${milestoneCtx}`;
  // Enhancement layer only: returns null on any failure, and no scoring path
  // awaits it. A ball must be recordable with the network entirely absent.
  // The names the situation mentions, so the service can token them out
  // before the model sees the line and put them back after.
  return await fetchCommentary(prompt, [batsman?.name, bowler?.name].filter(Boolean));
}

// fetchAICommentary was defined here and exported nowhere, while
// panels.jsx called it — so opening PRO MODE threw
// "fetchAICommentary is not defined" and took the whole scorer down with it,
// blank screen, mid-match. The bundler cannot see this: an undefined free
// variable is legal JavaScript right up until the line runs.
export { ALL_SHOTS, ALL_SHOTS_FLAT, CONTACTS, PAD_SHOTS, SHOT_CATEGORIES, SHOT_CATS, SHOT_ROWS, fetchAICommentary };
