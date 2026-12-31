import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Logo } from '@/app/layout/Logo';
import { Segmented } from '@/components/ui/Segmented';
import { LANGUAGES, setLanguage, type Language } from '@/i18n';

/** Adresa publică pentru cererile despre date personale. */
export const PRIVACY_CONTACT = 'gabriel.craciun1@student.usv.ro';

/** Ordinea secțiunilor; textele sunt în `privacy.sections` din member.*.json. */
const SECTIONS = ['controller', 'data', 'technical', 'purpose', 'access', 'retention', 'rights'] as const;

/**
 * Politica de confidențialitate (GDPR art. 13), publică: se citește și înainte de crearea contului.
 * Descrie ce face aplicația acum; orice schimbare în datele păstrate se trece și aici, cu data nouă.
 */
export default function PrivacyPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  // Deschisă direct sau într-o filă nouă, pagina nu are unde să se întoarcă.
  const back = () => ((window.history.state as { idx?: number } | null)?.idx ? navigate(-1) : navigate('/'));

  return (
    <div className="min-h-screen min-h-dvh bg-canvas px-5 py-8 sm:py-12">
      <div className="mx-auto w-full max-w-[720px]">
        <div className="mb-6 flex items-center justify-between gap-3">
          <Logo admin={false} />
          <button
            type="button"
            onClick={back}
            className="flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-brand-text hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {t('privacy.back')}
          </button>
        </div>
        <main className="rounded-4xl bg-surface p-6 shadow-pop sm:p-9">
          <h1 className="heading text-3xl leading-tight">{t('privacy.title')}</h1>
          <p className="mt-1 text-sm text-muted">{t('privacy.updated')}</p>
          <Segmented
            className="mt-5"
            aria-label={t('menu.language')}
            value={(i18n.language as Language) ?? 'ro'}
            onValueChange={(v) => setLanguage(v)}
            options={LANGUAGES.map((l) => ({ value: l, label: l === 'ro' ? 'Română' : 'English' }))}
          />
          {SECTIONS.map((id) => (
            <section key={id} aria-labelledby={`privacy-${id}`} className="mt-7">
              <h2 id={`privacy-${id}`} className="heading text-xl text-ink">
                {t(`privacy.sections.${id}.title`)}
              </h2>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[15px] leading-relaxed text-ink">
                {(t(`privacy.sections.${id}.items`, { returnObjects: true }) as string[]).map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ))}
          <p className="mt-7 rounded-2xl bg-brand-soft p-4 text-sm text-brand-text">
            {t('privacy.contact')}
            <a href={`mailto:${PRIVACY_CONTACT}`} className="block break-all font-bold underline">
              {PRIVACY_CONTACT}
            </a>
          </p>
        </main>
      </div>
    </div>
  );
}
