import {
  PORTAL_DIST,
  PORTAL_FAR,
  PORTAL_FORM_TIME,
  PORTAL_FROM_BASE,
  PORTAL_OPEN_TIME,
} from './constants.ts';
import type { Maze } from './maze.ts';
import { pick, type Rng } from './rng.ts';
import type { Body, Point, Portal } from './types.ts';

const near = (a: Point, b: Point, d: number): boolean => Math.hypot(a.x - b.x, a.y - b.y) < d;

/** First a portal only shows where it will be; then it carries people; then it is gone. */
export const isOpen = (portal: Portal): boolean => portal.left > 0 && portal.left <= PORTAL_OPEN_TIME;

/**
 * The portal with one end in the middle of cell (x, y). The other end is that cell's half-turn
 * twin, so a portal always joins the two halves and is worth the same to both teams.
 */
export const portalAt = (m: Maze, x: number, y: number, kind: number, left: number): Portal => ({
  kind,
  a: { x: x + 0.5, y: y + 0.5 },
  b: { x: m.w - x - 0.5, y: m.h - y - 0.5 },
  left,
});

/**
 * A new portal somewhere out of the way of the bases and of everything in `avoid`, or null if
 * there is no room. `steps` is the walking distance of every cell from the bottom base.
 */
export function createPortal(
  m: Maze,
  rng: Rng,
  steps: Int32Array,
  open: readonly Portal[],
  avoid: readonly Point[],
): Portal | null {
  const kind = open.some((p) => p.kind === 0) ? 1 : 0;
  const taken = [...avoid, ...open.flatMap((p) => [p.a, p.b])];
  const spots: Portal[] = [];
  for (let y = m.mid + 1; y < m.h; y++) {
    for (let x = 0; x < m.w; x++) {
      if (steps[y * m.w + x] < PORTAL_FROM_BASE) continue;
      const portal = portalAt(m, x, y, kind, PORTAL_FORM_TIME + PORTAL_OPEN_TIME);
      if (near(portal.a, portal.b, PORTAL_FAR)) continue;
      if (taken.some((p) => near(p, portal.a, 2) || near(p, portal.b, 2))) continue;
      spots.push(portal);
    }
  }
  return spots.length > 0 ? pick(rng, spots) : null;
}

/**
 * Carry a player who touches an open end to the other end. Like `stepBody`, both the host and
 * the player's own phone run this, so it must read nothing but its arguments.
 * Returns where the trip began and ended, or null if there was none.
 */
export function stepPortals(b: Body, portals: readonly Portal[]): { from: Point; to: Point } | null {
  const ends = portals.filter(isOpen).flatMap((p) => [
    { from: p.a, to: p.b },
    { from: p.b, to: p.a },
  ]);
  if (b.arrived) {
    // Step off the end you came out of before it takes you again, or you would bounce for ever.
    if (!ends.some(({ from }) => near(b, from, PORTAL_DIST * 1.5))) b.arrived = false;
    return null;
  }
  if (b.stun > 0) return null;
  const trip = ends.find(({ from }) => near(b, from, PORTAL_DIST));
  if (!trip) return null;
  b.x = trip.to.x;
  b.y = trip.to.y;
  b.arrived = true;
  return trip;
}
