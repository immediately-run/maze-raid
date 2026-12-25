import { PORTAL_OPEN_TIME, WALL_HALF } from '../game/constants.ts';
import { territory, wallRuns, type Maze } from '../game/maze.ts';
import { isOpen } from '../game/portals.ts';
import type { GameEvent, Point, Portal } from '../game/types.ts';
import { STICK_RADIUS, type StickView } from '../input/controls.ts';
import type { Avatar, Frame, FrameFlag } from '../net/session.ts';
import { GROUND, INK, personColor, PORTAL_COLOR, TEAM_COLOR, WALL_SIDE } from './palette.ts';

interface Particle extends Point {
  vx: number;
  vy: number;
  life: number;
  color: string;
}

interface Bubble {
  id: string;
  text: string;
  life: number;
}

const BUBBLE_TIME = 2.6;
const MAP_WIDTH = 78;
/** Opponents show on the map only this close to someone on our team. */
const SPOT_DIST = 4;

const calm = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Draws the match. All drawing is in maze cells; the camera sets the scale. */
export class Renderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly show: boolean;
  private width = 1;
  private height = 1;
  private dpr = 1;
  private camera: Point | null = null;
  private walls: { maze: Maze; path: Path2D; map: HTMLCanvasElement } | null = null;
  private particles: Particle[] = [];
  private bubbles: Bubble[] = [];
  private shake = 0;
  private last = performance.now();
  private positions = new Map<string, Point>();

  /** `show` is the title screen: no map or arrows, and the action above the sheet. */
  constructor(canvas: HTMLCanvasElement, show = false) {
    this.show = show;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  resize(width: number, height: number): void {
    // Past 2x the extra pixels cost battery and nobody sees them in motion.
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = width;
    this.height = height;
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
  }

  say(id: string, text: string): void {
    this.bubbles = this.bubbles.filter((b) => b.id !== id);
    this.bubbles.push({ id, text, life: BUBBLE_TIME });
  }

  /** Sparks for what just happened, where it happened. */
  react(events: GameEvent[], me: string): void {
    for (const e of events) {
      if (e.t === 'tag') {
        this.burst(this.positions.get(e.who), TEAM_COLOR[e.who.startsWith('bot-') ? 1 : 0], 16);
        if (e.who === me && !calm()) this.shake = 1;
      }
      if (e.t === 'capture') this.burst(this.positions.get(e.who), TEAM_COLOR[e.team], 40);
      if (e.t === 'warp') for (const at of [e.from, e.to]) this.burst(at, INK, 14);
      if (e.t === 'grab') this.burst(this.positions.get(e.who), INK, 12);
    }
  }

  draw(frame: Frame, stick: StickView | null): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const { ctx } = this;
    const { maze } = frame;
    if (this.walls?.maze !== maze) {
      this.walls = { maze, ...drawWalls(maze) };
      this.camera = null;
    }
    const me = frame.avatars[frame.me];
    this.aim(me ?? { x: maze.w / 2, y: maze.h / 2, facing: 0 }, dt);
    for (const a of frame.avatars) this.positions.set(a.id, { x: a.x, y: a.y });

    // Six and a half cells across the short side: big enough to steer in, small enough to plan.
    const scale = Math.max(46, Math.min(104, Math.min(this.width, this.height) / 6.4));
    const camera = this.camera!;
    const wobble = this.shake > 0 ? Math.sin(now / 18) * this.shake * 5 : 0;
    this.shake = Math.max(0, this.shake - dt * 3);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = GROUND;
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.save();
    const middle = this.show && this.height > this.width ? 0.22 : 0.5;
    ctx.translate(this.width / 2 + wobble, this.height * middle);
    ctx.scale(scale, scale);
    ctx.translate(-camera.x, -camera.y);

    this.ground(maze, now);
    for (const flag of frame.flags) this.base(maze, flag, now);
    for (const p of frame.portals) for (const end of [p.a, p.b]) portal(ctx, p, end, now);
    this.drawWallTops(maze);
    this.sparks(dt);
    for (const flag of frame.flags) if (flag.state !== 'carried') pennant(ctx, flag, flag.x, flag.y, now);
    for (const a of frame.avatars) if (a !== me) this.avatar(a, false, frame, now, scale);
    if (me) this.avatar(me, true, frame, now, scale);
    if (me && !me.stunned && !this.show) this.pointers(frame, me);
    this.drawBubbles(frame.avatars, dt, scale);
    ctx.restore();

    if (me && !this.show && territory(maze, me.y) === 1) this.warnEdge();
    if (!this.show) this.map(frame);
    if (stick) drawStick(ctx, stick);
  }

  private aim(target: Point & { facing: number }, dt: number): void {
    const goal = { x: target.x + Math.cos(target.facing) * 0.5, y: target.y + Math.sin(target.facing) * 0.5 };
    if (!this.camera || Math.hypot(goal.x - this.camera.x, goal.y - this.camera.y) > 4) {
      this.camera = goal;
      return;
    }
    const t = 1 - Math.exp(-7 * dt);
    this.camera = {
      x: this.camera.x + (goal.x - this.camera.x) * t,
      y: this.camera.y + (goal.y - this.camera.y) * t,
    };
  }

  private ground(m: Maze, now: number): void {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(255,182,72,.075)';
    ctx.fillRect(0, 0, m.w, m.mid);
    ctx.fillStyle = 'rgba(247,127,203,.075)';
    ctx.fillRect(0, m.mid + 1, m.w, m.mid);
    ctx.fillStyle = 'rgba(236,235,244,.05)';
    ctx.fillRect(0, m.mid, m.w, 1);
    ctx.fillStyle = 'rgba(236,235,244,.11)';
    for (let y = 0; y < m.h; y++) {
      for (let x = 0; x < m.w; x++) ctx.fillRect(x + 0.475, y + 0.475, 0.05, 0.05);
    }
    // The two lines where safety changes hands.
    ctx.lineWidth = 0.05;
    ctx.setLineDash([0.18, 0.14]);
    ctx.lineDashOffset = calm() ? 0 : -now / 2500;
    [m.mid, m.mid + 1].forEach((y, i) => {
      ctx.strokeStyle = TEAM_COLOR[i === 0 ? 1 : 0];
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(m.w, y);
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
  }

  private base(m: Maze, flag: FrameFlag, now: number): void {
    const { ctx } = this;
    const home = m.homes[flag.team];
    const beat = calm() ? 0.5 : (Math.sin(now / 420) + 1) / 2;
    ctx.fillStyle = ctx.strokeStyle = TEAM_COLOR[flag.team];
    ctx.globalAlpha = 0.14 + beat * 0.08;
    circle(ctx, home.x, home.y, 0.9);
    ctx.fill();
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 0.05;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private drawWallTops(m: Maze): void {
    const { ctx } = this;
    const { path } = this.walls!;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = WALL_HALF * 2;
    ctx.save();
    ctx.translate(0.05, 0.13);
    ctx.strokeStyle = WALL_SIDE;
    ctx.stroke(path);
    ctx.restore();
    const tint = ctx.createLinearGradient(0, 0, 0, m.h);
    tint.addColorStop(0, '#c89a62');
    tint.addColorStop(0.46, '#7a7199');
    tint.addColorStop(0.54, '#7a7199');
    tint.addColorStop(1, '#bd6fa6');
    ctx.strokeStyle = tint;
    ctx.stroke(path);
  }

  private avatar(a: Avatar, mine: boolean, frame: Frame, now: number, scale: number): void {
    const { ctx } = this;
    if (a.dashing && Math.random() < 0.7) {
      const color = a.human ? personColor(a.color) : TEAM_COLOR[a.team];
      this.particles.push({ x: a.x, y: a.y, vx: 0, vy: 0, life: 0.35, color });
    }
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.globalAlpha = a.stunned ? 0.35 : 1;

    ctx.fillStyle = 'rgba(0,0,0,.45)';
    ctx.beginPath();
    ctx.ellipse(0.04, 0.16, 0.27, 0.2, 0, 0, Math.PI * 2);
    ctx.fill();

    const team = TEAM_COLOR[a.team];
    ctx.lineWidth = 0.06;
    if (a.human) {
      circle(ctx, 0, 0, 0.26);
      ctx.fillStyle = personColor(a.color);
      ctx.fill();
      ctx.strokeStyle = mine ? '#ffffff' : team;
      ctx.stroke();
      eyes(ctx, a.facing);
    } else {
      // Bots are square with a visor.
      ctx.save();
      ctx.rotate(a.facing);
      ctx.beginPath();
      ctx.roundRect(-0.24, -0.24, 0.48, 0.48, a.team === 1 ? 0.07 : 0.16);
      ctx.fillStyle = team;
      ctx.fill();
      ctx.strokeStyle = 'rgba(10,11,17,.55)';
      ctx.stroke();
      ctx.fillStyle = '#14121f';
      ctx.fillRect(0.05, -0.17, 0.11, 0.34);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0.08, -0.12, 0.05, 0.07);
      ctx.fillRect(0.08, 0.05, 0.05, 0.07);
      ctx.restore();
    }
    if (a.shielded && !a.stunned) {
      ctx.strokeStyle = 'rgba(255,255,255,.8)';
      ctx.lineWidth = 0.035;
      ctx.setLineDash([0.12, 0.09]);
      ctx.lineDashOffset = -now / 600;
      circle(ctx, 0, 0, 0.38);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    if (a.carrying) {
      const flag = frame.flags[a.team === 0 ? 1 : 0];
      pennant(ctx, flag, a.x, a.y - 0.12, now);
    }
    if (a.human && !mine) {
      text(ctx, scale, a.name, a.x, a.y + 0.52, 12, INK);
    }
  }

  /** Arrows around our own avatar: what to go for, and our flag when it is away from home. */
  private pointers(frame: Frame, me: Avatar): void {
    const [mine, theirs] = frame.flags;
    const home = frame.maze.homes[0];
    if (me.carrying) this.pointer(me, home, TEAM_COLOR[0]);
    else if (theirs.state !== 'carried') this.pointer(me, theirs, TEAM_COLOR[1]);
    if (mine.state !== 'home') this.pointer(me, mine, TEAM_COLOR[0]);
  }

  private pointer(from: Point, to: Point, color: string): void {
    const { ctx } = this;
    if (Math.hypot(to.x - from.x, to.y - from.y) < 1.4) return;
    ctx.save();
    ctx.translate(from.x, from.y);
    ctx.rotate(Math.atan2(to.y - from.y, to.x - from.x));
    ctx.beginPath();
    ctx.moveTo(0.72, 0);
    ctx.lineTo(0.52, -0.12);
    ctx.lineTo(0.57, 0);
    ctx.lineTo(0.52, 0.12);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  private drawBubbles(avatars: Avatar[], dt: number, scale: number): void {
    const { ctx } = this;
    this.bubbles = this.bubbles.filter((b) => (b.life -= dt) > 0);
    for (const b of this.bubbles) {
      const a = avatars.find((v) => v.id === b.id);
      if (!a) continue;
      ctx.save();
      ctx.translate(a.x, a.y - 0.78);
      ctx.scale(1 / scale, 1 / scale);
      ctx.globalAlpha = Math.min(1, b.life * 3);
      ctx.font = '700 14px "Public Sans", system-ui, sans-serif';
      const w = ctx.measureText(b.text).width + 20;
      ctx.beginPath();
      ctx.roundRect(-w / 2, -14, w, 28, 14);
      ctx.fillStyle = '#ecebf4';
      ctx.fill();
      ctx.fillStyle = '#16101a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.text, 0, 1);
      ctx.restore();
    }
  }

  private burst(at: Point | undefined, color: string, count: number): void {
    if (!at) return;
    for (let i = 0; i < (calm() ? 0 : count); i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.8 + Math.random() * 2.6;
      this.particles.push({
        ...at,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.4 + Math.random() * 0.4,
        color,
      });
    }
  }

  private sparks(dt: number): void {
    const { ctx } = this;
    this.particles = this.particles.filter((p) => (p.life -= dt) > 0);
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      ctx.globalAlpha = Math.min(1, p.life * 2);
      ctx.fillStyle = p.color;
      circle(ctx, p.x, p.y, p.vx === 0 ? p.life * 0.5 : 0.05);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** Over the line you can be tagged: the screen's edge says so without words. */
  private warnEdge(): void {
    const { ctx, width: w, height: h } = this;
    const glow = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.45, w / 2, h / 2, Math.hypot(w, h) / 2);
    glow.addColorStop(0, 'rgba(255,182,72,0)');
    glow.addColorStop(1, 'rgba(255,182,72,.2)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
  }

  private map(frame: Frame): void {
    const { ctx } = this;
    const { maze, avatars } = frame;
    const unit = MAP_WIDTH / maze.w;
    const style = getComputedStyle(this.canvas);
    ctx.save();
    ctx.translate(12 + parseFloat(style.paddingLeft || '0'), 64 + parseFloat(style.paddingTop || '0'));
    ctx.globalAlpha = 0.86;
    ctx.fillStyle = '#0a0b11';
    ctx.beginPath();
    ctx.roundRect(-5, -5, MAP_WIDTH + 10, maze.h * unit + 10, 8);
    ctx.fill();
    ctx.drawImage(this.walls!.map, 0, 0, MAP_WIDTH, maze.h * unit);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.8;
    for (const p of frame.portals) {
      ctx.strokeStyle = PORTAL_COLOR[p.kind];
      ctx.globalAlpha = isOpen(p) ? 1 : 0.5;
      for (const end of [p.a, p.b]) {
        circle(ctx, end.x * unit, end.y * unit, 3.8);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    const ours = avatars.filter((a) => a.team === 0 && !a.stunned);
    avatars.forEach((a, i) => {
      const seen = a.team === 0 || a.carrying || ours.some((o) => Math.hypot(o.x - a.x, o.y - a.y) < SPOT_DIST);
      if (!seen || a.stunned) return;
      ctx.fillStyle = a.team === 1 ? TEAM_COLOR[1] : a.human ? personColor(a.color) : TEAM_COLOR[0];
      if (a.team === 1) ctx.fillRect(a.x * unit - 2.2, a.y * unit - 2.2, 4.4, 4.4);
      else {
        circle(ctx, a.x * unit, a.y * unit, i === frame.me ? 3.6 : 2.5);
        ctx.fill();
      }
      if (i !== frame.me) return;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    });
    for (const f of frame.flags) {
      ctx.fillStyle = TEAM_COLOR[f.team];
      ctx.beginPath();
      ctx.moveTo(f.x * unit - 1, f.y * unit - 8);
      ctx.lineTo(f.x * unit + 7, f.y * unit - 5);
      ctx.lineTo(f.x * unit - 1, f.y * unit - 2);
      ctx.fill();
      ctx.fillRect(f.x * unit - 1.5, f.y * unit - 8, 1.5, 9);
    }
    ctx.restore();
  }
}

function drawWalls(m: Maze): { path: Path2D; map: HTMLCanvasElement } {
  const path = new Path2D();
  const map = document.createElement('canvas');
  const unit = (MAP_WIDTH * 2) / m.w;
  map.width = MAP_WIDTH * 2;
  map.height = Math.ceil(m.h * unit);
  const ctx = map.getContext('2d')!;
  ctx.fillStyle = 'rgba(255,182,72,.2)';
  ctx.fillRect(0, 0, map.width, m.mid * unit);
  ctx.fillStyle = 'rgba(247,127,203,.2)';
  ctx.fillRect(0, (m.mid + 1) * unit, map.width, m.mid * unit);
  ctx.strokeStyle = 'rgba(236,235,244,.42)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const [x1, y1, x2, y2] of wallRuns(m)) {
    path.moveTo(x1, y1);
    path.lineTo(x2, y2);
    ctx.moveTo(x1 * unit, y1 * unit);
    ctx.lineTo(x2 * unit, y2 * unit);
  }
  ctx.stroke();
  return { path, map };
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
}

/** A whirl on the floor. The bright ring around it runs down as it gets ready to close. */
function portal(ctx: CanvasRenderingContext2D, p: Portal, at: Point, now: number): void {
  const color = PORTAL_COLOR[p.kind];
  const open = isOpen(p);
  const spin = (calm() ? 0 : now / 420) * (p.kind === 0 ? 1 : -1);
  const size = open ? Math.min(1, p.left * 4) : 0.55;
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  if (open) {
    ctx.fillStyle = '#08070f';
    circle(ctx, 0, 0, 0.36 * size);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.22;
    circle(ctx, 0, 0, 0.44 * size);
    ctx.fill();
  }
  ctx.globalAlpha = open ? 1 : 0.6;
  ctx.lineWidth = 0.05;
  for (let arm = 0; arm < 3; arm++) {
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      const angle = spin + (arm * Math.PI * 2) / 3 + (i / 8) * 2.4 * (p.kind === 0 ? 1 : -1);
      const r = (0.05 + (i / 8) * 0.26) * size;
      ctx.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
    }
    ctx.stroke();
  }
  ctx.lineWidth = 0.06;
  ctx.beginPath();
  if (open) ctx.arc(0, 0, 0.44 * size, -Math.PI / 2, -Math.PI / 2 + (p.left / PORTAL_OPEN_TIME) * Math.PI * 2);
  else {
    ctx.setLineDash([0.1, 0.13]);
    ctx.arc(0, 0, 0.44, spin, spin + Math.PI * 2);
  }
  ctx.stroke();
  ctx.restore();
}

function eyes(ctx: CanvasRenderingContext2D, facing: number): void {
  const fx = Math.cos(facing);
  const fy = Math.sin(facing);
  for (const side of [-1, 1]) {
    const x = fx * 0.1 - fy * side * 0.095;
    const y = fy * 0.1 + fx * side * 0.095;
    ctx.fillStyle = '#fff';
    circle(ctx, x, y, 0.072);
    ctx.fill();
    ctx.fillStyle = '#14121f';
    circle(ctx, x + fx * 0.028, y + fy * 0.028, 0.04);
    ctx.fill();
  }
}

function pennant(ctx: CanvasRenderingContext2D, flag: FrameFlag, x: number, y: number, now: number): void {
  const wave = calm() ? 0 : Math.sin(now / 170) * 0.05;
  ctx.save();
  ctx.translate(x, y);
  if (flag.state === 'dropped') ctx.rotate(0.35);
  ctx.lineCap = 'round';
  ctx.lineWidth = 0.06;
  ctx.strokeStyle = INK;
  ctx.beginPath();
  ctx.moveTo(0, 0.12);
  ctx.lineTo(0, -0.62);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0.02, -0.62);
  ctx.quadraticCurveTo(0.24, -0.62 + wave, 0.48, -0.44 + wave);
  ctx.quadraticCurveTo(0.24, -0.34 - wave, 0.02, -0.26);
  ctx.closePath();
  ctx.fillStyle = TEAM_COLOR[flag.team];
  ctx.fill();
  ctx.restore();
}

function text(
  ctx: CanvasRenderingContext2D,
  scale: number,
  value: string,
  x: number,
  y: number,
  size: number,
  color: string,
): void {
  // Text is set in screen pixels: browsers round font sizes below one pixel.
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1 / scale, 1 / scale);
  ctx.font = `600 ${size}px "Public Sans", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(10,11,17,.8)';
  ctx.strokeText(value, 0, 0);
  ctx.fillStyle = color;
  ctx.fillText(value, 0, 0);
  ctx.restore();
}

function drawStick(ctx: CanvasRenderingContext2D, s: StickView): void {
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(236,235,244,.3)';
  ctx.fillStyle = 'rgba(236,235,244,.07)';
  circle(ctx, s.x, s.y, STICK_RADIUS);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(236,235,244,.5)';
  circle(ctx, s.knobX, s.knobY, 24);
  ctx.fill();
}
