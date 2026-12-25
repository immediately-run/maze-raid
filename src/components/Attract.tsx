import { useEffect, useRef } from 'react';
import { DT } from '../game/constants.ts';
import { frameOfMatch, rememberPositions, type Positions } from '../game/frame.ts';
import { createMatch, leaveMatch, stepMatch } from '../game/match.ts';
import { Renderer } from '../render/renderer.ts';

const STAR = 'star';

function createShow() {
  const seed = Math.floor(Math.random() * 1e9);
  const match = createMatch([{ id: STAR, name: '', color: 0 }], 'normal', seed);
  leaveMatch(match, STAR);
  match.clock = 0;
  return match;
}

/** A match the bots play among themselves, behind the title screen. */
export default function Attract() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const renderer = new Renderer(canvas, true);
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const previous: Positions = new Map();
    let match = createShow();
    let last = performance.now();
    let behind = 0;
    let request = 0;

    const observer = new ResizeObserver(([entry]) => {
      renderer.resize(entry.contentRect.width, entry.contentRect.height);
      renderer.draw(frameOfMatch(match, previous, DT, STAR), null);
    });
    observer.observe(canvas);

    const loop = (now: number) => {
      behind = Math.min(0.2, behind + Math.max(0, now - last) / 1000);
      last = now;
      while (behind >= DT) {
        behind -= DT;
        rememberPositions(match, previous);
        renderer.react(stepMatch(match, new Map()), '');
      }
      if (match.phase === 'over') {
        match = createShow();
        previous.clear();
      }
      renderer.draw(frameOfMatch(match, previous, behind, STAR), null);
      request = requestAnimationFrame(loop);
    };
    if (!still) request = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(request);
      observer.disconnect();
    };
  }, []);

  return <canvas ref={ref} className="attract" aria-hidden="true" />;
}
