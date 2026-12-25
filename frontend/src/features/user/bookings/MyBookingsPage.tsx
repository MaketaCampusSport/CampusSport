import { QrCode, ScanLine } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Booking } from '@/api/generated';
import { ApiError } from '@/api/http';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { Modal } from '@/components/ui/Modal';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { toast } from '@/stores/toastStore';
import { useNavigate } from 'react-router';
import { cn } from '@/lib/cn';
import { useOffline } from '@/lib/offline';
import { bookingCode, fmtDayTitle, fmtTimeRange, isUpcoming, langOf } from '../lib';
import { ScreenHeader } from '../MemberLayout';
import { useBookingSports } from './sports';
import {
  useCancelBooking,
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
  const offline = useOffline((s) => s.offline);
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
        <p className="mt-0.5 text-sm font-medium text-muted">
          {fmtDayTitle(booking.start, lang)} | {fmtTimeRange(booking.start, booking.end)}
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
            <Button variant="danger" disabled={offline} onClick={() => onCancel(booking)}>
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
  const { t, i18n } = useTranslation();
  const lang = langOf(i18n.language);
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
        description={
          toCancel && (
            <>
              {toCancel.resource_name} · {fmtDayTitle(toCancel.start, lang)} ·{' '}
              <span className="whitespace-nowrap">{fmtTimeRange(toCancel.start, toCancel.end)}</span>
            </>
          )
        }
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

/** Lista de așteptare are ecranul ei (Figma); aici doar un link, când există înscrieri active. */
function WaitlistLink() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const waitlist = useMyWaitlist();
  const entries = (waitlist.data ?? []).filter((e) => e.status === 'waiting' || e.status === 'offered');
  if (entries.length === 0) return null;
  const offers = entries.filter((e) => e.status === 'offered').length;
  return (
    <button
      type="button"
      onClick={() => navigate('/user/waitlist')}
      className={cn(
        'mb-4 flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left text-sm font-bold',
        offers ? 'bg-brand text-white' : 'bg-surface text-ink shadow-card',
      )}
    >
      <span>{offers ? t('user.waitlist.offersLink', { count: offers }) : t('user.waitlist.link', { count: entries.length })}</span>
      <span aria-hidden>→</span>
    </button>
  );
}

/** Taburile galbene din Figma („Viitoare 2” / „Istoric”). */
const TAB =
  'flex-1 !rounded-full data-[state=active]:!bg-sun data-[state=active]:!text-onsun data-[state=active]:shadow-card';

/** Rezervările mele (FR-12, FR-13) și lista de așteptare (FR-27). */
export default function MyBookingsPage() {
  const { t } = useTranslation();
  const upcoming = useMyBookings('upcoming');
  const upcomingCount = (upcoming.data?.items ?? []).filter(isUpcoming).length;
  return (
    <div className="flex-1 pb-6">
      <ScreenHeader title={t('user.bookings.title')} />
      <div className="px-4 pt-4">
        <WaitlistLink />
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
