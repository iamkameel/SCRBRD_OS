# Staying signed in

What was built for a person who opens SCRBRD on Thursday and finds it as she left it on Saturday. Kameel's answers of 24 December 2026 are marked **(K)**. Ships off; the owner turns it on.

## How it works

The sign-in token is as it was: thirty minutes, in the page's memory, checked by the database on every request (db/85). What is new is a **phone's own key**, which gets the next token and does nothing else.

1. **Sign-in.** The browser makes a key pair and sends the public half inside the sign-in itself. A signed-in page can never add one. The private half stays in the browser: a page can use it and cannot read it.
2. **Renewing.** From twenty minutes on, or before a request once the half hour is over, the phone signs a fresh challenge from the server and gets a token for the same session. A request refused as `token_expired` never ran, so it is sent once more.
3. **After a refresh**, the key opens a new session. Who the person is, and which roles are held, is the server's answer. The phone remembers only which page was open.
4. **The second step** belongs to a session (db/209). Renewing neither lengthens nor loses it. A refresh asks for it again.

The pad's key (SCRBRD-078) is separate and unchanged. The pad opens first and waits for none of this.

## For how long (K)

The database works this out at every renewal from the roles held then. The strictest role counts.

| Who | Since last opened | At most |
|---|---|---|
| Parent, pupil, account with no school | 30 days | 180 days |
| Coach, assistant, team manager, official, scorer | 14 days | 90 days |
| Staff the second step is for, where it is **on** | | 12 hours |
| The same staff, where it is **off** | while the page is open, touched in the last 30 minutes | 12 hours |
| A device not kept | the same as the row above | 12 hours |

**One choice at sign-in (K):** "This is my own device. Keep me signed in." Ticked on a phone, not on a tablet or a computer. It is drawn only while staying signed in is on, and nobody is kept who was not shown it.

## What ends it

| What happens | When |
|---|---|
| Sign out here | At once, with no signal too: the key is deleted from the phone |
| Sign out everywhere; the account disabled; a way to sign in removed | At once, every device |
| A new code from the office is used | At once on the person's other devices. Never the pad's key |
| Somebody else signs in on the same browser | The first person's key goes. Another tab still open as the first person is covered |
| The time is up | At the next renewal |
| The owner turns it off | Everybody is out within 30 minutes |

Adding a way to sign in asks for a real sign-in in the last 30 minutes, not a renewed one.

## When it can't renew

Only a named refusal from the server ends a sign-in. No signal, a timeout, "too many" and a server's error end nothing.

| What happened | What she sees |
|---|---|
| No signal, page open | The page, and what she typed. "No signal. You are still signed in." |
| No signal after a refresh | "No signal. You are still signed in. Your screens open when it is back." It tries again by itself. No child's details: none are kept on the phone |
| Time is up | The page behind the sign-in cover. The same person lifts it; for anybody else the page is thrown away |
| Ended on purpose | The page is cleared. "You were signed out. Sign in again." |

## Who corrects, ends and undoes it

- **The person:** Sign out, and Sign out everywhere, on Me.
- **The office:** a new code ends the person's other devices; disabling the account ends all of them.
- **The owner:** Platform page, "Staying signed in", directly under Health, on and off.

## Limits to know

- An iPhone may clear a site's storage after seven days of use without a visit. Adding SCRBRD to the home screen avoids it. Otherwise she signs in again.
- The app opens with no signal from its second visit on, as before.
- Words typed on an ordinary page are lost if the phone throws the page away, as before.

## Where it is

`db/220`, proof `db/99` §200 · `services/api/auth/stay.mjs` · `apps/web/src/lib/deviceKey.js`, `api.js` (when it is asked), `standing.js` · `shell/Opening.jsx`, `auth/KeepMe.jsx`, `views/staySwitch.jsx` · walks `tools/smoke-stay.mjs`, `tools/smoke-browser-stay.mjs`.

## Later

"Your devices" on Me and the office's own sign-out button. After match 1, a parent's yes asks for the phone's fingerprint, face or PIN **(K)**.
