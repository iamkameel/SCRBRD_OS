/**
 * The home page's sections, in page order (SCRBRD-142 §6.1, phone first).
 * The entry (src/home/main.jsx) composes them; every one is pure, takes props
 * and fetches nothing. Prop shapes are in each file's header.
 *
 *   Header                          logo, the over, Live (while one is), Log in,
 *                                   Sign up
 *   Hero                            the film of one delivery: the sentence and
 *                                   the call to action, then five shots
 *   Schools                         Bring SCRBRD to your school: straight after
 *                                   the film
 *   LiveStrip show="live"           Live now: only when a listed fixture is live
 *   LiveStrip show="today"          Today: the rest, or "No matches listed today"
 *   Tiles                           what SCRBRD does
 *   News                            the five latest public posts
 *   Families                        the promise, and the way to /privacy
 *   Closing                         one more Sign up, at the end
 *   Footer                          Privacy, and the analytics toggle
 *   SignUpBar                       Sign up at the foot of a phone, once the
 *                                   hero's has scrolled away
 *
 * LiveStrip and News render nothing until given data and when the read
 * answers 404 (pass null). Privacy is the /privacy page, whole.
 */
import { Header } from "./Header.jsx";
import { LiveStrip } from "./LiveStrip.jsx";
import { Hero } from "./Hero.jsx";
import { Tiles } from "./Tiles.jsx";
import { News } from "./News.jsx";
import { Families } from "./Families.jsx";
import { Schools } from "./Schools.jsx";
import { Closing, SignUpBar } from "./SignUp.jsx";
import { Footer, AnalyticsToggle, ANALYTICS_PREF, setAnalyticsPref } from "./Footer.jsx";
import { Privacy } from "./Privacy.jsx";
import { Seam } from "./shared.jsx";

export { Header, LiveStrip, Hero, Tiles, News, Families, Schools, Closing, SignUpBar, Footer, AnalyticsToggle, ANALYTICS_PREF, setAnalyticsPref, Privacy, Seam };
