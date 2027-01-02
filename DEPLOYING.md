# Deploying SCRBRD

One Firebase project, **scrbrd-os**, and the Google Cloud project behind it.
Nothing here uses any other Firebase project. Three pieces:

| Piece | Where | How it gets there |
|---|---|---|
| Client (`apps/web`) | Render, the same service as the API (`SERVE_CLIENT`) | built and served by the API's own process on every deploy of `main` |
| API (`services/api`) | Render, `app.scrbrd.co.za` (and `scrbrd.onrender.com`, the same service), from `render.yaml` | Render deploys `main` by itself, from `render.yaml`; the first deploy is New → Blueprint, as in "The whole thing in one service" above |
| Database | Supabase Postgres, Free | by hand, once, then by hand for every schema change |

The API serves the client from its own process, so the browser talks to one
origin and the client is built with `VITE_API_BASE=""`. The Firebase Hosting and
Cloud Run arrangement below (`firebase.json`, `deploy.yml`) is the alternative
road; production does not use it.

## Where to run all of this

**Google Cloud Shell**, at <https://shell.cloud.google.com> or the `>_` icon in
the Cloud Console. It is a free browser terminal, already signed in as you,
with `gcloud`, `firebase`, `node`, `git` and `psql` already installed. Nothing
below needs anything installed on your own machine.

```sh
gcloud config set project scrbrd-os
git clone https://github.com/iamkameel/SCRBRD_OS.git && cd SCRBRD_OS
npm install -g pnpm && pnpm install --frozen-lockfile
```

Cloud Shell's home directory survives between sessions; the session itself
times out when idle, and reconnecting puts you back in the same directory.

## The whole thing in one service

The API can serve the client from its own process: set `SERVE_CLIENT` to the
built client directory and it answers `/` with the app and `/api/**` with the
API, from one address. No CORS, no second host, and no build-time API address
to get wrong — the browser calls `/api` on whatever origin served the page.

`render.yaml` in the repository root is that deployment, ready to use, on a
host with a free tier and no billing account:

1. Provision the database (section 1 below) and apply the schema (section 2).
2. On render.com: **New → Blueprint**, point it at this repository.
3. It asks for two values, and only two:
   - `DATABASE_URL` — the **application** role, `scrbrd_app`, never the owner.
   - `SESSION_SECRET` — 32+ random bytes (`openssl rand -hex 32`).
4. Deploy. The address it gives you is the whole product.

A free instance sleeps when idle and takes a while to answer the first
request after that. It is a demonstration, not a service a school depends on.

Until the pilot moves to a paid plan, `.github/workflows/keep-warm.yml` keeps
it awake through school cricket's hours (weekday afternoons and Saturdays,
SAST) by pinging `/api/health` every ten minutes, about 170 of the plan's 750
instance-hours a month. Set the repository variable `SCRBRD_HEALTH_URL`
(Settings → Secrets and variables → Actions → Variables) to the service's
`/api/health` address; unset, the job does nothing. Run it once by hand from
the Actions tab to see it answer 200.
The job also fails, and GitHub emails the repository owner, when production is
bad: no answer, an answer other than 200, a body that is not JSON, or a body
without `ok: true` and `db: "ok"`. It tries up to three times (75 seconds each,
20 apart) so a sleeping server booting does not count. For the pilot this is the
only alert there is.

### The deployed revision

`GET /api/health` carries `"revision"`: the full commit id the process was
built from, read from `RENDER_GIT_COMMIT` (Render sets it), else `GIT_COMMIT`
(set it yourself on Cloud Run or a hand-built image), else `null`. After each
deploy, `curl -s <service url>/api/health` and compare it with the commit the
merge put on `main` (the merged PR's "merged commit" link; `git rev-parse
origin/main` while nothing newer has landed). A fast-forward merge makes that
the PR's own head; a merge or squash commit is a new id, and the PR's last
commit is then an ancestor of it (`git merge-base --is-ancestor <pr head>
<revision>`). `null` means the host did not say; it is not a pass. Only a hex
commit id is ever reported, never a path or a secret.

### A demonstration is not a pilot

The fixtures in `98_seed_pilot.sql` are invented people at invented schools,
and one-click sign-in as any of them (`NODE_ENV=development` plus
`ALLOW_DEV_LOGIN=1`) is a reasonable thing to put in front of someone who
wants to see what SCRBRD does. Nothing real is exposed, because nothing there
is real.

The moment one actual child's record goes into a database, that arrangement
is indefensible, and the rules are not negotiable: a fresh database from the
same migrations, no seed, `NODE_ENV=production`, no dev login, and a first
administrator from `tools/bootstrap.mjs` who invites everyone else by handing
them a code. The two must never be the same database.

## Two ways to deploy, and which to do first

| | Who deploys | What it needs |
|---|---|---|
| **By hand** (start here) | you, signed in as yourself | nothing beyond Cloud Shell |
| **On push to main** (later) | GitHub Actions | two service accounts and three secrets, section 6 |

Do the manual deploy first. It is two commands, it proves the whole thing
works end to end, and it needs no robot accounts or stored credentials. The
automation in section 6 only removes the step of typing those two commands,
and it will make much more sense once you have watched them work.

## One-time provisioning

Done by an operator with owner rights on the project. None of it is in a
workflow because none of it should happen twice.

### 1 · A Postgres, either way

Two routes. **Supabase** needs no billing account and is what the first
deployment used; **Cloud SQL** is the one to grow into. The schema applies
cleanly to Postgres 15, 16 and 17.

#### Supabase

Create a project, then, in the dashboard's **SQL Editor**:

```sql
-- The application role. db/06_app_role.sql creates it with a DEVELOPMENT
-- password if it does not exist, and that password is published in this
-- repository — so either create it here first, or run this immediately
-- after migrating. Either way it must not keep the default.
ALTER ROLE scrbrd_app WITH PASSWORD '<app secret>';
```

Connection strings come from the green **Connect** button at the top of the
dashboard, not from the settings sidebar. Take the **session pooler** one:
direct connections are IPv6-only and most build environments are not. The
pooler wants the role and the project reference together as the username,
including for the application role:

```
postgresql://scrbrd_app.<project-ref>:<app secret>@aws-1-<region>.pooler.supabase.com:5432/postgres
```

**Never run `--reset` against Supabase.** It drops the whole public schema and
takes Supabase's own objects with it. The migrator now refuses `--reset` for
any host that is not `localhost`, `127.0.0.1` or the compose service `db`
(exit code 2); the override, `I_UNDERSTAND_THIS_DESTROYS_PRODUCTION=1`, is
named for what it does.

Use `--reset-objects` instead. It drops only what this project created in
`public`, **by name**: the tables, views, routines, types and sequences that a
`db/NN_*.sql` file creates, read out of the files themselves
(`tools/reset-objects.mjs`), plus the ledger. The schema, its grants, anything
belonging to an extension, and any object another application keeps in
`public` are left exactly as they were. (Until GA-I02 it dropped every
non-extension object in `public`, ours or not.) The ledger goes with it, so
the next run applies every migration from the beginning.

It refuses a host that is not local, as `--reset` does, with its own override
named for what it does:

```sh
I_UNDERSTAND_THIS_ERASES_EVERY_SCRBRD_RECORD=1 \
DATABASE_URL='<owner connection string>' node tools/migrate.mjs --reset-objects --seed
```

`--reset`'s override does not open it. Two things it cannot do for you:

- **It stops if somebody else's object is built on one of ours** — a view over
  our table, a function taking our type, a foreign key into our table — and
  names it, before dropping anything. Remove or detach that object first. A
  leftover from an older edit of a pilot-era file (a view no current file
  creates, over a table that one does) stops it the same way.
- **A name is all it goes by.** Another application's object with exactly the
  name of one of ours (its own `player` table) is taken for ours, and every
  overload of one of our routine names goes. Only a separate schema would
  close that.

`tools/smoke-reset-objects.mjs` proves both paths — this one and section 1 of
the rebuild bundle, which is the same statement — against a scratch database
holding somebody else's table, view, function, enum and sequence.

That is the DEMONSTRATION path, and only the demonstration path: it destroys
everything this project holds in the database and reseeds it with invented
people. Take and prove a backup first
([docs/pilot/BACKUP_RESTORE.md](docs/pilot/BACKUP_RESTORE.md)) if there is
anything in it you would miss.

For a database that already carries the ledger — the demonstration instance
after its first rebuild included — a new migration does not need a rebuild,
and a rebuild throws away whatever was added since (the owner's real account
and key, for one). `node tools/bundle-sql.mjs --apply 14` writes
`scrbrd-supabase-apply-14.sql`: the one file and its ledger row, exactly what
`tools/migrate.mjs` would apply, guarded so it refuses to run twice or ahead of
its predecessor. Paste that instead, then the verify bundle. Against a
database holding one real record it is exactly as wrong as `--reset` would be
— there the rule above still stands, and a schema change is a new
`db/NN_*.sql` with the `ALTER`s.

Two things to know before choosing this for anything real: a free project
sleeps after about a week of inactivity, and the region list has nothing in
Africa, so every query from a South African school crosses to Europe and back.

#### Cloud SQL

Create a Postgres 16 instance in `africa-south1`, private IP or public with
the Cloud SQL Auth Proxy — either way, the API reaches it over the Cloud SQL
socket and nothing reaches it from the internet. Then, as `postgres`:

```sql
CREATE ROLE scrbrd LOGIN PASSWORD '<owner secret>' CREATEDB CREATEROLE;
CREATE DATABASE scrbrd OWNER scrbrd;
-- The application role, with a real secret. db/06_app_role.sql creates it
-- with a development password ONLY if it does not already exist, so create
-- it first and the migration leaves it alone.
CREATE ROLE scrbrd_app LOGIN PASSWORD '<app secret>'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT;
```

Two roles, on purpose, on either host. The owner owns the schema, and
row-level security does not apply to a table's owner. `scrbrd_app` is what
the API connects as, and `server.mjs` asks the database what it is at boot
and refuses to start on a connection that owns tables or can bypass RLS —
which is how a first deployment discovered it had been handed the owner's
connection string by an environment variable it had forgotten was exported.

### 2 · Schema

From a machine running the Cloud SQL Auth Proxy on `127.0.0.1:5432`, as the
owner, with **no** `--reset` and **no** `--seed`:

```sh
DATABASE_URL=postgres://scrbrd:<owner secret>@127.0.0.1:5432/scrbrd node tools/migrate.mjs
DATABASE_URL=postgres://scrbrd:<owner secret>@127.0.0.1:5432/scrbrd node tools/migrate.mjs --verify
```

`--verify` runs `db/99_rls_verify.sql`, the live policy assertions, against
the real instance. The pilot seed is fixture data with development sign-ins in
it and never goes near this database.

The migrator keeps a ledger, `schema_migration`: each `db/NN_*.sql` is
recorded with its hash when applied, skipped when unchanged, and **refused**
if it changed after it ran. So a schema change after go-live is a new file
with a higher number — `db/10_….sql` with the `ALTER`s — applied by the same
command, by the owner role, before the code that needs it is deployed. Editing
a file that has already run is not a migration path; the migrator says so.
The full rule, the generated-file case and the paste procedure are under
"Changing the schema after go-live" below.

### 3 · The first person

Nobody can be invited until somebody holds `user.invite`, so the first
platform administrator is written directly, once:

```sh
DATABASE_URL=postgres://scrbrd:<owner secret>@127.0.0.1:5432/scrbrd \
SESSION_SECRET='<the same secret the API runs with>' \
  node tools/bootstrap.mjs --email ops@example.co.za --name "Platform Ops" \
    --school HIL "Hilton College" KwaZulu-Natal
```

It prints a login code, once. `SESSION_SECRET` must be the API's: the code is
stored hashed with it and `/api/auth/redeem` hashes the typed code with the
same. That person signs in with the code, and invites the school's first
administrator from the app. Running it again for the same email mints a new
code and changes nothing else — the recovery path for a locked-out operator.

### 3a · The owner's key

The platform administrator above can grant every role but one. The owner's
key — `superadmin`, every capability, no school — is deliberately not
grantable from inside the platform (`db/99` asserts it), so it is written the
same way, once, with `--owner`:

```sh
read -rs SESSION_SECRET && export SESSION_SECRET
DATABASE_URL=postgres://scrbrd:<owner secret>@127.0.0.1:5432/scrbrd \
  node tools/bootstrap.mjs --owner --email you@example.co.za --name "Your Name"
```

Until this existed the only thing that ever created that assignment was
`98_seed_pilot.sql`, which must never run here. The seed still carries a
fixture owner for the demonstration; this is the one for a real database.
The verify bundle's "An owner's key exists" column reads OK when somebody
holds it.

### 3b · The owner's way back in

Every other account's code is reissued by whoever holds `user.invite` at
their school. The owner answers to no school, so there is no office for
theirs — and a code is single-use and time-boxed like any other, so the day
comes when it has expired and section 3a's SQL is the only way back in.

`POST /api/auth/owner/recover` is that door, permanently open and normally
inert: it is a 501 until `OWNER_RECOVERY_SECRET` is set as an environment
variable on the API — a **separate** secret from `SESSION_SECRET`, generated
once and known only to the operator:

```sh
openssl rand -base64 32
```

Set it on Render (or wherever the API runs) alongside `SESSION_SECRET`. From
then on, `https://<your-domain>/recover.html` — not linked from the app, kept
by the operator — takes the owner's email and that secret, and returns a
fresh sign-in code good for 24 hours. No SQL Editor, no `DATABASE_URL`, no
Claude session required.

The function behind it, `owner_recovery_issue()` (`db/18`), has exactly one
gate of its own: the account named must already hold a live, platform-wide
`superadmin` assignment. It cannot create that assignment or touch any other
account, so a leaked `OWNER_RECOVERY_SECRET` lets somebody refresh the
owner's own code — a real risk, on the order of `SESSION_SECRET` leaking —
never mint new privilege. Rotate it (generate a new one, update the
environment variable) if it is ever suspected to have leaked; nothing else
needs to change.

### 3c · The owner's key secret, for the second sign-in step

A new phone is confirmed by somebody else, on a call. Where no other owner can
confirm the owner's, he confirms it himself with a secret kept on paper
(`POST /api/second-step/owner-confirm`). The server holds only its hash,
`OWNER_KEY_SECRET_HASH`. It is a **different** secret from
`OWNER_RECOVERY_SECRET`, which signs him in: given the recovery secret's hash,
the route stays closed, and the start-up log says `same_as_recovery`.

Do this alone, on the owner's own computer, in a terminal he closes afterwards:

1. Make it: `openssl rand -hex 16`, which is 128 random bits in 32 characters. Never a
   word, a date or a phrase of his own: the server sees only the hash and cannot tell a
   weak one. With no hash set, or with the recovery secret's, the route does not start.
   It is on the screen this once. **Write it on
   paper**, in fours. Never copy it, photograph it, or put it in a chat or a
   password manager that also holds the recovery secret.
2. `clear`, then make the hash by typing it back **from the paper**. That checks the
   paper too. Nothing is shown as you type, and nothing of it reaches the shell's
   history, a file or the list of running programs:

   ```sh
   read -rs KEY; printf %s "$KEY" | tr -d '[:space:]' | openssl dgst -sha256 -r | cut -c1-64; unset KEY
   ```

3. Set the 64 characters it prints as `OWNER_KEY_SECRET_HASH` on Render, and
   redeploy. The start-up log says `owner's key secret: configured`.
4. Close the terminal. Keep the paper where the recovery secret is not.

**It is good once.** The day it confirms a phone, the server refuses it from then on
(`secret_used`). Do steps 1 to 4 again that day, or the next lost phone has no way back.

### 3d · The address phones are set up for

A phone's key works at one web address. The API is told which, and never reads it from
a request. In production:

```
SECOND_STEP_RP_ID=app.scrbrd.co.za
SECOND_STEP_ORIGINS=https://app.scrbrd.co.za
```

- `SECOND_STEP_ORIGINS` is a list, with commas: each as a browser writes it, `https`,
  no slash at the end, and at or under `SECOND_STEP_RP_ID`.
- Unset or malformed, nobody can set a phone up or pass with one
  (`second_step_not_configured`). Printed codes and "Lock now" still work, and nothing
  else changes. `GET /api/health` says `second_step`: `configured`, `not_configured` or
  `malformed`.
- **Set it once, before the first phone.** Change `SECOND_STEP_RP_ID` later and every
  phone has to be set up and confirmed again.

### 4 · Secrets

In Secret Manager, on the project:

| Secret | Value |
|---|---|
| `DATABASE_URL` | `postgres://scrbrd_app:<app secret>@/scrbrd?host=/cloudsql/scrbrd-os:africa-south1:<instance>` |
| `SESSION_SECRET` | 32+ random bytes; the API refuses to start without it outside development |
| `DB_CERTIFICATE_CHECK` | **leave unset.** The emergency way out when the database's certificate can't be checked: `off`, and only that word, lets the API start without the check, still encrypted. See "The database connection" below |
| `WEB_ORIGIN` | only when the client is served from another origin (Firebase Hosting: `https://scrbrd-os.web.app`). Unset on Render, where the API serves the client itself, **until email is switched on**: from then it must be the app's own https address (`https://app.scrbrd.co.za`), or email stays `incomplete` (db/214, step 2) |
| `ANTHROPIC_API_KEY` | optional; without it Stats-Magic and commentary answer null. They run on Claude Opus 5.6, whose requests Anthropic keeps for 30 days; children's names are masked before anything is sent |
| `SCOREBOOK_READER_API_KEY` | optional; without it the scorebook reader is off and cards are typed by hand. **A key from a second Anthropic workspace with zero data retention**, never the one above: the photos carry children's handwritten names (D8). The API refuses the same value in both |
| `OWNER_RECOVERY_SECRET` | optional; unset means /api/auth/owner/recover is a 501. Separate from SESSION_SECRET — see §3b |
| `SECOND_STEP_RP_ID` · `SECOND_STEP_ORIGINS` | the web address phones are set up for, in the second sign-in step: `app.scrbrd.co.za` and `https://app.scrbrd.co.za`. Not secrets. Unset, nobody sets a phone up or passes with one — see §3d |
| `OWNER_KEY_SECRET_HASH` | the SHA-256 of the owner's key secret, 64 characters; the secret itself is on paper and never here. Good once, then replaced. Not the hash of `OWNER_RECOVERY_SECRET` — see §3c |
| `GUARDIAN_APP_URL` | The Guardian's app, CSA's anonymous-reporting partner, linked from Safeguarding (db/57). https only; unset, the screen says the link has not been set. Not a secret, but set here with the rest |
| `PUSH_DELIVERY` | **leave unset** until alerts have been tried on real phones on the demo ("Trying alerts on the demo", below). Only `on` sends; anything else sends nothing, whatever keys are present, and queues nothing to be sent later. Every instance of a service shares one value |
| `FCM_SERVICE_ACCOUNT` | a secret: the service account key Firebase gives for sending, as its JSON or base64 of it. An access token is minted from it in memory (`services/api/notify/fcm.mjs`); it is never logged or answered. Its `project_id` is the project sent to; if `FCM_PROJECT_ID` is also set, the two must agree. Does nothing while `PUSH_DELIVERY` is not `on` |
| `PUBLIC_PAGES` | **leave unset** until the information officer has confirmed `docs/policy/PUBLIC_DATA.md` in writing (filed in `docs/policy/`). Unset (or anything but `on`), every public path — `/api/public/*`, `/live/*`, `/scorecard/*`, `/table/*`, `/fixtures/*` — answers the one 404. `on` serves the signed-out pages (SCRBRD-083, see below), while the platform's in-app switch (db/179, Platform → Public pages) is on too: both must say on, and the variable stays the outer gate |
| `PUBLIC_PSEUDONYM_SECRET` | required when `PUBLIC_PAGES=on`: 32+ random bytes (`openssl rand -hex 32`), **not** the `SESSION_SECRET`. Keys the per-match HMAC pseudonyms that stand in for every player id on a public page; it is never in the code or the database, so a database dump cannot turn a pseudonym back into a boy. The API refuses to start without it, or with the session secret reused. Rotating it changes every pseudonym (harmless: they are per-match and nothing stores them) |
| `PUBLIC_NAME_INITIALS` | **leave unset in production.** The 18 Nov names (Kameel, 18 Nov 2026; `docs/policy/PUBLIC_DATA.md`, the notes after D4): `on` shows a boy without public consent as his initial and six dots, "R ••••••", on every public page, the ground display and the big screen, never-public boys alike, where his side is published; a name the scorer typed and an unpublished side stay positions. Decided, not built for production: "production after counsel". So it is honoured only with `NODE_ENV=development` (the demo service, `docs/pilot/DEMO_COPY.md`); with `NODE_ENV=production` it is ignored, with one line at start, and every public page keeps its positions ("Batter"). When Kameel says counsel has read the rule, `services/api/server.mjs` drops the `DEV &&` from `PUBLIC_INITIALS` and production sets it |
| `SUPABASE_URL` | where scorebook photos are stored (SCRBRD-120, db/63): the Supabase project's URL, `https://<project-ref>.supabase.co` — the project that holds the database, so the photos sit in its region. Not a secret. See "The scorebook importer's photos" below |
| `SUPABASE_SERVICE_ROLE_KEY` | the same project's **service-role** key (Project Settings → API). A secret: it reads and writes every bucket, and never leaves the API — no photo is ever signed for a browser. Unset with `NODE_ENV=production`, photo uploads answer 503 `store_unconfigured` and nothing is written to the server's disk |
| `SCOREBOOK_BUCKET` | optional, default `scorebook-pages`: the private bucket's name |
| `GOOGLE_WEATHER_API_KEY` | optional. The Practice Match weather hint (`GET /api/weather/hint`) asks Google's Weather API with it; unset, the hint answers 503 `weather_unavailable` and the scorer picks the weather from the buttons as before. A secret: it stays in the API's environment, goes only in the request header to Google, and is never logged or sent to a browser. Restrict it as below ("The weather hint") |
| `PUBLIC_TRUST_PROXY_HOPS` | optional, default `0`. How many proxies in front of the API append to `X-Forwarded-For`, for every per-address rate limit: the public pages' (120 a minute, bursts of 30), the code redeem, the Google sign-in, the signed-out join link, the second sign-in step, the pad's signed requests and the AI routes. `1` behind Cloud Run alone; `2` behind Firebase Hosting in front of Cloud Run; `3` on Render, where Cloudflare and Render each add to the header (seen on both services, 23 Dec 2026). `0` behind a proxy limits the public pages' visitors as one address; the other per-address limits are then off, and the server names them at start. Once per start it also logs one line, `limits: proxy check`, after the first five forwarded requests: how many entries the header had, this count, and whether the entry chosen was public or private (never an address). The count is right when it is the smallest number of entries seen and the entry chosen is public: on Render the line, after the first five visits, must say "public in 5" |

#### The database connection

The connection to a remote database is encrypted and the server's certificate
checked: who signed it, and that it is for the host asked for
(`services/api/db-tls.mjs`). Supabase's hosts are held to Supabase's own
authority, `services/api/certs/supabase-ca-2021.crt` (public, valid to 26 April
2031); any other host to Node's root certificates and Supabase's. Nothing in
`DATABASE_URL` changes this: an `sslmode=` or `sslrootcert=` in it is ignored
for a remote host. A database on this machine (`localhost`, `127.0.0.1`, `::1`,
the compose service `db`, or a unix socket such as Cloud SQL's) is reached as
its string says.

The API says which it is when it starts, read from the open connection, and on
`GET /api/health` as `db_connection`:

```
  db:   <host>/<database>, encrypted, certificate checked (row-level security applies)
```

If the certificate doesn't check, or the server offers no encryption, the API
stops with one line, `Refusing to start: the database at <host> was not
accepted, because …`. It never prints the string, the user or the password.
Render keeps the old version running when a new one fails to start, so a
deploy that stops here takes nothing down.

**Rolling it out**

1. Deploy the demo service. In Render → the service → **Logs**, find the `db:`
   line and read `encrypted, certificate checked`. `/api/health` says the same.
2. If it reads `Refusing to start` instead, stop there: the demo's old version
   is still serving. Send the line on; don't deploy production.
3. Deploy production, and read the same line in its log.

**When to use `DB_CERTIFICATE_CHECK=off`.** Only when the API can't start
because of the certificate, a school needs it now, and Supabase itself has said
the certificate changed (its status page or an email, not a guess). While it is
set, the connection is encrypted but nothing proves who is at the other end.
Set it in Render → **Environment** and deploy; every start logs a `WARNING`
line and `/api/health` reads `encrypted, certificate NOT checked`. Put the new
certificate in (next), remove the variable, deploy, and read the `db:` line
again. It never turns encryption off: a server that offers none is still
refused.

**If Supabase replaces its certificate.** A running API can't open new
connections (`/api/health` says `"db": "unreachable"`), and a restart or a
sleeping instance waking stops at the line above.

1. In Supabase: **Project Settings → Database → SSL Configuration → Download
   certificate**.
2. Add it to `services/api/certs/supabase-ca-2021.crt`, beneath the one already
   there: every certificate in the file is accepted, so the change works
   whichever the server presents. `tools/backup-verify.mjs` reads the same file.
3. Merge, deploy the demo, read its `db:` line, then production. Take the old
   certificate out once both have run on the new one, and update the
   fingerprint in `services/api/db-tls.test.mjs`.

#### Turning the public pages on (SCRBRD-083)

They are off by default because go-live waits on the design's phase 1 "before
live" conditions: the information officer's written confirmation of
PUBLIC_DATA.md, one pilot school publishing and withdrawing a side, the
never-public mark exercised on the pilot, and the rate limit measured against
a real match's poll. Then, on the API: set `PUBLIC_PSEUDONYM_SECRET` (a new
secret), set `PUBLIC_PAGES=on`, and redeploy. `GET /api/health` says
`"public": "on"` (or `"on_without_notifications"` if its LISTEN connection is
down, when a change reaches a page within the cache's 60 seconds rather than
on the next request). Nothing is public until a school's `broadcast.publish`
holder publishes its side of a fixture from the fixture screen; the page is
then `/live/<fixture id>` (and `/scorecard/<fixture id>`). Firebase Hosting
rewrites those four prefixes to the API (`firebase.json`); the single-service
deployment (`SERVE_CLIENT`) needs nothing more.

#### The weather hint (Practice Match, 2026-10-02)

`GET /api/weather/hint?lat=…&lon=…` gives a signed-in person the current
conditions at a ground from Google's Weather API (`currentConditions:lookup`),
in the scorer's words (sunny, partly_cloudy, overcast, drizzle, rain, storm,
fog, windy), marked "Weather by Google". It needs no migration and stores
nothing in the database: the match's weather stays what the scorer records.
Only the position goes to Google, rounded to two decimal places (about a
kilometre). Answers are kept in the process for ten minutes at most, per
rounded position, and sent to the browser `no-store`; each person may ask 30
times a minute. `GET /api/health` says `"weather": "configured"` or
`"unconfigured"`.

`GOOGLE_WEATHER_API_KEY` is **optional**. To set it up, in the Google Cloud
project that bills Maps Platform:

1. APIs & Services → Library → enable **Weather API**.
2. APIs & Services → Credentials → Create credentials → API key. Then edit it:
   - **API restrictions:** Restrict key → **Weather API** only. A leaked key
     then reaches nothing else on the account.
   - **Application restrictions:** not *HTTP referrers*. The API calls Google
     from the server, which sends no referrer, and a referrer-restricted key
     is meant for a browser, where this key must never be. Use *IP addresses*
     with the outbound addresses the host lists (Render: the service's
     Connect → Outbound tab), or *None* on a host with no fixed outbound
     address — the API restriction and the quota still hold it.
3. APIs & Services → Weather API → Quotas: cap requests per day at what the
   pilot needs (a few thousand is generous with the ten-minute cache), so a
   leaked key cannot run up a bill.
4. Set the key on the API service (Render: Environment → `GOOGLE_WEATHER_API_KEY`;
   Cloud Run: a Secret Manager secret, as the table above) and redeploy. Never
   in the client's build variables, never committed.

To rotate it: make a new key with the same restrictions, set it, redeploy,
then delete the old one. `GOOGLE_WEATHER_BASE_URL` exists only for the API
walk's stub and is ignored in production and for any non-loopback address.

#### Workload monitoring (SCRBRD-110, db/60)

`db/60_workload_consent_count.sql` adds the nets band, each bowler's load
figures and the health-monitoring consent. It needs no secret. The feature
`workload_monitoring` arrives **off** for every school: until the platform
grants it to a school (Settings → Modules, as a `platform.feature.manage`
holder), `POST /api/load-entry` and the `load` / `load_weeks` reads answer
`module_disabled`, and the database refuses the row as well. The consent
route and the `consents` read are never switched off — a family's answer is
theirs to give and withdraw. `db/60` stands without SCRBRD-110's phase 0 (the
guardian link past eighteen, waiting on the information officer): until that
lands, a parent's health consent ends on her son's eighteenth birthday with
her access, which is today's rule.

#### The scorebook importer's photos (SCRBRD-120, db/63)

`db/63_scorebook_import.sql` adds importing a match scored on paper: photos
of the scorebook's pages, a card typed beside them, a second person's
confirmation. The module `scorebook_import` arrives **off** for every school;
the platform grants it per school (Settings → Modules, as a
`platform.feature.manage` holder) — until then every route answers
`module_disabled`, and the database refuses as well.

The photos carry children's names and handwriting from two schools, so they
are kept privately, read only through the API (every read on `access_log`),
and deleted thirty days after the import is confirmed (at once when it is
abandoned). They live in **Supabase Storage**, in the database's own project:

1. In the Supabase dashboard of the project that holds the database: check
   **Project Settings → General → Region** is the region you mean the
   children's data to be in. The photos go where the project is; this is
   the residency check the design asks for before the first photo is stored.
2. **Storage → New bucket**: name `scorebook-pages`, **Public bucket OFF**.
   Optionally set its file size limit to 8 MB and its allowed types to
   `image/jpeg, image/png`. Add **no** storage policies: the API reaches it
   with the service-role key, which bypasses them, and with none nobody
   else — not `anon`, not `authenticated` — can list, read or write it.
3. On the API (Render, Cloud Run): set `SUPABASE_URL` and
   `SUPABASE_SERVICE_ROLE_KEY` (and `SCOREBOOK_BUCKET` if the bucket has
   another name). `GET /api/health` then says `"pages": "supabase"`.
   `"unconfigured"` means the variables are missing and uploads are refused;
   `"local"` must never appear outside development.
4. **The daily purge.** Photos past their window are deleted by
   `POST /api/scorebook/purge`, called with a platform administrator's (or
   the owner's) token; for anybody else it deletes nothing. Until a
   scheduler exists, run it by hand, or from any daily job:
   ```sh
   curl -X POST -H "Authorization: Bearer <platform token>" https://<your-domain>/api/scorebook/purge
   # {"due": 4, "deleted": 4, "failed": 0}
   ```
   It also abandons drafts nobody has touched for thirty days. A photo the
   store would not delete stays due and is tried again on the next run.

In development and in the walks the photos go to a local directory
(`SCOREBOOK_STORE_DIR`, default under the OS temp directory); that backend
refuses to exist when `NODE_ENV=production`.

<!-- ── SCRBRD-124 phase 1: parent lift clubs (db/70) ── -->
#### Parent lift clubs (SCRBRD-124, db/70)

`db/70_lift_clubs.sql` adds the arrangement half of parent lift clubs:
parents offer seats in their own cars to their own son's fixtures, other
parents ask for a seat for theirs, and a seat is confirmed only while the
boy's guardian and the driver have both said yes to the lift as it now
stands. A pupil takes no part, except that a pupil of eighteen still at
school may ask for, withdraw and read his own seat. It needs no secret. The
day's marks (left, boy in, handed over, received) are phase 2 and are
**not** in this file.

**Do not grant it to a school before db/76 (phase 2, below) is pasted.** The module `lift_club` arrives **off**
for every school, and the design puts it live only after phase 2: an
arrangement with no record of the day is a noticeboard. When it is time, it
takes two keys, in this order:

1. The platform grants `lift_club` to the school (Settings → Modules, as a
   `platform.feature.manage` holder).
2. The school's principal signs the school's lift policy (Settings → School,
   "Lift clubs at …"). Until a signed policy stands, nothing is live; the
   principal's withdrawing it cancels every open lift at the school at once
   and tells the families.

Taking the grant back stops new arrangements everywhere at the school at
once; a family's withdrawal, a driver's or the office's cancel, and the
policy's withdrawal are never switched off. The paste is
`node tools/bundle-sql.mjs --apply 70`, then the verify bundle (§48 is its
proof).
<!-- ── end SCRBRD-124 ── -->

<!-- ── SCRBRD-114 phases 3b and 3c: the super over (db/71), knockout progression (db/72) ── -->
#### The super over and knockout progression (SCRBRD-114, db/71 and db/72)

`db/71_super_over.sql` lets a tied match whose playing conditions say
`result.tie_break = super_over` be settled by a super over, and keeps every
career, milestone, dossier and wheel from counting one. It re-emits the
career readers over a new view, `ball_event_career`, adds a last column
(`super_over`) to `ball_event_live` and `match_live_score`, and drops and
re-creates `public_match_result()` with one more column. Nothing is
backfilled: no match has a super over until a pad sends one, and an older
pad cannot. One behaviour changes for every school at once: **a tied cup
match is not marked complete** while nothing has settled who goes through
(`super_over_pending` from the fixture route); a league's tie, under the
platform default `none`, is unaffected.

`db/72_knockout_progression.sql` adds `match_progression`: publishing a
knockout plan makes a later round's fixture from the earlier results'
winners, and a later correction re-resolves an unplayed fixture's side or
flags a played one for the organiser.

Paste in order, each once: `node tools/bundle-sql.mjs --apply 71`, then
`--apply 72`, then the verify bundle (§50 and §51 are their proofs). Both
before the API that reads them: the API's routes for the result, the live
score, the public page and the planner's publish call `db/71` and `db/72`
by name.
<!-- ── end SCRBRD-114 phases 3b and 3c ── -->

<!-- ── SCRBRD-130: the rain rule (db/73–75) ── -->
#### The rain rule: interruptions, venue par, the DLS table (SCRBRD-130, db/73–75)

Three files, pasted in turn, then the verify bundle once (§52–§54 are their proofs):

```sh
node tools/bundle-sql.mjs --apply 73   # interruptions in the log, the par clause, the deemed NRR figures
node tools/bundle-sql.mjs --apply 74   # venue par at a ground
node tools/bundle-sql.mjs --apply 75   # the DLS resource table: storage, the loader, the frozen reference
node tools/bundle-sql.mjs              # → scrbrd-supabase-verify.sql
```

None needs a secret. After `db/75` the calculator answers *No DLS table
loaded; enter the umpires' figures* everywhere until an operator loads the
table; nothing else waits on it — the record is always the umpires' figure.

**Loading the real table (once, by a platform administrator).** The table is
never in the repository, a migration or a seed (design D5): it is a CSV held
outside it, transcribed from the ICC playing conditions' section 06 (the D-L
Standard Edition, ball by ball, 301 rows × 10 wickets). Its sha256 is the one
recorded in `docs/design/SCRBRD-130_rain_and_par.md` §8.

1. Sign in as a holder of `platform.reference.manage` — a platform
   administrator (`platformadmin` on an assignment naming no school) or the
   owner — as yourself, not inside a support session (the loader refuses one).
   Go to **Settings → DLS table**.
2. Choose the CSV. The screen shows the file's sha256: **it must equal the one
   in §8**. If it does not, stop: the file is not the checked transcription.
   (`sha256sum <file>` on your machine gives the same figure.)
3. Fill in: **Title** `DLS Standard Edition, ICC playing conditions section 06`;
   **Grain** by the ball; **Balls in the full innings** 300; **Figures in**
   per cent (or "read from the file"); **Publisher** ICC; **Document** the
   section's title; **Edition date** the document's; **Permission**
   `granted by the school (Kameel) for the pilot, 2026-10-01`.
4. **Load as a draft.** Expect *Every structural check passed* with 3010 cells
   and a content hash; a refusal lists each check that failed, and nothing is
   kept. The cells go to the database and are never shown or sent back.
5. **Publish.** Matches fixed from now on name this version in their frozen
   conditions and read it for ever; a match fixed earlier reads the current
   table and its words say so.
6. **G50 is the league's, not the platform's.** In the pilot league's
   conditions, its officer enters `target.g50` = 200 (cited to the same
   section 06, "lower levels of the game") and `target.method` =
   `dls_standard`, with their source, and publishes the version. No platform
   default exists; without it the calculator's third line says *G50 not set*.

A correction is the next version: load it, publish it, then withdraw the old
one with a note. A withdrawn table keeps its rows; matches that named it still
read it, and say *table since withdrawn*. No route ever serves a cell.
<!-- ── end SCRBRD-130 ── -->

<!-- ── SCRBRD-124 phase 2: the day (db/76) ── -->
#### Parent lift clubs, the day (SCRBRD-124, db/76)

`db/76_lift_day.sql` adds the day: the driver's marks (left, boy in, handed
over, not collected, arrived), the receiver's "with us" (the side's coach on
the way there) and "collected" (the boy's guardian on the way home), the
office's exceptions by name and resolve, the coach's expected list, the
boy of eighteen's own line, the watch, and the purge. It needs no secret and
applies after db/75.

**After this paste the module may go live per school, and it stays off by
default.** It still takes the two keys of db/70, in that order: the platform
grants `lift_club` to one school (Settings → Modules), then that school's
principal signs its lift policy. Grant it to the pilot school only when
Kameel says so.

**The watch** (`lift_missed_watch()`) tells a family when a lift is 45
minutes past its meeting time and not marked as left, and when a boy handed
over has not been acknowledged within 30 minutes — once per seat. It is run
by the platform's key (a `platform.feature.manage` holder, platform-wide);
for anybody else it is refused. Until a scheduler exists, run it every few
minutes on match days from any job:
```sh
curl -X POST -H "Authorization: Bearer <platform token>" https://<your-domain>/api/lifts/watch
# {"notLeft": 0, "notReceived": 0}
```
**The purge** is the office's, never a job: Settings → School lists the
lifts three years past their fixture and the declarations a year past their
end; each purge leaves a row of counts for the season, naming nobody.

The paste is `node tools/bundle-sql.mjs --apply 76`, then the verify bundle
(§55 is its proof).
<!-- ── end SCRBRD-124 phase 2 ── -->

<!-- ── SCRBRD-139: public commentary names the shot (db/78) ── -->
#### Public commentary names the shot and where it went (SCRBRD-139, db/78)

`db/78_public_shot_words.sql` re-emits `public_match_log()` (db/73's, md5-guarded)
with two keys for a ball: `shot`, and `place` (theta, radius, seg and the
placement's source), which only the API reads. The API turns `place` into the
word the commentary says ("cover") and drops it, so no coordinate reaches a
browser or the public cache (PUBLIC_DATA L7 as amended, 2026-10-01). No secret,
no backfill: every ball already scored is worded from what it already carries.

Paste `node tools/bundle-sql.mjs --apply 78`, then the verify bundle (§57 is its
proof). Either order with the API is safe: the API from before this change drops
`shot` and `place` (neither is on its list), and this API against a database
without db/78 has nothing to word, so its lines say "Four" as before. Only both
together name the shot.
<!-- ── end SCRBRD-139 ── -->

<!-- ── SCRBRD-132 B2: the audit log (db/79) ── -->
#### The audit log, read (SCRBRD-132 B2, db/79)

`db/79_audit_log.sql` adds `audit_log()`, the one door Management's **Audit
log** tab reads through: the school's audit tables under each one's own
`audit.read` predicate, never a safeguarding row and never a written reason, a
child named by initials, and one `access_log` row for every read of it. It
creates no table, changes no policy and needs no secret or backfill: every row
it shows is one the audit tables already hold.

Paste `node tools/bundle-sql.mjs --apply 79`, then the verify bundle (§58 is its
proof). **Schema first:** the API built with it serves `GET
/api/read/audit_log`, which against a database without db/79 is a `42883`
(the server refuses to start on the missing migration anyway). The tab is
read-only, so nothing a school does waits on it.

`db/80_audit_log_grants.sql` re-emits `audit_log()` with roles **granted** as
well as ended (`role_assignment`, under `audit.read` and that table's own
reader; never a support hour's assignment; a child by initials). db/79 is not
touched: db/80 refuses to run unless the `audit_log()` in place is db/79's as
shipped (the md5 of its body) or db/80's own. No table, policy, secret or
backfill: every appointment already on record appears, those made by a seed
or a migration with no actor ("The system" on the tab).

Paste `node tools/bundle-sql.mjs --apply 80` (after 79), then the verify bundle
(§59 is its proof). **Schema first**, as always: the code built with it lists
db/80 in `expected-migrations.json` and refuses to start without it. The
route and its shape are unchanged, so the code from before it, against a
database with db/80, already serves the grants; its tab only words them less
well ("Roles ended" for the filter, and "Somebody no longer on the system"
for a seeded grant's missing actor) until the client follows.
<!-- ── end SCRBRD-132 B2 ── -->
<!-- ── SCRBRD-140 phase 1: sign-in with Google (db/81) ── -->
#### Sign-in with Google, and an account with no school (SCRBRD-140, db/81)

`db/81_signup_google.sql` adds `auth_identity` and `pending_claim` (no policy,
no privilege for the application: every read and write is a function), the
functions behind `POST /api/auth/firebase`, the pupil-consent trigger, one line
in `decide_role_request()` (a first grant gives a school-less account its
school), and **D14**: sixteen read policies that let any signed-in account read
reference data — umpires' records among them — now ask for a live assignment
(`app_enrolled()`). It depends on nothing in db/79–80 and applies after either.

**One behaviour changes for every school at once: who may issue a login code.**
db/81 re-emits `login_code_issue()` (db/05). Before it, anybody holding
`user.invite` at a school could issue a code — which comes back to the issuer —
to any account filed at that school, the principal's and the DSO's included. Now
the issuer must be able to appoint every role the account holds there
(`app_may_grant_at()`, db/77), and an account holding anything platform-wide
(the owner's key, a platform administrator) takes a superadmin. In the pilot's
role table that means: the office still issues codes for coaches, parents,
pupils, officials and its own colleagues; **a principal's, a director of
sport's or a DSO's code — and that of anybody holding roles at two schools —
comes from the owner** (`/api/auth/invite` signed in with the owner's key), or
the person signs in with Google. The same rule decides who may confirm a Google
sign-in onto an account (the office's Claims list).

**No new secret.** Google's signing keys are public; the API fetches them from
`www.googleapis.com` (A9) and caches them. If it cannot, the exchange answers
503 and the sign-in screen offers the office code; nothing skips the signature.
`FIREBASE_TEST_KEYS` exists for `tools/smoke-signup.mjs` only: the API refuses
to start with it set and `NODE_ENV=production`, and even in development it
verifies only the project `scrbrd-os-test`. **Never set it on a deployment.**

Before anybody signs in with Google (design §11): Kameel enables Authentication
and the Google provider in the `scrbrd-os` Firebase console, with the
address the app is served from as an authorised domain (A1): for the pilot
that is `app.scrbrd.co.za` and the Render service's own `scrbrd.onrender.com`; both
are on the list since 24 Dec 2026 (Authentication → Settings → Authorized domains). A domain missing
from that list fails Google sign-in with `auth/unauthorized-domain`. Kameel signs
the privacy notice's paragraph on the transfer outside the Republic (§7.5, A5).
Until the sign-in screen ships, the route is simply unused.

Paste `node tools/bundle-sql.mjs --apply 81`, then the verify bundle (§60 is its
proof). **Schema first**: an API with the route against a database without
db/81 refuses to start (the migrations guard), as for every file.
<!-- ── end SCRBRD-140 phase 1 ── -->
<!-- ── SCRBRD-142 phase 2: listing on the home page (db/82) ── -->
#### Listing on the home page, and its live read (SCRBRD-142, db/82)

`db/82_public_listing.sql` adds `public_listing` (one switch per school, **off
until switched on**, written only through `public_listing_set()` under
`broadcast.publish` at the school with no team: the director of sport or the
office), and `public_live_fixtures()`, the home page's strip: today's fixtures
where a side is published **and** that side's school lists (PUBLIC_DATA rule 7
as amended, D1a). Team facts only — no ground, no player. A trigger on the
switch drops the public cache. No secret, no backfill: no school lists until
one says so, so the strip is empty after the paste.

Paste `node tools/bundle-sql.mjs --apply 82` (after 81), then the verify bundle
(§61 is its proof). **Schema first**: the API built with it serves `GET
/api/public/live` and `GET/POST /api/schools/:id/listing`, and refuses to
start without db/82 (`expected-migrations.json`). With `PUBLIC_PAGES` off the
live read is the one 404 and the home page hides the strip.

**The home page itself (phase 1) needs no paste.** It ships with the client:
`/` and `/privacy` are `home.html`, the app is at `/app`. Hosting no longer
uploads `index.html` (it would answer `/` before any rewrite) and serves the
app as `/app.html`, which the build writes beside it; `serveClient` does the
same for a single container. The service worker's shell moves to a v2 cache.
<!-- ── end SCRBRD-142 phase 2 ── -->
<!-- ── SCRBRD-142 phase 3: public news on the home page (db/83) ── -->
#### Public news on the home page (SCRBRD-142, db/83)

`db/83_public_news.sql` adds `news_post_public` (a side table: one row per
request to put a notice on the home page; db/12 is untouched) and its four
doors: `news_public_request()` (the author, a sent team or school post),
`news_public_approve()` (`broadcast.publish` at the post's school with no team,
**never the author or the requester**, and refused `names_pupils` with a count
when the words name one of the school's pupils by full name or known-as),
`news_public_withdraw()` (the author or any `broadcast.publish` holder at the
school — so the office can take a coach's post down), `news_public_check()`;
and `public_news()`, the home page's read: approved, unwithdrawn, unedited
posts of schools that list (db/82's switch), no author. Triggers on both tables
drop the public news cache. No secret, no backfill: nothing is asked for, so the
section is empty after the paste.

Paste `node tools/bundle-sql.mjs --apply 83` (after 82), then the verify bundle
(§62 is its proof). **Schema first**: the API built with it serves `GET
/api/public/news` and `POST /api/news/:id/public/{request,approve,withdraw}`,
reads the request state on the newsfeed, and refuses to start without db/83
(`expected-migrations.json`). With `PUBLIC_PAGES` off the news read is the one
404 and the home page hides the section.
<!-- ── end SCRBRD-142 phase 3 ── -->
<!-- ── security review 2026-10-06: the guards beneath the routes (db/84) ── -->
#### The database keeps the routes' rules (db/84)

`db/84_row_guards.sql` puts three of the review's route fixes where every door
passes them. **A squad row's boy must be the side's school's**
(`match_squad_00_school_of_side`, 42501, naming nobody), and the trigger is
named to fire before the two db/08 triggers whose refusals name the boy, his
age and his consent state; the file's own check asserts that order. **A news
post's scope, school, side, competition and author never change on UPDATE**
(`news_post_anchor_frozen`, 42501): db/12's policy let an author move his own
post to another school. **`role_request.asked_unverified`** marks a request not
asked by its person signed in as himself — `POST /api/onboard` — and the mark
survives Google linking the stub; the office's Requests list says "Asked
before the email was verified". Pending requests already in the table are
marked when no Google sign-in was linked to the account before they were
asked. No secret.

Paste `node tools/bundle-sql.mjs --apply 84` (after 83), then the verify bundle
(§63 is its proof). **Schema first**: the API built with it reads
`role_request.asked_unverified` and refuses to start without db/84
(`expected-migrations.json`).
<!-- ── end security review 2026-10-06 ── -->
<!-- ── GA-I03: a session ends when it is ended (db/85) ── -->
#### A session ends when it is ended (GA-I03, db/85)

`db/85_session_revocation.sql` gives every account a session epoch
(`auth_epoch`) and every token a session (`auth_session`), both with no policy
and no privilege for the application, and `app_session_begin()`, which the API
now calls to become somebody: the account must be active and the token's
session live under the current epoch. **Signing out ends the token on that
device; `POST /api/auth/sign-out-everywhere`, the office disabling an account
(`POST /api/auth/users/:id/disable`, or a plain `UPDATE app_user SET active =
false`), and removing a Google sign-in end every token and pad credential the
account holds**, on their next request. Role revocation is unchanged. No
secret, no backfill. `docs/AUTH_SPEC.md` has the rule.

Paste `node tools/bundle-sql.mjs --apply 85` (after 84), then the verify bundle
(§64 is its proof, and the summary row's "Sessions end when ended" reads OK).
**Schema first**: the API built with it calls `app_session_begin()` on every
request and refuses to start without db/85 (`expected-migrations.json`).
**Everybody signed in signs in once more** when that API is deployed: a token
minted before it names no session and is refused (`401 incomplete_claims`).
Deploy it outside a match; a pad's resume credential is not a token and keeps
scoring.
<!-- ── end GA-I03 ── -->
<!-- ── RBAC 2026-10-07: a platform role belongs to no school (db/86) ── -->
#### A platform role belongs to no school (db/86)

`db/86_platform_roles_need_no_school.sql` makes the database refuse a
`superadmin` or `platformadmin` appointment that names a school (Kameel,
2026-10-07: "a super admin role isn't attached to any school and shouldn't
be"). Before it, `POST /api/users` answered 200 to the platform account for a
platformadmin at a school and to the owner for a superadmin there, and a
superadmin at a school holds every capability there, medical and PII
included. The rule is a CHECK on `role_assignment`,
`platform_role_needs_no_school`, so every door passes it: each function,
the application's INSERT policy, and the SQL Editor. `enrol_person()` and
`decide_role_request()` answer it by name (`platform_role_needs_no_school`,
422 from the API). The tenant-less doors are unchanged: `tools/bootstrap.mjs`
(both forms), owner recovery (§3b) and the seed. A pending request for a
platform role can still be declined, and can never be granted. No secret, no
backfill.

**Before you paste, look for rows it would refuse.** If anybody tried the
diagnosis's request against this database, or appointed a platform role at a
school some other way, those appointments are on the record, live or ended,
and the paste stops and names each one without changing anything. Ask first,
in the SQL Editor:

```sql
SELECT a.id, u.email, a.role, s.code AS school, a.active, a.created_at
  FROM role_assignment a
  JOIN app_user u ON u.id = a.person_id
  LEFT JOIN school s ON s.id = a.school_id
 WHERE a.role IN ('superadmin', 'platformadmin') AND a.school_id IS NOT NULL;
```

No rows: paste. Rows: each one is an appointment that should never have
existed, so ending it is not enough (an ended row still breaks the rule).
Save that query's output first: it is the record of what you remove. Then
delete those rows by id, in one transaction, as the owner:

```sql
BEGIN;
DELETE FROM role_assignment WHERE id IN ('<id>', '<id>')
   AND role IN ('superadmin', 'platformadmin') AND school_id IS NOT NULL;
COMMIT;
```

The delete takes the appointment's subject links, suspensions, ending record
and support row with it, and clears the pointer to it on any role request,
access request and match official. An account made only to hold one of
these rows (an `app_user` with nothing else) stays, holding nothing. Disable
it from the office (`POST /api/auth/users/:id/disable`) if nobody should sign
in as it. If somebody really does need platform powers, they get a
tenant-less appointment from `tools/bootstrap.mjs`, never one at a school.

Paste `node tools/bundle-sql.mjs --apply 86` (after 85), then the verify bundle
(§65 is its proof, and the summary row's "Platform roles belong to no school"
reads OK). The paste locks `role_assignment` for the length of one statement,
which is milliseconds on a table this size, but every request reads that
table. Paste outside a match. If the lock is not granted within ten seconds
the paste stops with `lock_timeout` and changes nothing: paste it again.
**Schema first**: the API built with it refuses to start without db/86
(`expected-migrations.json`). It needs nothing new from db/86 to run, so the
order is the procedure's own rule and nothing more.
<!-- ── end RBAC 2026-10-07 ── -->
<!-- ── db/87: a wicket on a wide or a no-ball ── -->
#### A wicket on a wide or a no-ball (db/87)

`db/87_wicket_on_extra.sql` adds `ball_is_wicket(type, dismissal)` — a W, a
wide naming run out, stumped, hit wicket or obstructing the field (Law 22.9),
or a no-ball naming run out, hit the ball twice or obstructing the field (Law
21.17) — and asks it wherever SQL asked for a W: `ball_wicket_stands()` (the
live score, the handover's count, the result), the career readers, the
keeper's dismissals, the milestone trigger and db/68's keeper door, each
otherwise exactly as db/71 left it. A new door, `ball_event_out_off_extra`,
refuses a wide or no-ball naming any other method. No secret, no backfill;
the paste names how many stored wide or no-ball rows carry a dismissal (none
should: no client wrote one).

Paste `node tools/bundle-sql.mjs --apply 87` (after 86), then the verify bundle
(§66 is its proof, and the summary row's "Wickets off a wide or no-ball" reads
OK). **Schema first**: the API built with it refuses to start without db/87
(`expected-migrations.json`), and the pad records these wickets only once the
server's Laws take them.
<!-- ── end db/87 ── -->
<!-- ── db/88: public venue par (SCRBRD-133 G2) ── -->
#### Public venue par (SCRBRD-133 G2, db/88)

`db/88_public_venue_par.sql` (sha `3b45e737`) was applied to the demonstration and production databases on 2026-10-08 at about 05:25 UTC.
<!-- ── end db/88 ── -->
<!-- ── db/89: notifications S1, the contract and read state ── -->
#### Notices: the contract and read state (db/89)

`db/89_notification_contract.sql` is notifications slice S1
(`docs/design/NOTIFICATIONS.md` D1, D4, D5, D17–D19). `notification.kind` is
one of nine (CHECK `notification_kind_known`), `subject_kind` gains `welfare`
and `news`, and a trigger holds the contract: a default expiry by kind, and a
person's `notice` names no child, has no recipient, is never high and asks
news.read alone; no notice is public. Four retraction columns, written only by
`notification_retract()` (granted to nobody: the system's own triggers call it
from S2 and S5). `my_notifications`, a view as the caller, is what the notices
list and the summary's unread count both read; `notification_by_id()` opens one
(a tiered notice's open goes on `access_log` as `notification.open`).
`milestone_notice` and `recognition()` leave out a retracted mark.

Two backfills, both printed by the paste: every row's `is_public` becomes false
(nothing has read it since S0), and the pilot seed's one `training` notice
becomes a `notice` (only where that seed row exists). No row is refused or
deleted. If the paste WARNs that stored notices sit outside the nine kinds,
they stay as written and the CHECK stays NOT VALID — it still holds every new
row — and §68's (stored) assertion names them: that is a decision to take with
Kameel, not a reason to edit the file.

Paste `node tools/bundle-sql.mjs --apply 89` (after 88), then the verify bundle
(§68 is its proof, and the summary row's "Notices keep their contract" reads
OK). **Schema first**: the API built with it reads `my_notifications` and
refuses to start without db/89 (`expected-migrations.json`); the two receipt
routes, `POST /api/notifications/:id/read` and `/read-all`, are on that API.
<!-- ── end db/89 ── -->
<!-- ── db/90: account lifecycle slice 2, the reason, the preview, the notice ── -->
#### An account changes with a reason (account lifecycle slice 2, db/90)

`db/90_account_status_change.sql` is slice 2 of `docs/design/ACCOUNT_LIFECYCLE.md`
(D3, D4, D20, Q3). Disabling or enabling an account now needs a reason of ten
characters or more (`POST /api/auth/users/:id/disable` and `/enable`
`{ reason }`), kept in a new table, `account_status_change`, which the school
office and its auditors read (`user.invite` or `audit.read` at the account's
school) and the person never does. Enabling writes the person one notice, kind
`system`: the date and "sign in again", never the reason.
`GET /api/auth/users/:id/preview` says what disabling would cut (devices,
scoring phones, scoring tokens by fixture, duties and lifts this fortnight,
linked children as a count), refused first by the same rule as the act.

**The application can no longer write `app_user.active` itself** (Q3): its
table-level UPDATE on `app_user` is replaced by UPDATE on every other column,
so `account_set_active()` is the only door. The owner in the SQL Editor still
can (and the session epoch still bumps). **The file contains one DROP**:
`DROP FUNCTION IF EXISTS account_set_active(uuid, boolean)`, the old form
without a reason. No row is changed, no account changes state, no session
ends; an account disabled before db/90 has no reason row and reads "Disabled"
without a date. No secret, no backfill.

Paste `node tools/bundle-sql.mjs --apply 90` (after 89), then the verify bundle
(§69 is its proof, and the summary row's "Accounts change with a reason" reads
OK). **Schema first**: the API built with it calls the three-argument function
and refuses to start without db/90 (`expected-migrations.json`). Between the
paste and that API, the old API's Disable and Enable answer 500 and change
nothing; everything else works.
<!-- ── end db/90 ── -->

<!-- ── db/91: notifications S2, one stream ── -->
#### Notices: one stream (db/91)

`db/91_notification_one_stream.sql` is notifications slice S2
(`docs/design/NOTIFICATIONS.md` D9–D11). People write posts; the system writes
notices. `news_post` gains `urgency` (`low` | `medium`, default `low`: "Send to
phones too" is `medium`; never `high`). A trigger on `news_post` writes one
`notice` when a post is sent (one per school entered, for a league post),
re-syncs its words when a sent post is edited, and retracts it through
`notification_retract(…, 'withdrawn', true)` when the post is withdrawn, so its
readers are told. The application may no longer insert or edit a `notice`
itself (two RESTRICTIVE policies). `news_post_withdraw()` lets a
`news.publish.school` holder at the post's school withdraw it, not only its
author. `notification_report()` is the one-tap report: one safeguarding notice
to the school's DSOs naming nobody, and an `access_log` row
(`safeguarding.notice_report`) that only the school's DSOs read and that
refuses a second report of the same notice by the same person.

**What it does to a live database.** Adds the column (every stored post reads
`low`; no rewrite), four functions, one trigger and three RESTRICTIVE policies.
No row is inserted, changed or deleted, and **no notice is backfilled** for
posts sent before the paste: those stay in News and do not arrive in
everybody's Notices as new. Nothing in the file drops anything (no `DROP` of
any kind): the trigger is `CREATE OR REPLACE TRIGGER`, the policies are created
only when `pg_policies` lacks them, so a second paste changes nothing.

Paste `node tools/bundle-sql.mjs --apply 91` (after 89, and after 90 if that has
shipped), then the verify bundle (§70 is its proof; the summary row's "Posts
write their notices" reads OK). **Schema first**: the API built with it refuses
to start without db/91 (`expected-migrations.json`), answers
`POST /api/notifications` and `POST /api/notifications/:id/push` with 410,
takes `urgency` on `POST /api/news`, withdraws through `news_post_withdraw()`,
and serves `POST /api/notifications/:id/report`. Nothing is pushed by itself
until slice S3's worker: a `medium` post is stored as `medium` and waits.
<!-- ── end db/91 ── -->

<!-- ── db/92: the school staff register ── -->
#### The school staff register (db/92)

`db/92_staff_register.sql` is SCRBRD-140 phase 2
(`docs/design/SCRBRD-140_phase2_register.md`, decided 13 October). The office
lists its staff (`staff.csv`'s columns: `name, email, role, team_code,
valid_until`); a staff member who signs in with Google and chooses the school
is granted what was listed for the address Google verified, through the same
grant body a hand grant uses. `school_register` is a new table under RLS with
no policy and no privilege for the application: every read and write is one
of six functions (`register_upload`, `register_claim`, `register_withdraw`,
`school_register_rows`, `register_redact_due`, `register_redact`).
`decide_role_request()` is re-emitted with its grant half moved, unchanged,
into the internal `role_request_grant_as()`; it refuses to apply unless the
function in place is db/81's (its md5) and checks that the moved text is that
body with `app_user_id()` → the decider. Rows naming a child's role, a DSO, a
platform role, or any role whose bundle holds `medical.details.read`,
`discipline.read` or `safeguarding.*` are refused. Nothing runs unattended:
an unclaimed row's name and address are cleared ninety days after it expired
or was withdrawn only when someone at the school presses Clear.

**What it does to a live database.** Adds the table, its two indexes, eleven
functions, and re-emits `decide_role_request()` (its rights kept). No row is
inserted, changed or deleted. Nothing in the database is dropped; the one
temporary table the file makes for itself is dropped at its end.

Paste `node tools/bundle-sql.mjs --apply 92` (after 91), then the verify
bundle (§73 is its proof; the summary row's "Staff register is the office's"
reads OK). **Schema first**: the API built with it refuses to start without
db/92 (`expected-migrations.json`) and serves `POST`/`GET /api/register/:schoolId`,
`POST /api/register/rows/:id/withdraw`, `GET`/`POST /api/register/:schoolId/redact`
and `POST /api/join/register-claim`. No screen calls them until the register's
screens ship.
<!-- ── end db/92 ── -->

<!-- ── db/93: a declined parent claim, and the request cooldown ── -->
#### A declined parent claim tells the DSO; repeated ones pause the asker (db/93)

`db/93_declined_claim_notice.sql` is SCRBRD-140's D7 (the phase 2 design's §4;
P2-D11, P2-D12). When the office declines a request to be a child's guardian,
or declines a Google sign-in's claim on a pupil's or a parent's account, the
school's DSOs get a `safeguarding` notice naming nobody ("The office can tell
you who asked"). When a person's declined guardian requests in thirty days
reach three, or their guardian requests in thirty days span more than two
schools, `request_cooldown` pauses them for thirty days: a `BEFORE INSERT`
trigger on `role_request` refuses every request (`check_violation
request_cooldown`), whichever route inserts it, and the schools' DSOs are
told. A DSO at one of those schools lifts it (`request_cooldown_lift()`); the
office cannot, and neither can the owner's key.

**What it does to a live database.** Adds the table (RLS on, no policy, no
privilege), three triggers (`role_request_declined_notice`,
`role_request_cooldown`, `pending_claim_declined_notice`, each `CREATE OR
REPLACE TRIGGER`) and six functions. No row is inserted, changed or deleted,
and no notice is backfilled; declines from the thirty days before the paste
do count toward a cooldown set by a decline after it. Nothing is dropped.

Paste `node tools/bundle-sql.mjs --apply 93` (after 92), then the verify
bundle (§74 is its proof; the summary row's "Declined parent claims reach the
DSO" reads OK). **Schema first**: the API built with it refuses to start
without db/93, answers a request under a cooldown with `409 request_cooldown`
and words, answers signed-out `POST /api/onboard` as it always does, and
serves `POST /api/cooldowns/:id/lift`.
<!-- ── end db/93 ── -->
<!-- ── db/94: bowler_day, a boy's overs today across every match ── -->
#### A bowler's day (db/94)

`db/94_bowler_day.sql` is SCRBRD-136/137 phase B's one read
(`docs/design/SCRBRD-136-137_phaseB.md` §1, decided by Kameel on 2026-10-13).
`bowler_day(p_date, p_team)` gives, for each boy the caller may read the load
of, his overs on one date in every match he bowled in that day, how many
matches that was, and the directive's spell and day figures with their clause.
It is the read behind the coach's S2c card: "11 of 12 today, two matches (U15
directive)". The gate is `player.workload.read`, asked per boy inside the
function exactly as `workload()` asks it. A team manager, the office, a scorer,
a pupil or a guardian gets no row; the boy gets his own through self-access.
The date is the fixture's start date on the South African calendar, the date
`workload()` and the breach watch already count by. It returns no other match's
id, opponent or venue, and nothing of the load model.

**What it does to a live database.** It adds one function: `SECURITY DEFINER`,
`STABLE`, with a pinned search path, executable by `scrbrd_app` and not by
`PUBLIC`, `anon` or `authenticated`. It also takes `EXECUTE` on
`bowling_directive_for()` (db/08) away from `PUBLIC` and grants it to
`scrbrd_app` by name. Its callers are three definer functions, which run as
the owner, and the `bowling_spells` read, which runs as `scrbrd_app`, so every
caller keeps it. It adds no table, row or policy. `CREATE OR REPLACE` means a
second paste changes nothing.

Paste `node tools/bundle-sql.mjs --apply 94` (after 91, and after 92–93 if they
have shipped), then the verify bundle (§71 holds the cockpit's read fixes; §72
proves the function, reader by reader). The summary row "A bowler's day is
read under the load capability" should read OK. **Schema first**: an API built
with it refuses to start without db/94 (`expected-migrations.json`) and serves
`GET /api/read/bowler_day?date=YYYY-MM-DD&teamCode=…`. The web app reads it
only on the Coach tab, and only while our side fields.
<!-- ── end db/94 ── -->
<!-- ── db/97: the ball log follows the fixture ── -->
#### The away side reads its fixture's balls (db/97)

`db/97_ball_event_away_read.sql` is SCRBRD-136/137 away visibility
(`docs/design/SCRBRD-136-137_away_visibility.md`, approved by Kameel on
2026-10-14; AV-D1 to AV-D5). A fixture's `match` row was already readable by
either side's `fixture.read` holders, but every ball of it carries the host's
school, and `ball_event_read` (db/02) asked only the host. So at an away
fixture the visiting coach, pupils and spectators saw the fixture and none of
it: no scorecard, no spells, no wheel. `ball_event_read` now has
`match_read`'s two branches: the host's, unchanged, or `fixture.read` at the
fixture's away school and away team. Every read of the log follows (they are
`security_invoker` down to `ball_event`); every per-boy gate on top of it
still asks per boy, so the host's boys' load, records and wheels stay the
host's. The pad's tables (`scoring_session`, `ball_event_quarantine`,
`scoring_audit`) and every write stay the host's: nothing lets the away side
score. A guardian's reads are unchanged (the log asks about nobody in
particular, at either side's fixtures).

**What it does to a live database.** It drops `ball_event_read` on
`ball_event` and creates it again with the away branch, in the paste's one
transaction; the file checks the policy's text before it commits. No table,
column, row, function or grant is added or changed, and no other policy is
touched. A second paste changes nothing.

Paste `node tools/bundle-sql.mjs --apply 97` (after 94; 95 and 96 are not
needed first), then the verify bundle (§75 is its proof; the summary row "The
away side reads its fixture's balls" should read OK). **Schema first**: the
API built with it refuses to start without db/97 (`expected-migrations.json`).
The API it ships with also asks a boy's record before `player_shot_points`
draws his wheel and before `matchup_coverage` counts a named batter's balls,
so the visiting school reads a shared fixture's balls but not the host's boy
across fixtures. No screen changes.
<!-- ── end db/97 ── -->
<!-- ── db/100: a parent reads his child's side's balls ── -->
#### A parent reads the ball log of his child's side's fixtures (db/100)

`db/100_ball_event_guardian_read.sql` is Kameel's decision of 2026-10-14:
a guardian reads the balls of fixtures his child's side plays, home and away;
per-boy figures stay gated as they are. Until now `ball_event_read` asked
`fixture.read` about nobody in particular, which a guardian's assignment (it
names his children) never answers, so a parent saw his son's fixture on his
list and none of it: the family cards and the Match Centre in family mode
folded an empty log. `ball_event_read` keeps db/97's host and away branches
word for word and gains a third: the fixture is one `my_child_fixtures()`
returns, a new helper that answers the caller alone. It lists the fixtures
whose side, at either end, has on it a child the caller's own verified link
names, each asked of `app_can()` about that child. "On the side" is the
child's team at that end's school, or the fixture's team sheet
(`match_squad`, not withdrawn), so a boy playing up for an older side is
followed into that match. It never asks with the all-zeros person
`match_read` uses, which for a school-wide guardian assignment would open
every fixture at the school. Another side's fixture at the same school, and
any fixture at another school, read nothing; a link that ends reads nothing
from the next query. The per-boy gates still ask per boy: other boys' wheels,
careers and matchups join `player`, which a parent reads for his own child
only, and the load (`bowling_spells`' directive, `workload`, `bowler_day`)
asks `player.workload.read`, which a guardian does not hold. The pad's tables
and every write are unchanged.

**What it does to a live database.** It creates `my_child_fixtures()` (a
`SECURITY DEFINER` function taking no argument; `EXECUTE` revoked from
`PUBLIC` and granted to `scrbrd_app`), then drops `ball_event_read` on
`ball_event` and creates it again with the guardian branch, in the paste's
one transaction; the file checks the policy's and the helper's text and
grants before it commits. No table, column or row is added or changed, and no
other policy is touched. A second paste changes nothing. The helper runs once
per read of the log, not once per ball: on the seed, every read compared (a
coach's own match, the away coach's, a refused fixture, a career view) costs
what it did under db/97 within a few milliseconds, planning is unchanged, and
a guardian's helper call is about 5 ms (db/100's header has the figures).

Paste `node tools/bundle-sql.mjs --apply 100` (after 97), then the verify
bundle (§77 is its proof; the summary row "A parent reads his child's side's
balls" should read OK, and "The away side reads its fixture's balls" still
does). **Schema first**: the API built with it refuses to start without
db/100 (`expected-migrations.json`). No API text or screen changes: the
parent's screens already read `GET /api/matches/:id/events`.
<!-- ── end db/100 ── -->

<!-- ── db/96: the plan to the side, a team post tagged to a fixture ── -->
#### The coach's plan to the side (db/96)

`db/96_news_plan.sql` is SCRBRD-138 phase B (`docs/design/SCRBRD-138_phaseB.md`
§1–§2, decided by Kameel on 2026-10-14). The coach's plan for a match is a
`news_post` of kind `plan` with the fixture on it: written under
`news.publish.team` at the side, its one notice written by the post's trigger
with no recipient, withdrawn as any post is. `news_post` gains `kind` (`post`
or `plan`) and `fixture_id`. A trigger, `news_post_plan_guard`, refuses a plan
with no fixture or not to a team, a post with a fixture, a plan for a fixture
the side does not play in (home or away), and a sent plan's kind or fixture
changed. A partial unique index, `news_post_plan_live`, allows one live plan
per fixture per side. Two `RESTRICTIVE` policies narrow a plan, and its
notice, to the side: `news.read` and `team.read` at the side, a guardian
through a boy on it. Without them a guardian of a boy on another side, and a
follower holding `news.read` school-wide, read every side's posts. A trigger
on `news_post_public` refuses a plan on the public home page. The plan's
words are not checked here: the API checks them, with the one list in
`packages/policy/src/words.mjs`.

**What it does to a live database.** Adds two columns to `news_post` (every
stored post reads `kind = 'post'`, `fixture_id` null; no rewrite), two
triggers (`CREATE OR REPLACE TRIGGER`), four functions, three indexes
(`news_post_plan_live`, `news_post_fixture`, `notification_news_subject`) and
two `RESTRICTIVE` `SELECT` policies, each created only when `pg_policies` does
not have it. An ordinary post, and every notice that is not a plan's, reads
exactly as before. No row is inserted, changed or deleted. Nothing is dropped.

Paste `node tools/bundle-sql.mjs --apply 96` (after 94), then the verify
bundle (§76 is its proof; the summary row "A plan is one per side, to the
side" should read OK). **Schema first**: an API built with it refuses to start
without db/96 (`expected-migrations.json`). It accepts `kind: "plan"` and
`fixtureId` on `POST /api/news`, refuses a plan's refused words with `422
refused_words` (the words named) at publish and at `POST /api/news/:id/publish`,
answers a second live plan with `409 plan_exists` and who wrote the first, and
returns `kind`, `fixtureId` and `noticeId` on the `news` read. No screen
writes a plan until the composer ships (B5).
<!-- ── end db/96 ── -->

<!-- ── db/101: news to the side, a team post and the team sheet ── -->
#### News to the side: a team post, and the team sheet (db/101)

`db/101_news_to_the_side.sql` is two decisions of Kameel's (2026-10-14).
**A team post reaches the side only**: an ordinary post to a side (scope
`team`) and its notice now read as a plan does since db/96, to `news.read`
and `team.read` at the side, a guardian through a child on it, and its author
always. Before it, a guardian of a boy on another side and every school-wide
role that reads no side (a follower, finance, sponsorship, a driver,
facilities) read every side's posts and their notices. School and league
posts are unchanged. **A boy on the team sheet reads his match's plan**: a
boy named on a fixture's sheet at the plan's end (not withdrawn), and his
guardians, read that fixture's plan and its notice even when his own side is
another (a boy playing up), and nothing else of that side. A boy taken off the
sheet loses it.

**What it does to a live database.** Three functions (`news_sheet_reach`,
`news_team_notice_reach`, `news_notice_sheet`), db/96's `news_notice_reach`
replaced in place (same signature and grants), two `RESTRICTIVE` and two
permissive `SELECT` policies (`news_post_team_side`, `notification_team_side`,
`news_post_read_sheet`, `notification_read_sheet`), each created only when
`pg_policies` does not have it, and **one `ALTER POLICY`**: db/96's
`news_post_plan_side` gains the sheet (a restrictive policy would otherwise
refuse the boy playing up). Nothing is dropped. No row is inserted, changed
or deleted. Nothing grants a write. **One behaviour changes for every school
at once, on the paste:** parents and followers stop seeing other sides' team
posts and their notices in News and Notices, and stop being pushed them.
The ALTER and the policies lock `news_post` and `notification` for the
length of one statement each; paste outside a match.

Paste `node tools/bundle-sql.mjs --apply 101` (after 96, and after 97 and
100 where those have shipped), then the verify bundle (§78 is its proof; the
summary row "A team post is the side's; the sheet reads its plan" should read
OK). **Schema first**: an API built with it refuses to start without db/101
(`expected-migrations.json`). The API needs nothing new from it: the `news`
and `notifications` reads return what the database's policies let through,
so they answer the narrower set on the paste.
<!-- ── end db/101 ── -->

<!-- ── db/102: who a module was hidden from is the school's to read ── -->
#### Who a module was hidden from is the school's to read (db/102)

`db/102_suppression_read.sql` closes a leak found on 2026-10-14 before anyone
used the feature (production held no row naming a person). A school can hide
a module from one named person, with a free-text reason. Until now anybody
enrolled at any school could read those rows, and `module_suppressions` gave
them the person's name and the reason. Now a row naming a person is read only
by a holder of `school.feature.manage` at that school and by the person named.
He reads that the module is hidden from him, not why: the application no
longer selects `feature_suppression.reason`, and `feature_suppression_reason(id)`
gives the reason to the school's managers (and, for a school-wide row, to
whoever reads the row, as before). Who a module is hidden from still resolves
as before, because `feature_enabled()` and `my_feature_enabled()` read the
table as its owner. `module_settings` gives its `people_hidden` count to the
school's managers and null to everybody else.

**What it does to a live database.** Replaces the `feature_suppression_read`
policy. Refuses to run if that policy is not the one db/81 left (or this
file's own). Takes `SELECT` on `feature_suppression` from `scrbrd_app`, and
from a managed host's `anon`/`authenticated` where they hold it, and grants
it back on every column but `reason`. `INSERT` and `UPDATE` are unchanged.
Adds one function: `SECURITY DEFINER`, `STABLE`, pinned search path,
executable by `scrbrd_app` and not `PUBLIC`. No table, no row. A second paste
changes nothing.

Paste `node tools/bundle-sql.mjs --apply 102` (after 94, and after 96–101 if
they have shipped; the bundle names the one it needs first), then the verify
bundle (§79 is its proof). The summary row "Who a module is hidden from is
the school's" should read OK. **Schema first**: the API built with it refuses
to start without db/102 (`expected-migrations.json`), and its
`module_suppressions` read calls `feature_suppression_reason()`, which an older
database does not have.
<!-- ── end db/102 ── -->

<!-- ── db/103: the plan's byline, who wrote the side's plan ── -->
#### The plan names its author (db/103)

`db/103_plan_author_name.sql` closes a gap in SCRBRD-138 phase B. The design
draws "Plan from Mr Dlamini · Thu", and CSA SG-9 says a pupil always knows which
adult wrote to his side. But the `news` read took the author's name from
`app_user`, which a pupil and a parent cannot read (they hold no `user.read`),
so for them the plan said "The plan · Thu". `plan_author_name(post)` gives the
author's display name for one post, and only when that post is a plan, live
(sent, not withdrawn, not dated in the future) and one the caller already
reads. It asks what `news_post`'s read policies ask: db/12's, db/96's
narrowing to the side, and db/101's team sheet. It calls db/96's
`news_plan_reach()` and db/101's `news_sheet_reach()` rather than copying
them, so a boy playing up on the fixture's sheet, and his guardian, read the
name too. It returns
only the name. A draft, a withdrawn plan, another side's plan, an ordinary
post, a post that is not there, and an anonymous caller all get null. Ordinary
posts are unchanged: whether a post's author is named to pupils and parents is
not decided.

**What it does to a live database.** It adds one function: `SECURITY DEFINER`,
`STABLE`, with a pinned search path, executable by `scrbrd_app` and not by
`PUBLIC`, `anon` or `authenticated`. It adds no table, column, row or policy.
`CREATE OR REPLACE` means a second paste changes nothing. The file checks
itself and refuses to commit if the function is not what it says.

Paste `node tools/bundle-sql.mjs --apply 103` after 101 (it calls db/101's
`news_sheet_reach()` and refuses to commit without it), and after 100 and 102
if they ship with it, then the verify bundle (§80 is its proof). The summary row "A plan names its author to the
side" should read OK. **Schema first**: an API built with it refuses to start
without db/103 (`expected-migrations.json`). Its `news` read names a live
plan's author to the plan's readers and takes `fixtureId`, which narrows the
read to one fixture's posts. The fixture screen, the captain's card, the
Captain tab and the coach's tab read with it, so a plan stays findable when
more than 100 newer posts sit above it.
<!-- ── end db/103 ── -->

<!-- ── db/104: corrections to a coach's judgement, and the coaching point ── -->
#### Corrections to a coach's judgement, and the coaching point (db/104)

`db/104_assessment_corrections.sql` is GA-I26a slice A1 (Kameel, 15 Oct:
AH-D2, AH-D3, AH-D5 as recommended). **A score keeps its assessor.** Before
it, a colleague who rated a boy on the same day as his coach overwrote the
number and took the authorship. Now a coach corrects his own score that day,
as before; anybody else's same-day upsert is refused (`403 not_the_assessor`)
and he rates on his own row. **A wrong score or note is withdrawn, not
deleted**: it stays, struck, with who withdrew it and why, and every screen
that reads the standing score (Skills, the ratings, the focus areas, the
rewards score) stops counting it. **A coaching point is a development note
with its evidence pointer**, read only by the note's readers (coach,
assistant, director, principal) and never by the boy, his parents or a
platform-wide account.

**What it does to a live database.** Three nullable columns on
`player_skill` and nine on `development_note` (no rewrite). `player_skill`'s
unique key on (player, day, category, metric) becomes a partial unique index
over standing rows (`player_skill_standing`), so a withdrawn score does not
hold its slot. One new trigger (`player_skill_keeps_its_assessor`), one
trigger function replaced in place (`development_note_author()`, same
trigger), four `RESTRICTIVE` policies (`player_skill_not_support`,
`development_note_not_support`, `development_note_not_platform`,
`development_note_plain_insert`), and four functions: `coaching_point_write`,
`skill_withdraw`, `note_withdraw` (`SECURITY DEFINER`, pinned search path,
executable by `scrbrd_app` alone) and the internal `coaching_point_never`.
No row is inserted, changed or deleted. **One behaviour changes for every
school at once, on the paste:** the owner's key (a platform-wide assignment)
and a support session stop reading development notes, and a support session
stops reading skill ratings. Each statement locks `player_skill` or
`development_note` briefly; paste outside a coaching session. A second paste
changes nothing.

Paste `node tools/bundle-sql.mjs --apply 104` (after 102, and after 103 where
it has shipped), then the verify bundle (§81 is its proof). The summary row
"A score keeps its assessor; a point is a note" should read OK. **Schema
first**: the API built with it refuses to start without db/104
(`expected-migrations.json`); its assessment upsert names the partial index
(`ON CONFLICT … WHERE withdrawn_at IS NULL`), which an older database does
not have.
<!-- ── end db/104 ── -->

<!-- ── db/105: the development loop — a target, the side's plan, the register ── -->
#### The development loop: a target, the side's plan, the register (db/105)

`db/105_development_loop.sql` is GA-I26a slice A2 (Kameel, 15 Oct: AH-D1,
AH-D3, AH-D6, AH-D9 as recommended). **A coach sets a target** on one
attribute of one boy (a number above where he stands, a date, the drill for
it, and the reasoning as a staff-only note). The boy reads his own targets;
his parents, the principal, the team manager and a team-mate do not. Whether
he reached it is read off his scores, never stored. **A session's plan is
keyed to the drill library** and read by the side, parents included, as the
session is; it names no boy. **The register gets its route**, which never
writes `injured`: that is a health word on a list the side reads, and an old
`injured` row now reads as `excused`. **The team manager runs the session**
(Kameel, 15 Oct): a new capability, `team.training.run`, lets him set a
session's plan and take its register at his own side, and nothing else. He is
still refused the drill library, the kit register and scheduling, which stay
under `team.manage`. Every role that holds `team.manage` holds the new one
too, so nobody loses a write. The assistant coach holds neither.

**What it does to a live database.** Two new empty tables
(`development_target`, `training_session_drill`) under row security: the
first with one read policy, a `RESTRICTIVE` support cut and no write policy
or write privilege at all (its doors are `target_set` and `target_withdraw`,
`SECURITY DEFINER`, pinned search path, `scrbrd_app` alone); the second with
four policies (read under `team.read`, written under `team.training.run`)
and a trigger refusing another school's drill. One capability row and six
`role_capability` rows (`team.training.run`: coach, director of sport, school
admin, sports admin, the owner's key, the team manager).
`training_attendance`'s two write policies are re-created under
`team.training.run` with the same anchors (its read is unchanged), and two
`RESTRICTIVE` policies refuse `injured` from the application's role. No existing row is changed. Refuses to run before db/104.
A second paste changes nothing.

**Behaviour the paste and the deploy change.** The Training screen's
navigation is gated by `team.read` (it was `player.development.read`), so
parents, pupils, the team manager and the analyst find it; what they see in
it is what row security already gave them. The CSV export
(`GET /api/export/:resource`) now refuses `skills`, `ratings`, `notes` and
the new development reads with `403 not_exported`; it served the first three
before.

Paste `node tools/bundle-sql.mjs --apply 105` (after 104), then the verify
bundle (§82 is its proof). The summary row "A target is the coach's; the plan
is the side's" should read OK. **Schema first**: the API built with it refuses
to start without db/105 (`expected-migrations.json`); its `targets`,
`training_plan` and `development_since` reads name the new tables.
<!-- ── end db/105 ── -->

<!-- ── db/106: a family reads its side's fixtures, trips and training ── -->
#### A family reads its side's fixtures, trips and training (db/106)

`db/106_reach_side.sql` is REACH group R-A (`docs/design/REACH_parent_pupil.md`
§6.1), Kameel's decision of 2026-10-14 (REACH-D1, "the side only"). Until now
every guardian read every fixture, every trip (with its driver, its pickup and
notes that may name a child) and every training session at her school, and
the browser filtered the list down to her child's side. Now a guardian reads
her child's side's fixtures home and away, the one fixture he is on the team
sheet of when he plays up, their buses at the bus's own school, and their
training; nothing of another side at her school or any other. A pupil reads
his side's, as before, and (Kameel, 15 Oct) a boy playing up reads the one
fixture whose team sheet names him, its toss, umpires and weather, and its
bus, as his guardian does; nothing else of the older side, not its nets, and
nothing of a fixture he was taken off. Nothing is added to a pupil's
self-access. Staff, a school-wide follower, the office and a driver
read what they read. The away side's family and staff now also read the toss,
the umpires, the pitch report, the weather, the playing conditions and the
broadcast setting of their side's away fixture, which were the host's alone.
A link that is pending, ended or revoked reads nothing of the child's side.

**What it does to a live database.** Eight functions (`SECURITY DEFINER`,
`STABLE`, pinned search path; `EXECUTE` revoked from `PUBLIC` and granted to
`scrbrd_app`, and from a managed host's `anon`/`authenticated` where they
exist): the rule, one row at a time (`side_reach`, `fixture_end_reach`,
`fixture_reach`), and the same rule asked once per statement, which is what
the policies call (`my_fixture_ends`, `my_sides`, `my_own_boy` for "the
reader is the boy on the sheet", and the away anchors
`match_away_school`/`match_away_team` beside db/02's home ones). db/41's
`trip_fixture_driver_only()` is replaced in place (same signature and grants:
"a driver who reaches the fixture only as its driver" now asks match_read's
new question). Thirteen read policies are dropped and created again
(`match_read`, `trip_read`, `training_session_read`,
`fixture_publication_read`, `match_result_decision_read` and the eight
satellites' `*_read`), in the paste's one transaction. A trip is read at its
own school's end, and only by someone who reads its fixture, as before. The
file checks every policy's text and the helpers' grants before it commits.
No table, column, row or write policy is touched. A second paste changes
nothing. **One behaviour changes for every school at once, on the paste:**
parents stop seeing other sides' fixtures, buses and nets; paste outside a
match. Cost, on a forty-fixture season: a coach's or the director's fixture
list as before (8–11 ms); a parent of two 34 ms for her list and 100 ms for
her buses, where it was 9 and 47 (db/106's header has the figures).

Paste `node tools/bundle-sql.mjs --apply 106` (after 102, and after 103–105 if
they have shipped; the bundle names the one it needs first), then the verify
bundle (§83 is its proof; the summary row "A family reads its side's fixtures"
should read OK). **Schema first**: the API built with it refuses to start
without db/106 (`expected-migrations.json`), and its `matches` read asks
`my_fixture_ends()` which end the reader is at.
<!-- ── end db/106 ── -->

<!-- ── db/107: the officials register and the grant notes, closed ── -->
#### The officials register is its keeper's; a school's plan is its own (db/107)

`db/107_official_register_closed.sql` is REACH-D5 and the grant-note decision
(Kameel, 14 October 2026). **The officials register** held an umpire's or a
scorer's date of birth, ID number, email and phone, and every enrolled person
at every school, pupils and parents included, could read the table raw; the
API was safe only because one route read a masked view. Now the table is read
by the body that keeps it (`officiating.registry.manage`, platform-wide) and
by an official reading his own row, and by nobody else. Everybody who needs a
name and a grade, to appoint an umpire or to read the register screen, reads
`official_panel()`, which names its columns (name, panel, standing, grade,
how many accreditations, whether he has an account) and never returns a date
of birth, an ID number, an address or a phone. **A school's plan**
(`feature_grant`, with the platform's free-text note) was readable by anybody
enrolled anywhere, so `module_settings` gave one school's note to another's
parents. Now a school's own people and the platform read its rows, nobody
else; which modules are on still resolves for everyone exactly as before.

**What it does to a live database.** Replaces three read policies
(`official_read`, `official_accreditation_read`, `feature_grant_read`); refuses
to run if any is not what db/81 left (or this file's own). Adds three
functions (`app_enrolled_at`, `official_panel`, `official_conflict`): `SECURITY
DEFINER`, `STABLE`, pinned search path, executable by `scrbrd_app` and not
`PUBLIC`. No table, column, row or table grant changes; a second paste changes
nothing. **One behaviour changes on the paste:** a school's coach, director of
sport or principal who opens the officials screen still sees the panel and
its grades, and no longer receives a date of birth or contact for anybody
(they already arrived empty through the API); a parent or pupil asking the
modules read about another school gets no grant row.

Paste `node tools/bundle-sql.mjs --apply 107` (after 102, and after 103–106
where those have shipped; the bundle names the one it needs first), then the
verify bundle (§84 is its proof). The summary row "The officials register is
its keeper's" should read OK. **Schema first**: the API built with it reads
`official_panel()` and `official_conflict()` and refuses to start without
db/107 (`expected-migrations.json`).
<!-- ── end db/107 ── -->

<!-- ── db/108: a pupil is a pupil of a side ── -->
#### A pupil is a pupil of a side (db/108)

`db/108_player_team_scoped.sql` is REACH-D4 (Kameel, 14 October 2026: "player
becomes team-scoped (a CHECK, like coach). Yes."). A pupil's `player` role
with no team reached every side at his school: every sheet, post and bus
list. A new CHECK, `role_assignment_player_team_scoped`, makes a live `player`
role name a side, as db/01's has always made a coach's; and the one door
every grant passes (`role_request_grant_as()`) takes a pupil's side from the
roster when nobody named one, or refuses by name (`team_required`).

**FIRST, with Kameel's yes: `tools/sql/fix-player-without-team.sql`.** On 14
October production and the demo database each held exactly one live `player`
role with no team: the seeded test account `spectator@example.invalid`, not a
pupil. db/108 refuses to run while one exists ("Nothing was changed"), and it
does not change live data itself. The fix file ends that one role
(`active = false`; the row, its dates and its provenance stay, and the account
can be given the role again with a side). It ends only the account it names,
and stops without changing anything if it finds a team-less `player` role on
any other account, or on an account linked to a pupil on the roster: a pupil
is given a side by the office, not ended. Paste it in the SQL Editor, read its
notice ("ended 1 team-less player role(s)…") and the empty result under it,
then paste db/108. On a rebuilt database (the seed now puts that account on
the 1st XI) the fix file finds nothing and says so.

**What db/108 does to a live database.** Adds one CHECK constraint
(`NOT VALID`, then `VALIDATE`, under a lock with a ten-second `lock_timeout`;
ended roles are exempt, since an ended role reaches nothing and is never
reactivated). Re-emits `role_request_grant_as()` (db/92) with one block,
md5-guarded; same signature, rights and settings. No row is inserted, changed
or deleted; a second paste changes nothing. Paste outside a busy hour: the
lock is held for the length of one table scan of `role_assignment`.

Paste `tools/sql/fix-player-without-team.sql` (with Kameel's yes), then `node
tools/bundle-sql.mjs --apply 108` (after 107), then the verify bundle (§85 is
its proof). The summary row "A pupil is a pupil of a side" should read OK. The
API needs nothing new from it: a refusal comes back as `team_required`, which
the request, enrolment and register routes already answer in words.
<!-- ── end db/108 ── -->

<!-- ── db/109: account lifecycle slice 3, a child's links ── -->
#### A child's links, and the reason for an ending (account lifecycle slice 3, db/109)

`db/109_guardian_link_ending.sql` is slice 3 of `docs/design/ACCOUNT_LIFECYCLE.md`
(§4; D11–D14, Q8, Q10, Q13). Every ending of a guardian link is now recorded in
a new table, `guardian_link_ending`, with a kind and, when a person ended it,
the reason: the office revoking one (`custody`, `family_left`, `guardian_asked`,
`office`, with a reason of ten characters or more), a guardian role ended
(`role_ended`, the role's reason), or the boy leaving school (`majority` when
his parents keep the link until his birthday, `left_school` when he left as an
adult; no reason, no actor). The office and its auditors read it; the guardian
never does, and the DSO reads only the kind and the date, inside an open
concern. **Nobody reads it platform-wide** (Kameel, 15 October 2026): the
platform administrator and the owner's key read a child's links and the ending
reasons only inside a live support session at that school (db/22), as the role
the session lent them, and the read is logged under the session. The same
holds for ending one: a platform-wide caller is refused `not_permitted` by
`guardian_link_revoke()` unless a support session is live at that school. The guardian is told in one notice: "Your link to a child at {school}
ended on {date}. The school office can say why; the platform does not." Never
the child's name, never the reason. What a revoked link takes with it is the
existing rules', unchanged: his name off public pages until another guardian
answers (db/47), the health consent through it (db/60), her lift seats (db/70).

New routes: `POST /api/players/:id/guardians/:link/revoke { kind, reason }`, and
the office's read `GET /api/read/child_links?playerId=…` (every link of a child,
in every state; `user.role.assign` or `guardian.link.manage` at the school,
never platform-wide outside a support session there; every read logged). The old `POST /api/players/:id/guardians/revoke
{ guardianId, note }` still works, now through the new door (kind `office`
unless one is sent; the note is the reason, so it needs ten characters).
Squad → a pupil → Edit Profile gains a Family links panel.

**What it does to a live database.** Adds the table, its indexes, its read
policy and a RESTRICTIVE one (`guardian_link_ending_not_platform`), three functions (`guardian_link_revoke(uuid, text, text)`,
`guardian_link_ending_notice_is_mine(uuid)`, the trigger function
`role_assignment_ending_links()`), one trigger on `role_assignment_ending`, and
a notification read policy (`notification_link_ended`). Re-emits db/62's
`guardian_links_close_on_leaving()` and `guardian_links_reopen_at_school()` and
db/57's `safeguarding_family()`, each md5-guarded against the body in place.
**Takes EXECUTE on db/08's `guardian_link_revoke(uuid, uuid, text)`** from
`PUBLIC`, the application and a managed host's API roles: the function stays
(nothing is dropped), but only the owner can call it. No row is inserted,
changed or deleted; links revoked or dated out before the paste have no ending
row and read "no reason recorded". A second paste changes nothing.

Paste `node tools/bundle-sql.mjs --apply 109` (after 103, and after 104–108 if
they have shipped; the bundle names the one it needs first), then the verify
bundle (§86 is its proof; the summary row "A link's ending is the office's to
read" should read OK). **Schema first**: the API built with it refuses to start
without db/109 (`expected-migrations.json`). Between the paste and that API,
the old API's revoke answers "not permitted" and changes nothing; everything
else works.
<!-- ── end db/109 ── -->

<!-- ── db/110: the coach's draft plan, changed and thrown away ── -->
#### A draft plan is its author's to change or delete (db/110)

`db/110_plan_drafts.sql` puts Kameel's decision of 15 Oct 2026 into the
database:
- A plan that was never sent can be changed and deleted by its author.
- A withdrawn plan can be changed and sent again, but never deleted.
- A plan out with the side is not changed in place; it is withdrawn first.

Withdrawing a plan makes it its author's draft again, so `news_post` gains
`first_sent_at`, the date a plan was first sent. The trigger stamps it, it is
never taken from the caller, and it is never cleared. Existing plans are
dated from `published_at`, or, for a plan already withdrawn, from its first
notice. The trigger `news_post_plan_drafts` refuses two things:
- A change to a live plan's words or urgency (`news_post_plan_sent`).
- A change to a plan by anybody but its author (`news_post_plan_author`),
  whichever door the change comes through.

`news_plan_discard(post)` is the only way a plan is deleted: by its author,
and only for a plan never sent. The application still holds no `DELETE` on
`news_post`. A withdrawn plan's first sending stays in its retracted notice
(db/91), and sending it again writes a new notice, so both versions are kept.

**What it does to a live database.**
- Adds one column, with no table rewrite.
- Dates the existing plans: it updates `first_sent_at` alone, which no notice
  trigger reads.
- Adds one trigger (`CREATE OR REPLACE TRIGGER`) and two `SECURITY DEFINER`
  functions with a pinned search path. `news_plan_discard` is executable by
  `scrbrd_app` only; the trigger's function by nobody.
- Changes no policy or grant, and writes or changes no notice. Nothing is
  dropped. A second paste changes nothing.

Paste `node tools/bundle-sql.mjs --apply 110` after 103 (and after 104–109
if they ship with it), then the verify bundle (§87 is its proof). The summary
row "A draft plan is its author's to change or throw away" should read OK.

**Schema first.** An API built with it refuses to start without db/110
(`expected-migrations.json`). It serves `POST /api/news/:id/edit` and
`POST /api/news/:id/delete`, and its `news` read returns `wasSent` and
`urgency`. The coach's tab offers the following on his unsent plan:
- **Change it** on any unsent plan.
- **Delete**, asked once, on a plan never sent.
- **Send again** on a withdrawn plan.
<!-- ── end db/110 ── -->

<!-- ── db/111: the physio's injury record, its reviews and her worklist ── -->
#### The physio records and reviews an injury (db/111)

`db/111_injury_review.sql` is GA-I19 slice A, with slice C's SG-12 injury half
(`docs/design/GA-I19_medical_review.md`, decided 8 Oct; Q0 and Q2 confirmed
15 Oct). Until now a physio could read every injury at her school and write
none of them. Now she records an injury through `injury_record()` and reviews
it through `injury_review_record()`. Each review is a dated `injury_review`
row with the state it left the injury in (phase, restriction, return date,
next review, note). A trigger applies it to the `injury` row, and
`notify_injury()` sends its notices exactly as before. A trigger also derives
`player.fitness`. `injury_worklist()` is her list of reviews due, and nobody
without `medical.write` gets a row of it. A severe injury, or one where
emergency services were called, sends the school's DSOs one safeguarding
notice that names no child and no diagnosis, once per injury. The legal basis
is the guardian-link consent (the information officer, Q2), so nothing here
asks for health-monitoring consent.

**What it does to a live database.** `injury` gains five nullable or
defaulted columns (`recorded_by`, `emergency_services`, `next_review_on`,
`recurs_injury_id`, `dso_notified_at`) and a unique key on
`(id, player_id, school_id)`. No stored row is rewritten. `injury_masked` is
rebuilt with db/09's five masks and four new ones. `injury_review` is
created behind RLS, with the generated policies, a masked view, a RESTRICTIVE
cut that hides it from support sessions, and the pad guard. The application
**loses INSERT, UPDATE, DELETE and TRUNCATE on `injury`** and on
`injury_review`, so the two functions are the only writers. Nothing in the API
wrote `injury` before; the seed and the walks write it as the owner. The new
functions are `SECURITY DEFINER` with a pinned path, except the worklist,
which runs as the caller. The application may call the two doors, the
worklist and the family check, and `PUBLIC`, `anon` and `authenticated` may
call none of them. No capability is added. Existing rows that were already
severe send no notice. The file checks itself and refuses to commit if
anything above is not so. Running it a second time changes nothing.

Paste `node tools/bundle-sql.mjs --apply 111` after 103 (it needs db/57's
safeguarding notice policies, db/60's `still_at_school()` and db/89's
notification contract, all long shipped), then the verify bundle (§88 is its
proof). The summary row "The physio records and reviews an injury" should
read OK. **Schema first**: an API built with it refuses to start without
db/111 (`expected-migrations.json`). Its new routes are `POST /api/injuries`
and `POST /api/injuries/:id/reviews`, and its new reads are `injury_reviews`
and `injury_worklist`, all behind the Injuries module. The `injuries` read
also returns the new columns, masked by tier, and `left_on` / `left_school`
(the day the boy left the injury's school, from `injury_left_on()`, which
runs as the caller); `injury_reviews` returns `is_recording` (the review
`injury_record()` wrote at the recording).
<!-- ── end db/111 ── -->

<!-- ── db/112: a moved pupil follows his new side; a boy playing up reads his match's balls ── -->
#### A moved pupil follows his new side (db/112)

`db/112_assignment_follows_side.sql` is SR-1 of `docs/design/SEASON_ROLLOVER.md`
(§1.2, §8; Kameel decided its questions on 15 October 2026, as recommended),
with the playing-up ball log (Kameel, 15 October 2026: yes).

**What was wrong.** A pupil's side is stored on his `player` row and again on
his `player` role. Moving him (`POST /api/players/:id/team`, or the CSV
import) changed only the first, so after a move he kept reading his **old**
side's fixtures, plans, nets and bus as one of its players, and none of his
new side's, while his parent read the new side.

**What it does.**
- A new trigger on `player`, `player_assignment_follows_side`, runs when a
  boy's side changes. Every live `player` role of **his own accounts** (his
  account's `player_id`, or a verified self-access link naming him) at his
  school follows it. The old role is **ended** (kept, stamped with who moved
  him and when) and a new one is made on the new side. db/01 forbids
  re-pointing a role, so it is ended and made again rather than edited. A
  move to **no side** ends the role and makes none: a live `player` role never
  names no side (db/108's CHECK). A guardian's, a coach's and every other role,
  and every link, are never touched. Nobody is sent a notice.
- **A one-time correction**, in the paste: any live `player` role that
  disagrees with the boy's side today is put right by the same rule. Its
  NOTICE names each one ("corrected N boy(s): ended …, opened …") or says
  "nothing to correct". On the seed it finds nothing: R Pillay's role is on
  his side, and spectator@'s account is no boy's. **Production's count is
  unknown until the paste: read the NOTICE and keep it.** A second paste
  finds none.
- `ball_event_read` gains a fourth branch, `my_own_sheet_fixtures()`: a boy
  playing up (on an older side's sheet, not withdrawn, at his own school's
  end) reads that match's balls, as he already reads the fixture (db/106).
  Not another match of the older side's; a withdrawn boy reads none. db/100's
  three branches and `my_child_fixtures()` are unchanged, so a parent reads
  what she read before.

**What it does to a live database.** Six new functions, all `SECURITY
DEFINER` with a pinned path: five that only the owner may call (the trigger's
`player_assignment_follows_side()`, `player_assignment_carry()`,
`player_own_accounts()`, `player_assignment_disagreements()`,
`player_assignment_correct()`), and `my_own_sheet_fixtures()`, which
`scrbrd_app` may call and `PUBLIC` may not. One trigger on `player`.
`ball_event_read` is dropped and made again with the fourth branch, guarded:
the file stops if the policy in place is not db/100's. The correction locks
`role_assignment` (`SHARE ROW EXCLUSIVE`, ten-second `lock_timeout`) for one
block. No table, column, index, table grant or capability changes. db/01,
db/08's history trigger, db/108's CHECK and `role_request_grant_as()` are
not touched. The file checks itself. A second paste changes nothing.

Paste `node tools/bundle-sql.mjs --apply 112` after 111 (it needs db/100,
db/106 and db/108), read its NOTICE, then the verify bundle (§89 is its
proof). The summary row "A moved pupil follows his new side" should read OK.
**Schema first**: an API built with it refuses to start without db/112
(`expected-migrations.json`). The API itself needs nothing new: the move
route writes `player.team_code` as before, and the trigger does the rest.
<!-- ── end db/112 ── -->

<!-- ── db/113: a correction takes back what it falsified ── -->
#### A voided ball withdraws the notices it caused (db/113)

`db/113_correction_retracts_notices.sql` is GA-I36 slice A2 with
NOTIFICATIONS slice S5. Before it, a fifty reached on a ball later voided kept
its "Fifty for D Erasmus" notice for ever: the scorecard said 46 and the
side's Notices said fifty. The same was true of a hundred, a five-for, a
hat-trick, a career mark and a bowling-directive breach. Now a void (the pad's
undo or an approved amendment) re-asks each notice its ball could have caused.
A notice that no longer holds is withdrawn through db/89's
`notification_retract()`: it leaves every list, opens as a stub, and one
notice, "A notice was withdrawn", goes to exactly the people who had the
original. A breach that no longer holds is hidden from the workload screens
and from `workload()`'s count, and the row is kept. A mark that is reached
again returns in place. It is the same notice with its figure brought up to
date, and nothing new is sent. A void, or a released held ball, also drops
the fixture's public page from the cache at commit.

**What it does to a live database.** It adds two columns to `bowling_breach`
(`retracted_at` and `notice_id`), one to `milestone_notice` (`notice_id`), one
RESTRICTIVE read policy on `bowling_breach`, three triggers on `ball_event`
(two on a void, and `public_data_changed` on a void or a released ball), and
five functions, none of them callable by the application. It restates
`milestone_notify()`, `bowling_breach_watch()` and `workload()` (db/60's, with
one line added). It backfills the two `notice_id` links where exactly one
notification matches, and the output names the counts. Nothing is retracted
on the paste: a notice standing on a ball voided before it stays as it was.
Nothing is dropped. A second paste changes nothing.

Paste `node tools/bundle-sql.mjs --apply 113` after 89 and 91 (it calls
db/89's `notification_retract()`), then the verify bundle (§90 is its proof).
The summary row "A correction takes back what it falsified" should read OK.
**Schema first**: an API built with it refuses to start without db/113
(`expected-migrations.json`). No route or screen changes. Notices already
shows withdrawn rows and stubs (S1).
<!-- ── end db/113 ── -->

<!-- ── db/114: when a result becomes official ── -->
#### A result becomes official when a second person confirms it (db/114)

`db/114_official_result.sql` is slice S1 of `docs/design/OFFICIAL_RESULT.md`
(Kameel approved D1–D14 and Q1–Q8 on 8 October 2026, as recommended). Before
it, nothing could honestly be called official: a finished match had a status
and a result read off the log, and "Looks right" only hid a banner on one phone.

**What it does.**
- A result is **official** when a confirmation names the log's current head
  (`max(seq)`) and the result's current hash, and no dispute stands on it.
  The confirmation is stored. "Official" is never stored: it is read off the
  row every time, so any correction (an approved amendment, a released held
  ball, a late ball, a decision, a status change) makes the result
  **provisional** again by itself. Three triggers stamp when and why it lapsed,
  take back the "Official result" notice silently (`superseded`) and tell both
  sides once, at medium, that the result was reopened. The organiser is told
  too: the competition's scope where it has an organising school, otherwise
  each `competitionadmin` appointed with no school, by name.
- **Who confirms.** For a league or cup fixture, the organiser:
  `result.confirm` and `competition.manage` at the competition's organising
  school (its `competitionadmin`, never that school's own director of sport
  or principal, who would otherwise sign off his own side's win), or, for a
  competition with no organising school, a `competitionadmin` appointed with
  no school (Q1). A competition's frozen conditions may say
  `results.confirmed_by = home_school` or `either_school` instead. For a
  friendly, the home school's director of sport or principal. The home
  school's confirmation stands alone when the away side is not on SCRBRD (Q8).
  The confirmer is never a hand on the log: not its scorer, not the requester
  or approver of an applied correction, not the releaser of a held ball, not
  the typist or confirmer of a scorebook import (`you_wrote_this_log`, D5).
- **Disputes.** Within `results.dispute_days` (7 by default, Q2), either
  school's director or principal, or the organiser, may dispute a confirmed
  result with a note. Staff then read "Under review". The public and families
  read "Provisional" (Q3). The organiser clears it; for a friendly, a holder at
  either school who did not dispute it. The confirmer may withdraw his own
  confirmation within the window (Q5). An abandoned match with no ball bowled
  may be confirmed (Q6). Nothing waits for the word: the table, progression,
  careers and honours read the log as before (D10). The table now says how
  many of its results are provisional.

**What it does to a live database.** One capability, `result.confirm`
(catalogue row; held by `superadmin`, `directorofsport`, `principal` and
`competitionadmin`). Two playing-condition keys (`results.confirmed_by`,
`results.dispute_days`, table part, no platform default, so no document
changes). One table, `match_result_confirmation`, empty, with its generated
read policy and a pad guard. The application may read its plain columns
only, never who confirmed or disputed and never a note, and may write
nothing. A guard trigger: a row is never changed but to stamp it, once per
stamp, and never deleted except with its match. Four triggers: one each on
`ball_event` (per statement), `match_result_decision` and `match` (status),
plus `public_data_changed` on the new table. Thirty new functions with a
pinned path, all `SECURITY DEFINER` but the guard (which runs as its caller,
as db/69's does). Seven are the application's
(`match_confirmable`, `match_result_confirm`, `match_result_dispute`,
`match_result_dispute_clear`, `match_result_confirmation_withdraw`,
`match_official_state`, `results_to_confirm`). The rest are nobody's to call.
It restates three reads, each dropped and made again because its columns
change: `public_match_result()` gains `official` and `official_at`;
`competition_standing_rows()` (db/73's body, otherwise exactly) and the view
`competition_standing` gain `provisional_results`; and
`public_competition_standing()` gains it too. Their grants are restated as
db/69 and db/71 gave them. No existing row is changed. The file refuses a
wrong base: it needs db/113, db/89's `notification_retract()`, db/71's public
result and db/73's table. It checks itself. A second paste changes nothing.

Paste `node tools/bundle-sql.mjs --apply 114` after 113, then the verify
bundle (§91 is its proof). The summary row "A result is official when a
second hand confirms it" should read OK. **Schema first**: an API built with
it refuses to start without db/114 (`expected-migrations.json`). The API gains
six routes (`GET /api/matches/:id/official`, `POST /api/matches/:id/confirm`,
`POST /api/matches/:id/dispute`, `POST /api/results/disputes/:id/clear`,
`POST /api/results/confirmations/:id/withdraw`, `GET /api/results/to-confirm`).

**Setup step for the pilot (A7): the pilot league needs an organiser account,
or nothing in it can become official.** Every league result stays
"Provisional", which is true, until somebody holds `result.confirm` for the
league. Do one of these:
1. **Recommended (Q1).** Appoint the league's organiser as `competitionadmin`.
   If the pilot competition has an organising school (`competition.school_id`),
   make the assignment at that school. If it has none, as the seeded "KZN
   Schools T20 League" has none, make the assignment with no school. That
   person then confirms every league result, and clears disputes.
2. **If there is no organiser to appoint**, publish a conditions version for
   the competition that sets `results.confirmed_by` to `either_school` (or
   `home_school`) with its source. Fixtures fixed under it are then confirmed
   by the schools' directors of sport or principals. Fixtures already fixed
   keep the document they were fixed with. Do not widen a role instead.

Friendlies need nothing: the home school's director of sport or principal
confirms them.

**Worth knowing (no action).**
- `results.confirmed_by` and `results.dispute_days` sit in the conditions'
  table part, so the organiser's re-fix of a played match's table figures
  (`match_conditions_refix_table()`) can change who may confirm it, and its
  window, after it was played.
- A side re-pointed on the match row (its school or team changed) moves the
  result's hash without a lapse stamp, because no trigger watches those columns.
  "Official" stays right: it is derived from the head and the hash on every
  read, so the result reads provisional at once; only the audit's "when and
  why" is missing. The next confirmation stamps the old row first.
- Only a void that `scoring_amendment` names as an approved amendment's
  `applied_key`, or a released ball with its accepted quarantine row, counts
  as a two-hand change after a seal. What a void's payload says counts for
  nothing, because the pad can write it.
<!-- ── end db/114 ── -->

<!-- ── db/115: a family's consents are the family's ── -->
#### A family's consents are the family's (db/115)

`db/115_family_consents.sql` is REACH group R-B (O5, O6), with Kameel's two
decisions of 16 October 2026. **The passport consent** (a family naming the
school a boy's record may travel to) was readable by everybody at the
receiving school who could read any player there: its coaches, its pupils and
every parent. Each saw another family's child, by name, and the school his
record was going to. Now the family reads it, and the office of the school it
names (the principal and the school administrator: `guardian.link.manage`).
The receiving coach no longer reads the consent row. He still opens the boy's
passport once it has been granted, exactly as before (`passport()` is
unchanged). **The scouting decision** (whether accredited scouts may see a
boy) was readable by everybody holding `player.profile.read` over him, which
included every pupil on his side. Now the family reads it, the office at his
school, and his own side's coach (the coach, the assistant coach and the
director of sport, through `player.development.read`). His team-mates, other
sides' coaches, the team manager, scorers, the physio and scouts read nothing.

**What it does to a live database.** It replaces two read policies
(`passport_consent_read`, `player_scouting_consent_read`) and comments them,
and refuses to run if either is not what db/08 left (or this file's own). No
table, column, row, function or grant changes. The write policies are
db/08's, and the closing check proves it. A second paste changes nothing.
**One behaviour changes on the paste:** a receiving school's coach who opens
Settings → Passport now sees no consents, and the screen says the list
belongs to the family and the office. A pupil sees his own scouting decision
and no team-mate's.

Paste `node tools/bundle-sql.mjs --apply 115` after 114 (the bundle names the
one it needs first), then the verify
bundle (§92 is its proof). The summary row "A family's consents are the
family's" should read OK. **Schema first**: the API built with it refuses to
start without db/115 (`expected-migrations.json`). No route changes; the
Settings Passport and scouting cards say plainly whose list it is.
<!-- ── end db/115 ── -->

#### Who reads a child's data (db/116)

`db/116_readers_privacy.sql` builds the decisions of
`docs/design/READERS_child_data.md` §7 that need SQL: Kameel's sixteen calls
of 21 October 2026, and two findings of that day's red-team audit (A1, A5).
Each narrows who reads a piece of a child's data to the people whose job
needs it, and logs the reads that remain sensitive.

**What it does to a live database.** It replaces read policies and functions,
adds two capabilities (`discipline.side.read`, `competition.discipline.read`)
and the `compromise` notice kind, and withdraws three role grants. It refuses
to run unless the database is the one it was written against (its section 0),
and a second paste changes nothing. No table is dropped and no row deleted.
**What people notice after the paste:**
- **Reasons stay with the act.** Why an account was disabled, why a role or a
  parent's link was ended, and why a ball was amended are read by whoever may
  do that act. `audit.read` (the director of sport among others) keeps the
  access log and the audit screen, not the reasons.
- **A boy who has left** (Q3): his old school's physio no longer reads his
  injuries. The office and his family still do; re-enrolment reopens it.
- **Conduct** (Q5, Q10): a coach reads his own side's discipline records,
  every read logged; a league reads only its own fixtures' records, logged
  in the child's school's log. No parent reads a disciplinary record.
- **A pupil's own "no"** to his name in public counts from twelve (Q7).
- **A concern about the other school's boy** (Q11) goes to that boy's DSO;
  the reporter's DSO is told one exists, with no name.
- **The transport coordinator** (Q12) reads emergency numbers only on a
  trip he runs, on its day, each read logged.
- **A pupil who scores** (Q13) reads the sheet (names, order and styles of
  the boys named), not either school's roster, honours or records.
- **A boy's ID number** (Q16) is no longer readable through his own link.
- **The passport** (A1) no longer carries skill ratings or who gave them, and
  only his family, a coach or the office at his school, or the office or a
  coach at a school his family named, opens it.
- **The principal** reads an injury's status and nature again (Q9).

Paste `node tools/bundle-sql.mjs --apply 116` after 115, then the verify
bundle (§93 is its proof). The summary row "Who reads a child's data" should
read OK. **Schema first**: the API built with it refuses to start without
db/116 (`expected-migrations.json`).
<!-- ── end db/116 ── -->

<!-- ── db/117: a family keeps the season of the side a boy was on; a move voids his seats ── -->
#### A family keeps the side's season, and a move voids his seats (db/117)

`db/117_rollover_dated_side.sql` is S2 of `docs/design/SEASON_ROLLOVER.md`
(SR-2 and SR-4; Kameel's D1 and Q2 of 15 October 2026). It follows db/112.

**What was wrong.** Every read a family has of a side's rows asked "is this
the boy's side **now**". On the day the school moved a boy from U14A to U15A,
his mother lost U14A's whole season (the fixtures she watched, their
scorecards, balls, buses, nets, posts and plans) and gained U15A's whole
past, which she never had a child in. A seat on a lift to a fixture of the
side he had left stayed booked.

**What it does.**
- **His side on the row's day.** `side_on(player, school, day)` reads his
  dated memberships (db/08's `team_membership`). A fixture, its satellites,
  its ball log and its buses are dated by the fixture's day; a nets session
  by its own day; a team post by when it was published; a plan by its
  fixture's day. Today is a day like any other, so a reader with no move
  reads exactly what she read before. A boy who joins a side does **not**
  thereby read its fixtures from before he joined (Q2). The sheet branches
  (a boy named to play) are unchanged.
- **The moved boy himself** reads his old side's season (fixtures, balls,
  buses, nets), asked at his own side. He also reads its team posts and
  plans dated within his time on it (Kameel, 22 October 2026). That is one
  new permissive read, `news_post_read_old_side`, through
  `news_own_old_side()`: the reader is the boy himself, the side is one he
  has **left** (a closed membership row), and the post's day falls inside
  his time there. A team-mate, his family (who already read them by the
  side rule) and a boy who joined the side later gain nothing from it.
- **The import dates a new boy's first side** (Kameel, 22 October 2026).
  The players file has an optional `joined_on` column. Blank, a boy new to
  the books joins his side on the school season's start (1 January), so a
  squad loaded in March does not hide its families January's fixtures. With
  a date, he joins on that day (never a day still to come). A boy already
  on the books whom the file moves is dated today, as before. The add route
  is unchanged.
- **No membership begins before this season's start** (Kameel, 22 October
  2026). A guard on `team_membership` (`team_membership_floor`, before
  insert) checks every membership row a person's write opens, whichever
  door wrote it (the move route's backdate, the import's `joined_on`, the
  add route), against `membership_joined_floor()`: the school season's
  start, 1 January. A day before it is refused with a message naming the
  day and the floor (the move route answers 422 `invalid_move`; the import
  refuses the row on its line). Rows the owner writes with nobody signed in
  (the seed's dated rows, a backfill) are not refused. Existing rows are not
  touched.
- **SR-4.** A trigger on `player`, `player_move_voids_seats`, runs when a
  boy's side or school changes. Each live seat (requested, invited or
  confirmed; never a boarded one) of his on a lift to a fixture of the side
  he left, dated **after** the move's day and still to come (a backdated
  move leaves a lift already driven alone), that he no longer reaches (not
  his new side's, and he is not on its sheet) is voided. The driver is told
  "a seat was withdrawn" (never why); the family is told the seat was
  withdrawn because he is no longer on that side; the lone-passenger rule is
  asked of the offer. The CSV import runs it too.
- Staff, a pupil through his `player` role, a spectator, the office and a
  driver read exactly what they read before.

**Existing rows.** No row is written. But a boy typed in or imported after
his season began has a first membership dated the day of the typing (db/98
dates the pilot's to 15 January; the import and the add route do not).
After the paste, his family no longer reaches, by the side, that side's
fixtures dated before that day; the sheet still gives every fixture he was
named on. The remedy is to type the boy in dated. Boys imported after this
paste are dated from the season's start.

**What it does to a live database.** One index on `team_membership`
(`player_id, school_id, joined_on DESC`; not built `CONCURRENTLY`, so the
table is locked for the build, which is a moment on a school's rows). Thirteen
new functions: `sa_date()` (anyone may call it, as `sa_today()`),
`side_on()`, `side_day()`, `side_reach_on()`, `news_post_day()`,
`news_plan_reach(uuid,text,date)`, `my_own_side_fixtures()`,
`news_own_old_side()`, `import_joined_on()`, `membership_joined_floor()`,
`membership_floor_refusal()` (all for `scrbrd_app`, none for `PUBLIC`),
and two triggers' functions, `player_move_voids_seats()` and
`team_membership_floor()` (their owner's alone), with their triggers on
`player` and `team_membership`. One new permissive read policy on `news_post`,
`news_post_read_old_side`.
`side_reach()`, `my_fixture_ends()`, `my_child_fixtures()`,
`news_plan_reach(uuid,text)`, `news_team_notice_reach()`,
`news_notice_reach()` and `plan_author_name()` are replaced in place,
signatures and grants kept. `my_sides()` changes its result, so it and
`training_session_read` are dropped and made again in the same transaction.
`ball_event_read` is dropped and made again with a fifth branch, guarded:
the file stops if the policy in place is not db/112's. `news_post_plan_side`
and `news_post_team_side` are altered in place, every clause kept, with the
old-side branch added. No table, column, row, capability or write policy
changes; db/01, db/09, `app_can()`,
db/08's and db/112's triggers and `lift_my_sides()` are not touched. The
file checks itself. A second paste changes nothing.

Paste `node tools/bundle-sql.mjs --apply 117` after 116 (it needs db/96,
db/100, db/101, db/103, db/106 and db/112, and db/70's and db/76's lift
doors), then the verify bundle (§94 is its proof). The summary row "A
family keeps the side's season" should read OK. **Schema first**: an API
built with it refuses to start without db/117 (`expected-migrations.json`).
The move route writes `player.team_code` as before, and the trigger does
the rest. The players import, deployed with this, asks `import_joined_on()`
before each row, so it needs db/117 in place.
<!-- ── end db/117 ── -->

<!-- ── db/118: names, login emails, retirements and bowler changes ── -->
#### Names, login emails, retirements and bowler changes (db/118)

**Live on both databases, 29 Oct 2026, pasted from f051a656cf25091b4f4e982d053a80e72eeb6108 and matched against the reference.**

`db/118_privacy_followups.sql` carries Kameel's answers of 22 and 28 October
2026 to that week's red-team (READERS_child_data, the decisions of 28 Oct).
Five rules, in four functions; nothing widens a read. **The public news scan
reads every part of a name:** the stored surname and each word of the full
name of two letters or more, whole-word and case-blind, for the post's school
and every school it has a fixture with in the twelve months before or the
three after; the author and the school's publishers are told which word of
their own post matched (`news_public_word()`), never which boy. **A pupil's
login email is the office's:** `app_user_email_seen()` answers it to the pupil
himself and to holders of `guardian.link.manage` at his school (the office and
the principal) only. **A retirement's reason, a mid-over bowler change's
reason and a Law 41 suspension's ground stay at the boy's own school:**
`ball_event_payload_seen()` masks them for any other reader, and for a
platform-wide one. **The league reads its own competitions' conduct records
and no others:** `competition_discipline_records()` (db/116's) is re-created to
refuse a platform-wide caller and a competition nobody organises.

**What it does to a live database.** Functions only: `news_public_hits()`,
`news_public_names()` (db/83's, its grants kept: none),
`news_public_word()`, `app_user_email_seen()`, `ball_event_payload_seen()`
(definers executable by `scrbrd_app` alone, never `PUBLIC` nor a managed
host's `anon`/`authenticated`) and `competition_discipline_records()`
(db/116's grants kept). No table, column, row, policy or other grant. It
refuses to run without db/22's `app_is_platform_wide()`, db/61's
`competition_organiser()` and db/116's `competition_discipline_records()`, or
if that function's body is neither db/116's nor its own; a second paste
changes nothing. **What moves on the paste:** a news post naming a boy by his
surname or one word of his name is refused at approval; finance and
sponsorship (and the director of sport) read a pupil's account with no email;
the other school's families and spectators read a retirement as "not out" and
a bowler change with no reason.

**The pilot's league account reads nothing here yet.** The pilot's league
account (seed `a5510000-…021`) is held platform-wide, so its conduct-records
view and the retirement reasons return nothing until it is re-scoped to its
organising school. That is intended (Kameel's 28 Oct decision: "Only its own
competitions: refuse a platform-wide caller").

Paste `node tools/bundle-sql.mjs --apply 118` after 117, then the verify
bundle (§95 is its proof). **Schema first**: the API built with it refuses to
start without db/118 (`expected-migrations.json`). The events read
(`GET /api/matches/:id/events`), the `users` and `accounts` reads and the news
approval go through the new functions; the CSV exports follow
`packages/policy/src/exports.mjs` (the roster without its masked columns, and
the fixtures; nothing else leaves as a file).
<!-- ── end db/118 ── -->

<!-- ── db/119: his family means a link live today ── -->
#### His family means a link live today (db/119)

**Live on both databases, 29 Oct 2026, pasted from 53aa7771eb1c4801d7fcbc40882076ed9ec4b784 and matched against the reference.**

`db/119_family_of_live.sql` re-creates `is_family_of()`, the family's way into
a boy's passport consents and (with db/115) his scouting decision, and the
family's way to open his passport. It used to ignore every date: a parent
whose link had ended (he left school after eighteen, db/62; or the office
ended it) still read and wrote his passport consents. Now the assignment and
the link must both be live today, tested exactly as `app_can()` tests them,
and a scoring pad's session is never anybody's family. The function's
`search_path` is pinned, and `EXECUTE` is taken back from `PUBLIC` (and from
`anon` and `authenticated` on Supabase) and given to `scrbrd_app`.

**What it does to a live database.** One function replaced and its grants
narrowed. No table, column, row or policy. It refuses to run if the function
in place is not db/08's (or its own). db/111's refusal (a physio who is the
boy's mother may not record his injury) does not move: it stands on its own
wider test, which the file checks. A second paste changes nothing. **One
behaviour changes on the paste:** a parent whose link to a boy has ended no
longer sees his passport consents or opens his passport. A live family sees no
difference.

Paste `node tools/bundle-sql.mjs --apply 119` after 118, then
the verify bundle (§96 is its proof). The
summary row "His family means a link live today" should read OK. **Schema
first**: the API built with it refuses to start without db/119
(`expected-migrations.json`). No route changes.
<!-- ── end db/119 ── -->

<!-- ── db/120: alerts a person may switch off ── -->
#### Alerts a person may switch off (db/120)

**Live on both databases, 29 Oct 2026, pasted from b8a54fbff24d177cdca89745dea7a15aa43b6655 and matched against the reference.**

`db/120_notification_prefs.sql` is NOTIFICATIONS slice S4 (D20, D21), as
Kameel decided it on 7 October 2026. **A person may stop an alert reaching
his phone** for a kind of notice (notices from the school and the side,
milestones and honours, fixtures moved or cancelled, availability questions,
lift seats), and a parent for one of those about one of his children. It is
his own setting and nobody else's: no role, no office and no administrator
can set it for him, and a row about a child is accepted only from that
child's verified family. **Safety and welfare notices, notices about a
person's own account, injuries and breach notices can never be switched off**,
and anything urgent always reaches the phone. **It quiets the phone only:**
every notice still appears in Notices, on the badge and in a parent's list of
things to do. **A pupil's alerts wait between 21:00 and 06:00** (South African
time) and arrive at six; urgent ones come through at any hour. SCRBRD sets
those hours, not the school and not the pupil.

**What it does to a live database.** It adds one empty table
(`notification_pref`) with row security on and three policies (the person's
own rows; a child only through `is_family_of()`), no delete, and two functions
that answer for the caller alone (`my_alert_choices()`, `my_push_quiet_hours()`).
No other table, column, row, policy or grant changes. It refuses to run
before db/116 and db/119 (whose `is_family_of()` asks that a parent's link
be live today), and a second paste changes nothing. **Nothing changes on a
phone at the paste:** the push worker that reads these settings is slice S3
(built 23 Dec 2026, db/202, and switched off); the settings are kept and shown,
and apply once `PUSH_DELIVERY` is on.

Paste `node tools/bundle-sql.mjs --apply 120` after 119 (the bundle names
the one it needs first), then the verify bundle (§97 is its
proof). The summary row "Alerts a person may switch off" should read OK.
**Schema first**: the API built with it refuses to start without db/120
(`expected-migrations.json`). It serves `POST /api/notifications/prefs` and
`GET /api/read/my_notification_prefs`, and Settings → Me gains "What reaches
your phone".
<!-- ── end db/120 ── -->

<!-- ── db/121: the Laws audit of 28 October 2026 ── -->
#### The Laws audit's fixes (db/121)

**Live on both databases, 29 Oct 2026, pasted from 95061ee7824eb0a66e0cf2631bc5ffeb0dfa76d2 and matched against the reference.**

`db/121_laws_audit.sql` is the SQL half of the scoring fixes Kameel decided on
28 October 2026 (`audit/AUDIT_scoring_laws_2026-10-28.md` §6). The fold moved
first (`packages/scoring`); this file makes every SQL reader agree with it
again. **A run out going for a second bye** (F5): the bye is a bye, not the
striker's run and not the bowler's. **A four or a six is a boundary** (F7): four
all run, or runs with overthrows, are the runs and no boundary (the pad's new
"Runs, not a boundary"). **The free hit follows a front-foot no-ball only**
(Q2), and a delivery that does not count in the over leaves it for the next
(F11). **A chase ended on the umpires' par, ahead of it, is won by the runs it
is ahead** (F10), not by wickets. **An amendment re-judges who faced** (F4):
when an older ball is voided, the batter the fold puts on strike for each later
ball of the innings is the one every career reads, not the pad's stamp.

**What it does to a live database.** It replaces `ball_runs_off_bat()`,
`ball_runs_to_bowler()`, `ball_on_free_hit()`, `match_result_compute()`,
`player_batting_since()`, `opposition_squad()`, `public_match_log()`,
`public_shot_sectors()`, `milestone_retract()` (db/113's, its hold check
moved into `milestone_recheck()`) and the views `player_batting_career`,
`player_batting_by_season` and `ball_event_live`, each with its columns,
owner and grants as they were; adds `ball_boundary()`, `ball_gives_free_hit()`,
the table `ball_event_rejudged` (read under its ball's own policy, never by a
pad credential, no write grant), its one door `scoring_amendment_rejudge()`
(which names only a batter of the innings with a player row, and then re-runs
the milestone notices on the re-judged log: a fifty it takes away is taken
back, one it makes is noticed "after a correction.") and `milestone_recheck()`
(granted to nobody). It refuses to run unless each object is what the earlier
file wrote or this file's own (its section 0: a function by its body, a view
by the md5 of its definition), and a second paste changes nothing. No row is
rewritten. **What moves on the paste:** a stored wicket off the ball after a
waist-high no-ball or a beamer, which was saved as a free hit, now stands; a
bowler's dismissal just after a delivery marked not in the over that followed
a no-ball is now saved; a chase won ahead of par reads "by N runs" and, if its
result was confirmed (db/114), it lapses to be confirmed again (its hash
changed). The pad has stored each no-ball's kind since 27 September 2026, so
a database may hold the first two, and the rule is not date-gated (Kameel's
decision). **An amendment approved before this paste is not re-judged** until
the next amendment on its match.

**Run the precheck first, and stop if it returns any row.** Paste
`tools/sql/laws121-precheck.sql` into the SQL Editor as the database's owner:
one SELECT, it writes nothing. It lists each match holding a stored
dismissal the free-hit rule moves (`now_stands`, `now_saved`), by fixture
date, school and side, with no names. **No rows: go on. Any row: do not paste
db/121; take the rows to Kameel.** db/99 §98 runs the same query and proves a
seeded database holds none.

Paste `node tools/bundle-sql.mjs --apply 121` after 120, then the verify
bundle (§98 is its proof). The summary row "The Laws audit's fixes" should read OK. **Schema
first**: the API built with it refuses to start without db/121
(`expected-migrations.json`): its amendment route calls
`scoring_amendment_rejudge()`, and its public log serves `boundary`.
<!-- ── end db/121 ── -->

<!-- ── db/122: four decisions of 29 October 2026 ── -->
#### A lapsed consent, a pupil's email, the particles, the school's day (db/122)

`db/122_lapsed_consent_and_doors.sql` carries four decisions Kameel made on 29
October 2026. **"The consent lapses when the link that gave it ends."** A
passport consent or a yes to scouts counts only while the parent (or the boy)
who gave it still holds a live link to him: once that link ends, the school
the family named stops opening his record and scouts stop seeing him. The
consent stays on his record, shown as lapsed, and his family (the boy himself
at eighteen) can give it again. **"Close both doors, and add-role uses the
account id."** A pupil's login email no longer reaches the director of sport
through the Requests list, the Claims list or an account's sign-ins: only
the office and the principal read it, as elsewhere since db/118; People's
"Add role" now names the account, so she can still add a role to a pupil's
account. **"Skip them, as the three-letter ones are skipped."** The public
news check no longer refuses a post for the words de, du, le, la, da or di
alone; a two-letter first name is still caught. **"The school's day (SAST),
everywhere."** A move typed with no date is dated by Johannesburg's day, not
the database's (UTC), so a move between midnight and two is no longer dated
yesterday. **"Let a boy of eighteen record his own scouting yes or no."** From
his eighteenth birthday a pupil decides for himself, on his own account,
whether scouts may see him; until then it stays his parent's or guardian's.
**"Under eighteen, only his guardian; at eighteen, he does it himself."** The
same for his passport: a pupil under eighteen no longer names a school for his
own record; his parent or guardian does, on a link with processing consent on
record (two new RESTRICTIVE write policies on `passport_consent`, and
`passport_consent_writer_ok()`). **After the read-through (29 Oct, 21:15),
each as recommended:** a consent a boy named for himself while under eighteen
lapses; under eighteen he may still withdraw one; a link granted afresh does
not bring a lapsed consent back (a corrected end still does); and a pupil's
Google claim and sign-in code are the office's and the principal's alone, so
the director of sport is told so rather than answering one, and "Issue a code"
names the account by its id.

**What it does to a live database.** It replaces `passport_open()`,
`scouting_candidates()`, `scouting_consent_set()` (now the application's alone,
no longer PUBLIC's), `role_requester()`, `pending_claims()`,
`account_sign_ins()`, `pending_claim_confirm()`, `pending_claim_decline()`,
`news_public_hits()`, `player_team_membership_log()` and
`player_move_voids_seats()`, each with its owner, grants, SECURITY DEFINER and
pinned search path as they were; adds one rule to `login_code_issue()`, its
grants untouched; and adds `consent_giver_live()` (granted to nobody),
`passport_consent_in_force()` and `scouting_consent_in_force()` (the
application's). It refuses to run unless each function in place is the
earlier file's or its own (md5 of its folded body), and a second paste
changes nothing. No table, column or row changes, and two policies are added;
production holds only test data. **What moves on the paste:** a named school stops opening a
passport, and a scout stops seeing a boy, wherever the consent's giver's link
has already ended or no giver is on record (only an owner's seed writes
none); a pupil's address reads blank to the director of sport on those three
lists, and she can no longer confirm or decline a pupil's Google claim or
issue his code; a news post held back only by a two-letter particle passes
its next check; moves already recorded keep their dates.

Paste `node tools/bundle-sql.mjs --apply 122` after 121, then the verify
bundle (§99 is its proof). The summary row "A lapsed consent, a pupil's
email, the school's day" should read OK. **Schema first**: the API built with
it refuses to start without db/122 (`expected-migrations.json`): its
`passport_consents` and `scouting_consent` reads select the two in-force
functions. `POST /api/users` also takes `{ userId, role, schoolId }`, and
`POST /api/passport/consent` withdraws a lapsed consent naming the same
school before it writes the new one; `POST /api/passport/consent/:id/withdraw`
answers 403 when it withdrew nothing; and `POST /api/auth/invite` also takes
`{ userId }`.
<!-- ── end db/122 ── -->
<!-- ── db/123: a side's notices reach the side ── -->
#### A side's notices reach the side (db/123)

`db/123_reach_notices.sql` is REACH group R-E (O-N), as Kameel decided it on
14 October 2026. **A notice to a side that names no child** — "team sheet
published", "training moved", "result reopened", a knockout's side changed,
an injury availability line — **now reaches that side only**: its staff, its
players, school-wide staff, a spectator the office admitted, and the parents
of boys on it. Until now every parent at the school read every side's. A
notice about a child still reaches his family; a notice to one person still
reaches him alone; school notices, safeguarding notices and a post's notice
(db/101's) are unchanged. **The side is the one on the notice's day**
(Kameel, 29 Oct: "Keep the ones from when he was in that side"): a boy who
moved, and his parents, keep his old side's notices from while he was on it
and not the ones after; his parents do not gain the new side's earlier ones.
**A boy playing up and his parents get that match's notices** (Kameel, 29
Oct: "Yes: he and his parents get that match's notices too"), and nothing
else of the side he plays up for. Only the boy himself gains a notice by it.

**What it does to a live database.** Two read questions
(`notice_follows_side()`, `notice_side_read()`), one RESTRICTIVE read policy
on `notification` (`notification_follows_side`) and one PERMISSIVE
(`notification_read_side`: the moved or playing-up boy himself, whom db/09's
read asks at the wrong side), and `notification_report()` (db/101's)
re-emitted in place with both, so a parent of another side who is handed a
side notice's id is told it is not there. No table, column or row changes;
db/09's read policy is not touched. It refuses to run before db/117 (the
dated `side_reach_on()`, `news_own_old_side()`) or on a
`notification_report()` that is not db/101's, and a second paste changes
nothing. **What a parent sees changes at the paste:** Notices and the badge
lose other sides' notices.

Paste `node tools/bundle-sql.mjs --apply 123` after 121 (and after 122 where
it is in the same paste list), then the verify bundle (§100 is its proof).
The summary row "A side's notices reach the side" should read OK. **Schema
first**: the API built with it refuses to start without db/123
(`expected-migrations.json`). No route or screen needs it to work; the
screens read what the server gives.
<!-- ── end db/123 ── -->

<!-- ── db/124: the union passport ── -->
#### The union passport (db/124)

`db/124_union_passport.sql` carries Kameel's decisions of 29 October 2026:
**"CSA Schools/Provincial Union will be able to access a child's full
passport"**, **"With his guardian's consent, as the receiving school's is"**,
and **"Named selectors and the schools cricket manager only, every read
logged."** A family names the boy's provincial union or CSA Schools on the
same passport consent it names a school on (under eighteen his guardian; from
eighteen the boy himself, db/122), and may take it back at any time. The
union's named selectors and its schools cricket manager, a new role (Union
Selector) appointed at the union by its principal, then open his passport,
and nobody else at the union does: a competition organiser opens nothing, nor
does the union's office. Every such read is recorded, and his family sees who
at which union looked, and when, under the consents in Settings → Passport.
His public profile does not change. Two consent rules change with it
(Kameel, 30 October 2026): a consent a boy gave for himself counts only if he
was eighteen on the day he gave it, and a guardian's consent does not come
back when a boy returns to school after his guardians' links ended while he
was away (the family gives it again); an end date the office corrects still
brings a consent back. **After the red-team (Kameel, 30 Oct 2026, 11:06, all
as recommended):** no route can ask whether a passport is open without the
read being recorded; a selector who is also the boy's parent, coach or
school office reads as that, and is not listed as a union reader; the list
keeps the reader's name and role as they were when he looked, even if his
account is later renamed or deleted; a family can name a school, his own
provincial union or CSA Schools, and the screen offers nothing else (a club
or an academy is refused, in words, until Kameel decides on them); and a
union's principal may appoint himself its selector, his reads then listed
under his name.

**What it does to a live database.** It adds the capability
`passport.union.read`, the role `unionselector` (its two capabilities, and
who appoints it) and a scope trigger on `role_assignment`; one new table,
`passport_union_read` (row security on, no privilege for the application;
the reader's name and role copied in, his account id kept with `ON DELETE
SET NULL`); the application's new definers `institution_is_union()`,
`passport_consent_recipient_ok()`, `passport_recipients()` and
`passport_union_reads()`, and six internal functions granted to nobody. It
replaces `passport_open()` (now granted to nobody: `passport()` and
`passport_name()` call it as their owner), `passport()` and `passport_name()`
(now VOLATILE, logging a union read), `passport_consent_in_force()`,
`consent_giver_live()` and `role_words()`, each with its owner, SECURITY
DEFINER and pinned search path as they were; and adds two RESTRICTIVE
policies on `passport_consent`. It refuses to run unless each function in
place is the earlier file's or its own (md5 of its folded body), and a second
paste changes nothing. No column of an existing table and no row of
anybody's changes; production holds only test data. **What stops counting on
the paste:** a passport consent a boy gave himself while under eighteen; a
guardian's consent given before the boy came back to school after his
guardians' links had ended while he was away; and a consent naming a club,
an academy, a league or an association, which no longer opens his record to
that institution. Each reads as not in force (the screen says why), and his
family names a school again.

Paste `node tools/bundle-sql.mjs --apply 124` after 123, then the verify
bundle (§101 is its proof). The summary row "The union passport" should read
OK. **Schema first**: the API built with it refuses to start without db/124
(`expected-migrations.json`): its `passport_union_reads` and
`passport_recipients` reads call the new definers, its `passport_consents`
read asks `passport_consent_recipient_ok()`, and `POST /api/passport/consent`
asks it first (answering `not_his_union` or `not_a_school`). Not to be
pasted before Kameel's review.
<!-- ── end db/124 ── -->
<!-- ── db/152: the ball log's reads ask once a match ── -->
#### The ball log's reads ask once a match, not once a ball (db/152)

`db/152_ball_log_read_per_match.sql` is a speed fix with no change to who
reads what. Every career, season, milestone, best, record, spell and
live-score read goes through `ball_event_live`, and each of its scans of the
log ran `ball_event_read` on every ball, so a career read took seconds at
3 000 balls and minutes at a pilot season's size. `ball_event_live` now runs
as its owner, behind a security barrier, and asks the policy's own conditions
once a match. A caller row security does not apply to (the owner's definers,
the triggers) reads every ball, as before. `ball_event`'s policies are
unchanged and still guard every direct read of the table.

**It fails closed.** The conditions it restates are pinned twice:
- the text pin (`ball_log_text_pinned()`): every SELECT policy on
  `ball_event`, `match` and `ball_event_rejudged`, and the view itself, by
  the md5 of its text with only whitespace normalised;
- the live pin (`ball_log_pinned()`, asked by the view on every read): the
  catalogue rows of those policies and of the view (oid, xmin and the md5 of
  the stored expression), the policies' kind and roles, and the view's
  options and owner, against the fingerprint `ball_log_repin()` recorded when
  the text pin held.

Any `CREATE`, `ALTER` or `DROP POLICY` on those three tables, a re-created
view, or an `ALTER VIEW` of its options or owner breaks the live pin at once,
even in the transaction that re-pinned. From then on the view reads exactly what
the reader's own `SELECT` of each table returns: correct, and as slow as before
db/152, until the view is re-stated for the new policies. The verifier says so
(§9, §126). **After a restore into a new database** (new catalogue xmins) the
view also reads that way. To bring the speed back, the owner runs
`SELECT ball_log_repin();`. It re-pins only if the text pin holds, and
otherwise names what differs.

**When to run `SELECT ball_log_repin();`** (as the owner, in the SQL editor):
- after a restore into a new database, or a Supabase pause and restore;
- after a major Postgres upgrade (if it refuses, the new server's deparse
  differs: re-take the pins in a migration first);
- after anything re-runs `pad_scope_guard_install()` (db/50) or otherwise
  drops and re-creates a SELECT policy on `ball_event`, `match` or
  `ball_event_rejudged`, even with the same text: put the call at the foot
  of that migration.

**Unpinned means correct but slow.** Every reader still reads exactly what
the tables' policies allow; every career, milestone, best and live-score read
pays a row-security scan of the whole log, seconds at a pilot season's size.
`GET /api/health` reports `"ball_log_pinned": true` or `false` (`null` when
the database is unreachable). Check it after every paste, restore and upgrade;
`false` on match day is the cue to re-pin.

**The text pins are Postgres 16's deparse.** On a server whose deparse
differs by more than whitespace the paste refuses to run and names the
policy. Re-take the pins on that version first; nothing is half-applied.
Checked on 17.6 (production) and 17.11 (the demo), 12 Nov 2026: every pinned
policy hash and db/121's view hash match the file, so the guard passes.

**Grants (Supabase).** `ball_event_live` is SELECT for `scrbrd_app` and
nothing else. PUBLIC, `anon`, `authenticated` and `service_role` are revoked
where they exist, and so are all eight functions and `ball_log_pin` (PUBLIC
does not reach Supabase's roles). The application may call every function but
`ball_log_repin()`, which is the owner's, and has nothing on `ball_log_pin`. Supabase's security advisor will flag this
view as `security_definer_view` (lint 0010). That is expected and is this
design: **do not "fix" it by setting `security_invoker` back on.** That would
put the per-ball cost back, and §9 and §126 would go red.

**What it does to a live database.** It adds:
- one table, `ball_log_pin` (one row, the fingerprint; row security on, no
  policy, no privilege for the application);
- eight functions: `ball_log_norm()`, `ball_log_policies_unpinned()`,
  `ball_log_text_pinned()` and `ball_log_fingerprint()` (catalogue reads, as
  the caller), `ball_log_pinned()` and `ball_log_repin()` (definers, for the
  pin row), and `ball_event_visible_ids()` and
  `ball_event_rejudged_visible_keys()` (the caller's own SELECT);
- `ball_event_live`, re-created with the same columns and rows.

No other table, and no column, row or policy, changes. It refuses to run
unless the view in place is db/121's or its own, or if a policy it states has
changed. A second paste changes nothing.

Paste `node tools/bundle-sql.mjs --apply 152` after 151, then the verify
bundle. §126 is its proof:
- the view row for row against db/121's own definition under row security,
  for every seeded reader;
- on a pad's credential at each school's busiest fixture, at either end;
- in support sessions, and with match's row security lifted;
- with a ball, a void and a re-judged striker planted;
- with a RESTRICTIVE policy added, for the fail-closed path;
- read by a definer of the owner (every live ball);
- with the readers including a pupil whose side ended, a guardian whose link
  is not live, a trip's driver and an away school's coach;
- with a policy altered after a re-pin in the same transaction, and the
  security barrier lifted: each breaks the live pin;
- with no db/152 function and nothing on `ball_log_pin` for PUBLIC, `anon`,
  `authenticated` or `service_role`.

§9 names the view as its one exception. **Schema first**: the API built with
it refuses to start without db/152 (`expected-migrations.json`); it needs
nothing new from it to run.
<!-- ── end db/152 ── -->
<!-- ── db/153: the big screen hides a marked boy's side by position ── -->
#### The big screen hides a marked boy's side by position (db/153)

`db/153_ground_screen_sides.sql` is public by terms, slice 1 (PR #302, merge
84ede520). If any boy on a side is marked (his family has not agreed to public
names), the big screen shows that side by position only. The read returns no
names for that side. It adds `ground_screen_names(match)` (SECURITY DEFINER)
and `ground_screen_sides()`, a wrapper. The route is
`/api/matches/:id/ground-names`.

Pasted on the demo and production, 13 Nov 2026. Hash-checked:
`sha256 28da1a71c35241a4794ced52b7c67fdf5fae3961b63e01e64e3b3cc634e77cd2`,
from commit b88d539a.
<!-- ── end db/153 ── -->
<!-- ── db/154: DRS reviews store while DRS is off ── -->
#### DRS reviews store while DRS is off (db/154)

`db/154_switched_off_records.sql` is the DRS part of the switched-off rule (Kameel, 13 Nov: hidden for the user, still recorded). PR #332, squash 204aad69.
It re-creates only `drs_review_feature_gate()`, so a DRS review row is stored
while DRS is off. Other sports' fixtures stay refused (Kameel, 14 Nov).

Pasted on the demo and production, 14 Nov 2026, on Kameel's word. Hash-checked:
`sha256 b7104f5696211bf2f0bdffcb10a32064188e9a4de14ef5c7f8ae440ec3149207`,
from commit c4b5096b. Production was live on it at 14:46 SAST.
<!-- ── end db/154 ── -->
<!-- ── db/155: public names per surface, shipped dark ── -->
#### Public names per surface, shipped dark (db/155)

`db/155_public_name_surfaces.sql` is public by terms, slice 3 (PR #329, merge
05a92708). A family's "no" can now be per surface (live, card, board), through a
surface column, a 4-argument `public_name_facts()` and per-surface consent. It
ships dark: the new switch `public_name_surfaces` is off and locked to the
platform and hidden from every school, so every public read keeps today's rule.
The old signatures are kept as wrappers, because db/153 calls them.

Pasted on the demo and production, 14 Nov 2026. Hash-checked:
`sha256 bd558badc5aa0d456c377f4399ab7c8a010771165b1db25e26323ae0de84a2ab`,
from commit 3225edda. The switch `public_name_surfaces` is off on both.
<!-- ── end db/155 ── -->
<!-- ── db/156: switched off hidden on the public reads ── -->
#### Switched off is hidden on the public reads (db/156)

`db/156_switched_off_public_reads.sql` (PR #341, head 1f2647aa, merged 15 Nov
through #342's merge commit 148e3083). A switched-off feature is hidden on the
public reads: officials are named on the overlay only while Officials is on; the
overlay serves nothing while Broadcast is off; the sponsor's board leaves while
Sponsors is off; a DRS review stored while its school had DRS off is not shown
to the other school.

Pasted on the demo and production, 15 Nov 2026, on Kameel's go. Hash-checked:
`sha256 d29c67e490df8a06bb993e69d0ab8894edcbea19fe79c73f8ccce1bf7dbcb80f`,
from commit a3a3101c.
<!-- ── end db/156 ── -->
<!-- ── db/157: Supabase's API roles reach nothing of ours ── -->
#### Supabase's API roles reach nothing of ours (db/157)

`db/157_managed_api_roles.sql` (PR #342, merge commit 148e3083, merged 15 Nov).
Supabase's API roles (`anon`, `authenticated`, `service_role`) and PUBLIC reach
nothing SCRBRD owns in schema public; `scrbrd_app` was given explicit grants. It
is Kameel's "both" of 14 Nov, beside his own Data API switch-off in Supabase's
dashboard, which is still to do.

Pasted on both databases, 15 Nov 2026. Hash-checked:
`sha256 57ea0012552facfc54be26bdc6672ce893a1a17b6ac8235a604481cfb29bc6ef`,
from commit 114d2803.
<!-- ── end db/157 ── -->
#### Officials hidden from signed-in readers while Officials is off (db/166)

`db/166_officials_signed_in_reads.sql` (PR #348, merge 3cdcbc9c; SCRBRD-144).
Pasted on the demo and production, 19 Nov 2026. Hash-checked:
`sha256 571b79833a5434ddf3365ab548e79c440be605569cec41ca5a8203aabe6927de`.
<!-- ── end db/166 ── -->
#### The platform key's reads are logged for the school (db/167)

`db/167_owner_key_logged.sql` (PR #362, merge 118e9841): platform controls
slice 6a. Pasted on the demo and production, 19 Nov 2026. Hash-checked:
`sha256 6832597ef3f132195973f9748a049bfca25b99968c03751c3fd3368c77acec0b`.
<!-- ── end db/167 ── -->
#### A pupil's claim and the under-18 basic view (db/168)

`db/168_pupil_claim_basic_view.sql` (PR #364, merge a5a2f173): SCRBRD-140
Migration A. Pasted on the demo and production, 20 Nov 2026, from 5954f838.
Hash-checked:
`sha256 7c80311d0d67f811b3717c0d70024a7e19993b746a52262170482fc15abcebd2`.
Recorded in `db/SHIPPED.sha256` by #371 (df071d36).
<!-- ── end db/168 ── -->
<!-- ── db/169: "Allow his own sign-in", and the gate ── -->
#### "Allow his own sign-in", and the gate (db/169)

`db/169_pupil_signin_gate.sql` (PR #376, `claude/wip-hm-b`; SCRBRD-140 honesty
model, Migration B, on Kameel's answers of 18 and 20 Nov). A pupil under 18
reads his own page only while a yes is in force: a guardian's "Allow his own
sign-in", or the office's record that the signed consent form is on file.
Pasted on the demo and production, 25 Nov 2026, from 7a93c9a6, after the
read-only count (0 accounts closed on either). Before it, on each database:

1. `db/168` is pasted first (`--apply`'s predecessor check and db/169's §0
   both refuse otherwise).
2. Run `psql "$DATABASE_URL" -X -f tools/pupil-signin-count.sql` as the owner
   and read every column, not only `would_close`: `no_date_of_birth`,
   `no_consent`, `left_school`, `no_boy_named` and `also_holds_another_role`.
   Kameel sees each account the second and third results list, by id, before
   the paste.
3. Paste it as one transaction, outside a match: the SQL Editor runs
   `--apply`'s script as one implicit transaction, or `psql -1 -v
   ON_ERROR_STOP=1`. It is safe run any other way, and a second paste
   finishes what a stopped one left.
4. After it, `SELECT count(*) FROM app_user u WHERE u.active AND NOT
   pupil_signin_open(u.id);` equals step 2's `would_close`.

Hash to check: `sha256 018d2aea510b97a90503c61e8d45194034b791ccd3623055aea93194ed22f9a0`.
<!-- ── end db/169 ── -->
<!-- ── db/170: Pro mode per fixture ── -->
#### Pro mode per fixture (db/170)

`db/170_fixture_pro_mode.sql` (PR #377, branch claude/wip-promode): the
redesign's question 1. It adds `match.capture_profile`, the fixture's request to
the pad (`full` is Pro mode; NULL asks nothing, and the pad scores one tap a
ball), and `match_capture_request()`, the coach's or the office's door. The
request is fixed once the toss is in. Its proof is db/99 §145.

To paste:

- **Between matches, with no match live.** `ADD COLUMN` and `ADD CONSTRAINT`
  take ACCESS EXCLUSIVE on `match` until the paste commits. While the paste
  waits for that lock (up to its own `lock_timeout`, ten seconds), every read of
  `match` queues behind it, and a live pad's sync stalls for up to ten seconds
  and then retries.
- **Before the API deploys.** `services/api/expected-migrations.json` lists
  170, and the API refuses to start on a database without it.
- **It can be pasted again.** A second paste changes nothing (the dump is
  identical), so a paste that timed out on its lock is simply run again.
- **It doesn't depend on db/169.** Its guard asks for db/02, db/07, db/09 and
  db/157 only. Only its place in `expected-migrations.json` follows 169's.
- It resets `lock_timeout` with its last statement, so a pooled SQL Editor
  connection is handed back as it came.

Pasted on the demo and production, 25 Nov 2026, from c07f97ec.
<!-- ── end db/170 ── -->
<!-- ── db/171: the end of a match, the server's half ── -->
#### The end of a match: the scorer's part, the coach's notice, the pen put down (db/171)

`db/171_slice4_followups.sql` (PR #378, branch claude/wip-s4-followups; redesign
slice 4's follow-ups, DESIGN_DIRECTION Q2 (a), Kameel 20 Nov 2026: "keep the
separation"). The server refuses a finish asked only as the scorer
(`coach_confirms`); whoever may confirm at the home side is told once when a
live fixture's log decides it; and the scorer's end screen puts the pen down
(`scoring_release()`), so the coach's Confirm does not wait out a 90 s lease.
The official result stays db/114's. Its proof is db/99 §146.

To paste:

- **After db/169 and db/170, in that order.** db/169 re-emits `app_can()`, and
  db/171 copies `app_can()`'s live body into `app_can_but_scorer()` at the
  paste, so the copy carries db/169's gate. It fails loudly, changing nothing,
  if the body is not as it expects.
- **As one transaction:** the SQL Editor's single run, or `psql -1 -v
  ON_ERROR_STOP=1 -f`. Statement by statement, its new functions would stand
  executable by PUBLIC until the grants block ran.
- **Not while a match is being finished.** Between the paste and the API built
  with it, a scorer's Finish answers `coach_confirms` through the old API as an
  unworded 422. A match merely live is fine: the three triggers hold their
  tables' lock until the paste commits (well under a second), so a ball write
  waits that long, bounded by the file's ten-second `lock_timeout`; a paste
  that timed out on its lock is simply run again.
- **Before the API deploys.** `services/api/expected-migrations.json` lists
  171, and the API refuses to start on a database without it.
- It can be pasted again: CREATE OR REPLACE throughout and one `CREATE INDEX IF
  NOT EXISTS`. It resets `lock_timeout` with its last statement.

Pasted on the demo and production, 25 Nov 2026, from ee5cbd42. Hash-checked:
`sha256 05e2fa904ea6283f6cffc1c78195abb1df1fde47a70acb6368e2753231bcf40a`.
<!-- ── end db/171 ── -->
<!-- ── db/172: a date of birth, corrected by the office ── -->
#### A date of birth: the office corrects it, every change is recorded (db/172)

`db/172_dob_audited_correction.sql` (branch claude/wip-dob-followup; Kameel,
20 Nov 2026: "The office corrects it; every change is audited", and "Date of
birth should be match with an ID No."). A date of birth that disagrees with the
ID number on his record is refused in the database, whoever writes it through
the application. A recorded date, and an ID number on file, are the school
office's alone to change. Every change to a date is written to
`player_born_change` (before, after, who, when, how, and for a correction its
required reason, Kameel 25 Nov 2026), which the office reads on Edit Profile;
the changes join `audit_log()` as the kind `dob` for its readers (the dates to
a reader of the boy's age, never the reason). The roster import's silent
overwrite is folded into the same rule. Its proof is db/99 §147.

To paste:

- **After db/171.** It needs db/168's `pupil_claim_office()` and re-emits no
  function of db/169, db/170 or db/171. It patches `audit_log()` in place, and
  only over db/148's body (the last to touch it) or its own: anything else
  fails the paste loudly, changing nothing. It matters more once db/169 is in,
  because db/169 opens a pupil's own sign-in by the date on his record.
- **Read its NOTICE.** The paste counts the rows whose date already disagrees
  with their ID number, and names the count, never a boy. Nothing fails because
  of them: such a row stands until its date or its number is next written, and
  then the write must agree. Give the count to the office, which puts each date
  right on Edit Profile to the date its ID number carries. A boy whose ID number
  is the wrong one is a question for Kameel: no route corrects an ID number yet.
- **Then, on the managed host, check the API roles reach nothing new:**
  ```sql
  SELECT * FROM api_role_reach('anon');
  SELECT * FROM api_role_reach('authenticated');
  SELECT * FROM api_role_reach('service_role');
  ```
  Each answers no rows (db/157). This is the one check the local verify cannot
  make.
- **Before the API deploys.** `services/api/expected-migrations.json` lists
  172, and the API refuses to start on a database without it.
- **No roster imports between the paste and the API's deploy.** The API before
  it does not word db/172's refusals, so an import in that window fails on a
  raw name (it fails closed: nothing is written).
- It can be pasted again: CREATE OR REPLACE, `IF NOT EXISTS`, and a `DROP
  TRIGGER IF EXISTS` before each trigger. It takes a short lock on `player` for
  its two triggers (ten-second `lock_timeout`, reset by its last statement); a
  paste that timed out on its lock is simply run again.
- §147's `(definer)` case logs in as the application for a moment, which only a
  superuser login can do. On the managed host it is skipped and says so; it runs
  locally and on CI.

Pasted on the demo and production, 25 Nov 2026, from df3c9433. Hash-checked:
`sha256 273369f0c7f68464f33493b461f24a5ec4562d406dc09a0c36111102a136f68a`.
<!-- ── end db/172 ── -->
<!-- ── db/173: a first date of birth ── -->
#### A first date of birth: the office's when it makes a boy 18; Coming of age (db/173)

`db/173_dob_first_dates.sql` (branch claude/wip-db173-first-dates, on db/172;
Kameel's decisions of 25 Nov 2026, all as recommended). The last change before
Westville's real pupils load. A first date of birth (a new boy, or one with
none) that makes a boy 18 today is the school office's to write
(`born_needs_the_office`), and so is any ID number, first or not
(`id_number_needs_the_office`); the owner with no one signed in is let through,
as before. Every first date is now recorded in `player_born_change`, `was`
empty. The office confirms a date with `player_born_confirm()`, and
`born_unconfirmed(school)` ("Coming of age") lists the boys 18, or 18 within 60
days, on a date no office person wrote or confirmed. The roster import lists
the lines that would make a boy 18: the office commits them on its tick of that
count; anyone else's are left out with one sentence. `pupil_signin_carry_over()`
carries over only own links stamped before db/169's first paste. The seeded
test account (spectator@example.invalid) is no longer let through the sign-in
gate by its id, and its live `player` assignment is ended. Before her "Allow his
own sign-in", a guardian reads what the recognised account typed (its name and
year) and the day the office recognised it (`pupil_signin_account()`, Q3); a
claim held for a safeguarding concern reads as none, and a yes no longer opens
that account. Its proof is db/99 §148.

To paste, in this order:

1. **db/169, then db/170, db/171 and db/172**, each as its own section says.
   db/173 replaces two functions of db/172 and three of db/169 whole, and patches
   `audit_log()` by needle, each only over the body that file left (or its own,
   on a second paste): anything else fails the paste loudly, changing nothing.
2. **db/173 as one transaction:** the SQL Editor's single run, or `psql -1 -v
   ON_ERROR_STOP=1 -f`. Read its NOTICE: the count of the test account's
   `player` assignments it ended (1 where the seeded row is live, 0 where it is
   already ended). It ends them only while that account is
   spectator@example.invalid and names no boy; otherwise it says so and touches
   nothing.
3. **The API that reads it** (`services/api/expected-migrations.json` lists 173,
   and the API refuses to start without it).

- **No roster imports between the paste and the API's deploy.** The API before
  it does not word db/173's two refusals, and does not list the lines that make
  a boy 18, so an import in that window fails on a raw name for any such line
  (it fails closed: nothing is written).
- **Paste first, then load Westville** (RT D4): the carry-over's guard and the
  first-date rule must both be in before the first real roster arrives.
- **After the load**, the office opens School, People: "Coming of age" lists
  each boy 18, or 18 within 60 days, on a date nobody at the office checked
  (`GET /api/schools/:id/coming-of-age`), and "Confirm his date" confirms one
  (`POST /api/players/:id/date-of-birth/confirm`). The owner in the SQL Editor
  reads nothing there (no one is signed in). The office's own import counts as
  checked only for the lines it ticked (Kameel, 26 Nov 2026, Q1).
- **Who runs the load:** the school's office, through Import. A platform
  login is not the office of the school: its lines that make a boy 18 are left
  out. The owner's hand load is recorded as SCRBRD's, and every such boy is on
  Coming of age until the office confirms him.
- It can be pasted again: CREATE OR REPLACE, `IF NOT EXISTS`, `DROP ... IF
  EXISTS` before each constraint and trigger. It takes a short lock on `player`
  and `player_born_change` (ten-second `lock_timeout`, reset by its last
  statement); a paste that timed out on its lock is simply run again.

Pasted on the demo and production, 26 Nov 2026, from aaafcf9f. Hash-checked:
`sha256 97fa4a5e56a738e7a0cf100746bb7dd6e0280ff8e5ba5a2546e77e0d6ac74ed7`.
<!-- ── end db/173 ── -->
<!-- ── db/174: the family list ── -->
#### The family list: a parent the school listed is linked on her verified address and his date of birth (db/174)

`db/174_family_register.sql` (branch claude/wip-db174-family-list; SCRBRD-140's
honesty model, Migration C, Kameel 18 Nov 2026: Q1 (b) switched on per school,
Q2 (a), Q11 (a)). The office lists, in advance, a child from its roster, an
address and a kind (a parent's or guardian's, or the pupil's own). A parent who
signs in with Google at that address, asks to be linked and types his date of
birth is linked at once through the one grant door, her consent pending (she
agrees to the terms before she reads anything of his), where all six conditions
hold and the school is switched on; the office is told, with End role beside
the row. A wrong date uses up every row for her address and reads as no row
does; the office's Requests line says "On the family list. The details did not
agree." A boy under 18 whose own address is listed is recognised by his claim,
and nothing opens. A declined `player` request now tells the DSO, as a declined
pupil claim does. A link the list made may always be ended by the office, even
as the boy's only verified link (Kameel, 25 Nov 2026): `role_assignment_end()`
and the office's revoke, `guardian_link_revoke()`, are re-emitted from their
bodies in place for that one case, and ending it puts her
request back in Requests, marked, to be linked by hand. Every other link keeps
db/08's last-link rule. Its proof is db/99 §149; its walk is
`smoke-family-register`.

To paste:

- **After db/173.** Its guard stops it without db/173's `player_born_confirm()`:
  the list lets a boy of 18 in on the date on record, and db/173 makes a first
  date that makes a boy 18 the office's. It needs db/168's pupil claim, db/169's
  `pupil_signin_after_yes()` and db/92's grant door, and re-emits three
  functions, each only over the body it expects or its own:
  `pupil_claim_send()` (db/168's), `role_assignment_end()` and
  `guardian_link_revoke()` (each as the files before it left it). Anything else fails the paste loudly, changing nothing. It asserts the grant door's callers as
  they now stand (four, by name), so a function added beside them since fails
  it too.
- **As one transaction:** the SQL Editor's single run, or `psql -1 -v
  ON_ERROR_STOP=1 -f`.
- **Off everywhere until a school says yes.** `family_list_links` is a
  feature, off, and the database ignores its platform default: it is on for a
  school only through a `feature_grant` row for that school, written once the
  school has said yes in writing. Until then the list only marks Requests.
- **The date of birth is a bind parameter.** It is never stored or logged by
  SCRBRD, but a host that logs the application's statements logs their
  parameters with them. On the managed host, keep `log_statement` at `none` or
  `ddl` and `log_min_duration_statement` at `-1` for the application's role, so
  no statement of it, and no parameter, is logged.
- **Then, on the managed host, check the API roles reach nothing new:**
  ```sql
  SELECT * FROM api_role_reach('anon');
  SELECT * FROM api_role_reach('authenticated');
  SELECT * FROM api_role_reach('service_role');
  ```
  Each answers no rows (db/157).
- **Before the API deploys.** `services/api/expected-migrations.json` lists
  174, and the API refuses to start on a database without it.
- It can be pasted again: CREATE OR REPLACE, `IF NOT EXISTS`, `ON CONFLICT DO
  NOTHING` and a `DROP TRIGGER IF EXISTS` before its one trigger. It takes a
  short lock on `role_request` for that trigger (ten-second `lock_timeout`,
  reset by its last statement); a paste that timed out on its lock is simply
  run again.

Pasted on the demo and production, 26 Nov 2026, from cc76dd33. Hash-checked:
`sha256 406f9dd8c77b978f8832f928cf3e01698bfa634beaa8354558afa865ec4642c7`.
<!-- ── end db/174 ── -->
<!-- ── db/175: the parent's terms gate ── -->
#### The parent's terms gate: her link reaches her child once she has agreed (db/175)

`db/175_terms_gate.sql` (branch claude/wip-slice5b-terms-gate, on db/174;
redesign slice 5b; Kameel, the board of 18 Nov 2026: "Server withholds his
data until she agrees", and his answers of 20 Nov, all six as recommended).
A guardian's link whose terms are not agreed (`consent_state = 'pending'`)
reaches nothing of that child: no read, no write, no notice. The condition sits
in the link test itself (`app_can()`, its two copies and `is_family_of()`), so
every read, write and policy that asks those closes with it, and in the few
readers of her link that do not (her alert choices, her health-consent list,
"Allow his own sign-in", her own public-name and health answers). A withdrawn
link keeps reading (Q1); a link agreed under an older version keeps reading
(Q2); a link the office stamped agreed from a signed form counts (Q3). What
stays open: the terms, `my_terms_due()` (her waiting links, the child's name and
school, nothing else), agreeing through `guardian_consent_record()`, raising a
concern, the DSO card and the DSO's notice to her. Notices about him are held
from her, so never pushed, and read once she agrees (Q4). Every agreement and
withdrawal is now kept in `guardian_terms_record`, append-only. Its proof is
db/99 §150; its walks are `smoke-guardian` and `smoke-browser-read` (N6).

What it does to the links already there: **no link changes state.** From the
statement after the paste, every parent with a live, verified guardian link at
`consent_state = 'pending'` sees the "Read the terms" card for that child and
nothing else of his until she agrees in the app. That includes every parent
linked through a role request granted by the office (the grant door leaves the
link pending) and every parent the family list links (db/174). Links at
`granted` or `withdrawn` are untouched. The paste records each guardian link
that already says anything of the terms in `guardian_terms_record` once, as
found.

To paste (Q5: slice 5 live first, the school writes to families, the office
chases, then Kameel's word):

- **Count first, on that database, as the owner:**
  `psql "$DATABASE_URL" -X -f tools/terms-gate-count.sql`. Counts only, no
  names: `would_close` by school is who the paste closes. Read every column,
  and `pupil_yes_on_unagreed` (should be 0). Run it again after the paste.
- **After db/174** (and db/173, db/171, db/169). It re-emits nine bodies, each
  only over the body it expects (as db/169, db/171 and db/174 left them) or
  its own: `app_can()`, `app_can_but_player()`, `app_can_but_scorer()`,
  `is_family_of()`, `my_alert_choices()`, `my_health_consents()`,
  `pupil_signin_my_link()`, `public_name_consent_set()` (seven arguments) and
  `health_monitoring_consent_set()`. Anything else, or a mix of the two, fails
  the paste loudly, changing nothing. Run it as the schema owner; it refuses
  any other role.
- **As one transaction, outside a match:** the SQL Editor's single run, or
  `psql -1 -v ON_ERROR_STOP=1 -f`. Re-emitting `app_can()` waits on every
  statement reading through it, and the trigger and the policies lock
  `assignment_subject` and `notification` (ten-second `lock_timeout`, reset by
  its last statement); a paste that timed out on its lock is simply run again.
- **Then, on the managed host, check the API roles reach nothing new:**
  ```sql
  SELECT * FROM api_role_reach('anon');
  SELECT * FROM api_role_reach('authenticated');
  SELECT * FROM api_role_reach('service_role');
  ```
  Each answers no rows (db/157).
- **Before the API deploys.** `services/api/expected-migrations.json` lists
  175, and the API refuses to start on a database without it. The API's
  `my_children` read now asks `my_terms_due()`, which only db/175 makes.
- It can be pasted again: CREATE OR REPLACE, `IF NOT EXISTS`, policies made
  only where missing, and the carry-over into the record only for links not
  yet on it.
- **The way back, tested before the paste:** `tools/terms-gate-rollback.sql`,
  as the owner, `psql -1 -v ON_ERROR_STOP=1 -f`, only on Kameel's word. It puts
  the nine bodies back to the ones db/175 replaced (each held to its md5, all
  or none) and drops the two notice policies; it keeps the agreement record,
  its trigger and `my_terms_due()` (the API asks it), so the API keeps running.
  Safe twice; a later paste of db/175 puts the gate back on. It lifts the
  server's gate, not the app's, and after db/176 it undoes db/176's test too:
  see db/176's paste card.

Pasted on the demo and production, 26 Nov 2026, from 954e80a2. Hash-checked:
`sha256 84de5b81cf952f2a11e18e446cab9c1688e6371cb813ffe6234c5ab81c699e5c`.
<!-- ── end db/175 ── -->
<!-- ── db/176: a pupil's sign-in and his date of birth, followed up ── -->
#### A pupil's sign-in and his date of birth, followed up; the terms gate's test said plainly (db/176)

`db/176_signin_and_dob_followups.sql` (branch claude/wip-db176-redteam-leftovers,
on db/175, which is live). Each change rests on a rule Kameel has decided
(named in the file):

- **The sign-in gate reads a claim that waits** (Kameel, 18 Nov 2026, Q5; 20
  Nov, A): an account whose pupil claim is with the office or recognised (held
  for a safeguarding concern too), and that is not yet a roster boy's, is
  closed, whatever role it holds. A guardian's yes opens it through the claim,
  as before. A claim the office declined, or took back as "not him", closes
  nothing.
- **The grant door names the boy:** a scorer's or a side's role (coach,
  assistant coach, team manager, or any role named for a side) for such an
  account is granted only once it is a roster boy's own; otherwise
  `pupil_needs_his_roster_row`, nothing written. People and Requests say it in
  words.
- **Who asked** (the map's rule 7; the family list's condition 4):
  `role_request.asked_by`, a new empty column, names the one whose yes opened
  his own sign-in; the decider is the office person acting then, or the one
  who recognised his account while that person still holds the right
  (`family_may_link_for()`). Otherwise nothing is granted (`recogniser_lapsed`):
  her yes stands, she is told the office will finish it, the office's claims
  list reads "a parent's yes is in" with Open his account, and its queue counts
  the accounts waiting (`pupil_accounts_waiting()`, no name). The audit log says
  such a grant came on a yes, and who recognised him.
- **His own guardian at the office** (Kameel, 26 Nov 2026, Q7): an office
  person who is the boy's guardian gives her yes as a guardian's, by Allow. It
  opens his account only on another person's decision: the one who recognised
  him, if that is someone else and still holds the right, or another office
  person's Open from the claims list (`own_child` until then; she is told
  another person at the office opens him). She may still record "The signed
  consent form is on file" for her own son; it opens him only on another
  person's decision, the same way.
- **The terms gate's test said plainly** (Kameel, 20 Nov 2026, Q1): db/175's
  nine gate bodies and `my_terms_due()` read a guardian's link as agreed when
  it is `granted`, or `withdrawn` with the time she agreed; never "not pending".
  The API's `my_children` and the session's `live_subjects` ask the same.
  The record of agreements (`guardian_terms_record`) lets its own foreign keys
  cascade and empty a name's id, and nothing else. The notice policy holds
  every notice about a child she waits to read, the system's own included.
- **The links a correction dated** (the re-dating design §3.2, Q4):
  `born_links_to_review(school, player)` lists each guardian link whose end
  date a since-corrected date of birth set, ended links included; nothing is
  changed. Edit Profile draws the boy's under the correction, and
  `GET /api/schools/:id/date-of-birth/links` gives the school's (the office
  alone).
- **The log's dates stay at his school** (§3.5; the map, A2; Kameel, 26 Nov
  2026, Q4): `audit_log()` shows a change's dates only while the boy is still
  at the school of the change and has not left it (`player_departed_from()`,
  db/116). After he leaves, moved or not, the event and who made it stay.
- **"Record it": three refused tries a day** (Kameel, 26 Nov 2026, Q2): each
  try at a missing date of birth that the database refuses is recorded in the
  new `player_born_refusal` (who, which boy, whether his school's office,
  when; never the date). After three in the school's day from anyone but his
  school's office, no try is taken for him until the next (`born_tries_used`,
  429). The office's own are recorded and not counted. RLS on, no policy, no
  privilege; `player_born_tries_left()` and `player_born_refused()` are the
  route's doors, each asking `player.profile.manage` of the caller.

The API, with it: the roster import answers anyone but the office in one
sentence for a date on a boy already on the roster, whatever is on his record,
except a line carrying the date on his record as the caller may read it, which
passes and writes nothing (Q2: a roster file can be sent again);
the guardians import answers anyone but the office in one sentence for every
address it cannot use (R4); no import route passes a Postgres `detail` on.
The links list says how a parent gets a link back until the list can reopen
one (Q3). Its proof is db/99 §151 (and §150's notices case); its walks are
`smoke-csv`, `smoke-guardian-import` and `smoke-dob-gaps` (the three tries).

To paste:

- **Count first, on that database, as the owner** (counts only, no names).
  Expected: no rows, and 0.
  ```sql
  -- Who the sign-in gate closes that holds a role today.
  SELECT c.school_id, count(DISTINCT c.user_id) AS would_close
    FROM pupil_claim c
    JOIN role_assignment a ON a.person_id = c.user_id AND a.active
                          AND (a.valid_until IS NULL OR a.valid_until > sa_today())
   WHERE c.state IN ('with_office', 'recognised')
     AND NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = c.user_id AND u.player_id IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM role_assignment s JOIN assignment_subject g ON g.assignment_id = s.id
                      WHERE s.person_id = c.user_id AND s.active AND g.relationship = 'self')
   GROUP BY c.school_id;
  -- Guardian links the terms gate's plain test closes: withdrawn, never agreed.
  SELECT count(*) AS withdrawn_never_agreed FROM assignment_subject
   WHERE consent_state = 'withdrawn' AND consent_at IS NULL
     AND relationship IS DISTINCT FROM 'self' AND relationship IS DISTINCT FROM 'enquiry';
  ```
  A row of the first, or a count above 0 of the second, is a person who loses
  reach at the paste: read it with the school's office first.
- **After db/175** (and db/174, db/173, db/169). It replaces
  `pupil_signin_open()`, `pupil_signin_after_yes()` and
  `guardian_terms_record_append_only()` whole; patches `role_request_grant_as()`,
  `audit_log()` and `pupil_claims()` by needle;
  creates `player_born_refusal` and its two doors; re-emits db/175's nine gate
  bodies and `my_terms_due()` from the catalog; and replaces the notice policy
  `notification_terms_gate`. Each only over the body the file before it left,
  or its own on a second paste; the nine move together or not at all.
  Anything else fails the paste loudly, changing nothing. Run it as the schema
  owner; it refuses any other role. A later paste of db/169, db/173 or db/175
  then stops at its own guard, changing nothing.
- **As one transaction, outside a match:** the SQL Editor's single run, or
  `psql -1 -v ON_ERROR_STOP=1 -f`. Re-emitting `app_can()` waits on every
  statement reading through it; the new column's foreign key takes a short
  lock on `role_request` and `app_user`, the new record's on `player`; the
  policy, on `notification`
  (ten-second `lock_timeout`, reset by its last statement). A paste that timed
  out on its lock is simply run again. No existing row is changed.
- **Before the API deploys.** `services/api/expected-migrations.json` lists
  176, and the API refuses to start on a database without it.
- It can be pasted again: CREATE OR REPLACE, `ADD COLUMN IF NOT EXISTS`,
  `CREATE TABLE IF NOT EXISTS`, and each needle and the policy skipped where
  this file's text is already in place.
- **The terms gate's way back, after this file:** `tools/terms-gate-rollback.sql`
  undoes this file's test on the nine first, then db/175's, so they end as the
  bodies db/175 replaced; it drops `notification_terms_gate` and the DSO's
  policy and keeps the rest of this file. To put the gate back: paste db/175,
  then db/176. **It does not undo the app's half:** the API from db/175 on
  draws a waiting child's card from `my_terms_due()` and leaves him out of
  `my_children` and `live_subjects`. To give parents their screens back as well,
  deploy the API from before db/175's (PR #404); an older API runs on a database
  ahead of it (`services/api/schema-guard.mjs`).

Pasted on the demo and production, 26 Nov 2026, from 46b31b63. Hash-checked:
`sha256 518725205d9070b3985a59a004d330c0b5dd7fb258bb6969e44a72f1930343b8`.
<!-- ── end db/176 ── -->
<!-- ── db/177: a boy born on 29 February, on a team sheet ── -->
#### A boy born on 29 February can be put on a team sheet (db/177)

`db/177_feb29_birthdays.sql` (branch claude/wip-db177-feb29, on db/176,
which is live). Kameel, 26 Nov 2026 (22:42): "count and fix".

- **The fault:** the squad's age check (`match_squad_age_eligible()`, db/08)
  built his birthday in the match's year with `make_date()`, which raises
  `date field value out of range` (22008) for 29 February in a year without
  one. So he could not be put on any age side's sheet in 2026, 2027 or any
  year but a leap year, whoever wrote the row. The ageing-up list
  (`player_band_change_due`, db/08 as db/128 re-dated it) built it the same
  way, so one such boy made every coach's list at his school fail
  (`band_changes`).
- **The fix, the age arithmetic alone:** his age on 1 January is read as
  Postgres's `age()` reads it, from the month and the day; his next birthday
  is the first of his month plus his day less one, which is 1 March in a year
  without a 29 February (the day `age()` first reads him a year older, and the
  day the app's `bandChangeAhead()` already named). Every other date of birth
  gets the answer it got before. The 1 January cut-off, the open sides, the
  refusal above U16, every message, `SECURITY DEFINER`, the pinned
  `search_path`, the view's options and every grant stay as they were.
  `majority_on()` (the guardian link's end) is not touched.

Production held no such boy among the 11 with a date on 26 Nov 2026, so
nobody is blocked today, and the count needs nothing new. Its proof is db/99
§152 (and teams.test.mjs F2b for the app's mirror); its walks are
`smoke-eligibility` (on a sheet in 2026 and 2028) and `smoke-roster` (the
ageing-up list).

To paste:

- **After db/176.** It patches `match_squad_age_eligible()` by needle (its
  seven lines of arithmetic) and re-creates `player_band_change_due`, each only
  over the body db/08 (the view: db/128) left, or its own on a second paste.
  Anything else fails the paste loudly, changing nothing. Run it as the schema
  owner; it refuses any other role. A later paste of db/128 then stops at its
  own guard, changing nothing.
- **As one transaction, outside a match:** the SQL Editor's single run, or
  `psql -1 -v ON_ERROR_STOP=1 -f`. Re-creating the view waits on every read of
  it (ten-second `lock_timeout`, reset by its last statement); a paste that
  timed out on its lock is simply run again. No row of any table is changed.
- **Before the API deploys.** `services/api/expected-migrations.json` lists
  177, and the API refuses to start on a database without it.
- It can be pasted again: a second paste finds the patch in place and
  re-creates the same view.

Pasted on the demo and production, 29 Nov 2026, from 8de9c085. Hash-checked:
`sha256 87d527cc1f6ae49039b2201e4ae14070fc3593d8f0e4ee7531a921431d7a5c8a`. Merged in #417 (f3e99a4d).
<!-- ── end db/177 ── -->
<!-- ── db/178: platform controls, slice 1 ── -->
#### Every switch says why, the platform's log of it, and a grant that ends (db/178)

`db/178_platform_controls_s1.sql` (branch claude/wip-platform-s1, on db/177,
which is live). docs/design/PLATFORM_CONTROLS.md, slice 1 of §9 (Kameel's
answers, §1: D3, D4, D19, D21).

- **A reason on every change** (D3, db/90's rule): a trigger on `feature_flag`
  and on `feature_grant` refuses an insert, or an update that moves anything
  but `changed_at`/`changed_by`, unless `reason` (a flag) or `note` (a grant)
  is ten characters or more, trimmed. Off as well as on, a revoke as well as
  a grant, as the application or as the owner.
- **The control log** (§6): `control_change`, one row per change, written by
  trigger: kind, key, school, who, when, the row before and after, the
  reason. Append-only: the application may read it and nothing else. Read by
  the platform (`platform.feature.manage` or `platform.tenant.manage`) whole,
  and by a school's `audit.read` for its own school's rows.
- **A grant's end date** (D4): `feature_grant.until`. The grant lapses at
  midnight Johannesburg on that day; `feature_enabled(key, school, person)`,
  `scorebook_reader_on()` and `family_list_links_on()` each learn the date by
  needle. Only a grant may have one. Nothing recorded is deleted.
- **The two lapse notices** (§4.1, §5's words), to the school's office
  (`school.feature.manage`), kind `system`: fourteen days before, and on the
  day. `feature_grant_lapse_notices()` writes each once; the API calls it at
  boot and hourly.

Every flag and grant on the record keeps its row; every grant has no end.
The fourteen flags written before reasons were kept stay without one until
their next change. Its proof is db/99 §153; its walk is `smoke-modules`.

To paste:

- **After db/177.** It patches the three functions by needle, each only over
  the body db/08, db/66 or db/174 left, or its own on a second paste.
  Anything else fails the paste loudly, changing nothing. Run it as the schema
  owner; it refuses any other role.
- **As one transaction, outside a match:** the SQL Editor's single run, or
  `psql -1 -v ON_ERROR_STOP=1 -f`. The new column and the triggers take a
  short lock on `feature_flag` and `feature_grant` (ten-second
  `lock_timeout`, reset by its last statement); a paste that timed out on its
  lock is simply run again. No existing row is changed.
- **Before the API deploys.** `services/api/expected-migrations.json` lists
  178, and the API refuses to start on a database without it. Between the
  paste and the new API, the old Modules screen's switches answer 500 (they
  send no reason); everything else works.
- It can be pasted again: `ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT
  EXISTS`, the policy created only when missing, `CREATE OR REPLACE`, and
  each needle skipped where this file's text is already in place.

Pasted on the demo and production, 2 Dec 2026, from 8ee16fa5. Hash-checked: `sha256 d7a6a626…`. Merged in #425 (c0267d51).
**After db/181, never paste db/178 alone.** db/181 replaces bodies this file
also writes; pasting db/178 again puts them back and undoes most of db/181,
with no error. If it was pasted again, paste db/181 again after it.
<!-- ── end db/178 ── -->
<!-- ── db/179: public pages switched in the app, and a school's listing hold ── -->
#### Public pages switched from inside the app, and a hold on one school's listing (db/179)

`db/179_public_pages_in_app.sql` (branch claude/wip-platform-s2, from
57c05cf2; the red-team's fixes of 2 Dec 2026 folded in before any paste). PLATFORM_CONTROLS slice 2 (§4.4, D16, D17, D3), decided by Kameel
on 31 Oct 2026. **Pasted 2 Dec 2026** (below).

- **The platform-wide switch:** `platform_control` (key, value, reason,
  changed_by, changed_at), one row `public_pages`. The API serves a public
  path only while `PUBLIC_PAGES=on` **and** this row says `on`; it reads the
  row per request through `platform_public_on()`, holds the answer five
  seconds (on a monotonic clock), and serves nothing when it cannot read it:
  an error or no answer within two seconds answers 503 `unavailable`, and
  `/api/health` says `public_switch: "unreadable"`, so an outage reads apart
  from a decision (K6). Switched off, every public path answers 404 with one
  line ("Not available right now."), and a request that was already reading
  the log or a shell when the switch went off answers the same. A change takes effect on the next request, on every instance
  (a notification), with no restart. Written only through
  `platform_control_set()` under `platform.tenant.manage`, by an active
  account, with a reason of ten characters or more.
- **The row starts `on`.** Production (`PUBLIC_PAGES=on`) serves exactly what
  it served before until somebody switches the pages off in the app; a
  deployment without the variable stays off whatever the row says.
- **One school's hold:** `public_listing` gains `held_by`, `held_at`,
  `hold_reason`; `public_listing_hold(school, on/off, reason)` under
  `platform.tenant.manage`. Held, the school is off the home page whatever it
  chose, and its "on" answers `held_by_platform`; it reads "Held by SCRBRD;
  ask us." on its screen and never who or why (the application's SELECT on
  `public_listing` is narrowed to the five columns that say so); its
  `audit.read` holders read the reason in the control log (K3). Lifting
  gives back the school's own choice.
- **The platform never lists or publishes for a school (K1):**
  `public_listing_set()` keeps db/82's gate and adds three tests: an active
  account; `broadcast.publish` through an assignment **at** that school; and
  not `app_acts_for_platform()` (a live platform role, or a live support
  session). `fixture_publish()` (db/47) gains the same test by needle, after
  its own gate: such a person neither publishes nor withdraws a side
  (`platform_never_publishes`). The owner's key answers `platform_holds_only`
  at the listing either way, even holding the school's own role; its way off
  is the hold.
- **The control log (§6):** every change of either switch is a row in db/178's
  `control_change`, written inside `platform_control_set()` (kind
  `public_pages`, before and after `{value}`) and `public_listing_hold()`
  (kind `listing_hold`, with the school, before and after `{held, listed}`,
  a lift's reason too), with the caller's reason; an unchanged call writes
  none. Each switch also keeps its last change on its own row.

Its proof is db/99 §154; its walk is `smoke-public` group 10; its unit
suites are `public-switch` (the fail-closed cache and the router) and
`platform-public` (the words and the panel).

To paste:

- **After db/178, which it needs:** it writes db/178's `control_change`, and
  its guard refuses the paste without it (or without the two kinds it
  writes). It replaces `public_listing_set()` and `public_school_listed()`
  whole, each only over db/82's body or its own on a second paste, and adds
  one test to `fixture_publish()` by needle, only over db/47's body or its own
  (folded md5; the re-emitted function keeps its grants, definer, path,
  volatility and owner, or the paste stops); anything else fails the paste
  loudly, changing nothing. Run it as the
  schema owner; it refuses any other role.
- **As one transaction, outside a match:** the SQL Editor's single run, or
  `psql -1 -v ON_ERROR_STOP=1 -f`. The new columns and CHECKs take a short
  lock on `public_listing` (ten-second `lock_timeout`; a paste that timed out
  is simply run again). One row is written (`platform_control.public_pages =
  on`); no existing row is changed.
- **Before the API deploys.** `services/api/expected-migrations.json` lists
  179, and the API refuses to start on a database without it.
- It can be pasted again: `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT
  EXISTS`, the policies, the trigger and the CHECKs made only where missing,
  the starting row `ON CONFLICT DO NOTHING`, and `fixture_publish()` left as
  it is once it carries the test.

Hash: `sha256 fb389d830f946067479b425aca107581a1555366230a3f25c7506b0c2887ce84`.

Pasted on the demo and production, 2 Dec 2026, from 3114a806. Hash-checked: `sha256 fb389d83…`. `platform_control.public_pages` reads `on` on both. Merged in #424 (9c2ec156).

**After db/181, never paste db/179 alone.** db/181 replaces bodies this file
also writes; pasting db/179 again puts them back and undoes most of db/181,
with no error. If it was pasted again, paste db/181 again after it.
<!-- ── end db/179 ── -->
<!-- ── db/180: a pupil leaving and coming back ── -->
#### A pupil leaving the school, and coming back (db/180)

`db/180_player_leaving.sql` (branch claude/wip-player-leave, on db/178; the
lead orders it after db/179 at merge). docs/design/ACCOUNT_LIFECYCLE.md §3,
slice 4 of §12 (D6, D7, D8, D10, Q4, Q9; Kameel, 7 Oct and 2 Dec 2026).

- **The record** (D6): `player_departure`, one row per departure and its
  return: the day, why (finished, moved, withdrawn, transferred, other), the
  school on SCRBRD for a transfer, the office's note (300 characters, read
  back to the office alone), who recorded it, and whether the app told his
  parents. One open departure per boy. Read by the office alone (READERS Q2:
  not `audit.read`); written by the two doors alone.
- **The office** (Kameel, 2 Dec 2026): `player.profile.manage` held at the
  school through a school role. A holder of any platform-wide role and
  anybody under a support session at the school are not the office: they do
  not record a leaving or a return, and read no departure, note or standing
  (`player_departure_office()`, asked by every door, read and policy here).
- **The leaving sheet says first** what will happen
  (`player_leave_preview()`, `GET /api/players/:id/leave-preview`): every
  role of his at the school that will end, whether a school's yes for his own
  sign-in ends, and whether the public pages tick can take anything off.
- **`player_leave()`** (D7), the office's, in one transaction: the public
  pages tick (the office's "no" on the departure form, Q5: off; refused for
  a boy of eighteen, whose name is his own, and for a boy with no live
  parent link); off the sheets of fixtures still to come from the day he
  left; his seats on those fixtures void, the driver and the asker told;
  every role of his at the school ended with db/77's row and notice, but his
  own record (selfaccess) and a family's guardian link; a school's yes for
  his own sign-in closed, so a minor who has left stops signing in on the
  school's word; no side, dated the day (his school stays); every membership
  closed, so db/62 dates his parents' links (a minor's to his eighteenth
  birthday); the row; his side's staff told which fixtures he came off, and
  his parents told, with no reason and never the note, unless the office
  ticked that it will tell them itself (off by default). While he is
  scoring a live match it waits, in words (`scoring_now`).
- **`player_return()`**: the departure closed, his side and membership
  opened from the day, his `player` role appointed again to an account that
  is still his and active. No other role, and no yes for his own sign-in,
  comes back: each is given again.
- **Selection refuses him** for a fixture still to come on or after the day
  he left (23514, `player_departed`, "Rohan Pillay left the school on 30
  November and cannot be selected."), to a caller who may pick that side;
  anyone else is refused as the insert policy refuses them. A sheet he is
  already on, and any sheet of a match begun or played, stays editable. The
  move route and the import cannot give him a side.
- **Q9's cut**: a restrictive read on `development_note`, `player_skill`,
  `development_target`, `disciplinary_record` and `load_entry`, and beside
  db/116's on `injury` and `injury_review`: nothing of a boy with a recorded
  departure, but to the office, his live guardians and himself. A boy
  between sides, with no departure, is not cut.

No existing row is changed; no boy has a departure. Its proof is db/99 §155;
its walks are `smoke-roster` and `smoke-browser-cleanup`.

To paste:

- **After db/179.** It needs db/22, db/62, db/70/76, db/77, db/105, db/111,
  db/112, db/116, db/117, db/128, db/155 and db/169, and refuses to run
  without them. Run it as the schema owner; it refuses any other role.
- **As one transaction, outside a match:** the SQL Editor's single run, or
  `psql -1 -v ON_ERROR_STOP=1 -f`. The new triggers take a short lock on
  `player` and `match_squad`, the policies on the seven tables and
  `notification` (ten-second `lock_timeout`, reset by its last statement); a
  paste that timed out on its lock is simply run again.
- **Before the API deploys.** `services/api/expected-migrations.json` lists
  180, and the API refuses to start on a database without it.
- It can be pasted again: `CREATE TABLE IF NOT EXISTS`, `CREATE OR REPLACE`,
  each policy created only when missing, the triggers `CREATE OR REPLACE`.
  Nothing shipped is dropped.

Pasted on the demo and production, 3 Dec 2026, from 5e4ee559, on Kameel's overnight word. Hash-checked: `sha256 198aa8be…`. Merged in #428 (d8892b8d).
<!-- ── end db/180 ── -->
<!-- ── db/181: platform controls, the follow-ups ── -->
#### Platform controls: the follow-ups to db/178 and db/179 (db/181)

`db/181_platform_controls_followups.sql` (branch claude/wip-db181, on
db/180). docs/design/PLATFORM_CONTROLS.md §3, §4.1, §5 and §6, on Kameel's
word of 2 Dec 2026. db/178 and db/179 are shipped and do not move; what they
do changes here.

- **A reason counts its letters** (`control_reason_ok()`): ten characters or
  more once every space, tab, line break, non-breaking and zero-width
  character is out. Asked by the switches' trigger, the platform's two doors
  (`platform_control_set()`, `public_listing_hold()`, each patched by needle)
  and a CHECK on every new row of the control log (`NOT VALID`: old rows are
  not asked).
- **A change needs a reason of its own.** A change to a flag or a grant whose
  reason is the last change's is refused ("say why again"); the API answers
  `reason_same_as_last` in words. A write that moves only the stamp, by a
  signed-in person, keeps the stamp it had.
- **Nothing deleted without a record.** The application deletes no switch.
  The schema owner's delete of a flag or a grant leaves a row in the control
  log (the reason from `SET LOCAL scrbrd.control_reason = '…'`, or "Deleted
  with no reason given."), and a deleted grant's lapse notices go with it. A
  truncate of either, or of the log, is refused; the log is append-only, the
  owner included.
- **A change needs a reason of its own** compares letters: spaces of every
  kind, zero-width ones included, and case are set aside; the API answers 409
  `reason_same_as_last`.
- **A school's auditor is a school-wide one**: the log's read asks for a live
  `audit.read` assignment at the school with no side and no fixture
  (`control_change_school_auditor()`), so an auditor narrowed to a side or to
  one fixture reads none of the school's rows.
- **A lapse notice goes when its lapse does.** A new end date, a revoke, the
  date taken off, the default switched on or the flag locked expire the
  notices of the date that no longer holds; the writer asks whether that
  school's office notice is live, not whether some row with its subject
  exists.
- **`support_access_begin()` on Johannesburg's day** where db/57's body is
  still live: the body becomes db/128's exactly (the md5 db/128 pins), so
  db/128's own guard still passes. A database already holding db/128's is
  left alone.

With it, in the API and the screens: a flag's reason and a grant's note come
back on the Modules read to the platform alone (K3), and each sheet says who
reads its reason; the public switch is read on a connection of its own (with an error
listener and a two-second connect and statement limit), so a busy pool
cannot time it out; the walks that switch a module on and off give
each change its own reason.

No row is changed or backfilled. Its proof is db/99 §156; its walk is
`smoke-modules`.

To paste:

- **After db/180.** It refuses to run without db/178, db/179, db/180 and
  db/128, and as any role but the schema owner. Each body it replaces is
  checked by md5 first (db/178's, db/179's, db/57's or db/128's, or its own);
  anything else stops the paste.
- **As one transaction:** the SQL Editor's single run, or
  `psql -1 -v ON_ERROR_STOP=1 -f`. Short locks on `feature_flag`,
  `feature_grant` and `control_change` (ten-second `lock_timeout`, reset by
  its last statement).
- **Before the API deploys.** `services/api/expected-migrations.json` lists
  181. The API with it reads the same tables; the Modules read's change needs
  nothing new from the database.
- **A switch moved by hand afterwards** says why afresh each time; the same
  words as the last change are refused.
- It can be pasted again: `CREATE OR REPLACE`, the triggers and the read
  policy re-made, the CHECK added only when missing.
- **Never paste db/178 or db/179 again after it.** Each puts back bodies
  db/181 replaces (the reason trigger, the lapse writer and trigger, the two
  platform doors), with no error. If either was pasted again, paste db/181
  again. After the night's pastes, this must return six rows, each `t`:
  `SELECT p.oid::regprocedure, md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) IN
  ('fcf8…', '174d…', 'ea1b…', '4834…', '86f4…', 'ed44daf8f4c7873cd3d9fecdf693baf0')` over the
  six functions of its §0 table (the full md5s are in the file, §0).
- **Paste with `psql -f`** where possible, and afterwards check that
  `SELECT control_reason_ok(repeat(U&'\FEFF', 12)), control_reason_ok(repeat(U&'\2060', 12)),
  control_reason_ok(repeat(U&'\00A0', 12));` answers three `f` (the file's
  own closing check asks every character of the set too).
- **Deploy the API straight after the paste.** Until it is out, a repeated
  reason answers the old API's "Say why" refusal, and the Modules screen still
  shows the platform's reasons to schools (K3 is closed by the route).
- **For Kameel (K4).** A switch is never deleted without a record: the owner's
  delete is logged ("Deleted with no reason given." when he gives none), not
  refused, so a school can still be removed with its grants and the verify
  file can clean up. Kameel's K4 recommended that it be refused outright;
  this is built as "logged", for his call.

Pasted on the demo and production, 3 Dec 2026, from c237924e, on Kameel's word. Hash-checked: `sha256 9137e8fb…`. Merged in #435 (5c63315e).
<!-- ── end db/181 ── -->

<!-- ── db/182: the umpire confirms the result; the director of sport acknowledges it ── -->
#### The umpire confirms the result; the director of sport acknowledges it (db/182)

`db/182_results_umpire_confirms.sql` (branch claude/wip-results-umpire). Kameel's
decision of 2 Dec 2026 on who confirms a result (OFFICIAL_RESULT.md, "Decided
2 Dec 2026 (Kameel)"). **Not pasted yet.**

- **The umpire confirms.** `match_umpire_is(match, person)`: the one
  definition of "this account is the fixture's appointed umpire" (a
  `match_official` umpire duty naming the account, not withdrawn or
  suspended, and a live `official` assignment reaching the fixture, the
  duty's linked one where it has one). db/183 (the check book) reads it too;
  so does its companion `match_umpire_also(match, person)` ("also coach of
  Westville Boys' High U15A", staff only). The umpire confirms through
  `POST /api/matches/:id/confirm` (`confirmed_as = 'umpire'`), never as a hand
  on the log; the result is not official yet and nothing is said to the sides.
  A coach who is the appointed umpire may confirm; the record says so beside
  his name; db/107's conflict flag stays a flag.
- **The director acknowledges or queries.** `POST /api/matches/:id/acknowledge`
  (`match_result_acknowledge()`): the home school's director of sport or
  principal for a friendly, the organiser for a competition. Official from
  then, and both sides told. A query is db/114's dispute; the other appointed
  umpire may query too. With no umpire on SCRBRD the director's confirm works
  as before (confirm and acknowledge in one). A correction lapses both.
- **48 hours.** `match_completion` keeps when each match was finished
  (stamped by trigger; backfilled at the paste from the finish on the scoring
  audit, else the last ball, else the start). A result finished 48 hours ago,
  not official and not under review, reads **Pending** to staff; the public
  keeps Provisional. **Results finished before the paste never turn Pending
  and are never reminded** (Kameel, 3 Dec 2026, the red-team's K2): the
  backfill marks them, and they stay on the director's list as "Result to
  confirm". The 48 hours count only for matches finished after the paste.
  Pending and the reminder count only results the director can act on now:
  where an innings is unsealed, a correction awaits approval or a ball is
  held, staff read that instead.
- **The reminder.** `result_ack_reminders()`, called by the API at boot and
  hourly (`services/api/notify/result-ack-sweep.mjs`): one `fixture` notice
  (medium, by recipient) per acknowledger with results outstanding, at the
  first sweep of the day **from 08:00 to 20:00 Johannesburg only** (never in
  the night, never at a boot outside those hours), never two in a day, naming fixtures by their
  sides and date and no child; taken back when none is outstanding.
- **An unacknowledged confirmation that lapses** (Kameel, 3 Dec 2026, "All as
  recommended"). A correction (or a decision, or a status change) that lapses
  an umpire's confirmation before anyone acknowledged it tells the umpire and
  each person who may acknowledge it: one `fixture` notice each (medium, by
  recipient, the fixture by its sides, no child, no ball), once per lapse,
  kept on the row (`lapse_notice_ids`); a later lapse on the match retracts
  them `superseded`. The sides hear nothing: it was never official.
- **The red-team's calls** (Kameel, 3 Dec 2026, "All as recommended"). The
  other side's 7 days to query run from the acknowledgement; while the
  umpire's confirmation waits, a query and his withdrawal stay open
  (`result_window_closes()`). A director may clear his own query of an
  umpire's confirmation he has not acknowledged. One query per confirmation
  stays; the side whose query is cleared is told (a `fixture` notice, sides
  only). A director who coaches a side keeps the coach line on his own
  confirmation; scorers do not read it. `service_role` is revoked beside
  `anon` and `authenticated`.
- **Before Saturday** (the red-team's F14): each pilot school needs two
  `result.confirm` holders (director of sport and principal), so a director
  whose hand is on a scorecard leaves somebody to acknowledge it.

Its proof is db/99 §157; its walks are `smoke-official` (groups G and H) and
the Match Centre browser walk (its db/182 group); its unit suites are
`official` (the words and the rows) and `result-ack-sweep`.

To paste:

- **After db/179, which its guard requires** (and db/114 and db/34, which it
  amends). Run it as the schema owner; it refuses any other role.
- **As one transaction, outside a match:** the SQL Editor's single run, or
  `psql -1 -v ON_ERROR_STOP=1 -f`. It takes short locks on `match` (a new
  trigger) and `match_result_confirmation` (new columns and CHECKs; ten-second
  `lock_timeout`; a paste that timed out is simply run again). No existing
  confirmation changes meaning: none is an umpire's.
- **Before the API deploys.** `services/api/expected-migrations.json` lists
  182, and the API refuses to start on a database without it. db/180 (on
  main) is pasted before it; db/181 is on another branch. This file needs
  neither.
- It can be pasted again: `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT
  EXISTS`, each CHECK dropped and made again, `CREATE OR REPLACE`, the two
  reads dropped and made again with their grants, the backfill `ON CONFLICT DO
  NOTHING`.

Pasted on the demo and production, 3 Dec 2026, from 0d0458dd, on Kameel's word once CI was green. Hash-checked: `sha256 dc44629e…`. Merged in #436 (bc13d027).
<!-- ── end db/182 ── -->

<!-- ── db/183: the check book ── -->
#### Two scorers, two books: the check book (db/183)

`db/183_check_book.sql` (branch claude/wip-check-book). docs/design/SECOND_SCORER.md
§6.1, with Kameel's answers of 2 Dec 2026 (Q1, Q2, Q4 as recommended; Q3 "The
umpire settles"; 23:25, settling at each over's end; 23:35, the umpire who also
coaches).

- **The check book.** `ball_event_quarantine.kind` ('late', every row so far;
  or 'check'). The second scorer's balls are held there as 'check' and never
  enter the log but by a decision of the appointed umpire (or, with none, an
  approver who kept neither book). `match_check_book` says who keeps it, for
  which side, on which device; one open a match.
- **Who may** (`check_book_may`): scoring.start at the host, or at the away
  school over the fixture; today or live; the switch on. No new capability or
  role; `scoring.start`, `scoring_claim()` and `ball_event`'s insert still test
  the host alone. Two policies on the set-aside table (a permissive insert of
  'check' by the keeper, his own device; a restrictive one so no other policy
  can hold a 'check' row) and one read for the deciding umpire.
- **The sides** (`scoring_sides`, Q2): both elevens' id, name and batting
  hand, to the pen-holder, the keeper and a host scorer, today or live; every
  call writes `access_log`.
- **Settling** (`check_book_settle`, `check_book_flags`): how each over's
  difference was left, at which moment, in `scoring_audit`.
- **The umpire settles** (Q3): `quarantine_resolve()` and
  `second_account_amend()` (db/136) ask `check_book_decider()` in place of
  their approval test (one line each, by needle); `scoring_amendment_decide()`
  refuses an approver who kept a book for an amendment opened from a check row
  (`you_kept_a_book`). Who decided, and "also coach of …" for staff:
  `check_book_decisions()`.
- **Quiet.** The two notices (db/132, db/135) skip a 'check' row (their
  triggers gain a WHEN); `second_account_waiting()` does not count one.
- **The switch** `check_book` starts OFF. With it off nothing above answers
  and production behaves exactly as today. The demo turns it on for one
  school (a `feature_grant` row, with a note).
- **The red-team's fixes** (Fable, 3 Dec 2026; Kameel: "All as recommended").
  Nobody reads a check row but its keeper and its decider (a restrictive read
  policy; the pen's comparison reads `check_book_rows()`, the open book's).
  Who decides is fixed at the finish (`check_book_umpire`, written by a
  trigger on `match`): withdrawing the umpire moves nothing; the platform
  reassigns with `check_book_umpire_reassign()` (platform.tenant.manage, a
  reason, logged in `scoring_audit`). An umpire who settles by a release or an
  amendment is a hand on the log, and the home director (or the organiser)
  confirms, as db/114 and db/182 already allow. The card opens on the
  scorer's tap only. A check row's key is `check:<device>:…`; the pen's may not
  start `check:`; 3,000 check rows a keeper a match. After the finish, no
  check ball once a row is decided or a result stands. "Settled" needs both
  scorers. A match left live is the book's for 36 hours. The sides' reads are
  logged at the away school too. A keeper who takes the pen loses the book; a
  book silent ten minutes is replaced by the same side. The settle note is the
  server's words.

Its proof is db/99 §158; its walk is `smoke-browser-check-book`.

To paste:

- **After db/182** (match_umpire_is, match_umpire_also): the guard refuses
  without them. db/180 is on main; 181 and 182 are on other branches; the
  lead sets the order.
- **As one transaction, outside a match:** the new column takes a short lock
  on `ball_event_quarantine` (ten-second `lock_timeout`, reset by its last
  statement); the two new tables' foreign keys take a short lock on `match`,
  `school` and `app_user` the first time, and the new trigger one on `match`;
  a paste that timed out is simply run again. Run it as the schema owner; it
  refuses any other role. No existing row is changed.
- **Before pasting on production, read the needles:** the three patched
  bodies (`quarantine_resolve`, `second_account_amend`,
  `scoring_amendment_decide`) must each hold their needle once; the file
  refuses otherwise and changes nothing. A body stored with CRLF line ends is
  matched as well.
- **After it, a re-paste of db/136 or db/69 must be followed by db/183**: both
  re-create those functions whole and would silently put the approver back as
  the decider of a check row and drop `you_kept_a_book`.
- **Before the API deploys.** `services/api/expected-migrations.json` lists 183.
- It can be pasted again: `IF NOT EXISTS`, `CREATE OR REPLACE`, the policies
  dropped and made again, each needle skipped where this file's text stands.

Pasted on the demo and production, 3 Dec 2026, from 7c5c392d, on Kameel's word: the switch off on production, on for Westville on the demo (`tools/demo/check-book-friday.sql`). Hash-checked: `sha256 8dd969c2…`. Merged in #437 (eea8af15).
<!-- ── end db/183 ── -->

<!-- ── db/184: a fixture's playing conditions follow the fixture to both schools ── -->
#### A fixture's playing conditions follow the fixture to both schools (db/184)

`db/184_playing_conditions_away_read.sql` (branch claude/wip-db184). A bug fix,
found on the demo on 3 Dec 2026: the visiting school's people were refused a
fixture's playing conditions ("Couldn't load the playing conditions"), because
`match_playing_conditions()` (db/61) asked `fixture.read` at the host school
alone. It now follows db/97's decided rule (both schools see the fixture):
host OR away, as `ball_event_read` and `match_read` ask it.

- **Three definers, one line each.** `match_playing_conditions()` (the
  route `GET /api/matches/:id/playing-conditions`, the rain and par reads),
  `match_fold_context()` (db/54: the date and format a visiting reader's log
  is folded by; `matchFoldContext()` stops at it before asking for the
  conditions) and `match_conditions_resolve()` (db/61, no caller today, kept
  in step). Same signatures, attributes and grants; the visibility line
  changes from host to host OR away.
- **An override's reason stays with the host** (Kameel's rule of 22 Oct
  2026, as for the bowler-change reason; from Fable's red-team of this file,
  M1). A reader who reaches the fixture only through the away school gets the
  same document and hash, and the same sources with every override `reason`
  taken out (`condition_sources_without_reasons()`, new, owner-only). The
  host's readers get exactly what they did before.
- **Not changed.** No table, row, policy or grant. The row policies on
  `match_conditions` and `match_condition_override` already admit the away
  school (db/106, the satellites, lines 428–440; restated by db/129). The
  route's `overrides` list (`playing-conditions-api.mjs`, the match read)
  reads that table under its own policy, and a visitor reaches it once this
  file lets him past the 403; the route, shipped with this file, gives a
  reader who is not the host's each override with `reason: null`. A later
  migration may narrow the table's policy.

Its proof is db/99 §159; the route's filter is walked by `smoke-playing-conditions` (group F).

To paste:

- **After db/61** (and db/54): the guard refuses without them.
- **As one transaction, any time:** no table lock. Run it as the schema owner;
  it refuses any other role. Safe to paste twice. It checks its own filter on
  a sample before it commits.
- **With the API that filters the overrides' reasons** (the same PR):
  `services/api/expected-migrations.json` lists 184. Paste it and deploy that
  API together; the old API works with it, but would show a visitor the
  reasons in its overrides list.

Pasted on the demo and production, 4 Dec 2026, from 3176f80f, on Kameel's word once CI was green (12:20, before his 12:30 cut-off), in order 184, 185, 186, no match live. Hash-checked: `sha256 9bbd219c…`. Merged in #443 (e0d54f11).
<!-- ── end db/184 ── -->

<!-- ── db/185: the list of results to confirm, folded once a match ── -->
#### The list of results to confirm, folded once a match (db/185)

`db/185_results_to_confirm_speed.sql` (branch claude/wip-read-speed-1203). A
speed fix with no change to who reads what.

- **Why.** On the demo (3 Dec 2026) `GET /api/results/to-confirm` took 10 s for
  the director of sport, every time; on the home screen beside ~30 other reads
  it passed the app's 25 s limit ("1 read failed"). db/182's
  `results_to_confirm()` folded each finished match five to eight times
  (`match_official_core`, `match_confirmable` and `result_ack_refusal`, each
  through `match_result_compute`, the blocker and the seals), and did so for
  official results it would never list.
- **What.** `results_to_confirm()` re-created (CREATE OR REPLACE): the same
  columns, the same rows in the same order for every reader. It folds each
  match once, and skips a match the reader may not confirm that has no query
  standing before folding it. Every helper that decides who holds what is
  asked as before and is unchanged. Still a pinned STABLE definer, EXECUTE for
  `scrbrd_app` alone. Nothing else changes.
- **Measured locally** at the demo's size (49 fixtures, 20 with balls, the
  cast's director): 7.1-7.9 s before, 1.6-2.0 s after, the same 5 rows.

Its proof is db/99 §161 (two past the next free number: db/184 is on another
branch): db/185's list against db/182's own text, row for row and in order,
for every person holding a live assignment, in the states §157 and §158 leave
and six more staged friendlies (to confirm, to acknowledge, blocked by an
unsealed innings and by the reader's own hand, under review, Pending).

To paste:

- **After db/182** (the guard refuses without it). It does not depend on db/184; the lead sets the order.
- **As the schema owner, in one transaction**; no lock but the function's own.
  Safe at any time, match day included. It can be pasted again.
- **Before or after the API**: the API calls the same function with the same
  columns. `services/api/expected-migrations.json` lists 185.

Pasted on the demo and production, 4 Dec 2026, from 3176f80f, on Kameel's word once CI was green (12:20, before his 12:30 cut-off), in order 184, 185, 186, no match live. Hash-checked: `sha256 952fc170…`. Merged in #443 (e0d54f11).
<!-- ── end db/185 ── -->

<!-- ── db/186: career reads ask the free-hit question in the statement ── -->
#### Career reads ask the free-hit question in the statement (db/186)

`db/186_career_speed.sql` (branch claude/wip-career-speed-1204, on top of
db/185's branch). A speed fix with no change to who reads what.

- **Why.** On the demo (4 Dec 2026) `GET /api/read/career` took 10 s for the
  director of sport, `career_by_season` 11 s and `dismissal_breakdown` 4 s; a
  profile (Journey), the pupil's Passport and Stats fire several at once and
  passed the app's read limit ("Couldn't load the career figures"). About 80%
  of each was `ball_on_free_hit()` (db/121), which `ball_wicket_stands()`
  asks for every wicket the bowler can take: each call is a separate run of
  `ball_event_live` for that innings, which asks db/152's pin and the
  reader's right to the match all over again, about 300 times a view.
- **What.** A new invoker view `ball_event_career_free_hit`
  (`ball_event_career` plus `after_no_ball`, the function's own subquery
  word for word, run inside the statement) and a new invoker function
  `ball_wicket_stands_after()` (`ball_wicket_stands()` reading that column).
  Thirteen career views re-created (CREATE OR REPLACE) to use them: Postgres'
  own deparse of each view with two substitutions and nothing else, which
  the file checks before it commits. Same columns, still security_invoker,
  owners and grants kept; the new view and function are the application's
  alone. `ball_on_free_hit()`, `ball_wicket_stands()`, `ball_event_live` and
  its pin (db/152) are unchanged.
- **Measured locally** at the demo's size (396 players, 49 fixtures, 20 with
  balls), as the Westville director: `career` 4.8 s → 1.2 s,
  `career_by_season` 4.9 s → 1.2 s, `dismissal_breakdown` 1.8 s → 0.3 s,
  `milestones` 5.0 s → 1.5 s; the same rows. One boy's reads
  (`innings_by_season`, `recognition`, `personal_bests`) unchanged.

Its proof is db/99 §162: the thirteen views against themselves as they stood
before db/186 (rebuilt by undoing its substitutions, and refused unless each
comes out exactly as the view it replaced), every row, for the first holder
of every live role; and for every wicket each reader reads, the new
free-hit answer against `ball_on_free_hit()` and `ball_wicket_stands()`. The
API walks summary, statsmagic, bests, season, passport and dismissals, and
the browser walks awards, dismissals, seasons, compare and passport-union,
pass on it.

To paste:

- **After db/152 and db/121** (the guard refuses without them). It does not
  depend on db/184 or db/185; the lead sets the order.
- **As the schema owner, in one transaction**; it takes each view's lock for
  a moment. Safe at any time, match day included. It can be pasted again.
- **Postgres 17:** the guard compares each view's deparse (whitespace
  normalised) with the hashes taken on 16, as db/152 does. If the demo's 17
  deparses a view differently, the paste refuses and names the view; nothing
  is applied.
- **Before or after the API**: no route changes.
  `services/api/expected-migrations.json` lists 186.

Pasted on the demo and production, 4 Dec 2026, from 3176f80f, on Kameel's word once CI was green (12:20, before his 12:30 cut-off), in order 184, 185, 186, no match live. Hash-checked: `sha256 8b059cdd…`. Merged in #443 (e0d54f11).
<!-- ── end db/186 ── -->
<!-- ── db/187: what a family's link reaches after the child has left ── -->
#### What a family's link reaches after the child has left (db/187)

`db/187_departed_family.sql` (branch claude/wip-departed-family-1204).
docs/design/DEPARTED_FAMILY.md, decided 3 Dec 2026 (Q1 "No, only his
matches", Q2 "No, show it at once") and 4 Dec 2026 (§9: a plan follows the
sheet, "Yes, keep it"; "One wide door"; the lifts she drove, "Yes"; the
adult leaver's mother at the wheel, "Yes, that day only").

- **The rule.** A guardian's link, and the boy's own `selfaccess`, reaches a
  school only through a child of that school (his own `player.school_id`)
  who is at it. For a boy with an open departure (db/180) the link reaches
  his own record and the matches he was picked for, and nothing else the
  school holds. The link's dates, its consents and db/62's rule (to his
  eighteenth birthday) are untouched.
- **What.** Re-emitted, each md5-guarded against the body it replaces:
  `app_can()` and its twins `app_can_but_player()` and `app_can_but_scorer()` (one condition in the named branch,
  asked only about nobody in particular), `app_enrolled_at()`; the side's
  past (`side_reach_on()`, `my_fixture_ends()`, `my_sides()`,
  `my_own_side_fixtures()`, `my_child_fixtures()`, `news_own_old_side()`, `news_plan_reach()`: a
  boy who has left is on no side, on any day; the sheet branches unchanged,
  so a match he played keeps its plan); the lift tests `lift_at_school()`
  (a named assignment with a child who has left counts only through a live,
  verified child at the school) and `lift_family_at()`; `lift_is_driver()`
  and `lift_my_offers()` (the driver of a lift already on the road whose own
  boy has left keeps it and its marks; when her link ended that day by its
  date, only a lift met that day, until the day ends; a revoked driver is
  still refused, db/76); `player_leave()` (the guardians' notice in its
  bodies, and her driver's declaration withdrawn when no other child of hers
  is at the school). New: `my_child_left_on()` (scrbrd_app: the day, to her
  own live link alone), the permissive read `notification_named_to_me` on
  `notification` with its helper (a notice addressed to her by name, about no
  child, at a school where her link lives, whatever its kind), and three
  owner-only helpers. No table or column; one policy added.
- **Once, at the paste:** a guardian of a boy who left before it, with no
  other child at that school, has her driver's declaration there withdrawn,
  as `player_leave()` now does.
- **Her open offers on his side** are cancelled by db/70's deferred
  `lift_team_changed` trigger when his membership closes (already built);
  §163 holds it.

Its proof is db/99 §163: every reader's rows of every table under row
security the same under db/187's bodies and the ones it replaced, with no
departure (named readers) and with one (staff, a spectator, the platform, a
support session); and the design's fourteen cases, each comparing rows by
identity, with a man of eighteen leaving while his mother drives.

To paste:

- **After db/180** (and db/70, db/76, db/116: the guard refuses without them).
  It does not depend on db/184 to db/186.
- **As the schema owner, as one run** (the SQL Editor's single run, or
  `psql -1 -v ON_ERROR_STOP=1 -f`), so its grants land with its functions.
  Safe at any time, match day included. It can be pasted again.
- **Before the API and the screens of the same PR.** Every signed-in session
  reads `my_child_left_on()` (the workspace's `leftSubjects`), which the old
  schema does not have: an API ahead of it would fail every workspace, not
  only a family's. The API's start-up check refuses to run ahead of it:
  `services/api/expected-migrations.json` lists 187.

Not pasted yet. Hash: `sha256 161a127c…`.
<!-- ── end db/187 ── -->

<!-- ── db/188: re-dating a boy, slice 2 ── -->
#### What follows a corrected date of birth: the tick, the links, the office's tap (db/188)

`db/188_redating_slice2.sql` (branch claude/wip-redating-s2-1204). The
re-dating design (`docs/design/REDATING.md`) §4, slice 2; Kameel answered its
§9 on 2 Dec 2026, "All as recommended". Number 187 is another branch's; this
file does not depend on it.

- **What was seen** (Q5): `player_born_change.seen` (ID document, birth
  certificate, passport). The office's door is now
  `player_born_correct(player, born, reason, seen)`; it refuses
  `seen_required` when the new date makes him 18 today or within 60 days and
  the one on record did not, and `seen_unknown` for anything but the three.
  The three-argument door stays, uncallable by the application.
- **The after-step**, in the trigger that records every change of a recorded
  date (the owner's own included), in the same transaction: a guardian link
  whose end db/62's rule set from the old date is shortened at once when the
  new date ends it sooner (its ending row re-dated, keeping its kind); one it
  ends later is not moved and waits for the office. His row on a coming
  fixture's sheet whose side he is now too old for is withdrawn; a played one
  is listed. Each is one row of `player_born_change_item` (RLS on, no
  policy, no privilege).
- **"After a correction"**: `born_followups()` (the office's alone) and two
  doors, `born_link_reopen()` (the tap, to what db/62's rule gives today: a
  link that had ended keeps her agreement while its terms version is the
  current one, otherwise her terms are due; her yes for his own sign-in,
  closed when the link ended, stands again) and `born_item_settle()` ("Leave
  it ended", with a reason, through db/109's door when the link is still
  live, or "Seen"). Each refuses his own guardian at the office.
  `born_links_to_review()` (db/176) now reads the same items.
- **Eighteen on a confirmed date** (Q2, §9 Q4): `school.born_confirm_only`,
  false for every school already on the database, true for every school
  created after; the application cannot change it. His own sign-in counts 18
  through `adult_on()`: at a school with the switch on, only on a date the
  office wrote or confirmed.
- Routes: `POST /api/players/:id/date-of-birth/correction` takes `seen` and
  answers `followups`; `GET /api/schools/:id/date-of-birth/followups`;
  `POST /api/date-of-birth/followups/:item/reopen` and `…/settle`.

Its proof is db/99 §168 (after main's §163 to §166, db/187's and db/189's,
and §167, db/191's).
The walks are `smoke-dob-gaps` and `smoke-browser-import`.

Read-only counts to run first (nothing moves at the paste; these say how
much a first correction could touch):

```sql
-- Guardian links with an end date, by school (the ones a correction can move).
SELECT p.school_id, count(*) FROM assignment_subject s
  JOIN role_assignment a ON a.id = s.assignment_id AND a.role = 'guardian'
  JOIN player p ON p.id = s.player_id
 WHERE s.valid_until IS NOT NULL AND s.verification_state IN ('pending', 'verified')
 GROUP BY 1;
-- The schools the switch will be off for (every school there today).
SELECT count(*) FROM school;
```

To paste:

- **Not on production before slice 3 has merged** (REDATING.md §4.2): this
  file writes no notice, so a link it moves would move with nobody told.
- **After db/180 and db/186** (the guard refuses without db/172, db/173,
  db/176, db/169, db/124, db/109, db/62 or db/180). Run it as the schema
  owner; it refuses any other role.
- **As one transaction, outside a match:** the SQL Editor's single run, or
  `psql -1 -v ON_ERROR_STOP=1 -f`. It takes a short lock on `school` and
  `player_born_change` (ten-second `lock_timeout`, reset by its last
  statement); a paste that timed out on its lock is simply run again.
- **Before the API deploys.** `services/api/expected-migrations.json` lists
  188. Between the paste and the API built with it, a correction answers
  "not permitted" (the old door's EXECUTE is taken); nothing else changes.
- It can be pasted again: each replaced body is guarded by its folded md5
  (db/173's, db/176's, db/169's, or this file's), `IF NOT EXISTS` and
  `CREATE OR REPLACE` throughout, nothing shipped dropped.

After db/191, which is already live on both databases: this file pastes after it
and does not depend on it.

Not pasted yet. Hash: `sha256 4e58a8e6…`.
<!-- ── end db/188 ── -->

<!-- ── db/189: a fixed umpire acts only while he may; a boy's family keeps his reason ── -->
#### A fixed umpire acts only while he may; a boy's family keeps his reason (db/189)

`db/189_umpire_standing_family_reason.sql` (branch claude/wip-umpire-standing-1209). Kameel's
decisions of 9 Dec 2026. db/188 is the re-dating branch's, and nothing in
189 depends on it. If 189 lands first, production applies 187 then 189,
and 188 is pasted after it. Whichever of the two merges second renumbers
its db/99 sections (188's branch renumbered its own to §168 and §169; §167 is db/191's).

- **Who settles a finished match's check book** ("Yes, stop him").
  `check_book_umpire_is()` (db/183) re-emitted, md5-guarded: the list fixed
  at the finish (K2) still says *who*, and a withdrawal still moves nothing;
  a person on it now decides only while his `official` assignment reaching
  the fixture is live and not suspended, and no umpire duty of his at the
  match is suspended (db/182's tests, bar "not withdrawn"; the linked
  assignment a withdrawal revokes still counts, as K2 decided). A match
  whose only fixed umpire may not act waits for the platform's
  reassignment (`check_book_umpire_reassign()`); its approver does not
  take it over.
- **A retirement's reason** ("Yes, his own match").
  `ball_event_payload_seen()` (db/118) re-emitted, md5-guarded: for a
  retirement or a Law 41 suspension, a reader with a live guardian or self
  link to the boy the reason is about (`reader_linked_to()`, db/116) keeps
  it, as a reader at his school does. Not for a bowler change mid-over,
  whose event names the boy coming on, not the one the reason is about.
  After he leaves, his family still reads "retired hurt" in the matches he
  played. Nobody else gains it; a platform-wide caller still reads none.
- **The words** (no schema): a masked retirement reads "retired" on a
  family's line, never "retired out" (`howOutWord()`).
- No table, column, policy or grant changes.

Its proof is db/99 §164 (the umpire: fixed, withdrawn, suspended through
`duty_suspend()` and lifted, assignment revoked, revoked then withdrawn
(today he decides again: known and left, see the file's header), a
school-wide assignment past its last day, reassigned), §165 (every
notice to a person by name about no child, put through the public news
scan's name test against every seed boy: none names a boy) and §166 with
§163 (reason) (his mother and he keep the reason after he left; his
team-mate's, a bowler change that brought him on, another school's office,
a platform-wide reader, an ended link and a pending one do not).

To paste:

- **After db/183 and db/118** (the guard refuses without them). The paste
  kit (`bundle-sql.mjs --apply 189`) asks for the file before it in `db/`
  when it is generated, which is 187 while 188 is unmerged.
- **As the schema owner, as one run** (the SQL Editor's single run, or
  `psql -1 -v ON_ERROR_STOP=1 -f`). Safe at any time, match day included.
  It can be pasted again.
- **Before the API of the same PR.** No route changes, but
  `services/api/expected-migrations.json` lists 189, so the API's start-up
  check refuses to run ahead of it. The words change ships with the web
  client.

Not pasted yet.
<!-- ── end db/189 ── -->

<!-- ── db/190: re-dating a boy, slice 3 ── -->
#### Who is told of a corrected date of birth, the office's preview, and bowling limits held (db/190)

`db/190_redating_slice3.sql` (branch claude/wip-redating-s3-1209). The
re-dating design (`docs/design/REDATING.md`) §5, slice 3; Kameel's answers of
2 Dec 2026 ("All as recommended") and 4 Dec 2026 ("Slice 3, with the
notices": `limits_held` is built here). Number 189 is PR #462's; this file
does not depend on it.

- **The notices** (Q10, §5.2), written in the same transaction as every change
  of a recorded date (the owner's own included), by a trigger that fires
  after db/173's record: each guardian with a live verified link, "The school
  office corrected the date of birth on {his name}'s record on {day}. If the
  date on his record is wrong, tell the office."; a guardian whose link the
  correction itself ended, the same with "By the corrected date he is 18, and
  your link to him has ended."; each of his own accounts, about himself, and
  "Your sign-in waits for a parent's yes. Ask a parent, or the school office."
  when it closed his own sign-in; the side of each coming fixture whose sheet
  lost him, behind `player.roster.read`, "{name} was taken off the team sheet
  for {opponent} on {day}. Pick again." Kind `system`, urgency medium (a
  pupil's quiet hours hold them); no notice carries a date of birth, the
  reason or who corrected it. `player_born_notice` records which notice went
  to whom (RLS on, no policy, no privilege); `notification_born_change` is the
  door that lets a mother read hers after the link it ended, and the boy his
  while his own page is closed. db/175's terms gate still holds a notice about
  him from a guardian who has not agreed the terms.
- **Bowling limits held** (§9 Q3): when a corrected date would loosen his pace
  limits, a `limits_held` item holds the band of the date they were read by
  until the office taps "His limits follow the corrected date" (the item
  settled "seen"); tighter limits apply at once. `bowling_directive_for()`
  (db/08) reads the held band through `born_limits_band()`, answered to a
  reader of his load, a trigger (the breach watch) or the owner.
  `born_item_superseded()` (db/188) counts a hold among the items a later
  correction makes moot.
- **The preview** (§5.1): `player_born_correct_preview(player, born)`, the
  office's alone, makes the correction inside a block that is always rolled
  back and answers what it did: the links it ends (by name), sooner, or
  leaves waiting, the sheets, his own sign-in, the limits, and who is told.
  Nothing it does outlives the call.
- **The family's and the boy's day**: `born_corrected_on(player)`, the day of
  his latest corrected date to his agreed guardian or to him. **The coach's
  sheet**: `born_sheet_taken_off(match)`. **The duty screen**:
  `duty_signin_closed(duty)`, read beside each appointment by whoever links
  and suspends duties.
- **db/188's steps, made safer** (re-emitted here behind their md5, since
  db/188 is not pasted either): an office person who has ever held a
  guardian link to the boy, live or ended, corrects nothing of his, previews
  nothing, and reopens or leaves ended nothing of his (`born_own_child_ever()`;
  Kameel, 9 Dec 2026); what was seen is asked of any older date within 60
  days of 18 unless the office saw something for the date on record
  (`born_seen_asked()`), so two small steps cannot pass untested; a link the
  office left ended stays out of every later correction; at a school that
  counts 18 only on a confirmed date, an unconfirmed date shortens no link
  (`link_waits_confirm`) until "Confirm his date", which then ends it and
  tells her; a link that had already ended is not "ended by" a correction;
  the side notice for a boy of the other school goes to his own school's
  side; the follow-through refuses a change it cannot find a record of; and
  db/188's functions and table are closed to a managed host's API roles.
- **Who reads the held limit** (Kameel, 9 Dec 2026): everyone who reads his
  directive. **The taken-off names**: never a platform-wide key or a support
  session (Kameel, 9 Dec 2026).
- Routes: `POST /api/players/:id/date-of-birth/correction/preview`,
  `GET /api/date-of-birth/corrected[?player=]`, `GET /api/matches/:id/taken-off`;
  the officials read gains `signin_closed`.

Its proof is db/99 §169 (after main's §163 to §166, db/187's and db/189's,
and §167, db/191's).
The walks are `smoke-dob-gaps` and `smoke-browser-redating`.

Read-only counts to run first (nothing is written at the paste):

```sql
-- Corrections db/188 already followed through (none, if db/188 waited for this file as it should).
SELECT count(*) FROM player_born_change_item;
-- Pace bowlers whose directive this file re-reads (it answers as before until a hold exists).
SELECT count(*) FROM player WHERE bowling_style IS NULL OR bowling_style IN ('F', 'M');
```

To paste:

- **Straight after db/188** (and after db/189 if it has merged; it does not
  depend on it), **before the API deploys**: db/188's own note holds it until
  this file is pasted, so no link moves with nobody told. Best pasted
  together: db/188 then db/190, each as its own transaction.
- Run it as the schema owner; it refuses any other role, and refuses without
  db/188, db/173, db/169, db/112 or db/94.
- **As one transaction, outside a match:** the SQL Editor's single run, or
  `psql -1 -v ON_ERROR_STOP=1 -f`. It takes a short lock on `player` (a
  trigger) and `notification` (a policy), with a ten-second `lock_timeout`
  reset by its last statement; a paste that timed out on its lock is simply
  run again.
- `services/api/expected-migrations.json` lists 190: the API built with it
  refuses to start without it.
- It can be pasted again: the two replaced bodies are guarded by their folded
  md5 (db/188's and db/08's, or this file's), `IF NOT EXISTS` and
  `CREATE OR REPLACE` throughout, nothing shipped dropped.

After db/191, which is already live on both databases: this file pastes after it
and does not depend on it.

Not pasted yet. Hash: `sha256 f5612e7a…`.
<!-- ── end db/190 ── -->

<!-- ── db/191: a visiting school declares and reads its own boys' availability ── -->
#### A visiting school declares and reads its own boys' availability (db/191)

`db/191_away_side_availability.sql` (branch claude/wip-away-availability-1209).
A bug fix: a Westville boy answering for a fixture his side plays away at
Hilton was refused `wrong_school`. Nothing new is decided; it applies the
rule the designs already state (each school declares and reads availability
for its own boys only; SCRBRD-136-137_away_visibility.md §4).

- **The bug.** The route wrote `school_id = match_school()`, always the host;
  `availability_player_belongs()` (db/08) refused any boy not at the host;
  and the six policies on `match_availability` and its history (db/39, db/65)
  anchored every row at the host's school and team.
- **What.** New: `match_side_school(match, school)` and
  `match_side_team(match, school)` (the host's school and team, or the
  visiting tenant's, or NULL), and `availability_side_school(match, player)`
  (what the route now writes: the boy's own school when it is one of the
  fixture's two, else the host's, so a boy at neither is still refused
  `wrong_school`). Pinned definers, `scrbrd_app` only. Re-emitted:
  `availability_player_belongs()` (also refuses a school that is not one of
  the fixture's two; md5-guarded) and the six policies, anchored at the
  side the row's school is (generated from `tables.mjs`; db/39 and db/65 keep
  emitting what they shipped, `SIDED_SINCE_39`); and `availability_ask_again()`
  (db/133; md5-guarded): a moved fixture's "please answer again" notice is
  written at the side the answer is on and names the other side as that side
  sees it (for a visiting boy it was written at the host, where his family and
  coach could not read it). No table, column or row moves: every stored
  answer is a host boy's and reads as before.
- **Who reads what.** The visiting boy, his family and his school's staff
  (availability.read/.declare at the away side) declare and read the away
  side's answers; the host never reads them, nor the visitors the host's. A
  fixture whose away side is not on SCRBRD has only the host's boys; a
  fixture between two sides of one school anchors at the host side, as before.
- **The API** (same PR): the availability route writes the side's school; the
  `availability` read lists the visiting side's boys to a reader of that side
  (the host's side as before); the reason-and-note test of the live and
  replaced answers asks at the row's side. The pick-the-side dialog still
  says availability shows for the home side only (its readiness read is
  unchanged).

Its proof is db/99 §167 (the away boy, his mother, each school's coach and
director, a coach of another away side, a moved fixture's notices, a third
school's boy and his mother, two sides of one school, a fixture with no away
school), falsified four times, and `tools/smoke-availability.mjs`'s away group.

To paste:

- **After db/133, db/65 and db/39** (the guard refuses without them). It does not
  depend on db/188 to db/190.
- **As the schema owner, as one run** (the SQL Editor's single run, or
  `psql -1 -v ON_ERROR_STOP=1 -f`). It takes the two tables' locks for a
  moment (ten-second `lock_timeout`: a paste that waits longer changes
  nothing and is run again). Safe at any time, match day included. It can be
  pasted again.
- **Before the API of the same PR.** The route writes through
  `availability_side_school()`, which the old schema does not have: an API
  ahead of it would fail every availability answer. The API's start-up check
  refuses to run ahead of it: `services/api/expected-migrations.json` lists 191.

Not pasted yet. Hash: `sha256 5eab48b1…`.
<!-- ── end db/191 ── -->

<!-- ── db/192: the team sheet names its captain and its keeper ── -->
#### The team sheet names its captain and its keeper (db/192)

`db/192_team_sheet_captain_keeper.sql` (branch claude/wip-s29-picksheet-1211).
Stitch slice 29, "Pick the side": a coach picks the XI, sets the order, and
names the captain and the wicketkeeper for the day. Saving is publishing
(Kameel, 4 Nov): there is no separate publish step.

- **What.** Two columns on `match_squad`, `captain` and `keeper` (NOT NULL
  booleans, default false), on the boy's own sheet row, so a captain or a
  keeper is always a boy on that side's sheet for that match. Two CHECKs
  (`match_squad_captain_plays`, `match_squad_keeper_plays`): never the twelfth
  man. Two partial unique indexes (`match_squad_one_captain`,
  `match_squad_one_keeper`, on `(match_id, side)` where set and not
  withdrawn): at most one of each per side per match. One boy may be both.
- **The family's sheet.** `fixture_sheet()` (db/131, REACH R-H) also returns
  `captain` and `keeper` for each boy it already returns, so the family's
  sheet reads "(c)" and "(wk)". Kameel, 11 Dec 2026, asked "Should parents'
  team sheet mark who is captain (c) and who is keeper (wk)?": "yes they
  should." Its reach is db/131's word for word (the same ends, readers and
  rows; a withdrawn boy left out). Its return type changes, so it is dropped
  and made again in the same run, with db/131's grants and db/132's comment;
  md5-guarded (db/131's body or this file's).
- **Who reads what.** Nobody new: the columns sit on rows whose readers are
  exactly those of `match_squad_read` (player.profile.read about the boy, at
  his side), and `fixture_sheet()` answers exactly whom it answered. No
  policy, trigger or role changes; PUBLIC and a managed host's API roles hold
  nothing on the two columns or on `fixture_sheet()`. Nothing public carries
  the marks: no `public_*()` read, the public match card and the Match
  Centre's public views are unchanged (SEASON_ROLLOVER Q4(b)). The day's
  captaincy feeds no permission: not `app_can()`, not `is_captain_of()`
  (db/144), not Player of the Match.
- **The API** (same PR): `POST /api/matches/:id/squad` takes `captain` and
  `keeper` on a player and refuses two captains (`one_captain`), two keepers
  (`one_keeper`), a twelfth man named either
  (`twelfth_man_cannot_captain_or_keep`), or a captain or keeper that is not
  true or false; the `match_squad` read returns the two columns. Two saves of
  one side are serialised (a transaction-scoped advisory lock on the match and
  side, taken before the side is withdrawn), so neither lands half over the
  other; what is left of a race (409) is said as one. `GET
  /api/matches/:id/sheet` passes `captain` and `keeper` on; the family's
  screen draws "(c)" and "(wk)" after the name.

Its proof is db/99 §170 (a coach of the side names a captain and a keeper and
re-saves; two captains, two keepers, the twelfth man named captain or keeper,
each refused by the database; a withdrawn captain is history, not a second
captain; another school's coach, a parent and a pupil write nothing; who reads
the marks is who read the row; the family's sheet: (c) and (wk) beside the
boys each reader already read, both sides, the rows db/131's for every reader;
signed out and public, nothing), falsified three times;
§109's column check restated to the six columns (never a uuid);
`tools/smoke-squad.mjs`'s captain-and-keeper group; and
`tools/smoke-browser-read.mjs`'s family sheet, "(c)" and "(wk)".

To paste:

- **After db/00, db/09, db/84 and db/131** (the guard refuses without them).
  It does not depend on db/188 to db/191.
- **As the schema owner, as one run** (the SQL Editor's single run, or
  `psql -1 -v ON_ERROR_STOP=1 -f`). It takes `match_squad`'s lock for a moment
  (ten-second `lock_timeout`: a paste that waits longer changes nothing and is
  run again). Safe at any time, match day included. It can be pasted again.
- **Before the API of the same PR.** The route writes the two columns, which
  the old schema does not have: an API ahead of it would fail every team
  sheet. The API's start-up check refuses to run ahead of it:
  `services/api/expected-migrations.json` lists 192.

Not pasted yet. Hash: `sha256 058d2025…`.
<!-- ── end db/192 ── -->

<!-- ── db/194: the sheet's captain mark gives that boy the captain's view for that fixture ── -->
#### The sheet's captain mark opens that boy's captain's view of that fixture (db/194)

`db/194_sheet_captain_view.sql` (branch claude/wip-captain-view-1211, stacked
on db/192's PR #475). SEASON_ROLLOVER §6 (SR-6, slice S5, §8.1's M5);
Kameel, 11 Dec 2026, on the board card "The captain mark on a team sheet:
give that boy the captain's view for that match now, or after the pilot?":
"now". It changes who reads a child's data, so read it whole.

- **What it opens.** Where an end's sheet holds a live mark, the captain's
  view of THAT fixture (SCRBRD-138 C2, the fixture's Captain section; C3–C5,
  the Match Centre's Captain tab) is the marked boy's alone: the season's
  captain and vice-captain lose it for that fixture. Where no mark stands,
  the view is 138's season gate as built (captain or vice-captain of the
  side, sheet or no sheet), so a fixture picked on paper loses nothing. The
  Player-of-the-Match nominator is `is_captain_on()`'s boy: the mark, else
  D14 on the sheet (§6.3; RECOGNITION D14). A mark on F1 opens F1 and no other fixture,
  and not the season: the Home card (C1) and `career_by_season`'s captain arm
  stay the honour's alone, so a boy marked for a day reads no team-mate's
  season figures. The view itself reads nothing a team-mate cannot (138 §0).
- **One writer.** `sheet_captain_set(match, side, player | NULL)`, a pinned
  definer for the application alone: scoring.edit at that end (the scorer on
  the pad, a pad-scoped session included) or team.select at that end (the
  coach); never a guardian of the boy (`guardian_conflict`), never the other
  school, never a team-mate; the boy live on that end's sheet and not the
  twelfth man; refused once the match is complete, abandoned or verified;
  `scoring_audit` (`sheet_captain_set`: side, from, to, as coach or scorer)
  when the mark changes. The coach's save (`POST /api/matches/:id/squad`)
  calls the same door and never writes the column; a new trigger
  (`match_squad_02_captain_by_the_door`) refuses any other write of
  `captain`, `captain_set_by` or `captain_set_at` (42501).
- **Schema.** `match_squad.captain_set_by` (→ app_user), `captain_set_at`
  (kept on the row when the mark moves on); `match_squad_one_mark_an_end`
  (unique `(match_id, side)` where `captain`, withdrawn rows included: one
  mark an end). Existing rows: an end with more than one marked row keeps the
  live one (else the last saved); a marked row without a stamp takes its
  save's `selected_by/at`.
- **Functions.** `is_captain_on(player, match)` (the rule of the day);
  `is_captain_of(player, team, season, match)` (the fixture arm; db/144's
  three-argument `is_captain_of()` untouched); `potm_nominators()` re-made
  with the mark first (md5-guarded); `captain_nominate()` and
  `captain_nomination_state()` look for the season's OR the day's captain
  (one needle each, md5-guarded before and after); `sheet_captaincy_mine(match)`
  (the pupil's own answer, through his verified self link only). Every
  definer is handed back to `match_squad`'s owner. No policy, role or
  capability moves; no `public_*()` read; `fixture_sheet()` is not re-made.
- **The API** (same PR): `POST /api/matches/:id/captain { side, playerId | null }`
  (the pad's one tap, "Captains today" in the pad's menu);
  `GET /api/matches/:id/captaincy` (the pupil app's gate for C2–C5).

Its proof is db/99 §171 (the reach exactly: a fixture with no sheet keeps 138's view; the marked boy is F1's captain
and not F2's, the honour-holder loses F1 and keeps F2, the season's
`is_captain_of()` never moves; unmarked, moved, withdrawn, each takes it
away; the coach's save through the door, twelfth man and all; the
vice-captain when neither; a guardian marks nobody and a scoring parent
never her own son; pupils mark nobody; each school only its own end; a
played match's captain stands; past the door, refused), falsified five
times, and §170 restated for the one writer.

To paste:

- **After db/192 and db/144** (and db/150, db/142, db/114, db/50; the guard
  refuses without them).
- **As the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`). Ten
  seconds' `lock_timeout`; safe at any time, match day included; it can be
  pasted again.
- **Before the API of the same PR.** The route calls the doors: the API's
  start-up check refuses to run ahead of it (`services/api/expected-migrations.json`
  lists 194).

Not pasted yet. Hash: `sha256 37b12a18…`.
<!-- ── end db/194 ── -->
<!-- ── db/195: when a scorer is missing on match day ── -->
#### When a scorer is missing on match day (db/195)

`db/195_scorer_missing.sql` (branch claude/wip-scorer-missing-1211, PR #479).
The design is `docs/design/SCORER_MISSING.md`; Kameel, 11 Dec 2026, 13:15
SAST: "Accept all eight as recommended". Needed for the match-day rehearsal
on Wed 16 Dec.

- **The away pen (D1).** The away side's scorer (his own school's scorer
  appointment over the fixture, the check-book switch on at the host, as
  `check_book_may()` answers `'away'`) may take the pen when no home-side pen
  is held at the scheduled start (no session held by anybody else, no ball in
  the log), with no home approval, and keeps it for the match. New:
  `match_away_pen` (one row a match; RLS on, not the application's to read),
  `scoring_away_pen_mine/may/take()`, `scoring_pen_can()`,
  `scoring_away_pen_toss()`. Patched in place, one test each
  (`app_can()` → `scoring_pen_can()`): `scoring_claim` (through
  `scoring_away_pen_take()`), `scoring_lease_check`, `scoring_release`,
  `scoring_takeover`, `scoring_arm_handover`, `match_conditions_fix`,
  `scoring_sides`; `scoring_lease_check` also answers the away scorer about
  to take the pen (his pad asks it before it claims). `scoring_claim`'s first
  claim of a match stands aside for a row another claim made first
  (`ON CONFLICT DO NOTHING`, then read as any held session), and an away
  scorer who finds the pen held is answered `lease_active`: the away pen's
  take locks the session row (made idle if there is none) before the match
  row, so a home claim racing it at the start never deadlocks. Each body it
  patches is checked against the md5 the file before it left, or this
  file's own. `scoring_away_pen_toss()` is the away pen's alone, and never
  overwrites a toss the host recorded. The away pen is given
  no pad resume credential (db/50 is not widened: what a credential reads is
  the host's alone); his pad scores signed in. Three permissive policies added beside the built ones
  (`ball_event_insert_away_pen`, `quarantine_insert_away_pen`,
  `session_read_away_pen`); the built ones and db/50's pad guards do not
  move. The log stays the host's. The home coach (team.select) and director
  (officiating.assign) are told in the app, with no name. The away pen never
  finishes, corrects, forces a release or decides a set-aside ball.
- **The "Scorers" line (D2) and no live score (D5).** `match_scorers()` says
  the derived line, the books (one or two) and whether the caller may take the
  away pen, to the fixture's staff and its umpire only;
  `match_no_live_score()` the one boolean, to a reader of the fixture.
- **What the schema does not do.** Nothing is declared or stored about a
  missing scorer; the stand-in (db/34), the coach scoring and finishing (D4),
  the importer (D6, D8) are as built. D7 (the by-hand importer on for every
  pilot school before the next fixture; the photo reader off) is a switch for
  the platform to set in the app, not this file.

Its proof is db/99 §172 (the away pen's refusals: before the start, a home
pen held, the switch off, the umpire, a parent, a pupil, a spectator, a third
school; the take, the notices, the toss, the write at the host, a home scorer
arriving keeps the check book, nothing of AV-D4 opens, an ended appointment
closes his doors; his reach ends when he hands the pen back, probe A; the
line for each case and nobody else; no live score), falsified five times;
the race of a home claim and the away pen's (walk group 6); `tools/smoke-browser-scorer-missing.mjs` walks it.

To paste:

- **After db/183** (the guard refuses without it). It does not depend on
  db/188 to db/194.
- **As the schema owner, as one run** (the SQL Editor's single run, or
  `psql -1 -v ON_ERROR_STOP=1 -f`). It takes the locks of `ball_event`,
  `ball_event_quarantine` and `scoring_session` for a moment to add one policy
  each (ten-second `lock_timeout`: a paste that waits longer changes nothing
  and is run again). **Not while a match is being scored.** It can be pasted
  again: each patch leaves a body already this file's as it is, and a body
  holding its needle other than once stops the paste and names it.
- **Before the API of the same PR.** The API asks `match_scorers()`,
  `match_no_live_score()` and `scoring_away_pen_toss()`; its start-up check
  refuses to run ahead of it: `services/api/expected-migrations.json` lists 195.

Not pasted yet. Hash: `sha256 9d8dde4dae0358acf7418d2b69955ea566f64ff7a9c2f6b65a4bd7fcf7a6e01b`.
<!-- ── end db/195 ── -->
<!-- ── db/196: team invite links ── -->
#### Team invite links: a side's link, the coach's tap, the flood pause (db/196)

`db/196_team_invite.sql` (branch claude/wip-invite-links-1211, PR #483).
`docs/design/INVITE_LINKS.md`, on Kameel's accept-all of 11 Dec 2026, 14:09
SAST (Q1 to Q4 as recommended). A link grants nothing by itself (D3): it names
the school and the side and opens sign-up with them filled in.

- **New.** The capability `team.invite` (coach and team manager for their own
  side, school admin and director of sport for any side; the owner's derived
  bundle holds the name and the row check refuses it). The table
  `team_invite` (functions only: RLS on, no policy, no privilege), one live
  link per side, ending at season end, on withdrawal, or when its maker
  leaves; `team_invite_quiet` (the bulk decline's, emptied in its own
  transaction). Columns `role_request.invite_id` and `pupil_claim.invite_id`,
  written by the tagging functions alone (trigger `role_request_invite_frozen`).
  Fourteen doors for `scrbrd_app`: make, renew, withdraw, resume, list, the
  signed-out token read (state, school name, side, nothing else), the
  signed-in prefill, tag a request, tag a claim, count a follow, the parents
  waiting, the coach's confirm (Q2), the office's bulk decline (Q4), the
  Requests line.
- **Re-emitted, md5-guarded.** `role_request_declined_notice()` (db/93) and
  `role_request_player_declined_notice()` (db/174): the per-request DSO notice
  is skipped for a request the bulk decline is declining, which sends one
  notice for all. db/93's cooldown rule still runs for every decline.
- **The one grant door** has five callers now; `team_invite_confirm()` is the
  fifth (asserted in the file and in db/99 §149 and §176).
- **The last-link rule** (Kameel, 11 Dec 2026, 15:41 SAST: "Coach only; and
  lift the last-link rule for coach-confirmed links"). `role_assignment_end()`
  and `guardian_link_revoke()`, as db/174 left them, re-emitted md5-guarded:
  their last-link test leaves out a link the coach confirmed through a team
  link (`team_invite_made()`, which reads `team_invite_confirmation`: written
  by `team_invite_confirm()` alone, closed to the application), as db/174 did
  for list-made links. The office can always end one; every other link keeps
  db/08's rule.
- **Only for a boy with no guardian yet** (Kameel, 16 Dec 2026). The coach's
  tap is refused `office_finishes` (`has_guardian` before db/216) when the boy already has a verified, live
  guardian link; the request waits for the office, which links by hand. A
  pending or ended link does not count.

Its proof is db/99 §176 (falsified six times; (hasguardian) added 16 Dec) and `tools/smoke-invite.mjs`.

To paste:

- **After db/174, db/180 and db/93** (the guard refuses without them). It does
  not depend on db/192 to db/195.
- **As the schema owner, as one run** (the SQL Editor's single run, or
  `psql -1 -v ON_ERROR_STOP=1 -f`). It adds a nullable column to
  `role_request` and `pupil_claim` (ten-second `lock_timeout`: a paste that
  waits longer changes nothing and is run again). Safe at any time. It can be
  pasted again.
- **Before the API of the same PR.** `services/api/expected-migrations.json`
  lists 196; the API refuses to start ahead of it.

Not pasted yet. Hash: `sha256 dcf1258c…`.
<!-- ── end db/196 ── -->

<!-- ── db/197: who may grant, end, declare and sign in ── -->
#### Who may grant, end, declare and sign in: the rules held at every door (db/197)

`db/197_access_rules.sql` (branch claude/wip-rt-fixes-1216, PR #490, stacked on
#483). Parts 1 to 3 hold a table or a second door to a rule already decided.
Parts 4 to 7 are Kameel's calls of 16 Dec 2026 (on the board).

- **Availability.** `availability.declare` leaves `player`; a pupil's own
  answer is his `selfaccess`'s. `declared_by` is held to the caller by two
  RESTRICTIVE policies on `match_availability`.
- **The last link.** `role_assignment_end()` and `guardian_link_revoke()` (as
  db/196 left them, md5-guarded) count, for a link that is neither list-made
  nor coach-confirmed, only other links that are neither
  (`guardian_link_stands_besides()`).
- **Ending a role.** RESTRICTIVE `role_assignment_end_rules`: a direct UPDATE
  also needs `app_may_grant_at()`, and never reaches a guardian's role, a
  superadmin's, or the caller's own key-holding role.
- **No self-grant at a school.** `role_request_grant_as()`, `enrol_person()`,
  `access_request_decide()` and `duty_link()` refuse `own_request`;
  RESTRICTIVE `role_assignment_not_own` refuses the application's own INSERT
  of the caller, but for the owner's key writing a role of no school. A
  union's principal naming himself its selector (db/124 Q7) is left as
  decided, and only that.
- **Only the platform's roles belong to no school.** CHECK
  `role_assignment_school_named`: superadmin, platformadmin and
  competitionadmin alone may name no school. If a row on the record breaks
  it, the CHECK is added NOT VALID and the paste names the rows in a WARNING;
  nothing is deleted.
- **No office code for an account that has had its own sign-in.**
  `login_code_issue()` refuses `has_own_sign_in` for an account with any
  `auth_identity`, live or removed, after `office_only`. The owner's key is
  not refused. A lost Google account comes back through a new sign-in the
  office confirms.
- **The platform at a school.** `app_may_grant_at()` and its twin
  `app_may_grant_at_for()`: a platformadmin grants only `principal` and
  `schooladmin`, and only at a school; `role_grantable` keeps those two alone
  for it. A principal or an office the platform appoints at a school tells
  that school's principals (`role_platform_notice()`, called by triggers on
  `role_assignment` and on a `role_request` granted).
- **An account with no school.** `enrol_person()` gives an existing account
  with no school a role (and a school) only on an ask of its own waiting there
  (a request, or a boy's own pupil claim): otherwise `asks_from_own_account`.
  A session opened in the last day from a code another school's office issued
  ends when the account gains a role at a school (not a support hour; not a
  code from the platform or the owner's key). `auth_session`'s reason CHECK
  takes `role_elsewhere`.

Its proof is db/99 §173.

To paste:

- **After db/196** (the guard refuses without it), and so after db/194 and
  db/195.
- **As the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`, or the
  SQL Editor's single run). Ten-second `lock_timeout`; it can be pasted again.
- **Before the API of the same PR.** `services/api/expected-migrations.json`
  lists 197.

Pasted on the demo and production, no match live, and recorded in `db/SHIPPED.sha256`. Hash-checked: `sha256 40bc0487…`.
<!-- ── end db/197 ── -->

<!-- ── db/198: guardians sign in with Google; the platform appoints a school's head ── -->
#### Guardians sign in with Google, and the platform appoints a school's head (db/198)

`db/198_access_followups.sql` (branch claude/wip-access-followup-1217). The
follow-up to db/197, on Kameel's two calls of 17 Dec 2026 (on the board), with
three smaller rules beside them.

- **No code for a guardian.** `login_code_issue()` (as db/197 left it,
  md5-guarded) refuses `guardian_signs_in_with_google` for an account that
  holds a guardian role or has a guardian request waiting, whoever asks, the
  owner's key included. The enrol route refuses `withCode` for a guardian
  before writing anything. A trigger on `role_assignment`
  (`role_assignment_guardian_no_code`) withdraws a new guardian's unredeemed
  codes and ends the sessions she opened with a code (`auth_session`'s reason
  CHECK takes `guardian_role`). The same trigger revokes a Google sign-in the
  account added to itself since its first code (`self_added`, or `code`), and
  one the person writing the guardian role confirmed for it herself
  (`office_confirmed`); revoking ends her sessions (the epoch). `login_code_redeem()`
  (db/05, md5-guarded) redeems no code for such an account, so a code issued
  in the moment before the role landed is not spent. The paste withdraws every
  guardian's code not yet redeemed (`login_code_guardian_withdraw()`), ends
  every guardian's code-opened session (`guardian_code_sessions_sweep()`), and
  says how many in a NOTICE; a second NOTICE counts the guardians holding a
  Google sign-in they added themselves, which the paste leaves alone. The
  parent signs in with Google; her link comes through the family list, her
  own request, or the coach's team link.
- **One person does not make a parent and confirm her sign-in.**
  `pending_claim_confirm()` (db/122, md5-guarded) refuses `guardian_link_yours`
  to the person who wrote or verified a guardian account's link, or filed or
  decided her guardian request; a colleague at the office confirms it. Then
  the boy's other verified guardians are told, or his principal when he has
  none (`guardian_claim_notice()`).
- **Dev login never against production.** Not SQL: the API refuses to start
  with `ALLOW_DEV_LOGIN=1` unless `DATABASE_URL` is this machine's Postgres or
  the demonstration's Supabase project, and refuses production's project by
  name wherever it appears in the string (`services/api/dev-login-guard.mjs`).
- **The platform appoints a school's head.** `enrol_person()`'s gate for an
  account with no school is skipped for the platform's key and the owner's
  when the role is `principal` or `schooladmin`. Every other role and caller
  meets it as before.
- **An unverified request is not her ask.** The same gate does not count a
  request with `asked_unverified` (db/84). `onboard_request()` (db/08, the
  retired sign-up; no route calls it) is executable by the owner alone.
- **Sessions from another school's code.** `role_assignment_ends_code_sessions()`
  no longer looks back only 25 hours.

Its proof is db/99 §177, with §173's two own-row cases made to reach the
grant door, §60's parent claim confirmed by a colleague, and §151's grant-door
refusal of a waiting claimant kept.

To paste:

- **After db/197** (the guard refuses without it).
- **As the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`, or the
  SQL Editor's single run). Ten-second `lock_timeout`; it can be pasted again.
- **Watch the two NOTICEs**: the guardians' codes withdrawn and code-opened
  sessions ended, then the guardians holding a sign-in they added (expect 0 on
  production: its five guardians are invented test accounts with no sign-in).
- **Before the API of the same PR.** `services/api/expected-migrations.json`
  lists 198.

Pasted on the demo and production, no match live, and recorded in `db/SHIPPED.sha256`. Hash-checked: `sha256 c5a06519…`.
<!-- ── end db/198 ── -->

<!-- ── db/199: a late-starting match stays today's for six hours ── -->
#### A late-starting match stays today's for six hours (db/199)

`db/199_late_start.sql` (branch claude/wip-late-start-1217). Kameel's decision
of 17 Dec 2026: a scheduled match stays "today's" for 6 hours after its start
time. With the check book switched on, a fixture not started by midnight in
South Africa became yesterday's: the pen's pad could toss but not score, the
away pen could not be taken, and the public page kept saying "No live score".

- **The check book and both elevens.** `check_book_may()` and
  `scoring_sides()` (as db/183 left them, md5-guarded) also take a scheduled
  fixture as today's while `starts_at <= now()` and `starts_at > now() -
  interval '6 hours'`. `scoring_away_pen_may()` asks `check_book_may()`, so
  the away pen takes the six hours from it; its body is unchanged.
- **The public live list.** `public_live_fixtures()` (as db/159 left it,
  md5-guarded) lists a fixture whose start is today (`sa_today()`, as
  before), or that is live, for 36 hours from its start (the check book's F8
  rule), or that is scheduled and started less than six hours ago. A live
  match that began before midnight stays on the list.

Every other condition stands; settings, rights and SECURITY DEFINER are
checked unchanged. No policy, table, grant or capability. Its proof is db/99
§178 (on a moved day, so it runs at any hour), and the scorer-missing walk's
fixture 3 between midnight and 02:00.

To paste:

- **After db/198** (the guard refuses without db/159, db/183 and db/195).
- **As the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`, or the
  SQL Editor's single run). Ten-second `lock_timeout`; it can be pasted again,
  and the second run changes nothing.
- **Before the API of the same PR.** `services/api/expected-migrations.json`
  lists 199.

Pasted on the demo and production, no match live, and recorded in `db/SHIPPED.sha256`. Hash-checked: `sha256 a4516f7a…`.
<!-- ── end db/199 ── -->

<!-- ── db/200: the two audit logs are write-once ── -->
#### The two audit logs are write-once (db/200)

`db/200_audit_logs_write_once.sql` (branch claude/wip-audit-append-only-1217).
`access_log` (who read which child's record) and `scoring_audit` (who held the
pen) could be edited or erased by anyone holding the schema owner's
connection, and the application role held UPDATE on both. Now neither can, as
`ball_event` and `recognition_audit` cannot.

- **Refused, the owner included.** `audit_log_write_once()` raises on every
  UPDATE, DELETE and TRUNCATE of either table (`check_violation`, "access_log
  is write-once: a row is never deleted (db/200)"), through six triggers:
  `access_log_no_update`, `_no_delete`, `_no_truncate`, and the same three on
  `scoring_audit`. A match holding a `scoring_audit` row can no longer be
  deleted (its cascade meets the trigger), as one with a ball already could not.
- **Fired always.** All six, and `ball_event_no_update`, `ball_event_no_delete`
  and `recognition_audit_append_only`, are `ENABLE ALWAYS`: a session in
  `session_replication_role = replica` is refused too.
- **Only the owner may ask.** UPDATE, DELETE and TRUNCATE on `access_log`,
  `scoring_audit`, `ball_event` and `recognition_audit` are revoked from every
  role but the owner: `scrbrd_app` (which held UPDATE on the first three, from
  db/06), PUBLIC, and `anon`, `authenticated`, `service_role` where they exist.
  Nothing in the application updates or deletes any of them.
- **One way out: the retention purge.** `access_log_purge_expired(p_by uuid)`
  (owner only, SECURITY DEFINER) deletes the `access_log` rows over five years
  old, as INCIDENTS_AND_BREACHES D19 decided (Kameel, 21 Oct 2026), and writes
  one row to the log (`resource = 'access_log.purged'`, `record_count` = how
  many, `person_id` = `p_by`); everything before its own `occurred_at` minus
  five years is gone. The trigger lets a DELETE through only when the
  transaction-local setting `scrbrd.audit_purge` names the purge (only it sets
  it, and clears it straight after), the purge is on the call stack and is the
  only function of that name in the database, and the row is over five years
  old. Nothing ever deletes a `scoring_audit` row.
- **Not yet built:** D19's "nothing is purged while an open data event names
  that period" waits for the register (D13). Until then, run no purge while an
  incident is open. No row is five years old yet, so there is nothing to run.

The owner can still `DISABLE TRIGGER`: this makes an edit a deliberate act of
DDL, not a quiet one. The walks that empty the log between steps do exactly
that, in one transaction (`tools/clear-access-log.mjs`); a walk's fixture whose
pen was claimed is called off at its end rather than deleted
(`tools/retire-match.mjs`). No column, policy,
INSERT or SELECT grant, or existing function body changes. Its proof is db/99 §179.

To paste:

- **After db/199** (the guard asks for db/02, db/08 and db/139).
- **As the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`, or the
  SQL Editor's single run). Ten-second `lock_timeout`; it can be pasted again,
  and the second run changes nothing.
- **Before the API of the same PR.** `services/api/expected-migrations.json`
  lists 200.

Pasted on the demo and production, 18 Dec 2026, from 51ad7e53, once CI was green, no match live. Hash-checked: `sha256 8fb0b269…`. Merged in #509 (e4ea5e10). Checked after the paste on both: an UPDATE of access_log is refused, and a DELETE under `session_replication_role = replica` is refused; all nine guards read `tgenabled = 'A'`.
<!-- ── end db/200 ── -->

<!-- ── db/201: availability reminders, and the answered-for-you notice ── -->
#### A parent who hasn't answered: reminders, and the notice when someone else answers (db/201)

`db/201_availability_reminders.sql` (branch claude/wip-parent-remind-1218).
docs/design/PARENT_UNANSWERED.md build step 2, on Kameel's decisions of 16 Dec
2026 (Q4 to Q7, all as recommended).

- **The reminders.** `availability_reminders()` writes one notice to each
  guardian of a boy nobody has answered for, 72 hours before a scheduled
  fixture's start and again 24 hours before (the 24-hour one takes the
  72-hour one back). The boys are those the availability read lists for the
  fixture, and anybody named on its team sheet. The guardian has a live,
  verified link with her terms agreed (`consent_state = 'granted'`), an
  active account, and is not a pupil nor the boy's own account: never the
  boy. Kind `availability`, `medium`, `availability.read`, at the boy's side,
  about the fixture and the boy, to her; the push is D14's pointer.
- **Once.** `availability_reminder`'s unique key (fixture, boy, guardian,
  threshold, the start it was armed against) is written first, `ON CONFLICT
  DO NOTHING`, and the notice only when the row was new: two API instances
  sweeping at once write it once. A moved fixture has a new start, so its
  reminders are due again; those about the old start, about a fixture since
  postponed or abandoned, or about a boy answered for since (an answer that
  committed while the sweep ran), are taken back at the next sweep. Postponed,
  abandoned, live and finished fixtures send nothing.
- **Any answer takes it back.** A trigger on `match_availability`
  (`availability_answer_told`) retracts the boy's standing reminders
  (`superseded`, saying nothing), so one written and not yet pushed is not.
- **Q6.** When the boy, a coach, a team manager or any other non-guardian
  answers (or changes the answer), each guardian whose link counts gets one
  medium notice: who said what ("The coach, C Hendricks, said R Pillay is
  doubtful for the fixture v …"), and "If that is not right, change it here."
  A later answer takes it back; a guardian's own answer tells nobody.
- **`notification_retract()`** (db/89's, md5-guarded) also supersedes an
  `availability` notice; every other line is unchanged.
- **The clock** is the API's: `services/api/notify/availability-sweep.mjs`
  asks at boot and every fifteen minutes, as the lapse and result sweeps do.
  A server with `ALLOW_DEV_LOGIN=1` (walks, a laptop, the demonstration) does
  not sweep unless `AVAILABILITY_REMINDERS=on`; `AVAILABILITY_REMINDERS=off`
  stops it anywhere. Production needs no setting.

The two ledgers are the owner's (RLS on, no policy, no privilege); the
application may call `availability_reminders()` and nothing else of this
file's. No capability, role or policy changes. Its proof is db/99 §180, the
walks `availability-remind` and `browser-availability-remind`.

To paste:

- **After db/200** (the guard asks for db/57, db/65, db/89, db/175 and db/191).
- **As the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`, or the
  SQL Editor's single run). Ten-second `lock_timeout`; it can be pasted again,
  and the second run changes nothing.
- **Before the API of the same PR.** `services/api/expected-migrations.json`
  lists 201.

Pasted on the demo and production, 19 Dec 2026, from 0f228ce9, once CI was green, no match live, and recorded in `db/SHIPPED.sha256`. Hash-checked: `sha256 f61a6b9a…`. Merged in #518 (f13478bd), with the guard fix in #520 (0f228ce9): the guard accepts `notification_retract()` as db/89 wrote it or as pasted with its comment lines taken out, which is how the demo and production held it (the first try, on the demo, stopped at the guard and changed nothing). Checked after the paste on both: the ledger row, both tables with RLS on and nothing granted to scrbrd_app, anon or authenticated; only `availability_reminders()` is executable by scrbrd_app; the answer trigger is in place.
<!-- ── end db/201 ── -->

<!-- ── db/202: the push outbox, and the bowling limit on the fixture's day ── -->
#### Push to phones, the server's half, and the bowling limit on the day (db/202)

`db/202_push_outbox.sql` (branch claude/wip-push-server-1223).
Pasted on the demo and production, 23 Dec 2026, no match live, and recorded in `db/SHIPPED.sha256`. Hash-checked: `sha256 71eac769…`. Merged in #546 (1094acbe). The paste left out the ledger row, so the API refused to start until it was added to both by hand; the version before kept serving. Make a paste with `node tools/bundle-sql.mjs --apply NN`, which carries the row, and check `schema_migration` after it.
docs/design/NOTIFICATIONS.md S3, on Kameel's "Yes" of 21 Dec 2026. **Merging
and pasting this sends nothing**: delivery is off until `PUSH_DELIVERY=on` is
set on the service, although `FCM_SERVICE_ACCOUNT` is already there.

- **The outbox.** A trigger on `notification` writes one `notification_push_job`
  beside each medium or high notice, in the same transaction, only while
  `push_delivery_switch` is on. The API sets the switch at boot from
  `PUSH_DELIVERY`. Off, no job is written and what was queued is dropped; on
  again, nothing older is released. A notice written before the paste never
  gets a job. If the push beside a notice cannot be queued, the notice (and the
  ball that raised it) is saved all the same, with a warning in the database's
  log that holds a SQLSTATE and nothing else.
- **The worker** (`services/api/notify/worker.mjs`) claims a job for five
  minutes at a time, asks the notice's own policy once per person as that
  person, honours preferences and a pupil's 21:00 to 06:00, sends a fixed
  pointer (no name, no kind, no school) and records it as the recipient. A
  failed phone is tried again after 1 min, 5 min, 30 min, 2 h and 8 h; a dead
  one is retired, on Google's word about the token alone. A phone signed out
  while a job runs is sent nothing. A phone that is off is held the message
  until the notice expires, three days at most. A notice taken back after it was
  sent is recalled; one taken back and returned before anybody was sent it still
  goes.
- **Phones.** Disabling an account retires its phones (`signed_out`); those of
  accounts already disabled are retired by the paste. A phone not seen for 90
  days is retired as `stale`, while delivery is on.
- **Unrelated, in the same file: the bowling limit.** The breach watch asked
  for the boy's age band today, so a December ball synced or corrected in
  January was judged by his new, looser limit. `bowling_breach_watch()` now
  passes the fixture's day in Johannesburg to `bowling_directive_for(player,
  day)`. The one-argument form, for the screens, is today's; a band held by a
  date-of-birth correction (db/190) still wins. Breaches already recorded are
  not revisited.

The two tables are the owner's (RLS on, no policy, no privilege). The
application may call the worker's seven functions, which refuse a signed-in
session, and `bowling_directive_for()` in both forms. It may no longer call
db/08's `push_candidates()`, which no route used. No capability, role,
policy or existing column changes. Its proof is db/99 §181 and the walks `push`
and `end-role`.

To paste:

- **After db/201** (the guard asks for db/85, db/89, db/113, db/120, db/190 and
  db/201). It accepts `bowling_directive_for()` and `bowling_breach_watch()` as
  db/190 and db/113 wrote them, or as pasted without their comment lines.
- **As the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`, or the
  SQL Editor's single run). Ten-second `lock_timeout`; it can be pasted again,
  and the second run changes nothing. Do not paste db/128 again after it: that
  file's own check still expects the grant above.
- **Before the API of the same PR.** `services/api/expected-migrations.json`
  lists 202.

Switching it on: after the trial below. Set `PUSH_DELIVERY=on`, redeploy, and `GET /api/health` says `"push":"on"`; `"on_without_key"` means
`FCM_SERVICE_ACCOUNT` is missing or cannot be read. To stop, unset it and
redeploy.
##### Trying alerts on the demo

The demo is the Render service `docs/pilot/DEMO_COPY.md` sets up, with its own
database of invented people. Kameel holds the phones; the lead sets the service.

1. **The database:** paste db/202 into the demo's database, if its rebuild file
   was older than that. `GET /api/health` must not list it as missing.
2. **The key pair, once:** Firebase console, project scrbrd-os, Project
   settings, Cloud Messaging, Web Push certificates, Generate key pair. The key
   it shows is the public half.
3. **The sending key:** Project settings, Service accounts, Generate new private
   key. It is a secret: paste it into Render and nowhere else, then delete the file.
4. **On the demo service, Environment:** `VITE_FCM_VAPID_KEY` = the public key
   (read by the build), `FCM_SERVICE_ACCOUNT` = the private key's JSON,
   `PUSH_DELIVERY` = `on`. `PUSH_TRANSPORT` must not be set: `echo` sends to nobody.
   If the project's browser API key is limited by website, add the demo's address.
5. **Deploy with a cleared build cache.** `GET /api/health` says `"push":"on"`.
   `"on_without_key"` is step 3's key missing or unreadable.
6. **An Android phone, in Chrome:** sign in as the demo's parent, Settings,
   Alerts on this device, switch on, Allow. It says On, and My devices lists it.
7. **An iPhone (iOS 16.4 or later):** in Safari it gives the three steps and no
   switch. Follow them, open SCRBRD from the Home Screen, sign in, switch on.
8. **Send one:** from a computer, postpone a fixture of her child's side (that
   is a `medium` notice; a post is `low` and reaches no phone).
   Check on each phone:
   - locked: one notification, "SCRBRD" and "You have a new notice.", nothing else;
   - a tap opens the app, asks her to sign in, and then opens that notice;
   - with the app open: the "New notice" bar and no notification. On the iPhone
     look for a flicker of one;
   - with a match open on the pad: nothing, until the pad closes;
   - aeroplane mode, with alerts on: the app and the pad still open;
   - take a notice back (correct a scorecard that raised one): the notification
     goes. On the iPhone, then send two more and check they still arrive;
   - sign out and send another: nothing arrives.
9. **Stop:** unset `PUSH_DELIVERY` and redeploy. Settings then says SCRBRD has
   not switched alerts on yet, and nothing queued is sent later.

Production is the same variables, after Kameel says the trial is good.
`VITE_FCM_VAPID_KEY` goes wherever the client is built (GitHub's secret of that
name for Firebase Hosting).
<!-- ── end db/202 ── -->

<!-- ── db/203: the office corrects an adult's name ── -->
#### The office corrects an adult's name (db/203)

`db/203_adult_rename.sql` (branch claude/wip-adult-rename-1223).
Pasted on the demo and production, 23 Dec 2026, no match live, and recorded in `db/SHIPPED.sha256`. Hash-checked: `sha256 b9345a57…`. Its ledger row, too, was added by hand (db/202).

Kameel moved
this up on 23 Dec 2026: a school's first list has spelling mistakes, and only a
pupil's name could be corrected.

- **Who.** `account_rename()` asks db/81's `auth_office_refusal()`, as disabling
  an account does: the school's office renames the people whose roles it may
  grant (coaches, parents, scorers, team managers, drivers); the director of
  sport those he appoints; the owner's key everybody else, among them a
  principal and an account with a role at a second school (refused to its own
  office in words, without naming the school). Never oneself. Never a pupil,
  now or before: his name is the player record's.
- **The principal, his own school's senior staff** (Kameel, 23 Dec 2026:
  "The principal corrects his own school's senior staff; only you correct a
  principal's"): anybody holding a role there that the office could not have
  granted (the DSO, the director of sport, the office, finance, the physio and
  the like). Not himself or another principal, not a platform account, not an
  account with a role at a second school. A live appointment only: a support
  session, or a principal who is also the platform's, is refused. Who may be
  *disabled* is unchanged. No refusal says what role anybody holds.
- **A pupil's sign-in follows his record** (Kameel, the same day: "Yes, both
  change together"). A trigger on `player` (`player_name_followed`) writes the
  corrected name on his own account, as `player_own_accounts()` finds it, for
  whoever may correct the record today. Never a parent's or anybody else's. A
  pupil who also scores, and one who has left, follow. One row, as an adult's
  has, kept to initials on the audit log; one notice, without his name. An
  imported list can change only a name's capitals and spaces: that follows and
  is recorded, and sends no notice.
- **On the record.** `account_name_change` keeps one row a change: was, became,
  who, when, an optional reason. Append-only by trigger, the owner's session
  included. It has no foreign key, on purpose. The office may read it with the
  reason (no route returns it yet); a school's `audit.read` holders read it on the
  audit log (the new kind "Names"), without the reason, and with both names
  masked where it was a pupil's correction or the account is a pupil's today. Never public.
- **When an account goes, its names go.** A trigger on `app_user`
  (`account_names_emptied`) empties both names and the reason when the account
  is deleted, or kept empty by `pupil_claim_remove_account()`. Who, when and that
  a name changed stay. No row can be changed any other way.
- **A name** is letters of A to Z with their marks (and Æ Œ Ø Đ Ł ß), spaces,
  hyphens, apostrophes and full stops; a click is one "!" straight before a letter
  (!Xóbile, N!xau). Letters that pass for others (ǀ, ǃ, a dotless i), strokes
  laid over letters, and a name with no A to Z in it are refused.
- **Another adult's exact name** at the school needs a reason (`name_in_use`).
- **Two people at once.** The act is given the name the form was opened on, and
  is refused (`name_changed`) when that is no longer the name on record.
- **The person is told**, by one `system` notice: "Your name on SCRBRD was
  corrected to …". `notification_name_changed` lets him read it with no role at
  all.
- **Copies.** A match sheet (`match_official`) of a fixture from today on that has
  not started follows where it read as the old name did. Matches started or finished, signed forms, logs, an
  uploaded staff list and emergency contacts stay as written. The officials'
  register changes only when its keeper does the renaming.
- **The plain door shut.** `scrbrd_app` loses `UPDATE (name)` on `app_user`; no
  route used it.

`audit_log()` is re-emitted from the catalog with two insertions, found on code
and not on comments. No capability or role changes. Its proof is db/99 §182.

To paste:

- **Any time after db/200.** It does not need db/202, and db/202 does not need
  it: they may go in either order.
- **As the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`, or the
  SQL Editor's single run). It takes brief locks on `player`,
  `app_user` and `notification`, all at once and first; if they are not free within ten
  seconds it stops with nothing changed, and is pasted again. It can be pasted again, and
  the second run changes nothing. Pasting db/90 again afterwards would give
  `UPDATE (name)` back: paste db/203 after it.
- **Before the API of the same PR.** `services/api/expected-migrations.json`
  lists 203.

`sha256 b9345a577436d8334e4b2e67a3e99187105c45a471b9841953b13212906ecc75`.
<!-- ── end db/203 ── -->

<!-- ── db/204: held limits, the recovery route, disabling an account ── -->
#### Held bowling limits, the recovery route, and disabling an account (db/204)

`db/204_office_followups.sql` (branch claude/wip-followups-204-1223).
Pasted on the demo, then production, 24 Dec 2026, no match live, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

Functions only: no table, policy, role or capability changes, and no row is written.

- **A held bowling limit, on the match's day.** While a corrected date of birth's
  looser limits wait for the office (db/190), the limit held is read as of the
  match's day, as db/202 reads the ordinary one. Where the two dates of birth
  give different limits that day, the lower overs a spell and the lower overs a
  day hold: it is a child's limit, so the stricter answer when in doubt.
- **The owner's way back in** (§3b). Only the recovery route may call
  `owner_recovery_issue()`: with nobody signed in, in a transaction the route has
  marked. Wrong keys are limited to ten at once from one address, then one every
  twelve seconds; the right key is always answered. Behind a proxy that needs
  `PUBLIC_TRUST_PROXY_HOPS`, as the other address limits do.
- **Who disables an account** (Kameel, 23 Dec 2026: "The school's principal, as
  well as you"). A principal may disable the account of his own school's office
  or director of sport, with a reason, on the same record as every other; it is
  signed out everywhere. Switching it back on stays the owner's.
  **A principal's account is the owner's to disable**, and so are the DSO's, an
  account with a role at a second school, and one holding a role the principal
  could not end. `auth_office_refusal()` is not touched, so a sign-in code, an
  account's sign-ins and claims, a rename and an enable answer as before.
- **A boy's only parent.** Before a parent's account is disabled, the office reads
  by name each minor nobody else could answer for while it is off. It warns and
  stops nothing.
- **Player of the Match.** Whoever decides the captain's nomination reads when the
  scorer marked that boy captain. The audit already had it.

Its proof is db/99 §183.

To paste:

- **After db/203, as the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`,
  or the SQL Editor's single run). It locks no table. It can be pasted again, and
  the second run changes nothing. Pasting db/18, db/90, db/190 or db/202 again
  afterwards would undo its part: paste db/204 after them.
- **Just before the API of the same PR**, whose `services/api/expected-migrations.json`
  lists 204. Until that API is up, the recovery page can't issue a code, and
  nothing else changes. If the owner is locked out in between, finish the deploy;
  §3a's SQL works throughout.

`sha256 66670e1839b1a7fd7f82a6edc7df48ffde4296ea9412ce35e499f0c3dc3461b9`.
<!-- ── end db/204 ── -->

<!-- ── db/205: a check book with no ball ── -->
#### A check book with no ball does not hold up a result (db/205)

`db/205_empty_check_book.sql` (#562).
Pasted on the demo, then production, 24 Dec 2026, no match live, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

Functions only: no table, policy, role or capability changes, and no row is
written, decided or deleted.

- **The fault.** A second scorer opened a check book (db/183) and never scored a
  ball. His pad had sent the innings, the batters and the bowler, and those rows
  held the result: the umpire was asked to settle two books with nothing in one.
- **What changes.** A check book whose every row is the innings opened, batters,
  bowler, wicket-keeper or drinks holds nothing. Anything else in it, or any doubt,
  and the result is held as before: a ball, an undo, a penalty, a retirement, an
  innings closed, a ball already decided, a row that says no kind. A late ball
  from another phone always holds.
- **One question.** `result_confirm_blocker()` (db/114) and `results_to_confirm()`
  (db/185) both ask `match_ball_held()`. The settling screen asks
  `check_book_empty()` and leaves an empty book off.
- **The record keeps it.** The rows stay, undecided, and the audit log keeps who
  opened the book and when.

Its proof is db/99 §184.

To paste:

- **After db/204, as the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`,
  or the SQL Editor's single run). It locks no table. It can be pasted again, and
  the second run changes nothing. Pasting db/114 or db/185 again afterwards would
  undo its part: paste db/205 after them.
- **Before the API of the same PR**, whose `services/api/expected-migrations.json`
  lists 205.

`sha256 87380d639e9ea96bc220f90027210577f9a407c818a6e6e7bd8e0c433af05e94`.
<!-- ── end db/205 ── -->

#### A boy's consents, read again when his date of birth is corrected (db/206)

`db/206_redating_consents.sql` (#568). Pasted on the demo, then production, 24 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row; the after-step ran for no boy on either.

It goes after db/204 (it does not depend on db/205), as one run, before the API built with it. Safe to paste twice.

- Every consent door reads 18 through `adult_on()`. At a school that asks for no confirmed date, nothing answers differently. Where it does ask, an unconfirmed date makes nobody 18 and ends no parent's link.
- After a correction: his own link's stamp waits, the lift seat he took himself waits for a parent's yes until the meeting time, and each yes that no longer counts is one line on the office's "After a correction" list. No consent on record is rewritten or deleted.
- One adult with one child is counted again when a correction moves a boy across 18: a child left alone in a car, he or another, is no longer confirmed, and his family and the driver are told. A seat that waits for a parent's yes never counts as the second child, so the boy beside it is told at once; when the yes comes, the driver accepts the two together.
- A boy put right to 18 has his own stamp back, with the day he gave it.
- A link of a boy who has left, with no end because his date was unconfirmed, gets its end when the office confirms or corrects the date. If that ends it at once, the parent is told.
- A parent's yes to health monitoring given after the correction counts, and he is told.
- **Before switching `born_confirm_only` on at a school with boys on record: confirm the dates first, then turn the switch on.** From that moment every boy whose date is not confirmed is under 18 at every door, and nobody is told: his own yeses stop counting and a lift seat he took himself ends at the meeting time.
- At its end the paste runs the same step, once, for each boy already corrected from 18 to under 18, and says for how many in its last notice. It expects 0 today; if it says more, those boys' parents and the office have just been told. A second paste tells nobody again. No other row changes.
- The paste adds three triggers, on `player` and `player_born_change`, and stops after ten seconds if it cannot get a lock: run it again.

<!-- ── db/207: a parent sees what her child sees ── -->
#### A parent sees what her child sees (db/207)

`db/207_parent_sees_child.sql` (#574). Pasted on the demo, then production, 24 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

Kameel, 24 Dec 2026: "Parents must be able to see what a child can see. Parents
might be able to see a bit more, but essentially if a child can see their own
skills matrix, a parent should be able to see that." Coaches' notes stay the
coaches' own.

- **Three reads for a parent, about her own linked children only**, the ones a boy
  already holds of himself: his skills, their history and targets
  (`player.development.read`); his bowling and training load, the directive and
  its breaches (`player.workload.read`); the disciplinary records about him
  (`discipline.read`). A link that is waiting, refused, ended or not yet agreed
  opens none of it. She writes none of it, and reads no check-in and no
  coach's note or point.
- **The same figures he reads.** Whether a session took a register is now the
  server's yes or no (`training_register_taken()`), so her "since the last look"
  counts what his does. A bowling notice reaches her while he is on the side it was
  written to, as it reaches him (`notification_as_he_reads_it`, a restrictive
  policy). The rewards rank never sets her sons against each other.
- **No new screen**, and no menu changes.

**Conduct waits for the school.** Kameel, 21 Oct 2026 (READERS_child_data Q5, Q15):
a parent reads the disciplinary record only once the school's information officer
has signed off. No school's families are on the platform yet, so the permission
ships now and the sign-off is a step in `docs/pilot/PILOT_PLAN.md`, before any list
is loaded. If the answer is no: `DELETE FROM role_capability WHERE role =
'guardian' AND capability = 'discipline.read'`, and roles.mjs in the same change.

The agreement parents accept (popia-2026-01) still describes what they could read
before. Its new text is its own part of this work.

Its proof is db/99 §185.

To paste:

- **After db/204, as the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`,
  or the SQL Editor's single run). It needs neither db/205 nor db/206. It locks
  `notification` for a moment. It can be pasted again, and the second run changes
  nothing.
- **db/116 can not be pasted again after it.** db/116's own check refuses a parent
  who holds `discipline.read`, and its paste stops there, changing nothing.
- **Just before the API of the same PR**, whose `services/api/expected-migrations.json`
  lists 207. That API calls `training_register_taken()` and
  `reads_only_as_parent()`, so it must not run before the paste.

To take it back: delete the three `guardian` rows from `role_capability`. The
functions and the policy then answer as they do for everybody else.
<!-- ── end db/207 ── -->

<!-- ── db/208: a coach shares one note ── -->
#### A coach shares one note with a boy and his parents (db/208)

`db/208_shared_note.sql` (#574). Pasted on the demo, then production, 24 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.
Design: docs/design/SHARED_NOTE_AND_TERMS.md. Its proof is db/99 §189.

- One new table, `development_note_share`. The paste shares nothing: every note
  stays the coaches' own until its author shares it. No role gains a permission.
- A note's author shares its words with the boy and every parent whose link reads
  him, and takes them back. Under 18, he reads nothing until a parent can.
- The principal now reads the coaches' notes on the boy's page. The permission
  was already his; the screen is new.
- The agreement parents accept (`popia-2026-01`) is corrected in place in the same
  PR. **Check production again before merging:** if a real family has agreed to it,
  it needs a new version instead.

To paste:

- **After db/207, as the schema owner, as one run.** It locks `notification` and
  `development_note` for a moment. Pasting it twice changes nothing.
- **Just before the API of the same PR**, whose `services/api/expected-migrations.json`
  lists 208. That API's `notes` read uses the new table, so it must not run
  before the paste.
<!-- ── end db/208 ── -->

<!-- ── db/209: the second sign-in step, its state ── -->
#### The second sign-in step: its state and the shared gates (db/209)

`db/209_second_step_state.sql` (#575). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

Staff pass a passkey (fingerprint, face or PIN) before a child's sensitive record
opens. It holds 15 minutes, for that session. It is never asked at sign-in, and
never of coaches, families or pupils. **It is off until the owner turns it on**,
first for the platform and then school by school. Nothing turns it on yet, nobody can
set up a passkey yet, and **no answer changes on the paste**.

- **What it asks for** is a list in the model: `SECOND_STEP` in
  `packages/policy/src/capabilities.mjs`, carried by a new column,
  `role_capability.second_step`. A capability granted by a later file is asked for
  unless that file sets the column to `false`. The roles never asked are
  `SECOND_STEP_EXEMPT` in `roles.mjs`.
- **Three empty tables**, closed to the application: `second_step_switch` (where it is
  on), `second_step_key` and `second_step_confirmation`. `auth_session` gains
  `step_at` and `step_by`.
- **`app_session_begin()`** works out once per request whether the person has passed.
- **The step is asked last** in `app_can()`, `app_can_but_scorer()`,
  `app_can_but_player()`, `app_holds()`, `app_may_grant()`, `app_may_grant_at()` and
  `account_principal_at()`, in lines marked `db/209`. `app_can_held()` is `app_can()`
  without them; no gate calls it yet.
- **`second_step_kept()`** answers what the caller holds that is shut to her now, from her
  appointments alone. The API says "locked" from it, so the word never depends on
  whether there is a record.
- **What it costs while off**: about 10 ms on a school's whole player read (409 boys,
  roughly 200 ms before), and nothing that can be measured on a live score.

No route and no screen changes. Its proof is db/99 §187.

To paste:

- **After db/207, as the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`,
  or the SQL Editor's single run), with no match being scored. It locks `auth_session`
  and `role_capability` for a moment, first thing and in the order a request takes them,
  and stops, changing nothing, if one of the bodies it edits is not the one it expects.
  **"deadlock detected"**: nothing changed. Paste it again. It can be pasted again, and the second run changes nothing.
- **Earlier files after it.** db/129 and db/187 refuse to be pasted again: they pin
  `app_can()`. db/206 and db/207 can still be pasted again. **db/85 and db/203 go in
  without a word and put back a body without the step** (`app_session_begin()`,
  `account_principal_at()`): after either, paste db/209 again. db/23, db/35, db/77 and
  db/171 also put back an old body of one of the seven, and undo later files besides;
  they are not to be pasted again, as before.
- **Just before the API of the same PR**, whose `services/api/expected-migrations.json`
  lists 209. That API calls nothing new, and an older one runs on it unchanged.

To take it back while the switch is empty: nothing is needed, it changes no answer.
<!-- ── end db/209 ── -->

<!-- ── db/210: notices of a new parent link and a sign-in code; a DSO's reads of the log ── -->
#### Who is told of a new parent link and a sign-in code (db/210)

`db/210_link_and_code_notices.sql` (#575). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **A new verified parent link** sends one notice each to the child's other
  guardians whose links are live and to the principal: who was linked, to which
  child, by whom, on what day, and what to do if it is wrong. Where the principal
  made the link or is the parent linked, or the school has no principal on the
  platform, the director of sport is told instead. The person linked is not told,
  and a refused link tells nobody. No pupil's account is told of a link.
- **A sign-in code issued by one person for another** sends one notice each to the
  account's owner and to the director of sport, or to the principal where the
  director issued it or it is hers (or there is no director). It never holds the
  code. The owner's own recovery code tells nobody.
- **A notice that names a child is written about him**, so it is read by whoever may
  read of him that day, and a parent's goes when her link does. A parent who has not
  agreed the terms yet reads hers once she has.
- **A Designated Safeguarding Officer's reads of the reading log and the audit log**
  are filed as safeguarding rows, so the school's DSOs see them and nobody else
  does, whatever else that person is at the school. Everybody else's reads, and a
  DSO's reads of anything else, are filed as before.
- **No new screen and no API change.** A phone's lock screen shows no word of a notice.
- **The first three of a day, then a count.** The principal and the director of sport
  are sent the first three links, and the first three codes, of each day at the
  school by name. After that one notice for the day counts them all, so a family
  list or a morning of setting up staff does not fill anybody's notices. The other
  parents, and each account's owner, are always sent their own.

Its proof is db/99 §188.

To paste:

- **After db/207, as the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`,
  or the SQL Editor's single run). It needs neither db/205, db/206 nor db/209. It
  locks `assignment_subject`, `login_code` and `access_log` for a moment. It can be
  pasted again, and the second run changes nothing.
- **Before the API of the same PR**, whose `services/api/expected-migrations.json`
  lists 210.
- It changes no row. Links and codes already there raise no notice, and log rows
  already written stay as they are.

To take it back: drop the triggers `assignment_subject_link_told`,
`login_code_told` and `access_log_dso_filed`.
<!-- ── end db/210 ── -->

<!-- ── db/211: the second sign-in step, the other gates ── -->
#### The second sign-in step: the gates that need their own word (db/211)

`db/211_second_step_gates.sql` (#575). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

db/209 taught the shared gates to ask for the second sign-in step. This settles the
places where the shared answer alone is not the right one. The step is still off
everywhere, and **no answer changes on the paste**. Once it is on:

- **Never asked:** recording a new injury, raising a concern, and reading the staff
  list and its roles. Reviewing or clearing an injury is asked, and answers
  `second_step_needed`.
- **Now asked:** opening what a safeguarding officer shared. The step is asked before a
  share is looked for, so a person with none is told the same.
- **The ground screen** names a side as it did.
- **A printed code** reads the never-public mark and does not change it: that wants the
  phone. (Working a safeguarding concern wants it too: db/209.)
- **Notices.** The locked screen tells a safeguarding officer that notices may be
  waiting, always the same words and no number. Her
  phone is still told, with the same fixed words as before: the push worker asks
  `notice_may_reach()`, and `push_notice_plain()` for the notice's kind and urgency.
- **The requests waiting to be decided** open with the step, as db/209 left them.

No route and no screen changes but the push worker's question and the status of that
one answer. Its proof is db/99 §191, which also holds the list of every function and
policy that reads a guarded record without asking for the step, each with its reason:
a new one, or a changed one, fails the run until somebody has read it.

To paste:

- **After db/209, as the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`,
  or the SQL Editor's single run), with no match being scored. It locks `auth_session`
  and the nine tables for a moment, first thing, and stops, changing nothing, if a
  function or policy it edits is not the one it expects. **"deadlock detected"**: nothing
  changed. Paste it again. It can
  be pasted again, and the second run changes nothing. db/209 can be pasted again after
  it.
- **An earlier file that writes one of the same functions or policies**, pasted again
  after this, puts back its own: paste db/211 again after it, and it stops if what it
  finds is not what it expects.
- **Just before the API of the same PR**, whose `services/api/expected-migrations.json`
  lists 211: its push worker asks the new question. An older API runs on it unchanged.

To take it back while the switch is empty: nothing is needed, it changes no answer.
<!-- ── end db/211 ── -->

<!-- ── db/212: the second sign-in step, keys and people ── -->
#### The second sign-in step: keys, and who confirms them (db/212)

`db/212_second_step_keys.sql` (#575). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

A passkey set up, confirmed on a call and passed; eight printed codes; a lost phone; and
the function that turns the step on. **It is still off, and no answer changes on the
paste**: `second_step_switch` ships empty and nothing here fills it. Setting up and
confirming work while it is off, so a school is ready before it is asked. The routes
under `/api/second-step/` call it (below), and no screen shows it yet.

- **Three empty tables**, closed to the application: `second_step_code`,
  `second_step_challenge` and `second_step_try`; and the rest of the columns of
  `second_step_key` and `second_step_confirmation`. Codes, the six digits, challenges
  and the owner's secret are kept only as hashes.
- **Who confirms whom** is the table at the head of the file. A confirmation is for one
  role at one school and is never deleted; a role given again waits again.
- **A key lost or refused signs that person out everywhere and ends her scoring pad's
  credential** (`second_step_key_ended`, a new reason in the checks of `auth_epoch` and
  `pad_resume_credential`). So never during play. One replaced, by a second try at
  setting up or by a new phone confirmed over the old, signs nobody out and ends no pad:
  she touches her phone again before a private record opens.
- **The owner's part, where nobody else can** (Kameel, 24 Dec 2026): a school's office,
  medical staff, sports administrator and director of sport while the school has no
  principal at all; and a union's or the federation's safeguarding officer while no
  other officer there can, on the log, with that body's office told. Never a school's
  officer that way, but the first there ever.
- **While he is the only owner** he may confirm people he appointed. A sign-in code he
  issued, or a Google sign-in he confirmed, in the last 30 days rules him out like
  anybody else, and his list says so.
- **The union's part** (both of a school's officers locked out, and switching off an
  officer's lost phone) is the federation's where a province has no union.
- **On the log** as `second_step`, and as `safeguarding.second_step` for anyone who holds
  a DSO appointment: those rows only that school's DSOs read.
- Its proof is db/99 §190.

To paste:

- **After db/209 and db/211, as the schema owner, as one run** (`psql -1 -v
  ON_ERROR_STOP=1 -f`, or the SQL Editor's single run), with no match being scored. It
  locks `auth_session`, `auth_epoch`, `pad_resume_credential` and `role_assignment` for a
  moment, first thing, and stops, changing nothing, if db/211 is missing or one of the
  two checks is not the one it expects. **"deadlock detected"**: nothing changed. Paste
  it again. It can be pasted again, and so can db/209 after it. db/85
  after it needs db/209 again, as before.
- **Before the API of the same PR**, whose `services/api/expected-migrations.json` lists
  212. An older API runs on it unchanged.

**Its API** (branch claude/wip-second-step-6-1224): `/api/second-step/*`, one route for each
function (`services/api/auth/second-step-api.mjs`). It needs the address of §3d and, for the
owner's own phone, the secret of §3c; without them those routes answer that they are not
configured. With the switch empty no other answer changes. **Rotating `SESSION_SECRET` ends
every printed code and any six digits on a screen**, which are hashed with it: phones still
work, and people print new codes.

To turn it on, once its screens are out (`second_step_turn_on()`):

- The **owner** does it, signed in, with his own key confirmed and passed within 15
  minutes: the platform first, then a school at a time.
- It refuses a school without a confirmed principal and two confirmed DSOs, and a union
  or the federation without two confirmed DSOs (neither has a principal), and answers
  with the name and role of everybody else there whom nobody has confirmed. They are
  shut out of private records until somebody does.

**To turn it off** is a paste by the owner; no function and no screen does it. One school,
then everywhere:

```sql
DELETE FROM second_step_switch WHERE school_id = '<the school id>';
DELETE FROM second_step_switch;
```

Keys, confirmations and codes stay as they are. To take the file back while the switch is
empty: nothing is needed, it changes no answer.
<!-- ── end db/212 ── -->

<!-- ── db/213: a safeguarding concern never waits quietly ── -->
#### A safeguarding concern never waits quietly (db/213)

`db/213_concern_not_quietly.sql` (#575). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **The union's number.** A union's row (or the federation's) can hold the number it
  publishes for safeguarding. The form that raises a concern then says "If this can't
  wait, ring {union} on {number}", to staff, parents and pupils of that union's schools.
  With no number there is no line.
- **After a day.** A concern nobody who holds it has opened 24 hours after it was raised
  is told once to the school's safeguarding officers and the union's: "A safeguarding
  concern has been waiting a day", and the school's name. Nothing else is in it, and it
  never goes to the person the concern names. One already opened or closed sends nothing.
  Who receives a new concern is unchanged.
- **It needs no setting.** The API's hourly sweep asks for it, so the notice comes in the
  hour after the day is up, or when the server next wakes. Concerns that have already
  waited a day are told at the first sweep.
- Its proof is db/99 §192.

To paste:

- **After db/212, as the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`,
  or the SQL Editor's single run). It locks `school` and `safeguarding_concern` for a
  moment, and can be pasted again.
- **Before the API of the same PR**, whose `services/api/expected-migrations.json` lists
  213. An older API runs on it unchanged, and tells nobody of a waiting concern.

**To set the number.** No screen does it yet. The union's own office or the owner may, by
`POST /api/schools/<the union's id>/safeguarding-phone` with `{"phone": "031 555 0199"}`
(blank takes it down); or paste, as the schema owner:

```sql
UPDATE school SET safeguarding_phone = '031 555 0199' WHERE kind = 'union' AND province = 'KwaZulu-Natal';
```

To take the file back: paste `DROP FUNCTION safeguarding_waiting_told();` with the older
API running. The columns can stay.
<!-- ── end db/213 ── -->

<!-- ── db/214: notices by email ── -->
#### Notices by email (db/214)

`db/214_email_outbox.sql` (#576). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **Off when pasted, and off until you switch it on** (below). Off, no notice is queued.
- **What it does once on.** A person with a notice waiting gets one email that says so,
  with her school's name and a link. It never says what the notice is about or names a
  child. At most one every 12 hours, except for an urgent notice, which goes at once, and
  one about a match in the next 36 hours, which goes within minutes (Kameel, 24 Dec: "all
  as recommended"). Never to a pupil under 18, and never about a safeguarding concern.
- **Who.** Only people whose address is proven: they signed in with Google at it, or
  confirmed it. Somebody who uses the office's code is shown the address on her account,
  once on Home and in Settings, and can have a link sent to it. Confirming turns emails on.
- **The office cannot change an address in the app.** A parent whose address was typed
  wrongly can't confirm it; she can add Google under Ways to sign in.
- Its proof is db/99 §193, and `tools/smoke-email.mjs`.

To paste:

- **After db/213, as the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`,
  or the SQL Editor's single run). It locks `notification` for a moment, and can be
  pasted again.
- **Before the API of the same PR**, whose `services/api/expected-migrations.json` lists
  214. An older API runs on it unchanged and sends nothing.

To switch it on:

1. In Postmark: open an account and a server, verify the sending domain (its DKIM and
   Return-Path records), and ask for approval to send. Use the default transactional stream.
2. On the API's service set `EMAIL_FROM` (an address at that domain), `POSTMARK_WEBHOOK_SECRET`
   (16 characters or more, made up) and, last, `POSTMARK_SERVER_TOKEN` (the server's API
   token). Set `WEB_ORIGIN` to the app's https address too (`https://app.scrbrd.co.za`): the
   links use it, and without it email stays `incomplete`. Render has run without it until now.
3. In Postmark, under the stream's Webhooks, add `<the app's address>/api/email/postmark`
   with Basic auth: any username, and the password `POSTMARK_WEBHOOK_SECRET`. Tick Bounce,
   Spam complaint and Subscription change.
4. `/api/health` says `email`: `on`. `incomplete` means the token is there and one of the
   others is not: nothing is sent.

To stop: take `POSTMARK_SERVER_TOKEN` away and restart. What was waiting is dropped, and
switching on again sends nothing older.
<!-- ── end db/214 ── -->

<!-- ── db/215: the principal or the director of sport lets a listed parent in ── -->
#### The principal or the director of sport lets a listed parent in (db/215)

`db/215_school_lets_a_parent_in.sql` (#580). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.
Kameel, 24 Dec 2026: "Yes, principal or director of sport can do it too."

- **Who.** The office, the principal and the director of sport each confirm or decline a
  listed parent's Google sign-in. Whoever made or checked her link does neither, nor does
  anybody who is family of the same boy, whatever role he holds. Still two people for every parent.
- **What they judge by.** Each waiting row says whose parent she is, who listed her and on what
  day, and whether Google has opened the account before.
- **What for.** Her first sign-in only, on an account that is a parent's and nothing else,
  whose every link is to a boy at that school. No code, account, link or role comes with it.
- **Who hears.** The boy's other guardians, else the principal, else whoever listed her,
  the office, the director of sport, the owner; never the person who confirmed. She is told herself,
  and so is anybody whose sign-in the office removes. The third decline of one account's claims
  tells the principal, or the director of sport where the principal declined it.
- It is behind the second step, as the office's confirm is, and wants the passkey.
- Its proof is db/99 §194.

To paste: **after db/213, as the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`,
or the SQL Editor's single run), **before the API of the same PR**, which lists 215 in
`services/api/expected-migrations.json`. It can be pasted again. An older API runs on it.
<!-- ── end db/215 ── -->

<!-- ── db/216: parent links and the office ── -->
#### Parent links the office finishes, and the week's links read (db/216)

`db/216_parent_links_office.sql` (#580). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **The coach's Confirm** stands for a boy the office has listed nobody for and
  whose parents' links have never changed. For every other boy the office finishes
  the request, and the coach is told that and no more.
- **"Parents are linked by the office only"** is a mark on a boy, set and ended in
  Edit Profile by the office, the principal or the DSO. It keeps who and when, and
  no reason. A family-list row for a parent of his then waits for the office. When
  a parent is linked to a marked boy, and when a mark ends, the DSO and whoever set
  it are each told, every time.
- **Parent links to read** lists every link made or ended that nobody has read, by
  name, oldest first and however old; any week can be looked back on. The office
  reads it; the principal or the DSO signs, twenty-five at a time, with whole
  addresses to check. A link is read by somebody other than the person who made or
  ended it, and by no parent of that boy. On a Friday the principal's To do asks for
  it while one is unread. A link unread for fourteen days tells the principal and the
  owner, once a week, on the API's hourly sweep.
- **A parent's request** is answered by nobody who is, or was, a parent of that boy.
- **When a person ends a parent's link to a boy under eighteen** the principal is
  told by name, every time, or the DSO where the principal ended it, or the owner
  where there is neither.
- **A new lift policy** asks drivers for clearance unless the principal says not. A
  policy already signed keeps what was signed.

Its proof is db/99 §196.

To paste:

- **After db/215, as the schema owner, as one run.** It does not need db/214. It
  locks `family_register`, `guardian_link_ending`, `assignment_subject` and
  `lift_policy` for a moment. It can be pasted again, and the second run changes nothing.
- **Before the API of the same PR**, whose `services/api/expected-migrations.json`
  lists 216. The requests read of that API does not answer without it.
- It changes no row.
<!-- ── end db/216 ── -->

<!-- ── db/218: the umpire's over, and a side that isn't eleven ── -->
#### The umpire's over, and a side that isn't eleven (db/218)

`db/218_umpires_over.sql` (#580). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **What it does.** SQL reads the pad's two new events as the pad does: an over the umpire
  ended at five or seven balls is one over, and an innings ends when nobody is left to bat.
  Results, the live score, bowling figures, careers and the public log agree with the pad.
- **A match already on record does not move.** The paste reads every result, live score,
  bowling figure, over and public log before and after, and stops if one differs.
- Its proof is db/99 §198, and `tools/smoke-umpires-over.mjs`.

To paste:

- **After db/214, as the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`,
  or the SQL Editor's single run). It adds an index to `ball_event`, so not while a match
  is being scored. It can be pasted again.
- **Before the API and the app of the same PR**, whose `services/api/expected-migrations.json`
  lists 218. An older app runs on it unchanged.
<!-- ── end db/218 ── -->

#### A fixture put right, and everybody who would come told (db/219)

`db/219_fixture_put_right.sql` (#580). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **What it does.** The side, the opponent, the format and the overs of a
  fixture can be corrected until the scorer's pad begins. Boys picked for a
  side that changes come off the sheet, and answers from boys not of the new
  side move to the history. Any change to a fixture still to be played, a new
  time or ground included, is told to both sides that are on SCRBRD, whether
  or not a family had answered, and to the officials by name. An official is
  told when he is put on a match or taken off it.
- **When.** After db/213, as the schema owner, as one run. Safe twice. It
  locks `match`, `match_official` and `notification` for a moment to add its
  triggers and one read policy: not during a match.
- **Order with the code.** Paste it before the API that goes with it: without
  it the new API would change a side and leave the wrong boys picked, and tell
  nobody. An older API runs on it unchanged.
- **Proof.** db/99 §199.

<!-- ── end db/219 ── -->

<!-- ── db/220: staying signed in ── -->
#### Staying signed in (db/220)

`db/220_staying_signed_in.sql` (#580). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **Off when pasted, and off until you switch it on** (below). Off, everybody signs in
  again after 30 minutes or a refresh, as today.
- **What it does once on.** On a device somebody says is their own, SCRBRD opens as they
  left it: a parent or pupil for 30 days after last opening it, a coach or scorer for 14,
  and staff with private records for 12 hours, only where the second step is on (Kameel,
  24 Dec: "all as recommended"). `docs/design/STAYING_SIGNED_IN.md` has the rules.
- **A new code from the office signs the person out on every other device.** Her pad goes
  on scoring its match.
- Its proof is db/99 §200, `tools/smoke-stay.mjs` and `tools/smoke-browser-stay.mjs`.

In this order:

1. **Paste it after db/212, as the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1
   -f`, or the SQL Editor's single run). It locks `auth_session` for a moment, so not
   during a match. It can be pasted again.
2. **The API**, whose `services/api/expected-migrations.json` lists 220. An older API runs
   on the pasted schema unchanged.
3. **The app** (the same deploy, where the API serves it). `/api/health` says `stay`: `off`.
4. **The switch:** Platform page, "Staying signed in" (directly under Health), Turn it on. If the second step is on
   for the platform, touch your own phone first. `/api/health` then says `stay`: `on`.
   Whoever is signed in signs in once more, and is kept from then on.

**Pasting older files again.** db/198 refuses after this one (one function and one check
are newer), and changes nothing by refusing. db/85 does not refuse: it takes one function
back, so paste db/220 again after it.

**To go back,** turn the switch off on the same page: every device is out within 30
minutes, and no pad stops. Nothing needs unpasting. If the page can't be reached, as the
schema owner: `delete from stay_switch;`
<!-- ── end db/220 ── -->

<!-- ── db/224: an older ball put right, in its own place ── -->
#### An older ball put right, in its own place (db/224)

`db/224_older_ball_in_place.sql` (#581). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **What it does.** An approved correction puts the ball as it should have been in the
  old one's place. Every other ball stays as it was bowled, and a finished innings stays
  finished on the corrected figures. The scorer says what the ball was, in the Match
  Centre; the director of sport reads what moves before approving. The ball as it was
  first written stays in the log. An innings' state also counts how many ends are empty,
  so "nobody left to come in" ends it when one of two was filled.
- **A match already on record does not move.** The paste reads every log, result, over and
  public log before and after, and stops if one differs.
- Its proof is db/99 §204, and `tools/smoke-older-ball.mjs`.

To paste:

- **After db/218, as the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1 -f`,
  or the SQL Editor's single run). It replaces the view every score is read from, so not
  while a match is being scored. It can be pasted again. Pasting db/152 or db/218 again
  afterwards stops with an error and changes nothing.
- **Before the API and the app of the same PR**, whose `services/api/expected-migrations.json`
  lists 224. An older API runs on it, and takes a ball out as it did.
- **Requests already waiting** say only that a ball was wrong. One that would move other
  figures is refused in words: decline it, and the scorer asks again.
<!-- ── end db/224 ── -->

<!-- ── db/221: the groundsman's word ── -->
#### The groundsman's word: Ready, Not yet, Can't play (db/221)

`db/221_ground_word.sql` (#580). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **What it does.** The ground staff say, for a ground and for today or tomorrow, that it is
  ready, not yet (and when they look again), or can't be played on (and why). Everybody on
  the fixture reads one sentence, both sides' families included, and a published fixture's
  public page says it too, with no name. The school calls the match off or lets it stand
  from the top of Today. His word never changes the match (Kameel, 25 Dec).
- **Who is told.** One `fixture` notice to each side: "In doubt" is pushed, "Ready" is not.
  A later word, a toss, a call-off or a move takes the earlier one back.
- **"Can't play" also closes the ground for that day**, and his next word opens it again. A
  closure anybody else made is left alone.
- Four new tables, all closed to the application; no new capability, role or policy.
- Its proof is db/99 §201 and `tools/smoke-browser-word.mjs`.

In this order:

1. **Paste it after db/220, as the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1
   -f`, or the SQL Editor's single run). It adds a trigger to `match` and to `match_toss`,
   which locks each for a moment, so not during a match. It can be pasted again.
2. **The API**, whose `services/api/expected-migrations.json` lists 221. An older API runs
   on the pasted schema unchanged. The new API without the paste refuses the word and its
   read, and a public match page: paste first.
3. **The app** (the same deploy).

**To go back,** put the older API and app back. The words stay, nobody reads them, and
their notices lapse six hours after each match starts. To stop the notices too, as the
schema owner: `drop trigger ground_word_on_match on match; drop trigger ground_word_on_toss
on match_toss;`
<!-- ── end db/221 ── -->

<!-- ── db/222: umpires and a scorer on a match ── -->
#### Umpires and a scorer on a match, and a school's own umpires (db/222)

`db/222_school_umpires.sql` (#580). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **What it does.** A school's director of sport or sports administrator keeps
  the school's own umpires (`school_official`: a name, and a phone or an email,
  adults only) and puts one person at a time on a home match as umpire or
  scorer, or takes one off, from "Umpires and scorer" in the match's details.
  Nobody else reads the list. An umpire with an account can act for that duty on
  that match at once. One without is linked when he first signs in with Google
  as the address the school wrote down: no account is made for him before that.
- **Who puts it right.** The same two people, on the same sheet: "Correct" for a
  name, phone or email (a corrected email moves the matches still to come to the
  right person), "Remove" to retire him, which deletes his phone and email.
- **When.** After db/219, as the schema owner, as one run. Safe twice. It locks
  `match_official` and `auth_identity` for a moment, to add a column and a
  trigger: not during a match.
- **Order with the code.** Paste it before the API that goes with it, which
  lists 222 in `services/api/expected-migrations.json`. An older API runs on it.
- **Needs.** Officials switched on for the school (Settings, Modules).
- **Proof.** db/99 §202, and the walk `browser-match-officials`.

<!-- ── end db/222 ── -->

#### Two boys of one name (db/223)

`db/223_two_boys_one_name.sql` (#580). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **What it does.** Two boys of one name at a school each keep their own record (Kameel,
  24 Dec). The office may add, import or rename a boy to a name already in use when the
  dates of birth differ. One name and one date of birth is one boy, and is refused.
- **What people see.** Where two boys share a name, lists and notices say which: "Themba
  Nkosi (U15A)", or by squad number on one side. Everybody else reads as before. Public
  pages say nothing new.
- It writes no row. It replaces twenty-seven functions that name a boy, each pinned to the version in
  place, and stops with the function's name if one differs.
- Its proof is `db/99` §203, `tools/smoke-names-apart.mjs` and `apps/web/test/name-apart.test.mjs`.

In this order:

1. **Paste it after db/220, as the schema owner, as one run.** It can be pasted again.
2. **The API and the app** (one deploy). The new API needs the paste first; an older API
   runs on the pasted schema unchanged.

<!-- ── db/225: what a coach needs on the day ── -->
#### What a coach needs on the day (db/225)

`db/225_coach_on_the_day.sql` (#580). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row. Kameel, 24 Dec.

- **A coach who scored a finished match may ask for a correction to it**, on the Match
  Centre's Full time card. The director of sport or the principal decides it, as before,
  and never whoever asked. A coach who didn't score it can't ask.
- **A coach may postpone or call off his own side's friendly, on the day, until the toss.**
  From his Home, where the ground staff said "Can't play" or "Not yet", or at the top of
  the fixture's Match details. A league match, another day, or a match the umpires have is
  refused, with why and whom to ring. Both sides' families hear once, as when the office
  does it. He puts back on what he called off, that day, on the fixture; what the office
  called off is the office's. A postponed match goes back on when the office gives it a new
  date.
- `coach` gains `scoring.amend.request` and `fixture.cancel`, each narrowed by one function.
  One new table, closed to the application. Two of db/221's functions are edited in place,
  each checked by md5 first.
- Its proof is db/99 §205 and `tools/smoke-browser-coach-day.mjs`.

In this order:

1. **Paste it after db/221, as the schema owner, as one run.** It adds a trigger to `match`,
   which locks it for a moment, so not during a match. It can be pasted again. db/24 can't
   be pasted again after it: that file's own check names the two roles that could ask then.
2. **The API**, whose `services/api/expected-migrations.json` lists 225. The new API without
   the paste refuses a match's list of corrections: paste first.
3. **The app** (the same deploy).

**To go back,** put the older API and app back, and as the schema owner: `delete from
role_capability where role = 'coach' and capability in ('scoring.amend.request',
'fixture.cancel');`
<!-- ── end db/225 ── -->

<!-- ── db/226: hurt, off the field ── -->
#### Hurt, off the field (db/226)

`db/226_hurt_off_the_field.sql` (#581). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row. Kameel, 24 Dec.

- **A boy's coach or team manager records that he came off hurt**, on the match's Coach tab,
  on the day: who, and when; then "He's back on" or "That was a mistake". No diagnosis and no
  words of his own. It works with no signal: it is kept on the phone and sent with the time it
  happened. Anybody else who picks that side (the director of sport, the sports office) can too.
- **While it stands he can't be picked yet.** Whoever reads that a boy is injured today reads
  that and no more. No team-mate, no captain and no other family reads anything.
- **His parents have a notice each time**, urgent when he comes off. A push carries no name.
  Where no parent of his is linked, the coach is told that nobody at home knows.
- **Medical staff find him at the top of Who's out**, and record the injury from there or say
  there is nothing to record. Where the school has nobody medical on SCRBRD, the coach is told
  to ring his parents, and the director of sport closes it once they've been spoken to (the
  principal, where there is no director).
- One new table, closed to the application. No new capability, and no existing function changes.
- Its proof is db/99 §206, `tools/smoke-hurt.mjs` and `tools/smoke-browser-hurt.mjs`.

In this order:

1. **Paste it after db/225, as the schema owner, as one run.** It changes no existing table. It
   can be pasted again.
2. **The API**, whose `services/api/expected-migrations.json` lists 226. The new API without the
   paste fails the availability, readiness and injury status reads: paste first.
3. **The app** (the same deploy).

**To go back,** put the older API and app back. The table can stay: nothing reads it.
<!-- ── end db/226 ── -->

<!-- ── db/227: the toss, put right after the innings opened ── -->
#### The toss, put right after the innings opened (db/227)

`db/227_toss_taken_back.sql` (#581). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row. Kameel, 25 Dec.

- **A toss confirmed wrong is put right on the pad**, before a ball is bowled: the scorer takes
  the innings' opening back and answers the toss again. The second innings started too soon goes
  back the same way, to the break. Nothing is deleted: each entry is undone in the log.
- **Only whoever holds the pen, on the phone that holds it,** and only while nothing of the match
  stands. Once anything stands again the toss is locked as it was.
- An away side's scorer who holds the pen may put it right too, the host's toss included.
- The match's status does not change, and nobody is told anything again.
- No table, policy or capability changes. One new function, closed to the application; two
  existing ones ask it.
- Its proof is db/99 §207.

In this order:

1. **Paste it after db/226, as the schema owner, as one run.** It can be pasted again.
2. **The API**, whose `services/api/expected-migrations.json` lists 227 and whose laws check
   takes an opening back.
3. **The app** (the same deploy). An app that takes an opening back before the paste is told the
   toss is locked, and sends nothing more: paste first.

**To go back,** put the older API and app back. The functions can stay.
<!-- ── end db/227 ── -->

<!-- ── db/228: the bowling watch reads one day ── -->
#### The bowling watch reads one day (db/228)

`db/228_bowling_day_one_day.sql` (#581). Pasted on the demo, then production, 25 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row. Kameel, 25 Dec.

- **On every ball the database checks whether the bowler is past his overs for the day.** To count
  one day it read the log of every match ever scored. It now reads only that day's matches with a
  ball of his in them. The answer, the words and who is told are the same.
- On 521 matches and 124,896 balls one ball's check took about 500 ms before and 25 ms after, on a
  development machine.
- One function changes. No table, index, policy or capability changes, and no row is written.
- Its proof is db/99 §208.

**Paste it after db/227, as the schema owner, as one run.** It can be pasted again. The API that
lists 228 in `services/api/expected-migrations.json` goes after it. No app waits for it. **To go
back,** nothing: the older API and app work with it.
<!-- ── end db/228 ── -->

<!-- ── db/229: where he is going, who drives, who is on the bus ── -->
#### Where he is going, who drives, who is on the bus (db/229)

`db/229_where_and_who_drives.sql` (#582). Pasted on the demo, then production, 26 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row. Kameel, 25 Dec.

- **The ground's name, and nothing else of it,** to whoever may read the fixture, a visiting boy
  and his family included, and to the driver of a live trip to it.
- **Whoever books a school's buses** is given its live drivers, by id and name, and names or
  changes one on a booked trip until the bus has left. Whoever may read a trip, a parent
  included, reads its driver's name.
- **Who is on the bus** is `trip_contacts()`, unchanged: the same readers, the same days, the same
  log. A new function says why there is no list: a word, two counts and a day, never a name.
- **A booked trip put right** tells that side's families, boys and staff once of a new time, with
  the old one beside it, and its driver by name of a new time or vehicle.
- **A bus called off, and put back on,** by whoever books it, until it has left: the same people
  are told once each way. Put back on, a driver who has left or whose clearance has lapsed is not on it.
- **The return time after the bus has left,** by its driver or whoever books it, until six hours after
  it was due back. The side is told once a change: "is now back at 18:30, it was 17:45".
- **A bowling load on the wrong boy, taken back** by whoever recorded it or may record it for him. The
  row is kept with who and when; `load_day`, which every figure of load reads, leaves it out.
  `load_entry` gains two columns.
- Six new functions for the application, two triggers on `trip` and one on `load_entry`, all pinned; one restrictive policy
  on `notification`, so a bus's notice doesn't reach the school's other drivers. The view `load_day`
  changes, and one existing function, `trip_vehicle_fits()`: a vehicle taken off the register no longer stops its trip being
  called off. The file refuses to run over a body or a view it doesn't know. Its proof is db/99 §209.

In this order:

1. **Paste it after db/227 and db/228, as the schema owner, as one run.**
   It needs nothing of db/228. It can be pasted again.
2. **The API**, whose `services/api/expected-migrations.json` lists 229. It reads fixtures and trips
   through the new functions, so it can't go before the paste.
3. **The app** (the same deploy).

**To go back,** put the older API and app back. The functions, the triggers and the policy can stay.
<!-- ── end db/229 ── -->

<!-- ── db/230: put right where the person stands ── -->
#### Put right where the person stands (db/230)

`db/230_put_right.sql` (#582). Pasted on the demo, then production, 26 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row. Kameel, 25 Dec.

- **A training session** can be cancelled, put back on, or moved to another day, time or place, by
  whoever may schedule one for that side. The side is told once for each change, old and new, in a
  notice that repeats nothing the coach wrote. One whose register is marked can be corrected and not
  cancelled. A cancelled one takes no register and no load.
- **A ground's name** can be corrected, and **a ground retired** or brought back, by whoever may add
  one. Past matches keep it. One with a match or session still to come is not retired, and the refusal
  names what is in the way. `ground` gains `retired_at` and `retired_by`.
- **A mistyped email address** can be corrected on an account nobody has signed in to, by whoever may
  correct the name on it; a pupil's by the office alone. The old address stops working at once: its
  codes, a sign-in waiting to be confirmed, and its open lines on that school's two lists. An address
  somebody already has is refused. For a parent, whoever corrected it neither confirms her first
  sign-in nor checks her link. A link already checked goes back to waiting until a third person checks
  it (not whoever made it, nor whoever corrected the address), and whoever had checked or read it is
  told once. New table
  `account_address_change`; the audit log gains "Email addresses"; the application may no longer write
  `app_user.email` straight, as db/203 closed the name.
- **Clearances.** Nobody records, corrects or takes off their own. A parent who offers to drive is on
  the register for the three checks the school's lift policy asks of drivers, where it asks, and only
  for whoever may write the register. One restrictive policy is added, `adult_clearance_family`.
- Section 5 edits six functions in place (`guardian_signin_withheld`, `guardian_link_verify`,
  `guardian_links_shown`, `guardian_links_unread_told`, `audit_log`, `clearance_register`) and stops if any is not the body
  it was written against.
- Its proof is db/99 §210; its walk is `browser-put-right-here`.

**Paste it after db/229, as the schema owner, as one run, before the app that asks for it.** It can be
pasted again. If db/229 or a later file edits one of those six functions, move the hash first. **To go back,** put the older API and app back. Bring back any retired ground first: the
older app would offer it and be refused.
<!-- ── end db/230 ── -->

<!-- ── db/231: the ground staff's log ── -->
#### The ground staff's log (db/231)

`db/231_ground_log.sql` (#584). Pasted on the demo, then production, 26 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **What it does.** The ground staff record what they did to a ground, one tap each: watered,
  rolled, mown, covers, marked, repaired, fed or sprayed, rain; and tick the match-day list.
  The director of sport and the office read what was done, when and by whom, on the ground's
  page, and the office can enter it for them, with both names on the row (Kameel, 25 Dec).
  No place is taken, and nobody is shown what was not done.
- **Undo and correct.** Whoever made an entry undoes it until midnight. After that anybody who
  keeps the ground corrects it: both rows stay. A trigger refuses a delete, the owner's too.
- **"Keep off until"** is read by the ground's own school on the ground's page, the fixture and
  the coach's queue. A visiting school reads nothing from the log.
- **Last rolled, the roller and last mown** on `ground_condition` now follow the log. The routes
  for a ground's record and a pitch report keep a field that is not sent.
- Two new tables, both closed to the application; no new capability, role or policy; no
  existing function changes.
- Its proof is db/99 §211, `tools/smoke-ground-log.mjs` and `tools/smoke-browser-ground-log.mjs`.

In this order:

1. **Paste it after db/230, as the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1
   -f`, or the SQL Editor's single run). It locks nothing in use. It can be pasted again.
2. **The API**, whose `services/api/expected-migrations.json` lists 231. An older API runs on
   the pasted schema unchanged.
3. **The app** (the same deploy).

**To go back,** put the older API and app back. The log stays, and nobody reads it.
<!-- ── end db/231 ── -->

<!-- ── db/232: identity numbers sealed ── -->
#### Identity numbers sealed, and one boy never on the roster twice (db/232)

`db/232_identity_numbers_sealed.sql` (#584). Pasted on the demo, then production, 26 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row. The design is
`docs/design/IDENTITY_NUMBERS.md` (Kameel, 24 Dec).

- **A child's number is sealed by the API** with a key the database never holds, in its own table,
  `player_identity_number`. The first six digits of an SA ID are all anybody reads; nothing of a passport.
- **One number is one boy.** The same number on a second record at the school is refused at Add a player, on
  Edit Profile, at a missing date of birth and in the roster import, with who has it. Two boys of one name with
  two numbers go in, on one birthday too.
- **The family list's seventh condition:** where a number is on record, a parent is linked at once only when she
  types the same one.
- A failed check digit is refused now. A passport or another document can be recorded, or "no number given".
- **Every comparison and opening is logged** in `identity_number_use`. A leaver's number goes 12 months after he left.
- The application may no longer write `player.id_number`. The column stays until a later file drops it.
- Four functions are replaced over a body the file knows, and it stops at one it doesn't:
  `player_id_number_record`, `player_same_boy_twice`, `family_register_try`, `family_register_claim` (the last two
  gain two arguments). Its proof is db/99 §212; its walks are `browser-identity-number`, and `identity-keys` for the
  sealing command (dry, real and again, each key rotated, a missing key).

**Settings on Render,** named here and never with a value: `SEAL_KEYS` and `FINGERPRINT_KEYS`, each 32 random
bytes in base64 (`openssl rand -base64 32 | tr -d '\n' | pbcopy` makes one and copies it, unseen), and never the
same. That is all while there is one of each. When a second key is added, both are given an id (`k1:` is the
first's, then `k2:`), and `SEAL_KEY_CURRENT` names the one new numbers are sealed under. The demo and CI have their
own. Keep a paper copy of production's with two people: **a lost key loses every sealed number.** The server says at
start whether it has them and, if not, which setting to put right (`identity numbers:` in its log).

**Without them the app works.** A typed number is refused in plain words, nothing is written, and a boy is added
by his date of birth. The numbers already on file still read as six digits. A key that can't be read is the same
as none. A different key under an old id is refused, and nothing is written with it.

In this order:

1. **Paste it after db/230, as the schema owner, as one run.** It needs nothing of db/231. It can be pasted again.
   Between the paste and the deploy, the older app is refused when it sends an ID number.
2. **Set the two settings,** then **the API and the app** (one deploy).
3. **Seal what is on file,** from a machine with the same settings and the owner's `DATABASE_URL`:
   `node tools/identity-numbers.mjs seal` counts and undoes itself; write its counts in the build record; then
   `node tools/identity-numbers.mjs seal --commit`. The two counts must agree. It can be run again. Numbers that
   fail a check are on the office's list, People, "Identity numbers".
4. **At the next backup drill,** `node tools/identity-numbers.mjs check` against the restored copy.

**To go back,** put the older API and app back: they read and write no sealed number, so an ID number can't be
recorded until this returns. Nothing is lost while the keys are kept.
<!-- ── end db/232 ── -->

<!-- ── db/233: the boarding house ── -->
#### Which boys board, and where (db/233)

`db/233_boarding_house.sql` (#584). Pasted on the demo, then production, 26 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row. Kameel, 25 Dec.

- **What it does.** The school's office (the school administrator) writes down its boarding houses and
  which boys board in each, full or weekly, by dated rows, from Management, Boarding: one at a time or
  by pasting its own list. It prints a day sheet for each house on a match day. A boy's own family, and
  he himself, read "He boards at …". Nobody else reads it: no coach, no other parent, no other school,
  no support session, not the owner's key, not the pad.
- **Who puts it right.** The office, on the same page: Change, on the boy. A wrong row is withdrawn and
  written again, and both are kept. His place ends by itself when the office records that he has left.
- **Off by default.** Nothing says a word of it until the platform switches on Boarding for that school
  (Platform home, Modules). A school may hide it again; what it wrote is kept.
- **When.** After db/230, as the schema owner, as one run. Safe twice. It adds one trigger to
  `player_departure`. No earlier function or policy is replaced.
- **Order with the code.** Paste it before the API that goes with it, which lists 233 in
  `services/api/expected-migrations.json`. An older API runs on it.
- **To go back,** switch Boarding off, or put the older API and app back.
- **Proof.** db/99 §213, and the walk `browser-boarding`.

<!-- ── end db/233 ── -->

<!-- ── db/234: the strips of the square ── -->
#### The strips of the square, and which one a match is on (db/234)

`db/234_ground_strips.sql` (#584). Pasted on the demo, then production, 26 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **What it does.** The ground staff put their square down once, strip by strip, and the lanes of
  their nets; say what each is (in use, being prepared, resting, under repair, winter rest); and
  choose the strip a match is on. The overs on a strip are counted from the scoring log each time
  they are asked for, and are kept nowhere. Balls and dates: no bowler, and no child.
- **Who reads it** (GROUND_STAFF.md §3). Whoever keeps the ground (the ground staff, the director,
  the office) reads all of it, with who said it. The home coach and the team manager read the
  strips and their overs, with no name. A scorer, an umpire, a parent, a pupil and the visiting
  school read nothing. An assistant coach does not either: §3 names the coach and the manager.
- **A resting strip closes nothing** and refuses nothing. He is told, and it is his to choose. The
  app gives no figure of its own for rest.
- **Put right.** A wrong choice is chosen again, and both are kept. A strip is retired, not
  deleted, and can be brought back; not while a match to come is on it.
- Two new tables, both closed to the application; no new capability, role or policy; no
  existing function changes.
- Its proof is db/99 §214, `tools/smoke-ground-strips.mjs` and `tools/smoke-browser-ground-strips.mjs`.

In this order:

1. **Paste it after db/231, as the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1
   -f`, or the SQL Editor's single run). It locks nothing in use. It can be pasted again.
2. **The API**, whose `services/api/expected-migrations.json` lists 234. An older API runs on
   the pasted schema unchanged.
3. **The app** (the same deploy).

**To go back,** put the older API and app back. The strips stay, and nobody reads them.
<!-- ── end db/234 ── -->

<!-- ── db/236: two records, one boy ── -->
#### Two records, one boy: said to be one, and undone (db/236)

`db/236_two_records_one_boy.sql` (#586). Pasted on the demo, then production, 26 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row. Before it, on both, `bowling_breach_watch()` was put back to the text db/228 shipped: both held it with its comment lines taken out, which is all that differed, and this file asks for it word for word. Paste it after db/235 and before db/238, in number order; any of the
three can be pasted again after the others. It stops, and changes nothing, if db/235 is not in.

- **What it does** (docs/design/JOINING_TWO_RECORDS.md, slice 1). Where one boy was entered twice at
  one school, one of the school office asks to join his two records and a second decides, typing his
  identity number from the document against each. One record is kept; the other takes nothing new.
  Nothing recorded moves: a finished match, its result and its signed record are untouched.
- **What protects him holds on both** from that moment: his name off public pages until a parent
  says yes again, an open injury, hurt off the field, his overs and loads added together, the
  stricter bowling limit, a parent who was removed. Staff read the two as one; his parents, and he
  himself, read the record that is his as it was. After an undo each entry written in between
  holds for both until the office says whose it is.
- **Refused:** no number, one that failed its check, one still kept as typed (the owner locks it first,
  on Platform, db/238), two birthdays, two schools, both in one match, a match in play, and, for
  now, a closed record with a parent or a sign-in of its own. The third wrong number ends the request.
- **It needs the three Render settings** of db/232. Without them a join can't be decided, and the
  screen says so.
- Three new tables, closed to the application, and one index on `ball_event`; no new capability, role or
  policy. A guard trigger on 31 tables: paste it when no match is being scored. Twenty functions and one view already in place are changed, each over the body the
  file knows: if one differs, the paste stops and changes nothing.
- **Order with the code.** Paste it before the API that goes with it, which lists 236 in
  `services/api/expected-migrations.json`. An older API runs on it.
- **To go back,** put the older API and app back. A standing join still holds; undo it first.
- **Proof.** db/99 §216, and the walks `record-joins` and `browser-join-records`.

<!-- ── end db/236 ── -->

<!-- ── db/235: the assistant coach, and "retired hurt" told at once ── -->
#### The assistant coach's strips and word, and "retired hurt" told at once (db/235)

`db/235_hurt_told_at_once.sql` (#586). Pasted on the demo, then production, 26 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **An assistant coach reads the strips** as the coach does (Kameel, 26 Dec 2026): the strips and
  their overs, not who said it. This replaces db/234's line above.
- **An assistant coach says that a boy of his side is hurt,** and takes back his own mistake that
  day. He doesn't pick the side and closes nothing. Of what is recorded he reads his own word; of
  the coach's, that it stands, as before. Both ask his appointment, not a new capability.
- **"Retired hurt" on the pad tells his side's staff at once:** the coach, the assistant coach and
  the team manager each get one notice, with one tap to "say he is hurt" on him. It records
  nothing until one of them says so. Undone, or he walks back in, or somebody has said: it is
  taken back. One stands for a person about a boy, however often the pad says it; retired again
  that day, the same one returns. A pad out of signal for more than an hour sends none. Not his family, not the other
  school, and no name on a lock screen.
- Three bodies change, each only if it is the one the file names: `ground_strip_list()`,
  `hurt_off_say()`, `hurt_off_list()`. One trigger is added to `ball_event`; it never refuses a
  ball. No table, capability, role or policy changes.
- Its proof is db/99 §215 and `tools/smoke-browser-hurt-told.mjs`.

In this order:

1. **Paste it after db/234, as the schema owner, as one run, with no match live:** the trigger
   takes a short lock on `ball_event`. It can be pasted again.
2. **The API**, whose `services/api/expected-migrations.json` lists 235. An older API runs on
   the pasted schema; its pads' notices then go by the phone's own clock.
3. **The app** (the same deploy). An older app shows the notice without its one tap.

**To go back,** put the older API and app back, and `DROP TRIGGER ball_event_hurt_prompt ON
ball_event;` if the notices are to stop.
<!-- ── end db/235 ── -->

<!-- ── db/237: re-dating a boy, the records ── -->
#### What answers for a corrected date of birth (db/237)

`db/237_redating_records.sql` (#586). Pasted on the demo, then production, 26 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row. The design is `docs/design/REDATING.md` §7, the last slice.

- **The family's pack.** `born_corrections_pack(player, school, held)` gives "Corrections to his date of
  birth": when, both dates, the reason as written, what was seen, what followed. Never who did it. A line
  the information officer holds back is left out by its code. The schema owner's alone, as the rest of
  `tools/access-request-pack.sql` is.
- **The audit log** says three more things under "Dates of birth": "Reopened a link after a correction",
  "Left a link ended", "Withdrew from a team sheet after a correction". No date, no parent's name, never
  the reason. It names past ones too, from the day db/188 was pasted.
- One new function; `audit_log()` is patched in place, over db/230's body only. No table, capability, role
  or policy changes, and nothing on record is rewritten.
- Its proof is db/99 §217, and the walk `dob-gaps`, which runs the pack itself.

In this order:

1. **Paste it after db/234, as the schema owner, as one run** (`psql -1 -v ON_ERROR_STOP=1
   -f`, or the SQL Editor's single run). It needs nothing of db/235 or db/236. It can be pasted again.
2. **The API**, whose `services/api/expected-migrations.json` lists 237. An older API runs on the
   pasted schema unchanged. The app does not change.
3. **`tools/access-request-pack.sql`** from this commit on needs the paste. If a family asks before it,
   run the file as it was at the commit before.

**To count first** (read only): `select count(*) from player_born_change where was is not null and became
is distinct from was;` is how many corrections a pack could carry, and `select what, settled_how, count(*)
from player_born_change_item group by 1, 2;` is what the log will name.

**To go back,** put the older API back. The three lines stay in the log, and nothing else reads the function.
<!-- ── end db/237 ── -->

<!-- ── db/238: SCRBRD asks, by itself ── -->
#### SCRBRD asks, by itself, and asks again until it is done (db/238)

`db/238_scrbrd_asks.sql` (#586). Pasted on the demo, then production, 26 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **The server asks on its own clock** (Kameel, 26 Dec 2026), every fifteen minutes, and watches missed
  lifts every five. The file's header has the table: what is asked, of whom, and when. Nobody is asked
  between 21:00 and 06:00 but for a hurt boy on his match day and a lift. Nothing is stopped by an ask.
- **The thirty days for an identity number** start on the first sweep of a server whose three keys are
  read (`SEAL_KEYS`, `SEAL_KEY_CURRENT`, `FINGERPRINT_KEYS`). With no keys nobody is asked for one.
- **The first day is a full one:** everything owed today is asked at the first sweep after 06:00, one
  notice a person and kind, with a count.
- **"Lock the 3 numbers on file"** is on the owner's Platform page while some are still kept as typed.
  He needs his own phone set up and confirmed, and has just touched it. It does what
  `tools/identity-numbers.mjs seal --commit` does, with the same code; that tool needs db/238 now.
- Four tables, all read by functions only. Two bodies change, each by its own exact text:
  `notification_retract()` and `lift_missed_watch()`. No capability, role or policy changes.
- Its proof is db/99 §218, `tools/smoke-asks.mjs` and `tools/smoke-browser-asks.mjs`.

In this order:

1. **Paste it after db/236, as the schema owner, as one run.** It can be pasted again. It stops, and
   changes nothing, if a role that is not the schema owner's is a member of `scrbrd_app`; it says how to look.
2. **The API**, whose `services/api/expected-migrations.json` lists 238. A dev-login server asks nothing
   unless `SCRBRD_ASKS=on`.
3. **The app** (the same deploy). An older app shows the notices without their doors.

**To stop it,** set `SCRBRD_ASKS=off` on the server and restart it. Notices already sent stay until they expire.
<!-- ── end db/238 ── -->

<!-- ── db/239: a first-aider, for one match ── -->
#### A first-aider, for one match (db/239)

`db/239_first_aider.sql` (#587). Pasted on the demo, then production, 26 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row. `docs/design/FIRST_AIDER.md`, slice 1.

- **Off at every school until its own safeguarding officer agrees** to the page under Safeguarding,
  with the school's own sentence on a knock to the head in it. She takes it back there, at once.
- **The director of sport or sports administrator puts an adult down for one match,** from "People
  at this match", two at the most for each school. Nobody goes on without a first-aid certificate the school has seen that covers
  every day of it. The principal may where the school has fewer than two of them.
- **From two hours before play to two hours after,** he reads the names on both sheets and taps what
  happened to a boy of that school. "Hurt, off" is the same record the coach makes (db/226). No
  words, no diagnosis, no phone number. He holds no role. While the match is being scored his hours go
  on, to midnight at the latest.
- **The coach and team manager get the same buttons** on the record they already see, and may take
  back the first-aider's "Hurt, off" that day, but not over another adult's knock to the head,
  ambulance or hospital: whoever said it may that day, and the medical staff or the director of sport
  until the end of the next.
- **Taken off by the safeguarding officer,** he is off every match of the school's for the season and
  can't be put on again until she allows it, under Safeguarding.
- **The server asks every five minutes** (`first_aid_watch()`, in the sweep of db/238, and off with it)
  whether somebody down for a match under way can still be its first-aider. If not, the director and
  the side's coach are told once.
- **A record that has ended is still read,** with its steps, by whoever read it while it stood
  (`hurt_off_past()`): a side's coach those of this season, and older ones only of a boy in his side today.
- Three tables, closed to the application: `safeguarding_register`, `match_first_aider`,
  `hurt_off_step`. One trigger on `hurt_off` keeps each going off and return; one on `auth_identity`
  links him at his first sign-in. Four bodies change, each only from the body it knows:
  `adult_clearance_stamp()`, `hurt_off_say()`, and `injury_writer_is_family()` and `hurt_off_carers()`,
  which ask about family of both records of a boy entered twice (db/236). It writes a step for each `hurt_off` row there already. No capability, role or policy changes.
- Its proof is db/99 §219 and `tools/smoke-browser-first-aid.mjs`.

In this order:

1. **Paste it after db/236, as the schema owner, as one transaction, all of it or none:** the SQL Editor with the
   whole file in one run, or `psql -1 -v ON_ERROR_STOP=1 -f`. Never a statement at a time.
   It does not lean on 237 or 238. It can be pasted again. db/235 pasted again after it stops and changes nothing.
2. **The API**, whose `services/api/expected-migrations.json` lists 239.
3. **The app** (the same deploy). An older app shows none of it.

**To go back,** put the older API and app back. The coach's own tap goes on as before.
<!-- ── end db/239 ── -->

<!-- ── db/240: the age rule ── -->
#### The age rule: under 14 is not yet 14 when the year began (db/240)

`db/240_age_rule.sql` (#587). Pasted on the demo, then production, 26 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row. To be live before the first match of 2027.

- **At a school a boy's age group is the season's year less his year of birth** (Kameel, 26 Dec 2026):
  born in 2012, U15 for all of 2027. SCRBRD let him play U14. A fixture dated in 2026 is read as before,
  and nothing already played is looked at again.
- **Nobody is moved.** The paste says how many boys at each side are over its group. The office is asked
  each week, and moves them on School, Record, Season; the side's coach is told once. A boy already on a
  coming sheet he is now too old for stays on it until a person takes him off, and the coach of that side,
  at home or away, is asked to. If he is its captain, the mark comes off with him.
- **From 2 to 31 December the lists and the asks are about next year** and say so: he may still play this December.
- **Names switched off by age group** are carried up one group, once, and the office is told in a notice.
  No name hidden today is shown.
- **No bowling limit moves.** The file takes every boy's limits before and after, and stops if one differs.
- Its proof is db/99 §220, `tools/smoke-eligibility.mjs` and `tools/smoke-browser-ages.mjs`.

In this order:

1. **Paste it after db/238, as the schema owner, outside a match, as one transaction, all of it or none:** the SQL Editor with the
   whole file in one run, or `psql -1 -v ON_ERROR_STOP=1 -f`. Never a statement at a time.
   It can be pasted again. After it, db/47, db/177, db/188, db/190 and db/238 are not to be pasted again.
2. **The API and the app**, one deploy, whose `services/api/expected-migrations.json` lists 240. Until they are
   up, the old app reads the list of boys changing group and gets an error; no screen drew it.
<!-- ── end db/240 ── -->

<!-- ── db/241: a school asked for becomes a school ── -->
#### A school asked for becomes a school (db/241)

`db/241_school_added.sql` (#588). Pasted on the demo, then production, 27 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **The owner adds the school from its request** (Kameel, 26 Dec 2026), on Platform, School requests: he phones it, ticks
  that he has, types the number he rang, and names its first office person. The school, that person's account and code,
  the answer to the request and the log are written together or not at all. A platform administrator may only decline.
- **His own phone must be confirmed and touched in the last fifteen minutes**, as for locking the numbers on file (db/238).
  Until his phone is set up under Settings, Your phone, nobody can add a school.
- **An address that has an account already is shown by the name on it,** and becomes the office only when the owner says it
  is that person. His yes is kept, and is in the log.
- **A new school starts closed.** Not on the public home page, no fixture published, no pupil named without his family's
  yes. Every switch but the ones it keeps (`school_starts_with()`: cricket, injuries, staff, officials, grounds,
  transport, training, skills, analytics, competitions, leagues) is written off for it by its own row, whatever the
  platform's default is or becomes, so a switch added later starts off too. Grant them on Modules when the school asks.
  Each is a line in the control log, so adding one school writes about twenty. The paste stops if a switch outside that
  list is locked on for everybody.
- **Platform shows a school whose office has not signed in yet**, with **Give a new code**, and whether it has named a
  safeguarding officer. A code works for three days.
- Nothing about a school that is here already changes. A school added by mistake is not removed from a screen: end its
  office person's role on People, and the school stays, empty, and in the list people join from. The screen says so.
- Its proof is db/99 §221 and `tools/smoke-browser-new-school.mjs`.

In this order:

1. **Paste it after db/240, as the schema owner, as one transaction**, as db/240 was. It can be pasted again.
2. **The API and the app**, one deploy, whose `services/api/expected-migrations.json` lists 241.
<!-- ── end db/241 ── -->

<!-- ── db/242: the sides a school fields ── -->
#### The sides a school fields (db/242)

`db/242_school_side.sql` (#588). Pasted on the demo, then production, 27 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row. `docs/design/AGE_GROUPS_AND_TEAMS.md` §3 and §7, without names.

- **The office, the director of sport and the principal keep one list of sides**, on School, Record: add several at once,
  name a coach, retire a side nothing stands on, bring one back. Offered: U9 to U16 with A to F, and 1st XI onward.
- **It refuses nothing that worked before.** The list decides nothing. A boy, a role or a coming fixture on a code that is
  not on it goes through, and the code joins by itself, at the visiting school too. The paste fills it from the codes in use.
- **Every place that picks a side offers the school's own first,** then what it offered before, marked as not on the list.
- **SCRBRD asks for a coach** where a side plays within fourteen days and has none: the director, else the office, else the
  principal, the next day and then weekly. The first sweep after the paste may ask about several.
- Its proof is db/99 §222 and `tools/smoke-browser-sides.mjs`.

In this order:

1. **Paste it after db/241, as the schema owner, outside a match, as one transaction**, as db/240 was: it puts a trigger on
   `player`, `role_assignment` and `match`. It can be pasted again. After it, db/238 and db/240 are not to be pasted again.
2. **The API and the app**, one deploy, whose `services/api/expected-migrations.json` lists 242.
<!-- ── end db/242 ── -->

<!-- ── db/243: the principal as the second person, and a first-aider reminded ── -->
#### The principal as the second person, and a first-aider reminded (db/243)

`db/243_second_person_and_reminders.sql` (#588). Pasted on the demo, then production, 27 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **Joining two records at a school with one office person** (Kameel, 26 Dec 2026). While exactly one person
  holds the office's job there today, its principal may decide a join that person asked for, or confirm an undo
  that person asked for. A support hour does not count, and the log says when it was the principal. With two in the office, or none, he is refused, in words. Two different people and his identity
  number, always. He reads the one request that waits for him, on Today, and nothing else of the office's.
- **SCRBRD asks the second person,** in the office or the principal, the same day and every third day until it is
  answered. A school with one office person and no principal reads that it takes two, and who can add one.
- **A first-aider is reminded the day before a match and that morning,** 06:00 to 21:00: the match, the ground, the
  time, who to report to and the way in. No child is named. It is worked out from the match each time, so a match
  moved, called off, or a first-aider taken off or without a certificate, sends nothing.
- **By email once the mail account exists,** and that needs no new build: setting `POSTMARK_SERVER_TOKEN` and the
  settings beside it (db/214) turns it on. Until then it is a notice inside SCRBRD for whoever has an account, and
  whoever put them on reads that SCRBRD can't email yet and is asked to tell them.
- **An email refused for its address is final,** and one the whole service did not take is tried three times. Then it is
  a notice inside SCRBRD, and whoever put them on is told that SCRBRD could not email them. No email of anybody's waits
  behind a refused address, an account still waiting for Postmark's approval (its code 412) included.
- One table, closed to the application: `first_aid_reminder`. One policy on `notification`, so that a first-aider
  with no role at the school reads their own reminder. Eight bodies change, each only from the body it knows:
  `player_join_decide()`, `player_join_undo()`, `player_join_holds()`, `player_joins()`, `identity_number_holds()`,
  `ask_stage()`, `ask_open()` and `ask_words()`. No capability or role changes.
- Its proof is db/99 §223, `tools/smoke-browser-join-records.mjs`, `tools/smoke-browser-first-aid.mjs` and `tools/smoke-email.mjs`.

In this order:

1. **Paste it after db/242, with no match live (it holds the notices for a moment), as the schema owner, as one
   transaction, all of it or none:** the SQL Editor with the whole file in one run, or
   `psql -1 -v ON_ERROR_STOP=1 -f`. Never a statement at a time. It can be pasted again.
   After it, db/232, db/236, db/238 and db/240 are not to be pasted again.
2. **The API**, whose `services/api/expected-migrations.json` lists 243.
3. **The app** (the same deploy). An older app shows the principal the notice without its door.
<!-- ── end db/243 ── -->

<!-- ── db/244: the season in hand ── -->
#### A link or a list made in December runs through the season to come (db/244)

`db/244_season_in_hand.sql` (#590). Pasted on the demo, then production, 27 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **From 2 December a new team link, and a claim-by date left empty on the staff or the family list, end with the season
  about to begin** (31 December of the next year). Before, one made on 28 December was dead on 1 January.
- **Nothing already made is moved.** To see what ends on 31 December 2026:
  `select (select count(*) from team_invite where withdrawn_at is null and ends_on = '2026-12-31') as links, (select count(*) from school_register where claimed_at is null and withdrawn_at is null and valid_until = '2026-12-31') as staff, (select count(*) from family_register where claimed_at is null and withdrawn_at is null and valid_until = '2026-12-31') as families;`
- One new function, `season_in_hand_ends()`, closed to the application. One line changes in `team_invite_issue()`,
  `register_upload()` and `family_register_upload()`. Its proof is db/99 §224, with §73 and §176.

In this order:

1. **Paste it after db/243, as the schema owner, as one transaction.** It can be pasted again. After it, db/92, db/128,
   db/174, db/196 and db/216 are not to be pasted again.
2. **The API**, whose `services/api/expected-migrations.json` lists 244.
<!-- ── end db/244 ── -->

<!-- ── db/245: a first-aider's screen past midnight ── -->
#### A first-aider's screen stays open past midnight with the match (db/245)

`db/245_first_aid_past_midnight.sql` (#590). Pasted on the demo, then production, 27 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **A match by overs keeps its two hours after the end,** whatever side of midnight they fall. Before, the screen shut at
  00:00: for a T20 from 21:11 with the match still on, and for one planned to end at midnight exactly (a 50-over match
  from 17:00) with no two hours after it. A day of declaration cricket still shuts at midnight.
- One function changes, `first_aid_hours()`, only from the body it knows: when the hours end, not when they open.
- Its proof is db/99 §219 (hours).

In this order:

1. **Paste it after db/243, as the schema owner, as one transaction.** Before or after db/244. It can be pasted again.
   After it, db/239 is not to be pasted again.
2. **The API**, whose `services/api/expected-migrations.json` lists 245.
<!-- ── end db/245 ── -->

<!-- ── db/246: a miss as a miss, and a ball hit for nought ── -->
#### The public page is told a miss as a miss, and a ball hit for no run (db/246)

`db/246_public_hit_or_missed.sql` (#592). Pasted on the demo, then production, 27 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **The public log keeps the word it always had** for a miss, an edge or the body, now that the pad records the shot and how
  the bat met it apart. How it was met never leaves the database.
- **One new fact, `hit`,** on a ball he hit and took no run from: the over shows 0 and not a dot on every scoreboard.
- One function changes, `public_match_log()`, only from the text it knows. Who may read it, and which matches, do not.
- Its proof is db/99 §225, with §57, and `services/api/public/public.test.mjs`.

In this order:

1. **Paste it after db/245, as the schema owner, as one transaction.** It can be pasted again. After it, db/59, db/63, db/71,
   db/73, db/78, db/121, db/218 and db/224 are not to be pasted again.
2. **The API**, whose `services/api/expected-migrations.json` lists 246.
<!-- ── end db/246 ── -->

<!-- ── db/247: work on one strip, and the ground staff's routine ── -->
#### Work on one strip, and the ground staff's own routine (db/247)

`db/247_ground_routine.sql` (#593). Pasted on the demo, then production, 27 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **An entry of the ground staff's log may name one strip, or one net lane.** One that names none is the whole square's, as
  every entry so far is. A correction stays on its strip.
- **The ground staff's own routine,** for a ground or a strip: what was logged before the last matches, once they say so, or
  what they set. No figure in it is ours. They alone change it; the director and the office read it.
- **The rain's question and its answer, and what stops the work** (pump off, no power, a water restriction, something broken),
  from when to when. It closes no ground and touches no match. Nothing counts what was not done.
- Three new closed tables, a new empty column on `ground_work`, and one function changed, `ground_work_record()`, which
  without a strip does what it did. The app that is live goes on working.
- Its proof is db/99 §226, with §211 and §214.

In this order:

1. **Paste it after db/246, as the schema owner, as one transaction.** It can be pasted again. After it, db/231 is not to be
   pasted again.
2. **The API**, whose `services/api/expected-migrations.json` lists 247.
<!-- ── end db/247 ── -->

<!-- ── db/248: people hear back, and an umpire can sign up ── -->
#### People hear back, and an umpire can sign up (db/248)

`db/248_people_hear_back.sql` (#611). Pasted on the demo, then production, 30 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row. Somebody who asked is told when he is answered: a role he asked for, a pupil's claim, a
school he asked SCRBRD to add. One notice to him alone, that never says who decided. A yes to somebody who asked to
umpire puts him on the school's register of officials, with no role: he sees the matches he is put on. Waiting requests
are asked about daily of somebody who may grant them.

- `notification.school_id` may be empty for a system notice to one named person, and for nothing else.
- Its proof is db/99 §227.

In this order:

1. **Paste it after db/247, as the schema owner, as one run,** and before db/249. It can be pasted twice.
2. **The API and the app,** whose `services/api/expected-migrations.json` lists 248 and 249.
<!-- ── end db/248 ── -->

<!-- ── db/249: the switch for a pupil's own request ── -->
#### The switch for a pupil's own request (db/249)

`db/249_pupil_files_himself.sql` (#611). Pasted on the demo, then production, 30 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row. One row in `feature_flag`: "Pupils ask for their own sign-in", on by default, so nothing
changes when it is pasted.

- **On,** a pupil under 18 may tell his school who he is, as now. **Off,** a parent starts it: the server refuses his request
  and writes nothing he typed, and his screen shows a code for his parent to scan. Requests already with an office stay there.
- **Who turns it:** the platform, on Modules, for every school ("Default off") or for one ("Revoke here"), with a reason. A
  school may hide it for itself, and can't turn it on against the platform.
- **A school added on a screen (db/241) starts with it off,** as with every switch it can do without. Grant it there first if
  its boys are to use a side's poster.
- Its proof is db/99 §228.

In this order:

1. **Paste it after db/248, as the schema owner, as one transaction.** It needs nothing of db/248's. It can be pasted again:
   what the switch was turned to is kept.
2. **The API**, whose `services/api/expected-migrations.json` lists 249. Not before the paste: a switch that isn't there
   reads as off.
<!-- ── end db/249 ── -->

<!-- ── db/250: a coach looks up a boy at his school ── -->
#### A coach looks up a boy at his school (db/250)

`db/250_coach_looks_up_a_boy.sql` (#612). Pasted on the demo, then production, 30 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both, with its ledger row.

- **Any coach at a boy's school can look him up:** his match figures as his own side's coach reads them, and where each skill
  stands with its day, on one page (Kameel, 29 Dec 2026). No note, target, injury, load, conduct or contact.
- One capability more, `player.lookup.read`, held by the coach alone, and one function that asks it, `coach_lookup()`. No
  table, column or policy changes, and nobody else reads more or less than before.
- Every look is logged against the boy at his school. The app that is live goes on working.
- It needs nothing of db/248 or db/249.
- Its proof is db/99 §229, and the walk `browser-coach-lookup`.

In this order:

1. **Paste it after db/249, as the schema owner, as one transaction.** It can be pasted again.
2. **The API**, whose `services/api/expected-migrations.json` lists it.
3. **The web app.** Before the API it would say his figures could not be read; nothing else changes.
<!-- ── end db/250 ── -->

<!-- ── db/251: the safeguarding officer can stop an adult's work ── -->
#### The safeguarding officer can stop an adult's work (db/251)

`db/251_officer_stops_an_adult.sql` (#614). Pasted on the demo, then production, 30 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. The school's safeguarding officer, or the province's where the matter is held there,
can stop an adult working at that school, and lift it with a note (`docs/design/SAFEGUARDING_DSO.md` §5).

- **From the next request on** nothing he holds at that school counts, and nothing new can be given him there. His own
  child's side of the app stays, and so does any other school. No role is ended: lifting gives everything back.
- **What is left with nobody on it** (a match to score or umpire, a bus, a side, a lift) is told to those who fill it, as
  needing somebody. A live match keeps every ball, and somebody else can take the pen at once.
- **Who sees it:** the officer; "suspended by the DSO", and since when, to the principal, the office and himself.
- It rewrites the functions that decide what a person may do, by one rule, and stops with a message, having changed nothing,
  if one of them does not read as it expects. A later migration that adds a function reading `role_assignment` asks
  `safeguarding_stops()` too, or gives its reason in db/99 §230, which fails otherwise.
- **A later file that replaces one of the functions db/251 rewrites is followed by db/251 again,** in the same release.
  A generated file that re-creates `app_can()`, `app_holds()` or `app_may_grant()` writes `decisionsNow()`
  (`services/api/rls/generate-rls.mjs`), which carries the question; db/99 §230 and `rls.test.mjs` hold the two alike.
- **A bus on the road:** whoever runs transport can ring its driver and mark it as in, on Logistics, for every bus.
- **The hourly reminders** (`asks_told_at()`, `ask_identity()`, db/238) are corrected in it too: they looked at every account for
  every boy, so a big school's hour took minutes. Who is reminded, and when, is as it was.
- Its proof is db/99 §230.

In this order:

1. **Paste it after db/249, and after db/250 where that is in the release, as the schema owner, as one transaction.** It can
   be pasted twice. Pasting an earlier file again after it needs this one again after that. Choose an hour with no match live.
2. **The API and the app,** whose `services/api/expected-migrations.json` lists 251. The app before it goes on working.
<!-- ── end db/251 ── -->

<!-- ── db/252: the poster's own link, his two words, and who says yes ── -->
#### Sign-up day: the poster's own link, his two words, and who says yes (db/252)

`db/252_sign_up_day.sql` (#615). Pasted on the demo, then production, 31 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. The office makes a poster for a side and a day. It has its own link, which opens on that day and
ends by itself that night; the side's own link is untouched. A pupil's request keeps which one record on the school's list
his name and date of birth both match, and never the date. Each request has two plain words that only his own page shows, and
a parent, the side's coach or the office gives them to say yes. A parent's yes and the school's yes to the same request open
his page in either order; one given in advance opens nothing by itself. Every linked parent is told when it opens, and may shut
it for 30 days, which the other parents are told. An account added by hand for a boy under 18 opens on his parent's yes to that
account, or, with no parent on SCRBRD, on the signed form and a second person at the school. Where one person gave both the
in-person yes and the form, a second person confirms too. A parent who works at the school, linked by hand, waits for the
safeguarding officer or the principal, whichever came first, the link or the work. Suspending an adult leaves his own child's
link as it is, and the officer may pause it. Somebody asking for a school to be added is asked about daily, of the owner.

- **Needs:** db/251. Paste it **before** the API that calls it. Between the two, the office's Recognise and a parent's yes
  answer that they need the two words, and nothing opens: paste and deploy together, with no sign-up day running.
- **What is waiting when it is pasted:** each request gets two words, and the parent and the school are asked by them. A yes
  given before stays on record as expected, and is asked for again. A page already open stays open. A year typed freely becomes
  one of the list, or is left off. An account added by hand that has not opened yet waits as above, and one already open
  stays open. A parent's link already read from is not paused by the paste.
- **Safe to paste twice.** It stops, changing nothing, if a body it edits is not the one it was written against.
- **Adds five closed tables** (`pupil_claim_go`, `pupil_claim_wait`, `pupil_added`, `pupil_second_said`, `guardian_link_word`:
  no policy, no privilege) **and changes no capability, role or policy.** Its proof is db/99 §235.
<!-- ── end db/252 ── -->

<!-- ── db/253: the pad opens 30 minutes before the match ── -->
#### The pad opens 30 minutes before the match (db/253)

`db/253_pad_opens.sql` (#615). Pasted on the demo, then production, 31 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. Kameel, 30 Dec 2026: "scorers should only be allowed to enter a match 30 minutes before the match.
never earlier!"

- **For everybody,** with no setting and no way round, by this database's clock: the claim, a take-over, a handover, the toss,
  the check book, the away side's pen, and every ball. A Practice Match and a Pilot Match start when their scorer starts them.
- **A match that has begun is never shut:** a ball in its log, or a toss on the day it is played. A toss made for a day the
  match was then moved from opens nothing early.
- **A match really played earlier** has its time changed first, by whoever may change the fixture. The pad then opens by the
  new time, by itself.
- It adds one question to eight functions as they stand, and stops with a message, having changed nothing, if one of them does
  not read as it expects. **A later file that replaces one of them keeps the question;** db/99 §231 fails otherwise.

In this order:

1. **Paste it after db/251 (and db/252, where that is in the release), as the schema owner, as one transaction.** It can be
   pasted twice.
2. **The API and the app,** whose `services/api/expected-migrations.json` lists 253. The app before it is refused early with a
   word it does not know, and keeps every ball; so send the app the same hour.
<!-- ── end db/253 ── -->

<!-- ── db/254: who stands where at a school match ── -->
#### Who stands where at a school match (db/254)

`db/254_matchday_people.sql` (#615). Pasted on the demo, then production, 31 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. Every umpire a school has said yes to sees its matches, live scores and
scorecards, and acts as umpire only at a match he is put on, until its result is official. One first-aider may cover the
school's match day; a pupil with a certificate may be one, with an adult beside him; and where a side's staff are all
umpiring or scoring, SCRBRD asks who looks after it.

- **Umpires already there:** one with the role for the whole school goes on the school's list of umpires, and one on the
  list with an account is given the role. What anybody filed is untouched.
- **A later file that replaces app_can(), app_can_held(), app_can_but_player(), app_can_but_scorer() or app_holds()**
  carries the db/254 line (`services/api/rls/generate-rls.mjs`); db/99 §230 and `rls.test.mjs` hold the two alike.
- **The first-aider page is version 2.** A yes to version 1 counts no longer: nobody is first-aider at a school until its
  safeguarding officer has read the page again. The paste asks her. The API before it still sends version 1, and is told
  "This page has changed".
- **Two new tables,** `match_adult` and `pupil_first_aid_certificate`, both closed to the application. The second is a
  child's: `packages/policy/src/public.mjs` and `tools/access-request-pack.sql` name it.
- **`notice_follows_side()` is written again here** (db/123's): a side's own notice (`news.read`, `fixture.read`) asks for
  `team.read` or `news.team.read`, and a match's also lets in whoever keeps the ground. Pasting db/123 again needs this one after.
- Its proof is db/99 §233.

In this order:

1. **Paste it after db/253, as the schema owner, as one transaction.** It can be pasted twice.
2. **The API and the app,** whose `services/api/expected-migrations.json` lists 254.
<!-- ── end db/254 ── -->

<!-- ── db/255: careers kept ── -->
#### Careers kept (db/255)

`db/255_careers_kept.sql` (#615). Pasted on the demo, then production, 31 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. A player's career, seasons, innings, ways out, bests and milestones open at once: each
match's figures are worked out once and kept, instead of from every ball each time somebody looks.

- **The same figures, to the same people.** The kept rows are nobody's to read. They reach exactly whoever reads that match's balls.
  The old views stay, untouched, and db/99 §234 holds the two to the same rows for each kind of reader.
- **A ball never waits for it.** Saving a ball marks its match. The API keeps it again within fifteen seconds
  (`services/api/read/career-keeper.mjs`); until then whoever looks has that one match worked out on the spot.
- **A later file that changes what a figure is** (a wicket, a run off the bat, a free hit, `ball_event_live`) changes `career_fold()`
  with it and ends with `SELECT career_keep_all();`. db/99 §234 (rules) fails if it is forgotten. One that changes who reads a match's
  balls changes `match_log_open` as it changes `ball_event_live`; until it does, nothing kept is used and the reads are only slower.
- It rewrites one line each in `player_best()`, `player_best_context()` and `recognition()`, and stops with a message if one of them
  is not the body it expects.
- Its proof is db/99 §234.

In this order:

1. **Paste it after db/251, as the schema owner, as one transaction.** It can be pasted twice. It works out every match there is as it
   goes, up to a second for each finished match on a small server, and holds the ball log while it does: choose an hour with no match live.
   The app that is live goes on working.
2. **The API,** whose `services/api/expected-migrations.json` lists 255. Without the paste the API refuses to start.
<!-- ── end db/255 ── -->

<!-- ── db/257: one boy, quickly ── -->
#### One boy, quickly (db/257)

`db/257_one_boy_quickly.sql` (#615). Pasted on the demo, then production, 31 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. Four things that still worked one boy out from every ball read what db/255 keeps: the
check for a milestone when a ball is saved or undone, a coach's look-up, the passport, and the honours.

- **Scoring is quicker, and stays so as matches add up.** Saving a run off the bat asked for every ball in the log. The same marks are
  raised and taken back at the same ball, and the family is sent the same words.
- **The same rows, to the same people,** and the same looks are logged. No table, column, capability or policy changes.
- Its proof is db/99 §236, which scores one day twice, as it is and as it was.

In this order:

1. **Paste it after db/255, as the schema owner, as one transaction,** with no match live. It can be pasted twice. It stops with a
   message, having changed nothing, if a function it edits is not the one it expects. The app that is live goes on working.
2. **The API,** whose `services/api/expected-migrations.json` lists 257.
<!-- ── end db/257 ── -->

<!-- ── db/258: kinds of bowling ── -->
#### Kinds of bowling (db/258)

`db/258_kinds_of_bowling.sql` (#615). Pasted on the demo, then production, 31 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. A boy's page draws his batting against pace, medium and spin. It was empty against another
school, whose bowlers are nobody the reader may read. One new function answers the kind, the balls, the runs and the times out, and names
no bowler, no school and no match.

- **Who may ask is who reads that boy's career figures now:** himself, his family and the staff who may. Nobody new.
- No table, column, capability or policy changes, and no existing function.
- Its proof is db/99 §237.

In this order:

1. **Paste it after db/257, as the schema owner, as one transaction.** It can be pasted twice. The app that is live goes on working.
2. **The API,** whose `services/api/expected-migrations.json` lists 258.
<!-- ── end db/258 ── -->

<!-- ── db/259: when the keeper bowls ── -->
#### When the keeper bowls, somebody else has the gloves (db/259)

`db/259_keeper_who_bowls.sql` (#615). Pasted on the demo, then production, 31 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. A keeper named to bowl stayed the keeper on the record, so a stumping or a catch behind off
his own bowling was his as keeper too. Now nobody keeps and bowls at once: from the change of bowler there is no keeper until somebody is
named, and an innings kept is one in which he had the gloves for a ball.

- **Stored balls are not touched.** They read by the rule, and every match is worked out again at the end of the paste (about a fortieth
  of a second each). Its last notice says how many matches read differently: none of the demonstration's 72.
- No table, column, capability, policy or trigger is added. One function is, for the application, as its caller.
- An old phone's ball is never refused for this. A bowler named as the keeper in his own over is, in words.
- Its proof is db/99 §238.

In this order:

1. **Paste it after db/258, as the schema owner, as one transaction,** with no match live. It can be pasted twice. It stops with a message,
   having changed nothing, if a function or view it edits is not the one it expects. The app that is live goes on working.
2. **The API,** whose `services/api/expected-migrations.json` lists 259.
3. **The web app,** which asks who is keeping when the keeper is picked to bowl.
<!-- ── end db/259 ── -->

<!-- ── db/260: a coach reads the birth dates of his own side ── -->
#### A coach reads the birth dates of his own side (db/260)

`db/260_birth_dates_own_side.sql` (#615). Pasted on the demo, then production, 31 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. A coach, an assistant coach and a team manager read the exact date of birth of the
boys of the sides they work with now, and the age group of every other boy at the school (Kameel, 30 Dec 2026: "Yes, own side only.").

- **Everybody else reads what they read before:** the family, the office, the principal, the director of sport, the sports administrator
  and medical staff. The safeguarding officer still reads none.
- **Who may play for a side does not change.** A sheet that refuses a boy says his group, "is U15 for 2027 and cannot play U14A", and no
  longer his age on a day.
- No table, column or policy changes. It rebuilds one view (`player_masked`), replaces two functions and one list by an exact, checked
  change, and adds two functions. It stops with a message, having changed nothing, if one of them does not read as it expects.
- **db/47, db/58, db/216 and db/240 are not to be pasted again after it.** Each would undo part of it; paste this one again if one is.
- Its proof is db/99 §239.

In this order:

1. **Paste it after db/251, as the schema owner, as one transaction.** It needs nothing of db/251's, and can be pasted twice. The app
   that is live goes on working: another side's boy has no date on it, and no group until step 3.
2. **The API**, whose `services/api/expected-migrations.json` lists 260. Not before the paste: it reads a function this adds.
3. **The web app.**
<!-- ── end db/260 ── -->

<!-- ── db/261: a player says how he bats and bowls ── -->
#### A player says how he bats and bowls (db/261)

`db/261_own_hand.sql` (#615). Pasted on the demo, then production, 31 Dec 2026, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. A player says for himself which hand he bats with, what he bowls and with which arm (Kameel, 30 Dec
2026). Where he has no sign-in of his own, a parent whose link to him is live says it; the day he has one, it is his.

- **db/256 is unused.** There is no such file, and nothing is missing.
- It moves three columns of `player` and no other. Nobody else is given anything: the office, the director of sport and the sports
  administrator put it right as they do now, and a coach still can't.
- **Who said it, and when, is kept from now on,** in one new closed table (`player_hand_change`), whoever changed it: a change by the
  school was kept nowhere until now. "I don't bowl" is kept there too, so he isn't asked again.
- It adds one table, one trigger on `player` and six functions, and changes nothing that is there. Its proof is db/99 §240.

In this order:

1. **Paste it after db/260, as the schema owner, as one transaction.** It can be pasted twice. The app that is live goes on working.
2. **The API**, whose `services/api/expected-migrations.json` lists 261. Not before the paste: it reads a function this adds.
3. **The web app**, which asks him on My profile.
<!-- ── end db/261 ── -->

<!-- ── db/262: after the match, one boy's shots are his own ── -->
#### After the match, one boy's shots are his own (db/262)

`db/262_one_boys_shots.sql` (#616). Pasted on the demo, then production, 1 Jan 2027, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. While a match is live, whoever may open it reads everything, as now. Once it is over, where
one boy hit the ball, how he met it, and where a bowler was hit go to him, his parents and his own side's coach, assistant coach and team
manager (Kameel, 27 Dec 2026). Everybody else keeps the scorecard, every ball's runs, the dismissals and the whole side's chart.

- **Nothing kept is changed or deleted.** It changes what is read, and a match put back on is read whole again.
- **A scorer or official with something open on the match has all of it until it is closed**: the pen on a match nobody has closed, the
  check book, a correction waiting, a ball held for review.
- **The public page** says no shot and no place once the match is over, and draws the side's chart by how many shots, not runs.
- It adds one capability (`player.shots.read`), no table, and replaces two functions (`public_shot_sectors()`, `public_match_log()`). Its
  proof is db/99 §241.
- **db/121 and db/218 are not to be pasted again after it.** Each would undo part of it; paste this one again if one is.

In this order:

1. **Paste it after db/261, as the schema owner, as one transaction.** It can be pasted twice. The app that is live goes on working; its
   public page draws a finished match's chart faintly and says 0 runs until steps 2 and 3.
2. **The API**, whose `services/api/expected-migrations.json` lists 262. Not before the paste: it reads functions this adds. Until it is
   live, a signed-in reader is still sent every shot.
3. **The web app**, straight after the API: until it is live, a finished match's charts are drawn empty for whoever may not have them.
<!-- ── end db/262 ── -->

<!-- ── db/263: pages that stay quick when a school has history ── -->
#### Pages that stay quick when a school has history (db/263)

`db/263_quick_pages.sql` (#616). Pasted on the demo, then production, 1 Jan 2027, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. With a season's matches on file, a profile, the coach's page, Today and the match list asked the
same questions at every match and every ball. Each is asked once now, or its answer kept. Nobody reads anything more or less, and no figure
changes.

- **A match's result is kept beside what it was worked out from**, and given only while that is still so: a corrected ball, an award, a
  match conceded or a new playing condition is in the next answer.
- **match_read keeps its three questions and asks the quickest first.** The log's pin holds that policy's text, so its number moves too.
- It adds one closed table (`match_result_kept`), two views and no capability. Its proof is db/99 §242.
- **If an earlier file is pasted again after it, paste this one again.** The answers are the same without it, and slow.

In this order:

1. **Paste it after db/262, as the schema owner, as one transaction**, with no match live: it works out every finished match once, which
   takes up to a minute. It can be pasted twice. The app that is live goes on working, and is quicker already.
2. **The API**, whose `services/api/expected-migrations.json` lists 263. Not before the paste: it reads what this adds.
3. **The web app**, straight after: it asks the API's new line whether the server is up before it says there is no signal.
<!-- ── end db/263 ── -->

<!-- ── db/264: a boy with no email signs in with his phone and a PIN ── -->
#### A boy with no email signs in with his phone and a PIN (db/264)

`db/264_phone_and_pin.sql` (#617). Pasted on the demo, then production, 1 Jan 2027, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. A parent who is already linked to her son, and has agreed to the terms, gives him his own
sign-in from Family. His phone's camera opens her code; she types the two words his phone shows and a PIN they choose together; the
school answers on its Pupil claims list as it does today. His page opens when both have said yes, and he types his PIN when he opens it.

- **It works only while staying signed in is on** (db/220): his phone's own key is what signs him in. With it off, she is told so.
- The PIN reaches the database as the server's HMAC of it, and is in no log, no notice and no answer. The HMAC is made with
  `SESSION_SECRET`: **a new `SESSION_SECRET` ends every PIN**, and each parent then chooses a new one.
- Three wrong PINs tell his parents. Five lock his phone until a parent chooses a new one.
- It adds two closed tables (`pupil_pin`, `phone_code_used`), four columns and no capability. Its proof is db/99 §243.
- **If db/81, db/122, db/169, db/198, db/220, db/230 or db/252 is pasted again after it, paste this one again.**

In this order:

1. **Paste it after db/263, as the schema owner, as one transaction.** It can be pasted twice. The app that is live goes on working.
2. **The API**, whose `services/api/expected-migrations.json` lists 264. Not before the paste: it reads what this adds.
3. **The web app**, straight after.
<!-- ── end db/264 ── -->

<!-- ── db/265: a new PIN at the office, another phone, and the side's poster with no email ── -->
#### A new PIN at the office, another phone, and the side's poster with no email (db/265)

`db/265_new_pin_and_phone.sql` (#617). Pasted on the demo, then production, 1 Jan 2027, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. What db/264 left for later:

- **At the school office**, with him there and the box ticked, "Let him choose a new PIN": he chooses it on his own phone within ten
  minutes, the office never sees it, and every parent who has agreed is told who did it and when. With no parent on SCRBRD to tell, it
  opens nothing until a second person at the school has said yes.
- **Another phone**, by a parent alone, from Family: two at most, and his other parents, his own phones and the office are told. When
  that parent's link is paused or ends, the phone opens nothing until another parent, or the office with him there, says it is his.
- **From the side's poster**, "No email address?": his name, his date of birth, and two words for his coach or the office. It works on
  the poster's own day, counts among its forty, and only while the school lets a pupil ask for himself.
- **His coach** may say yes to a phone a parent set up, for a boy on his side now and never for his own family.
- **A boy with no parent on SCRBRD** chooses his first PIN at the office. His page waits for the signed form and a second person.

It adds two closed tables (`pupil_pin_reset`, `pupil_phone_added`) and no capability. Its proof is db/99 §244.
**If db/252 or db/264 is pasted again after it, paste this one again.** In this order:

1. **Paste it after db/264, as the schema owner, as one transaction.** It can be pasted twice. The app that is live goes on working.
2. **The API**, whose `services/api/expected-migrations.json` lists 265. Not before the paste: it reads what this adds.
3. **The web app**, straight after.
<!-- ── end db/265 ── -->

<!-- ── db/266: a parent asks from home ── -->
#### A parent asks from home (db/266)

`db/266_parent_from_home.sql` (#617). Pasted on the demo, then production, 1 Jan 2027, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. A parent who signs up through her son's side link is asked one thing, which child she is
here for, and somebody at the school answers on Today. It ships switched off.

- **She gives** his name, his date of birth and, if she has one, the code on his letter. The app answers the same, and as fast, whatever
  she typed. Three askings a day. One nobody answers is removed after 30 days. The date she typed is never kept.
- **Letters home**: the office prints one A4 page a boy under the side's link, each with its own code, for one use in 14 days and only
  with his date of birth. Withdrawing the side's link ends them. No other boy and no date of birth is on a page.
- **The second person** reads what ties her to him and what is missing, and says yes or no. Never whoever listed her or printed that
  letter, never his own family. With nothing that ties her to him there is no yes to press. Somebody who works at the school also waits
  for the safeguarding officer or the principal, as every such link does.
- **After a yes** his other agreed parents are told, she is told by day, and she reads nothing of his until she agrees the terms. A no
  says to come to the office with her ID, and doesn't say who said it.

It adds one closed table (`parent_asking`), two columns to `team_invite` and no capability. Its proof is db/99 §245 and
`tools/smoke-browser-parent-home.mjs`.
**If db/161, 174, 196, 238, 240, 242, 243, 251, 252 or 254 is pasted again after it, paste this one again.** In this order:

1. **Paste it after db/265, as the schema owner, as one transaction.** It can be pasted twice. The app that is live goes on working.
2. **The API**, whose `services/api/expected-migrations.json` lists 266. Not before the paste: it reads what this adds.
3. **The web app**, straight after.
4. **The switch**, `parent_from_home`, is a school's own, given by a platform administrator when the school is ready. Off, the link opens
   the sign-up it opens today. While it is on at a school, the school's list links nobody there by itself.
<!-- ── end db/266 ── -->

<!-- ── db/267: a boy with no email, later ── -->
#### A boy with no email, later (db/267)

`db/267_phone_and_pin_later.sql` (#617). Pasted on the demo, then production, 1 Jan 2027, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. What a boy with a phone and a PIN does after his first day:

- **Two boys on one phone**: it asks "Who are you?" by first name, and then for that boy's PIN, every time. Opening one signs the other
  out of that phone, and nothing of his stays on it.
- **His own PIN**: he changes it under Settings, the old one first. A wrong one counts in the same five. His parents are told that he
  did, and not what it is.
- **At eighteen** a parent chooses his PIN no more, and his phone asks him for one of his own. The school office, with him there, sets up
  a phone for a boy of eighteen, and no parent is asked.
- **A Google account of his own**, added under Settings with his PIN. Under eighteen it opens nothing until a parent has said yes to the
  whole address. His PIN goes on working.
- **Sixty days**: a phone he doesn't open for that long has to be set up again. It was thirty. Half a year at most is as it was.

It adds one closed table (`pupil_google`) and no capability. Its proof is db/99 §246 and `tools/smoke-browser-boys-later.mjs`.
**If db/81, db/220, db/264 or db/265 is pasted again after it, paste this one again.** In this order:

1. **Paste it after db/266, as the schema owner, as one transaction.** It can be pasted twice. The app that is live goes on working.
2. **The API**, whose `services/api/expected-migrations.json` lists 267. Not before the paste: it reads what this adds.
3. **The web app**, straight after.
<!-- ── end db/267 ── -->

<!-- ── db/268: fitness tests ── -->
#### Fitness tests (db/268)

`db/268_fitness_tests.sql` (#623). Pasted on the demo, then production, 2 Jan 2027, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. The physio and the fitness coach write down a boy's fitness tests:

- **Ten tests**, a closed list: two sprints, running a three, the beep and yo-yo tests, a 2 km run, two jumps, a hop on each leg and grip
  strength. Nothing about anybody's size or shape, and no room for a remark.
- **Who sees them**: the boy and his parents, always. The coaches of his own side, the physio, the fitness coach and the director of sport,
  only while his parent's yes to health monitoring stands (his own, from eighteen), and each time they look is written down. Nobody else.
- **A wrong figure** is put right or taken back by the same two people, and both figures are kept with who and when.
- **The consent's words** change in one sentence: the family always sees his fitness tests. A yes already given stands, and nobody is asked
  again. New ones are kept as version `health-monitoring-2027-01`.

It adds two tables (`capacity_test_kind`, `capacity_test`), one switch and no capability. Its proof is db/99 §247 and
`tools/smoke-browser-fitness.mjs`.
It changes no function, policy or trigger of an earlier file, so an earlier one pasted again undoes none of it. In this order:

1. **Paste it after db/267, as the schema owner, as one transaction.** It can be pasted twice. The app that is live goes on working.
2. **The API**, whose `services/api/expected-migrations.json` lists 268. Not before the paste: it reads what this adds.
3. **The web app**, straight after.
4. **The switch**, `fitness_tests`, ships off and is a school's own, given by a platform administrator when the school has said so. Off, no
   screen mentions them and nothing is kept.
5. **The demo only**: `node tools/demo/history.mjs <out-dir>` writes `history-3.sql`, invented results for the demo's Hilton boys. It turns
   the switch on there, and refuses a database that holds a real person's account.
<!-- ── end db/268 ── -->

<!-- ── db/269: a sponsor's placement ended early ── -->
#### A sponsor's placement ended early (db/269)

`db/269_sponsor_ended_early.sql` (#623). Pasted on the demo, then production, 2 Jan 2027, no match live on production, and recorded in `db/SHIPPED.sha256`. Hash-checked, function by function on both. Whoever looks after a school's sponsors, or its principal, can take one down before its
last day:

- **With a reason**, ten characters or more, that names no boy. It is gone on the next look, and nothing goes up in its place. One that
  has not begun is called off the same way.
- **What was agreed stays as it was**: the dates, the money and the share. The ending is kept beside it, with who, when and why. It is
  done once and can't be undone: to put a sponsor back, place it again.
- **It works with the Sponsors module switched off**, so a school that has stopped using it can still take one down.

It adds one closed table (`sponsorship_ended`), three functions and no capability. Its proof is db/99 §248 and
`tools/smoke-browser-sponsor-end.mjs`.

It changes two functions of earlier files: `broadcast_state()` and `sponsorship_exclusivity_gate()`. **Don't paste db/08, db/48, db/71,
db/149 or db/156 again without db/269 after it**, or an ended sponsor is back on the overlay, or still keeps its rivals out. In this order:

1. **Paste it after db/268, as the schema owner, as one transaction.** It can be pasted twice. The app that is live goes on working.
2. **The API**, whose `services/api/expected-migrations.json` lists 269. Not before the paste: it reads what this adds.
3. **The web app**, straight after.
<!-- ── end db/269 ── -->

### 5 · Cloud Run, the first time

```sh
gcloud run deploy scrbrd-api --source . --region africa-south1 \
  --add-cloudsql-instances scrbrd-os:africa-south1:<instance> \
  --set-secrets DATABASE_URL=DATABASE_URL:latest,SESSION_SECRET=SESSION_SECRET:latest,WEB_ORIGIN=WEB_ORIGIN:latest \
  --allow-unauthenticated --min-instances 0 --max-instances 4
```

`--allow-unauthenticated` is the HTTP surface; authorization is the bearer
token and the database's policies, on every request. The secrets and the SQL
attachment stay on the service across later deploys, which is why the
workflow does not repeat them.

Check it:

```sh
curl https://<service url>/api/health          # {"ok":true,"db":"ok",...}
curl -X POST https://<service url>/api/auth/dev-login   # refused: NODE_ENV=production
```

### 5b · The client, by hand

```sh
VITE_API_BASE="" pnpm build      # empty base: same-origin, Hosting rewrites /api/**
firebase login --no-localhost    # in Cloud Shell; a browser prompt otherwise
firebase deploy --only hosting --project scrbrd-os
```

It prints the live URL. Open it, sign in as the platform administrator from
step 3, and the pilot is running. **At this point you are deployed** — sections
6 and onward are automation, not requirements.

### 6 · LATER: the two deploy identities, so GitHub can deploy for you

Only needed when you want a push to `main` to deploy on its own. Skip this
entirely until the manual deploy above has worked at least once.

Two identities, both created by you. Neither is a Google-managed service
agent.

**Which account is NOT this.** A project has service agents Google creates
and owns, with addresses like
`service-<project number>@gs-project-accounts.iam.gserviceaccount.com` —
that one is the Cloud Storage agent, and it appears on its own the first time
a `--source` deploy stages a build. No key can be downloaded for it and it is
nobody's deploy identity. If one of these turns up in a console listing or an
error, it is Google's plumbing working, not a credential to configure.

The project NUMBER is a different thing and is genuinely needed below, for
the workload identity principal. Confirm it rather than trusting a number
copied from somewhere:

```sh
gcloud config set project scrbrd-os
PROJECT_NUMBER=$(gcloud projects describe scrbrd-os --format='value(projectNumber)')
echo "$PROJECT_NUMBER"          # expected: 705280257618
```

**Hosting.** The Firebase CLI does the whole exchange — it creates the
account, generates the key, and writes the GitHub secret itself:

```sh
firebase login
firebase init hosting:github        # repository: iamkameel/SCRBRD_OS
```

Decline the build script and decline overwriting the workflow: `firebase.json`
and `.github/workflows/deploy.yml` are already here and are the ones we want.
It leaves `FIREBASE_SERVICE_ACCOUNT_SCRBRD_OS` set.

**Cloud Run.** Workload identity rather than a key file, so there is no JSON
secret to leak or rotate:

```sh
gcloud iam service-accounts create scrbrd-deploy --display-name="SCRBRD deploy"

# run.admin to deploy; cloudbuild + artifactregistry + storage because
# `--source` builds the image in the project rather than pushing one;
# serviceAccountUser to act as the service's own runtime identity.
for R in roles/run.admin roles/cloudbuild.builds.editor \
         roles/artifactregistry.writer roles/storage.admin \
         roles/iam.serviceAccountUser; do
  gcloud projects add-iam-policy-binding scrbrd-os \
    --member="serviceAccount:scrbrd-deploy@scrbrd-os.iam.gserviceaccount.com" --role="$R"
done

gcloud iam workload-identity-pools create github --location=global

# The attribute condition is the security boundary: a token minted for any
# other repository cannot assume this account, however it was obtained.
gcloud iam workload-identity-pools providers create-oidc github \
  --location=global --workload-identity-pool=github \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository" \
  --attribute-condition="assertion.repository=='iamkameel/SCRBRD_OS'"

gcloud iam service-accounts add-iam-policy-binding \
  scrbrd-deploy@scrbrd-os.iam.gserviceaccount.com \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github/attribute.repository/iamkameel/SCRBRD_OS"
```

**The secrets**, under Settings → Secrets and variables → Actions:

| Secret | Value |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT_SCRBRD_OS` | written by `firebase init hosting:github` |
| `GCP_DEPLOY_SERVICE_ACCOUNT` | `scrbrd-deploy@scrbrd-os.iam.gserviceaccount.com` |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | `projects/<project number>/locations/global/workloadIdentityPools/github/providers/github` |
| `VITE_FCM_VAPID_KEY` | optional; the public half of the web-push pair |
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID` | not needed in production. Continue with Google (SCRBRD-140) uses scrbrd-os's public web config (`apps/web/src/lib/firebaseProject.js`), the project the server pins tokens to. Set all three only to point a build at another project, as the walks' build does. Google must be enabled as a sign-in provider in the Firebase console |

Until they exist the deploy jobs build and then say so in a notice, rather
than fail. **The moment they exist, the next push to main deploys for real** —
so add them after steps 1 to 5, never before. An API deployed ahead of its
database is a service that refuses to start, which is the guard working and
still a bad first impression of the platform.

## Every deploy after that

Push to `main`. The workflow deploys the API from the Dockerfile, then builds
the client with an empty API base, checks that nothing confidential reaches
the bundle, and deploys it to Hosting. It never touches the database — and an
API whose migrations the database does not have yet refuses to start, so that
deploy fails and the client waits with it ("The API refuses to run ahead of
its schema", below).

To try the image locally, against the development database:

```sh
docker build -t scrbrd-api .
docker run --rm --network host -e NODE_ENV=production \
  -e SESSION_SECRET=try -e DATABASE_URL=postgres://scrbrd_app:scrbrd_app@127.0.0.1:5432/scrbrd scrbrd-api
```

## Changing the schema after go-live

**A production change is a new `db/NN_*.sql` file. Nothing else.** Not an
edit to a file that has already run, not a regenerated `db/01`, not a rebuild.
This is the rule the ledger enforces, and it is worth knowing why before the
migrator refuses something.

### Three guards, and what each one means for a change

1. **The ledger.** `schema_migration` records every file applied with its
   hash. `tools/migrate.mjs` skips a file whose hash is unchanged and
   **refuses** one whose hash changed — the file is what production ran, and
   a different file with the same name is not a migration, it is a story
   about one. `bundle-sql.mjs --apply NN` refuses to run twice and refuses to
   run ahead of its predecessor, for the same reason.

2. **The generator.** `db/01_authz.sql` and `db/09_rls_policies.sql` are
   written by `pnpm rls:generate` from `packages/policy`, and CI fails if
   regenerating changes either byte. Once they have run on production they
   are frozen like everything else — so a change to a role's capability
   bundle is **not** "edit `roles.mjs` and regenerate". That rewrites `db/01`,
   which production has already applied, and the ledger refuses it. The
   change is three things: `roles.mjs` (the truth for a fresh install and for
   the client), a `db/NN` with the `DELETE`/`INSERT` on `role_capability` for
   a database that already has `db/01`, and an entry in `WITHDRAWN_SINCE_01`
   in `services/api/rls/generate-rls.mjs` so the generator keeps emitting the
   frozen file exactly as shipped. `db/21_coach_medical_overview.sql` is the
   worked example. A **new role** goes in `ROLES_ADDED_SINCE_01`, which
   keeps it out of `db/01` altogether; `db/27_sponsorship_role.sql` is that
   example. A **new** capability is the mirror image: an entry in
   `ADDED_SINCE_01` keeps it out of the emitted `db/01` altogether, and the
   `db/NN` it names inserts the catalogue row, the grants and whatever policy
   it was introduced for — `db/24_amend_request.sql` is that example, and
   `rls.test.mjs` checks the file carries a row for every holder in
   `roles.mjs`. The same shape corrects anything else a generated file got
   wrong: `db/10` corrects `db/08` without touching it.

3. **The verifier.** `db/99_rls_verify.sql` is not schema and is never
   ledgered, so it changes freely — every guarantee a new file adds gets a
   section there, and the verify bundle runs the whole file against
   production after each paste.

**A migration re-runs harmlessly: that is the house rule** (Kameel, 6 Nov
2026, on Fable's red-team of db/145 and db/146). A hand-written `db/NN` is
written so that pasting it a second time changes nothing and raises nothing:
`IF NOT EXISTS`, `CREATE OR REPLACE`, `ON CONFLICT DO NOTHING`, a `DROP …
IF EXISTS` before what it re-makes, and an md5 guard that accepts the body it
replaces **and** its own. It does not refuse a second run. A paste that fails
half-way leaves the editor's transaction rolled back, or, run statement by
statement, part applied; either way the remedy is to paste the same file
again, and a file that refused its own second run would block exactly that.
Running ahead of a predecessor is still refused (the guard names what is
missing), and the ledger still refuses a file that *changed* after it ran.
`db/142`–`db/146` are written this way, and the header of each says "Safe to
run twice".

### The procedure

1. Write `db/NN_*.sql`, the next number after the highest in `db/`, and add
   its name to `services/api/expected-migrations.json` (the suite fails
   until you do). Forward only. `IF NOT EXISTS` and `CREATE OR REPLACE` where they are honest;
   `SET search_path = pg_catalog, public, pg_temp` on every `SECURITY DEFINER`
   function (`db/16` is why). Explain the change in the file's header — that
   comment is what the next person reads in the SQL Editor.
2. Prove it locally against a rebuilt database, with its assertion in place:
   ```sh
   node tools/migrate.mjs --reset --seed && node tools/migrate.mjs --verify
   ```
   Then break the guard and watch the assertion go red for the right reason
   before trusting it.
3. Generate the paste and apply it to production, in the SQL Editor:
   ```sh
   node tools/bundle-sql.mjs --apply NN     # → scrbrd-supabase-apply-NN.sql
   node tools/bundle-sql.mjs                # → scrbrd-supabase-verify.sql (and the rebuild bundle, which you do not paste)
   ```
   Paste `apply-NN`, then `verify`. Expect `ALL RLS LIVE ASSERTIONS PASSED`.
   Then record it as shipped, so the suite refuses any later edit to it:
   ```sh
   sha256sum db/NN_*.sql >> db/SHIPPED.sha256
   ```
4. **Only then** deploy or merge the code that needs it. Schema first, always.
   An API that calls a function the database does not have yet is a `42883`
   on every screen that touches it — a read path that started calling
   `app_is_platform_wide()` before `db/20` had been pasted did exactly that.
5. **Each month** (once `db/158` is pasted; as the owner, in the SQL Editor,
   `SELECT school_add_request_purge();` answers how many rows went):
   The lead runs `school_add_request_purge()` monthly, with the paste routine, and logs each run on the Build Board (Kameel, 15 Nov).
6. **Pupil claims** (once `db/168` is pasted). Run `SELECT pupil_claim_purge();` with the
   monthly purge, as the owner. It removes claim accounts past their 30 days and answers
   how many went. It never removes an opened account, or one a safeguarding concern names.
   **An account later enrolled as an adult** (say, a pupil who turned 18 and now coaches) is
   still treated as a pupil while its claim exists: no requests of its own, initials in
   the audit log. Migration B (db/169) gives the office two doors, neither of them this:
   a guardian may stop the yes the school carried over for her son herself, and the
   office's "This account is not him" takes a wrongly recognised account off a boy's
   record (it declines the claim, which stays). So for an adult's claim the owner still
   deletes the claim by its id, once the office has confirmed that the account holds a
   non-pupil role. Do not do this for an account that is a concern's reporter: ask the
   DSO first.
   ```sql
   -- First check: the account holds a role, and no concern names it.
   SELECT c.id, c.user_id,
          EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = c.user_id AND a.active) AS holds_a_role,
          EXISTS (SELECT 1 FROM safeguarding_concern_reporter r WHERE r.reporter_id = c.user_id) AS a_reporter
     FROM pupil_claim c WHERE c.id = '<claim id>';
   DELETE FROM pupil_claim WHERE id = '<claim id>';   -- one row, by id, never by a wider filter
   ```
   db/168 resets `lock_timeout` with its last statement, so a pooled SQL Editor
   connection is handed back as it came.

### The API refuses to run ahead of its schema

Step 4 used to be a sentence. On 2026-09-23 production was found serving the
code from PRs #30 and #31 against a database still at `db/23` — `db/24` to
`db/27` had never been pasted, and nothing said so. Now, at boot and before it
listens, `services/api/server.mjs` compares the migrations it was built
against (`services/api/expected-migrations.json` — the image carries no `db/`)
with the database's ledger, read through `schema_migrations_applied()`
(`db/29`), and exits if any is missing:

```
Refusing to start: the database is missing 4 migration(s) this code was built against.
  missing:  24_amend_request.sql
  ...
Fix: apply scrbrd-supabase-apply-NN.sql for each, in this order (DEPLOYING.md,
"The procedure"):
    node tools/bundle-sql.mjs --apply 24   → scrbrd-supabase-apply-24.sql  (24_amend_request.sql)
  ...
```

A revision that does not start never takes traffic on Cloud Run or Render, so
the previous one keeps serving; the deploy workflow runs the client only after
the API succeeds, so the client does not go out ahead either. **The fix is
always the schema**: paste each named `apply-NN` in order, `verify`, then
redeploy (re-run the workflow, or push again). A database that is *ahead* of
the code — a file pasted before the code that needs it merged — is the normal
order and starts fine. A database with no `db/29` cannot report what it has, so
the server refuses and says to look (`SELECT name FROM schema_migration`).

There is no switch to skip this. A development database that is behind takes
`node tools/migrate.mjs`, the same as any other.

**`db/29` itself is in the list.** The first deploy of this guard needs
`apply-29` pasted first — which is the rule, applied to the file that enforces it.

### When production is behind by more than one file

The apply bundles are one file each, and each refuses to run ahead of its
predecessor, so the wrong order fails loudly instead of leaving a gap. Find
out where production is:

```sql
SELECT name FROM schema_migration ORDER BY name;
```

then paste `apply-NN` for each missing number, in order, and `verify` once at
the end. Production was once found frozen at `db/14` while the branch had
reached `db/19` — five pastes, one verify, and the recovery page that had
been failing with `42883` worked.

### What never happens to a database holding a real record

- Editing any `db/NN` file already in its ledger. Hand-editing `db/01` or
  `db/09` counts: the generator overwrites them and CI diffs them.
- `--reset` or `--reset-objects`. Both are the demonstration path and both
  destroy everything. The demonstration instance stops being exempt the day
  it carries the ledger and the owner's real key — from then on it, too,
  takes `apply-NN`.
- Pasting a migration by hand without its ledger row. The next `apply` sees
  the predecessor missing and refuses; the next `migrate.mjs` tries to apply
  it again and fails on the first `CREATE`.

## What is not here

- **Email or SMS.** Login codes are handed over by a person; see
  `services/api/auth/auth-db.mjs` for why that is the design and not a gap.
- **Push to phones, switched on.** Both halves are here (db/202) and off:
  `PUSH_DELIVERY`, above, after the trial on the demo.
- **Backups and retention.** Production is Supabase. What Supabase keeps
  depends on the plan, and on Free it may be nothing you can restore; the
  backup that counts is the one you take and prove yourself:
  [docs/pilot/BACKUP_RESTORE.md](docs/pilot/BACKUP_RESTORE.md) (the dump, where
  it may live, the restore drill with `tools/backup-verify.mjs`, and when a
  restore into production is and is not the answer). A retention rule for a
  churned school is still an open POPIA decision noted in `db/00_schema_core.sql`.
