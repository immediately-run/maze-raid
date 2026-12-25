import type { GameEvent, RosterEntry } from '../game/types.ts';
import type { SoundName } from './sound.ts';

export interface News {
  text: string;
  /** 'good' and 'bad' are from our team's side. */
  tone: 'good' | 'bad' | 'plain';
  sound?: SoundName;
  /** Not worth replacing other news for. */
  minor?: boolean;
}

/** What an event means to the person holding this phone, or null if it can pass unsaid. */
export function describe(e: GameEvent, roster: RosterEntry[], me: string): News | null {
  const find = (id: string | null) => roster.find((r) => r.id === id);
  const name = (id: string | null) => (id === me ? 'You' : (find(id)?.name ?? 'Someone'));
  const ours = (id: string) => find(id)?.team === 0;
  switch (e.t) {
    case 'go':
      return { text: 'Go!', tone: 'plain', sound: 'go' };
    case 'grab':
      if (e.who === me) return { text: 'You have the flag. Run home!', tone: 'good', sound: 'grab' };
      return ours(e.who)
        ? { text: `${name(e.who)} has their flag`, tone: 'good', sound: 'grab' }
        : { text: `${name(e.who)} took our flag. Stop them!`, tone: 'bad', sound: 'alarm' };
    case 'drop':
      return ours(e.who)
        ? { text: 'Their flag is loose', tone: 'bad' }
        : { text: 'They dropped our flag. Touch it to return it', tone: 'good' };
    case 'return':
      return e.team === 0
        ? { text: e.who ? `${name(e.who)} returned our flag` : 'Our flag is back', tone: 'good' }
        : { text: 'Their flag is back at their base', tone: 'plain' };
    case 'capture':
      return e.team === 0
        ? { text: `${name(e.who)} scored!`, tone: 'good', sound: 'score' }
        : { text: `${name(e.who)} scored for the bots`, tone: 'bad', sound: 'lost' };
    case 'tag':
      if (e.who === me) return { text: `Tagged by ${name(e.by)}`, tone: 'bad', sound: 'tagged' };
      if (e.by === me) return { text: `You tagged ${name(e.who)}`, tone: 'good', sound: 'tag' };
      return null;
    case 'portal':
      return { text: 'A portal is opening', tone: 'plain', sound: 'portal', minor: true };
    case 'warp':
      return null;
    case 'sudden':
      return { text: 'Level! Next flag wins', tone: 'plain', sound: 'alarm' };
    case 'over':
      return null;
  }
}
