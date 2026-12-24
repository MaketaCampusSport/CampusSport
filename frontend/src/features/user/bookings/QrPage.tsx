import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Calendar, CalendarPlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import QRCode from 'react-qr-code';
import { client } from '@/api/client';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState, Spinner } from '@/components/ui/feedback';
import { toast } from '@/stores/toastStore';
import { bookingCode, checkInWindow, fmtDayLong, fmtTimeRange, langOf } from '../lib';
import { ScreenHeader } from '../MemberLayout';
import { downloadBookingCalendar, useTerms } from '../queries';
import { useBookingSports } from './sports';

/** „Codul tău de acces” (Figma 04 · Cod QR · Check-in): QR-ul semnat de server, valabil în ziua rezervării. */
export default function QrPage() {
  const { t, i18n } = useTranslation();
  const terms = useTerms();
  const lang = langOf(i18n.language);
  const { bookingId } = useParams();
  const booking = useQuery({
    queryKey: ['member', 'booking', bookingId],
    queryFn: () => client.bookings.get(bookingId!),
    enabled: Boolean(bookingId),
  });
  const sportOf = useBookingSports();

  const b = booking.data;
  const code = b ? bookingCode(b) : '';

  return (
    <div className="flex-1 pb-6">
      <ScreenHeader title={t('user.qr.title')} />
      <div className="space-y-4 px-4 pt-4">
        <Link to="/user/bookings" className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-brand-text hover:underline">
          <ArrowLeft size={18} aria-hidden />
          {t('user.qr.activeBooking')}
          {code && ` · ${code}`}
        </Link>

        {booking.isPending ? (
          <div className="flex justify-center py-16">
            <Spinner className="h-8 w-8" />
          </div>
        ) : booking.isError || !b ? (
          <Card className="border border-line/60">
            <ErrorState onRetry={() => void booking.refetch()} className="py-10" />
          </Card>
        ) : (
          <>
            <Card className="border border-line/60 bg-brand-tint p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="heading text-lg uppercase tracking-wide text-brand-text">{sportOf(b) || ' '}</span>
                <span className="font-mono text-xs font-bold text-muted">{code}</span>
              </div>
              <p className="heading mt-1 text-2xl normal-case leading-tight text-ink">{b.resource_name}</p>
              <p className="mt-1.5 flex items-center gap-2 text-sm font-medium capitalize text-ink/80">
                <Calendar size={17} className="text-ink/70" aria-hidden />
                {fmtDayLong(b.start, lang)} · {fmtTimeRange(b.start, b.end)}
              </p>
            </Card>

            <Card className="flex flex-col items-center border border-line/60 p-6">
              <div className="rounded-2xl bg-white p-2">
                {b.qr_token ? (
                  <QRCode value={b.qr_token} size={208} fgColor="#0E1726" bgColor="#FFFFFF" aria-label={t('user.qr.aria', { code })} />
                ) : (
                  <p className="px-4 py-16 text-center text-xs font-semibold text-danger-ink">{t('user.qr.unavailable')}</p>
                )}
              </div>
              <p className="heading mt-3 text-xl normal-case text-ink">{t('user.qr.codeLabel', { code })}</p>
            </Card>

            <div className="rounded-2xl bg-brand-soft p-4">
              <p className="heading text-lg normal-case text-brand-text">{t('user.qr.window', { window: checkInWindow(b.start, terms) })}</p>
              <p className="mt-1 text-xs font-medium text-ink/80">{t('user.qr.windowBody')}</p>
            </div>

            <p className="text-sm text-muted">{t('user.qr.help', { code })}</p>

            <Button
              variant="outline"
              size="lg"
              leftIcon={<CalendarPlus size={18} className="text-brand-text" aria-hidden />}
              onClick={() => downloadBookingCalendar(b.id, code).catch(() => toast.error(t('user.confirm.success.calendarFailed')))}
              className="w-full"
            >
              {t('user.confirm.success.addToCalendar')}
            </Button>
            <Link
              to="/user/bookings"
              className="flex min-h-[52px] w-full items-center justify-center rounded-full border border-line bg-surface text-base font-bold text-ink hover:border-brand"
            >
              {t('user.qr.backToBooking')}
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
