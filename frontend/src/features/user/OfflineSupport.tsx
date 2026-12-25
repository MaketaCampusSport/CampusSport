import { useQueryClient } from '@tanstack/react-query';
import { WifiOff } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { clearSaved, readSaved, useOffline } from '@/lib/offline';
import { useBookingSports } from './bookings/sports';
import { dayKey, fmtDayMonth, fmtTime, isUpcoming, langOf } from './lib';
import { bookingQuery, memberKeys, useMyBookings } from './queries';

const RETRY_MS = 15_000;

/**
 * Mod fără internet (UI-09). Cu internet, ține la zi copia rezervărilor viitoare și a codurilor QR (lista nu le
 * conține, deci se cere detaliul fiecăreia). Fără internet, arată de când sunt datele și reîncearcă singur.
 */
export function OfflineSupport() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const offline = useOffline((s) => s.offline);
  const { data } = useMyBookings('upcoming');
  // Numele sporturilor de pe carduri intră și ele în copia locală.
  useBookingSports();

  useEffect(() => {
    if (offline || !data) return;
    const ids = data.items.filter(isUpcoming).map((b) => b.id);
    clearSaved((name) => !name.startsWith('booking:') || ids.includes(name.slice('booking:'.length)));
    for (const id of ids) void qc.prefetchQuery({ ...bookingQuery(id), staleTime: 60_000 });
  }, [data, offline, qc]);

  useEffect(() => {
    if (!offline) return;
    const timer = setInterval(() => void qc.invalidateQueries({ queryKey: memberKeys.bookings('upcoming') }), RETRY_MS);
    return () => {
      clearInterval(timer);
      // A revenit conexiunea (sau s-a închis aplicația): restul datelor se cer din nou.
      void qc.invalidateQueries({ queryKey: ['member'] });
    };
  }, [offline, qc]);

  if (!offline) return null;
  const at = readSaved('bookings')?.at;
  const when = at && (dayKey(at) === dayKey() ? fmtTime(at) : `${fmtDayMonth(at, langOf(i18n.language))}, ${fmtTime(at)}`);
  return (
    <p role="status" className="flex items-center justify-center gap-2 bg-warn-soft px-4 py-2 text-center text-xs font-bold text-warn-ink">
      <WifiOff size={15} className="shrink-0" aria-hidden />
      {when ? t('pwa.offlineSince', { when }) : t('pwa.offline')}
    </p>
  );
}
