import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { Input } from '../src/game/types.ts';
import { decodeMessage } from '../src/net/decode.ts';
import { GuestSession } from '../src/net/guestSession.ts';
import { HostSession } from '../src/net/hostSession.ts';
import type { Message } from '../src/net/protocol.ts';
import type { Session } from '../src/net/session.ts';
import { PeerRoomError } from '../src/peers/index.ts';
import { FakeRoom } from './fakeRoom.ts';

// The sessions need a page for its timers and for whether it is visible.
const page = Object.assign(new EventTarget(), { hidden: false });
Object.assign(globalThis, { window: globalThis, document: page });

const open: Session[] = [];
afterEach(() => {
  for (const session of open.splice(0)) session.leave();
  page.hidden = false;
});

const wait = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (what: string, done: () => boolean, ms = 6000): Promise<void> => {
  for (const end = performance.now() + ms; !done(); await wait(10)) {
    if (performance.now() > end) assert.fail(`never happened: ${what}`);
  }
};

function hostGame() {
  const room = new FakeRoom<Message>(decodeMessage);
  const host = new HostSession(room.hub, 'Hana');
  open.push(host);
  const join = async (id: string, name: string) => {
    const guest = new GuestSession(async () => room.join(id), name);
    open.push(guest);
    await wait();
    return guest;
  };
  return { room, host, join };
}
const names = (s: Session) => s.getUi().players.map((p) => p.name + (p.online ? '' : '?'));

test('a guest gets the lobby after its hello, and everyone sees who is there', async () => {
  const { room, host, join } = hostGame();
  const gus = await join('g1', 'Gus');
  const mia = await join('g2', 'Mia');
  for (const s of [host, gus, mia]) assert.deepEqual(names(s), ['Hana', 'Gus', 'Mia']);
  assert.equal(gus.getUi().stage, 'lobby');
  assert.equal(gus.getUi().me, 'g1');
  assert.deepEqual(new Set(host.getUi().players.map((p) => p.color)).size, 3);
  mia.leave();
  assert.deepEqual(names(gus), ['Hana', 'Gus']);
  assert.deepEqual(room.dropped, []);
});

test('a match: input goes up, snapshots come back, and nothing the game sends is refused', async () => {
  const { room, host, join } = hostGame();
  const gus = await join('g1', 'Gus');
  host.start();
  assert.equal(gus.getUi().stage, 'match');
  const late = await join('g2', 'Late');
  assert.equal(late.getUi().stage, 'match');
  assert.equal(gus.getUi().roster.filter((r) => r.human).length, 3);

  await until('the countdown ends', () => gus.frame(performance.now())?.phase === 'play');
  const input: Input = { mx: 0.7, my: 0.7, dash: true };
  gus.setControls(() => input);
  await until('the guest dashes on its own screen', () => (gus.frame(performance.now())?.cooldown ?? 0) > 0);
  await until('the host has seen it too', () => (host.frame(performance.now())?.avatars ?? []).some((a) => a.id === 'g1' && a.dashing));

  const heard: number[] = [];
  host.onHappening((h) => h.kind === 'callout' && heard.push(h.callout));
  gus.callout(2);
  assert.deepEqual(heard, [2]);
  assert.deepEqual(room.dropped, []);
});

test('a guest who drops out in a match is played by a bot, and says hello again when back', async () => {
  const { room, host, join } = hostGame();
  const gus = await join('g1', 'Gus');
  host.start();
  room.set('g1', 'reconnecting');
  assert.equal(gus.getUi().trouble, 'reconnecting');
  assert.deepEqual(names(host), ['Hana', 'Gus?']);
  room.set('g1', 'connected');
  assert.equal(gus.getUi().trouble, null);
  assert.equal(gus.getUi().stage, 'match');
  assert.deepEqual(names(host), ['Hana', 'Gus']);

  room.set('g1', 'reconnecting');
  room.forget('g1');
  assert.deepEqual(names(host), ['Hana']);
  assert.equal(host.getUi().roster.filter((r) => r.human).length, 2, 'the avatar stays');
});

test('a new connection counts even if nobody noticed that the old one was gone', async () => {
  const { room, host, join } = hostGame();
  const gus = await join('g1', 'Gus');
  host.start();
  await until('a first snapshot', () => gus.frame(performance.now()) !== null);
  room.set('g1', 'connected');
  assert.equal(gus.getUi().stage, 'match');
  assert.deepEqual(names(host), ['Hana', 'Gus']);
  assert.equal(gus.frame(performance.now()), null, 'the match started over from the host’s state');
  await until('snapshots go on', () => gus.frame(performance.now()) !== null);
});

test('a guest who drops out in the lobby is off the list until back', async () => {
  const { room, host, join } = hostGame();
  await join('g1', 'Gus');
  room.set('g1', 'reconnecting');
  assert.deepEqual(names(host), ['Hana']);
  room.set('g1', 'connected');
  assert.deepEqual(names(host), ['Hana', 'Gus']);
});

test('the match pauses while the host’s page is hidden', async () => {
  const { host, join } = hostGame();
  const gus = await join('g1', 'Gus');
  host.start();
  page.hidden = true;
  page.dispatchEvent(new Event('visibilitychange'));
  assert.equal(gus.getUi().trouble, 'host-away');
  page.hidden = false;
  page.dispatchEvent(new Event('visibilitychange'));
  assert.equal(gus.getUi().trouble, null);
});

test('when the room closes, each side says why', async () => {
  const cases = [
    ['hub-left', 'host-left'],
    ['hub-lost', 'lost'],
    ['network', 'lost'],
    ['removed', 'removed'],
    ['revoked', 'stopped'],
  ] as const;
  for (const [why, gone] of cases) {
    const { room, join } = hostGame();
    const gus = await join('g1', 'Gus');
    room.close('g1', why);
    assert.equal(gus.getUi().stage, 'gone');
    assert.equal(gus.getUi().gone, gone);
  }
  const { room, host } = hostGame();
  room.close('hub', 'left');
  assert.equal(host.getUi().gone, 'stopped');
});

test('a guest who does not get in is told why', async () => {
  const cases = [
    [new PeerRoomError('not-found', 'empty'), 'no-host'],
    [new PeerRoomError('not-found', 'old-link'), 'old-link'],
    [new PeerRoomError('conflict', 'full'), 'full'],
    [new PeerRoomError('conflict', 'closed'), 'no-entry'],
    [new PeerRoomError('conflict', 'app-version'), 'version'],
    [new PeerRoomError('timeout', 'no-connection'), 'blocked'],
    [new PeerRoomError('cancelled'), 'stopped'],
    [new Error('no WebRTC'), 'unsupported'],
  ] as const;
  for (const [error, gone] of cases) {
    const gus = new GuestSession(() => Promise.reject(error), 'Gus');
    open.push(gus);
    await wait();
    assert.equal(gus.getUi().gone, gone);
  }
});

test('a guest who leaves before being let in does not stay in the room', async () => {
  const { room, host } = hostGame();
  let given: AbortSignal | undefined;
  const gus = new GuestSession(async (signal) => {
    given = signal;
    await wait(20);
    return room.join('g1');
  }, 'Gus');
  gus.leave();
  assert.equal(given?.aborted, true);
  await wait(40);
  assert.deepEqual(room.hub.peers.map((p) => p.id), ['hub']);
  assert.deepEqual(names(host), ['Hana']);
});

test('a guest cannot speak as the host or as another guest', async () => {
  const { room, host, join } = hostGame();
  const gus = await join('g1', 'Gus');
  const mia = await join('g2', 'Mia');
  room.inject('g1', 'g2', { t: 'callout', from: 'hub', callout: 0 });
  room.inject('g1', 'hub', { t: 'start', seed: 1, w: 11, h: 19, roster: [] });
  assert.equal(host.getUi().stage, 'lobby');
  const heard: string[] = [];
  mia.onHappening((h) => h.kind === 'callout' && heard.push(h.from));
  room.inject('g1', 'g2', { t: 'callout', from: 'hub', callout: 0 });
  gus.callout(1);
  assert.deepEqual(heard, ['g1']);
});
