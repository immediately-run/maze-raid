import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distances } from '../src/game/bots.ts';
import { DT, PORTAL_FROM_BASE, PORTAL_OPEN_TIME, TICK_RATE } from '../src/game/constants.ts';
import { createMatch, leaveMatch, stepMatch, type Match } from '../src/game/match.ts';
import { territory } from '../src/game/maze.ts';
import { isOpen, portalAt } from '../src/game/portals.ts';
import type { GameEvent, Portal } from '../src/game/types.ts';

const none = new Map();
const person = (i: number) => ({ id: `p${i}`, name: `p${i}`, color: 0 });

function start(people = 1, seed = 4): Match {
  const m = createMatch(Array.from({ length: people }, (_, i) => person(i)), 'normal', seed);
  while (m.phase === 'countdown') stepMatch(m, none);
  return m;
}

/** A match with only one person in it, so nothing else happens. */
function alone(): { m: Match; portal: Portal } {
  const m = start();
  m.players = m.players.slice(0, 1);
  const portal = portalAt(m.maze, 0, m.maze.h - 3, 0, PORTAL_OPEN_TIME);
  m.portals = [portal];
  return { m, portal };
}

test('portals come and go, join the two halves evenly, and stay away from the flags', () => {
  for (const people of [1, 5, 8]) {
    const m = start(people, people);
    const seen = new Set<Portal>();
    let without = 0;
    for (let i = 0; i < 120 * TICK_RATE; i++) {
      m.clock = 99;
      m.score = [0, 0];
      stepMatch(m, none);
      m.portals.forEach((p) => seen.add(p));
      if (m.portals.length === 0) without++;
      assert.ok(m.portals.length <= (people > 3 ? 2 : 1));
    }
    assert.ok(seen.size >= 5, `${seen.size} portals in two minutes`);
    assert.ok(people > 3 || without > 20 * TICK_RATE, 'there are quiet times');
    assert.ok(new Set([...seen].map((p) => `${p.a.x},${p.a.y}`)).size > 3, 'in different places');
    for (const { a, b } of seen) {
      assert.deepEqual([territory(m.maze, a.y), territory(m.maze, b.y)], [0, 1]);
      assert.deepEqual([a.x + b.x, a.y + b.y], [m.maze.w, m.maze.h]);
      for (const [end, home] of [[a, m.maze.homes[0]], [b, m.maze.homes[1]]]) {
        const steps = distances(m.maze, Math.floor(home.y) * m.maze.w + Math.floor(home.x));
        assert.ok(steps[Math.floor(end.y) * m.maze.w + Math.floor(end.x)] >= PORTAL_FROM_BASE);
      }
    }
  }
});

test('a portal carries a player across once, and back only after stepping off', () => {
  const { m, portal } = alone();
  const [p] = m.players;
  Object.assign(p, { x: portal.a.x, y: portal.a.y, shield: 0 });
  assert.ok(stepMatch(m, none).some((e) => e.t === 'warp' && e.who === p.id));
  assert.deepEqual([p.x, p.y], [portal.b.x, portal.b.y]);
  assert.ok(p.shield > 0, 'safe for a moment');
  for (let i = 0; i < 30; i++) assert.ok(!stepMatch(m, none).some((e) => e.t === 'warp'), 'no bouncing');
  Object.assign(p, { y: portal.b.y + 1 });
  stepMatch(m, none);
  Object.assign(p, portal.b);
  assert.ok(stepMatch(m, none).some((e) => e.t === 'warp'));
  assert.deepEqual([p.x, p.y], [portal.a.x, portal.a.y]);
});

test('a portal that is still forming, or has closed, is only floor', () => {
  const { m, portal } = alone();
  const [p] = m.players;
  portal.left = PORTAL_OPEN_TIME + 0.5;
  Object.assign(p, portal.a);
  assert.ok(!stepMatch(m, none).some((e) => e.t === 'warp'));
  portal.left = DT / 2;
  assert.ok(!stepMatch(m, none).some((e) => e.t === 'warp'));
  assert.equal(m.portals.length, 0);
});

test('a flag travels with its carrier', () => {
  const { m, portal } = alone();
  const [p] = m.players;
  Object.assign(p, m.maze.homes[1]);
  stepMatch(m, none);
  assert.ok(p.carrying);
  Object.assign(p, portal.b);
  stepMatch(m, none);
  assert.ok(p.carrying);
  assert.deepEqual([m.flags[1].x, m.flags[1].y], [portal.a.x, portal.a.y]);
});

test('bots travel by portal, on purpose', () => {
  let trips = 0;
  let homeward = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const m = createMatch([person(0)], 'normal', seed);
    leaveMatch(m, 'p0');
    const carrying = () => new Set(m.players.filter((p) => p.carrying).map((p) => p.id));
    for (let i = 0; i < 400 * TICK_RATE && m.phase !== 'over'; i++) {
      const before = carrying();
      const events: GameEvent[] = stepMatch(m, none);
      for (const e of events) {
        if (e.t !== 'warp') continue;
        trips++;
        const p = m.players.find((q) => q.id === e.who)!;
        if (before.has(e.who) && territory(m.maze, p.y) === p.team) homeward++;
      }
      assert.ok(m.portals.every((p) => p.left > 0 && (isOpen(p) || p.left > PORTAL_OPEN_TIME)));
    }
    assert.equal(m.phase, 'over');
  }
  assert.ok(trips >= 12, `${trips} trips`);
  assert.ok(homeward >= 1, `${homeward} carried a flag home`);
});
