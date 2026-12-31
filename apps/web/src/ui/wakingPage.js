import { FLIP_CSS, flipTiles } from "./flipBoard.js";

/**
 * THE WAITING PAGE (Kameel, 31 Dec 2026: "mask that screen with another screen … loading with the scoreboard logo and
 * all the cool fun bits"). The server sleeps when nobody has used it for a while, and until it is up its host answers
 * with a page of the host's own. A phone that has opened SCRBRD before shows this instead: sw.js keeps it, so it needs
 * nothing from the server. Pure strings, as ui/flipBoard.js is: vite.config.js writes it to dist/waking.html.
 *
 * It asks /api/health every POLL_MS and opens the address that was asked for as soon as the server itself answers. A
 * phone that loses its signal here opens the app it kept. The runs are a game and are nobody's: no match, no name.
 */
export const POLL_MS = 2500;
/** After this the page stops saying "about a minute" and offers a button. */
export const LONG_MS = 90000;

const BALL_MS = 2400;

/** The page's one script. security-headers.mjs and firebase.json allow it by its hash. */
export const wakingScript = () => `(function(){
var still=matchMedia("(prefers-reduced-motion:reduce)").matches,go=false,$=function(i){return document.getElementById(i)};
function open(){if(go)return;go=true;location.reload()}
function ask(){if(go)return;fetch("/api/health",{cache:"no-store"}).then(function(r){
if(/^hibernate/.test(r.headers.get("x-render-routing")||""))setTimeout(ask,${POLL_MS});else open()},open)}
setTimeout(ask,${POLL_MS});
setTimeout(function(){$("say").textContent="This is taking longer than it should.";$("again").hidden=false},${LONG_MS});
$("again").onclick=function(){location.reload()};
if(still)return;
var over=[1,4,2,6,1,4],balls=$("over").children,n=0,runs=0;
$("ball").addEventListener("animationiteration",function(e){if(e.animationName!=="across")return;
if(n===6){n=0;for(var i=0;i<6;i++){balls[i].textContent="";balls[i].className=""}}
var hit=over[n];balls[n].textContent=hit;balls[n].className=hit>3?"on big":"on";n++;runs+=hit;$("runs").textContent=runs});
setInterval(function(){var b=$("board");b.innerHTML=b.innerHTML},9600);
})()`;

export const wakingPage = () => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<meta name="robots" content="noindex, nofollow" />
<meta name="theme-color" content="#03060d" />
<title>SCRBRD is opening</title>
<style>${FLIP_CSS}
*{box-sizing:border-box}
[hidden]{display:none!important}
html{background:#0b2f1d;color-scheme:dark}
body{margin:0}
main{position:relative;overflow:hidden;min-height:100vh;min-height:100svh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:28px;
padding:max(24px,env(safe-area-inset-top)) max(20px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(20px,env(safe-area-inset-left));
color:#fff;font:16px/1.5 "DM Sans",-apple-system,Roboto,sans-serif;text-align:center;
background:radial-gradient(60% 34% at 50% 30%,rgba(255,250,228,.15),transparent),linear-gradient(180deg,#03060d,#0a1a30 62%)}
main>*{position:relative;z-index:1}
#play{z-index:0;display:block;width:min(100%,380px);height:auto;overflow:visible}
#ball{animation:across ${BALL_MS}ms linear infinite}
#ball circle{animation:fly ${BALL_MS}ms linear infinite}
#bat{transform-origin:296px 74px;animation:swing ${BALL_MS}ms linear infinite}
@keyframes across{0%{transform:translateX(0)}50%{transform:translateX(262px)}88%,100%{transform:translateX(-30px)}}
@keyframes fly{0%{transform:translateY(0);opacity:0;animation-timing-function:cubic-bezier(.5,0,.9,.6)}4%{opacity:1}36%{transform:translateY(76px);animation-timing-function:cubic-bezier(.1,.5,.5,1)}50%{transform:translateY(46px);animation-timing-function:cubic-bezier(.1,.6,.5,1)}80%{opacity:1}88%,100%{transform:translateY(-190px);opacity:0}}
@keyframes swing{0%,34%{transform:rotate(0)}43%{transform:rotate(-34deg);animation-timing-function:cubic-bezier(.3,0,.9,.6)}50%{transform:rotate(18deg);animation-timing-function:cubic-bezier(.1,.6,.4,1)}62%{transform:rotate(82deg)}78%{transform:rotate(82deg)}96%,100%{transform:rotate(0)}}
#card{display:flex;align-items:center;gap:14px;padding:10px 14px;border-radius:12px;background:#050505;border:1px solid rgba(255,255,255,.16)}
#over{display:flex;gap:6px}
#over span{width:30px;height:30px;border-radius:50%;border:1px solid rgba(255,255,255,.28);display:grid;place-items:center;font-weight:700;font-size:15px}
#over .on{background:#e8e8e5;border-color:#e8e8e5;color:#050505;animation:pop 260ms cubic-bezier(.2,1.4,.4,1)}
#over .big{background:#b9f227;border-color:#b9f227}
#runs{min-width:44px;font:700 26px/1 "DM Mono",ui-monospace,monospace;font-variant-numeric:tabular-nums;color:#fff}
@keyframes pop{from{transform:scale(.6)}}
p{margin:0;max-width:34ch}
button{min-height:48px;padding:0 24px;border:0;border-radius:12px;background:#b9f227;color:#0a0a0a;font:700 16px/1 "DM Sans",-apple-system,Roboto,sans-serif;cursor:pointer}
button:focus-visible{outline:3px solid #fff;outline-offset:3px}
@media (max-height:460px){main{gap:12px}#play{width:min(46vw,250px)}}
@media (prefers-reduced-motion:reduce){#play *,#ball{animation:none!important}#card{display:none}}
</style>
</head>
<body>
<main>
<span class="fb" id="board" role="img" aria-label="SCRBRD" style="--fb-w:min(78vw,340px)">${flipTiles({ blank: 200, id: "wk" })}</span>
<svg id="play" viewBox="0 0 360 150" aria-hidden="true">
<defs><linearGradient id="grass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1f5a36"/><stop offset=".12" stop-color="#174a2c"/><stop offset=".45" stop-color="#0b2f1d"/></linearGradient></defs>
<path d="M-3000 108H3400V1400H-3000Z" fill="url(#grass)"/>
<path d="M8 124H352L372 144H-12Z" fill="#c9b684"/>
<path d="M54 124L44 144M306 124L316 144" stroke="#fff" stroke-width="3"/>
<g stroke="#f1e6c8" stroke-width="5" stroke-linecap="round"><path d="M322 82V130M332 82V130M342 82V130"/><path d="M320 79H344" stroke-width="4"/></g>
<g id="bat"><path d="M296 60V84" stroke="#b9f227" stroke-width="7" stroke-linecap="round"/><path d="M288 84H304V122Q296 130 288 122Z" fill="#f1e6c8" stroke="#b99b5f" stroke-width="2"/></g>
<g id="ball"><circle cx="34" cy="48" r="8" fill="#d8352f"/></g>
</svg>
<div id="card" aria-hidden="true"><div id="over"><span></span><span></span><span></span><span></span><span></span><span></span></div><div id="runs">0</div></div>
<p id="say" role="status">Walking out to the middle. SCRBRD opens by itself in about a minute.</p>
<button id="again" type="button" hidden>Try again</button>
</main>
<script>${wakingScript()}</script>
</body>
</html>
`;
