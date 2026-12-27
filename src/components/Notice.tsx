import type { GoneReason } from '../net/session.ts';

const TEXT: Record<GoneReason, { title: string; body: string; retry: boolean }> = {
  'no-host': {
    title: 'Nobody is hosting.',
    body: 'The game behind this link has ended, or the host’s phone is asleep. Ask them to open it again.',
    retry: true,
  },
  blocked: {
    title: 'No way through.',
    body: 'The host answered, but your two networks do not let the phones talk directly. Join the same Wi-Fi as the host, then try again.',
    retry: true,
  },
  lost: { title: 'Connection lost.', body: 'The host’s phone stopped answering.', retry: true },
  'host-left': { title: 'Game over.', body: 'The host closed the game.', retry: false },
  full: { title: 'This game is full.', body: 'Eight people are playing already.', retry: true },
  version: {
    title: 'Different versions.',
    body: 'The host’s phone and yours loaded different versions of the game. Reload both pages.',
    retry: true,
  },
  'old-link': {
    title: 'This link is out of date.',
    body: 'The host has a new one. Ask them to send it to you.',
    retry: false,
  },
  'no-entry': { title: 'The door is shut.', body: 'The host is not letting new people in right now.', retry: true },
  removed: { title: 'You are out.', body: 'The host removed you from this game.', retry: false },
  stopped: { title: 'Disconnected.', body: 'This phone is no longer connected to the other players.', retry: true },
  unsupported: {
    title: 'This will not work here.',
    body: 'This browser cannot open a direct connection to other phones. Try a current version of Chrome or Safari.',
    retry: true,
  },
};

interface Props {
  reason: GoneReason;
  onRetry: (() => void) | null;
  onHost: () => void;
}

export default function Notice({ reason, onRetry, onHost }: Props) {
  const { title, body } = TEXT[reason];
  const retry = TEXT[reason].retry && onRetry;
  return (
    <main className="page notice">
      <h1>{title}</h1>
      <p className="lede">{body}</p>
      {retry && (
        <button type="button" className="btn btn-primary" onClick={retry}>
          Try again
        </button>
      )}
      <button type="button" className={retry ? 'btn btn-ghost' : 'btn btn-primary'} onClick={onHost}>
        Host a game
      </button>
    </main>
  );
}
