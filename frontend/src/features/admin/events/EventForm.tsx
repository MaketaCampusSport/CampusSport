import { AlertTriangle, CalendarPlus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BookingConflict, ConflictsError, EventCreate, Resource } from '@/api/client';
import { ApiError } from '@/api/http';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip, toggleInList } from '@/components/ui/Chip';
import { Banner } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/fields';
import { addDays, fmtDayTime, fmtTime, fromLocalInput, timeToMinutes, toDateKey } from '@/lib/dates';
import { toast } from '@/stores/toastStore';
import { errorMessage } from '../shared/errors';
import { resourceName } from '../shared/queries';
import { useCreateEvent } from './queries';

const emptyForm = () => ({ name: '', resourceIds: [] as string[], date: toDateKey(addDays(new Date(), 7)), from: '18:00', to: '21:00' });

/**
 * Eveniment nou (FR-21, FR-22). Dacă există rezervări suprapuse, serverul răspunde 409 cu lista lor și nu
 * anulează nimic; abia retrimiterea cu `confirm_conflicts: true` le anulează.
 */
export function EventForm({ resources }: { resources: Resource[] }) {
  const { t } = useTranslation();
  const create = useCreateEvent();
  const [form, setForm] = useState(emptyForm);
  const [submitted, setSubmitted] = useState(false);
  const [conflicts, setConflicts] = useState<BookingConflict[] | null>(null);

  // Culoarele unui bazin intră automat odată cu bazinul.
  const options = resources.filter((r) => r.active && !r.parent_id);

  function set<K extends keyof ReturnType<typeof emptyForm>>(key: K, value: ReturnType<typeof emptyForm>[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    // Lista era pentru intervalul dinainte: se cere din nou înainte de orice anulare.
    setConflicts(null);
    create.reset();
  }

  const complete = !!form.date && !!form.from && !!form.to;
  const errors = {
    name: !form.name.trim() ? t('events.errors.name') : undefined,
    resources: !form.resourceIds.length ? t('events.errors.resources') : undefined,
    date: !form.date ? t('events.errors.date') : complete && fromLocalInput(`${form.date}T${form.from}`) <= new Date() ? t('events.errors.past') : undefined,
    time: !form.from || !form.to || timeToMinutes(form.to) <= timeToMinutes(form.from) ? t('events.errors.time') : undefined,
  };
  const invalid = Object.values(errors).some(Boolean);

  function submit(confirm: boolean) {
    setSubmitted(true);
    if (invalid || create.isPending) return;
    const input: EventCreate = {
      resource_ids: form.resourceIds,
      reason: form.name.trim(),
      start: fromLocalInput(`${form.date}T${form.from}`).toISOString(),
      end: fromLocalInput(`${form.date}T${form.to}`).toISOString(),
      ...(confirm ? { confirm_conflicts: true } : {}),
    };
    create.mutate(input, {
      onSuccess: (res) => {
        toast.success(t('events.toast.created', { name: res.event.reason }), res.cancelled_bookings_count ? t('events.toast.cancelled', { count: res.cancelled_bookings_count }) : undefined);
        setForm(emptyForm());
        setConflicts(null);
        setSubmitted(false);
      },
      onError: (e) => {
        if (e instanceof ApiError && e.code === 'CONFLICTS_NEED_CONFIRMATION') setConflicts((e.body as ConflictsError | undefined)?.conflicts ?? []);
      },
    });
  }

  /** Pe ce resursă e deja ceva: o oră EF, alt eveniment sau o blocare. */
  function failure(): string | null {
    const e = create.error;
    if (!e || (e instanceof ApiError && e.code === 'CONFLICTS_NEED_CONFIRMATION')) return null;
    if (e instanceof ApiError && e.code === 'BLOCK_CONFLICT') {
      const d = (e.body as { details?: { resource_id?: string; kind?: string } } | undefined)?.details;
      if (d?.resource_id && d.kind) return t('events.errors.blocked', { resource: resourceName(resources, d.resource_id), kind: t(`blocks.kinds.${d.kind}`) });
    }
    return errorMessage(e, t);
  }
  const failed = failure();

  return (
    <Card className="p-6">
      <form
        noValidate
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          submit(false);
        }}
      >
        <h2 className="heading text-lg">{t('events.new')}</h2>
        <Field label={t('events.fields.name')} error={submitted ? errors.name : undefined}>
          {(c) => <Input {...c} value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={120} />}
        </Field>
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-ink">{t('events.fields.resources')}</legend>
          <div className="flex flex-wrap gap-2">
            {options.map((r) => (
              <Chip key={r.id} pressed={form.resourceIds.includes(r.id)} onPressedChange={(on) => set('resourceIds', toggleInList(form.resourceIds, r.id, on))}>
                {r.name}
              </Chip>
            ))}
          </div>
          {submitted && errors.resources && (
            <p role="alert" className="mt-2 text-xs font-semibold text-danger-ink">
              {errors.resources}
            </p>
          )}
        </fieldset>
        <Field label={t('events.fields.date')} error={submitted ? errors.date : undefined}>
          {(c) => <Input {...c} type="date" min={toDateKey(new Date())} value={form.date} onChange={(e) => set('date', e.target.value)} />}
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('events.fields.from')}>{(c) => <Input {...c} type="time" value={form.from} onChange={(e) => set('from', e.target.value)} />}</Field>
          <Field label={t('events.fields.to')} error={submitted ? errors.time : undefined}>
            {(c) => <Input {...c} type="time" value={form.to} onChange={(e) => set('to', e.target.value)} />}
          </Field>
        </div>

        {conflicts && (
          <div className="space-y-3" aria-live="polite">
            <Banner tone="warn" role="alert" title={t('events.conflicts', { count: conflicts.length })}>
              {t('events.conflictsBody')}
            </Banner>
            <ul className="max-h-64 divide-y divide-line overflow-y-auto rounded-2xl bg-subtle px-4">
              {conflicts.map((c) => (
                <li key={c.booking_id} className="py-2 text-sm">
                  <p className="font-semibold text-ink">{c.holder_name ?? '—'}</p>
                  <p className="text-muted">
                    {resourceName(resources, c.resource_id)} · {fmtDayTime(c.start)}–{fmtTime(c.end)}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}

        {failed && (
          <p role="alert" className="text-sm font-semibold text-danger-ink">
            {failed}
          </p>
        )}

        {conflicts ? (
          <div className="flex flex-col gap-2">
            <Button variant="danger" size="lg" loading={create.isPending} leftIcon={<AlertTriangle className="h-5 w-5" aria-hidden />} onClick={() => submit(true)}>
              {t('events.confirmConflicts', { count: conflicts.length })}
            </Button>
            <Button variant="outline" size="lg" disabled={create.isPending} onClick={() => setConflicts(null)}>
              {t('common.cancelAction')}
            </Button>
          </div>
        ) : (
          <Button type="submit" variant="accent" size="lg" className="w-full" loading={create.isPending} leftIcon={<CalendarPlus className="h-5 w-5" aria-hidden />}>
            {t('events.create')}
          </Button>
        )}
      </form>
    </Card>
  );
}
