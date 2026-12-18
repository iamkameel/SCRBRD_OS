# A parent who hasn't answered: the design

**Status:** decided by Kameel, 16 Dec 2026 (see Decisions below). Nothing here is built.
**The case (Kameel, 11 Dec):** a parent has not answered availability and missed the notices. The boy agreed with the coach that he is playing. He arranged transport, the school bus or a team-mate's family's car, and told his parent by word of mouth. The parent has confirmed nothing in SCRBRD. What happens?
**Read against:** `origin/main` at db/192, including db/191.

---

## 1 · What happens today

1. **Availability.** The boy has no row, so he counts as "no answer". Silence is not a yes (db/08). Pick the side lists him under "No answer yet" (`apps/web/src/lib/pickSide.js:245`). Two people other than his parent can answer:
   - **the boy**, if he has his own sign-in (his `selfaccess` holds `availability.declare` for his own row);
   - **the coach or team manager**, in his own name. `declared_by` is always the session's user (`services/api/write/events-api.mjs:1641-1646`). The list reads "said by the coach".

   Either answer clears the coach's count and the parent's to-do (GA-I20 R1; `apps/web/src/lib/todo.js:126`). **Nobody tells the parent.** The only notice written from `match_availability` is the moved-fixture ask-again (db/65, db/191).
2. **Selection.** No answer does not block it. No squad route or trigger reads `match_availability`.
3. **The bus.** A `trip` (`db/08_schema_programme.sql:2785`) has no passenger list and no parent consent. The school runs it and the DSO clears it (SAFEGUARDING_DSO §6.6). SCRBRD asks nothing of the parent and keeps no record that this boy was on it.
4. **A team-mate's family's car.** Only a live, verified guardian may ask for a seat (`lift_seat_request`, `db/70_lift_clubs.sql:1514`; SCRBRD-124 §1.4, §2.1); from 18, the boy himself. The driver cannot add him ("invite" is phase 3, D18; nothing writes `invited`). No staff role can write a seat. So **he has no seat**. If he rides anyway, the lift is off the platform: the driver's day card does not list him, the coach's `lift_expected()` does not expect him, no numbers are exchanged, nobody marks him in or handed over. That is §6.5's "not confirmed — do not take", by design.
5. **The coach and team manager.** Inside 48 hours the queue's S7 row says "N have not answered" (`apps/web/src/lib/queue.js:491-496`). The side's own staff see names: "T Bekker has not answered" (`apps/web/src/lib/queueNames.js`, Kameel 25 Nov). The action is "Open the side"; nothing says "call the parent". The team manager can read the boy's emergency contacts (`packages/policy/src/roles.mjs:368`) and the boys expected by lift (`transport.lift.receive`). He does not hold `transport.lift.oversee`, so he sees no lift exceptions.
6. **Notices.** No reminder exists for an unanswered availability. A push is a pointer with no child's name (NOTIFICATIONS D14).

**In short:** the availability gap closes today, but the parent is never told. The lift gap does not close, and it should not close quietly. A boy in a car his own parent never agreed to is the first thing SCRBRD-124 exists to prevent (§0).

---

## 2 · The options

### (a) The team manager records a parent's phone "yes" for one lift

**What changes.** A new definer, `lift_seat_record_for_guardian(offer, player, guardian_link, channel, spoken_at)`, under a new capability held by `teammanager` alone. It writes the seat as the guardian's request, with the team manager as `recorded_by`, the guardian named by her live verified link, the time, and the channel. The driver still accepts. The guardian is told at once ("A lift for Saturday was recorded as agreed by you, by phone with Mr Dube. If you did not agree, withdraw it.") and can undo it (`lift_seat_withdraw`, `db/70_lift_clubs.sql:1664`). The DSO sees every such seat through `lift_history()`, which is designed (§1.4) but not built yet.

**Risks.**
- It breaks rule 1 (§7: "his own guardian accepts") and the rule §7 adds: "no child is ever assigned to a car by the platform or the school". The school becomes a party to the lift, which §4.6 refuses.
- A phone yes cannot be checked. "My mum said yes" from the boy is not a call, and at 06:45 on Saturday the line blurs.
- The undo may come after he is in the car.
- The nearest precedent points the other way: the office records a guardian's public-name "yes" only from a named written form; a "no" needs nothing (`db/155_public_name_surfaces.sql:490-492`).

**POPIA.** A child's data needs a competent person's consent (s35). Consent must be voluntary, specific and informed (s1), and the school must prove it (s11(2)(a)). A staff note of a call is evidence of consent, weaker than her own act. This is the sensitive part: nobody sees new data, but the school asserts a parent's will.

**Safeguarding.** CSA p43: only a parent or guardian collects; anyone else needs notice. The per-lift consent *is* that notice (§4.1). Relayed by staff, it is weaker. The DSO's view helps afterwards; it does not stop the wrong car.

### (b) A reminder, answered in one tap in the app

**What changes.** A scheduled `availability_reminder_watch()`, shaped like `lift_missed_watch()` (`db/76_lift_day.sql:1015`). For each boy with no row, at 72 and 24 hours before the start, one notice per live, verified guardian with agreed terms: kind `availability`, urgency `medium`, `recipient_id` the guardian, `required_capability` `availability.read`. Any answer retracts it (D18). The push is D14's pointer, so no child's name reaches a lock screen.

**The one tap.** D13's "No button" means a push goes out without anyone pressing one; it does not forbid buttons. The push carries no action: answering from the lock screen would put the child and fixture in the payload and act outside the app's sign-in. So the tap opens `/app?notice=<id>` (D16), and the notice shows Available, Not available and Not sure, each the existing `POST /api/matches/:id/availability` as her. The in-app "Report this notice" (Q11) is the precedent.

**The other half.** When the boy or the coach answers, each guardian gets one notice: "The coach recorded Rohan as available for Saturday v Kearsney. Change it here."

**Decided 18 Dec 2026 (Kameel):** when a boy's availability is answered, by a parent, the boy or a coach, every availability reminder still standing for that boy and fixture is taken back, rather than left to expire. This supersedes NOTIFICATIONS Q12's "expire" for these reminders; unanswered ones still expire at the fixture's start (D2). Built in #518 (db/201).

**Risks.** Notice fatigue. Nothing here touches the lift.

**POPIA and safeguarding.** No new data, no new reader; every notice is inside `availability.read`'s reach. No pupil receives one (SG-9).

### (c) The least change: name the boy, say "call the parent"

**What changes.** No new write path. Names are already shown to the side's staff. The S7 row gains the action "Call the parent", opening the boy's emergency contacts through the read the coach and team manager hold. On the call he records the boy's answer in his own name, or asks the parent to accept the lift herself in the app, or to send the boy on the bus. On the day, an unconsented seat still reads "do not take".

**Risks.** It depends on someone making the call, and it records nothing about it.

**POPIA and safeguarding.** Nothing new. The numbers are already his; each opening is logged. Rule 1 is untouched.

**Recommendation:** (c) now; (b) next, with its other half; not (a).

---

## 3 · Questions for Kameel

1. **Which options do we build?** *Recommend:* (c) now, a queue action with no migration; (b) next, one migration and a worker job; (a) not at all.
2. **May a staff member ever record a parent's consent to a lift for her?** *Recommend:* **No.** Rule 1 and "no child is assigned to a car by the school" stand. A phone yes becomes her own tap in the app, during the call, or the boy goes on the bus.
3. **If (a) after all, its limits?** *Recommend:* team manager only; a number already on record, never one the boy gives; one lift; never a car where he is the only other boy (§4.2 item 3); the driver still accepts; the guardian told at once and able to withdraw; the DSO sees every record; refused on match day, so the undo has time to work.
4. **Reminders: when, and to whom?** *Recommend:* 72 and 24 hours before the start, to parents with a live, verified link and agreed terms. Never to the boy.
5. **The one-tap answer: lock screen or app?** *Recommend:* the app. The push stays a pointer; the tap opens the notice with three answers.
6. **Is the parent told when the boy or the coach answers for her child?** *Recommend:* **Yes.** One medium notice per guardian: who answered, what, and "Change it".
   **Decided 18 Dec 2026 (Kameel):** the notice names the staff member who answered, for example "The coach, C Hendricks". "Yes parent should see the name. For accountability." In the app only; the push stays a pointer with no name. Built in #518 (db/201).
7. **Does their answer still clear her to-do?** *Recommend:* **Yes**, as GA-I20 R1 decided, now that Q6 tells her.
8. **"Call the parent": whose numbers?** *Recommend:* the boy's active emergency contacts, through `player.emergency.read`, which the coach and team manager already hold. Each opening logged. No new reader.
9. **The bus: a passenger list, or a parent's yes per trip?** *Recommend:* **Not here.** The school runs the bus and the DSO clears it (K6); the school's own forms stand. Raise it if a school asks.
10. **Is a parent who never answers a safeguarding signal?** *Recommend:* **No automatic signal.** The route to the DSO stays a person's act (`safeguarding_concern_raise()`, SAFEGUARDING_DSO §3); a worried team manager raises a concern.

---

## Decisions (Kameel, 16 Dec 2026)

Recorded as decided. Where Kameel differed from the recommendation, it says so.

1. **Which options do we build?** Decided: build (c) now ("Call the parent" in the queue, no migration), then (b) reminders next. On (a), see Q2. *The recommendation's "(a) never" is superseded by Q2.*
2. **May a staff member ever record a parent's consent to a lift for her?** Decided: **YES.** *This differs from the recommendation, which was No.* A staff member may record a parent's phone "yes" for a lift, within Q3's limits. Kameel confirmed it in chat: "Allowed with limits".
3. **If (a), its limits?** Decided, as recommended: team manager only; a number already on record, never one the boy gives; one lift; never a car where he is the only other boy (§4.2 item 3); the driver still accepts; the guardian told at once and able to withdraw; the DSO sees every record; refused on match day so the undo has time to work.
4. **Reminders: when, and to whom?** Decided, as recommended: 72 and 24 hours before the start, to parents with a live, verified link and agreed terms; never to the boy.
5. **The one-tap answer: lock screen or app?** Decided, as recommended: in the app; the push stays a pointer.
6. **Is the parent told when the boy or the coach answers for her child?** Decided, as recommended: yes, one medium notice per guardian: who answered, what, and "Change it".
7. **Does their answer still clear her to-do?** Decided, as recommended: yes, their answer still clears her to-do.
8. **"Call the parent": whose numbers?** Decided, as recommended: the boy's active emergency contacts via `player.emergency.read`, each opening logged, no new reader.
9. **The bus: a passenger list, or a parent's yes per trip?** Decided, as recommended: not here; the school's own bus forms stand.
10. **Is a parent who never answers a safeguarding signal?** Decided, as recommended: no automatic signal; a person raises a concern with the DSO.

## Build order

1. **(c) first** (Opus): "Call the parent" in the queue. No migration.
2. **(b) together with Q6's notice** (Opus): the 72 and 24 hour reminders and the one medium notice per guardian. One migration.
3. **(a) with the Q3 limits** (Opus): a staff member records a parent's phone "yes" for one lift. A migration. A Fable red-team before it is pasted, because a staff member asserting a parent's consent touches a child's safety.
