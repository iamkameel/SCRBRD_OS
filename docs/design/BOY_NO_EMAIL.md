# A boy with no email, and a boy signed up from home

Design only, for Kameel. Fable, 31 Dec 2026. Nothing here is built. Opus builds from it. The five questions in section 6 are answered.
Read: SIGN_UP_DAY.md, SCRBRD-140 (sections 0, 3, 5, 6, 7, 10), db/252, db/169, signin-api.mjs and stay.mjs. Not read, so assumed: db/220 (the kept phone's key), db/215 (a listed parent's first sign-in), db/260 (the birth-date check), `family_register_*` bodies. Each assumption is marked (A1 to A5) and listed at the end.

## 0 · In plain words

**One idea covers both: the parent's own phone is the door.**

- A linked parent opens **Family**, taps **Give him his own sign-in**, and her phone shows a code. Her son points his phone's camera at it. His phone shows two words, as on sign-up day. She types them, chooses his PIN, and taps yes. That is her yes, to that phone.
- The rule from sign-up day does not change: **his page opens when the school and his parent have both said yes to the same phone.** From home, the school's yes comes when his coach or the office next sees his phone at school, and types the same two words. One rule for every boy, with or without an email.
- **A boy with no email signs in with his phone and his PIN.** His phone holds a key that only that phone has (the one SCRBRD already uses to keep a phone signed in). The PIN works only on a phone his parent or the school has added. He never types a name, a number or a school. So there is nothing to guess from outside: a stranger with no added phone gets no go at a PIN at all.
- **A mother at home** taps the link in the parents' group, signs in with Google, types his name and date of birth, and agrees the terms. The school knows her because her address is already beside him on the school's own family list, or because she holds the letter the school sent home with him. A second person at the school taps yes. Nobody phones anybody.
- No SMS, no paid service. No new way to look a child up.

**New:** one table, six functions, three routes, columns on two tables. Everything else is db/169 and db/252 as they stand.

## 1 · The model

### 1.1 What a no-email sign-in is

An ordinary account (`app_user`) whose way to sign in is "this phone, and his PIN" where another boy's is "this Google account". Because it is an ordinary account, everything db/252 does for a boy's account applies to it unchanged: the request, the two words, the yeses, the rival rule, "Not him", who is told.

| | Google boy | No-email boy |
|---|---|---|
| Proves who he is | Google's signed statement | his phone's key (db/220) and his PIN |
| Account before any yes | no school, sees nothing (SCRBRD-140 §4) | the same |
| Request, two words, yeses | db/252 | db/252, the same rows |
| What he reads when open | his page | the same page. Nothing is held back from him |
| Gate on what he reads | `pupil_signin_open()` | the same, untouched |

### 1.2 What he types, and how he is told apart

He types **four digits**. Nothing else, ever. The server tells him apart by the key on the phone, which maps to one account, which answers as one boy. A name is never a sign-in name, so two boys called S Dlamini cannot collide, and a team-mate cannot type somebody else in.

On a phone two boys share, the screen first asks "Who are you?" with the first names of the accounts added **to that phone** (the phone knows them; the server gives no list). Then the PIN.

### 1.3 What the server holds

- `app_user`: as today. `email` is NOT NULL and unique, so it takes a placeholder that can never receive mail, `phone+<account id>@invalid` (the erased account's pattern, SCRBRD-140 §3.8). Screens show "No email" for it, never the placeholder. (A1)
- The phone's key: db/220's row, with two new columns: `pin_at` (when this phone last proved the PIN) and `added_by`.
- **One new table, `pupil_pin`**: `user_id` (key), `pin_mac`, `set_by`, `set_how` (`parent`, `office_reset`, `self`), `set_at`, `wrong` (count), `locked_at`. RLS on, no policy at all, `login_code`'s shape: read and written only by the functions in 1.9.
- The request: `pupil_claim`, as today, with one new column `pair` (unique; which parent's code it came from) and `known_how` allowed one more value, `parent`.

Never held: the PIN itself, a photo, an identity number as a sign-in secret (its first six digits are his birthday and are shown, so it proves nothing).

### 1.4 How the PIN is stored and guessed against

- **Stored** as an HMAC-SHA256 of account id and PIN under the server's secret (the way stay.mjs hashes a challenge). A PIN without the phone's key opens nothing.
- **A go at the PIN is only taken from an added phone**, with a fresh signed challenge (the stay exchange). No key, no go, no count. So:
  - *A school of 1,200:* there is no door to try. Nobody can list boys, try PINs across boys, or lock a boy out from another phone.
  - *Somebody with his phone:* needs his phone in his hand as well as the PIN. Five wrong goes lock it: 1 chance in 2,000 before the lock. Three wrong goes tell his parents ("Three wrong PINs on Sipho's phone today").
  - *His own brother, on the family phone:* the same five goes, counted for the account and never given back by time, only by a right PIN. The boy's page shows "Last opened: today 14:10, on this phone", and a parent gives a new PIN in four taps.
- **Refused PINs:** four the same, a run (1234, 4321), his birth year, his day and month of birth.
- **How often it is asked:** every time on a phone that holds two boys' keys or that a parent marked shared; otherwise when that phone last proved it more than 12 hours ago. It is the server that asks (the renew answers `pin_needed`), so it is not a lock screen that can be stepped round.
- The count and the compare happen in one statement under the row's lock, so two guesses sent at once count as two.

### 1.5 Lost, shared, new

| What happened | Who acts | What it does | Who is told |
|---|---|---|---|
| Lost PIN, or locked | a parent: **New PIN** (4 taps and the PIN twice). Needs no words: the PIN is useless without his phone | old PIN gone, count to zero | his other parents |
| Lost PIN, no parent can | the office, with him there: **Let him choose a new PIN**, ticking "He is here with me". For ten minutes his own added phone asks him to choose one. The office never sees it | the same | every parent, with who at the office and when; "Not him" stands for 30 days |
| Lost phone | a parent or the office: **Remove this phone** | that key ends at the next request; the page goes from that phone | his other parents, the office |
| New phone | a parent: **Add a phone** (code, two words, yes). At most two phones. No new school's yes: the school said yes to this boy and these parents | the new phone works with the same PIN | his other parents, the office's list, and the boy on his old phone: "A phone was added by Dad, Android phone, 19:02" |
| Shared family phone | each boy is added to it separately | the "Who are you?" screen, then the PIN every time | as for any added phone |
| No phone at all | nothing to do | he looks on his parent's phone, as decided | — |
| Phone unused 60 days | nobody | the key ends by itself; a parent adds the phone again (A2) | — |

### 1.6 Later

- **He gets an email.** From his own page, with the PIN just proved: **Add a Google sign-in** (SCRBRD-140 §3.4). For a boy under 18 it opens nothing until a parent says yes to **the whole address** on one card, with who added it: db/252's `pupil_added` card, reused. Then the placeholder email is replaced, and he keeps or drops the PIN.
- **He turns 18.** The gate already opens for him by the roster's date (`pupil_signin_in_force`). At his next open he is asked to choose a PIN only he knows. His parents can no longer set it; the office can still reset it. He is nudged to add an email.
- **He leaves.** As db/169 answer C: the school's yes lapses, the gate closes at the next statement, his phones show the closed page. The account and PIN stay his. At a new SCRBRD school, that school's yes and his parent's open the same account. A phone account with no school, no open page and no live key is erased when the retention rule says so (counsel's TODO in db/169 §1 covers it).
- **Under 13.** Google's floor does not apply to a PIN. The school's own minimum age (STEP4 §9 Q2) does.

### 1.7 How a phone account is born

Two ways, and both end in the same request with two words:

1. **From a parent's code** (home, or anywhere). Her signed-in phone shows a code good for ten minutes, signed by the server, naming the boy and her. His phone opens it, makes its key, and the server makes the account and the request, **already matched to the boy by her link**. He types no name and no date of birth, so this path cannot be used to find out whether a child exists.
2. **From the poster, on its day.** Under "Sign in with Google" the poster page has **No email address?** He types his name and date of birth exactly as a Google boy does (`pupil_claim_send`, the birth-date check). The office confirms first, his coach may too. That evening his parent's card asks for the two words **and his PIN** in one go.

An unanswered phone account is removed with its request after 30 days, as requests are today. The poster's own limit, and four sends a day for an address, bound how many can be made.

### 1.8 Reused, unchanged

- db/169: `pupil_signin_open()` and everything behind it, `pupil_signin_consent`, the office's form on file, `pupil_signin_after_yes()`, the 18 rule, the leaving rule.
- db/252: `pupil_claim` and its request, `pupil_words()`, `my_pupil_words()`, `pupil_claim_family_yes()`, `pupil_claim_recognise()`, `pupil_claim_coach_confirm()`, `pupil_claim_go` and the three goes, the rival rule, `pupil_page_opened_told()`, `pupil_claim_family_not_him()` and its 30 and 90 days, `pupil_added` and its whole-address card, `pupil_second_said` and `pages_second()` for a boy with no parent on SCRBRD, the daily asks.
- db/220 and stay.mjs: the phone's key, the challenge and the renew.

### 1.9 New, in full

| | What | Notes |
|---|---|---|
| table | `pupil_pin` | 1.3 |
| function | `phone_account_start(device, key, phone name)` | makes the no-school account and its first session through `auth_session_open_by`; called with nobody signed in, like the Google exchange |
| function | `pupil_claim_from_parent(pair)` | his phone's call. Checks the code's signature, its ten minutes, that it is unused, and that she still holds a live, verified, agreed link. Makes the request, matched, `known_how = 'parent'` |
| function | `pupil_pin_set(player, pin_mac)` | a parent with that link, or called inside her yes. Refuses a weak PIN |
| function | `pupil_pin_try(key, pin_mac)` | counts, locks at five, stamps `pin_at`, tells parents at three |
| function | `pupil_pin_choose(old or none, new)` | him: after the office opened a reset, at 18, or to change his own |
| function | `pupil_pin_reset_open(player, here)` | the office; ten minutes; kept with who said he was there |
| changed | `stay_renew` | for an account with a `pupil_pin` row: answers `pin_needed` when the PIN is due; `pin_locked`; `pin_not_set` |
| changed | `pupil_claims_for_coach`, `pupil_claim_coach_confirm` | a request a parent started counts as his side's, for the coach of a side he is on now. Never his own child, three goes, as today |
| changed | `pupil_signin_after_yes` | a phone account does not open with no PIN set |
| routes | `POST /api/auth/phone/start`, `POST /api/auth/phone/pin`, and the PIN carried on `stay/renew` | limited per address and per key, like stay.mjs |

Removing a phone and listing a boy's phones use db/220's own functions with a parent's or the office's standing checked (A2).

## 2 · From home

### 2.1 The mother's steps

Her boy has no email and has a phone. She missed the hall day and is not on SCRBRD.

**First sitting, about three minutes, on her own.**
1. Tap the link in the side's parents' group.
2. Tap **Sign in with Google**, choose her account.
3. Type his name and date of birth. If the school sent a letter home, scan it or type its code. Tap **Ask the school**.
4. Read the terms. Tap **I agree**.

She now reads: "The school has been asked. A second person there says yes, usually by the end of the next school day. There is nothing for you to do. We will tell you here." Whatever she typed, the answer is the same sentence, so the form tells nobody whether a child exists.

**The school's part.** A second person taps yes (2.2). She is told between 06:00 and 21:00.

**Second sitting, about two minutes, with him beside her.**
5. Tap the notice. On **Family**, tap **Give Sipho his own sign-in**.
6. "Does he have an email address of his own?" Tap **No email**. Her phone shows a code.
7. He points his camera at it and taps **Start** on his phone. His phone shows two words.
8. She types the two words (a letter or two brings each up) and chooses his PIN, twice.
9. Tap **Yes, this is his phone**.

She reads: "Your yes is in. The school has to see his phone too: his coach or the office, at school. He shows them the two words." His phone reads the same, with the words. Until then he looks on her phone.

**At school.** His coach, at the next practice, or the office: **Boys to confirm**, his two words, **Yes, it is him**. He types his PIN. His page opens, and every linked parent is told.

Nine steps of hers, about 14 taps, two things typed (his name and date; his words and PIN). A boy with a Google account: step 6 is **Yes, Google**, he signs in on his phone, and step 8 has no PIN.

**Why two sittings.** A yes counts only from somebody the school has already let in, so she is let in first.

**A parent already on SCRBRD** does only steps 5 to 9.

### 2.2 The two people, with nobody in the hall

*For the mother herself* ("two people for every parent let in"):

| She comes with | First person | Second person |
|---|---|---|
| Her Google address, already beside him on the school's family list | whoever put that line on the list, on an earlier day | office, principal or director of sport: one tap on Today. Never who listed her, never his family (db/215's rule) (A3) |
| The letter home (2.3), and his date of birth | whoever printed his letter and sent it home with him | the same one tap |
| Neither | an office person who finds her in the school's own records and adds her line | a second person, on a later day. Or she comes in. Nobody is asked to phone |

The second person's card reads, for example: "N Dlamini, n.dlamini@gmail.com, asks to be let in as a parent of S Dlamini (U15A). On your family list beside him since 12 January, put there by Mrs Whitfield. She gave his date of birth correctly. **Let her in** / **No**." It says plainly when something is missing: "Not on your family list. She has the letter printed on 3 February." A staff member or volunteer still waits for the safeguarding officer or principal, as decided.

*For his page:* his mother (words, from his phone, in her hand) and somebody at school who sees him hold it (coach or office, the same words).

### 2.3 How the school knows she is his mother, without phoning

Three things together, none of which she can make up on a sofa:
1. **Google says the address is hers**, and the school's own list already has that address beside him. The list is the school's knowledge, written before she asked.
2. **She gives his date of birth** correctly (db/260). One go; a miss reads the same as a hit. (A4)
3. **Or she holds the letter.** Many family lists hold a cell number and no email. So: the office taps **Print letters home** for a side, one page a boy, each with its own code and the words "Give this to your parent or guardian". The coach hands them out. A letter works once, for 14 days, and only with his date of birth. It is a `team_invite` row with purpose `home` and the boy on it, so its limit, pause and withdrawal are the side's link's. No new table.

A letter counts for less than the list. That is why the second person's card says which of the two she came with, and why his other parents are told when she is let in.

### 2.4 What waits, and how long

| Waiting for | She sees | How long |
|---|---|---|
| The second person | "The school has been asked…" on Home and Family | asked on their Today at once and each morning at 06:00; after three school days the principal is asked too. Removed after 30 days; she may ask again |
| Her son's phone to be seen | "Your yes is in. The school has to see his phone…" | his next practice or school day |
| His PIN, where the school said yes first (poster day) | her card, on Home and Family, reminded daily | until she answers; 30 days |

In the holidays both waits last until school is back. The screens say "at school", and promise no date.

## 3 · The screens, in words

Each screen has one question and one button.

### His

| Screen | Its one question | Button | When refused |
|---|---|---|---|
| H1 After the camera | "Set up SCRBRD on this phone for Sipho?" (from a parent's code it names him; from the poster it asks his name and date of birth) | **Start** | "That code has ended. Ask your parent to show it again." / "This poster works on Thursday 4 February." |
| H2 His two words | "Show these two words to your mum or dad. Don't send them to anybody." | none | — |
| H3 Waiting | "Your parent has said yes. Show these two words to your coach or the office at school." (or the other way round) | none | "Your school answers this one first. Go to the office." |
| H4 PIN | "Your PIN?" | four boxes, no button | "Not right. 4 goes left." / "Too many wrong goes. Ask your parent for a new PIN, or go to the office." / "Your parent hasn't chosen your PIN yet." / "This phone was removed. Ask your parent to add it again." |
| H5 Shared phone | "Who are you?" | his first name | — |
| H6 New PIN | "Choose a PIN only you know." | **Save** | "Choose one that is harder to guess." |

Taps: first time, camera and **Start** (2). Every day after: four digits. On a shared phone: his name, then four digits.

### Hers

| Screen | Its one question | Button | When refused |
|---|---|---|---|
| J1 From the link | "Which child are you here for?" his name, date of birth, letter code if she has one | **Ask the school** | always "The school has been asked." After three askings in a day: "Try again tomorrow." |
| J2 Terms | "Do you agree to these terms for him?" | **I agree** | — |
| J3 Waiting | nothing asked; says who is asked and that she will be told | none | "The school said no. Go to the office with your ID." |
| P1 His sign-in | "Does Sipho have an email address of his own?" | **Yes, Google** / **No email** | "He already has a sign-in." / "The school answers this one first." |
| P2 The code | "Point his camera at this." Ten minutes, counted down | none | "Ended. **Show a new one**." |
| P3 Her yes | "What two words does his phone show?" and "Choose his PIN", twice. Under the words: "Read them off his phone yourself. Never take them by message." | **Yes, this is his phone** | "Those aren't the words on his phone. 2 goes left." / after three: "The office answers now." / "Choose a PIN that is harder to guess: not his birthday, not 1234." |
| P4 After | says the school must see his phone, and who can | none | — |
| P5 His sign-in, later | a list: his phones (name, added by, last opened), **New PIN**, **Add a phone**, **Remove this phone**, **Stop his sign-in**, **Not him** | each its own | "He has two phones. Remove one first." |

Taps for a parent already on SCRBRD: Family, **Give him his own sign-in**, **No email**, two words (about 4), PIN twice (8 digits), **Yes** (about 8 taps and the digits). New PIN: Family, his sign-in, **New PIN**, digits, **Save**.

### The office's

| Screen | Its one question | Button | When refused |
|---|---|---|---|
| O1 Today: a parent to let in | "Let her in as a parent of S Dlamini?" with what ties her to him | **Let her in** / **No** | "You put her on the list. Somebody else answers." / "She is in his family's school staff: the safeguarding officer answers." |
| O2 Pupil claims (today's list) | unchanged. A no-email boy's line reads "Phone and PIN, no email" | **Recognise him** | as today |
| O3 A boy's sign-in | "Is he here with you, with his phone?" | tick, then **Let him choose a new PIN** | "No phone has been added for him. His parent adds one, or use the poster." / "Tick that he is here." |
| O4 His phones | "Remove this phone?" | **Remove** | — |
| O5 Invite parents | "Print letters home for U15A?" | **Print** | "Two boys on this side have no date of birth. Add it first." |

The coach has no new screen: **Boys to confirm** now also lists a boy on his side whose parent started it. Two words, **Yes, it is him**: about five taps.

Office minutes for a side of 15: print letters (1 minute), let parents in (one tap each), confirm phones the coach did not (about 30 seconds each).

## 4 · How could this go wrong?

Listed before anything is built, as for every change that touches a child's data, and kept outside the repository.

## 5 · Build order

| Slice | What it lets happen | A test must show |
|---|---|---|
| **1 · A parent already on SCRBRD brings in a boy with no email.** The phone account, the parent's code, her yes with words and PIN, the school's yes through today's Pupil claims list, the PIN at the renew, five goes, New PIN, Remove this phone, the tellings | a real boy in, safely, before match 1 | With no added phone there is no request that takes a PIN go or changes a count. Five wrong goes lock and no sixth is compared; two sent at once count two. A right PIN on a removed phone is refused. Her yes with the wrong words opens nothing; her yes alone opens nothing; the school's yes alone opens nothing; both to the same phone open it. A code ten minutes old, used twice, or from a parent whose link has since ended or paused: refused. The PIN is in no log line, no audit row and no error. An account with no PIN never opens. Every agreed parent is told on opening, and "Not him" shuts it at once. A second sign-in for a boy who has one is refused. db/99 gets a section for each |
| **2 · Poster day and the office.** "No email address?" on the poster; the parent's card asks words and PIN together; the coach confirms a parent-started boy; the office's "Let him choose a new PIN"; the boy with no parent on SCRBRD (form, second person, his own PIN at the office) | a whole side in ten minutes, email or not | The coach is refused for his own child and for a boy not on his side now. The office reset does nothing without the tick, never shows a PIN, ends after ten minutes, and tells every parent who did it. A no-parent boy stays shut until the second person. The poster off its day makes no account |
| **3 · The mother from home.** The link, name and date, the list or the letter, the second person's card, the waiting screens, the letters | B, whole | Every asking reads the same whether or not the child, the date, the list line or the letter is right. The person who listed her, and his family, cannot be the second person. A letter works once, with the right date only, and not after 14 days or withdrawal. Until she is let in she reads nothing of him and can start nothing for him. His other parents are told when she is |
| **4 · The rest.** The shared phone's "Who are you?", a second phone, his own change of PIN, adding Google later with the whole-address card, the new PIN at 18, the 60-day key | nobody second-class | Two boys on one phone never read each other's page without the other's PIN. An added Google account opens nothing for a boy under 18 before a parent's yes to that address. At 18 the parent's New PIN is refused |

Slice 1 is one migration (Opus, reviewed before it ships, as db/252 was), two routes and two screens. Slices 1 to 3 are wanted before the first match.

## 6 · Questions for Kameel

**Decided (Kameel, 31 Dec 2026):** "Yes to all five". Each stands as recommended below.

Each can be answered "yes".

1. **From home, his page still waits for somebody at school to see his phone** (his coach at practice, or the office). *Recommend yes.* It keeps one rule for every boy, already in place for sign-up day. It costs a boy one school day, and he reads on his parent's phone meanwhile.
2. **A four-digit PIN; five wrong goes lock it until a parent or the office gives a new one; asked every time on a shared phone and twice a day on his own.** *Recommend yes.* Four digits is what a 13-year-old remembers; the lock and the phone do the protecting, not the length.
3. **A printed letter home, one per boy with its own code, for families whose email the school does not hold.** *Recommend yes.* It costs paper, no SMS, and it is the only proof that reaches a family the list does not know. The second person is told which one she used.
4. **A parent may add a second or a replacement phone on her own yes, with his other parents, the office and the boy told; two phones at most.** *Recommend yes.* Boys break phones; sending each one back through the office would cost it hours. The other choice is the school seeing every new phone.
5. **The one decision I would change: "the parent sets his PIN" means she always knows it.** I have built to it. *Recommend* also letting him change it himself, with his parents told that it changed (never what to), and making him choose his own at 18. She can still give a new one at any time. Yes?

## Assumptions to check before building

- **A1** `app_user.email` is NOT NULL and unique (SCRBRD-140 §3.5), and `pupil_claim.user_id` must name an account; hence the placeholder address and an account made before the request.
- **A2** db/220 lets a key be ended by somebody other than its holder, has (or can take) a lifetime that depends on use, and can carry two more columns. I read stay.mjs only.
- **A3** db/215's second person for a listed parent is live in the form SCRBRD-140's dated note gives, and `family_list_links` is still off. The list path stays off until its own checks are done.
- **A4** db/260's birth-date check can be asked for a parent's asking as well as a boy's, with one answer for hit and miss.
- **A5** A linked parent's standing is `pupil_signin_my_link()`: live, verified, terms agreed, and not paused by the safeguarding officer.
