import { useEffect, useState } from "react";
import { api, signedIn } from "../../lib/api.js";
import { boardsWords, saToday } from "../../lib/boarding.js";
import { useFeatures } from "../../lib/features.js";
import { Line } from "./parts.jsx";

/**
 * "He boards at Clark House", to his own family and to him (BOARDING_HOUSE.md
 * slice 1, db/233). Who may read it is my_boarding()'s: her own link, live and
 * agreed, or his own sign-in. Nothing is asked for, or drawn, unless the school
 * has boarding on, and a boy who does not board draws nothing: no "day boy".
 * Wrong? The office puts it right, and the line says so.
 */
export function BoardsAt({ playerId, self = false }) {
  const { features } = useFeatures();
  const on = signedIn() && features?.boarding === true;
  const [rows, setRows] = useState(/** @type {any[]} */ ([]));
  useEffect(() => {
    if (!on) return undefined;
    let off = false;
    api("/api/boarding/mine").then((r) => { if (!off) setRows(r?.rows ?? []); }).catch(() => {});
    return () => { off = true; };
  }, [on, playerId]);
  const his = on ? rows.filter((r) => r.playerId === playerId) : [];
  if (!his.length) return null;
  return (
    <div data-testid={`boards-at-${playerId}`}>
      {his.map((b) => <Line key={b.from}>{boardsWords(b, saToday(), self)}</Line>)}
      <Line quiet>Only {self ? "you, your parents" : "his family"} and the school office see this. If it is wrong, tell the office.</Line>
    </div>
  );
}
