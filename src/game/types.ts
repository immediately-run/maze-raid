export type Team = 0 | 1;
export type Difficulty = 'easy' | 'normal' | 'hard';

export interface Point {
  x: number;
  y: number;
}

/** One tick of a player's intent: a stick vector (length at most 1) and a dash press. */
export interface Input {
  mx: number;
  my: number;
  dash: boolean;
}

/** The part of a player that movement reads and writes; clients predict exactly this. */
export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Seconds left of the current dash. */
  dash: number;
  /** Seconds until the next dash is ready. */
  cooldown: number;
  /** Seconds left before a tagged player may move again. */
  stun: number;
  carrying: boolean;
  /** Still standing on the portal end they came out of. */
  arrived: boolean;
  /** Bots run at a fraction of full speed, by difficulty. */
  pace: number;
}

export interface Stats {
  captures: number;
  tags: number;
  returns: number;
}

export interface Player extends Body {
  id: string;
  name: string;
  team: Team;
  /** `false` for the avatars bots drive for good. */
  human: boolean;
  /** A bot is steering: always for bots, and for a person whose connection dropped. */
  auto: boolean;
  color: number;
  shield: number;
  facing: number;
  stats: Stats;
}

export type FlagState = 'home' | 'carried' | 'dropped';

export interface Flag extends Point {
  team: Team;
  state: FlagState;
  carrier: string | null;
  /** Seconds a dropped flag has left before it goes home by itself. */
  timer: number;
}

export interface Portal {
  /** Which of the two looks it has, so two open portals can be told apart. */
  kind: number;
  a: Point;
  b: Point;
  /** Seconds until it closes, counting the time it takes to form. */
  left: number;
}

export type MatchPhase = 'countdown' | 'play' | 'sudden' | 'over';

export type GameEvent =
  | { t: 'tag'; by: string; who: string }
  | { t: 'grab'; who: string }
  | { t: 'drop'; who: string }
  | { t: 'return'; team: Team; who: string | null }
  | { t: 'capture'; who: string; team: Team }
  | { t: 'portal' }
  | { t: 'warp'; who: string; from: Point; to: Point }
  | { t: 'go' }
  | { t: 'sudden' }
  | { t: 'over' };

export interface RosterEntry {
  id: string;
  name: string;
  team: Team;
  human: boolean;
  color: number;
}
