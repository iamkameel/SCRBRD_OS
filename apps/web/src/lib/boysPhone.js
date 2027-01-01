/**
 * A boy with no email of his own (db/264, docs/design/BOY_NO_EMAIL.md): the
 * words his phone and his parent's say, and the address in her code. He signs
 * in with his phone and four digits; she starts it, reads the two words off
 * his phone, and chooses the PIN with him beside her.
 *
 * Pure: no fetch and no React. The screens are auth/PhoneStart.jsx,
 * auth/PinScreen.jsx, views/family/boysPhone.jsx and views/officePhone.jsx;
 * the server is services/api/auth/phone-pin.mjs.
 */

/** Her code, as his camera opens it. After the #, so no server and no log is sent it. @param {string} origin @param {string} code */
export const phoneUrl = (origin, code) => `${origin}/phone#${code}`;
/** @param {string} hash */
export const codeIn = (hash) => { const c = String(hash ?? "").replace(/^#/, ""); return /^[A-Za-z0-9_-]{40,200}$/.test(c) ? c : null; };

export const NO_SIGNAL = "Could not reach SCRBRD. Check your signal and try again.";
const WAIT = "That was a lot of goes at once. Wait a minute, then try again.";
const left = (/** @type {number} */ n) => (n === 1 ? "1 go left." : `${n} goes left.`);

// ── His ──
export const CODE_ENDED = "That code has ended. Ask your parent to show it again.";
export const SOMEBODY_HERE = "Somebody is signed in on this phone already. Use your own phone, or ask them to sign out here first.";
export const HERE_ALREADY = "Your page opens on this phone already. Open SCRBRD and type your PIN.";
export const CANT_KEEP = "This browser can't keep you signed in, so it can't be set up here. Open the camera again and choose Safari or Chrome, not a private window.";
/** @type {Record<string, string>} */
const START = {
  code_ended: CODE_ENDED,
  code_used: "That code has been used. Ask your parent to show a new one.",
  has_a_sign_in: "You already have a sign-in. Ask your parent, or go to the school office.",
  phone_here: HERE_ALREADY,
  phones_off: "A phone can't be set up this way just now. Ask your school office.",
  two_phones: "Two phones open your page already. Ask your parent to remove one first.",
  office_first: "Your school answers this one first. Go to the school office with your phone.",
  page_closed: "Your own page is closed just now. A parent has to say yes to it under Family first.",
  too_many_today: "Your parent has shown four codes today. Try again tomorrow, or go to the school office.",
  rate_limited: WAIT,
};
/** A boy this phone opened before it kept their names. */
export const NO_NAME = "The first boy on this phone";
/** Why his phone was not set up. @param {any} e */
export const startWords = (e) => (e?.status == null ? NO_SIGNAL : START[e.code] ?? CODE_ENDED);
/** @type {Record<string, string>} */
const POSTER = {
  poster_day: "This poster works only on the day printed on it. Ask your coach or the school office.",
  poster_paused: "A lot of people have used this poster today, so it is paused. Go to the school office with your phone.",
  a_parent_starts: "At your school a parent starts this. Go back and show them a code.",
  sent_too_often: "You have sent a name from this phone four times today. Try again tomorrow, or go to the school office.",
  name_required: "Type your first name and your surname.",
  born_invalid: "Type the day you were born.",
  phones_off: START.phones_off,
  rate_limited: WAIT,
};
/** Why the poster's "No email address?" set nothing up. @param {any} e */
export const posterWords = (e) => (e?.status == null ? NO_SIGNAL : POSTER[e.code] ?? "That did not go through. Try again, or go to the school office with your phone.");
/** Refusals another tap cannot change: the button goes. @param {any} e */
export const startOver = (e) => e?.status != null && e.code !== "rate_limited" && e.status < 500;

/**
 * "Your PIN?": what is said under it, and whether he may type.
 * @param {{ why?: string, tries?: number | null, late?: boolean, words?: string } | null | undefined} a
 * `late`: he saved a new PIN after his ten minutes.
 * @returns {{ says: string | null, type: boolean, gone: boolean, choose?: boolean, who?: boolean, words?: string }}  `words`: what this phone shows his parent
 */
export function pinWords(a) {
  if (a?.late && (a.why === "pin_needed" || a.why === "pin_locked")) return { says: "The ten minutes ended before it was saved. Ask the school office to start again.", type: a.why === "pin_needed", gone: false };
  switch (a?.why) {
    case "who": return { says: null, type: false, gone: false, who: true };
    case "pin_choose": return { says: null, type: false, gone: false, choose: true };
    case "pin_own": return { says: "You are 18, so your PIN is yours alone now. Choose a new one. Nobody is told what it is.", type: false, gone: false, choose: true };
    case "pin_same": return { says: "That is the PIN you have now. Choose another one.", type: false, gone: false, choose: true };
    case "pin_weak": return { says: "Choose one that is harder to guess: not your birthday, not 1234.", type: false, gone: false, choose: true };
    case "pin_second": return { says: "Your new PIN is saved. It works when a second person at your school has said yes to it. Keep this page open.", type: false, gone: false };
    case "pin_wrong": return { says: `Not right. ${left(Number(a.tries ?? 1))}`, type: true, gone: false };
    case "pin_locked": return { says: "Too many wrong goes. Ask your parent for a new PIN, or go to the school office.", type: false, gone: false };
    case "pin_not_set": return { says: "You have no PIN yet. Choose one with your parent, or at the school office with your phone.", type: false, gone: false };
    case "phone_waits": return { says: "Show these two words to your mum or dad. Don't send them to anybody.", type: false, gone: false, words: a.words };
    case "phone_asked": return { says: "Somebody has to say that this phone is yours before it opens your page. Ask your parent, or go to the school office with it.", type: false, gone: false };
    case "phone_removed": return { says: "This phone was removed. Ask your parent to add it again.", type: false, gone: true };
    case "over": return { says: "This phone no longer opens your page. That happens when you don't open it for 60 days, and after half a year at most. Ask your parent to add it again, or your school office if you are 18.", type: false, gone: true };
    case "no_answer": return { says: `${NO_SIGNAL} Type it again.`, type: true, gone: false };
    case "rate_limited": return { says: WAIT, type: true, gone: false };
    default: return { says: null, type: true, gone: false };
  }
}

/** Under the boxes, for a boy who has forgotten it. */
export const FORGOTTEN = "Forgotten it? Ask your parent for a new one, or go to the school office with your phone.";

/**
 * His page while it waits: whom he shows his two words to. `phone`: the server's (my_phone_signin()).
 * @param {{ state: string, schoolName?: string, phone?: string | null }} claim
 * @returns {{ title: string, line: string, how: string | null } | null}
 */
export function phoneStateWords(claim) {
  const at = claim.schoolName || "your school";
  // The signed form is recorded, his PIN is chosen, and one more person is asked. No parent of his has said anything.
  if (claim.phone === "second") return { title: "Your school has said yes.", line: "Your PIN is saved. Your page opens when a second person at your school has said yes too.", how: null };
  if (claim.state === "with_office") {
    if (claim.phone === "pin") return { title: "Your parent has said yes.", line: "Show these two words to your coach, or to the office at school.", how: null };
    if (claim.phone === "poster") return { title: "Show these two words to your coach or the school office.", line: "Tonight, show them to your mum or dad too. Don't send them to anybody.", how: null };
    if (claim.phone === "school_first") return { title: "Your school answers this one first.", line: `Go to the office at ${at} and show them these two words.`, how: null };
    return { title: "Show these two words to your mum or dad.", line: "Don't send them to anybody.", how: null };
  }
  if (claim.state === "recognised") return { title: "Your school has said yes.", line: "Show these two words to your mum or dad. Don't send them to anybody.", how: null };
  return null;
}
/** How long it is kept while nobody has answered. @param {string} until  the day, in words */
export const phoneKeepWords = (until) => `If your own page has not opened by ${until}, this sign-in is removed, and you can start again with your parent or at school.`;
export const PHONE_ACCOUNT = "Phone and PIN, no email";
export const PHONE_ACCOUNT_HOW = "You open SCRBRD on this phone with your PIN. If you forget it, your parent chooses a new one with you, under Family, or you choose one at the school office. If you don't open it for 60 days, the phone has to be set up again.";
export const PHONE_REMOVE_ASK = "Remove this account now? This phone's sign-in and the schools you follow go with it. You can start again with your parent or at school.";

/** @type {Record<string, string>} */
const MINE = {
  pin_weak: "Choose one that is harder to guess: not your birthday, not 1234.",
  pin_same: "That is the PIN you have now. Choose another one.",
  pin_required: "Type four digits in each.",
  pin_choose: "The school office is letting you choose one. Open SCRBRD again, and it asks you for it.",
  no_phone_account: "This page does not open with a PIN.",
  rate_limited: WAIT,
};
/** Why his own PIN did not change. @param {{ status?: number, reason?: string, tries?: number | null }} r */
export const mineWords = (r) => (r.reason === "pin_wrong" ? `That is not the PIN you have now. ${left(Number(r.tries ?? 1))}` : MINE[r.reason ?? ""] ?? (r.status == null ? NO_SIGNAL : "That did not go through. Your PIN is as it was. Try again."));

// ── Hers ──
export const READ_OFF = "Read them off his phone yourself. Never take them by message.";
export const OTHERS_SAY = "This phone opens nothing until another parent of his, or the school office with him there, says that it is his.";
export const PIN_WEAK = "Choose a PIN that is harder to guess: not his birthday, not 1234.";
export const PIN_TWICE = "Those two PINs are not the same. Type it again.";
/** @type {Record<string, (name: string) => string>} */
const HERS = {
  has_a_sign_in: () => "He already has a sign-in.",
  terms_not_agreed: () => "Agree to the school's terms first. Then you can give him his own sign-in.",
  no_date_of_birth: (n) => `The school has no date of birth for ${n}. Ask the school office to record it first.`,
  player_is_an_adult: (n) => `${n} is 18, so his sign-in is his own. The school office helps him with it.`,
  not_at_a_school: (n) => `${n} is not at this school now, so nothing new can be set up here.`,
  phones_off: () => "Signing in with a phone and a PIN is not switched on yet. The school office can tell you when it is.",
  too_many_today: () => "You have shown four codes today. Try again tomorrow, or go to the school office with him.",
  two_phones: () => "He has two phones. Remove one first.",
  office_first: () => "The school answers this one first. Take him and his phone to the school office.",
  page_closed: (n) => `${n}'s page is closed until a parent says yes to his own sign-in, so no phone can be added yet.`,
  other_says: () => OTHERS_SAY,
  no_phone_account: () => "He has no phone set up yet.",
  no_such_phone: () => "That phone is not on his sign-in any more.",
  pin_required: () => "Choose four digits.",
  pin_weak: () => PIN_WEAK,
  not_permitted: () => "This has been answered already, or it is not yours to answer.",
  rate_limited: () => WAIT,
};
/** @param {any} e @param {string} name */
export const herWords = (e, name) => (e?.status == null ? NO_SIGNAL : HERS[e.code]?.(name) ?? "That did not go through. Try again.");
/** @param {string} code @param {string} name */
export const herRefusal = (code, name) => HERS[code]?.(name) ?? null;
/** A go at his two words that missed. @param {any} r */
export const missedWords = (r) => (r?.tries ? `Those aren't the words on his phone. ${left(r.tries)}` : "The office answers now.");
/** After her yes to another phone of his. @param {string} name @param {boolean} pin  she chose a new one with it */
export const afterAdded = (name, pin) => `${name}'s page opens on this phone too, with his ${pin ? "new PIN" : "PIN"}. His other parents and the school office have been told.`;
/** After her yes, what comes next. @param {string} name @param {boolean} open */
export const afterYes = (name, open) => (open ? `The school has said yes too. ${name}'s own page is open: he types his PIN.`
  : `The school has to see his phone too: ${name} shows his two words to his coach, or at the school office. We tell you when his page opens.`);

// ── The school office's (db/265) ──
/** @type {Record<string, string>} */
const OFFICES = {
  own_child: "He is family of yours, so somebody else at the office does this.",
  not_here: "Tick that he is here with you first.",
  no_phone: "No phone opens his page now, so there is none to choose a PIN on.",
  phone_asked: "Say first whether that phone is his.",
  no_such_phone: "That phone is not on his sign-in any more, or it has been answered.",
  no_phone_account: "He has no page that opens with a phone and a PIN.",
  phones_off: "Signing in with a phone and a PIN is switched off just now.",
  not_permitted: "Only the school office can do this.",
  not_eighteen: "He is not 18 yet, so a parent of his sets up his phone, on Family.",
  no_date_of_birth: "His date of birth is not on the register. Put it there first.",
  has_a_sign_in: "He has a sign-in already.",
  page_closed: "His own page is closed just now.",
  not_at_a_school: "He has left the school.",
  team_required: "Put him in a side first.",
};
/** A boy of eighteen, at the office with his phone (db/267). @param {boolean} has  he opens his page with a phone already */
export const SET_UP_HIS = (has) => (has ? "He has a new phone? Set it up here, with him. It opens with the PIN he has. Where two phones open his page already, the one he has not used for longer stops."
  : "He is 18, so he needs no parent for this. If he has no email address, set up his phone here: he opens his page with it and a PIN he chooses himself.");
/** @param {any} e */
export const officeWords = (e) => (e?.status == null ? NO_SIGNAL : OFFICES[e.code] ?? "That did not go through. Nothing was changed. Try again.");
export const HE_IS_HERE = "He is here with me, with his phone. The record keeps that you said so.";
/** @param {boolean} second */
export const LET_HIM = (second) => "He chooses it on his own phone now, within ten minutes. You don't see it. "
  + (second ? "No parent of his on SCRBRD can be told, so a second person at the school says yes on Today before it works." : "His parents have been told that you did this, and when.");

/** His first PIN, where no parent of his is on SCRBRD to choose it with him. @param {boolean} opened */
export const LET_HIM_FIRST = (opened) => `He chooses it on his own phone now, within ten minutes. You don't see it.${opened ? "" : " His page opens when a second person at the school has said yes too."}`;
/** The office's sheet, before he has a PIN. @param {boolean} opened */
export const NO_PIN_YET = (opened) => `He has set up his phone and has no PIN yet. No parent of his on SCRBRD can choose it with him, so he chooses it here.${opened ? "" : " His page opens once the signed form is recorded and a second person at the school has said yes."}`;

/** m:ss left. @param {number} ms */
export function countdown(ms) { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }
