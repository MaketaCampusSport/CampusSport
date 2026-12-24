import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

/** `onDark` = pe bara laterală, mereu închisă; altfel textul urmează tema. `admin` adaugă eticheta „Administrare” sub nume (panoul și autentificarea administratorilor). */
export function Logo({ admin = true, onDark = false }: { admin?: boolean; onDark?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3">
      <span
        aria-hidden
        className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand text-xl font-extrabold text-sun"
      >
        C
      </span>
      <div className="leading-tight">
        <p className={cn('heading text-lg', onDark && 'text-white')}>CampusSport</p>
        {admin && <p className={cn('text-[13px]', onDark ? 'text-slate-400' : 'text-muted')}>{t('nav.adminLabel')}</p>}
      </div>
    </div>
  );
}
