// Turns the phone's orientation into a stick vector, relative to however it was being held
// when tilt was switched on, so it works lying on a sofa as well as sitting upright.

interface Gravity {
  /** Right, down and into the screen, as the player sees the screen. */
  x: number;
  y: number;
  z: number;
}

const DEAD = Math.sin((3.5 * Math.PI) / 180);
const FULL = Math.sin((15 * Math.PI) / 180);
const SMOOTHING = 0.35;

export type TiltAnswer = 'on' | 'denied' | 'missing';

type PermissionEvent = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<PermissionState> };

/** Gravity in screen directions. Using the vector avoids the jumps the raw angles make. */
export function gravityOf(beta: number, gamma: number, screenAngle: number): Gravity {
  const b = (beta * Math.PI) / 180;
  const g = (gamma * Math.PI) / 180;
  const right = Math.cos(b) * Math.sin(g);
  const down = Math.sin(b);
  const z = Math.cos(b) * Math.cos(g);
  switch (((Math.round(screenAngle / 90) % 4) + 4) % 4) {
    case 1:
      return { x: down, y: -right, z };
    case 2:
      return { x: -right, y: -down, z };
    case 3:
      return { x: -down, y: right, z };
    default:
      return { x: right, y: down, z };
  }
}

/** The stick vector for a reading, given the resting position. */
export function tiltVector(now: Gravity, rest: Gravity): { x: number; y: number } {
  const pitch = Math.atan2(rest.y, rest.z);
  const x = now.x - rest.x;
  const y = now.y * Math.cos(pitch) - now.z * Math.sin(pitch);
  const size = Math.hypot(x, y);
  if (size < DEAD) return { x: 0, y: 0 };
  const strength = Math.min(1, (size - DEAD) / (FULL - DEAD));
  return { x: (x / size) * strength, y: (y / size) * strength };
}

export class Tilt {
  private latest: Gravity | null = null;
  private rest: Gravity | null = null;
  private vector = { x: 0, y: 0 };
  private listening = false;

  /** Call from a tap: iPhones only show their permission question then. */
  async enable(): Promise<TiltAnswer> {
    if (typeof DeviceOrientationEvent === 'undefined') return 'missing';
    const ask = (DeviceOrientationEvent as PermissionEvent).requestPermission;
    let refused = false;
    if (ask) {
      try {
        refused = (await ask.call(DeviceOrientationEvent)) !== 'granted';
      } catch {
        refused = true;
      }
    }
    // Listen even after a refusal. A page in a sandboxed frame has no origin to hold a
    // permission, so the answer can be no while the browser delivers readings all the same;
    // where the refusal is real, it delivers none and the wait below runs out.
    if (!this.listening) {
      window.addEventListener('deviceorientation', this.onReading);
      this.listening = true;
    }
    // A computer has the event but never sends a reading.
    for (let i = 0; i < 12 && !this.latest; i++) await new Promise((r) => window.setTimeout(r, 100));
    if (!this.latest) {
      this.disable();
      return refused ? 'denied' : 'missing';
    }
    this.recentre();
    return 'on';
  }

  disable(): void {
    window.removeEventListener('deviceorientation', this.onReading);
    this.listening = false;
    this.latest = null;
    this.vector = { x: 0, y: 0 };
  }

  /** The way the phone is held right now becomes "standing still". */
  recentre(): void {
    this.rest = this.latest;
    this.vector = { x: 0, y: 0 };
  }

  read(): { x: number; y: number } {
    return this.vector;
  }

  private screenAngle = 0;

  private onReading = (e: DeviceOrientationEvent): void => {
    if (e.beta === null || e.gamma === null) return;
    const angle = screen.orientation?.angle ?? 0;
    this.latest = gravityOf(e.beta, e.gamma, angle);
    // Turning the screen changes which way is up, so the old resting position is void.
    if (!this.rest || angle !== this.screenAngle) this.rest = this.latest;
    this.screenAngle = angle;
    const target = tiltVector(this.latest, this.rest);
    this.vector = {
      x: this.vector.x + (target.x - this.vector.x) * SMOOTHING,
      y: this.vector.y + (target.y - this.vector.y) * SMOOTHING,
    };
  };
}
