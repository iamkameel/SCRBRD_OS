import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { NightTop, NIGHT_LIME, nightHead } from "./NightTop.jsx";
import { ROLES } from "../design/roles.js";
import { T, clr } from "../design/tokens.js";
import { mode as apiMode, signIn, signInWithCode, signInWithToken, devLoginAvailable, makeKey, stayOf } from "../lib/session.js";
import { googleAvailable, googleIdToken, GOOGLE_FAILURE_WORDS } from "../lib/google.js";
import { exchangeGoogle, CLAIM_MEANWHILE, CLAIM_STEPS, EXCHANGE_WORDS } from "../lib/signin.js";
import { SigninNotice } from "../ui/signinNotice.jsx";
import { usedForReal } from "../lib/standing.js";
import { loadDemo } from "../rbac/index.js";
import { primaryRole } from "../lib/primaryRole.js";
import { Icon } from "../ui/icons.jsx";

// ══════════════════════════════════════════════════════
//  LOGIN PAGE
//
//  Two modes, and the difference is never hidden.
//
//  LIVE — an API is reachable. Sign-in is real: the token is minted server
//    side and a failure is a failure. It does NOT fall back to the demo
//    accounts below, because a person who typed the wrong thing and got in
//    anyway has been told a lie about a permission decision, and every screen
//    they see afterwards inherits that lie.
//
//  DEMO — no API. Mock accounts, mock data, and the page says so. This is a
//    legitimate way to run SCRBRD: the product has to open on a laptop at a
//    school with nothing behind it. What it must not do is look identical to
//    the real thing.
// ══════════════════════════════════════════════════════

// The demonstration copy's "Start a demo match now": fetched only where development sign-in is on.
const DemoStart = lazy(() => import("./DemoStart.jsx").then((m) => ({ default: m.DemoStart }), () => ({ default: () => null })));
const KeepMe = lazy(() => import("./KeepMe.jsx").then((m) => ({ default: m.KeepMe }), () => ({ default: () => null })));
// The pilot's seeded people, mirroring db/98_seed_pilot.sql. A development
// convenience, shown only when the server has dev login switched on — there is
// deliberately no endpoint that lists accounts, because that is an enumeration
// oracle, so this list is maintained by hand alongside the seed.
const PILOT_ACCOUNTS = [
  { email: "scorer@example.invalid",  label: "Scorer",         role: "scorer" },
  { email: "coach@example.invalid",   label: "Head Coach",     role: "coach" },
  // Made by the demo's history paste (tools/demo/history.mjs); stands in the demo match.
  { email: "umpire@example.invalid",  label: "Umpire",         role: "official" },
  { email: "sarah@example.invalid",   label: "Director of Sport", role: "directorofsport" },
  { email: "parent@example.invalid",  label: "Parent",         role: "guardian" },
  // A pupil reading their OWN file. Self-access is a built, policy-enforced
  // role — a boy may read his own medical record and his own attribute scores —
  // and until now there was no way into the demo as one, so the boundary it
  // draws could not be seen. It is also the account that shows what a pupil
  // does NOT get: the coaches' development notes about him.
  { email: "pillay@example.invalid",  label: "Player",         role: "player" },
  { email: "medical@example.invalid", label: "Medical",        role: "medical" },
  // A genuine spectator. The account seeded as spectator@example.invalid held
  // a PLAYER assignment naming no boy until db/173 ended it; watcher@ has
  // always been the plain bystander, so it stays the one shown here.
  { email: "watcher@example.invalid", label: "Spectator",      role: "spectator" },
  // The bursar. The only demo account holding sponsorship.finance.read, and
  // therefore the only one that can show the commercial mask doing anything:
  // every other account here sees a placement with its contract value blanked,
  // which on its own is indistinguishable from a value nobody recorded.
  { email: "bursar@example.invalid",  label: "Finance",        role: "finance" },
  // The body that accredits officials: competition administration holds the
  // register, and no school role does — which is the boundary the Officials
  // screen draws.
  { email: "league@example.invalid",  label: "League Admin",   role: "competitionadmin" },
  // The head. The only demo account holding sponsorship.exclusivity.waive —
  // the one decision the commercial roles deliberately cannot take for
  // themselves — so it is the only one that can show the waiver working.
  { email: "principal@example.invalid", label: "Principal",    role: "principal" },
  // The office. Answers requests and keeps the clearance register; without
  // an account on this list the whole onboarding path could only be walked
  // through the API.
  { email: "registrar@example.invalid", label: "Registrar",    role: "schooladmin" },
  // Hilton's Designated Safeguarding Officer (db/57). The only account that
  // reads a safeguarding concern, so the only one that can show the inbox.
  { email: "dso@example.invalid",       label: "Safeguarding Officer", role: "dso" },
];

// The demonstration's people are fetched when somebody asks for them (rbac/index.js loadDemo).
const DEMO_NEEDS_SIGNAL = "The demo needs a signal the first time it opens on a phone.";

// `liveOnly`: opened from the pad of a live fixture to send what it has saved
// (SCRBRD-078). There is a server behind that pad whatever the check below
// says — the phone may have had no signal when it asked — so the demo is never
// offered and a failed sign-in is a failed sign-in. `onBack` returns to the pad.
// `pageKept`: over a page whose time ran out (shell/SignInCover.jsx).
// `ended`: the last sign-in here was ended on purpose; the words are the same
// whatever the reason. Where a real person has used this device and there is
// no answer from a server, that is no signal, not a demonstration: `waiting`.
// `signUp`: opened from a Sign up on the home page: the same page and the same one button, headed for a new person.
// `held`: the matches this phone is scoring, and the way back to them (App.jsx HeldSlot), first on the page.
function LoginPage({ onLogin, liveOnly: forPad = false, pageKept = false, ended = false, toRead = null, held = null, signUp = false, onBack }) {
  const liveOnly = forPad || pageKept;
  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  // Whether THIS SERVER accepts the development sign-in. Asked, not assumed.
  const [devLogin, setDevLogin] = useState(false);
  const [error,    setError]    = useState("");
  const [keep, setKeep] = useState(false);
  const [asNew, setAsNew] = useState(signUp);
  const isNew = asNew && !liveOnly && !ended;
  const title = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  const [loading,  setLoading]  = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [liveState, setLive]    = useState(null);   // null = still asking
  const waiting = !forPad && liveState === false && (pageKept || usedForReal());
  const live = liveOnly || waiting ? true : liveState;
  const askAgain = () => {
    setLive(null);
    apiMode().then(m => setLive(m === "live")).catch(() => setLive(false));
    devLoginAvailable().then(setDevLogin).catch(() => setDevLogin(false));
  };
  useEffect(() => {
    if (!waiting) return undefined;
    window.addEventListener("online", askAgain);
    return () => window.removeEventListener("online", askAgain);
  }, [waiting]);
  // Google sign-in (SCRBRD-140). idle | working | claim | use_code, with the
  // words for whatever last went wrong. Where a build has no Google config the
  // button is not drawn at all — see lib/google.js.
  const [google, setGoogle] = useState({ phase: "idle", message: "", email: null });
  const googleOn = live === true && googleAvailable();
  // The school's code is for the few with no Google account, so its two boxes wait behind one line (Kameel, 30 Dec
  // 2026: "tuck it away"). Open where the code is what comes next (his claim, or Google's own answer), where Google
  // can't be offered, and on a copy with the pilot accounts, which fill them.
  const [codeOpen, setCodeOpen] = useState(false);
  const tucked = (googleOn || (live === null && googleAvailable())) && !devLogin && !codeOpen && !error
    && google.phase !== "claim" && google.phase !== "use_code";

  useEffect(() => { apiMode().then(m => setLive(m === "live")).catch(() => setLive(false)); }, []);
  useEffect(() => { devLoginAvailable().then(setDevLogin).catch(() => setDevLogin(false)); }, []);

  // Mock credentials map: email → {role, name}
  const MOCK_USERS = {
    "admin@hilton.co.za":       { role:"superadmin",    name:"Admin User",            pw:"admin123" },
    "gsutherland@hilton.co.za": { role:"directorofsport", name:"Graham Sutherland",   pw:"sports123" },
    "c.hendricks@hilton.co.za": { role:"coach",         name:"Craig Hendricks",       pw:"coach123" },
    "james@hilton.co.za":       { role:"player",        name:"James Whitfield",       pw:"player123" },
    "helen.w@gmail.com":        { role:"guardian",      name:"Helen Whitfield",       pw:"parent123" },
    "bwessels@hilton.co.za":    { role:"scorer",        name:"Brian Wessels",         pw:"scorer123" },
    "emzimba@hilton.co.za":     { role:"facilities",    name:"Ernest Mzimba",         pw:"ground123" },
    "skhumalo@hilton.co.za":    { role:"medical",       name:"Dr Khumalo",            pw:"medic123" },
  };

  const handleLogin = async () => {
    setLoading(true); setError("");

    // Still asking, or the last answer was "no server": ask (again) before the
    // demo's mock accounts are ever consulted. A slow server is not no server
    // (lib/api.js apiStatus), and a real person typing a real email must never
    // be told "No account for that email. Try a demo account below." because
    // the first health check was late. A cached YES answers at once.
    let isLive = live, dev = devLogin;
    // Nor does a "no" from before the signal came back stand: it is asked again.
    if (isLive !== true || liveState === false) {
      const found = (await apiMode().catch(() => "demo")) === "live";
      if (found) { dev = await devLoginAvailable().catch(() => false); setLive(true); setDevLogin(dev); }
      isLive = found || isLive === true;
    }

    // Live: the server decides. No fallback — see the header.
    if (isLive) {
      try {
        // A CODE is the real path. SCRBRD sends no email, so the school office
        // issues one and hands it over; this is the exchange that turns it into
        // a session bound to this device.
        //
        // With the box empty, the seeded accounts sign in through the
        // development route — but only where the SERVER says it accepts it,
        // which is never in production. Offering it anywhere else would be a
        // button that works on a laptop and errors in front of a school.
        const code = password.trim();
        const p = code
          ? await signInWithCode(email.trim(), code, keep)
          : dev
            ? await signIn(email.trim(), keep)
            : (() => { throw Object.assign(new Error("code_required"), { code: "code_required" }); })();
        onLogin(primaryRole(p), p?.user?.name || email, p);
      } catch (e) {
        setError(
          e.code === "code_required"
            ? "Enter the sign-in code your school office gave you."
          : e.code === "invalid_or_expired_code"
            ? "That email and code don't match, or the code has been used. Check both, or ask the office for a new code."
          : e.code === "no_such_user"
            ? "We have no account for that email. Check it, or ask your school office."
          : e.code === "dev_login_disabled"
            ? "This server does not accept development sign-in."
            : "Could not sign in. Check your connection and try again.");
      }
      setLoading(false);
      return;
    }

    await new Promise(r=>setTimeout(r,700));
    const user = MOCK_USERS[email.toLowerCase()];
    if (user && user.pw === password) {
      if (await loadDemo()) onLogin(user.role, user.name); else setError(DEMO_NEEDS_SIGNAL);
    } else if (user) {
      setError("Wrong password. Try: " + user.pw);
    } else {
      setError("No account for that email. Try a demo account below.");
    }
    setLoading(false);
  };

  // One tap from the demo match's list: the same development sign-in the accounts below use.
  const demoAs = async (address) => {
    setLoading(true); setError("");
    try {
      const p = await signIn(address, keep);
      onLogin(primaryRole(p), p?.user?.name || address, p);
    } catch {
      setError("Could not sign in. Check your connection and try again.");
    }
    setLoading(false);
  };

  // Continue with Google: Google's token, once, to the exchange; the exchange
  // answers with SCRBRD's own token or with a state this screen draws
  // (lib/signin.js). Nothing here decides who the person is or what they may do.
  const handleGoogle = async () => {
    if (google.phase === "working") return;
    setError(""); setGoogle({ phase: "working", message: "", email: null });
    const g = await googleIdToken();
    if (!g.ok) {
      setGoogle({ phase: "idle", message: GOOGLE_FAILURE_WORDS[g.failure] ?? GOOGLE_FAILURE_WORDS.google_failed, email: null });
      return;
    }
    const made = await makeKey(keep);
    const a = await exchangeGoogle(g.idToken, { stay: stayOf(made) });
    if (a.state === "token") {
      try {
        const p = await signInWithToken(a.token, a.stay, made);
        onLogin(primaryRole(p), p?.user?.name || g.email || "User", p);
        return;
      } catch {
        setGoogle({ phase: "idle", message: EXCHANGE_WORDS.not_found, email: null });
        return;
      }
    }
    if (a.state === "claim_required") {
      // The enrolled address is the Google one; the code the office issues is
      // redeemed against it, so it is filled in for them.
      if (g.email && !email) setEmail(g.email);
      setGoogle({ phase: "claim", message: "", email: g.email });
      return;
    }
    if (a.state === "use_code") {
      setGoogle({ phase: "use_code", message: a.words, email: null });
      setTimeout(() => document.getElementById("login-email")?.focus(), 0);
      return;
    }
    setGoogle({ phase: "idle", message: a.words, email: null });
  };

  // The demonstration's front door. There is no OAuth behind it and there
  // never was: it hands the shell a role and a name, and the shell runs on
  // mock data. That is fine on a laptop with no server — it is what the demo
  // is for — and it is a lie on the live site, where it used to sit above the
  // real sign-in labelled "Continue with Google". A school evaluating the
  // product clicked it, saw a working roster, and had no way to know that
  // nothing on screen was theirs or would be kept. So it renders only when
  // there is no server, and says what it does.
  const handleDemoEntry = async () => {
    setError(""); setOauthLoading(true);
    const [here] = await Promise.all([loadDemo(), new Promise(r=>setTimeout(r,600))]);
    if (here) onLogin("schooladmin","Demo School Admin"); else setError(DEMO_NEEDS_SIGNAL);
    setOauthLoading(false);
  };

  const DEMO_ACCOUNTS = [
    { role:"superadmin",   email:"admin@hilton.co.za",       pw:"admin123",   label:"Super Admin" },
    { role:"coach",        email:"c.hendricks@hilton.co.za", pw:"coach123",   label:"Head Coach" },
    { role:"player",       email:"james@hilton.co.za",       pw:"player123",  label:"Player" },
    { role:"guardian",     email:"helen.w@gmail.com",        pw:"parent123",  label:"Parent" },
  ];

  return (
    <div style={{minHeight:"100dvh",boxSizing:"border-box",background:T.surface.canvas}}>
      {held && <div style={{maxWidth:"420px",margin:"0 auto",padding:"16px 16px 0"}}>{held}</div>}
      <NightTop width={420}>
        {/* A title that is true on a first visit as on the hundredth (glossary review item 7): nobody is
            welcomed "back" who has never been. The line for someone new leads, under it (below). */}
        <h1 id="login-title" ref={title} tabIndex={-1} data-testid="login-title" style={{...nightHead,maxWidth:"8.5em"}}>{pageKept ? <>Sign in to <span style={{color:NIGHT_LIME,whiteSpace:"nowrap"}}>carry on</span></> : <>Sign {isNew ? "up" : "in"} to <span style={{color:NIGHT_LIME,whiteSpace:"nowrap"}}>SCRBRD</span></>}</h1>
      </NightTop>
      <div style={{maxWidth:"420px",margin:"0 auto",padding:"16px 16px 32px",boxSizing:"content-box"}}>
        <div style={{marginBottom:"16px"}}>
          {pageKept && <div id="login-subtitle" data-testid="login-carry-on" style={{fontFamily:"'DM Sans',sans-serif",fontSize:"14px",color:T.content.secondary}}>What you typed is still here.</div>}
          {ended && !pageKept && <div role="status" data-testid="login-ended" style={{fontFamily:"'DM Sans',sans-serif",fontSize:"14px",color:T.content.primary}}>You were signed out. Sign in again.</div>}
          {forPad && (
            <div data-testid="login-subtitle" style={{fontFamily:"'DM Sans',sans-serif",fontSize:"13px",color:T.content.tertiary}}>
              Sign in to send the scores saved on this phone. Nothing is lost.
            </div>
          )}
          {/* Arrived on a pushed notice's address (NOTIFICATIONS.md D16). */}
          {toRead && !liveOnly && <div data-testid="login-to-read" style={{fontFamily:"'DM Sans',sans-serif",fontSize:"13px",color:T.content.secondary}}>{toRead}</div>}
          {/* One door (EXPERIENCE_PASS §2.2, Q13, 13 Nov 2026): a new person
              comes in through Google or a code, and is never asked for a
              role. The account starts with no school; only the school's own
              register, or its office, links it to a school or a child
              (SCRBRD-140 §4, §5). The older role-tile sign-up is retired.
              Said first, under the title, so a first visit reads its way in
              before the fields. */}
          {live === true && !liveOnly && !ended && !waiting && (
            <p data-testid="login-new-here" style={{fontFamily:"'DM Sans',sans-serif",fontSize:"14px",lineHeight:1.5,color:T.content.secondary,margin:"0"}}>
              {isNew
                ? googleOn
                  ? "Tap Continue with Google. It takes about a minute, and there is no password to remember. You start with no school, then ask one to let you in, or score a match on this phone."
                  : "Ask your school office for a sign-in code, and use it here."
                : googleOn
                ? "New here? Tap Continue with Google. You start with no school. You can score a match on this phone, or ask a school to let you in."
                : "New here? Ask your school office for a sign-in code."}
            </p>
          )}
          {!liveOnly && !ended && !waiting && (
            <button type="button" className="pressBtn" data-testid="login-across" onClick={() => { setAsNew(!isNew); title.current?.focus(); }}
              style={{marginTop:"4px",minHeight:"44px",padding:0,background:"none",border:"none",cursor:"pointer",fontFamily:"'DM Sans',sans-serif",fontSize:"14px",fontWeight:600,color:T.brand.accentText}}>
              {isNew ? "Have an account? Log in" : "No account yet? Sign up"}
            </button>
          )}
          {onBack&&(
            <button onClick={onBack} className="pressBtn" data-testid="login-back-to-pad"
              style={{marginTop:"10px",background:"none",border:"none",cursor:"pointer",fontFamily:"'DM Sans',sans-serif",fontSize:"12px",color:T.brand.accentText}}>
              ‹ Back to scoring
            </button>
          )}
        </div>

        {live === true && devLogin && !liveOnly && !ended && !waiting && <Suspense fallback={null}><DemoStart onPick={demoAs}/></Suspense>}

        <div style={{borderRadius:"18px",border:`1px solid ${T.line.normal}`,borderTop:`3px solid ${T.brand.accentText}`,background:T.surface.base,padding:"22px 18px"}}>
          {waiting && (
            <div role="status" data-testid="login-no-signal" style={{fontFamily:"'DM Sans',sans-serif",fontSize:"14px",lineHeight:1.5,color:T.content.primary,marginBottom:"16px"}}>
              No signal. You can sign in when it is back.
              <button type="button" onClick={askAgain} className="pressBtn" data-testid="login-try-again" style={{display:"block",width:"100%",minHeight:"44px",marginTop:"10px",borderRadius:"12px",border:`1px solid ${T.line.strong}`,background:"transparent",cursor:"pointer",fontFamily:"'Syne',sans-serif",fontSize:"13px",fontWeight:700,color:T.content.primary}}>Try again</button>
            </div>
          )}
          {/* Demo entry — only where there is no server. See handleDemoEntry. */}
          {live === false && <>
          <button onClick={handleDemoEntry} disabled={oauthLoading} data-testid="login-demo" className="pressBtn" style={{width:"100%",padding:"12px",borderRadius:"12px",cursor:"pointer",background:T.fill.field,border:`1px solid ${T.line.normal}`,display:"flex",alignItems:"center",justifyContent:"center",gap:"10px",marginBottom:"20px",transition:"background-color .2s, border-color .2s, color .2s, transform 150ms ease-out"}}>
            <span aria-hidden="true" style={{color:T.content.secondary,fontSize:"16px"}}><Icon name="play"/></span>
            <span style={{fontFamily:"'Syne',sans-serif",fontSize:"13px",fontWeight:700,color:T.content.primary}}>{oauthLoading?"Opening the demo…":"Try the demo. Nothing is saved."}</span>
          </button>

          <div style={{display:"flex",alignItems:"center",gap:"10px",marginBottom:"20px"}}>
            <div style={{flex:1,height:"1px",background:T.fill.track}}/>
            <span style={{fontFamily:"'DM Mono',monospace",fontSize:"12px",color:T.content.tertiary}}>or email</span>
            <div style={{flex:1,height:"1px",background:T.fill.track}}/>
          </div>
          </>}

          {live !== false && !waiting && <Suspense fallback={null}><KeepMe keep={keep} onKeep={setKeep}/></Suspense>}

          {/* Continue with Google (SCRBRD-140). Only against a live server in a
              build that has the project's web config (lib/google.js); the
              two sentences the information officer approved are on the
              screen where the choice is made, and the whole notice he signed
              is one tap behind them (Kameel, 26 Dec 2026). */}
          {googleOn && (
            <div data-testid="google-signin" style={{marginBottom:tucked?"8px":"20px"}}>
              <button type="button" onClick={handleGoogle} disabled={google.phase==="working"} data-testid="google-button" className="pressBtn"
                style={{width:"100%",minHeight:"48px",padding:"12px 16px",borderRadius:"999px",cursor:google.phase==="working"?"wait":"pointer",background:T.fill.field,border:`1px solid ${T.line.strong}`,display:"flex",alignItems:"center",justifyContent:"center",gap:"12px",boxSizing:"border-box"}}>
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 48 48" style={{flexShrink:0}}>
                  <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/>
                  <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 6.9-10.3 6.9-17.7z"/>
                  <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z"/>
                  <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.1 1.4-4.9 2.3-8.2 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/>
                </svg>
                <span style={{fontFamily:"'Syne',sans-serif",fontSize:"14px",fontWeight:700,color:T.content.primary}}>{google.phase==="working"?"Opening Google…":"Continue with Google"}</span>
              </button>

              {google.message && (
                <div role="alert" data-testid="google-error" style={{fontFamily:"'DM Sans',sans-serif",fontSize:"13px",lineHeight:1.5,color:T.semantic.criticalText,marginTop:"12px",padding:"10px 12px",borderRadius:"8px",background:clr(T.semantic.critical,0.1),border:`1px solid ${clr(T.semantic.critical,0.2)}`}}>{google.message}</div>
              )}

              {google.phase === "claim" && (
                <div role="status" data-testid="google-claim-required" style={{fontFamily:"'DM Sans',sans-serif",fontSize:"13px",lineHeight:1.5,color:T.content.secondary,marginTop:"12px",padding:"12px 14px",borderRadius:"10px",background:T.fill.field,border:`1px solid ${T.line.normal}`}}>
                  <div style={{fontFamily:"'Syne',sans-serif",fontSize:"14px",fontWeight:700,color:T.content.primary,marginBottom:"6px"}}>Waiting for your school</div>
                  <div style={{marginBottom:"8px"}}>{EXCHANGE_WORDS.claim_required}</div>
                  <ol style={{margin:0,paddingLeft:"20px"}}>
                    {CLAIM_STEPS.map((x) => <li key={x} style={{marginBottom:"4px"}}>{x}</li>)}
                  </ol>
                  <div data-testid="google-claim-meanwhile" style={{marginTop:"8px"}}>{CLAIM_MEANWHILE.words}</div>
                  <a href={CLAIM_MEANWHILE.href} data-testid="google-claim-public"
                    style={{display:"inline-flex",alignItems:"center",minHeight:"44px",color:T.brand.blueText,fontWeight:600,fontSize:"14px"}}>{CLAIM_MEANWHILE.link}</a>
                </div>
              )}

              <SigninNotice testid="google-notice" style={{fontFamily:"'DM Sans',sans-serif",fontSize:"13px",lineHeight:1.55,color:T.content.secondary,marginTop:"14px"}}/>

              {!tucked && <div style={{display:"flex",alignItems:"center",gap:"10px",marginTop:"18px"}}>
                <div style={{flex:1,height:"1px",background:T.fill.track}}/>
                <span style={{fontFamily:"'DM Sans',sans-serif",fontSize:"13px",color:T.content.tertiary}}>or with a code from your school office</span>
                <div style={{flex:1,height:"1px",background:T.fill.track}}/>
              </div>}
            </div>
          )}

          {tucked && (
            <button type="button" className="pressBtn" data-testid="login-use-code"
              onClick={() => { setCodeOpen(true); setTimeout(() => document.getElementById("login-email")?.focus(), 0); }}
              style={{display:"block",width:"100%",minHeight:"44px",padding:"4px 0",background:"none",border:"none",cursor:"pointer",fontFamily:"'DM Sans',sans-serif",fontSize:"14px",lineHeight:1.4,color:T.content.secondary,textAlign:"center"}}>
              No Google account? <span style={{fontWeight:600,color:T.brand.accentText,textDecoration:"underline",textUnderlineOffset:"3px"}}>Use a code from your school</span>
            </button>
          )}

          {/* Email + password */}
          {!tucked && [
            { id:"login-email", label:"Email", type:"email", autoComplete:"email", value:email, onChange:setEmail, placeholder:"you@school.co.za" },
            live
              ? { id:"login-password", label:"Sign-in code", type:"password", autoComplete:"one-time-code",
                  value:password, onChange:setPassword,
                  placeholder: devLogin ? "from your school office, or leave blank to try a demo"
                                        : "from your school office" }
              : { id:"login-password", label:"Password", type:"password", autoComplete:"current-password", value:password, onChange:setPassword, placeholder:"••••••••" },
          ].map(f=>(
            <div key={f.label} style={{marginBottom:"14px"}}>
              {/* A real <label htmlFor>, not a styled div. The div looked the
                  same and did none of the work: no accessible name, no click
                  target, nothing for voice control to say. */}
              <label htmlFor={f.id} style={{display:"block",fontFamily:"'Syne',sans-serif",fontSize:"12px",fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",color:T.content.tertiary,marginBottom:"6px"}}>{f.label}</label>
              <input id={f.id} value={f.value} type={f.type} autoComplete={f.autoComplete}
                onChange={e=>f.onChange(e.target.value)}
                onKeyDown={e=>e.key==="Enter"&&handleLogin()}
                placeholder={f.placeholder}
                aria-invalid={error?true:undefined}
                aria-describedby={error?"login-error":undefined}
                style={{width:"100%",minHeight:"44px",padding:"11px 14px",borderRadius:"10px",background:T.fill.field,border:`1px solid ${error?clr(T.semantic.critical,0.5):T.line.normal}`,fontFamily:"'DM Sans',sans-serif",fontSize:T.role.control.fontSize,color:T.content.primary,boxSizing:"border-box"}}/>
            </div>
          ))}

          {/* role="alert" so a failed sign-in is announced. Without it the
              only signal is a colour change, which someone using a screen
              reader never learns about at all — they press Sign In and
              nothing appears to happen. */}
          {error&&<div id="login-error" role="alert" style={{fontFamily:"'DM Sans',sans-serif",fontSize:"12px",color:T.semantic.criticalText,marginBottom:"12px",padding:"8px 12px",borderRadius:"8px",background:clr(T.semantic.critical,0.1),border:`1px solid ${clr(T.semantic.critical,0.2)}`}}>{error}</div>}

          {/* A cold or busy server can take a while to say it is there
              (lib/api.js apiStatus asks up to three times). Said, so the wait
              reads as a wait; Sign In still works and waits for the answer. */}
          {live === null && <div role="status" data-testid="login-checking" style={{fontFamily:"'DM Sans',sans-serif",fontSize:"12px",color:T.content.tertiary,marginBottom:"10px"}}>Checking for a server…</div>}

          {!tucked && <button onClick={handleLogin} disabled={loading} className="pressBtn" style={{width:"100%",minHeight:"48px",padding:"12px",borderRadius:"999px",cursor:"pointer",background:T.light.action,border:"none",fontFamily:"'Syne',sans-serif",fontSize:"14px",fontWeight:700,color:T.light.actionInk,marginBottom:0,boxShadow:`inset 0 0 0 1px ${T.light.actionEdge}`}}>
            {loading?"Signing in…":"Sign In"}
          </button>}

        </div>

        {/* Accounts. Which list depends on whether there is a server, and the
            seeded list shows only where that server accepts development
            sign-in: on production every one of them is refused, and a coach
            who taps one is told to find a code instead. */}
        {(live === false || devLogin) && <div style={{marginTop:"20px",borderRadius:"14px",border:`1px solid ${clr(T.brand.blue,0.2)}`,background:clr(T.brand.blue,0.05),padding:"16px"}}>
          <div style={{fontFamily:"'Syne',sans-serif",fontSize:"12px",fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",color:T.brand.blueText,marginBottom:"10px"}}>
            {live ? "✦ Pilot accounts — click to fill" : "✦ Demo accounts — click to fill"}
          </div>
          <div style={{display:"grid",gridTemplateColumns:"var(--g-2,1fr 1fr)",gap:"6px"}}>
            {(live ? PILOT_ACCOUNTS : DEMO_ACCOUNTS).map(d=>(
              <button key={d.email} onClick={()=>{setEmail(d.email);setPassword(d.pw||"");setError("");}} className="pressBtn"
                style={{minWidth:0,padding:"7px 10px",borderRadius:"8px",cursor:"pointer",background:T.fill.panel,border:`1px solid ${T.line.subtle}`,textAlign:"left"}}>
                <div style={{fontFamily:"'Syne',sans-serif",fontSize:"12px",fontWeight:700,color:T.content.secondary,display:"flex",alignItems:"center",gap:"5px",minWidth:0}}><Icon name={ROLES[d.role]?.icon}/> {d.label}</div>
                <div style={{fontFamily:"'DM Mono',monospace",fontSize:"12px",color:T.content.tertiary,marginTop:"2px",minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{d.email}</div>
              </button>
            ))}
          </div>
          {/* Said out loud, because a demo that looks like the product is how
              someone comes to believe a roster on screen is their school's. */}
          <div style={{fontFamily:"'DM Mono',monospace",fontSize:"12px",color:T.content.tertiary,marginTop:"10px",lineHeight:1.5}}>
            {live === null ? "Checking for a server…"
              : live ? "Signed in against the live API. Data is real and permission-checked."
                     : "No server reachable — demonstration data only. Nothing is saved beyond this device."}
          </div>
        </div>}
      </div>
    </div>
  );
}

export { LoginPage };
