import { Share, Smartphone } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { install, isInstalled, isIos, usePwa } from '@/lib/pwa';

/** „Instalează aplicația”: buton unde browserul permite, pașii din Safari pe iPhone, nimic dacă e deja instalată. */
export function InstallCard() {
  const { t } = useTranslation();
  const prompt = usePwa((s) => s.installPrompt);
  if (isInstalled() || (!prompt && !isIos())) return null;
  return (
    <Card className="border border-line/60 p-4">
      <h2 className="flex items-center gap-2 text-sm font-bold text-ink">
        <Smartphone size={18} className="text-brand-text" aria-hidden />
        {t('pwa.installTitle')}
      </h2>
      <p className="mt-1 text-xs text-muted">{t('pwa.installBody')}</p>
      {prompt ? (
        <Button className="mt-3 w-full" onClick={() => void install()}>
          {t('pwa.install')}
        </Button>
      ) : (
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-brand-soft p-3 text-xs font-semibold text-ink">
          <Share size={16} className="shrink-0 text-brand-text" aria-hidden />
          {t('pwa.installIos')}
        </p>
      )}
    </Card>
  );
}
