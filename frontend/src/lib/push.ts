import { isInstalled, isIos } from './pwa';

/**
 * Partea de browser a notificărilor push (FR-34). Înregistrarea pe server e în `features/user/push.ts`.
 *
 * - `on` / `off`: dispozitivul primește sau nu notificări;
 * - `blocked`: utilizatorul le-a refuzat, iar browserul nu mai lasă aplicația să întrebe;
 * - `install`: pe iPhone merg doar din aplicația pusă pe ecranul principal;
 * - `unsupported`: browser fără push, `http` simplu sau build fără service worker (dezvoltare, demo).
 */
export type PushState = 'on' | 'off' | 'blocked' | 'install' | 'unsupported';

/** Service worker-ul aplicației; în demo, la aceeași adresă e cel al MSW, care nu afișează notificări. */
async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return null;
  const found = await navigator.serviceWorker.getRegistration();
  const worker = found?.active ?? found?.waiting ?? found?.installing;
  return found && worker && new URL(worker.scriptURL).pathname === '/sw.js' ? found : null;
}

export async function pushState(): Promise<PushState> {
  if (isIos() && !isInstalled()) return 'install';
  const reg = await registration();
  if (!reg) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && (await reg.pushManager.getSubscription()) ? 'on' : 'off';
}

const toBase64Url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** Browserul nu a primit o adresă de la serviciul lui push; Brave îl are oprit implicit. */
export class PushRefusedError extends Error {
  readonly browser = 'brave' in navigator ? 'brave' : 'other';
}

/** Abonamentul dispozitivului, făcut cu cheia dată; unul vechi, cu altă cheie, se înlocuiește. */
export async function subscribe(publicKey: string): Promise<{ endpoint: string; keys: { p256dh: string; auth: string } }> {
  const reg = await registration();
  if (!reg) throw new Error('No service worker');
  let sub = await reg.pushManager.getSubscription();
  const usedKey = sub?.options?.applicationServerKey;
  if (sub && usedKey && toBase64Url(usedKey) !== publicKey) {
    await sub.unsubscribe();
    sub = null;
  }
  try {
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(publicKey) });
  } catch {
    throw new PushRefusedError();
  }
  const { endpoint, keys } = sub.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error('Incomplete subscription');
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

/** Oprește primirea pe dispozitiv, chiar dacă serverul nu poate fi anunțat: adresa abonamentului devine invalidă. */
export async function unsubscribe(): Promise<void> {
  try {
    await (await (await registration())?.pushManager.getSubscription())?.unsubscribe();
  } catch {
    /* fără abonament nu e nimic de oprit */
  }
}
