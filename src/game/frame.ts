import type { Frame, FrameFlag } from '../net/session.ts';
import { DT } from './constants.ts';
import type { Match } from './match.ts';
import type { Point } from './types.ts';

/** Where everyone was one tick ago, to draw smoothly between ticks. */
export type Positions = Map<string, Point>;

export function rememberPositions(m: Match, into: Positions): void {
  for (const p of m.players) into.set(p.id, { x: p.x, y: p.y });
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** A frame straight from a running match, `ahead` seconds after its last tick. */
export function frameOfMatch(m: Match, previous: Positions, ahead: number, me: string): Frame {
  const t = Math.min(1, ahead / DT);
  const avatars = m.players.map((p) => {
    const from = previous.get(p.id) ?? p;
    // A jump back to base is not a movement to smooth over.
    const jumped = Math.abs(from.x - p.x) + Math.abs(from.y - p.y) > 1;
    return {
      id: p.id,
      name: p.name,
      team: p.team,
      human: p.human,
      color: p.color,
      x: jumped ? p.x : lerp(from.x, p.x, t),
      y: jumped ? p.y : lerp(from.y, p.y, t),
      facing: p.facing,
      carrying: p.carrying,
      dashing: p.dash > 0,
      stunned: p.stun > 0,
      shielded: p.shield > 0,
    };
  });
  const flag = (i: 0 | 1): FrameFlag => {
    const { team, state, timer, carrier, x, y } = m.flags[i];
    const holder = avatars.find((a) => a.id === carrier);
    return { team, state, timer: Math.ceil(timer), x: holder?.x ?? x, y: holder?.y ?? y };
  };
  const index = m.players.findIndex((p) => p.id === me);
  return {
    maze: m.maze,
    phase: m.phase,
    clock: m.clock,
    score: [m.score[0], m.score[1]],
    avatars,
    me: index,
    flags: [flag(0), flag(1)],
    portals: m.portals,
    cooldown: m.players[index]?.cooldown ?? 0,
    stun: m.players[index]?.stun ?? 0,
  };
}
