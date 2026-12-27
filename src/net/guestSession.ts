import { DT, TICK_RATE } from '../game/constants.ts';
import { createMaze, type Maze } from '../game/maze.ts';
import { stepBody } from '../game/movement.ts';
import { portalAt, stepPortals } from '../game/portals.ts';
import type { Body, MatchPhase, Point, Portal } from '../game/types.ts';
import type { PeerRoom } from '../peers/index.ts';
import { goneAfter, goneOn } from './gone.ts';
import {
  BIT,
  cleanName,
  flagState,
  packInput,
  unpackInput,
  type GuestMessage,
  type HostMessage,
  type InputRow,
  type Message,
  type Snapshot,
} from './protocol.ts';
import type { Frame, FrameFlag, GoneReason, Session } from './session.ts';
import { lerp, lerpAngle, SessionBase } from './sessionBase.ts';

/** Others are drawn this many ticks in the past, so there is always a next position to move to. */
const DELAY_TICKS = 4;
const INPUTS_PER_PACKET = 4;
const SNAPSHOTS_KEPT = 20;

const moving = (phase: MatchPhase): boolean => phase === 'play' || phase === 'sudden';

/** A phone that opened an invite link. It predicts its own avatar and is corrected by the host. */
export class GuestSession extends SessionBase implements Session {
  private readonly name: string;
  private readonly timer: number;
  /** Gives up joining when this phone leaves before it is in. */
  private readonly waiting = new AbortController();
  private room: PeerRoom<Message> | null = null;
  private readonly stops: Array<() => void> = [];
  /** The connection to the host that we have said hello on. */
  private greeted = 0;

  private maze: Maze | null = null;
  private snapshots: Snapshot[] = [];
  /** Host tick minus local tick, as good as the network lets us see it. */
  private clockOffset: number | null = null;
  private body: Body | null = null;
  private before: Point = { x: 0, y: 0 };
  /** What a correction moved us by, blended away over the next frames. */
  private error: Point = { x: 0, y: 0 };
  private pending: Array<{ n: number; row: InputRow }> = [];
  private inputNumber = 0;
  private lastStep = performance.now();
  private accumulated = 0;

  constructor(join: (signal: AbortSignal) => Promise<PeerRoom<Message>>, name: string) {
    super({
      stage: 'connecting',
      isHost: false,
      me: '',
      players: [],
      difficulty: 'normal',
      playing: false,
      trouble: null,
      gone: null,
      roster: [],
      score: [0, 0],
      results: [],
    });
    this.name = cleanName(name);
    this.timer = window.setInterval(this.pump, 1000 / 60);
    join(this.waiting.signal).then(
      (room) => this.enter(room),
      (error: unknown) => this.end(goneOn(error)),
    );
  }

  // ---- connection

  private enter(room: PeerRoom<Message>): void {
    if (this.waiting.signal.aborted) {
      room.leave();
      return;
    }
    this.room = room;
    this.update({ me: room.me });
    this.stops.push(
      room.onPeers(this.greet),
      room.onState((state, why) => {
        if (state === 'closed') this.end(goneAfter(why));
        else if (state === 'reconnecting') this.update({ trouble: 'reconnecting' });
      }),
      room.onMessage((from, message) => {
        if (from === room.hub) this.onMessage(message);
      }),
    );
    this.greet();
  }

  /** Nothing is sent again after a reconnect, so each new connection starts with a hello. */
  private greet = (): void => {
    const host = this.room?.peers.find((p) => p.id === this.room?.hub);
    if (host?.state !== 'connected' || host.connection === this.greeted) return;
    this.greeted = host.connection;
    this.send({ t: 'hello', name: this.name });
  };

  private end(reason: GoneReason): void {
    if (this.waiting.signal.aborted) return;
    this.shutDown();
    this.update({ stage: 'gone', gone: reason, trouble: null });
  }

  private shutDown(): void {
    clearInterval(this.timer);
    for (const stop of this.stops) stop();
    this.waiting.abort();
  }

  private send(message: GuestMessage, lane: 'reliable' | 'fast' = 'reliable'): void {
    this.room?.send(message, { to: this.room.hub, lane });
  }

  leave = (): void => {
    this.shutDown();
    this.room?.leave();
  };

  callout = (index: number): void => this.send({ t: 'call', callout: index });

  start = (): void => undefined;
  toLobby = (): void => undefined;
  setDifficulty = (): void => undefined;

  // ---- messages in

  private onMessage(message: Message): void {
    switch (message.t) {
      case 'lobby': {
        const { players, difficulty, playing } = message;
        // The host leads: outside a match, everyone sees the lobby unless results are up.
        const waiting = this.ui.stage === 'connecting' || (this.ui.stage === 'match' && !playing);
        const trouble = this.ui.trouble === 'reconnecting' ? null : this.ui.trouble;
        this.update({ players, difficulty, playing, trouble, ...(waiting ? { stage: 'lobby' as const } : {}) });
        return;
      }
      case 'start':
        this.begin(message);
        return;
      case 'roster':
        this.update({ roster: message.roster });
        return;
      case 'events':
        this.happen({ kind: 'events', events: message.events });
        return;
      case 'over':
        this.update({ stage: 'over', score: message.score, results: message.results });
        return;
      case 'callout':
        this.happen({ kind: 'callout', from: message.from, callout: message.callout });
        return;
      case 'away':
        this.update({ trouble: message.away ? 'host-away' : null });
        return;
      case 's':
        this.onSnapshot(message);
    }
  }

  private begin(message: Extract<HostMessage, { t: 'start' }>): void {
    this.maze = createMaze(message.seed, message.w, message.h);
    this.snapshots = [];
    this.clockOffset = null;
    this.body = null;
    this.pending = [];
    this.error = { x: 0, y: 0 };
    this.accumulated = 0;
    this.lastStep = performance.now();
    this.update({ stage: 'match', roster: message.roster, trouble: null, score: [0, 0], results: [] });
  }

  private onSnapshot(s: Snapshot): void {
    const latest = this.snapshots.at(-1);
    if (!this.maze || (latest && s.k <= latest.k)) return;
    this.snapshots.push(s);
    if (this.snapshots.length > SNAPSHOTS_KEPT) this.snapshots.shift();

    const offset = s.k - (performance.now() / 1000) * TICK_RATE;
    // Follow early packets quickly and late ones slowly: the early ones show the real delay.
    if (this.clockOffset === null || Math.abs(offset - this.clockOffset) > TICK_RATE) this.clockOffset = offset;
    else this.clockOffset += (offset - this.clockOffset) * (offset > this.clockOffset ? 0.3 : 0.03);

    if (s.me && s.ack !== undefined) this.reconcile(s.me, s.ack, s.ph);
  }

  /** Take the host's word for where we were, then replay what it has not seen yet. */
  private reconcile(me: NonNullable<Snapshot['me']>, ack: number, phase: MatchPhase): void {
    const [x, y, vx, vy, dash, cooldown, stun, carrying, arrived] = me;
    const old = this.body;
    const body: Body = {
      x, y, vx, vy, dash, cooldown, stun, carrying: carrying === 1, arrived: arrived === 1, pace: 1,
    };
    this.pending = this.pending.filter((p) => p.n > ack);
    if (moving(phase)) this.pending.forEach((p, i) => this.predict(body, p.row, i + 1));
    this.body = body;
    if (!old) {
      this.before = { x: body.x, y: body.y };
      return;
    }
    const dx = old.x - body.x;
    const dy = old.y - body.y;
    if (Math.hypot(dx, dy) > 1.2) {
      // Tagged and sent home, or badly out of step: jump, do not slide.
      this.before = { x: body.x, y: body.y };
      this.error = { x: 0, y: 0 };
      return;
    }
    this.before = { x: this.before.x - dx, y: this.before.y - dy };
    this.error = { x: this.error.x + dx, y: this.error.y + dy };
  }

  /**
   * One tick of our own avatar, `ahead` ticks after the newest snapshot: a portal that has closed
   * on the host by the time this input gets there must not take us here either.
   */
  private predict(body: Body, row: InputRow, ahead: number): boolean {
    stepBody(body, unpackInput(row), this.maze!);
    return stepPortals(body, this.portals(this.snapshots.at(-1), ahead * DT)) !== null;
  }

  private portals(s: Snapshot | undefined, later: number): Portal[] {
    return (s?.o ?? []).map(([kind, x, y, left]) => portalAt(this.maze!, x, y, kind, left / 100 - later));
  }

  // ---- playing

  private pump = (): void => {
    const now = performance.now();
    const elapsed = Math.min(0.25, (now - this.lastStep) / 1000);
    this.lastStep = now;
    const phase = this.snapshots.at(-1)?.ph;
    if (this.ui.stage !== 'match' || !this.body || !phase || this.ui.trouble) return;
    this.accumulated += elapsed;
    while (this.accumulated >= DT) {
      this.accumulated -= DT;
      this.before = { x: this.body.x, y: this.body.y };
      const row = packInput(this.readControls());
      this.pending.push({ n: ++this.inputNumber, row });
      if (this.pending.length > TICK_RATE * 2) this.pending.shift();
      if (moving(phase) && this.predict(this.body, row, this.pending.length)) {
        // Through a portal: be there, do not slide there.
        this.before = { x: this.body.x, y: this.body.y };
        this.error = { x: 0, y: 0 };
      }
      this.send(
        { t: 'i', n: this.inputNumber, i: this.pending.slice(-INPUTS_PER_PACKET).map((p) => p.row) },
        'fast',
      );
    }
    const fade = Math.exp(-10 * elapsed);
    this.error = { x: this.error.x * fade, y: this.error.y * fade };
  };

  frame = (now: number): Frame | null => {
    const latest = this.snapshots.at(-1);
    if (!this.maze || !latest || this.clockOffset === null) return null;
    const tick = (now / 1000) * TICK_RATE + this.clockOffset - DELAY_TICKS;
    let i = this.snapshots.length - 1;
    while (i > 0 && this.snapshots[i].k > tick) i--;
    const a = this.snapshots[i];
    const b = this.snapshots[Math.min(i + 1, this.snapshots.length - 1)];
    const t = b.k > a.k ? Math.max(0, Math.min(1, (tick - a.k) / (b.k - a.k))) : 1;

    const { roster } = this.ui;
    const me = roster.findIndex((r) => r.id === this.ui.me);
    const step = Math.min(1, (this.accumulated + (now - this.lastStep) / 1000) / DT);
    const avatars = b.p.slice(0, roster.length).map((to, index) => {
      const from = a.p[index] ?? to;
      const jumped = Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]) > 200;
      let x = (jumped ? to[0] : lerp(from[0], to[0], t)) / 100;
      let y = (jumped ? to[1] : lerp(from[1], to[1], t)) / 100;
      let facing = lerpAngle(from[2] / 100, to[2] / 100, t);
      let flags = to[3];
      if (index === me && this.body) {
        x = lerp(this.before.x, this.body.x, step) + this.error.x;
        y = lerp(this.before.y, this.body.y, step) + this.error.y;
        if (Math.hypot(this.body.vx, this.body.vy) > 0.4) facing = Math.atan2(this.body.vy, this.body.vx);
        flags = (flags & ~BIT.dashing) | (this.body.dash > 0 ? BIT.dashing : 0);
      }
      return {
        ...roster[index],
        x,
        y,
        facing,
        carrying: (flags & BIT.carrying) !== 0,
        dashing: (flags & BIT.dashing) !== 0,
        stunned: (flags & BIT.stunned) !== 0,
        shielded: (flags & BIT.shielded) !== 0,
      };
    });
    const flag = (team: 0 | 1): FrameFlag => {
      const row = b.f[team];
      const state = flagState(row);
      const holder = state === 'carried' ? avatars.find((v) => v.carrying && v.team !== team) : undefined;
      return { team, state, timer: row[3], x: holder?.x ?? row[1] / 100, y: holder?.y ?? row[2] / 100 };
    };
    return {
      maze: this.maze,
      phase: latest.ph,
      clock: latest.c,
      score: latest.s,
      avatars,
      me: me < avatars.length ? me : -1,
      flags: [flag(0), flag(1)],
      portals: this.portals(latest, 0),
      cooldown: this.body?.cooldown ?? 0,
      stun: this.body?.stun ?? 0,
    };
  };
}
