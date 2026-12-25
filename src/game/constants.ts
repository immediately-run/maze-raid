// Units are maze cells and seconds. Host and clients step movement with the same numbers, so
// a change here changes prediction and authority together.
export const TICK_RATE = 30;
export const DT = 1 / TICK_RATE;

export const PLAYER_R = 0.27;
export const WALL_HALF = 0.09;

export const SPEED = 3.5;
export const CARRY_SPEED = 0.86;
export const DASH_SPEED = 2.1;
export const DASH_TIME = 0.24;
export const DASH_COOLDOWN = 3;

export const TAG_DIST = 0.66;
export const GRAB_DIST = 0.6;
export const SCORE_DIST = 0.9;

export const RESPAWN_TIME = 2.5;
export const SHIELD_TIME = 1.5;
export const FLAG_RETURN_TIME = 12;
/** How long nobody can pick up or return a flag that was just dropped. */
export const FLAG_LOOSE_TIME = 1;

/** Seconds a portal shows itself before it works, and then stays open. */
export const PORTAL_FORM_TIME = 1.5;
export const PORTAL_OPEN_TIME = 10;
/** The quiet time before the next portal, picked at random between these. */
export const PORTAL_GAP = [5, 11] as const;
export const PORTAL_DIST = 0.4;
/** Its ends are at least this far apart, and this many steps from either flag. */
export const PORTAL_FAR = 6;
export const PORTAL_FROM_BASE = 6;
/** Nobody can be tagged in the moment they step out. */
export const PORTAL_SHIELD = 0.7;

export const COUNTDOWN = 3;
export const MATCH_TIME = 240;
export const SUDDEN_TIME = 60;
export const CAPTURES_TO_WIN = 3;

/** Bots fill each team up to this many. */
export const MIN_TEAM = 3;
export const MAX_HUMANS = 8;

/** Humans defend the bottom of the maze, the bots defend the top. */
export const HUMANS = 0;
export const BOTS = 1;
