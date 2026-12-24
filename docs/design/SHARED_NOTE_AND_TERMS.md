# A coach's shared note, and the parents' agreement that describes it

**Status:** decided 24 Dec 2026 (Kameel: "All five as recommended"). Written by Fable. Opus builds db/208 from Part A and corrects the text from Part B.
**Fixed before this was written (Kameel, 24 Dec):** a coach's notes stay the coach's unless he marks one to be seen by the boy and his parents; nothing reads a note's words, only its -3 to 3 adjustment moves a rating; a parent sees what her child sees (db/207); a concern he raises is never shown to a parent; conduct waits for the school's information officer.
**Read:** the lead's draft brief for db/208; `GUARDIAN_TERMS.md` and the constant; db/207, db/105, db/104 (headers, notes, withdrawal); GA-I26a (AH-D3, AH-D6, §3, §6); READERS rows G to I and §7; ACCESS_REQUESTS rows H, H2, I and §3.3; ACCOUNT_LIFECYCLE §6.2. To check sentences: the headers of db/169, db/175, db/187 and db/206, and whether a named function exists.

## Questions for Kameel: all five answered as recommended, 24 Dec 2026

**Added the same day (Kameel):** "coaches notes should be able to be read by any one with a higher authority than the coach at the school." The principal and the director of sport hold that read already (`player.note.read`); the principal gets a place to read them, on the boy's page. No other role gains it.

| # | question | recommendation |
|---|---|---|
| **Q1** | **May the share step check the words being shared?** Two checks already exist: the whole-word scan for boys' names (the public news scan) and db/104's list of health and risk words. Run on the copy being shared, they would refuse a note that names a team-mate or mentions an injury. Your rule says nothing may read a note's words. | **Yes, on the shared copy only.** It answers refuse or allow at that moment, stores nothing, and never touches a rating or an unshared note. It over-blocks (a boy called Will). Without it the coach's tick is the only guard |
| **Q2** | **A boy under 18 has a sign-in, and no parent who can read.** Does he read a shared note alone? | **No. He reads it once a parent can.** Otherwise the app is a way for an adult to write to a child with nobody else reading. From 18 he reads alone |
| **Q3** | **A share taken back.** Does it vanish, or leave a line with no words: "A note shared on 3 Dec was taken back on 5 Dec"? | **Leave the line.** A parent who read it yesterday should not find it silently gone. The line says nothing of what it said or why |
| **Q4** | **Coaching points** (a note tied to match evidence). The draft shares the words without the evidence. | **Not shared at all in db/208.** GA-I27 decided a point never reaches a family, and its words usually quote the evidence. The coach writes a plain note to share |
| **Q5** | **The agreement needs five more corrections** beside your confirmed sentence (Part B: rows 8, 11, 13, 17, 41). Row 11 matters most: "the same agreement covers his account" has not been true since db/169 | **Approve all five**, corrected in place with the date. They add about 25 words |

---

## Part A · The shared note

The draft's base stands: a share is its own row holding the words as shared; off by default; one note, one act; the family never gains `player.note.read`. What it left open:

| case | answer | why |
|---|---|---|
| names or describes another boy | The share step shows the exact words and needs a tick: "This names and describes no other child." With Q1, a team-mate's name refuses it | A parent reading about someone else's son is that boy's data disclosed |
| injury, wellness, conduct, a worry about home | The step says: "Not for sharing: his health or an injury (the physio's record), his conduct (the school's record), or a worry about him or his home. A worry goes to the Safeguarding Officer", with the Raise a concern link. With Q1, db/104's word list refuses | A worry about home, shared, is read by the home |
| two guardians who live apart | Every guardian whose link reads him reads the same share. The coach chooses no parent, and is shown neither names nor a count | A coach is not the judge of a family, and a count would show an ended link |
| a boy with no account | His parents read it; he does when he has a sign-in. The reverse case is Q2 | It is a read, not a delivery |
| 18, still at school | Unchanged: his parents' links stay open and read on (READERS Q1). With no parent link he reads alone | A share is the coach's act, not a consent |
| after leaving | No new share (no coach holds his notes). He and a still-live link keep reading until the purge, as for his scores (db/187) | Same anchor as db/207 |
| moves side | The share stays the family's. The old coach loses the note and the share's mark; the new coach sees both | Current-side anchoring, as notes |
| moves school | Nothing travels | ACCOUNT_LIFECYCLE §3.4 |
| the coach leaves or is disabled | The share stays, signed "a former coach". Nothing is taken back automatically. Once the author no longer holds the note write for the boy's side, any coach who does may take it back | Shares vanishing on the day a coach is suspended would tell families why |
| taken back after it was read | The words go from both at once; the row is kept. The coach picks a reason (wrong words, names another child, not for a family, other), read by staff only. "Names another child" or "not for a family" goes to the information officer as a possible data event | It cannot be unread, so it must be answered for |
| the module is off | Sharing is refused and shares are not shown, as his scores are not. Nothing is deleted; the access pack still lists them | The share lives on his Skills page |
| the notice | In the app: "A coach has shared a note." On a lock screen: only the existing "notice to read" line. No words of the note, not its subject, no name. Sent under `player.development.read` with the boy as subject, so db/207's rule holds it to his side of today. Held with the share under Q2; taken back with it if unread. No notice of a take-back | The terms promise the lock screen |
| who else sees it was shared | Whoever already reads the note (his coaches, the director, the principal) sees "Shared 3 Dec" or "Taken back". Nobody else. Nobody sees whether or when a family read it | No new reader |
| how long | With the note: deleted two years after he leaves, taken-back rows too; at once on erasure at 18 | One retention row, extended by name |

Also settled: an edit to the note changes nothing the family sees; sharing again replaces the old share, both rows kept. Withdrawing the note takes its share back in the same transaction.

**Never.** The adjustment, the evidence, the note's id, or whether it was edited or withdrawn. That other notes exist, or how many. The take-back reason or who took it back. A share to the boy alone or to chosen parents; a share by anyone but the author; shares in bulk or by default. A reply, a reaction or a read receipt. The words in a push, an email, an export, a public page, the captain's view, compare, the analyst's workspace, the other school, the Passport. Any calculation over the shared words, beyond Q1's refusal. A support session or a platform-wide account.

**The table, in words.** `development_note_share`: its id; the note; the boy and school (the row states its tenant); the words, subject and date as shared; who shared and when; taken back when, by whom, and the reason, whole or none. One live share per note. The application holds no write on it: `note_share(note)` and `note_share_take_back(share, reason)` are the only doors (definer, pinned path, `scrbrd_app` only). Staff read it under `player.note.read` with db/104's support and platform cuts. The family reads through one function that returns named columns only, asks `player.development.read` for that boy, and admits only his own or a guardian's live link; for the boy under 18 it also asks that a guardian link reads him.

**Proof (db/99, then a walk for coach, boy and parent).**
1. Unshared: the family's responses for a boy with no notes and one with five are identical, by the read, by direct SELECT, by notice and by log.
2. Shared: he and each parent who reads him get exactly the shared words and exactly the named columns. Refused or empty: a team-mate, his parent, the captain, the team manager, the office, the DSO, the analyst, the other school, a support session, a platform account, a pending, ended or revoked link.
3. Q2: under 18 with no reading parent, nothing and no notice; when one agrees, both appear. At 18, alone.
4. Only the author shares; a colleague, a coaching point and a withdrawn note are refused, in words that do not tell them apart from "no such note".
5. An edit leaves the family's words; a second share replaces; a take-back or `note_withdraw()` removes the words by every read, and the line of Q3 remains.
6. Side move, leaving, transfer, module off and on: as the table above.
7. The notice carries none of the words and no name in the push.
8. Sharing and taking back change no rating, and no function but the two reads names the shared words.
9. Both acts are logged without words; the retention list names the table; the access pack's sentence reads the same in every pack.


**As built (db/208, 24 Dec 2026), where it adds to the above.** `note_share(note, words)` also takes the words the share step showed, and refuses if the note has changed since. The reader is `shared_notes(player)`; the coach is named to the family by his part ("your coach", "a former coach"), as his scores name him. A share that replaces another leaves no "taken back" line. The register of data events is not built (INCIDENTS A1), so "names another child" and "not for a family" send the principal a notice instead. The words offered from a refused name are the coach's own; whose name it is, is never said. A notice already on a lock screen is not recalled by a take-back: it says only that there is a notice to read, and there is then nothing to open.

---

## Part B · The agreement, sentence by sentence

Version `popia-2026-01`, corrected in place on 24 Dec 2026: no real family has agreed to it. "Now" is main; "after" is with db/206, db/207 and db/208 live. Rows are the sentences in order.

| # | sentence (short) | now, and after | verdict | new wording |
|---|---|---|---|---|
| 1 | One child, one school, your own link | consent is per link | true | |
| 2 | School responsible; SCRBRD runs the app | a legal reading, not code | unclear · counsel | |
| 3 | His other parent agrees for herself | per link (db/175) | true | |
| 4 | Name, date of birth, team, role, age group | kept | true | |
| 5 | ID, address, phone … where recorded | kept | true | |
| 6 | Every ball he faces or bowls | kept | true | |
| 7 | Availability answers and the reason | kept | true | |
| 8 | Team sheets … ratings and notes, conduct … who has looked | also kept since db/105: his targets and the training register | unclear (leaves two out) | "…coaches' skill ratings, targets and notes, training attendance, conduct records…" |
| 9 | Scorebook photo kept 30 days | a purge of due pages exists | true | |
| 10 | Why: pick sides, score, safe and well, in touch | as designed | true | |
| 11 | If he has his own sign-in, the same agreement covers it | since db/169 his sign-in needs a separate yes from a parent, or a signed form at the office; db/206 re-reads that yes when his date changes | **false** | "His own sign-in needs your separate yes." |
| 12 | You, his other parent and the boy | now she lacks scores, load, conduct; after 207 she has them | true after 207 | |
| 13 | Coaches and team staff: side details, fitness, load | coaches also read his ratings, targets and notes | unclear (leaves out) | "His coaches: his side's details, his ratings, targets and their notes, whether he is fit and what is wrong, his bowling load." |
| 14 | Office, director, principal: his file | each reads a different part; the office reads no ratings or notes | unclear · counsel | |
| 15 | The physio: his health in full | as designed | true | |
| 16 | Who reads the numbers to ring | as designed | true | |
| 17 | Team-mates and their parents: his name on sheet and scorecard, nothing more | his team-mates also read the side's training register (GA-I26a §3.4); their parents don't (each reads her own son's row, db/207) | **false** | "…his name on the sheet and scorecard, nothing more; his team-mates also see who was at training." |
| 18 | Other school: squad and figures, five days, logged | db/46 | true | |
| 19 | Scouts: only with your yes | built; his own from 18 (row 38) | true | |
| 20 | Neither sees notes; he sees ratings, you do not; conduct the school's own way | true now; **false after 207** (ratings, conduct) **and 208** (notes) | **false** | Kameel's two sentences: "Neither you nor he sees his coaches' notes, unless a coach shares one with you both. Otherwise you see what he sees: his skill scores and targets, his bowling load and his conduct record." |
| 21 | Support staff: a school role, an hour, logged | db/22 | true | |
| 22 | Nothing public until published | as designed | true | |
| 23 | Initial and surname on your separate yes | built; after 206 a yes counts only if its giver could give it by the date on record | true | |
| 24 | From twelve he may say no | db/116 | true | |
| 25 | The never-public list | as designed; a shared note is a note | true | |
| 26 | A no at once, past scorecards too | built | true | |
| 27 | Injuries are never public | as designed | true | |
| 28 | Health monitoring asked separately; check-ins only by a recorded share | the separate yes is built; check-ins and the share are not, so there is nothing to read | unclear (not built) | none now; when built, say whose act the share is |
| 29 | Match overs are outside it | as designed; after 207 she reads his load | true | |
| 30 | The Safeguarding Officer keeps the records | db/57 | true | |
| 31 | Not shown in the app; the Officer decides | a concern he raises is never shown to a parent | true | |
| 32 | Raise a concern from any screen | built | true | |
| 33 | Lock screen never carries his name | built; binds the share notice | true | |
| 34 | Match scores kept for good | as designed | true | |
| 35 | His identity removed after the school's period, by a dated, logged act | the act is not built; nothing falls due for years | unclear (not built) | none; build before the first due date |
| 36 | Lift records one season | built | true | |
| 37 | Link open while he is at school | db/62 | true | |
| 38 | From eighteen his consents are his | built; after 206, eighteen is by the date on record, and where a school needs a confirmed date an unconfirmed one makes nobody 18 | true | |
| 39 | Link ends on the later of 18 and leaving | built; after 206 a leaver's link nobody could date stays open until the office dates it | true | |
| 40 | Family shows his file | fuller after 207 | true | |
| 41 | Ask the office for everything; 30 days; free | by hand today; the answer holds back coaches' unshared notes and safeguarding records | unclear · counsel | "ask the office in writing for a copy of his record" |
| 42 | Correct it | as designed | true | |
| 43 | The office can tell you who looked | by hand | true | |
| 44 | Withdraw: you keep sight; no selection; lifts and health stop | a withdrawn link still reads him (db/175, db/187), shares included | true | |
| 45 | Complain to the Regulator | a right | true | |
| 46 | The Regulator's line | Kameel Q2 | true · counsel | |
| 47 | A breach: the officer emails you | people do this, not code; a shared note that named another child is such an event for his family | unclear · counsel | |
| 48 | The school's information officer | renders "the principal of {school}, through the school office" | true | |
| 49 | SCRBRD's information officer | renders "via the school office": not yet a contact | unclear | none in the text; a real contact before a real family |
| 50 | Google sign-in: the privacy notice | signed 2 Oct | true | |

**Count.** 38 true. 3 false (11, 17, 20). 9 unclear: 3 with new wording (8, 13, 41) and 6 without (2, 14, 28, 35, 47, 49).

**On Kameel's confirmed sentence (row 20).** It is true once db/207 and db/208 are live, read with its colon: the list is what "what he sees" means. Read without it, "you see what he sees" would also promise his check-ins and a concern he raised, which the Health and Safeguarding sections withhold. Counsel should read it beside those two. If counsel wants it tighter: "Otherwise you see what he sees of his skill scores…".

**Conduct.** db/207 gives the read at paste, to every school. The information officer's sign-off is a step before any school's list is loaded. If an officer says no, conduct comes out of both the grant and row 20 before a real family agrees; the text can still be corrected in place then.

**What changes with the text.** `GUARDIAN_TERMS` in `guardianLink.js`; §1 of `GUARDIAN_TERMS.md` and its trace rows 6, 10, 14, 17, 35 and 44, each dated 24 Dec with the reason; the test's hash. ACCESS_REQUESTS rows H and I (parent: in) and H2 (shares in; the fixed sentence gains "except any shared with you, listed below"). READERS H2 and GA-I26a AH-D3 gain a dated line.

**For counsel:** the four already named (2, 41, 47, 46, which the first version numbered 2, 35, 40 and 43), and now 20 with 28 and 31, 11 (whether one agreement may still be said to reach his account) and 14.
