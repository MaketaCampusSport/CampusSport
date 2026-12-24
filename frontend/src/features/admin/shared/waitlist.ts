import { useQuery } from '@tanstack/react-query';
import { client, type AdminWaitlistEntry, type Resource } from '@/api/client';
import { keys } from '@/api/keys';

/** Înscrierile active dintr-o zi (sau toate cele viitoare), în ordinea în care serverul oferă locul (FR-31). */
export function useAdminWaitlist(date: string) {
  return useQuery({
    queryKey: keys.waitlist(date),
    queryFn: () => client.admin.waitlist(date || undefined),
    refetchInterval: 30_000,
  });
}

interface Interval {
  start: string;
  end: string;
}

const overlaps = (a: Interval, b: Interval) => Date.parse(a.start) < Date.parse(b.end) && Date.parse(a.end) > Date.parse(b.start);

/**
 * Cine ar primi un loc eliberat pe `resourceId` în `interval`: înscrierile pe acea oră (la un culoar, și cele pe
 * tot bazinul), plus abonările la ziua și sportul resursei. O ofertă în curs contează doar la locul oferit.
 */
export function waitingFor(
  entries: AdminWaitlistEntry[],
  resources: Resource[] | undefined,
  resourceId: string,
  interval: Interval,
  day: string,
): AdminWaitlistEntry[] {
  const resource = resources?.find((r) => r.id === resourceId);
  return entries.filter((e) => {
    if (e.status === 'offered' && e.offered_slot) return e.offered_slot.resource_id === resourceId && overlaps(e.offered_slot, interval);
    if (!e.resource_id) return e.day === day && !!e.sport_id && !!resource?.sport_ids?.includes(e.sport_id);
    if (e.resource_id !== resourceId && e.resource_id !== resource?.parent_id) return false;
    return !!e.start && !!e.end && overlaps({ start: e.start, end: e.end }, interval);
  });
}
