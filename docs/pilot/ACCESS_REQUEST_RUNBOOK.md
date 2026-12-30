# When a family asks for everything the school holds about their child

**For the school's information officer and the office.** Paper steps for the pilot, before the app has a request button (slice 0 of `docs/design/ACCESS_REQUESTS.md`). POPIA and PAIA section numbers are the design's reading: **to confirm with counsel**.

The school answers, not SCRBRD, which runs the app for it. Write no child's name in the request entry, in a file name or in a message. Use the entry's short code.

**The order:** receive (§1), check standing (§2), assemble a draft (§6), DSO's check (§3), decide (§4), hand over (§8), write up (§9).

---

## 1. A request comes in

Write the date of receipt on the request. The clock starts when you know who is asking and which child, and have seen proof of standing (§2).

- Anything that reaches SCRBRD instead comes to you within **5 working days**, and the asker is told: "Your request is about records held by the school. We have passed it to the school's information officer on [date]; the school will answer you."
- A request about the **sign-in account** (the name and email the person signs in with, and sign-in times) is SCRBRD's, not the school's. Pass it to Kameel.

## 2. Who may ask, and how you check

Check standing and identity **before anyone opens the child's record**.

| the asker | what you do |
|---|---|
| a parent or guardian whose link in the app is live and verified | ask for photo ID; confirm the link in the app: **Team → Players → his name → Edit profile → Family links** says Verified |
| a parent whose link is pending, refused, ended or removed | ID, and the child's birth certificate or a court order. You decide. Do not say why a link is not live |
| the pupil himself, **eighteen or over** | photo ID; he may have his whole pack, including who has read his record |
| the pupil **under eighteen** | he does not ask alone; a guardian asks. What **Me** shows him is his already |
| a former pupil | photo ID; the office reads his record as the school still holds it |
| a lawyer, grandparent, new partner or anyone acting "for the family" | written authority signed by a person in the rows above, and that person's ID. The pack goes to the signer unless the authority says otherwise |
| another parent asking about someone else's son, another school, a union, a league | not an access request. Do not say whether the child exists. A worry about a child goes to the Designated Safeguarding Officer |

Two parents who disagree each ask, and each gets her own pack. Neither can block the other. If a court has said something, record what it said.

## 3. The DSO checks every request

Every request goes to the school's Designated Safeguarding Officer (DSO) before release. He reads the free text in the assembled draft (availability notes, notices, the reasons his date of birth was corrected), on paper, and does one of two things:

- writes "nothing to add"; or
- crosses out a line, which you then replace with `[a line withheld · PAIA s63]`.

He writes no reason, and cannot refuse a request or hold it past the due date; his check has **3 working days**. If he thinks the asker should not have the record at all, that is for the Safeguarding Policy (the office ends the link with a recorded reason). He initials the entry before release.

**The pack must look the same for every child.** Never write "none", a count or a date for a part you hold back, and never leave a section out: a gap that appears only for some children shows a concern exists.

## 4. Who decides

The information officer: the principal or the office. **Not the asker**, and not anyone who is, or ever was, a guardian of the child. The decision is one of: released, released in part, refused, or passed on (to SCRBRD for account matters; to his new school for its records).

## 5. How fast

| | |
|---|---|
| **The deadline** | 30 calendar days after the request is complete (PAIA s56(1)) |
| **The school's aim** | 10 working days: the school's promise, not the law's |
| **An extension** | once, up to 30 more days (PAIA s57). Only for a very large record or a needed consultation, in writing **before** the first due date, with the new date |
| **What the family is told** | only "Received [date]; the school will answer by [date]", "Ready", and if extended, "The school needs until [new date]". Never any step, such as the DSO's check |

Confirming that the school holds a record about the child is immediate. It is the same list for every child: roster details, match figures, skill scores, availability, training, injury record, consents, notices, public-page status.

**The work** (an estimate, from the dry run of 24 Dec 2026): four to six hours for one season, three of them the office's. Ask the physio and SCRBRD on day one.

## 6. What goes in the pack, and what is held back

Same sections, same order, every time. "His page" is **Team → Players → his name**.

| in the pack | where the office finds it |
|---|---|
| name, side, role, date of birth, hometown, height, weight, address, school house, own email and number | his page: heading, **Overview**; address, house and his own number from SCRBRD |
| the ID number, only as "on file; the office will confirm it in person". No digits | the app shows only the first six, his birth date |
| **Corrections to his date of birth**: for each, four lines: the old and new date; the reason, as the office wrote it; what was seen; what followed. **Never who did it** | SCRBRD |
| every correction to his ID number or account name: the date. **Never the reason or who** | SCRBRD |
| his line in each match (batting, bowling, fielding, how he was out, the result) and a link to the public scorecard, not the full card; season and career figures; "imported from a paper scorebook" where so | his page: **Journey**, **Career**, **Form**; **Matches** for each result |
| honours, caps and milestones; "withdrawn · [date]" where withdrawn, no reason. | his page: **Recognition** |
| the injury record, in full, **with every other person's name taken out of the notes** | the physio, from **Who's out**: the office cannot read the clinical notes |
| consents: version, date, given, refused or withdrawn, and by whom ("you", "the other guardian", "the pupil"). School's terms, public name, his own sign-in, passport, scouts, health monitoring. The fact and date of any never-public mark, not the reason | **Edit profile**; his page: **Where his record may travel**; health monitoring from SCRBRD |
| his links: state and dates. Never the reason a link ended | **Edit profile → Family links** |
| emergency contacts: name and relationship. No number but the asker's own, no note | **Edit profile → Who to ring** |
| his side's trips: date, where, times. No notes | **Logistics → Transport** |
| what the public pages show about him today | **Edit profile → Public match pages** |
| who has read his record: role, school, kind of record, date (rules below); whether as an opposition player, and by which school | **School → Record → On the record: who read what**, then find him by name |
| his account: active or disabled, and the date | **School → Access** |
| availability, every answer; his row on each team sheet; the sides he has been in; training attendance; lift seats; award nominations, as a fact; notices sent to the asker about him; bowling limits passed; kit issued; if he left, when and how; if he boards, his house and the dates; when he was put down as first-aider, and his first-aid certificate | SCRBRD: no office screen shows them all |
| earlier requests about him, and any data event notice the family was sent: date and outcome | the entries (§9) |

**From SCRBRD.** Ask Kameel in writing, by short code; give the child's name, and the asker's, by phone. He runs `tools/access-request-pack.sql` for that one child and sends the rows as §8 sends a pack. Write that read in the entry.

**A reason that names somebody.** Each line under "Corrections to his date of birth" starts with a code (`a1b2c3d4.2`). Where one names another person, the information officer holds it back: give Kameel its code, he runs the pack again without it, and you put the s63 line in its place. The other lines of that correction stay in. Leave the codes off the pack you hand over.

**Where he is.** Only an asker whose link is live and verified, or the pupil himself, gets his address, school house and numbers, his emergency contacts, or anything dated from today on (a trip, a lift, a fixture). For anybody else each of those reads "on file", and the trips and lifts stop at yesterday. Say no more about it: a link may have ended because somebody must not find him.

**Read every line of free text before it goes in.** An availability note, injury note, notice or the reason for a corrected date of birth can name another boy, his family or his health. Take those words out and put the s63 line.

**Who read his record.** Group by role, kind and month. The list stops at the newest 500; if it is full, say from which date. Leave out **every** row by the Safeguarding Officer, and end this section with one s63 line **in every pack**, whether or not you left anything out. Names stay with the office; give one in person if asked. A platform row is "the SCRBRD platform".

**Held back, by these sentences exactly**:

| section | the sentence |
|---|---|
| **Safeguarding** (every pack) | "Records kept by the school's Designated Safeguarding Officer, if any exist, are not part of this response. They are held under the school's Safeguarding Policy and Cricket South Africa's, and a request about them is made to the Designated Safeguarding Officer, whose card is in the app." |
| **Coaching notes** (every pack) | "Coaches may write notes for themselves and the school's coaching staff about a player's development. The school does not disclose these notes through a request for access, except any shared with you, listed below; they are the coaches' working opinions and are kept for two years after a pupil leaves. If you believe a note is wrong, you may ask the information officer to review it." |
| **Wellness check-ins** (a parent's pack) | "Daily check-ins a pupil records about how his body feels are shown to him in the app. The school shares them with a parent by a recorded act for a stated period; the shares made to you are listed below. Nothing else of them is in this response." |
| **Other children** | "Other pupils appear in this response as the school's public pages would show them. Their records are their own families' to ask for." |
| **Other adults** | "Staff and other adults appear by their role. Their contact details and the school's records about them are not part of this response." |
| **SCRBRD's own records** | "SCRBRD, which runs this app for the school, holds the account you sign in with: your name, email address, sign-in method and sign-in times. A request about those is made to SCRBRD's information officer at [the address on the printed card], and is answered within the same time." |
| **A part refused** | "A part of the record is withheld under section [63] of the Promotion of Access to Information Act. You may ask the Information Regulator to review this decision; its details are at the end of this response." |

**What a parent sees, he sees, and the other way round** (Kameel, 24 Dec 2026). Both packs carry the four rows below. A parent with a sign-in reads them on her own phone, on her child's page, and he reads them under **Me**; print them from there. For an asker with no sign-in the director of sport prints them from his page.

| in both packs | rules |
|---|---|
| his skill scores, their history and his targets | the coach by role; a withdrawn score stays, marked withdrawn |
| his bowling load | as his page shows it |
| his conduct record | the umpire by role. In a parent's pack only once the school's information officer has agreed in writing that parents read it (`PILOT_PLAN.md`). Until then leave it out, and tell her the school answers for conduct itself |
| the notes a coach shared with the family | as shared, with the coach by role; one taken back since stays in, marked taken back |

A coach's own notes, never shared, and safeguarding stay out of both.

**Other children, by public label only.** Show another boy as the public page would: initial and surname if his family agreed, otherwise his position ("the opening bowler"), even if the parent saw his name on the screen. In a note about health or home, leave him out. "c [name]" becomes "caught". The other ten on a team sheet and lift passengers stay out.

**Other adults, by role.** "The U14A coach", "the physio", "the other guardian". A name only where the family was shown it in the app (a driver they accepted). Never a number, email, address, account state or reason.

**The ground for withholding.** Every pack carries the PAIA s63 line (a third party's privacy) at least once. Use no other ground; if you think one is needed, ask Kameel.

## 7. Fee

None in the pilot. Do not invite one.

## 8. Handing the pack over

- **In person, with ID, against the short code.** Write "collected" and the date on the entry.
- **If they cannot come:** a PDF with a password, by email; the password by phone.
- **Never** email an unprotected pack. **Never** put a child's name in a subject line, file name or message. Name the file `SCRBRD-record-[short code]`.
- Say where a correction can be asked for. It is a separate request: the school corrects with evidence; a wrong ball goes to the scorer's amendment route; if the school does not agree, note on the entry that it was asked for and not made. Do not change the pack.

## 9. What is kept, and for how long

On the encrypted disk with the data-event entries (`docs/pilot/BACKUP_RESTORE.md` §3). **Never in this repository, never in a chat.** No child's name and no value from the record in the entry.

| what | kept |
|---|---|
| the request entry and decision (who asked in role terms, dates, outcome, the DSO's initials, the information officer's signature) | **7 years** after closing |
| the manifest: sections, fixed sentences, rows in each, which lines carried the s63 line | with the entry, 7 years |
| the pack itself, paper and file | **90 days** after release. Then shred the paper and delete the file and every copy |
| the DSO's marked-up lines | with the pack: 90 days |

Entry headings (as `docs/policy/DATA_EVENT_TEMPLATE.md`): short code; received on; complete on; asker's standing (and what proof was seen); channel; DSO checked on and initials; decided by, on, and outcome; extension (date of notice, new due date); released on; collected on; pack deleted on.

## 10. If a request arrives before the entry template is signed

Answer it anyway; type the entry in afterwards, dated when it happened.

## 11. Checks before release

- [ ] the asker's standing and ID were checked before the record was opened
- [ ] the DSO initialled the entry
- [ ] the decider is not the asker and was never a guardian of the child
- [ ] every section is present, with its fixed sentence where held back
- [ ] every free-text line read; no other child's name, health or home; no digit of the ID number; no adult's number (but the asker's own) or email; no reason but the one for a corrected date of birth, and no name of who corrected it
- [ ] no address, number, contact or coming trip in a pack for an asker without a live, verified link
- [ ] no Safeguarding Officer row; the s63 line closes "who read his record"
- [ ] no child's name in the file name, subject line or message
- [ ] the due date was kept, or extended in writing before it
- [ ] the information officer signed

**Not yet done:** Kameel's signature on the entry template; counsel's confirmation of the section numbers. The act the wellness sentence speaks of (the school sharing his check-ins with a parent) is not built yet, so for now write "none" under it.
