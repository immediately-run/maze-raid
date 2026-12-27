import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMatch, stepMatch } from '../src/game/match.ts';
import { decodeMessage } from '../src/net/decode.ts';
import { rosterOf, selfRow, takeSnapshot, type Message } from '../src/net/protocol.ts';

const sent = (message: Message): unknown => JSON.parse(JSON.stringify(message));

test('everything whole matches produce gets through unchanged', () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 6; seed++) {
    const people = Array.from({ length: seed }, (_, i) => ({ id: `p${i}`, name: `Player ${i}`, color: i }));
    const m = createMatch(people, 'hard', seed * 7919);
    // Nobody at the controls: bots play for everyone, which is what makes things happen.
    for (const p of m.players) p.auto = true;
    const pass = (message: Message) => assert.deepEqual(decodeMessage(sent(message)), sent(message));
    pass({ t: 'start', seed: m.seed, w: m.maze.w, h: m.maze.h, roster: rosterOf(m) });
    while (m.phase !== 'over') {
      const events = stepMatch(m, new Map());
      for (const e of events) seen.add(e.t);
      if (events.length > 0) pass({ t: 'events', events });
      if (m.tick % 10 === 0) pass({ ...takeSnapshot(m), me: selfRow(m.players[0]), ack: m.tick });
    }
    pass({ t: 'over', score: m.score, results: m.players.map(({ id, stats }) => ({ id, stats })) });
  }
  const all = ['tag', 'grab', 'drop', 'return', 'capture', 'portal', 'warp', 'go', 'over'];
  assert.deepEqual(all.filter((t) => !seen.has(t)), [], 'events these matches never had');
});

test('anything else is dropped', () => {
  const start = { t: 'start', seed: 1, w: 11, h: 19, roster: [] };
  assert.ok(decodeMessage(start));
  const wrong: unknown[] = [
    null,
    undefined,
    'hello',
    [],
    {},
    { t: 'toString' },
    { t: '__proto__' },
    { t: 'hello' },
    { t: 'hello', name: 'x'.repeat(65) },
    { ...start, w: 1e9 },
    { ...start, h: 19.5 },
    { ...start, seed: null },
    { t: 'i', n: 1, i: [[0, 0]] },
    { t: 'i', n: 1, i: [[0, '0', 1]] },
    { t: 'i', n: 1, i: Array(65).fill([0, 0, 0]) },
    { t: 'events', events: [{ t: 'warp', who: 'a', from: { x: 1 }, to: { x: 1, y: 1 } }] },
    { t: 'events', events: [{ t: 'explode' }] },
    { t: 'away', away: 1 },
  ];
  for (const value of wrong) assert.equal(decodeMessage(value), null, JSON.stringify(value));
});
