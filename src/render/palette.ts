// Canvas colours. The canvas cannot read CSS variables cheaply, so the few it needs live here
// and mirror the tokens in index.css. The teams also differ in shape (round against square),
// so colour is never the only way to tell them apart.
export const TEAM_COLOR = ['#f77fcb', '#ffb648'] as const;
export const TEAM_NAME = ['Your team', 'The bots'] as const;

export const GROUND = '#0d0e17';
export const INK = '#ecebf4';
export const MUTED = '#9b97b3';
export const WALL_SIDE = '#1d1833';

/** Two looks, for when two portals are open: they also turn in opposite directions. */
export const PORTAL_COLOR = ['#9d7bff', '#4fe3c1'] as const;

/** One per person, so friends can tell each other apart. */
export const PEOPLE = ['#f77fcb', '#7fd4ff', '#b48cff', '#8df0b2', '#ff8f8f', '#e9f07a', '#6ff0e0', '#ffffff'] as const;
export const personColor = (color: number): string => PEOPLE[color % PEOPLE.length];
