import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distances } from '../src/game/bots.ts';
import { createMaze, hasWall, mazeSize } from '../src/game/maze.ts';

const sizes = [3, 5, 8].map(mazeSize);

test('every cell is reachable, and no cell is a dead end', () => {
  for (const { w, h } of sizes) {
    for (let seed = 1; seed <= 60; seed++) {
      const m = createMaze(seed, w, h);
      const d = distances(m, Math.floor(m.homes[0].y) * w + Math.floor(m.homes[0].x));
      assert.ok(d.every((n) => n >= 0), `seed ${seed}: unreachable cell`);
      for (let c = 0; c < w * h; c++) {
        const walls = [0, 1, 2, 3].filter((k) => hasWall(m, c % w, Math.floor(c / w), k)).length;
        assert.ok(walls <= 2, `seed ${seed}: dead end at ${c % w},${Math.floor(c / w)}`);
      }
    }
  }
});

test('the maze is the same for both teams and closed at its border', () => {
  for (const { w, h } of sizes) {
    for (let seed = 1; seed <= 20; seed++) {
      const m = createMaze(seed, w, h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          for (let k = 0; k < 4; k++) {
            assert.equal(hasWall(m, x, y, k), hasWall(m, w - 1 - x, h - 1 - y, (k + 2) % 4));
          }
        }
        assert.ok(hasWall(m, 0, y, 3) && hasWall(m, w - 1, y, 1));
      }
      for (let x = 0; x < w; x++) assert.ok(hasWall(m, x, 0, 0) && hasWall(m, x, h - 1, 2));
    }
  }
});

test('a seed gives the same maze every time', () => {
  assert.deepEqual(createMaze(42, 11, 19), createMaze(42, 11, 19));
  assert.notDeepEqual(createMaze(42, 11, 19).hz, createMaze(43, 11, 19).hz);
});
