import type { ControlSettings } from '../hooks/useControls.ts';
import { useSessionUi } from '../hooks/useSessionUi.ts';
import type { Session } from '../net/session.ts';
import Lobby from './Lobby.tsx';
import Notice from './Notice.tsx';
import Play from './Play.tsx';
import Results from './Results.tsx';

interface Props {
  session: Session;
  inviteUrl: string;
  settings: ControlSettings;
  muted: boolean;
  onMuted: (muted: boolean) => void;
  onLeave: () => void;
  /** Null when there is no invite to follow again. */
  onRetry: (() => void) | null;
}

export default function Game({ session, inviteUrl, settings, muted, onMuted, onLeave, onRetry }: Props) {
  const ui = useSessionUi(session);
  switch (ui.stage) {
    case 'connecting':
      return (
        <main className="page notice">
          <h1>Finding the game.</h1>
          <p className="lede" role="status">
            Connecting to the host’s phone. This takes a few seconds.
          </p>
          <button type="button" className="link" onClick={onLeave}>
            Cancel
          </button>
        </main>
      );
    case 'lobby':
      return <Lobby session={session} ui={ui} url={inviteUrl} settings={settings} onLeave={onLeave} />;
    case 'match':
      return (
        <Play session={session} ui={ui} settings={settings} muted={muted} onMuted={onMuted} onLeave={onLeave} />
      );
    case 'over':
      return <Results session={session} ui={ui} onLeave={onLeave} />;
    case 'gone':
      return <Notice reason={ui.gone ?? 'lost'} onRetry={onRetry} onHost={onLeave} />;
  }
}
