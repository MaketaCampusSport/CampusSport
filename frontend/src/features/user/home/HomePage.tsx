import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { useSession } from '@/auth/sessionStore';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { cn } from '@/lib/cn';
import QrTicketCard from '../components/QrTicketCard';
import { fmtMonth, isUpcoming, langOf, sportGradient, sportImage, sportName } from '../lib';
import { useMyBookings, useQuota, useSports } from '../queries';

/** Cota lunară segmentată (FR-26): doar pentru studenți. */
function QuotaCard() {
  const { t, i18n } = useTranslation();
  const quota = useQuota();
  const role = useSession((s) => s.user?.role);
  if (quota.isPending) return <Skeleton className="h-[88px] rounded-3xl" />;
  if (quota.isError) return null;
  const { remaining, limit } = quota.data;
  if (remaining === null || limit === null) return null;
  return (
    <Card aria-label={t('user.home.quotaAria')} className="border border-line/60 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-1.5">
          <span className="text-2xl font-extrabold leading-none text-brand-text">{remaining}</span>
          <span className="text-sm font-bold text-ink">{t('user.home.remainingOfTotal', { total: limit })}</span>
        </div>
        <Badge tone="brand" className="capitalize">
          {fmtMonth(new Date(), langOf(i18n.language))}
        </Badge>
      </div>
      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${Math.max(1, limit)}, minmax(0, 1fr))` }}
        role="progressbar"
        aria-valuenow={remaining}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-label={t('user.home.remainingProgressAria', { remaining, total: limit })}
      >
        {Array.from({ length: limit }).map((_, i) => (
          <span key={i} className={cn('h-2 rounded-full transition-colors', i < remaining ? 'bg-brand' : 'bg-line')} />
        ))}
      </div>
      <p className="mt-3 text-xs font-semibold text-ink">
        {t('user.home.activeBookings', { active: quota.data.active_bookings, max: quota.data.max_active_bookings })}
      </p>
      {quota.data.over_quota_last_24h_only && (
        <p className="mt-3 text-xs font-semibold text-muted">{t(role === 'external' ? 'user.home.quotaUsedExternal' : 'user.home.lastMinuteOnly')}</p>
      )}
    </Card>
  );
}

/** Ecranul de start (UI Design p. 16): salut, cotă, sporturile din catalog, următoarea rezervare. */
export default function HomePage() {
  const { t, i18n } = useTranslation();
  const lang = langOf(i18n.language);
  const navigate = useNavigate();
  const user = useSession((s) => s.user);
  const sports = useSports();
  const upcoming = useMyBookings('upcoming');
  const [failed, setFailed] = useState<Record<string, boolean>>({});

  const next = (upcoming.data?.items ?? []).filter(isUpcoming).sort((a, b) => a.start.localeCompare(b.start))[0];
  const firstName = user?.full_name.split(' ')[0] ?? '';

  const hasQuota = user?.role === 'student' || user?.role === 'external';

  return (
    <div className="flex flex-1 flex-col">
      {/* Antetul închis din Figma (1.1 Start): avatar, întrebarea, salutul; cota se suprapune peste marginea lui. */}
      <header className={cn('bg-navy px-4 pt-7 text-white', hasQuota ? 'pb-14' : 'pb-7')}>
        <div className="flex items-center gap-4">
          <Link
            to="/user/profile"
            aria-label={t('user.home.myProfile')}
            className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sun"
          >
            <Avatar name={user?.full_name ?? ''} src={user?.avatar_url} tone="accent" size="md" className="h-12 w-12 text-base" />
          </Link>
          <div className="min-w-0">
            <h1 className="heading text-[28px] uppercase leading-none tracking-wide text-white">{t('user.home.subtitle')}</h1>
            <p className="mt-1.5 text-sm font-medium text-white/70">{t('user.home.greeting', { name: firstName })}</p>
          </div>
        </div>
      </header>

      <div className={cn('flex flex-col gap-4 px-4 pb-4', hasQuota ? '-mt-9' : 'pt-4')}>
      {hasQuota && <QuotaCard />}

      <section aria-labelledby="choose-sport">
        <h2 id="choose-sport" className="sr-only">
          {t('user.home.chooseSport')}
        </h2>
        {sports.isPending ? (
          <div className="grid grid-cols-3 gap-2.5">
            {[0, 1, 2, 3, 4, 5].map((n) => (
              <Skeleton key={n} className="aspect-square rounded-2xl" />
            ))}
          </div>
        ) : sports.isError ? (
          <ErrorState onRetry={() => void sports.refetch()} />
        ) : (
          <div className="grid grid-cols-3 gap-2.5">
            {sports.data.map((sport) => {
              const image = sportImage(sport.icon);
              return (
                <button
                  key={sport.id}
                  type="button"
                  onClick={() => navigate(`/user/search?sport=${encodeURIComponent(sport.id)}`)}
                  className="group relative aspect-square min-h-[96px] overflow-hidden rounded-2xl bg-navy text-left shadow-card transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand active:scale-[0.98]"
                >
                  {image && !failed[sport.id] ? (
                    <img
                      src={image}
                      alt=""
                      loading="lazy"
                      onError={() => setFailed((prev) => ({ ...prev, [sport.id]: true }))}
                      className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className={cn('absolute inset-0 bg-gradient-to-br', sportGradient(sport.icon))} />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
                  <span className="absolute bottom-2.5 left-3 right-2 text-sm font-bold leading-tight text-white">
                    {sportName(sport, lang)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {next ? (
        <QrTicketCard booking={next} />
      ) : (
        upcoming.isSuccess && (
          <Card className="border border-dashed border-line p-4 text-center">
            <p className="text-sm font-bold text-ink">{t('user.home.noUpcomingTitle')}</p>
            <p className="mt-1 text-xs text-muted">{t('user.home.noUpcomingBody')}</p>
          </Card>
        )
      )}
      </div>
    </div>
  );
}
