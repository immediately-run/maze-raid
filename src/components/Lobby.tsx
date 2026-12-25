import { MAX_HUMANS, MIN_TEAM } from '../game/constants.ts';
import type { Difficulty } from '../game/types.ts';
import type { ControlSettings } from '../hooks/useControls.ts';
import type { Session, SessionUi } from '../net/session.ts';
import ControlPicker from './ControlPicker.tsx';
import Invite from './Invite.tsx';
import PlayerList from './PlayerList.tsx';

const LEVELS: Array<{ value: Difficulty; label: string }> = [
  { value: 'easy', label: 'Easy' },
  { value: 'normal', label: 'Normal' },
  { value: 'hard', label: 'Hard' },
];

interface Props {
  session: Session;
  ui: SessionUi;
  url: string;
  settings: ControlSettings;
  onLeave: () => void;
}

export default function Lobby({ session, ui, url, settings, onLeave }: Props) {
  const people = ui.players.filter((p) => p.online).length;
  const team = Math.max(MIN_TEAM, people);
  const helpers = team - people;

  return (
    <main className="page">
      <header>
        <h1>
          Ready to <span className="grad-text">raid.</span>
        </h1>
      </header>
      <Invite url={url} />
      <section>
        <h2>
          Your team <small>{people} of {MAX_HUMANS}</small>
        </h2>
        <PlayerList players={ui.players} me={ui.me} />
        <p className="hint">
          {team} against {team}.
          {helpers > 0 && ` ${helpers === 1 ? 'A friendly bot fills' : `${helpers} friendly bots fill`} in on your side.`}
        </p>
      </section>
      <details className="rules">
        <summary>How it works</summary>
        <ul>
          <li>Take the flag from the amber base at the top and carry it to your pink base.</li>
          <li>On your own half, touch a bot to send it home. On theirs, they do that to you.</li>
          <li>The corridor across the middle is safe for everyone.</li>
          <li>Portals open for a few seconds now and then. Step in and you come out in the other half.</li>
          <li>Flag taken? Tag the thief, then touch the flag to return it.</li>
          <li>Three flags win, or the most when time runs out.</li>
        </ul>
      </details>
      <ControlPicker settings={settings} />
      {ui.isHost && (
        <div className="field">
          <span className="label" id="level-label">
            Bots
          </span>
          <div className="segments" role="group" aria-labelledby="level-label">
            {LEVELS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={ui.difficulty === value}
                onClick={() => session.setDifficulty(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      <footer>
        {ui.isHost ? (
          <>
            <button type="button" className="btn btn-primary" onClick={session.start}>
              Start the match
            </button>
            <p className="hint">Keep this page open: your phone runs the game for everyone.</p>
          </>
        ) : (
          <p className="waiting" role="status">
            Waiting for {ui.players.find((p) => p.host)?.name ?? 'the host'} to start.
          </p>
        )}
        <button type="button" className="link" onClick={onLeave}>
          Leave
        </button>
      </footer>
    </main>
  );
}
