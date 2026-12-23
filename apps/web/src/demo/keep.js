/**
 * Everything the demo needs, kept on the phone by its first opening, so the
 * next one needs no signal (public/sw.js keepDemo). The page says which files
 * it was made of, because their names change at every release: what it has
 * loaded, and what the page itself links to.
 *
 * The demonstration's two first screens are fetched too, after the pad is
 * on the screen: the short page leads to them, and it may be tapped with no
 * signal.
 */
const loadViews = () => Promise.allSettled([
  import("../views/DashboardView.jsx"), import("../views/MatchCentreView.jsx"),
]);

export async function keepForNoSignal() {
  if (!("serviceWorker" in navigator)) return;
  await loadViews();
  // Every weight, not only those drawn so far: the wicket sheet's is not on the board.
  const latin = [...document.fonts].filter((f) => /U\+0+-0*FF\b/i.test(f.unicodeRange));
  await Promise.allSettled(latin.map((f) => f.load()));
  const urls = [...new Set([
    ...performance.getEntriesByType("resource").map((e) => e.name),
    ...[...document.querySelectorAll("script[src]")].map((e) => /** @type {HTMLScriptElement} */ (e).src),
    ...[...document.querySelectorAll('link[rel="modulepreload"], link[rel="stylesheet"]')].map((e) => /** @type {HTMLLinkElement} */ (e).href),
  ])];
  const reg = await navigator.serviceWorker.ready;
  const ask = () => {
    const back = new MessageChannel();
    back.port1.onmessage = (e) => { if (e.data?.ok) document.documentElement.dataset.demoKept = "yes"; };
    (navigator.serviceWorker.controller ?? reg.active)?.postMessage({ type: "demo-keep", urls }, [back.port2]);
  };
  ask();
  // The worker of the release before this one does not know the question; the new one takes over and is asked.
  navigator.serviceWorker.addEventListener("controllerchange", ask);
}
