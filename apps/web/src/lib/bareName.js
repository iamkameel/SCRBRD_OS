/** The name alone, without the mark lib/nameApart.js puts after it: for initials, for a sentence that carries no mark, and for the office to edit. @param {unknown} name */
export const bareName = (name) => String(name ?? "").replace(/\u00a0\([^()]*\)$/, "");
