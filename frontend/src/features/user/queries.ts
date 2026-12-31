import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { client } from '@/api/client';
import { USE_MOCKS } from '@/api/config';
import type { BookingCreate, NotificationPreferences, WaitlistJoin } from '@/api/generated';
import { useSession } from '@/auth/sessionStore';
import { withSaved } from '@/lib/offline';
import { dayKey, DEFAULT_TERMS } from './lib';

/** Chei TanStack Query ale aplicației utilizatorilor (separate de cele ale panoului de admin). */
export const memberKeys = {
  sports: ['member', 'sports'] as const,
  resource: (id: string) => ['member', 'resource', id] as const,
  availability: (sport: string, date: string) => ['member', 'availability', sport, date] as const,
  availabilityAll: ['member', 'availability'] as const,
  /** Culoarele unui bazin într-o zi (sub `availabilityAll`, ca să se reîmprospăteze după o rezervare). */
  poolLanes: (poolId: string, date: string) => ['member', 'availability', 'pool', poolId, date] as const,
  quota: ['member', 'quota'] as const,
  /** Notificările pe acest dispozitiv și cheia serverului (`push.ts`). */
  pushState: ['member', 'push', 'state'] as const,
  pushKey: ['member', 'push', 'key'] as const,
  bookings: (scope: 'upcoming' | 'history') => ['member', 'bookings', scope] as const,
  bookingsAll: ['member', 'bookings'] as const,
  waitlist: ['member', 'waitlist'] as const,
  preferences: ['member', 'preferences'] as const,
};

export function useSports() {
  return useQuery({
    queryKey: memberKeys.sports,
    queryFn: ({ signal }) => withSaved('sports', () => client.catalog.sports(signal)),
    staleTime: 5 * 60_000,
  });
}

export function useResource(id: string | undefined) {
  return useQuery({
    queryKey: memberKeys.resource(id ?? ''),
    queryFn: ({ signal }) => client.catalog.resource(id!, signal),
    enabled: !!id,
    staleTime: 5 * 60_000,
  });
}

/** Resursele compatibile cu un sport (poză, tip, locație pentru cardurile din căutare). */
export function useSportResources(sportId: string) {
  return useQuery({
    queryKey: [...memberKeys.sports, 'resources', sportId] as const,
    queryFn: ({ signal }) => client.catalog.resources({ sport: sportId }, signal),
    enabled: Boolean(sportId),
    staleTime: 5 * 60_000,
  });
}

/**
 * Cota lunară (studenți și externi; `limit` e `null` la ceilalți) și limita de rezervări active (FR-26, FR-29).
 * O rezervare folosește cota lunii în care are loc, deci ecranele de rezervare trimit ziua ei; implicit luna curentă.
 */
export function useQuota(day = dayKey()) {
  const signedIn = useSession((s) => !!s.user);
  const month = day.slice(0, 7);
  const load = () => client.me.quota(day);
  return useQuery({
    queryKey: [...memberKeys.quota, month],
    // Fără internet se arată doar luna curentă.
    queryFn: () => (month === dayKey().slice(0, 7) ? withSaved('quota', load) : load()),
    enabled: signedIn,
  });
}

/** Termenele din Reguli care se aplică utilizatorului (anulare, check-in, oferte, fereastra de rezervare). */
export function useTerms() {
  return useQuota().data?.terms ?? DEFAULT_TERMS;
}

export function useMyBookings(scope: 'upcoming' | 'history') {
  return useQuery({
    queryKey: memberKeys.bookings(scope),
    queryFn: async () => {
      const load = () => client.me.bookings({ scope, page: 1, page_size: 50 });
      if (scope === 'history') return load();
      // Copia locală poate fi de ieri: rezervările încheiate între timp nu mai sunt „viitoare”.
      const page = await withSaved('bookings', load);
      return { ...page, items: page.items.filter((b) => new Date(b.end) > new Date()) };
    },
  });
}

/** Detaliul unei rezervări, cu codul QR; rămâne disponibil și fără internet. */
export const bookingQuery = (id: string) =>
  queryOptions({ queryKey: ['member', 'booking', id], queryFn: () => withSaved(`booking:${id}`, () => client.bookings.get(id)) });

export function useMyWaitlist() {
  return useQuery({ queryKey: memberKeys.waitlist, queryFn: () => client.me.waitlist() });
}

/** Grila de disponibilitate; se reîmprospătează la evenimentele SSE `slot-changed` (FR-10) și periodic. */
export function useAvailability(sportId: string, date: string) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: memberKeys.availability(sportId, date),
    queryFn: ({ signal }) => client.availability.get({ sport: sportId, date }, signal),
    enabled: Boolean(sportId && date),
    refetchInterval: 30_000,
  });

  // Un EventSource per resursă (contractul cere `resource`); limităm la 3 ca să nu epuizăm conexiunile HTTP/1.1.
  const watched = (query.data?.resources ?? []).slice(0, 3).map((r) => r.resource_id).join(',');
  useEffect(() => {
    if (USE_MOCKS || typeof EventSource === 'undefined' || !watched || !date) return;
    const sources = watched.split(',').map((id) => {
      const es = new EventSource(client.availability.streamUrl(id, date));
      es.addEventListener('slot-changed', () => {
        void qc.invalidateQueries({ queryKey: memberKeys.availability(sportId, date) });
      });
      return es;
    });
    return () => sources.forEach((es) => es.close());
  }, [watched, date, sportId, qc]);

  return query;
}

function useInvalidateBookings() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: memberKeys.bookingsAll });
    void qc.invalidateQueries({ queryKey: memberKeys.availabilityAll });
    void qc.invalidateQueries({ queryKey: memberKeys.quota });
    void qc.invalidateQueries({ queryKey: memberKeys.waitlist });
  };
}

/**
 * Grila resursei într-o zi. Pentru un bazin, serverul întoarce grilele culoarelor lui
 * (`parent_id` = bazinul); pentru o resursă obișnuită, doar grila ei.
 */
export function useResourceDay(resourceId: string | undefined, date: string | undefined) {
  return useQuery({
    queryKey: memberKeys.poolLanes(resourceId ?? '', date ?? ''),
    queryFn: ({ signal }) => client.availability.get({ resource: resourceId!, date: date! }, signal),
    enabled: Boolean(resourceId && date),
    select: (data) => data.resources ?? [],
  });
}

export function useCreateBooking() {
  const done = useInvalidateBookings();
  return useMutation({ mutationFn: (input: BookingCreate) => client.bookings.create(input), onSuccess: done });
}

export function useCancelBooking() {
  const done = useInvalidateBookings();
  return useMutation({ mutationFn: (id: string) => client.bookings.cancel(id), onSuccess: done });
}

export function useJoinWaitlist() {
  const done = useInvalidateBookings();
  return useMutation({ mutationFn: (input: WaitlistJoin) => client.waitlist.join(input), onSuccess: done });
}

export function useLeaveWaitlist() {
  const done = useInvalidateBookings();
  return useMutation({ mutationFn: (id: string) => client.waitlist.leave(id), onSuccess: done });
}

export function useAcceptOffer() {
  const done = useInvalidateBookings();
  return useMutation({ mutationFn: (id: string) => client.waitlist.accept(id), onSuccess: done });
}

export function useNotificationPreferences() {
  return useQuery({ queryKey: memberKeys.preferences, queryFn: () => client.me.notificationPreferences() });
}

export function useUpdateNotificationPreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (prefs: NotificationPreferences) => client.me.updateNotificationPreferences(prefs),
    onSuccess: (prefs) => qc.setQueryData(memberKeys.preferences, prefs),
  });
}

/** Descarcă `.ics`-ul unei rezervări (GET /bookings/{id}/calendar.ics). */
export async function downloadBookingCalendar(id: string, code: string): Promise<void> {
  const blob = await client.bookings.calendar(id);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `CampusSport-${code.replace('#', '')}.ics`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
