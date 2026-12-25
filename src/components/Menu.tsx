import { useEffect, useRef } from 'react';
import type { ControlSettings } from '../hooks/useControls.ts';
import ControlPicker from './ControlPicker.tsx';

interface Props {
  settings: ControlSettings;
  muted: boolean;
  onMuted: (muted: boolean) => void;
  isHost: boolean;
  onClose: () => void;
  onEnd: () => void;
  onLeave: () => void;
}

export default function Menu({ settings, muted, onMuted, isHost, onClose, onEnd, onLeave }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);

  return (
    <dialog ref={dialog} className="menu" aria-label="Menu" onClose={onClose}>
      <p className="hint">The match goes on while this is open.</p>
      <ControlPicker settings={settings} />
      <div className="field">
        <span className="label" id="sound-label">
          Sound
        </span>
        <div className="segments" role="group" aria-labelledby="sound-label">
          <button type="button" aria-pressed={!muted} onClick={() => onMuted(false)}>
            On
          </button>
          <button type="button" aria-pressed={muted} onClick={() => onMuted(true)}>
            Off
          </button>
        </div>
      </div>
      <button type="button" className="btn btn-primary" onClick={() => dialog.current?.close()}>
        Back to the match
      </button>
      <div className="row">
        {isHost && (
          <button type="button" className="link" onClick={onEnd}>
            End the match
          </button>
        )}
        <button type="button" className="link" onClick={onLeave}>
          {isHost ? 'Close the game for everyone' : 'Leave the game'}
        </button>
      </div>
    </dialog>
  );
}
