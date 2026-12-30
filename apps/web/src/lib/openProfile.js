import { createContext } from "react";
/**
 * A boy's whole page, opened from anywhere he is named: which of the shell's screens this reader reaches, and how to
 * go to one. The shell gives it (App.jsx); views/me/quick.jsx decides from it, and offers nothing to a reader who
 * could not already open that page from the menu. The page asks its own reads, as ever.
 * @type {import("react").Context<{ reach: string[], go: (page: string) => void, player: (id: string) => void } | null>}
 */
export const ProfileDoor = createContext(/** @type {any} */ (null));
