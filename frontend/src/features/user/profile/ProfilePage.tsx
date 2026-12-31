import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LogOut, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { client } from '@/api/client';
import type { Booking, NotificationPreferences } from '@/api/generated';
import { ApiError } from '@/api/http';
import { useSession } from '@/auth/sessionStore';
import { Avatar } from '@/components/ui/Avatar';
import { AvatarPicker } from '@/components/ui/AvatarPicker';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { Modal } from '@/components/ui/Modal';
import { Segmented } from '@/components/ui/Segmented';
import { LANGUAGES, setLanguage, type Language } from '@/i18n';
import { toast } from '@/stores/toastStore';
import { useUiStore, type ThemePreference } from '@/stores/uiStore';
import { cn } from '@/lib/cn';
import { useOffline } from '@/lib/offline';
import { useBookingSports } from '../bookings/sports';
import { bookingCode, capitalFirst, fmtDayTitle, fmtMonth, fmtTimeRange, langOf } from '../lib';
import { ScreenHeader } from '../MemberLayout';
import { forgetPushDevice, pushErrorKey, usePush } from '../push';
import { InstallCard } from './InstallCard';
import { useMyBookings, useNotificationPreferences, useQuota, useUpdateNotificationPreferences } from '../queries';

/** Comutatorul din Figma (Notificări push / email). */
function Switch({ checked, disabled, onChange, label }: { checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60',
        checked ? 'bg-brand' : 'bg-line',
      )}
    >
      <span className={cn('absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all', checked ? 'left-6' : 'left-1')} />
    </button>
  );
}

/** Notificările push țin de dispozitiv: fiecare telefon se activează separat. Dacă nu se poate, scrie de ce. */
function PushRow() {
  const { t } = useTranslation();
  const { state, toggle, disabled } = usePush();
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <div>
        <p className="text-sm font-bold text-ink">{t('user.profile.channel.push')}</p>
        <p role="status" className="text-xs text-muted">
          {state && t(`user.push.state.${state}`)}
        </p>
      </div>
      <Switch
        checked={state === 'on'}
        disabled={disabled}
        onChange={(on) =>
          toggle.mutate(on, {
            onSuccess: () => {
              if (on && Notification.permission === 'granted') toast.success(t('user.push.enabled'));
            },
            onError: (error) => toast.error(t(pushErrorKey(error))),
          })
        }
        label={t('user.profile.channel.push')}
      />
    </div>
  );
}

/** Notificări (FR-35): doar push și email, ca în Figma; SMS-ul nu face parte din v1.0. */
function NotificationsCard() {
  const { t } = useTranslation();
  const prefs = useNotificationPreferences();
  const update = useUpdateNotificationPreferences();

  function change(next: Partial<NotificationPreferences>) {
    if (!prefs.data) return;
    update.mutate(
      { ...prefs.data, ...next },
      { onSuccess: () => toast.success(t('user.profile.prefsSaved')), onError: () => toast.error(t('errors.generic')) },
    );
  }

  return (
    <Card className="border border-line/60 bg-subtle p-4 shadow-none">
      <h2 className="heading text-2xl uppercase tracking-wide text-ink">{t('user.profile.notificationsTitle')}</h2>
      <p className="mt-0.5 text-xs text-muted">{t('user.profile.notificationsBody')}</p>
      {prefs.isPending ? (
        <Skeleton className="mt-3 h-24 rounded-2xl" />
      ) : prefs.isError ? (
        <ErrorState onRetry={() => void prefs.refetch()} />
      ) : (
        <div className="mt-3 divide-y divide-line">
          <PushRow />
          <div className="flex items-center justify-between gap-3 py-3">
            <div>
              <p className="text-sm font-bold text-ink">{t('user.profile.channel.email')}</p>
              <p className="text-xs text-muted">{prefs.data.email ? t('user.profile.on') : t('user.profile.off')}</p>
            </div>
            <Switch
              checked={prefs.data.email}
              disabled={update.isPending}
              onChange={(email) => change({ email })}
              label={t('user.profile.channel.email')}
            />
          </div>
        </div>
      )}
    </Card>
  );
}

/** Limba mesajelor primite (FR-37): rămâne, în „Setări”. */
function MessageLanguage() {
  const { t } = useTranslation();
  const prefs = useNotificationPreferences();
  const update = useUpdateNotificationPreferences();
  if (!prefs.data) return null;
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold text-muted">{t('user.profile.messageLanguage')}</p>
      <Segmented
        aria-label={t('user.profile.messageLanguage')}
        value={prefs.data.language ?? 'ro'}
        onValueChange={(language) =>
          update.mutate({ ...prefs.data!, language }, { onSuccess: () => toast.success(t('user.profile.prefsSaved')) })
        }
        options={[
          { value: 'ro', label: 'Română' },
          { value: 'en', label: 'English' },
        ]}
      />
    </div>
  );
}

const PAGE_SIZE = 4;

/** „Istoric rezervări” din Figma: toate rezervările, filtru după stare și lună, câte 4 pe pagină. */
function BookingHistory() {
  const { t, i18n } = useTranslation();
  const lang = langOf(i18n.language);
  const upcoming = useMyBookings('upcoming');
  const past = useMyBookings('history');
  const sportOf = useBookingSports();
  const [status, setStatus] = useState<'all' | Booking['status']>('all');
  const [month, setMonth] = useState('all');
  const [page, setPage] = useState(1);

  if (upcoming.isPending || past.isPending) return <Skeleton className="h-40 rounded-3xl" />;
  if (upcoming.isError || past.isError) return <ErrorState onRetry={() => void Promise.all([upcoming.refetch(), past.refetch()])} />;

  const all = [...upcoming.data.items, ...past.data.items].sort((a, b) => b.start.localeCompare(a.start));
  const months = [...new Set(all.map((b) => b.start.slice(0, 7)))];
  const filtered = all.filter((b) => (status === 'all' || b.status === status) && (month === 'all' || b.start.startsWith(month)));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const shown = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  return (
    <section aria-labelledby="history-title">
      <h2 id="history-title" className="heading text-2xl uppercase tracking-wide text-ink">{t('user.profile.history')}</h2>
      <p className="text-xs text-muted">{t('user.profile.historyCount', { count: all.length })}</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <select
          aria-label={t('user.profile.filterStatus')}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as typeof status);
            setPage(1);
          }}
          className="h-11 rounded-xl border border-line bg-subtle px-3 text-base font-medium md:text-sm text-ink"
        >
          <option value="all">{t('user.profile.allStatuses')}</option>
          {(['active', 'completed', 'cancelled', 'no_show'] as const).map((s) => (
            <option key={s} value={s}>
              {t(`user.bookings.status.${s}`)}
            </option>
          ))}
        </select>
        <select
          aria-label={t('user.profile.filterMonth')}
          value={month}
          onChange={(e) => {
            setMonth(e.target.value);
            setPage(1);
          }}
          className="h-11 rounded-xl border border-line bg-subtle px-3 text-base font-medium md:text-sm text-ink"
        >
          <option value="all">{t('user.profile.allMonths')}</option>
          {months.map((m) => (
            <option key={m} value={m}>
              {capitalFirst(fmtMonth(`${m}-15T12:00:00Z`, lang))} {m.slice(0, 4)}
            </option>
          ))}
        </select>
      </div>

      {shown.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">{t('user.profile.historyEmpty')}</p>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {shown.map((b) => (
            <li key={b.id} className="py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-bold text-ink">{sportOf(b) || b.resource_name}</span>
                <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold', HISTORY_PILL[b.status])}>
                  {t(`user.bookings.status.${b.status}`)}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted">
                {b.resource_name} · {fmtDayTitle(b.start, lang)} · {fmtTimeRange(b.start, b.end)}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-muted">{bookingCode(b)}</p>
            </li>
          ))}
        </ul>
      )}

      {filtered.length > PAGE_SIZE && (
        <div className="mt-2 text-center">
          <p className="text-xs text-muted">
            {t('user.profile.shown', { from: (current - 1) * PAGE_SIZE + 1, to: (current - 1) * PAGE_SIZE + shown.length, total: filtered.length })}
          </p>
          <nav aria-label={t('user.profile.pagesAria')} className="mt-2 flex items-center justify-center gap-2">
            <PageButton label="‹" aria={t('user.profile.prevPage')} disabled={current === 1} onClick={() => setPage(current - 1)} />
            {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
              <PageButton key={n} label={String(n)} active={n === current} onClick={() => setPage(n)} />
            ))}
            <PageButton label="›" aria={t('user.profile.nextPage')} disabled={current === pages} onClick={() => setPage(current + 1)} />
          </nav>
          <p className="mt-1.5 text-[11px] text-muted">{t('user.profile.pageOf', { page: current, pages })}</p>
        </div>
      )}
    </section>
  );
}

function PageButton({ label, aria, active, disabled, onClick }: { label: string; aria?: string; active?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={aria}
      aria-current={active ? 'page' : undefined}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex h-11 w-11 items-center justify-center rounded-full text-sm font-bold transition-colors disabled:opacity-40',
        active ? 'bg-brand text-white' : 'bg-subtle text-ink hover:bg-line/60',
      )}
    >
      {label}
    </button>
  );
}

const HISTORY_PILL: Record<Booking['status'], string> = {
  active: 'bg-sun text-onsun',
  completed: 'bg-brand-soft text-brand-text',
  cancelled: 'bg-danger-soft text-danger-ink',
  no_show: 'bg-danger-soft text-danger-ink',
};

/** Profilul utilizatorului: date de cont, cotă, preferințe, deconectare și ștergerea contului (FR-04). */
export default function ProfilePage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const user = useSession((s) => s.user);
  const clear = useSession((s) => s.clear);
  const quota = useQuota();
  const limit = quota.data?.limit ?? null;
  const remaining = quota.data?.remaining ?? null;
  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);
  const offline = useOffline((s) => s.offline);
  const [confirmDelete, setConfirmDelete] = useState(false);

  function signedOut() {
    clear();
    qc.clear();
    navigate('/login', { replace: true });
  }

  const logout = useMutation({ mutationFn: () => forgetPushDevice().then(() => client.auth.logout()), onSettled: signedOut });
  const remove = useMutation({
    mutationFn: () => client.me.remove(),
    onSuccess: () => {
      toast.success(t('user.profile.deleted'));
      signedOut();
    },
  });

  const setUser = useSession((s) => s.setUser);
  const photo = useMutation({
    mutationFn: (image: Blob | null) => (image ? client.me.uploadAvatar(image) : client.me.deleteAvatar()),
    onSuccess: (saved, image) => {
      setUser(saved);
      toast.success(t(image ? 'user.profile.photoSaved' : 'user.profile.photoRemoved'));
    },
  });

  if (!user) return null;
  const nextMonth = new Date();
  nextMonth.setMonth(nextMonth.getMonth() + 1, 1);

  return (
    <div className="flex-1 pb-6">
      <ScreenHeader title={t('user.profile.title')} />
      <div className="space-y-5 px-4 pt-5">
        {/* Figma „Profil”: cine ești, datele, abonamentul, istoricul, notificările, deconectarea. */}
        <div className="flex items-center gap-3">
          <Avatar name={user.full_name} src={user.avatar_url} tone="accent" size="md" className="h-14 w-14 text-lg" />
          <div className="min-w-0">
            <p className="heading truncate text-2xl uppercase leading-tight tracking-wide text-ink">{user.full_name}</p>
            <p className="text-xs text-muted">{t(`user.profile.accountOf.${user.role}`)}</p>
          </div>
        </div>

        <section aria-labelledby="data-title">
          <h2 id="data-title" className="heading text-2xl uppercase tracking-wide text-ink">{t('user.profile.userData')}</h2>
          <p className="mt-1 break-all text-sm text-ink">{user.email}</p>
        </section>

        {limit !== null && remaining !== null && quota.data && (
          <Card aria-label={t('user.profile.subscription')} className="border border-line/60 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-muted">{t('user.profile.subscription')}</span>
              <span className="text-xs font-bold capitalize text-brand-text">{fmtMonth(new Date(), langOf(i18n.language))}</span>
            </div>
            <p className="heading mt-1 text-2xl normal-case text-ink">
              {t('user.profile.remaining', { remaining, limit })}
            </p>
            <div className="mt-2 grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.max(1, limit)}, minmax(0, 1fr))` }} aria-hidden>
              {Array.from({ length: limit }).map((_, i) => (
                <span key={i} className={cn('h-2 rounded-full', i < remaining ? 'bg-brand' : 'bg-line')} />
              ))}
            </div>
            <p className="mt-2 text-xs font-semibold text-ink">
              {t('user.home.activeBookings', { active: quota.data.active_bookings, max: quota.data.max_active_bookings })}
            </p>
            <p className="mt-1 text-[11px] text-muted">
              {t('user.profile.renews', { date: `1 ${fmtMonth(nextMonth, langOf(i18n.language))}` })}
            </p>
          </Card>
        )}

        {user.role === 'teacher' && quota.data && (
          <p className="text-sm font-semibold text-ink">
            {t('user.home.activeBookings', { active: quota.data.active_bookings, max: quota.data.max_active_bookings })}
          </p>
        )}

        <BookingHistory />

        <button
          type="button"
          onClick={() => navigate('/user/waitlist')}
          className="flex w-full items-center justify-between rounded-2xl bg-surface px-4 py-3.5 text-left text-sm font-bold text-ink shadow-card"
        >
          {t('user.waitlist.pageTitle')}
          <span aria-hidden>→</span>
        </button>

        <InstallCard />

        <NotificationsCard />

        <Button
          variant="outline"
          size="lg"
          className="w-full"
          loading={logout.isPending}
          // Sesiunea de pe server se poate încheia doar cu internet.
          disabled={offline}
          leftIcon={<LogOut size={18} aria-hidden />}
          onClick={() => logout.mutate()}
        >
          {t('user.profile.logout')}
        </Button>

        {/* Setări păstrate în plus față de Figma: poza, limba, tema, limba mesajelor, ștergerea contului. */}
        <section aria-labelledby="settings-title" className="space-y-4 border-t border-line pt-5">
          <h2 id="settings-title" className="heading text-2xl uppercase tracking-wide text-ink">{t('user.profile.settings')}</h2>
          <div>
            <p className="mb-2 text-xs font-semibold text-muted">{t('user.profile.photoTitle')}</p>
            <AvatarPicker
              name={user.full_name}
              src={user.avatar_url}
              tone="accent"
              busy={photo.isPending}
              error={photo.isError ? (photo.error instanceof ApiError ? photo.error.message : t('errors.generic')) : undefined}
              onPick={(image) => photo.mutate(image)}
              onRemove={() => photo.mutate(null)}
            />
          </div>
          <div>
            <p className="mb-1.5 text-xs font-semibold text-muted">{t('menu.language')}</p>
            <Segmented
              aria-label={t('menu.language')}
              value={(i18n.language as Language) ?? 'ro'}
              onValueChange={(v) => setLanguage(v)}
              options={LANGUAGES.map((l) => ({ value: l, label: l === 'ro' ? 'Română' : 'English' }))}
            />
          </div>
          <div>
            <p className="mb-1.5 text-xs font-semibold text-muted">{t('menu.theme')}</p>
            <Segmented<ThemePreference>
              aria-label={t('menu.theme')}
              value={theme}
              onValueChange={setTheme}
              options={[
                { value: 'system', label: t('menu.themeSystem') },
                { value: 'light', label: t('menu.themeLight') },
                { value: 'dark', label: t('menu.themeDark') },
              ]}
            />
          </div>
          <MessageLanguage />
          <button
            type="button"
            onClick={() => navigate('/privacy')}
            className="flex w-full items-center justify-between rounded-2xl bg-surface px-4 py-3.5 text-left text-sm font-bold text-ink shadow-card"
          >
            {t('privacy.link')}
            <span aria-hidden>→</span>
          </button>
          <Button variant="ghost" size="md" className="w-full text-danger-ink" leftIcon={<Trash2 size={16} aria-hidden />} onClick={() => setConfirmDelete(true)}>
            {t('user.profile.delete')}
          </Button>
        </section>
      </div>

      <Modal
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        tone="danger"
        size="sm"
        title={t('user.profile.deleteTitle')}
        description={t('user.profile.deleteBody')}
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>
              {t('common.cancelAction')}
            </Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
              {t('user.profile.deleteConfirm')}
            </Button>
          </>
        }
      >
        {remove.isError && (
          <p role="alert" className="text-sm font-semibold text-danger-ink">
            {remove.error instanceof ApiError ? remove.error.message : t('errors.generic')}
          </p>
        )}
      </Modal>
    </div>
  );
}
