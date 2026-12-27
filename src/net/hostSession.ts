import { DT } from '../game/constants.ts';
import { frameOfMatch, rememberPositions, type Positions } from '../game/frame.ts';
import { createMatch, joinMatch, leaveMatch, stepMatch, type Match } from '../game/match.ts';
import type { Difficulty, Input } from '../game/types.ts';
import type { PeerId, PeerRoom } from '../peers/index.ts';
import {
  CALLOUTS,
  cleanName,
  packInput,
  rosterOf,
  selfRow,
  takeSnapshot,
  unpackInput,
  type HostMessage,
  type InputRow,
  type LobbyPlayer,
  type Message,
} from './protocol.ts';
import type { Frame, Session } from './session.ts';
import { SessionBase } from './sessionBase.ts';

const TICKS_PER_SNAPSHOT = 2;
/** Inputs to keep queued at most: more would be felt as lag. */
const MAX_QUEUE = 4;
/** After this many ticks without news, a guest's avatar stops running on its last input. */
const STARVE_TICKS = 12;

/** What the game keeps about another peer in the room. */
interface Guest {
  id: PeerId;
  /** Empty until it said hello, and again once it is out of the lobby. */
  name: string;
  color: number;
  /** Said hello on the current connection. */
  online: boolean;
  connection: number;
  queue: Array<{ n: number; row: InputRow }>;
  received: number;
  ack: number;
  last: Input;
  starved: number;
}

/** The phone that made the room. It runs the match; everyone else sends it their input. */
export class HostSession extends SessionBase implements Session {
  private readonly me: LobbyPlayer;
  private readonly guests = new Map<PeerId, Guest>();
  private readonly room: PeerRoom<Message>;
  private readonly timer: number;
  private readonly stops: Array<() => void>;
  private match: Match | null = null;
  private readonly previous: Positions = new Map();
  private lastStep = performance.now();
  private accumulated = 0;

  constructor(room: PeerRoom<Message>, name: string) {
    const me: LobbyPlayer = { id: room.me, name: cleanName(name), color: 0, host: true, online: true };
    super({
      stage: 'lobby',
      isHost: true,
      me: room.me,
      players: [me],
      difficulty: 'normal',
      playing: false,
      trouble: null,
      gone: null,
      roster: [],
      score: [0, 0],
      results: [],
    });
    this.me = me;
    this.room = room;
    this.stops = [
      room.onPeers(this.onPeers),
      room.onState((state) => {
        if (state === 'closed') this.end();
      }),
      room.onMessage(this.onMessage),
    ];
    this.timer = window.setInterval(this.pump, 1000 / 60);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.onPeers();
  }

  // ---- who is here

  private onPeers = (): void => {
    const gone = new Map(this.guests);
    for (const { id, state, connection } of this.room.peers) {
      if (id === this.room.me) continue;
      gone.delete(id);
      const guest = this.guests.get(id) ?? this.addGuest(id);
      if (guest.online && (state !== 'connected' || connection !== guest.connection)) this.setOffline(guest);
      if (connection !== guest.connection) Object.assign(guest, { connection, queue: [], received: 0, ack: 0 });
    }
    for (const guest of gone.values()) this.drop(guest);
  };

  private addGuest(id: PeerId): Guest {
    const guest: Guest = {
      id,
      name: '',
      color: this.freeColor(),
      online: false,
      connection: 0,
      queue: [],
      received: 0,
      ack: 0,
      last: { mx: 0, my: 0, dash: false },
      starved: 0,
    };
    this.guests.set(id, guest);
    return guest;
  }

  private freeColor(): number {
    const used = new Set([0, ...[...this.guests.values()].map((g) => g.color)]);
    let color = 0;
    while (used.has(color)) color++;
    return color;
  }

  private onMessage = (from: PeerId, message: Message): void => {
    const guest = this.guests.get(from);
    if (!guest) return;
    switch (message.t) {
      case 'hello':
        this.welcome(guest, cleanName(message.name));
        return;
      case 'call':
        if (guest.online) this.broadcastCallout(guest.id, message.callout);
        return;
      case 'i':
        this.queueInput(guest, message.n, message.i);
    }
  };

  private welcome(guest: Guest, name: string): void {
    guest.name = name;
    guest.online = true;
    if (this.match && this.ui.stage === 'match') {
      joinMatch(this.match, { id: guest.id, name, color: guest.color });
      this.sendTo(guest, this.startMessage(this.match));
      this.shareRoster(this.match);
    }
    this.shareLobby();
  }

  /** Lost, maybe for a moment. During a match a bot plays for them until they are back. */
  private setOffline(guest: Guest): void {
    guest.online = false;
    if (this.match && this.ui.stage === 'match') leaveMatch(this.match, guest.id);
    else guest.name = '';
    this.shareLobby();
  }

  private drop(guest: Guest): void {
    this.guests.delete(guest.id);
    if (this.match) leaveMatch(this.match, guest.id);
    this.shareLobby();
  }

  private onVisibility = (): void => {
    this.broadcast({ t: 'away', away: document.hidden });
    this.lastStep = performance.now();
  };

  // ---- messages out

  private sendTo(guest: Guest, message: HostMessage, lane: 'reliable' | 'fast' = 'reliable'): void {
    this.room.send(message, { to: guest.id, lane });
  }

  /** To everyone who said hello. The room itself would also reach those who know nothing yet. */
  private broadcast(message: HostMessage): void {
    for (const guest of this.guests.values()) if (guest.online) this.sendTo(guest, message);
  }

  private shareLobby(): void {
    const others = [...this.guests.values()].filter((g) => g.name);
    const players: LobbyPlayer[] = [
      this.me,
      ...others.map(({ id, name, color, online }) => ({ id, name, color, online, host: false })),
    ];
    this.update({ players });
    this.broadcast({ t: 'lobby', players, difficulty: this.ui.difficulty, playing: this.ui.stage === 'match' });
  }

  private startMessage(m: Match): HostMessage {
    return { t: 'start', seed: m.seed, w: m.maze.w, h: m.maze.h, roster: rosterOf(m) };
  }

  private shareRoster(m: Match): void {
    const roster = rosterOf(m);
    this.update({ roster });
    this.broadcast({ t: 'roster', roster });
  }

  private broadcastCallout(from: string, callout: number): void {
    if (!Number.isInteger(callout) || !CALLOUTS[callout]) return;
    this.happen({ kind: 'callout', from, callout });
    this.broadcast({ t: 'callout', from, callout });
  }

  // ---- what the host's own screen can do

  callout = (index: number): void => this.broadcastCallout(this.me.id, index);

  setDifficulty = (difficulty: Difficulty): void => {
    this.update({ difficulty });
    this.shareLobby();
  };

  start = (): void => {
    for (const guest of this.guests.values()) if (!guest.online) guest.name = '';
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    const entrants = [this.me, ...[...this.guests.values()].filter((g) => g.online)];
    const people = entrants.map(({ id, name, color }) => ({ id, name, color }));
    this.match = createMatch(people, this.ui.difficulty, seed);
    this.previous.clear();
    this.accumulated = 0;
    this.lastStep = performance.now();
    for (const guest of this.guests.values()) guest.queue = [];
    this.update({ stage: 'match', roster: rosterOf(this.match), score: [0, 0], results: [] });
    this.broadcast(this.startMessage(this.match));
    this.shareLobby();
  };

  toLobby = (): void => {
    this.match = null;
    this.update({ stage: 'lobby' });
    this.shareLobby();
  };

  leave = (): void => {
    this.shutDown();
    this.room.leave();
  };

  /** Somebody other than this screen closed the room. */
  private end(): void {
    this.shutDown();
    this.update({ stage: 'gone', gone: 'stopped' });
  }

  private shutDown(): void {
    clearInterval(this.timer);
    for (const stop of this.stops) stop();
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  // ---- the match

  private queueInput(guest: Guest, newest: number, rows: InputRow[]): void {
    rows.slice(-8).forEach((row, i, all) => {
      const n = newest - (all.length - 1 - i);
      if (n <= guest.received) return;
      guest.received = n;
      guest.queue.push({ n, row });
    });
  }

  private nextInput(guest: Guest): Input {
    while (guest.queue.length > MAX_QUEUE) {
      const skipped = guest.queue.shift()!;
      // Never lose a dash press just because the packets bunched up.
      if (skipped.row[2] === 1) guest.queue[0].row = [guest.queue[0].row[0], guest.queue[0].row[1], 1];
      guest.ack = skipped.n;
    }
    const next = guest.queue.shift();
    if (next) {
      guest.ack = next.n;
      guest.last = unpackInput(next.row);
      guest.starved = 0;
      return guest.last;
    }
    guest.starved++;
    return guest.starved > STARVE_TICKS ? { mx: 0, my: 0, dash: false } : { ...guest.last, dash: false };
  }

  private pump = (): void => {
    const now = performance.now();
    const elapsed = Math.min(0.25, (now - this.lastStep) / 1000);
    this.lastStep = now;
    if (!this.match || this.ui.stage !== 'match' || document.hidden) return;
    this.accumulated += elapsed;
    while (this.accumulated >= DT && this.match) {
      this.accumulated -= DT;
      this.tick(this.match);
    }
  };

  private tick(m: Match): void {
    rememberPositions(m, this.previous);
    const inputs = new Map<string, Input>();
    inputs.set(this.me.id, unpackInput(packInput(this.readControls())));
    for (const guest of this.guests.values()) inputs.set(guest.id, this.nextInput(guest));

    const events = stepMatch(m, inputs);
    if (events.length > 0) {
      this.happen({ kind: 'events', events });
      this.broadcast({ t: 'events', events });
    }
    if (m.tick % TICKS_PER_SNAPSHOT === 0 || m.phase === 'over') this.shareSnapshot(m);
    if (m.phase !== 'over') return;
    const results = m.players.map(({ id, stats }) => ({ id, stats: { ...stats } }));
    this.broadcast({ t: 'over', score: m.score, results });
    this.update({ stage: 'over', score: [...m.score], results });
    this.shareLobby();
  }

  private shareSnapshot(m: Match): void {
    const shared = takeSnapshot(m);
    for (const guest of this.guests.values()) {
      if (!guest.online) continue;
      const p = m.players.find((q) => q.id === guest.id);
      this.sendTo(guest, p ? { ...shared, me: selfRow(p), ack: guest.ack } : shared, 'fast');
    }
  }

  frame = (now: number): Frame | null => {
    if (!this.match) return null;
    const running = this.ui.stage === 'match' && !document.hidden;
    const ahead = running ? this.accumulated + Math.max(0, now - this.lastStep) / 1000 : DT;
    return frameOfMatch(this.match, this.previous, ahead, this.me.id);
  };
}
