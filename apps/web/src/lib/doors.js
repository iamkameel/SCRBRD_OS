/**
 * The home page's ways to sign up (/app?door=…), each naming what the person
 * came for: which heading the sign-in page has, and which part of the
 * no-school screen opens after it. A hint and nothing more: it grants nothing.
 *   signup  Sign up · school  Sign up your school · parent  My child plays
 */
export const DOORS = Object.freeze(["signup", "parent", "school"]);

/** The door in an address's query, or null. @param {string} search */
export function doorIn(search) {
  const d = new URLSearchParams(search).get("door");
  return d !== null && DOORS.includes(d) ? d : null;
}
