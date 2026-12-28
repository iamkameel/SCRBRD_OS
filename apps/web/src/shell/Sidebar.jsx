import pkg from "../../package.json";
import SCRBRD_LOGO from "../assets/scrbrd-logo.jpg";
import { NAV_META, ROLES, groupNav } from "../design/roles.js";
import { useMenuItems } from "../lib/homeNav.js";
import { signedIn } from "../lib/api.js";
import { D, T, inkOn, px } from "../design/tokens.js";
import { invitationsWords } from "../lib/invitationCount.js";
import { SportSwitcher } from "./MobileNav.jsx";
import { LockNow } from "../ui/lockNow.jsx";
import { LookAndRole } from "./HeaderMenu.jsx";
import { Icon } from "../ui/icons.jsx";

// ══════════════════════════════════════════════════════
//  SIDEBAR
// ══════════════════════════════════════════════════════
function Sidebar({ role, active, onNav, collapsed, onToggle, notifCount, invites = 0, userName, onSignOut, persona = null, home = "dashboard", onShow = () => {} }) {
  // The role's destinations, narrowed by the modules this school has on.
  // Narrowed only — useMenuItems() (useNav, with each home drawn once) cannot add a destination the role did not hold.
  // `active` is the open page; the entry lit is its home's (design/homes.js entryFor).
  const { keys: nav, label, active: lit, ready } = useMenuItems(role, active);
  // League invitations wait on Competitions, or on the entry it sits under (Matches) when it has none of its own.
  const invitesOn = nav.includes("competitions") ? "competitions" : nav.find((k) => k === "matches") ?? null;
  const rc  = ROLES[role];
  // Drawn group by group. The grouping is presentation over a list that has
  // already been narrowed twice (capability, then module); it adds nothing.
  const groups = groupNav(nav);
  return (
    <div data-testid="sidebar" data-collapsed={collapsed ? "true" : "false"} style={{
      width: collapsed ? "58px" : "210px",
      minHeight:"100vh", background:D.surf0,
      borderRight:`1px solid ${D.border}`,
      display:"flex", flexDirection:"column",
      transition:"width .25s cubic-bezier(.34,1.56,.64,1)",
      flexShrink:0, position:"sticky", top:0, height:"100vh", overflow:"hidden",
    }}>
      {/* Logo */}
      {/* §3.5: the toggle is 44 × 44 (T.floor.target); it was a bare 5×16 glyph. Collapsed, the rail is 58 wide,
          so the mark and the toggle stack rather than squeeze into one row. */}
      <div style={{padding:collapsed?"8px 7px":"8px 14px",borderBottom:`1px solid ${D.border}`,display:"flex",flexDirection:collapsed?"column":"row",alignItems:"center",gap:collapsed?"4px":"10px",minHeight:"60px"}}>
        {/* The mark goes to the first screen, as the header's does on a phone (DESIGN_DIRECTION §2.1). */}
        <button type="button" onClick={()=>onNav(home)} className="pressBtn" data-testid="rail-mark" aria-label="SCRBRD, home"
          style={{minWidth:px(T.floor.target),minHeight:px(T.floor.target),padding:0,display:"flex",alignItems:"center",justifyContent:"center",background:"none",border:"none",cursor:"pointer",flexShrink:0}}>
          {collapsed
            ? <span aria-hidden="true" style={{width:"30px",height:"30px",borderRadius:D.md,background:D.gradMain,color:T.light.actionInk,display:"flex",alignItems:"center",justifyContent:"center",fontSize:"14px",flexShrink:0}}><Icon name="bat"/></span>
            : <img src={SCRBRD_LOGO} alt="" style={{height:"28px",objectFit:"contain",filter:"brightness(1.1)",flexShrink:0,maxWidth:"120px"}}/>
          }
        </button>
        <button onClick={onToggle} className="pressBtn" data-testid="sidebar-toggle" aria-label={collapsed?"Expand navigation":"Collapse navigation"} aria-expanded={!collapsed} style={{marginLeft:collapsed?0:"auto",minWidth:px(T.floor.target),minHeight:px(T.floor.target),padding:0,display:"flex",alignItems:"center",justifyContent:"center",background:"none",border:"none",cursor:"pointer",color:D.textMuted,fontSize:"14px",flexShrink:0}}>
          {collapsed?"›":"‹"}
        </button>
      </div>

      {/* The role badge used to sit HERE, a bordered block between the logo and
          the sport switcher, pushing the first destination a third of the way
          down the rail. It says who you are, which belongs with the way to
          stop being them — so it moved to the foot, next to Sign out, where
          every other application puts it and where it costs the navigation
          nothing. */}

      {/* Sport switcher — ScrbrdOS multi-sport shell. Not on a family's or a
          pupil's rail (step 4 §2.0): their app is four destinations about
          one child, and a choice of sport is the school's, not theirs. */}
      {!collapsed&&!persona&&<SportSwitcher/>}

      {/* Nav — one landmark, one group per section. A heading names each
          section for sighted readers; role="group" + aria-labelledby names it
          for everybody else, so a screen reader hears "People, group" before
          the entries rather than twenty-two entries in a row. Collapsed, the
          heading has no room and becomes a rule between sections. */}
      <nav aria-label="Main" data-testid="nav" data-menu-ready={ready ? "true" : "false"} style={{flex:1,padding:"8px 0",overflowY:"auto"}}>
        {groups.map((g, gi)=>(
          <div key={g.key} role="group" aria-labelledby={`nav-group-${g.key}`} data-testid={`nav-group-${g.key}`}>
            {collapsed
              ? (gi>0&&<div aria-hidden="true" style={{height:"1px",background:D.border,margin:"6px 12px"}}/>)
              : <div id={`nav-group-${g.key}`} style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,letterSpacing:"0.14em",textTransform:"uppercase",color:D.textMuted,padding:gi>0?"12px 20px 4px":"4px 20px 4px"}}>{g.label}</div>}
            {collapsed&&<span id={`nav-group-${g.key}`} hidden>{g.label}</span>}
            {g.items.map(key=>{
              const m = { ...NAV_META[key], label: label(key) ?? NAV_META[key].label };
              const isActive = lit===key;
              const isBell = key==="notifications";
              // League invitations waiting for an answer: the count is the
              // badge's text, and the button is named with the words, so it is
              // read as "Competitions, 2 league invitations waiting".
              const waiting = key===invitesOn ? invites : 0;
              const name = waiting>0 ? `${m.label}, ${invitationsWords(waiting)}` : collapsed ? m.label : undefined;
              return (
                <button key={key} onClick={()=>onNav(key)}
                  data-testid={`nav-${key}`}
                  // aria-current tells a screen reader which page it is ALREADY
                  // on. Without it the active state is a background tint and
                  // nothing else — every entry announces identically, so the only
                  // way to find out where you are is to navigate somewhere.
                  aria-current={isActive?"page":undefined}
                  aria-label={name}
                  // os-state is the Material 3 state layer (§20): hover and
                  // press are one mechanism defined against the CONTENT colour,
                  // so every destination behaves identically without each one
                  // carrying its own hover rule.
                  className="pressBtn os-state"
                  data-selected={isActive}
                  style={{
                  // §3.5: 44px to tap (T.floor.target); a destination was 39 tall.
                  minHeight:px(T.floor.target),
                  padding:collapsed?"12px 0":"10px 14px",
                  display:"flex",alignItems:"center",gap:"10px",cursor:"pointer",
                  // The selected destination is marked by a rail against its
                  // leading edge — the M3 navigation-rail indicator — rather
                  // than by a tinted box. A tint has to be strong enough to see
                  // and therefore strong enough to compete with the content;
                  // a 2px bar is unambiguous at any strength.
                  background:isActive?T.surface.interactive:"transparent",
                  border:"1px solid transparent",
                  borderLeft:`2px solid ${isActive?rc.color:"transparent"}`,
                  borderRadius:collapsed?"0":T.radius.md,
                  margin:collapsed?"0":"1px 6px",
                  width:collapsed?"100%":"calc(100% - 12px)",
                  transition:`all ${T.motion.micro} ${T.motion.swift}`,
                  position:"relative",
                }}>
                  <span style={{fontSize:"15px",textAlign:"center",width:collapsed?"100%":"auto",color:isActive?rc.color:T.content.secondary}}><Icon name={m.icon}/></span>
                  {!collapsed&&<span style={{fontFamily:T.type.body,fontSize:"12px",fontWeight:isActive?600:400,color:isActive?T.content.primary:T.content.secondary}}>{m.label}</span>}
                  {isBell&&notifCount>0&&<span data-testid="nav-alerts-badge" style={{marginLeft:"auto",background:T.semantic.critical,color:T.surface.canvas,borderRadius:T.radius.pill,padding:"1px 6px",fontFamily:T.type.mono,fontSize:"12px",fontWeight:700}}>{notifCount}</span>}
                  {waiting>0&&<span data-testid="nav-invites-badge" aria-hidden="true" style={{marginLeft:collapsed?0:"auto",position:collapsed?"absolute":"static",top:"2px",right:"2px",background:T.semantic.warning,color:inkOn(T.semantic.warning),borderRadius:T.radius.pill,padding:"1px 6px",fontFamily:T.type.mono,fontSize:"12px",fontWeight:700}}>{waiting}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* ── Who you are, and the way out ──────────────────────────
          There was no way out of the shell at all. signOut() existed and was
          reachable from exactly one screen — the holding page shown to somebody
          whose requests are still with the school — so anybody who actually got
          in stayed in until they cleared their browser. On a school's shared
          tablet that is not a missing convenience, it is the previous person's
          session still standing. */}
      <div style={{borderTop:`1px solid ${D.border}`,padding:collapsed?"8px 0":"10px 10px"}}>
        {/* The person's name opens their Settings (DESIGN_DIRECTION §2.1): at this width the rail holds the name and
            the way out, and the header does not repeat them. On a phone the same two are in the Menu
            (HeaderMenu.jsx). `nav-settings` is a destination, like the menu's entries above. */}
        <button onClick={()=>onNav("settings")} className="pressBtn os-state" data-testid="nav-settings"
          aria-label={`${userName || rc.label}: Settings`} aria-current={active==="settings"?"page":undefined} data-selected={active==="settings"}
          style={{
            width:collapsed?"100%":"calc(100% - 4px)", margin:collapsed?"0 0 6px":"0 2px 6px", minHeight:px(T.floor.target),
            padding:collapsed?"12px 0":"6px 8px", display:"flex", alignItems:"center", justifyContent:collapsed?"center":"flex-start", gap:"8px",
            background:active==="settings"?T.surface.interactive:"transparent", border:"1px solid transparent", borderRadius:T.radius.md,
            cursor:"pointer", textAlign:"left",
          }}>
          <span aria-hidden="true" style={{fontSize:"14px",flexShrink:0,color:T.content.secondary}}><Icon name={collapsed?"user":rc.icon}/></span>
          {!collapsed&&(
            <span style={{minWidth:0,flex:1}}>
              {/* The NAME first and the role under it: a statement of who is signed in. */}
              <span style={{display:"block",fontFamily:T.type.body,fontSize:"12px",fontWeight:600,color:T.content.primary,
                           overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{userName || rc.label}</span>
              <span style={{display:"block",fontFamily:T.type.body,fontSize:"12px",color:rc.color,
                           overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{rc.label}</span>
            </span>
          )}
          {!collapsed&&<span aria-hidden="true" style={{display:"flex",fontSize:"14px",color:T.content.tertiary,flexShrink:0}}><Icon name="settings"/></span>}
        </button>
        {/* Light or dark, and which of his roles SCRBRD is shown as: what the Menu offers on a phone. */}
        <LookAndRole collapsed={collapsed} onWiden={onToggle} onShow={onShow} demo={!signedIn()} style={{
          width:collapsed?"100%":"calc(100% - 4px)", margin:collapsed?"0 0 6px":"0 2px 6px", minHeight:px(T.floor.target), padding:collapsed?"12px 0":"8px 10px",
          display:"flex", alignItems:"center", justifyContent:collapsed?"center":"flex-start", gap:"10px", background:"transparent", border:`1px solid ${D.border}`,
          borderRadius:T.radius.md, cursor:"pointer", textAlign:"left", fontFamily:T.type.body, fontSize:"12px", color:T.content.secondary }}/>
        {/* While the second sign-in step is passed, and only then. */}
        <LockNow short={collapsed} style={{
          width:collapsed?"100%":"calc(100% - 4px)", margin:collapsed?"0 0 6px":"0 2px 6px", minHeight:px(T.floor.target), padding:collapsed?"12px 0":"8px 10px",
          display:"flex", alignItems:"center", justifyContent:collapsed?"center":"flex-start", gap:"10px", background:"transparent", border:`1px solid ${D.border}`,
          borderRadius:T.radius.md, cursor:"pointer", textAlign:"left", fontFamily:T.type.body, fontSize:"12px", color:T.content.secondary }}/>
        {/* sidebar-signout, NOT nav-signout. `nav-<key>` means a navigation
            DESTINATION: the screen sweep in tools/smoke-browser-read.mjs
            enumerates them by that prefix and visits each one. Named nav-*,
            this button was swept up as a twenty-second destination, clicked,
            and signed the sweep out mid-run — three roles reported "signout:
            landed on null". It is a control, like sidebar-toggle beside it. */}
        <button onClick={onSignOut} className="pressBtn os-state" data-testid="sidebar-signout"
          aria-label="Sign out"
          style={{
            width:collapsed?"100%":"calc(100% - 4px)",
            margin:collapsed?"0":"0 2px",
            minHeight:px(T.floor.target),
            padding:collapsed?"12px 0":"8px 10px",
            display:"flex",alignItems:"center",justifyContent:collapsed?"center":"flex-start",gap:"10px",
            background:"transparent",border:`1px solid ${D.border}`,borderRadius:T.radius.md,
            cursor:"pointer",transition:`all ${T.motion.micro} ${T.motion.swift}`,
          }}>
          <span aria-hidden="true" style={{fontSize:"14px",color:T.content.secondary}}><Icon name="log-out"/></span>
          {!collapsed&&<span style={{fontFamily:T.type.body,fontSize:"12px",color:T.content.secondary}}>Sign out</span>}
        </button>
        {/* Kept, because "what version are you on?" is the first question of
            every support conversation — but demoted from its own bordered
            block to one line nobody has to read. */}
        {!collapsed&&<div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,letterSpacing:"0.06em",padding:"8px 8px 0"}}>SCRBRD v{pkg.version} · CricketOS</div>}
      </div>
    </div>
  );
}

export { Sidebar };
