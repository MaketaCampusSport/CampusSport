import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { client } from '@/api/client';
import type { Session } from '@/api/generated';
import { ApiError } from '@/api/http';
import { useSession } from '@/auth/sessionStore';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/fields';
import { accountTypeFor, toE164 } from './emailRole';

/** Aceeași limită ca `PasswordRegistration.password` (minLength) din specificație. */
export const MIN_PASSWORD_LENGTH = 8;

function errorText(error: unknown, fallback: string): string | undefined {
  if (!error) return undefined;
  return error instanceof ApiError ? error.message : fallback;
}

const looksLikeEmail = (v: string) => /^\S+@\S+\.\S+$/.test(v.trim());

/** Autentificare cu email și parolă (POST /auth/login), pentru toate rolurile. */
export function PasswordLoginForm({ onSignedIn }: { onSignedIn: (s: Session) => void }) {
  const { t } = useTranslation();
  const signIn = useSession((s) => s.signIn);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const login = useMutation({
    mutationFn: () => client.auth.login({ email: email.trim(), password }),
    onSuccess: (session) => {
      signIn(session);
      onSignedIn(session);
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate();
  };

  return (
    <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
      <Field label={t('auth.password.email')}>
        {(control) => (
          <Input {...control} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus />
        )}
      </Field>
      <Field label={t('auth.password.password')} error={errorText(login.error, t('errors.generic'))}>
        {(control) => (
          <Input
            {...control}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        )}
      </Field>
      <Button
        type="submit"
        variant="accent"
        size="lg"
        className="w-full"
        loading={login.isPending}
        disabled={!looksLikeEmail(email) || password.length === 0}
      >
        {t('auth.password.submitSignIn')}
      </Button>
    </form>
  );
}

/**
 * Cont nou (POST /auth/register): nume, email și parolă, plus telefonul pentru externi; sesiunea se deschide direct.
 * Rolul îl stabilește serverul după domeniul emailului; aici doar îl anunțăm.
 */
export function PasswordRegisterForm({ onSignedIn }: { onSignedIn: (s: Session) => void }) {
  const { t } = useTranslation();
  const signIn = useSession((s) => s.signIn);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const accountType = accountTypeFor(email);
  const isExternal = accountType === 'external';
  const phoneNumber = toE164(phone);

  const register = useMutation({
    mutationFn: () =>
      client.auth.register({
        full_name: fullName.trim(),
        email: email.trim(),
        password,
        ...(isExternal ? { phone: phoneNumber } : {}),
      }),
    onSuccess: (session) => {
      signIn(session);
      onSignedIn(session);
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    register.mutate();
  };
  const ready =
    fullName.trim().length >= 2 &&
    accountType !== null &&
    password.length >= MIN_PASSWORD_LENGTH &&
    (!isExternal || phoneNumber !== null);

  return (
    <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
      <Field label={t('auth.password.fullName')}>
        {(control) => (
          <Input {...control} value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" autoFocus />
        )}
      </Field>
      <Field label={t('auth.password.email')} hint={t(accountType ? `auth.password.accountType.${accountType}` : 'auth.password.emailHint')}>
        {(control) => <Input {...control} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />}
      </Field>
      {isExternal ? (
        <Field label={t('auth.password.phone')} hint={t('auth.password.phoneHint')}>
          {(control) => <Input {...control} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />}
        </Field>
      ) : null}
      <Field label={t('auth.password.password')} hint={t('auth.password.passwordHint', { min: MIN_PASSWORD_LENGTH })}>
        {(control) => (
          <Input
            {...control}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
          />
        )}
      </Field>
      {register.error ? (
        <p role="alert" className="text-sm font-semibold text-danger-ink">
          {errorText(register.error, t('errors.generic'))}
        </p>
      ) : null}
      <Button type="submit" variant="accent" size="lg" className="w-full" loading={register.isPending} disabled={!ready}>
        {t('auth.password.submitRegister')}
      </Button>
    </form>
  );
}
