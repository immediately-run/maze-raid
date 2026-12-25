import { useSyncExternalStore } from 'react';
import type { Session, SessionUi } from '../net/session.ts';

export const useSessionUi = (session: Session): SessionUi => useSyncExternalStore(session.subscribe, session.getUi);
