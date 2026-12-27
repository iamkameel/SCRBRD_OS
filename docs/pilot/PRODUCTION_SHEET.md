# Production sheet

One page: where production runs, who holds each login, and the switches that stop it.
Design: `docs/design/INCIDENTS_AND_BREACHES.md` §9.4 (D27), §6.1 (D11).

**The lead fills every placeholder in square brackets** from the provider's own page,
on the day this sheet is written. No account, login or contact is written here until
then. **No password, key, token, connection string or phone number goes on this sheet.**
Secret names and where they live are in `docs/pilot/SECRETS_ROTATION.md`.

- Written: [date]
- Filled by: [the lead]
- Checked by: [the deputy, once named]

## API: Render

- **Provider and address:** Render; people use `app.scrbrd.co.za` (24 Dec 2026). `scrbrd.onrender.com` is the same service and still answers
- **Region:** [region, if known]
- **Account (email):** [account email: held by the lead]
- **Who holds the login:** [by role: the owner; the deputy once added]
- **Status page:** [URL]
- **How the provider tells us of a breach, and which inbox:** [route; inbox]
- **Log retention on this plan:** [days, as read from the provider's page on the day]

## Database: Supabase Postgres

- **Provider and plan:** Supabase Postgres, Free
- **Version:** [as the Supabase project reports it]
- **Region:** [region, if known]
- **Account (email):** [account email: held by the lead]
- **Who holds the login:** [by role: the owner; the deputy once added]
- **Status page:** [URL]
- **How the provider tells us of a breach, and which inbox:** [route; inbox]
- **Log retention on this plan:** [days, as read from the provider's page on the day]
- **Failed statements in the Postgres logs:** [yes or no, from one deliberate failed insert on a test row; the statement text carries `$1`-style placeholders, not values]

## Photo store: Supabase Storage

- **Account:** [the same account as the database, or the other one]
- **Who holds the login:** [by role]
- **Status page:** [URL]
- **How the provider tells us of a breach, and which inbox:** [route; inbox]
- **Log retention on this plan:** [days]

## Web app: Firebase Hosting

- **Project:** Firebase project `scrbrd-os`
- **Account (email):** [account email: held by the lead]
- **Who holds the login:** [by role]
- **Status page:** [URL]
- **How the provider tells us of a breach, and which inbox:** [route; inbox]
- **Log retention on this plan:** [days]

## Sign-in: Firebase Authentication with Google

- **Account (email):** [account email: held by the lead]
- **Who holds the login:** [by role]
- **Status page:** [URL]
- **How the provider tells us of a breach, and which inbox:** [route; inbox]

## Push: Firebase Cloud Messaging

- **Account (email):** [account email: held by the lead]
- **Who holds the login:** [by role]
- **How the provider tells us of a breach, and which inbox:** [route; inbox]

## Backups

- **Encrypted dumps:** the owner's encrypted dumps (`docs/pilot/BACKUP_RESTORE.md` §3), on [the encrypted disk]
- **Drill artifacts:** the drill's encrypted artifacts on GitHub, in the account [GitHub account]
- **Who holds the passphrase:** [by role; the passphrase is in the password manager, never in a chat]

## Reader: Anthropic (scorebook reader)

- **Account (email):** [account email: held by the lead]
- **Who holds the login:** [by role]
- **Flag state on production:** `scorebook_reader` off at every school, confirmed on [date] (pilot item P8)
- **How the provider tells us of a breach, and which inbox:** [route; inbox]

## The switches

From `docs/design/INCIDENTS_AND_BREACHES.md` §6.1. Each path is filled by the lead on
the day the sheet is written and checked on solo run 2.

| to stop | the switch | dashboard path | who may do it |
|---|---|---|---|
| everything | suspend the Render web service | [Render dashboard path] | the owner; the deputy once added |
| every public page and the pavilion screen | **Switch the public pages off** on Platform, with a reason: no redeploy, gone within a few minutes. If Platform can't be reached, `PUBLIC_PAGES` off on Render (on the redeploy it triggers, a minute or two) | `/app/platform`; [Render dashboard path to the variable] | the owner; the deputy |
| one side's public page | **Withdraw** on the fixture's Match details tab | [app path] | the director of sport or the office |
| one module at one school | the module flag | [platform console path] | the platform |
| photos leaving the platform | the `scorebook_reader` flag, or remove its key | [platform console path; Render path to the key] | the platform |
| one account | account set inactive; sign out everywhere | [app path] | the school's office; the owner |
| one support session | end the support session | [app path] | the person who began it; the office |
| every session on the platform | rotate `SESSION_SECRET` on Render | [Render dashboard path] | the owner |
| owner recovery | unset `OWNER_RECOVERY_SECRET` on Render | [Render dashboard path] | the owner |
| the owner confirming his own phone | unset `OWNER_KEY_SECRET_HASH` on Render | [Render dashboard path] | the owner |
| anybody setting up a phone, or passing with one (printed codes still work) | unset `SECOND_STEP_RP_ID` and `SECOND_STEP_ORIGINS` on Render. Where the step is on, this shuts staff out of private records | [Render dashboard path] | the owner |
| the database role's password | reset in Supabase, then set `DATABASE_URL` on Render | [Supabase path; Render path] | the owner |

## Fixtures: decided 4 Nov 2026 (Kameel)

No fixtures design exists in `docs/design/` yet, so these pilot-scope decisions are recorded here, word for word. They are being built as db/133.

1. "Two fixtures on one ground at overlapping times: the app refuses the booking and names the clash. No override for the pilot."
2. "A 'Postponed' status for a fixture called off before play that will be replayed; no result, no figures; a new date puts it back to scheduled; parents told both times."
3. "Postponed, abandoned and back-on notify the side's parents and pupils, with no child's name on a lock screen."
