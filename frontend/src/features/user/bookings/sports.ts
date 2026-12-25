import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { client } from '@/api/client';
import type { Booking } from '@/api/generated';
import { langOf, sportName } from '../lib';
import { withSaved } from '@/lib/offline';
import { useSports } from '../queries';

/**
 * Sportul afișat pe cardul rezervării (Figma: „BASCHET”). Rezervarea nu are sport,
 * așa că îl luăm din resursă; o sală cu mai multe sporturi le arată pe toate („Baschet / Volei”).
 */
export function useBookingSports(): (b: Pick<Booking, 'resource_id'>) => string {
  const { i18n } = useTranslation();
  const lang = langOf(i18n.language);
  const sports = useSports();
  const resources = useQuery({
    queryKey: ['member', 'resources', 'all'],
    queryFn: ({ signal }) => withSaved('resources', () => client.catalog.resources({}, signal)),
    staleTime: 5 * 60_000,
  });
  return (b) => {
    const ids = resources.data?.find((r) => r.id === b.resource_id)?.sport_ids ?? [];
    return ids
      .map((id) => sports.data?.find((s) => s.id === id))
      .filter((s) => !!s)
      .map((s) => sportName(s, lang))
      .join(' / ');
  };
}
