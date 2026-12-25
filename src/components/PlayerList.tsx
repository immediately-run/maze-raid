import type { CSSProperties } from 'react';
import type { LobbyPlayer } from '../net/protocol.ts';
import { personColor } from '../render/palette.ts';

export default function PlayerList({ players, me }: { players: LobbyPlayer[]; me: string }) {
  return (
    <ul className="players" aria-label="Players">
      {players.map((p) => (
        <li key={p.id} className={p.online ? '' : 'offline'} style={{ '--person': personColor(p.color) } as CSSProperties}>
          <i aria-hidden="true" />
          <b>{p.name}</b>
          <span>{[p.id === me && 'you', p.host && 'host', !p.online && 'reconnecting'].filter(Boolean).join(', ')}</span>
        </li>
      ))}
    </ul>
  );
}
