import { createLink, type Link } from './link.ts';
import { PeerRoomError } from './peerRoomError.ts';
import { createId, type Room } from './room.ts';
import { GOODBYE_MS, RoomBase } from './roomBase.ts';
import { HOST_ADDRESS, openSignaling, type Signal, type Signaling } from './signaling.ts';
import type { ClosedReason, Lane, PeerId, PeerRoom, PeerRoomOptions } from './types.ts';
import { isFrame, type GuestFrame, type HubFrame } from './wire.ts';

const RESEND_OFFER_MS = 2500;
const PING_MS = 2000;
/** Nobody answered at all by now: there is no room behind this link. */
const NO_HUB_MS = 20_000;
/** The hub answered, but the two phones still cannot reach each other. */
const BLOCKED_MS = 15_000;
const SILENCE_MS = 5000;

export interface JoinOutcome<M> {
  joined: (room: PeerRoom<M>) => void;
  failed: (error: unknown) => void;
}

/** The room as a phone that followed an invite sees it: one connection, to the hub. */
export class GuestRoom<M> extends RoomBase<M> implements PeerRoom<M> {
  readonly me: PeerId = createId();
  /** Known once the hub has let us in, and nobody gets to see this room before that. */
  hub: PeerId = '';
  private readonly version: number;
  private readonly outcome: JoinOutcome<M>;
  private readonly signaling: Signaling;
  private readonly timers: number[] = [];
  private link: Link | null = null;
  private attempt = '';
  private offer: string | null = null;
  private triedSince = performance.now();
  private answeredAt = 0;
  private connected = false;
  private connection = 0;
  /** The hub said that its page is hidden. */
  private hubAway = false;
  private hubWaitMs = 0;
  private heardAt = performance.now();
  private checkedAt = performance.now();

  constructor(options: PeerRoomOptions<M>, sealed: Room, outcome: JoinOutcome<M>) {
    super(options);
    this.version = options.version;
    this.outcome = outcome;
    this.signaling = openSignaling(sealed, this.me, this.onSignal);
    this.timers.push(
      window.setInterval(this.check, 1000),
      window.setInterval(() => this.sendOffer(), RESEND_OFFER_MS),
      window.setInterval(() => this.tell({ t: 'ping' }), PING_MS),
    );
    window.addEventListener('pagehide', this.leave);
    this.redial();
  }

  /** Only to the hub: the game needs no messages between guests, so they are not passed on. */
  send = (message: M, { to, lane = 'reliable' }: { to?: PeerId; lane?: Lane } = {}): void => {
    if (to !== this.hub) throw new Error('This stand-in only carries messages between a guest and the hub.');
    if (!this.connected) return;
    const frame: GuestFrame = { t: 'm', b: message };
    if (lane === 'fast') this.link?.sendFast(frame);
    else this.link?.send(frame);
  };

  leave = (): void => {
    this.tell({ t: 'bye' });
    this.end(new PeerRoomError('cancelled'), 'left');
  };

  // ---- connection

  private redial(): void {
    this.dial().catch((error: unknown) => this.end(error, 'network'));
  }

  /** Start a fresh connection attempt; the previous one, if any, is over. */
  private async dial(): Promise<void> {
    const attempt = createId();
    this.attempt = attempt;
    this.offer = null;
    this.answeredAt = 0;
    const old = this.link;
    const link = createLink({
      onOpen: () => {
        if (this.link !== link) return;
        this.heardAt = performance.now();
        this.tell({ t: 'hello', version: this.version });
      },
      onMessage: (frame) => {
        if (this.link === link) this.onFrame(frame);
      },
      onClose: () => {
        if (this.link === link && !this.closed) this.reconnect();
      },
    });
    this.link = link;
    old?.close();
    const sdp = await link.offer();
    if (this.attempt !== attempt) return;
    this.offer = sdp;
    // The relay sockets may still be opening on the first try; the resend timer covers that.
    this.sendOffer();
  }

  private sendOffer(): void {
    if (!this.offer || this.answeredAt > 0) return;
    void this.signaling.send({
      kind: 'offer',
      from: this.me,
      to: HOST_ADDRESS,
      attempt: this.attempt,
      sdp: this.offer,
    });
  }

  private onSignal = (signal: Signal): void => {
    if (signal.attempt !== this.attempt || this.answeredAt > 0) return;
    if (signal.kind === 'full') return this.end(new PeerRoomError('conflict', 'full'), 'hub-lost');
    if (signal.kind !== 'answer') return;
    this.answeredAt = performance.now();
    this.link?.accept(signal.sdp).catch(() => this.link?.close());
  };

  private reconnect(): void {
    if (this.connected) {
      this.connected = false;
      this.hubAway = false;
      this.triedSince = performance.now();
      this.publish();
      this.setState('reconnecting');
    }
    // A short pause, so a connection that fails at once does not spin.
    window.setTimeout(() => {
      if (!this.closed) this.redial();
    }, 400);
  }

  private check = (): void => {
    const now = performance.now();
    // This phone was asleep: what looks like silence was us not listening.
    if (now - this.checkedAt > 3000) {
      this.heardAt = now;
      this.triedSince = Math.max(this.triedSince, now - 5000);
    }
    this.checkedAt = now;
    if (this.connected) {
      if (now - this.heardAt > (this.hubAway ? this.hubWaitMs : SILENCE_MS)) this.link?.close();
      return;
    }
    if (this.answeredAt > 0 && now - this.answeredAt > BLOCKED_MS) {
      this.end(new PeerRoomError('timeout', 'no-connection'), 'hub-lost');
    } else if (this.answeredAt === 0 && now - this.triedSince > NO_HUB_MS) {
      this.end(new PeerRoomError('not-found', 'empty'), 'hub-lost');
    }
  };

  /** Over: `error` for a caller still waiting to get in, `why` for one who is in the room. */
  private end(error: unknown, why: ClosedReason): void {
    if (this.closed) return;
    this.closed = true;
    for (const t of this.timers) clearInterval(t);
    window.removeEventListener('pagehide', this.leave);
    this.signaling.close();
    const { link } = this;
    this.link = null;
    window.setTimeout(() => link?.close(), GOODBYE_MS);
    if (this.connection === 0) this.outcome.failed(error);
    else this.setState('closed', why);
  }

  // ---- messages in

  private onFrame(value: unknown): void {
    if (this.closed || !isFrame(value)) return;
    const frame = value as HubFrame;
    this.heardAt = performance.now();
    switch (frame.t) {
      case 'welcome':
        this.hub = frame.hub;
        this.hubWaitMs = frame.hubWaitMs;
        this.connected = true;
        this.connection++;
        this.publish();
        if (this.connection === 1) this.outcome.joined(this);
        else this.setState('connected');
        return;
      case 'refuse':
        this.end(new PeerRoomError('conflict', 'app-version'), 'hub-lost');
        return;
      case 'away':
        this.hubAway = frame.away === true;
        return;
      case 'bye':
        this.end(new PeerRoomError('not-found', 'empty'), 'hub-left');
        return;
      case 'm':
        if (this.connected) this.deliver(this.hub, frame.b);
    }
  }

  private tell(frame: GuestFrame): void {
    this.link?.send(frame);
  }

  private publish(): void {
    this.setPeers([
      { id: this.hub, state: this.connected ? 'connected' : 'reconnecting', connection: this.connection },
      { id: this.me, state: 'connected', connection: 1 },
    ]);
  }
}
