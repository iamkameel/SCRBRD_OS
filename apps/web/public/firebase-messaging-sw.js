/**
 * SCRBRD — the service worker that shows a push (docs/design/NOTIFICATIONS.md
 * D14, D16, D19).
 *
 * WHAT IT SHOWS IS WRITTEN HERE, NOT SENT. A lock screen renders without
 * anybody signing in, so the title is SCRBRD and the line is one of the two
 * fixed ones below, whatever else a message carries: no other field of it is
 * ever drawn, kept or logged. It fetches nothing (it has no session to fetch
 * as) and stores nothing. A message it cannot read is the first line, because
 * a browser that is sent a push and shown nothing takes the permission away.
 *
 * NO FIREBASE CODE RUNS HERE, and the server sends no `notification` block
 * (push-api.mjs buildPayload). Firebase's own worker shows such a block by
 * itself, in the words it was sent and with no tag, and the app's handler shows
 * it again: twice for each notice, and a recall could not find the first. An FCM web push is an ordinary push event whose text is the
 * message as JSON, which is all this needs. The page still gets its token from
 * Firebase (src/lib/push.js).
 *
 * IT IS NOT THE APP'S WORKER. sw.js holds the offline pad, at the scope "/".
 * This one is registered at a scope of its own (PUSH_SCOPE, src/lib/pushLeave.js),
 * under which there is no page: it controls nothing, has no fetch handler and
 * opens no cache, so neither can answer for the other.
 */
const PLAIN = "You have a new notice.";
const URGENT = "You have a notice that needs you now.";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** How long an open app has to say it has the notice, before it is shown here instead. */
const ANSWER_MS = 700;
/** Safari, and every browser on an iPhone. The others name Chrome or Firefox as well, or instead. */
const WEBKIT = /AppleWebKit/.test(self.navigator?.userAgent ?? "") && !/Chrom(e|ium)\//.test(self.navigator?.userAgent ?? "");

self.addEventListener("install", () => { self.skipWaiting(); });
self.addEventListener("activate", (event) => { event.waitUntil(self.clients.claim()); });

/** The three things a message may say: which notice, urgent or not, and taken back or not. */
function read(event) {
  let m = null;
  try { m = event.data ? event.data.json() : null; } catch { /* not JSON: the plain line */ }
  const id = m?.data?.notificationId;
  return {
    id: typeof id === "string" && UUID.test(id) ? id.toLowerCase() : null,
    recall: m?.data?.recall === "1",
    urgent: m?.data?.urgent === "1",
  };
}

const show = (id, urgent, more = {}) => self.registration.showNotification("SCRBRD", {
  body: urgent ? URGENT : PLAIN,
  // One per notice: the same one again takes the first one's place.
  tag: id ?? "scrbrd",
  data: { notificationId: id },
  icon: "/icon-192.png",
  ...more,
});

async function closeShown(tag) {
  for (const n of await self.registration.getNotifications({ tag })) n.close();
}

/**
 * Apple: "Safari doesn't support invisible push notifications … If you don't
 * [present it], Safari revokes the push notification permission for your site."
 * So when the open app has taken a notice, Safari is shown the plain line,
 * silently, and it is closed at once. A recall shows nothing anywhere.
 */
async function shownToSafari(id) {
  if (!WEBKIT) return;
  await show(id, false, { silent: true });
  await closeShown(id ?? "scrbrd");
}

/** Ask a window; true only if the app in it says yes in time. */
const ask = (client, message) => new Promise((resolve) => {
  const { port1, port2 } = new MessageChannel();
  const timer = setTimeout(() => resolve(false), ANSWER_MS);
  port1.onmessage = (e) => { clearTimeout(timer); resolve(e.data === true); };
  client.postMessage(message, [port2]);
});
const windows = () => self.clients.matchAll({ type: "window", includeUncontrolled: true });

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    const { id, recall, urgent } = read(event);
    if (recall) {
      if (id) {
        for (const w of await windows()) w.postMessage({ scrbrdPush: "recall", id });
        await closeShown(id);
      }
      return undefined;
    }
    // The app is open in front of him: it says so itself (D16), and nothing
    // shows over it. A page that is not the app, or is signed out, says nothing.
    const seen = (await windows()).filter((w) => w.visibilityState === "visible");
    if (id && (await Promise.all(seen.map((w) => ask(w, { scrbrdPush: "new", id })))).includes(true)) return shownToSafari(id);
    return show(id, urgent);
  })());
});

/** Where a tap goes: a notice in the app, or the app. Built here from the id alone, so it is never anywhere else. */
const placeOf = (id) => (typeof id === "string" && UUID.test(id) ? `/app?notice=${id}` : "/app");

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const id = event.notification.data?.notificationId ?? null;
  event.waitUntil((async () => {
    // Already open, and signed in: that window, on that notice.
    const open = await windows();
    const said = await Promise.all(open.map((w) => ask(w, { scrbrdPush: "open", id })));
    const mine = open[said.indexOf(true)];
    return mine ? mine.focus() : self.clients.openWindow(placeOf(id));
  })());
});
