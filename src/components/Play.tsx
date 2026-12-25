import { useEffect, useRef, useState } from 'react';
import { DASH_COOLDOWN } from '../game/constants.ts';
import type { MatchPhase } from '../game/types.ts';
import type { ControlSettings } from '../hooks/useControls.ts';
import { describe, type News } from '../lib/describe.ts';
import { buzz, playSound } from '../lib/sound.ts';
import { CALLOUTS } from '../net/protocol.ts';
import type { Frame, Session, SessionUi } from '../net/session.ts';
import { Renderer } from '../render/renderer.ts';
import Menu from './Menu.tsx';

interface Props {
  session: Session;
  ui: SessionUi;
  settings: ControlSettings;
  muted: boolean;
  onMuted: (muted: boolean) => void;
  onLeave: () => void;
}

interface Hud {
  phase: MatchPhase;
  score: [number, number];
  seconds: number;
  /** Seconds until a tagged player is back, 0 when playing. */
  out: number;
}

const START: Hud = { phase: 'countdown', score: [0, 0], seconds: 3, out: 0 };
const NEWS_MS = 2600;

const hudOf = (f: Frame): Hud => ({
  phase: f.phase,
  score: f.score,
  seconds: Math.ceil(f.clock),
  out: Math.ceil(f.stun),
});
const clockText = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export default function Play({ session, ui, settings, muted, onMuted, onLeave }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dash = useRef<HTMLButtonElement>(null);
  const [hud, setHud] = useState(START);
  const [news, setNews] = useState<(News & { id: number }) | null>(null);
  const [menu, setMenu] = useState(false);
  const [calling, setCalling] = useState(false);
  const { controls, tilt } = settings;

  useEffect(() => {
    const el = canvas.current!;
    const renderer = new Renderer(el);
    let request = 0;
    let shown = '';
    let ready = true;

    const observer = new ResizeObserver(([entry]) =>
      renderer.resize(entry.contentRect.width, entry.contentRect.height),
    );
    observer.observe(el.parentElement!);

    const loop = (now: number) => {
      request = requestAnimationFrame(loop);
      const frame = session.frame(now);
      if (!frame) return;
      renderer.draw(frame, controls.view());

      const next = hudOf(frame);
      const key = JSON.stringify(next);
      if (key !== shown) {
        shown = key;
        setHud(next);
        if (next.phase === 'countdown') playSound('tick');
      }
      const charge = 1 - frame.cooldown / DASH_COOLDOWN;
      dash.current?.style.setProperty('--charge', charge.toFixed(3));
      if (ready && charge < 1) {
        playSound('dash');
        buzz(15);
      }
      ready = charge >= 1;
    };
    request = requestAnimationFrame(loop);

    const stopNews = session.onHappening((h) => {
      const { roster, me } = session.getUi();
      if (h.kind === 'callout') {
        renderer.say(h.from, CALLOUTS[h.callout] ?? '');
        playSound('call');
        return;
      }
      renderer.react(h.events, me);
      for (const event of h.events) {
        if (event.t === 'warp' && event.who === me) {
          playSound('warp');
          buzz(30);
        }
        const item = describe(event, roster, me);
        if (!item) continue;
        const next = { ...item, id: performance.now() };
        setNews((shown) => (item.minor && shown ? shown : next));
        if (item.sound) playSound(item.sound);
        if (event.t === 'tag' && event.who === me) buzz([60, 40, 60]);
        if (event.t === 'grab' && event.who === me) buzz(40);
      }
    });
    const detach = controls.attach(el);
    session.setControls(controls.read);
    return () => {
      cancelAnimationFrame(request);
      observer.disconnect();
      stopNews();
      detach();
      session.setControls(null);
    };
  }, [session, controls]);

  useEffect(() => {
    // With tilt nobody touches the screen, so ask for it to stay on. Not every browser agrees.
    let lock: WakeLockSentinel | undefined;
    let done = false;
    navigator.wakeLock?.request('screen').then(
      (l) => {
        if (done) void l.release();
        else lock = l;
      },
      () => undefined,
    );
    return () => {
      done = true;
      void lock?.release();
    };
  }, []);

  useEffect(() => {
    if (!news) return;
    const timer = window.setTimeout(() => setNews(null), NEWS_MS);
    return () => clearTimeout(timer);
  }, [news]);

  const call = (index: number) => {
    session.callout(index);
    setCalling(false);
  };

  return (
    <main className="play">
      <canvas ref={canvas} aria-label="The maze" role="img" />

      <div className="scorebar">
        <b aria-label="Your team">{hud.score[0]}</b>
        <time>{hud.phase === 'countdown' ? 'Ready' : clockText(hud.seconds)}</time>
        <i aria-label="The bots">{hud.score[1]}</i>
      </div>
      <button type="button" className="round menu-button" aria-label="Menu" onClick={() => setMenu(true)}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>

      <div className="news" role="status">
        {news && !ui.trouble && (
          <p key={news.id} className={news.tone}>
            {news.text}
          </p>
        )}
      </div>

      {hud.phase === 'countdown' && (
        <div className="big count">
          <strong key={hud.seconds}>{hud.seconds}</strong>
          <p>{tilt ? 'Lean the phone to run. Tap to dash.' : 'Drag anywhere to run.'}</p>
        </div>
      )}
      {hud.phase !== 'countdown' && hud.out > 0 && (
        <div className="big small">
          <p>Tagged. Back in {hud.out}.</p>
        </div>
      )}
      {ui.trouble && (
        <div className="big veil" role="alert">
          <strong>{ui.trouble === 'host-away' ? 'Paused.' : 'Reconnecting.'}</strong>
          <p>
            {ui.trouble === 'host-away'
              ? 'The host switched away from the game. It goes on when they are back.'
              : 'A bot is playing for you until you are back.'}
          </p>
        </div>
      )}

      <div className="actions">
        {calling && (
          <div className="callouts">
            {CALLOUTS.map((text, i) => (
              <button key={text} type="button" onClick={() => call(i)}>
                {text}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          className="round"
          aria-label="Call out to your team"
          aria-expanded={calling}
          onClick={() => setCalling((c) => !c)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M21 12a8 8 0 0 1-8 8H4l2-3.5A8 8 0 1 1 21 12Z" />
          </svg>
        </button>
        <button
          ref={dash}
          type="button"
          className="dash"
          onPointerDown={(e) => {
            // On press, not on release: a dash that waits for the finger to lift is late.
            e.preventDefault();
            controls.dash();
          }}
        >
          Dash
        </button>
      </div>

      {menu && (
        <Menu
          settings={settings}
          muted={muted}
          onMuted={onMuted}
          isHost={ui.isHost}
          onClose={() => setMenu(false)}
          onEnd={session.toLobby}
          onLeave={onLeave}
        />
      )}
    </main>
  );
}
