// immediately.run renders this through platform.tsx. Global CSS is imported here because
// main.tsx never runs there.
import './index.css';
import './App.css';
import { useCallback, useEffect, useState } from 'react';
import Entry from './components/Entry.tsx';
import Game from './components/Game.tsx';
import { useControls } from './hooks/useControls.ts';
import { usePlace } from './hooks/usePlace.ts';
import { randomName } from './lib/names.ts';
import { setMuted, unlockSound } from './lib/sound.ts';
import { GuestSession } from './net/guestSession.ts';
import { HostSession } from './net/hostSession.ts';
import { HOST_ROOM, ROOM } from './net/rooms.ts';
import type { Session } from './net/session.ts';
import { codeFromPath, joinPeerRoom, openPeerRoom } from './peers/index.ts';

export default function App() {
  const { path, inviteUrl } = usePlace();
  const settings = useControls();
  const [name, setName] = useState(randomName);
  const [muted, setMutedState] = useState(false);
  /** `code` is what the invite link to this game carries. */
  const [game, setGame] = useState<{ session: Session; code: string } | null>(null);
  /** An invite this phone is done with: the address still names it, but it is not the plan. */
  const [declined, setDeclined] = useState<string | null>(null);
  const linked = codeFromPath(path);
  const invite = linked === declined ? null : linked;
  const session = game?.session;

  useEffect(() => () => session?.leave(), [session]);
  useEffect(() => setMuted(muted), [muted]);

  const enter = useCallback(
    async (as: 'host' | 'guest') => {
      unlockSound();
      if (as === 'guest' && invite) {
        const join = (signal: AbortSignal) => joinPeerRoom(ROOM, { code: invite, signal });
        setGame({ session: new GuestSession(join, name), code: invite });
      } else {
        const room = await openPeerRoom(HOST_ROOM);
        if (invite) setDeclined(invite);
        setGame({ session: new HostSession(room, name), code: room.code });
      }
    },
    [invite, name],
  );

  if (!game) {
    return <Entry invited={invite !== null} name={name} onName={setName} settings={settings} onEnter={enter} />;
  }
  return (
    <Game
      key={game.session.key}
      session={game.session}
      inviteUrl={inviteUrl(game.code)}
      settings={settings}
      muted={muted}
      onMuted={setMutedState}
      onLeave={() => {
        if (invite) setDeclined(invite);
        setGame(null);
      }}
      onRetry={invite ? () => void enter('guest') : null}
    />
  );
}
