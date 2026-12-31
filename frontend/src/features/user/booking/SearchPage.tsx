import { useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, Star } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { Slot } from '@/api/generated';
import { ApiError } from '@/api/http';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Banner, ErrorState, Skeleton } from '@/components/ui/feedback';
import { cn } from '@/lib/cn';
import { useCenterSelected } from '@/lib/useCenterSelected';
import { bookableDays, capitalFirst, dayKey, fmtDayLong, fmtDayTitle, fmtDayMonth, fmtDayNumber, fmtTime, fmtTimeRange, fmtWeekdayShort, langOf, opensAt, placeLabel, sportImage, sportName } from '../lib';
import { useSession } from '@/auth/sessionStore';
import { useAvailability, useJoinWaitlist, useQuota, useSportResources, useSports, useTerms } from '../queries';
import { eventsOf, groupLanes, type PoolSlot } from './lanes';

/**
 * Cum se afișează un slot (FR-09). `waitlist` = ocupat, dar te poți înscrie pe lista de așteptare (FR-27);
 * `overlap` = liber, dar ai altă rezervare la aceeași oră; `occupied` = luat de altcineva sau blocat; `unavailable` = liber, dar tu nu îl poți rezerva acum
 * (limita de rezervări active, cota, fereastra de rezervare sau ora a trecut).
 */
export type SlotView = 'free' | 'waitlist' | 'mine' | 'pe_class' | 'event' | 'occupied' | 'overlap' | 'unavailable';

export function slotView(s: Slot): SlotView {
  if (s.status === 'mine') return 'mine';
  if (s.status === 'free') return s.bookable ? 'free' : s.own_overlap ? 'overlap' : 'unavailable';
  if (s.status === 'blocked') return s.block_kind === 'pe_class' || s.block_kind === 'event' ? s.block_kind : 'occupied';
  return s.waitlist_available ? 'waitlist' : 'occupied';
}

/** Orele trecute nu se mai arată; rămâne doar rezervarea ta aflată în desfășurare. */
export function upcomingSlots<T extends Slot>(slots: T[], now = Date.now()): T[] {
  return slots.filter((s) => Date.parse(s.start) > now || (s.status === 'mine' && Date.parse(s.end) > now));
}

const COLLAPSED = 6;

/** Pasul 1 din 3: terenul și ora (UI Design p. 17). Sportul și ziua stau în URL (`?sport=&date=`). */
export default function SearchPage() {
  const { t, i18n } = useTranslation();
  const lang = langOf(i18n.language);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const sports = useSports();
  const sportId = params.get('sport') ?? sports.data?.[0]?.id ?? '';
  const terms = useTerms();
  const days = useMemo(() => bookableDays(terms), [terms]);
  const date = params.get('date') ?? dayKey();

  const [selected, setSelected] = useState<{ resourceId: string; slot: PoolSlot } | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const availability = useAvailability(sportId, date);
  const waitlist = useJoinWaitlist();
  const sportRow = useCenterSelected<HTMLDivElement>(sportId, sports.isSuccess);
  const dayRow = useCenterSelected<HTMLDivElement>(date, days.some((d) => d.key === date));
  const catalog = useSportResources(sportId);
  const role = useSession((s) => s.user?.role);
  const quota = useQuota(date);
  const [thumbFailed, setThumbFailed] = useState<Record<string, boolean>>({});

  // Culoarele unui bazin apar ca un singur card „Bazin”; culoarul se alege la confirmare.
  const resources = useMemo(
    () => groupLanes(availability.data?.resources ?? []).map((r) => ({ ...r, closed: r.slots.length === 0, events: eventsOf(r.slots), slots: upcomingSlots(r.slots) })),
    [availability.data],
  );
  /** Doar bazine (ex. Înot): se alege ora aici, culoarul la confirmare. */
  const onlyPools = resources.length > 0 && resources.every((r) => r.lanes);

  const sport = sports.data?.find((s) => s.id === sportId);
  const title = sportName(sport, lang) || t('user.nav.search');

  // Orele libere există, dar niciuna nu poate fi rezervată de tine: spunem de ce (FR-28, FR-29).
  const allSlots = resources.flatMap((r) => r.slots);
  const blockedForMe = allSlots.some((s) => slotView(s) === 'unavailable' && s.start > new Date().toISOString()) && !allSlots.some((s) => slotView(s) === 'free');
  // Limitele vin de la server; profesorii au doar limita de rezervări active (`remaining` e `null`).
  const q = quota.data;
  const whyBlocked = !blockedForMe || quota.isPending
    ? null
    : q && q.remaining === 0
      ? t(role === 'external' ? 'user.availability.blocked.quotaExternal' : 'user.availability.blocked.quota')
      : q && q.max_active_bookings !== null && q.active_bookings >= q.max_active_bookings
        ? t('user.availability.blocked.activeLimit', { count: q.active_bookings })
        : t('user.availability.blocked.window');

  function update(next: { sport?: string; date?: string }) {
    const p = new URLSearchParams(params);
    if (next.sport) p.set('sport', next.sport);
    if (next.date) p.set('date', next.date);
    setParams(p, { replace: true });
    setSelected(null);
    waitlist.reset();
  }

  const view = selected ? slotView(selected.slot) : null;
  const resourceName = resources.find((r) => r.resource_id === selected?.resourceId)?.resource_name ?? '';

  function proceed() {
    if (!selected) return;
    const { resourceId, slot } = selected;
    if (view === 'free') {
      const q = new URLSearchParams({ start: slot.start, end: slot.end, sport: sportId });
      navigate(`/user/book/${encodeURIComponent(resourceId)}?${q}`);
    } else if (view === 'waitlist') {
      waitlist.mutate({ day: date, resource_id: resourceId, start: slot.start, end: slot.end });
    }
  }

  /** De ce nu poți rezerva încă o oră liberă: se deschide mai târziu, azi sau în altă zi. */
  const unavailableLabel = (slot: Slot) => {
    const at = opensAt(slot.start, terms);
    if (!at) return t('user.availability.slot.unavailable');
    return dayKey(at) === dayKey() ? t('user.availability.slot.opensAt', { time: fmtTime(at) }) : t('user.availability.slot.opensOn', { day: fmtDayMonth(at, lang) });
  };

  const slotStyle = (v: SlotView, isSelected: boolean) => {
    if (isSelected) return { box: 'border-2 border-ink bg-sun text-onsun shadow-card', label: t('user.availability.slot.selected'), tone: 'font-bold text-onsun' };
    switch (v) {
      case 'free':
        return { box: 'border border-line bg-surface text-ink hover:border-brand', label: t('user.availability.slot.free'), tone: 'font-medium text-muted' };
      case 'waitlist':
        return { box: 'border border-danger-strong bg-danger-strong text-white hover:brightness-110', label: t('user.availability.slot.occupiedWaitlist'), tone: 'font-semibold text-white' };
      case 'occupied':
        return { box: 'border border-danger/40 bg-danger/80 text-white', label: t('user.availability.slot.occupied'), tone: 'font-medium text-white/85' };
      case 'mine':
        return { box: 'border border-brand bg-brand text-white', label: t('user.availability.slot.myBooking'), tone: 'font-semibold text-white/90' };
      case 'pe_class':
        return { box: 'border border-warn-ink/20 bg-warn-soft text-warn-ink', label: t('user.availability.slot.peClass'), tone: 'font-semibold text-warn-ink' };
      case 'event':
        return { box: 'border border-warn-ink/20 bg-warn-soft text-warn-ink', label: t('user.availability.slot.event'), tone: 'font-semibold text-warn-ink' };
      case 'overlap':
        return { box: 'border border-dashed border-brand/50 bg-subtle text-muted', label: t('user.availability.slot.overlap'), tone: 'font-semibold text-muted' };
      default:
        return { box: 'border border-transparent bg-subtle text-muted/70', label: t('user.availability.slot.unavailable'), tone: 'font-medium text-muted/70' };
    }
  };

  const waitlistError =
    waitlist.error instanceof ApiError && waitlist.error.code === 'ALREADY_ON_WAITLIST'
      ? t('user.availability.alreadyOnWaitlist')
      : waitlist.error instanceof ApiError
        ? waitlist.error.message
        : waitlist.error
          ? t('errors.generic')
          : null;

  return (
    <div className="flex flex-1 flex-col">
      <div className="bg-navy px-4 pb-5 pt-4 text-white">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-widest text-sun">{t('user.availability.stepTitle')}</span>
          <Link
            to="/user"
            aria-label={t('user.availability.backAria')}
            className="-mr-1 flex min-h-[44px] items-center gap-1.5 rounded-full px-1 text-sm font-bold text-white hover:text-sun"
          >
            <ArrowLeft size={18} strokeWidth={2.5} aria-hidden />
            CampusSport
          </Link>
        </div>
        <h1 className="heading mt-1 text-[34px] uppercase leading-none tracking-wide text-white">{title}</h1>
      </div>

      <header className="sticky top-0 z-20 border-b border-line bg-surface px-4 pb-3 pt-3">

        {(sports.data?.length ?? 0) > 1 && (
          <div ref={sportRow} className="scrollbar-touch-none -mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label={t('user.availability.sportAria')}>
            {sports.data!.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={s.id === sportId}
                onClick={() => update({ sport: s.id })}
                className={cn(
                  'h-10 shrink-0 rounded-full px-4 text-xs font-bold transition-colors',
                  s.id === sportId ? 'bg-brand text-white' : 'border border-line bg-surface text-muted hover:border-brand',
                )}
              >
                {sportName(s, lang)}
              </button>
            ))}
          </div>
        )}

        <div ref={dayRow} className="scrollbar-touch-none -mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 pt-2" role="group" aria-label={t('user.availability.selectDayAria')}>
          {days.map((day) => {
            const isSelected = day.key === date;
            return (
              <button
                key={day.key}
                type="button"
                aria-pressed={isSelected}
                aria-label={fmtDayLong(day.noon, lang)}
                onClick={() => update({ date: day.key })}
                className={cn(
                  'flex min-h-[60px] min-w-[58px] shrink-0 flex-col items-center justify-center rounded-2xl px-2.5 py-2 transition-all',
                  isSelected ? 'bg-sun text-onsun shadow-card' : 'bg-subtle text-ink hover:bg-line/60',
                )}
              >
                <span className={cn('text-[10px] font-bold uppercase tracking-wider', isSelected ? 'text-onsun/80' : 'text-muted')}>
                  {fmtWeekdayShort(day.noon, lang)}
                </span>
                <span className={cn('heading mt-0.5 text-xl leading-tight', isSelected && 'text-onsun')}>{fmtDayNumber(day.noon)}</span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="flex-1 space-y-4 px-4 py-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted">
            {onlyPools ? t('user.availability.chooseTime') : t('user.availability.chooseCourtAndTime')}
          </h2>
          {availability.isSuccess && (
            <span className="text-xs font-semibold text-muted">
              {onlyPools
                ? t('user.availability.laneCount', { count: resources.reduce((n, r) => n + (r.lanes?.length ?? 0), 0) })
                : t('user.availability.courtCount', { count: resources.length })}
            </span>
          )}
        </div>

        {whyBlocked && (
          <Banner tone="warn" title={t('user.availability.blocked.title')} role="status">
            {whyBlocked}
          </Banner>
        )}
        {waitlist.isSuccess && (
          <Banner tone="success" title={t('user.confirm.errors.waitlistJoinedTitle')} role="status">
            {t('user.confirm.errors.waitlistJoinedBody')}
          </Banner>
        )}
        {waitlistError && <Banner tone="danger" title={waitlistError} role="alert" />}

        {!sportId || availability.isPending ? (
          <div className="space-y-4">
            {[1, 2].map((n) => (
              <Card key={n} className="space-y-3 border border-line/60 p-4">
                <Skeleton className="h-5 w-40 rounded-lg" />
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <Skeleton className="h-[54px] rounded-xl" />
                  <Skeleton className="h-[54px] rounded-xl" />
                  <Skeleton className="h-[54px] rounded-xl" />
                </div>
              </Card>
            ))}
          </div>
        ) : availability.isError ? (
          <Card className="border border-line/60">
            <ErrorState onRetry={() => void availability.refetch()} className="py-10" />
          </Card>
        ) : resources.length === 0 ? (
          <Card className="border border-line/60 p-6 text-center">
            <p className="text-sm font-bold text-ink">{t('user.availability.emptyTitle')}</p>
            <p className="mt-1 text-xs text-muted">{t('user.availability.emptyBody', { sport: title })}</p>
          </Card>
        ) : (
          resources.map((resource) => {
            const isExpanded = !!expanded[resource.resource_id];
            const slots = isExpanded ? resource.slots : resource.slots.slice(0, COLLAPSED);
            // Pentru un bazin, poza și tipul vin de la primul culoar.
            const info = catalog.data?.find((r) => r.id === (resource.lanes?.[0]?.resource_id ?? resource.resource_id));
            const thumb = info?.photo_url && !thumbFailed[resource.resource_id] ? info.photo_url : sportImage(sport?.icon);
            const subtitle = resource.lanes
              ? t('user.availability.laneCount', { count: resource.lanes.length })
              : capitalFirst([info?.type, placeLabel(info?.location)].filter(Boolean).join(' · '));
            const hasSelection = selected?.resourceId === resource.resource_id;
            return (
              <Card
                key={resource.resource_id}
                aria-label={resource.resource_name}
                className={cn('border p-4 transition-colors', hasSelection ? 'border-brand ring-1 ring-brand' : 'border-line/60')}
              >
                <div className="mb-3 flex items-center gap-3">
                  <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-navy">
                    {thumb && (
                      <img
                        src={thumb}
                        alt=""
                        loading="lazy"
                        onError={() => setThumbFailed((p) => ({ ...p, [resource.resource_id]: true }))}
                        className="h-full w-full object-cover"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="heading truncate text-xl normal-case leading-tight text-ink">{resource.resource_name}</h3>
                    {subtitle && <p className="truncate text-xs font-medium text-muted">{subtitle}</p>}
                  </div>
                  {hasSelection && <CheckCircle2 size={22} className="shrink-0 text-brand" aria-hidden />}
                </div>
                {resource.events.map((e) => (
                  <p key={e.start} className="mb-3 flex items-start gap-2 rounded-xl bg-warn-soft px-3 py-2 text-xs text-warn-ink">
                    <Star size={14} className="mt-px shrink-0" aria-hidden />
                    <span className="min-w-0 break-words">
                      <span className="block font-bold">{e.name}</span>
                      {fmtTimeRange(e.start, e.end)}
                    </span>
                  </p>
                ))}
                {resource.slots.length === 0 ? (
                  <p className="text-xs text-muted">{t(resource.closed ? 'user.availability.closed' : 'user.availability.dayOver')}</p>
                ) : (
                  <div className="grid grid-cols-3 gap-2" role="group" aria-label={t('user.availability.slotsAria', { name: resource.resource_name })}>
                    {slots.map((slot) => {
                      const v = slotView(slot);
                      const isSelected = selected?.resourceId === resource.resource_id && selected.slot.start === slot.start;
                      const style = slotStyle(v, isSelected);
                      const label =
                        v === 'free' && !isSelected && slot.total_lanes
                          ? t('user.availability.slot.freeLanes', { free: slot.free_lanes, total: slot.total_lanes })
                          : v === 'unavailable'
                            ? unavailableLabel(slot)
                            : style.label;
                      const selectable = v === 'free' || v === 'waitlist';
                      return (
                        <button
                          key={slot.start}
                          type="button"
                          disabled={!selectable}
                          aria-pressed={isSelected}
                          onClick={() => {
                            waitlist.reset();
                            setSelected(isSelected ? null : { resourceId: resource.resource_id, slot });
                          }}
                          className={cn(
                            'flex min-h-[54px] flex-col justify-center rounded-xl px-3 py-2 text-left transition-all',
                            style.box,
                            selectable ? 'cursor-pointer active:scale-[0.97]' : 'cursor-not-allowed',
                          )}
                        >
                          <span className="text-sm font-extrabold leading-tight">{fmtTime(slot.start)}</span>
                          <span className={cn('mt-1 text-[11px] leading-tight', style.tone)}>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
                {resource.slots.length > COLLAPSED && (
                  <div className="-mb-2 mt-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setExpanded((p) => ({ ...p, [resource.resource_id]: !p[resource.resource_id] }))}
                      className="min-h-[44px] px-1 text-xs font-bold text-muted hover:text-brand-text"
                    >
                      {isExpanded ? t('user.availability.showLess') : `${t('user.availability.showMore')} →`}
                    </button>
                  </div>
                )}
              </Card>
            );
          })
        )}
      </main>

      <footer className="sticky bottom-[calc(var(--nav-h)-2px)] z-20 border-t border-line bg-surface px-4 py-3.5">
        <p className="mb-2.5 text-center text-xs font-semibold text-muted">
          {selected ? (
            <>
              <span className="font-bold text-ink">{fmtDayTitle(selected.slot.start, lang)}</span> ·{' '}
              <span className="font-bold text-ink">{fmtTime(selected.slot.start)}</span> ·{' '}
              <span className="font-bold text-ink">{resourceName}</span>
            </>
          ) : (
            t('user.availability.selectHint')
          )}
          {view === 'free' && (selected?.slot.max_slots ?? 1) > 1 && (
            <span className="mt-0.5 block">{t('user.availability.durationHint')}</span>
          )}
        </p>
        <Button variant="accent" size="lg" disabled={!selected || waitlist.isSuccess} loading={waitlist.isPending} onClick={proceed} className="w-full">
          {view === 'waitlist' ? t('user.confirm.errors.joinWaitlist') : t('user.availability.continue')}
        </Button>
      </footer>
    </div>
  );
}
