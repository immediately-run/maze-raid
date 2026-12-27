// Stands in for `@immediately-run/sdk/peers` until the platform has it: the proposed API over
// this folder's own WebRTC. Everything outside the folder imports from here only.
import { GuestRoom } from './guestRoom.ts';
import { HubRoom } from './hubRoom.ts';
import { PeerRoomError } from './peerRoomError.ts';
import { createCode, openRoom } from './room.ts';
import type { OpenOptions, PeerRoom, PeerRoomOptions } from './types.ts';

export { PeerRoomError };
export { codeFromPath } from './room.ts';
export type { ClosedReason, Peer, PeerId, PeerRoom } from './types.ts';

/** `code` is what an invite link carries. The draft keeps it from the app and has `showInvite`. */
export async function openPeerRoom<M>(options: OpenOptions<M>): Promise<PeerRoom<M> & { readonly code: string }> {
  return new HubRoom(options, await openRoom(createCode()));
}

/** In the draft the platform knows the invite, and there is no way to give up waiting. */
export async function joinPeerRoom<M>(
  options: PeerRoomOptions<M>,
  { code, signal }: { code: string; signal: AbortSignal },
): Promise<PeerRoom<M>> {
  const sealed = await openRoom(code);
  if (signal.aborted) throw new PeerRoomError('cancelled');
  return new Promise((resolve, reject) => {
    const room = new GuestRoom(options, sealed, {
      joined: (joined) => {
        signal.removeEventListener('abort', room.leave);
        resolve(joined);
      },
      failed: reject,
    });
    signal.addEventListener('abort', room.leave, { once: true });
  });
}
