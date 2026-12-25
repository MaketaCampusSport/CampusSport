import { CheckCircle2, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { install, installSteps, isInstalled, usePwa } from '@/lib/pwa';

/**
 * „Instalează aplicația”. Butonul rămâne mereu în Profil: browserul oferă instalarea o singură dată, iar cine a
 * închis fereastra din greșeală (sau are iPhone) primește la apăsare pașii pentru dispozitivul lui.
 */
export function InstallCard() {
  const { t } = useTranslation();
  const prompt = usePwa((s) => s.installPrompt);
  const [steps, setSteps] = useState(false);
  return (
    <Card className="border border-line/60 p-4">
      <h2 className="flex items-center gap-2 text-sm font-bold text-ink">
        <Smartphone size={18} className="text-brand-text" aria-hidden />
        {t('pwa.installTitle')}
      </h2>
      {isInstalled() ? (
        <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-success-ink">
          <CheckCircle2 size={15} className="shrink-0" aria-hidden />
          {t('pwa.installed')}
        </p>
      ) : (
        <>
          <p className="mt-1 text-xs text-muted">{t('pwa.installBody')}</p>
          <Button
            className="mt-3 w-full"
            onClick={() => {
              setSteps(!prompt);
              if (prompt) void install();
            }}
          >
            {t('pwa.install')}
          </Button>
          {steps && (
            <div role="status" className="mt-3 space-y-1.5 rounded-xl bg-brand-soft p-3 text-xs text-ink">
              <p className="font-semibold">{t(`pwa.steps.${installSteps()}`)}</p>
              {installSteps() !== 'insecure' && <p>{t('pwa.steps.already')}</p>}
            </div>
          )}
        </>
      )}
    </Card>
  );
}
