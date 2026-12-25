import {
  CARRY_SPEED,
  DASH_COOLDOWN,
  DASH_SPEED,
  DASH_TIME,
  DT,
  PLAYER_R,
  SPEED,
  WALL_HALF,
} from './constants.ts';
import { hasWall, type Maze } from './maze.ts';
import type { Body, Input } from './types.ts';

const CLEARANCE = PLAYER_R + WALL_HALF;
const SUBSTEPS = 2;

/**
 * Advance one player by one tick. The host runs this for everyone and each phone runs it for
 * its own avatar, so it must read nothing but its arguments.
 * Returns true when this tick started a dash.
 */
export function stepBody(b: Body, input: Input, maze: Maze): boolean {
  b.cooldown = Math.max(0, b.cooldown - DT);
  if (b.stun > 0) {
    b.stun = Math.max(0, b.stun - DT);
    b.vx = 0;
    b.vy = 0;
    b.dash = 0;
    return false;
  }

  let { mx, my } = input;
  const len = Math.hypot(mx, my);
  if (len > 1) {
    mx /= len;
    my /= len;
  }

  const dashed = input.dash && b.cooldown === 0 && len > 0.1;
  if (dashed) {
    b.dash = DASH_TIME;
    b.cooldown = DASH_COOLDOWN;
  }

  const speed = SPEED * b.pace * (b.carrying ? CARRY_SPEED : 1) * (b.dash > 0 ? DASH_SPEED : 1);
  [mx, my] = steerIntoCorridor(b, mx, my, maze);
  // A short ramp instead of an instant change: it takes the jitter out of a thumb.
  const blend = b.dash > 0 ? 1 : 0.55;
  b.vx += (mx * speed - b.vx) * blend;
  b.vy += (my * speed - b.vy) * blend;
  b.dash = Math.max(0, b.dash - DT);

  for (let i = 0; i < SUBSTEPS; i++) {
    b.x += (b.vx * DT) / SUBSTEPS;
    b.y += (b.vy * DT) / SUBSTEPS;
    collide(b, maze);
  }
  return dashed;
}

/**
 * Cornering help. A thumb or a tilt is never exactly on an axis, and without this a player
 * who turns a hair early sticks to the wall beside the gap. Two nudges:
 * 1. running along a corridor pulls gently to its centre line;
 * 2. pushing at a wall right beside an opening slides along the wall into it.
 */
function steerIntoCorridor(b: Body, mx: number, my: number, maze: Maze): [number, number] {
  const horizontal = Math.abs(mx) >= Math.abs(my);
  const main = horizontal ? mx : my;
  const side = horizontal ? my : mx;
  if (Math.abs(main) < 0.2 || Math.abs(side) > Math.abs(main) * 0.6) return [mx, my];

  const cx = Math.floor(b.x);
  const cy = Math.floor(b.y);
  const ahead = horizontal ? (main > 0 ? 1 : 3) : main > 0 ? 2 : 0;
  const offset = horizontal ? b.y - cy - 0.5 : b.x - cx - 0.5;

  let nudge = 0;
  if (!hasWall(maze, cx, cy, ahead)) {
    if (Math.abs(offset) > 0.06) nudge = -offset * 3;
  } else if (Math.abs(offset) > 0.05) {
    const towards = offset > 0 ? 1 : -1;
    const sideDir = horizontal ? (towards > 0 ? 2 : 0) : towards > 0 ? 1 : 3;
    const nx = horizontal ? cx : cx + towards;
    const ny = horizontal ? cy + towards : cy;
    if (!hasWall(maze, cx, cy, sideDir) && !hasWall(maze, nx, ny, ahead)) nudge = towards;
  }
  if (nudge === 0) return [mx, my];
  const push = Math.max(-1, Math.min(1, nudge)) * Math.abs(main);
  return horizontal ? [mx, side + push * 0.8] : [side + push * 0.8, my];
}

/** Push the circle out of the (round-ended) walls around its cell. */
function collide(b: Body, m: Maze): void {
  const cx = Math.max(0, Math.min(m.w - 1, Math.floor(b.x)));
  const cy = Math.max(0, Math.min(m.h - 1, Math.floor(b.y)));
  for (let y = cy; y <= cy + 1; y++) {
    for (let x = Math.max(0, cx - 1); x <= Math.min(m.w - 1, cx + 1); x++) {
      if (m.hz[y * m.w + x]) pushOut(b, x, y, x + 1, y);
    }
  }
  for (let x = cx; x <= cx + 1; x++) {
    for (let y = Math.max(0, cy - 1); y <= Math.min(m.h - 1, cy + 1); y++) {
      if (m.v[y * (m.w + 1) + x]) pushOut(b, x, y, x, y + 1);
    }
  }
}

function pushOut(b: Body, x1: number, y1: number, x2: number, y2: number): void {
  const px = Math.max(x1, Math.min(x2, b.x));
  const py = Math.max(y1, Math.min(y2, b.y));
  const dx = b.x - px;
  const dy = b.y - py;
  const d = Math.hypot(dx, dy);
  if (d >= CLEARANCE || d === 0) return;
  const push = (CLEARANCE - d) / d;
  b.x += dx * push;
  b.y += dy * push;
}
