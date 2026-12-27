import type { ErrorCode, PeerRoomReason } from './types.ts';

export class PeerRoomError extends Error {
  readonly code: ErrorCode;
  readonly reason?: PeerRoomReason;

  constructor(code: ErrorCode, reason?: PeerRoomReason) {
    super(reason ? `${code}: ${reason}` : code);
    this.name = 'PeerRoomError';
    this.code = code;
    this.reason = reason;
  }
}
