import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gravityOf, tiltVector } from '../src/input/tilt.ts';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.05, `${a} is not close to ${b}`);

test('however the phone is held at rest, that is standing still', () => {
  for (const beta of [0, 40, 85, 110, -30]) {
    const rest = gravityOf(beta, 3, 0);
    const v = tiltVector(rest, rest);
    assert.deepEqual([v.x, v.y], [0, 0]);
  }
});

test('leaning right runs right, leaning the top away runs up, from any resting angle', () => {
  for (const beta of [10, 45, 80]) {
    const rest = gravityOf(beta, 0, 0);
    assert.ok(tiltVector(gravityOf(beta - 15, 0, 0), rest).y < -0.7);
    assert.ok(tiltVector(gravityOf(beta + 15, 0, 0), rest).y > 0.7);
  }
  const rest = gravityOf(40, 0, 0);
  const right = tiltVector(gravityOf(40, 15, 0), rest);
  assert.ok(right.x > 0.5);
  assert.ok(tiltVector(gravityOf(40, -15, 0), rest).x < -0.5);
});

test('directions follow the screen when the phone is on its side', () => {
  // Turned a quarter counter-clockwise: the phone's right edge is the player's top edge.
  const rest = gravityOf(0, -40, 90);
  near(rest.x, 0);
  assert.ok(rest.y > 0.5);
  assert.ok(tiltVector(gravityOf(0, -25, 90), rest).y < -0.7);
  assert.ok(tiltVector(gravityOf(15, -40, 90), rest).x > 0.5);
});

test('a tremor is not a movement', () => {
  const v = tiltVector(gravityOf(42, 1.5, 0), gravityOf(40, 0, 0));
  assert.deepEqual([v.x, v.y], [0, 0]);
});
