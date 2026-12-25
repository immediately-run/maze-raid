import { DASH_COOLDOWN, SPEED, TICK_RATE } from './constants.ts';
import type { Match } from './match.ts';
import { DIRS, hasWall, territory, type Maze } from './maze.ts';
import { isOpen } from './portals.ts';
import type { Difficulty, Flag, Input, Player, Point, Team } from './types.ts';

/** What a bot remembers between decisions. */
export interface BotMind {
  nextThink: number;
  path: Point[];
  patrol: Point | null;
  wantsDash: boolean;
}

interface Skill {
  /** Seconds between decisions. */
  reaction: number;
  /** Steps through the maze at which a defender notices an intruder. */
  sight: number;
  /** Chance per decision of using a dash that would help. */
  dash: number;
  /** How strongly an attacker routes around defenders. */
  caution: number;
}

const SKILL: Record<Difficulty, Skill> = {
  easy: { reaction: 0.65, sight: 5, dash: 0.1, caution: 2 },
  normal: { reaction: 0.4, sight: 7, dash: 0.35, caution: 5 },
  hard: { reaction: 0.22, sight: 10, dash: 0.75, caution: 8 },
};

const cellOf = (p: Point, m: Maze): number =>
  Math.max(0, Math.min(m.h - 1, Math.floor(p.y))) * m.w + Math.max(0, Math.min(m.w - 1, Math.floor(p.x)));
const centre = (cell: number, m: Maze): Point => ({ x: (cell % m.w) + 0.5, y: Math.floor(cell / m.w) + 0.5 });
const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Steps from `from` to every cell, on foot. */
export function distances(m: Maze, from: number): Int32Array {
  const d = new Int32Array(m.w * m.h).fill(-1);
  const queue = [from];
  d[from] = 0;
  for (const cell of queue) {
    const x = cell % m.w;
    const y = (cell - x) / m.w;
    for (let k = 0; k < 4; k++) {
      if (hasWall(m, x, y, k)) continue;
      const next = (y + DIRS[k].dy) * m.w + x + DIRS[k].dx;
      if (d[next] >= 0) continue;
      d[next] = d[cell] + 1;
      queue.push(next);
    }
  }
  return d;
}

/**
 * The way to `to`, through an open portal if that is shorter. Entering one end means standing
 * on the other, so the search moves between places to stand and keeps which cell to walk into.
 */
function route(match: Match, from: Point, to: Point, cost?: Uint8Array): Point[] {
  const m = match.maze;
  const start = cellOf(from, m);
  const goal = cellOf(to, m);
  const exits = new Map<number, { cell: number; steps: number }>();
  for (const portal of match.portals) {
    if (!isOpen(portal)) continue;
    const a = cellOf(portal.a, m);
    const b = cellOf(portal.b, m);
    // Whoever stands on an end is reached by walking up to it.
    if (goal === a || goal === b) continue;
    // Too far to make it in time: then it is just floor.
    const steps = portal.left * SPEED * 0.75;
    exits.set(a, { cell: b, steps });
    exits.set(b, { cell: a, steps });
  }
  const best = new Int32Array(m.w * m.h).fill(0x7fffffff);
  const came = new Map<number, { stand: number; into: number }>();
  const buckets: number[][] = [[start]];
  const done = new Uint8Array(m.w * m.h);
  best[start] = 0;
  for (let c = 0; c < buckets.length && !done[goal]; c++) {
    for (const cell of buckets[c] ?? []) {
      if (done[cell]) continue;
      done[cell] = 1;
      const x = cell % m.w;
      const y = (cell - x) / m.w;
      for (let k = 0; k < 4; k++) {
        if (hasWall(m, x, y, k)) continue;
        const into = (y + DIRS[k].dy) * m.w + x + DIRS[k].dx;
        const exit = exits.get(into);
        const stand = exit && c + 1 < exit.steps ? exit.cell : into;
        const total = c + 1 + (cost ? cost[stand] : 0);
        if (total >= best[stand]) continue;
        best[stand] = total;
        came.set(stand, { stand: cell, into });
        (buckets[total] ??= []).push(stand);
      }
    }
  }
  const path: Point[] = [];
  let cell = goal;
  while (cell !== start) {
    const step = came.get(cell);
    if (!step) return [];
    path.push(centre(step.into, m));
    cell = step.stand;
  }
  path.reverse();
  // Finish on the exact spot, not on the centre of its cell.
  if (path.length > 0) path[path.length - 1] = { x: to.x, y: to.y };
  else path.push({ x: to.x, y: to.y });
  return path;
}

/** Cells near opponents who could tag this bot, priced by how near they are. */
function danger(m: Match, p: Player, caution: number): Uint8Array {
  const { maze } = m;
  const cost = new Uint8Array(maze.w * maze.h);
  for (const q of m.players) {
    if (q.team === p.team || q.stun > 0) continue;
    if (territory(maze, q.y) !== q.team && dist(p, q) > 4) continue;
    const near = distances(maze, cellOf(q, maze));
    for (let c = 0; c < cost.length; c++) {
      if (near[c] < 0 || near[c] > 3) continue;
      if (territory(maze, Math.floor(c / maze.w) + 0.5) !== q.team) continue;
      cost[c] = Math.min(60, cost[c] + caution * (4 - near[c]));
    }
  }
  return cost;
}

export function think(m: Match, p: Player): Input {
  let mind = m.minds.get(p.id);
  if (!mind) {
    mind = { nextThink: 0, path: [], patrol: null, wantsDash: false };
    m.minds.set(p.id, mind);
  }
  if (p.stun > 0) {
    mind.path = [];
    mind.nextThink = 0;
    return { mx: 0, my: 0, dash: false };
  }
  // Allies play a steady game whatever the difficulty: it sets how hard the other team is.
  const skill = SKILL[p.team === 1 ? m.difficulty : 'normal'];
  if (m.tick >= mind.nextThink) {
    mind.nextThink = m.tick + Math.round(skill.reaction * (0.75 + m.rng() * 0.5) * TICK_RATE);
    decide(m, p, mind, skill);
  }
  return follow(p, mind);
}

function decide(m: Match, p: Player, mind: BotMind, skill: Skill): void {
  const { maze } = m;
  const enemy: Team = p.team === 0 ? 1 : 0;
  const mine = m.flags[p.team];
  const theirs = m.flags[enemy];
  const threat = nearestThreat(m, p);
  mind.wantsDash = false;

  const go = (to: Point, careful: boolean) => {
    mind.path = route(m, p, to, careful ? danger(m, p, skill.caution) : undefined);
  };
  const maybeDash = (useful: boolean) => {
    mind.wantsDash = useful && p.cooldown === 0 && m.rng() < skill.dash;
  };

  if (p.carrying) {
    go(maze.homes[p.team], true);
    maybeDash(threat < 3);
    return;
  }

  const steps = distances(maze, cellOf(p, maze));
  const prey = pickPrey(m, p, mine, steps, skill.sight);
  if (prey) {
    go(prey, false);
    maybeDash(dist(p, prey) < 3);
    return;
  }

  if (isDefender(m, p) && theirs.state !== 'dropped') {
    patrol(m, p, mind, maze.homes[p.team], go);
    return;
  }

  const carrier = theirs.state === 'carried' ? m.players.find((q) => q.id === theirs.carrier) : undefined;
  if (carrier) {
    // Someone has it already: hold the middle for them instead of crowding them.
    patrol(m, p, mind, { x: carrier.x, y: maze.mid + (p.team === 0 ? 2.5 : -1.5) }, go);
    return;
  }
  mind.patrol = null;
  go(theirs, true);
  maybeDash(threat < 2.5 || dist(p, theirs) < 2.5);
}

/** The flag thief first, then a dropped flag, then an intruder this bot is well placed for. */
function pickPrey(m: Match, p: Player, mine: Flag, steps: Int32Array, sight: number): Point | null {
  const { maze } = m;
  const reach = (q: Point) => steps[cellOf(q, maze)];
  const mates = m.players.filter((q) => q.team === p.team && q.auto && q.stun === 0 && !q.carrying);
  const rank = (target: Point) => mates.filter((q) => q !== p && dist(q, target) < dist(p, target)).length;

  if (mine.state === 'carried') {
    const thief = m.players.find((q) => q.id === mine.carrier);
    // Out of our half nobody can tag them, so chasing further is pointless.
    if (thief && territory(maze, thief.y) === p.team && rank(thief) < 2) return ahead(m, thief);
  }
  if (mine.state === 'dropped' && rank(mine) < 1) return mine;

  let best: Player | null = null;
  for (const q of m.players) {
    if (q.team === p.team || q.stun > 0 || q.shield > 0 || territory(maze, q.y) !== p.team) continue;
    const r = reach(q);
    const limit = isDefender(m, p) ? sight : Math.ceil(sight / 3);
    if (r < 0 || r > limit || rank(q) > 0) continue;
    if (!best || r < reach(best)) best = q;
  }
  return best;
}

/** A little in front of a runner, on their way home, so the chase cuts them off. */
function ahead(m: Match, thief: Player): Point {
  const way = route(m, thief, m.maze.homes[thief.team]);
  const spot = way[Math.min(1, way.length - 1)];
  return spot && territory(m.maze, spot.y) !== thief.team ? spot : thief;
}

/** One bot in three stays home. */
function isDefender(m: Match, p: Player): boolean {
  return m.players.filter((q) => q.team === p.team && q.auto).indexOf(p) % 3 === 0;
}

function patrol(m: Match, p: Player, mind: BotMind, around: Point, go: (to: Point, careful: boolean) => void): void {
  const onPortal = (at: Point) => m.portals.some((o) => dist(o.a, at) < 0.6 || dist(o.b, at) < 0.6);
  if (!mind.patrol || onPortal(mind.patrol) || dist(p, mind.patrol) < 0.5 || dist(mind.patrol, around) > 5) {
    const { maze } = m;
    const field = distances(maze, cellOf(around, maze));
    const spots: number[] = [];
    for (let c = 0; c < field.length; c++) {
      const y = Math.floor(c / maze.w) + 0.5;
      if (field[c] >= 2 && field[c] <= 5 && territory(maze, y) === p.team && !onPortal(centre(c, maze))) spots.push(c);
    }
    mind.patrol = spots.length > 0 ? centre(spots[Math.floor(m.rng() * spots.length)], maze) : { ...around };
  }
  go(mind.patrol, false);
}

function nearestThreat(m: Match, p: Player): number {
  if (territory(m.maze, p.y) === p.team) return Infinity;
  let best = Infinity;
  for (const q of m.players) if (q.team !== p.team && q.stun === 0) best = Math.min(best, dist(p, q));
  return best;
}

function follow(p: Player, mind: BotMind): Input {
  while (mind.path.length > 1 && dist(p, mind.path[0]) < 0.3) mind.path.shift();
  const next = mind.path[0];
  if (!next) return { mx: 0, my: 0, dash: false };
  const d = dist(p, next);
  if (d < 0.08) return { mx: 0, my: 0, dash: false };
  const dash = mind.wantsDash && p.cooldown === 0;
  if (p.cooldown > DASH_COOLDOWN - 0.1) mind.wantsDash = false;
  return { mx: (next.x - p.x) / d, my: (next.y - p.y) / d, dash };
}
