/**
 * SCRBRD — the ways a person signs in, and the office's claims list
 * (SCRBRD-140 §3.4, §3.7). The pure half of Me → "Ways to sign in" and of the
 * People tab's Claims list: what a row says, and what a refusal is called.
 *
 * Both lists come from the governed read path (my_sign_ins, sign_in_claims) and
 * never carry the provider's uid; nothing here could show one.
 */

const PROVIDER = { "google.com": "Google", "microsoft.com": "Microsoft", "emailLink": "An emailed link" };

/** How a sign-in came to be on the account, in the person's words. */
export const HOW_WORDS = Object.freeze({
  new_account: "Made this account",
  office_confirmed: "Confirmed by your school",
  code: "Added after a code from your school office",
  self_added: "Added by you",
  register: "From your school's staff list",
});

/** @param {string | null | undefined} t */
const day = (t) => (t ? new Date(t).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" }) : null);

/**
 * A sign-in row as the screen reads it.
 * @param {{ id: string, provider: string, email_at_link: string, linked_at: string, linked_how: string, last_sign_in_at?: string | null, revoked_at?: string | null }} r
 * @param {string | null | undefined} [accountEmail]  the address the school enrolled the account under
 */
export function describeSignIn(r, accountEmail = null) {
  const email = r.email_at_link ?? "";
  return {
    id: r.id,
    provider: PROVIDER[r.provider] ?? "Another account",
    email,
    live: !r.revoked_at,
    added: day(r.linked_at),
    lastUsed: day(r.last_sign_in_at),
    removed: day(r.revoked_at),
    how: HOW_WORDS[r.linked_how] ?? null,
    // §3.5: Google's address may differ from the one the school holds. Said, not acted on.
    differs: !!accountEmail && email.toLowerCase() !== String(accountEmail).toLowerCase(),
  };
}

/** Live ones first, newest first within each. @param {any[]} rows */
export function ordered(rows) {
  return [...rows].sort((a, b) => (!!a.revoked_at - !!b.revoked_at) || String(b.linked_at).localeCompare(String(a.linked_at)));
}

/**
 * Removing this one would leave no Google sign-in. Not a refusal (the school
 * office can always issue a code, §3.6); a sentence for the person to read first.
 * @param {any[]} rows @param {string} id
 */
export function isLastLive(rows, id) {
  const live = rows.filter((r) => !r.revoked_at);
  return live.length === 1 && live[0].id === id;
}

/** The server's refusals have their own sentence (`detail`); these are for the ones it cannot give. */
export const SIGN_IN_WORDS = Object.freeze({
  unreachable: "Could not reach SCRBRD. Check your connection and try again; nothing was changed.",
  refused: "That was not done. Nothing was changed.",
  unread: "How they sign in could not be read just now. Close this and try again.",
});

/** @param {any} e @param {"unread" | null} [otherwise]  what to say of a read, which changes nothing */
export function signInWords(e, otherwise = null) {
  if (e?.detail) return e.detail;
  if (otherwise) return SIGN_IN_WORDS[otherwise];
  if (e?.status === undefined || e?.status === null) return SIGN_IN_WORDS.unreachable;
  return SIGN_IN_WORDS.refused;
}

/** Somebody else's sign-in, on People: since when, and how it came to be. @param {ReturnType<typeof describeSignIn>} d */
export const accountSignInLine = (d) => [d.live ? d.added && `Since ${d.added}` : `Removed ${d.removed}`,
  d.live && (d.lastUsed ? `last used ${d.lastUsed}` : "not used yet")].filter(Boolean).join(" · ");

/**
 * What removing somebody's sign-in does, said before the tap. The Google account
 * stays shut out (db/81 auth_identity_sign_in()), and a parent is never given a
 * code (db/198), so her way back is another address on the family list.
 * @param {string} name @param {{ last: boolean, parent: boolean }} p
 */
export const removeSignInWords = (name, { last, parent }) =>
  `This signs ${name} out everywhere, on every device, and they are told. This Google account can't open their account again.`
  + (!last ? "" : parent ? " To let them back in, add another Google address of theirs to the family list. The principal is told, and somebody other than you lets the new one in." : " To let them back in, issue them a sign-in code.");

/**
 * What there is to judge a waiting sign-in by (db/215): whose parent, who listed
 * her and when, and whether Google has opened the account before.
 * @param {any} c @returns {string[]}
 */
export function claimFacts(c) {
  const lines = [], boys = /** @type {{ name: string, side: string | null }[]} */ (c.boys ?? []);
  if (c.parent && boys.length) {
    const said = boys.map((b) => (b.side ? `${b.name} (${b.side})` : b.name));
    lines.push(`${c.asking ? "Asks to be linked to" : "Linked to"} ${said.length > 1 ? `${said.slice(0, -1).join(", ")} and ${said.at(-1)}` : said[0]}`);
  }
  if (c.listed_by) lines.push(`Listed by ${c.listed_by}${c.listed_on ? ` on ${day(c.listed_on)}` : ""}`);
  if (c.google === "first") lines.push(c.parent ? "This would be her first sign-in" : "No Google account has opened this account before");
  if (c.google === "has") lines.push("Another Google account already opens this account");
  if (c.google === "removed") lines.push(`The Google account that opened this account before was removed${c.removed_by ? ` by ${c.removed_by}` : ""}${c.removed_on ? ` on ${day(c.removed_on)}` : ""}`);
  return lines;
}

/**
 * The claims list: one line a person at the office reads.
 * @param {{ id: string, user_id: string, account_name: string, account_email: string, account_active: boolean, presented_email: string, provider: string, requested_at: string, last_requested_at?: string | null, parent?: boolean | null, withheld?: string | null, asking?: boolean | null, boys?: { name: string, side: string | null }[] | null, listed_by?: string | null, listed_on?: string | null, google?: string | null, removed_by?: string | null, removed_on?: string | null }} c
 */
export function describeClaim(c) {
  return {
    id: c.id,
    userId: c.user_id,
    name: c.account_name,
    enrolledAs: c.account_email,
    google: c.presented_email,
    provider: PROVIDER[c.provider] ?? "Another account",
    asked: day(c.requested_at),
    askedAgain: c.last_requested_at && c.last_requested_at !== c.requested_at ? day(c.last_requested_at) : null,
    // A deactivated account is the office's to look at harder (§3.3).
    inactive: c.account_active === false,
    // A pupil's addresses are shown to the school office and the principal
    // alone (db/118), and the claim is theirs to answer (db/122 §1d). A row
    // that came without them is one this reader may read and not answer, and
    // two blanks are not "the same address".
    addressesWithheld: c.account_email == null || c.presented_email == null,
    // A parent's: never given a code (db/198).
    parent: c.parent === true,
    facts: claimFacts(c),
    // db/215: why this reader does not answer her, in words; null where she may.
    heldBack: c.withheld ? CLAIM_HELD_BACK[c.withheld] ?? CLAIM_HELD_BACK.guardian_link_yours : null,
    // db/215: he removed a member of staff's or a pupil's last one: not his to confirm, still his to decline or give a code.
    otherConfirms: c.withheld === "sign_in_removed_by_you" && c.parent !== true,
    // A different address is worth a second look. The same one is the usual case.
    sameAddress: c.account_email != null && c.presented_email != null
      && String(c.account_email).toLowerCase() === String(c.presented_email).toLowerCase(),
  };
}

/** Said on a claim this reader may read but not answer (db/122 §1d). */
export const CLAIM_WITHHELD = "This is a pupil's account. Its addresses are shown to the school office and the principal, and they answer this request.";

/** Said on a parent's claim to somebody who may answer the school's others (db/215): the server's own sentences. @type {Record<string, string>} */
export const CLAIM_HELD_BACK = Object.freeze({
  guardian_link_yours: "You listed this parent, so somebody else lets her in: the principal, the director of sport or a colleague at the office.",
  guardian_address_yours: "You corrected this parent's email address, so somebody else lets her in: the principal, the director of sport or a colleague at the office.",
  sign_in_removed_by_you: "You removed a sign-in from this account, so somebody else confirms the next one: a colleague at the office or, for a parent, the principal or the director of sport.",
  guardian_own_family: "This parent is linked to your own child, so you don't answer for them. Ask somebody who isn't family: a colleague at the office, the principal or the director of sport.",
});

/** The claims this reader can answer: what the People tab counts. @param {any[]} rows */
export const claimsToAnswer = (rows) => rows.filter((c) => !c.withheld);

/** What the office is told after it acts on a claim. */
export const CLAIM_DONE = Object.freeze({
  confirmed: "Confirmed. Their next Google sign-in opens that account.",
  declined: "Declined. That Google account is not linked to the account. If they try again, you are asked again.",
});
