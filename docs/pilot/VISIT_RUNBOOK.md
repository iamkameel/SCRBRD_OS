# The visit: everybody's phone set up, in one afternoon

For Kameel and the school's office. It happens once, before any list of boys or parents is loaded. Some staff will touch their phone before a child's private records open. This page gets each of them ready, turns that on, and practises the two days it goes wrong.

Allow three hours, with nothing else booked. Never do it on a match day: a lost or changed phone signs its owner out of the scoring pad too.

The minutes are estimates for people, one phone at a time. These steps were followed from first to last on a test copy on 24 December 2026, with invented people and pretend phones. There the app's own part took about 20 seconds and 20 presses a person; the rest of the time is finding things and talking. Google sign-in, a real iPhone and a real office computer could not be tried there. Section 1 and section 3 are where that happens.

Every button name in bold is written as the app shows it.

---

## 1. Before the day

### Who must be there

| Who | Where | Why |
|---|---|---|
| Kameel, the owner | At the school, or on the phone all afternoon | He confirms the principal, the medical staff and the first safeguarding officer. Nobody else can. He may not have confirmed their Google sign-in, or given them a sign-in code, in the 30 days before (below) |
| The principal | There | Confirms the office and the director of sport |
| The office | There, at its own computer | Runs the list on the last page |
| The director of sport | There | |
| Two safeguarding officers | There, both | The step can't be turned on for the school with one |
| Medical staff | There, or on the phone | |

Coaches, scorers, parents and pupils are not needed. Nothing changes for them.

### Who gives whom their role

This decides who confirms whom, so do it in this order, some days before. Whoever gives a person a role can't also confirm that person's phone. Kameel is the exception while he is the only owner.

| Role | Given by | Phone confirmed by |
|---|---|---|
| Principal | Kameel | Kameel |
| Office, director of sport, sports administrator | Kameel | The principal |
| First safeguarding officer | The principal | Kameel |
| Second safeguarding officer | The principal | The first safeguarding officer |
| Medical staff | The principal | Kameel |

While a school has no principal on SCRBRD at all, Kameel confirms everybody the principal would. That stops the day it has one.

One person may hold two of these roles, such as a director of sport who is also a safeguarding officer. It is one phone and one call for each role. Her page has a line for each, saying who rings her for it. When the first is confirmed, she taps **Show new digits** for the next. Being a coach or a parent as well changes nothing.

### Getting everybody signed in first

Each person signs in once before the day, with **Continue with Google**. The order matters, because Kameel can't confirm the phone of anybody whose Google sign-in he confirmed, or to whom he gave a sign-in code, in the last 30 days. He may have given them their role.

- The principal, medical staff and the first safeguarding officer, whose phones Kameel confirms: they sign in with Google first, before anybody makes them an account. That makes the account, and nobody has to confirm it. Then they are given their role.
- If one of those already has an account, Google waits for Kameel to say it is them: **School**, **People**, **Google sign-ins waiting for you**, **Confirm it is them**. He must do that at least 30 days before the visit. If he did it later, or gave a sign-in code, his list on the day says why he can't, and nobody else can until the 30 days have passed.
- Everybody else may be confirmed by Kameel at any time, because he doesn't confirm their phones.

The principal and the director of sport confirm a parent only after phoning her on the number the school already holds. Nobody is let in at a match.

Don't rely on sign-in codes for the day. A sign-in lasts 30 minutes, and refreshing or closing the page ends it: the page then shows made-up people under the word DEMO, with **Sign in** at the top. A code works once, so each time would need a new one, only Kameel can give these people one, and giving one stops him confirming that person's phone for 30 days. The principal sees a **Sign-in code** button too, but it is always refused. With Google a person signs in again in a few seconds.

### What each person brings

- Their own phone, charged, with a fingerprint, face or PIN already set to unlock it. An iPhone needs its passwords kept in the Passwords app or iCloud Keychain; an Android phone needs its Google account.
- The Google account they signed in with.
- The card at the end of this page, printed, and a pen.

The principal and the first safeguarding officer also bring a list of phone numbers they already had: the school's own staff list, not a number sent that day.

### What Kameel does first

| # | Step | Minutes |
|---|---|---|
| 1 | Three settings on Render, as `DEPLOYING.md` §3c and §3d say: `SECOND_STEP_RP_ID`, `SECOND_STEP_ORIGINS`, and `OWNER_KEY_SECRET_HASH`. The secret itself goes on paper only. Set on production on 27 Dec 2026: check with step 2. The secret is good once, so he brings the paper | 0 |
| 2 | Open `https://app.scrbrd.co.za/api/health`. It must say `"second_step":"configured"` | 1 |
| 3 | Put the union's safeguarding number in (`DEPLOYING.md`, db/213). No screen does this. It is what an officer sees when she is locked out | 5 |
| 4 | His own phone: sign in, then **Menu** (three lines, top right; on a computer, the cog beside his name), **Settings**, **Your phone**, **Set up this phone**. Have the paper with the secret beside him first. Don't sign out, refresh or close the page | 3 |
| 5 | On the same page, straight away: type the secret from the paper, **Confirm my phone**. Anything on **Platform** that needs his phone also takes him through steps 4 and 5 where he is, and back to the button he pressed | 2 |
| 6 | **Your phone** again: **Show eight codes to print**, then write them down or print them, then **I have them** | 3 |
| 7 | Make a new secret and put its hash on Render. The old one is used up, and without a new one his next lost phone has no way back | 15 |

Do this at least a day before. If step 4 or 5 fails, the visit waits.

---

## 2. On the day: the phones

Work in this order. Nobody can confirm anybody until their own phone is confirmed, so the principal comes first, and the first safeguarding officer comes before the second.

| # | Whose phone | Who rings and confirms | Minutes |
|---|---|---|---|
| 1 | The principal | Kameel | 10 |
| 2 | The office | The principal | 10 |
| 3 | The director of sport | The principal | 10 |
| 4 | Medical staff | Kameel | 10 |
| 5 | The first safeguarding officer | Kameel. He rings the principal, who hands the phone over | 10 |
| 6 | The second safeguarding officer | The first safeguarding officer | 10 |

Two can go at once if Kameel and the principal are both free.

### What the person does

1. Opens `https://app.scrbrd.co.za` on their own phone and signs in with Google.
2. Taps **Menu** (three lines, top right), **Settings**, **Your phone**.
3. Taps **Set up this phone** and uses the same fingerprint, face or PIN that unlocks the phone.
4. Sees six numbers, good for 15 minutes. Stay on that page. If it closes, sign in again and tap **Show new digits**.
5. Waits to be rung, and reads the numbers out only to a voice they know.
6. Taps **Has it been confirmed?** The heading becomes **Your phone is set up and confirmed**.
7. Taps **Show eight codes to print**, and writes the eight on their card. They are shown once. Then **I have them**.

The screen says who will ring, for each role. It looks for itself every few seconds while the numbers are up, and takes them down once they are used.

Take the call on another phone if there is one, such as a school landline. On the same phone, put the call on speaker and go straight back to the page.

### What the person confirming does

1. Opens **Settings**, **Your phone**, and scrolls to **Phones to confirm**. **Look again** brings in a new one.
2. Checks the name, the role, who gave it, and when the phone was set up. A stranger, or a phone set up at an odd hour, is **Refuse**.
3. Rings a number they already had. In the same building, still ring.
4. Types the six numbers and presses **Confirm**. The first time, and every 15 minutes, it asks for their own phone: **Touch your phone**, then **Confirm** again.

Five wrong tries end the number. The person taps **Show new digits**.

### Where it sticks

| What you see | Why | Do this |
|---|---|---|
| "Nobody can confirm it today", on the person's own screen | Everybody who could is ruled out: they gave the role, a sign-in code or the Google confirmation | Kameel looks at his list, which says why. Usually it waits for the 30 days |
| Kameel's list says he gave them a sign-in code, or confirmed their Google sign-in, and has no box to type in | It was in the last 30 days | Come back to that person when 30 days have passed. The school can't be turned on without its principal and two officers |
| "They have no numbers to read out now", on the row | The number ran out, or was used for their other role | They tap **Show new digits** |
| "Nobody is waiting for you to confirm a phone." | The phone isn't set up yet, or it is somebody else's to confirm | **Look again**, then the table above |
| "You stopped before it finished" | The fingerprint window was closed | Tap **Set up this phone** again |
| "This device has no fingerprint, face or PIN set" | The phone has no lock | Set one in the phone's settings, then try again |
| "That number has ended. Ask for a new one." | 15 minutes, or five wrong tries | **Show new digits** |
| DEMO across the top, and names nobody knows | The page was refreshed | **Sign in**. The phone is still set up |
| A sign-in page, "The server said session_revoked", or lists that won't load | They were signed out: a phone of theirs was switched off, or 30 minutes passed. Their phone stays set up unless it was the one switched off | **Sign in**. If the page has no such button, refresh it first |

---

## 3. The office's computer and an iPhone

Do this before anything is turned on. Until then a failure costs nothing.

| # | Step | Good is | Minutes |
|---|---|---|---|
| 1 | The office signs in on its own computer, in Chrome or Edge, and opens **Settings** (the cog beside her name), **Your phone** | It says **Your phone is set up and confirmed** | 3 |
| 2 | Presses **Show eight codes to print** | The computer asks for a passkey and offers a phone | 1 |
| 3 | Chooses the phone, and scans the square with it. Bluetooth must be on for both | Eight codes appear, and **Print** works | 5 |
| 4 | Somebody with an iPhone does the same steps on it: touch, codes | Eight codes appear | 5 |

These eight take the place of the ones written down earlier. Cross those out.

If the computer fails: try the other browser, then Bluetooth. If the school's computer blocks it, the office can use its own fingerprint, face or PIN instead: **It is lost**, a printed code, **Switch it off**, sign in again, and set up on the computer. Then the computer is her "phone", and the principal confirms it again. If that fails too, she does this work on her phone.

If the iPhone fails: check that it is up to date and that its passwords are kept in the Passwords app or iCloud Keychain. Then use Safari, not a link opened inside another app.

Stop here if anybody has no way that works. Leave it off, and come back another day. Nothing is lost: everything done so far stays done.

---

## 4. Turning it on

Only Kameel can. **There is no off button.**

| # | Step | Good is | Minutes |
|---|---|---|---|
| 1 | **Platform**, then the part called **The touch before children's private records**. Press **See who is ready** | It names SCRBRD's own staff who have no confirmed phone. Nothing is turned on | 2 |
| 2 | Type `SCRBRD platform`, press **Turn it on** | "It is on for the platform." | 1 |
| 3 | Choose the school, press **See who is ready** | "Everybody there has a confirmed phone." | 1 |
| 4 | If it names anybody, stop. Finish their phone, or be sure they can wait. They are locked out until it is confirmed | No surprises on the list | |
| 5 | Type the school's name as shown, press **Turn it on** | "It is on for" the school | 1 |
| 6 | The office and the principal wait until 15 minutes have passed, or press **Lock now**, in the **Menu** (on a computer, under their name). Each opens **School**, **Access** | "Locked. Touch your phone to open this." They touch, and it opens | 5 |

It refuses a school whose principal or two safeguarding officers aren't confirmed.

With no boys loaded, most screens have nothing private on them yet, so they show no lock. That is not a fault.

---

## 5. Two drills

### Drill 1: a lost phone (15 minutes)

The office plays this. Kameel times it.

| # | Who | Step |
|---|---|---|
| 1 | The office | **Settings**, **Your phone**, **It is lost**. Types one of her printed codes, presses **Switch it off** |
| 2 | The office | Reads **Your phone is switched off**. Presses **Sign in again**, and uses Google |
| 3 | The office | Sets up a phone again, as in section 2. Today it is the same phone |
| 4 | The principal | Rings, and confirms it |
| 5 | The office | **Show eight codes to print**. The old eight have ended. Cross them out |

Then say aloud what happens with no codes: she rings the principal. The principal rings her back on a number already held, opens **Settings**, **Your phone**, **Somebody rang to say a phone is lost**, chooses her, and presses **Switch this phone off**.

Good is: the lost phone switched off within 2 minutes, and she is working again within 10. Nobody asked for a password or a code by message.

### Drill 2: a safeguarding officer locked out while a concern waits (20 minutes)

| # | Who | Step |
|---|---|---|
| 1 | The office | **Raise a concern**. About: **I'm not sure**. In the words: "This is a drill. Nobody is hurt." Name nobody, and answer the other questions with anything. **Send to the DSO** |
| 2 | First officer | Puts her phone away. Opens **Raise a concern** (in the **Menu** on a phone), which is **Safeguarding**. She sees that it is locked, that safeguarding notices may be waiting (it says that always, and never how many), and the union's number |
| 3 | First officer | **Use a printed code**. The concern opens. She can read it. Notes, sharing and closing want the phone, and the page says so |
| 4 | Second officer | Meanwhile opens the same concern on her own phone. This is why there are two |
| 5 | Second officer | Now the first has no codes either. **Settings**, **Your phone**, **Somebody rang to say a phone is lost**, and switches the first one's phone off |
| 6 | First officer | She was signed out when her phone was switched off. If her page only shows an empty inbox, she refreshes it. She presses **Sign in**, sets up a phone, is rung by the second officer (Kameel can't do this one), and prints new codes |
| 7 | Either officer | Opens the drill concern. Outcome: **No further action**. Position of trust: **No**. Then **Close the concern** |

The drill stays on the safeguarding record, closed. It can't be deleted, which is why nobody is named in it.

Good is: one officer has read the concern within 5 minutes of it being sent, and both can open it at the end.

---

## 6. If it goes wrong

| Who is locked out | Who lets them back in |
|---|---|
| Anybody, phone at home | Themselves: **My phone is at home**, and a printed code. It opens records for 15 minutes. It can't give anybody a role, a sign-in code or a parent's link, work or close a safeguarding concern, or change whether a child may appear in public |
| Office, director of sport | The principal. Kameel, if the principal gave the role, or while the school has no principal at all |
| Medical staff, the principal | Kameel |
| One safeguarding officer | The other |
| Both safeguarding officers | The union's safeguarding officer, if the union's own phone is confirmed. If it isn't, Kameel confirms the union's officer first, on a call, when no other officer there can. The union's office is told. Then that officer confirms one of the school's. Kameel can't do the school's himself. Never let both change phones in one week |
| Kameel | His own secret from paper |

Meanwhile, by hand. Emergency contacts, who is out, recording an injury and raising a concern never ask for a phone. If a child is in danger, ring; don't wait for the app.

The one thing only SCRBRD can do is turn it off again. Kameel does it directly on the database (`DEPLOYING.md`, db/212, "To turn it off"). It takes him a few minutes. Phones and codes stay set up. Ask for it if more than one person is locked out and the reason isn't plain.

A person can't use Google that day. Only Kameel can give a sign-in code: **School**, **People**, find the person, **Sign-in code**. If it is refused, the box says **No sign-in code issued**: press **Done**, then **Touch your phone**, then **Sign-in code** again. He reads the code out on a call. It works once. It also stops him confirming that person's phone for 30 days, so don't use it for somebody whose phone he still has to confirm.

---

## 7. The card

One page each. Fold it, and keep it on you.

> SCRBRD: touching your phone
>
> 1. Some staff now touch their phone before opening a child's private records.
> 2. It is for the principal, the office, the directors and administrators of sport, medical staff and the safeguarding officers.
> 3. Coaches, parents and pupils see no change.
> 4. You use the same fingerprint, face or PIN that unlocks your phone. SCRBRD never sees it.
> 5. It lasts 15 minutes, then asks again.
> 6. Emergency contacts, who is out, recording an injury and raising a concern never ask.
> 7. When you set up, someone confirms your phone on a call, by asking for six numbers on your screen.
> 8. Print your eight spare codes and keep them yourself, not in the office safe.
> 9. If your phone is lost, use a code and tell the person who confirms you the same day.
> 10. Your school needs two safeguarding officers before this starts.
>
> The person who confirms me: ______________________ Their number: ______________________
>
> My eight codes (cross each out when used):
>
> 1 ______________ 2 ______________ 3 ______________ 4 ______________
>
> 5 ______________ 6 ______________ 7 ______________ 8 ______________

## 8. The sign-off list

The office files this. Write names on the paper only, never in this file. No code and no six numbers go on it.

| Role | Name | Phone confirmed, by whom | Has eight codes | Has the card | Signature |
|---|---|---|---|---|---|
| Principal | | | | | |
| Office | | | | | |
| Director of sport | | | | | |
| Safeguarding officer 1 | | | | | |
| Safeguarding officer 2 | | | | | |
| Medical staff | | | | | |

- [ ] The office's computer opened a locked page
- [ ] An iPhone opened a locked page
- [ ] **See who is ready** named nobody at the school
- [ ] It is on for the platform, and for the school. Time: ________
- [ ] Drill 1 done in ______ minutes
- [ ] Drill 2 done in ______ minutes, and its concern closed
- [ ] Kameel has made his new secret and set its hash

Signed, the principal: ______________________ Date: ______________
