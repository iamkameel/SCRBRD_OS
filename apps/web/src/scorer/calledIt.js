/**
 * A name typed on the pad, against the boys of that name already in the innings
 * (Kameel, 24 Dec 2026: two boys of one name are two). Pure, and fetched with
 * the pad (whichName.jsx asks).
 */
import { bareName } from "../lib/nameApart.js";

/** The people in a list a typed name might be: the name alone, whatever the case. @template {{id: string, name: string}} P @param {string} name @param {P[]} people @returns {P[]} */
export const calledIt = (name, people) => {
  const n = bareName(name.trim()).toLowerCase();
  return people.filter((p, i) => bareName(p.name).toLowerCase() === n && people.findIndex((o) => o.id === p.id) === i);
};

/** The next boy of a name typed on the pad, where a typed name is all he is known by: "A Botha (2)". @param {string} name @param {{id: string, name: string}[]} people */
export const nextCalledIt = (name, people) => {
  let n = 2;
  while (people.some((p) => p.id === `${name}\u00a0(${n})`)) n += 1;
  return `${name}\u00a0(${n})`;
};
