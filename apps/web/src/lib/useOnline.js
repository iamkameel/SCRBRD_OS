import { useEffect, useState } from "react";

/**
 * The phone's own word on its signal; a phone that cannot say is taken as
 * online. Shared by the guardian's terms (views/family/terms.jsx) and the
 * load chips' "the last read, at" line (redesign slice 19).
 * @returns {boolean}
 */
export function useOnline() {
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine !== false);
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  return online;
}
