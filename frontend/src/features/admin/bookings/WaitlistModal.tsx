import { useTranslation } from 'react-i18next';
import type { AdminWaitlistEntry } from '@/api/client';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { fmtDayTime, fmtTime } from '@/lib/dates';

interface Props {
  /** Terenul și intervalul, ca subtitlu; `null` = închis. */
  title: string | null;
  entries: AdminWaitlistEntry[];
  onClose: () => void;
}

/** Lista de așteptare a unui interval, doar pentru citire: ordinea este cea în care se oferă locul (FR-31). */
export function WaitlistModal({ title, entries, onClose }: Props) {
  const { t } = useTranslation();
  return (
    <Modal
      open={title !== null}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      size="sm"
      title={t('adminBookings.waitlist.title')}
      description={title ?? undefined}
    >
      {entries.length === 0 ? (
        <p className="text-[15px] text-muted">{t('adminBookings.waitlist.empty')}</p>
      ) : (
        <ol className="divide-y divide-line">
          {entries.map((e, i) => (
            <li key={e.id} className="flex items-center gap-3 py-3">
              <span className="w-6 shrink-0 text-center text-lg font-extrabold text-muted">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-bold text-ink">{e.user_name}</p>
                <p className="text-xs text-muted">
                  {t(`users.roles.${e.user_role}`)} · {t('adminBookings.waitlist.joined', { at: fmtDayTime(e.created_at) })}
                  {!e.resource_id && ` · ${t('adminBookings.waitlist.anyCourt')}`}
                </p>
              </div>
              <Badge tone={e.status === 'offered' ? 'warn' : 'neutral'}>
                {e.status !== 'offered'
                  ? t('adminBookings.waitlist.waiting')
                  : e.offer_expires_at
                    ? t('adminBookings.waitlist.offeredUntil', { time: fmtTime(e.offer_expires_at) })
                    : t('adminBookings.waitlist.offeredAll')}
              </Badge>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-4 text-sm text-muted">{t('adminBookings.waitlist.note')}</p>
    </Modal>
  );
}
