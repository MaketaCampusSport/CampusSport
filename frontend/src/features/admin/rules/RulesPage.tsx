import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { client, type Settings, type SettingsWritable } from '@/api/client';
import { keys } from '@/api/keys';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CheckboxField } from '@/components/ui/CheckboxField';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { Input } from '@/components/ui/fields';
import { PageHeader } from '@/components/ui/PageHeader';
import { cn } from '@/lib/cn';
import { fmtDayTime } from '@/lib/dates';
import { NUMERIC_RULE_KEYS, RULE_LIMITS, hasErrors, validateRules, type NumericRuleKey } from '@/lib/validators';
import { toast } from '@/stores/toastStore';
import { errorMessage } from '../shared/errors';

/** Două coloane independente, cu aproape același număr de reguli: cardurile au exact înălțimea conținutului. */
const COLUMNS: { id: string; keys: NumericRuleKey[] }[][] = [
  [
    { id: 'quota', keys: ['monthly_quota', 'max_active_bookings', 'max_active_bookings_teacher'] },
    { id: 'duration', keys: ['max_consecutive_hours', 'max_consecutive_hours_teacher'] },
    { id: 'window', keys: ['booking_window_days_student', 'booking_window_days_teacher', 'booking_window_hours_external'] },
  ],
  [
    { id: 'cancel', keys: ['cancel_free_hours', 'checkin_minutes_before', 'checkin_minutes_after'] },
    { id: 'noshow', keys: ['no_show_threshold', 'no_show_suspension_days', 'waitlist_offer_minutes', 'waitlist_simultaneous_under_hours'] },
    { id: 'slots', keys: ['default_slot_minutes'] },
  ],
];

/** O regulă pe un rând: denumirea și limitele în stânga, valoarea și unitatea în dreapta. */
function RuleRow({ rule, value, invalid, onChange }: { rule: NumericRuleKey; value: string; invalid: boolean; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const [min, max] = RULE_LIMITS[rule];
  return (
    <div className="flex items-center gap-4 py-3">
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="block text-[15px] font-semibold leading-snug text-ink">
          {t(`rules.fields.${rule}`)}
        </label>
        <p id={`${id}-note`} role={invalid ? 'alert' : undefined} className={cn('text-xs', invalid ? 'font-semibold text-danger-ink' : 'text-muted')}>
          {t(invalid ? 'rules.errors.range' : 'rules.range', { min, max })}
        </p>
      </div>
      <div className="w-20 shrink-0">
        <Input
          id={id}
          aria-describedby={`${id}-note`}
          aria-invalid={invalid || undefined}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="!h-10 !rounded-xl !px-2 text-center font-semibold"
        />
      </div>
      <span className="w-28 shrink-0 text-sm text-muted">{t(`rules.units.${rule}`)}</span>
    </div>
  );
}

/** Starea formularului: numerele ca text, ca validarea să poată semnala valorile goale sau zecimale. */
export interface RulesForm {
  values: Record<NumericRuleKey, string>;
  memberReplacesExternal: boolean;
}

export function toRulesForm(s: Settings): RulesForm {
  return {
    values: Object.fromEntries(NUMERIC_RULE_KEYS.map((k) => [k, String(s[k])])) as Record<NumericRuleKey, string>,
    memberReplacesExternal: s.member_replaces_external,
  };
}

export function toSettings(f: RulesForm): SettingsWritable {
  const nums = Object.fromEntries(NUMERIC_RULE_KEYS.map((k) => [k, Number(f.values[k])])) as Record<NumericRuleKey, number>;
  return {
    ...nums,
    // Cota separată pe sport nu este acceptată de server (SRS 9.7), deci se trimite mereu goală.
    monthly_quota_per_sport: {},
    member_replaces_external: f.memberReplacesExternal,
  };
}

/** Reguli de business configurabile (FR-46, SRS 9.2): se aplică imediat, fără redeploy. */
export default function RulesPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: keys.settings, queryFn: () => client.admin.settings() });
  const [form, setForm] = useState<RulesForm | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (settings.data) setForm(toRulesForm(settings.data));
  }, [settings.data]);

  const save = useMutation({
    mutationFn: (input: SettingsWritable) => client.admin.updateSettings(input),
    onSuccess: (s) => {
      qc.setQueryData(keys.settings, s);
      void qc.invalidateQueries({ queryKey: keys.auditAll });
      toast.success(t('rules.toast.saved'));
      setSubmitted(false);
    },
  });

  if (settings.isError) return <ErrorState message={settings.error.message} onRetry={() => void settings.refetch()} />;
  if (!form || !settings.data) return <Skeleton className="h-[520px] rounded-3xl" />;

  const errors = validateRules(form.values);
  const dirty = JSON.stringify(toSettings(form)) !== JSON.stringify(toSettings(toRulesForm(settings.data)));
  const setValue = (k: NumericRuleKey, v: string) => setForm({ ...form, values: { ...form.values, [k]: v } });

  return (
    <>
      <PageHeader
        title={t('rules.title')}
        subtitle={
          settings.data.updated_at
            ? `${t('rules.subtitle')} ${t('rules.updatedAt', { at: fmtDayTime(settings.data.updated_at) })}`
            : t('rules.subtitle')
        }
      />
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setSubmitted(true);
          if (!hasErrors(errors)) save.mutate(toSettings(form));
        }}
      >
        <div className="grid grid-cols-2 items-start gap-5">
          {COLUMNS.map((groups, i) => (
            <div key={i} className="space-y-5">
              {groups.map((g) => (
                <Card key={g.id} className="px-6 pb-2 pt-5">
                  <h2 className="heading mb-1 text-lg">{t(`rules.groups.${g.id}`)}</h2>
                  <div className="divide-y divide-line">
                    {g.keys.map((k) => (
                      <RuleRow key={k} rule={k} value={form.values[k]} invalid={submitted && !!errors[k]} onChange={(v) => setValue(k, v)} />
                    ))}
                    {g.id === 'slots' && (
                      <CheckboxField
                        checked={form.memberReplacesExternal}
                        onCheckedChange={(v) => setForm({ ...form, memberReplacesExternal: v })}
                        label={t('rules.fields.member_replaces_external')}
                        className="py-4"
                      />
                    )}
                  </div>
                </Card>
              ))}
            </div>
          ))}
        </div>
        {save.isError && (
          <p role="alert" className="mt-4 text-sm font-semibold text-danger-ink">
            {errorMessage(save.error, t)}
          </p>
        )}
        {/* Rămâne la vedere: butoanele se activează la prima modificare, oriunde în pagină. */}
        <div className="sticky bottom-4 z-10 mt-5 flex items-center gap-3 rounded-3xl border border-line bg-surface px-6 py-3 shadow-card">
          <p className="min-w-0 flex-1 text-sm text-muted">{t('rules.note')}</p>
          <Button
            variant="outline"
            disabled={!dirty}
            onClick={() => {
              setSubmitted(false);
              if (settings.data) setForm(toRulesForm(settings.data));
            }}
          >
            {t('rules.reset')}
          </Button>
          <Button type="submit" variant="accent" loading={save.isPending} disabled={!dirty}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </>
  );
}
