/**
 * SCRBRD — the boarding house's words and its pasted list (BOARDING_HOUSE.md
 * slice 1, db/233). Every decision is the database's; this reads a list the
 * office pastes, and says what came back. A leaf: no screen imports it but
 * views/boarding.jsx and views/family/boards.jsx.
 */
import { longDate } from "./linkWords.js";

export const KINDS = Object.freeze([{ value: "full", label: "Full boarder" }, { value: "weekly", label: "Weekly boarder" }]);

/** Today where the school is, as YYYY-MM-DD. */
export const saToday = (now = new Date()) => now.toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
/** A time on the school's clock: "07:15", or "" for none. @param {string | null | undefined} iso */
export const saTime = (iso) => (iso ? new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" }) : "");
/** Saturday or Sunday: a weekly boarder is home unless the house says he is in (Q13). @param {string} day */
export const isWeekend = (day) => [0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay());

/** One place, in words, for the office. @param {{ kind: string, from: string, until: string | null, state: string }} b */
export const placeWords = (b) => [b.kind === "weekly" ? "Weekly" : "Full",
  b.state === "to_come" ? `from ${longDate(b.from)}` : `since ${longDate(b.from)}`,
  b.until ? `${b.state === "ended" ? "stopped" : "stops"} ${longDate(b.until)}` : null].filter(Boolean).join(" · ");

/**
 * One place, for his family or for him: "He boards at Clark House."
 * @param {{ house: string, kind: string, from: string, until: string | null }} b @param {string} today @param {boolean} self
 */
export function boardsWords(b, today, self = false) {
  const who = self ? "You board" : "He boards";
  const at = `${who} at ${b.house}${b.kind === "weekly" ? ", as a weekly boarder" : ""}`;
  return `${at}${b.from > today ? ` from ${longDate(b.from)}` : ""}${b.until ? ` until ${longDate(b.until)}` : ""}.`;
}

const plain = (/** @type {unknown} */ s) => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const KIND_OF = { full: "full", "full boarder": "full", f: "full", weekly: "weekly", "weekly boarder": "weekly", w: "weekly" };
const HEADS = new Set(["name", "boy", "pupil", "full name", "learner"]);

/**
 * The office's own list, one boy a line: his name, his house, and full or
 * weekly, as pasted from a spreadsheet (tabs) or typed (commas). A boy is found
 * by his whole name on the school's own roster; one it cannot tell is said,
 * never guessed. `side` splits two boys of one name when a fourth column gives it.
 * @param {string} text @param {{ id: string, name: string, team?: string }[]} players @param {string} from
 */
export function readList(text, players, from) {
  const rows = [];
  String(text ?? "").split(/\r\n|\r|\n/).forEach((raw, i) => {
    if (!raw.trim()) return;
    const cells = raw.split(raw.includes("\t") ? "\t" : raw.includes(";") ? ";" : ",").map((c) => c.trim().replace(/^"|"$/g, "").trim());
    if (i === 0 && HEADS.has(plain(cells[0]))) return;
    const [name, house = "", kind = "", side = ""] = cells;
    const same = players.filter((p) => plain(p.name) === plain(name) && (!side || plain(p.team) === plain(side)));
    const k = plain(kind) === "" ? "full" : KIND_OF[/** @type {keyof typeof KIND_OF} */ (plain(kind))] ?? "";
    rows.push({ line: i + 1, name, house, kind: k, from, playerId: same.length === 1 ? same[0].id : "",
      problem: same.length === 0 ? "No boy of that name is on your school's list."
        : same.length > 1 ? "Two boys have that name. Put his side in a fourth column, or add him on his own."
        : !house ? "Say which house." : !k ? "Write full or weekly after the house." : null });
  });
  return rows;
}
