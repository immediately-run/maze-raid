import { createLink, type Link } from './link.ts';
import { createId, type Room } from './room.ts';
import { GOODBYE_MS, RoomBase } from './roomBase.ts';
import { HOST_ADDRESS, openSignaling, type Signal, type Signaling } from './signaling.ts';
import type { ClosedReason, Lane, OpenOptions, Peer, PeerId, PeerRoom } from './types.ts';
import { isFrame, type GuestFrame, type HubFrame } from './wire.ts';

const SILENCE_MS = 6000;
/** A first connection that is still being made gets longer. */
const CONNECTING_MS = 20_000;
/** A guest that dropped out keeps its place this long. */
const PLACE_KEPT_MS = 30_000;
const RESEND_ANSWER_MS = 1500;

interface Place {
  id: PeerId;
  link: Link;
  attempt: string;
  answer: string | null;
  answeredAt: number;
  heardAt: number;
  /** Said hello on the current connection. */
  connected: boolean;
  /** 0 until the first hello: not a peer yet, but its place is taken. */
  connection: number;
  lostAt: number;
}

/** The room as the phone that opened it sees it: every other peer connects here. */
export class HubRoom<M> extends RoomBase<M> implements PeerRoom<M> {
  readonly me: PeerId = createId();
  readonly hub: PeerId = this.me;
  /** Not in the draft, where the platform shows the invite and the app never sees it. */
  readonly code: string;
  private readonly open: OpenOptions<M>;
  private readonly places = new Map<PeerId, Place>();
  private readonly signaling: Signaling;
  private readonly timer: number;

  constructor(options: OpenOptions<M>, sealed: Room) {
    super(options);
    this.open = options;
    this.code = sealed.code;
    this.publish();
    this.signaling = openSignaling(sealed, HOST_ADDRESS, (s) => void this.onSignal(s));
    this.timer = window.setInterval(this.check, 1000);
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', this.leave);
  }

  send = (message: M, { to, lane = 'reliable' }: { to?: PeerId; lane?: Lane } = {}): void => {
    const frame: HubFrame = { t: 'm', b: message };
    for (const place of this.places.values()) {
      if (!place.connected || (to !== undefined && place.id !== to)) continue;
      if (lane === 'fast') place.link.sendFast(frame);
      else place.link.send(frame);
    }
  };

  leave = (): void => this.close('left');

  private close(why: ClosedReason): void {
    if (this.closed) return;
    this.closed = true;
    this.tell({ t: 'bye' });
    clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('pagehide', this.leave);
    this.signaling.close();
    const links = [...this.places.values()].map((p) => p.link);
    this.places.clear();
    window.setTimeout(() => links.forEach((l) => l.close()), GOODBYE_MS);
    this.setState('closed', why);
  }

  // ---- connections

  private async onSignal(signal: Signal): Promise<void> {
    if (signal.kind !== 'offer' || this.closed) return;
    const known = this.places.get(signal.from);
    if (known?.attempt === signal.attempt) {
      // The same offer over another relay, or again because our answer got lost.
      const now = performance.now();
      if (known.answer && now - known.answeredAt > RESEND_ANSWER_MS) {
        known.answeredAt = now;
        void this.reply(signal, 'answer', known.answer);
      }
      return;
    }
    if (!known && this.places.size + 1 >= this.open.maxPeers) {
      void this.reply(signal, 'full', '');
      return;
    }

    const link = createLink({
      onOpen: () => undefined,
      onMessage: (frame) => this.onFrame(place, link, frame),
      onClose: () => {
        if (place.link === link && this.places.get(place.id) === place) this.lose(place);
      },
    });
    const now = performance.now();
    const place: Place = known ?? {
      id: signal.from,
      link,
      attempt: signal.attempt,
      answer: null,
      answeredAt: 0,
      heardAt: now,
      connected: false,
      connection: 0,
      lostAt: now,
    };
    const old = place.link;
    Object.assign(place, { link, attempt: signal.attempt, answer: null, heardAt: now });
    this.places.set(place.id, place);
    if (old !== link) old.close();
    // It dials again before we noticed that the old connection is gone.
    if (place.connected) this.lose(place);

    try {
      const answer = await link.accept(signal.sdp);
      if (place.attempt !== signal.attempt || answer === null) return;
      place.answer = answer;
      place.answeredAt = performance.now();
      void this.reply(signal, 'answer', answer);
    } catch {
      link.close();
    }
  }

  private reply(to: Signal, kind: Signal['kind'], sdp: string): Promise<void> {
    return this.signaling.send({ kind, from: HOST_ADDRESS, to: to.from, attempt: to.attempt, sdp });
  }

  private onFrame(place: Place, link: Link, value: unknown): void {
    if (this.places.get(place.id) !== place || place.link !== link || !isFrame(value)) return;
    const frame = value as GuestFrame;
    place.heardAt = performance.now();
    switch (frame.t) {
      case 'hello':
        if (frame.version !== this.open.version) {
          link.send({ t: 'refuse', reason: 'version' } satisfies HubFrame);
          return;
        }
        if (place.connected) return;
        place.connected = true;
        place.connection++;
        link.send({ t: 'welcome', hub: this.me, hubWaitMs: this.open.hubWaitMs } satisfies HubFrame);
        this.publish();
        return;
      case 'ping':
        link.send({ t: 'pong' } satisfies HubFrame);
        return;
      case 'bye':
        this.forget(place);
        return;
      case 'm':
        if (place.connected) this.deliver(place.id, frame.b);
    }
  }

  /** The connection is gone. A peer keeps its place for a while; anyone else never had one. */
  private lose(place: Place): void {
    if (place.connection === 0) {
      this.forget(place);
      return;
    }
    if (!place.connected) return;
    place.connected = false;
    place.lostAt = performance.now();
    this.publish();
  }

  private forget(place: Place): void {
    this.places.delete(place.id);
    place.link.close();
    if (place.connection > 0) this.publish();
  }

  private check = (): void => {
    if (document.hidden) return;
    const now = performance.now();
    for (const place of [...this.places.values()]) {
      if (place.connected) {
        // Closing a connection reports back through `lose`.
        if (now - place.heardAt > SILENCE_MS) place.link.close();
      } else if (place.connection === 0) {
        if (now - place.heardAt > CONNECTING_MS) this.forget(place);
      } else if (now - place.lostAt > PLACE_KEPT_MS) this.forget(place);
    }
  };

  private onVisibility = (): void => {
    this.tell({ t: 'away', away: document.hidden });
    // Nobody could be heard while this phone slept, so nobody is late yet.
    const now = performance.now();
    for (const place of this.places.values()) {
      place.heardAt = now;
      place.lostAt = now;
    }
  };

  private tell(frame: HubFrame): void {
    for (const place of this.places.values()) if (place.connected) place.link.send(frame);
  }

  private publish(): void {
    const others = [...this.places.values()].filter((p) => p.connection > 0);
    this.setPeers([
      { id: this.me, state: 'connected', connection: 1 },
      ...others.map(
        ({ id, connected, connection }): Peer => ({ id, connection, state: connected ? 'connected' : 'reconnecting' }),
      ),
    ]);
  }
}
