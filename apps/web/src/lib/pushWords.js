/**
 * What Settings says about alerts on this phone (NOTIFICATIONS.md D15). Pure:
 * no browser, no request.
 *
 * Six answers, and each says what to do next. While the server says it is not
 * sending, that comes before anything about the phone: nobody is asked to
 * allow, or to put on a Home Screen, an alert that would not come.
 */
const STILL_IN_APP = "Every notice is still in the app, under Notices.";

/** @typedef {"unsupported" | "ios_browser" | "ios_old" | "blocked" | "ready"} BrowserSays */
/** @typedef {{ state: string, title: string, words: string, steps?: string[], tap: null | "on" | "off" }} AlertState */

/**
 * @param {{ signedIn: boolean, server: { available: boolean } | null | undefined, keyed: boolean, browser: BrowserSays, ios: boolean, on: boolean }} a
 *   server: my_devices' `push`; undefined while asking, null when the read failed. keyed: this build can register.
 * @returns {AlertState}
 */
export function alertState({ signedIn, server, keyed, browser, ios, on }) {
  if (!signedIn) return { state: "signed_out", title: "Sign in first", tap: null, words: "Alerts are for a person who has signed in." };
  if (server === undefined) return { state: "checking", title: "Checking", tap: null, words: "Checking whether alerts can reach this device." };
  if (server === null) return { state: "unread", title: "Not known", tap: null,
    words: `SCRBRD couldn't check alerts just now. Nothing has changed. ${STILL_IN_APP}` };
  if (!server.available || !keyed) return { state: "not_yet", title: "Not available yet", tap: on ? "off" : null,
    words: `Alerts to this device are not available right now: SCRBRD has not switched them on yet. There is nothing for you to do. ${STILL_IN_APP}` };
  if (browser === "ios_browser") return { state: "ios_browser", title: "Home Screen first", tap: null,
    words: "On an iPhone or iPad, alerts work only when SCRBRD is opened from your Home Screen. In Safari:",
    steps: ["Tap Share, the square with an arrow pointing up.",
            "Tap Add to Home Screen, then Add.",
            "Open SCRBRD from its new icon, sign in, and turn alerts on here."] };
  if (browser === "ios_old") return { state: "ios_old", title: "Update needed", tap: null,
    words: `Alerts need iOS 16.4 or later. Update this device in its Settings, under General, Software Update, then come back here. ${STILL_IN_APP}` };
  if (browser === "unsupported") return { state: "unsupported", title: "Not possible here", tap: null,
    words: `This browser can't show alerts. Open SCRBRD in an up-to-date Chrome, Edge, Firefox or Safari, not in a private window. ${STILL_IN_APP}` };
  if (browser === "blocked") return { state: "blocked", title: "Blocked", tap: on ? "off" : null,
    words: (ios ? "This device is blocking alerts from SCRBRD. Open its Settings, then Notifications, then SCRBRD, turn on Allow Notifications, and come back here. "
                : "Your browser is blocking alerts from SCRBRD. Open the browser's settings for this site, set Notifications to Allow, and come back here. ") + STILL_IN_APP };
  return on
    ? { state: "on", title: "On", tap: "off",
        words: "Alerts are on for this device. An alert says only that you have a notice. Open SCRBRD to read it. Signing out turns them off until you sign in here again." }
    : { state: "off", title: "Off", tap: "on",
        words: `Alerts are off on this device. Turn them on and it will ask you to allow notifications. ${STILL_IN_APP}` };
}

/** What a tap on the switch came to, when it did not work. @param {string} reason */
export function enableRefusal(reason) {
  if (reason === "dismissed") return "Nothing has changed: this device was not given permission. Turn alerts on again and choose Allow.";
  if (reason === "too_many_devices") return "You have alerts on ten devices already. Stop one under My devices, then turn this one on.";
  if (reason === "declined") return "Notifications were not allowed, so alerts stay off.";
  return "Alerts could not be turned on just now. Check your signal and try again.";
}

/** What a person calls the thing in his hand, for his own list of devices. An iPad says it is a Mac, so `ios` is asked first. @param {string} ua @param {boolean} ios */
export function deviceName(ua, ios) {
  if (ios) return /iPhone|iPod/.test(ua) ? "iPhone" : "iPad";
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? "Android phone" : "Android tablet";
  if (/Windows/.test(ua)) return "Windows computer";
  if (/Macintosh/.test(ua)) return "Mac";
  if (/CrOS/.test(ua)) return "Chromebook";
  return /Linux/.test(ua) ? "Linux computer" : null;
}
