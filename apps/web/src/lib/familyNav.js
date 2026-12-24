/**
 * From Squad's "Add his parent now?" to a new row on the family list, already
 * filled with the boy just added (Kameel, 17 Dec 2026). The note is left here
 * and the People page's family list takes it when it mounts, as
 * lib/cockpitNav.js does for the Match Centre. In memory only: a reload
 * forgets it, which is right.
 */
/** @typedef {{ id: string, name: string, team: string | null, school: string }} ListedChild */
/** @type {ListedChild | null} */
let pending = null;

/** @param {ListedChild} child */
export function requestFamilyRow(child) { pending = child; }

/** The child waiting for a row at this school, without taking him. @param {string} school */
export const peekFamilyRow = (school) => (pending?.school === school ? pending : null);

/** The note has been acted on. */
export function clearFamilyRow() { pending = null; }
