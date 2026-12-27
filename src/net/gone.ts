import { PeerRoomError, type ClosedReason } from '../peers/index.ts';
import type { GoneReason } from './session.ts';

/** What to tell a guest whose room has closed. */
export function goneAfter(why: ClosedReason | undefined): GoneReason {
  switch (why) {
    case 'hub-left':
      return 'host-left';
    case 'removed':
      return 'removed';
    case 'left':
    case 'revoked':
    case 'replaced':
      return 'stopped';
    default:
      return 'lost';
  }
}

/** What to tell a guest who could not get into the room. */
export function goneOn(error: unknown): GoneReason {
  if (!(error instanceof PeerRoomError)) return 'unsupported';
  switch (error.code) {
    case 'not-found':
      return error.reason === 'old-link' ? 'old-link' : 'no-host';
    case 'conflict':
      if (error.reason === 'full') return 'full';
      return error.reason === 'closed' ? 'no-entry' : 'version';
    case 'timeout':
      return 'blocked';
    default:
      return 'stopped';
  }
}
