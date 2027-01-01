/**
 * "Allow his own sign-in" (SCRBRD-140 honesty model, Migration B; db/169):
 * the words the family and the office read about a boy's own sign-in, and
 * the words for each refusal of its doors.
 *
 * A boy under 18 reads his own page only while a yes is in force: a
 * guardian's "Allow his own sign-in", or the office's record that the
 * school's signed form is on file (Kameel, 18 Nov, Q5). One yes opens it;
 * only the person who gave it, or the office, closes it (Q6). From eighteen
 * it is his.
 *
 * Pure: no fetch, no DOM. The screen is views/family/childfile.jsx's
 * OwnSignIn; the API is services/api/write/pupil-signin-api.mjs.
 */
import { LOCKED_ACT } from "./secondStep.js";

/**
 * One sentence of where his own sign-in stands, for his family. Each says
 * only what was attested (the red-team's S3): her own tap; the other
 * guardian's tap; a form the office recorded as on file, signed on a day
 * (never by whom: that is the office's to read); or the stamp the school
 * carried over when it enrolled him, which attests no form at all and is
 * hers to stop (Kameel, 20 Nov, B).
 * @param {{ agreed?: boolean, inForce: boolean, adult: boolean, bornKnown: boolean, yesHow: string | null, yesBy: string | null,
 *           yesAt: string | null, formSignedOn?: string | null, yours: boolean, canAllow: boolean, canStop: boolean,
 *           held?: boolean } | null} s
 * @param {string} name   how the family calls him
 * @param {string} place  "school" (the words' w.place)
 */
export function ownSigninWords(s, name, place = "school") {
  if (!s) return "";
  // N11: until she has agreed to the terms she is told only that.
  if (s.agreed === false) return `Agree to the ${place}'s terms first. Then you can see, and answer, whether ${name} may sign in to his own page.`;
  if (s.adult) return `${name} is 18. His own sign-in is his.`;
  if (!s.bornKnown) return `The ${place} has no date of birth for ${name}, so his own sign-in stays closed. Ask the ${place} office to record it.`;
  if (!s.inForce) return `${name} cannot sign in to his own page. Until someone says yes he sees only what the public sees.`;
  const when = s.yesAt ? ` on ${dayOf(s.yesAt)}` : "";
  if (s.yours) return `You allowed ${name}'s own sign-in${when}. You can stop it at any time.`;
  if (s.yesHow === "guardian") return `${name}'s other guardian allowed his own sign-in${when}. Only they, or the ${place} office, can stop it.`;
  if (s.yesHow === "enrolled") {
    return `The ${place} office opened ${name}'s own sign-in when it enrolled him${when}. No signed consent form was recorded with it.`
      + (s.canStop ? " You can stop it at any time." : ` Ask the ${place} office to stop it.`);
  }
  const signed = s.formSignedOn ? `, signed on ${dayOf(s.formSignedOn)},` : "";
  return `The ${place} office recorded that it has a consent form for ${name}${signed} on file, so his own sign-in is allowed. Ask the office to stop it.`;
}

/**
 * S5: a yes is in force, but his account (recognised by the office) could
 * not be opened by it yet. Why, in words; NULL when nothing waits.
 * @param {string | null | undefined} held   the door's answer (team_required, …), or true from the state read
 * @param {string} name
 */
export function heldWords(held, name) {
  if (!held) return null;
  if (held === "team_required") return `The yes is recorded, but ${name}'s account could not be opened yet: the school has no side for him on its list. Ask the school office to put him in a side, then try again.`;
  if (held === "player_has_an_account") return `The yes is recorded, but another account is already ${name}'s. Ask the school office.`;
  // db/252: no yes to the account that waits: she gives the two words on his phone.
  if (held === "his_words") return `Your yes is kept. An account is waiting in ${name}'s name: say yes to it with the two words on his phone, on the card at the top of Family.`;
  // db/264: his phone and a PIN: her yes to the phone is what chooses it.
  if (held === "no_pin") return `The yes is recorded, but no PIN has been chosen for ${name}'s phone yet. The parent who set it up says yes to it under Family, with the two words on his phone.`;
  // db/252: two accounts say they are him; a person looks.
  if (held === "two_ask") return `The yes is recorded. Another account is waiting in ${name}'s name too, so somebody at the school office sorts them out first. SCRBRD reminds it every day.`;
  // db/252: one person at the school did both halves; and an account the school added by hand, with no yes to it yet.
  if (held === "second_person") return `That is recorded. One person at the school did both halves of it, so a second says yes before ${name}'s own page opens. SCRBRD has asked them.`;
  if (held.startsWith?.("added_")) return ADDED_WAITS(held.slice(6), name);
  // db/176: the person who recognised his account at the office may no longer act for it; the office finishes it.
  if (held === "recogniser_lapsed") return `Your answer is kept. The school office must finish this: it opens ${name}'s account from its list.`;
  // db/176 (Kameel, 26 Nov 2026, Q7): an office person who is his own guardian does not open his account.
  if (held === "own_child") return `He is your own child: another person at the school office opens ${name}'s account from its list. The yes is kept.`;
  // db/252: hers is given; what is left is the school's, and SCRBRD asks its office daily.
  return `Your yes is recorded. The school is next: its office has one thing left to do before ${name}'s own page opens. SCRBRD reminds it every day.`;
}

/**
 * db/252: an account the school added by hand for a boy under eighteen, and what it waits for.
 * @param {string | null | undefined} waits @param {string} name
 */
export const ADDED_WAITS = (waits, name) => (!waits ? null
  : waits === "parent" ? `The school added an account for ${name}. It opens nothing until his parent says yes to that account, on the card at the top of Family. An earlier yes does not count.`
  : waits === "form" ? `The school added an account for ${name}. He has no parent on SCRBRD to ask, so it opens nothing until the signed consent form is recorded and a second person at the school says yes.`
  : waits === "second" ? `The school added an account for ${name}, and the signed form is recorded. A second person at the school says yes before it opens: SCRBRD has asked them.`
  : `${name} is 18. The school office opens the account it added for him.`);

/**
 * Q3 (Kameel, 25 Nov 2026; db/173): before her yes, what the account the
 * school recognised as him typed, and the day it did, so she can tell it is
 * his. Nothing else of the account. NULL when there is none to show.
 * @param {{ typedName: string, typedYear: string | null, recognisedOn: string | null } | null | undefined} a
 * @param {string} place  "school" (the words' w.place)
 */
export function accountWords(a, place = "school") {
  if (!a?.typedName) return null;
  const year = a.typedYear ? `, ${a.typedYear}` : "";
  const when = a.recognisedOn ? ` on ${dayOf(a.recognisedOn)}` : "";
  return `The ${place} recognised an account as him${when}. It gave the name \u201c${a.typedName}\u201d${year}. To say yes to it, use the card at the top of Family: it asks for the two words on his phone.`;
}

/** Today, as SCRBRD's days are kept. */
const today = () => new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);

/** A day as the family reads it: 18 November 2026. @param {string} iso (a time, or a YYYY-MM-DD day) */
export function dayOf(iso) {
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Johannesburg" });
}

/**
 * db/252: an account signed in at the school with her child's name, and she is asked whether it is him. What he typed,
 * the school and the day; never how it was matched.
 * @param {{ phone?: boolean, poster?: boolean, typedName: string | null, typedYear?: string | null, sentOn?: string | null, turnedAwayOn?: string | null, schoolHow?: string | null, address?: string | null, addedBy?: string | null }} r @param {string} name @param {string} school
 */
export function signinAsked(r, name, school) {
  const when = r.sentOn ? ` on ${dayOf(r.sentOn)}` : "";
  const twice = r.turnedAwayOn ? `You or the school turned an account away on ${dayOf(r.turnedAwayOn)}, so look twice. ` : "";
  // db/264: she started it herself, from her own page, on the phone beside her.
  if (r.phone && r.poster) return { title: `A phone was set up as ${r.typedName} at ${school}${when}. Is this him?`,
    line: `${twice}He has no email address, so he opens his page with that phone and ${r.needsPin === false ? "the PIN he has already" : "a PIN you choose with him"}. ${r.schoolHow ? "The school has said yes. His page opens when you do." : "His page opens once you and the school have both said yes."}` };
  if (r.phone) return { title: "What two words does his phone show?",
    line: `${twice}You set up a phone for ${name}${when}. ${r.schoolHow ? "The school has said yes. His page opens when you do." : "His page opens once you and the school have both said yes."}` };
  // The school added it by hand: her yes is to that address, and there are no words.
  if (r.schoolHow === "added") return { title: `Is ${r.address} ${name}'s own account?`,
    line: `${twice}${r.addedBy ?? "The school office"} at ${school} added it as his${when}. Look at his phone, or ask him, and check the whole address. His page opens when you say yes.` };
  const seen = r.schoolHow === "in_person" ? " The school has said yes: it saw him in person." : r.schoolHow ? " The school has said yes, but not in person: it was given his two words." : "";
  return { title: `Somebody signed in as ${r.typedName} at ${school}${when}. Is this him?`,
           line: `${twice}Two words are on ${name}'s own page. Ask him to show you. His page opens once you and the school have both said yes.${seen}` };
}
export const SIGNIN_ASK = Object.freeze({
  /** @param {string} name @param {boolean} open @param {string | null | undefined} held */
  yesSaid: (name, open, held) => heldWords(held, name)
    ?? (open ? `You said yes, and so has the school. ${name}'s own page is open on his phone.` : `You said yes. ${name}'s own page opens once the school has said yes too. There is nothing more for you to do.`),
  sure: "This ends that request, and the school's safeguarding officers are told that you turned an account away, without his name. If you may be wrong, go back and ask him first.",
  noSaid: (/** @type {string} */ name) => `Thank you. That account has been turned away, and nothing about ${name} was opened.`,
  usedUp: "The school office takes it from here: three goes were not what his phone says. If you don't know who signed in, tap \"Not him\".",
  /** db/252: which account his page opened for, for 30 days. @param {string} name @param {{ address: string, openedOn: string, openedTime?: string, until: string }} r */
  opened: (name, r) => ({ title: `${name}'s own page opened on ${dayOf(r.openedOn)}${r.openedTime ? ` at ${r.openedTime}` : ""}`, line: `It opened for the account ${r.address}. Ask him whether his page opened ${r.openedOn === today() ? "today" : "that day"}. If it did, there is nothing to do. You can say "Not him" until ${dayOf(r.until)}.` }),
  sureOpened: (/** @type {string} */ name) => `This shuts ${name}'s page on that account at once, and tells the school office, its safeguarding officers and his other parents. If it is his, he starts again at the office.`,
  shut: (/** @type {string} */ name) => `Thank you. That account no longer opens ${name}'s page. The school has been told and should ring you today.`,
  /** db/252: said again of an account whose page the same adult shut inside 90 days. @param {string} name */
  again: (name) => `You shut this account's page within the last 90 days, and it was opened for ${name} again, so the school office looks at it now. Nothing was shut this time. If you don't know this account, ring the office today.`,
  gone: "This one has been answered already.",
  unread: "Couldn't check whether anybody has signed in as your child. Try again in a moment.",
});

/** Each refusal of the family's tap, in words. */
export const OWN_SIGNIN_REFUSALS = Object.freeze({
  second_step_needed: LOCKED_ACT,
  not_permitted: "Only his verified parent or guardian can answer this.",
  player_is_an_adult: "He is 18: his own sign-in is his.",
  terms_not_agreed: "Agree to the school's terms first, then you can allow his own sign-in.",
  no_date_of_birth: "The school has no date of birth for him yet. Ask the school office to record it.",
  not_yours_to_stop: "This yes was not yours. Ask the school office.",
  fallback: "That did not go through. Try again.",
});

/** The office's tick on a grant (Q12), with who signed the form and when (D), and its refusals. */
export const FORM_ON_FILE = Object.freeze({
  label: "The signed consent form is on file",
  hint: "For a pupil under 18. With a parent or guardian on SCRBRD, his own page still waits for their yes to this account. With none, it opens on this form and a second person's yes.",
  signedBy: "Signed by (the parent or guardian, as on the form; optional)",
  signedOn: "Date the form was signed (optional)",
  form_no_date_of_birth: "This pupil has no date of birth on the school's list. Record it first, then tick the form.",
  form_not_permitted: "Only the school office and the principal can record the signed form.",
  form_form_signer_invalid: "Who signed the form needs two letters or more, as written on it, or leave it blank.",
  form_form_date_invalid: "The date the form was signed cannot be after today, or before he was born.",
});

/**
 * What the form's two fields need before it is sent (D: both optional until
 * counsel has read them; TODO(counsel): required then): who signed it, when
 * given, two letters or more; the day, when given, a date.
 * @param {{ signedBy?: string, signedOn?: string }} f
 */
export function formReady(f) {
  const by = String(f?.signedBy ?? "").trim(), on = String(f?.signedOn ?? "");
  return (by === "" || by.length >= 2) && (on === "" || /^\d{4}-\d{2}-\d{2}$/.test(on));
}

/**
 * The office's own row for a boy (S4, E): where his own sign-in stands, in
 * the office's words, and what its withdrawal does and does not do.
 * @param {{ inForce: boolean, adult: boolean, bornKnown: boolean, yesHow: string | null, yesBy: string | null, yesAt: string | null,
 *           formSignedBy?: string | null, formSignedOn?: string | null, held?: boolean } | null} s
 * @param {string} name
 */
export function officeSigninWords(s, name) {
  if (!s) return "";
  if (s.adult) return `${name} is 18: his own sign-in is his, and needs no form.`;
  if (!s.bornKnown) return `No date of birth is on record for ${name}, so his own sign-in stays closed whatever is on file. Record it first.`;
  if (!s.inForce) return `${name}'s own sign-in is closed: no yes is in force.`;
  const when = s.yesAt ? ` on ${dayOf(s.yesAt)}` : "";
  if (s.yesHow === "guardian") return `${s.yesBy ?? "A guardian"} allowed ${name}'s own sign-in${when}.`;
  if (s.yesHow === "enrolled") return `${name}'s own sign-in was opened when he was enrolled${when}, before forms were recorded. No form is recorded for it.`;
  const by = s.formSignedBy ? ` signed by ${s.formSignedBy}` : "";
  const on = s.formSignedOn ? ` on ${dayOf(s.formSignedOn)}` : "";
  const unsaid = !s.formSignedBy && !s.formSignedOn ? " Who signed it, and when, were not recorded." : "";
  return `A consent form${by}${on} is on file, recorded by ${s.yesBy ?? "the school office"}${when}.${unsaid}`;
}

/** E (Kameel, 20 Nov): what a withdrawal does, and what it does not, said before the tap. */
export const OFFICE_WITHDRAW = Object.freeze({
  button: "Record a withdrawal",
  says: "Recording a withdrawal closes his own sign-in now, whoever said yes before. It does not hold against a yes given afterwards: any of his verified parents or guardians who has agreed to the school's terms may allow it again. To keep him out whatever is said later, end his roles or disable his account.",
  // D1 (Kameel, 25 Nov): the case the line above covers in general, said once more where it is easiest to miss: one
  // parent withdraws, and the other, still linked, says yes that evening.
  otherParent: "Also end the other parent's link, or their yes reopens it.",
  done: "Withdrawal recorded. His own sign-in is closed.",
  retry: "Open his account now",
});
