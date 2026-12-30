# Identity numbers: collecting, sealing, matching and never showing them

Design for Kameel's review (Fable, 17 Dec 2026). Status: **approved by Kameel on 24 Dec 2026: Q1 to Q12 as recommended, built before match 2.** Sealing, the office's doors, the seventh condition and the duplicate refusal are built and live (#584, commit 8cc4f677, db/232, pasted 26 Dec); without the three Render settings (`SEAL_KEYS`, `SEAL_KEY_CURRENT`, `FINGERPRINT_KEYS`) a typed number is refused. The plain column's drop (§9 step 7) and officials' numbers are not built, and joining two old records of one boy is built in its first slice (#586, db/236; `JOINING_TWO_RECORDS.md`). The parent's own door (Q3) waits for counsel (Q12); matching between schools stays off (Q11).

**Kameel, 24 Dec 2026:** "Two boys with the same name should never have one joint record. They should each have their own individual record, and that would be governed by the identity number. That would make us, or allow us to identify each individual separately, even if their names are the same." So one number is one boy, whatever the names say; joining records is only ever for one boy entered twice, proved by the same number, and never for two boys.

On Kameel's decisions of 16 and 17 Dec: every child has a number; only the first six digits are ever shown; children's data is encrypted.

**This is not legal advice.** POPIA is stated as I read it; what a South African privacy lawyer should confirm is in §11.

Every child and number in this document is invented.

---

## 0 · In one page

**Today.** `player.id_number` already exists: 13 digits, format-checked, in plain text (`db/00:106`). Two kinds of person can read the whole number on a screen: the school office (`schooladmin`, through `player.identity.read`) and a guardian for her own child, behind a "Show" button on the child's file (`childfile.jsx:335`). A pupil cannot. Only the office may write one (`db/173`), through Add a player, the date-of-birth form and the CSV import. Each write is logged, without the number (`player_id_number_change`). Match officials have the same plain column. No passport can be stored. No column in the database is encrypted.

**What this design does.**

1. **One number per child, of three kinds:** an SA ID number, a passport, or another document, each with its country. Or a recorded "none", with no reason asked.
2. **Sealed.** The number is encrypted in the API server, with a key the database never holds. A copy of the database, a backup or a broken access rule yields no number.
3. **A fingerprint for matching.** A keyed one-way hash (HMAC) sits beside it. Two numbers match when their fingerprints do; nothing is opened.
4. **Six digits shown, to the office and the guardian only.** For an SA ID these are the birth date, which those two readers already see. The whole number is on no screen, for anyone, the office included.
5. **Three uses, inside one school:** a seventh condition on the family list's match, a duplicate check at Add a player and the import, and today's date-of-birth check.
6. **No number, still plays.** A number is never a condition of selection, scoring or a parent's link.
7. **No matching across schools** until counsel answers on section 57. The fingerprint is made per school, so a cross-school join cannot be run by mistake.
8. **The plain numbers on file are moved:** counted, sealed, fingerprinted, proved; then the plain column is dropped.

**The key approach chosen:** an application-held key from the environment (Render), as a small key ring with one derived key per kind of data, which a managed key service (KMS) can wrap later without changing a row (§3).

---

## 1 · Who gives the number, and when

| door | who | this design |
|---|---|---|
| **Add a player** (`roster-add-api.mjs`) and the **date-of-birth form** | the office, as today | the same field, with a kind and a country; checked, sealed and fingerprinted in the API; a duplicate at the school is refused (§5) |
| **CSV import** | the office, as today | adds `id_kind` and `id_country` columns (blank means SA ID); the number never appears in a refusal, a warning or a log line |
| **The parent, at her child's link** | a guardian | **new.** Once she is linked and has agreed to the terms, her action list (GA-I20) carries one item: "Give Sipho's ID number. It is on his birth certificate." |
| **The join form** | a person asking to be linked | may type the number beside the date of birth (db/174 Q2). It is compared and dropped, like the date (§5) |

**The parent's door changes a rule.** `db/173` says an ID number is the office's alone to record (Kameel, 25 Nov). I recommend one exception: a guardian whose link is verified and whose terms are agreed may give a **first** number for her own child. It is marked "from the parent" until the office ticks "document seen". A change stays the office's (Q3).

**A pupil never gives or sees his own number** (READERS Q16 stands).

**Adults.** Match officials already give one, and it moves to the same sealed storage (§9). I recommend no other adult is asked: a coach, a parent or a driver has no matching purpose, and section 10 allows no more than the purpose needs (Q8).

---

## 2 · The checks

All checks run in the API before sealing, with `packages/policy/src/sa-id.mjs`.

**An SA ID number (13 digits):**

| check | today | this design |
|---|---|---|
| 13 digits | refused if not | the same |
| the check digit (Luhn) | a warning only (`id_number_check_digit_failed`) | **refused**: "One digit looks wrong. Check the number." The old worry (blocking a registration) goes, because no number is needed to register |
| the first six against the date of birth on record | refused if they disagree (`db/172`) | the same refusal. Nothing is stored; the office is told a number disagreed; the re-dating rule decides the date (REDATING §3) |
| the citizenship digit (11th) | read, not checked | must be a value the Department issues (0 citizen, 1 permanent resident; **confirm 2 for refugee IDs before build**). **Not kept as a fact:** a child's immigration status is not ours to hold (Q7) |
| the gender digits | read | never stored |

**A passport or another document.** A typed passport number has nothing to be checked against. So:

- the country is required, from the ISO list;
- the number is tidied (upper case, spaces and hyphens removed) and must be 5 to 20 letters and digits;
- the record says "not checkable"; the office's "document seen" tick is the only assurance;
- per-country formats are not built.

"Another document" is deliberately vague: a foreign identity card, an asylum or refugee permit, anything else. The record never says which.

---

## 3 · Storage

### 3.1 The shape

A new table, `player_identity_number`, one row per child. Row-level security on, **no policy and no privilege for the application**: functions only, the shape of `family_register` and `login_code`. It is no longer a column on `player`, so no read of a player can return it by mistake.

| column | what it holds |
|---|---|
| `player_id`, `school_id` | whose, and at which school |
| `kind`, `country` | `sa_id` · `passport` · `other` · `none`; ISO country |
| `sealed` | the encrypted number (bytes) |
| `key_id` | which key sealed it |
| `fingerprint`, `fingerprint_key_id` | the HMAC, for matching |
| `shown` | what may be drawn: the first six for an SA ID; for the others, Q1 |
| `carries_born` | the date an SA ID carries, so the database can still refuse a date of birth that disagrees without opening anything |
| `check_state` | `passed` · `not_checkable` · `failed` · `disagrees` · `duplicate` (the last three only for migrated values, §9) |
| `given_by_kind`, `given_by`, `given_at` | office · guardian · import · migration |
| `seen_by`, `seen_at` | the office's "document seen" tick |

### 3.2 Where the key lives: the three options

| | an app-held key from the environment | a managed key service (KMS) | Supabase Vault / pgsodium |
|---|---|---|---|
| where the number is opened | in the API server (Node) | in the API server, after asking the KMS | **inside the database** |
| a stolen database copy or backup | useless | useless | depends on Supabase's own key handling |
| a SQL injection or a wrong access rule | cannot open anything | cannot open anything | **may open it**: the opening function is SQL |
| a compromised Supabase login | cannot open anything | cannot open anything | can |
| a compromised API server or Render login | can open | can open while it lasts; every call is logged and the key can be cut off at once | can open |
| new vendor or dependency | none | a new operator (s21) and its SDK | none |

**Chosen: the app-held key, built as a key ring that a KMS can wrap later.**

Why: Kameel asked for keys outside the database. Vault keeps the key and the opening inside the service that holds the data, so it does not stop the commonest failures (an injection, a wrong rule, a stolen Supabase login). As I understand it Supabase is also retiring pgsodium. A KMS is the better end state, but it adds a vendor, a dependency and a new way for match day to fail, and it is not needed to stop the failures above. The limit of the chosen approach: whoever holds the Render account holds the key. See Q9.

### 3.3 The key ring

A small module in the API (`services/api/crypto/`), using `node:crypto` only. No new dependency.

- **A master key** in the environment, 32 random bytes, named with its id: `SEAL_KEYS` (a map of id to key) and `SEAL_KEY_CURRENT`. The server refuses to start without them, as it does for `SESSION_SECRET`.
- **One derived key per purpose** (HKDF-SHA256): `identity-number` today. Each later kind of data gets its own, so one key never guards two kinds.
- **Sealing:** AES-256-GCM, a fresh nonce per value. The purpose, the row's id and the key id are bound into the seal, so a value copied onto another child's row does not open.
- **A separate fingerprint key** (`FINGERPRINT_KEYS`), so the two can change on different days.
- **Different keys for production, demo and CI.** The production key is never on a laptop.
- **A paper copy** of the production keys is held by Kameel and one other person. A lost key loses every sealed value.

**Rotation.** Yearly; at once when anyone with Render access leaves; at once on any suspicion.

1. Add the new key beside the old and make it current. Deploy.
2. Run the re-seal job: open each row with the old key, seal with the new, row by row, counted in the log.
3. Prove no row names the old key. Remove it at the next deploy.

The fingerprint key rotates only on compromise: the job opens each sealed number and fingerprints it again. That is why the sealed number is kept and not the fingerprint alone (Q2). The steps join `docs/pilot/SECRETS_ROTATION.md`.

### 3.4 The fingerprint

`HMAC-SHA256(fingerprint key, version | school | kind | country | tidied number)`, made in the API, the pattern of login codes (`auth.mjs:323`, `db/05`).

- The school is inside the fingerprint. The same boy at two schools has two unrelated fingerprints, so no query can join schools on it (§6).
- It is never in a response, a log, an export or a notice.
- **It is only as safe as its key.** An SA ID has few unknown digits once the birth date is known, so a holder of the key could try them all. It is guarded like the sealing key.
- A unique index on (school, fingerprint) makes a duplicate at one school impossible to store.

### 3.5 The same ring, later

Not designed here. Next, in this order:

1. **Safeguarding:** concern, note, reporter and share text.
2. **Medical:** injury notes and physio text, the clinical tier.
3. **Contact:** address, phone, the guardian block, emergency contacts, the family list's address.
4. **Date of birth.** Harder: many database rules read it. Until then the six digits shown are also in plain text as his date of birth.

---

## 4 · Who may read it

**Nobody reads the whole number.** There is no screen, read, export or report that returns it.

| reader | today | this design |
|---|---|---|
| the school office | the whole number | kind, country, the six, who gave it, when, "document seen" |
| a guardian, her own child | the whole number, behind "Show" | the same line: "ID number: 110304 ••••••• · given by the office, 3 Feb" |
| the pupil | nothing | nothing |
| coaches, managers, scorers, everyone else | nothing | nothing |
| a platform administrator | through `schooladmin` | counts only, by school |
| public pages | never (N4) | never: no number, no six, no kind, no country, no "has a number". Every new column goes on the never-public list, which the policy test forces |

**The whole number is opened in exactly three places,** all in the API, none on a screen:

1. the rotation job (§3.3);
2. the fingerprint re-make on a key compromise;
3. an approved access request, **only if counsel says section 23 requires the value itself** (§7). Built switched off.

**The audit log.**

- `player_id_number_change` continues: first, changed, removed, and now `seen` and `migrated`. Never the number.
- A new `identity_number_use`: one row each time a fingerprint is compared or a number opened. Who, which child, why (`family_list` · `add_player` · `import` · `access_request` · `rotation`), and the result. Never the number, the fingerprint or what was typed. Append-only, with a guard against update and delete.
- A guardian who asks who looked is answered from it.

---

## 5 · What the number is used for

**1 · The family list's seventh condition (db/174).** Today a match is six conditions, the child's date of birth among them. A birthday is widely known; an ID number is not.

- The join form gains one optional field. The API passes only the fingerprint of what she types to `family_register_claim()`. It is compared and dropped.
- **Where the roster holds a number for that child,** an instant link needs all seven. Left blank, or wrong, nothing links at once: the request goes to the office with the line "On the family list. The number was not given" or "The details disagree". "One go" applies as it does to the date, and she reads only "sent".
- **Where the roster holds none,** the six conditions decide as today.

This tightens what Kameel decided on 18 Nov, so it is Q4.

**2 · A duplicate at Add a player and the import.** Today the only check is the full name (`roster-add-api.mjs:83`): it refuses two different boys called Liam Botha and misses one boy entered twice as "Liam Botha" and "L. Botha". With a number, the same fingerprint at the school is refused: "A boy with this number is already on the roster: L. Botha, U15A." The name rule stays for boys without a number.

**3 · The date-of-birth check,** as today, against `carries_born`.

Nothing else: not eligibility, analytics or a union export. A new use is a new decision.

---

## 6 · No number, and other schools

**A family that refuses, or a child with none.** He plays. I recommend a number is never a condition of anything: not selection, not scoring, not his parent's link, not his sign-in.

- The office records `none`, with no reason: a reason would be a record of a child's documents or his family's choice.
- The office sees a count, "4 boys with no number on record". The family is asked once a season at most.
- **Kameel, 26 Dec 2026, changes how the family is asked:** "if no id number on registration then a player has 30 days to provide and confirm it." And: "the office, doesnt necessarily mean the school office - our own system should be prompting for these things." So:
  - **SCRBRD asks, by itself, and keeps asking.** Nobody at the school has to run a list. The 30 days run from the day he is added without a number. His linked parent is prompted on days 1, 14 and 28, then every two weeks from day 31, on her to-do list and as a notice, with no number and no other child in the words. Where he holds his own sign-in, he is told too, in his words.
  - **No parent linked yet:** SCRBRD prompts whoever added him, if that person may hold his number, otherwise the school's record-keepers, to link a parent or give the number. One prompt about one boy, never a report about families.
  - **SCRBRD checks what it can by itself:** the check digit, that the birthday in an SA ID is his, and that no other boy at the school has it. "Confirmed" is that, and one person at the school with the right to his number having seen the document; SCRBRD prompts that person too, when a number is waiting to be seen.
  - **Day 31: he still plays** (his answer the same day; rule 6 stands). It is said as overdue, and the prompts go on until a number is confirmed or it is recorded that the family has none, which ends them.
  - Nobody but his parent, he himself and those who may hold his number sees that he has none. The days start only once numbers can be kept (the three settings).
  - **Where she gives it today:** on the join form, or to the school. Typing it in the app after she is linked is the parent's own door (Q3), which waits for counsel (Q12). Not built.
- He is matched as today, on name, date of birth and the family list's six conditions.

So "everyone should have some sort of number" becomes: everyone is asked, and every answer has a place, including none (Q5).

**Across schools.** Two cases: a boy transferring, and one boy on two schools' rosters.

Section 57, as I read it, requires the Regulator's prior authorisation before a unique identifier is used for a purpose other than the one it was collected for, in order to link information with that of other responsible parties. Each school is a responsible party. Matching one boy across two schools by his number is that act, or close to it **[counsel]**.

So:

- **Not allowed in v1.** The fingerprint includes the school, so the platform cannot do it by accident or by a careless query.
- **A transfer needs no cross-school match.** His guardian gives the number at the new school. His Passport moves under `passport_consent`, as today.
- **A duplicate boy across schools is not detected.** That is the price.
- If counsel says a guardian's express consent or an authorisation makes it lawful, a transfer could compare the two schools' numbers at her request. Not designed here.

---

## 7 · Retention, requests, breaches, demo

**Retention and minimising.** ACCOUNT_LIFECYCLE §6.2 already lists `id_number` with the identity on the record: minimised after the school's period, 5 years recommended. A number kept for matching has no work once a boy has left. I recommend the sealed number and its fingerprint are deleted **12 months after his leaving day**, and the six go with the rest of his identity when `player_minimise()` runs (Q6). The log rows stay, as they hold no number.

**An access request (s23).** The answer lists: the kind, the country, the six, who gave it and when, every change and every use. A guardian may type a number and be told whether it is the one on record: three tries a day, each logged. Whether the Act requires the value itself is for counsel. If so, the third opening in §4 is switched on: the office and the information officer both approve, it is shown once to the verified guardian, and it is logged.

**A breach (s22).** INCIDENTS_AND_BREACHES decides; this adds two entries to its kinds.

- *The database is copied, the keys are not.* The numbers are unreadable. It is still a data event: names and dates of birth are plain. Whether sealed numbers need a notice is for counsel.
- *A key is exposed.* Every number is treated as acquired: rotate, re-seal, and the chain decides on the Regulator and families within its clock.

**Logs.** No number, typed or stored, in a server log, an error, a notice or a push. A test sends a number through each door and searches the log for it.

**The demo and tests.** Invented numbers only, made by the seed from invented birth dates (`db/98`'s `sa_id_for()`), sealed under the demo's own key. No real number in a seed, a fixture, a walk, a screenshot or a brief.

**The terms.** `popia-2026-01` already names the ID number among what is kept. It does not say it is used for matching, that a parent may give it, or that passports are held. That is a new version, re-agreed (Q10).

---

## 8 · What changes in the code (for the builder's brief)

- **New:** `services/api/crypto/` (the ring); one migration (the table, its functions, the use log, `carries_born` in `player_born_checked()`); the guardian's door and action-list item.
- **Changed:** the three office doors (write through the new function; Luhn refuses); `family_register_claim()` and `family_register_try()` (a seventh argument, the fingerprint); `read-api.mjs:475` and `childfile.jsx:335` (the line in §4, no "Show"); `packages/policy` (`tables.mjs`, `public.mjs`, the capability's wording).
- **A guardian keeps `player.identity.read`**, which now reveals only the six. That closes the question `roles.mjs:481` held for Kameel.
- **Proofs:** `db/99`'s sections that write `id_number` are rewritten; a new one proves the application cannot select from the table and no function returns `sealed` or `fingerprint`.

---

## 9 · Moving the numbers already on file

I have not counted production; the lead runs step 1.

1. **Count,** as the owner, into the build record: numbers on file; those whose check digit fails; those that disagree with the date of birth (`db/172` §8 counted these once); the same number on two boys at one school.
2. **Add** the table and functions (first migration). Nothing reads them yet.
3. **Seal,** with a one-off script run by the lead with the production keys. For each number: check, seal, fingerprint, write, then open what was written and compare. It can be run twice safely. The counts must equal step 1.
4. **A value that fails:**

   | failure | what happens |
   |---|---|
   | check digit fails | sealed and kept, `failed`, **no fingerprint**, so it matches nothing; on the office's list "Numbers to check with the family" |
   | disagrees with the date of birth | sealed and kept, `disagrees`, no fingerprint; on the re-dating list. Neither the date nor the number moves by itself |
   | two boys, one number | both sealed, `duplicate`, neither fingerprinted, until the office says whose it is |

   Nothing is thrown away. The office resolves each; no child's play is affected.
5. **Switch** the doors and the reads (§8).
6. **Prove** a restore: the backup drill restores the database and a sample opens with the key.
7. **Empty, then drop** (second migration): set the plain column to NULL, logged as `migrated`; rewrite the table so old row versions are gone from disk; drop `player.id_number` and the masked view's column. `db/00` is frozen, so the drop is a new file.
8. **Old backups still hold the plain numbers** until they age out. The build record states that date.
9. **Officials** (`official.id_number`): the same steps, in the next slice.

---

## 10 · Questions for Kameel

| # | the question | recommendation |
|---|---|---|
| **Q1** | **The display rule for a passport or a foreign number.** An SA ID's first six are the birth date, which its readers already know. A passport's first characters are part of the secret. What is shown? | **Nothing of the number:** show "Passport · Zimbabwe · on record". Showing six of a nine-character passport gives away most of it |
| Q2 | Keep the sealed number, or only its fingerprint and the six? Fingerprint-only is the least data, but can never be re-keyed or handed back | **Keep it sealed** |
| Q3 | May a linked guardian give her child's first number, marked "from the parent"? This changes `db/173`'s office-only rule | **Yes; a change stays the office's** |
| Q4 | Where the roster holds a number, must an instant family-list link match it (all seven)? | **Yes.** Blank or wrong goes to the office |
| Q5 | Does a boy with no number still play, with no reason recorded? | **Yes, always** |
| Q6 | When is a leaver's number deleted: 12 months after leaving, or with the rest at 5 years? | **12 months** |
| Q7 | Keep the citizenship digit as a fact (citizen or permanent resident)? | **No.** The country is enough to say where he is from |
| Q8 | Adults: move officials' numbers to sealed storage, and ask no other adult for one? | **Yes to both** |
| Q9 | When does a managed key service wrap the key: now, or before medical and safeguarding data are sealed? | **Before those**, and before a second school goes live |
| Q10 | A new terms version (`popia-2026-02`) naming matching, the parent's door and passports, re-agreed by every guardian? | **Yes**, with the text given to Fable as before |
| Q11 | Matching across schools: off until counsel answers? | **Yes, off** |
| Q12 | An hour of counsel on §11 before the parent's door is built? The sealing can go ahead: it reduces risk on data already held | **Yes** |

---

## 11 · Questions for counsel

1. **Section 10 (necessity and minimality).** Is collecting every child's identity number, to match him to his parents and records within one school, adequate, relevant and not excessive, when name, date of birth and a school-verified family list already do most of that work? Do "none" without consequence, sealing and six digits shown change the answer?
2. **Section 35 (a child's data).** Is a guardian's agreement to the terms in the app sufficient consent of a competent person for the number, or must it be asked separately? For numbers the school gives without the guardian, on what ground does the school rely, and must she be told?
3. **Section 57 (prior authorisation).** (a) Does matching within one school, for the purpose stated at collection, fall outside section 57(1)(a)? (b) Is each school a separate responsible party and SCRBRD its operator, or is SCRBRD a responsible party too, and does that change (a)? (c) Would comparing one child's number across two schools, at his guardian's request during a transfer, need authorisation? (d) Does holding one platform-wide key, capable in principle of linking, matter if the system does not link?
4. **Section 23 (access).** Must the full number be given back on request, or is confirming it and listing its uses enough?
5. **Section 22 (compromise).** If sealed numbers are copied and the keys are not, are there "reasonable grounds to believe" the numbers were acquired? Does the plain date of birth beside them change that?
6. **Section 14 (retention).** Is 12 months after leaving defensible, or does any law require the number for longer?
7. **Passports and foreign documents.** Does holding another country's identifier, or a refugee or asylum document number, raise anything further, including under section 72?
