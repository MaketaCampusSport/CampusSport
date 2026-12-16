import { QrCode, ScanLine } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Booking, WaitlistEntry } from '@/api/generated';
import { ApiError } from '@/api/http';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { Modal } from '@/components/ui/Modal';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { toast } from '@/stores/toastStore';
import { useNavigate } from 'react-router';
import { cn } from '@/lib/cn';
import { bookingCode, fmtDayLong, fmtTime, fmtTimeRange, isUpcoming, langOf } from '../lib';
import { ScreenHeader } from '../MemberLayout';
import { useBookingSports } from './sports';
import {
  useAcceptOffer,
  useCancelBooking,
  useLeaveWaitlist,
  useMyBookings,
  useMyWaitlist,
} from '../queries';

const STATUS_PILL: Record<Booking['status'], string> = {
  active: 'bg-sun text-onsun',
  completed: 'bg-brand-soft text-brand-text',
  cancelled: 'bg-danger-soft text-danger-ink',
  no_show: 'bg-danger-soft text-danger-ink',
};

function errorMessage(err: unknown, fallback: string) {
  return err instanceof ApiError ? err.message : fallback;
}

function BookingRow({ booking, sport, onCancel }: { booking: Booking; sport: string; onCancel?: (b: Booking) => void }) {
  const { t, i18n } = useTranslation();
  const lang = langOf(i18n.language);
  const navigate = useNavigate();
  const upcoming = isUpcoming(booking);
  const code = bookingCode(booking);

  return (
    <li>
      {/* Figma 2.5: sportul, starea, terenul, data, codul, „Anulează” și „Vezi codul QR”. */}
      <Card className={cn('border p-4', upcoming ? 'border-brand' : 'border-line/60')}>
        <div className="flex items-center justify-between gap-3">
          <span className="heading truncate text-lg uppercase tracking-wide text-brand-text">{sport || '\u00a0'}</span>
          <span
            className={cn(
              'shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold',
              booking.status === 'active' ? 'bg-sun text-onsun' : STATUS_PILL[booking.status],
            )}
          >
            {t(`user.bookings.status.${booking.status}`)}
          </span>
        </div>
        <p className="heading mt-1 text-2xl normal-case leading-tight text-ink">{booking.resource_name}</p>
        <p className="mt-0.5 text-sm font-medium capitalize text-muted">
          {fmtDayLong(booking.start, lang)} | {fmtTime(booking.start)}
        </p>
        {booking.status === 'cancelled' && booking.cancel_reason && (
          <p className="mt-2 text-xs text-muted">{t('user.bookings.cancelReason', { reason: booking.cancel_reason })}</p>
        )}
        {booking.checked_in_at && <p className="mt-2 text-xs font-semibold text-success-ink">{t('user.bookings.checkedIn')}</p>}
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 font-mono text-xs font-semibold text-muted">
            <QrCode size={16} className="text-brand-text" aria-hidden />
            {code}
          </span>
          {upcoming && onCancel && (
            <Button size="sm" variant="danger" onClick={() => onCancel(booking)} className="rounded-full px-5">
              {t('user.bookings.cancel')}
            </Button>
          )}
        </div>
        {upcoming && (
          <Button variant="accent" size="lg" onClick={() => navigate(`/user/bookings/${booking.id}/qr`)} className="mt-3 w-full">
            {t('user.bookings.showQr')}
          </Button>
        )}
      </Card>
    </li>
  );
}

function BookingList({ scope }: { scope: 'upcoming' | 'history' }) {
  const { t } = useTranslation();
  const bookings = useMyBookings(scope);
  const sportOf = useBookingSports();
  const cancel = useCancelBooking();
  const [toCancel, setToCancel] = useState<Booking | null>(null);

  if (bookings.isPending) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-24 rounded-3xl" />
        <Skeleton className="h-24 rounded-3xl" />
      </div>
    );
  }
  if (bookings.isError) return <ErrorState onRetry={() => void bookings.refetch()} />;
  const items = [...bookings.data.items].sort((a, b) =>
    scope === 'upcoming' ? a.start.localeCompare(b.start) : b.start.localeCompare(a.start),
  );
  if (items.length === 0) {
    return <EmptyState title={t(`user.bookings.empty.${scope}`)} description={scope === 'upcoming' ? t('user.bookings.empty.hint') : undefined} />;
  }

  return (
    <>
      <ul className="space-y-3">
        {items.map((b) => (
          <BookingRow key={b.id} booking={b} sport={sportOf(b)} onCancel={scope === 'upcoming' ? setToCancel : undefined} />
        ))}
      </ul>
      {scope === 'upcoming' && (
        <div className="mt-4 flex items-center gap-3 rounded-2xl bg-brand-soft p-4 text-sm text-ink/80">
          <ScanLine size={22} className="shrink-0 text-brand-text" aria-hidden />
          <p>{t('user.bookings.qrTip')}</p>
        </div>
      )}
      <Modal
        open={!!toCancel}
        onOpenChange={(o) => {
          if (!o) {
            setToCancel(null);
            cancel.reset();
          }
        }}
        tone="danger"
        size="sm"
        title={t('user.bookings.cancelTitle')}
        description={toCancel ? `${toCancel.resource_name} · ${fmtTimeRange(toCancel.start, toCancel.end)}` : undefined}
        footer={
          <>
            <Button variant="outline" onClick={() => setToCancel(null)}>
              {t('common.back')}
            </Button>
            <Button
              variant="danger"
              loading={cancel.isPending}
              onClick={() =>
                toCancel &&
                cancel.mutate(toCancel.id, {
                  onSuccess: (res) => {
                    toast.success(res.quota_refunded ? t('user.bookings.cancelledRefunded') : t('user.bookings.cancelledNoRefund'));
                    setToCancel(null);
                  },
                })
              }
            >
              {t('user.bookings.cancelConfirm')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">{t('user.bookings.cancelBody')}</p>
        {cancel.isError && (
          <p role="alert" className="mt-3 text-sm font-semibold text-danger-ink">
            {errorMessage(cancel.error, t('errors.generic'))}
          </p>
        )}
      </Modal>
    </>
  );
}

function WaitlistRow({ entry }: { entry: WaitlistEntry }) {
  const { t, i18n } = useTranslation();
  const lang = langOf(i18n.language);
  const leave = useLeaveWaitlist();
  const accept = useAcceptOffer();
  const slot = entry.offered_slot ?? (entry.start && entry.end ? { start: entry.start, end: entry.end } : null);

  return (
    <li>
      <Card className="border border-line/60 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold capitalize text-ink">{fmtDayLong(slot?.start ?? `${entry.day}T10:00:00Z`, lang)}</p>
            <p className="mt-0.5 text-xs text-muted">{slot ? fmtTimeRange(slot.start, slot.end) : t('user.waitlist.anySlot')}</p>
          </div>
          <Badge tone={entry.status === 'offered' ? 'warn' : 'neutral'}>{t(`user.waitlist.status.${entry.status}`)}</Badge>
        </div>
        {entry.status === 'offered' && entry.offer_expires_at && (
          <p className="mt-2 text-xs font-semibold text-warn-ink">
            {t('user.waitlist.offerExpires', { time: fmtTime(entry.offer_expires_at) })}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {entry.status === 'offered' && (
            <Button
              size="sm"
              variant="accent"
              loading={accept.isPending}
              onClick={() => accept.mutate(entry.id, { onSuccess: () => toast.success(t('user.waitlist.accepted')) })}
            >
              {t('user.waitlist.accept')}
            </Button>
          )}
          {(entry.status === 'waiting' || entry.status === 'offered') && (
            <Button size="sm" variant="ghost" loading={leave.isPending} onClick={() => leave.mutate(entry.id)}>
              {t('user.waitlist.leave')}
            </Button>
          )}
        </div>
        {(accept.isError || leave.isError) && (
          <p role="alert" className="mt-2 text-xs font-semibold text-danger-ink">
            {errorMessage(accept.error ?? leave.error, t('errors.generic'))}
          </p>
        )}
      </Card>
    </li>
  );
}

function WaitlistSection() {
  const { t } = useTranslation();
  const waitlist = useMyWaitlist();
  const entries = (waitlist.data ?? []).filter((e) => e.status === 'waiting' || e.status === 'offered');
  if (!waitlist.isSuccess || entries.length === 0) return null;
  return (
    <section aria-labelledby="waitlist-title" className="mb-5">
      <h2 id="waitlist-title" className="mb-2 text-xs font-extrabold uppercase tracking-wider text-muted">
        {t('user.waitlist.title')}
      </h2>
      <ul className="space-y-3">
        {entries.map((e) => (
          <WaitlistRow key={e.id} entry={e} />
        ))}
      </ul>
    </section>
  );
}

/** Taburile galbene din Figma („Viitoare 2” / „Istoric”). */
const TAB =
  'flex-1 rounded-full data-[state=active]:!bg-sun data-[state=active]:!text-onsun data-[state=active]:shadow-card';

/** Rezervările mele (FR-12, FR-13) și lista de așteptare (FR-27). */
export default function MyBookingsPage() {
  const { t } = useTranslation();
  const upcoming = useMyBookings('upcoming');
  const upcomingCount = (upcoming.data?.items ?? []).filter(isUpcoming).length;
  return (
    <div className="flex-1 pb-6">
      <ScreenHeader title={t('user.bookings.title')} />
      <div className="px-4 pt-4">
        <WaitlistSection />
        <Tabs defaultValue="upcoming">
          <TabsList className="mb-4 w-full rounded-full bg-subtle p-1.5 shadow-none">
            <TabsTrigger value="upcoming" className={TAB}>
              {t('user.bookings.upcoming')}
              {upcomingCount > 0 && <span className="ml-1.5 text-xs font-extrabold">{upcomingCount}</span>}
            </TabsTrigger>
            <TabsTrigger value="history" className={TAB}>
              {t('user.bookings.history')}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="upcoming">
            <BookingList scope="upcoming" />
          </TabsContent>
          <TabsContent value="history">
            <BookingList scope="history" />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
