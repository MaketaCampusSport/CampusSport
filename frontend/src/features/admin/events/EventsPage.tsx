import { CalendarX2, Star } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Event as UniversityEvent } from '@/api/client';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { differenceInCalendarDays, fmt, fmtShortDay, fmtTime } from '@/lib/dates';
import { toast } from '@/stores/toastStore';
import { errorMessage } from '../shared/errors';
import { Pagination } from '../shared/Pagination';
import { resourceName, useResources } from '../shared/queries';
import { EventForm } from './EventForm';
import { useCancelEvent, useEvents } from './queries';

/** Evenimente universitare (FR-21): cele programate, în ordinea în care încep, și formularul pentru unul nou. */
export default function EventsPage() {
  const { t } = useTranslation();
  const resources = useResources();
  const cancel = useCancelEvent();
  const [page, setPage] = useState(1);
  const [cancelling, setCancelling] = useState<UniversityEvent | null>(null);
  const events = useEvents(page);
  const items = events.data?.items ?? [];

  const when = (e: UniversityEvent) => `${fmtShortDay(e.start)} · ${fmtTime(e.start)}–${fmtTime(e.end)}`;
  const names = (e: UniversityEvent) => e.resource_ids.map((id) => resourceName(resources.data, id)).join(', ');
  const starts = (e: UniversityEvent) => {
    if (new Date(e.start) <= new Date()) return <Badge tone="danger">{t('events.now')}</Badge>;
    const days = differenceInCalendarDays(new Date(e.start), new Date());
    return <Badge tone="brand">{days === 0 ? t('events.today') : t('events.inDays', { count: days })}</Badge>;
  };

  return (
    <>
      <PageHeader title={t('events.title')} subtitle={t('events.subtitle')} />
      <div className="grid grid-cols-[minmax(0,1fr)_400px] items-start gap-6">
        <section aria-labelledby="events-planned">
          <h2 id="events-planned" className="heading mb-3 text-lg">
            {t('events.planned')}
          </h2>
          {events.isError ? (
            <ErrorState message={events.error.message} onRetry={() => void events.refetch()} />
          ) : !events.data ? (
            <Skeleton className="h-72 rounded-3xl" />
          ) : items.length === 0 ? (
            <Card>
              <EmptyState icon={<Star className="h-6 w-6" aria-hidden />} title={t('events.empty.title')} description={t('events.empty.body')} />
            </Card>
          ) : (
            <Card className="overflow-hidden">
              <ul className="divide-y divide-line">
                {items.map((e) => (
                  <li key={e.id} className="flex items-center gap-4 px-6 py-4">
                    <div aria-hidden className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-brand-soft text-brand-text">
                      <span className="text-[11px] font-bold uppercase leading-tight">{fmt(e.start, 'MMM').replace('.', '')}</span>
                      <span className="text-xl font-extrabold leading-tight">{fmt(e.start, 'd')}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-bold text-ink">{e.reason}</p>
                      <p className="text-sm text-muted">{names(e)}</p>
                      <p className="text-sm text-muted">{when(e)}</p>
                    </div>
                    {starts(e)}
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={t('events.cancelNamed', { name: e.reason })}
                      onClick={() => {
                        cancel.reset();
                        setCancelling(e);
                      }}
                    >
                      {t('events.cancel')}
                    </Button>
                  </li>
                ))}
              </ul>
              {events.data.total > events.data.page_size && <Pagination meta={events.data} onPage={setPage} />}
            </Card>
          )}
        </section>
        <EventForm resources={resources.data ?? []} />
      </div>

      <Modal
        open={!!cancelling}
        onOpenChange={(o) => !o && setCancelling(null)}
        size="sm"
        tone="danger"
        icon={<CalendarX2 className="h-7 w-7" aria-hidden />}
        title={t('events.cancelConfirm.title')}
        description={cancelling ? `${cancelling.reason} · ${names(cancelling)} · ${when(cancelling)}` : undefined}
        footer={
          <>
            <Button variant="outline" size="lg" className="flex-1" onClick={() => setCancelling(null)}>
              {t('common.cancelAction')}
            </Button>
            <Button
              variant="danger"
              size="lg"
              className="flex-1"
              loading={cancel.isPending}
              onClick={() =>
                cancelling &&
                cancel.mutate(cancelling.id, {
                  onSuccess: () => {
                    toast.success(t('events.toast.removed', { name: cancelling.reason }));
                    setCancelling(null);
                    // Era ultimul de pe pagina lui.
                    if (items.length === 1 && page > 1) setPage(page - 1);
                  },
                })
              }
            >
              {t('events.cancel')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">{t('events.cancelConfirm.body')}</p>
        {cancel.isError && (
          <p role="alert" className="mt-3 text-sm font-semibold text-danger-ink">
            {errorMessage(cancel.error, t)}
          </p>
        )}
      </Modal>
    </>
  );
}
