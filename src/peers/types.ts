// The part of the platform's proposed peer room API that this game uses, with the proposal's
// names and meanings. See README.md in this folder.

export type PeerId = string;
export type Lane = 'reliable' | 'fast';

export interface PeerRoomOptions<M> {
  /** The app's message version; peers must match. */
  version: number;
  /** Null drops the message. */
  decode: (value: unknown) => M | null;
}

export interface OpenOptions<M> extends PeerRoomOptions<M> {
  maxPeers: number;
  onHubLost: 'close';
  /** How long guests wait for a hub that is away. */
  hubWaitMs: number;
}

export interface Peer {
  readonly id: PeerId;
  readonly state: 'connected' | 'reconnecting';
  /** Goes up with every new connection. Messages under way at that moment may be lost. */
  readonly connection: number;
}

export type RoomState = 'connected' | 'reconnecting' | 'closed';
export type ClosedReason = 'left' | 'removed' | 'hub-left' | 'hub-lost' | 'revoked' | 'replaced' | 'network';

export interface PeerRoom<M> {
  readonly me: PeerId;
  /** The peer that everyone else is connected to: here, the phone that runs the match. */
  readonly hub: PeerId;
  readonly peers: readonly Peer[];
  send: (message: M, options?: { to?: PeerId; lane?: Lane }) => void;
  onMessage: (fn: (from: PeerId, message: M) => void) => () => void;
  onPeers: (fn: (peers: readonly Peer[], hub: PeerId) => void) => () => void;
  onState: (fn: (state: RoomState, why?: ClosedReason) => void) => () => void;
  leave: () => void;
}

export type ErrorCode = 'forbidden' | 'cancelled' | 'not-found' | 'conflict' | 'invalid-params' | 'timeout';
export type PeerRoomReason =
  | 'empty'
  | 'old-link'
  | 'other-app'
  | 'second-room'
  | 'full'
  | 'closed'
  | 'app-version'
  | 'platform-version'
  | 'too-large'
  | 'no-connection'
  | 'no-relay';
