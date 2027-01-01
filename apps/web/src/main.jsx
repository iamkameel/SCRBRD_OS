import { StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import SCRBRD_OS from "./App.jsx";
import { lazyAgain } from "./lib/lazyAgain.jsx";
// Analytics starts only on a device that said yes — see lib/firebase.js for
// what it does and does not collect; the switch is in the home page's footer.
import { startAnalyticsIfConsented } from "./lib/firebase.js";

// /app/demo (demo/index.jsx): the scorer's pad on a match already under way,
// for anyone, signed out and keeping nothing. The shell is not drawn there, so
// a scorer signed in on this phone is left as he was; and nothing is counted.
const demo = /^\/app\/demo(\/|$)/.test(window.location.pathname);
if (!demo) startAnalyticsIfConsented();

// Register the offline shell. Without it a reload with no signal cannot even
// fetch the page, so a scorer who reloads mid-over loses access to a match
// that is still safely on their device. Failure to register is not fatal —
// the app simply requires a connection to start.
if ("serviceWorker" in navigator) {
  // It keeps only what it fetched while in charge, and a first visit's own files came before it: they are asked for once
  // more (the browser has them), or a scorer who reloads with no signal on the day he first opened it finds a blank page.
  if (!demo && !navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener("controllerchange", () => {
    for (const { name } of performance.getEntriesByType("resource")) if (name.startsWith(`${window.location.origin}/assets/`)) fetch(name).catch(() => {});
  }, { once: true });
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}

const root = createRoot(document.getElementById("root"));
if (demo) {
  import("./demo/index.jsx").then((m) => m.openDemo(root))
    .catch(() => root.render(<p style={{ padding: "24px", font: "16px sans-serif", color: "gray" }}>The demo needs a signal the first time it opens on a phone.</p>));
} else {
  // /phone#<code>: a boy's phone, from his parent's code (db/264). A page of its own, in place of the app.
  const PhoneStart = window.location.pathname === "/phone" && lazyAgain(() => import("./auth/PhoneStart.jsx"));
  root.render(
    <StrictMode>
      {PhoneStart ? <Suspense fallback={null}><PhoneStart /></Suspense> : <SCRBRD_OS />}
    </StrictMode>,
  );
}
