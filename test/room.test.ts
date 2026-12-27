import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanName, packInput, unpackInput, type InputRow } from '../src/net/protocol.ts';
import { codeFromPath, createCode, openRoom } from '../src/peers/room.ts';

test('an invite path gives back its code, and nothing else does', () => {
  const code = createCode();
  assert.equal(codeFromPath(`/j/${code}`), code);
  assert.equal(codeFromPath(`/j/${code}/`), code);
  assert.equal(codeFromPath(`j/${code}`), code);
  for (const path of ['/', '/j/', '/j/short', '/files/src/App.tsx', `/j/${code}x`]) assert.equal(codeFromPath(path), null);
});

test('only the same room can read a sealed message', async () => {
  const code = createCode();
  const [a, b, other] = await Promise.all([openRoom(code), openRoom(code), openRoom(createCode())]);
  const text = await a.seal({ hello: 'you' });
  assert.deepEqual(await b.unseal(text), { hello: 'you' });
  assert.equal(await other.unseal(text), null);
  assert.equal(await b.unseal('junk'), null);
  assert.equal(a.topic, b.topic);
  assert.notEqual(a.topic, other.topic);
  assert.ok(!a.topic.includes(code));
});

test('input from the network is bounded', () => {
  assert.deepEqual(unpackInput(packInput({ mx: 0.5, my: -1, dash: true })), { mx: 0.5, my: -1, dash: true });
  assert.deepEqual(unpackInput([9000, null, 1] as unknown as InputRow), { mx: 1, my: 0, dash: true });
  assert.equal(cleanName('  a\u0000b  '), 'ab');
  assert.equal(cleanName(''), 'Player');
  assert.equal(cleanName({}), 'Player');
});
