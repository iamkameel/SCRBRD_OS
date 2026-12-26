/**
 * One over scored through the API, as the scorer's phone sends it, for a walk that needs a real log and not a screen:
 * the match claimed, the innings opened, a wide and seven balls, one of them undone. One over on the scoreboard.
 */
import { inningsStart, batters, bowler, ball, voidEvent, BALL_TYPE, newEventId } from "@scrbrd/scoring";

const P = ["aaaaaaaa-0000-0000-0000-000000000001", "aaaaaaaa-0000-0000-0000-000000000002", "aaaaaaaa-0000-0000-0000-000000000004"];

/**
 * @param {(path: string, token: string, body: any) => Promise<{ status: number, body: any }>} post @param {string} token the scorer's
 * @param {string} match @param {string} device the one her sign-in named @returns {Promise<{ sent: number, accepted: number, said: string }>}
 */
export async function scoreAnOver(post, token, match, device) {
  const claim = await post(`/api/matches/${match}/session/claim`, token, { device });
  const squad = P.map((id, i) => ({ id, name: `Player ${i + 1}` }));
  const wrong = ball({ type: BALL_TYPE.RUN, value: 0 });
  const events = [inningsStart({ battingTeam: "Hilton 1st XI", bowlingTeam: "The visitors", squad, overs: 20 }), batters({ striker: P[0], nonStriker: P[1] }), bowler({ bowler: "S Walker" }),
    ball({ type: BALL_TYPE.WIDE, value: 0 }), wrong].map((e) => ({ ...e, innings: 0, id: newEventId(device, match) }));
  events.push({ ...voidEvent({ target: events[4].id }), innings: 0, id: newEventId(device, match) });
  for (let i = 0; i < 6; i++) events.push({ ...ball({ type: BALL_TYPE.RUN, value: 0 }), innings: 0, id: newEventId(device, match) });
  const r = await post(`/api/matches/${match}/events`, token, { events: events.map((ev, i) => ({ epoch: claim.body?.epoch, deviceId: device, idempotencyKey: ev.id, clientSeq: i + 1, clientTs: Date.now(), innings: 0, payload: ev })) });
  return { sent: events.length, accepted: r.body?.accepted?.length ?? 0, said: JSON.stringify([claim.body, r.body]).slice(0, 400) };
}
