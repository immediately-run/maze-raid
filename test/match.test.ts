import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAPTURES_TO_WIN, PLAYER_R, TICK_RATE } from '../src/game/constants.ts';
import { createMatch, joinMatch, leaveMatch, stepMatch, type Match } from '../src/game/match.ts';
import { stepBody } from '../src/game/movement.ts';
import { createMaze, hasWall } from '../src/game/maze.ts';
import { createRng } from '../src/game/rng.ts';
import type { Body, GameEvent } from '../src/game/types.ts';

const none = new Map();
const human = (id: string) => ({ id, name: id, color: 0 });

/** Play a match to its end with a bot at every avatar. */
function playOut(m: Match): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; i < 400 * TICK_RATE && m.phase !== 'over'; i++) events.push(...stepMatch(m, none));
  return events;
}

function skipCountdown(m: Match): void {
  while (m.phase === 'countdown') stepMatch(m, none);
}

const body = (x: number, y: number): Body => ({
  x, y, vx: 0, vy: 0, dash: 0, cooldown: 0, stun: 0, carrying: false, arrived: false, pace: 1,
});

test('bots finish matches, score, and never leave the maze', () => {
  for (const people of [1, 5, 8]) {
    let captures = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const m = createMatch(Array.from({ length: people }, (_, i) => human(`p${i}`)), 'normal', seed);
      for (const p of m.players) leaveMatch(m, p.id);
      const events = playOut(m);
      assert.equal(m.phase, 'over');
      captures += events.filter((e) => e.t === 'capture').length;
      for (const p of m.players) {
        assert.ok(p.x > PLAYER_R && p.x < m.maze.w - PLAYER_R && p.y > PLAYER_R && p.y < m.maze.h - PLAYER_R);
      }
      assert.ok(Math.max(...m.score) <= CAPTURES_TO_WIN);
    }
    assert.ok(captures >= 6, `only ${captures} captures in 6 matches of ${people}`);
  }
});

test('no input can push a player through a wall, dashing included', () => {
  const rng = createRng(7);
  for (let seed = 1; seed <= 12; seed++) {
    const maze = createMaze(seed, 11, 19);
    const b = body(5.5, 17.5);
    let input = { mx: 0, my: 0, dash: true };
    for (let i = 0; i < 4000; i++) {
      if (i % 9 === 0) {
        const a = rng() * Math.PI * 2;
        input = { mx: Math.cos(a), my: Math.sin(a), dash: true };
      }
      b.cooldown = 0;
      const [x, y] = [Math.floor(b.x), Math.floor(b.y)];
      stepBody(b, input, maze);
      const [nx, ny] = [Math.floor(b.x), Math.floor(b.y)];
      if (nx !== x && ny === y) assert.ok(!hasWall(maze, x, y, nx > x ? 1 : 3), 'crossed a vertical wall');
      if (ny !== y && nx === x) assert.ok(!hasWall(maze, x, y, ny > y ? 2 : 0), 'crossed a horizontal wall');
    }
  }
});

test('an intruder is tagged, loses the flag and goes back to base', () => {
  const m = createMatch([human('a')], 'normal', 3);
  skipCountdown(m);
  const a = m.players[0];
  const bot = m.players.find((p) => p.team === 1)!;
  Object.assign(a, m.maze.homes[1]);
  const grabbed = stepMatch(m, none);
  assert.ok(grabbed.some((e) => e.t === 'grab' && e.who === 'a'));
  Object.assign(bot, { x: a.x + 0.1, y: a.y, stun: 0 });
  const tagged = stepMatch(m, none);
  assert.ok(tagged.some((e) => e.t === 'tag' && e.who === 'a'));
  assert.equal(m.flags[1].state, 'dropped');
  assert.ok(!a.carrying && a.stun > 0 && a.y > m.maze.mid);
});

test('nobody is tagged on their own half', () => {
  const m = createMatch([human('a')], 'normal', 3);
  skipCountdown(m);
  const bot = m.players.find((p) => p.team === 1)!;
  const a = m.players[0];
  Object.assign(bot, { x: a.x, y: a.y, shield: 0 });
  const events = stepMatch(m, none);
  assert.ok(events.some((e) => e.t === 'tag' && e.who === bot.id));
  assert.ok(!events.some((e) => e.t === 'tag' && e.who === 'a'));
});

test('carrying the flag home scores, and three captures win', () => {
  const m = createMatch([human('a')], 'easy', 5);
  skipCountdown(m);
  const a = m.players[0];
  for (let n = 1; n <= CAPTURES_TO_WIN; n++) {
    Object.assign(a, m.maze.homes[1], { stun: 0, shield: 9 });
    stepMatch(m, none);
    Object.assign(a, m.maze.homes[0]);
    stepMatch(m, none);
    assert.equal(m.score[0], n);
  }
  assert.equal(m.phase, 'over');
});

test('a late joiner takes over an ally bot, and beyond that both teams grow', () => {
  const m = createMatch([human('a')], 'normal', 9);
  joinMatch(m, human('b'));
  joinMatch(m, human('c'));
  assert.equal(m.players.length, 6);
  assert.equal(m.players.filter((p) => p.human).length, 3);
  joinMatch(m, human('d'));
  assert.equal(m.players.filter((p) => p.team === 0).length, 4);
  assert.equal(m.players.filter((p) => p.team === 1).length, 4);
  leaveMatch(m, 'b');
  joinMatch(m, human('b'));
  assert.equal(m.players.length, 8);
});
