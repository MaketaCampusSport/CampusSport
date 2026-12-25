import { RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { applyUpdate, usePwa } from '@/lib/pwa';

/** „Versiune nouă”: rămâne pe ecran până când utilizatorul actualizează, ca să nu piardă ce completa. */
export function UpdatePrompt() {
  const { t } = useTranslation();
  const waiting = usePwa((s) => s.waiting);
  if (!waiting) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-4 top-[calc(12px+env(safe-area-inset-top,0px))] z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-surface p-3 pl-4 shadow-pop ring-1 ring-line"
    >
      <RefreshCw className="h-5 w-5 shrink-0 text-brand-text" aria-hidden />
      <p className="min-w-0 flex-1 text-sm font-bold text-ink">{t('pwa.updateReady')}</p>
      <Button size="sm" onClick={applyUpdate}>
        {t('pwa.update')}
      </Button>
    </div>
  );
}
