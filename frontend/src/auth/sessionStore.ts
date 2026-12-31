import { create } from 'zustand';
import type { User } from '@/api/generated';
import { clearSaved, isUnreachable, readSaved, rememberUser } from '@/lib/offline';
import { unsubscribe } from '@/lib/push';
import { ApiError, refreshSession, setAccessToken, type SessionPayload } from '@/api/http';

export type SessionStatus = 'unknown' | 'loading' | 'authenticated' | 'anonymous';

interface SessionState {
  status: SessionStatus;
  user: User | null;
  /** Serverul a răspuns 401 într-o sesiune deja pornită (ex. cele 8 ore de admin au trecut). */
  expired: boolean;
  /** Utilizatorul s-a deconectat singur: gărzile îl trimit la pagina comună de autentificare. */
  signedOut: boolean;
  /** Reface sesiunea din cookie-ul de refresh, o singură dată per încărcare a paginii. */
  ensure: () => Promise<User | null>;
  /** După login (email și parolă, cont nou sau dev login). */
  signIn: (session: SessionPayload) => void;
  /** Local, la deconectare: uită tokenul și utilizatorul (logout-ul pe server îl face apelantul). */
  clear: () => void;
  markExpired: () => void;
  /** Profilul s-a schimbat (ex. fotografia nouă), sesiunea rămâne aceeași. */
  setUser: (user: User) => void;
}

let pending: Promise<User | null> | null = null;

export const useSession = create<SessionState>((set, get) => ({
  status: 'unknown',
  user: null,
  expired: false,
  signedOut: false,

  ensure() {
    const { status, user } = get();
    if (status === 'authenticated' || status === 'anonymous') return Promise.resolve(user);
    if (!pending) {
      set({ status: 'loading' });
      pending = refreshSession()
        .then((session) => {
          if (!session) {
            clearSaved();
            void unsubscribe();
            set({ status: 'anonymous', user: null });
          }
          return session?.user ?? null;
        })
        .catch((error: unknown) => {
          // Fără internet sau cu serverul suprasolicitat (429) intră ultimul utilizator, cu datele păstrate;
          // prima cerere reușită reface sesiunea.
          const busy = error instanceof ApiError && error.status === 429;
          const saved = busy || isUnreachable(error) ? (readSaved<User>('user')?.data ?? null) : null;
          set({ status: saved ? 'authenticated' : 'anonymous', user: saved });
          return saved;
        })
        .finally(() => {
          pending = null;
        });
    }
    return pending;
  },

  signIn(session) {
    setAccessToken(session.access_token);
    rememberUser(session.user);
    set({ status: 'authenticated', user: session.user, expired: false, signedOut: false });
  },

  clear() {
    setAccessToken(null);
    clearSaved();
    void unsubscribe();
    set({ status: 'anonymous', user: null, signedOut: true });
  },

  markExpired() {
    setAccessToken(null);
    clearSaved();
    // Fără sesiune, dispozitivul nu mai primește mesajele contului; se reactivează la autentificare.
    void unsubscribe();
    set({ status: 'anonymous', user: null, expired: true, signedOut: false });
  },

  setUser(user) {
    if (get().user?.id !== user.id) return;
    rememberUser(user);
    set({ user });
  },
}));

export const isAdmin = (user: User | null | undefined) => user?.role === 'admin';
export const isMember = (user: User | null | undefined) => !!user && user.role !== 'admin';
