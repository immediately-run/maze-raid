import { useCallback, useState } from 'react';
import { Controls } from '../input/controls.ts';
import type { TiltAnswer } from '../input/tilt.ts';

export interface ControlSettings {
  controls: Controls;
  tilt: boolean;
  /** Why tilt could not be switched on, if it was tried. */
  problem: Exclude<TiltAnswer, 'on'> | null;
  /** Call from a tap. */
  setTilt: (on: boolean) => Promise<void>;
}

export function useControls(): ControlSettings {
  const [controls] = useState(() => new Controls());
  const [tilt, setOn] = useState(false);
  const [problem, setProblem] = useState<ControlSettings['problem']>(null);

  const setTilt = useCallback(
    async (on: boolean) => {
      setProblem(null);
      const answer = await controls.setTilt(on);
      setOn(answer === 'on');
      if (answer === 'denied' || answer === 'missing') setProblem(answer);
    },
    [controls],
  );
  return { controls, tilt, problem, setTilt };
}
