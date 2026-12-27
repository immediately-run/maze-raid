import type { Match } from '../game/match.ts';
import type { Difficulty, GameEvent, Input, MatchPhase, Player, RosterEntry, Stats } from '../game/types.ts';

/** Bump when a message changes shape: phones on different versions say so instead of misreading. */
export const VERSION = 3;

export const CALLOUTS = ['Attack', 'Defend', 'Help', 'Nice one'] as const;

export interface LobbyPlayer {
  id: string;
  name: string;
  color: number;
  host: boolean;
  online: boolean;
}

export interface Result {
  id: string;
  stats: Stats;
}

/** Player fields in a snapshot: x, y, facing (all times 100), flag bits. Roster order. */
export type PlayerRow = [number, number, number, number];
/** Flag fields: state, x, y (times 100), seconds until it returns. */
export type FlagRow = [number, number, number, number];
/** The receiver's own movement state, exact, to correct its prediction. */
export type SelfRow = [
  x: number,
  y: number,
  vx: number,
  vy: number,
  dash: number,
  cooldown: number,
  stun: number,
  carrying: 0 | 1,
  arrived: 0 | 1,
];
/** Portal fields: look, cell of its lower end, seconds left (times 100). The maze gives the other end. */
export type PortalRow = [kind: number, x: number, y: number, left: number];

export interface Snapshot {
  t: 's';
  k: number;
  ph: MatchPhase;
  c: number;
  s: [number, number];
  p: PlayerRow[];
  f: [FlagRow, FlagRow];
  o: PortalRow[];
  me?: SelfRow;
  /** Last input of the receiver that this snapshot includes. */
  ack?: number;
}

export type InputRow = [mx: number, my: number, dash: 0 | 1];

export type HostMessage =
  | { t: 'lobby'; players: LobbyPlayer[]; difficulty: Difficulty; playing: boolean }
  | { t: 'start'; seed: number; w: number; h: number; roster: RosterEntry[] }
  | { t: 'roster'; roster: RosterEntry[] }
  | { t: 'events'; events: GameEvent[] }
  | { t: 'over'; score: [number, number]; results: Result[] }
  | { t: 'callout'; from: string; callout: number }
  | { t: 'away'; away: boolean }
  | Snapshot;

export type GuestMessage =
  /** Sent on every new connection; the host answers with everything the guest needs. */
  | { t: 'hello'; name: string }
  | { t: 'call'; callout: number }
  /** The newest input's number and the last few inputs, newest last, to survive packet loss. */
  | { t: 'i'; n: number; i: InputRow[] };

/** A peer room carries one type of message, whichever way it goes. */
export type Message = HostMessage | GuestMessage;

export const MAX_NAME = 14;
export const cleanName = (name: unknown): string =>
  // eslint-disable-next-line no-control-regex
  (typeof name === 'string' ? name : '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_NAME) || 'Player';

const hundredths = (n: number): number => Math.round(n * 100);

export const BIT = { carrying: 1, dashing: 2, stunned: 4, shielded: 8 } as const;

const bits = (p: Player): number =>
  (p.carrying ? BIT.carrying : 0) |
  (p.dash > 0 ? BIT.dashing : 0) |
  (p.stun > 0 ? BIT.stunned : 0) |
  (p.shield > 0 ? BIT.shielded : 0);

const FLAG_STATES = ['home', 'carried', 'dropped'] as const;
export const flagState = (row: FlagRow) => FLAG_STATES[row[0]];

export function takeSnapshot(m: Match): Snapshot {
  const flag = (i: 0 | 1): FlagRow => {
    const f = m.flags[i];
    return [FLAG_STATES.indexOf(f.state), hundredths(f.x), hundredths(f.y), Math.ceil(f.timer)];
  };
  return {
    t: 's',
    k: m.tick,
    ph: m.phase,
    c: Math.round(m.clock * 10) / 10,
    s: [...m.score],
    p: m.players.map((p) => [hundredths(p.x), hundredths(p.y), hundredths(p.facing), bits(p)]),
    f: [flag(0), flag(1)],
    o: m.portals.map((p) => [p.kind, Math.floor(p.a.x), Math.floor(p.a.y), hundredths(p.left)]),
  };
}

const exact = (n: number): number => Math.round(n * 1e4) / 1e4;

export const selfRow = (p: Player): SelfRow => [
  exact(p.x),
  exact(p.y),
  exact(p.vx),
  exact(p.vy),
  exact(p.dash),
  exact(p.cooldown),
  exact(p.stun),
  p.carrying ? 1 : 0,
  p.arrived ? 1 : 0,
];

export const rosterOf = (m: Match): RosterEntry[] =>
  m.players.map(({ id, name, team, human, color }) => ({ id, name, team, human, color }));

export const packInput = (i: Input): InputRow => [hundredths(i.mx), hundredths(i.my), i.dash ? 1 : 0];

export const unpackInput = (row: InputRow): Input => {
  const axis = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(-1, Math.min(1, n / 100)) : 0);
  return { mx: axis(row[0]), my: axis(row[1]), dash: row[2] === 1 };
};
