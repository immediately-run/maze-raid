import type { ControlSettings } from '../hooks/useControls.ts';

const PROBLEM = {
  denied: 'Motion access was refused, so touch stays on. To allow it, reload the page and choose Tilt again.',
  missing: 'This device sends no motion readings here, so touch stays on.',
};

export default function ControlPicker({ settings }: { settings: ControlSettings }) {
  const { tilt, problem, setTilt, controls } = settings;
  return (
    <div className="field">
      <span className="label" id="steer-label">
        Steer with
      </span>
      <div className="segments" role="group" aria-labelledby="steer-label">
        <button type="button" aria-pressed={!tilt} onClick={() => void setTilt(false)}>
          Touch
        </button>
        <button type="button" aria-pressed={tilt} onClick={() => void setTilt(true)}>
          Tilt
        </button>
      </div>
      {problem ? (
        <p className="hint warn" role="alert">
          {PROBLEM[problem]}
        </p>
      ) : tilt ? (
        <p className="hint">
          Lean the phone to run, tap to dash. Dragging still works.{' '}
          <button type="button" className="link" onClick={() => controls.tilt.recentre()}>
            Set this as level
          </button>
        </p>
      ) : (
        <p className="hint">Drag anywhere to run. Tap Dash, or a second finger, for a burst of speed.</p>
      )}
    </div>
  );
}
