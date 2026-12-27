import type { ClosedReason, Peer, PeerId, PeerRoom } from '../src/peers/index.ts';

type Listeners<M> = {
  message: Set<(from: PeerId, message: M) => void>;
  peers: Set<(peers: readonly Peer[], hub: PeerId) => void>;
  state: Set<(state: 'connected' | 'reconnecting' | 'closed', why?: ClosedReason) => void>;
};

const HUB = 'hub';

/** A peer room in memory. Messages go through JSON and `decode`, as they do between phones. */
export class FakeRoom<M> {
  readonly hub: PeerRoom<M>;
  readonly dropped: unknown[] = [];
  private readonly decode: (value: unknown) => M | null;
  private readonly peers = new Map<PeerId, Peer>([[HUB, { id: HUB, state: 'connected', connection: 1 }]]);
  private readonly listeners = new Map<PeerId, Listeners<M>>();

  constructor(decode: (value: unknown) => M | null) {
    this.decode = decode;
    this.hub = this.side(HUB);
  }

  /** A new guest's side of the room. */
  join(id: PeerId): PeerRoom<M> {
    const room = this.side(id);
    this.set(id, 'connected');
    return room;
  }

  set(id: PeerId, state: Peer['state']): void {
    const old = this.peers.get(id);
    const connection = (old?.connection ?? 0) + (state === 'connected' ? 1 : 0);
    this.peers.set(id, { id, state, connection });
    if (id !== HUB) for (const fn of this.listeners.get(id)!.state) fn(state);
    this.tellPeers();
  }

  /** The room no longer keeps this guest's place. */
  forget(id: PeerId): void {
    this.peers.delete(id);
    this.tellPeers();
  }

  close(id: PeerId, why: ClosedReason): void {
    for (const fn of [...this.listeners.get(id)!.state]) fn('closed', why);
  }

  /** Anything at all, as a changed or broken client could send it. */
  inject(from: PeerId, to: PeerId, value: unknown): void {
    if (this.peers.get(from)?.state !== 'connected' || this.peers.get(to)?.state !== 'connected') return;
    const message = this.decode(JSON.parse(JSON.stringify(value)));
    if (message === null) this.dropped.push(value);
    else for (const fn of this.listeners.get(to)!.message) fn(from, message);
  }

  private tellPeers(): void {
    for (const [me, { peers }] of this.listeners) for (const fn of peers) fn(this.seenBy(me), HUB);
  }

  /** `connection` counts the connections between two peers, so a guest sees the hub's go up. */
  private seenBy(me: PeerId): Peer[] {
    const mine = this.peers.get(me);
    return [...this.peers.values()].map((p) => (p.id === HUB && me !== HUB && mine ? { ...mine, id: HUB } : p));
  }

  private side(me: PeerId): PeerRoom<M> {
    const mine: Listeners<M> = { message: new Set(), peers: new Set(), state: new Set() };
    this.listeners.set(me, mine);
    const on =
      <F>(set: Set<F>) =>
      (fn: F) => {
        set.add(fn);
        return () => set.delete(fn);
      };
    const seen = () => this.seenBy(me);
    return {
      me,
      hub: HUB,
      get peers() {
        return seen();
      },
      send: (message, { to } = {}) => {
        for (const id of to ? [to] : this.peers.keys()) if (id !== me) this.inject(me, id, message);
      },
      onMessage: on(mine.message),
      onPeers: on(mine.peers),
      onState: on(mine.state),
      leave: () => {
        if (me !== HUB) return this.forget(me);
        for (const id of [...this.peers.keys()]) if (id !== HUB) this.close(id, 'hub-left');
      },
    };
  }
}
