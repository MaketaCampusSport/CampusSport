import { Suspense, type ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import { BottomNav } from '@/components/BottomNav';
import { Spinner } from '@/components/ui/feedback';
import { OfflineSupport } from './OfflineSupport';
import { usePushSync } from './push';

/** Cadrul PWA pentru studenți, profesori și externi: o coloană de telefon + navigarea de jos (UI-02). */
export function MemberLayout() {
  usePushSync();
  return (
    <div className="mx-auto flex min-h-screen min-h-dvh max-w-md flex-col border-line bg-canvas sm:border-x sm:shadow-card">
      <OfflineSupport />
      <div className="flex min-h-0 flex-1 flex-col">
        <Suspense
          fallback={
            <div className="flex flex-1 items-center justify-center py-24">
              <Spinner className="h-8 w-8" />
            </div>
          }
        >
          <Outlet />
        </Suspense>
      </div>
      <div className="sticky bottom-0 z-30">
        <BottomNav />
      </div>
    </div>
  );
}

/** Bara de sus din Figma: „↗ CampusSport” în stânga, un mesaj scurt (galben) în dreapta. */
export function BrandBar({ left, right }: { left?: ReactNode; right?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center justify-between gap-3">
      {left ?? (
        <span className="flex items-center gap-1.5 text-sm font-bold text-white">
          <ArrowUpRight size={18} strokeWidth={2.5} className="text-sun" aria-hidden />
          CampusSport
        </span>
      )}
      <span className="text-right text-[10px] font-bold uppercase tracking-wider text-sun">{right ?? t('user.brand.tagline')}</span>
    </div>
  );
}

/** Antetul închis comun al ecranelor din aplicație (Figma: „Rezervările mele”, „Profilul meu”). */
export function ScreenHeader({ title, tagline, action }: { title: string; tagline?: string; action?: ReactNode }) {
  return (
    <header className="bg-navy px-4 pb-6 pt-5 text-white">
      <BrandBar right={tagline} />
      <div className="mt-3 flex items-end justify-between gap-3">
        <h1 className="heading min-w-0 break-words text-[32px] uppercase leading-[0.95] tracking-wide text-white">{title}</h1>
        {action}
      </div>
    </header>
  );
}
