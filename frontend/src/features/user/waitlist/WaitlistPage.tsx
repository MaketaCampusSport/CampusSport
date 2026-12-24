import { useQuery } from '@tanstack/react-query';
import { Bell, Check, Clock, Users, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import QRCode from 'react-qr-code';
import { client } from '@/api/client';
import type { Booking, Resource, WaitlistEntry } from '@/api/generated';
import { ApiError } from '@/api/http';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { cn } from '@/lib/cn';
import { BottomSheet } from '../components/BottomSheet';
import { bookingCode, checkInWindow, fmtDayLong, fmtTime, langOf, sportImage, sportName } from '../lib';
import { ScreenHeader } from '../MemberLayout';
import { useAcceptOffer, useLeaveWaitlist, useMyWaitlist, useSports, useTerms } from '../queries';

const ACTIVE: WaitlistEntry['status'][] = ['waiting', 'offered'];

const TAB =
  'flex-1 rounded-full data-[state=active]:!bg-sun data-[state=active]:!text-onsun data-[state=active]:shadow-card';

const STATUS_PILL: Record<WaitlistEntry['status'], string> = {
  offered: 'bg-brand text-white',
  waiting: 'bg-brand-soft text-brand-text',
  accepted: 'bg-success-soft text-success-ink',
  expired: 'bg-subtle text-muted',
};

/** Ceasul pentru „Expiră în 08:42”, actualizat în fiecare secundă. */
function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

/** Oferta nu mai e a ta: altcineva a confirmat primul sau a expirat (FR-32). */
const offerGone = (err: unknown) => err instanceof ApiError && (err.code === 'OFFER_TAKEN' || err.code === 'OFFER_EXPIRED');

const mmss = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

/** Resursele (și sporturile lor), ca să numim terenul ofertei și sportul cardului. */
function useCatalog() {
  const { i18n } = useTranslation();
  const lang = langOf(i18n.language);
  const sports = useSports();
  const resources = useQuery({
    queryKey: ['member', 'resources', 'all'],
    queryFn: ({ signal }) => client.catalog.resources({}, signal),
    staleTime: 5 * 60_000,
  });
  const resource = (id?: string | null): Resource | undefined => (id ? resources.data?.find((r) => r.id === id) : undefined);
  const sportOf = (entry: WaitlistEntry) => {
    const ids = entry.sport_id ? [entry.sport_id] : (resource(entry.offered_slot?.resource_id ?? entry.resource_id)?.sport_ids ?? []);
    return ids
      .map((id) => sports.data?.find((s) => s.id === id))
      .filter((s) => !!s)
      .map((s) => sportName(s, lang))
      .join(' / ');
  };
  const iconOf = (entry: WaitlistEntry) => {
    const id = entry.sport_id ?? resource(entry.offered_slot?.resource_id ?? entry.resource_id)?.sport_ids?.[0];
    return sports.data?.find((s) => s.id === id)?.icon;
  };
  return { resource, sportOf, iconOf };
}

function EntryCard({ entry, onOpenOffer }: { entry: WaitlistEntry; onOpenOffer: (e: WaitlistEntry) => void }) {
  const { t, i18n } = useTranslation();
  const lang = langOf(i18n.language);
  const leave = useLeaveWaitlist();
  const { resource, sportOf } = useCatalog();
  const offered = entry.status === 'offered';
  const now = useNow(offered && !!entry.offer_expires_at);
  const slot = entry.offered_slot ?? (entry.start && entry.end ? { start: entry.start, end: entry.end } : null);
  const name = resource(entry.offered_slot?.resource_id ?? entry.resource_id)?.name ?? t('user.waitlist.anyResource');
  const active = ACTIVE.includes(entry.status);

  return (
    <li>
      {/* Figma „Listă de așteptare”: sportul, starea, terenul, ziua | ora, termenul ofertei, „Renunță”, „Confirmă locul”. */}
      <Card className={cn('border p-4', offered ? 'border-brand' : 'border-line/60')}>
        <div className="flex items-center justify-between gap-3">
          <span className="heading truncate text-lg uppercase tracking-wide text-brand-text">{sportOf(entry) || ' '}</span>
          <span className={cn('shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold', STATUS_PILL[entry.status])}>
            {t(`user.waitlist.status.${entry.status}`)}
          </span>
        </div>
        <p className="heading mt-1 text-2xl normal-case leading-tight text-ink">{name}</p>
        <p className="mt-0.5 text-sm font-medium capitalize text-muted">
          {fmtDayLong(slot?.start ?? `${entry.day}T10:00:00Z`, lang)} | {slot ? fmtTime(slot.start) : t('user.waitlist.anyTime')}
        </p>
        {active && (
          <div className="mt-3 flex items-center justify-between gap-3">
            {offered ? (
              <span className="flex items-center gap-1.5 text-xs font-semibold text-danger-ink">
                <Clock size={16} aria-hidden />
                {entry.offer_expires_at
                  ? t('user.waitlist.expiresIn', { time: mmss(new Date(entry.offer_expires_at).getTime() - now) })
                  : t('user.waitlist.everyoneAtOnce')}
              </span>
            ) : (
              <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
                <Users size={16} aria-hidden />
                {t('user.waitlist.waitingNote')}
              </span>
            )}
            <Button size="sm" variant="danger" loading={leave.isPending} onClick={() => leave.mutate(entry.id)} className="rounded-full px-5">
              {t('user.waitlist.leave')}
            </Button>
          </div>
        )}
        {offered && (
          <Button variant="accent" size="lg" onClick={() => onOpenOffer(entry)} className="mt-3 w-full">
            {t('user.waitlist.confirmSpot')}
          </Button>
        )}
        {leave.isError && (
          <p role="alert" className="mt-2 text-xs font-semibold text-danger-ink">
            {leave.error instanceof ApiError ? leave.error.message : t('errors.generic')}
          </p>
        )}
      </Card>
    </li>
  );
}

/** Figma 2.3 „Locul e al tău!”: rezervarea creată din ofertă, cu codul QR. */
function SpotIsYours({ booking }: { booking: Booking }) {
  const { t, i18n } = useTranslation();
  const terms = useTerms();
  const lang = langOf(i18n.language);
  const navigate = useNavigate();
  const code = bookingCode(booking);
  return (
    <div className="flex flex-1 flex-col bg-surface">
      <main className="flex flex-1 flex-col items-center px-4 pb-5 pt-10 text-center">
        <div className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-sun text-onsun">
          <Check size={26} strokeWidth={3} aria-hidden />
        </div>
        <h1 className="heading mt-4 text-4xl uppercase leading-none tracking-wide text-ink">{t('user.waitlist.yours.title')}</h1>
        <p className="mt-3 text-sm font-medium text-ink">
          {booking.resource_name} · <span className="lowercase">{fmtDayLong(booking.start, lang)}</span> {fmtTime(booking.start)}
        </p>
        <div className="mt-6 rounded-2xl bg-white p-2">
          {booking.qr_token && <QRCode value={booking.qr_token} size={168} fgColor="#0E1726" bgColor="#FFFFFF" aria-label={t('user.qr.aria', { code })} />}
        </div>
        <p className="mt-2 text-xs font-medium text-muted">{t('user.waitlist.yours.checkIn', { window: checkInWindow(booking.start, terms) })}</p>
      </main>
      <footer className="border-t border-line bg-surface px-4 py-4">
        <Button variant="accent" size="lg" onClick={() => navigate('/user/bookings')} className="w-full">
          {t('user.waitlist.yours.toBookings')}
        </Button>
      </footer>
    </div>
  );
}

/** Lista de așteptare (FR-30 – FR-33): ofertele active, înscrierile în așteptare și istoricul. */
export default function WaitlistPage() {
  const { t, i18n } = useTranslation();
  const terms = useTerms();
  const lang = langOf(i18n.language);
  const navigate = useNavigate();
  const { entryId } = useParams();
  const waitlist = useMyWaitlist();
  const accept = useAcceptOffer();
  const leave = useLeaveWaitlist();
  const { resource, sportOf, iconOf } = useCatalog();
  const [offerId, setOfferId] = useState<string | null>(entryId ?? null);
  const [taken, setTaken] = useState(false);
  const [heroFailed, setHeroFailed] = useState(false);

  const entries = waitlist.data ?? [];
  const active = entries.filter((e) => ACTIVE.includes(e.status));
  const history = entries.filter((e) => !ACTIVE.includes(e.status));
  const offer = entries.find((e) => e.id === offerId && e.status === 'offered');
  const now = useNow(!!offer?.offer_expires_at);

  // Linkul din notificare (/waitlist/:id) deschide oferta; dacă nu mai e activă, spunem că locul a fost luat.
  useEffect(() => {
    // O ofertă deja acceptată nu e „luată”: e rezervarea ta.
    const own = entries.find((e) => e.id === entryId);
    if (entryId && waitlist.isSuccess && own?.status !== 'offered' && own?.status !== 'accepted') setTaken(true);
  }, [entryId, waitlist.isSuccess]);

  if (accept.data) return <SpotIsYours booking={accept.data} />;

  const closeOffer = () => {
    setOfferId(null);
    if (entryId) navigate('/user/waitlist', { replace: true });
  };
  const offerResource = resource(offer?.offered_slot?.resource_id ?? offer?.resource_id);
  const hero = offerResource?.photo_url && !heroFailed ? offerResource.photo_url : offer ? sportImage(iconOf(offer)) : undefined;

  const list = (items: WaitlistEntry[], empty: string) =>
    items.length === 0 ? (
      <EmptyState title={empty} />
    ) : (
      <ul className="space-y-3">
        {items.map((e) => (
          <EntryCard key={e.id} entry={e} onOpenOffer={(x) => setOfferId(x.id)} />
        ))}
      </ul>
    );

  return (
    <div className="flex-1 pb-6">
      <ScreenHeader title={t('user.waitlist.pageTitle')} tagline={t('user.waitlist.tagline')} />
      <div className="px-4 pt-4">
        {waitlist.isPending ? (
          <div className="space-y-3">
            <Skeleton className="h-32 rounded-3xl" />
            <Skeleton className="h-32 rounded-3xl" />
          </div>
        ) : waitlist.isError ? (
          <ErrorState onRetry={() => void waitlist.refetch()} />
        ) : (
          <Tabs defaultValue="active">
            <TabsList className="mb-4 w-full rounded-full bg-subtle p-1.5 shadow-none">
              <TabsTrigger value="active" className={TAB}>
                {t('user.waitlist.active')}
                {active.length > 0 && <span className="ml-1.5 text-xs font-extrabold">{active.length}</span>}
              </TabsTrigger>
              <TabsTrigger value="history" className={TAB}>
                {t('user.waitlist.history')}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="active">
              {list(active, t('user.waitlist.emptyActive'))}
              {waitlist.isSuccess && active.length === 0 && (
                <Button variant="accent" size="lg" onClick={() => navigate('/user/search')} className="w-full">
                  {t('user.waitlist.browse')}
                </Button>
              )}
              <div className="mt-4 flex items-center gap-3 rounded-2xl bg-brand-soft p-4 text-sm text-ink/80">
                <Bell size={22} className="shrink-0 text-brand-text" aria-hidden />
                <p>{t('user.waitlist.rule', { minutes: terms.waitlist_offer_minutes })}</p>
              </div>
            </TabsContent>
            <TabsContent value="history">{list(history, t('user.waitlist.emptyHistory'))}</TabsContent>
          </Tabs>
        )}
      </div>

      {/* Figma 2.2: oferta urcă de jos, cu poza terenului, „Vreau locul” / „Nu, mulțumesc”. */}
      <BottomSheet
        open={!!offer && !taken}
        onOpenChange={(o) => !o && closeOffer()}
        title={`${sportOf(offer ?? ({} as WaitlistEntry)) ? `${sportOf(offer!)} · ` : ''}${offerResource?.name ?? ''}`}
        description={
          offer?.offered_slot
            ? `${fmtDayLong(offer.offered_slot.start, lang)}, ${fmtTime(offer.offered_slot.start)} – ${fmtTime(offer.offered_slot.end)}`
            : undefined
        }
        icon={
          hero ? (
            <img src={hero} alt="" onError={() => setHeroFailed(true)} className="h-16 w-16 rounded-2xl object-cover" />
          ) : undefined
        }
      >
        {offer && (
          <p className="mx-auto w-fit rounded-full bg-warn-soft px-3 py-1 text-xs font-bold text-warn-ink">
            {offer.offer_expires_at
              ? t('user.waitlist.expiresIn', { time: mmss(new Date(offer.offer_expires_at).getTime() - now) })
              : t('user.waitlist.everyoneAtOnce')}
          </p>
        )}
        {accept.isError && !offerGone(accept.error) && (
          <p role="alert" className="text-xs font-semibold text-danger-ink">
            {accept.error instanceof ApiError ? accept.error.message : t('errors.generic')}
          </p>
        )}
        <Button
          variant="accent"
          size="lg"
          loading={accept.isPending}
          onClick={() =>
            offer &&
            accept.mutate(offer.id, {
              onError: (err) => {
                if (offerGone(err)) setTaken(true);
              },
            })
          }
          className="w-full"
        >
          {t('user.waitlist.wantSpot')}
        </Button>
        <Button
          variant="outline"
          size="lg"
          loading={leave.isPending}
          onClick={() => offer && leave.mutate(offer.id, { onSuccess: closeOffer })}
          className="w-full"
        >
          {t('user.waitlist.noThanks')}
        </Button>
      </BottomSheet>

      {/* Figma 2.4: altcineva a confirmat primul. */}
      <BottomSheet
        open={taken}
        onOpenChange={(o) => {
          if (!o) {
            setTaken(false);
            closeOffer();
            accept.reset();
          }
        }}
        icon={
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-subtle text-ink">
            <X size={28} strokeWidth={2.5} aria-hidden />
          </span>
        }
        title={t('user.waitlist.taken.title')}
        description={t('user.waitlist.taken.body')}
      >
        <Button
          variant="accent"
          size="lg"
          onClick={() => {
            setTaken(false);
            closeOffer();
            accept.reset();
          }}
          className="w-full"
        >
          {t('user.waitlist.taken.stay')}
        </Button>
      </BottomSheet>
    </div>
  );
}
