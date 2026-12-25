import { useEffect, useState } from "react";
import { T } from "../design/tokens.js";
import { readShared } from "../lib/api.js";
import { telHref } from "../lib/contactParent.js";

/** The number the school's union publishes for safeguarding (db/213): 44px to tap, and drawn only when there is one. */
export function UnionNumber({ name, phone }) {
  return (
    <p style={{ fontFamily: T.type.body, fontSize: "13px", lineHeight: 1.5, color: T.content.secondary }} data-testid="sg-union-phone">
      If this can't wait, ring {name} on{" "}
      <a href={telHref(phone) ?? undefined} style={{ display: "inline-flex", alignItems: "center", minHeight: "44px", whiteSpace: "nowrap",
                                                     color: T.content.primary, fontWeight: 600 }}>{phone}</a>
    </p>
  );
}

/** The same, for a safeguarding officer at a screen kept shut: her own school's union, asked for only here. */
export default function UnionNumberHere() {
  const [at, setAt] = useState(/** @type {any} */ (null));
  useEffect(() => {
    let off = false;
    readShared("/api/safeguarding/contacts").then((r) => { if (!off) setAt(r?.rows?.find((/** @type {any} */ c) => c.unionPhone) ?? null); }, () => {});
    return () => { off = true; };
  }, []);
  return at && <UnionNumber name={at.unionName} phone={at.unionPhone}/>;
}
