import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { client } from '@/api/client';
import { useSession } from '@/auth/sessionStore';
import { useOffline } from '@/lib/offline';
import { PushRefusedError, pushState, subscribe, unsubscribe, type PushState } from '@/lib/push';
import { memberKeys } from './queries';

/** Cine a activat notificările pe acest dispozitiv și sub ce id le are serverul. Rămâne și după deconectare. */
const DEVICE = 'cs-push';
/** Întrebarea de după rezervare a primit deja un răspuns. */
const ASKED = 'cs-push-asked';

interface Device {
  user: string;
  id: string;
}

function readDevice(): Device | null {
  try {
    return JSON.parse(localStorage.getItem(DEVICE) ?? 'null') as Device | null;
  } catch {
    return null;
  }
}

function store(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* navigare privată: notificările merg, dar nu se reactivează singure după autentificare */
  }
}

/** Abonează browserul și înregistrează dispozitivul pe server, pentru utilizatorul curent. */
async function register(userId: string, publicKey: string): Promise<void> {
  const { id } = await client.me.registerPush(await subscribe(publicKey));
  store(DEVICE, JSON.stringify({ user: userId, id }));
}

/** La deconectare: serverul uită dispozitivul. Alegerea rămâne, pentru următoarea autentificare a aceluiași utilizator. */
export async function forgetPushDevice(): Promise<void> {
  const device = readDevice();
  if (device) await client.me.deletePush(device.id).catch(() => undefined);
  await unsubscribe();
}

/** Mesajul potrivit: din ce browser se schimbă ceva sau, dacă a greșit serverul, să încerce din nou. */
export const pushErrorKey = (error: unknown) =>
  error instanceof PushRefusedError ? `user.push.refused.${error.browser}` : 'user.push.failed';

/** `unconfigured`: serverul nu are chei, deci nu poate trimite. */
export type DevicePush = PushState | 'unconfigured';

/** Starea notificărilor pe acest dispozitiv și comutatorul lor. */
export function usePush() {
  const qc = useQueryClient();
  const user = useSession((s) => s.user);
  const offline = useOffline((s) => s.offline);
  // Permisiunea se poate schimba din setările browserului, cât pagina e în fundal.
  const device = useQuery({ queryKey: memberKeys.pushState, queryFn: pushState, refetchOnWindowFocus: 'always' });
  // Cerută din timp: Safari acceptă întrebarea doar imediat după apăsare, nu după o cerere la server.
  const key = useQuery({ queryKey: memberKeys.pushKey, queryFn: () => client.me.pushKey(), staleTime: Infinity });
  const publicKey = key.data?.public_key;

  const toggle = useMutation({
    mutationFn: async (on: boolean) => {
      if (!on) {
        await forgetPushDevice();
        store(DEVICE, null);
        return;
      }
      if (!user || !publicKey || (await Notification.requestPermission()) !== 'granted') return;
      try {
        await register(user.id, publicKey);
      } catch (error) {
        // Serverul nu știe de dispozitiv, deci nici browserul nu trebuie să pară abonat.
        await unsubscribe();
        throw error;
      }
      // „Push” e și o preferință a contului; fără ea serverul ar trimite doar mesajele urgente.
      const prefs = await client.me.notificationPreferences();
      if (!prefs.push) qc.setQueryData(memberKeys.preferences, await client.me.updateNotificationPreferences({ ...prefs, push: true }));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: memberKeys.pushState }),
  });

  const state: DevicePush | undefined =
    device.data && key.data ? (publicKey || device.data === 'unsupported' ? device.data : 'unconfigured') : undefined;
  return { state, toggle, disabled: offline || toggle.isPending || (state !== 'on' && state !== 'off') };
}

/**
 * La deschiderea aplicației, cine a activat notificările aici rămâne înregistrat și după o nouă autentificare,
 * o cheie schimbată pe server sau un abonament reînnoit de browser.
 */
export function usePushSync(): void {
  const qc = useQueryClient();
  const userId = useSession((s) => s.user?.id);
  const offline = useOffline((s) => s.offline);
  useEffect(() => {
    if (!userId || offline || readDevice()?.user !== userId || !('Notification' in window) || Notification.permission !== 'granted') return;
    void (async () => {
      const { public_key } = await client.me.pushKey();
      if (public_key) await register(userId, public_key);
      await qc.invalidateQueries({ queryKey: memberKeys.pushState });
    })().catch(() => undefined); // se reia la următoarea deschidere
  }, [userId, offline, qc]);
}

export const wasAskedForPush = () => {
  try {
    return localStorage.getItem(ASKED) !== null;
  } catch {
    return true;
  }
};
export const markAskedForPush = () => store(ASKED, '1');
