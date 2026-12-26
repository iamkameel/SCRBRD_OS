/**
 * A school asked for becomes a school (db/241), in words.
 *
 * Kameel, 26 Dec 2026: "Only you, with your phone's second step, after you
 * tick that you've phoned the school. You name its first office person."
 * The pure half of views/schoolAccept.jsx: what the owner fills in, what is
 * missing, and every sentence the server's refusals become.
 */

/** As db/241 has them. */
export const PROVINCES = Object.freeze(["Eastern Cape", "Free State", "Gauteng", "KwaZulu-Natal", "Limpopo", "Mpumalanga", "North West", "Northern Cape", "Western Cape"]);

export const PHONE_WORDS = "Find the number yourself: the school's own website, or a directory. Don't use one from the request or from the person who asked. Anybody could have written that.";
export const PHONED_LABEL = "I have phoned the school on this number, and it wants to be on SCRBRD.";
export const PHONED_KEPT = "Your name, the time and this number are kept.";
export const OFFICE_WORDS = "The person the school named when you rang. They let everybody else in, so be sure of the address.";
/** What db/241 starts a school with. */
export const STARTS_WORDS = "It starts closed. Nothing of it is public, no pupil's name shows without his family's yes, and and everything it can do without is off until you grant it on Modules: broadcast, scouting, the lift club, boarding and more. Nothing is copied from another school.";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const digits = (/** @type {string} */ s) => s.replace(/[^0-9]/g, "").length;

/** @typedef {{ name: string, province: string, number: string, phoned: boolean, officeName: string, officeEmail: string }} Draft */

/** The first thing still to do, as the server would say it; null when it can be sent. @param {Draft} f @returns {string | null} */
export function stillToAdd(f) {
  if (f.name.trim().length < 2) return "name_required";
  if (!PROVINCES.includes(f.province)) return "province_required";
  if (digits(f.number) < 9 || !/^[+0-9][0-9 ()-]*$/.test(f.number.trim())) return "number_required";
  if (!f.phoned) return "phone_first";
  if (f.officeName.trim().length < 2) return "office_name_required";
  if (!EMAIL.test(f.officeEmail.trim())) return "email_invalid";
  return null;
}

/** @type {Record<string, string>} */
const WORDS = {
  name_required: "Type the school's name, as the school writes it.",
  name_letters: "One of the letters in that name is not from our alphabet, though it may look right. Clear it, and type the name yourself.",
  refused: "SCRBRD could not open an account for that address. Nothing was added. Check it, or ask the school for another.",
  account_here: "That address already has a SCRBRD account. Look at the name on it before you go on.",
  province_required: "Choose the school's province.",
  number_required: "Type the number you rang, with its area code.",
  phone_first: "Phone the school first, then tick that you have.",
  office_name_required: "Type the office person's name.",
  email_invalid: "Type the office person's email address.",
  pass_first: "Touch your own phone first, then press it again.",
  not_confirmed: "Set up and confirm your own phone first: your name, Settings, Your phone. Nothing was added.",
  not_permitted: "Only the owner adds a school, signed in as himself. Nothing was added.",
  no_such_request: "That request is not on the record.",
  own_request: "That is your own request. Somebody else at SCRBRD answers it.",
  already_decided: "That request was already answered. Nothing was added.",
  lapsed: "That request waited 90 days and closed. The person can ask again.",
  account_barred: "That address belongs to an account that can't run a school's office. Ask the school for another person. Nothing was added.",
  email_belongs_to_another_school: "That address already belongs to somebody at another school. Ask the school for another address. Nothing was added.",
  not_yourself: "That is your own address. Name somebody at the school. Nothing was added.",
  seems_here: "This school may be on SCRBRD already. Look at the name below.",
};

/** @param {any} e */
export const acceptWords = (e) => (e?.status == null ? "Could not reach SCRBRD. If you had already pressed it, look below: a school that was added shows there. Pressing again never adds it twice."
  : WORDS[e?.code] ?? "Nothing was added. Try again in a moment.");
/** @param {string} code */
export const fieldWords = (code) => WORDS[code] ?? "";

/** What the owner reads once it is there. @param {{ schoolName: string, officeName: string, already?: boolean, ownSignin?: boolean }} r */
export function addedWords(r) {
  if (r.already) return `${r.schoolName} was added already, with ${r.officeName} as its first office person. Nothing was added twice.`;
  const next = r.ownSignin ? `${r.officeName} has a sign-in already: tell them to sign in as they always do.`
    : `Give ${r.officeName} the code: they type it with their address on the sign-in screen, where it says Sign-in code.`;
  return `${r.schoolName} is added. The person who asked can find it and ask to join. ${next}`;
}

const same = (/** @type {string} */ a, /** @type {string} */ b) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();
/** Whose account the address is, and where the name differs from the one typed. @param {string} typed @param {string} on */
export const accountWords = (typed, on) => (same(typed, on) ? `The account is in the name ${on}. Is that the person the school named?`
  : `The names differ. You typed ${typed.trim()}. The account is in the name ${on}. Is ${on} the person the school named? If not, check the address: this person would run the school's office.`);

/** Beside a school whose office has not signed in yet. */
export const NO_DSO = "No safeguarding officer is named yet. Ask the school who it is.";
export const MISTAKE = "Put a wrong address right on People, or name another person there. Added by mistake? End the person's role on People: the school stays, empty, and its name stays in the list people join from.";

/** Whether the code still works. @param {{ codeUntil: string | null, ownSignin: boolean }} s @param {(iso: string) => string} when */
export const codeWords = (s, when) => (s.ownSignin ? "They sign in as they always do." : s.codeUntil ? `Their code works until ${when(s.codeUntil)}.` : "Their code has run out. Ring them and give them a new one.");
