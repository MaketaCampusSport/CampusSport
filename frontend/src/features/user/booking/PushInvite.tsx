import { BellRing } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { toast } from '@/stores/toastStore';
import { markAskedForPush, pushErrorKey, usePush, wasAskedForPush } from '../push';

/**
 * După rezervare, o singură dată: „Vrei să te anunțăm?”. Întrebarea browserului apare abia după „Da”, pentru că
 * un refuz acolo nu mai poate fi schimbat din aplicație.
 */
export function PushInvite() {
  const { t } = useTranslation();
  const { state, toggle, disabled } = usePush();
  const [open, setOpen] = useState(() => !wasAskedForPush());
  if (!open || (state !== 'off' && !toggle.isPending)) return null;

  function close() {
    markAskedForPush();
    setOpen(false);
  }

  return (
    <section aria-labelledby="push-invite" className="mt-5 w-full rounded-2xl bg-brand-soft p-4 text-left">
      <h2 id="push-invite" className="flex items-center gap-2 text-sm font-bold text-ink">
        <BellRing size={18} className="shrink-0 text-brand-text" aria-hidden />
        {t('user.push.inviteTitle')}
      </h2>
      <p className="mt-1 text-xs text-ink">{t('user.push.inviteBody')}</p>
      <div className="mt-3 flex gap-2">
        <Button variant="outline" size="sm" className="flex-1" onClick={close}>
          {t('user.push.inviteNo')}
        </Button>
        <Button
          size="sm"
          className="flex-1"
          loading={toggle.isPending}
          disabled={disabled}
          onClick={() =>
            // `mutateAsync`: după activare cardul dispare, iar callback-urile lui `mutate` nu ar mai rula.
            void toggle.mutateAsync(true).then(
              () => {
                if (Notification.permission === 'granted') toast.success(t('user.push.enabled'));
                close();
              },
              (error: unknown) => toast.error(t(pushErrorKey(error))),
            )
          }
        >
          {t('user.push.inviteYes')}
        </Button>
      </div>
    </section>
  );
}
