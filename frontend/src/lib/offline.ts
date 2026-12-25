import { create } from 'zustand';
import type { User } from '@/api/generated';
import { ApiError } from '@/api/http';

/**
 * Datele văzute ultima dată, pentru momentele fără internet (UI-09): utilizatorul, rezervările viitoare cu
 * codurile QR și numele sporturilor. Stau doar pe telefonul utilizatorului și se șterg la deconectare.
 */
const PREFIX = 'cs-offline:';

interface Saved<T> {
  at: string;
  data: T;
}

/** `true` cât timp serverul nu poate fi contactat; îl actualizează fiecare cerere (`setReachabilityListener`). */
export const useOffline = create<{ offline: boolean }>(() => ({ offline: false }));

export function readSaved<T>(name: string): Saved<T> | null {
  try {
    const raw = localStorage.getItem(PREFIX + name);
    return raw ? (JSON.parse(raw) as Saved<T>) : null;
  } catch {
    return null;
  }
}

export function save(name: string, data: unknown): void {
  try {
    localStorage.setItem(PREFIX + name, JSON.stringify({ at: new Date().toISOString(), data }));
  } catch {
    /* spațiu plin sau navigare privată: aplicația merge în continuare, doar fără copia locală */
  }
}

/** Șterge copiile locale; cu `keep`, doar pe cele al căror nume nu trece filtrul. */
export function clearSaved(keep: (name: string) => boolean = () => false): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(PREFIX) && !keep(key.slice(PREFIX.length))) localStorage.removeItem(key);
    }
  } catch {
    /* fără acces la stocare nu e nimic de șters */
  }
}

/** Nu a răspuns serverul aplicației: fără rețea sau un proxy care nu ajunge la el. */
export const isUnreachable = (error: unknown) => error instanceof ApiError && (error.code === 'NETWORK' || [502, 503, 504].includes(error.status));

/** Cere datele și păstrează o copie; dacă serverul nu poate fi contactat, întoarce copia. */
export async function withSaved<T>(name: string, load: () => Promise<T>): Promise<T> {
  try {
    const data = await load();
    // Fără utilizator reținut (administrator sau sesiune încheiată între timp) nu rămâne nimic pe dispozitiv.
    if (readSaved('user')) save(name, data);
    return data;
  } catch (error) {
    const saved = isUnreachable(error) ? readSaved<T>(name) : null;
    if (!saved) throw error;
    return saved.data;
  }
}

/** Utilizatorul care poate intra fără internet. Administratorii nu: panoul are nevoie de server. */
export function rememberUser(user: User): void {
  if (readSaved<User>('user')?.data.id !== user.id) clearSaved();
  if (user.role !== 'admin') save('user', user);
}
