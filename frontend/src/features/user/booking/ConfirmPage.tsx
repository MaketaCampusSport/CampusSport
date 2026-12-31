import { useLayoutEffect, useState } from 'react';
import { Calendar, CalendarPlus, Check, ChevronLeft, Clock, Info, Users, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import QRCode from 'react-qr-code';
import type { Booking, SlotReference } from '@/api/generated';
import { ApiError } from '@/api/http';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Banner } from '@/components/ui/feedback';
import { cn } from '@/lib/cn';
import {
  bookingCode,
  checkInWindow,
  dayKey,
  fmtDayLong,
  fmtDayTitle,
  fmtDuration,
  fmtMonth,
  fmtTime,
  fmtTimeRange,
  langOf,
  placeLabel,
  sportGradient,
  sportImage,
  sportName,
} from '../lib';
import { downloadBookingCalendar, useCreateBooking, useJoinWaitlist, useQuota, useResource, useResourceDay, useSports, useTerms } from '../queries';
import { BottomSheet } from '../components/BottomSheet';
import { freeLanesAt, slotsFrom } from './lanes';
import { PushInvite } from './PushInvite';

/** Pasul 3 din 3: rezervarea e confirmată; QR-ul semnat vine de la server (FR-11). */
function SuccessScreen({ booking }: { booking: Booking }) {
  const { t, i18n } = useTranslation();
  const terms = useTerms();
  const lang = langOf(i18n.language);
  const navigate = useNavigate();
  const [calendar, setCalendar] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const code = bookingCode(booking);

  // Apare pe aceeași adresă ca pasul 2, deci pagina ar rămâne derulată.
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  async function addToCalendar() {
    setCalendar('busy');
    try {
      await downloadBookingCalendar(booking.id, code);
      setCalendar('done');
    } catch {
      setCalendar('error');
    }
  }

  return (
    <div className="flex flex-1 flex-col bg-surface">
      {/* Figma 1.4: bifa, „GATA!”, unde te așteptăm, codul QR, apoi teren · dată · oră. */}
      <main className="flex flex-1 flex-col items-center px-4 pb-5 pt-8 text-center">
        <div className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-sun text-onsun">
          <Check size={26} strokeWidth={3} aria-hidden />
        </div>
        <h1 className="heading mt-4 text-5xl uppercase leading-none tracking-wide text-ink">{t('user.confirm.success.headline')}</h1>
        <p className="mt-3 text-sm font-medium text-ink">
          {t('user.confirm.success.subtitlePrefix')} <span className="lowercase">{fmtDayLong(booking.start, lang)}</span>{' '}
          {t('user.confirm.success.subtitleAt')} {fmtTime(booking.start)} {t('user.confirm.success.subtitleOn')} {booking.resource_name}
        </p>

        <div className="mt-5 rounded-2xl bg-white p-2">
          {booking.qr_token && (
            <QRCode value={booking.qr_token} size={184} fgColor="#0E1726" bgColor="#FFFFFF" aria-label={t('user.qr.aria', { code })} />
          )}
        </div>
        <p className="mt-2 text-xs font-medium text-muted">
          {t('user.confirm.success.checkInNote')} <span className="font-bold text-ink">{checkInWindow(booking.start, terms)}</span>
        </p>
        <span className="mt-1 font-mono text-[11px] font-bold text-muted">{code}</span>

        <div className="mt-5 grid w-full grid-cols-[1.3fr_1fr_auto] gap-3 border-t border-dashed border-line pt-4 text-left">
          {[
            [t('user.confirm.success.courtCol'), booking.resource_name],
            [t('user.confirm.success.dateCol'), fmtDayTitle(booking.start, lang)],
            [t('user.confirm.success.timeCol'), fmtTimeRange(booking.start, booking.end)],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted">{label}</p>
              <p className="mt-0.5 truncate text-sm font-extrabold text-ink">{value}</p>
            </div>
          ))}
        </div>

        <PushInvite />
      </main>

      <footer className="space-y-2.5 border-t border-line bg-surface px-4 py-4">
        <Button
          variant="outline"
          size="lg"
          loading={calendar === 'busy'}
          onClick={() => void addToCalendar()}
          leftIcon={<CalendarPlus size={18} className="text-brand-text" aria-hidden />}
          className="w-full"
        >
          {calendar === 'done'
            ? t('user.confirm.success.addedToCalendar')
            : calendar === 'error'
              ? t('user.confirm.success.calendarFailed')
              : t('user.confirm.success.addToCalendar')}
        </Button>
        <Button variant="accent" size="lg" onClick={() => navigate('/user/bookings')} className="w-full">
          {t('user.confirm.success.done')}
        </Button>
      </footer>
    </div>
  );
}

/** Pasul 2 din 3: confirmarea rezervării (MAKETA-70). Slotul vine din URL: `/user/book/:resourceId?start&end&sport`. */
export default function ConfirmPage() {
  const { t, i18n } = useTranslation();
  const terms = useTerms();
  const lang = langOf(i18n.language);
  const navigate = useNavigate();
  const { resourceId } = useParams();
  const [params] = useSearchParams();
  const start = params.get('start');
  /** Sfârșitul primului slot; durata aleasă îl poate prelungi. */
  const slotEnd = params.get('end');
  const sportId = params.get('sport') ?? undefined;

  const resource = useResource(resourceId);
  const sports = useSports();
  const quota = useQuota(start ? dayKey(start) : undefined);
  const create = useCreateBooking();
  const waitlist = useJoinWaitlist();
  const [participants, setParticipants] = useState(1);
  /** Pozele care nu s-au încărcat: după poza sălii se încearcă cea a sportului. */
  const [failedImages, setFailedImages] = useState<string[]>([]);

  const day = useResourceDay(resourceId, start ? dayKey(start) : undefined);
  const lanes = (day.data ?? []).filter((r) => r.parent_id === resourceId);
  const isPool = lanes.length > 0;

  // Durata: de la un slot până la câte sunt libere la rând și permise de rolul tău (`max_slots`).
  const [wantedSlots, setWantedSlots] = useState(1);
  const candidates = isPool ? lanes : (day.data ?? []);
  const maxSlots = start ? Math.max(1, ...candidates.map((r) => slotsFrom(r, start))) : 1;
  const slots = Math.min(wantedSlots, maxSlots);

  // Bazin: culoarul se alege aici, dintre cele libere pe toată durata. Cu unul singur, e ales automat.
  const freeLanes = isPool && start ? freeLanesAt(lanes, start, slots) : [];
  const [chosenLane, setChosenLane] = useState<string | null>(null);
  const laneId = chosenLane && freeLanes.some((l) => l.resource_id === chosenLane)
    ? chosenLane
    : freeLanes.length === 1
      ? freeLanes[0].resource_id
      : null;
  const lane = useResource(laneId ?? undefined);

  if (!resourceId || !start || !slotEnd) return <Navigate to="/user/search" replace />;

  const slotMs = Date.parse(slotEnd) - Date.parse(start);
  const end = new Date(Date.parse(start) + slots * slotMs).toISOString();

  const sport = sports.data?.find((s) => s.id === sportId);
  const sportLabel = sportName(sport, lang);
  const maxCapacity = Math.max(1, (isPool ? lane.data?.capacity : resource.data?.capacity) ?? 1);
  const back = () => navigate(`/user/search?${new URLSearchParams({ ...(sportId ? { sport: sportId } : {}), date: dayKey(start) })}`);

  if (create.data) return <SuccessScreen booking={create.data} />;

  const error = create.error instanceof ApiError ? create.error : null;
  const taken = error?.code === 'SLOT_TAKEN' || error?.code === 'SLOT_BLOCKED';
  // La bazin: ocupat doar dacă nu mai e niciun culoar liber; lista de așteptare e pentru tot bazinul.
  const poolFull = isPool && day.isSuccess && freeLanes.length === 0;
  const slotTaken = isPool ? poolFull : taken;
  const laneTaken = isPool && taken && !poolFull;
  const offer = isPool
    ? { resource_id: resourceId, start, end: slotEnd }
    : ((error?.body?.waitlist_offer as SlotReference | undefined) ?? { resource_id: resourceId, start, end: slotEnd });
  const hero = [resource.data?.photo_url, sportImage(sport?.icon)].find((src) => src && !failedImages.includes(src));
  const limit = quota.data?.limit ?? null;
  const remaining = quota.data?.remaining ?? null;

  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-20 border-b border-line bg-surface px-4 py-3">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={back}
            aria-label={t('user.confirm.backToSlotsAria')}
            className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full text-ink transition-colors hover:bg-subtle"
          >
            <ChevronLeft size={22} strokeWidth={2.5} aria-hidden />
          </button>
          <div className="text-center">
            <span className="block text-[10px] font-bold uppercase tracking-widest text-brand-text">{t('user.confirm.stepConfirm')}</span>
            <h1 className="heading text-2xl uppercase leading-tight tracking-wide text-ink">{t('user.confirm.title')}</h1>
          </div>
          <div className="w-11" aria-hidden />
        </div>
        <p className="mt-0.5 text-center text-xs font-medium text-muted">{t('user.confirm.subtitle')}</p>
      </header>

      <main className="flex-1 space-y-4 px-4 py-4">
        {/* Figma 1.5: „Slot ocupat” urcă de jos; cota nu a fost consumată. */}
        <BottomSheet
          open={slotTaken}
          onOpenChange={(open) => {
            if (!open) back();
          }}
          icon={
            waitlist.isSuccess ? (
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-success-soft text-success-ink">
                <Check size={28} strokeWidth={3} aria-hidden />
              </span>
            ) : (
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-danger-soft text-danger">
                <X size={30} strokeWidth={2.5} aria-hidden />
              </span>
            )
          }
          title={waitlist.isSuccess ? t('user.confirm.errors.waitlistJoinedTitle') : t('user.confirm.sheet.title')}
          description={
            waitlist.isSuccess
              ? t('user.confirm.errors.waitlistJoinedBody')
              : t('user.confirm.sheet.body', { day: fmtDayLong(offer.start, lang).toLowerCase(), time: fmtTime(offer.start) })
          }
        >
          {waitlist.isError && (
            <p role="alert" className="text-xs font-semibold text-danger-ink">
              {waitlist.error instanceof ApiError ? waitlist.error.message : t('errors.generic')}
            </p>
          )}
          {!waitlist.isSuccess && (
            <Button
              variant="accent"
              size="lg"
              loading={waitlist.isPending}
              onClick={() => waitlist.mutate({ day: dayKey(offer.start), resource_id: offer.resource_id, start: offer.start, end: offer.end })}
              className="w-full"
            >
              {t('user.confirm.errors.joinWaitlist')}
            </Button>
          )}
          <Button variant="outline" size="lg" onClick={back} className="w-full">
            {waitlist.isSuccess ? t('user.confirm.sheet.backToSlots') : t('user.confirm.sheet.chooseOther')}
          </Button>
        </BottomSheet>
        {laneTaken && (
          <Banner role="alert" tone="warn" title={t('user.confirm.errors.laneTakenTitle')}>
            <p>{t('user.confirm.errors.laneTakenBody')}</p>
          </Banner>
        )}
        {error?.code === 'QUOTA_EXHAUSTED' && (
          <Banner role="alert" tone="danger" title={t('user.confirm.errors.quotaExhaustedTitle')}>
            <p>{t('user.confirm.errors.quotaExhaustedBody', { month: fmtMonth(start, lang) })}</p>
          </Banner>
        )}
        {create.isError && !taken && error?.code !== 'QUOTA_EXHAUSTED' && (
          <Banner role="alert" tone="danger" title={error?.message ?? t('errors.generic')} />
        )}

        <div className="relative h-36 overflow-hidden rounded-2xl bg-navy shadow-card">
          {resource.isPending ? null : hero ? (
            <img src={hero} alt="" onError={() => setFailedImages((prev) => [...prev, hero])} className="absolute inset-0 h-full w-full object-cover" />
          ) : (
            <div className={cn('absolute inset-0 bg-gradient-to-br', sportGradient(sport?.icon))} />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />
          <div className="absolute bottom-3.5 left-4 right-4 text-white">
            <h2 className="heading text-2xl uppercase leading-tight tracking-wide text-white">{resource.data?.name ?? '…'}</h2>
            <p className="mt-0.5 text-xs font-medium text-white/90">
              {[sportLabel, placeLabel(resource.data?.location)].filter(Boolean).join(' · ')}
            </p>
          </div>
        </div>

        <Card aria-label={t('user.confirm.detailsAria')} className="divide-y divide-line border border-line/60 p-4">
          <div className="flex items-center justify-between gap-3 pb-3">
            <div className="flex items-center gap-2.5 text-muted">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft">
                <Calendar size={17} className="text-brand-text" aria-hidden />
              </span>
              <span className="text-xs font-semibold">{t('user.confirm.dateLabel')}</span>
            </div>
            <span className="text-sm font-bold text-ink">{fmtDayTitle(start, lang)}</span>
          </div>
          <div className="flex items-center justify-between gap-3 py-3">
            <div className="flex items-center gap-2.5 text-muted">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft">
                <Clock size={17} className="text-brand-text" aria-hidden />
              </span>
              <span className="text-xs font-semibold">{t('user.confirm.timeLabel')}</span>
            </div>
            <span className="text-sm font-bold text-ink">{fmtTimeRange(start, end)}</span>
          </div>
          {maxSlots > 1 && (
            <div className="py-3">
              <span className="mb-2 block text-xs font-semibold text-muted">{t('user.confirm.durationLabel')}</span>
              <div className="grid grid-cols-3 gap-2" role="group" aria-label={t('user.confirm.durationAria')}>
                {Array.from({ length: maxSlots }, (_, i) => i + 1).map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={n === slots}
                    onClick={() => {
                      create.reset();
                      setWantedSlots(n);
                    }}
                    className={cn(
                      'min-h-[44px] rounded-xl px-2 text-sm font-bold transition-all',
                      n === slots ? 'border-2 border-ink bg-sun text-onsun shadow-card' : 'border border-line bg-surface text-ink hover:border-brand',
                    )}
                  >
                    {fmtDuration((n * slotMs) / 60_000)}
                  </button>
                ))}
              </div>
              {limit !== null && <p className="mt-2 text-[11px] font-medium text-muted">{t('user.confirm.durationHint')}</p>}
            </div>
          )}
          {isPool && (
            <div className="py-3">
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-muted">{t('user.confirm.laneLabel')}</span>
                {!laneId && freeLanes.length > 1 && (
                  <span className="text-[11px] font-semibold text-warn-ink">{t('user.confirm.laneHint')}</span>
                )}
              </div>
              <div className="grid grid-cols-4 gap-2" role="group" aria-label={t('user.confirm.laneAria')}>
                {lanes.map((l) => {
                  const free = freeLanes.some((f) => f.resource_id === l.resource_id);
                  const on = laneId === l.resource_id;
                  return (
                    <button
                      key={l.resource_id}
                      type="button"
                      disabled={!free}
                      aria-pressed={on}
                      onClick={() => {
                        create.reset();
                        setChosenLane(l.resource_id);
                      }}
                      className={cn(
                        'min-h-[44px] rounded-xl px-2 text-xs font-bold transition-all',
                        on
                          ? 'border-2 border-ink bg-sun text-onsun shadow-card'
                          : free
                            ? 'border border-line bg-surface text-ink hover:border-brand'
                            : 'cursor-not-allowed border border-transparent bg-subtle text-muted/60 line-through',
                      )}
                    >
                      {t('user.confirm.laneOption', { n: l.lane_number })}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {maxCapacity > 1 && (
            <div className="flex items-center justify-between gap-3 pt-3">
              <div className="flex items-center gap-2.5 text-muted">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft">
                <Users size={17} className="text-brand-text" aria-hidden />
              </span>
                <div>
                  <span className="block text-xs font-semibold">{t('user.confirm.participantsLabel')}</span>
                  <span className="block text-[11px] text-muted">{t('user.confirm.participantsHint', { max: maxCapacity })}</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label={t('user.confirm.decreaseParticipantsAria')}
                  onClick={() => setParticipants((p) => Math.max(1, p - 1))}
                  className="flex h-11 w-11 items-center justify-center rounded-xl bg-subtle font-bold text-ink transition-colors hover:bg-line/70"
                >
                  -
                </button>
                <span className="w-7 text-center text-sm font-extrabold text-ink" aria-live="polite">
                  {participants}
                </span>
                <button
                  type="button"
                  aria-label={t('user.confirm.increaseParticipantsAria')}
                  onClick={() => setParticipants((p) => Math.min(maxCapacity, p + 1))}
                  className="flex h-11 w-11 items-center justify-center rounded-xl bg-subtle font-bold text-ink transition-colors hover:bg-line/70"
                >
                  +
                </button>
              </div>
            </div>
          )}
        </Card>

        {limit !== null && remaining !== null && (
          <Card aria-label={t('user.confirm.policiesAria')} className="border border-line/60 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-ink">{t('user.confirm.quotaUsage', { month: fmtMonth(start, lang) })}</span>
              <span className="rounded-full bg-brand-soft px-2.5 py-1 text-[11px] font-extrabold text-brand-text">
                {t('user.confirm.quotaRemaining', { remaining: Math.max(0, remaining - 1), total: limit })}
              </span>
            </div>
            {/* Figma 1.3: intrările folosite (albastru), cea de acum (galben), cele rămase (gri). */}
            <div className="mt-3 grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.max(1, limit)}, minmax(0, 1fr))` }} aria-hidden>
              {Array.from({ length: limit }).map((_, i) => {
                const used = limit - remaining;
                return (
                  <span
                    key={i}
                    className={cn('h-2 rounded-full', i < used ? 'bg-brand' : i === used && remaining > 0 ? 'bg-sun' : 'bg-line')}
                  />
                );
              })}
            </div>
          </Card>
        )}

        <div className="flex gap-2.5 rounded-2xl bg-warn-soft px-4 py-3 text-warn-ink">
          <Info size={17} className="mt-0.5 shrink-0" aria-hidden />
          <div className="text-xs">
            <p className="font-bold">{t('user.confirm.freeCancelRule', { hours: terms.cancel_free_hours })}</p>
            <p className="mt-0.5 font-medium">{t('user.confirm.checkInRule', { window: checkInWindow(start, terms) })}</p>
          </div>
        </div>
      </main>

      <footer className="sticky bottom-[calc(var(--nav-h)-2px)] z-20 flex gap-2.5 border-t border-line bg-surface px-4 py-3.5">
        <Button variant="outline" size="lg" onClick={back} className="!px-5">
          {t('user.confirm.back')}
        </Button>
        <Button
          variant="accent"
          size="lg"
          loading={create.isPending}
          disabled={error?.code === 'QUOTA_EXHAUSTED' || slotTaken || laneTaken || (isPool && !laneId) || day.isPending}
          onClick={() =>
            create.mutate(
              {
                resource_id: isPool ? laneId! : resourceId,
                start,
                ...(slots > 1 ? { slots } : {}),
                ...(sportId ? { sport_id: sportId } : {}),
                ...(maxCapacity > 1 ? { participants_count: Math.min(participants, maxCapacity) } : {}),
              },
              {
                // Ora sau culoarul a fost luat între timp: reîncărcăm grila, ca să alegi din ce a rămas.
                onError: () => {
                  if (isPool) setChosenLane(null);
                  void day.refetch();
                },
              },
            )
          }
          className="flex-1 !px-4"
        >
          {create.isPending ? t('user.confirm.submitting') : t('user.confirm.submit')}
        </Button>
      </footer>
    </div>
  );
}
