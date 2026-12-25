import { DT, MAX_HUMANS } from '../game/constants.ts';
import { frameOfMatch, rememberPositions, type Positions } from '../game/frame.ts';
import { createMatch, joinMatch, leaveMatch, stepMatch, type Match } from '../game/match.ts';
import type { Difficulty, Input } from '../game/types.ts';
import { createLink, type Link } from './link.ts';
import {
  CALLOUTS,
  cleanName,
  packInput,
  rosterOf,
  selfRow,
  takeSnapshot,
  unpackInput,
  VERSION,
  type GuestMessage,
  type HostMessage,
  type InputRow,
  type LobbyPlayer,
} from './protocol.ts';
import type { Room } from './room.ts';
import type { Frame, Session } from './session.ts';
import { SessionBase } from './sessionBase.ts';
import { HOST_ADDRESS, openSignaling, type Signal, type Signaling } from './signaling.ts';

const TICKS_PER_SNAPSHOT = 2;
const GUEST_SILENCE_MS = 6000;
/** A connection that is still being made gets longer. */
const CONNECTING_MS = 20_000;
const RESEND_ANSWER_MS = 1500;
/** Inputs to keep queued at most: more would be felt as lag. */
const MAX_QUEUE = 4;
/** After this many ticks without news, a guest's avatar stops running on its last input. */
const STARVE_TICKS = 12;

interface Guest {
  id: string;
  name: string;
  color: number;
  /** Said hello on a live connection. */
  online: boolean;
  link: Link;
  attempt: string;
  answer: string | null;
  answeredAt: number;
  heardAt: number;
  queue: Array<{ n: number; row: InputRow }>;
  received: number;
  ack: number;
  last: Input;
  starved: number;
}

/** The phone that made the room. It runs the match; everyone else sends it their input. */
export class HostSession extends SessionBase implements Session {
  private readonly me: LobbyPlayer;
  private readonly guests = new Map<string, Guest>();
  private readonly signaling: Signaling;
  private readonly timers: number[] = [];
  private match: Match | null = null;
  private readonly previous: Positions = new Map();
  private lastStep = performance.now();
  private accumulated = 0;

  constructor(room: Room, id: string, name: string) {
    const me: LobbyPlayer = { id, name: cleanName(name), color: 0, host: true, online: true };
    super({
      stage: 'lobby',
      isHost: true,
      me: id,
      code: room.code,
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
    this.signaling = openSignaling(room, HOST_ADDRESS, (s) => void this.onSignal(s));
    this.timers.push(window.setInterval(this.pump, 1000 / 60), window.setInterval(this.checkGuests, 1000));
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', this.leave);
  }

  // ---- connections

  private async onSignal(signal: Signal): Promise<void> {
    if (signal.kind !== 'offer') return;
    const known = this.guests.get(signal.from);
    if (known?.attempt === signal.attempt) {
      // The same offer over another relay, or again because our answer got lost.
      const now = performance.now();
      if (known.answer && now - known.answeredAt > RESEND_ANSWER_MS) {
        known.answeredAt = now;
        void this.reply(signal, 'answer', known.answer);
      }
      return;
    }
    if (!known && this.guests.size + 1 >= MAX_HUMANS) {
      void this.reply(signal, 'full', '');
      return;
    }

    const link = createLink({
      onOpen: () => undefined,
      onMessage: (message) => this.onMessage(guest, link, message as GuestMessage),
      onClose: () => this.onClosed(guest, link),
    });
    const guest: Guest = known ?? {
      id: signal.from,
      name: '',
      color: this.freeColor(),
      online: false,
      link,
      attempt: signal.attempt,
      answer: null,
      answeredAt: 0,
      heardAt: performance.now(),
      queue: [],
      received: 0,
      ack: 0,
      last: { mx: 0, my: 0, dash: false },
      starved: 0,
    };
    const old = guest.link;
    Object.assign(guest, {
      link,
      attempt: signal.attempt,
      answer: null,
      heardAt: performance.now(),
      queue: [],
      received: 0,
      ack: 0,
    });
    this.guests.set(guest.id, guest);
    if (old !== link) old.close();

    try {
      const answer = await link.accept(signal.sdp);
      if (guest.attempt !== signal.attempt || answer === null) return;
      guest.answer = answer;
      guest.answeredAt = performance.now();
      void this.reply(signal, 'answer', answer);
    } catch {
      link.close();
    }
  }

  private reply(to: Signal, kind: Signal['kind'], sdp: string): Promise<void> {
    return this.signaling.send({ kind, from: HOST_ADDRESS, to: to.from, attempt: to.attempt, sdp });
  }

  private freeColor(): number {
    const used = new Set([0, ...[...this.guests.values()].map((g) => g.color)]);
    let color = 0;
    while (used.has(color)) color++;
    return color;
  }

  private onMessage(guest: Guest, link: Link, message: GuestMessage): void {
    if (guest.link !== link || typeof message !== 'object' || message === null) return;
    guest.heardAt = performance.now();
    switch (message.t) {
      case 'hello':
        if (message.version !== VERSION) {
          this.sendTo(guest, { t: 'refuse', reason: 'version' });
          return;
        }
        this.welcome(guest, cleanName(message.name));
        return;
      case 'callout':
        if (guest.online) this.broadcastCallout(guest.id, message.callout);
        return;
      case 'ping':
        this.sendTo(guest, { t: 'pong' });
        return;
      case 'bye':
        this.drop(guest);
        return;
      case 'i':
        this.queueInput(guest, message.n, message.i);
    }
  }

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

  private onClosed(guest: Guest, link: Link): void {
    if (guest.link === link && this.guests.get(guest.id) === guest) this.setOffline(guest);
  }

  /** Lost, maybe for a moment. During a match a bot plays for them until they are back. */
  private setOffline(guest: Guest): void {
    guest.online = false;
    if (this.match && this.ui.stage === 'match') leaveMatch(this.match, guest.id);
    else this.guests.delete(guest.id);
    this.shareLobby();
  }

  private drop(guest: Guest): void {
    this.guests.delete(guest.id);
    guest.online = false;
    if (this.match) leaveMatch(this.match, guest.id);
    guest.link.close();
    this.shareLobby();
  }

  private checkGuests = (): void => {
    if (document.hidden) return;
    const now = performance.now();
    for (const guest of this.guests.values()) {
      if (now - guest.heardAt < (guest.online ? GUEST_SILENCE_MS : CONNECTING_MS)) continue;
      // Closing a connection reports back through `onClosed`.
      if (guest.online) guest.link.close();
      else if (!guest.name) {
        this.guests.delete(guest.id);
        guest.link.close();
      }
    }
  };

  private onVisibility = (): void => {
    this.broadcast({ t: 'away', away: document.hidden });
    const now = performance.now();
    this.lastStep = now;
    // Nobody could be heard while this phone slept, so nobody is late yet.
    for (const guest of this.guests.values()) guest.heardAt = now;
  };

  // ---- messages out

  private sendTo(guest: Guest, message: HostMessage): void {
    guest.link.send(message);
  }

  private broadcast(message: HostMessage): void {
    for (const guest of this.guests.values()) if (guest.online) guest.link.send(message);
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
    for (const guest of [...this.guests.values()]) if (guest.name && !guest.online) this.guests.delete(guest.id);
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
    this.broadcast({ t: 'bye' });
    for (const t of this.timers) clearInterval(t);
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('pagehide', this.leave);
    this.signaling.close();
    const links = [...this.guests.values()].map((g) => g.link);
    this.guests.clear();
    // Give the goodbye a moment to leave before the connections go.
    window.setTimeout(() => links.forEach((l) => l.close()), 200);
  };

  // ---- the match

  private queueInput(guest: Guest, newest: number, rows: InputRow[]): void {
    if (!Number.isInteger(newest) || !Array.isArray(rows)) return;
    rows.slice(-8).forEach((row, i, all) => {
      const n = newest - (all.length - 1 - i);
      if (n <= guest.received || !Array.isArray(row)) return;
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
      guest.link.sendFast(p ? { ...shared, me: selfRow(p), ack: guest.ack } : shared);
    }
  }

  frame = (now: number): Frame | null => {
    if (!this.match) return null;
    const running = this.ui.stage === 'match' && !document.hidden;
    const ahead = running ? this.accumulated + Math.max(0, now - this.lastStep) / 1000 : DT;
    return frameOfMatch(this.match, this.previous, ahead, this.me.id);
  };
}
