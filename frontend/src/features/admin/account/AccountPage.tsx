import { useTranslation } from 'react-i18next';
import { useSession } from '@/auth/sessionStore';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';

/** Contul administratorului: datele și durata sesiunii (NFR-08). */
export default function AccountPage() {
  const { t } = useTranslation();
  const user = useSession((s) => s.user);
  if (!user) return null;

  return (
    <>
      <PageHeader title={t('account.title')} subtitle={t('account.subtitle')} />
      <div className="grid grid-cols-2 gap-6">
        <Card className="p-6">
          <p className="eyebrow">{t('account.sessionTitle')}</p>
          <p className="mt-2 text-xl font-bold text-ink">{user.full_name}</p>
          <p className="text-[15px] text-muted">
            {t('account.email')}: {user.email}
          </p>
          <p className="mt-3 text-[15px] text-muted">{t('account.sessionLength')}</p>
        </Card>
      </div>
    </>
  );
}
