// What the two ends of a connection say to each other below the app's own messages. `hello`,
// `refuse` and `bye` keep the shape they had when the game sent them itself (version 2), so a
// phone that still runs that version is told so instead of waiting for nothing.

export type GuestFrame =
  | { t: 'hello'; version: number }
  | { t: 'ping' }
  | { t: 'bye' }
  | { t: 'm'; b: unknown };

export type HubFrame =
  | { t: 'welcome'; hub: string; hubWaitMs: number }
  | { t: 'refuse'; reason: 'version' }
  /** The hub's page is hidden, so its silence is no reason to give the connection up. */
  | { t: 'away'; away: boolean }
  | { t: 'pong' }
  | { t: 'bye' }
  | { t: 'm'; b: unknown };

export const isFrame = (value: unknown): value is { t: unknown } =>
  typeof value === 'object' && value !== null && 't' in value;
