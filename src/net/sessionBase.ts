import type { Input } from '../game/types.ts';
import type { Happening, SessionUi } from './session.ts';

const IDLE: Input = { mx: 0, my: 0, dash: false };

let sessions = 0;

/** The parts of a session that do not depend on who hosts: listeners, UI state, controls. */
export class SessionBase {
  readonly key = ++sessions;
  protected ui: SessionUi;
  private readonly listeners = new Set<() => void>();
  private readonly happenings = new Set<(h: Happening) => void>();
  private controls: (() => Input) | null = null;

  constructor(ui: SessionUi) {
    this.ui = ui;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getUi = (): SessionUi => this.ui;

  onHappening = (listener: (h: Happening) => void): (() => void) => {
    this.happenings.add(listener);
    return () => this.happenings.delete(listener);
  };

  setControls = (read: (() => Input) | null): void => {
    this.controls = read;
  };

  protected readControls(): Input {
    return this.controls?.() ?? IDLE;
  }

  protected update(patch: Partial<SessionUi>): void {
    this.ui = { ...this.ui, ...patch };
    for (const l of this.listeners) l();
  }

  protected happen(h: Happening): void {
    for (const l of this.happenings) l(h);
  }
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export function lerpAngle(a: number, b: number, t: number): number {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * t;
}
