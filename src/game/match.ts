import { distances, think, type BotMind } from './bots.ts';
import {
  BOTS,
  CAPTURES_TO_WIN,
  COUNTDOWN,
  DT,
  FLAG_LOOSE_TIME,
  FLAG_RETURN_TIME,
  GRAB_DIST,
  HUMANS,
  MATCH_TIME,
  MIN_TEAM,
  PORTAL_GAP,
  PORTAL_SHIELD,
  RESPAWN_TIME,
  SCORE_DIST,
  SHIELD_TIME,
  SUDDEN_TIME,
  TAG_DIST,
} from './constants.ts';
import { createMaze, mazeSize, territory, type Maze } from './maze.ts';
import { stepBody } from './movement.ts';
import { createPortal, stepPortals } from './portals.ts';
import { createRng, type Rng } from './rng.ts';
import type { Difficulty, Flag, GameEvent, Input, MatchPhase, Player, Portal, Team } from './types.ts';

export interface Match {
  seed: number;
  maze: Maze;
  rng: Rng;
  difficulty: Difficulty;
  tick: number;
  phase: MatchPhase;
  /** Seconds left in the current phase. */
  clock: number;
  score: [number, number];
  players: Player[];
  flags: [Flag, Flag];
  portals: Portal[];
  /** Seconds until the next portal, counted only while there is room for one. */
  nextPortal: number;
  /** Steps from the bottom base to every cell. */
  fromBase: Int32Array;
  minds: Map<string, BotMind>;
}

export interface Entrant {
  id: string;
  name: string;
  color: number;
}

const PACE: Record<Difficulty, number> = { easy: 0.76, normal: 0.88, hard: 0.98 };
const ALLY_PACE = 0.9;
const ENEMY_NAMES = ['Bolt', 'Cog', 'Diode', 'Fuse', 'Gizmo', 'Klaxon', 'Servo', 'Widget'];
const ALLY_NAMES = ['Pixel', 'Dot'];
const IDLE: Input = { mx: 0, my: 0, dash: false };

const other = (team: Team): Team => (team === HUMANS ? BOTS : HUMANS);

export function createMatch(entrants: Entrant[], difficulty: Difficulty, seed: number): Match {
  const teamSize = Math.max(MIN_TEAM, entrants.length);
  const { w, h } = mazeSize(teamSize);
  const maze = createMaze(seed, w, h);
  const flag = (team: Team): Flag => ({ team, state: 'home', carrier: null, timer: 0, ...maze.homes[team] });
  const match: Match = {
    seed,
    maze,
    rng: createRng(seed ^ 0x5bd1e995),
    difficulty,
    tick: 0,
    phase: 'countdown',
    clock: COUNTDOWN,
    score: [0, 0],
    players: [],
    flags: [flag(HUMANS), flag(BOTS)],
    portals: [],
    nextPortal: PORTAL_GAP[1],
    fromBase: distances(maze, Math.floor(maze.homes[0].y) * w + Math.floor(maze.homes[0].x)),
    minds: new Map(),
  };
  for (const e of entrants) addPlayer(match, e, HUMANS, true);
  for (let i = entrants.length; i < teamSize; i++) {
    addPlayer(match, { id: `ally-${i}`, name: ALLY_NAMES[i % ALLY_NAMES.length], color: i }, HUMANS, false);
  }
  for (let i = 0; i < teamSize; i++) addEnemy(match);
  return match;
}

function addEnemy(m: Match): void {
  const n = m.players.filter((p) => p.team === BOTS).length;
  addPlayer(m, { id: `bot-${n}`, name: ENEMY_NAMES[n % ENEMY_NAMES.length], color: n }, BOTS, false);
}

function addPlayer(m: Match, e: Entrant, team: Team, human: boolean): Player {
  const p: Player = {
    ...e,
    team,
    human,
    auto: !human,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    dash: 0,
    cooldown: 0,
    stun: 0,
    carrying: false,
    arrived: false,
    pace: human ? 1 : team === HUMANS ? ALLY_PACE : PACE[m.difficulty],
    shield: 0,
    facing: team === HUMANS ? -Math.PI / 2 : Math.PI / 2,
    stats: { captures: 0, tags: 0, returns: 0 },
  };
  m.players.push(p);
  placeAtBase(m, p);
  return p;
}

/**
 * A person joining mid-match takes over a bot on their own team if there is one. Otherwise
 * they are an extra pair of hands, and the bots get one more too.
 */
export function joinMatch(m: Match, e: Entrant): void {
  const back = m.players.find((p) => p.id === e.id);
  if (back) {
    back.auto = false;
    back.name = e.name;
    return;
  }
  const ally = m.players.find((p) => p.team === HUMANS && !p.human);
  if (!ally) {
    addPlayer(m, e, HUMANS, true);
    addEnemy(m);
    return;
  }
  const flag = m.flags.find((f) => f.carrier === ally.id);
  if (flag) flag.carrier = e.id;
  m.minds.delete(ally.id);
  Object.assign(ally, e, { human: true, auto: false, pace: 1 });
}

/** Hand a person's avatar to a bot while they are gone. */
export function leaveMatch(m: Match, id: string): void {
  const p = m.players.find((q) => q.id === id);
  if (p) p.auto = true;
}

function placeAtBase(m: Match, p: Player): void {
  const mates = m.players.filter((q) => q.team === p.team);
  const i = Math.max(0, mates.indexOf(p));
  const home = m.maze.homes[p.team];
  const angle = (i / Math.max(3, mates.length)) * Math.PI * 2 + (p.team === HUMANS ? 0 : Math.PI);
  p.x = home.x + Math.cos(angle) * 0.95;
  p.y = home.y + Math.sin(angle) * 0.95;
  p.vx = 0;
  p.vy = 0;
}

/** Advance the match by one tick. `inputs` holds what each connected person is pressing. */
export function stepMatch(m: Match, inputs: ReadonlyMap<string, Input>): GameEvent[] {
  const events: GameEvent[] = [];
  m.tick++;
  if (m.phase === 'over') return events;
  m.clock = Math.max(0, m.clock - DT);
  if (m.phase === 'countdown') {
    if (m.clock === 0) {
      m.phase = 'play';
      m.clock = MATCH_TIME;
      events.push({ t: 'go' });
    }
    return events;
  }

  runPortals(m, events);
  for (const p of m.players) {
    const input = p.auto ? think(m, p) : (inputs.get(p.id) ?? IDLE);
    stepBody(p, input, m.maze);
    if (Math.hypot(p.vx, p.vy) > 0.4) p.facing = Math.atan2(p.vy, p.vx);
    p.shield = Math.max(0, p.shield - DT);
    travel(m, p, events);
  }
  tagIntruders(m, events);
  for (const flag of m.flags) stepFlag(m, flag, events);
  checkClock(m, events);
  return events;
}

/** Age the open portals, and now and then make a new one. */
function runPortals(m: Match, events: GameEvent[]): void {
  for (const portal of m.portals) portal.left -= DT;
  m.portals = m.portals.filter((portal) => portal.left > 0);
  // The bigger mazes have room for two at a time.
  if (m.portals.length >= (m.maze.w > 11 ? 2 : 1)) return;
  m.nextPortal -= DT;
  if (m.nextPortal > 0) return;
  m.nextPortal = PORTAL_GAP[0] + m.rng() * (PORTAL_GAP[1] - PORTAL_GAP[0]);
  const portal = createPortal(m.maze, m.rng, m.fromBase, m.portals, [...m.players, ...m.flags]);
  if (!portal) return;
  m.portals.push(portal);
  events.push({ t: 'portal' });
}

function travel(m: Match, p: Player, events: GameEvent[]): void {
  const trip = stepPortals(p, m.portals);
  if (!trip) return;
  if (!p.carrying) p.shield = Math.max(p.shield, PORTAL_SHIELD);
  // A bot's plan was made for the place it just left.
  const mind = m.minds.get(p.id);
  if (mind) Object.assign(mind, { path: [], patrol: null, nextThink: 0 });
  events.push({ t: 'warp', who: p.id, ...trip });
}

/** On your own half, touching an opponent sends them back to their base. */
function tagIntruders(m: Match, events: GameEvent[]): void {
  for (const p of m.players) {
    if (p.stun > 0 || p.shield > 0) continue;
    const ground = territory(m.maze, p.y);
    if (ground === null || ground === p.team) continue;
    const by = m.players.find(
      (q) =>
        q.team !== p.team &&
        q.stun === 0 &&
        territory(m.maze, q.y) === q.team &&
        Math.hypot(q.x - p.x, q.y - p.y) < TAG_DIST &&
        !wallBetween(m.maze, p, q),
    );
    if (!by) continue;
    by.stats.tags++;
    events.push({ t: 'tag', by: by.id, who: p.id });
    if (p.carrying) dropFlag(m, p, events);
    placeAtBase(m, p);
    p.stun = RESPAWN_TIME;
    p.shield = RESPAWN_TIME + SHIELD_TIME;
  }
}

/** Two players in neighbouring cells can be close with a wall between them: that is no touch. */
function wallBetween(m: Maze, a: Player, b: Player): boolean {
  const ax = Math.floor(a.x);
  const ay = Math.floor(a.y);
  const bx = Math.floor(b.x);
  const by = Math.floor(b.y);
  const right = Math.max(ax, bx);
  const low = Math.max(ay, by);
  const vertical = (y: number) => ax !== bx && m.v[y * (m.w + 1) + right] === 1;
  const horizontal = (x: number) => ay !== by && m.hz[low * m.w + x] === 1;
  // Diagonal neighbours touch if either way around the corner is open.
  return (vertical(ay) || horizontal(bx)) && (horizontal(ax) || vertical(by));
}

function dropFlag(m: Match, p: Player, events: GameEvent[]): void {
  const flag = m.flags[other(p.team)];
  p.carrying = false;
  flag.state = 'dropped';
  flag.carrier = null;
  flag.x = p.x;
  flag.y = p.y;
  flag.timer = FLAG_RETURN_TIME;
  events.push({ t: 'drop', who: p.id });
}

function sendHome(m: Match, flag: Flag): void {
  flag.state = 'home';
  flag.carrier = null;
  flag.timer = 0;
  Object.assign(flag, m.maze.homes[flag.team]);
}

function stepFlag(m: Match, flag: Flag, events: GameEvent[]): void {
  if (flag.state === 'carried') {
    const carrier = m.players.find((p) => p.id === flag.carrier);
    if (!carrier) return sendHome(m, flag);
    flag.x = carrier.x;
    flag.y = carrier.y;
    const home = m.maze.homes[carrier.team];
    if (Math.hypot(carrier.x - home.x, carrier.y - home.y) > SCORE_DIST) return;
    carrier.carrying = false;
    carrier.stats.captures++;
    m.score[carrier.team]++;
    events.push({ t: 'capture', who: carrier.id, team: carrier.team });
    return sendHome(m, flag);
  }

  if (flag.state === 'dropped') {
    flag.timer -= DT;
    if (flag.timer <= 0) {
      sendHome(m, flag);
      events.push({ t: 'return', team: flag.team, who: null });
      return;
    }
    // Lying loose for a moment, or whoever made the tag would always return it at once.
    if (flag.timer > FLAG_RETURN_TIME - FLAG_LOOSE_TIME) return;
  }
  for (const p of m.players) {
    if (p.stun > 0 || Math.hypot(p.x - flag.x, p.y - flag.y) > GRAB_DIST) continue;
    if (p.team !== flag.team) {
      flag.state = 'carried';
      flag.carrier = p.id;
      p.carrying = true;
      // The spawn shield is for getting away from the base, not for running off with a flag.
      p.shield = 0;
      events.push({ t: 'grab', who: p.id });
      return;
    }
    if (flag.state === 'dropped') {
      sendHome(m, flag);
      p.stats.returns++;
      events.push({ t: 'return', team: flag.team, who: p.id });
      return;
    }
  }
}

function checkClock(m: Match, events: GameEvent[]): void {
  const [a, b] = m.score;
  const decided = Math.max(a, b) >= CAPTURES_TO_WIN || (m.phase === 'sudden' && a !== b);
  if (!decided && m.clock > 0) return;
  if (!decided && m.phase === 'play' && a === b) {
    m.phase = 'sudden';
    m.clock = SUDDEN_TIME;
    events.push({ t: 'sudden' });
    return;
  }
  m.phase = 'over';
  events.push({ t: 'over' });
}
