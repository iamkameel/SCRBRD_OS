/**
 * A BOY'S PAGE FOR THE STAFF WHO MAY OPEN HIM (Profiles, /app/players/<id>; Kameel, 30 Dec 2026): the page he and his
 * family have (views/me/career.jsx), his banner, his board and his story, with what a member of staff needs of him
 * under the board: his side's next fixture and his answer, his load this week, and the two things that can be done.
 * His coach's score for each skill is with his skills, and what the school keeps about him is the last part.
 *
 * IT SHOWS NO READER ANYTHING NEW. Every row is one this reader's own reads already gave him: the career page asks
 * under its own rules, and the parts the host hands in (`about`, `files`) are drawn only for a reader the host found may
 * read them. A part behind a tap asks for nothing until it is opened; a read of his conduct or a note is logged then.
 */
import { useState } from "react";
import { T } from "../../design/tokens.js";
import { useFeatures } from "../../lib/features.js";
import { mayReadLoad } from "../../lib/loadChip.js";
import { readStateFor } from "../../lib/readState.js";
import { profile } from "../../lib/session.js";
import { skillGroups } from "../../lib/playerPage.js";
import { Card, Line } from "../family/parts.jsx";
import { FitnessTests, useFitness } from "../family/fitness.jsx";
import { CareerPage } from "../me/career.jsx";
import { Fold } from "../me/fold.jsx";
import { Actions, NextFixture, SkillScores, WeekLoad, useNextFixture } from "./player.jsx";

/** One thing the school keeps about him, behind a tap. */
function File({ testid, words, children }) {
  const [open, setOpen] = useState(false);
  return <Fold open={open} onToggle={() => setOpen(!open)} testid={testid} words={words}>{children}</Fold>;
}

/** His fitness tests (db/268), behind a tap: a member of staff's look at them is written down, so none is asked for until it is meant. */
function Fitness({ role, playerId }) {
  const fitness = useFitness(role, playerId);
  if (fitness.shown) return <FitnessTests fitness={fitness}/>;
  return <Card testid="fitness-not-yours"><Line quiet>{fitness.read.loading ? "Reading his fitness tests…" : "His fitness tests aren't yours to read."}</Line></Card>;
}

/**
 * @param {{ player: any, role: string, skills: any, skillsRead: any, mayReadSkills: boolean, onRetrySkills: () => void, seesFitness: boolean, teams: string[],
 *   onChanged: () => void, onLeft: () => void, onOpenMatch: ((id: string) => void) | null,
 *   about: { rows: [string, import("react").ReactNode][], note: string | null, injury: import("react").ReactNode },
 *   files: { id: string, words: string, body: import("react").ReactNode }[] }} p
 */
export default function BoyPage({ player: p, role, skills, skillsRead, mayReadSkills, onRetrySkills, seesFitness, teams, onChanged, onLeft, onOpenMatch, about, files }) {
  const [nonce, setNonce] = useState(0);
  const on = useNextFixture(p, role, nonce);
  const groups = mayReadSkills ? skillGroups(skills) : [];
  const said = readStateFor(skillsRead, groups, { what: "skills assessments", mayRead: mayReadSkills });
  const { features } = useFeatures();
  // Drawn for his own side's staff who may read them, where the school has them on; the server decides each row again.
  const tests = features.fitness_tests === true && mayReadLoad(profile()?.assignments, p.school, p.team, "wellness.read");
  const now = (
    <section data-testid="boy-now" aria-label="His next fixture" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.md, background: T.surface.raised, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.lg, padding: `0 ${T.space.lg} ${T.space.lg}` }}>
      <NextFixture on={on}/>
      {seesFitness && p.fitness && <p data-testid="player-page-fitness" style={{ ...T.role.body, color: T.content.primary, margin: 0 }}>{String(p.fitness)[0].toUpperCase() + String(p.fitness).slice(1)}</p>}
      <WeekLoad on={on}/>
      <Actions player={p} role={role} teams={teams} onChanged={() => { onChanged(); setNonce((n) => n + 1); }} onRenamed={onChanged} onLeft={onLeft}/>
    </section>
  );
  const kept = (
    <>
      {(about.rows.length > 0 || about.note || about.injury) && (
        <Card testid="boy-about">
          {about.note && <p style={{ ...T.role.body, color: T.content.primary, margin: 0 }}>{about.note}</p>}
          <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "minmax(0, 1fr)" }}>
            {about.rows.map(([k, v], i) => (
              <div key={k} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: `0 ${T.space.md}`, padding: `${T.space.sm} 0`, borderTop: i ? `1px solid ${T.line.subtle}` : "none" }}>
                <dt style={{ ...T.role.body, color: T.content.secondary }}>{k}</dt>
                <dd style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, margin: 0, overflowWrap: "anywhere" }}>{v}</dd>
              </div>))}
          </dl>
          {about.injury}
        </Card>
      )}
      {files.map((f) => <File key={f.id} testid={f.id} words={f.words}>{f.body}</File>)}
    </>
  );
  return (
    <article data-testid="player-page" data-form="page" aria-label={p.name} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.md, width: "100%", maxWidth: "720px", minWidth: 0, margin: "0 auto" }}>
      <CareerPage boy={p} role={role} captain={p.cap === "c" ? "Captain" : p.cap ? "Vice-captain" : null} onOpenMatch={onOpenMatch} now={now}
        skills={mayReadSkills ? <Card testid="player-page-skills" label={groups.length ? "Each skill" : undefined}><SkillScores groups={groups} said={said} onRetry={onRetrySkills}/></Card> : null}
        more={[...(tests ? [/** @type {[string, string, string, import("react").ReactNode]} */ (["fitness", "Fitness", "Fitness tests",
          <File key="f" testid="boy-fitness" words="Each test he has done, and the day."><Fitness role={role} playerId={p.id}/></File>])] : []),
          ["about", "About him", "About him", kept]]}/>
    </article>
  );
}
