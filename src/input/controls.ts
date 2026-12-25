import type { Input } from '../game/types.ts';
import { Tilt, type TiltAnswer } from './tilt.ts';

/** How far the thumb travels from rest to full speed, in CSS pixels. */
export const STICK_RADIUS = 54;
const STICK_DEAD = 7;
/** Full speed well before the rim: nobody wants to stretch for it. */
const STICK_FULL = 0.7;

export interface StickView {
  x: number;
  y: number;
  knobX: number;
  knobY: number;
}

interface Stick {
  pointer: number;
  ox: number;
  oy: number;
  x: number;
  y: number;
}

const KEYS: Record<string, [number, number]> = {
  ArrowUp: [0, -1],
  KeyW: [0, -1],
  ArrowDown: [0, 1],
  KeyS: [0, 1],
  ArrowLeft: [-1, 0],
  KeyA: [-1, 0],
  ArrowRight: [1, 0],
  KeyD: [1, 0],
};

/**
 * Everything that can move an avatar, in order of precedence:
 * - a floating stick that appears under the first finger, wherever it lands, and follows it;
 * - arrow keys or WASD;
 * - tilting the phone, when switched on.
 * A second finger, the dash button or the space bar dashes; with tilt on, any tap does.
 */
export class Controls {
  readonly tilt = new Tilt();
  private tiltOn = false;
  private stick: Stick | null = null;
  private readonly keys = new Set<string>();
  private dashPressed = false;

  /** Listen on the play area. Returns the undo. */
  attach(area: HTMLElement): () => void {
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      const { left, top } = area.getBoundingClientRect();
      const x = e.clientX - left;
      const y = e.clientY - top;
      if (this.stick) {
        this.dash();
        return;
      }
      if (this.tiltOn) this.dash();
      this.stick = { pointer: e.pointerId, ox: x, oy: y, x, y };
      try {
        area.setPointerCapture(e.pointerId);
      } catch {
        // The finger is already gone; pointerup will follow.
      }
    };
    const move = (e: PointerEvent) => {
      const s = this.stick;
      if (!s || s.pointer !== e.pointerId) return;
      const { left, top } = area.getBoundingClientRect();
      s.x = e.clientX - left;
      s.y = e.clientY - top;
      // Past the rim the base trails the thumb, so turning back responds at once.
      const d = Math.hypot(s.x - s.ox, s.y - s.oy);
      if (d > STICK_RADIUS) {
        s.ox = s.x - ((s.x - s.ox) / d) * STICK_RADIUS;
        s.oy = s.y - ((s.y - s.oy) / d) * STICK_RADIUS;
      }
    };
    const up = (e: PointerEvent) => {
      if (this.stick?.pointer === e.pointerId) this.stick = null;
    };
    const keyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat) this.dash();
      if (KEYS[e.code]) this.keys.add(e.code);
      if (e.code === 'Space' || KEYS[e.code]) e.preventDefault();
    };
    const keyUp = (e: KeyboardEvent) => this.keys.delete(e.code);
    const reset = () => {
      this.stick = null;
      this.keys.clear();
      this.dashPressed = false;
    };
    const stop = (e: Event) => e.preventDefault();

    area.addEventListener('pointerdown', down);
    area.addEventListener('pointermove', move);
    area.addEventListener('pointerup', up);
    area.addEventListener('pointercancel', up);
    area.addEventListener('contextmenu', stop);
    // Safari zooms on a two-finger gesture whatever `touch-action` says.
    document.addEventListener('gesturestart', stop);
    area.addEventListener('touchstart', stop, { passive: false });
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', reset);
    return () => {
      reset();
      area.removeEventListener('pointerdown', down);
      area.removeEventListener('pointermove', move);
      area.removeEventListener('pointerup', up);
      area.removeEventListener('pointercancel', up);
      area.removeEventListener('contextmenu', stop);
      document.removeEventListener('gesturestart', stop);
      area.removeEventListener('touchstart', stop);
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', reset);
    };
  }

  /** Call from a tap. */
  async setTilt(on: boolean): Promise<TiltAnswer | 'off'> {
    if (!on) {
      this.tiltOn = false;
      this.tilt.disable();
      return 'off';
    }
    const answer = await this.tilt.enable();
    this.tiltOn = answer === 'on';
    return answer;
  }

  dash = (): void => {
    this.dashPressed = true;
  };

  /** What the player is doing now. Reading takes the dash press with it. */
  read = (): Input => {
    const dash = this.dashPressed;
    this.dashPressed = false;
    const { x, y } = this.direction();
    return { mx: x, my: y, dash };
  };

  view(): StickView | null {
    const s = this.stick;
    return s && { x: s.ox, y: s.oy, knobX: s.x, knobY: s.y };
  }

  private direction(): { x: number; y: number } {
    const s = this.stick;
    if (s) {
      const dx = s.x - s.ox;
      const dy = s.y - s.oy;
      const d = Math.hypot(dx, dy);
      if (d > STICK_DEAD) {
        const strength = Math.min(1, (d - STICK_DEAD) / (STICK_RADIUS - STICK_DEAD) / STICK_FULL);
        return { x: (dx / d) * strength, y: (dy / d) * strength };
      }
    }
    if (this.keys.size > 0) {
      let x = 0;
      let y = 0;
      for (const code of this.keys) {
        x += KEYS[code][0];
        y += KEYS[code][1];
      }
      const d = Math.hypot(x, y) || 1;
      return { x: x / d, y: y / d };
    }
    return this.tiltOn ? this.tilt.read() : { x: 0, y: 0 };
  }
}
