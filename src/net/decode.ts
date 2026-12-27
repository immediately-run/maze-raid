import type { Message } from './protocol.ts';

// Checks what other phones send before the game sees it. `Record<Message['t'], …>` makes the
// compiler ask for a check when a message is added; the fields are up to whoever adds it.

type Check = (value: unknown) => boolean;

/** Longer than any list or text in the game, short enough to do no harm. */
const MAX_LIST = 64;
const MAX_TEXT = 64;
/** A maze is at most 15 by 27 cells. */
const MAX_SIDE = 64;

const number: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const count: Check = (v) => Number.isInteger(v) && (v as number) >= 0;
const text: Check = (v) => typeof v === 'string' && v.length <= MAX_TEXT;
const truth: Check = (v) => typeof v === 'boolean';
const oneOf =
  (...options: unknown[]): Check =>
  (v) =>
    options.includes(v);
const optional =
  (check: Check): Check =>
  (v) =>
    v === undefined || check(v);
const list =
  (check: Check): Check =>
  (v) =>
    Array.isArray(v) && v.length <= MAX_LIST && v.every(check);
const row =
  (...checks: Check[]): Check =>
  (v) =>
    Array.isArray(v) && v.length === checks.length && checks.every((check, i) => check(v[i]));
const shape =
  (fields: Record<string, Check>): Check =>
  (v) =>
    typeof v === 'object' &&
    v !== null &&
    Object.entries(fields).every(([key, check]) => check((v as Record<string, unknown>)[key]));

const side: Check = (v) => count(v) && (v as number) >= 5 && (v as number) <= MAX_SIDE;
const team = oneOf(0, 1);
const bit = oneOf(0, 1);
const score = row(count, count);
const point = shape({ x: number, y: number });
const level = oneOf('easy', 'normal', 'hard');
const roster = list(shape({ id: text, name: text, team, human: truth, color: count }));
const flag = row(oneOf(0, 1, 2), number, number, number);

const EVENTS: Record<string, Check> = {
  tag: shape({ by: text, who: text }),
  grab: shape({ who: text }),
  drop: shape({ who: text }),
  return: shape({ team, who: (v) => v === null || text(v) }),
  capture: shape({ who: text, team }),
  portal: shape({}),
  warp: shape({ who: text, from: point, to: point }),
  go: shape({}),
  sudden: shape({}),
  over: shape({}),
};

const MESSAGES: Record<Message['t'], Check> = {
  lobby: shape({
    players: list(shape({ id: text, name: text, color: count, host: truth, online: truth })),
    difficulty: level,
    playing: truth,
  }),
  start: shape({ seed: count, w: side, h: side, roster }),
  roster: shape({ roster }),
  events: shape({ events: list((v) => byTag(EVENTS, v)) }),
  over: shape({
    score,
    results: list(shape({ id: text, stats: shape({ captures: count, tags: count, returns: count }) })),
  }),
  callout: shape({ from: text, callout: count }),
  away: shape({ away: truth }),
  s: shape({
    k: count,
    ph: oneOf('countdown', 'play', 'sudden', 'over'),
    c: number,
    s: score,
    p: list(row(number, number, number, count)),
    f: row(flag, flag),
    o: list(row(count, count, count, number)),
    me: optional(row(number, number, number, number, number, number, number, bit, bit)),
    ack: optional(count),
  }),
  hello: shape({ name: text }),
  call: shape({ callout: count }),
  i: shape({ n: count, i: list(row(number, number, bit)) }),
};

function byTag(checks: Record<string, Check>, value: unknown): boolean {
  const tag = (value as { t?: unknown } | null)?.t;
  return typeof tag === 'string' && Object.hasOwn(checks, tag) && checks[tag](value);
}

/** The message, or null for anything that is not one. */
export const decodeMessage = (value: unknown): Message | null => (byTag(MESSAGES, value) ? (value as Message) : null);
