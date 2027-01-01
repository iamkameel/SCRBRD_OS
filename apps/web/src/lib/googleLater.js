/**
 * A Google account added later (db/267, docs/design/BOY_NO_EMAIL.md 1.6): what
 * his page says of it, and what his parents are asked. Under eighteen it opens
 * nothing until a parent says yes to the whole address, and his PIN goes on
 * working all the while.
 *
 * Pure. The screens are views/myGoogle.jsx and views/family/googleAsk.jsx.
 */
import { dayOf } from "./ownSignin.js";

export const GOOGLE_ADD = {
  grown: "It opens your page beside your PIN. You are 18, so nobody else is asked.",
  child: "Your parents are asked first. It opens nothing until one of them says yes to it. Your PIN goes on working.",
};
/** @param {{ address: string, on: string, linked: boolean }} g */
export const googleStands = (g) => (g.linked
  ? { title: "Google opens your page too", line: "Your PIN goes on working on this phone." }
  : { title: "Waiting for your parent", line: `You added it on ${dayOf(g.on)}. It opens nothing until one of your parents says yes to it, under Family. Your PIN goes on working.` });

/** @type {Record<string, string>} */
const NO = {
  identity_in_use: "That Google account is somebody's already. Use one of your own.",
  google_already: "You have added a Google account already.",
  already_linked: "That Google account opens your page already.",
  no_parent_here: "There is no parent here to ask yet. Go to the school office.",
  sent_too_often: "You have asked four times today. Try again tomorrow.",
  google_again: "That Google sign-in did not go through. Try it again.",
  google_off: "Google can't be added just now.",
  pin_required: "Type your PIN first.",
  pin_choose: "The school office is letting you choose a PIN. Open SCRBRD again, and it asks you for it.",
  no_phone_account: "This page does not open with a PIN.",
  page_closed: "Your own page is closed just now. Ask a parent, or the school office.",
};
/** Why it was not added. @param {{ status?: number | null, reason?: string, tries?: number | null }} r */
export const googleNo = (r) => (r.reason === "pin_wrong" ? `That is not your PIN. ${r.tries === 1 ? "1 go" : `${r.tries} goes`} left.`
  : NO[r.reason ?? ""] ?? (r.status == null ? "Could not reach SCRBRD. Check your signal and try again." : "That did not go through, and nothing was added. Try again."));

/** What his parent is asked. @param {{ address: string, askedOn: string }} r @param {string} name */
export const googleAsked = (r, name) => ({ title: `Is ${r.address} ${name}'s own Google account?`,
  line: `He added it on his phone, with his PIN, on ${dayOf(r.askedOn)}. Look at his phone, or ask him, and check the whole address. If you say yes, whoever can open that account can open his page.` });
/** @param {string} name @param {boolean} yes */
export const googleSaid = (name, yes) => (yes ? `You said yes. ${name} can open his page with that Google account now, and with his PIN as before.`
  : `That account opens nothing. ${name}'s PIN goes on working.`);
/** @param {any} e */
export const googleSaidNo = (e) => (e?.reason === "identity_in_use" ? "That Google account is somebody else's now, so it was not added. Ask him to add another one."
  : e?.code === "not_permitted" ? "That has been answered already, or he took it back. Nothing more is needed." : e?.status == null ? "Could not reach SCRBRD. Check your signal and try again." : "That did not go through. Try again.");
