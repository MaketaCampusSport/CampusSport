import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { addDays, fmtLongDay, fromDateKey, toDateKey } from '@/lib/dates';

const ARROW = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface hover:text-ink';

/**
 * Ziua panoului: săgeți sau calendarul browserului, la click pe dată. Data are lățime fixă, ca săgețile să
 * rămână pe loc și să poată fi apăsate repede una după alta.
 */
export function DaySwitcher({ value, onChange }: { value: string; onChange: (dateKey: string) => void }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const date = fromDateKey(value);
  const today = toDateKey(new Date());

  function openCalendar() {
    try {
      input.current?.showPicker();
    } catch {
      // Browser fără `showPicker`: câmpul primește focus și ziua se poate scrie.
      input.current?.focus();
    }
  }

  return (
    <span className="flex items-center gap-1">
      <button type="button" onClick={() => onChange(toDateKey(addDays(date, -1)))} aria-label={t('dashboard.prevDay')} className={`-ml-2.5 ${ARROW}`}>
        <ChevronLeft className="h-5 w-5" aria-hidden />
      </button>
      <span className="relative">
        <button
          type="button"
          onClick={openCalendar}
          title={t('dashboard.pickDay')}
          className="flex h-10 w-72 items-center justify-center gap-2 rounded-full border border-line bg-surface text-[15px] font-semibold text-ink hover:border-brand"
        >
          <CalendarDays className="h-4 w-4 shrink-0 text-muted" aria-hidden />
          <span aria-live="polite">{fmtLongDay(date)}</span>
        </button>
        <input
          ref={input}
          type="date"
          tabIndex={-1}
          aria-label={t('dashboard.pickDay')}
          value={value}
          onChange={(e) => e.target.value && onChange(e.target.value)}
          className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
        />
      </span>
      <button type="button" onClick={() => onChange(toDateKey(addDays(date, 1)))} aria-label={t('dashboard.nextDay')} className={ARROW}>
        <ChevronRight className="h-5 w-5" aria-hidden />
      </button>
      {value !== today && (
        <button type="button" onClick={() => onChange(today)} className="ml-1 rounded-full px-3 py-1 text-sm font-bold text-brand-text hover:bg-brand-soft">
          {t('dashboard.today')}
        </button>
      )}
    </span>
  );
}
