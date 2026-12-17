import { afterAll, afterEach, beforeAll } from 'vitest';
import { useSession } from '@/auth/sessionStore';
import { resetDb } from '@/mocks/db';
import { resetMemberMocks } from '@/mocks/memberHandlers';
import { server } from '@/mocks/node';
import { setCurrentUser } from '@/mocks/session';

/** Pornește serverul MSW pentru fișierul de test curent; cererile fără handler sunt erori. */
export function useMockServer() {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());
}

/** Datele demo ca la început și nimeni conectat. Ordinea contează: resetDb() resetează și `db.session`. */
export function resetMocks(now?: Date) {
  resetDb(now);
  resetMemberMocks();
  setCurrentUser(null);
  useSession.getState().clear();
  useSession.setState({ status: 'unknown', expired: false, signedOut: false });
}
