/**
 * SCRBRD DESIGN SYSTEM 2.1 — foundations.
 *
 * ── Why this file is shaped the way it is ─────────────────────────
 *
 * There are two token surfaces here and they are not redundant.
 *
 * `T` is the SEMANTIC system: a colour is named for the job it does, not for
 * the hue it happens to be. `T.semantic.critical` stays critical when the red
 * changes; `D.rose` does not. Everything written from here on should reach for
 * `T`.
 *
 * `D` is the COMPATIBILITY surface: forty-two files and four and a half
 * thousand call sites already say `D.surf1` and `D.amber`, and rewriting all
 * of them in one pass would be a very large diff whose only testable claim is
 * "nothing moved". So `D` stays, re-pointed at the 2.0 values. Every existing
 * screen inherits the new palette the moment this file changes, and the
 * migration to `T` can happen screen by screen behind real review.
 *
 * The one rule: `D` may only ever be an alias of something in `T`. When the
 * last call site is gone, `D` goes with it.
 *
 * ── The palette ──────────────────────────────────────────────────
 *
 * Neutral-first. Midnight and graphite carry the interface; the spectral
 * colours — lime, luminous green, cyan, cobalt — behave as information, light
 * and energy rather than as constant decoration. A screen in which everything
 * is coloured has told the reader nothing about what matters.
 *
 * ── Contrast is computed, not eyeballed ──────────────────────────
 *
 * Every value used as text clears WCAG AA (4.5:1) against ALL FIVE surfaces,
 * IN BOTH THEMES, checked by apps/web/test/design.test.mjs rather than by
 * anyone's judgement. Some cannot, and are kept as FILLS paired with a
 * readable half — the same discipline the 1.0 palette arrived at for indigo,
 * violet and rose, and for the same reason: lightening the fill until it reads
 * washes the colour out of the brand.
 *
 *   Fills and borders → brand.blue, semantic.critical, brand.lime (Daylight)
 *   Anything read     → brand.blueText, semantic.criticalText,
 *                       brand.accentText, or textOn()
 *   Text ON a fill    → inkOn(fill)
 *
 * ── 2.1: two themes, and a board that is neither ─────────────────
 *
 * DAYLIGHT (light) and FLOODLIT (dark, = the 2.0 values exactly) are two
 * complete value sets for the colour groups below. The device's system setting
 * picks one unless the person has chosen (design/theme.js is the engine; the
 * boot script in index.html makes the first decision before any of this runs,
 * so the page never paints in the wrong one). The BOARD is always black — a
 * real scoreboard is black against a bright sky — and does not switch.
 *
 * WHY THE TOKENS STAY HEX STRINGS AND SWITCH IN PLACE, rather than becoming
 * CSS custom properties. 249 call sites make a translucent colour by appending
 * two hex digits to a token — `D.emerald+"12"`, `${D.indigo}33` — and more do
 * it to colours that arrive as data (a role, a shot category, a team's kit).
 * `var(--x)+"12"` is not a colour; every one of those sites would fail
 * SILENTLY, rendering no background or no border and throwing nothing. The
 * alternative was to rewrite all of them through a helper (`color-mix()`) in
 * the same change as the theme, which is a large diff whose only testable
 * claim is "nothing moved". So `T` and `D` are the same two objects for the
 * life of the page; applyTheme() rewrites their VALUES, bumps a revision, and
 * rebuilds GLOBAL_CSS; the React root re-renders on that, and every inline
 * style reads the new value.
 *
 * The price of that choice is one rule, enforced by design.test.mjs: nothing
 * may copy a token's value into a module-level constant at import time
 * (`const TONE = { ok: D.emerald }`), because that constant would hold
 * whichever theme was current when the module loaded. Read the token inside
 * the render, use a getter, or wrap the table in themed().
 */

// ══════════════════════════════════════════════════════════════════
//  The two value sets
// ══════════════════════════════════════════════════════════════════
//
// Every group here is THEMED: both sets carry exactly the same keys, and
// applyTheme() copies one set's values into `T`. The groups after this block
// (board, space, radius, motion, type, role) are the same in both.

/** FLOODLIT — the dark theme; the 2.0 values, unchanged. */
const FLOODLIT = {
  /**
   * Five steps, each a tonal lift rather than a new colour. The ladder is
   * deliberately shallow (1.40:1 end to end) because depth in a dark interface
   * comes from borders and elevation, not from surfaces racing each other
   * towards grey — and a raised card that is visibly paler than the page reads
   * as a different product, not a different layer.
   */
  surface: {
    canvas:      "#05070a",   // the page itself
    base:        "#0a0d13",   // the default resting surface
    raised:      "#11151d",   // a card lifted off the page
    interactive: "#1a1f29",   // hover, pressed, selected
    overlay:     "#242a36",   // modals, drawers, the Inspector
  },

  /**
   * Three weights of voice. Anything below tertiary is not quiet, it is
   * unreadable — there is no fourth step on purpose.
   */
  content: {
    primary:   "#f4f6f3",     // 13.24:1 — muted warm white, not a blue white
    secondary: "#a3adbb",     //  6.34:1
    tertiary:  "#8a94a5",     //  4.70:1 — the floor, and it only just clears
  },

  /**
   * SCRBRD's own colours. Lime is the signature and is rationed accordingly:
   * it means "this is the intelligent part", and a screen with lime in four
   * places has said that four times and therefore not at all.
   */
  brand: {
    lime:       "#b9f227",    // 10.82:1 — signature, intelligence, emphasis
    accentText: "#b9f227",    // under lights, lime reads as itself
    green:      "#34e58a",    //  8.72:1 — live, healthy, complete
    cyan:       "#7db2fe",    //  6.63:1 — analysis, motion, data
    blue:       "#3b6ef5",    //  3.24:1 — FILL ONLY. Selective cobalt.
    blueText:   "#93b4fd",    //  6.98:1 — the readable half of blue
    violet:     "#b48cf5",    //  5.49:1 — an accent of the app's own, of no part of the game
    violetText: "#cdb4fb",    //  7.89:1
  },

  /**
   * State, never sport. A wicket is not an error and a win is not a success
   * message; keeping these separate from `sport` is what stops a scorecard
   * turning red because somebody got out.
   */
  semantic: {
    positive:     "#3ddc84",  // 8.06:1
    warning:      "#f9b233",  // 7.84:1
    // warning reads on its own (7.84:1), but a Badge (ui/primitives.jsx,
    // scorer/ui.jsx) draws its TEXT in the fill's own colour on a ~12%-opacity
    // TINT of that same fill — "figure on a tint of itself", the same pattern
    // critical and fielding are already paired against. Under lights that
    // tint is still dark enough that warning itself reads on it (7.14:1,
    // SCRBRD-102); identical here on purpose, so nothing about this theme's
    // amber changes.
    warningText:  "#f9b233",
    critical:     "#f4374f",  // 3.77:1 — FILL ONLY
    criticalText: "#ff9aa6",  // 7.14:1 — the readable half of critical
    info:         "#4fc3f7",  // 7.18:1
  },

  /**
   * The four things cricket is made of. These are DATA colours: a bowling
   * figure is cyan wherever it appears, in a chart, a table or a card, so the
   * reader learns the mapping once.
   */
  sport: {
    batting:      "#f7b733",  // 8.07:1
    bowling:      "#7db2ff",  // 6.64:1
    // Pink, not the violet it was: beside a blue for bowling, violet was one colour to a red-green eye (30 Dec 2026).
    fielding:     "#ff6db6",  // 5.56:1
    fieldingText: "#ffa9d3",  // 8.13:1 — lighter than fielding, for small type
    intelligence: "#b9f227",  // 10.82:1 — the same lime, deliberately
  },

  /** Hairlines. A border is how a surface says where it ends in a flat system. */
  line: {
    subtle: "rgba(255,255,255,0.06)",
    normal: "rgba(255,255,255,0.10)",
    strong: "rgba(255,255,255,0.18)",
  },

  /**
   * Translucent fills — the content colour at low alpha, for a panel that sits
   * ON the page rather than being one of the five surfaces: the sign-in card,
   * a text field, a track behind a bar. 2.1 names what the auth screens and
   * the scorer had written as `rgba(255,255,255,…)` by hand.
   */
  fill: {
    panel: "rgba(255,255,255,0.02)",  // a card floating on the page
    field: "rgba(255,255,255,0.05)",  // a text field, a quiet button
    track: "rgba(255,255,255,0.08)",  // a track, a disabled key, a divider bar
  },

  /**
   * Elevation is shadow, not a paler surface. Kept dark and wide so a lifted
   * card reads as lifted rather than as glowing.
   */
  elevation: {
    none:  "none",
    sm:    "0 1px 2px rgba(0,0,0,.45)",
    md:    "0 4px 16px rgba(0,0,0,.45)",
    lg:    "0 12px 40px rgba(0,0,0,.55)",
    xl:    "0 24px 72px rgba(0,0,0,.65)",
    // The one-pixel highlight along a raised edge. Composed after a shadow.
    sheen: "inset 0 1px 0 rgba(255,255,255,.06)",
  },

  /**
   * §21 — glass creates depth, not identity. Budget: roughly 5–10% of surface
   * area, and only where something floats ABOVE the content (navigation, the
   * match HUD, the command bar, the Inspector). Never on a table, a scorecard,
   * a form, or a scorer action grid.
   */
  glass: {
    film:   "rgba(10,13,19,0.72)",
    blur:   "blur(22px) saturate(1.5)",
    edge:   "rgba(255,255,255,0.10)",
    // What a dialog dims the page with. Not glass itself; the dark behind it.
    scrim:  "rgba(0,0,0,0.7)",
  },

  /**
   * §22 — gradients behave like light. One broad, low-opacity wash over a
   * region, with the bento surfaces above it staying flat. Not a per-card
   * decoration: applying these tile by tile is the anti-pattern they exist to
   * replace.
   */
  light: {
    // The ambient page wash — cobalt high, lime low, over near-black.
    ambient: "radial-gradient(1200px 600px at 78% -8%, rgba(59,110,245,0.14), transparent 60%), radial-gradient(900px 500px at 8% 8%, rgba(185,242,39,0.06), transparent 55%)",
    live:    "linear-gradient(135deg,#34e58a,#b9f227)",
    intel:   "linear-gradient(135deg,#b9f227,#34e58a)",
    gold:    "linear-gradient(135deg,#f7b733,#f9b233)",
    // THE button (Kameel, 28 Dec 2026: "all the blue/purple buttons in the app
    // should be lime green like the landing page"): one flat lime in both
    // themes, near-black type on it, and in daylight a quiet darker edge, as
    // lime on a pale page has none of its own.
    action:  "#b9f227", actionInk: "#0b0f0a", actionEdge: "rgba(185,242,39,0)",
    // The one that is chosen: a tab, a chip, a row (the same say of Kameel's): a wash of the lime and its edge, the
    // words in the page's own ink. Never blue or violet, whichever home it stands in.
    chosen: "rgba(185,242,39,0.12)", chosenEdge: "rgba(185,242,39,0.55)",
    // Destructive, and the free-hit alert. Named so they can have a Daylight
    // value; they were two hand-written gradients. Critical was #f4374f into
    // #dc2626, on which white read at 3.81:1 and 4.83:1 (rendered, 4.37:1 on
    // "Confirm Out"); both stops deepened, white reads at 5.57:1 and 5.74:1
    // (interface review, 11 Nov 2026).
    critical: "linear-gradient(135deg,#c8243a,#c81e1e)",
    alert:    "linear-gradient(135deg,#f97316,#f59e0b)",
    // Type set ON one of the gradients above. Under lights every one of them
    // but critical ends bright (cyan, green, lime, gold, violet, orange): white
    // read at 1.6-2.6:1 on "Open live scorer" and the handover tabs. The
    // canvas reads at 4.55:1 or better on every stop of live, intel,
    // gold, action and alert (design.test.mjs measures each one).
    ink:     "#05070a",
    // Type set on `critical` alone: white, on its deepened stops.
    criticalInk: "#ffffff",
  },

  /** The keyboard focus ring, and the halo that separates it from any surface. */
  focus: {
    ring: "#4fc3f7",
    halo: "rgba(2,6,15,.9)",
  },

  /**
   * The cricket field as the pad and the charts draw it: grass, the square,
   * the pitch strip and the marks on them. A picture of a real place, so it
   * is drawn in the theme's light — a night field under lights, a day field
   * in the sun — and the marks on it take the theme's ink.
   */
  field: {
    ground:      "#070d09",               // the whole playing area, flat
    grass:       "#0e1a10",               // outfield, radial centre
    grassEdge:   "#060c08",               // outfield, at the rope
    square:      "#0c1610",               // the inner ring, centre
    squareEdge:  "#050a07",               // the inner ring, edge
    pitch:       "#7c6e45",               // the strip
    mark:        "rgba(255,255,255,.55)", // creases
    stumps:      "rgba(255,255,255,.8)",
    label:       "rgba(255,255,255,.32)", // a sector's short name
    figure:      "rgba(255,255,255,.65)", // a sector's runs
    watermark:   "rgba(255,255,255,.18)", // OFF / LEG
    rule:        "rgba(255,255,255,.08)", // ring lines
    hairline:    "rgba(255,255,255,.04)", // sector edges
    // What a wagon-wheel spoke is drawn on (SCRBRD-101): the spokes are the
    // ball chips' colours, chosen for the black board, and under lights the
    // ground already is that, so the casing is the ground and adds nothing.
    casing:      "#070d09",
  },

  /**
   * The wagon wheel's wicket colour. Its runs and extras are the ball chips'
   * (T.chip, field.js LK_COLS) since SCRBRD-101 — a 1 on the wheel is the pink
   * a 1 is on the board — and its dot is a muted ink; the wicket keeps its
   * own, moved by the colour-vision setting (§3.9) with the rest.
   */
  run: {
    // White, as the wicket chip is (board.figure) — no longer a red beside the
    // six's red (Kameel, 2026-09-27). The same in every palette.
    wicket: "#f4f6f3",
  },
};

/**
 * DAYLIGHT — the light theme, for a phone in the sun (DESIGN_DIRECTION §3.1).
 * Whitewash with a cool-green bias; the accents deepen until they read on it.
 * Every text value is measured against the DARKEST of these five surfaces
 * (interactive, #e3e7dd), which is where a hover row puts it.
 */
const DAYLIGHT = {
  surface: {
    canvas:      "#eef0ea",   // whitewash, cool-green bias
    base:        "#f7f8f4",
    raised:      "#ffffff",
    interactive: "#e3e7dd",   // hover, pressed — the one surface darker than the page
    overlay:     "#ffffff",   // lifted by elevation, not by tone
  },
  content: {
    primary:   "#10140f",     // 14.83:1 on the darkest surface
    secondary: "#4a5347",     //  6.39:1
    // §3.1 proposed #66705f, measured at 4.6:1 against WHITE — and 4.14:1 on
    // the interactive surface, which is a fail where a hover lands. One step
    // darker keeps it clearly tertiary and clears every surface.
    tertiary:  "#5e6857",     //  4.66:1 — the floor
  },
  brand: {
    lime:       "#b9f227",    // FILL ONLY in daylight (1.3:1 on white); ink on it is content.primary
    accentText: "#1e6b3a",    //  5.20:1 — pitch green, lime's readable half
    green:      "#0b733c",    //  4.74:1 — live, healthy, complete
    cyan:       "#1f4fc3",    //  5.65:1 — analysis, motion, data
    blue:       "#2e5bd6",    //  4.67:1 — cobalt, deepened so white reads on it (5.86:1) as a fill
    blueText:   "#2455b0",    //  5.58:1
    violet:     "#7248b8",    //  5.02:1
    violetText: "#6a3fb0",    //  5.67:1
  },
  semantic: {
    positive:     "#1e6b3a",  //  5.20:1
    warning:      "#8a5a00",  //  4.72:1
    // The same "figure on a tint of itself" Badge as Floodlit's, above — but
    // in daylight the tint sits on the LIGHT surfaces, which the same ink
    // that reads at 4.72:1 on the raw surface reads at only 4.06:1 on (an
    // economy Badge, scorer/charts.jsx, SCRBRD-102's daylight-only find):
    // below AA. One step darker than warning clears both — 5.74:1 on the
    // surfaces, 4.92:1 on the Badge's own tint — and is still recognisably
    // the same amber, a shade off warning rather than a different hue.
    warningText:  "#7a4e00",  //  5.74:1 · 4.92:1 on the Badge's own tint
    critical:     "#b3122a",  //  5.51:1 — reads AND fills in daylight
    criticalText: "#b3122a",
    info:         "#0a6897",  //  4.87:1
  },
  sport: {
    batting:      "#9a4f00",  //  4.79:1 — burnt orange, a step off warning's brown
    bowling:      "#1f4fc4",  //  5.63:1
    fielding:     "#ad1a72",  //  5.28:1
    fieldingText: "#a01477",  //  5.85:1
    intelligence: "#1e6b3a",  //  5.20:1 — lime's readable half — the same idea as under lights
  },
  line: {
    subtle: "rgba(16,20,15,0.07)",
    normal: "rgba(16,20,15,0.12)",
    strong: "rgba(16,20,15,0.20)",
  },
  fill: {
    panel: "rgba(255,255,255,0.72)",
    field: "#ffffff",
    track: "rgba(16,20,15,0.08)",
  },
  elevation: {
    none:  "none",
    sm:    "0 1px 2px rgba(16,20,15,.08)",
    md:    "0 4px 16px rgba(16,20,15,.08)",
    lg:    "0 12px 40px rgba(16,20,15,.12)",
    xl:    "0 24px 72px rgba(16,20,15,.16)",
    sheen: "inset 0 1px 0 rgba(255,255,255,.9)",
  },
  glass: {
    film:   "rgba(247,248,244,0.80)",
    blur:   "blur(22px) saturate(1.5)",
    edge:   "rgba(16,20,15,0.10)",
    scrim:  "rgba(16,20,15,0.32)",
  },
  light: {
    // Lime low, cobalt high — the same two lights, faint on white.
    ambient: "radial-gradient(1200px 600px at 78% -8%, rgba(46,91,214,0.07), transparent 60%), radial-gradient(900px 500px at 8% 8%, rgba(185,242,39,0.16), transparent 55%)",
    live:    "linear-gradient(135deg,#0b733c,#3f7420)",
    intel:   "linear-gradient(135deg,#1e6b3a,#0b733c)",
    gold:    "linear-gradient(135deg,#8a5a00,#9a4f00)",
    action:  "#b9f227", actionInk: "#0b0f0a", actionEdge: "rgba(84,122,10,0.55)",
    chosen: "rgba(185,242,39,0.34)", chosenEdge: "rgba(84,122,10,0.60)",
    critical: "linear-gradient(135deg,#b3122a,#8f0e22)",
    alert:    "linear-gradient(135deg,#9a4f00,#8a5a00)",
    ink:     "#ffffff",
    criticalInk: "#ffffff",
  },
  focus: {
    ring: "#0a6897",
    halo: "rgba(255,255,255,.95)",
  },
  field: {
    ground:      "#e3ecdb",
    grass:       "#dbe8d1",
    grassEdge:   "#cddcc2",
    square:      "#e5eedd",
    squareEdge:  "#d6e3cb",
    pitch:       "#c9b98a",
    mark:        "rgba(16,20,15,.5)",
    stumps:      "rgba(16,20,15,.7)",
    label:       "rgba(16,20,15,.5)",
    figure:      "rgba(16,20,15,.78)",
    watermark:   "rgba(16,20,15,.22)",
    rule:        "rgba(16,20,15,.14)",
    hairline:    "rgba(16,20,15,.07)",
    // In daylight the chips' pinks and yellows vanish into the grass, so each
    // spoke carries a thin edge of the board's own black (design.test.mjs).
    casing:      "#0b0e0b",
  },
  run: {
    // In daylight the white would vanish on the pale surface: the board's own
    // black, the inverse of the floodlit white.
    wicket: "#10140f",
  },
};

/**
 * THE PAD'S KEYS (Kameel, 27 Dec 2026): ten colours, none used twice. Three
 * families of shot, how the bat met it, each run and the extras. A key wears
 * its colour as a light outline and takes it whole while it is pressed; `on`
 * is the ink on it then. The runs are the ball chips' colours (T.chip, which
 * is made for the black board), deepened in daylight where a lime edge on
 * white is no edge.
 *
 * Measured, not chosen by eye (pad-keys.test.mjs): no two nearer than 9
 * (OKLab, x100) in ordinary vision, nor in any the palette serves; `on` reads
 * on a shot or an extra at 4.5:1 and on a run, 24px and over, at 3:1.
 */
DAYLIGHT.key = { stroke: "#c65206", big: "#0a837b", def: "#5b6b80", met: "#7a4a2b", one: "#cf1f77", two: "#5c8a00", three: "#a07c00", four: "#2563eb", six: "#bd1230", extra: "#7a3fe0", on: "#ffffff" };
FLOODLIT.key = { stroke: "#ff9142", big: "#2fd3c6", def: "#9fb0c6", met: "#c08a66", one: "#ec4899", two: "#b5e550", three: "#f2d04b", four: "#5a97f8", six: "#ff5f57", extra: "#a87bfa", on: "#0a0d13" };

/**
 * EVERY CHART'S LOOK (Kameel, 28 Dec 2026: "One look for every chart"), and
 * the only place it is held: ui/charts/kit.jsx draws from here. A pair is one
 * hue building from A to B, towards now or towards the value, never a rainbow:
 * bat, bowl and field are cricket's three, main is the ink. `area` is batting's on the field: amber by day too, where its
 * edge is what stands out from the grass (Kameel, 1 Jan 2027: the brown was ugly). `peak` marks a landmark or a best on what is not gold. `quiet` and `other` are all
 * that is not lit. A target is `target`, always. `cell` is the grid's four
 * steps, quieter to stronger and never red, each with the ink that reads on it.
 */
DAYLIGHT.chart = { batA: "#f5ad3a", batB: "#d27300", areaA: "#ffc24d", areaB: "#e08a00", areaEdge: "#b45a00", areaLine: "#b45a00", bowlA: "#7ea4f2", bowlB: "#1f4fc5", fieldA: "#e58abb", fieldB: "#a8146e", peak: "#b9f227", peakInk: "#0b0f0a", mainA: "#93a097", mainB: "#0f1a13",
  quietA: "#e6eae2", quietB: "#c9d0c5", other: "#8b978f", track: "#d3d8cf", rule: "#dde1d8", target: "#8fc31a",
  cell1: "#e4efd2", cell2: "#c0dc93", cell3: "#8fbf52", cell4: "#3f7420", ink1: "#0f1712", ink2: "#0f1712", ink3: "#0b0f0a", ink4: "#ffffff", sheen: "rgba(255,255,255,.28)" };
FLOODLIT.chart = { batA: "#b4561a", batB: "#ffd166", areaA: "#ffd166", areaB: "#ffd166", areaEdge: "#11151d", areaLine: "#ffd166", bowlA: "#2a55c9", bowlB: "#8ab8ff", fieldA: "#a3246f", fieldB: "#ff8cc6", peak: "#b9f227", peakInk: "#0b0f0a", mainA: "#4a5566", mainB: "#ffffff",
  quietA: "#1a212c", quietB: "#38445a", other: "#6f7b8c", track: "#2b3442", rule: "#232a36", target: "#b9f227",
  cell1: "#1d2a1b", cell2: "#2f5226", cell3: "#4d8a33", cell4: "#9ed63a", ink1: "#f4f6f3", ink2: "#f4f6f3", ink3: "#0b0f0a", ink4: "#0b0f0a", sheen: "rgba(255,255,255,.16)" };

/** The theme names, as stored and as set on <html data-theme>. */
const THEMES = { daylight: DAYLIGHT, floodlit: FLOODLIT };
const THEMED_GROUPS = Object.keys(FLOODLIT);

// ══════════════════════════════════════════════════════════════════
//  Colour vision (DESIGN_DIRECTION §3.9, SCRBRD-096)
// ══════════════════════════════════════════════════════════════════
//
// A second axis beside the theme: Standard, Red-green safe (protan and deutan)
// and Blue-yellow safe (tritan). It moves ONLY the tokens whose meaning rides
// on hue — the ball chips, the semantic trio, the wagon wheel's runs — and
// combines with either theme. The board's black, white and lime never move;
// nor do layout, words or icons.
//
// Every value below is measured, not chosen by eye, and design.test.mjs holds
// it there: under the deficiencies a palette serves (Machado 2009, full
// severity), every pair of chips and every pair of the semantic trio is at
// least ΔE (CIE76) 20 apart, and at least 25 in ordinary vision; every chip
// is 3:1 against the board and takes a black or white figure at 4.5:1; every
// semantic value still reads on every surface of its theme.

/**
 * The ball chips, in the order a scorer reads them. Theme-independent: they
 * sit on the always-black board. The wicket chip is `board.figure` and the dot
 * is an unfilled `board.dim` mark in every palette; a 5 takes the four's
 * colour; a no-ball, a bye and a leg bye take the wide's.
 *
 * STANDARD is the prototype's (§10, Kameel 2026-09-26: "I'd like the colours
 * back"), with one fix: the wide's #5200bc was 1.9:1 on the board, a hole in
 * the over, and is lightened to 3.8:1 — still purple, still a white figure.
 */
const CHIPS = {
  standard:   { one: "#ec4899", two: "#b2e358", three: "#f2c14b", four: "#3b83f6", six: "#dd514c", extra: "#8445f0" },
  // Okabe–Ito's hues: a reddish purple, a lemon, an amber, a sky blue, a
  // vermillion and a royal blue. Red-green vision reads them as a yellow
  // ramp and a blue ramp, so each ramp is spaced by lightness.
  redgreen:   { one: "#cc6d99", two: "#f7f08c", three: "#f5b700", four: "#56b4e9", six: "#c8600a", extra: "#0062c4" },
  // The prototype's, moved only where tritan vision collapsed them: the one
  // more magenta and the six a clearer red (they were 11 apart), the two a
  // deeper green (it paled into the white wicket).
  blueyellow: { one: "#dd44ae", two: "#96da40", three: "#f2c14b", four: "#3b83f6", six: "#f03a30", extra: "#8445f0" },
};

/**
 * What each palette changes in the themed groups, per theme. Standard changes
 * nothing. A group or a key not named here keeps the theme's own value.
 *
 * `sport` is not here on purpose: batting, bowling and fielding already clear
 * the rule under every deficiency in both themes (design.test.mjs measures it
 * and fails if that stops being true).
 */
const VISION = {
  standard: {},
  redgreen: {
    floodlit: {
      // Saved is sky blue, held is yellow, refused is vermillion: the GitHub
      // colour-blind themes' answer, and the one the Okabe–Ito set gives.
      // Critical reads as well as fills here, so its text half is itself.
      semantic: { positive: "#56b4e9", warning: "#f5d43f", critical: "#f0703c", criticalText: "#f0703c" },
      key: { stroke: "#f09240", big: "#56e4d0", def: "#99b0bd", met: "#ba8b79", one: "#c06aa8", two: "#f7f08c", three: "#fdbb02", four: "#4db2fc", six: "#db6b07", extra: "#3c87ea" },
      run: { wicket: "#f4f6f3" },
    },
    daylight: {
      // Three dark inks that must all read on the hover surface: a blue, an
      // ochre at the top of the AA range, and an oxblood at the bottom of it,
      // so that where the hue is lost the lightness still tells them apart.
      semantic: { positive: "#1f5fa6", warning: "#7c5e00", critical: "#6a0e14", criticalText: "#6a0e14" },
      key: { stroke: "#ad6401", big: "#278093", def: "#574754", met: "#5d310c", one: "#872d90", two: "#6d5200", three: "#c58604", four: "#0588d1", six: "#985957", extra: "#0354c3" },
      run: { wicket: "#10140f" },
    },
  },
  blueyellow: {
    floodlit: {
      // Only the pink text half moves: #ff9aa6 and the amber warning are 11
      // apart to a tritan eye. A red that reads replaces it.
      semantic: { criticalText: "#ff5a5f" },
      key: { stroke: "#fe9147", big: "#41d0c1", def: "#9eadc3", met: "#bb8a65", one: "#d74cb3", two: "#9edc42", three: "#f1d14b", four: "#5b96f9", six: "#f1352b", extra: "#a675f5" },
      run: { wicket: "#f4f6f3" },
    },
    daylight: {
      // The Daylight trio already clears tritan vision (45 apart at worst).
      key: { stroke: "#a15e2a", big: "#2f7669", def: "#595a68", met: "#7a4a2b", one: "#cb289a", two: "#678900", three: "#a38424", four: "#146af8", six: "#b00122", extra: "#893ee7" },
      run: { wicket: "#10140f" },
    },
  },
};
const VISION_NAMES = Object.keys(VISION);

// ══════════════════════════════════════════════════════════════════
//  T — the semantic system
// ══════════════════════════════════════════════════════════════════
const T = {
  // The themed groups — filled from one of the two sets by applyTheme().
  ...Object.fromEntries(THEMED_GROUPS.map((g) => [g, { ...FLOODLIT[g] }])),

  /**
   * THE BOARD. Always black, in both themes, everywhere the score appears
   * (DESIGN_DIRECTION §1, decision 6). A real scoreboard is black against a
   * bright sky; ours sits black on a light page in daylight and black on a
   * dark page under lights. Nothing here switches.
   */
  board: {
    face:   "#0b0e0b",                 // the board itself
    figure: "#f4f6f3",                 // 17.86:1 on the face — painted white figures
    lime:   "#b9f227",                 // 14.60:1 — the figure that just changed, the target
    dim:    "#8a94a5",                 //  6.34:1 — labels on the board
    rule:   "rgba(255,255,255,0.14)",  // the lines between rows
    place:  "#59626f",                 //  3.1:1 — a ball of the over still to come, an empty ring
  },

  /**
   * THE BALL CHIPS in "this over" — the prototype's colours (§10), a named
   * exception to one-accent-per-screen: a fixed vocabulary, learned once,
   * like a chart's legend. On the board, so they do not switch with the
   * theme; they switch with the colour-vision setting (CHIPS, above). Every
   * chip carries its figure or word, so colour is never the only signal.
   */
  chip: { ...CHIPS.standard },

  /**
   * A pitch strip as the groundsman's report draws it: clay, painted creases
   * and stumps, cracks, a grass cover. A picture of a real surface, the same
   * whatever the page around it — fixed, like the board.
   */
  strip: {
    clay:      "#c8a96a",
    edge:      "#8a7040",
    crack:     "#6b4f20",
    crackDeep: "#5a3e1a",
    grass:     "#4a8c30",
    paint:     "#ffffff",   // creases and stumps
  },

  /**
   * THE NEWS COVERS (ui/NewsCover.jsx): the grounds a generated cover is
   * painted on. Fixed art, like the board and the strip: a cover is a picture,
   * the same in both themes, its figures drawn in `ink` and `accent` on
   * `ground` and `deep`. A school's posts share one ground, picked from its
   * name, so a feed reads by school at a glance; the motif changes per post.
   * Never a photograph, never a figure of a person.
   */
  cover: [
    { ground: "#0f3d2e", deep: "#06211a", accent: "#b9f227", ink: "#f4f6f3" },  // pavilion green
    { ground: "#14295f", deep: "#0a1433", accent: "#7db2fe", ink: "#f4f6f3" },  // cobalt
    { ground: "#5c2a14", deep: "#2e1409", accent: "#f9b233", ink: "#f4f6f3" },  // clay
    { ground: "#5a1426", deep: "#2b0811", accent: "#ff9aa6", ink: "#f4f6f3" },  // maroon
    { ground: "#0f3450", deep: "#061a2b", accent: "#34e58a", ink: "#f4f6f3" },  // deep sea blue
    { ground: "#1b2340", deep: "#0b1022", accent: "#f7b733", ink: "#f4f6f3" },  // navy and gold
    { ground: "#36205a", deep: "#1a0f2e", accent: "#cdb4fb", ink: "#f4f6f3" },  // plum
    { ground: "#22402a", deep: "#0f2214", accent: "#c8a96a", ink: "#f4f6f3" },  // forest and willow
  ],

  /** One 4px rhythm. Anything off it is a decision somebody has to defend. */
  space: { xs:"4px", sm:"8px", md:"12px", lg:"16px", xl:"24px", xxl:"32px", huge:"48px" },

  radius: { xs:"4px", sm:"6px", md:"10px", lg:"14px", xl:"18px", xxl:"24px", pill:"9999px" },

  /**
   * §26 of the refactor strategy, as values. Motion here explains a state
   * change; it is not evidence that the app is modern. The top of the scale is
   * reserved for a match event that genuinely earns an interruption.
   */
  motion: {
    micro:     "140ms",   // a press, a toggle
    control:   "190ms",   // a control settling
    // A board figure turning over when its value changes — the one animation
    // the product is known by (§3.6). Always with `swift`. Reduced motion
    // collapses it to a cut, as it does every animation here.
    flip:      "190ms",
    panel:     "280ms",   // cards, sheets, the Inspector
    nav:       "340ms",   // moving between destinations
    context:   "420ms",   // a larger contextual change
    interrupt: "1100ms",  // wicket, fifty, hundred, result
    ease:      "cubic-bezier(.22,1,.36,1)",
    swift:     "cubic-bezier(.4,0,.2,1)",
    // The home page's arena (6 Nov 2026): a snap that overshoots a little, for
    // a HUD panel, a caption or a tile arriving. Never on a figure: figures flip.
    punch:     "cubic-bezier(.2,1.25,.3,1)",
  },

  type: {
    head: "'Syne',sans-serif",
    body: "'DM Sans',sans-serif",
    mono: "'DM Mono',monospace",
  },

  /**
   * §3.2 — the type roles, as spreadable styles. One scale, in px, on a 4px
   * rhythm. Figures are DM Mono and tabular so a 142 and a 9 take the same
   * width; Syne is for the wordmark and screen titles only.
   *
   * Tokens, not yet applied: the screens move onto these in steps 2–5. The
   * floors (`floor`, below) are what the walks hold every screen to: nothing
   * read under 12px, nothing tapped under 44 × 44, and no control's type under
   * 16px.
   */
  //
  // Each role is plain CSS, ready to spread into a style. The two sizes that
  // change with the screen are in `wide` (below), which a style cannot say
  // inline: the board total is drawn with the `.os-board-total` class for it.
  role: {
    figure: {
      board: { fontFamily:"'DM Mono',monospace", fontSize:"56px", lineHeight:1.0, fontWeight:500, fontVariantNumeric:"tabular-nums" },
      lg:    { fontFamily:"'DM Mono',monospace", fontSize:"32px", lineHeight:1.1, fontWeight:500, fontVariantNumeric:"tabular-nums" },
      md:    { fontFamily:"'DM Mono',monospace", fontSize:"20px", lineHeight:1.2, fontWeight:500, fontVariantNumeric:"tabular-nums" },
      sm:    { fontFamily:"'DM Mono',monospace", fontSize:"14px", lineHeight:1.4, fontWeight:400, fontVariantNumeric:"tabular-nums" },
    },
    title: {
      lg: { fontFamily:"'Syne',sans-serif",    fontSize:"24px", lineHeight:1.2, fontWeight:700 },
      md: { fontFamily:"'DM Sans',sans-serif", fontSize:"18px", lineHeight:1.3, fontWeight:600 },
    },
    body:    { fontFamily:"'DM Sans',sans-serif", fontSize:"15px", lineHeight:1.5, fontWeight:400 },
    label:   { fontFamily:"'DM Sans',sans-serif", fontSize:"12px", lineHeight:1.3, fontWeight:600, letterSpacing:"0.06em", textTransform:"uppercase" },
    // 16 stops iOS zooming into a focused field.
    control: { fontFamily:"'DM Sans',sans-serif", fontSize:"16px", fontWeight:500 },
    // The sizes that change with the screen: the board total is 72 on a
    // tablet (from 768px), body is 14 on a desktop (from 1024px).
    wide: {
      figureBoard: { minWidth: "768px",  fontSize: "72px" },
      body:        { minWidth: "1024px", fontSize: "14px" },
    },
  },

  /**
   * The floors, in px. Each says one thing, and the walks read them from here
   * (tools/a11y-narrow.mjs, smoke-a11y.mjs, smoke-browser-narrow.mjs):
   *   read    nothing read is smaller (§3.2);
   *   target  anything tapped is at least this tall AND this wide (§3.5,
   *           "at least 44 × 44"): a button, a link, a field, a chip, a tab;
   *   control the type inside a field or a button is at least this size, so a
   *           phone does not zoom the page when it is focused (§3.2's "nothing
   *           tapped is below 16px" is this, a type size; role.control above
   *           is drawn at it). It was called `tap`, which read as the 44.
   */
  floor: { read: 12, control: 16, target: 44 },
};

// ══════════════════════════════════════════════════════════════════
//  D — the compatibility surface
// ══════════════════════════════════════════════════════════════════
// Every entry is an alias of something above. Nothing here may invent a value:
// if a screen needs a colour this list cannot express, the answer is a new
// semantic token, not a new hex in the alias table.
//
// Built by a function because the colour entries are re-pointed in place when
// the theme changes: `D` is one object for the life of the page.
const aliases = () => ({
  // ── Surfaces ──
  bg:T.surface.canvas, base:T.surface.canvas,
  surf0:T.surface.base, surf1:T.surface.raised, surf2:T.surface.interactive, surf3:T.surface.overlay,
  glass:T.glass.film,
  border:T.line.subtle, borderMed:T.line.normal,

  // ── Text ──
  textPrimary:T.content.primary, textSecondary:T.content.secondary, textMuted:T.content.tertiary,

  // ── Accents ──
  // The 1.0 names, pointed at their 2.0 equivalents. `indigo` is now the
  // selective cobalt; `emerald` the luminous green; `cyan` the brand cyan.
  indigo:T.brand.blue, sky:T.semantic.info, emerald:T.semantic.positive, amber:T.semantic.warning,
  rose:T.semantic.critical, orange:T.sport.batting, violet:T.brand.violet, cyan:T.brand.cyan,
  teal:T.brand.cyan, lime:T.brand.lime, pink:T.sport.fielding,

  // ── Accents, as TEXT ──
  // The pairing, unchanged in principle and re-pointed in value. `indigo` for
  // fills and borders, `indigoText` for anything read.
  indigoText:T.brand.blueText,
  violetText:T.brand.violetText,
  roseText:T.semantic.criticalText,

  // ── Gradients ──
  grad:T.light.action, gradMain:T.light.action, gradGold:T.light.gold, gradLive:T.light.live,
  actInk:T.light.actionInk, actEdge:T.light.actionEdge, chosen:T.light.chosen, chosenEdge:T.light.chosenEdge,

  // ── Radius ──
  sm:T.radius.sm, md:T.radius.md, lg:T.radius.lg, xl:T.radius.xl, xxl:T.radius.xxl, pill:T.radius.pill,

  // ── Type ──
  mono:T.type.mono, head:T.type.head, body:T.type.body,
});
const D = aliases();

// ── UTILITY HELPERS ────────────────────────────────────
const px = (n) => `${n}px`;

const HEX6 = /^#[0-9a-fA-F]{6}$/;
const channel = (h, i) => {
  const x = parseInt(h.slice(i, i + 2), 16) / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};
/** WCAG relative luminance of a #rrggbb colour. */
const luminance = (h) => 0.2126 * channel(h, 1) + 0.7152 * channel(h, 3) + 0.0722 * channel(h, 5);
/** WCAG contrast ratio between two #rrggbb colours. */
const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const mix = (a, b, t) => "#" + [1, 3, 5].map((i) =>
  Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t)
    .toString(16).padStart(2, "0")).join("");

// A data colour that is not a token (a team's kit, a sponsor's board) made
// legible as text, per theme. Cached: textOn() is called in render.
const legibleCache = new Map();
const legible = (hex) => {
  const key = `${current}:${hex.toLowerCase()}`;
  let out = legibleCache.get(key);
  if (out) return out;
  out = hex;
  const floor = () => Math.min(...Object.values(T.surface).map((s) => contrast(out, s)));
  // Walk it towards the primary ink until it clears on every surface. Hue
  // survives most of the way: a navy kit reads as navy-grey under lights, a
  // gold one as bronze in daylight, rather than both becoming white or black.
  for (let t = 0.1; floor() < 4.5 && t <= 1; t += 0.1) out = mix(hex, T.content.primary, t);
  legibleCache.set(key, out);
  return out;
};

/**
 * The readable half of an accent.
 *
 * Some values fail AA as body text on our surfaces — the cobalt and the
 * critical red under lights; the cobalt and the lime in daylight. They are
 * fine as fills, borders and large display type; the failure is specific to
 * running text.
 *
 * Pass any accent through this at the point it becomes TEXT. Anything with a
 * declared readable pair gets it; any other token is already readable and
 * comes back unchanged; and a colour that arrives as DATA — a role, a team's
 * kit — is walked towards the ink until it reads on every surface of the
 * current theme. So it is safe to apply everywhere rather than remembering
 * which are the problem.
 */
const textOn = (accent) => {
  const pair = {
    [T.brand.blue]:        T.brand.blueText,
    [T.semantic.critical]: T.semantic.criticalText,
    [T.semantic.warning]:  T.semantic.warningText,
    [T.sport.fielding]:    T.sport.fieldingText,
    [T.brand.violet]:      T.brand.violetText,
    [T.brand.lime]:        T.brand.accentText,
  }[accent];
  if (pair) return pair;
  return typeof accent === "string" && HEX6.test(accent) ? legible(accent) : accent;
};

/**
 * The ink for type set ON a fill — a count badge, a ball in the over, a key.
 *
 * Whichever of the theme's two inks (the page colour and the primary text
 * colour) reads better against that fill. Under lights the bright accents take
 * the near-black page colour; in daylight the deep ones take the whitewash;
 * lime takes near-black in both. Computed rather than hand-picked, because a
 * hand-picked `#fff` is right in one theme and wrong in the other.
 */
const inkOn = (fill) => {
  if (typeof fill !== "string" || !HEX6.test(fill)) return T.content.primary;
  const [a, b] = [T.surface.canvas, T.content.primary];
  return contrast(a, fill) >= contrast(b, fill) ? a : b;
};

const clr = (hex, a) => hex + Math.round(a*255).toString(16).padStart(2,"0");

// ══════════════════════════════════════════════════════════════════
//  The theme, applied
// ══════════════════════════════════════════════════════════════════
let current = "floodlit";
let currentVision = "standard";
let revision = 0;

/** The theme in force: "daylight" or "floodlit". */
const themeName = () => current;
/** The colour-vision palette in force: "standard", "redgreen" or "blueyellow". */
const visionName = () => currentVision;
/** Bumped on every switch; themed() and anything else caching a derived value keys on it. */
const themeRevision = () => revision;

/**
 * A module-level table that must follow the theme.
 *
 * `const TONE = themed(() => ({ ok: D.emerald, late: D.amber }))` reads like
 * the literal it replaces and is rebuilt the first time it is read after a
 * switch. For tables of COLOURS (read as `TONE[k]`), not for style objects
 * handed to React as `style={X}`: React skips a style prop that is the same
 * object as last render, and a proxy is always the same object. Style objects
 * are functions or live in the render.
 *
 * Nothing is built until the first read, so the table may name things
 * declared after it. A table that is an ARRAY says so — `themed(build, [])` —
 * so that Array.isArray() and the array methods see an array.
 */
function themed(build, shape = {}) {
  let at = -1, value;
  const now = () => (at === revision ? value : (at = revision, value = build()));
  return new Proxy(shape, {
    get: (_, k) => { const v = now(); const x = v[k]; return typeof x === "function" ? x.bind(v) : x; },
    has: (_, k) => k in now(),
    ownKeys: () => Reflect.ownKeys(now()),
    getOwnPropertyDescriptor: (_, k) => {
      const d = Reflect.getOwnPropertyDescriptor(now(), k);
      return d && { ...d, configurable: k !== "length" };
    },
  });
}

/**
 * Switch every token to a theme's values, and a colour-vision palette's, in
 * place.
 *
 * `T`'s themed groups, `T.chip` and `D`'s aliases are rewritten on the same
 * objects, so every module that imported them sees the new values on its next
 * read, and GLOBAL_CSS (a live binding) is rebuilt. The caller re-renders —
 * design/theme.js does that for the app.
 *
 * `vision` is the third input (§3.9): the palette laid over the theme. Left
 * out, the one in force stays, so a theme switch never resets it.
 */
function applyTheme(name, vision = currentVision) {
  const set = THEMES[name] ? name : "floodlit";
  const v = VISION[vision] ? vision : "standard";
  const over = VISION[v][set] ?? {};
  for (const g of THEMED_GROUPS) Object.assign(T[g], THEMES[set][g], over[g]);
  Object.assign(T.chip, CHIPS[v]);
  Object.assign(D, aliases());
  current = set;
  currentVision = v;
  revision++;
  GLOBAL_CSS = buildGlobalCss();
  return set;
}

// Before the first read: whatever the boot script in index.html decided, so a
// module that evaluates now, and the first paint, are in the same theme.
// (No document under Node: the tests start under lights and switch.)
const booted = typeof document !== "undefined" ? document.documentElement?.dataset?.theme : undefined;

// A `let`, not a `const`: applyTheme() reassigns it, and an ES module export
// is a live binding, so App.jsx's `<style>{GLOBAL_CSS}</style>` reads the
// current theme's sheet on its next render.
let GLOBAL_CSS = "";
function buildGlobalCss() { return `
@import url('https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=Syne:wght@600;700;800&family=DM+Sans:wght@300;400;500;600&display=swap');
*{box-sizing:border-box;margin:0;padding:0}
:root{color-scheme:${current === "daylight" ? "light" : "dark"}}
html{background:${T.surface.canvas}}
body{background:${T.surface.canvas};color:${T.content.primary};font-family:${T.type.body}}
::-webkit-scrollbar{width:3px;height:3px}
::-webkit-scrollbar-track{background:transparent}
::-webkit-scrollbar-thumb{background:${T.surface.overlay};border-radius:2px}
.os-page{animation:fadeUp .25s ease}
@keyframes fadeUp{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
/* The newsfeed (views/NewsView.jsx, home/sections/News.jsx): a lead story,
   then a grid that fills the width; each card rises in once. Reduced motion:
   no movement at all (below). */
@keyframes newsIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
.os-news-in{animation:newsIn .28s cubic-bezier(.22,1,.36,1) backwards}
.os-news-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,280px),1fr));gap:16px}
.os-news-lead{display:grid;grid-template-columns:minmax(0,1fr)}
@media (min-width:900px){.os-news-lead{grid-template-columns:minmax(0,1.35fr) minmax(0,1fr)}}
/* A knockout's bracket (views/bracket.jsx, SCRBRD-060): one round after
   another on a phone, the rounds as columns on a wide screen, never wider
   than the page. Nothing in it moves. */
.os-bracket{display:grid;grid-template-columns:minmax(0,1fr);gap:16px}
@media (min-width:1000px){.os-bracket{grid-template-columns:repeat(var(--rounds,1),minmax(0,1fr))}}
.os-news-card{cursor:pointer;transition:transform .19s cubic-bezier(.4,0,.2,1),border-color .19s cubic-bezier(.4,0,.2,1)}
.os-news-cover svg{transition:transform .42s cubic-bezier(.22,1,.36,1)}
@media (hover:hover){.os-news-card:hover{transform:translateY(-2px)}.os-news-card:hover .os-news-cover svg{transform:scale(1.03)}}
.os-news-chips{display:flex;gap:8px;overflow-x:auto;padding:2px 2px 6px;scrollbar-width:none}
.os-news-chips::-webkit-scrollbar{display:none}
/* Name what moves (never "all"), and a disabled button never presses. Hover
   lives behind (hover: hover): on a phone :hover latches after a tap and
   reads as "selected". */
.pressBtn{transition:transform 150ms ease-out;transform-origin:center}
/* A skeleton (ui/primitives.jsx Skeleton): still by default; it shimmers only
   when the person has not asked for reduced motion. */
@media (prefers-reduced-motion: no-preference){
  .os-skel{background-image:linear-gradient(90deg,transparent,rgba(127,127,127,.18),transparent)!important;background-size:200% 100%;animation:os-skel 1.4s ease-in-out infinite}
  @keyframes os-skel{from{background-position:200% 0}to{background-position:-200% 0}}
}
.pressBtn:not(:disabled):active{transform:scale(0.96)}
/* A ball arriving in its place in the over (ui/board.jsx Over): once, as it is bowled. */
@keyframes osBallIn{from{transform:scale(.3);opacity:0}}
.os-ball-in{animation:osBallIn .28s cubic-bezier(.23,1.4,.32,1)}
.card-hover{transition:transform .2s ease,box-shadow .2s ease}
@media (hover: hover){.card-hover:hover{transform:translateY(-1px);box-shadow:${T.elevation.lg}!important}}
/* A card that opens something (ui/primitives.jsx Card with onClick): a native
   button across the whole card, under its content. The content lets a tap fall
   through to it, except on the card's own controls. Its focus ring is drawn
   inside the card, which clips anything outside its edge. */
.os-card-action{position:absolute;inset:0;width:100%;height:100%;margin:0;padding:0;border:0;border-radius:inherit;background:transparent;cursor:pointer;z-index:0;font:inherit;color:inherit}
.os-card-action:focus-visible{outline-offset:-4px;border-radius:inherit;box-shadow:inset 0 0 0 6px ${T.focus.halo}}
.os-card-content{position:relative;z-index:1;pointer-events:none}
.os-card-content :is(a,button,input,select,textarea,summary,label,[role=button],[role=link],[role=tab],[tabindex]){pointer-events:auto}
.pulse{animation:pulse 2s ease infinite}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.5}}
.spin{animation:spin 1s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.live-dot{width:6px;height:6px;border-radius:50%;background:${T.brand.green};animation:livePulse 1.2s ease infinite}
@keyframes livePulse{0%,100%{box-shadow:0 0 0 0 ${T.brand.green}66}50%{box-shadow:0 0 0 6px transparent}}
.skill-bar{transition:width .28s cubic-bezier(.34,1.56,.64,1)}
/* A history strip's hairline draws in 200ms; under reduced motion it is simply there (GA-I26a §4.4). */
@keyframes hairDraw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
.os-hair{stroke-dasharray:1;animation:hairDraw .2s ease-out both}

/* ── Design System 2.0 ──────────────────────────────────────────

   §22 — gradients behave like light. ONE wash per page region, fixed behind
   the content, with the bento surfaces above it flat. The alternative, which
   this replaces, is a gradient per card: forty small light sources, no
   hierarchy, and body text sitting on a colour ramp. */
.os-ambient{position:relative}
.os-ambient::before{content:'';position:fixed;inset:0;z-index:0;pointer-events:none;
  background:${T.light.ambient}}
.os-ambient>*{position:relative;z-index:1}

/* §21 — glass floats, and only where something is ABOVE the content. Never on
   a table, a scorecard, a form or the scorer's action grid. */
.os-glass{background:${T.glass.film};
  backdrop-filter:${T.glass.blur};-webkit-backdrop-filter:${T.glass.blur};
  border:1px solid ${T.glass.edge}}

/* Material 3 state layers, as one mechanism rather than per-component hover
   colours. The layer is the CONTENT colour at low alpha, so it works on any
   surface without knowing which one it is on. */
.os-state{position:relative;isolation:isolate}
.os-state::after{content:'';position:absolute;inset:0;border-radius:inherit;pointer-events:none;
  background:${T.content.primary};opacity:0;transition:opacity ${T.motion.micro} ${T.motion.swift}}
@media (hover: hover){.os-state:not(:disabled):hover::after{opacity:.05}}
.os-state:not(:disabled):active::after{opacity:.09}
.os-state[aria-selected="true"]::after,.os-state[data-selected="true"]::after{opacity:.08}
/* A chip, segment or tab that takes the lime when chosen (T.light.chosen): the wash fades in, and the ink layer
   above is left off it, so the lime is not greyed. */
.os-pick{transition:transform 150ms ease-out,background-color ${T.motion.micro} ${T.motion.ease},border-color ${T.motion.micro} ${T.motion.ease}}
.os-state.os-pick[aria-selected="true"]::after,.os-state.os-pick[data-selected="true"]::after{opacity:0}
/* A control that cannot be used now says so: dimmed, the not-allowed cursor,
   and no hover or press layer (a press that does nothing must not look taken). */
.os-state:disabled{opacity:.5;cursor:not-allowed}

/* A section whose body drew nothing draws no heading either (Squad's Lifts,
   redesign slice 20): a heading over nothing would promise a block that is
   not there. Important, as a section sets its own display inline. */
.os-sec:has(> .os-sec-body:empty){display:none!important}
/* Squad (redesign slice 20): one column on a phone, the boys then Lifts and
   Colours; from 1024px the boys keep the wide column and the side's other
   business sits beside them. DOM order stays the reading order. */
.os-squad{display:grid;grid-template-columns:minmax(0,1fr);gap:${T.space.xl};align-items:start}
@media (min-width:1024px){.os-squad{grid-template-columns:minmax(0,1fr) minmax(280px,380px)}}
/* The Matches inspector's labelled lines (Stitch slice 25), on the match's Match details tab. */
.os-inspector-lines{display:grid;grid-template-columns:repeat(auto-fill,minmax(8.5em,1fr));gap:${T.space.sm} ${T.space.md};margin:0}

/* Bento: size communicates importance (§4). The span classes are the only
   sanctioned way to make a tile bigger, so "this matters more" stays a
   statement in the markup rather than a one-off grid-column in a style prop. */
.os-bento{display:grid;grid-template-columns:repeat(12,1fr);gap:${T.space.md};align-items:start}
.bento-a{grid-column:span 12}
.bento-b{grid-column:span 6}
.bento-c{grid-column:span 4}
.bento-d{grid-column:span 3}
@media(max-width:1180px){.bento-c{grid-column:span 6}.bento-d{grid-column:span 4}}
@media(max-width:880px){.os-bento{gap:${T.space.sm}}.bento-b,.bento-c,.bento-d{grid-column:span 12}}
@media(min-width:1200px){.os-two{--tile:120px;display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:${T.space.md};align-items:start}.os-two>*{grid-column:auto}.os-two .bento-b{grid-column:span 12}.os-two .bento-c{grid-column:span 6}}

/* An event worth interrupting for (§13). Deliberately the only animation in
   the system over half a second. */
@keyframes interruptIn{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:none}}
.os-interrupt{animation:interruptIn ${T.motion.panel} ${T.motion.ease}}

/* §3.6 — a board figure turning over when its value changes: a vertical
   half-turn, like the logo. The board is always black, so none of this
   switches with the theme. Reduced motion (below) makes it a cut. */
@keyframes boardFlip{from{transform:perspective(240px) rotateX(-90deg);opacity:.2}to{transform:none;opacity:1}}
.os-board-total{font-size:${T.role.figure.board.fontSize}}
@media(min-width:${T.role.wide.figureBoard.minWidth}){.os-board-total{font-size:${T.role.wide.figureBoard.fontSize}}}
.os-board-flip{display:inline-block;transform-origin:50% 50%;backface-visibility:hidden;
  animation:boardFlip ${T.motion.flip} ${T.motion.swift} both}
/* §10 — the board's Tier 2 line: the next one slides up into place. Spectator
   screens only; reduced motion (below) makes it a cut. */
@keyframes insightIn{from{transform:translateY(8px);opacity:0}to{transform:none;opacity:1}}
.os-insight-in{animation:insightIn ${T.motion.panel} ${T.motion.ease} both}

/* ── Keyboard focus ─────────────────────────────────────────────
   There were 164 buttons in this app and not one visible focus state,
   because every one of them sets its own inline styles and none set an
   outline. Tab through it and nothing moved.

   That is not only an accessibility failure. A scorer working one-handed on
   a phone in the rain, an administrator who lives on the keyboard, anyone
   using switch access or voice control — all of them navigate by focus, and
   an invisible focus ring means the app cannot be operated without a mouse
   at all.

   :focus-visible rather than :focus, so a mouse click does not leave a ring
   behind; the browser decides when the interaction was keyboard-driven. The
   offset keeps the ring clear of the element's own border, and the halo
   underneath it guarantees contrast against any surface, where the accent
   alone would be too close in value. */
:focus-visible{
  outline:2px solid ${T.focus.ring};
  outline-offset:2px;
  border-radius:${T.radius.sm};
  box-shadow:0 0 0 4px ${T.focus.halo};
}
/* A placeholder is text and reads at 4.5:1: the browser's own grey is 3.7:1 on a field in daylight, and a dim white
   on one under lights. Full strength, because Firefox draws it at half (I32). */
::placeholder{color:${T.content.tertiary};opacity:1}
/* Never remove the ring without replacing it. */
:focus:not(:focus-visible){outline:none}

/* Skip link — the first thing a keyboard reaches, invisible until focused.
   Without it, reaching the scoring pad means tabbing through the whole of
   the navigation on every page. */
.skip-link{position:absolute;left:-9999px;top:0;z-index:10000;
  display:flex;align-items:center;min-height:44px;
  padding:10px 16px;border-radius:0 0 ${T.radius.md} 0;background:${T.focus.ring};color:${inkOn(T.focus.ring)};
  font-family:${T.type.head};font-size:12px;font-weight:700;text-decoration:none}
.skip-link:focus{left:0}

/* Visually hidden, but read aloud. For labels and live regions that would
   otherwise have to be either invisible to a screen reader or visible to
   everyone. */
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;
  overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}

/* ── Reduced motion ─────────────────────────────────────────────
   This app animates a great deal: cards fade up on every page, the dynamic
   bar rotates every seven seconds, milestone overlays sweep in over the
   scoring pad, and the live dot pulses continuously. For someone with a
   vestibular disorder that is not decoration, it is nausea — and the
   scoring pad is the screen they cannot look away from.

   The !important flags are load-bearing: animations here are set inline and in
   component classes, and a preference the user has expressed at the OS
   level must win over both. Durations go to 1ms rather than 0 so that
   animationend / transitionend handlers still fire; several components
   sequence state off those events, and killing them outright would leave
   overlays stranded on screen. */
@media (prefers-reduced-motion: reduce){
  *,*::before,*::after{
    animation-duration:1ms!important;
    animation-iteration-count:1!important;
    transition-duration:1ms!important;
    scroll-behavior:auto!important;
  }
  .pressBtn:not(:disabled):active{transform:none}
  .card-hover:hover{transform:none}
  .os-insight-in{animation:none!important}
  .mc-moment,.mc-moment-big{animation:none!important}
  .os-panel-in{animation:none!important}
  .os-tick{transition:none!important}
  .os-dock-mark{transition:none!important}
  .os-hair{animation:none!important}
  .os-ball-in{animation:none!important}
  .os-news-in{animation:none!important}
  .os-news-card:hover,.os-news-card:hover .os-news-cover svg{transform:none!important}
}
/* The same block, by the ground display's own setting (SCRBRD-133 §4.3): a
   TV's browser has no system setting anybody can reach, so the setup's
   "Reduce motion" sets data-reduce-motion on the root and every animation
   here is a cut. */
:root[data-reduce-motion] *,:root[data-reduce-motion] *::before,:root[data-reduce-motion] *::after{
  animation-duration:1ms!important;animation-iteration-count:1!important;transition-duration:1ms!important}
:root[data-reduce-motion] .os-board-flip,:root[data-reduce-motion] .os-insight-in,:root[data-reduce-motion] .mc-moment,
:root[data-reduce-motion] .mc-moment-big,:root[data-reduce-motion] .os-panel-in{animation:none!important}
:root[data-reduce-motion] .os-tick{transition:none!important}
:root[data-reduce-motion] .os-hair,:root[data-reduce-motion] .os-ball-in{animation:none!important}
:root[data-reduce-motion] .os-dock-mark{transition:none!important}

/* ── ScrbrdOS responsive layer — mobile first ── */
html{-webkit-text-size-adjust:100%}
button{touch-action:manipulation}
.os-main{padding:24px}
@keyframes sheetUp{from{transform:translateY(28px);opacity:.4}to{transform:none;opacity:1}}
/* The dock (slice 31; STITCH_FULL_MAP §3.2; shell/Dock.jsx): the phone's homes in one floating bar, 56px tall, clear
   of the screen's edges and above the home indicator (the safe-area inset). Each slot an icon over a 12px word, 44px
   at the least each way (the icon's 40px and the slot's 2px either side); the slots share the width equally, and a
   long word ("Competitions" at 320) takes what it needs from the others rather than being cut. The lit one is marked
   by a bar, a washed and edged ground and a heavier word, not by colour alone. */
.os-dock{position:fixed;left:8px;right:8px;bottom:calc(8px + env(safe-area-inset-bottom));z-index:400;display:none;
  max-width:560px;margin:0 auto;height:56px;box-sizing:border-box;padding:4px;gap:2px;align-items:stretch;
  background:${T.glass.film};backdrop-filter:${T.glass.blur};-webkit-backdrop-filter:${T.glass.blur};
  border:1px solid ${T.line.strong};border-radius:${T.radius.xl};box-shadow:${T.elevation.lg}}
.os-dock-slot{flex:1 1 0;min-width:max-content;min-height:44px;position:relative;display:flex;flex-direction:column;
  align-items:center;justify-content:center;gap:2px;padding:4px 2px 3px;border:1px solid transparent;border-radius:${T.radius.lg};
  background:transparent;color:${T.content.secondary};cursor:pointer;-webkit-tap-highlight-color:transparent;
  transition:background-color ${T.motion.micro} ${T.motion.ease},border-color ${T.motion.micro} ${T.motion.ease}}
.os-dock-slot[aria-current="page"]{background:${T.light.chosen};border-color:${T.light.chosenEdge};color:${T.content.primary}}
/* One bar for the whole dock, set over the lit slot (shell/Dock.jsx). The lime's readable half: lime itself under
   lights, pitch green by day, where lime on the pale bar is under 3:1. */
.os-dock-mark{position:absolute;top:0;left:0;width:20px;height:3px;margin:3px 0 0 -10px;pointer-events:none;
  border-radius:${T.radius.pill};background:${T.brand.accentText}}
.os-dock-mark[data-slides]{transition:transform ${T.motion.control} ${T.motion.ease}}
.os-dock-icon{display:flex;justify-content:center;min-width:40px;font-size:18px;line-height:1}
.os-dock-word{font-family:${T.type.body};font-size:12px;font-weight:500;line-height:1.15;white-space:nowrap;letter-spacing:0}
.os-dock-slot[aria-current="page"] .os-dock-word{font-weight:600}
.os-exit-scorer{position:fixed;top:calc(10px + env(safe-area-inset-top));left:10px;z-index:9999;
  display:flex;align-items:center;gap:6px;min-height:44px;padding:8px 16px;border-radius:999px;cursor:pointer;
  background:${T.glass.film};backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);
  border:1px solid ${T.glass.edge};color:${T.content.primary};font-family:${T.type.body};font-size:14px;
  font-weight:600;box-shadow:${T.elevation.lg}}
@media(max-width:359px){.os-exit-scorer .os-exit-glyph{display:none}}
@media(max-width:1180px) and (min-width:881px){
  .os-shell{--g-4:repeat(2,1fr);--g-5:repeat(3,1fr)}
}
@media(max-width:880px){
  .os-shell{--g-side-r:minmax(0,1fr);--g-side-l:minmax(0,1fr);--g-list:322px;--g-4:repeat(2,1fr);--g-5:repeat(2,1fr);
    --g-league:1.7fr repeat(6,minmax(28px,1fr))}
  .os-main{padding:14px 12px calc(14px + env(safe-area-inset-bottom))!important}
  /* The page is padded by the dock's height, its 8px off the edge and room to spare, so it never hides content. */
  .os-shell[data-dock] .os-main{padding-bottom:calc(88px + env(safe-area-inset-bottom))!important}
  .os-dock{display:flex}
  .os-modal{align-items:flex-end!important;padding:0!important}
  .os-modal-card{max-width:100%!important;max-height:92vh!important;
    border-radius:18px 18px 0 0!important;animation:sheetUp ${T.motion.panel} ${T.motion.ease}}
  .os-shell table{display:block;overflow-x:auto;-webkit-overflow-scrolling:touch}
}
@media(max-width:640px){
  .os-shell{--g-2:1fr;--g-3:1fr}
  /* The header on a phone (DESIGN_DIRECTION §2.1): the mark, the search, the bell and the Menu, closer up. */
  .os-hdr{gap:6px!important;padding:0 8px!important}
}
.os-hdr-mark-glyph{display:none}
/* A home's sections on one row that scrolls sideways (HomeBar.jsx): no bar under it, which a phone draws thick and grey
   across the pills. */
.os-strip{scrollbar-width:none}
.os-strip::-webkit-scrollbar{display:none}
/* A phone at 200% zoom is under 200px wide: the header takes its small mark, and the bar at the foot wraps into a second
   row rather than run off the screen; the page leaves room under the taller bottom bar (I32). */
@media(max-width:300px){
  .os-hdr{gap:0!important;padding:0 4px!important}
  .os-hdr-mark-word{display:none}
  .os-hdr-mark-glyph{display:flex}
  .os-dock{flex-wrap:wrap;height:auto;left:4px;right:4px}
  .os-shell[data-dock] .os-main{padding-bottom:calc(172px + env(safe-area-inset-bottom))!important}
  /* A scorecard's six columns do not fit 188px: the table scrolls inside its own box instead of the names going to nothing. */
  .mc-table{overflow-x:auto!important}
  .mc-table>*{min-width:340px}
  .os-board-total,.os-board-card-total{font-size:36px!important}
  /* The wheel is under 140px across: the positions around its rim would sit on one another, and the field still says them in a sentence. */
  [data-testid="field-labels"] [data-rim]{display:none}
}
/* §10 item 6 — a side's full name where there is room, its short code
   (school.code, "HIL 1XI") where there is not. Both are in the page; one
   shows. display:none, so a screen reader reads only the one on screen. */
.mc-short{display:none}
/* CRI-1.6: a scorecard's header row, which a phone holds at the top of the screen as the rows pass under it
   (scorecard.jsx useHeadOnScreen), sits above them. */
.mc-head{position:relative;z-index:1}
/* The spectator board's moments (step 3c): a four, a six, a wicket is a short
   beat; a milestone the bigger, the interrupt. Reduced motion makes both a cut
   (the reduced-motion rule below). Never on the pad. */
@keyframes mcBeat{from{transform:scale(.9);opacity:0}to{transform:none;opacity:1}}
.mc-moment{animation:mcBeat ${T.motion.control} ${T.motion.swift} both}
.mc-moment-big{animation:interruptIn ${T.motion.interrupt} ${T.motion.ease} both}
@media(max-width:640px){.mc-full{display:none}.mc-short{display:inline}}

/* ── Print (SCRBRD-082) ──────────────────────────────────────────
   Nothing else in the product ships a print stylesheet, so this is one
   utility rather than a print theme for every screen: whichever element on
   the page carries \`.os-print-area\` is the only thing a print of that page
   shows, wherever it sits in the tree — a report opened as a modal over the
   shell is still nested under the sidebar and the topbar, so hiding those two
   by name would miss the next thing that opens the same way. The standard
   "print just this element" rule instead: hide everything, then reveal one
   subtree and pull it out of the page's normal flow so it prints from the
   top of the sheet rather than wherever the modal happened to be centred.
   Paper is white and ink is black in either theme: fixed, not tokens. */
@media print{
  body *{visibility:hidden}
  .os-print-area,.os-print-area *{visibility:visible}
  .os-print-area{position:absolute;left:0;top:0;width:100%;margin:0;padding:0;background:#fff;color:#000;box-shadow:none}
  .os-print-hide{display:none!important}
}
`; }

applyTheme(booted === "daylight" ? "daylight" : "floodlit");

// One line: tools/check-imports.mjs reads a module's exports from it.
export { D, T, GLOBAL_CSS, FLOODLIT, DAYLIGHT, THEMES, CHIPS, VISION, VISION_NAMES, applyTheme, themeName, visionName, themeRevision, themed, clr, contrast, inkOn, luminance, px, textOn };
