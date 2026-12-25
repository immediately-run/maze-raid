import { createRng, shuffle, type Rng } from './rng.ts';
import type { Point, Team } from './types.ts';

/**
 * A maze of `w` by `h` cells with walls on the lines between them.
 * `v[y * (w + 1) + x]` is the wall on the vertical line `x` beside row `y`;
 * `hz[y * w + x]` is the wall on the horizontal line `y` above column `x`.
 *
 * It is symmetric under a half turn, so neither team has the better side. The middle row is
 * an open corridor that belongs to nobody.
 */
export interface Maze {
  w: number;
  h: number;
  v: Uint8Array;
  hz: Uint8Array;
  mid: number;
  /** Flag stand (and scoring spot) of each team. */
  homes: [Point, Point];
}

export const DIRS = [
  { dx: 0, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
] as const;

/** Is there a wall between cell (x, y) and its neighbour in direction `d` (index in DIRS)? */
export function hasWall(m: Maze, x: number, y: number, d: number): boolean {
  if (d === 0) return m.hz[y * m.w + x] === 1;
  if (d === 1) return m.v[y * (m.w + 1) + x + 1] === 1;
  if (d === 2) return m.hz[(y + 1) * m.w + x] === 1;
  return m.v[y * (m.w + 1) + x] === 1;
}

/** Remove a wall and its half-turn twin. Border walls stay. */
function open(m: Maze, x: number, y: number, d: number): void {
  const nx = x + DIRS[d].dx;
  const ny = y + DIRS[d].dy;
  if (nx < 0 || ny < 0 || nx >= m.w || ny >= m.h) return;
  clear(m, x, y, d);
  clear(m, m.w - 1 - x, m.h - 1 - y, (d + 2) % 4);
}

function clear(m: Maze, x: number, y: number, d: number): void {
  if (d === 0) m.hz[y * m.w + x] = 0;
  else if (d === 1) m.v[y * (m.w + 1) + x + 1] = 0;
  else if (d === 2) m.hz[(y + 1) * m.w + x] = 0;
  else m.v[y * (m.w + 1) + x] = 0;
}

export function mazeSize(teamSize: number): { w: number; h: number } {
  if (teamSize <= 3) return { w: 11, h: 19 };
  if (teamSize <= 5) return { w: 13, h: 23 };
  return { w: 15, h: 27 };
}

export function createMaze(seed: number, w: number, h: number): Maze {
  const rng = createRng(seed);
  const cx = w >> 1;
  const m: Maze = {
    w,
    h,
    v: new Uint8Array((w + 1) * h).fill(1),
    hz: new Uint8Array(w * (h + 1)).fill(1),
    mid: h >> 1,
    homes: [
      { x: cx + 0.5, y: h - 1.5 },
      { x: cx + 0.5, y: 1.5 },
    ],
  };

  carve(m, rng);
  carveBase(m, cx);
  carveMiddle(m, rng);
  removeDeadEnds(m, rng);
  // A few extra gaps, so a chase always has more than one way out.
  for (let i = 0; i < Math.round(w * m.mid * 0.09); i++) {
    open(m, Math.floor(rng() * w), Math.floor(rng() * m.mid), Math.floor(rng() * 4));
  }
  return m;
}

/** Depth-first maze over the top half; `open` mirrors every step into the bottom half. */
function carve(m: Maze, rng: Rng): void {
  const seen = new Uint8Array(m.w * m.mid);
  const stack: Array<[number, number]> = [[m.w >> 1, 0]];
  seen[m.w >> 1] = 1;
  while (stack.length > 0) {
    const [x, y] = stack[stack.length - 1];
    const next = shuffle(rng, [0, 1, 2, 3]).find((d) => {
      const nx = x + DIRS[d].dx;
      const ny = y + DIRS[d].dy;
      return nx >= 0 && ny >= 0 && nx < m.w && ny < m.mid && !seen[ny * m.w + nx];
    });
    if (next === undefined) {
      stack.pop();
      continue;
    }
    open(m, x, y, next);
    const nx = x + DIRS[next].dx;
    const ny = y + DIRS[next].dy;
    seen[ny * m.w + nx] = 1;
    stack.push([nx, ny]);
  }
}

/** The 3 by 3 room around each flag, with a door on both sides and one towards the middle. */
function carveBase(m: Maze, cx: number): void {
  for (let y = 0; y < 3; y++) {
    for (let x = cx - 1; x <= cx + 1; x++) {
      if (x < cx + 1) open(m, x, y, 1);
      if (y < 2) open(m, x, y, 2);
    }
  }
  open(m, cx - 1, 1, 3);
  open(m, cx + 1, 1, 1);
  open(m, cx, 2, 2);
}

/** The neutral corridor, with a handful of crossings into each half. */
function carveMiddle(m: Maze, rng: Rng): void {
  for (let x = 0; x < m.w - 1; x++) open(m, x, m.mid, 1);
  // Its two ends turn a corner instead of being dead ends.
  open(m, 0, m.mid, 0);
  const crossings = Math.max(4, Math.round(m.w / 3));
  // One crossing per slice of the width, so none of them bunch up.
  for (let i = 0; i < crossings; i++) {
    const from = Math.floor((i * m.w) / crossings);
    const to = Math.floor(((i + 1) * m.w) / crossings);
    open(m, from + Math.floor(rng() * (to - from)), m.mid, 0);
  }
}

function removeDeadEnds(m: Maze, rng: Rng): void {
  for (let y = 0; y < m.mid; y++) {
    for (let x = 0; x < m.w; x++) {
      const walls = [0, 1, 2, 3].filter((d) => hasWall(m, x, y, d));
      if (walls.length < 3) continue;
      const inside = walls.filter((d) => {
        const nx = x + DIRS[d].dx;
        const ny = y + DIRS[d].dy;
        return nx >= 0 && ny >= 0 && nx < m.w && ny < m.mid;
      });
      if (inside.length > 0) open(m, x, y, shuffle(rng, inside)[0]);
    }
  }
}

/** Whose half a height belongs to, or null in the neutral corridor. */
export function territory(m: Maze, y: number): Team | null {
  if (y < m.mid) return 1;
  if (y > m.mid + 1) return 0;
  return null;
}

/** Straight runs of wall as [x1, y1, x2, y2], merged so they draw as single strokes. */
export function wallRuns(m: Maze): Array<[number, number, number, number]> {
  const runs: Array<[number, number, number, number]> = [];
  for (let y = 0; y <= m.h; y++) {
    let start = -1;
    for (let x = 0; x <= m.w; x++) {
      const wall = x < m.w && m.hz[y * m.w + x] === 1;
      if (wall && start < 0) start = x;
      if (!wall && start >= 0) {
        runs.push([start, y, x, y]);
        start = -1;
      }
    }
  }
  for (let x = 0; x <= m.w; x++) {
    let start = -1;
    for (let y = 0; y <= m.h; y++) {
      const wall = y < m.h && m.v[y * (m.w + 1) + x] === 1;
      if (wall && start < 0) start = y;
      if (!wall && start >= 0) {
        runs.push([x, start, x, y]);
        start = -1;
      }
    }
  }
  return runs;
}
