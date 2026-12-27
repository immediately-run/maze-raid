import { useState, type FormEvent } from 'react';
import type { ControlSettings } from '../hooks/useControls.ts';
import { MAX_NAME } from '../net/protocol.ts';
import { PeerRoomError } from '../peers/index.ts';
import Attract from './Attract.tsx';
import ControlPicker from './ControlPicker.tsx';

interface Props {
  /** Opened from an invite link, so the main action is to join that game. */
  invited: boolean;
  name: string;
  onName: (name: string) => void;
  settings: ControlSettings;
  onEnter: (as: 'host' | 'guest') => Promise<void>;
}

export default function Entry({ invited, name, onName, settings, onEnter }: Props) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const enter = (as: 'host' | 'guest') => {
    setBusy(true);
    setFailed(false);
    onEnter(as).catch((error: unknown) => {
      setBusy(false);
      // Saying no to the platform's question is an answer, not a failure.
      setFailed(!(error instanceof PeerRoomError && error.code === 'cancelled'));
    });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    enter(invited ? 'guest' : 'host');
  };

  return (
    <main className="entry">
      <Attract />
      <form className="sheet" onSubmit={submit}>
        <h1>
          Maze <span className="grad-text">raid.</span>
        </h1>
        <p className="lede">
          {invited
            ? 'Your friends are waiting. Get in, take the bots’ flag and bring it home.'
            : 'Capture the flag in a maze. You and your friends against the bots, each on your own phone.'}
        </p>
        <div className="field">
          <label className="label" htmlFor="name">
            Your name
          </label>
          <input
            id="name"
            value={name}
            maxLength={MAX_NAME}
            autoComplete="off"
            autoCapitalize="words"
            spellCheck={false}
            enterKeyHint="go"
            onFocus={(e) => e.target.select()}
            onChange={(e) => onName(e.target.value)}
          />
        </div>
        <ControlPicker settings={settings} />
        <button className="btn btn-primary" disabled={busy}>
          {invited ? 'Join the game' : 'Host a game'}
        </button>
        {invited && (
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => enter('host')}>
            Host my own instead
          </button>
        )}
        {failed && (
          <p className="hint warn" role="alert">
            This browser cannot open a direct connection to other phones. Try a current version of Chrome or Safari.
          </p>
        )}
      </form>
    </main>
  );
}
