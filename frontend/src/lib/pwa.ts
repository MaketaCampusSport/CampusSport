import { create } from 'zustand';
import { USE_MOCKS } from '@/api/config';

/** Evenimentul Chrome / Edge care permite un buton propriu de instalare (nu e în tipurile DOM). */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<unknown>;
}

interface PwaState {
  /** O versiune nouă e descărcată și așteaptă acordul utilizatorului. */
  waiting: ServiceWorker | null;
  installPrompt: InstallPromptEvent | null;
}

export const usePwa = create<PwaState>(() => ({ waiting: null, installPrompt: null }));

/** Aplicația e deschisă de pe ecranul principal, nu într-o filă de browser. */
export const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** iPhone și iPad nu au buton de instalare: utilizatorul o face din meniul Safari. iPad-ul se prezintă ca Mac. */
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Pașii de instalare potriviți dispozitivului; `insecure`: pe `http` simplu (ex. adresa IP) niciun browser nu permite. */
export function installSteps(): 'insecure' | 'ios' | 'android' | 'desktop' {
  if (window.isSecureContext === false) return 'insecure';
  if (isIos()) return 'ios';
  return /android/i.test(navigator.userAgent) ? 'android' : 'desktop';
}

export async function install(): Promise<void> {
  const event = usePwa.getState().installPrompt;
  // Evenimentul poate fi folosit o singură dată.
  usePwa.setState({ installPrompt: null });
  await event?.prompt();
}

/** Pornește versiunea nouă și reîncarcă pagina după ce a preluat controlul. */
export function applyUpdate(): void {
  const { waiting } = usePwa.getState();
  if (!waiting) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
  waiting.postMessage('SKIP_WAITING');
}

function watchUpdates(registration: ServiceWorkerRegistration): void {
  const ready = (worker: ServiceWorker | null) => {
    // Fără `controller` e prima instalare, nu o actualizare.
    if (worker?.state === 'installed' && navigator.serviceWorker.controller) usePwa.setState({ waiting: worker });
  };
  ready(registration.waiting);
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => ready(worker));
  });
  // O aplicație instalată poate sta deschisă zile întregi: caută o versiune nouă la fiecare revenire în ea.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void registration.update().catch(() => undefined);
  });
}

/** Doar în build-ul real: în dezvoltare ar păstra fișiere vechi, iar demo-ul are service worker-ul MSW. */
export function initPwa(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    usePwa.setState({ installPrompt: event as InstallPromptEvent });
  });
  window.addEventListener('appinstalled', () => usePwa.setState({ installPrompt: null }));

  if (!import.meta.env.PROD || USE_MOCKS || !('serviceWorker' in navigator)) return;
  void navigator.serviceWorker.register('/sw.js').then(watchUpdates, () => undefined);
}
