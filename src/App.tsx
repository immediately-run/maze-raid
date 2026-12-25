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
import { codeFromPath, createCode, createId, openRoom } from './net/room.ts';
import type { Session } from './net/session.ts';

export default function App() {
  const { path, inviteUrl } = usePlace();
  const settings = useControls();
  const [name, setName] = useState(randomName);
  const [muted, setMutedState] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  /** An invite this phone is done with: the address still names it, but it is not the plan. */
  const [declined, setDeclined] = useState<string | null>(null);
  const linked = codeFromPath(path);
  const invite = linked === declined ? null : linked;

  useEffect(() => () => session?.leave(), [session]);
  useEffect(() => setMuted(muted), [muted]);

  const enter = useCallback(
    async (as: 'host' | 'guest') => {
      unlockSound();
      if (as === 'guest' && invite) setSession(new GuestSession(await openRoom(invite), createId(), name));
      else {
        if (invite) setDeclined(invite);
        setSession(new HostSession(await openRoom(createCode()), createId(), name));
      }
    },
    [invite, name],
  );

  if (!session) {
    return <Entry invited={invite !== null} name={name} onName={setName} settings={settings} onEnter={enter} />;
  }
  return (
    <Game
      key={session.getUi().me}
      session={session}
      inviteUrl={inviteUrl}
      settings={settings}
      muted={muted}
      onMuted={setMutedState}
      onLeave={() => {
        if (invite) setDeclined(invite);
        setSession(null);
      }}
      onRetry={() => void enter('guest')}
    />
  );
}
