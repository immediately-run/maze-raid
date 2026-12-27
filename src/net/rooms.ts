import { MAX_HUMANS } from '../game/constants.ts';
import { decodeMessage } from './decode.ts';
import { VERSION } from './protocol.ts';

/** How this game uses a peer room: the same for everyone in it. */
export const ROOM = { version: VERSION, decode: decodeMessage };

/** The match lives on the host's phone only, so nobody can take over; guests wait for it instead. */
export const HOST_ROOM = { ...ROOM, maxPeers: MAX_HUMANS, onHubLost: 'close', hubWaitMs: 90_000 } as const;
