import type { ClosedReason, Peer, PeerId, PeerRoomOptions, RoomState } from './types.ts';

type MessageListener<M> = (from: PeerId, message: M) => void;
type PeersListener = (peers: readonly Peer[], hub: PeerId) => void;
type StateListener = (state: RoomState, why?: ClosedReason) => void;

/** Connections get this long to carry a goodbye before they are closed. */
export const GOODBYE_MS = 200;

/** What the hub's and a guest's side of a room have in common: listeners, and checking messages. */
export abstract class RoomBase<M> {
  abstract readonly me: PeerId;
  abstract readonly hub: PeerId;
  peers: readonly Peer[] = [];
  protected closed = false;
  private readonly options: PeerRoomOptions<M>;
  private readonly messageListeners = new Set<MessageListener<M>>();
  private readonly peersListeners = new Set<PeersListener>();
  private readonly stateListeners = new Set<StateListener>();
  /** Messages from before anyone listened. */
  private early: Array<[PeerId, M]> = [];
  private readonly complainedAbout = new Set<PeerId>();

  constructor(options: PeerRoomOptions<M>) {
    this.options = options;
  }

  onMessage = (fn: MessageListener<M>): (() => void) => {
    this.messageListeners.add(fn);
    const { early } = this;
    this.early = [];
    for (const [from, message] of early) fn(from, message);
    return () => this.messageListeners.delete(fn);
  };

  onPeers = (fn: PeersListener): (() => void) => {
    this.peersListeners.add(fn);
    return () => this.peersListeners.delete(fn);
  };

  onState = (fn: StateListener): (() => void) => {
    this.stateListeners.add(fn);
    return () => this.stateListeners.delete(fn);
  };

  protected deliver(from: PeerId, body: unknown): void {
    const message = this.options.decode(body);
    if (message === null) {
      if (!this.complainedAbout.has(from)) console.warn(`Dropped a message from ${from} that is not one of ours.`);
      this.complainedAbout.add(from);
      return;
    }
    if (this.messageListeners.size === 0) this.early.push([from, message]);
    for (const fn of this.messageListeners) fn(from, message);
  }

  protected setPeers(peers: readonly Peer[]): void {
    this.peers = peers;
    for (const fn of this.peersListeners) fn(peers, this.hub);
  }

  protected setState(state: RoomState, why?: ClosedReason): void {
    for (const fn of this.stateListeners) fn(state, why);
  }
}
