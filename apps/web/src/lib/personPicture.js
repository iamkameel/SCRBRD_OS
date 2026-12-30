/**
 * WHOSE PICTURE, AND WHICH (Kameel, 30 Dec 2026: "a profile Pic section"; before that, "illustrated first", and
 * "easily replaced by photos like a template"). A person's picture is one of our own drawings of a cricketer on a colour.
 * Nobody's real face, no school's crest. A photo later is one more shape of the same answer, { photo }, in the same frame
 * (ui/personPicture.jsx), and only by the consent rules of docs/design/NEWSFEED.md and docs/policy/PUBLIC_DATA.md.
 *
 * Kept on this phone for now, by whose it is. To follow him to another phone it needs a table, person_picture:
 *   person_id  uuid primary key references app_user (id) on delete cascade
 *   drawing    text not null, checked against the ids below, or 'initials'
 *   ground     text not null, checked against GROUNDS' ids
 *   updated_at timestamptz not null default now()
 * written by himself alone (person_id = app_user_id(), never under a pad's credential or a support hour), and read by
 * whoever may already open his page. No file, no upload and nothing public.
 */

/** Where the head and shoulders are in each drawing (ui/pageBand.jsx's file): the middle of a square, and its side, in the file's own pixels. */
export const CRICKETERS = Object.freeze([
  { id: "opener", from: "analytics", x: 74, y: 138, s: 208, words: "Batter in a helmet, bat swinging" },
  { id: "driver", from: "skills", x: 244, y: 128, s: 196, words: "Batter in a helmet, bat up" },
  { id: "sweeper", from: "matches", x: 128, y: 122, s: 164, words: "Batter in an open helmet" },
  { id: "six", from: "team", x: 334, y: 74, s: 160, words: "Batter looking up" },
  { id: "bowler", from: "competitions", x: 246, y: 160, s: 204, words: "Bowler, arm up" },
  { id: "keeper", from: "calendar", x: 200, y: 116, s: 184, words: "Wicketkeeper" },
  { id: "diver", from: "training", x: 256, y: 72, s: 166, words: "Fielder in a cap, diving" },
  { id: "cap", from: "toss", x: 172, y: 184, s: 216, words: "Captain in a cap" },
  { id: "fielder", from: "toss", x: 570, y: 184, s: 208, words: "Fielder, no hat" },
  { id: "drinks", from: "drinks", x: 132, y: 98, s: 196, words: "Twelfth man with a drink" },
  { id: "kneeler", from: "family", x: 168, y: 162, s: 184, words: "Batter down on one knee" },
  { id: "coach", from: "coaching", x: 88, y: 84, s: 180, words: "Coach in a cap", adult: true },
  { id: "umpire", from: "officials", x: 168, y: 150, s: 206, words: "Umpire in a white hat", adult: true },
  { id: "scorer", from: "scorer", x: 352, y: 96, s: 228, words: "Scorer in a sun hat", adult: true },
  { id: "keeperofgrounds", from: "groundstaff", x: 424, y: 82, s: 182, words: "Groundskeeper in a sun hat", adult: true },
]);

/** The colours behind it, by name: a picture's own, the same by night and by day. */
export const GROUNDS = Object.freeze([["gold", "Gold"], ["sky", "Sky blue"], ["cream", "Cream"], ["clay", "Clay"], ["night", "Night blue"], ["pitch", "Pitch green"]].map(([id, name]) => ({ id, name })));

/** The drawing a cricketer is cut from: the same one stands on his banner, so the face in the frame and the figure beside it are one person. Null for his initials. @param {string | null | undefined} drawing */
export const sceneOf = (drawing) => CRICKETERS.find((c) => c.id === drawing)?.from ?? null;
/** What he has until he chooses: the cricketer his page opens with (lib/myWork.js pictureOfPlayer), gold for a batter and blue for a bowler. @param {string | null | undefined} plays */
export const pictureByPlay = (plays) => (/keep/i.test(plays ?? "") ? { drawing: "keeper", ground: "cream" } : /all/i.test(plays ?? "") ? { drawing: "sweeper", ground: "gold" } : /bowl/i.test(plays ?? "") ? { drawing: "bowler", ground: "sky" } : { drawing: "driver", ground: "gold" });
/** ...and an adult's, by the drawing his page already opens with (lib/myWork.js pictureFor). @param {string} scene */
export const pictureByScene = (scene) => ({ drawing: { coaching: "coach", officials: "umpire", scorer: "scorer", groundstaff: "keeperofgrounds" }[scene] ?? "initials", ground: { officials: "sky", scorer: "cream", groundstaff: "clay" }[scene] ?? "gold" });

const KEY = (/** @type {string} */ id) => `scrbrd.picture.${id}`;
/** A choice as it was kept, or null: one this version does not draw is no choice. @param {any} v */
export function goodPicture(v) {
  if (!v || typeof v !== "object") return null;
  const drawn = v.drawing === "initials" || CRICKETERS.some((c) => c.id === v.drawing);
  return drawn && GROUNDS.some((g) => g.id === v.ground) ? { drawing: v.drawing, ground: v.ground } : null;
}
/** @param {string | null | undefined} id */
export function keptPicture(id) {
  if (!id) return null;
  try { return goodPicture(JSON.parse(globalThis.localStorage?.getItem(KEY(id)) ?? "null")); } catch { return null; }
}
/** False where this phone would not keep it. @param {string} id @param {{ drawing: string, ground: string }} picture */
export function keepPicture(id, picture) {
  try { globalThis.localStorage.setItem(KEY(id), JSON.stringify(picture)); return true; } catch { return false; }
}
