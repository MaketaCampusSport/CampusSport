import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { client, type EventCreate } from '@/api/client';
import { keys } from '@/api/keys';

export function useEvents(page: number) {
  return useQuery({ queryKey: keys.events(page), queryFn: () => client.admin.events({ page, page_size: 20 }), placeholderData: keepPreviousData });
}

/** Un eveniment schimbă blocările (de care ține și lista lui), panoul, rezervările și jurnalul. */
function useInvalidateAfterEvent() {
  const qc = useQueryClient();
  return () => Promise.all([keys.blocksAll, keys.dashboardAll, keys.adminBookingsAll, keys.auditAll].map((queryKey) => qc.invalidateQueries({ queryKey })));
}

export function useCreateEvent() {
  const invalidate = useInvalidateAfterEvent();
  return useMutation({ mutationFn: (input: EventCreate) => client.admin.createEvent(input), onSuccess: () => invalidate() });
}

export function useCancelEvent() {
  const invalidate = useInvalidateAfterEvent();
  return useMutation({ mutationFn: (id: string) => client.admin.deleteEvent(id), onSuccess: () => invalidate() });
}
