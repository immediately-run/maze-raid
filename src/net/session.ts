import type { Maze } from '../game/maze.ts';
import type { Difficulty, FlagState, GameEvent, Input, MatchPhase, Portal, RosterEntry, Team } from '../game/types.ts';
import type { LobbyPlayer, Result } from './protocol.ts';

export type Stage = 'connecting' | 'lobby' | 'match' | 'over' | 'gone';

/** Why a session ended, for the screen that says so. */
export type GoneReason =
  | 'no-host'
  | 'blocked'
  | 'lost'
  | 'host-left'
  | 'full'
  | 'version'
  | 'old-link'
  | 'no-entry'
  | 'removed'
  | 'stopped'
  | 'unsupported';

/** What the screens show. Replaced, never mutated, so React can compare it. */
export interface SessionUi {
  stage: Stage;
  isHost: boolean;
  /** This phone's id in the game; empty while connecting. */
  me: string;
  players: LobbyPlayer[];
  difficulty: Difficulty;
  /** The host has a match running that this phone is not in yet. */
  playing: boolean;
  trouble: 'reconnecting' | 'host-away' | null;
  gone: GoneReason | null;
  roster: RosterEntry[];
  score: [number, number];
  results: Result[];
}

export interface Avatar extends RosterEntry {
  x: number;
  y: number;
  facing: number;
  carrying: boolean;
  dashing: boolean;
  stunned: boolean;
  shielded: boolean;
}

export interface FrameFlag {
  team: Team;
  state: FlagState;
  x: number;
  y: number;
  timer: number;
}

/** Everything the canvas needs to draw one frame. */
export interface Frame {
  maze: Maze;
  phase: MatchPhase;
  clock: number;
  score: [number, number];
  avatars: Avatar[];
  /** Index of this phone's own avatar, or -1. */
  me: number;
  flags: [FrameFlag, FrameFlag];
  portals: readonly Portal[];
  /** Seconds until the next dash, and until a tagged player is back. */
  cooldown: number;
  stun: number;
}

export type Happening =
  | { kind: 'events'; events: GameEvent[] }
  | { kind: 'callout'; from: string; callout: number };

/** A game as one phone sees it. The host and the guests implement it differently. */
export interface Session {
  /** Different for every session, for React to tell them apart. */
  readonly key: number;
  subscribe: (listener: () => void) => () => void;
  getUi: () => SessionUi;
  onHappening: (listener: (h: Happening) => void) => () => void;
  frame: (now: number) => Frame | null;
  /** Asked once per tick for what this player is doing. */
  setControls: (read: (() => Input) | null) => void;
  callout: (index: number) => void;
  leave: () => void;
  /** Host only; guests' calls do nothing. */
  start: () => void;
  toLobby: () => void;
  setDifficulty: (difficulty: Difficulty) => void;
}
